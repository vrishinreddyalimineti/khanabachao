from __future__ import annotations

import calendar
import re
from datetime import date, datetime
from typing import Any, Optional

MONTH_MAP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2,
    "mar": 3, "march": 3, "apr": 4, "april": 4,
    "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def _safe_date(y: int, m: int, d: int) -> Optional[date]:
    if y < 100:
        y += 2000
    if not (2020 <= y <= 2040 and 1 <= m <= 12 and 1 <= d <= 31):
        return None
    try:
        return date(y, m, d)
    except ValueError:
        return None


def _last_day_of_month(y: int, m: int) -> Optional[date]:
    if y < 100:
        y += 2000
    if not (2020 <= y <= 2040 and 1 <= m <= 12):
        return None
    last = calendar.monthrange(y, m)[1]
    return date(y, m, last)


def _add_months(d: date, months: int) -> date:
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    day = min(d.day, calendar.monthrange(y, m)[1])
    return date(y, m, day)


def parse_gs1_barcode(raw: str) -> Optional[dict[str, Any]]:
    """Extract GTIN (01), Expiry (17), Production Date (11), Batch/Lot (10) from GS1-128 / GS1 DataMatrix."""
    s = raw.strip().replace("\x1d", "|")
    if not any(tag in s for tag in ("(01)", "(17)", "(10)", "(11)")) and not (s.startswith("01") and len(s) >= 24):
        return None

    out: dict[str, Any] = {"is_gs1": True}
    # Parenthesized format: (01)08901234567890(17)270515(10)BATCH12
    gtin_m = re.search(r"\(01\)(\d{14})", s)
    exp_m = re.search(r"\(17\)(\d{6})", s)
    mfg_m = re.search(r"\(11\)(\d{6})", s)
    lot_m = re.search(r"\(10\)([^\(\|]{1,20})", s)

    if not gtin_m and s.startswith("01") and len(s) >= 16:
        gtin_m = re.match(r"01(\d{14})", s)
        rest = s[16:]
        exp_m = re.search(r"17(\d{6})", rest)
        mfg_m = re.search(r"11(\d{6})", rest)
        lot_m = re.search(r"10([A-Za-z0-9\-]{1,16})", rest)

    if gtin_m:
        gtin = gtin_m.group(1)
        out["barcode"] = gtin.lstrip("0") if len(gtin.lstrip("0")) in (8, 12, 13) else gtin
        out["gtin"] = gtin
    if exp_m:
        raw_d = exp_m.group(1)
        yy, mm, dd = int(raw_d[0:2]), int(raw_d[2:4]), int(raw_d[4:6])
        d = _last_day_of_month(yy, mm) if dd == 0 else _safe_date(yy, mm, dd)
        if d:
            out["expiry_date"] = d.isoformat()
    if mfg_m:
        raw_d = mfg_m.group(1)
        yy, mm, dd = int(raw_d[0:2]), int(raw_d[2:4]), int(raw_d[4:6])
        d = _safe_date(yy, mm, dd)
        if d:
            out["manufacturing_date"] = d.isoformat()
    if lot_m:
        out["batch_number"] = lot_m.group(1).strip()

    return out if len(out) > 1 else None


def _extract_date_from_snippet(snip: str) -> tuple[Optional[date], bool]:
    """Return (date, is_ambiguous) from a localized text snippet."""
    sl = snip.lower().strip()
    mp = "|".join(MONTH_MAP.keys())

    # 1. ISO YYYY-MM-DD
    m = re.search(r"\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b", sl)
    if m:
        d = _safe_date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if d:
            return d, False

    # 2. DD MMM YYYY or DD MMM YY
    m = re.search(rf"\b(\d{{1,2}})\s*[-/. ]?\s*({mp})\.?\s*[-/., ]?\s*(\d{{2,4}})\b", sl)
    if m:
        d = _safe_date(int(m.group(3)), MONTH_MAP[m.group(2)], int(m.group(1)))
        if d:
            return d, False

    # 3. MMM YYYY or MMM YY (assume end of month, mark ambiguous for verification)
    m = re.search(rf"\b({mp})\.?\s*[-/., ]?\s*(\d{{2,4}})\b", sl)
    if m:
        d = _last_day_of_month(int(m.group(2)), MONTH_MAP[m.group(1)])
        if d:
            return d, True

    # 4. DD/MM/YYYY or DD-MM-YY
    m = re.search(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b", sl)
    if m:
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if a > 12 and b <= 12:
            return _safe_date(y, b, a), False
        if b > 12 and a <= 12:
            return _safe_date(y, a, b), False
        # Both <= 12 -> prefer Indian DD/MM/YYYY and flag as slightly uncertain if a != b
        d = _safe_date(y, b, a)
        return d, (a != b)

    # 5. MM/YYYY or MM/YY
    m = re.search(r"\b(0?[1-9]|1[0-2])[-/.](20\d{2}|\d{2})\b", sl)
    if m:
        d = _last_day_of_month(int(m.group(2)), int(m.group(1)))
        if d:
            return d, True

    return None, False


def parse_indian_packaging_ocr(raw_text: str) -> dict[str, Any]:
    """Parse Indian retail labels distinguishing MFG/PKD vs EXP/Use By/Best Before, MRP (never cost), Batch, Net Wt."""
    text = re.sub(r"[ \t]+", " ", (raw_text or "").replace("\r", "\n")).strip()
    lower = text.lower()

    mfg_date: Optional[date] = None
    pkd_date: Optional[date] = None
    exp_date: Optional[date] = None
    exp_ambiguous = False
    exp_source = None
    uncertain_fields: list[str] = []

    # Line-by-line + label-anchored parsing
    for m in re.finditer(r"(?:mfg\.?|mfd\.?|manufacturing\s*date|manufactured\s*on)\s*[:\-]?\s*([^\n;]{4,24})", text, re.I):
        d, amb = _extract_date_from_snippet(m.group(1))
        if d and not mfg_date:
            mfg_date = d
            if amb:
                uncertain_fields.append("manufacturing_date")

    for m in re.finditer(r"(?:pkd\.?|packed\s*on|packing\s*date)\s*[:\-]?\s*([^\n;]{4,24})", text, re.I):
        d, amb = _extract_date_from_snippet(m.group(1))
        if d and not pkd_date:
            pkd_date = d
            if amb:
                uncertain_fields.append("packing_date")

    for m in re.finditer(r"(?:exp(?:iry)?\.?\s*date|exp\.?|use\s*by|best\s*before)\s*[:\-]?\s*([^\n;]{4,28})", text, re.I):
        snippet = m.group(1)
        # Skip relative phrases like "best before 6 months" here — handle below!
        if re.search(r"\b\d+\s*(?:month|months|day|days|week|weeks|year|years)\b", snippet, re.I):
            continue
        d, amb = _extract_date_from_snippet(snippet)
        if d:
            exp_date = d
            exp_ambiguous = amb
            exp_source = "label_direct"
            break

    # Relative "Best before 6 months from manufacturing/packing date"
    rel_note = None
    if not exp_date:
        rm = re.search(
            r"best\s*before\s+(\d{1,2})\s*(months?|days?|weeks?|years?)\s*(?:from|of)?\s*(?:mfg|mfd|pkd|manufacturing|packing)?",
            lower,
        )
        if rm:
            qty = int(rm.group(1))
            unit = rm.group(2)
            ref = mfg_date or pkd_date
            if ref:
                if unit.startswith("month"):
                    exp_date = _add_months(ref, qty)
                elif unit.startswith("year"):
                    exp_date = _add_months(ref, qty * 12)
                elif unit.startswith("week"):
                    exp_date = date.fromordinal(ref.toordinal() + qty * 7)
                else:
                    exp_date = date.fromordinal(ref.toordinal() + qty)
                exp_source = f"calculated_from_{'mfg' if mfg_date else 'pkd'}"
                exp_ambiguous = True  # calculated value — highlight for confirmation!
                rel_note = f"Calculated: {qty} {unit} from {ref.isoformat()}"
            else:
                uncertain_fields.append("expiry_date")
                rel_note = f"Found 'Best before {qty} {unit}', but MFG/PKD date is missing — please enter expiry manually."

    if exp_ambiguous:
        uncertain_fields.append("expiry_date")

    # MRP extraction (suggested SELLING price only — NEVER treated as purchase cost!)
    suggested_mrp = None
    mm = re.search(r"(?:m\.?r\.?p\.?|rs\.?|₹)\s*[:\-]?\s*(\d{1,5}(?:\.\d{1,2})?)", text, re.I)
    if mm:
        val = float(mm.group(1))
        if val > 0:
            suggested_mrp = val
            uncertain_fields.append("suggested_mrp")  # always verify printed MRP

    # Batch / Lot number
    batch_number = None
    bm = re.search(r"(?:batch\s*(?:no\.?)?|lot\s*(?:no\.?)?|b\.?\s*no\.?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{1,18})", text, re.I)
    if bm:
        batch_number = bm.group(1).strip().upper()

    # Net weight
    net_weight = None
    wm = re.search(r"(?:net\s*(?:wt\.?|weight|qty\.?))\s*[:\-]?\s*(\d+(?:\.\d+)?\s*(?:kg|g|gm|gms|ml|l|ltr|litre|litres))", text, re.I)
    if wm:
        net_weight = wm.group(1).strip()

    # Confidence scoring
    confidence = 0.0
    if exp_date:
        confidence = 0.90 if (exp_source == "label_direct" and not exp_ambiguous) else 0.65
    elif mfg_date or pkd_date or suggested_mrp:
        confidence = 0.45

    return {
        "raw_text": raw_text,
        "expiry_date": exp_date.isoformat() if exp_date else None,
        "manufacturing_date": mfg_date.isoformat() if mfg_date else None,
        "packing_date": pkd_date.isoformat() if pkd_date else None,
        "expiry_source": exp_source,
        "relative_note": rel_note,
        "suggested_mrp": suggested_mrp,  # Suggested selling price only!
        "batch_number": batch_number,
        "net_weight": net_weight,
        "confidence": round(confidence, 2),
        "needs_confirmation": len(uncertain_fields) > 0 or not exp_date,
        "uncertain_fields": sorted(set(uncertain_fields)),
    }

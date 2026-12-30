from __future__ import annotations

import math
import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any, Optional


def _fmt_inr(val: float) -> str:
    return f"₹{val:,.2f}"


# =====================================================================
# PHASE 9 — Explainable Demand Forecasting Engine
# Observed demand = Units sold + Recorded unfulfilled units
# Forecast = 0.60 * avg_7d + 0.40 * avg_30d (adapts cleanly when less data)
# =====================================================================
def compute_demand_and_priority(
    analyzed_product: dict[str, Any],
    *,
    sales_rows: list[dict[str, Any]],
    unmet_rows: list[dict[str, Any]],
    incoming_qty: float = 0.0,
    review_period_days: int = 7,
) -> dict[str, Any]:
    today = date.today()
    d7_start = today - timedelta(days=7)
    d30_start = today - timedelta(days=30)

    sold_by_day: dict[str, float] = defaultdict(float)
    unmet_by_day: dict[str, float] = defaultdict(float)

    for entry in analyzed_product.get("sales_history_7d") or []:
        if entry.get("units_sold") is None or not entry.get("date"):
            continue
        dkey = str(entry["date"])[:10]
        sold_by_day[dkey] += float(entry["units_sold"])

    for s in sales_rows:
        dkey = str(s.get("sale_date") or "")[:10]
        if dkey:
            sold_by_day[dkey] += float(s.get("quantity_sold", 0))

    total_unmet_all = 0.0
    for r in unmet_rows:
        dkey = str(r.get("requested_at") or "")[:10]
        uq = float(r.get("unfulfilled_qty", 0))
        total_unmet_all += uq
        if dkey:
            unmet_by_day[dkey] += uq

    observed_days = set(sold_by_day.keys()) | set(unmet_by_day.keys())
    observed_7d = {}
    observed_30d = {}
    for dk in observed_days:
        try:
            d = date.fromisoformat(dk)
        except ValueError:
            continue
        val = sold_by_day.get(dk, 0.0) + unmet_by_day.get(dk, 0.0)
        if d >= d7_start:
            observed_7d[dk] = val
        if d >= d30_start:
            observed_30d[dk] = val

    avg_7d = round(sum(observed_7d.values()) / len(observed_7d), 3) if observed_7d else None
    avg_30d = round(sum(observed_30d.values()) / len(observed_30d), 3) if observed_30d else None

    manual_expected = analyzed_product.get("expected_daily_demand")
    if avg_7d is not None and avg_30d is not None and len(observed_30d) > len(observed_7d):
        forecast_daily = round(0.60 * avg_7d + 0.40 * avg_30d, 3)
        confidence = "High" if len(observed_30d) >= 14 else "Medium"
        formula = f"0.60 × {avg_7d:.2f} (7d) + 0.40 × {avg_30d:.2f} (30d) = {forecast_daily:.2f}/day"
    elif avg_7d is not None:
        forecast_daily = round(avg_7d, 3)
        confidence = "Medium" if len(observed_7d) >= 5 else "Low"
        formula = f"Avg over {len(observed_7d)} recorded day(s) = {forecast_daily:.2f}/day"
    elif avg_30d is not None:
        forecast_daily = round(avg_30d, 3)
        confidence = "Low"
        formula = f"Avg over {len(observed_30d)} day(s) (30d window) = {forecast_daily:.2f}/day"
    elif manual_expected is not None and float(manual_expected) > 0:
        forecast_daily = round(float(manual_expected), 3)
        confidence = "Low (Manual Estimate)"
        formula = f"Manual expected daily demand = {forecast_daily:.2f}/day (no sales history yet)"
    else:
        forecast_daily = None
        confidence = "Insufficient Data"
        formula = "Not enough sales data — add sales history or record sales."

    # Demand growth (7d vs 30d)
    if avg_7d is not None and avg_30d is not None and avg_30d > 0:
        demand_growth = round((avg_7d - avg_30d) / avg_30d, 3)
    else:
        demand_growth = 0.0

    usable_stock = 0.0 if analyzed_product.get("is_expired") else float(analyzed_product.get("stock_qty", 0))
    lead_time = int(analyzed_product.get("lead_time_days", 2))
    safety_stock = float(analyzed_product.get("safety_stock", 3))
    unit_cost = float(analyzed_product.get("cost_price") or round(float(analyzed_product.get("original_price", 0)) * 0.72, 2))
    selling_price = float(analyzed_product.get("original_price", 0))
    margin_pct = ((selling_price - unit_cost) / selling_price) if selling_price > 0 else 0.0
    is_essential = bool(analyzed_product.get("is_essential", False))
    days_to_cutoff = float(analyzed_product.get("days_to_cutoff", 30))

    if forecast_daily is not None and forecast_daily > 0:
        days_remaining = round(usable_stock / forecast_daily, 2)
        stockout_date = (today + timedelta(days=int(math.floor(days_remaining)))).isoformat()
        reorder_point = round(forecast_daily * lead_time + safety_stock, 2)
        target_stock = round(forecast_daily * (lead_time + review_period_days) + safety_stock, 2)
        # Perishable cap: don't order more than expected sales before shelf cutoff!
        raw_reorder = max(0.0, target_stock - usable_stock - incoming_qty)
        if not analyzed_product.get("is_expired") and days_to_cutoff > 0 and days_to_cutoff < 14:
            max_perishable = max(0.0, forecast_daily * max(days_to_cutoff, review_period_days))
            cap_val = analyzed_product.get("storage_capacity")
            if cap_val is not None:
                raw_reorder = min(raw_reorder, max(0.0, float(cap_val) - usable_stock))
            # Don't overbuy when existing stock already risks expiring!
            if days_remaining >= days_to_cutoff and usable_stock > 0:
                raw_reorder = 0.0
        recommended_qty = round(raw_reorder, 2)
    else:
        days_remaining = None
        stockout_date = None
        reorder_point = round(safety_stock, 2)
        target_stock = round(safety_stock, 2)
        recommended_qty = 0.0

    # =================================================================
    # PHASE 10 — Normalized 0–100 Stock Prioritization Engine
    # Weights: Stockout urgency 30%, Forecast demand 20%, Unmet 15%,
    # Lead-time risk 10%, Demand growth 10%, Gross margin 10%, Essential 5%
    # =================================================================
    if forecast_daily is None or forecast_daily <= 0:
        priority_score = 0
        priority_category = "No immediate purchase"
        reason = "No sales history recorded yet — enter sales or expected demand before ordering."
    else:
        f_urgency = max(0.0, min(1.0, (7.0 - (days_remaining or 0.0)) / 7.0))
        f_demand = max(0.0, min(1.0, forecast_daily / 25.0))
        f_unmet = max(0.0, min(1.0, total_unmet_all / 10.0))
        f_lead = max(0.0, min(1.0, lead_time / max((days_remaining or 0.1), 0.1))) if (days_remaining or 0) <= lead_time * 1.5 else 0.0
        f_growth = max(0.0, min(1.0, (demand_growth + 0.2) / 1.0))
        f_margin = max(0.0, min(1.0, margin_pct / 0.5))
        f_essential = 1.0 if is_essential else 0.25

        raw_score = (
            f_urgency * 30.0
            + f_demand * 20.0
            + f_unmet * 15.0
            + f_lead * 10.0
            + f_growth * 10.0
            + f_margin * 10.0
            + f_essential * 5.0
        )

        # Penalties
        penalty = 0.0
        penalty_note = ""
        if usable_stock > 0 and not analyzed_product.get("is_expired") and days_remaining is not None and days_remaining > days_to_cutoff:
            penalty += 35.0
            penalty_note = "Deprioritized: existing stock exceeds shelf cutoff (expiry risk)."
        elif days_remaining is not None and days_remaining > lead_time + review_period_days:
            penalty += 25.0
            penalty_note = f"Already stocked for {days_remaining:.1f} days — buy later."
        if incoming_qty > 0 and incoming_qty + usable_stock >= target_stock:
            penalty += 30.0
            penalty_note = "Sufficient confirmed stock already incoming."

        priority_score = int(max(0, min(100, round(raw_score - penalty))))
        if priority_score >= 80:
            priority_category = "Critical"
        elif priority_score >= 60:
            priority_category = "High"
        elif priority_score >= 40:
            priority_category = "Medium"
        elif priority_score >= 20:
            priority_category = "Low"
        else:
            priority_category = "No immediate purchase"

        if penalty_note:
            reason = penalty_note
        elif usable_stock <= 0:
            reason = f"{analyzed_product['name']} is OUT OF STOCK with forecast demand of {forecast_daily:.1f}/day. Immediate replenishment recommended."
        elif days_remaining is not None and days_remaining <= lead_time:
            reason = f"Only {usable_stock:g} {analyzed_product['unit']} left (~{days_remaining:.1f} days), daily demand {forecast_daily:.1f}, supplier lead time {lead_time}d. Reorder urgently."
        elif total_unmet_all > 0:
            reason = f"{total_unmet_all:g} unfulfilled customer request(s) recorded — boost stock to capture missed demand."
        else:
            reason = f"{days_remaining:.1f} days of stock remaining at {forecast_daily:.1f}/day velocity."

    return {
        "product_id": analyzed_product["id"],
        "product_name": analyzed_product["name"],
        "sku": analyzed_product.get("sku", ""),
        "batch_number": analyzed_product.get("batch_number", ""),
        "category": analyzed_product.get("category", ""),
        "unit": analyzed_product.get("unit", "pieces"),
        "supplier": analyzed_product.get("supplier") or "General Supplier",
        "current_stock": usable_stock,
        "incoming_stock": incoming_qty,
        "unit_cost": round(unit_cost, 2),
        "selling_price": round(selling_price, 2),
        "avg_7d_demand": avg_7d,
        "avg_30d_demand": avg_30d,
        "unfulfilled_demand": round(total_unmet_all, 2),
        "forecast_daily_demand": forecast_daily,
        "demand_growth_pct": round(demand_growth * 100, 1),
        "confidence": confidence,
        "formula": formula,
        "days_remaining": days_remaining,
        "expected_stockout_date": stockout_date,
        "lead_time_days": lead_time,
        "safety_stock": safety_stock,
        "reorder_point": reorder_point,
        "target_stock": target_stock,
        "recommended_qty": recommended_qty,
        "estimated_cost": round(recommended_qty * unit_cost, 2),
        "priority_score": priority_score,
        "priority_category": priority_category,
        "is_essential": is_essential,
        "is_expired": bool(analyzed_product.get("is_expired")),
        "days_to_cutoff": round(days_to_cutoff, 2),
        "reason": reason,
    }


# =====================================================================
# PHASE 11 — Smart Budget Allocation Algorithm (Explainable Greedy)
# Never exceeds available_budget; handles ₹0, small budgets & huge budgets
# =====================================================================
def allocate_purchase_budget(
    forecasts: list[dict[str, Any]],
    available_budget: float,
) -> dict[str, Any]:
    budget = round(max(0.0, float(available_budget)), 2)
    remaining = budget

    purchase_now: list[dict[str, Any]] = []
    purchase_later: list[dict[str, Any]] = []
    avoid_purchasing: list[dict[str, Any]] = []

    need_reorder = []
    for f in forecasts:
        if f["forecast_daily_demand"] is None or f["forecast_daily_demand"] <= 0:
            avoid_purchasing.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": "No sales history — avoid guessing quantities."})
        elif f["recommended_qty"] <= 0 or f["priority_category"] == "No immediate purchase":
            if f["current_stock"] > 0 and not f["is_expired"] and (f["days_remaining"] or 0) > f["days_to_cutoff"]:
                avoid_purchasing.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": "Expiry risk — existing stock exceeds cutoff."})
            else:
                purchase_later.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": f["reason"]})
        elif f["unit_cost"] <= 0:
            avoid_purchasing.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": "Missing purchase cost."})
        else:
            need_reorder.append(f)

    # Sort by priority score (essential & high urgency first, then value/urgency per rupee)
    need_reorder.sort(
        key=lambda x: (
            -int(x["priority_category"] == "Critical"),
            -x["priority_score"],
            -(x["priority_score"] / max(x["unit_cost"], 1.0)),
        )
    )

    if budget <= 0:
        for f in need_reorder:
            purchase_later.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": "Budget is ₹0 — no purchases scheduled."})
    else:
        # Allocate whole units greedily with diminishing share cap so one item doesn't eat 100% when essentials need cover
        for idx, f in enumerate(need_reorder):
            unit_cost = float(f["unit_cost"])
            req_qty = math.ceil(f["recommended_qty"])
            if unit_cost > remaining + 1e-9:
                purchase_later.append({
                    **f,
                    "allocated_qty": 0,
                    "allocated_cost": 0.0,
                    "bucket_reason": f"Insufficient remaining budget ({_fmt_inr(remaining)} left; needs {_fmt_inr(unit_cost)}/unit).",
                })
                continue
            max_by_budget = int(math.floor(remaining / unit_cost))
            # If other critical items remain, cap single item at 65% of budget unless it's the only urgent item
            remaining_urgent = sum(1 for other in need_reorder[idx + 1:] if other["priority_score"] >= 60)
            if remaining_urgent > 0 and max_by_budget * unit_cost > budget * 0.65:
                soft_cap = max(1, int(math.floor((budget * 0.65) / unit_cost)))
                alloc_qty = min(req_qty, max_by_budget, soft_cap)
            else:
                alloc_qty = min(req_qty, max_by_budget)

            if alloc_qty <= 0:
                purchase_later.append({**f, "allocated_qty": 0, "allocated_cost": 0.0, "bucket_reason": "Budget exhausted."})
                continue

            cost = round(alloc_qty * unit_cost, 2)
            remaining = round(max(0.0, remaining - cost), 2)
            purchase_now.append({
                **f,
                "allocated_qty": alloc_qty,
                "allocated_cost": cost,
                "bucket_reason": f["reason"],
            })

    total_recommended = round(sum(i["allocated_cost"] for i in purchase_now), 2)
    if budget == 0:
        explanation = "Your available budget is ₹0. No purchases are recommended until budget is allocated."
    elif not purchase_now:
        explanation = f"With {_fmt_inr(budget)}, no immediate purchases are required (either stock is sufficient, items cost more than remaining budget, or sales history is missing)."
    else:
        top_names = ", ".join(i["product_name"] for i in purchase_now[:3])
        explanation = f"With your {_fmt_inr(budget)} budget, prioritize {top_names}. Total plan uses {_fmt_inr(total_recommended)} leaving {_fmt_inr(remaining)} unspent."

    return {
        "available_budget": budget,
        "recommended_spend": total_recommended,
        "remaining_after_plan": remaining,
        "explanation": explanation,
        "purchase_now": purchase_now,
        "purchase_later": purchase_later,
        "avoid_purchasing": avoid_purchasing,
    }


# =====================================================================
# PHASE 12 — Multilingual Voice Intent & Indian Alias Extractor (EN/HI/TE)
# =====================================================================
SPOKEN_NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "ten": 10, "twenty": 20, "fifty": 50,
    "एक": 1, "दो": 2, "पांच": 5, "दस": 10, "बीस": 20, "पचास": 50,
    "ఒకటి": 1, "రెండు": 2, "ఐదు": 5, "పది": 10, "ఇరవై": 20, "రెండు వేల": 2000,
}


def parse_multilingual_voice(transcript: str, aliases: list[dict[str, Any]]) -> dict[str, Any]:
    """Extract product_name, quantity, unit, price, expiry_date, discount_percent across EN / HI / TE."""
    text = transcript.strip()
    lower = text.lower()

    matched_product = None
    m_of = re.search(
        r"(?:packets?|kg|kilograms?|litres?|liters?|bottles?|boxes?|pieces?|dozens?)\s+of\s+([a-zA-Z0-9\s]{2,32}?)(?:,|\s+at\s+|\s+\d|\s+expiry|\s+discount|$)",
        text,
        re.I,
    )
    if m_of:
        matched_product = m_of.group(1).strip()
    if not matched_product:
        for a in aliases:
            if a["alias"].lower() in lower:
                matched_product = a["canonical_name"].title()
                break
    if not matched_product:
        # Inflected Telugu/Hindi forms commonly produced by speech recognition
        for inflected, canon in (
            ("పాల", "Milk"), ("పాలు", "Milk"), ("బియ్యం", "Rice"), ("గుడ్లు", "Eggs"),
            ("బ్రెడ్", "Bread"), ("చక్కెర", "Sugar"), ("నూనె", "Cooking Oil"),
            ("दूध", "Milk"), ("चावल", "Rice"), ("अंडे", "Eggs"), ("चीनी", "Sugar"),
        ):
            if inflected in lower:
                matched_product = canon
                break

    qty = None
    qm = re.search(r"(\d+(?:\.\d+)?)\s*(?:packets?|kg|kilograms?|grams?|g\b|litres?|liters?|l\b|ml|bottles?|boxes?|pieces?|pcs|dozens?)", lower)
    if qm:
        qty = float(qm.group(1))
    else:
        nums = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", text)]
        if nums:
            qty = nums[0]
        else:
            for word, val in SPOKEN_NUMBERS.items():
                if word in lower:
                    qty = float(val)
                    break

    unit = "pieces"
    if re.search(r"\b(?:kg|kilograms?|kilo)\b|కిలో|किलो", lower):
        unit = "kg"
    elif re.search(r"\b(?:grams?|gm)\b|ग्राम", lower):
        unit = "g"
    elif re.search(r"\b(?:litres?|liters?|ltr)\b|लीटर|లీటర్", lower):
        unit = "litres"
    elif re.search(r"\bpackets?\b|पैकेट|ప్యాకెట్లు|ప్యాకెట్", lower):
        unit = "packets"
    elif re.search(r"\bbottles?\b|बोतल|బాటిల్", lower):
        unit = "bottles"
    elif re.search(r"\bbox(?:es)?\b|डिब्बा", lower):
        unit = "boxes"
    elif re.search(r"\bdozens?\b", lower):
        unit = "dozens"

    price = None
    pm = re.search(r"(?:at\s+|₹\s*|rs\.?\s*)(\d+(?:\.\d{1,2})?)", lower)
    if not pm:
        pm = re.search(r"(\d+(?:\.\d{1,2})?)\s*(?:rupees?|rs\.?|रुपए|రూపాయ)", lower)
    if pm:
        price = float(pm.group(1))

    discount = None
    dm = re.search(r"discount\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(?:percent|%)?", lower)
    if not dm:
        dm = re.search(r"(\d+(?:\.\d+)?)\s*(?:%|percent)\s*(?:discount|off)?", lower)
    if dm:
        discount = min(100.0, max(0.0, float(dm.group(1))))

    expiry_date = None
    em = re.search(r"(?:expir(?:y|es|ing)?|best\s*before)\s*(?:on|date)?\s*([A-Za-z0-9 ,/\-]{4,24})", text, re.I)
    if em:
        raw_exp = re.sub(r"(\d+)(st|nd|rd|th)\b", r"\1", em.group(1), flags=re.I)
        from app.ocr_engine import _extract_date_from_snippet
        parsed_d, _ = _extract_date_from_snippet(raw_exp)
        if parsed_d:
            expiry_date = parsed_d.isoformat()

    if any(k in lower for k in ("budget", "should i buy", "restocking", "బడ్జెట్", "ఏమి కొనాలి", "बजट")):
        return {
            "intent": "GENERATE_PURCHASE_PLAN",
            "navigate_to": "planner",
            "extracted": {"budget": price or qty},
            "missing_fields": [],
            "reply": f"Opening Smart Purchase Planner{f' for ₹{int(price or qty)}' if (price or qty) else ''}.",
        }
    if any(k in lower for k in ("asked for", "only ", "unmet", "unavailable", "request")):
        return {
            "intent": "RECORD_UNMET_DEMAND",
            "navigate_to": "requests",
            "extracted": {"product_name": matched_product, "requested_qty": qty},
            "missing_fields": [],
            "reply": "Opening Invisible Demand — please confirm before saving.",
        }
    if any(k in lower for k in ("sold", "sell ", "बिक्री", "बेचा", "అమ్మకాలు", "అమ్మాను")):
        return {
            "intent": "RECORD_SALE",
            "navigate_to": "sales",
            "extracted": {"product_name": matched_product, "quantity": qty},
            "missing_fields": [],
            "reply": f"Opening Record Sales{f' ({matched_product}, qty {qty:g})' if matched_product and qty else ''}. Please confirm before saving.",
        }
    if any(k in lower for k in ("add ", "increase ", "जोड़ो", "జోడించు", "కొత్త")):
        extracted = {
            "name": matched_product or "",
            "stock_qty": qty,
            "unit": unit,
            "original_price": price,
            "expiry_date": expiry_date,
            "discount_percent": discount if discount is not None else 0,
        }
        missing = []
        if not extracted["name"]:
            missing.append("Product Name")
        if extracted["original_price"] is None:
            missing.append("Cost per Unit (₹)")
        if extracted["stock_qty"] is None:
            missing.append("Stock Quantity")
        reply = (
            f"Pre-filled {extracted['name'] or 'product'} in the 5-field form."
            + (f" Missing: {', '.join(missing)}." if missing else " Please review and confirm Save.")
        )
        return {
            "intent": "ADD_PRODUCT",
            "navigate_to": "inventory",
            "open_product_form": True,
            "extracted": extracted,
            "missing_fields": missing,
            "reply": reply,
        }
    if any(k in lower for k in ("expir", "this week", "एक्सपायर", "గడువు")):
        return {"intent": "CHECK_EXPIRY", "navigate_to": "expiry", "extracted": {}, "missing_fields": [], "reply": "Opening Expiry & Waste Prevention."}
    if any(k in lower for k in ("reorder", "running out", "low stock", "inventory", "स्टॉक", "స్టాక్")):
        return {"intent": "CHECK_STOCK", "navigate_to": "inventory", "extracted": {}, "missing_fields": [], "reply": "Opening Inventory to review stock levels."}
    if any(k in lower for k in ("today", "sales", "revenue")):
        return {"intent": "SHOW_SALES", "navigate_to": "sales", "extracted": {}, "missing_fields": [], "reply": "Opening Sales Tracking."}
    return {"intent": "HELP", "navigate_to": None, "extracted": {}, "missing_fields": [], "reply": "Try: 'Add 20 packets of Amul Milk, 30 rupees each, expiry 5th January 2027, discount 10 percent', 'Show products expiring this week', or 'Which products should I reorder today?'"}


# =====================================================================
# PHASE 17 — Rule-Based KhanaBachao Business Assistant (Real DB Only)
# =====================================================================
def answer_business_question(
    question: str,
    *,
    kpis: dict[str, Any],
    forecasts: list[dict[str, Any]],
    budget: dict[str, Any],
    sales: list[dict[str, Any]],
    products: list[dict[str, Any]],
) -> dict[str, Any]:
    q = question.lower().strip()

    # Check if user asks "budget to ₹X"
    bm = re.search(r"(\d[\d,]*)", q)
    if "budget" in q and ("reduce" in q or "if i" in q or "with" in q) and bm:
        bval = float(bm.group(1).replace(",", ""))
        plan = allocate_purchase_budget(forecasts, bval)
        return {"answer": plan["explanation"], "type": "budget_simulation", "data": {"items": len(plan["purchase_now"]), "spend": plan["recommended_spend"]}}

    if any(k in q for k in ("buy today", "purchase", "should i buy", "reorder")):
        plan = allocate_purchase_budget(forecasts, budget["remaining_amount"])
        if not plan["purchase_now"]:
            return {"answer": plan["explanation"], "type": "purchase"}
        lines = "\n".join(f"• {i['product_name']}: buy {i['allocated_qty']} {i['unit']} ({_fmt_inr(i['allocated_cost'])})" for i in plan["purchase_now"][:5])
        return {"answer": f"{plan['explanation']}\n{lines}", "type": "purchase"}

    if any(k in q for k in ("remaining budget", "how much budget", "budget")):
        return {
            "answer": f"Allocated: {_fmt_inr(budget['allocated_amount'])} | Spent: {_fmt_inr(budget['spent_amount'])} | Reserved (pending POs): {_fmt_inr(budget['committed_amount'])} | Remaining: {_fmt_inr(budget['remaining_amount'])}.",
            "type": "budget",
        }

    if any(k in q for k in ("fastest", "top selling", "best selling")):
        totals: dict[str, float] = defaultdict(float)
        for s in sales:
            totals[s["product_name"]] += float(s["quantity_sold"])
        if not totals:
            return {"answer": "No sales recorded yet. Record sales to see top-selling products.", "type": "sales"}
        top = sorted(totals.items(), key=lambda x: -x[1])[:5]
        return {"answer": "Top selling products:\n" + "\n".join(f"• {n}: {q:g} sold" for n, q in top), "type": "sales"}

    if any(k in q for k in ("profit", "margin")):
        profits: dict[str, float] = defaultdict(float)
        for s in sales:
            profits[s["product_name"]] += float(s.get("gross_profit", 0))
        if not profits:
            return {"answer": "No sales recorded yet to calculate gross profit.", "type": "profit"}
        top = sorted(profits.items(), key=lambda x: -x[1])[:5]
        return {"answer": "Highest gross profit products:\n" + "\n".join(f"• {n}: {_fmt_inr(v)}" for n, v in top), "type": "profit"}

    if any(k in q for k in ("expir", "waste", "spoil")):
        exp = [p for p in products if p.get("is_expired") or (p.get("days_to_cutoff", 99) <= 7 and p.get("stock_qty", 0) > 0)]
        if not exp:
            return {"answer": "Great news — no products are expired or approaching cutoff within 7 days.", "type": "expiry"}
        lines_list = []
        for p in exp[:6]:
            tag = "EXPIRED" if p["is_expired"] else f"{p['days_to_cutoff']:.1f}d left"
            lines_list.append(f"• {p['name']} ({p['stock_qty']:g} {p['unit']}) — {tag}")
        lines = "\n".join(lines_list)
        return {"answer": f"Products needing expiry attention:\n{lines}", "type": "expiry"}

    if any(k in q for k in ("stop purchasing", "avoid", "overstock")):
        avoid = [f for f in forecasts if f["recommended_qty"] <= 0 and f["forecast_daily_demand"]]
        if not avoid:
            return {"answer": "No overstocked products flagged right now.", "type": "avoid"}
        lines = "\n".join(f"• {f['product_name']}: {f['reason']}" for f in avoid[:5])
        return {"answer": f"Hold off on purchasing:\n{lines}", "type": "avoid"}

    return {
        "answer": (
            f"Store Snapshot — {kpis.get('active_batches', 0)} active batches, "
            f"stock value {_fmt_inr(kpis.get('total_stock_value', 0))}, "
            f"remaining budget {_fmt_inr(budget['remaining_amount'])}.\n"
            "Try asking: 'What should I buy today?', 'Which products are selling fastest?', "
            "'Which products are likely to expire?', or 'What happens if I reduce my budget to ₹500?'"
        ),
        "type": "summary",
    }

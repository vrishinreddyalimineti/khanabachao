from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

from app.config import settings


MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

EXPIRY_KEYWORDS = (
    r"exp(?:iry|ires|iration)?",
    r"use\s*by",
    r"best\s*before",
    r"sell\s*by",
    r"b\.?b\.?d?\.?",
    r"e\.?d\.?",
    r"valid\s*(?:thru|until|to)",
)


def parse_cutoff_datetime(value: Optional[str], fallback_date: Optional[str] = None) -> datetime:
    """Parse sale_cutoff_at into a naive local-comparable datetime."""
    raw = (value or "").strip()
    if not raw and fallback_date:
        raw = f"{str(fallback_date)[:10]}T23:59"
    if not raw:
        return datetime.now().replace(hour=23, minute=59, second=0, microsecond=0)
    raw = raw.replace("Z", "")
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is not None:
            dt = dt.replace(tzinfo=None)
        return dt
    except ValueError:
        d = date.fromisoformat(raw[:10])
        return datetime(d.year, d.month, d.day, 23, 59, 0)


def parse_iso_date(value: str | date) -> date:
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def discount_demand_multiplier(discount_percent: float) -> float:
    """Price elasticity curve: 50% discount boosts sell-through by ~1.89x."""
    d = max(0.0, min(90.0, float(discount_percent))) / 100.0
    return 1.0 + 1.6 * d + 0.35 * (d ** 2)


def _format_inr(amount: float) -> str:
    return f"₹{amount:,.2f}"


def combine_sales_history(
    manual_history_7d: list[dict[str, Any]],
    recorded_sales: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], float, int]:
    """Combine manually entered 7-day daily entries with recorded POS sales without double-counting."""
    by_day: dict[str, dict[str, Any]] = {}

    for entry in manual_history_7d or []:
        if entry is None:
            continue
        units = entry.get("units_sold")
        if units is None or units == "":
            continue
        u = float(units)
        if u < 0:
            continue
        day_str = str(entry.get("date") or "")[:10]
        if not day_str:
            continue
        by_day[day_str] = {
            "date": day_str,
            "units_sold": round(u, 3),
            "source": "manual_history",
        }

    # Aggregate recorded sales per day and add on top of any manual entry for a distinct day
    pos_by_day: dict[str, float] = defaultdict(float)
    for s in recorded_sales or []:
        if s.get("is_sample"):
            # still include if caller passed sample rows explicitly
            pass
        dkey = str(s.get("sale_date") or "")[:10]
        if not dkey:
            continue
        pos_by_day[dkey] += float(s.get("quantity_sold", 0))

    for dkey, qty in pos_by_day.items():
        if dkey in by_day:
            # If user already entered manual history for that exact date, track both separately
            by_day[dkey]["units_sold"] = round(by_day[dkey]["units_sold"] + qty, 3)
            by_day[dkey]["source"] = "manual+recorded"
        else:
            by_day[dkey] = {
                "date": dkey,
                "units_sold": round(qty, 3),
                "source": "recorded_sale",
            }

    timeline = sorted(by_day.values(), key=lambda x: x["date"])
    total_units = round(sum(x["units_sold"] for x in timeline), 3)
    days_with_data = len(timeline)
    return timeline, total_units, days_with_data


def analyze_product(
    product: dict[str, Any],
    recorded_sales: Optional[list[dict[str, Any]]] = None,
    *,
    demand_multiplier: float = 1.0,
    override_discount_percent: Optional[float] = None,
    extra_shelf_days: int = 0,
    promo_boost: bool = False,
    now_dt: Optional[datetime] = None,
) -> dict[str, Any]:
    """Compute real forecast strictly from actual sales history & recorded sales."""
    now = now_dt or datetime.now()
    cutoff_dt = parse_cutoff_datetime(product.get("sale_cutoff_at"), product.get("expiry_date"))
    effective_cutoff = cutoff_dt + timedelta(days=extra_shelf_days)

    delta_seconds = (effective_cutoff - now).total_seconds()
    hours_to_cutoff = round(delta_seconds / 3600.0, 2)
    days_to_cutoff_exact = delta_seconds / 86400.0
    days_to_expiry = int(days_to_cutoff_exact) if delta_seconds < 0 else max(0, int(round(days_to_cutoff_exact)))
    is_expired = delta_seconds <= 0

    stock_qty = float(product.get("stock_qty", 0))
    original_price = float(product.get("original_price", product.get("current_price", 0)))
    current_price = float(product.get("current_price", original_price))
    cost_price = float(product.get("cost_price", round(original_price * 0.65, 2)))
    active_discount = (
        float(override_discount_percent)
        if override_discount_percent is not None
        else float(product.get("discount_percent", 0))
    )
    effective_price = round(original_price * (1.0 - active_discount / 100.0), 2)

    # Combine REAL sales data
    sales_timeline, total_sold_history, days_with_data = combine_sales_history(
        product.get("sales_history_7d") or [],
        recorded_sales or [],
    )
    has_sales_data = days_with_data > 0

    recommendations: list[dict[str, str]] = []
    suggested_discount = 0
    donation_eligible = False
    needs_7d_discount = False

    if is_expired:
        # Strict rule: NEVER generate discount or donation recommendations for expired batches!
        expiry_bucket = "expired"
        risk_level = "Expired"
        risk_score = 100
        avg_daily_sales = round(total_sold_history / days_with_data, 2) if has_sales_data else None
        effective_daily_sales = None
        projected_sales = 0.0 if stock_qty > 0 else 0.0
        estimated_unsold = stock_qty
        baseline_unsold = stock_qty
        predicted_waste_value = round(stock_qty * original_price, 2)
        waste_ratio = 1.0 if stock_qty > 0 else 0.0
        forecast_status = "Past sale cutoff (Expired)"
        forecast_calculation = {
            "has_data": has_sales_data,
            "days_with_data": days_with_data,
            "total_units_sold": total_sold_history,
            "avg_daily_sales": avg_daily_sales,
            "elasticity_multiplier": 1.0,
            "effective_daily_sales": None,
            "hours_to_cutoff": hours_to_cutoff,
            "days_to_cutoff": round(days_to_cutoff_exact, 2),
            "projected_sales": 0.0,
            "estimated_unsold": stock_qty,
            "formula_text": f"Sale cutoff passed ({cutoff_dt.strftime('%Y-%m-%d %H:%M')}). Remaining {stock_qty:g} {product.get('unit', 'units')} marked expired — no discount or donation recommendations generated.",
        }
        if stock_qty > 0:
            recommendations.append({
                "type": "remove",
                "title": "Remove Expired Batch from Shelf",
                "detail": f"Passed sale cutoff on {cutoff_dt.strftime('%d %b %Y, %I:%M %p')}. No discount or donation actions are allowed for expired stock.",
            })
    elif stock_qty <= 0:
        expiry_bucket = "cleared"
        risk_level = "Low"
        risk_score = 0
        avg_daily_sales = round(total_sold_history / days_with_data, 2) if has_sales_data else None
        effective_daily_sales = avg_daily_sales
        projected_sales = 0.0
        estimated_unsold = 0.0
        baseline_unsold = 0.0
        predicted_waste_value = 0.0
        waste_ratio = 0.0
        forecast_status = "Sold out / cleared"
        forecast_calculation = {
            "has_data": has_sales_data,
            "days_with_data": days_with_data,
            "total_units_sold": total_sold_history,
            "avg_daily_sales": avg_daily_sales,
            "elasticity_multiplier": 1.0,
            "effective_daily_sales": avg_daily_sales,
            "hours_to_cutoff": hours_to_cutoff,
            "days_to_cutoff": round(days_to_cutoff_exact, 2),
            "projected_sales": 0.0,
            "estimated_unsold": 0.0,
            "formula_text": "Stock quantity is 0 — no unsold risk remaining.",
        }
    elif not has_sales_data:
        # Strict rule: show "Not enough sales data" instead of inventing a forecast!
        if days_to_cutoff_exact <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD:
            expiry_bucket = "within_7_days"
        elif days_to_cutoff_exact <= 14:
            expiry_bucket = "within_14_days"
        else:
            expiry_bucket = "healthy"
        risk_level = "Insufficient Data"
        risk_score = 0
        avg_daily_sales = None
        effective_daily_sales = None
        projected_sales = None
        estimated_unsold = None
        baseline_unsold = None
        predicted_waste_value = None
        waste_ratio = None
        forecast_status = "Not enough sales data"
        forecast_calculation = {
            "has_data": False,
            "days_with_data": 0,
            "total_units_sold": 0.0,
            "avg_daily_sales": None,
            "elasticity_multiplier": 1.0,
            "effective_daily_sales": None,
            "hours_to_cutoff": hours_to_cutoff,
            "days_to_cutoff": round(days_to_cutoff_exact, 2),
            "projected_sales": None,
            "estimated_unsold": None,
            "formula_text": "Not enough sales data. Enter last 7 days of sales or record a sale to calculate a real forecast.",
        }
        recommendations.append({
            "type": "add_sales",
            "title": "Add Sales History to Unlock Forecast",
            "detail": "Record daily units sold for the last 7 days or log sales to compute estimated unsold quantity and tailored rescue plans.",
        })
    else:
        # REAL FORECAST from actual entries
        avg_daily_sales = round(total_sold_history / days_with_data, 2)
        elasticity = round(discount_demand_multiplier(active_discount), 3)
        promo_mult = 1.22 if promo_boost else 1.0
        effective_daily_sales = round(avg_daily_sales * demand_multiplier * elasticity * promo_mult, 2)

        remaining_window = max(0.0, days_to_cutoff_exact)
        baseline_proj = min(stock_qty, avg_daily_sales * demand_multiplier * remaining_window)
        baseline_unsold = round(max(0.0, stock_qty - baseline_proj), 2)

        projected_sales = round(min(stock_qty, effective_daily_sales * remaining_window), 2)
        estimated_unsold = round(max(0.0, stock_qty - projected_sales), 2)
        waste_ratio = round(estimated_unsold / max(stock_qty, 0.001), 3)
        predicted_waste_value = round(estimated_unsold * original_price, 2)

        urgency = max(0.0, min(1.0, (14.0 - days_to_cutoff_exact) / 14.0))
        value_factor = min(1.0, predicted_waste_value / 5000.0)
        risk_score = int(max(0, min(100, round(waste_ratio * 58.0 + urgency * 34.0 + value_factor * 8.0))))

        if risk_score >= 60 or (days_to_cutoff_exact <= 3 and estimated_unsold > 0) or (waste_ratio >= 0.45 and days_to_cutoff_exact <= 10):
            risk_level = "High"
        elif risk_score >= 30 or (days_to_cutoff_exact <= 7 and estimated_unsold > 0):
            risk_level = "Medium"
        else:
            risk_level = "Low"

        if days_to_cutoff_exact <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD:
            expiry_bucket = "within_7_days"
        elif days_to_cutoff_exact <= 14:
            expiry_bucket = "within_14_days"
        else:
            expiry_bucket = "healthy"

        forecast_status = "Forecast Ready"
        formula_parts = [
            f"Avg Daily Sales = {total_sold_history:g} ÷ {days_with_data} day(s) = {avg_daily_sales:g}/day",
        ]
        if active_discount > 0 or demand_multiplier != 1.0 or promo_boost:
            formula_parts.append(
                f"Adjusted Demand = {avg_daily_sales:g} × {elasticity:.2f} (discount elasticity) = {effective_daily_sales:g}/day"
            )
        formula_parts.append(
            f"Projected Sales = min({stock_qty:g}, {effective_daily_sales:g} × {remaining_window:.2f} days left) = {projected_sales:g}"
        )
        formula_parts.append(
            f"Estimated Unsold = max(0, {stock_qty:g} − {projected_sales:g}) = {estimated_unsold:g} {product.get('unit', 'units')}"
        )

        forecast_calculation = {
            "has_data": True,
            "days_with_data": days_with_data,
            "total_units_sold": total_sold_history,
            "avg_daily_sales": avg_daily_sales,
            "elasticity_multiplier": elasticity,
            "effective_daily_sales": effective_daily_sales,
            "hours_to_cutoff": hours_to_cutoff,
            "days_to_cutoff": round(days_to_cutoff_exact, 2),
            "projected_sales": projected_sales,
            "estimated_unsold": estimated_unsold,
            "formula_text": " → ".join(formula_parts),
        }

        needs_7d_discount = (
            days_to_cutoff_exact <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD
            and estimated_unsold > 0
            and active_discount < settings.AUTO_DISCOUNT_PERCENT
        )

        # Smart recommendations (ONLY for non-expired batches!)
        if days_to_cutoff_exact <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD and estimated_unsold > 0:
            suggested_discount = int(settings.AUTO_DISCOUNT_PERCENT)
            if active_discount < suggested_discount:
                new_p = original_price * (1 - suggested_discount / 100.0)
                recommendations.append({
                    "type": "discount",
                    "title": f"Propose {suggested_discount}% Discount ({_format_inr(original_price)} → {_format_inr(new_p)})",
                    "detail": f"Est. {estimated_unsold:g} {product.get('unit', 'units')} unsold before cutoff ({remaining_window:.1f}d left). Approve in Rescue Planner to publish Customer Deal.",
                })
            else:
                recommendations.append({
                    "type": "promo",
                    "title": f"{int(active_discount)}% Customer Deal Active",
                    "detail": f"Selling at {_format_inr(effective_price)} per {product.get('unit', 'unit')}. Move stock to eye-level clearance shelf.",
                })
        elif estimated_unsold > 0 and waste_ratio >= 0.25:
            suggested_discount = 25 if waste_ratio < 0.5 else 35
            recommendations.append({
                "type": "discount",
                "title": f"Early {suggested_discount}% Markdown Plan",
                "detail": f"Forecast estimates {estimated_unsold:g} unsold ({round(waste_ratio * 100)}%). Approve an early discount to clear stock smoothly.",
            })

        if days_to_cutoff_exact <= 10 and estimated_unsold > 0:
            recommendations.append({
                "type": "fefo",
                "title": "FEFO Front-Shelf Rotation",
                "detail": f"Place Batch {product.get('batch_number')} ahead of newer stock so it sells first.",
            })

        if 0 < days_to_cutoff_exact <= 5 and estimated_unsold >= 2:
            donation_eligible = True
            weight_kg = round(estimated_unsold * float(product.get("weight_kg", 0.5)), 2)
            est_meals = max(1, int(round(weight_kg * 2.2)))
            recommendations.append({
                "type": "donation",
                "title": f"Donation Assessment ({est_meals} Meals)",
                "detail": f"If unsold, donate ~{estimated_unsold:g} {product.get('unit', 'units')} ({weight_kg} kg) to avoid ~{round(weight_kg * 2.5, 1)} kg CO₂e.",
            })

        if not recommendations:
            recommendations.append({
                "type": "healthy",
                "title": "On Track to Sell Out",
                "detail": f"Real sales pace ({effective_daily_sales:g}/day) clears {stock_qty:g} {product.get('unit', 'units')} before cutoff.",
            })

    units_saved = (
        round(max(0.0, (baseline_unsold or 0.0) - (estimated_unsold or 0.0)), 2)
        if (has_sales_data and not is_expired and baseline_unsold is not None and estimated_unsold is not None)
        else 0.0
    )
    value_saved = round(units_saved * effective_price, 2)
    weight_at_risk = (
        round((estimated_unsold or 0.0) * float(product.get("weight_kg", 0.5)), 2)
        if (not is_expired and estimated_unsold is not None)
        else 0.0
    )

    out = dict(product)
    out.update({
        "sale_cutoff_at": cutoff_dt.strftime("%Y-%m-%dT%H:%M"),
        "expiry_date": cutoff_dt.date().isoformat(),
        "is_expired": is_expired,
        "hours_to_cutoff": hours_to_cutoff,
        "days_to_cutoff": round(days_to_cutoff_exact, 2),
        "days_to_expiry": days_to_expiry,
        "expiry_bucket": expiry_bucket,
        "has_sales_data": has_sales_data,
        "forecast_status": forecast_status,
        "sales_timeline": sales_timeline,
        "forecast_calculation": forecast_calculation,
        "avg_daily_sales": avg_daily_sales,
        "effective_daily_demand": effective_daily_sales,
        "projected_sales_before_expiry": projected_sales,
        "predicted_waste_units": estimated_unsold,
        "baseline_waste_units": baseline_unsold,
        "units_saved_by_discount": units_saved,
        "value_saved_by_discount": value_saved,
        "waste_ratio": waste_ratio,
        "predicted_waste_value": predicted_waste_value,
        "stock_value": round(stock_qty * current_price, 2),
        "original_price": round(original_price, 2),
        "current_price": round(current_price, 2),
        "effective_price": effective_price,
        "discount_percent": round(active_discount, 1),
        "risk_score": risk_score,
        "risk_level": risk_level,
        "suggested_discount_percent": suggested_discount,
        "needs_7d_discount": needs_7d_discount,
        "weight_at_risk_kg": weight_at_risk,
        "co2_at_risk_kg": round(weight_at_risk * 2.5, 2),
        "donation_eligible": donation_eligible,
        "estimated_meals": max(0, int(round(weight_at_risk * 2.2))) if donation_eligible else 0,
        "recommendations": recommendations,
        "primary_recommendation": recommendations[0]["title"] if recommendations else "No action needed",
    })
    return out


def build_forecast_series(analyzed_products: list[dict[str, Any]], days: int = 14) -> list[dict[str, Any]]:
    """Build 14-day chart series ONLY from products with real sales data (empty list if none)."""
    with_data = [p for p in analyzed_products if p.get("has_sales_data") and p.get("status") != "donated" and p.get("stock_qty", 0) > 0]
    if not with_data:
        return []
    today = date.today()
    series: list[dict[str, Any]] = []
    for offset in range(days):
        day = today + timedelta(days=offset)
        expiring_units = 0.0
        predicted_waste_units = 0.0
        projected_daily_sales = 0.0
        for p in with_data:
            if p["is_expired"]:
                continue
            dte = p["days_to_expiry"]
            if dte == offset:
                expiring_units += p["stock_qty"]
                predicted_waste_units += p["predicted_waste_units"] or 0.0
            if dte >= offset:
                projected_daily_sales += p["effective_daily_demand"] or 0.0
        series.append({
            "date": day.isoformat(),
            "label": day.strftime("%b %d"),
            "expiring_units": round(expiring_units, 2),
            "predicted_waste_units": round(predicted_waste_units, 2),
            "projected_sales_units": round(projected_daily_sales, 2),
        })
    return series


def run_what_if_simulation(
    products_with_sales: list[tuple[dict[str, Any], list[dict[str, Any]]]],
    demand_change_percent: float = 0.0,
    discount_percent: float = 0.0,
    extra_shelf_days: int = 0,
    promo_boost: bool = False,
    apply_discount_only_to_expiring: bool = True,
) -> dict[str, Any]:
    """Compare real baseline vs simulated scenario (only for non-expired batches with sales data)."""
    demand_mult = max(0.1, 1.0 + demand_change_percent / 100.0)
    eligible = []
    insufficient_data_count = 0

    for p, sales in products_with_sales:
        if p.get("status") == "donated" or float(p.get("stock_qty", 0)) <= 0:
            continue
        base_item = analyze_product(p, sales)
        if base_item["is_expired"]:
            continue
        if not base_item["has_sales_data"]:
            insufficient_data_count += 1
            continue
        eligible.append((p, sales, base_item))

    simulated = []
    for p, sales, base_item in eligible:
        if apply_discount_only_to_expiring and discount_percent > 0:
            chosen_disc = max(float(p.get("discount_percent", 0)), float(discount_percent))
        else:
            chosen_disc = float(discount_percent)
        sim_item = analyze_product(
            p,
            sales,
            demand_multiplier=demand_mult,
            override_discount_percent=chosen_disc,
            extra_shelf_days=extra_shelf_days,
            promo_boost=promo_boost,
        )
        simulated.append((base_item, sim_item))

    def summarize(items: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "total_waste_units": round(sum((i["predicted_waste_units"] or 0.0) for i in items), 2),
            "total_waste_value": round(sum((i["predicted_waste_value"] or 0.0) for i in items), 2),
            "high_risk_count": sum(1 for i in items if i["risk_level"] == "High"),
            "medium_risk_count": sum(1 for i in items if i["risk_level"] == "Medium"),
            "low_risk_count": sum(1 for i in items if i["risk_level"] == "Low"),
            "co2_at_risk_kg": round(sum(i["co2_at_risk_kg"] for i in items), 2),
        }

    base_summary = summarize([b for b, _ in simulated])
    sim_summary = summarize([s for _, s in simulated])
    waste_reduced = round(base_summary["total_waste_units"] - sim_summary["total_waste_units"], 2)
    value_saved = round(base_summary["total_waste_value"] - sim_summary["total_waste_value"], 2)
    pct = round((waste_reduced / base_summary["total_waste_units"]) * 100, 1) if base_summary["total_waste_units"] > 0 else 0.0

    item_comparisons = []
    for b, s in simulated:
        delta = round((b["predicted_waste_units"] or 0.0) - (s["predicted_waste_units"] or 0.0), 2)
        item_comparisons.append({
            "id": b["id"],
            "name": b["name"],
            "batch_number": b["batch_number"],
            "unit": b["unit"],
            "days_to_expiry": b["days_to_expiry"],
            "stock_qty": b["stock_qty"],
            "baseline_waste_units": b["predicted_waste_units"],
            "simulated_waste_units": s["predicted_waste_units"],
            "units_saved": delta,
            "baseline_risk": b["risk_level"],
            "simulated_risk": s["risk_level"],
        })

    return {
        "has_data": len(simulated) > 0,
        "insufficient_data_count": insufficient_data_count,
        "parameters": {
            "demand_change_percent": demand_change_percent,
            "discount_percent": discount_percent,
            "extra_shelf_days": extra_shelf_days,
            "promo_boost": promo_boost,
        },
        "baseline": base_summary,
        "simulated": sim_summary,
        "impact": {
            "waste_units_reduced": waste_reduced,
            "waste_value_saved": value_saved,
            "waste_reduction_percent": pct,
            "co2_avoided_kg": round(base_summary["co2_at_risk_kg"] - sim_summary["co2_at_risk_kg"], 2),
            "high_risk_reduced": base_summary["high_risk_count"] - sim_summary["high_risk_count"],
        },
        "items": sorted(item_comparisons, key=lambda x: (-x["units_saved"], x["days_to_expiry"])),
    }


def _safe_date(year: int, month: int, day: int) -> Optional[date]:
    if year < 100:
        year += 2000
    if not (2020 <= year <= 2040 and 1 <= month <= 12 and 1 <= day <= 31):
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def parse_expiry_from_ocr(raw_text: str) -> dict[str, Any]:
    text = re.sub(r"[ \t]+", " ", raw_text.replace("\r", "\n").replace("|", "/")).strip()
    lower = text.lower()
    candidates: list[tuple[int, date, str]] = []

    def kw_bonus(pos: int) -> int:
        window = lower[max(0, pos - 24):pos]
        if re.search(r"mfg|mfd|pkd|packed|prod", window):
            return -2
        for kw in EXPIRY_KEYWORDS:
            if re.search(kw, window):
                return 3
        return 0

    for m in re.finditer(r"\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b", text):
        d = _safe_date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if d:
            candidates.append((2 + kw_bonus(m.start()), d, m.group(0)))

    for m in re.finditer(r"\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b", text):
        a, b, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if a > 12 and b <= 12:
            d = _safe_date(y, b, a)
        elif b > 12 and a <= 12:
            d = _safe_date(y, a, b)
        else:
            d = _safe_date(y, b, a) or _safe_date(y, a, b)
        if d:
            candidates.append((1 + kw_bonus(m.start()), d, m.group(0)))

    mp = "|".join(MONTH_MAP.keys())
    for m in re.finditer(rf"\b(\d{{1,2}})\s*[-/. ]?\s*({mp})\.?\s*[-/., ]?\s*(\d{{2,4}})\b", lower):
        d = _safe_date(int(m.group(3)), MONTH_MAP[m.group(2)], int(m.group(1)))
        if d:
            candidates.append((3 + kw_bonus(m.start()), d, text[m.start():m.end()]))

    candidates.sort(key=lambda c: (c[0], c[1]), reverse=True)
    detected_date = candidates[0][1] if candidates else None
    barcode_match = re.search(r"\b(\d{8,14})\b", re.sub(r"(?<=\d)\s+(?=\d)", "", text))
    days_left = (detected_date - date.today()).days if detected_date else None
    triggers_7d = days_left is not None and 0 <= days_left <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD
    is_expired = days_left is not None and days_left < 0

    return {
        "raw_text": raw_text,
        "detected_expiry_date": detected_date.isoformat() if detected_date else None,
        "sale_cutoff_at": f"{detected_date.isoformat()}T23:59" if detected_date else None,
        "days_to_expiry": days_left,
        "detected_barcode": barcode_match.group(1) if barcode_match else None,
        "is_expired": is_expired,
        "triggers_7d_alert": triggers_7d,
        "auto_discount_percent": settings.AUTO_DISCOUNT_PERCENT if triggers_7d else 0,
        "confidence": round(0.88 if detected_date else 0.0, 2),
    }


def generate_campaign_copy(products: list[dict[str, Any]], store_name: str) -> dict[str, Any]:
    """Generate customer deal & donation copy strictly from real non-expired discounted/at-risk products."""
    eligible = [p for p in products if not p.get("is_expired") and p.get("stock_qty", 0) > 0]
    featured = [p for p in eligible if p.get("discount_percent", 0) > 0 or p.get("days_to_cutoff", 99) <= 7][:5]
    if not featured:
        return {
            "generated_at": datetime.now(timezone.utc).replace(tzinfo=None).isoformat() + "Z",
            "featured_count": 0,
            "campaigns": {
                "in_store_poster": "No eligible non-expired products for a clearance campaign yet. Add products and approve a rescue plan first.",
                "sms_flash_alert": "No active deals to broadcast yet.",
                "donation_manifest": "No eligible non-expired donation candidates yet.",
            },
        }
    lines = "\n".join(
        f"• {p['name']} ({p['stock_qty']:g} {p['unit']}) — {_format_inr(p['current_price'])} (was {_format_inr(p['original_price'])})"
        for p in featured
    )
    return {
        "generated_at": datetime.now(timezone.utc).replace(tzinfo=None).isoformat() + "Z",
        "featured_count": len(featured),
        "campaigns": {
            "in_store_poster": f"{store_name.upper()} — FRESH SAVINGS DEALS\n\n{lines}\n\nValid until sale cutoff while stocks last.",
            "sms_flash_alert": f"{store_name}: Fresh deals active now — " + ", ".join(f"{p['name']} at {_format_inr(p['current_price'])}" for p in featured[:3]) + "!",
            "donation_manifest": f"DONATION MANIFEST — {store_name} ({date.today().isoformat()})\n" + "\n".join(
                f"- {p['name']} | Batch {p['batch_number']} | {p['stock_qty']:g} {p['unit']} | Cutoff: {p['sale_cutoff_at']}"
                for p in featured
            ),
        },
    }


def interpret_voice_command(transcript: str, kpis: dict[str, Any]) -> dict[str, Any]:
    q = transcript.lower().strip()
    if any(w in q for w in ("deal", "customer")):
        return {"intent": "open_deals", "navigate_to": "deals", "action": None, "reply": "Opening Customer Deals."}
    if any(w in q for w in ("rescue", "plan", "donat")):
        return {"intent": "open_rescue", "navigate_to": "rescue", "action": None, "reply": "Opening Rescue Planner."}
    if any(w in q for w in ("scan", "ocr", "barcode")):
        return {"intent": "open_scanner", "navigate_to": "scanner", "action": None, "reply": "Opening Expiry & Barcode Scanner."}
    if any(w in q for w in ("add product", "new product", "inventory")):
        return {"intent": "open_inventory", "navigate_to": "inventory", "action": None, "reply": "Opening Inventory."}
    if any(w in q for w in ("sale", "sell")):
        return {"intent": "open_sales", "navigate_to": "sales", "action": None, "reply": "Opening Sales Tracking."}
    if any(w in q for w in ("simulat", "what if")):
        return {"intent": "open_simulator", "navigate_to": "simulator", "action": None, "reply": "Opening What-If Simulator."}
    if any(w in q for w in ("waste", "dashboard", "summary")):
        if kpis.get("total_products", 0) == 0:
            return {"intent": "empty", "navigate_to": "dashboard", "action": None, "reply": "No products yet. Add your first product to start tracking waste and forecasts."}
        return {
            "intent": "summary",
            "navigate_to": "dashboard",
            "action": None,
            "reply": f"You have {kpis.get('total_products', 0)} products tracked with {kpis.get('predicted_waste_units', 0)} estimated unsold units across batches that have sales history.",
        }
    return {"intent": "help", "navigate_to": None, "action": None, "reply": "Try saying: 'Open inventory', 'Open rescue planner', 'Open customer deals', 'Record sale', or 'Summary'."}

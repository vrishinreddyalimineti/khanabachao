from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Any, Optional

from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.ai_engine import (
    analyze_product,
    build_forecast_series,
    generate_campaign_copy,
    interpret_voice_command,
    parse_cutoff_datetime,
    parse_expiry_from_ocr,
    run_what_if_simulation,
)
from app.config import settings
from app.database import db
from app.notifier import dispatch_store_notification, get_provider_status
from app.schemas import (
    ConfirmDeleteSampleRequest,
    DiscountRequest,
    DonateRequest,
    LoginRequest,
    ProductCreate,
    ProductUpdate,
    RescuePlanCreate,
    SaleCreate,
    SalesHistoryUpdate,
    ScannerParseRequest,
    StoreUpdateRequest,
    VoiceCommandRequest,
    WhatIfRequest,
    RegisterRequest,
)
from app.security import create_access_token, hash_password, require_user, verify_password
from app.routes_extra import router as extra_router

app = FastAPI(
    title="KhanaBachao API",
    version="3.0.0",
    description="KhanaBachao — Smarter Stock. Less Waste. Better Business.",
)

app.include_router(extra_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS + ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds") + "Z"


def _fmt_inr(val: float) -> str:
    return f"₹{val:,.2f}"


def _store_id(user: dict[str, Any]) -> str:
    sid = user.get("store_id")
    if not sid:
        raise HTTPException(status_code=403, detail="No store associated with this account")
    return sid


def _notify_for_product(store_id: str, analyzed: dict[str, Any], *, trigger_type: str = "stock_expiry") -> list[dict[str, Any]]:
    """If product expiry OR stock is completing, create in-app alert + dispatch Email & SMS."""
    store = db.get_store(store_id)
    if not store:
        return []
    exp_days = int(store.get("alert_expiry_days") or 7)
    low_thresh = max(float(analyzed.get("min_stock_level") or 0), float(store.get("alert_low_stock_threshold") if store.get("alert_low_stock_threshold") is not None else 5))
    qty = float(analyzed.get("stock_qty") or 0)
    unit = analyzed.get("unit") or "units"
    name = analyzed.get("name") or "Product"
    batch = analyzed.get("batch_number") or ""
    reasons: list[str] = []
    severity = "warning"

    if analyzed.get("is_expired"):
        reasons.append(f"EXPIRED (cutoff {str(analyzed.get('expiry_date') or '')[:10]})")
        severity = "critical"
    elif float(analyzed.get("days_to_cutoff", 999)) <= exp_days and not str(analyzed.get("expiry_date") or "").startswith("2099"):
        reasons.append(f"expiring in {max(0, int(analyzed.get('days_to_expiry') or 0))} day(s) ({str(analyzed.get('expiry_date') or '')[:10]})")

    if qty <= 0:
        reasons.append("OUT OF STOCK (0 left)")
        severity = "critical"
    elif qty <= low_thresh:
        reasons.append(f"LOW STOCK ({qty:g} {unit} left, threshold {low_thresh:g})")

    if not reasons:
        return []

    subject = f"{name} (Batch {batch}) — {' & '.join(reasons)}"
    msg = (
        f"Store: {store['name']}\n"
        f"Product: {name} (Batch {batch})\n"
        f"Alert: {'; '.join(reasons)}.\n"
        f"Remaining stock: {qty:g} {unit}.\n"
        f"Expiry date: {str(analyzed.get('expiry_date') or 'N/A')[:10]}."
    )
    if trigger_type == "sale_recorded" and (qty <= low_thresh):
        db.create_alert(
            store_id=store_id,
            product_id=analyzed["id"],
            product_name=name,
            alert_type="low_stock",
            severity=severity,
            title=f"Stock Alert — {name}",
            message=f"Batch {batch} has {qty:g} {unit} left after sale. Please reorder soon.",
            recommended_action="Open Smart Purchase Planner to restock.",
        )
    return dispatch_store_notification(
        db,
        store,
        subject=subject,
        message=msg,
        product_id=analyzed["id"],
        product_name=name,
        trigger_type=trigger_type,
    )


def _analyzed_products_for_store(store_id: str) -> list[dict[str, Any]]:
    products = db.list_products(store_id)
    all_sales = db.list_sales(store_id, limit=2000)
    sales_by_product: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in all_sales:
        sales_by_product[s["product_id"]].append(s)
    return [analyze_product(p, sales_by_product.get(p["id"], [])) for p in products]


def _analyze_one(product: dict[str, Any], store_id: str) -> dict[str, Any]:
    sales = db.list_sales(store_id, product_id=product["id"], limit=500)
    return analyze_product(product, sales)


def _apply_discount_internal(
    product: dict[str, Any],
    store_id: str,
    discount_percent: float,
    *,
    reason: str = "Approved rescue plan",
    agent_name: str = "Rescue Planner",
) -> tuple[dict[str, Any], dict[str, Any]]:
    check = _analyze_one(product, store_id)
    if check["is_expired"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot apply a discount to an expired batch (past sale cutoff).",
        )
    orig = float(product["original_price"])
    new_price = round(orig * (1.0 - discount_percent / 100.0), 2)
    updated = db.update_product(
        product["id"],
        store_id,
        {
            "discount_percent": discount_percent,
            "current_price": new_price,
            "status": "discounted" if discount_percent > 0 else "active",
            "discount_applied_at": _now_iso() if discount_percent > 0 else None,
        },
    )
    analyzed = _analyze_one(updated, store_id)
    alert = db.create_alert(
        store_id=store_id,
        product_id=updated["id"],
        product_name=updated["name"],
        alert_type="expiry_7d_discount",
        severity="warning" if discount_percent > 0 else "info",
        title=f"{int(discount_percent)}% Customer Deal Active — {updated['name']}",
        message=(
            f"Batch {updated['batch_number']} price updated from {_fmt_inr(orig)} to {_fmt_inr(new_price)} "
            f"({int(discount_percent)}% OFF). {reason}."
        ),
        recommended_action="Feature on clearance shelf and Customer Deals page.",
    )
    db.log_agent_action(
        store_id=store_id,
        agent_name=agent_name,
        action_type="discount_applied",
        product_id=updated["id"],
        product_name=updated["name"],
        summary=f"Applied {int(discount_percent)}% off ({_fmt_inr(orig)} → {_fmt_inr(new_price)}) — {reason}.",
        details={"old_price": orig, "new_price": new_price, "discount_percent": discount_percent},
        impact_value=analyzed.get("value_saved_by_discount") or 0.0,
    )
    return analyzed, alert


def _compute_dashboard(store_id: str) -> dict[str, Any]:
    analyzed = _analyzed_products_for_store(store_id)
    sales = db.list_sales(store_id, limit=500)
    alerts = db.list_alerts(store_id, limit=100)
    donations = db.list_donations(store_id)
    rescue_plans = db.list_rescue_plans(store_id)

    active = [p for p in analyzed if p["status"] != "donated" and p["stock_qty"] > 0]
    non_expired = [p for p in active if not p["is_expired"]]
    with_forecast = [p for p in non_expired if p["has_sales_data"]]
    insufficient_data = [p for p in non_expired if not p["has_sales_data"]]

    total_stock_units = round(sum(p["stock_qty"] for p in active), 2)
    total_stock_value = round(sum(p["stock_value"] for p in active), 2)
    predicted_waste_units = round(sum((p["predicted_waste_units"] or 0.0) for p in with_forecast), 2)
    predicted_waste_value = round(sum((p["predicted_waste_value"] or 0.0) for p in with_forecast), 2)
    expired_count = sum(1 for p in active if p["is_expired"])
    within_7_days_count = sum(1 for p in non_expired if p["days_to_cutoff"] <= 7)
    discounted_count = sum(1 for p in non_expired if p["discount_percent"] > 0)
    high_risk_count = sum(1 for p in active if p["risk_level"] == "High")
    medium_risk_count = sum(1 for p in active if p["risk_level"] == "Medium")
    low_risk_count = sum(1 for p in active if p["risk_level"] == "Low")
    units_saved = round(sum((p["units_saved_by_discount"] or 0.0) for p in with_forecast), 2)
    revenue_rescued = round(sum((p["value_saved_by_discount"] or 0.0) for p in with_forecast), 2)
    co2_at_risk = round(sum(p["co2_at_risk_kg"] for p in with_forecast), 2)
    total_sales_revenue = round(sum(float(s["total_revenue"]) for s in sales), 2)
    total_units_sold = round(sum(float(s["quantity_sold"]) for s in sales), 2)
    unread_alerts = sum(1 for a in alerts if not a["is_read"])

    meals_donated = sum(int(d["estimated_meals"]) for d in donations)
    co2_saved_donations = round(sum(float(d["co2_avoided_kg"]) for d in donations), 2)
    approved_plans_count = sum(1 for rp in rescue_plans if rp["status"] == "approved")

    # Category breakdown strictly from real entries with forecast data
    cat_map: dict[str, dict[str, Any]] = defaultdict(
        lambda: {"category": "", "stock_units": 0.0, "waste_units": 0.0, "waste_value": 0.0, "stock_value": 0.0}
    )
    for p in active:
        c = p["category"]
        entry = cat_map[c]
        entry["category"] = c
        entry["stock_units"] = round(entry["stock_units"] + p["stock_qty"], 2)
        entry["stock_value"] = round(entry["stock_value"] + p["stock_value"], 2)
        if not p["is_expired"] and p["has_sales_data"]:
            entry["waste_units"] = round(entry["waste_units"] + (p["predicted_waste_units"] or 0.0), 2)
            entry["waste_value"] = round(entry["waste_value"] + (p["predicted_waste_value"] or 0.0), 2)

    # Sales trend strictly from actual sales rows
    sales_by_day: dict[str, dict[str, Any]] = defaultdict(lambda: {"date": "", "revenue": 0.0, "units": 0.0})
    for s in sales:
        dk = str(s["sale_date"])[:10]
        sales_by_day[dk]["date"] = dk
        sales_by_day[dk]["revenue"] = round(sales_by_day[dk]["revenue"] + float(s["total_revenue"]), 2)
        sales_by_day[dk]["units"] = round(sales_by_day[dk]["units"] + float(s["quantity_sold"]), 2)
    sales_trend = sorted(sales_by_day.values(), key=lambda x: x["date"])[-14:]
    for row in sales_trend:
        try:
            row["label"] = date.fromisoformat(row["date"]).strftime("%b %d")
        except Exception:
            row["label"] = row["date"]

    risk_dist = [
        {"name": "Low Risk", "value": low_risk_count, "color": "#10B981"},
        {"name": "Medium Risk", "value": medium_risk_count, "color": "#F59E0B"},
        {"name": "High Risk", "value": high_risk_count, "color": "#EF4444"},
        {"name": "Expired", "value": expired_count, "color": "#7F1D1D"},
        {"name": "No Sales Data", "value": len(insufficient_data), "color": "#94A3B8"},
    ]

    watchlist = sorted(
        active,
        key=lambda x: (-x["risk_score"], x["hours_to_cutoff"]),
    )[:8]

    return {
        "is_empty": len(analyzed) == 0,
        "kpis": {
            "total_products": len(analyzed),
            "active_batches": len(active),
            "total_stock_units": total_stock_units,
            "total_stock_value": total_stock_value,
            "has_forecast_data": len(with_forecast) > 0,
            "insufficient_data_count": len(insufficient_data),
            "predicted_waste_units": predicted_waste_units,
            "predicted_waste_value": predicted_waste_value,
            "expired_count": expired_count,
            "within_7_days_count": within_7_days_count,
            "needs_discount_count": sum(1 for p in with_forecast if p["needs_7d_discount"]),
            "discounted_count": discounted_count,
            "high_risk_count": high_risk_count,
            "medium_risk_count": medium_risk_count,
            "low_risk_count": low_risk_count,
            "units_saved": units_saved,
            "revenue_rescued": revenue_rescued,
            "co2_at_risk_kg": co2_at_risk,
            "total_sales_revenue": total_sales_revenue,
            "total_units_sold": total_units_sold,
            "meals_donated": meals_donated,
            "co2_saved_donations": co2_saved_donations,
            "approved_rescue_plans": approved_plans_count,
            "unread_alerts": unread_alerts,
        },
        "risk_distribution": [r for r in risk_dist if r["value"] > 0],
        "category_breakdown": sorted(cat_map.values(), key=lambda x: -x["waste_value"]),
        "forecast_14d": build_forecast_series(analyzed, days=14),
        "sales_trend": sales_trend,
        "high_risk_products": watchlist,
        "recent_alerts": alerts[:6],
        "currency": "INR",
    }


def _validate_dates(mfg_date: Optional[str], cutoff_at: str) -> None:
    if not mfg_date:
        return
    try:
        mfg = date.fromisoformat(str(mfg_date)[:10])
        cutoff = parse_cutoff_datetime(cutoff_at)
        if cutoff.date() < mfg:
            raise HTTPException(
                status_code=422,
                detail="Sale cutoff date cannot be earlier than the manufacturing date.",
            )
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid date format provided.")


# ============================================================
# Health & Sample Records Admin Check
# ============================================================
@app.get("/api/health")
def health_check() -> dict[str, Any]:
    db_file = Path(settings.SQLITE_PATH)
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": "3.0.0",
        "database": settings.active_db_label,
        "persistent_storage": bool(settings.supabase_enabled or str(db_file).startswith("/data")),
        "currency": "INR",
        "auto_discount_days": settings.AUTO_DISCOUNT_DAYS_THRESHOLD,
        "auto_discount_percent": settings.AUTO_DISCOUNT_PERCENT,
        "today": date.today().isoformat(),
    }


@app.get("/api/sample-records")
def get_sample_record_counts(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    counts = db.get_sample_counts()
    return {"counts": counts, "has_sample_records": sum(counts.values()) > 0}


@app.post("/api/sample-records/clear")
def clear_sample_records(
    payload: ConfirmDeleteSampleRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    if not payload.confirm:
        raise HTTPException(status_code=400, detail="Explicit confirmation required to delete sample records.")
    deleted = db.delete_sample_records()
    return {"cleared": True, "deleted": deleted}


# ============================================================
# Authentication & Store Profiles
# ============================================================
@app.post("/api/auth/login")
def login(payload: LoginRequest) -> dict[str, Any]:
    user = db.get_user_by_email(payload.email)
    if not user or not verify_password(payload.password, user.get("password_hash", "")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    store = db.get_store(user["store_id"]) if user.get("store_id") else None
    store_name = store["name"] if store else user.get("store_name", "My Store")
    token = create_access_token({
        "sub": user["id"],
        "store_id": user["store_id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user["full_name"],
        "store_name": store_name,
    })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "store_id": user["store_id"],
            "email": user["email"],
            "full_name": user["full_name"],
            "role": user["role"],
            "store_name": store_name,
            "store": store,
        },
    }


@app.post("/api/auth/register", status_code=201)
def register(payload: RegisterRequest) -> dict[str, Any]:
    clean_email = payload.email.strip().lower()
    if db.get_user_by_email(clean_email):
        raise HTTPException(status_code=400, detail="An account with this email already exists")
    store = db.create_store(
        payload.store_name,
        city=payload.city,
        store_type=payload.store_type,
        preferred_language=payload.preferred_language,
        default_budget=payload.default_budget,
        default_lead_time_days=payload.default_lead_time_days,
        review_period_days=payload.review_period_days,
    )
    # Default alert email to owner's email so notifications are ready immediately
    store = db.update_store(store["id"], {"alert_email": clean_email}) or store
    pw_hash = hash_password(payload.password)
    user = db.create_user(
        clean_email,
        payload.full_name,
        pw_hash,
        role="manager",
        store_name=store["name"],
        store_id=store["id"],
        city=payload.city,
        preferred_language=payload.preferred_language,
    )
    token = create_access_token({
        "sub": user["id"],
        "store_id": store["id"],
        "email": user["email"],
        "role": user["role"],
        "full_name": user["full_name"],
        "store_name": store["name"],
    })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "store_id": store["id"],
            "email": user["email"],
            "full_name": user["full_name"],
            "role": user["role"],
            "store_name": store["name"],
            "store": store,
        },
    }


@app.get("/api/auth/me")
def auth_me(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    fresh_user = db.get_user_by_email(user.get("email", "")) or user
    sid = fresh_user.get("store_id") or _store_id(user)
    store = db.get_store(sid)
    return {
        "user": {
            "id": fresh_user.get("id", user.get("sub")),
            "store_id": sid,
            "email": fresh_user.get("email", user.get("email")),
            "full_name": fresh_user.get("full_name", user.get("full_name")),
            "role": fresh_user.get("role", user.get("role")),
            "store": store,
            "store_name": store["name"] if store else fresh_user.get("store_name"),
        }
    }


@app.put("/api/store")
def update_store(payload: StoreUpdateRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    updated = db.update_store(_store_id(user), payload.model_dump(exclude_unset=True))
    return {"store": updated}


# ============================================================
# Dashboard (Store-scoped, Empty for New Stores)
# ============================================================
@app.get("/api/dashboard")
def get_dashboard(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _compute_dashboard(_store_id(user))


# ============================================================
# Inventory Management (Strictly Store-scoped)
# ============================================================
@app.get("/api/products")
def list_products(
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    risk: Optional[str] = Query(default=None),
    sort: str = Query(default="fefo"),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    items = _analyzed_products_for_store(sid)
    categories = sorted({p["category"] for p in items})
    if search:
        s = search.lower().strip()
        items = [
            p for p in items
            if s in p["name"].lower()
            or s in p["batch_number"].lower()
            or s in (p.get("sku") or "").lower()
            or s in (p.get("barcode") or "").lower()
        ]
    if category and category != "All":
        items = [p for p in items if p["category"].lower() == category.lower()]
    if risk and risk != "All":
        items = [p for p in items if p["risk_level"].lower() == risk.lower()]

    if sort == "fefo":
        items.sort(key=lambda x: x["hours_to_cutoff"])
    elif sort == "risk":
        items.sort(key=lambda x: (-x["risk_score"], x["hours_to_cutoff"]))
    elif sort == "waste":
        items.sort(key=lambda x: (-(x["predicted_waste_value"] or -1), x["hours_to_cutoff"]))
    elif sort == "name":
        items.sort(key=lambda x: x["name"].lower())

    return {"items": items, "total": len(items), "categories": categories}


@app.get("/api/products/{product_id}")
def get_product_detail(product_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    prod = db.get_product(product_id, sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    sales = db.list_sales(sid, product_id=product_id, limit=200)
    return {"product": analyze_product(prod, sales), "sales": sales}


@app.post("/api/products", status_code=201)
def create_product(payload: ProductCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    _validate_dates(payload.manufacturing_date, payload.sale_cutoff_at)
    data = payload.model_dump()
    # Prevent duplicate scans from creating duplicate batches for the same barcode + batch_number
    if data.get("barcode"):
        dup = db.find_duplicate_batch(sid, data["barcode"], data["batch_number"])
        if dup:
            raise HTTPException(
                status_code=409,
                detail=f"Batch '{data['batch_number']}' already exists for barcode '{data['barcode']}'. Select the existing batch or enter a different batch number.",
            )
    data["sales_history_7d"] = [
        e for e in data.get("sales_history_7d", [])
        if e.get("units_sold") is not None and e.get("date")
    ]
    created = db.create_product(sid, data, created_by=user["email"])
    # Remember permanent product details ONCE per barcode for this store!
    if data.get("barcode"):
        db.upsert_barcode_catalog(
            sid,
            data["barcode"],
            name=data["name"],
            category=data["category"],
            brand=data.get("brand") or "",
            unit=data.get("unit") or "pieces",
            package_size=data.get("package_size") or "",
            image_url=data.get("image_url") or "",
        )
    analyzed = _analyze_one(created, sid)

    if analyzed["is_expired"]:
        db.update_product(created["id"], sid, {"status": "expired"})
        db.create_alert(
            store_id=sid,
            product_id=created["id"],
            product_name=created["name"],
            alert_type="expired",
            severity="critical",
            title=f"Past Sale Cutoff — {created['name']}",
            message=f"Batch {created['batch_number']} is already past its sale cutoff ({analyzed['sale_cutoff_at']}). No discount or donation recommendation generated.",
            recommended_action="Remove from shelf and log shrinkage.",
        )
        analyzed = _analyze_one(db.get_product(created["id"], sid), sid)
    elif analyzed["has_sales_data"] and analyzed["needs_7d_discount"]:
        db.create_alert(
            store_id=sid,
            product_id=created["id"],
            product_name=created["name"],
            alert_type="high_waste_risk",
            severity="warning",
            title=f"Action Suggested — {created['name']} ({analyzed['days_to_expiry']}d left)",
            message=(
                f"Based on your entered sales history ({analyzed['avg_daily_sales']}/day), "
                f"est. {analyzed['predicted_waste_units']} {created['unit']} may remain unsold before cutoff."
            ),
            recommended_action="Review and approve a rescue plan in the Rescue Planner.",
        )

    deliveries = _notify_for_product(sid, analyzed, trigger_type="product_created")
    return {"product": analyzed, "notifications": deliveries}


@app.put("/api/products/{product_id}")
def update_product(
    product_id: str,
    payload: ProductUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    existing = db.get_product(product_id, sid)
    if not existing:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    updates = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if k != "sales_history_7d"}
    if payload.sales_history_7d is not None:
        updates["sales_history_7d"] = [
            e.model_dump() for e in payload.sales_history_7d
            if e.units_sold is not None and e.date
        ]
    new_mfg = updates.get("manufacturing_date", existing.get("manufacturing_date"))
    new_cutoff = updates.get("sale_cutoff_at", existing.get("sale_cutoff_at"))
    _validate_dates(new_mfg, new_cutoff)

    if "original_price" in updates or "discount_percent" in updates:
        orig = float(updates.get("original_price", existing["original_price"]))
        disc = float(updates.get("discount_percent", existing["discount_percent"]))
        updates["current_price"] = round(orig * (1.0 - disc / 100.0), 2)
        if existing.get("status") not in ("expired", "donated"):
            updates["status"] = "discounted" if disc > 0 else "active"
            if disc > 0 and not existing.get("discount_applied_at"):
                updates["discount_applied_at"] = _now_iso()
            elif disc == 0:
                updates["discount_applied_at"] = None

    updated = db.update_product(product_id, sid, updates)
    return {"product": _analyze_one(updated, sid)}


@app.post("/api/products/{product_id}/sales-history")
def update_sales_history(
    product_id: str,
    payload: SalesHistoryUpdate,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    existing = db.get_product(product_id, sid)
    if not existing:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    cleaned = [
        e.model_dump() for e in payload.sales_history_7d
        if e.units_sold is not None and e.date
    ]
    updated = db.update_product(product_id, sid, {"sales_history_7d": cleaned})
    analyzed = _analyze_one(updated, sid)
    return {"product": analyzed}


@app.delete("/api/products/{product_id}")
def delete_product(product_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    if not db.delete_product(product_id, sid):
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    return {"deleted": True, "id": product_id}


@app.get("/api/products/barcode/{barcode}")
def lookup_barcode(barcode: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    prod = db.get_product_by_barcode(barcode, sid)
    if not prod:
        raise HTTPException(status_code=404, detail=f"No product found in your store with barcode {barcode}")
    return {"product": _analyze_one(prod, sid)}


@app.post("/api/products/{product_id}/apply-discount")
def apply_discount(
    product_id: str,
    payload: DiscountRequest,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    existing = db.get_product(product_id, sid)
    if not existing:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    orig = float(existing["original_price"])
    new_price = round(orig * (1.0 - payload.discount_percent / 100.0), 2)
    cost = float(existing.get("cost_price") or 0)
    if payload.discount_percent > 0 and cost > 0 and new_price < cost:
        below_cost_warning = (
            f"Warning: Discounted price ({_fmt_inr(new_price)}) is below purchase cost ({_fmt_inr(cost)})."
        )
    else:
        below_cost_warning = None
    analyzed, alert = _apply_discount_internal(
        existing, sid, payload.discount_percent, reason=payload.reason, agent_name="Manager"
    )
    return {"product": analyzed, "alert": alert, "below_cost_warning": below_cost_warning}


@app.post("/api/products/{product_id}/donate")
def donate_product(
    product_id: str,
    payload: DonateRequest = DonateRequest(),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    existing = db.get_product(product_id, sid)
    if not existing:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    analyzed = _analyze_one(existing, sid)
    if analyzed["is_expired"]:
        raise HTTPException(status_code=400, detail="Expired batches cannot be donated.")
    qty = float(payload.quantity if payload.quantity is not None else existing["stock_qty"])
    if qty <= 0 or qty > existing["stock_qty"]:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid donation quantity. Available stock: {existing['stock_qty']:g} {existing['unit']}.",
        )
    weight_kg = round(qty * float(existing.get("weight_kg", 0.5)), 2)
    meals = max(1, int(round(weight_kg * 2.2)))
    co2 = round(weight_kg * 2.5, 2)
    value_inr = round(qty * float(existing["original_price"]), 2)
    remaining = round(existing["stock_qty"] - qty, 3)

    db.update_product(
        product_id,
        sid,
        {"stock_qty": remaining, "status": "donated" if remaining == 0 else existing["status"]},
    )
    donation = db.create_donation(
        sid,
        {
            "product_id": product_id,
            "product_name": existing["name"],
            "batch_number": existing["batch_number"],
            "partner_name": payload.partner_name,
            "quantity": qty,
            "unit": existing["unit"],
            "weight_kg": weight_kg,
            "estimated_meals": meals,
            "co2_avoided_kg": co2,
            "value_inr": value_inr,
            "donated_by": user["email"],
        },
    )
    db.create_alert(
        store_id=sid,
        product_id=product_id,
        product_name=existing["name"],
        alert_type="donation_opportunity",
        severity="success",
        title=f"Donation Logged — {meals} Meals ({existing['name']})",
        message=f"Donated {qty:g} {existing['unit']} to {payload.partner_name} ({weight_kg} kg, {co2} kg CO₂e avoided).",
        recommended_action="View receipt in Donations & Rescue Planner.",
    )
    db.log_agent_action(
        store_id=sid,
        agent_name="Ecosystem Agent",
        action_type="donation_completed",
        product_id=product_id,
        product_name=existing["name"],
        summary=f"Donated {qty:g} {existing['unit']} ({meals} meals) to {payload.partner_name}.",
        details={"donation_id": donation["id"], "co2_avoided_kg": co2},
        impact_value=value_inr,
    )
    return {"donation": donation, "meals_rescued": meals, "co2_avoided_kg": co2}


# ============================================================
# Sales Tracking (Prevents > stock and > cutoff sales!)
# ============================================================
@app.get("/api/sales")
def list_sales(
    limit: int = Query(default=200, le=500),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    sid = _store_id(user)
    sales = db.list_sales(sid, limit=limit)
    return {
        "items": sales,
        "total_revenue": round(sum(float(s["total_revenue"]) for s in sales), 2),
        "total_units": round(sum(float(s["quantity_sold"]) for s in sales), 2),
    }


@app.post("/api/sales", status_code=201)
def record_sale(payload: SaleCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    product = db.get_product(payload.product_id, sid)
    if not product:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")

    sale_dt = parse_cutoff_datetime(payload.sold_at) if payload.sold_at else datetime.now()
    cutoff_dt = parse_cutoff_datetime(product.get("sale_cutoff_at"), product.get("expiry_date"))

    if sale_dt > cutoff_dt:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot record sale after the sale cutoff ({cutoff_dt.strftime('%d %b %Y, %I:%M %p')}).",
        )
    if payload.quantity_sold > product["stock_qty"]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot sell {payload.quantity_sold:g} {product['unit']} — only {product['stock_qty']:g} available in stock.",
        )

    new_stock = round(product["stock_qty"] - payload.quantity_sold, 3)
    db.update_product(
        product["id"],
        sid,
        {
            "stock_qty": new_stock,
            "status": "cleared" if new_stock == 0 else product["status"],
        },
    )
    sale = db.create_sale(
        sid,
        {
            "product_id": product["id"],
            "product_name": product["name"],
            "sku": product["sku"],
            "batch_number": product["batch_number"],
            "quantity_sold": payload.quantity_sold,
            "unit_price": product["current_price"],
            "discount_percent": product["discount_percent"],
            "sold_by": user["email"],
            "sale_date": sale_dt.date().isoformat(),
            "sold_at": sale_dt.strftime("%Y-%m-%dT%H:%M:%S"),
        },
    )
    updated_product = _analyze_one(db.get_product(product["id"], sid), sid)
    deliveries = _notify_for_product(sid, updated_product, trigger_type="sale_recorded")
    return {"sale": sale, "product": updated_product, "notifications": deliveries}


@app.post("/api/sales/checkout", status_code=201)
def checkout_sales(payload: dict[str, Any], user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """Atomic multi-item barcode POS checkout (Stock Output + parallel sales/revenue/profit calculation)."""
    sid = _store_id(user)
    raw_items = payload.get("items") or []
    if not raw_items:
        raise HTTPException(status_code=400, detail="Checkout cart is empty.")

    # Phase 1: Validate every line BEFORE deducting any stock!
    validated = []
    now_dt = datetime.now()
    for idx, it in enumerate(raw_items, start=1):
        pid = str(it.get("product_id") or "").strip()
        qty = float(it.get("quantity_sold") or 0)
        if not pid or qty <= 0:
            raise HTTPException(status_code=400, detail=f"Line {idx}: invalid product or quantity.")
        prod = db.get_product(pid, sid)
        if not prod:
            raise HTTPException(status_code=404, detail=f"Line {idx}: product batch not found.")
        cutoff_dt = parse_cutoff_datetime(prod.get("sale_cutoff_at"), prod.get("expiry_date"))
        if now_dt > cutoff_dt:
            raise HTTPException(status_code=400, detail=f"Cannot sell '{prod['name']}' — batch expired ({cutoff_dt.strftime('%d %b %Y')}).")
        if qty > float(prod["stock_qty"]):
            raise HTTPException(status_code=400, detail=f"Only {prod['stock_qty']:g} {prod['unit']} left for '{prod['name']}'.")
        validated.append((prod, qty))

    # Phase 2: Deduct stock, record sale, calculate revenue, discount savings, gross profit & trigger low-stock alerts
    sales_out = []
    notifications_out = []
    total_revenue = 0.0
    total_discount_savings = 0.0
    total_gross_profit = 0.0
    total_units = 0.0

    for prod, qty in validated:
        new_stock = round(float(prod["stock_qty"]) - qty, 3)
        db.update_product(
            prod["id"],
            sid,
            {"stock_qty": new_stock, "status": "cleared" if new_stock == 0 else prod["status"]},
        )
        sale = db.create_sale(
            sid,
            {
                "product_id": prod["id"],
                "product_name": prod["name"],
                "sku": prod["sku"],
                "batch_number": prod["batch_number"],
                "quantity_sold": qty,
                "unit_price": prod["current_price"],
                "discount_percent": prod["discount_percent"],
                "sold_by": user["email"],
                "sale_date": now_dt.date().isoformat(),
                "sold_at": now_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            },
        )
        sales_out.append(sale)
        line_rev = round(qty * float(prod["current_price"]), 2)
        line_orig = round(qty * float(prod["original_price"]), 2)
        line_cost = round(qty * float(prod.get("cost_price") or 0), 2)
        total_revenue = round(total_revenue + line_rev, 2)
        total_discount_savings = round(total_discount_savings + max(0.0, line_orig - line_rev), 2)
        total_gross_profit = round(total_gross_profit + (line_rev - line_cost), 2)
        total_units = round(total_units + qty, 3)

        updated_p = _analyze_one(db.get_product(prod["id"], sid), sid)
        notifications_out.extend(_notify_for_product(sid, updated_p, trigger_type="sale_recorded"))

    return {
        "receipt": {
            "receipt_id": f"KB-{now_dt.strftime('%Y%m%d%H%M%S')}",
            "items_count": len(sales_out),
            "total_units": total_units,
            "total_revenue": total_revenue,
            "total_discount_savings": total_discount_savings,
            "estimated_gross_profit": total_gross_profit,
            "sold_at": now_dt.strftime("%Y-%m-%dT%H:%M:%S"),
        },
        "sales": sales_out,
        "notifications": notifications_out,
    }


# ============================================================
# Rescue Planner, Customer Deals & Donations
# ============================================================
@app.get("/api/rescue-plans")
def get_rescue_plans(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    plans = db.list_rescue_plans(sid)
    analyzed = _analyzed_products_for_store(sid)

    # Only generate suggestions for NON-EXPIRED batches with stock > 0 and real sales data!
    candidates = [
        p for p in analyzed
        if not p["is_expired"]
        and p["stock_qty"] > 0
        and p["status"] != "donated"
        and p["has_sales_data"]
        and ((p["predicted_waste_units"] or 0) > 0 or p["days_to_cutoff"] <= 7)
    ]
    candidates.sort(key=lambda x: (-x["risk_score"], x["hours_to_cutoff"]))
    donations = db.list_donations(sid)
    return {"plans": plans, "candidates": candidates, "donations": donations}


@app.post("/api/rescue-plans", status_code=201)
def create_rescue_plan(payload: RescuePlanCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    prod = db.get_product(payload.product_id, sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product batch not found in your store")
    analyzed = _analyze_one(prod, sid)
    if analyzed["is_expired"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot create a discount or donation rescue plan for an expired batch.",
        )
    if payload.plan_type not in ("discount", "donation", "fefo"):
        raise HTTPException(status_code=400, detail="plan_type must be 'discount', 'donation', or 'fefo'")

    target_qty = float(payload.target_qty if payload.target_qty is not None else (analyzed["predicted_waste_units"] or prod["stock_qty"]))
    orig_price = float(prod["original_price"])
    deal_price = round(orig_price * (1.0 - payload.discount_percent / 100.0), 2) if payload.plan_type == "discount" else orig_price
    weight_kg = round(target_qty * float(prod.get("weight_kg", 0.5)), 2)
    est_meals = max(1, int(round(weight_kg * 2.2))) if payload.plan_type == "donation" else 0
    est_saved = round(target_qty * deal_price, 2) if payload.plan_type == "discount" else round(target_qty * orig_price, 2)

    plan = db.create_rescue_plan(
        sid,
        {
            "product_id": prod["id"],
            "product_name": prod["name"],
            "batch_number": prod["batch_number"],
            "plan_type": payload.plan_type,
            "discount_percent": payload.discount_percent,
            "target_qty": target_qty,
            "original_price": orig_price,
            "deal_price": deal_price,
            "estimated_value_saved": est_saved,
            "estimated_meals": est_meals,
            "partner_name": payload.partner_name or ("FreshBridge Community Food Bank" if payload.plan_type == "donation" else ""),
            "notes": payload.notes,
            "status": "proposed",
        },
    )
    return {"plan": plan}


@app.post("/api/rescue-plans/{plan_id}/approve")
def approve_rescue_plan(plan_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    plan = db.get_rescue_plan(plan_id, sid)
    if not plan:
        raise HTTPException(status_code=404, detail="Rescue plan not found in your store")
    if plan["status"] == "approved":
        return {"plan": plan, "message": "Already approved"}

    prod = db.get_product(plan["product_id"], sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product batch no longer exists")
    analyzed = _analyze_one(prod, sid)
    if analyzed["is_expired"]:
        raise HTTPException(
            status_code=400,
            detail="Cannot approve discount or donation plan — batch has passed its sale cutoff.",
        )

    if plan["plan_type"] == "discount":
        _apply_discount_internal(
            prod,
            sid,
            float(plan["discount_percent"] or 50),
            reason=f"Approved Rescue Plan ({plan['id'][:8]})",
            agent_name="Rescue Planner",
        )
    elif plan["plan_type"] == "donation":
        qty = min(float(prod["stock_qty"]), float(plan["target_qty"] or prod["stock_qty"]))
        if qty <= 0:
            raise HTTPException(status_code=400, detail="No stock remaining to donate")
        weight_kg = round(qty * float(prod.get("weight_kg", 0.5)), 2)
        meals = max(1, int(round(weight_kg * 2.2)))
        co2 = round(weight_kg * 2.5, 2)
        rem = round(prod["stock_qty"] - qty, 3)
        db.update_product(prod["id"], sid, {"stock_qty": rem, "status": "donated" if rem == 0 else prod["status"]})
        db.create_donation(
            sid,
            {
                "product_id": prod["id"],
                "product_name": prod["name"],
                "batch_number": prod["batch_number"],
                "partner_name": plan["partner_name"] or "FreshBridge Community Food Bank",
                "quantity": qty,
                "unit": prod["unit"],
                "weight_kg": weight_kg,
                "estimated_meals": meals,
                "co2_avoided_kg": co2,
                "value_inr": round(qty * float(prod["original_price"]), 2),
                "donated_by": user["email"],
            },
        )
    else:
        db.create_alert(
            store_id=sid,
            product_id=prod["id"],
            product_name=prod["name"],
            alert_type="fefo_rotation",
            severity="info",
            title=f"FEFO Rotation Approved — {prod['name']}",
            message=f"Move Batch {prod['batch_number']} to front shelf before newer deliveries.",
            recommended_action="Complete shelf restocking.",
        )

    updated_plan = db.update_rescue_plan(
        plan_id,
        sid,
        {"status": "approved", "approved_by": user["email"], "approved_at": _now_iso()},
    )
    return {"plan": updated_plan}


@app.post("/api/rescue-plans/{plan_id}/reject")
def reject_rescue_plan(plan_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    updated = db.update_rescue_plan(plan_id, sid, {"status": "rejected"})
    if not updated:
        raise HTTPException(status_code=404, detail="Rescue plan not found in your store")
    return {"plan": updated}


@app.get("/api/deals")
def list_customer_deals(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    analyzed = _analyzed_products_for_store(sid)
    # Only live, non-expired, in-stock discounted items!
    deals = [
        p for p in analyzed
        if not p["is_expired"] and p["stock_qty"] > 0 and p["discount_percent"] > 0
    ]
    deals.sort(key=lambda x: x["hours_to_cutoff"])
    return {"items": deals, "total": len(deals)}


@app.get("/api/donations")
def list_donations(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    items = db.list_donations(sid)
    return {
        "items": items,
        "total_meals": sum(int(i["estimated_meals"]) for i in items),
        "total_co2_kg": round(sum(float(i["co2_avoided_kg"]) for i in items), 2),
        "total_value_inr": round(sum(float(i["value_inr"]) for i in items), 2),
    }


# ============================================================
# Expiry Monitoring, Alerts, Simulator, Scanner, Agents, Voice
# ============================================================
@app.get("/api/expiry")
def get_expiry_monitor(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    analyzed = [p for p in _analyzed_products_for_store(sid) if p["status"] != "donated" and p["stock_qty"] > 0]
    analyzed.sort(key=lambda x: x["hours_to_cutoff"])
    expired = [p for p in analyzed if p["is_expired"]]
    within_7 = [p for p in analyzed if not p["is_expired"] and p["days_to_cutoff"] <= 7]
    within_14 = [p for p in analyzed if not p["is_expired"] and 7 < p["days_to_cutoff"] <= 14]
    healthy = [p for p in analyzed if not p["is_expired"] and p["days_to_cutoff"] > 14]
    return {
        "expired": expired,
        "within_7_days": within_7,
        "within_14_days": within_14,
        "healthy": healthy,
        "counts": {
            "expired": len(expired),
            "within_7_days": len(within_7),
            "within_14_days": len(within_14),
            "healthy": len(healthy),
            "pending_50_discount": sum(1 for p in within_7 if p["has_sales_data"] and p["needs_7d_discount"]),
        },
        "policy": {"alert_days_before_expiry": 7, "auto_discount_percent": 50},
    }


@app.get("/api/alerts")
def list_alerts(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    alerts = db.list_alerts(sid, limit=150)
    return {"items": alerts, "unread_count": sum(1 for a in alerts if not a["is_read"]), "total": len(alerts)}


@app.get("/api/alerts/settings")
def get_alert_settings(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    store = db.get_store(sid)
    return {
        "providers": get_provider_status(),
        "store": store,
        "deliveries": db.list_notification_deliveries(sid, limit=40),
    }


@app.post("/api/alerts/check-and-notify")
def check_and_notify_all(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """Scan all active products for completing expiry OR low/empty stock and dispatch Email + SMS digest."""
    sid = _store_id(user)
    store = db.get_store(sid)
    exp_days = int((store or {}).get("alert_expiry_days") or 7)
    store_low = float((store or {}).get("alert_low_stock_threshold") if (store or {}).get("alert_low_stock_threshold") is not None else 5)
    items = _analyzed_products_for_store(sid)
    flagged = []
    for p in items:
        if p.get("status") == "donated":
            continue
        low_thresh = max(float(p.get("min_stock_level") or 0), store_low)
        reasons = []
        if p.get("is_expired"):
            reasons.append("EXPIRED")
        elif float(p.get("days_to_cutoff", 999)) <= exp_days and not str(p.get("expiry_date") or "").startswith("2099"):
            reasons.append(f"expires in {max(0, int(p.get('days_to_expiry') or 0))}d")
        if float(p.get("stock_qty") or 0) <= 0:
            reasons.append("OUT OF STOCK")
        elif float(p.get("stock_qty") or 0) <= low_thresh:
            reasons.append(f"low stock ({p['stock_qty']:g} {p['unit']})")
        if reasons:
            flagged.append(f"- {p['name']} (Batch {p['batch_number']}): {', '.join(reasons)}")

    if not flagged:
        return {"flagged_count": 0, "deliveries": [], "message": "All products are healthy — no expiry or low-stock alerts to send."}

    subject = f"{len(flagged)} product(s) need expiry or stock attention"
    body = f"KhanaBachao Alert Digest for {store['name']}:\n" + "\n".join(flagged[:15])
    db.create_alert(
        store_id=sid,
        product_id=None,
        product_name="Store Digest",
        alert_type="expiry_stock_digest",
        severity="warning",
        title=subject,
        message="\n".join(flagged[:8]),
        recommended_action="Review Inventory and Smart Purchase Planner.",
    )
    deliveries = dispatch_store_notification(db, store, subject=subject, message=body, trigger_type="manual_digest")
    return {"flagged_count": len(flagged), "flagged": flagged, "deliveries": deliveries}


@app.post("/api/alerts/test-delivery")
def test_alert_delivery(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    store = db.get_store(sid)
    deliveries = dispatch_store_notification(
        db,
        store,
        subject="Test Alert — KhanaBachao Notifications Active",
        message=f"This is a test expiry & low-stock alert for {store['name']}.",
        trigger_type="test",
    )
    if not deliveries:
        return {
            "deliveries": [],
            "providers": get_provider_status(),
            "message": "Enter an alert email and/or mobile number in Store Settings first.",
        }
    return {"deliveries": deliveries, "providers": get_provider_status()}


@app.post("/api/alerts/{alert_id}/read")
def read_alert(alert_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    if not db.mark_alert_read(alert_id, _store_id(user)):
        raise HTTPException(status_code=404, detail="Alert not found")
    return {"marked_read": True}


@app.post("/api/alerts/read-all")
def read_all_alerts(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"marked_read_count": db.mark_all_alerts_read(_store_id(user))}


@app.post("/api/alerts/run-sweep")
def run_sweep(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    discounted = []
    for p in db.list_products(sid):
        if p["status"] == "donated" or p["stock_qty"] <= 0:
            continue
        a = _analyze_one(p, sid)
        if a["is_expired"]:
            continue  # Never discount expired batches!
        if a["days_to_cutoff"] <= settings.AUTO_DISCOUNT_DAYS_THRESHOLD and p["discount_percent"] < 50:
            if p.get("auto_discount_enabled", True):
                upd, _ = _apply_discount_internal(
                    p, sid, 50.0, reason="7-day pre-cutoff auto-50% rule", agent_name="Autonomous Agent"
                )
                discounted.append({"id": upd["id"], "name": upd["name"], "new_price": upd["current_price"]})
    return {"newly_discounted_count": len(discounted), "newly_discounted": discounted}


@app.post("/api/simulator/what-if")
def simulator_what_if(payload: WhatIfRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    prods = db.list_products(sid)
    sales = db.list_sales(sid, limit=2000)
    by_p: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in sales:
        by_p[s["product_id"]].append(s)
    return run_what_if_simulation(
        [(p, by_p.get(p["id"], [])) for p in prods],
        demand_change_percent=payload.demand_change_percent,
        discount_percent=payload.discount_percent,
        extra_shelf_days=payload.extra_shelf_days,
        promo_boost=payload.promo_boost,
        apply_discount_only_to_expiring=payload.apply_discount_only_to_expiring,
    )


@app.post("/api/scanner/parse-expiry")
def scanner_parse_expiry(payload: ScannerParseRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    parsed = parse_expiry_from_ocr(payload.ocr_text)
    if payload.expiry_date_override:
        d = date.fromisoformat(payload.expiry_date_override[:10])
        days_left = (d - date.today()).days
        parsed["detected_expiry_date"] = d.isoformat()
        parsed["sale_cutoff_at"] = f"{d.isoformat()}T23:59"
        parsed["days_to_expiry"] = days_left
        parsed["is_expired"] = days_left < 0
        parsed["triggers_7d_alert"] = 0 <= days_left <= 7
        parsed["confidence"] = 0.99

    matched = None
    if payload.product_id:
        matched = db.get_product(payload.product_id, sid)
    elif payload.barcode or parsed.get("detected_barcode"):
        matched = db.get_product_by_barcode(payload.barcode or parsed["detected_barcode"], sid)

    action_taken = "parsed_only"
    updated_analyzed = None
    if matched and parsed.get("sale_cutoff_at"):
        matched = db.update_product(matched["id"], sid, {"sale_cutoff_at": parsed["sale_cutoff_at"]})
        if parsed["is_expired"]:
            db.update_product(matched["id"], sid, {"status": "expired"})
            updated_analyzed = _analyze_one(db.get_product(matched["id"], sid), sid)
            action_taken = "flagged_expired"
        elif parsed["triggers_7d_alert"] and payload.auto_apply_discount:
            updated_analyzed, _ = _apply_discount_internal(
                matched, sid, 50.0, reason="OCR Scanner 7-day rule", agent_name="Voice & Vision AI"
            )
            action_taken = "auto_discounted_50"
        else:
            updated_analyzed = _analyze_one(matched, sid)
            action_taken = "matched_healthy"
    return {"parsed": parsed, "matched": matched is not None, "action_taken": action_taken, "product": updated_analyzed}


@app.get("/api/agents/overview")
def agents_overview(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    analyzed = _analyzed_products_for_store(sid)
    active = [p for p in analyzed if not p["is_expired"] and p["stock_qty"] > 0]
    actions = db.list_agent_actions(sid, limit=30)
    donations = db.list_donations(sid)
    return {
        "agents": [
            {"name": "Predictive Agent", "status": "Active" if active else "Awaiting Data", "metric_label": "Batches w/ Forecast", "metric_value": str(sum(1 for p in active if p["has_sales_data"]))},
            {"name": "Autonomous Agent", "status": "Active", "metric_label": "Active Deals", "metric_value": str(sum(1 for p in active if p["discount_percent"] > 0))},
            {"name": "Ecosystem Agent", "status": "Active", "metric_label": "Meals Donated", "metric_value": str(sum(int(d["estimated_meals"]) for d in donations))},
        ],
        "audit_log": actions,
    }


@app.post("/api/agents/generative/campaign")
def run_campaign(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _store_id(user)
    analyzed = _analyzed_products_for_store(sid)
    return generate_campaign_copy(analyzed, user.get("store_name", "My Store"))


@app.post("/api/voice/command")
def voice_command(payload: VoiceCommandRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    kpis = _compute_dashboard(_store_id(user))["kpis"]
    return interpret_voice_command(payload.transcript, kpis)


# Serve built React SPA when present (for single-container HTTPS deployment)
_STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
if _STATIC_DIR.is_dir():
    _assets = _STATIC_DIR / "assets"
    if _assets.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = _STATIC_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        index_file = _STATIC_DIR / "index.html"
        if index_file.is_file():
            return FileResponse(str(index_file))
        raise HTTPException(status_code=404, detail="Frontend bundle not found")

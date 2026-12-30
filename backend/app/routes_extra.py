from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.ai_engine import analyze_product
from app.config import settings
from app.ocr_engine import parse_gs1_barcode, parse_indian_packaging_ocr
from app.database import db
from app.intelligence import (
    allocate_purchase_budget,
    answer_business_question,
    compute_demand_and_priority,
    parse_multilingual_voice,
)
from app.schemas import (
    AddStockRequest,
    AssistantQueryRequest,
    BudgetSetRequest,
    CustomerRequestCreate,
    ImportCSVRequest,
    PurchaseOrderCreate,
    PurchasePlanRequest,
    ReceivePOItemRequest,
    SupplierCreate,
    VerificationCreate,
    VoiceCommandRequest,
    WasteRecordCreate,
)
from app.security import require_user

router = APIRouter()


def _sid(user: dict[str, Any]) -> str:
    sid = user.get("store_id")
    if not sid:
        raise HTTPException(status_code=403, detail="No store linked to account")
    return sid


def _build_forecasts(store_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    store = db.get_store(store_id)
    review_days = int(store.get("review_period_days", 7)) if store else 7
    products = db.list_products(store_id)
    sales = db.list_sales(store_id, limit=2000)
    requests = db.list_customer_requests(store_id)
    orders = db.list_purchase_orders(store_id)

    sales_by_p: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in sales:
        sales_by_p[s["product_id"]].append(s)

    unmet_by_p: dict[str, list[dict[str, Any]]] = defaultdict(list)
    unmet_by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in requests:
        if r.get("product_id"):
            unmet_by_p[r["product_id"]].append(r)
        unmet_by_name[r["product_name"].strip().lower()].append(r)

    # Calculate incoming confirmed stock from approved / partially received POs
    incoming_by_p: dict[str, float] = defaultdict(float)
    for o in orders:
        if o["status"] in ("approved", "partially_received"):
            for it in o.get("items", []):
                rem = max(0.0, float(it["ordered_qty"]) - float(it["received_qty"]))
                incoming_by_p[it["product_id"]] += rem

    analyzed_list = []
    forecasts = []
    for p in products:
        p_sales = sales_by_p.get(p["id"], [])
        a = analyze_product(p, p_sales)
        analyzed_list.append(a)
        p_unmet = unmet_by_p.get(p["id"], []) or unmet_by_name.get(p["name"].strip().lower(), [])
        f = compute_demand_and_priority(
            a,
            sales_rows=p_sales,
            unmet_rows=p_unmet,
            incoming_qty=round(incoming_by_p.get(p["id"], 0.0), 3),
            review_period_days=review_days,
        )
        forecasts.append(f)

    forecasts.sort(key=lambda x: (-x["priority_score"], x["days_remaining"] if x["days_remaining"] is not None else 999))
    return analyzed_list, forecasts, sales


# ---------- Stock Movements & Add Stock ----------
@router.get("/api/movements")
def list_movements(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"items": db.list_movements(_sid(user))}


@router.post("/api/products/{product_id}/add-stock")
def add_stock(product_id: str, payload: AddStockRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    prod = db.get_product(product_id, sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    new_qty = round(float(prod["stock_qty"]) + float(payload.quantity), 3)
    updated = db.update_product(product_id, sid, {"stock_qty": new_qty})
    db.log_movement(sid, product_id, prod["name"], prod["batch_number"], "purchase_received", payload.quantity, new_qty, payload.reason, user["email"])
    db.log_agent_action(store_id=sid, agent_name="Inventory", action_type="add_stock", product_id=product_id, product_name=prod["name"], summary=f"Added {payload.quantity:g} {prod['unit']} — {payload.reason}.")
    return {"product": updated}


# ---------- Invisible Demand / Customer Requests ----------
@router.get("/api/requests")
def list_requests(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    items = db.list_customer_requests(_sid(user))
    by_name: dict[str, dict[str, Any]] = defaultdict(lambda: {"product_name": "", "unfulfilled_qty": 0.0, "missed_revenue": 0.0, "count": 0})
    for r in items:
        k = r["product_name"].strip().lower()
        e = by_name[k]
        e["product_name"] = r["product_name"]
        e["unfulfilled_qty"] = round(e["unfulfilled_qty"] + float(r["unfulfilled_qty"]), 2)
        e["missed_revenue"] = round(e["missed_revenue"] + float(r["estimated_missed_revenue"]), 2)
        e["count"] += 1
    return {
        "items": items,
        "total_unmet_units": round(sum(float(r["unfulfilled_qty"]) for r in items), 2),
        "estimated_missed_revenue": round(sum(float(r["estimated_missed_revenue"]) for r in items), 2),
        "top_unavailable": sorted(by_name.values(), key=lambda x: -x["unfulfilled_qty"])[:8],
    }


@router.post("/api/requests", status_code=201)
def create_request(payload: CustomerRequestCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    if payload.fulfilled_qty > payload.requested_qty:
        raise HTTPException(status_code=422, detail="Fulfilled quantity cannot exceed requested quantity.")
    price = payload.estimated_unit_price
    if payload.product_id:
        p = db.get_product(payload.product_id, sid)
        if p and price <= 0:
            price = float(p["original_price"])
    rec = db.create_customer_request(
        sid,
        {
            "product_id": payload.product_id,
            "product_name": payload.product_name,
            "requested_qty": payload.requested_qty,
            "fulfilled_qty": payload.fulfilled_qty,
            "estimated_unit_price": price,
            "reason": payload.reason,
            "recorded_by": user["email"],
        },
    )
    db.log_agent_action(store_id=sid, agent_name="Invisible Demand", action_type="unmet_request", product_id=payload.product_id, product_name=payload.product_name, summary=f"Recorded unmet demand: {rec['unfulfilled_qty']:g} of {payload.product_name} (est. missed ₹{rec['estimated_missed_revenue']:,.2f}).")
    return {"request": rec}


@router.delete("/api/requests/{request_id}")
def delete_request(request_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    with db._conn() as conn:
        cur = conn.execute("DELETE FROM customer_requests WHERE id = ? AND store_id = ?", (request_id, sid))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Customer request not found")
    return {"deleted": True}


# ---------- Automatic Barcode Product Data Lookup (Store DB -> Open Food Facts) ----------
@router.get("/api/ocr/status")
def ocr_status(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {
        "tesseract_enabled": True,
        "gemini_vision_enabled": bool(settings.GEMINI_API_KEY),
    }


@router.post("/api/ocr/vision")
def ocr_gemini_vision(payload: dict[str, Any], user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """Optional server-side Gemini Vision OCR for difficult printed Indian packaging labels.
    API key stays strictly server-side (GEMINI_API_KEY). Falls back cleanly to Tesseract.js if unset/failed.
    """
    if not settings.GEMINI_API_KEY:
        return {
            "enabled": False,
            "fallback_to_tesseract": True,
            "message": "Gemini Vision is not configured on the server (GEMINI_API_KEY unset). Using built-in Tesseract.js OCR.",
        }

    raw_b64 = str(payload.get("image_base64") or "").strip()
    mime_type = str(payload.get("mime_type") or "image/jpeg").strip()
    if not raw_b64:
        raise HTTPException(status_code=400, detail="image_base64 is required.")
    if "," in raw_b64 and raw_b64.startswith("data:"):
        header, raw_b64 = raw_b64.split(",", 1)
        mm = re.search(r"data:([^;]+);base64", header)
        if mm:
            mime_type = mm.group(1)

    prompt = (
        "You are reading an Indian retail food/grocery packaging label photo. "
        "Transcribe ALL visible printed text accurately, especially MFG, MFD, PKD, EXP, "
        "USE BY, BEST BEFORE, duration phrases like 'Best before 6 months from packing date', "
        "MRP, Batch No, Lot No, and Net Weight. Do NOT guess, invent, or fabricate any missing values."
    )
    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={settings.GEMINI_API_KEY}"
    body = {
        "contents": [{
            "parts": [
                {"text": prompt},
                {"inline_data": {"mime_type": mime_type, "data": raw_b64}},
            ]
        }],
        "generationConfig": {"temperature": 0.0, "maxOutputTokens": 400},
    }
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(endpoint, json=body)
        if resp.status_code != 200:
            return {
                "enabled": True,
                "fallback_to_tesseract": True,
                "message": f"Gemini Vision returned HTTP {resp.status_code}. Falling back to Tesseract.js OCR.",
            }
        data = resp.json()
        candidates = data.get("candidates") or []
        parts = (((candidates[0] if candidates else {}).get("content") or {}).get("parts") or [])
        raw_text = "\n".join(str(p.get("text") or "") for p in parts).strip()
        if not raw_text:
            return {
                "enabled": True,
                "fallback_to_tesseract": True,
                "message": "Gemini Vision returned no readable text. Falling back to Tesseract.js OCR.",
            }
        parsed = parse_indian_packaging_ocr(raw_text)
        gs1 = parse_gs1_barcode(raw_text)
        if gs1:
            parsed["gs1"] = gs1
        parsed["engine"] = "gemini_vision"
        parsed["enabled"] = True
        parsed["fallback_to_tesseract"] = False
        return parsed
    except Exception as exc:
        return {
            "enabled": True,
            "fallback_to_tesseract": True,
            "message": f"Gemini Vision request failed ({exc}). Falling back to Tesseract.js OCR.",
        }


@router.post("/api/ocr/parse-label")
def ocr_parse_label(payload: dict[str, Any], user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    raw_text = str(payload.get("raw_text") or "")
    gs1 = parse_gs1_barcode(raw_text)
    parsed = parse_indian_packaging_ocr(raw_text)
    if gs1:
        parsed["gs1"] = gs1
        if gs1.get("expiry_date") and not parsed.get("expiry_date"):
            parsed["expiry_date"] = gs1["expiry_date"]
            parsed["expiry_source"] = "gs1_barcode"
            parsed["confidence"] = 0.99
            parsed["needs_confirmation"] = False
        if gs1.get("manufacturing_date") and not parsed.get("manufacturing_date"):
            parsed["manufacturing_date"] = gs1["manufacturing_date"]
        if gs1.get("batch_number") and not parsed.get("batch_number"):
            parsed["batch_number"] = gs1["batch_number"]
    return parsed


@router.get("/api/products/suggest")
def suggest_products(q: str = "", user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    ql = q.strip().lower()
    seen: dict[str, dict[str, Any]] = {}
    for p in db.list_products(sid):
        key = p["name"].lower()
        if not ql or ql in key or ql in (p.get("brand") or "").lower():
            if key not in seen:
                seen[key] = {
                    "id": p["id"],
                    "name": p["name"],
                    "category": p["category"],
                    "brand": p.get("brand", ""),
                    "unit": p["unit"],
                    "barcode": p.get("barcode", ""),
                    "package_size": p.get("package_size", ""),
                    "image_url": p.get("image_url", ""),
                    "original_price": p["original_price"],
                    "cost_price": p["cost_price"],
                    "stock_qty": p["stock_qty"],
                    "source": "inventory",
                }
    with db._conn() as conn:
        cat_rows = conn.execute("SELECT * FROM store_barcode_catalog WHERE store_id = ?", (sid,)).fetchall()
    for c in cat_rows:
        key = c["name"].lower()
        if (not ql or ql in key or ql in (c["brand"] or "").lower()) and key not in seen:
            seen[key] = {
                "id": None,
                "name": c["name"],
                "category": c["category"],
                "brand": c["brand"] or "",
                "unit": c["unit"] or "pieces",
                "barcode": c["barcode"],
                "package_size": c["package_size"] or "",
                "image_url": c["image_url"] or "",
                "source": "catalog",
            }
    return {"items": list(seen.values())[:10]}


@router.post("/api/products/bulk-save", status_code=201)
def bulk_save_rapid_scan(payload: dict[str, Any], user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    """Save Rapid Scan queue items, grouping identical items ONLY when barcode + batch + expiry match."""
    sid = _sid(user)
    raw_items = payload.get("items") or []
    if not raw_items:
        raise HTTPException(status_code=400, detail="No scanned items to save.")

    saved = []
    errors = []
    for idx, it in enumerate(raw_items, start=1):
        try:
            name = str(it.get("name") or "").strip()
            price = float(it.get("original_price") or 0)
            qty = float(it.get("stock_qty") or 0)
            if not name or price <= 0 or qty < 0:
                raise ValueError("Missing name, invalid price, or negative qty")
            disc = float(it.get("discount_percent") or 0)
            if disc < 0 or disc > 100:
                raise ValueError("Discount must be between 0 and 100")
            barcode = str(it.get("barcode") or "").strip()
            exp_raw = str(it.get("sale_cutoff_at") or it.get("expiry_date") or "").strip()
            if not exp_raw:
                # Support products without expiry date internally (far future marker flagged in UI)
                cutoff = "2099-12-31T23:59"
            elif len(exp_raw) == 10:
                cutoff = f"{exp_raw}T23:59"
            else:
                cutoff = exp_raw
            batch = str(it.get("batch_number") or f"RS-{cutoff[:10].replace('-', '')}-{idx}").strip().upper()
            merge_id = str(it.get("merge_product_id") or "").strip()

            # Explicit confirmed merge into existing batch (prevents accidental duplicate batches!)
            if merge_id:
                existing_p = db.get_product(merge_id, sid)
                if existing_p:
                    new_q = round(float(existing_p["stock_qty"]) + qty, 3)
                    updated = db.update_product(existing_p["id"], sid, {"stock_qty": new_q})
                    db.log_movement(sid, existing_p["id"], existing_p["name"], existing_p["batch_number"], "purchase_received", qty, new_q, "Rapid Scan confirmed batch increment", user["email"])
                    saved.append(updated)
                    continue

            # Group ONLY if same barcode + same batch + same expiry date!
            dup = db.find_duplicate_batch(sid, barcode, batch) if barcode else None
            if dup and str(dup.get("expiry_date", ""))[:10] == cutoff[:10]:
                new_q = round(float(dup["stock_qty"]) + qty, 3)
                updated = db.update_product(dup["id"], sid, {"stock_qty": new_q})
                db.log_movement(sid, dup["id"], dup["name"], dup["batch_number"], "purchase_received", qty, new_q, "Rapid Scan batch merge", user["email"])
                saved.append(updated)
            else:
                # Separate batch for different expiry date!
                data = {
                    "name": name,
                    "brand": str(it.get("brand") or ""),
                    "category": str(it.get("category") or "Packaged Goods"),
                    "unit": str(it.get("unit") or "pieces"),
                    "package_size": str(it.get("package_size") or ""),
                    "image_url": str(it.get("image_url") or ""),
                    "barcode": barcode,
                    "batch_number": batch,
                    "stock_qty": qty,
                    "original_price": price,
                    "cost_price": float(it["cost_price"]) if it.get("cost_price") not in (None, "") else round(price * 0.72, 2),
                    "discount_percent": disc,
                    "sale_cutoff_at": cutoff,
                    "manufacturing_date": it.get("manufacturing_date") or None,
                    "storage_location": str(it.get("storage_location") or ""),
                }
                created = db.create_product(sid, data, created_by=user["email"])
                if barcode:
                    db.upsert_barcode_catalog(
                        sid, barcode, name=name, category=data["category"],
                        brand=data["brand"], unit=data["unit"],
                        package_size=data["package_size"], image_url=data["image_url"],
                    )
                saved.append(created)
        except Exception as exc:
            errors.append({"index": idx, "error": str(exc)})

    return {"saved_count": len(saved), "saved": saved, "errors": errors}


def _extract_off_nutrition(p: dict[str, Any]) -> dict[str, Any]:
    """Extract only actually-present Open Food Facts nutritional fields — never fabricate missing values."""
    nm = p.get("nutriments") or {}
    out: dict[str, Any] = {}
    grade = (p.get("nutriscore_grade") or "").strip().upper()
    if grade in ("A", "B", "C", "D", "E"):
        out["nutriscore"] = grade
    for out_key, src_keys in [
        ("energy_kcal", ("energy-kcal_100g", "energy-kcal")),
        ("protein_g", ("proteins_100g", "proteins")),
        ("carbs_g", ("carbohydrates_100g", "carbohydrates")),
        ("fat_g", ("fat_100g", "fat")),
        ("sugars_g", ("sugars_100g", "sugars")),
        ("salt_g", ("salt_100g", "salt")),
    ]:
        for sk in src_keys:
            val = nm.get(sk)
            if isinstance(val, (int, float)):
                out[out_key] = round(float(val), 1)
                break
    ingredients = (p.get("ingredients_text_en") or p.get("ingredients_text") or "").strip()
    if ingredients:
        out["ingredients"] = ingredients[:220]
    return out


def _attach_gs1(autofill: dict[str, Any], gs1: dict[str, Any] | None) -> dict[str, Any]:
    if not gs1:
        return autofill
    if gs1.get("expiry_date"):
        autofill["expiry_date"] = gs1["expiry_date"]
    if gs1.get("manufacturing_date"):
        autofill["manufacturing_date"] = gs1["manufacturing_date"]
    if gs1.get("batch_number"):
        autofill["batch_number"] = gs1["batch_number"]
    return autofill


@router.get("/api/barcode/lookup/{barcode}")
def smart_barcode_lookup(barcode: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    gs1 = parse_gs1_barcode(barcode)
    code = gs1["barcode"] if (gs1 and gs1.get("barcode")) else ("".join(ch for ch in barcode.strip() if ch.isdigit()) or barcode.strip())
    if not code or len(code) < 4:
        raise HTTPException(status_code=400, detail="Enter a valid barcode (at least 4 digits).")

    # 1. Check logged-in store's existing inventory batches first
    matches = db.list_products_by_barcode(code, sid)
    if matches:
        all_sales = db.list_sales(sid, limit=1000)
        sales_by_p: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for s in all_sales:
            sales_by_p[s["product_id"]].append(s)
        analyzed_batches = [analyze_product(m, sales_by_p.get(m["id"], [])) for m in matches]
        first = analyzed_batches[0]
        saved = db.get_barcode_catalog(sid, code) or {}
        autofill = _attach_gs1({
            "barcode": code,
            "name": saved.get("name") or first["name"],
            "brand": saved.get("brand") or first.get("brand", ""),
            "category": saved.get("category") or first["category"],
            "unit": saved.get("unit") or first["unit"],
            "package_size": saved.get("package_size") or first.get("package_size", ""),
            "image_url": saved.get("image_url") or first.get("image_url", ""),
        }, gs1)
        return {
            "source": "store_inventory",
            "found": True,
            "barcode": code,
            "gs1": gs1,
            "product": first,
            "existing_batches": analyzed_batches,
            # Only permanent product fields + GS1 encoded values — NEVER invent qty, price, dates, or sales!
            "autofill": autofill,
        }

    # 2. Check this store's remembered one-time manual barcode catalog (even if previous batch sold out/deleted)
    saved = db.get_barcode_catalog(sid, code)
    if saved:
        autofill = _attach_gs1({
            "barcode": code,
            "name": saved["name"],
            "brand": saved.get("brand", ""),
            "category": saved["category"],
            "unit": saved.get("unit") or "pieces",
            "package_size": saved.get("package_size", ""),
            "image_url": saved.get("image_url", ""),
        }, gs1)
        return {
            "source": "store_catalog",
            "found": True,
            "barcode": code,
            "gs1": gs1,
            "product": None,
            "existing_batches": [],
            "external": {
                "name": saved["name"],
                "brand": saved.get("brand", ""),
                "category": saved["category"],
                "quantity_label": saved.get("package_size", ""),
                "image_url": saved.get("image_url", ""),
            },
            "autofill": autofill,
        }

    # 3. Query public catalog (Open Food Facts) — free, no API key required
    catalog_unavailable = False
    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(
                f"https://world.openfoodfacts.org/api/v2/product/{code}.json",
                headers={"User-Agent": "KhanaBachao/4.0 (https://khanabachao.up.railway.app)"},
            )
        if resp.status_code == 200:
            body = resp.json()
            if body.get("status") == 1 and isinstance(body.get("product"), dict):
                p = body["product"]
                name = (p.get("product_name") or p.get("product_name_en") or p.get("generic_name") or "").strip()
                brand = (p.get("brands") or "").split(",")[0].strip()
                raw_cats = (p.get("categories") or "").lower()
                if any(k in raw_cats for k in ("milk", "dairy", "yogurt", "curd", "cheese", "butter", "paneer")):
                    cat = "Dairy"
                elif any(k in raw_cats for k in ("bread", "bakery", "biscuit", "cookie", "cake")):
                    cat = "Bakery"
                elif any(k in raw_cats for k in ("beverage", "drink", "juice", "soda", "tea", "coffee", "water")):
                    cat = "Beverages"
                elif any(k in raw_cats for k in ("rice", "flour", "atta", "oil", "grain", "dal", "pulse", "pasta")):
                    cat = "Grains & Staples"
                elif any(k in raw_cats for k in ("snack", "chip", "chocolate", "noodle")):
                    cat = "Snacks & Confectionery"
                elif any(k in raw_cats for k in ("fruit", "vegetable", "produce")):
                    cat = "Fresh Produce"
                else:
                    cat = "Packaged Goods"

                qty_str = (p.get("quantity") or "").strip()
                ql = qty_str.lower()
                unit = "pieces"
                if "kg" in ql:
                    unit = "kg"
                elif "l" in ql and "ml" not in ql:
                    unit = "litres"
                elif "ml" in ql:
                    unit = "ml"
                elif "g" in ql:
                    unit = "g"
                elif "pack" in ql:
                    unit = "packets"

                full_name = f"{brand} {name}".strip() if brand and brand.lower() not in name.lower() else (name or "")
                img_url = p.get("image_front_small_url") or p.get("image_url") or ""
                nutrition = _extract_off_nutrition(p)
                autofill = _attach_gs1({
                    "barcode": code,
                    "name": full_name,
                    "brand": brand,
                    "category": cat,
                    "unit": unit,
                    "package_size": qty_str,
                    "image_url": img_url,
                    "nutrition": nutrition or None,
                }, gs1)
                return {
                    "source": "open_food_facts",
                    "found": True,
                    "barcode": code,
                    "gs1": gs1,
                    "product": None,
                    "existing_batches": [],
                    "external": {
                        "name": full_name,
                        "brand": brand,
                        "category": cat,
                        "quantity_label": qty_str,
                        "image_url": img_url,
                        "nutrition": nutrition or None,
                    },
                    "autofill": autofill,
                }
        else:
            catalog_unavailable = True
    except Exception:
        catalog_unavailable = True

    return {
        "source": "catalog_unavailable" if catalog_unavailable else "not_found",
        "found": False,
        "barcode": code,
        "gs1": gs1,
        "product": None,
        "existing_batches": [],
        "autofill": _attach_gs1(
            {"barcode": code, "name": "", "brand": "", "category": "", "unit": "pieces", "package_size": "", "image_url": ""},
            gs1,
        ),
        "message": (
            "Public product catalog is currently unavailable. You can enter the product details manually — they will be remembered for this barcode next time!"
            if catalog_unavailable
            else "No match found in your store or Open Food Facts. Enter product details manually once — KhanaBachao will remember them next time you scan this barcode!"
        ),
    }


# ---------- Suppliers ----------
@router.get("/api/suppliers")
def list_suppliers(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"items": db.list_suppliers(_sid(user))}


@router.post("/api/suppliers", status_code=201)
def create_supplier(payload: SupplierCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    rec = db.create_supplier(_sid(user), payload.model_dump())
    return {"supplier": rec}


@router.delete("/api/suppliers/{supplier_id}")
def delete_supplier(supplier_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    if not db.delete_supplier(supplier_id, _sid(user)):
        raise HTTPException(status_code=404, detail="Supplier not found")
    return {"deleted": True}


# ---------- Demand Forecasting & Prioritization ----------
@router.get("/api/forecasts")
def get_forecasts(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    _, forecasts, _ = _build_forecasts(_sid(user))
    return {"items": forecasts, "total": len(forecasts)}


# ---------- Smart Budget & Purchase Planner (HERO FEATURE) ----------
@router.get("/api/budget")
def get_budget(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return db.get_budget_status(_sid(user))


@router.put("/api/budget")
def set_budget(payload: BudgetSetRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return db.set_budget(_sid(user), payload.allocated_amount, payload.period_type)


@router.post("/api/planner/generate")
def generate_purchase_plan(payload: PurchasePlanRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    _, forecasts, _ = _build_forecasts(sid)
    budget_status = db.get_budget_status(sid)
    plan = allocate_purchase_budget(forecasts, payload.available_budget)
    plan["budget_status"] = budget_status
    return plan


# ---------- Purchase Orders (Approve reserves budget; Receive adds real stock!) ----------
@router.get("/api/purchase-orders")
def list_pos(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    return {"items": db.list_purchase_orders(sid), "budget": db.get_budget_status(sid)}


@router.post("/api/purchase-orders", status_code=201)
def create_po(payload: PurchaseOrderCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    total = round(sum(float(i.ordered_qty) * float(i.unit_cost) for i in payload.items), 2)
    # Backend budget revalidation prevents concurrent overspending!
    if payload.approve_immediately and total > payload.budget_allocated + 1e-6:
        raise HTTPException(
            status_code=400,
            detail=f"Purchase order total (₹{total:,.2f}) exceeds available budget (₹{payload.budget_allocated:,.2f}). Adjust quantities first.",
        )
    po = db.create_purchase_order(
        sid,
        supplier_name=payload.supplier_name,
        items=[i.model_dump() for i in payload.items],
        budget_allocated=payload.budget_allocated,
        notes=payload.notes,
        approved_by=user["email"],
        auto_approve=payload.approve_immediately,
    )
    db.log_agent_action(
        store_id=sid,
        agent_name="Purchase Planner",
        action_type="po_created",
        product_id=None,
        product_name=payload.supplier_name,
        summary=f"{'Approved' if payload.approve_immediately else 'Saved draft'} PO {po['id'][:8]} (₹{total:,.2f}) — stock updates ONLY when received.",
        impact_value=total,
    )
    return {"order": po, "budget": db.get_budget_status(sid)}


@router.post("/api/purchase-orders/{order_id}/receive")
def receive_po_item(order_id: str, payload: ReceivePOItemRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    try:
        updated = db.receive_po_item(order_id, payload.item_id, payload.quantity_received, sid, user["email"])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"order": updated, "budget": db.get_budget_status(sid)}


@router.post("/api/purchase-orders/{order_id}/cancel")
def cancel_po(order_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    po = db.get_purchase_order(order_id, sid)
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    if po["status"] == "received":
        raise HTTPException(status_code=400, detail="Cannot cancel a fully received order")
    updated = db.update_purchase_order_status(order_id, sid, {"status": "cancelled", "reserved_amount": 0.0})
    return {"order": updated, "budget": db.get_budget_status(sid)}


# ---------- Physical Stock Verification ----------
@router.get("/api/verifications")
def list_verifications(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"items": db.list_verifications(_sid(user))}


@router.post("/api/verifications", status_code=201)
def create_verification(payload: VerificationCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    prod = db.get_product(payload.product_id, sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    rec = db.create_verification(
        sid,
        {
            "product_id": prod["id"],
            "product_name": prod["name"],
            "batch_number": prod["batch_number"],
            "system_qty": prod["stock_qty"],
            "physical_qty": payload.physical_qty,
            "reason": payload.reason,
            "verified_by": user["email"],
        },
    )
    return {"verification": rec}


# ---------- Waste Records ----------
@router.get("/api/waste-records")
def list_waste(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    items = db.list_waste_records(_sid(user))
    return {
        "items": items,
        "total_units": round(sum(float(i["quantity"]) for i in items), 2),
        "total_cost": round(sum(float(i["estimated_cost"]) for i in items), 2),
    }


@router.post("/api/waste-records", status_code=201)
def record_waste(payload: WasteRecordCreate, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    prod = db.get_product(payload.product_id, sid)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    if payload.quantity > prod["stock_qty"]:
        raise HTTPException(status_code=400, detail=f"Cannot record {payload.quantity:g} wasted — only {prod['stock_qty']:g} in stock.")
    cost = round(payload.quantity * float(prod["cost_price"] or prod["original_price"] * 0.72), 2)
    rem = round(float(prod["stock_qty"]) - payload.quantity, 3)
    db.update_product(prod["id"], sid, {"stock_qty": rem})
    db.log_movement(sid, prod["id"], prod["name"], prod["batch_number"], "expiry" if payload.reason == "Expiry" else "damage", -payload.quantity, rem, payload.reason, user["email"])
    rec = db.create_waste_record(sid, {
        "product_id": prod["id"], "product_name": prod["name"], "batch_number": prod["batch_number"],
        "quantity": payload.quantity, "unit": prod["unit"], "estimated_cost": cost,
        "reason": payload.reason, "recorded_by": user["email"],
    })
    return {"waste_record": rec}


# ---------- CSV / Excel Dataset Import (Bulk Parse + Duplicate Protection + Validation) ----------
def _normalize_date_str(raw: Any, default_cutoff: str) -> str:
    if raw is None or str(raw).strip() == "":
        return default_cutoff
    if isinstance(raw, datetime):
        return raw.strftime("%Y-%m-%dT%H:%M")
    if isinstance(raw, date):
        return f"{raw.isoformat()}T20:00"
    s = str(raw).strip()
    if len(s) >= 16 and s[4] == "-" and s[7] == "-" and ("T" in s or " " in s):
        return s.replace(" ", "T")[:16]
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        return f"{s}T20:00"
    # Handle DD/MM/YYYY or DD-MM-YYYY
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%m/%d/%Y", "%d/%m/%y", "%d-%m-%y"):
        try:
            return f"{datetime.strptime(s[:10], fmt).date().isoformat()}T20:00"
        except ValueError:
            continue
    return default_cutoff


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    s = str(val).strip().replace("₹", "").replace(",", "")
    if s == "":
        return default
    return float(s)


@router.post("/api/imports/parse-file")
async def parse_import_file(
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    fname = (file.filename or "upload.csv").strip()
    lower = fname.lower()
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    headers: list[str] = []
    rows: list[dict[str, Any]] = []

    try:
        if lower.endswith(".xlsx") or lower.endswith(".xlsm"):
            import openpyxl
            wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
            ws = wb.active
            data_iter = ws.iter_rows(values_only=True)
            header_row = next(data_iter, None)
            if not header_row:
                raise HTTPException(status_code=400, detail="Excel sheet has no header row.")
            headers = [str(h).strip() if h is not None else f"col_{i+1}" for i, h in enumerate(header_row)]
            for raw_r in data_iter:
                if raw_r is None or all(v is None or str(v).strip() == "" for v in raw_r):
                    continue
                obj: dict[str, Any] = {}
                for i, h in enumerate(headers):
                    v = raw_r[i] if i < len(raw_r) else ""
                    if isinstance(v, datetime):
                        obj[h] = v.strftime("%Y-%m-%dT%H:%M") if (v.hour or v.minute) else v.date().isoformat()
                    elif isinstance(v, date):
                        obj[h] = v.isoformat()
                    elif v is None:
                        obj[h] = ""
                    else:
                        obj[h] = v
                rows.append(obj)
            wb.close()
        elif lower.endswith(".csv") or lower.endswith(".tsv") or lower.endswith(".txt"):
            text = content.decode("utf-8-sig", errors="replace")
            sample = text[:4096]
            delim = "\t" if lower.endswith(".tsv") else (";" if sample.count(";") > sample.count(",") else ",")
            reader = csv.DictReader(io.StringIO(text), delimiter=delim)
            headers = [str(h).strip() for h in (reader.fieldnames or []) if h is not None]
            for raw_r in reader:
                if not raw_r or all(v is None or str(v).strip() == "" for v in raw_r.values()):
                    continue
                rows.append({str(k).strip(): ("" if v is None else str(v).strip()) for k, v in raw_r.items() if k is not None})
        else:
            raise HTTPException(status_code=400, detail="Unsupported file format. Please upload a .csv or .xlsx file.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse file: {exc}")

    if not rows:
        raise HTTPException(status_code=400, detail="File has headers but no data rows.")

    return {
        "file_name": fname,
        "headers": headers,
        "total_rows": len(rows),
        "rows": rows[:5000],  # cap safety at 5,000 rows per batch
        "preview_rows": rows[:20],
    }


@router.get("/api/imports")
def list_imports(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"items": db.list_imports(_sid(user))}


@router.post("/api/imports")
def import_dataset(payload: ImportCSVRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    digest = hashlib.sha256(
        json.dumps({"t": payload.dataset_type, "m": payload.mode, "r": payload.rows}, sort_keys=True, default=str).encode()
    ).hexdigest()[:24]
    if payload.mode == "append" and db.check_import_duplicate(sid, digest):
        raise HTTPException(status_code=400, detail="Duplicate import blocked: this exact dataset was already imported into your store.")

    imported = 0
    updated_count = 0
    rejected: list[dict[str, Any]] = []
    default_cutoff = (datetime.now() + timedelta(days=30)).strftime("%Y-%m-%dT20:00")

    existing_by_sku = {p["sku"].lower(): p for p in db.list_products(sid, include_archived=True)}
    existing_by_name = {p["name"].lower(): p for p in db.list_products(sid)}

    for idx, row in enumerate(payload.rows, start=1):
        try:
            if payload.dataset_type == "inventory":
                name = str(row.get("name") or "").strip()
                if not name:
                    raise ValueError("Missing product name")
                qty = _safe_float(row.get("quantity", row.get("stock_qty")), -1)
                if qty < 0:
                    raise ValueError("Quantity cannot be negative")
                sell = _safe_float(row.get("selling_price", row.get("original_price")), -1)
                if sell <= 0:
                    raise ValueError("Selling price (MRP) must be greater than ₹0")

                raw_cost = row.get("purchase_price", row.get("cost_price"))
                cost = _safe_float(raw_cost, round(sell * 0.72, 2)) if raw_cost not in (None, "") else round(sell * 0.72, 2)
                if cost < 0:
                    raise ValueError("Purchase price cannot be negative")

                sku = str(row.get("sku") or f"KB-{idx:03d}-{name[:4].upper().replace(' ', '')}").strip().upper()
                cutoff = _normalize_date_str(row.get("expiry_date") or row.get("sale_cutoff_at"), default_cutoff)
                batch_no = str(row.get("batch_number") or f"IMP-{datetime.now().strftime('%m%d')}-{idx}").strip().upper()
                data = {
                    "name": name,
                    "sku": sku,
                    "category": str(row.get("category") or "General").strip() or "General",
                    "brand": str(row.get("brand") or "").strip(),
                    "batch_number": batch_no,
                    "stock_qty": qty,
                    "unit": str(row.get("unit") or "pieces").strip() or "pieces",
                    "original_price": sell,
                    "cost_price": cost,
                    "supplier": str(row.get("supplier") or "").strip(),
                    "sale_cutoff_at": cutoff,
                    "barcode": str(row.get("barcode") or "").strip(),
                }
                existing = existing_by_sku.get(sku.lower())
                if existing:
                    if payload.mode == "update":
                        data["current_price"] = sell
                        updated_p = db.update_product(existing["id"], sid, data)
                        if updated_p:
                            existing_by_sku[sku.lower()] = updated_p
                            existing_by_name[name.lower()] = updated_p
                        updated_count += 1
                        imported += 1
                    else:
                        raise ValueError(f"Duplicate SKU '{sku}' — switch to 'Update existing SKUs' mode to overwrite")
                else:
                    created_p = db.create_product(sid, data, created_by=user["email"])
                    existing_by_sku[sku.lower()] = created_p
                    existing_by_name[name.lower()] = created_p
                    imported += 1

            elif payload.dataset_type == "sales":
                # Historical sales import does NOT deduct current inventory snapshot a second time!
                name = str(row.get("product_name") or row.get("name") or "").strip()
                qty = _safe_float(row.get("quantity_sold", row.get("quantity")), 0)
                sale_date = _normalize_date_str(row.get("sale_date") or row.get("date"), default_cutoff)[:10]
                if not name or qty <= 0:
                    raise ValueError("Missing product name or quantity_sold <= 0")
                match = existing_by_name.get(name.lower()) or existing_by_sku.get(name.lower())
                if not match:
                    raise ValueError(f"Product '{name}' not found in store inventory")
                hist = list(match.get("sales_history_7d") or [])
                hist.append({"date": sale_date, "units_sold": qty})
                updated_p = db.update_product(match["id"], sid, {"sales_history_7d": hist})
                if updated_p:
                    existing_by_name[match["name"].lower()] = updated_p
                    existing_by_sku[match["sku"].lower()] = updated_p
                imported += 1

            elif payload.dataset_type == "suppliers":
                name = str(row.get("name") or "").strip()
                if not name:
                    raise ValueError("Missing supplier name")
                db.create_supplier(sid, {
                    "name": name,
                    "contact_number": str(row.get("contact_number") or ""),
                    "address": str(row.get("address") or ""),
                    "lead_time_days": int(_safe_float(row.get("lead_time_days"), 2)),
                    "min_order_qty": _safe_float(row.get("min_order_qty"), 1),
                    "delivery_charge": _safe_float(row.get("delivery_charge"), 0),
                })
                imported += 1

            elif payload.dataset_type == "requests":
                name = str(row.get("product_name") or row.get("name") or "").strip()
                req = _safe_float(row.get("requested_qty"), 0)
                ful = _safe_float(row.get("fulfilled_qty"), 0)
                if not name or req <= 0:
                    raise ValueError("Missing product name or requested_qty <= 0")
                db.create_customer_request(sid, {
                    "product_name": name, "requested_qty": req, "fulfilled_qty": ful,
                    "estimated_unit_price": _safe_float(row.get("unit_price"), 0),
                    "reason": str(row.get("reason") or "Out of stock"),
                    "recorded_by": user["email"],
                })
                imported += 1
            else:
                raise ValueError("Unsupported dataset type")
        except Exception as exc:
            rejected.append({"row": idx, "data": row, "error": str(exc)})

    log = db.log_import(sid, payload.dataset_type, payload.file_name, digest, len(payload.rows), imported, len(rejected), user["email"])
    return {
        "summary": log,
        "imported": imported,
        "updated": updated_count,
        "rejected_count": len(rejected),
        "rejected": rejected,
    }


# ---------- Today's Action Plan, Assistant, Multilingual Voice, Activity ----------
@router.get("/api/today-actions")
def today_actions(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    analyzed, forecasts, _ = _build_forecasts(sid)
    budget = db.get_budget_status(sid)
    requests = db.list_customer_requests(sid)
    actions: list[dict[str, str]] = []

    critical = [f for f in forecasts if f["priority_category"] in ("Critical", "High") and f["recommended_qty"] > 0]
    for f in critical[:3]:
        actions.append({"type": "reorder", "target": "planner", "title": f"Reorder {f['product_name']}", "detail": f["reason"]})

    exp = [p for p in analyzed if not p["is_expired"] and p["stock_qty"] > 0 and p["days_to_cutoff"] <= 7]
    if exp:
        actions.append({"type": "expiry", "target": "expiry", "title": f"Review {len(exp)} product(s) approaching expiry", "detail": "Consider Rescue Planner discounts or donations while eligible."})

    if requests:
        unmet_total = sum(float(r["unfulfilled_qty"]) for r in requests)
        if unmet_total > 0:
            actions.append({"type": "demand", "target": "requests", "title": f"{len(requests)} customer request(s) had unavailable stock", "detail": f"{unmet_total:g} unfulfilled units recorded — review Invisible Demand."})

    if budget["remaining_amount"] > 0:
        actions.append({"type": "budget", "target": "planner", "title": f"₹{budget['remaining_amount']:,.2f} remains in your purchasing budget", "detail": "Generate an optimized purchase plan."})

    return {"actions": actions}


@router.post("/api/assistant/query")
def assistant_query(payload: AssistantQueryRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    analyzed, forecasts, sales = _build_forecasts(sid)
    budget = db.get_budget_status(sid)
    active = [p for p in analyzed if p["status"] != "donated" and p["stock_qty"] > 0]
    kpis = {
        "active_batches": len(active),
        "total_stock_value": round(sum(p["stock_value"] for p in active), 2),
    }
    return answer_business_question(payload.question, kpis=kpis, forecasts=forecasts, budget=budget, sales=sales, products=active)


@router.post("/api/voice/multilingual")
def voice_multilingual(payload: VoiceCommandRequest, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    aliases = db.list_aliases(_sid(user))
    return parse_multilingual_voice(payload.transcript, aliases)


@router.get("/api/activity")
def activity_history(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    sid = _sid(user)
    return {"actions": db.list_agent_actions(sid, limit=100), "movements": db.list_movements(sid, limit=100)}

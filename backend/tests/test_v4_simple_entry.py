"""v4 Simple Entry, OCR/GS1, Rapid Bulk Save, Multilingual Voice & Discount Guard Tests."""
import os
import tempfile
from pathlib import Path

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["JWT_SECRET"] = "test-secret-v4"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.ocr_engine import parse_gs1_barcode, parse_indian_packaging_ocr  # noqa: E402

client = TestClient(app)


def _register_store(email: str, name: str, store_name: str) -> dict:
    r = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "Password123!",
            "full_name": name,
            "store_name": store_name,
        },
    )
    assert r.status_code == 201, r.text
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_gs1_parser():
    res = parse_gs1_barcode("(01)08901234567890(17)270515(10)BATCH42(11)261115")
    assert res is not None
    assert res["is_gs1"] is True
    assert res["barcode"] == "8901234567890"
    assert res["expiry_date"] == "2027-05-15"
    assert res["manufacturing_date"] == "2026-11-15"
    assert res["batch_number"] == "BATCH42"


def test_indian_packaging_ocr_direct_and_relative():
    direct = parse_indian_packaging_ocr(
        "MFG: 15/11/2026\nEXP: 20/06/2027\nMRP: Rs. 55.00\nBatch No: AM-99\nNet Wt: 500 g"
    )
    assert direct["manufacturing_date"] == "2026-11-15"
    assert direct["expiry_date"] == "2027-06-20"
    assert direct["suggested_mrp"] == 55.0
    assert "suggested_mrp" in direct["uncertain_fields"]
    assert direct["batch_number"] == "AM-99"
    assert direct["net_weight"] == "500 g"

    rel = parse_indian_packaging_ocr(
        "PKD: 15/10/2026\nBest before 6 months from packing date\nMRP ₹120"
    )
    assert rel["packing_date"] == "2026-10-15"
    assert rel["expiry_date"] == "2027-04-15"
    assert rel["expiry_source"] == "calculated_from_pkd"
    assert "expiry_date" in rel["uncertain_fields"]
    assert rel["suggested_mrp"] == 120.0

    missing_ref = parse_indian_packaging_ocr("Best before 6 months from manufacturing date")
    assert missing_ref["expiry_date"] is None
    assert "expiry_date" in missing_ref["uncertain_fields"]


def test_v4_end_to_end_flows():
    hdr_a = _register_store("v4_a@example.com", "Owner A", "Kirana A")
    hdr_b = _register_store("v4_b@example.com", "Owner B", "Kirana B")

    # 1. Five-field create with discount_percent persisted & no-expiry marker
    p1 = client.post(
        "/api/products",
        headers=hdr_a,
        json={
            "name": "Amul Gold Milk",
            "category": "Dairy",
            "batch_number": "AG-01",
            "stock_qty": 20,
            "unit": "packets",
            "original_price": 30,
            "cost_price": 24,
            "discount_percent": 10,
            "sale_cutoff_at": "2027-01-10T23:59",
            "barcode": "8901262010016",
        },
    )
    assert p1.status_code == 201, p1.text
    prod1 = p1.json()["product"]
    assert prod1["discount_percent"] == 10.0
    assert prod1["current_price"] == 27.0
    assert prod1["status"] == "discounted"

    # No-expiry product
    p_noexp = client.post(
        "/api/products",
        headers=hdr_a,
        json={
            "name": "Tata Salt",
            "category": "Grains & Staples",
            "batch_number": "TS-01",
            "stock_qty": 15,
            "unit": "packets",
            "original_price": 28,
            "sale_cutoff_at": "2099-12-31T23:59",
        },
    )
    assert p_noexp.status_code == 201, p_noexp.text
    assert p_noexp.json()["product"]["expiry_date"].startswith("2099")

    # 2. Discount validation: below-cost warning + remove discount (0%)
    disc_warn = client.post(
        f"/api/products/{prod1['id']}/apply-discount",
        headers=hdr_a,
        json={"discount_percent": 50, "reason": "Clearance"},
    )
    assert disc_warn.status_code == 200, disc_warn.text
    body_w = disc_warn.json()
    assert body_w["product"]["current_price"] == 15.0
    assert body_w["below_cost_warning"] is not None

    disc_rm = client.post(
        f"/api/products/{prod1['id']}/apply-discount",
        headers=hdr_a,
        json={"discount_percent": 0, "reason": "Remove"},
    )
    assert disc_rm.status_code == 200, disc_rm.text
    assert disc_rm.json()["product"]["discount_percent"] == 0.0
    assert disc_rm.json()["product"]["current_price"] == 30.0
    assert disc_rm.json()["below_cost_warning"] is None

    # 3. Autocomplete suggest scoped to store
    sug_a = client.get("/api/products/suggest?q=amul", headers=hdr_a)
    assert sug_a.status_code == 200, sug_a.text
    assert any("Amul Gold Milk" in x["name"] for x in sug_a.json()["items"])

    sug_b = client.get("/api/products/suggest?q=amul", headers=hdr_b)
    assert sug_b.status_code == 200, sug_b.text
    assert sug_b.json()["items"] == []

    # 4. OCR API endpoint
    ocr_r = client.post(
        "/api/ocr/parse-label",
        headers=hdr_a,
        json={"raw_text": "MFG 01/12/2026 EXP 15/05/2027 MRP Rs. 45 Batch B7"},
    )
    assert ocr_r.status_code == 200, ocr_r.text
    assert ocr_r.json()["expiry_date"] == "2027-05-15"
    assert ocr_r.json()["suggested_mrp"] == 45.0
    assert ocr_r.json()["batch_number"] == "B7"

    # 5. Rapid Scan bulk-save: merges matching barcode+batch+expiry; separates different expiry dates!
    bulk = client.post(
        "/api/products/bulk-save",
        headers=hdr_a,
        json={
            "items": [
                {
                    "name": "Amul Taaza Milk",
                    "barcode": "8901262010099",
                    "batch_number": "TZ-A",
                    "stock_qty": 20,
                    "original_price": 28,
                    "expiry_date": "2027-01-03",
                },
                {
                    "name": "Amul Taaza Milk",
                    "barcode": "8901262010099",
                    "batch_number": "TZ-A",
                    "stock_qty": 5,
                    "original_price": 28,
                    "expiry_date": "2027-01-03",
                },
                {
                    "name": "Amul Taaza Milk",
                    "barcode": "8901262010099",
                    "batch_number": "TZ-B",
                    "stock_qty": 15,
                    "original_price": 28,
                    "expiry_date": "2027-01-06",
                },
            ]
        },
    )
    assert bulk.status_code == 201, bulk.text
    assert bulk.json()["saved_count"] == 3
    assert bulk.json()["errors"] == []

    all_a = client.get("/api/products", headers=hdr_a).json()["items"]
    tz_batches = [p for p in all_a if p.get("barcode") == "8901262010099"]
    assert len(tz_batches) == 2
    by_exp = {p["expiry_date"]: p["stock_qty"] for p in tz_batches}
    assert by_exp["2027-01-03"] == 25.0
    assert by_exp["2027-01-06"] == 15.0

    # 6. Multilingual voice extraction (EN/HI/TE)
    v_en = client.post(
        "/api/voice/multilingual",
        headers=hdr_a,
        json={
            "transcript": "Add 20 packets of Amul Milk, 30 rupees each, expiry 5th January 2027, discount 10 percent",
            "language": "en-IN",
        },
    )
    assert v_en.status_code == 200, v_en.text
    vb = v_en.json()
    assert vb.get("open_product_form") is True
    ex = vb.get("extracted") or {}
    assert ex.get("stock_qty") == 20
    assert ex.get("original_price") == 30
    assert ex.get("discount_percent") == 10
    assert ex.get("expiry_date") == "2027-01-05"

    v_hi = client.post(
        "/api/voice/multilingual",
        headers=hdr_a,
        json={"transcript": "दूध के 20 पैकेट जोड़ो", "language": "hi-IN"},
    )
    assert v_hi.status_code == 200, v_hi.text

    v_te = client.post(
        "/api/voice/multilingual",
        headers=hdr_a,
        json={"transcript": "ఇరవై పాల ప్యాకెట్లు జోడించు", "language": "te-IN"},
    )
    assert v_te.status_code == 200, v_te.text
    assert v_te.json()["extracted"]["name"] == "Milk"
    assert v_te.json()["extracted"]["stock_qty"] == 20.0
    assert v_te.json()["extracted"]["unit"] == "packets"

    # 7. OCR status & Gemini Vision fallback (when GEMINI_API_KEY unset)
    st = client.get("/api/ocr/status", headers=hdr_a)
    assert st.status_code == 200 and st.json()["tesseract_enabled"] is True
    vis = client.post("/api/ocr/vision", headers=hdr_a, json={"image_base64": "dGVzdA=="})
    assert vis.status_code == 200 and vis.json()["fallback_to_tesseract"] is True

    # 8. GS1 barcode lookup merges expiry/batch directly into autofill
    gs1_r = client.get("/api/barcode/lookup/(01)08901234567890(17)270515(10)LOT99", headers=hdr_a)
    assert gs1_r.status_code == 200, gs1_r.text
    gb = gs1_r.json()
    assert gb["gs1"]["expiry_date"] == "2027-05-15"
    assert gb["autofill"]["expiry_date"] == "2027-05-15"
    assert gb["autofill"]["batch_number"] == "LOT99"

    # 9. Rapid Scan confirmed merge_product_id increments existing batch (no duplicate row)
    target = tz_batches[0]
    before_qty = target["stock_qty"]
    m_res = client.post(
        "/api/products/bulk-save",
        headers=hdr_a,
        json={
            "items": [
                {
                    "merge_product_id": target["id"],
                    "name": target["name"],
                    "barcode": target["barcode"],
                    "stock_qty": 3,
                    "original_price": target["original_price"],
                }
            ]
        },
    )
    assert m_res.status_code == 201, m_res.text
    after_batches = [p for p in client.get("/api/products", headers=hdr_a).json()["items"] if p.get("barcode") == "8901262010099"]
    assert len(after_batches) == 2  # still exactly 2 batches, no duplicate!
    updated_target = next(p for p in after_batches if p["id"] == target["id"])
    assert updated_target["stock_qty"] == before_qty + 3


def teardown_module(_mod):
    try:
        Path(_tmp.name).unlink(missing_ok=True)
    except Exception:
        pass

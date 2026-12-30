from __future__ import annotations

import os
import tempfile
import uuid
from datetime import datetime, timedelta

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["DB_MODE"] = "sqlite"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402


def test_barcode_one_time_memory_batches_and_duplicate_guard():
    c = TestClient(app)
    uid = uuid.uuid4().hex[:6]
    a = c.post("/api/auth/register", json={"email": f"bc_a_{uid}@kb.test", "password": "Password123!", "full_name": "Owner A", "store_name": "Store A"}).json()
    b = c.post("/api/auth/register", json={"email": f"bc_b_{uid}@kb.test", "password": "Password123!", "full_name": "Owner B", "store_name": "Store B"}).json()
    ha = {"Authorization": f"Bearer {a['access_token']}"}
    hb = {"Authorization": f"Bearer {b['access_token']}"}

    cutoff1 = (datetime.now() + timedelta(days=5)).strftime("%Y-%m-%dT20:00")
    cutoff2 = (datetime.now() + timedelta(days=12)).strftime("%Y-%m-%dT20:00")

    # 1. Unknown local custom barcode -> not found, empty batch fields
    code = "8999999001122"
    u1 = c.get(f"/api/barcode/lookup/{code}", headers=ha).json()
    assert u1["found"] is False
    assert u1["autofill"]["barcode"] == code
    assert "original_price" not in u1["autofill"]
    assert "stock_qty" not in u1["autofill"]

    # 2. First time manual entry (saved ONCE to store_barcode_catalog!)
    p1 = c.post("/api/products", headers=ha, json={
        "name": "Local Homemade Pickle 500g",
        "brand": "Amma Kitchen",
        "package_size": "500g",
        "category": "Packaged Goods",
        "batch_number": "PK-01",
        "stock_qty": 10,
        "unit": "bottles",
        "original_price": 180,
        "sale_cutoff_at": cutoff1,
        "barcode": code,
    })
    assert p1.status_code == 201, p1.text

    # 3. Duplicate scan creating SAME barcode + SAME batch must be BLOCKED (409 Conflict)
    dup = c.post("/api/products", headers=ha, json={
        "name": "Local Homemade Pickle 500g",
        "category": "Packaged Goods",
        "batch_number": "PK-01",
        "stock_qty": 10,
        "unit": "bottles",
        "original_price": 180,
        "sale_cutoff_at": cutoff1,
        "barcode": code,
    })
    assert dup.status_code == 409

    # 4. Adding a SECOND batch with same barcode succeeds!
    p2 = c.post("/api/products", headers=ha, json={
        "name": "Local Homemade Pickle 500g",
        "brand": "Amma Kitchen",
        "package_size": "500g",
        "category": "Packaged Goods",
        "batch_number": "PK-02",
        "stock_qty": 15,
        "unit": "bottles",
        "original_price": 185,
        "sale_cutoff_at": cutoff2,
        "barcode": code,
    })
    assert p2.status_code == 201

    # 5. Lookup now returns BOTH existing batches and does NOT invent qty/price/batch/dates/sales
    found = c.get(f"/api/barcode/lookup/{code}", headers=ha).json()
    assert found["source"] == "store_inventory"
    assert len(found["existing_batches"]) == 2
    assert found["autofill"]["name"] == "Local Homemade Pickle 500g"
    assert found["autofill"]["brand"] == "Amma Kitchen"
    assert found["autofill"]["package_size"] == "500g"
    assert "original_price" not in found["autofill"]
    assert "stock_qty" not in found["autofill"]

    # 6. Delete both batches -> scan AGAIN -> still remembers permanent manual details from store_barcode_catalog!
    c.delete(f"/api/products/{p1.json()['product']['id']}", headers=ha)
    c.delete(f"/api/products/{p2.json()['product']['id']}", headers=ha)
    remembered = c.get(f"/api/barcode/lookup/{code}", headers=ha).json()
    assert remembered["source"] == "store_catalog"
    assert remembered["found"] is True
    assert remembered["autofill"]["name"] == "Local Homemade Pickle 500g"
    assert remembered["autofill"]["brand"] == "Amma Kitchen"

    # 7. Store B cannot see Store A's remembered barcode details!
    other = c.get(f"/api/barcode/lookup/{code}", headers=hb).json()
    assert other["source"] != "store_catalog" and other["source"] != "store_inventory"

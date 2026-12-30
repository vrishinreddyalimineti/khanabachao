"""Tests for Barcode Stock Input, Stock Output (atomic POS checkout + parallel sales/profit calc), and Budget Planning."""
import os
import tempfile
from datetime import date, timedelta
from pathlib import Path

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["JWT_SECRET"] = "test-barcode-io-secret"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def test_stock_input_output_parallel_sales_and_budget_planning():
    reg = client.post(
        "/api/auth/register",
        json={"email": "pos@example.com", "password": "Password123!", "full_name": "POS Owner", "store_name": "POS Kirana"},
    )
    assert reg.status_code == 201, reg.text
    hdr = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    exp = (date.today() + timedelta(days=15)).isoformat()
    exp_past = (date.today() - timedelta(days=2)).isoformat()

    p1 = client.post("/api/products", headers=hdr, json={
        "name": "Milk 500ml", "category": "Dairy", "batch_number": "M1", "barcode": "8901262010011",
        "stock_qty": 10, "unit": "packets", "original_price": 30, "cost_price": 24, "discount_percent": 10,
        "sale_cutoff_at": f"{exp}T23:59",
    }).json()["product"]
    p2 = client.post("/api/products", headers=hdr, json={
        "name": "Bread Loaf", "category": "Bakery", "batch_number": "B1", "barcode": "8901262010022",
        "stock_qty": 5, "unit": "packets", "original_price": 40, "cost_price": 30, "discount_percent": 0,
        "sale_cutoff_at": f"{exp}T23:59",
    }).json()["product"]
    p_exp = client.post("/api/products", headers=hdr, json={
        "name": "Old Curd", "category": "Dairy", "batch_number": "C-OLD",
        "stock_qty": 4, "unit": "packets", "original_price": 35, "cost_price": 25,
        "sale_cutoff_at": f"{exp_past}T23:59",
    }).json()["product"]

    # 1. Stock Input (+6 Milk -> 16)
    si = client.post(f"/api/products/{p1['id']}/add-stock", headers=hdr, json={"quantity": 6, "reason": "Barcode Stock Input"})
    assert si.status_code == 200 and si.json()["product"]["stock_qty"] == 16.0

    # 2. Atomic guard: expired item aborts entire checkout without deducting Milk!
    bad = client.post("/api/sales/checkout", headers=hdr, json={
        "items": [
            {"product_id": p1["id"], "quantity_sold": 2},
            {"product_id": p_exp["id"], "quantity_sold": 1},
        ]
    })
    assert bad.status_code == 400
    assert client.get(f"/api/products/{p1['id']}", headers=hdr).json()["product"]["stock_qty"] == 16.0

    # 3. Stock Output checkout: 2 Milk @ ₹27 (₹30 with 10% off, cost ₹24) + 3 Bread @ ₹40 (cost ₹30)
    co = client.post("/api/sales/checkout", headers=hdr, json={
        "items": [
            {"product_id": p1["id"], "quantity_sold": 2},
            {"product_id": p2["id"], "quantity_sold": 3},
        ]
    })
    assert co.status_code == 201, co.text
    rcpt = co.json()["receipt"]
    assert rcpt["total_units"] == 5.0
    assert rcpt["total_revenue"] == 174.0  # 54 + 120
    assert rcpt["total_discount_savings"] == 6.0  # 2 * (30 - 27)
    assert rcpt["estimated_gross_profit"] == 36.0  # 2*(27-24) + 3*(40-30) = 6 + 30

    assert client.get(f"/api/products/{p1['id']}", headers=hdr).json()["product"]["stock_qty"] == 14.0
    assert client.get(f"/api/products/{p2['id']}", headers=hdr).json()["product"]["stock_qty"] == 2.0

    # 4. Budget Planning works off real remaining stock & sales
    b = client.put("/api/budget", headers=hdr, json={"allocated_amount": 2000, "period_type": "weekly"})
    assert b.status_code == 200 and b.json()["allocated_amount"] == 2000.0
    plan = client.post("/api/planner/generate", headers=hdr, json={"available_budget": 2000})
    assert plan.status_code == 200
    assert plan.json()["recommended_spend"] <= 2000.0


def teardown_module(_mod):
    for suffix in ("", "-wal", "-shm"):
        try:
            Path(_tmp.name + suffix).unlink(missing_ok=True)
        except Exception:
            pass

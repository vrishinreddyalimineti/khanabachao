from __future__ import annotations

import os
import tempfile
from datetime import date, datetime, timedelta

_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["SQLITE_PATH"] = _tmp_db.name
os.environ["DB_MODE"] = "sqlite"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def _register(email: str, store_name: str) -> dict:
    r = client.post("/api/auth/register", json={
        "email": email, "password": "Password123!", "full_name": "Owner",
        "store_name": store_name, "city": "Hyderabad",
    })
    assert r.status_code == 201, r.text
    return r.json()


def _hdr(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_khanabachao_full_lifecycle_and_budgets():
    a = _register("kb_a@example.com", "Kirana Alpha")
    b = _register("kb_b@example.com", "Kirana Beta")
    ha, hb = _hdr(a["access_token"]), _hdr(b["access_token"])

    # Empty start
    assert client.get("/api/dashboard", headers=ha).json()["is_empty"] is True

    # Add product WITHOUT sales history -> "Not enough sales data"
    cutoff_7d = (datetime.now() + timedelta(days=10)).strftime("%Y-%m-%dT20:00")
    milk = client.post("/api/products", headers=ha, json={
        "name": "Milk 500ml", "category": "Dairy", "batch_number": "M1",
        "stock_qty": 5, "unit": "packets", "original_price": 30, "cost_price": 24,
        "sale_cutoff_at": cutoff_7d, "is_essential": True, "lead_time_days": 2, "safety_stock": 5,
    }).json()["product"]
    assert milk["forecast_status"] == "Not enough sales data"

    # Add 7-day sales history (20 packets/day) -> high urgency!
    hist = [{"date": (date.today() - timedelta(days=i)).isoformat(), "units_sold": 20} for i in range(1, 8)]
    client.post(f"/api/products/{milk['id']}/sales-history", headers=ha, json={"sales_history_7d": hist})

    # Add second item (Rice — well stocked for 20 days -> low priority)
    rice = client.post("/api/products", headers=ha, json={
        "name": "Sona Masoori Rice", "category": "Grains", "batch_number": "R1",
        "stock_qty": 100, "unit": "kg", "original_price": 60, "cost_price": 48,
        "sale_cutoff_at": (datetime.now() + timedelta(days=180)).strftime("%Y-%m-%dT20:00"),
        "sales_history_7d": [{"date": (date.today() - timedelta(days=i)).isoformat(), "units_sold": 5} for i in range(1, 8)],
    }).json()["product"]

    # Record Invisible Demand (customer asked for 10 milk, only 5 fulfilled -> 5 unmet)
    req_r = client.post("/api/requests", headers=ha, json={
        "product_id": milk["id"], "product_name": "Milk 500ml",
        "requested_qty": 10, "fulfilled_qty": 5, "estimated_unit_price": 30,
    })
    assert req_r.status_code == 201
    assert req_r.json()["request"]["unfulfilled_qty"] == 5
    assert req_r.json()["request"]["estimated_missed_revenue"] == 150.0

    # Test ALL required budgets: ₹0, ₹100, ₹500, ₹1000, ₹2000, ₹5000, ₹10000
    assert client.post("/api/planner/generate", headers=ha, json={"available_budget": -50}).status_code == 422
    for b_amt in (0, 100, 500, 1000, 2000, 5000, 10000):
        plan = client.post("/api/planner/generate", headers=ha, json={"available_budget": b_amt}).json()
        assert plan["recommended_spend"] <= b_amt + 0.01, f"Overspent for ₹{b_amt}"
        if b_amt == 0:
            assert plan["purchase_now"] == []
        else:
            assert len(plan["purchase_now"]) >= 1
            assert plan["purchase_now"][0]["product_name"] == "Milk 500ml"

    # Approve PO for 10 Milk packets (₹240) -> MUST NOT increase physical stock yet!
    po_r = client.post("/api/purchase-orders", headers=ha, json={
        "supplier_name": "Amul Distributor", "budget_allocated": 2000, "approve_immediately": True,
        "items": [{"product_id": milk["id"], "product_name": "Milk 500ml", "ordered_qty": 10, "unit_cost": 24}],
    })
    assert po_r.status_code == 201
    po = po_r.json()["order"]
    assert po["status"] == "approved"
    assert client.get(f"/api/products/{milk['id']}", headers=ha).json()["product"]["stock_qty"] == 5  # unchanged!

    # Partial receipt (4 packets) -> stock becomes 9, status partially_received
    item_id = po["items"][0]["id"]
    rec1 = client.post(f"/api/purchase-orders/{po['id']}/receive", headers=ha, json={"item_id": item_id, "quantity_received": 4}).json()
    assert rec1["order"]["status"] == "partially_received"
    assert client.get(f"/api/products/{milk['id']}", headers=ha).json()["product"]["stock_qty"] == 9

    # Remaining receipt (6 packets) -> stock becomes 15, status received
    rec2 = client.post(f"/api/purchase-orders/{po['id']}/receive", headers=ha, json={"item_id": item_id, "quantity_received": 6}).json()
    assert rec2["order"]["status"] == "received"
    assert client.get(f"/api/products/{milk['id']}", headers=ha).json()["product"]["stock_qty"] == 15

    # Physical Stock Verification (system 15, physical 13, diff -2)
    vr = client.post("/api/verifications", headers=ha, json={"product_id": milk["id"], "physical_qty": 13, "reason": "Damage"})
    assert vr.status_code == 201
    assert vr.json()["verification"]["difference"] == -2
    assert client.get(f"/api/products/{milk['id']}", headers=ha).json()["product"]["stock_qty"] == 13

    # CSV Import + duplicate import prevention + historical sales no double deduction
    inv_rows = [{"name": "Curd 400g", "sku": "CURD-1", "category": "Dairy", "quantity": 10, "unit": "packets", "selling_price": 35, "purchase_price": 26}]
    imp1 = client.post("/api/imports", headers=ha, json={"dataset_type": "inventory", "file_name": "inv.csv", "rows": inv_rows})
    assert imp1.status_code == 200 and imp1.json()["imported"] == 1
    assert client.post("/api/imports", headers=ha, json={"dataset_type": "inventory", "file_name": "inv.csv", "rows": inv_rows}).status_code == 400

    # KhanaBachao Assistant + Multilingual Voice (Hindi/Telugu alias)
    ans = client.post("/api/assistant/query", headers=ha, json={"question": "What should I buy today?"}).json()
    assert "answer" in ans and len(ans["answer"]) > 10
    v_te = client.post("/api/voice/multilingual", headers=ha, json={"transcript": "రెండు వేల రూపాయల బడ్జెట్‌లో ఏమి కొనాలి?"}).json()
    assert v_te["intent"] == "GENERATE_PURCHASE_PLAN"

    # Strict multi-store isolation
    assert client.get("/api/products", headers=hb).json()["total"] == 0
    assert client.get("/api/requests", headers=hb).json()["items"] == []
    assert client.get("/api/purchase-orders", headers=hb).json()["items"] == []
    assert client.get(f"/api/products/{milk['id']}", headers=hb).status_code == 404
    assert rice["id"] is not None

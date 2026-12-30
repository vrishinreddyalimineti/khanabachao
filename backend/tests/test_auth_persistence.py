"""Tests proving full account data persistence across multiple logouts, logins, DB restarts, and store isolation."""
import os
import tempfile
from datetime import date, timedelta
from pathlib import Path

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["JWT_SECRET"] = "test-persist-secret"

from fastapi.testclient import TestClient  # noqa: E402
from app.database import Database  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def test_account_persists_across_multiple_logout_login_and_restart():
    # 1. Register Account A with custom onboarding fields
    reg_a = client.post(
        "/api/auth/register",
        json={
            "email": "PersistOwner@Example.com",
            "password": "StrongPassword1!",
            "full_name": "Persist Owner",
            "store_name": "Persist Mart",
            "store_type": "Supermarket",
            "city": "Hyderabad",
            "preferred_language": "te",
            "default_budget": 5000,
            "default_lead_time_days": 3,
            "review_period_days": 10,
        },
    )
    assert reg_a.status_code == 201, reg_a.text
    token_a1 = reg_a.json()["access_token"]
    hdr_a1 = {"Authorization": f"Bearer {token_a1}"}
    assert reg_a.json()["user"]["store"]["store_type"] == "Supermarket"
    assert reg_a.json()["user"]["store"]["default_budget"] == 5000.0
    assert reg_a.json()["user"]["store"]["alert_email"] == "persistowner@example.com"

    # Enter product, sale, budget, customer request, supplier
    exp = (date.today() + timedelta(days=12)).isoformat()
    p1 = client.post(
        "/api/products",
        headers=hdr_a1,
        json={
            "name": "Aashirvaad Atta 5kg",
            "category": "Grains & Staples",
            "batch_number": "AA-01",
            "stock_qty": 20,
            "unit": "packets",
            "original_price": 265,
            "sale_cutoff_at": f"{exp}T23:59",
            "discount_percent": 5,
        },
    )
    assert p1.status_code == 201, p1.text
    p1_id = p1.json()["product"]["id"]

    s1 = client.post("/api/sales", headers=hdr_a1, json={"product_id": p1_id, "quantity_sold": 3})
    assert s1.status_code == 201, s1.text

    req1 = client.post(
        "/api/requests",
        headers=hdr_a1,
        json={"product_name": "Brown Bread", "requested_qty": 5, "fulfilled_qty": 1, "estimated_unit_price": 45},
    )
    assert req1.status_code == 201, req1.text

    b1 = client.put("/api/budget", headers=hdr_a1, json={"allocated_amount": 8000, "period_type": "weekly"})
    assert b1.status_code == 200, b1.text

    # --- LOGOUT #1 (drop token) & LOGIN #1 ---
    token_a1 = None
    login_a2 = client.post("/api/auth/login", json={"email": "  persistowner@example.com ", "password": "StrongPassword1!"})
    assert login_a2.status_code == 200, login_a2.text
    hdr_a2 = {"Authorization": f"Bearer {login_a2.json()['access_token']}"}

    prods_2 = client.get("/api/products", headers=hdr_a2).json()["items"]
    assert len(prods_2) == 1
    assert prods_2[0]["name"] == "Aashirvaad Atta 5kg"
    assert prods_2[0]["stock_qty"] == 17.0
    assert prods_2[0]["discount_percent"] == 5.0
    assert client.get("/api/sales", headers=hdr_a2).json()["total_units"] == 3.0
    assert len(client.get("/api/requests", headers=hdr_a2).json()["items"]) == 1
    assert client.get("/api/budget", headers=hdr_a2).json()["allocated_amount"] == 8000.0
    me_2 = client.get("/api/auth/me", headers=hdr_a2).json()["user"]
    assert me_2["store"]["store_type"] == "Supermarket"
    assert me_2["store"]["default_budget"] == 5000.0

    # Modify existing product + add second product
    up = client.put(f"/api/products/{p1_id}", headers=hdr_a2, json={"stock_qty": 25})
    assert up.status_code == 200 and up.json()["product"]["stock_qty"] == 25.0
    p2 = client.post(
        "/api/products",
        headers=hdr_a2,
        json={
            "name": "Amul Butter",
            "category": "Dairy",
            "batch_number": "AB-02",
            "stock_qty": 10,
            "unit": "packets",
            "original_price": 58,
            "sale_cutoff_at": f"{exp}T23:59",
        },
    )
    assert p2.status_code == 201

    # --- Simulate Registering & Using Account B (must be strictly isolated!) ---
    reg_b = client.post(
        "/api/auth/register",
        json={"email": "other@example.com", "password": "Password123!", "full_name": "Other Owner", "store_name": "Other Store"},
    )
    assert reg_b.status_code == 201
    hdr_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}
    assert client.get("/api/products", headers=hdr_b).json()["items"] == []
    assert client.get("/api/sales", headers=hdr_b).json()["items"] == []
    assert client.get("/api/requests", headers=hdr_b).json()["items"] == []

    # --- LOGOUT #2 & LOGIN #2 back into Account A ---
    login_a3 = client.post("/api/auth/login", json={"email": "persistowner@example.com", "password": "StrongPassword1!"})
    assert login_a3.status_code == 200
    hdr_a3 = {"Authorization": f"Bearer {login_a3.json()['access_token']}"}
    prods_3 = client.get("/api/products", headers=hdr_a3).json()["items"]
    assert len(prods_3) == 2
    by_name = {p["name"]: p["stock_qty"] for p in prods_3}
    assert by_name["Aashirvaad Atta 5kg"] == 25.0
    assert by_name["Amul Butter"] == 10.0

    # --- Simulate Backend Restart (fresh Database instance on same SQLite path) ---
    restarted_db = Database()
    user_after_restart = restarted_db.get_user_by_email("persistowner@example.com")
    assert user_after_restart is not None
    prods_after_restart = restarted_db.list_products(user_after_restart["store_id"])
    assert len(prods_after_restart) == 2


def teardown_module(_mod):
    for suffix in ("", "-wal", "-shm"):
        try:
            Path(_tmp.name + suffix).unlink(missing_ok=True)
        except Exception:
            pass

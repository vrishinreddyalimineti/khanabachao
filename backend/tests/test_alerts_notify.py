"""Tests for KhanaBachao Email & Mobile SMS Expiry/Low-Stock Alert Notifications."""
import os
import tempfile
from datetime import date, timedelta
from pathlib import Path

_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["SQLITE_PATH"] = _tmp.name
os.environ["JWT_SECRET"] = "test-alerts-secret"
# Explicitly ensure SMTP/Twilio are unset so we verify honest skipped_unconfigured status
for k in ("SMTP_HOST", "SMTP_USER", "SMTP_PASS", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"):
    os.environ.pop(k, None)

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def _reg(email: str, name: str, store_name: str) -> dict:
    r = client.post(
        "/api/auth/register",
        json={"email": email, "password": "Password123!", "full_name": name, "store_name": store_name},
    )
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_expiry_and_low_stock_email_sms_alerts():
    hdr_a = _reg("alerts_a@example.com", "Owner A", "Alert Store A")
    hdr_b = _reg("alerts_b@example.com", "Owner B", "Alert Store B")

    # 1. Configure Email & Mobile alert recipients
    up = client.put(
        "/api/store",
        headers=hdr_a,
        json={
            "alert_email": "ownerA@example.com",
            "alert_phone": "+919876543210",
            "alert_expiry_days": 7,
            "alert_low_stock_threshold": 5,
            "email_alerts_enabled": True,
            "sms_alerts_enabled": True,
        },
    )
    assert up.status_code == 200, up.text
    store = up.json()["store"]
    assert store["alert_email"] == "ownerA@example.com"
    assert store["alert_phone"] == "+919876543210"
    assert store["email_alerts_enabled"] is True

    # 2. Add product expiring in 2 days -> triggers email + SMS notification log
    exp_soon = (date.today() + timedelta(days=2)).isoformat()
    p1 = client.post(
        "/api/products",
        headers=hdr_a,
        json={
            "name": "Fresh Curd",
            "category": "Dairy",
            "batch_number": "FC-01",
            "stock_qty": 8,
            "unit": "packets",
            "original_price": 40,
            "sale_cutoff_at": f"{exp_soon}T23:59",
        },
    )
    assert p1.status_code == 201, p1.text
    notifs = p1.json()["notifications"]
    assert len(notifs) == 2
    assert {n["channel"] for n in notifs} == {"email", "sms"}
    assert all(n["status"] == "skipped_unconfigured" for n in notifs)
    pid = p1.json()["product"]["id"]

    # 3. Record sale reducing stock to 3 (<= threshold 5) -> triggers low_stock alert + email/SMS
    s = client.post(
        "/api/sales",
        headers=hdr_a,
        json={"product_id": pid, "quantity_sold": 5},
    )
    assert s.status_code == 201, s.text
    s_notifs = s.json()["notifications"]
    assert len(s_notifs) == 2
    assert all(n["status"] == "skipped_unconfigured" for n in s_notifs)

    alerts = client.get("/api/alerts", headers=hdr_a).json()["items"]
    assert any(a["alert_type"] == "low_stock" for a in alerts)

    # 4. Manual digest check-and-notify
    dig = client.post("/api/alerts/check-and-notify", headers=hdr_a)
    assert dig.status_code == 200, dig.text
    assert dig.json()["flagged_count"] == 1
    assert len(dig.json()["deliveries"]) == 2

    # 5. Test delivery endpoint
    td = client.post("/api/alerts/test-delivery", headers=hdr_a)
    assert td.status_code == 200, td.text
    assert len(td.json()["deliveries"]) == 2

    # 6. Store isolation check
    st_a = client.get("/api/alerts/settings", headers=hdr_a).json()
    st_b = client.get("/api/alerts/settings", headers=hdr_b).json()
    assert len(st_a["deliveries"]) == 8  # 2 create + 2 sale + 2 digest + 2 test
    assert len(st_b["deliveries"]) == 0


def teardown_module(_mod):
    try:
        Path(_tmp.name).unlink(missing_ok=True)
    except Exception:
        pass

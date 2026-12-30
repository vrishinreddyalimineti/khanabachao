"""Real Email (SMTP) & Mobile SMS (Twilio REST) notification engine for KhanaBachao.
Strictly uses server-side environment variables and reports honest delivery status.
Never claims an email/SMS was sent if provider credentials are not configured.
"""
from __future__ import annotations

import smtplib
from email.message import EmailMessage
from typing import Any

import httpx

from app.config import settings


def get_provider_status() -> dict[str, Any]:
    smtp_ok = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASS)
    sms_ok = bool(
        settings.TWILIO_ACCOUNT_SID
        and settings.TWILIO_AUTH_TOKEN
        and settings.TWILIO_FROM_NUMBER
    )
    wa_ok = bool(
        settings.TWILIO_ACCOUNT_SID
        and settings.TWILIO_AUTH_TOKEN
        and settings.TWILIO_WHATSAPP_FROM
    )
    return {
        "email_configured": smtp_ok,
        "sms_configured": sms_ok,
        "whatsapp_configured": wa_ok,
        "email_provider": f"SMTP ({settings.SMTP_HOST})" if smtp_ok else "Unconfigured (set SMTP_HOST, SMTP_USER, SMTP_PASS)",
        "sms_provider": "Twilio SMS" if sms_ok else "Unconfigured (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER)",
    }


def send_email_alert(to_email: str, subject: str, body: str) -> dict[str, Any]:
    recipient = (to_email or "").strip()
    if not recipient:
        return {"channel": "email", "recipient": "", "status": "skipped_no_recipient", "error": "No alert email configured in Store Settings."}
    if not (settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASS):
        return {
            "channel": "email",
            "recipient": recipient,
            "status": "skipped_unconfigured",
            "error": "SMTP credentials not configured on server (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM).",
        }
    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
        msg["To"] = recipient
        msg.set_content(body)
        port = int(settings.SMTP_PORT or 587)
        if port == 465:
            with smtplib.SMTP_SSL(settings.SMTP_HOST, port, timeout=10) as server:
                server.login(settings.SMTP_USER, settings.SMTP_PASS)
                server.send_message(msg)
        else:
            with smtplib.SMTP(settings.SMTP_HOST, port, timeout=10) as server:
                server.starttls()
                server.login(settings.SMTP_USER, settings.SMTP_PASS)
                server.send_message(msg)
        return {"channel": "email", "recipient": recipient, "status": "sent", "error": ""}
    except Exception as exc:
        return {"channel": "email", "recipient": recipient, "status": "failed", "error": str(exc)[:240]}


def send_sms_alert(to_phone: str, body: str) -> dict[str, Any]:
    recipient = (to_phone or "").strip()
    if not recipient:
        return {"channel": "sms", "recipient": "", "status": "skipped_no_recipient", "error": "No mobile number configured in Store Settings."}
    if not (settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.TWILIO_FROM_NUMBER):
        return {
            "channel": "sms",
            "recipient": recipient,
            "status": "skipped_unconfigured",
            "error": "Twilio SMS credentials not configured on server (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER).",
        }
    url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_ACCOUNT_SID}/Messages.json"
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.post(
                url,
                data={"To": recipient, "From": settings.TWILIO_FROM_NUMBER, "Body": body[:1500]},
                auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN),
            )
        if resp.status_code in (200, 201):
            return {"channel": "sms", "recipient": recipient, "status": "sent", "error": ""}
        return {"channel": "sms", "recipient": recipient, "status": "failed", "error": f"Twilio HTTP {resp.status_code}: {resp.text[:160]}"}
    except Exception as exc:
        return {"channel": "sms", "recipient": recipient, "status": "failed", "error": str(exc)[:240]}


def dispatch_store_notification(
    db_obj: Any,
    store: dict[str, Any] | None,
    *,
    subject: str,
    message: str,
    product_id: str | None = None,
    product_name: str = "",
    trigger_type: str = "alert",
) -> list[dict[str, Any]]:
    """Send Email & SMS alerts according to store preferences and log every delivery attempt honestly."""
    if not store:
        return []
    sid = store["id"]
    results: list[dict[str, Any]] = []

    if store.get("email_alerts_enabled", True):
        email_to = (store.get("alert_email") or "").strip()
        if email_to:
            res = send_email_alert(email_to, subject, message)
            db_obj.log_notification_delivery(
                store_id=sid,
                channel="email",
                recipient=email_to,
                subject=subject,
                message=message,
                status=res["status"],
                error=res.get("error", ""),
                product_id=product_id,
                product_name=product_name,
                trigger_type=trigger_type,
            )
            results.append(res)

    if store.get("sms_alerts_enabled", True):
        phone_to = (store.get("alert_phone") or "").strip()
        if phone_to:
            sms_text = f"KhanaBachao Alert: {subject}\n{message}"
            res = send_sms_alert(phone_to, sms_text)
            db_obj.log_notification_delivery(
                store_id=sid,
                channel="sms",
                recipient=phone_to,
                subject=subject,
                message=sms_text,
                status=res["status"],
                error=res.get("error", ""),
                product_id=product_id,
                product_name=product_name,
                trigger_type=trigger_type,
            )
            results.append(res)

    return results

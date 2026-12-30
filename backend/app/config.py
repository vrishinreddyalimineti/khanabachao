from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    APP_NAME: str = "KhanaBachao"
    APP_VERSION: str = "3.0.0"
    APP_ENV: str = os.getenv("APP_ENV", "development")

    JWT_SECRET: str = os.getenv(
        "JWT_SECRET", "shelflife-ai-local-dev-secret-key-2026-change-in-prod"
    )
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_HOURS: int = int(os.getenv("JWT_EXPIRE_HOURS", "48"))

    CORS_ORIGINS: list[str] = [
        o.strip()
        for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000",
        ).split(",")
        if o.strip()
    ]

    DB_MODE: str = os.getenv("DB_MODE", "auto").lower()
    SQLITE_PATH: str = os.getenv("SQLITE_PATH", str(BASE_DIR / "shelflife.db"))

    SUPABASE_URL: str = os.getenv("SUPABASE_URL", "").strip()
    SUPABASE_SERVICE_ROLE_KEY: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    SUPABASE_ANON_KEY: str = os.getenv("SUPABASE_ANON_KEY", "").strip()
    SUPABASE_JWT_SECRET: str = os.getenv("SUPABASE_JWT_SECRET", "").strip()

    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()

    # Optional server-side Email (SMTP) & Mobile SMS (Twilio) alert providers
    SMTP_HOST: str = os.getenv("SMTP_HOST", "").strip()
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "587"))
    SMTP_USER: str = os.getenv("SMTP_USER", "").strip()
    SMTP_PASS: str = os.getenv("SMTP_PASS", "").strip()
    SMTP_FROM: str = os.getenv("SMTP_FROM", "").strip()

    TWILIO_ACCOUNT_SID: str = os.getenv("TWILIO_ACCOUNT_SID", "").strip()
    TWILIO_AUTH_TOKEN: str = os.getenv("TWILIO_AUTH_TOKEN", "").strip()
    TWILIO_FROM_NUMBER: str = os.getenv("TWILIO_FROM_NUMBER", "").strip()
    TWILIO_WHATSAPP_FROM: str = os.getenv("TWILIO_WHATSAPP_FROM", "").strip()

    AUTO_DISCOUNT_DAYS_THRESHOLD: int = int(
        os.getenv("AUTO_DISCOUNT_DAYS_THRESHOLD", "7")
    )
    AUTO_DISCOUNT_PERCENT: float = float(os.getenv("AUTO_DISCOUNT_PERCENT", "50"))

    @property
    def supabase_enabled(self) -> bool:
        if self.DB_MODE == "sqlite":
            return False
        return bool(self.SUPABASE_URL and self.SUPABASE_SERVICE_ROLE_KEY)

    @property
    def active_db_label(self) -> str:
        return "Supabase PostgreSQL" if self.supabase_enabled else "SQLite Local (KhanaBachao Multi-Store)"


settings = Settings()

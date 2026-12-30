from __future__ import annotations

import json
import shutil
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from app.config import settings


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(tzinfo=None).isoformat(timespec="seconds") + "Z"


DEFAULT_ALIASES = [
    ("milk", "doodh", "hi"), ("milk", "दूध", "hi"), ("milk", "paalu", "te"), ("milk", "పాలు", "te"),
    ("bread", "roti", "hi"), ("bread", "ब्रेड", "hi"), ("bread", "బ్రెడ్", "te"),
    ("eggs", "ande", "hi"), ("eggs", "अंडे", "hi"), ("eggs", "gudlu", "te"), ("eggs", "గుడ్లు", "te"),
    ("rice", "chawal", "hi"), ("rice", "चावल", "hi"), ("rice", "biyyam", "te"), ("rice", "బియ్యం", "te"),
    ("sugar", "cheeni", "hi"), ("sugar", "चीनी", "hi"), ("sugar", "panchadara", "te"), ("sugar", "పంచదార", "te"),
    ("curd", "dahi", "hi"), ("curd", "दही", "hi"), ("curd", "perugu", "te"), ("curd", "పెరుగు", "te"),
    ("oil", "tel", "hi"), ("oil", "तेल", "hi"), ("oil", "nune", "te"), ("oil", "నూనె", "te"),
    ("tomato", "tamatar", "hi"), ("tomato", "टमाटर", "hi"), ("tomato", "టమాట", "te"),
    ("onion", "pyaz", "hi"), ("onion", "प्याज", "hi"), ("onion", "ullipaya", "te"), ("onion", "ఉల్లిపాయ", "te"),
    ("potato", "aloo", "hi"), ("potato", "आलू", "hi"), ("potato", "bangaladumpa", "te"),
]


class Database:
    """Multi-store KhanaBachao DB layer: zero auto-seeding, preserves existing accounts & manual data."""

    def __init__(self) -> None:
        self.use_supabase = settings.supabase_enabled
        self.sqlite_path = settings.SQLITE_PATH
        if not self.use_supabase:
            self._bootstrap_persistent_sqlite()
            self._init_sqlite()
            self._migrate_sqlite()

    def _bootstrap_persistent_sqlite(self) -> None:
        """If SQLITE_PATH points to a new persistent volume (e.g. /data/shelflife.db),
        copy the existing bundled DB once without EVER overwriting live persisted data.
        """
        target = Path(self.sqlite_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        bundled = Path(__file__).resolve().parent.parent / "shelflife.db"
        if not target.exists() and bundled.exists() and target.resolve() != bundled.resolve():
            shutil.copy2(str(bundled), str(target))

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.sqlite_path, check_same_thread=False, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = FULL")
        return conn

    def _cols(self, conn: sqlite3.Connection, table: str) -> set[str]:
        return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}

    def _init_sqlite(self) -> None:
        Path(self.sqlite_path).parent.mkdir(parents=True, exist_ok=True)
        with self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS stores (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    store_type TEXT NOT NULL DEFAULT 'Kirana / Grocery',
                    city TEXT DEFAULT '',
                    currency TEXT NOT NULL DEFAULT 'INR',
                    preferred_language TEXT NOT NULL DEFAULT 'en',
                    default_budget REAL NOT NULL DEFAULT 2000,
                    default_lead_time_days INTEGER NOT NULL DEFAULT 2,
                    review_period_days INTEGER NOT NULL DEFAULT 7,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    store_id TEXT,
                    email TEXT UNIQUE NOT NULL,
                    full_name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT 'manager',
                    preferred_language TEXT NOT NULL DEFAULT 'en',
                    password_hash TEXT NOT NULL,
                    store_name TEXT NOT NULL DEFAULT 'My Store',
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS suppliers (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    contact_number TEXT DEFAULT '',
                    address TEXT DEFAULT '',
                    lead_time_days INTEGER NOT NULL DEFAULT 2,
                    min_order_qty REAL NOT NULL DEFAULT 1,
                    delivery_charge REAL NOT NULL DEFAULT 0,
                    is_available INTEGER NOT NULL DEFAULT 1,
                    reliability_score REAL NOT NULL DEFAULT 92,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS products (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    supplier_id TEXT,
                    sku TEXT NOT NULL,
                    barcode TEXT DEFAULT '',
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    brand TEXT DEFAULT '',
                    supplier TEXT DEFAULT '',
                    batch_number TEXT NOT NULL,
                    stock_qty REAL NOT NULL DEFAULT 0,
                    unit TEXT NOT NULL DEFAULT 'pieces',
                    original_price REAL NOT NULL,
                    current_price REAL NOT NULL,
                    cost_price REAL NOT NULL DEFAULT 0,
                    discount_percent REAL NOT NULL DEFAULT 0,
                    auto_discount_enabled INTEGER NOT NULL DEFAULT 1,
                    min_stock_level REAL NOT NULL DEFAULT 5,
                    safety_stock REAL NOT NULL DEFAULT 3,
                    lead_time_days INTEGER NOT NULL DEFAULT 2,
                    storage_capacity REAL,
                    is_essential INTEGER NOT NULL DEFAULT 0,
                    expected_daily_demand REAL,
                    manufacturing_date TEXT,
                    sale_cutoff_at TEXT,
                    expiry_date TEXT NOT NULL,
                    sales_history_7d TEXT NOT NULL DEFAULT '[]',
                    daily_demand_rate REAL DEFAULT NULL,
                    storage_location TEXT DEFAULT '',
                    weight_kg REAL DEFAULT 0.5,
                    status TEXT NOT NULL DEFAULT 'active',
                    discount_applied_at TEXT,
                    is_archived INTEGER NOT NULL DEFAULT 0,
                    is_sample INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS stock_movements (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                    product_name TEXT NOT NULL,
                    batch_number TEXT DEFAULT '',
                    movement_type TEXT NOT NULL,
                    quantity_delta REAL NOT NULL,
                    balance_after REAL NOT NULL DEFAULT 0,
                    reason TEXT DEFAULT '',
                    created_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sales (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                    product_name TEXT NOT NULL,
                    sku TEXT NOT NULL,
                    batch_number TEXT NOT NULL,
                    quantity_sold REAL NOT NULL,
                    unit_price REAL NOT NULL,
                    unit_cost REAL NOT NULL DEFAULT 0,
                    total_revenue REAL NOT NULL,
                    gross_profit REAL NOT NULL DEFAULT 0,
                    discount_percent REAL NOT NULL DEFAULT 0,
                    sold_by TEXT NOT NULL,
                    sale_date TEXT NOT NULL,
                    sold_at TEXT,
                    is_sample INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS customer_requests (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT,
                    product_name TEXT NOT NULL,
                    requested_qty REAL NOT NULL,
                    fulfilled_qty REAL NOT NULL DEFAULT 0,
                    unfulfilled_qty REAL NOT NULL DEFAULT 0,
                    estimated_unit_price REAL NOT NULL DEFAULT 0,
                    estimated_missed_revenue REAL NOT NULL DEFAULT 0,
                    reason TEXT DEFAULT 'Out of stock',
                    requested_at TEXT NOT NULL,
                    recorded_by TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS purchase_budgets (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    period_type TEXT NOT NULL DEFAULT 'weekly',
                    allocated_amount REAL NOT NULL DEFAULT 0,
                    spent_amount REAL NOT NULL DEFAULT 0,
                    committed_amount REAL NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS purchase_orders (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    supplier_id TEXT,
                    supplier_name TEXT DEFAULT 'General Supplier',
                    status TEXT NOT NULL DEFAULT 'draft',
                    budget_allocated REAL NOT NULL DEFAULT 0,
                    total_cost REAL NOT NULL DEFAULT 0,
                    reserved_amount REAL NOT NULL DEFAULT 0,
                    notes TEXT DEFAULT '',
                    approved_by TEXT,
                    approved_at TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS purchase_order_items (
                    id TEXT PRIMARY KEY,
                    order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
                    product_id TEXT NOT NULL,
                    product_name TEXT NOT NULL,
                    batch_number TEXT DEFAULT '',
                    recommended_qty REAL NOT NULL DEFAULT 0,
                    ordered_qty REAL NOT NULL,
                    received_qty REAL NOT NULL DEFAULT 0,
                    unit_cost REAL NOT NULL,
                    line_total REAL NOT NULL,
                    reason TEXT DEFAULT ''
                );
                CREATE TABLE IF NOT EXISTS stock_verifications (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT NOT NULL,
                    product_name TEXT NOT NULL,
                    system_qty REAL NOT NULL,
                    physical_qty REAL NOT NULL,
                    difference REAL NOT NULL,
                    reason TEXT NOT NULL,
                    verified_by TEXT NOT NULL,
                    confirmed_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS waste_records (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT,
                    product_name TEXT NOT NULL,
                    batch_number TEXT DEFAULT '',
                    quantity REAL NOT NULL,
                    unit TEXT NOT NULL,
                    estimated_cost REAL NOT NULL DEFAULT 0,
                    reason TEXT NOT NULL DEFAULT 'Expiry',
                    recorded_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS rescue_plans (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
                    product_name TEXT NOT NULL,
                    batch_number TEXT NOT NULL,
                    plan_type TEXT NOT NULL,
                    discount_percent REAL NOT NULL DEFAULT 0,
                    target_qty REAL NOT NULL DEFAULT 0,
                    original_price REAL NOT NULL DEFAULT 0,
                    deal_price REAL NOT NULL DEFAULT 0,
                    estimated_value_saved REAL NOT NULL DEFAULT 0,
                    estimated_meals INTEGER NOT NULL DEFAULT 0,
                    partner_name TEXT DEFAULT '',
                    notes TEXT DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'proposed',
                    approved_by TEXT,
                    approved_at TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS donations (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
                    product_name TEXT NOT NULL,
                    batch_number TEXT NOT NULL,
                    partner_name TEXT NOT NULL DEFAULT 'FreshBridge Community Food Bank',
                    quantity REAL NOT NULL,
                    unit TEXT NOT NULL,
                    weight_kg REAL NOT NULL DEFAULT 0,
                    estimated_meals INTEGER NOT NULL DEFAULT 0,
                    co2_avoided_kg REAL NOT NULL DEFAULT 0,
                    value_inr REAL NOT NULL DEFAULT 0,
                    donated_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS alerts (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
                    product_name TEXT,
                    alert_type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    recommended_action TEXT,
                    is_read INTEGER NOT NULL DEFAULT 0,
                    is_sample INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS agent_actions (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    agent_name TEXT NOT NULL,
                    action_type TEXT NOT NULL,
                    product_id TEXT,
                    product_name TEXT,
                    summary TEXT NOT NULL,
                    details TEXT DEFAULT '{}',
                    impact_value REAL DEFAULT 0,
                    is_sample INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS import_history (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    dataset_type TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    file_hash TEXT NOT NULL,
                    total_rows INTEGER NOT NULL DEFAULT 0,
                    imported_rows INTEGER NOT NULL DEFAULT 0,
                    rejected_rows INTEGER NOT NULL DEFAULT 0,
                    imported_by TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS product_aliases (
                    id TEXT PRIMARY KEY,
                    store_id TEXT,
                    canonical_name TEXT NOT NULL,
                    alias TEXT NOT NULL,
                    language TEXT NOT NULL DEFAULT 'en'
                );
                CREATE TABLE IF NOT EXISTS store_barcode_catalog (
                    store_id TEXT NOT NULL,
                    barcode TEXT NOT NULL,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'Packaged Goods',
                    brand TEXT DEFAULT '',
                    unit TEXT NOT NULL DEFAULT 'pieces',
                    package_size TEXT DEFAULT '',
                    image_url TEXT DEFAULT '',
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (store_id, barcode)
                );
                CREATE TABLE IF NOT EXISTS notification_deliveries (
                    id TEXT PRIMARY KEY,
                    store_id TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    recipient TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    message TEXT NOT NULL,
                    status TEXT NOT NULL,
                    error TEXT DEFAULT '',
                    product_id TEXT,
                    product_name TEXT DEFAULT '',
                    trigger_type TEXT DEFAULT 'alert',
                    created_at TEXT NOT NULL
                );
                """
            )

    def _migrate_sqlite(self) -> None:
        """Non-destructively add new columns to existing DB without deleting any accounts or manual data."""
        with self._conn() as conn:
            sc = self._cols(conn, "stores")
            for col, ddl in [
                ("store_type", "TEXT NOT NULL DEFAULT 'Kirana / Grocery'"),
                ("preferred_language", "TEXT NOT NULL DEFAULT 'en'"),
                ("default_budget", "REAL NOT NULL DEFAULT 2000"),
                ("default_lead_time_days", "INTEGER NOT NULL DEFAULT 2"),
                ("review_period_days", "INTEGER NOT NULL DEFAULT 7"),
                ("alert_email", "TEXT DEFAULT ''"),
                ("alert_phone", "TEXT DEFAULT ''"),
                ("alert_expiry_days", "INTEGER NOT NULL DEFAULT 7"),
                ("alert_low_stock_threshold", "REAL NOT NULL DEFAULT 5"),
                ("email_alerts_enabled", "INTEGER NOT NULL DEFAULT 1"),
                ("sms_alerts_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ]:
                if col not in sc:
                    conn.execute(f"ALTER TABLE stores ADD COLUMN {col} {ddl}")

            uc = self._cols(conn, "users")
            if "preferred_language" not in uc:
                conn.execute("ALTER TABLE users ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en'")

            pc = self._cols(conn, "products")
            for col, ddl in [
                ("supplier_id", "TEXT"),
                ("brand", "TEXT DEFAULT ''"),
                ("package_size", "TEXT DEFAULT ''"),
                ("image_url", "TEXT DEFAULT ''"),
                ("min_stock_level", "REAL NOT NULL DEFAULT 5"),
                ("safety_stock", "REAL NOT NULL DEFAULT 3"),
                ("lead_time_days", "INTEGER NOT NULL DEFAULT 2"),
                ("storage_capacity", "REAL"),
                ("is_essential", "INTEGER NOT NULL DEFAULT 0"),
                ("expected_daily_demand", "REAL"),
                ("is_archived", "INTEGER NOT NULL DEFAULT 0"),
            ]:
                if col not in pc:
                    conn.execute(f"ALTER TABLE products ADD COLUMN {col} {ddl}")

            slc = self._cols(conn, "sales")
            for col, ddl in [
                ("unit_cost", "REAL NOT NULL DEFAULT 0"),
                ("gross_profit", "REAL NOT NULL DEFAULT 0"),
            ]:
                if col not in slc:
                    conn.execute(f"ALTER TABLE sales ADD COLUMN {col} {ddl}")

            # Populate language alias dictionary once (purely lookup reference, NOT store inventory data!)
            acount = conn.execute("SELECT COUNT(*) FROM product_aliases").fetchone()[0]
            if acount == 0:
                for canon, alias, lang in DEFAULT_ALIASES:
                    conn.execute(
                        "INSERT INTO product_aliases (id, store_id, canonical_name, alias, language) VALUES (?, NULL, ?, ?, ?)",
                        (str(uuid.uuid4()), canon, alias, lang),
                    )

    @staticmethod
    def _norm_product(row: dict[str, Any]) -> dict[str, Any]:
        out = dict(row)
        out["auto_discount_enabled"] = bool(out.get("auto_discount_enabled", True))
        out["is_essential"] = bool(out.get("is_essential", False))
        out["is_archived"] = bool(out.get("is_archived", False))
        out["stock_qty"] = float(out.get("stock_qty", 0))
        out["original_price"] = float(out.get("original_price", 0))
        out["current_price"] = float(out.get("current_price", 0))
        out["cost_price"] = float(out.get("cost_price", 0))
        out["discount_percent"] = float(out.get("discount_percent", 0))
        out["min_stock_level"] = float(out.get("min_stock_level", 5))
        out["safety_stock"] = float(out.get("safety_stock", 3))
        out["lead_time_days"] = int(out.get("lead_time_days", 2))
        out["weight_kg"] = float(out.get("weight_kg", 0.5))
        if not out.get("sale_cutoff_at") and out.get("expiry_date"):
            out["sale_cutoff_at"] = f"{str(out['expiry_date'])[:10]}T23:59"
        hist = out.get("sales_history_7d", [])
        if isinstance(hist, str):
            try:
                hist = json.loads(hist)
            except Exception:
                hist = []
        out["sales_history_7d"] = hist if isinstance(hist, list) else []
        return out

    # ---------- Stores ----------
    def create_store(
        self,
        name: str,
        city: str = "",
        store_type: str = "Kirana / Grocery",
        preferred_language: str = "en",
        default_budget: float = 2000.0,
        default_lead_time_days: int = 2,
        review_period_days: int = 7,
    ) -> dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        record = {
            "id": sid, "name": name.strip(), "store_type": store_type,
            "city": city.strip(), "currency": "INR",
            "preferred_language": preferred_language,
            "default_budget": float(default_budget),
            "default_lead_time_days": int(default_lead_time_days),
            "review_period_days": int(review_period_days),
            "created_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO stores (
                    id, name, store_type, city, currency, preferred_language,
                    default_budget, default_lead_time_days, review_period_days, created_at
                ) VALUES (?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?)""",
                (sid, record["name"], store_type, record["city"], preferred_language, default_budget, default_lead_time_days, review_period_days, now),
            )
        return record

    def get_store(self, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone()
            if not row:
                return None
            d = dict(row)
            d["email_alerts_enabled"] = bool(d.get("email_alerts_enabled", 1))
            d["sms_alerts_enabled"] = bool(d.get("sms_alerts_enabled", 1))
            d["alert_email"] = d.get("alert_email") or ""
            d["alert_phone"] = d.get("alert_phone") or ""
            d["alert_expiry_days"] = int(d.get("alert_expiry_days") or 7)
            d["alert_low_stock_threshold"] = float(d.get("alert_low_stock_threshold") if d.get("alert_low_stock_threshold") is not None else 5)
            return d

    def update_store(self, store_id: str, updates: dict[str, Any]) -> Optional[dict[str, Any]]:
        allowed = {
            "name", "store_type", "city", "preferred_language",
            "default_budget", "default_lead_time_days", "review_period_days",
            "alert_email", "alert_phone", "alert_expiry_days",
            "alert_low_stock_threshold", "email_alerts_enabled", "sms_alerts_enabled",
        }
        clean = {}
        for k, v in updates.items():
            if k in allowed and v is not None:
                clean[k] = int(bool(v)) if k in ("email_alerts_enabled", "sms_alerts_enabled") else v
        if not clean:
            return self.get_store(store_id)
        cols = ", ".join(f"{k} = ?" for k in clean)
        with self._conn() as conn:
            conn.execute(f"UPDATE stores SET {cols} WHERE id = ?", list(clean.values()) + [store_id])
            if "name" in clean:
                conn.execute("UPDATE users SET store_name = ? WHERE store_id = ?", (clean["name"], store_id))
        return self.get_store(store_id)

    # ---------- Users ----------
    def get_user_by_email(self, email: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM users WHERE lower(email) = ?", (email.strip().lower(),)).fetchone()
            return dict(row) if row else None

    def update_user_language(self, user_id: str, language: str) -> None:
        with self._conn() as conn:
            conn.execute("UPDATE users SET preferred_language = ? WHERE id = ?", (language, user_id))

    def create_user(
        self,
        email: str,
        full_name: str,
        password_hash: str,
        role: str = "owner",
        store_name: str = "My Store",
        store_id: Optional[str] = None,
        city: str = "",
        preferred_language: str = "en",
    ) -> dict[str, Any]:
        uid = str(uuid.uuid4())
        now = _now_iso()
        if not store_id:
            store_id = self.create_store(store_name, city=city, preferred_language=preferred_language)["id"]
        rec = {
            "id": uid, "store_id": store_id, "email": email.strip().lower(),
            "full_name": full_name.strip(), "role": role, "preferred_language": preferred_language,
            "password_hash": password_hash, "store_name": store_name.strip(), "created_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO users (id, store_id, email, full_name, role, preferred_language, password_hash, store_name, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (uid, store_id, rec["email"], rec["full_name"], role, preferred_language, password_hash, rec["store_name"], now),
            )
        return rec

    # ---------- Products & Stock Movements ----------
    def list_products(self, store_id: str, include_archived: bool = False) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if include_archived:
                rows = conn.execute("SELECT * FROM products WHERE store_id = ? ORDER BY sale_cutoff_at ASC, name ASC", (store_id,)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM products WHERE store_id = ? AND is_archived = 0 ORDER BY sale_cutoff_at ASC, name ASC", (store_id,)).fetchall()
            return [self._norm_product(dict(r)) for r in rows]

    def get_product(self, product_id: str, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM products WHERE id = ? AND store_id = ?", (product_id, store_id)).fetchone()
            return self._norm_product(dict(row)) if row else None

    def get_product_by_sku(self, sku: str, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM products WHERE lower(sku) = ? AND store_id = ? LIMIT 1", (sku.strip().lower(), store_id)).fetchone()
            return self._norm_product(dict(row)) if row else None

    def get_product_by_barcode(self, barcode: str, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM products WHERE barcode = ? AND store_id = ? ORDER BY sale_cutoff_at ASC LIMIT 1", (barcode.strip(), store_id)).fetchone()
            return self._norm_product(dict(row)) if row else None

    def list_products_by_barcode(self, barcode: str, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM products WHERE barcode = ? AND store_id = ? AND is_archived = 0 ORDER BY sale_cutoff_at ASC, created_at DESC",
                (barcode.strip(), store_id),
            ).fetchall()
            return [self._norm_product(dict(r)) for r in rows]

    def find_duplicate_batch(self, store_id: str, barcode: str, batch_number: str) -> Optional[dict[str, Any]]:
        if not barcode or not barcode.strip() or not batch_number or not batch_number.strip():
            return None
        with self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM products WHERE store_id = ? AND barcode = ? AND lower(batch_number) = ? AND is_archived = 0 LIMIT 1",
                (store_id, barcode.strip(), batch_number.strip().lower()),
            ).fetchone()
            return self._norm_product(dict(row)) if row else None

    def upsert_barcode_catalog(
        self,
        store_id: str,
        barcode: str,
        *,
        name: str,
        category: str = "Packaged Goods",
        brand: str = "",
        unit: str = "pieces",
        package_size: str = "",
        image_url: str = "",
    ) -> None:
        code = (barcode or "").strip()
        if not code or not (name or "").strip():
            return
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO store_barcode_catalog (store_id, barcode, name, category, brand, unit, package_size, image_url, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(store_id, barcode) DO UPDATE SET
                     name = excluded.name,
                     category = excluded.category,
                     brand = CASE WHEN excluded.brand != '' THEN excluded.brand ELSE store_barcode_catalog.brand END,
                     unit = excluded.unit,
                     package_size = CASE WHEN excluded.package_size != '' THEN excluded.package_size ELSE store_barcode_catalog.package_size END,
                     image_url = CASE WHEN excluded.image_url != '' THEN excluded.image_url ELSE store_barcode_catalog.image_url END,
                     updated_at = excluded.updated_at""",
                (store_id, code, name.strip(), category.strip(), (brand or "").strip(), unit.strip(), (package_size or "").strip(), (image_url or "").strip(), _now_iso()),
            )

    def get_barcode_catalog(self, store_id: str, barcode: str) -> Optional[dict[str, Any]]:
        code = (barcode or "").strip()
        if not code:
            return None
        with self._conn() as conn:
            row = conn.execute(
                "SELECT * FROM store_barcode_catalog WHERE store_id = ? AND barcode = ?",
                (store_id, code),
            ).fetchone()
            return dict(row) if row else None

    def create_product(self, store_id: str, data: dict[str, Any], created_by: str = "system") -> dict[str, Any]:
        pid = str(uuid.uuid4())
        now = _now_iso()
        orig = float(data["original_price"])
        disc = float(data.get("discount_percent", 0))
        curr = round(orig * (1.0 - disc / 100.0), 2)
        cutoff = str(data["sale_cutoff_at"]).strip()
        hist = data.get("sales_history_7d") or []
        sku = (data.get("sku") or f"KB-{uuid.uuid4().hex[:6]}").strip().upper()
        stock = float(data["stock_qty"])
        cost = float(data.get("cost_price") if data.get("cost_price") is not None else round(orig * 0.72, 2))
        rec = {
            "id": pid, "store_id": store_id, "supplier_id": data.get("supplier_id"),
            "sku": sku, "barcode": (data.get("barcode") or "").strip(),
            "name": data["name"].strip(), "category": data["category"].strip(),
            "brand": (data.get("brand") or "").strip(),
            "supplier": (data.get("supplier") or "").strip(),
            "batch_number": data["batch_number"].strip().upper(),
            "stock_qty": stock, "unit": (data.get("unit") or "pieces").strip(),
            "original_price": orig, "current_price": curr, "cost_price": cost,
            "discount_percent": disc,
            "auto_discount_enabled": bool(data.get("auto_discount_enabled", True)),
            "min_stock_level": float(data.get("min_stock_level", 5)),
            "safety_stock": float(data.get("safety_stock", 3)),
            "lead_time_days": int(data.get("lead_time_days", 2)),
            "storage_capacity": data.get("storage_capacity"),
            "is_essential": bool(data.get("is_essential", False)),
            "expected_daily_demand": data.get("expected_daily_demand"),
            "manufacturing_date": str(data["manufacturing_date"])[:10] if data.get("manufacturing_date") else None,
            "sale_cutoff_at": cutoff, "expiry_date": cutoff[:10],
            "sales_history_7d": hist, "storage_location": (data.get("storage_location") or "").strip(),
            "package_size": (data.get("package_size") or "").strip(),
            "image_url": (data.get("image_url") or "").strip(),
            "weight_kg": float(data.get("weight_kg") or 0.5),
            "status": data.get("status", "discounted" if disc > 0 else "active"),
            "discount_applied_at": now if disc > 0 else None,
            "is_archived": False, "is_sample": False, "created_at": now, "updated_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO products (
                    id, store_id, supplier_id, sku, barcode, name, category, brand, supplier,
                    batch_number, stock_qty, unit, original_price, current_price, cost_price,
                    discount_percent, auto_discount_enabled, min_stock_level, safety_stock,
                    lead_time_days, storage_capacity, is_essential, expected_daily_demand,
                    manufacturing_date, sale_cutoff_at, expiry_date, sales_history_7d,
                    daily_demand_rate, storage_location, package_size, image_url, weight_kg, status, discount_applied_at,
                    is_archived, is_sample, created_at, updated_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,0,0,?,?)""",
                (
                    pid, store_id, rec["supplier_id"], sku, rec["barcode"], rec["name"],
                    rec["category"], rec["brand"], rec["supplier"], rec["batch_number"],
                    stock, rec["unit"], orig, curr, cost, disc,
                    1 if rec["auto_discount_enabled"] else 0, rec["min_stock_level"],
                    rec["safety_stock"], rec["lead_time_days"], rec["storage_capacity"],
                    1 if rec["is_essential"] else 0, rec["expected_daily_demand"],
                    rec["manufacturing_date"], cutoff, rec["expiry_date"], json.dumps(hist),
                    rec["storage_location"], rec["package_size"], rec["image_url"], rec["weight_kg"], rec["status"],
                    rec["discount_applied_at"], now, now,
                ),
            )
            if stock > 0:
                conn.execute(
                    """INSERT INTO stock_movements (id, store_id, product_id, product_name, batch_number, movement_type, quantity_delta, balance_after, reason, created_by, created_at)
                       VALUES (?, ?, ?, ?, ?, 'opening_stock', ?, ?, 'Initial batch entry', ?, ?)""",
                    (str(uuid.uuid4()), store_id, pid, rec["name"], rec["batch_number"], stock, stock, created_by, now),
                )
        return self._norm_product(rec)

    def update_product(self, product_id: str, store_id: str, updates: dict[str, Any]) -> Optional[dict[str, Any]]:
        allowed = {
            "supplier_id", "sku", "barcode", "name", "category", "brand", "supplier",
            "batch_number", "stock_qty", "unit", "original_price", "current_price",
            "cost_price", "discount_percent", "auto_discount_enabled", "min_stock_level",
            "safety_stock", "lead_time_days", "storage_capacity", "is_essential",
            "expected_daily_demand", "manufacturing_date", "sale_cutoff_at", "expiry_date",
            "sales_history_7d", "storage_location", "package_size", "image_url", "weight_kg", "status", "discount_applied_at", "is_archived",
        }
        clean = {k: v for k, v in updates.items() if k in allowed}
        if "sale_cutoff_at" in clean and clean["sale_cutoff_at"]:
            clean["expiry_date"] = str(clean["sale_cutoff_at"])[:10]
        if "sales_history_7d" in clean and isinstance(clean["sales_history_7d"], list):
            clean["sales_history_7d"] = json.dumps(clean["sales_history_7d"])
        for bool_col in ("auto_discount_enabled", "is_essential", "is_archived"):
            if bool_col in clean:
                clean[bool_col] = 1 if clean[bool_col] else 0
        if not clean:
            return self.get_product(product_id, store_id)
        clean["updated_at"] = _now_iso()
        cols = ", ".join(f"{k} = ?" for k in clean)
        with self._conn() as conn:
            cur = conn.execute(f"UPDATE products SET {cols} WHERE id = ? AND store_id = ?", list(clean.values()) + [product_id, store_id])
            if cur.rowcount == 0:
                return None
        return self.get_product(product_id, store_id)

    def delete_product(self, product_id: str, store_id: str) -> bool:
        with self._conn() as conn:
            return conn.execute("DELETE FROM products WHERE id = ? AND store_id = ?", (product_id, store_id)).rowcount > 0

    def log_movement(self, store_id: str, product_id: str, product_name: str, batch_number: str, movement_type: str, delta: float, balance_after: float, reason: str, created_by: str) -> None:
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO stock_movements (id, store_id, product_id, product_name, batch_number, movement_type, quantity_delta, balance_after, reason, created_by, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (str(uuid.uuid4()), store_id, product_id, product_name, batch_number, movement_type, delta, balance_after, reason, created_by, _now_iso()),
            )

    def list_movements(self, store_id: str, product_id: Optional[str] = None, limit: int = 120) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if product_id:
                rows = conn.execute("SELECT * FROM stock_movements WHERE store_id = ? AND product_id = ? ORDER BY created_at DESC LIMIT ?", (store_id, product_id, limit)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM stock_movements WHERE store_id = ? ORDER BY created_at DESC LIMIT ?", (store_id, limit)).fetchall()
            return [dict(r) for r in rows]

    # ---------- Sales ----------
    def list_sales(self, store_id: str, product_id: Optional[str] = None, limit: int = 300) -> list[dict[str, Any]]:
        with self._conn() as conn:
            if product_id:
                rows = conn.execute("SELECT * FROM sales WHERE store_id = ? AND product_id = ? ORDER BY sale_date DESC, created_at DESC LIMIT ?", (store_id, product_id, limit)).fetchall()
            else:
                rows = conn.execute("SELECT * FROM sales WHERE store_id = ? ORDER BY sale_date DESC, created_at DESC LIMIT ?", (store_id, limit)).fetchall()
            return [dict(r) for r in rows]

    def create_sale(self, store_id: str, record: dict[str, Any]) -> dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        qty = float(record["quantity_sold"])
        unit_price = float(record["unit_price"])
        unit_cost = float(record.get("unit_cost", 0))
        rev = round(qty * unit_price, 2)
        profit = round(qty * (unit_price - unit_cost), 2)
        sold_at = record.get("sold_at") or now
        row = {
            "id": sid, "store_id": store_id, "product_id": record["product_id"],
            "product_name": record["product_name"], "sku": record["sku"],
            "batch_number": record["batch_number"], "quantity_sold": qty,
            "unit_price": unit_price, "unit_cost": unit_cost,
            "total_revenue": rev, "gross_profit": profit,
            "discount_percent": float(record.get("discount_percent", 0)),
            "sold_by": record["sold_by"], "sale_date": record.get("sale_date") or str(sold_at)[:10],
            "sold_at": sold_at, "is_sample": False, "created_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO sales (
                    id, store_id, product_id, product_name, sku, batch_number,
                    quantity_sold, unit_price, unit_cost, total_revenue, gross_profit,
                    discount_percent, sold_by, sale_date, sold_at, is_sample, created_at
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)""",
                (sid, store_id, row["product_id"], row["product_name"], row["sku"], row["batch_number"],
                 qty, unit_price, unit_cost, rev, profit, row["discount_percent"],
                 row["sold_by"], row["sale_date"], sold_at, now),
            )
        return row

    # ---------- Customer Requests (Invisible Demand) ----------
    def list_customer_requests(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM customer_requests WHERE store_id = ? ORDER BY requested_at DESC", (store_id,)).fetchall()]

    def create_customer_request(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        rid = str(uuid.uuid4())
        now = _now_iso()
        req = float(data["requested_qty"])
        ful = float(data.get("fulfilled_qty", 0))
        unful = round(max(0.0, req - ful), 3)
        price = float(data.get("estimated_unit_price", 0))
        missed = round(unful * price, 2)
        row = {
            "id": rid, "store_id": store_id, "product_id": data.get("product_id"),
            "product_name": data["product_name"].strip(), "requested_qty": req,
            "fulfilled_qty": ful, "unfulfilled_qty": unful,
            "estimated_unit_price": price, "estimated_missed_revenue": missed,
            "reason": data.get("reason", "Out of stock"),
            "requested_at": data.get("requested_at") or now,
            "recorded_by": data["recorded_by"],
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO customer_requests (
                    id, store_id, product_id, product_name, requested_qty, fulfilled_qty,
                    unfulfilled_qty, estimated_unit_price, estimated_missed_revenue, reason, requested_at, recorded_by
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (rid, store_id, row["product_id"], row["product_name"], req, ful, unful, price, missed, row["reason"], row["requested_at"], row["recorded_by"]),
            )
        return row

    # ---------- Suppliers ----------
    def list_suppliers(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute("SELECT * FROM suppliers WHERE store_id = ? ORDER BY name ASC", (store_id,)).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["is_available"] = bool(d["is_available"])
                out.append(d)
            return out

    def create_supplier(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        sid = str(uuid.uuid4())
        now = _now_iso()
        rec = {
            "id": sid, "store_id": store_id, "name": data["name"].strip(),
            "contact_number": (data.get("contact_number") or "").strip(),
            "address": (data.get("address") or "").strip(),
            "lead_time_days": int(data.get("lead_time_days", 2)),
            "min_order_qty": float(data.get("min_order_qty", 1)),
            "delivery_charge": float(data.get("delivery_charge", 0)),
            "is_available": bool(data.get("is_available", True)),
            "reliability_score": float(data.get("reliability_score", 92)),
            "created_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO suppliers (id, store_id, name, contact_number, address, lead_time_days, min_order_qty, delivery_charge, is_available, reliability_score, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, store_id, rec["name"], rec["contact_number"], rec["address"], rec["lead_time_days"],
                 rec["min_order_qty"], rec["delivery_charge"], 1 if rec["is_available"] else 0, rec["reliability_score"], now),
            )
        return rec

    def delete_supplier(self, supplier_id: str, store_id: str) -> bool:
        with self._conn() as conn:
            return conn.execute("DELETE FROM suppliers WHERE id = ? AND store_id = ?", (supplier_id, store_id)).rowcount > 0

    # ---------- Budgets & Purchase Orders ----------
    def get_budget_status(self, store_id: str) -> dict[str, Any]:
        store = self.get_store(store_id)
        with self._conn() as conn:
            b = conn.execute("SELECT * FROM purchase_budgets WHERE store_id = ? ORDER BY updated_at DESC LIMIT 1", (store_id,)).fetchone()
            allocated = float(b["allocated_amount"]) if b else float(store.get("default_budget", 2000) if store else 2000)
            period = b["period_type"] if b else "weekly"
            # Compute live committed & spent from actual PO rows so there's zero double-counting!
            committed = conn.execute(
                "SELECT COALESCE(SUM(reserved_amount), 0) FROM purchase_orders WHERE store_id = ? AND status IN ('approved', 'partially_received')",
                (store_id,),
            ).fetchone()[0]
            spent = conn.execute(
                "SELECT COALESCE(SUM(total_cost), 0) FROM purchase_orders WHERE store_id = ? AND status = 'received'",
                (store_id,),
            ).fetchone()[0]
        remaining = round(max(0.0, allocated - float(committed) - float(spent)), 2)
        return {
            "period_type": period,
            "allocated_amount": round(allocated, 2),
            "spent_amount": round(float(spent), 2),
            "committed_amount": round(float(committed), 2),
            "remaining_amount": remaining,
        }

    def set_budget(self, store_id: str, allocated_amount: float, period_type: str = "weekly") -> dict[str, Any]:
        now = _now_iso()
        with self._conn() as conn:
            existing = conn.execute("SELECT id FROM purchase_budgets WHERE store_id = ? LIMIT 1", (store_id,)).fetchone()
            if existing:
                conn.execute(
                    "UPDATE purchase_budgets SET allocated_amount = ?, period_type = ?, updated_at = ? WHERE id = ?",
                    (float(allocated_amount), period_type, now, existing["id"]),
                )
            else:
                conn.execute(
                    "INSERT INTO purchase_budgets (id, store_id, period_type, allocated_amount, spent_amount, committed_amount, updated_at) VALUES (?, ?, ?, ?, 0, 0, ?)",
                    (str(uuid.uuid4()), store_id, period_type, float(allocated_amount), now),
                )
        return self.get_budget_status(store_id)

    def create_purchase_order(self, store_id: str, supplier_name: str, items: list[dict[str, Any]], budget_allocated: float, notes: str = "", approved_by: Optional[str] = None, auto_approve: bool = False) -> dict[str, Any]:
        oid = str(uuid.uuid4())
        now = _now_iso()
        total_cost = round(sum(float(i["ordered_qty"]) * float(i["unit_cost"]) for i in items), 2)
        status = "approved" if auto_approve else "draft"
        reserved = total_cost if auto_approve else 0.0
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO purchase_orders (id, store_id, supplier_name, status, budget_allocated, total_cost, reserved_amount, notes, approved_by, approved_at, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (oid, store_id, supplier_name, status, budget_allocated, total_cost, reserved, notes, approved_by if auto_approve else None, now if auto_approve else None, now),
            )
            for it in items:
                conn.execute(
                    """INSERT INTO purchase_order_items (id, order_id, product_id, product_name, batch_number, recommended_qty, ordered_qty, received_qty, unit_cost, line_total, reason)
                       VALUES (?,?,?,?,?,?,?,0,?,?,?)""",
                    (str(uuid.uuid4()), oid, it["product_id"], it["product_name"], it.get("batch_number", ""),
                     float(it.get("recommended_qty", it["ordered_qty"])), float(it["ordered_qty"]),
                     float(it["unit_cost"]), round(float(it["ordered_qty"]) * float(it["unit_cost"]), 2), it.get("reason", "")),
                )
        return self.get_purchase_order(oid, store_id)

    def list_purchase_orders(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            orders = [dict(r) for r in conn.execute("SELECT * FROM purchase_orders WHERE store_id = ? ORDER BY created_at DESC", (store_id,)).fetchall()]
            for o in orders:
                o["items"] = [dict(i) for i in conn.execute("SELECT * FROM purchase_order_items WHERE order_id = ?", (o["id"],)).fetchall()]
            return orders

    def get_purchase_order(self, order_id: str, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            row = conn.execute("SELECT * FROM purchase_orders WHERE id = ? AND store_id = ?", (order_id, store_id)).fetchone()
            if not row:
                return None
            o = dict(row)
            o["items"] = [dict(i) for i in conn.execute("SELECT * FROM purchase_order_items WHERE order_id = ?", (order_id,)).fetchall()]
            return o

    def update_purchase_order_status(self, order_id: str, store_id: str, updates: dict[str, Any]) -> Optional[dict[str, Any]]:
        cols = ", ".join(f"{k} = ?" for k in updates)
        with self._conn() as conn:
            cur = conn.execute(f"UPDATE purchase_orders SET {cols} WHERE id = ? AND store_id = ?", list(updates.values()) + [order_id, store_id])
            if cur.rowcount == 0:
                return None
        return self.get_purchase_order(order_id, store_id)

    def receive_po_item(self, order_id: str, item_id: str, qty_received: float, store_id: str, actor_email: str) -> dict[str, Any]:
        with self._conn() as conn:
            po = conn.execute("SELECT * FROM purchase_orders WHERE id = ? AND store_id = ?", (order_id, store_id)).fetchone()
            if not po:
                raise ValueError("Purchase order not found")
            if po["status"] not in ("approved", "partially_received"):
                raise ValueError("Only approved purchase orders can receive stock")
            item = conn.execute("SELECT * FROM purchase_order_items WHERE id = ? AND order_id = ?", (item_id, order_id)).fetchone()
            if not item:
                raise ValueError("Order item not found")
            pending = float(item["ordered_qty"]) - float(item["received_qty"])
            if qty_received <= 0 or qty_received > pending + 1e-6:
                raise ValueError(f"Receive qty must be between 0 and pending ({pending:g})")

            new_rec = round(float(item["received_qty"]) + qty_received, 3)
            conn.execute("UPDATE purchase_order_items SET received_qty = ? WHERE id = ?", (new_rec, item_id))

            # Increase actual physical inventory ONLY upon receipt!
            prod = conn.execute("SELECT * FROM products WHERE id = ? AND store_id = ?", (item["product_id"], store_id)).fetchone()
            if prod:
                new_stock = round(float(prod["stock_qty"]) + qty_received, 3)
                conn.execute("UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?", (new_stock, _now_iso(), prod["id"]))
                conn.execute(
                    """INSERT INTO stock_movements (id, store_id, product_id, product_name, batch_number, movement_type, quantity_delta, balance_after, reason, created_by, created_at)
                       VALUES (?, ?, ?, ?, ?, 'purchase_received', ?, ?, ?, ?, ?)""",
                    (str(uuid.uuid4()), store_id, prod["id"], prod["name"], prod["batch_number"], qty_received, new_stock, f"Received PO {order_id[:8]}", actor_email, _now_iso()),
                )

            all_items = conn.execute("SELECT ordered_qty, received_qty, unit_cost FROM purchase_order_items WHERE order_id = ?", (order_id,)).fetchall()
            all_done = all(float(x["received_qty"]) >= float(x["ordered_qty"]) - 1e-6 for x in all_items)
            remaining_reserved = round(sum(max(0.0, float(x["ordered_qty"]) - float(x["received_qty"])) * float(x["unit_cost"]) for x in all_items), 2)
            new_status = "received" if all_done else "partially_received"
            conn.execute("UPDATE purchase_orders SET status = ?, reserved_amount = ? WHERE id = ?", (new_status, remaining_reserved, order_id))
        return self.get_purchase_order(order_id, store_id)

    # ---------- Stock Verification & Waste ----------
    def list_verifications(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM stock_verifications WHERE store_id = ? ORDER BY confirmed_at DESC", (store_id,)).fetchall()]

    def create_verification(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        vid = str(uuid.uuid4())
        now = _now_iso()
        diff = round(float(data["physical_qty"]) - float(data["system_qty"]), 3)
        row = {
            "id": vid, "store_id": store_id, "product_id": data["product_id"],
            "product_name": data["product_name"], "system_qty": float(data["system_qty"]),
            "physical_qty": float(data["physical_qty"]), "difference": diff,
            "reason": data["reason"], "verified_by": data["verified_by"], "confirmed_at": now,
        }
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO stock_verifications (id, store_id, product_id, product_name, system_qty, physical_qty, difference, reason, verified_by, confirmed_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (vid, store_id, row["product_id"], row["product_name"], row["system_qty"], row["physical_qty"], diff, row["reason"], row["verified_by"], now),
            )
            conn.execute("UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ? AND store_id = ?", (row["physical_qty"], now, row["product_id"], store_id))
            conn.execute(
                """INSERT INTO stock_movements (id, store_id, product_id, product_name, batch_number, movement_type, quantity_delta, balance_after, reason, created_by, created_at)
                   VALUES (?, ?, ?, ?, ?, 'manual_correction', ?, ?, ?, ?, ?)""",
                (str(uuid.uuid4()), store_id, row["product_id"], row["product_name"], data.get("batch_number", ""), diff, row["physical_qty"], f"Stock verification: {row['reason']}", row["verified_by"], now),
            )
        return row

    def list_waste_records(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM waste_records WHERE store_id = ? ORDER BY created_at DESC", (store_id,)).fetchall()]

    def create_waste_record(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        wid = str(uuid.uuid4())
        now = _now_iso()
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO waste_records (id, store_id, product_id, product_name, batch_number, quantity, unit, estimated_cost, reason, recorded_by, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (wid, store_id, data.get("product_id"), data["product_name"], data.get("batch_number", ""),
                 float(data["quantity"]), data["unit"], float(data["estimated_cost"]), data["reason"], data["recorded_by"], now),
            )
        return {"id": wid, **data, "created_at": now}

    # ---------- Rescue Plans, Donations, Alerts, Logs, Import History, Aliases ----------
    def list_rescue_plans(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM rescue_plans WHERE store_id = ? ORDER BY created_at DESC", (store_id,)).fetchall()]

    def get_rescue_plan(self, plan_id: str, store_id: str) -> Optional[dict[str, Any]]:
        with self._conn() as conn:
            r = conn.execute("SELECT * FROM rescue_plans WHERE id = ? AND store_id = ?", (plan_id, store_id)).fetchone()
            return dict(r) if r else None

    def create_rescue_plan(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        pid = str(uuid.uuid4())
        now = _now_iso()
        row = {"id": pid, "store_id": store_id, "status": data.get("status", "proposed"), "created_at": now, **data}
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO rescue_plans (id, store_id, product_id, product_name, batch_number, plan_type, discount_percent, target_qty, original_price, deal_price, estimated_value_saved, estimated_meals, partner_name, notes, status, approved_by, approved_at, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (pid, store_id, row["product_id"], row["product_name"], row["batch_number"], row["plan_type"],
                 float(row.get("discount_percent", 0)), float(row.get("target_qty", 0)), float(row.get("original_price", 0)),
                 float(row.get("deal_price", 0)), float(row.get("estimated_value_saved", 0)), int(row.get("estimated_meals", 0)),
                 row.get("partner_name", ""), row.get("notes", ""), row["status"], row.get("approved_by"), row.get("approved_at"), now),
            )
        return row

    def update_rescue_plan(self, plan_id: str, store_id: str, updates: dict[str, Any]) -> Optional[dict[str, Any]]:
        cols = ", ".join(f"{k} = ?" for k in updates)
        with self._conn() as conn:
            cur = conn.execute(f"UPDATE rescue_plans SET {cols} WHERE id = ? AND store_id = ?", list(updates.values()) + [plan_id, store_id])
            if cur.rowcount == 0:
                return None
        return self.get_rescue_plan(plan_id, store_id)

    def list_donations(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM donations WHERE store_id = ? ORDER BY created_at DESC", (store_id,)).fetchall()]

    def create_donation(self, store_id: str, data: dict[str, Any]) -> dict[str, Any]:
        did = str(uuid.uuid4())
        now = _now_iso()
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO donations (id, store_id, product_id, product_name, batch_number, partner_name, quantity, unit, weight_kg, estimated_meals, co2_avoided_kg, value_inr, donated_by, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (did, store_id, data.get("product_id"), data["product_name"], data["batch_number"],
                 data.get("partner_name", "FreshBridge Community Food Bank"), float(data["quantity"]),
                 data["unit"], float(data.get("weight_kg", 0)), int(data.get("estimated_meals", 0)),
                 float(data.get("co2_avoided_kg", 0)), float(data.get("value_inr", 0)), data["donated_by"], now),
            )
        return {"id": did, **data, "created_at": now}

    def list_alerts(self, store_id: str, limit: int = 100) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute("SELECT * FROM alerts WHERE store_id = ? ORDER BY is_read ASC, created_at DESC LIMIT ?", (store_id, limit)).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                d["is_read"] = bool(d["is_read"])
                out.append(d)
            return out

    def create_alert(self, *, store_id: str, product_id: Optional[str], product_name: Optional[str], alert_type: str, severity: str, title: str, message: str, recommended_action: str = "") -> dict[str, Any]:
        aid = str(uuid.uuid4())
        now = _now_iso()
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO alerts (id, store_id, product_id, product_name, alert_type, severity, title, message, recommended_action, is_read, is_sample, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,0,0,?)""",
                (aid, store_id, product_id, product_name, alert_type, severity, title, message, recommended_action, now),
            )
        return {"id": aid, "store_id": store_id, "product_id": product_id, "product_name": product_name, "alert_type": alert_type, "severity": severity, "title": title, "message": message, "recommended_action": recommended_action, "is_read": False, "created_at": now}

    def mark_alert_read(self, alert_id: str, store_id: str) -> bool:
        with self._conn() as conn:
            return conn.execute("UPDATE alerts SET is_read = 1 WHERE id = ? AND store_id = ?", (alert_id, store_id)).rowcount > 0

    def mark_all_alerts_read(self, store_id: str) -> int:
        with self._conn() as conn:
            return conn.execute("UPDATE alerts SET is_read = 1 WHERE store_id = ? AND is_read = 0", (store_id,)).rowcount

    def log_notification_delivery(
        self,
        *,
        store_id: str,
        channel: str,
        recipient: str,
        subject: str,
        message: str,
        status: str,
        error: str = "",
        product_id: Optional[str] = None,
        product_name: str = "",
        trigger_type: str = "alert",
    ) -> dict[str, Any]:
        nid = str(uuid.uuid4())
        now = _now_iso()
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO notification_deliveries
                   (id, store_id, channel, recipient, subject, message, status, error, product_id, product_name, trigger_type, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (nid, store_id, channel, recipient, subject, message, status, error, product_id, product_name, trigger_type, now),
            )
        return {
            "id": nid, "store_id": store_id, "channel": channel, "recipient": recipient,
            "subject": subject, "message": message, "status": status, "error": error,
            "product_id": product_id, "product_name": product_name, "trigger_type": trigger_type, "created_at": now,
        }

    def list_notification_deliveries(self, store_id: str, limit: int = 50) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM notification_deliveries WHERE store_id = ? ORDER BY created_at DESC LIMIT ?",
                (store_id, limit),
            ).fetchall()
            return [dict(r) for r in rows]

    def list_agent_actions(self, store_id: str, limit: int = 80) -> list[dict[str, Any]]:
        with self._conn() as conn:
            rows = conn.execute("SELECT * FROM agent_actions WHERE store_id = ? ORDER BY created_at DESC LIMIT ?", (store_id, limit)).fetchall()
            out = []
            for r in rows:
                d = dict(r)
                try:
                    d["details"] = json.loads(d["details"]) if isinstance(d["details"], str) else d["details"]
                except Exception:
                    d["details"] = {}
                out.append(d)
            return out

    def log_agent_action(self, *, store_id: str, agent_name: str, action_type: str, product_id: Optional[str], product_name: Optional[str], summary: str, details: Optional[dict[str, Any]] = None, impact_value: float = 0.0) -> None:
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO agent_actions (id, store_id, agent_name, action_type, product_id, product_name, summary, details, impact_value, is_sample, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,0,?)""",
                (str(uuid.uuid4()), store_id, agent_name, action_type, product_id, product_name, summary, json.dumps(details or {}), float(impact_value), _now_iso()),
            )

    def check_import_duplicate(self, store_id: str, file_hash: str) -> bool:
        with self._conn() as conn:
            return conn.execute("SELECT id FROM import_history WHERE store_id = ? AND file_hash = ?", (store_id, file_hash)).fetchone() is not None

    def log_import(self, store_id: str, dataset_type: str, file_name: str, file_hash: str, total: int, imported: int, rejected: int, by: str) -> dict[str, Any]:
        iid = str(uuid.uuid4())
        now = _now_iso()
        with self._conn() as conn:
            conn.execute(
                """INSERT INTO import_history (id, store_id, dataset_type, file_name, file_hash, total_rows, imported_rows, rejected_rows, imported_by, created_at)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (iid, store_id, dataset_type, file_name, file_hash, total, imported, rejected, by, now),
            )
        return {"id": iid, "dataset_type": dataset_type, "file_name": file_name, "total_rows": total, "imported_rows": imported, "rejected_rows": rejected, "created_at": now}

    def list_imports(self, store_id: str) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM import_history WHERE store_id = ? ORDER BY created_at DESC", (store_id,)).fetchall()]

    def list_aliases(self, store_id: Optional[str] = None) -> list[dict[str, Any]]:
        with self._conn() as conn:
            return [dict(r) for r in conn.execute("SELECT * FROM product_aliases WHERE store_id IS NULL OR store_id = ?", (store_id or "",)).fetchall()]

    def get_sample_counts(self) -> dict[str, int]:
        with self._conn() as conn:
            return {
                "products": conn.execute("SELECT COUNT(*) FROM products WHERE is_sample = 1").fetchone()[0],
                "sales": conn.execute("SELECT COUNT(*) FROM sales WHERE is_sample = 1").fetchone()[0],
                "alerts": conn.execute("SELECT COUNT(*) FROM alerts WHERE is_sample = 1").fetchone()[0],
                "agent_actions": conn.execute("SELECT COUNT(*) FROM agent_actions WHERE is_sample = 1").fetchone()[0],
            }

    def delete_sample_records(self) -> dict[str, int]:
        with self._conn() as conn:
            return {
                "sales": conn.execute("DELETE FROM sales WHERE is_sample = 1").rowcount,
                "alerts": conn.execute("DELETE FROM alerts WHERE is_sample = 1").rowcount,
                "agent_actions": conn.execute("DELETE FROM agent_actions WHERE is_sample = 1").rowcount,
                "products": conn.execute("DELETE FROM products WHERE is_sample = 1").rowcount,
            }


db = Database()

# KhanaBachao — Implementation Status

**Brand:** KhanaBachao — *"Smarter Stock. Less Waste. Better Business."*
**Design System:** Obsidian (`#101010` / `#191919` / `#242424`) & Champagne Gold (`#D6B77B`)
**Database:** Local multi-store SQLite (zero auto-seeding, preserves all existing accounts & stores) + complete 22-table Supabase PostgreSQL migration ([`backend/supabase_schema.sql`](./backend/supabase_schema.sql)).

## Status

- [x] **Phase 0 — Inspect Existing Project**
- [x] **Phase 1 — KhanaBachao Branding, Custom SVG Logo & Favicon, Obsidian/Gold Theme**
- [x] **Phase 2 & 3 — Multi-Store Auth & Onboarding Settings (INR, EN/HI/TE, Budget, Lead Time, Coverage)**
- [x] **Phase 4 — 22-Table Relational Supabase Schema + Extended SQLite Tables**
- [x] **Phase 5 — Manual Inventory Management + FEFO + Stock Movements**
- [x] **Phase 6 — CSV Dataset Import (Flexible Mapping, Duplicate Block, Sample Templates)**
- [x] **Phase 7 — Record Sales with Stock & Cutoff Guards + Gross Profit**
- [x] **Phase 8 — Invisible Demand Tracking (Customer Requests)**
- [x] **Phase 9 — Explainable Demand Forecasting (`0.60×7d + 0.40×30d`, Zero Fake History)**
- [x] **Phase 10 — Normalized 0–100 Stock Prioritization Engine**
- [x] **Phase 11 — Smart Budget & Purchase Planner (Hero Feature + Full/Partial PO Receipt)**
- [x] **Phase 12 — Multilingual Voice Entry (EN-IN / HI-IN / TE-IN + Indian Aliases)**
- [x] **Phase 13 — Multilingual Interface (EN / HI / TE)**
- [x] **Phase 14 — Expiry Prevention, Rescue Planner, Customer Deals & Donations**
- [x] **Phase 15 — Supplier Management**
- [x] **Phase 16 — Obsidian Dashboard, Today's Action Plan & Real Charts**
- [x] **Phase 17 — Floating KhanaBachao Business Assistant (Real DB Q&A)**
- [x] **Phase 18 — Physical Stock Verification & Adjustments**
- [x] **Phase 19 — Grouped Sidebar Navigation**
- [x] **Phase 20 — Automated Lifecycle & Budget Testing (`₹0`–`₹10,000`) + Production Build**
- [x] **Phase 21 — Public HTTPS Deployment (`khanabachao` URL)** — live at https://khanabachao.up.railway.app (Railway free/trial credits, `$0.00` billed, valid TLS + HTTP 301 → HTTPS redirect verified).
- [x] **v4 — Kirana-Simple 5-Field Entry, Smart Scanner & OCR, Rapid Bulk Scan, Multilingual Voice Fill**
  - DB backup created at `backend/shelflife.db.backup-before-v4`.
  - Simplified 5-field `ProductFormModal` (Manual | Smart Scan | Voice Entry, autocomplete, `+/-` qty, `No expiry`, live discounted price & stock value, expired warning, below-cost warning, `Save` & `Save & Add Another`, collapsible Advanced Details).
  - Upgraded `ScanBarcodeModal` (Single Scan | Rapid Bulk | Label OCR; EAN-13/EAN-8/UPC-A/UPC-E/Code-128/GS1-128/GS1 DataMatrix/QR; camera switch, torch toggle, grayscale+contrast canvas preprocessing + Tesseract.js).
  - Backend `backend/app/ocr_engine.py`, `POST /api/ocr/parse-label`, `GET /api/products/suggest`, `POST /api/products/bulk-save` (groups only matching barcode+batch+expiry), `discount_percent` (`0–100%`) persistence on `POST /api/products`, `below_cost_warning` on `POST /api/products/{id}/apply-discount` (fixed `NameError`!).
  - Clean 5-column `InventoryPage` table + accessible status pills + filters (`All`, `Low stock`, `Out of stock`, `Near expiry`, `Expired`, `Discounted`, `High-demand`, `Slow-moving`) + quick Restock & Apply/Remove Discount modals.
  - All 4 pytest suites passed (`test_v4_simple_entry.py`, `test_api.py`, `test_barcode_flow.py`, `test_bulk_import.py`) and `vite build` passed.

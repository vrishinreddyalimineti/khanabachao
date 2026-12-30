# KhanaBachao

> **Smarter Stock. Less Waste. Better Business.**

**KhanaBachao** is a full-stack, multi-store grocery inventory, demand forecasting, budget allocation, and food waste prevention platform built for Indian kirana shops, mini-marts, and supermarkets.

Designed with an **Obsidian (`#101010` / `#191919` / `#242424`) & Champagne Gold (`#D6B77B`)** premium dark theme, original SVG logo, and full **English / Hindi (हिन्दी) / Telugu (తెలుగు)** support.

---

## Core Features Implemented

- **Real Multi-Store Authentication & Isolation:** Every registered store starts completely empty (zero fake data). Each store's inventory, sales, requests, suppliers, budgets, purchase orders, rescue plans, customer deals, and donations are strictly isolated by `store_id`.
- **Smart Purchase Planner (Hero Feature):** Enter `₹0`, `₹500`, `₹1,000`, `₹2,000`, `₹5,000`, `₹10,000`, or any custom budget. Explainable greedy allocation splits items into **Purchase Now**, **Purchase Later**, and **Avoid Purchasing** without ever exceeding the available budget.
- **Purchase Order Lifecycle:** Approving a PO reserves budget **without** immediately increasing physical stock. Stock increases only upon **partial or full delivery receipt**, logged in `stock_movements`.
- **Manual Inventory Management:** Add Product modal with validation, INR (`₹`) pricing, fractional units (`kg`, `litres`, `pieces`, etc.), manufacturing date, sale cutoff date & time, optional 7-day sales history, batch View/Edit/Delete-with-confirm, and **Record Sale** preventing over-selling or post-cutoff sales.
- **Invisible Demand Tracking:** Record customer requests that couldn't be fulfilled (including products not yet carried), estimate missed revenue separately from actual losses, and fold unmet demand into forecasting.
- **Explainable Demand Forecasting & Prioritization:**
  - `Observed demand = Units sold + Unfulfilled units`
  - `Forecast daily demand = 0.60 × avg_7d + 0.40 × avg_30d` (adapts cleanly when less history exists; displays **"Not enough sales data"** when empty)
  - Normalized `0–100` priority score across 7 factors minus expiry/overstock penalties.
- **Expiry, Rescue Planner, Customer Deals & Donations:** Real-data workflows that **never** recommend discounts or donations for expired batches.
- **Physical Stock Verification:** System vs physical counts with reasons (`Damage`, `Expiry`, `Theft`, `Counting error`, etc.) and confirmed immutable adjustments.
- **CSV Dataset Import:** Flexible column mapping, first-20-row preview, duplicate file blocking, historical sales import without double-deducting stock, and downloadable templates in [`sample_datasets/`](./sample_datasets/).
- **Multilingual Voice Entry & KhanaBachao Assistant:** Browser speech recognition (`en-IN`, `hi-IN`, `te-IN`) with Indian product aliases (`Milk / Doodh / Paalu / పాలు / दूध`) and a floating rule-based business assistant answering strictly from real database records.

---

## Tech Stack

- **Frontend:** React 18, Vite, Tailwind CSS, Recharts, Lucide Icons, EN/HI/TE i18n
- **Backend:** Python FastAPI, Pydantic v2, Uvicorn, HS256 JWT Auth + PBKDF2 hashing
- **Database:** Local SQLite (`backend/shelflife.db` — zero auto-seeding, preserves existing registered stores) + complete 22-table **Supabase PostgreSQL** schema with RLS ([`backend/supabase_schema.sql`](./backend/supabase_schema.sql))

---

## Quick Start (Windows)

### Backend (FastAPI)
```powershell
cd "c:\Code Mentor\shelflife-ai\backend"
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```

### Frontend (React + Vite)
```powershell
cd "c:\Code Mentor\shelflife-ai\frontend"
npm run dev
```

### Run Automated Tests
```powershell
cd "c:\Code Mentor\shelflife-ai\backend"
.\.venv\Scripts\python.exe -m pytest -v
```

### Environment Variables
- Backend: copy `backend/.env.example` → `backend/.env`
- Frontend: copy `frontend/.env.example` → `frontend/.env` (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`)

---

## Connecting Supabase (Beginner Setup)
1. Create a free project at [supabase.com](https://supabase.com).
2. Go to **SQL Editor → New Query**, paste [`backend/supabase_schema.sql`](./backend/supabase_schema.sql), and click **Run** (creates all 22 tables, indexes, and RLS policies).
3. Copy Project URL and Publishable/Anon Key from **Project Settings → API** into `.env`.

---

## Sample CSV Templates
Ready to import via **Import Dataset**:
- [`sample_datasets/sample_inventory.csv`](./sample_datasets/sample_inventory.csv)
- [`sample_datasets/sample_sales.csv`](./sample_datasets/sample_sales.csv)
- [`sample_datasets/sample_suppliers.csv`](./sample_datasets/sample_suppliers.csv)

-- =====================================================================
-- KhanaBachao — 22-Table Relational Supabase PostgreSQL Schema
-- "Smarter Stock. Less Waste. Better Business."
-- Run this in Supabase SQL Editor (Project -> SQL Editor -> New Query)
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'te')),
    avatar_url TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. stores
CREATE TABLE IF NOT EXISTS public.stores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    store_type TEXT NOT NULL DEFAULT 'Kirana / Grocery' CHECK (store_type IN ('Kirana / Grocery', 'Supermarket', 'Mini-Mart', 'Organic Store', 'Dairy & Bakery')),
    city TEXT DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'INR',
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    preferred_language TEXT NOT NULL DEFAULT 'en',
    default_budget NUMERIC(12, 2) NOT NULL DEFAULT 2000.00 CHECK (default_budget >= 0),
    default_lead_time_days INTEGER NOT NULL DEFAULT 2 CHECK (default_lead_time_days >= 0),
    review_period_days INTEGER NOT NULL DEFAULT 7 CHECK (review_period_days >= 1),
    is_demo BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. store_members
CREATE TABLE IF NOT EXISTS public.store_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'manager', 'staff')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, user_id)
);

-- 4. categories
CREATE TABLE IF NOT EXISTS public.categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    is_essential BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, name)
);

-- 5. suppliers
CREATE TABLE IF NOT EXISTS public.suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    contact_number TEXT DEFAULT '',
    address TEXT DEFAULT '',
    lead_time_days INTEGER NOT NULL DEFAULT 2 CHECK (lead_time_days >= 0),
    min_order_qty NUMERIC(12, 3) NOT NULL DEFAULT 1 CHECK (min_order_qty >= 0),
    delivery_charge NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (delivery_charge >= 0),
    is_available BOOLEAN NOT NULL DEFAULT true,
    reliability_score NUMERIC(5, 2) NOT NULL DEFAULT 90.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. products
CREATE TABLE IF NOT EXISTS public.products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    sku TEXT NOT NULL,
    barcode TEXT DEFAULT '',
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    brand TEXT DEFAULT '',
    unit TEXT NOT NULL DEFAULT 'pieces',
    purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    selling_price NUMERIC(12, 2) NOT NULL CHECK (selling_price > 0),
    min_stock_level NUMERIC(12, 3) NOT NULL DEFAULT 5 CHECK (min_stock_level >= 0),
    safety_stock NUMERIC(12, 3) NOT NULL DEFAULT 3 CHECK (safety_stock >= 0),
    lead_time_days INTEGER NOT NULL DEFAULT 2 CHECK (lead_time_days >= 0),
    storage_capacity NUMERIC(12, 3),
    is_essential BOOLEAN NOT NULL DEFAULT false,
    expected_daily_demand NUMERIC(10, 3),
    image_url TEXT DEFAULT '',
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, sku)
);

-- 7. inventory_batches
CREATE TABLE IF NOT EXISTS public.inventory_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    batch_number TEXT NOT NULL,
    quantity NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    manufacturing_date DATE,
    sale_cutoff_at TIMESTAMPTZ,
    expiry_date DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'discounted', 'donated', 'expired', 'cleared')),
    discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. stock_movements (immutable audit ledger)
CREATE TABLE IF NOT EXISTS public.stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    batch_number TEXT DEFAULT '',
    movement_type TEXT NOT NULL CHECK (movement_type IN ('opening_stock', 'purchase_received', 'sale', 'customer_return', 'supplier_return', 'damage', 'expiry', 'donation', 'manual_correction')),
    quantity_delta NUMERIC(12, 3) NOT NULL,
    balance_after NUMERIC(12, 3) NOT NULL DEFAULT 0,
    reason TEXT DEFAULT '',
    reference_id TEXT DEFAULT '',
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. sales
CREATE TABLE IF NOT EXISTS public.sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    total_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    gross_profit NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    sold_by TEXT NOT NULL,
    sale_date DATE NOT NULL DEFAULT CURRENT_DATE,
    sold_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. sale_items
CREATE TABLE IF NOT EXISTS public.sale_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    batch_id UUID REFERENCES public.inventory_batches(id) ON DELETE SET NULL,
    quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL,
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12, 2) NOT NULL
);

-- 11. customer_requests (Invisible Demand Tracking)
CREATE TABLE IF NOT EXISTS public.customer_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    requested_qty NUMERIC(12, 3) NOT NULL CHECK (requested_qty > 0),
    fulfilled_qty NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (fulfilled_qty >= 0),
    unfulfilled_qty NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (unfulfilled_qty >= 0),
    estimated_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    estimated_missed_revenue NUMERIC(12, 2) NOT NULL DEFAULT 0,
    reason TEXT DEFAULT 'Out of stock',
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    recorded_by TEXT NOT NULL
);

-- 12. supplier_products
CREATE TABLE IF NOT EXISTS public.supplier_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    min_order_qty NUMERIC(12, 3) NOT NULL DEFAULT 1,
    pack_size NUMERIC(12, 3) NOT NULL DEFAULT 1,
    is_available BOOLEAN NOT NULL DEFAULT true,
    UNIQUE (supplier_id, product_id)
);

-- 13. purchase_budgets
CREATE TABLE IF NOT EXISTS public.purchase_budgets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    period_type TEXT NOT NULL DEFAULT 'weekly' CHECK (period_type IN ('daily', 'weekly', 'monthly')),
    allocated_amount NUMERIC(12, 2) NOT NULL CHECK (allocated_amount >= 0),
    spent_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (spent_amount >= 0),
    committed_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (committed_amount >= 0),
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    end_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 14. purchase_orders
CREATE TABLE IF NOT EXISTS public.purchase_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    supplier_id UUID REFERENCES public.suppliers(id) ON DELETE SET NULL,
    supplier_name TEXT DEFAULT 'General Supplier',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'partially_received', 'received', 'cancelled')),
    budget_allocated NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    reserved_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 15. purchase_order_items
CREATE TABLE IF NOT EXISTS public.purchase_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    product_name TEXT NOT NULL,
    recommended_qty NUMERIC(12, 3) NOT NULL DEFAULT 0,
    ordered_qty NUMERIC(12, 3) NOT NULL CHECK (ordered_qty > 0),
    received_qty NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost >= 0),
    line_total NUMERIC(12, 2) NOT NULL,
    reason TEXT DEFAULT ''
);

-- 16. stock_verifications
CREATE TABLE IF NOT EXISTS public.stock_verifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    product_name TEXT NOT NULL,
    system_qty NUMERIC(12, 3) NOT NULL,
    physical_qty NUMERIC(12, 3) NOT NULL CHECK (physical_qty >= 0),
    difference NUMERIC(12, 3) NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('Damage', 'Theft', 'Expiry', 'Unrecorded sale', 'Counting error', 'Unknown')),
    verified_by TEXT NOT NULL,
    confirmed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 17. waste_records
CREATE TABLE IF NOT EXISTS public.waste_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    batch_number TEXT DEFAULT '',
    quantity NUMERIC(12, 3) NOT NULL CHECK (quantity > 0),
    unit TEXT NOT NULL,
    estimated_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT 'Expiry',
    recorded_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 18. donations
CREATE TABLE IF NOT EXISTS public.donations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    batch_number TEXT DEFAULT '',
    partner_name TEXT NOT NULL,
    quantity NUMERIC(12, 3) NOT NULL,
    unit TEXT NOT NULL,
    weight_kg NUMERIC(10, 3) DEFAULT 0,
    estimated_meals INTEGER DEFAULT 0,
    co2_avoided_kg NUMERIC(10, 2) DEFAULT 0,
    value_inr NUMERIC(12, 2) DEFAULT 0,
    donated_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 19. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('critical', 'warning', 'info', 'success')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 20. activity_logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    actor_email TEXT NOT NULL,
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 21. import_history
CREATE TABLE IF NOT EXISTS public.import_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    dataset_type TEXT NOT NULL CHECK (dataset_type IN ('inventory', 'sales', 'suppliers', 'requests')),
    file_name TEXT NOT NULL,
    file_hash TEXT NOT NULL,
    total_rows INTEGER NOT NULL DEFAULT 0,
    imported_rows INTEGER NOT NULL DEFAULT 0,
    rejected_rows INTEGER NOT NULL DEFAULT 0,
    imported_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (store_id, file_hash)
);

-- 22. product_aliases (English / Hindi / Telugu product matching)
CREATE TABLE IF NOT EXISTS public.product_aliases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID REFERENCES public.stores(id) ON DELETE CASCADE,
    canonical_name TEXT NOT NULL,
    alias TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en'
);

-- Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_kb_products_store ON public.products(store_id);
CREATE INDEX IF NOT EXISTS idx_kb_batches_store_exp ON public.inventory_batches(store_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_kb_movements_store ON public.stock_movements(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_requests_store ON public.customer_requests(store_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_kb_po_store ON public.purchase_orders(store_id, status);
CREATE INDEX IF NOT EXISTS idx_kb_notifications_store ON public.notifications(store_id, is_read);

-- Enable Row Level Security across all tenant tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waste_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_aliases ENABLE ROW LEVEL SECURITY;

-- Example RLS helper (store isolation)
CREATE OR REPLACE FUNCTION public.is_store_member(target_store UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.store_members
        WHERE store_id = target_store AND user_id = auth.uid()
    );
$$;

CREATE POLICY "Members read own store" ON public.stores
    FOR SELECT USING (public.is_store_member(id));
CREATE POLICY "Members manage store products" ON public.products
    FOR ALL USING (public.is_store_member(store_id)) WITH CHECK (public.is_store_member(store_id));
CREATE POLICY "Members manage store sales" ON public.sales
    FOR ALL USING (public.is_store_member(store_id)) WITH CHECK (public.is_store_member(store_id));
CREATE POLICY "Members manage store requests" ON public.customer_requests
    FOR ALL USING (public.is_store_member(store_id)) WITH CHECK (public.is_store_member(store_id));
CREATE POLICY "Members manage store orders" ON public.purchase_orders
    FOR ALL USING (public.is_store_member(store_id)) WITH CHECK (public.is_store_member(store_id));

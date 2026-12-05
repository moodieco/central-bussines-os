-- >>> 0016_sales_platform.sql
-- Non-destructive migration: Sales Application + Warehouse & Finance Integration

CREATE TABLE IF NOT EXISTS public.sales_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  customer_name text NOT NULL,
  customer_contact text,
  channel text NOT NULL DEFAULT 'LIVE' CHECK (channel IN ('LIVE', 'DIRECT', 'MARKETPLACE', 'OTHER')),
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  total_cogs numeric(14,2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'PAID' CHECK (payment_status IN ('PAID', 'UNPAID', 'PARTIAL', 'REFUNDED')),
  payment_method text NOT NULL DEFAULT 'TRANSFER',
  payment_account_id uuid REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  order_status text NOT NULL DEFAULT 'CONFIRMED' CHECK (order_status IN ('CONFIRMED', 'RETURNED', 'CANCELLED')),
  warehouse_reference_no text,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  ar_id uuid REFERENCES public.accounts_receivable(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id uuid NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2) NOT NULL DEFAULT 0,
  cogs_amount numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no text UNIQUE NOT NULL,
  sales_order_id uuid NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  refund_amount numeric(14,2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  restocked boolean NOT NULL DEFAULT true,
  warehouse_reference_no text,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Extend stock_movements for Sales vs Warehouse Reconciliation
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS movement_category text NOT NULL DEFAULT 'SALES',
  ADD COLUMN IF NOT EXISTS sales_order_id uuid REFERENCES public.sales_orders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_orders_date ON public.sales_orders (order_date DESC, order_status);
CREATE INDEX IF NOT EXISTS idx_sales_order_items_variant ON public.sales_order_items (variant_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_sales_order ON public.stock_movements (sales_order_id, movement_category);

ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales_orders_auth_read" ON public.sales_orders;
CREATE POLICY "sales_orders_auth_read" ON public.sales_orders
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "sales_order_items_auth_read" ON public.sales_order_items;
CREATE POLICY "sales_order_items_auth_read" ON public.sales_order_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "sales_returns_auth_read" ON public.sales_returns;
CREATE POLICY "sales_returns_auth_read" ON public.sales_returns
  FOR SELECT TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE ON public.sales_orders TO authenticated;
GRANT SELECT, INSERT ON public.sales_order_items TO authenticated;
GRANT SELECT, INSERT ON public.sales_returns TO authenticated;

-- >>> 0017_security_hpp_and_rls_hardening.sql
-- 0017_security_hpp_and_rls_hardening.sql
-- Security, Data Integrity & HPP Guard Hardening (Non-destructive)

BEGIN;

-- ============================================================================
-- 1. Fix check_variant_has_hpp case-sensitivity ('approved' lowercase)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_variant_has_hpp(p_variant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_exists boolean := false;
BEGIN
  IF to_regclass('public.hpp_versions') IS NULL THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.hpp_versions
    WHERE variant_id = p_variant_id
      AND unit_cost > 0
      AND lower(approval_status) = 'approved'
  ) INTO v_exists;

  RETURN v_exists;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_variant_has_hpp(uuid) TO authenticated, service_role;

-- ============================================================================
-- 2. Enforce HPP & active product guard inside process_stock_in RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.process_stock_in(
  p_reference_no TEXT,
  p_supplier_or_source TEXT,
  p_notes TEXT,
  p_user_id UUID,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_stock_in_id UUID;
  v_item JSONB;
  v_variant_id UUID;
  v_qty INT;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
  v_var_active BOOLEAN;
  v_prod_active BOOLEAN;
  v_sku TEXT;
BEGIN
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Items cannot be empty';
  END IF;

  INSERT INTO stock_in_transactions (reference_no, supplier_or_source, notes, created_by)
  VALUES (p_reference_no, p_supplier_or_source, p_notes, p_user_id)
  RETURNING id INTO v_stock_in_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_variant_id := (v_item->>'variant_id')::UUID;
    v_qty := (v_item->>'quantity')::INT;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Quantity must be greater than 0 for variant %', v_variant_id;
    END IF;

    SELECT pv.sku, pv.is_active, p.is_active
      INTO v_sku, v_var_active, v_prod_active
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
     WHERE pv.id = v_variant_id;

    IF NOT FOUND OR NOT v_var_active OR NOT v_prod_active THEN
      RAISE EXCEPTION 'SKU % tidak aktif atau sudah diarsipkan', COALESCE(v_sku, v_variant_id::text);
    END IF;

    IF NOT public.check_variant_has_hpp(v_variant_id) THEN
      RAISE EXCEPTION 'Stock cannot be added for SKU % because it does not have an approved HPP. Please enter the HPP in Finance first.', COALESCE(v_sku, v_variant_id::text);
    END IF;

    INSERT INTO stock_in_items (stock_in_id, variant_id, quantity)
    VALUES (v_stock_in_id, v_variant_id, v_qty);

    INSERT INTO inventory_balances (variant_id, available_qty)
    VALUES (v_variant_id, 0)
    ON CONFLICT (variant_id) DO NOTHING;

    SELECT available_qty INTO v_stock_before
    FROM inventory_balances
    WHERE variant_id = v_variant_id
    FOR UPDATE;

    v_stock_after := v_stock_before + v_qty;

    UPDATE inventory_balances
    SET available_qty = v_stock_after, updated_at = now()
    WHERE variant_id = v_variant_id;

    v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO stock_movements (
      movement_code, variant_id, type, movement_category, quantity_delta,
      stock_before, stock_after, reference_type, reference_id, user_id, notes
    )
    VALUES (
      v_mov_code, v_variant_id, 'IN', 'STOCK_IN', v_qty,
      v_stock_before, v_stock_after, 'stock_in', v_stock_in_id, p_user_id, p_notes
    );
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'stock_in_id', v_stock_in_id, 'reference_no', p_reference_no);
END;
$$;

-- ============================================================================
-- 3. Atomic stock deduction helper RPC (prevents overselling race conditions)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.adjust_inventory_atomic(
  p_variant_id UUID,
  p_delta INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before INT;
  v_after INT;
BEGIN
  INSERT INTO inventory_balances (variant_id, available_qty)
  VALUES (p_variant_id, 0)
  ON CONFLICT (variant_id) DO NOTHING;

  SELECT available_qty INTO v_before
  FROM inventory_balances
  WHERE variant_id = p_variant_id
  FOR UPDATE;

  v_after := v_before + p_delta;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Stok tidak mencukupi (tersedia: %, diminta: %)', v_before, ABS(p_delta);
  END IF;

  UPDATE inventory_balances
  SET available_qty = v_after, updated_at = now()
  WHERE variant_id = p_variant_id;

  RETURN jsonb_build_object('ok', true, 'stock_before', v_before, 'stock_after', v_after);
END;
$$;

GRANT EXECUTE ON FUNCTION public.adjust_inventory_atomic(UUID, INT) TO authenticated, service_role;

-- ============================================================================
-- 4. Clean up movement_category on historical non-sales movements
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_movements' AND column_name = 'movement_category'
  ) THEN
    UPDATE public.stock_movements
    SET movement_category = CASE
      WHEN type = 'IN' THEN 'STOCK_IN'
      WHEN type = 'ADJUSTMENT' THEN 'ADJUSTMENT'
      WHEN type IN ('FINISHING_IN', 'FINISHING_OUT') THEN 'FINISHING'
      WHEN type = 'OUT' AND reference_type = 'outbound_manual' AND sales_order_id IS NULL THEN 'INTERNAL'
      ELSE movement_category
    END
    WHERE type <> 'OUT' OR (reference_type = 'outbound_manual' AND sales_order_id IS NULL);
  END IF;
END $$;

-- ============================================================================
-- 5. Backend Permission Helper & Tightened RLS for Finance, Payroll, Sales
-- ============================================================================
CREATE OR REPLACE FUNCTION public.user_has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_active = true
      AND (
        p.role = 'owner'
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id AND r.is_active = true
          JOIN public.role_permissions rp ON rp.role_id = r.id
          WHERE ur.user_id = p.id
            AND rp.permission = p_permission
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.user_has_permission(TEXT) TO authenticated, service_role;

-- Finance tables: require finance:read
DROP POLICY IF EXISTS "fin_accounts_read" ON public.finance_accounts;
CREATE POLICY "fin_accounts_read" ON public.finance_accounts
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_tx_read" ON public.finance_transactions;
CREATE POLICY "fin_tx_read" ON public.finance_transactions
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_recon_read" ON public.bank_reconciliations;
CREATE POLICY "fin_recon_read" ON public.bank_reconciliations
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ar_read" ON public.accounts_receivable;
CREATE POLICY "fin_ar_read" ON public.accounts_receivable
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ar_pay_read" ON public.ar_payments;
CREATE POLICY "fin_ar_pay_read" ON public.ar_payments
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ap_read" ON public.accounts_payable;
CREATE POLICY "fin_ap_read" ON public.accounts_payable
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ap_pay_read" ON public.ap_payments;
CREATE POLICY "fin_ap_pay_read" ON public.ap_payments
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "hpp_versions_read" ON public.hpp_versions;
CREATE POLICY "hpp_versions_read" ON public.hpp_versions
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')) OR (SELECT public.user_has_permission('hpp:manage')));

DROP POLICY IF EXISTS "inv_batches_read" ON public.inventory_batches;
CREATE POLICY "inv_batches_read" ON public.inventory_batches
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "cogs_issues_read" ON public.inventory_cogs_issues;
CREATE POLICY "cogs_issues_read" ON public.inventory_cogs_issues
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "coa_read" ON public.chart_of_accounts;
CREATE POLICY "coa_read" ON public.chart_of_accounts
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "periods_read" ON public.accounting_periods;
CREATE POLICY "periods_read" ON public.accounting_periods
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "journals_read" ON public.journal_entries;
CREATE POLICY "journals_read" ON public.journal_entries
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "journal_lines_read" ON public.journal_lines;
CREATE POLICY "journal_lines_read" ON public.journal_lines
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

-- Payroll tables: strictly restricted (finance:write or finance:approve or own record)
DROP POLICY IF EXISTS "finance_payroll_read" ON public.employee_compensations;
CREATE POLICY "finance_payroll_read" ON public.employee_compensations
  FOR SELECT USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.user_has_permission('finance:write'))
    OR (SELECT public.user_has_permission('finance:approve'))
  );

DROP POLICY IF EXISTS "finance_payroll_items_read" ON public.payroll_items;
CREATE POLICY "finance_payroll_items_read" ON public.payroll_items
  FOR SELECT USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.user_has_permission('finance:write'))
    OR (SELECT public.user_has_permission('finance:approve'))
  );

-- Sales tables: require sales.view or finance:read
DROP POLICY IF EXISTS "sales_orders_auth_read" ON public.sales_orders;
CREATE POLICY "sales_orders_auth_read" ON public.sales_orders
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "sales_order_items_auth_read" ON public.sales_order_items;
CREATE POLICY "sales_order_items_auth_read" ON public.sales_order_items
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "sales_returns_auth_read" ON public.sales_returns;
CREATE POLICY "sales_returns_auth_read" ON public.sales_returns
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

COMMIT;

-- >>> 0019_3nf_normalization_and_indexes.sql
-- 0019_3nf_normalization_and_indexes.sql
-- Non-destructive 3NF Normalization, Organization Scoping, Customer Master,
-- Composite Index Optimization & Shared Dashboard Widget Layouts

BEGIN;

-- ============================================================================
-- 1. Organization Scoping Consistency (Non-destructive + Backfill ORG-001)
-- ============================================================================
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.stock_in_transactions
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.outbound_sessions
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.employee_compensations
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.sales_returns
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

DO $$
DECLARE
  v_org_id UUID;
BEGIN
  SELECT id INTO v_org_id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1;
  IF v_org_id IS NOT NULL THEN
    UPDATE public.products SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.stock_in_transactions SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.outbound_sessions SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.stock_movements SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.employee_compensations SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.payroll_items SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.sales_orders SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.sales_returns SET organization_id = v_org_id WHERE organization_id IS NULL;
  END IF;
END $$;

-- ============================================================================
-- 2. Customer Master Table (3NF) — preserves snapshot columns on orders/AR
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

ALTER TABLE public.accounts_receivable
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customers_read" ON public.customers;
CREATE POLICY "customers_read" ON public.customers
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

GRANT SELECT, INSERT, UPDATE ON public.customers TO authenticated;

-- ============================================================================
-- 3. Composite & Foreign-Key Index Optimization
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_org_active
  ON public.profiles (organization_id, is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_org_category
  ON public.products (organization_id, is_active, category);

CREATE INDEX IF NOT EXISTS idx_stock_movements_org_created
  ON public.stock_movements (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_org_date
  ON public.finance_transactions (organization_id, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_status_date
  ON public.finance_transactions (approval_status, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_account_date
  ON public.finance_transactions (account_id, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_ar_org_status_due
  ON public.accounts_receivable (organization_id, status, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_ap_org_status_due
  ON public.accounts_payable (organization_id, status, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_hpp_org_variant_current
  ON public.hpp_versions (organization_id, variant_id, is_current);

CREATE INDEX IF NOT EXISTS idx_inv_batches_org_variant
  ON public.inventory_batches (organization_id, variant_id, received_at ASC);

CREATE INDEX IF NOT EXISTS idx_journals_org_date_status
  ON public.journal_entries (organization_id, entry_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_payroll_org_period
  ON public.payroll_items (organization_id, period_key, status);

CREATE INDEX IF NOT EXISTS idx_payroll_profile_due
  ON public.payroll_items (profile_id, payment_due_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_orders_org_date
  ON public.sales_orders (organization_id, order_date DESC, order_status);

CREATE INDEX IF NOT EXISTS idx_sales_orders_customer
  ON public.sales_orders (customer_id, order_date DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON public.audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_app_created
  ON public.audit_logs (app_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_org_name
  ON public.customers (organization_id, is_active, name);

-- ============================================================================
-- 4. Shared Dashboard Widget Builder Persistence (All 4 Apps)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.dashboard_widget_layouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_key TEXT NOT NULL CHECK (app_key IN ('warehouse', 'finance', 'sales', 'control')),
  layout JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (profile_id, app_key)
);

CREATE INDEX IF NOT EXISTS idx_widget_layouts_profile_app
  ON public.dashboard_widget_layouts (profile_id, app_key);

ALTER TABLE public.dashboard_widget_layouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "widget_layouts_own" ON public.dashboard_widget_layouts;
CREATE POLICY "widget_layouts_own" ON public.dashboard_widget_layouts
  FOR ALL TO authenticated
  USING (profile_id = (SELECT auth.uid()))
  WITH CHECK (profile_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_widget_layouts TO authenticated;

COMMIT;

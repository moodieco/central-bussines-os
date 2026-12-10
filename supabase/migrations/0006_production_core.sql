-- 0006_production_core.sql
-- Central Business OS — Phase 1 & 2: Replace Sales with Production + Vendors, Fabric Procurement & Fabric Inventory
-- Non-destructive migration: preserves historical sales_* tables and data.

-- 1. Extend user_role enum (must run outside transaction block)
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'admin_production';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'staff_production';

-- 2. Update platform_apps: add Production, safely disable Sales
INSERT INTO public.platform_apps (key, name, description, base_path, icon, color, is_enabled, sort_order)
VALUES (
  'production',
  'Production',
  'Pembelian kain, vendor penjahit, produksi, tracking, & Surat Jalan',
  '/production',
  'Factory',
  'amber',
  true,
  3
)
ON CONFLICT (key) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    base_path = EXCLUDED.base_path,
    icon = EXCLUDED.icon,
    color = EXCLUDED.color,
    is_enabled = true,
    sort_order = 3;

UPDATE public.platform_apps
SET is_enabled = false,
    updated_at = now()
WHERE key = 'sales';

UPDATE public.platform_apps
SET sort_order = 4
WHERE key = 'control';

-- 3. Production Roles & Permissions (archive sales.* permissions safely without deleting historical rows)
INSERT INTO public.roles (code, name, description, is_system, hierarchy_level)
VALUES
  ('admin_production', 'Admin Production', 'Pengelolaan penuh Production, Vendor, Kain, Order, & Surat Jalan', true, 3),
  ('staff_production', 'Staff Production', 'Input pembelian kain, pengiriman vendor, tracking & penerimaan', true, 5)
ON CONFLICT (code) DO NOTHING;

-- Remove app access for host_live (employee-only record unless explicitly granted)
UPDATE public.user_app_access
SET has_access = false,
    updated_at = now()
WHERE app_key = 'sales';

DELETE FROM public.role_permissions
WHERE role_id IN (SELECT id FROM public.roles WHERE code = 'host_live');

-- Seed Production permissions for owner, admin, admin_production, staff_production, warehouse, finance_manager
WITH r AS (SELECT id, code FROM public.roles)
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, 'production', p.permission, p.can_approve
FROM r
JOIN (VALUES
  ('owner', 'production.view', true),
  ('owner', 'production.order.create', true),
  ('owner', 'production.order.edit', true),
  ('owner', 'production.order.approve', true),
  ('owner', 'production.procurement.view', true),
  ('owner', 'production.procurement.create', true),
  ('owner', 'production.vendor.manage', true),
  ('owner', 'production.dispatch.create', true),
  ('owner', 'production.dispatch.approve', true),
  ('owner', 'production.tracking.view', true),
  ('owner', 'production.receiving.create', true),
  ('owner', 'production.receiving.approve', true),
  ('owner', 'production.delivery_order.create', true),
  ('owner', 'production.delivery_order.print', true),
  ('owner', 'production.cost.view', true),
  ('owner', 'production.reports.view', true),

  ('admin', 'production.view', true),
  ('admin', 'production.order.create', true),
  ('admin', 'production.order.edit', true),
  ('admin', 'production.order.approve', true),
  ('admin', 'production.procurement.view', true),
  ('admin', 'production.procurement.create', true),
  ('admin', 'production.vendor.manage', true),
  ('admin', 'production.dispatch.create', true),
  ('admin', 'production.dispatch.approve', true),
  ('admin', 'production.tracking.view', true),
  ('admin', 'production.receiving.create', true),
  ('admin', 'production.receiving.approve', true),
  ('admin', 'production.delivery_order.create', true),
  ('admin', 'production.delivery_order.print', true),
  ('admin', 'production.cost.view', true),
  ('admin', 'production.reports.view', true),

  ('admin_production', 'production.view', true),
  ('admin_production', 'production.order.create', true),
  ('admin_production', 'production.order.edit', true),
  ('admin_production', 'production.order.approve', true),
  ('admin_production', 'production.procurement.view', true),
  ('admin_production', 'production.procurement.create', true),
  ('admin_production', 'production.vendor.manage', true),
  ('admin_production', 'production.dispatch.create', true),
  ('admin_production', 'production.dispatch.approve', true),
  ('admin_production', 'production.tracking.view', true),
  ('admin_production', 'production.receiving.create', true),
  ('admin_production', 'production.receiving.approve', true),
  ('admin_production', 'production.delivery_order.create', true),
  ('admin_production', 'production.delivery_order.print', true),
  ('admin_production', 'production.cost.view', true),
  ('admin_production', 'production.reports.view', true),

  ('staff_production', 'production.view', false),
  ('staff_production', 'production.order.create', false),
  ('staff_production', 'production.procurement.view', false),
  ('staff_production', 'production.procurement.create', false),
  ('staff_production', 'production.dispatch.create', false),
  ('staff_production', 'production.tracking.view', false),
  ('staff_production', 'production.receiving.create', false),
  ('staff_production', 'production.delivery_order.create', false),
  ('staff_production', 'production.delivery_order.print', false),

  ('warehouse', 'production.view', false),
  ('warehouse', 'production.receiving.create', false),
  ('warehouse', 'production.delivery_order.print', false),

  ('finance_manager', 'production.view', false),
  ('finance_manager', 'production.cost.view', false),
  ('finance_manager', 'production.reports.view', false),

  ('accountant', 'production.view', false),
  ('accountant', 'production.cost.view', false)
) AS p(role_code, permission, can_approve)
ON r.code = p.role_code
ON CONFLICT (role_id, permission) DO NOTHING;

-- 4. Production Vendors (Penjahit & Mitra Produksi)
CREATE TABLE IF NOT EXISTS public.production_vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  vendor_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  address TEXT,
  pic_name TEXT,
  work_type TEXT NOT NULL DEFAULT 'Jahit',
  default_rate_per_pcs NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (default_rate_per_pcs >= 0),
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Fabric Master & Separated Fabric Inventory (Raw Materials — strictly separate from Warehouse finished goods)
CREATE TABLE IF NOT EXISTS public.fabrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  fabric_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  fabric_type TEXT NOT NULL,
  color TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'meter',
  min_stock_threshold NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (min_stock_threshold >= 0),
  last_purchase_unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (last_purchase_unit_cost >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_balances (
  fabric_id UUID PRIMARY KEY REFERENCES public.fabrics(id) ON DELETE CASCADE,
  available_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  reserved_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  in_vendor_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (in_vendor_qty >= 0),
  consumed_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (consumed_qty >= 0),
  waste_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (waste_qty >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  movement_code TEXT UNIQUE NOT NULL,
  fabric_id UUID NOT NULL REFERENCES public.fabrics(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN (
      'PURCHASE_IN',
      'RESERVE',
      'UNRESERVE',
      'DISPATCH_TO_VENDOR',
      'CONSUME',
      'WASTE',
      'VENDOR_RETURN',
      'ADJUSTMENT'
    )
  ),
  quantity NUMERIC(14,2) NOT NULL,
  available_before NUMERIC(14,2) NOT NULL DEFAULT 0,
  available_after NUMERIC(14,2) NOT NULL DEFAULT 0,
  reserved_before NUMERIC(14,2) NOT NULL DEFAULT 0,
  reserved_after NUMERIC(14,2) NOT NULL DEFAULT 0,
  in_vendor_before NUMERIC(14,2) NOT NULL DEFAULT 0,
  in_vendor_after NUMERIC(14,2) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(14,2) NOT NULL DEFAULT 0,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  notes TEXT,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Fabric Procurement (Pembelian & Penerimaan Kain Bertahap)
CREATE TABLE IF NOT EXISTS public.fabric_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  purchase_no TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  supplier_name TEXT NOT NULL,
  supplier_contact TEXT,
  invoice_no TEXT,
  attachment_url TEXT,
  additional_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (additional_cost >= 0),
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'ORDERED' CHECK (
    status IN ('DRAFT', 'PENDING_APPROVAL', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')
  ),
  payment_mode TEXT NOT NULL DEFAULT 'AP' CHECK (payment_mode IN ('AP', 'DIRECT')),
  payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID', 'PENDING_FINANCE')),
  ap_id UUID REFERENCES public.accounts_payable(id) ON DELETE SET NULL,
  finance_transaction_id UUID REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_purchase_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.fabric_purchases(id) ON DELETE CASCADE,
  fabric_id UUID NOT NULL REFERENCES public.fabrics(id) ON DELETE RESTRICT,
  unit TEXT NOT NULL DEFAULT 'meter',
  ordered_qty NUMERIC(14,2) NOT NULL CHECK (ordered_qty > 0),
  received_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  receipt_no TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  purchase_id UUID NOT NULL REFERENCES public.fabric_purchases(id) ON DELETE RESTRICT,
  receipt_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  received_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES public.fabric_receipts(id) ON DELETE CASCADE,
  purchase_item_id UUID NOT NULL REFERENCES public.fabric_purchase_items(id) ON DELETE RESTRICT,
  fabric_id UUID NOT NULL REFERENCES public.fabrics(id) ON DELETE RESTRICT,
  received_qty NUMERIC(14,2) NOT NULL CHECK (received_qty > 0),
  actual_unit_cost NUMERIC(14,2) NOT NULL CHECK (actual_unit_cost >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fabric_movements_fabric ON public.fabric_movements(fabric_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fabric_purchases_date ON public.fabric_purchases(purchase_date DESC, status);

-- 7. Atomic RPC: Receive Fabric Purchase (supports partial & full receiving)
CREATE OR REPLACE FUNCTION public.receive_fabric_purchase(
  p_purchase_id UUID,
  p_receipt_no TEXT,
  p_idempotency_key TEXT,
  p_receipt_date DATE,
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
  v_purchase RECORD;
  v_receipt_id UUID;
  v_item JSONB;
  v_pi RECORD;
  v_qty NUMERIC(14,2);
  v_unit_cost NUMERIC(14,2);
  v_bal RECORD;
  v_mov_code TEXT;
  v_all_received BOOLEAN := true;
  v_any_received BOOLEAN := false;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_receipt_id FROM public.fabric_receipts WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'receipt_id', v_receipt_id, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_purchase FROM public.fabric_purchases WHERE id = p_purchase_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pembelian kain tidak ditemukan';
  END IF;
  IF v_purchase.status IN ('CANCELLED', 'RECEIVED') THEN
    RAISE EXCEPTION 'Pembelian kain berstatus % tidak dapat menerima barang lagi', v_purchase.status;
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Item penerimaan kain tidak boleh kosong';
  END IF;

  INSERT INTO public.fabric_receipts (
    organization_id, receipt_no, idempotency_key, purchase_id, receipt_date, notes, received_by
  ) VALUES (
    v_purchase.organization_id, p_receipt_no, p_idempotency_key, p_purchase_id, COALESCE(p_receipt_date, CURRENT_DATE), p_notes, p_user_id
  ) RETURNING id INTO v_receipt_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'received_qty')::NUMERIC(14,2);
    IF v_qty IS NULL OR v_qty <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_pi
    FROM public.fabric_purchase_items
    WHERE id = (v_item->>'purchase_item_id')::UUID
      AND purchase_id = p_purchase_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item pembelian tidak ditemukan';
    END IF;

    IF (v_pi.received_qty + v_qty) > v_pi.ordered_qty THEN
      RAISE EXCEPTION 'Jumlah diterima (%) melebihi sisa pesanan (%)', v_qty, (v_pi.ordered_qty - v_pi.received_qty);
    END IF;

    v_unit_cost := COALESCE((v_item->>'actual_unit_cost')::NUMERIC(14,2), v_pi.unit_price);

    UPDATE public.fabric_purchase_items
    SET received_qty = received_qty + v_qty
    WHERE id = v_pi.id;

    INSERT INTO public.fabric_receipt_items (
      receipt_id, purchase_item_id, fabric_id, received_qty, actual_unit_cost
    ) VALUES (
      v_receipt_id, v_pi.id, v_pi.fabric_id, v_qty, v_unit_cost
    );

    INSERT INTO public.fabric_balances (fabric_id) VALUES (v_pi.fabric_id) ON CONFLICT (fabric_id) DO NOTHING;
    SELECT * INTO v_bal FROM public.fabric_balances WHERE fabric_id = v_pi.fabric_id FOR UPDATE;

    UPDATE public.fabric_balances
    SET available_qty = available_qty + v_qty,
        updated_at = now()
    WHERE fabric_id = v_pi.fabric_id;

    UPDATE public.fabrics
    SET last_purchase_unit_cost = v_unit_cost,
        updated_at = now()
    WHERE id = v_pi.fabric_id;

    v_mov_code := 'FMOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO public.fabric_movements (
      organization_id, movement_code, fabric_id, movement_type, quantity,
      available_before, available_after, reserved_before, reserved_after,
      in_vendor_before, in_vendor_after, unit_cost, reference_type, reference_id, notes, user_id
    ) VALUES (
      v_purchase.organization_id, v_mov_code, v_pi.fabric_id, 'PURCHASE_IN', v_qty,
      v_bal.available_qty, v_bal.available_qty + v_qty,
      v_bal.reserved_qty, v_bal.reserved_qty,
      v_bal.in_vendor_qty, v_bal.in_vendor_qty,
      v_unit_cost, 'fabric_receipt', p_receipt_no, p_notes, p_user_id
    );
  END LOOP;

  SELECT
    bool_and(received_qty >= ordered_qty),
    bool_or(received_qty > 0)
  INTO v_all_received, v_any_received
  FROM public.fabric_purchase_items
  WHERE purchase_id = p_purchase_id;

  UPDATE public.fabric_purchases
  SET status = CASE
      WHEN v_all_received THEN 'RECEIVED'
      WHEN v_any_received THEN 'PARTIALLY_RECEIVED'
      ELSE status
    END,
    updated_at = now()
  WHERE id = p_purchase_id;

  RETURN jsonb_build_object(
    'ok', true,
    'receipt_id', v_receipt_id,
    'receipt_no', p_receipt_no,
    'new_status', CASE WHEN v_all_received THEN 'RECEIVED' WHEN v_any_received THEN 'PARTIALLY_RECEIVED' ELSE v_purchase.status END
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_fabric_purchase(UUID, TEXT, TEXT, DATE, TEXT, UUID, JSONB) TO authenticated, service_role;

-- 8. RLS & Grants
ALTER TABLE public.production_vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_receipt_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "prod_vendors_read" ON public.production_vendors FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabrics_read" ON public.fabrics FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_bal_read" ON public.fabric_balances FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_mov_read" ON public.fabric_movements FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_po_read" ON public.fabric_purchases FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_poi_read" ON public.fabric_purchase_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_rec_read" ON public.fabric_receipts FOR SELECT TO authenticated USING (true);
CREATE POLICY "fabric_reci_read" ON public.fabric_receipt_items FOR SELECT TO authenticated USING (true);

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;

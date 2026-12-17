-- 0006_production_and_surat_jalan.sql
-- Non-destructive migration:
-- 1. Replace Sales app entry with Production in platform_apps (preserving all historical sales_* tables)
-- 2. Production Management (Vendors, Fabric Procurement & Inventory, Production Orders, Dispatches, Tracking, Warehouse Receiving)
-- 3. Finance Production Costing & AP Traceability
-- 4. Automated Surat Jalan (Delivery Orders) with sequential server numbering & immutable template snapshot
-- 5. Organization-isolated RLS & Atomic RPCs

BEGIN;

-- ============================================================================
-- 1. APP REGISTRY, ROLES & PERMISSIONS (Non-destructive Sales archival)
-- ============================================================================
UPDATE public.platform_apps
SET is_enabled = false,
    sort_order = 99,
    updated_at = now()
WHERE key = 'sales';

INSERT INTO public.platform_apps (key, name, description, base_path, icon, color, is_enabled, sort_order)
VALUES (
  'production',
  'Production',
  'Pembelian kain, inventori bahan baku, vendor penjahit, tracking produksi, dan Surat Jalan',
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
    sort_order = 3,
    updated_at = now();

UPDATE public.platform_apps SET sort_order = 4 WHERE key = 'control';

-- Seed Production roles in Central Control
INSERT INTO public.roles (code, name, description, is_system)
VALUES
  ('admin_production', 'Admin Production', 'Pengelolaan penuh modul Production, vendor, procurement, dan Surat Jalan', true),
  ('staff_production', 'Staff Production', 'Input transaksi produksi, pengiriman kain, dan tracking vendor', true)
ON CONFLICT (code) DO NOTHING;

-- Grant production permissions to owner & new production roles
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
  ('staff_production', 'production.delivery_order.create', false),
  ('staff_production', 'production.delivery_order.print', false),
  ('warehouse', 'production.view', false),
  ('warehouse', 'production.tracking.view', false),
  ('warehouse', 'production.receiving.create', false),
  ('warehouse', 'production.delivery_order.print', false),
  ('finance_manager', 'production.view', false),
  ('finance_manager', 'production.cost.view', true),
  ('finance_manager', 'production.reports.view', false)
) AS p(role_code, permission, can_approve)
  ON r.code = p.role_code
ON CONFLICT (role_id, permission) DO NOTHING;

-- Ensure owner has production app access
INSERT INTO public.user_app_access (user_id, app_key, has_access)
SELECT p.id, 'production', true
FROM public.profiles p
WHERE p.role = 'owner'
ON CONFLICT (user_id, app_key) DO UPDATE SET has_access = true;

-- ============================================================================
-- 2. HELPER FUNCTIONS: ORG ISOLATION & ATOMIC DOCUMENT SEQUENCES
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_user_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT organization_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.current_user_org_id() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.document_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  doc_type text NOT NULL,
  period_key text NOT NULL,
  last_seq integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, doc_type, period_key)
);

CREATE OR REPLACE FUNCTION public.next_document_number(
  p_org_id uuid,
  p_doc_type text,
  p_prefix text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period text := to_char(CURRENT_DATE, 'YYYYMM');
  v_seq integer;
BEGIN
  INSERT INTO public.document_sequences (organization_id, doc_type, period_key, last_seq)
  VALUES (p_org_id, p_doc_type, v_period, 1)
  ON CONFLICT (organization_id, doc_type, period_key)
  DO UPDATE SET last_seq = public.document_sequences.last_seq + 1,
                updated_at = now()
  RETURNING last_seq INTO v_seq;

  RETURN p_prefix || '-' || v_period || '-' || lpad(v_seq::text, 4, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.next_document_number(uuid, text, text) TO authenticated, service_role;

-- ============================================================================
-- 3. PRODUCTION VENDORS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.production_vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  vendor_code text NOT NULL,
  name text NOT NULL,
  contact_name text,
  phone text,
  address text,
  pic_name text,
  work_type text NOT NULL DEFAULT 'Jahit',
  sewing_rate numeric(14,2) NOT NULL DEFAULT 0 CHECK (sewing_rate >= 0),
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, vendor_code)
);

-- ============================================================================
-- 4. FABRIC INVENTORY (Separated from Finished Goods Warehouse)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fabric_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  fabric_code text NOT NULL,
  name text NOT NULL,
  fabric_type text NOT NULL,
  color text NOT NULL,
  unit text NOT NULL DEFAULT 'meter',
  min_stock_threshold numeric(14,2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, fabric_code)
);

CREATE TABLE IF NOT EXISTS public.fabric_balances (
  fabric_id uuid PRIMARY KEY REFERENCES public.fabric_items(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  available_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  reserved_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  in_vendor_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (in_vendor_qty >= 0),
  consumed_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (consumed_qty >= 0),
  waste_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (waste_qty >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  movement_code text UNIQUE NOT NULL,
  fabric_id uuid NOT NULL REFERENCES public.fabric_items(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (
    movement_type IN (
      'PROCUREMENT_IN',
      'ALLOCATE',
      'DEALLOCATE',
      'DISPATCH_TO_VENDOR',
      'CONSUME',
      'WASTE',
      'RETURN_FROM_VENDOR',
      'ADJUSTMENT'
    )
  ),
  qty_delta numeric(14,2) NOT NULL,
  bucket_from text,
  bucket_to text,
  reference_type text NOT NULL,
  reference_id uuid,
  production_order_id uuid,
  unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. FABRIC PROCUREMENT
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.fabric_procurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  procurement_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  supplier_name text NOT NULL,
  supplier_contact text,
  invoice_no text,
  status text NOT NULL DEFAULT 'ORDERED' CHECK (
    status IN ('DRAFT', 'PENDING_APPROVAL', 'ORDERED', 'PARTIAL_RECEIVED', 'RECEIVED', 'CANCELLED')
  ),
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  additional_cost numeric(14,2) NOT NULL DEFAULT 0,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID')),
  payable_id uuid REFERENCES public.accounts_payable(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_procurement_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  procurement_id uuid NOT NULL REFERENCES public.fabric_procurements(id) ON DELETE CASCADE,
  fabric_id uuid NOT NULL REFERENCES public.fabric_items(id) ON DELETE RESTRICT,
  fabric_type text NOT NULL,
  fabric_name text NOT NULL,
  color text NOT NULL,
  unit text NOT NULL,
  ordered_qty numeric(14,2) NOT NULL CHECK (ordered_qty > 0),
  received_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.fabric_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  receipt_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  procurement_id uuid NOT NULL REFERENCES public.fabric_procurements(id) ON DELETE RESTRICT,
  procurement_item_id uuid NOT NULL REFERENCES public.fabric_procurement_items(id) ON DELETE RESTRICT,
  fabric_id uuid NOT NULL REFERENCES public.fabric_items(id) ON DELETE RESTRICT,
  received_qty numeric(14,2) NOT NULL CHECK (received_qty > 0),
  actual_unit_cost numeric(14,2) NOT NULL DEFAULT 0,
  notes text,
  received_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 6. PRODUCTION ORDERS, ITEMS & TRACKING TIMELINE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.production_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  po_number text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  target_date date,
  vendor_id uuid NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  fabric_id uuid NOT NULL REFERENCES public.fabric_items(id) ON DELETE RESTRICT,
  estimated_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (estimated_fabric_qty >= 0),
  allocated_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (allocated_fabric_qty >= 0),
  dispatched_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (dispatched_fabric_qty >= 0),
  consumed_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (consumed_fabric_qty >= 0),
  waste_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (waste_fabric_qty >= 0),
  returned_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (returned_fabric_qty >= 0),
  target_qty integer NOT NULL CHECK (target_qty > 0),
  in_production_qty integer NOT NULL DEFAULT 0 CHECK (in_production_qty >= 0),
  completed_sewing_qty integer NOT NULL DEFAULT 0 CHECK (completed_sewing_qty >= 0),
  returned_to_warehouse_qty integer NOT NULL DEFAULT 0 CHECK (returned_to_warehouse_qty >= 0),
  good_received_qty integer NOT NULL DEFAULT 0 CHECK (good_received_qty >= 0),
  defect_qty integer NOT NULL DEFAULT 0 CHECK (defect_qty >= 0),
  shortage_qty integer NOT NULL DEFAULT 0 CHECK (shortage_qty >= 0),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'APPROVED',
      'MATERIAL_PREP',
      'READY_TO_SEND',
      'SENT_TO_VENDOR',
      'IN_PRODUCTION',
      'PARTIALLY_COMPLETED',
      'COMPLETED',
      'PARTIALLY_RECEIVED',
      'RECEIVED_BY_WAREHOUSE',
      'CANCELLED'
    )
  ),
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  product_name text NOT NULL,
  color text NOT NULL,
  size text NOT NULL,
  target_qty integer NOT NULL CHECK (target_qty > 0),
  completed_sewing_qty integer NOT NULL DEFAULT 0 CHECK (completed_sewing_qty >= 0),
  good_received_qty integer NOT NULL DEFAULT 0 CHECK (good_received_qty >= 0),
  defect_qty integer NOT NULL DEFAULT 0 CHECK (defect_qty >= 0),
  shortage_qty integer NOT NULL DEFAULT 0 CHECK (shortage_qty >= 0),
  estimated_fabric_qty numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  event_label text NOT NULL,
  quantity numeric(14,2) NOT NULL DEFAULT 0,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 7. AUTOMATED SURAT JALAN (DELIVERY ORDERS)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  sj_number text UNIQUE NOT NULL,
  sj_type text NOT NULL CHECK (
    sj_type IN ('FABRIC_TO_VENDOR', 'FINISHED_FROM_VENDOR', 'INTER_WAREHOUSE')
  ),
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  reference_type text,
  reference_id uuid,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'CANCELLED')),
  sender_company text NOT NULL,
  sender_address text,
  sender_contact text,
  origin_warehouse text,
  recipient_name text NOT NULL,
  recipient_pic text,
  recipient_address text,
  recipient_phone text,
  sender_pic text,
  driver_name text,
  vehicle_no text,
  notes text,
  prepared_by text,
  handed_over_by text,
  received_by text,
  template_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_order_id uuid NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  item_name text NOT NULL,
  item_code text,
  sku text,
  variant_info text,
  quantity numeric(14,2) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'pcs',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 8. PRODUCTION DISPATCHES (Kirim Kain ke Vendor)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.production_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  dispatch_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  dispatch_date date NOT NULL DEFAULT CURRENT_DATE,
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  fabric_id uuid NOT NULL REFERENCES public.fabric_items(id) ON DELETE RESTRICT,
  qty_sent numeric(14,2) NOT NULL CHECK (qty_sent > 0),
  unit text NOT NULL DEFAULT 'meter',
  target_product_summary text,
  target_qty integer NOT NULL DEFAULT 0,
  sender_pic text,
  receiver_pic text,
  notes text,
  attachment_url text,
  delivery_order_id uuid REFERENCES public.delivery_orders(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 9. PRODUCTION RETURN & WAREHOUSE RECEIVING
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.production_receivings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  receiving_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE RESTRICT,
  vendor_id uuid NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  receiving_date date NOT NULL DEFAULT CURRENT_DATE,
  pic_receiver text,
  inspection_notes text,
  proof_url text,
  leftover_fabric_returned_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (leftover_fabric_returned_qty >= 0),
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_receiving_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receiving_id uuid NOT NULL REFERENCES public.production_receivings(id) ON DELETE CASCADE,
  production_order_item_id uuid NOT NULL REFERENCES public.production_order_items(id) ON DELETE RESTRICT,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  sent_by_vendor_qty integer NOT NULL CHECK (sent_by_vendor_qty >= 0),
  received_qty integer NOT NULL CHECK (received_qty >= 0),
  good_qty integer NOT NULL CHECK (good_qty >= 0),
  defect_qty integer NOT NULL DEFAULT 0 CHECK (defect_qty >= 0),
  shortage_qty integer NOT NULL DEFAULT 0 CHECK (shortage_qty >= 0),
  unit_cost_applied numeric(14,2) NOT NULL DEFAULT 0,
  warehouse_batch_id uuid REFERENCES public.inventory_batches(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 10. PRODUCTION COSTS & FINANCE TRACEABILITY
-- ============================================================================
ALTER TABLE public.accounts_payable
  ADD COLUMN IF NOT EXISTS source_type text,
  ADD COLUMN IF NOT EXISTS source_id uuid,
  ADD COLUMN IF NOT EXISTS idempotency_key text UNIQUE;

CREATE TABLE IF NOT EXISTS public.production_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  cost_category text NOT NULL CHECK (
    cost_category IN ('FABRIC', 'SEWING', 'SCREENPRINT', 'FINISHING', 'TRANSPORT', 'OTHER')
  ),
  description text NOT NULL,
  estimated_amount numeric(14,2) NOT NULL DEFAULT 0,
  actual_amount numeric(14,2) NOT NULL DEFAULT 0,
  vendor_id uuid REFERENCES public.production_vendors(id) ON DELETE SET NULL,
  payable_id uuid REFERENCES public.accounts_payable(id) ON DELETE SET NULL,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  is_capitalized boolean NOT NULL DEFAULT true,
  posted_status text NOT NULL DEFAULT 'DRAFT' CHECK (posted_status IN ('DRAFT', 'POSTED', 'REVERSED')),
  idempotency_key text UNIQUE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 11. ATOMIC RPCs (Idempotent & Race-Safe)
-- ============================================================================

-- A. Receive Fabric Procurement (Partial or Full)
CREATE OR REPLACE FUNCTION public.receive_fabric_procurement(
  p_org_id uuid,
  p_procurement_id uuid,
  p_procurement_item_id uuid,
  p_qty numeric,
  p_actual_unit_cost numeric,
  p_user_id uuid,
  p_idempotency_key text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing record;
  v_proc record;
  v_item record;
  v_receipt_no text;
  v_receipt_id uuid;
  v_all_received boolean;
  v_any_received boolean;
  v_new_status text;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Jumlah penerimaan harus > 0';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, receipt_no INTO v_existing
    FROM public.fabric_receipts
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('duplicate', true, 'receipt_id', v_existing.id, 'receipt_no', v_existing.receipt_no);
    END IF;
  END IF;

  SELECT * INTO v_proc
  FROM public.fabric_procurements
  WHERE id = p_procurement_id AND organization_id = p_org_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pembelian kain tidak ditemukan'; END IF;
  IF v_proc.status IN ('CANCELLED', 'RECEIVED') THEN
    RAISE EXCEPTION 'Status pembelian (%) tidak dapat menerima barang lagi', v_proc.status;
  END IF;

  SELECT * INTO v_item
  FROM public.fabric_procurement_items
  WHERE id = p_procurement_item_id AND procurement_id = p_procurement_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item pembelian kain tidak ditemukan'; END IF;

  IF (v_item.received_qty + p_qty) > v_item.ordered_qty THEN
    RAISE EXCEPTION 'Jumlah diterima melebihi jumlah dipesan (sisa: %)', (v_item.ordered_qty - v_item.received_qty);
  END IF;

  v_receipt_no := public.next_document_number(p_org_id, 'FABRIC_RECEIPT', 'FR');

  INSERT INTO public.fabric_receipts (
    organization_id, receipt_no, idempotency_key, procurement_id,
    procurement_item_id, fabric_id, received_qty, actual_unit_cost, notes, received_by
  ) VALUES (
    p_org_id, v_receipt_no, p_idempotency_key, p_procurement_id,
    p_procurement_item_id, v_item.fabric_id, p_qty, COALESCE(p_actual_unit_cost, v_item.unit_price), p_notes, p_user_id
  )
  RETURNING id INTO v_receipt_id;

  UPDATE public.fabric_procurement_items
  SET received_qty = received_qty + p_qty
  WHERE id = p_procurement_item_id;

  INSERT INTO public.fabric_balances (fabric_id, organization_id, available_qty)
  VALUES (v_item.fabric_id, p_org_id, p_qty)
  ON CONFLICT (fabric_id) DO UPDATE
  SET available_qty = public.fabric_balances.available_qty + p_qty,
      updated_at = now();

  INSERT INTO public.fabric_movements (
    organization_id, movement_code, fabric_id, movement_type,
    qty_delta, bucket_from, bucket_to, reference_type, reference_id,
    unit_cost, notes, created_by
  ) VALUES (
    p_org_id, v_receipt_no || '-MOV', v_item.fabric_id, 'PROCUREMENT_IN',
    p_qty, 'SUPPLIER', 'AVAILABLE', 'fabric_receipt', v_receipt_id,
    COALESCE(p_actual_unit_cost, v_item.unit_price), p_notes, p_user_id
  );

  SELECT
    bool_and(received_qty >= ordered_qty),
    bool_or(received_qty > 0)
  INTO v_all_received, v_any_received
  FROM public.fabric_procurement_items
  WHERE procurement_id = p_procurement_id;

  v_new_status := CASE WHEN v_all_received THEN 'RECEIVED' WHEN v_any_received THEN 'PARTIAL_RECEIVED' ELSE v_proc.status END;

  UPDATE public.fabric_procurements
  SET status = v_new_status, updated_at = now()
  WHERE id = p_procurement_id;

  RETURN jsonb_build_object(
    'duplicate', false,
    'receipt_id', v_receipt_id,
    'receipt_no', v_receipt_no,
    'procurement_status', v_new_status
  );
END;
$$;

-- B. Dispatch Fabric to Vendor (Atomic Stock Deduction from Available/Reserved -> In Vendor)
CREATE OR REPLACE FUNCTION public.dispatch_fabric_to_vendor(
  p_org_id uuid,
  p_po_id uuid,
  p_qty numeric,
  p_dispatch_date date,
  p_sender_pic text,
  p_receiver_pic text,
  p_notes text,
  p_user_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing record;
  v_po record;
  v_bal record;
  v_from_reserved numeric := 0;
  v_from_available numeric := 0;
  v_dispatch_no text;
  v_dispatch_id uuid;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Jumlah kirim harus > 0';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, dispatch_no INTO v_existing
    FROM public.production_dispatches
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('duplicate', true, 'dispatch_id', v_existing.id, 'dispatch_no', v_existing.dispatch_no);
    END IF;
  END IF;

  SELECT * INTO v_po
  FROM public.production_orders
  WHERE id = p_po_id AND organization_id = p_org_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production Order tidak ditemukan'; END IF;
  IF v_po.status = 'CANCELLED' THEN RAISE EXCEPTION 'Production Order sudah dibatalkan'; END IF;

  SELECT * INTO v_bal
  FROM public.fabric_balances
  WHERE fabric_id = v_po.fabric_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stok kain belum tersedia'; END IF;

  IF (v_bal.available_qty + v_bal.reserved_qty) < p_qty THEN
    RAISE EXCEPTION 'Stok kain tidak mencukupi (Tersedia: %, Dialokasikan: %)', v_bal.available_qty, v_bal.reserved_qty;
  END IF;

  -- Prefer consuming PO's reserved/allocated fabric first, then available
  v_from_reserved := LEAST(p_qty, GREATEST(0, v_po.allocated_fabric_qty - v_po.dispatched_fabric_qty), v_bal.reserved_qty);
  v_from_available := p_qty - v_from_reserved;

  IF v_bal.available_qty < v_from_available THEN
    RAISE EXCEPTION 'Stok available kain tidak mencukupi untuk pengiriman (Available: %)', v_bal.available_qty;
  END IF;

  UPDATE public.fabric_balances
  SET reserved_qty = reserved_qty - v_from_reserved,
      available_qty = available_qty - v_from_available,
      in_vendor_qty = in_vendor_qty + p_qty,
      updated_at = now()
  WHERE fabric_id = v_po.fabric_id;

  v_dispatch_no := public.next_document_number(p_org_id, 'PRODUCTION_DISPATCH', 'DSP');

  INSERT INTO public.production_dispatches (
    organization_id, branch_id, dispatch_no, idempotency_key, dispatch_date,
    production_order_id, vendor_id, fabric_id, qty_sent, target_qty,
    sender_pic, receiver_pic, notes, created_by
  ) VALUES (
    p_org_id, v_po.branch_id, v_dispatch_no, p_idempotency_key, COALESCE(p_dispatch_date, CURRENT_DATE),
    p_po_id, v_po.vendor_id, v_po.fabric_id, p_qty, v_po.target_qty,
    p_sender_pic, p_receiver_pic, p_notes, p_user_id
  )
  RETURNING id INTO v_dispatch_id;

  INSERT INTO public.fabric_movements (
    organization_id, movement_code, fabric_id, movement_type,
    qty_delta, bucket_from, bucket_to, reference_type, reference_id,
    production_order_id, notes, created_by
  ) VALUES (
    p_org_id, v_dispatch_no || '-MOV', v_po.fabric_id, 'DISPATCH_TO_VENDOR',
    p_qty, CASE WHEN v_from_reserved > 0 THEN 'RESERVED/AVAILABLE' ELSE 'AVAILABLE' END, 'IN_VENDOR',
    'production_dispatch', v_dispatch_id, p_po_id, p_notes, p_user_id
  );

  UPDATE public.production_orders
  SET dispatched_fabric_qty = dispatched_fabric_qty + p_qty,
      status = CASE
        WHEN status IN ('DRAFT', 'APPROVED', 'MATERIAL_PREP', 'READY_TO_SEND') THEN 'SENT_TO_VENDOR'
        ELSE status
      END,
      updated_at = now()
  WHERE id = p_po_id;

  INSERT INTO public.production_order_events (
    organization_id, production_order_id, event_type, event_label, quantity, actor_id, notes
  ) VALUES (
    p_org_id, p_po_id, 'DISPATCH_TO_VENDOR', 'Kain dikirim ke vendor (' || v_dispatch_no || ')', p_qty, p_user_id, p_notes
  );

  RETURN jsonb_build_object('duplicate', false, 'dispatch_id', v_dispatch_id, 'dispatch_no', v_dispatch_no);
END;
$$;

-- C. Receive Production Finished Goods into Warehouse (Atomic, Idempotent, Good vs Defect/Shortage)
CREATE OR REPLACE FUNCTION public.receive_production_to_warehouse(
  p_org_id uuid,
  p_po_id uuid,
  p_receiving_date date,
  p_pic_receiver text,
  p_inspection_notes text,
  p_leftover_fabric_qty numeric,
  p_items jsonb,
  p_user_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing record;
  v_po record;
  v_rec_no text;
  v_rec_id uuid;
  v_item jsonb;
  v_po_item record;
  v_good integer;
  v_defect integer;
  v_short integer;
  v_recv integer;
  v_sent integer;
  v_unit_cost numeric;
  v_before integer;
  v_after integer;
  v_batch_id uuid;
  v_batch_code text;
  v_total_good integer := 0;
  v_total_defect integer := 0;
  v_total_short integer := 0;
  v_total_sent integer := 0;
  v_new_status text;
  v_all_received boolean;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, receiving_no INTO v_existing
    FROM public.production_receivings
    WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('duplicate', true, 'receiving_id', v_existing.id, 'receiving_no', v_existing.receiving_no);
    END IF;
  END IF;

  SELECT * INTO v_po
  FROM public.production_orders
  WHERE id = p_po_id AND organization_id = p_org_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production Order tidak ditemukan'; END IF;
  IF v_po.status = 'CANCELLED' THEN RAISE EXCEPTION 'Production Order sudah dibatalkan'; END IF;

  v_rec_no := public.next_document_number(p_org_id, 'PRODUCTION_RECEIVING', 'PRV');

  INSERT INTO public.production_receivings (
    organization_id, branch_id, receiving_no, idempotency_key, production_order_id,
    vendor_id, receiving_date, pic_receiver, inspection_notes,
    leftover_fabric_returned_qty, created_by
  ) VALUES (
    p_org_id, v_po.branch_id, v_rec_no, p_idempotency_key, p_po_id,
    v_po.vendor_id, COALESCE(p_receiving_date, CURRENT_DATE), p_pic_receiver, p_inspection_notes,
    COALESCE(p_leftover_fabric_qty, 0), p_user_id
  )
  RETURNING id INTO v_rec_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    SELECT * INTO v_po_item
    FROM public.production_order_items
    WHERE id = (v_item->>'production_order_item_id')::uuid
      AND production_order_id = p_po_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item Production Order tidak ditemukan'; END IF;

    v_sent := COALESCE((v_item->>'sent_by_vendor_qty')::integer, 0);
    v_recv := COALESCE((v_item->>'received_qty')::integer, 0);
    v_good := COALESCE((v_item->>'good_qty')::integer, 0);
    v_defect := COALESCE((v_item->>'defect_qty')::integer, 0);
    v_short := COALESCE((v_item->>'shortage_qty')::integer, GREATEST(0, v_sent - v_recv));
    v_unit_cost := COALESCE((v_item->>'unit_cost_applied')::numeric, 0);

    IF v_good + v_defect > v_recv THEN
      RAISE EXCEPTION 'Jumlah layak jual + cacat melebihi jumlah diterima untuk SKU %', v_po_item.sku;
    END IF;

    v_batch_id := NULL;
    IF v_good > 0 THEN
      -- Lock and update finished goods Warehouse balance atomically
      INSERT INTO public.inventory_balances (variant_id, available_qty, finishing_qty)
      VALUES (v_po_item.variant_id, 0, 0)
      ON CONFLICT (variant_id) DO NOTHING;

      SELECT available_qty INTO v_before
      FROM public.inventory_balances
      WHERE variant_id = v_po_item.variant_id
      FOR UPDATE;

      v_after := v_before + v_good;

      UPDATE public.inventory_balances
      SET available_qty = v_after, updated_at = now()
      WHERE variant_id = v_po_item.variant_id;

      INSERT INTO public.stock_movements (
        movement_code, variant_id, type, movement_category,
        quantity_delta, stock_before, stock_after,
        reference_type, reference_id, notes, created_by
      ) VALUES (
        v_rec_no || '-' || v_po_item.sku, v_po_item.variant_id, 'IN', 'PRODUCTION_RECEIVING',
        v_good, v_before, v_after,
        'production_receiving', v_rec_id,
        'Penerimaan produksi ' || v_po.po_number || ' (' || v_rec_no || ')', p_user_id
      );

      v_batch_code := 'BCH-' || v_rec_no || '-' || left(v_po_item.sku, 8);
      INSERT INTO public.inventory_batches (
        batch_code, variant_id, source_type, source_reference_id,
        cost_basis, initial_qty, remaining_qty, unit_cost, notes, created_by
      ) VALUES (
        v_batch_code, v_po_item.variant_id, 'production', v_rec_id,
        'actual_production_cost', v_good, v_good, v_unit_cost,
        'Batch produksi ' || v_po.po_number, p_user_id
      )
      RETURNING id INTO v_batch_id;
    END IF;

    INSERT INTO public.production_receiving_items (
      receiving_id, production_order_item_id, variant_id, sku,
      sent_by_vendor_qty, received_qty, good_qty, defect_qty, shortage_qty,
      unit_cost_applied, warehouse_batch_id
    ) VALUES (
      v_rec_id, v_po_item.id, v_po_item.variant_id, v_po_item.sku,
      v_sent, v_recv, v_good, v_defect, v_short, v_unit_cost, v_batch_id
    );

    UPDATE public.production_order_items
    SET good_received_qty = good_received_qty + v_good,
        defect_qty = defect_qty + v_defect,
        shortage_qty = shortage_qty + v_short
    WHERE id = v_po_item.id;

    v_total_good := v_total_good + v_good;
    v_total_defect := v_total_defect + v_defect;
    v_total_short := v_total_short + v_short;
    v_total_sent := v_total_sent + v_sent;
  END LOOP;

  -- Return leftover fabric if any
  IF COALESCE(p_leftover_fabric_qty, 0) > 0 THEN
    UPDATE public.fabric_balances
    SET in_vendor_qty = GREATEST(0, in_vendor_qty - p_leftover_fabric_qty),
        available_qty = available_qty + p_leftover_fabric_qty,
        updated_at = now()
    WHERE fabric_id = v_po.fabric_id;

    INSERT INTO public.fabric_movements (
      organization_id, movement_code, fabric_id, movement_type,
      qty_delta, bucket_from, bucket_to, reference_type, reference_id,
      production_order_id, notes, created_by
    ) VALUES (
      p_org_id, v_rec_no || '-FABRET', v_po.fabric_id, 'RETURN_FROM_VENDOR',
      p_leftover_fabric_qty, 'IN_VENDOR', 'AVAILABLE', 'production_receiving', v_rec_id,
      p_po_id, 'Pengembalian sisa kain dari vendor', p_user_id
    );
  END IF;

  SELECT bool_and((good_received_qty + defect_qty + shortage_qty) >= target_qty)
  INTO v_all_received
  FROM public.production_order_items
  WHERE production_order_id = p_po_id;

  v_new_status := CASE WHEN COALESCE(v_all_received, false) THEN 'RECEIVED_BY_WAREHOUSE' ELSE 'PARTIALLY_RECEIVED' END;

  UPDATE public.production_orders
  SET returned_to_warehouse_qty = returned_to_warehouse_qty + v_total_sent,
      good_received_qty = good_received_qty + v_total_good,
      defect_qty = defect_qty + v_total_defect,
      shortage_qty = shortage_qty + v_total_short,
      returned_fabric_qty = returned_fabric_qty + COALESCE(p_leftover_fabric_qty, 0),
      status = v_new_status,
      updated_at = now()
  WHERE id = p_po_id;

  INSERT INTO public.production_order_events (
    organization_id, production_order_id, event_type, event_label, quantity, actor_id, notes
  ) VALUES (
    p_org_id, p_po_id, 'WAREHOUSE_RECEIVING',
    'Warehouse menerima ' || v_total_good || ' pcs baik, ' || v_total_defect || ' cacat, ' || v_total_short || ' kurang (' || v_rec_no || ')',
    v_total_good, p_user_id, p_inspection_notes
  );

  RETURN jsonb_build_object(
    'duplicate', false,
    'receiving_id', v_rec_id,
    'receiving_no', v_rec_no,
    'good_qty', v_total_good,
    'status', v_new_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_fabric_procurement(uuid, uuid, uuid, numeric, numeric, uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dispatch_fabric_to_vendor(uuid, uuid, numeric, date, text, text, text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.receive_production_to_warehouse(uuid, uuid, date, text, text, numeric, jsonb, uuid, text) TO authenticated, service_role;

-- ============================================================================
-- 12. RLS POLICIES (Organization Isolation + Permission Check)
-- ============================================================================
ALTER TABLE public.document_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_procurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_procurement_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabric_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_receivings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_receiving_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_costs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "prod_vendors_org_read" ON public.production_vendors
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_fabric_org_read" ON public.fabric_items
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_fabric_bal_read" ON public.fabric_balances
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_fabric_mov_read" ON public.fabric_movements
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_proc_read" ON public.fabric_procurements
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.procurement.view'));
CREATE POLICY "prod_orders_read" ON public.production_orders
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_events_read" ON public.production_order_events
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.tracking.view'));
CREATE POLICY "prod_sj_read" ON public.delivery_orders
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_disp_read" ON public.production_dispatches
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_recv_read" ON public.production_receivings
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.view'));
CREATE POLICY "prod_costs_read" ON public.production_costs
  FOR SELECT USING (organization_id = public.current_user_org_id() AND public.user_has_permission('production.cost.view'));

GRANT SELECT, INSERT, UPDATE ON
  public.document_sequences,
  public.production_vendors,
  public.fabric_items,
  public.fabric_balances,
  public.fabric_movements,
  public.fabric_procurements,
  public.fabric_procurement_items,
  public.fabric_receipts,
  public.production_orders,
  public.production_order_items,
  public.production_order_events,
  public.delivery_orders,
  public.delivery_order_items,
  public.production_dispatches,
  public.production_receivings,
  public.production_receiving_items,
  public.production_costs
TO authenticated, service_role;

COMMIT;

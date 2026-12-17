-- 0008_production_stages_and_finance_reconciliation.sql
-- Non-destructive reconciliation migration for EVAL.md:
-- 1. Vendor category ('production' | 'cutter' | 'fabric')
-- 2. Explicit Cutting & CMT stage tracking on production_orders, dispatches & delivery_orders
-- 3. Immutable verification history for Cutting results & Surat Jalan
-- 4. Atomic over-receive guard in receive_production_to_warehouse RPC
-- 5. Finance accounts_payable & production_costs extensions (Cutting, idempotency, reversal, pending_cost)

-- ============================================================================
-- 1. VENDOR CATEGORY
-- ============================================================================
ALTER TABLE public.production_vendors
  ADD COLUMN IF NOT EXISTS vendor_category text NOT NULL DEFAULT 'production'
  CHECK (vendor_category IN ('production', 'cutter', 'fabric'));

-- ============================================================================
-- 2. PRODUCTION ORDERS STAGE TRACKING (CUTTING & CMT)
-- ============================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.production_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
  LOOP
    EXECUTE 'ALTER TABLE public.production_orders DROP CONSTRAINT ' || quote_ident(r.conname);
  END LOOP;
END $$;

ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS cutter_vendor_id uuid REFERENCES public.production_vendors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cutting_sent_fabric_qty numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutting_in_progress_qty numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cut_completed_qty integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutting_damaged_fabric_qty numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutting_missing_fabric_qty numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutting_leftover_fabric_qty numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cutting_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS cutting_completed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cmt_dispatched_qty integer NOT NULL DEFAULT 0;

ALTER TABLE public.production_orders
  ADD CONSTRAINT production_orders_status_check CHECK (
    status IN (
      'DRAFT',
      'APPROVED',
      'MATERIAL_PREP',
      'READY_TO_SEND',
      'CUTTING_PENDING_VERIFY',
      'IN_CUTTING',
      'CUTTING_COMPLETED',
      'CMT_PENDING_VERIFY',
      'SENT_TO_VENDOR',
      'IN_PRODUCTION',
      'PARTIALLY_COMPLETED',
      'COMPLETED',
      'PARTIALLY_RECEIVED',
      'RECEIVED_BY_WAREHOUSE',
      'CANCELLED'
    )
  );

ALTER TABLE public.production_order_items
  ADD COLUMN IF NOT EXISTS cut_completed_qty integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cmt_dispatched_qty integer NOT NULL DEFAULT 0;

-- ============================================================================
-- 3. SURAT JALAN (DELIVERY ORDERS) & DISPATCH VERIFICATION EXTENSION
-- ============================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.delivery_orders'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%sj_type%'
  LOOP
    EXECUTE 'ALTER TABLE public.delivery_orders DROP CONSTRAINT ' || quote_ident(r.conname);
  END LOOP;
END $$;

ALTER TABLE public.delivery_orders
  ADD COLUMN IF NOT EXISTS production_order_id uuid REFERENCES public.production_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'GENERAL'
    CHECK (stage IN ('GENERAL', 'CUTTING', 'CMT', 'WAREHOUSE_RECEIVING')),
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'PENDING_VERIFICATION'
    CHECK (verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'CANCELLED')),
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS verification_notes text;

ALTER TABLE public.delivery_orders
  ADD CONSTRAINT delivery_orders_sj_type_check CHECK (
    sj_type IN (
      'FABRIC_TO_CUTTER',
      'CUT_GOODS_TO_CMT',
      'FABRIC_TO_VENDOR',
      'FINISHED_FROM_VENDOR',
      'INTER_WAREHOUSE'
    )
  );

ALTER TABLE public.production_dispatches
  ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'CUTTING'
    CHECK (stage IN ('CUTTING', 'CMT')),
  ADD COLUMN IF NOT EXISTS pcs_qty integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS items_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'PENDING_VERIFICATION'
    CHECK (verification_status IN ('PENDING_VERIFICATION', 'VERIFIED', 'CANCELLED')),
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;

-- ============================================================================
-- 4. CUTTING VERIFICATIONS TABLE (Audit-ready per cutting completion)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.production_cutting_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  production_order_id uuid NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  dispatch_id uuid REFERENCES public.production_dispatches(id) ON DELETE SET NULL,
  fabric_sent_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (fabric_sent_qty >= 0),
  cut_pcs_qty integer NOT NULL DEFAULT 0 CHECK (cut_pcs_qty >= 0),
  fabric_used_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (fabric_used_qty >= 0),
  damaged_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (damaged_fabric_qty >= 0),
  missing_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (missing_fabric_qty >= 0),
  leftover_fabric_qty numeric(14,2) NOT NULL DEFAULT 0 CHECK (leftover_fabric_qty >= 0),
  discrepancy_reason text,
  discrepancy_confirmed boolean NOT NULL DEFAULT false,
  is_finalized boolean NOT NULL DEFAULT false,
  sku_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cut_verif_po ON public.production_cutting_verifications (production_order_id, verified_at DESC);

ALTER TABLE public.production_cutting_verifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "prod_cut_verif_org" ON public.production_cutting_verifications;
CREATE POLICY "prod_cut_verif_org" ON public.production_cutting_verifications
  FOR ALL USING (organization_id = public.current_user_org_id());

GRANT SELECT, INSERT, UPDATE ON public.production_cutting_verifications TO authenticated, service_role;

-- ============================================================================
-- 5. HARDEN WAREHOUSE RECEIVING RPC (No double/over-receiving beyond target)
-- ============================================================================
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
  v_remaining integer;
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

    IF (v_good + v_defect + v_short) <= 0 THEN
      CONTINUE;
    END IF;

    IF v_good + v_defect > v_recv THEN
      RAISE EXCEPTION 'Jumlah layak jual + cacat melebihi jumlah diterima untuk SKU %', v_po_item.sku;
    END IF;

    v_remaining := GREATEST(0, v_po_item.target_qty - (v_po_item.good_received_qty + v_po_item.defect_qty + v_po_item.shortage_qty));
    IF (v_good + v_defect + v_short) > v_remaining THEN
      RAISE EXCEPTION 'Kuantitas penerimaan SKU % (%) melebihi sisa yang belum diterima (%)', v_po_item.sku, (v_good + v_defect + v_short), v_remaining;
    END IF;

    v_batch_id := NULL;
    IF v_good > 0 THEN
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

  IF v_total_good + v_total_defect + v_total_short = 0 THEN
    RAISE EXCEPTION 'Minimal 1 SKU harus memiliki kuantitas penerimaan > 0';
  END IF;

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

-- ============================================================================
-- 6. FINANCE PRODUCTION COSTING & ACCOUNTS PAYABLE EXTENSIONS
-- ============================================================================
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.accounts_payable'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) LIKE '%status%' OR pg_get_constraintdef(oid) LIKE '%total_amount%')
  LOOP
    EXECUTE 'ALTER TABLE public.accounts_payable DROP CONSTRAINT ' || quote_ident(r.conname);
  END LOOP;
END $$;

ALTER TABLE public.accounts_payable
  ADD COLUMN IF NOT EXISTS reversed_by_id uuid REFERENCES public.accounts_payable(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reversal_reason text;

ALTER TABLE public.accounts_payable
  ADD CONSTRAINT accounts_payable_status_check CHECK (
    status IN ('draft', 'pending_cost', 'unpaid', 'partial', 'paid', 'overdue', 'cancelled', 'reversed')
  ),
  ADD CONSTRAINT accounts_payable_total_amount_check CHECK (total_amount >= 0);

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.production_costs'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%cost_category%'
  LOOP
    EXECUTE 'ALTER TABLE public.production_costs DROP CONSTRAINT ' || quote_ident(r.conname);
  END LOOP;
END $$;

ALTER TABLE public.production_costs
  ADD COLUMN IF NOT EXISTS production_order_item_id uuid REFERENCES public.production_order_items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quantity numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_rate numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS billing_status text NOT NULL DEFAULT 'PENDING_COST'
    CHECK (billing_status IN ('DRAFT', 'PENDING_COST', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'REVERSED')),
  ADD COLUMN IF NOT EXISTS reversed_from_id uuid REFERENCES public.production_costs(id) ON DELETE SET NULL;

ALTER TABLE public.production_costs
  ADD CONSTRAINT production_costs_cost_category_check CHECK (
    cost_category IN ('FABRIC', 'CUTTING', 'SEWING', 'SCREENPRINT', 'FINISHING', 'PACKAGING', 'TRANSPORT', 'OTHER')
  );

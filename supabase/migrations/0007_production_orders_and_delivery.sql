-- 0007_production_orders_and_delivery.sql
-- Central Business OS — Production Orders, Dispatch, Tracking, Warehouse Receiving, Costing & Automated Surat Jalan

-- 1. Production Orders
CREATE TABLE IF NOT EXISTS public.production_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  po_number TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  target_date DATE,
  vendor_id UUID NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'APPROVED',
      'MATERIAL_PREPARATION',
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
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  fabric_id UUID REFERENCES public.fabrics(id) ON DELETE SET NULL,
  target_qty INT NOT NULL CHECK (target_qty > 0),
  allocated_fabric_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (allocated_fabric_qty >= 0),
  estimated_fabric_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (estimated_fabric_qty >= 0),
  sent_to_vendor_qty INT NOT NULL DEFAULT 0 CHECK (sent_to_vendor_qty >= 0),
  in_progress_qty INT NOT NULL DEFAULT 0 CHECK (in_progress_qty >= 0),
  completed_qty INT NOT NULL DEFAULT 0 CHECK (completed_qty >= 0),
  received_good_qty INT NOT NULL DEFAULT 0 CHECK (received_good_qty >= 0),
  defective_qty INT NOT NULL DEFAULT 0 CHECK (defective_qty >= 0),
  shortage_qty INT NOT NULL DEFAULT 0 CHECK (shortage_qty >= 0),
  vendor_rate_per_pcs NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (vendor_rate_per_pcs >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Production Dispatches (Pengiriman Bahan Baku ke Vendor Penjahit)
CREATE TABLE IF NOT EXISTS public.production_dispatches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  dispatch_no TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  dispatch_date DATE NOT NULL DEFAULT CURRENT_DATE,
  sender_pic TEXT,
  receiver_pic TEXT,
  target_output_qty INT NOT NULL DEFAULT 0 CHECK (target_output_qty >= 0),
  attachment_url TEXT,
  delivery_order_id UUID,
  status TEXT NOT NULL DEFAULT 'DISPATCHED' CHECK (status IN ('DRAFT', 'DISPATCHED', 'VENDOR_CONFIRMED', 'CANCELLED')),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_dispatch_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id UUID NOT NULL REFERENCES public.production_dispatches(id) ON DELETE CASCADE,
  fabric_id UUID NOT NULL REFERENCES public.fabrics(id) ON DELETE RESTRICT,
  order_item_id UUID REFERENCES public.production_order_items(id) ON DELETE SET NULL,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'meter',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Production Progress & Timeline Logs (8 stages + vendor progress tracking)
CREATE TABLE IF NOT EXISTS public.production_progress_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES public.production_order_items(id) ON DELETE SET NULL,
  stage TEXT NOT NULL CHECK (
    stage IN (
      'ORDER_CREATED',
      'MATERIAL_PREPARED',
      'FABRIC_DISPATCHED',
      'VENDOR_CONFIRMED',
      'PRODUCTION_STARTED',
      'PRODUCTION_COMPLETED',
      'GOODS_RETURNED_BY_VENDOR',
      'WAREHOUSE_RECEIVED'
    )
  ),
  quantity INT NOT NULL DEFAULT 0,
  event_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_name TEXT,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Production Receiving (Penerimaan Barang Jadi dari Vendor ke Warehouse)
CREATE TABLE IF NOT EXISTS public.production_receivings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  receiving_no TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES public.production_vendors(id) ON DELETE RESTRICT,
  receiving_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receiver_pic TEXT,
  proof_url TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  stock_in_id UUID REFERENCES public.stock_in_transactions(id) ON DELETE SET NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.production_receiving_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receiving_id UUID NOT NULL REFERENCES public.production_receivings(id) ON DELETE CASCADE,
  order_item_id UUID NOT NULL REFERENCES public.production_order_items(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  vendor_sent_qty INT NOT NULL CHECK (vendor_sent_qty >= 0),
  received_qty INT NOT NULL CHECK (received_qty >= 0),
  good_qty INT NOT NULL CHECK (good_qty >= 0),
  defective_qty INT NOT NULL DEFAULT 0 CHECK (defective_qty >= 0),
  shortage_qty INT NOT NULL DEFAULT 0 CHECK (shortage_qty >= 0),
  fabric_id UUID REFERENCES public.fabrics(id) ON DELETE SET NULL,
  consumed_fabric_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (consumed_fabric_qty >= 0),
  waste_fabric_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (waste_fabric_qty >= 0),
  returned_fabric_qty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (returned_fabric_qty >= 0),
  inspection_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Production Costs (Estimasi vs Aktual per PO + Finance Integration)
CREATE TABLE IF NOT EXISTS public.production_costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  production_order_id UUID NOT NULL REFERENCES public.production_orders(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  cost_category TEXT NOT NULL CHECK (
    cost_category IN ('FABRIC', 'VENDOR_SEWING', 'SCREEN_PRINTING', 'FINISHING', 'TRANSPORT', 'OTHER')
  ),
  description TEXT NOT NULL,
  estimated_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
  actual_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (actual_amount >= 0),
  payment_mode TEXT NOT NULL DEFAULT 'AP' CHECK (payment_mode IN ('AP', 'DIRECT', 'INTERNAL_STOCK')),
  payment_status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID', 'PENDING_FINANCE', 'SETTLED')),
  ap_id UUID REFERENCES public.accounts_payable(id) ON DELETE SET NULL,
  finance_transaction_id UUID REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  idempotency_key TEXT UNIQUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Automated Surat Jalan (Delivery Orders)
CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  do_number TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  do_type TEXT NOT NULL CHECK (do_type IN ('FABRIC_TO_VENDOR', 'FINISHED_TO_WAREHOUSE', 'INTER_LOCATION')),
  do_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ISSUED', 'CANCELLED')),
  reference_type TEXT,
  reference_id TEXT,
  sender_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  recipient_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  delivery_info JSONB NOT NULL DEFAULT '{}'::jsonb,
  signatures JSONB NOT NULL DEFAULT '{}'::jsonb,
  template_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  issued_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_order_id UUID NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  item_code TEXT,
  sku TEXT,
  color_size TEXT,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'pcs',
  notes TEXT,
  sort_order INT NOT NULL DEFAULT 0
);

-- Sequence for unique server-generated Surat Jalan numbers
CREATE SEQUENCE IF NOT EXISTS public.delivery_order_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_delivery_order_no(p_prefix TEXT DEFAULT 'SJ')
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  v_seq := nextval('public.delivery_order_seq');
  RETURN p_prefix || '-' || to_char(now(), 'YYYYMM') || '-' || lpad(v_seq::text, 4, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.generate_delivery_order_no(TEXT) TO authenticated, service_role;

-- Seed default Surat Jalan template in platform_settings
WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.platform_settings (organization_id, setting_key, setting_value)
SELECT org.id, 'delivery_order_template', jsonb_build_object(
  'company_name', 'Central Business OS',
  'company_address', 'Jl. Industri Raya No. 1, Jakarta',
  'company_phone', '(021) 555-0199',
  'logo_url', '',
  'number_prefix', 'SJ',
  'footer_text', 'Dokumen ini diterbitkan secara resmi oleh sistem Central Business OS. Harap periksa barang sebelum menandatangani.',
  'default_notes', 'Barang dikirim dalam kondisi baik dan tersegel.'
)
FROM org
ON CONFLICT (organization_id, setting_key) DO NOTHING;

-- 7. Atomic RPC: Dispatch Fabric to Vendor
CREATE OR REPLACE FUNCTION public.dispatch_fabric_to_vendor(
  p_po_id UUID,
  p_dispatch_no TEXT,
  p_idempotency_key TEXT,
  p_dispatch_date DATE,
  p_sender_pic TEXT,
  p_receiver_pic TEXT,
  p_target_output_qty INT,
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
  v_po RECORD;
  v_dispatch_id UUID;
  v_item JSONB;
  v_fabric_id UUID;
  v_order_item_id UUID;
  v_qty NUMERIC(14,2);
  v_unit TEXT;
  v_bal RECORD;
  v_from_reserved NUMERIC(14,2);
  v_from_available NUMERIC(14,2);
  v_mov_code TEXT;
  v_unit_cost NUMERIC(14,2);
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_dispatch_id FROM public.production_dispatches WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'dispatch_id', v_dispatch_id, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_po FROM public.production_orders WHERE id = p_po_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Production Order tidak ditemukan';
  END IF;
  IF v_po.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Production Order sudah dibatalkan';
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Item kain yang dikirim tidak boleh kosong';
  END IF;

  INSERT INTO public.production_dispatches (
    organization_id, dispatch_no, idempotency_key, production_order_id, vendor_id,
    dispatch_date, sender_pic, receiver_pic, target_output_qty, notes, created_by
  ) VALUES (
    v_po.organization_id, p_dispatch_no, p_idempotency_key, p_po_id, v_po.vendor_id,
    COALESCE(p_dispatch_date, CURRENT_DATE), p_sender_pic, p_receiver_pic, COALESCE(p_target_output_qty, 0), p_notes, p_user_id
  ) RETURNING id INTO v_dispatch_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_fabric_id := (v_item->>'fabric_id')::UUID;
    v_order_item_id := NULLIF(v_item->>'order_item_id', '')::UUID;
    v_qty := (v_item->>'quantity')::NUMERIC(14,2);
    v_unit := COALESCE(NULLIF(v_item->>'unit', ''), 'meter');

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah pengiriman kain harus lebih dari 0';
    END IF;

    SELECT * INTO v_bal FROM public.fabric_balances WHERE fabric_id = v_fabric_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stok kain tidak ditemukan';
    END IF;

    IF (v_bal.available_qty + v_bal.reserved_qty) < v_qty THEN
      RAISE EXCEPTION 'Stok kain tidak mencukupi (tersedia + alokasi: %, diminta: %)', (v_bal.available_qty + v_bal.reserved_qty), v_qty;
    END IF;

    -- Use reserved_qty first, then available_qty
    v_from_reserved := LEAST(v_bal.reserved_qty, v_qty);
    v_from_available := v_qty - v_from_reserved;

    UPDATE public.fabric_balances
    SET reserved_qty = reserved_qty - v_from_reserved,
        available_qty = available_qty - v_from_available,
        in_vendor_qty = in_vendor_qty + v_qty,
        updated_at = now()
    WHERE fabric_id = v_fabric_id;

    SELECT last_purchase_unit_cost INTO v_unit_cost FROM public.fabrics WHERE id = v_fabric_id;

    INSERT INTO public.production_dispatch_items (
      dispatch_id, fabric_id, order_item_id, quantity, unit
    ) VALUES (
      v_dispatch_id, v_fabric_id, v_order_item_id, v_qty, v_unit
    );

    v_mov_code := 'FMOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO public.fabric_movements (
      organization_id, movement_code, fabric_id, movement_type, quantity,
      available_before, available_after, reserved_before, reserved_after,
      in_vendor_before, in_vendor_after, unit_cost, reference_type, reference_id, notes, user_id
    ) VALUES (
      v_po.organization_id, v_mov_code, v_fabric_id, 'DISPATCH_TO_VENDOR', v_qty,
      v_bal.available_qty, v_bal.available_qty - v_from_available,
      v_bal.reserved_qty, v_bal.reserved_qty - v_from_reserved,
      v_bal.in_vendor_qty, v_bal.in_vendor_qty + v_qty,
      COALESCE(v_unit_cost, 0), 'production_dispatch', p_dispatch_no, p_notes, p_user_id
    );
  END LOOP;

  IF p_target_output_qty > 0 THEN
    UPDATE public.production_order_items
    SET sent_to_vendor_qty = sent_to_vendor_qty + p_target_output_qty,
        in_progress_qty = in_progress_qty + p_target_output_qty
    WHERE id = (
      SELECT id FROM public.production_order_items
      WHERE production_order_id = p_po_id
      ORDER BY created_at ASC LIMIT 1
    );
  END IF;

  UPDATE public.production_orders
  SET status = CASE
      WHEN status IN ('DRAFT', 'APPROVED', 'MATERIAL_PREPARATION', 'READY_TO_SEND') THEN 'SENT_TO_VENDOR'
      ELSE status
    END,
    updated_at = now()
  WHERE id = p_po_id;

  INSERT INTO public.production_progress_logs (
    organization_id, production_order_id, stage, quantity, actor_name, actor_id, notes
  ) VALUES (
    v_po.organization_id, p_po_id, 'FABRIC_DISPATCHED', COALESCE(p_target_output_qty, 0), p_sender_pic, p_user_id,
    'Pengiriman kain ' || p_dispatch_no || COALESCE(' — ' || p_notes, '')
  );

  RETURN jsonb_build_object('ok', true, 'dispatch_id', v_dispatch_id, 'dispatch_no', p_dispatch_no);
END;
$$;

GRANT EXECUTE ON FUNCTION public.dispatch_fabric_to_vendor(UUID, TEXT, TEXT, DATE, TEXT, TEXT, INT, TEXT, UUID, JSONB) TO authenticated, service_role;

-- 8. Atomic RPC: Receive Production Goods to Warehouse (Single source of truth for finished goods)
CREATE OR REPLACE FUNCTION public.receive_production_to_warehouse(
  p_po_id UUID,
  p_receiving_no TEXT,
  p_idempotency_key TEXT,
  p_receiving_date DATE,
  p_receiver_pic TEXT,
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
  v_po RECORD;
  v_rec_id UUID;
  v_stock_in_id UUID;
  v_item JSONB;
  v_oi RECORD;
  v_good INT;
  v_def INT;
  v_short INT;
  v_sent INT;
  v_rec_qty INT;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
  v_f_consumed NUMERIC(14,2);
  v_f_waste NUMERIC(14,2);
  v_f_ret NUMERIC(14,2);
  v_f_id UUID;
  v_bal RECORD;
  v_f_mov_code TEXT;
  v_all_received BOOLEAN;
  v_any_received BOOLEAN;
  v_total_good INT := 0;
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_rec_id FROM public.production_receivings WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object('ok', true, 'receiving_id', v_rec_id, 'idempotent', true);
    END IF;
  END IF;

  SELECT * INTO v_po FROM public.production_orders WHERE id = p_po_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Production Order tidak ditemukan';
  END IF;
  IF v_po.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'Production Order sudah dibatalkan';
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Item penerimaan tidak boleh kosong';
  END IF;

  INSERT INTO public.stock_in_transactions (reference_no, supplier_or_source, notes, created_by)
  VALUES (
    p_receiving_no,
    'Production PO ' || v_po.po_number,
    COALESCE(p_notes, 'Penerimaan hasil jahit dari vendor'),
    p_user_id
  )
  RETURNING id INTO v_stock_in_id;

  INSERT INTO public.production_receivings (
    organization_id, receiving_no, idempotency_key, production_order_id, vendor_id,
    receiving_date, receiver_pic, notes, stock_in_id, created_by
  ) VALUES (
    v_po.organization_id, p_receiving_no, p_idempotency_key, p_po_id, v_po.vendor_id,
    COALESCE(p_receiving_date, CURRENT_DATE), p_receiver_pic, p_notes, v_stock_in_id, p_user_id
  ) RETURNING id INTO v_rec_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    SELECT * INTO v_oi
    FROM public.production_order_items
    WHERE id = (v_item->>'order_item_id')::UUID
      AND production_order_id = p_po_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item Production Order tidak ditemukan';
    END IF;

    v_sent := GREATEST(0, COALESCE((v_item->>'vendor_sent_qty')::INT, 0));
    v_good := GREATEST(0, COALESCE((v_item->>'good_qty')::INT, 0));
    v_def := GREATEST(0, COALESCE((v_item->>'defective_qty')::INT, 0));
    v_short := GREATEST(0, COALESCE((v_item->>'shortage_qty')::INT, 0));
    v_rec_qty := v_good + v_def;

    v_f_id := COALESCE(NULLIF(v_item->>'fabric_id', '')::UUID, v_oi.fabric_id);
    v_f_consumed := GREATEST(0, COALESCE((v_item->>'consumed_fabric_qty')::NUMERIC(14,2), 0));
    v_f_waste := GREATEST(0, COALESCE((v_item->>'waste_fabric_qty')::NUMERIC(14,2), 0));
    v_f_ret := GREATEST(0, COALESCE((v_item->>'returned_fabric_qty')::NUMERIC(14,2), 0));

    INSERT INTO public.production_receiving_items (
      receiving_id, order_item_id, variant_id, vendor_sent_qty, received_qty,
      good_qty, defective_qty, shortage_qty, fabric_id,
      consumed_fabric_qty, waste_fabric_qty, returned_fabric_qty, inspection_notes
    ) VALUES (
      v_rec_id, v_oi.id, v_oi.variant_id, v_sent, v_rec_qty,
      v_good, v_def, v_short, v_f_id,
      v_f_consumed, v_f_waste, v_f_ret, v_item->>'inspection_notes'
    );

    -- Only good_qty enters Warehouse sellable stock
    IF v_good > 0 THEN
      v_total_good := v_total_good + v_good;

      INSERT INTO public.stock_in_items (stock_in_id, variant_id, quantity)
      VALUES (v_stock_in_id, v_oi.variant_id, v_good);

      INSERT INTO public.inventory_balances (variant_id, available_qty)
      VALUES (v_oi.variant_id, 0)
      ON CONFLICT (variant_id) DO NOTHING;

      SELECT available_qty INTO v_stock_before
      FROM public.inventory_balances
      WHERE variant_id = v_oi.variant_id
      FOR UPDATE;

      v_stock_after := v_stock_before + v_good;

      UPDATE public.inventory_balances
      SET available_qty = v_stock_after, updated_at = now()
      WHERE variant_id = v_oi.variant_id;

      v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

      INSERT INTO public.stock_movements (
        movement_code, variant_id, type, movement_category, quantity_delta,
        stock_before, stock_after, reference_type, reference_id, user_id, notes
      ) VALUES (
        v_mov_code, v_oi.variant_id, 'IN', 'PRODUCTION_RECEIVING', v_good,
        v_stock_before, v_stock_after, 'production_order', p_po_id, p_user_id,
        'PO ' || v_po.po_number || ' (' || p_receiving_no || ')'
      );
    END IF;

    -- Update fabric balances if fabric consumption/waste/return reported
    IF v_f_id IS NOT NULL AND (v_f_consumed + v_f_waste + v_f_ret) > 0 THEN
      SELECT * INTO v_bal FROM public.fabric_balances WHERE fabric_id = v_f_id FOR UPDATE;
      IF FOUND THEN
        DECLARE
          v_deduct NUMERIC(14,2) := LEAST(v_bal.in_vendor_qty, v_f_consumed + v_f_waste + v_f_ret);
        BEGIN
          UPDATE public.fabric_balances
          SET in_vendor_qty = GREATEST(0, in_vendor_qty - v_deduct),
              consumed_qty = consumed_qty + v_f_consumed,
              waste_qty = waste_qty + v_f_waste,
              available_qty = available_qty + v_f_ret,
              updated_at = now()
          WHERE fabric_id = v_f_id;

          v_f_mov_code := 'FMOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
          INSERT INTO public.fabric_movements (
            organization_id, movement_code, fabric_id, movement_type, quantity,
            available_before, available_after, reserved_before, reserved_after,
            in_vendor_before, in_vendor_after, unit_cost, reference_type, reference_id, notes, user_id
          ) VALUES (
            v_po.organization_id, v_f_mov_code, v_f_id,
            CASE WHEN v_f_ret > 0 THEN 'VENDOR_RETURN' WHEN v_f_waste > 0 THEN 'WASTE' ELSE 'CONSUME' END,
            v_deduct,
            v_bal.available_qty, v_bal.available_qty + v_f_ret,
            v_bal.reserved_qty, v_bal.reserved_qty,
            v_bal.in_vendor_qty, GREATEST(0, v_bal.in_vendor_qty - v_deduct),
            0, 'production_receiving', p_receiving_no, p_notes, p_user_id
          );
        END;
      END IF;
    END IF;

    -- Update PO item progress & received totals
    UPDATE public.production_order_items
    SET received_good_qty = received_good_qty + v_good,
        defective_qty = defective_qty + v_def,
        shortage_qty = shortage_qty + v_short,
        in_progress_qty = GREATEST(0, in_progress_qty - (v_good + v_def + v_short)),
        completed_qty = GREATEST(completed_qty, received_good_qty + v_good)
    WHERE id = v_oi.id;
  END LOOP;

  SELECT
    bool_and(received_good_qty >= target_qty),
    bool_or(received_good_qty > 0 OR defective_qty > 0)
  INTO v_all_received, v_any_received
  FROM public.production_order_items
  WHERE production_order_id = p_po_id;

  UPDATE public.production_orders
  SET status = CASE
      WHEN v_all_received THEN 'RECEIVED_BY_WAREHOUSE'
      WHEN v_any_received THEN 'PARTIALLY_RECEIVED'
      ELSE status
    END,
    updated_at = now()
  WHERE id = p_po_id;

  INSERT INTO public.production_progress_logs (
    organization_id, production_order_id, stage, quantity, actor_name, actor_id, notes
  ) VALUES (
    v_po.organization_id, p_po_id, 'WAREHOUSE_RECEIVED', v_total_good, p_receiver_pic, p_user_id,
    'Diterima Warehouse ' || p_receiving_no || ' (' || v_total_good || ' pcs layak jual)'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'receiving_id', v_rec_id,
    'receiving_no', p_receiving_no,
    'total_good_qty', v_total_good
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.receive_production_to_warehouse(UUID, TEXT, TEXT, DATE, TEXT, TEXT, UUID, JSONB) TO authenticated, service_role;

-- 9. Indexes & RLS
CREATE INDEX IF NOT EXISTS idx_prod_orders_status ON public.production_orders(status, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_prod_orders_vendor ON public.production_orders(vendor_id);
CREATE INDEX IF NOT EXISTS idx_prod_progress_po ON public.production_progress_logs(production_order_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_date ON public.delivery_orders(do_date DESC, status);

ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_dispatch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_progress_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_receivings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_receiving_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "po_read" ON public.production_orders FOR SELECT TO authenticated USING (true);
CREATE POLICY "poi_read" ON public.production_order_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "pdisp_read" ON public.production_dispatches FOR SELECT TO authenticated USING (true);
CREATE POLICY "pdispi_read" ON public.production_dispatch_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "pprog_read" ON public.production_progress_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "prec_read" ON public.production_receivings FOR SELECT TO authenticated USING (true);
CREATE POLICY "preci_read" ON public.production_receiving_items FOR SELECT TO authenticated USING (true);
CREATE POLICY "pcost_read" ON public.production_costs FOR SELECT TO authenticated USING (true);
CREATE POLICY "do_read" ON public.delivery_orders FOR SELECT TO authenticated USING (true);
CREATE POLICY "doi_read" ON public.delivery_order_items FOR SELECT TO authenticated USING (true);

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;

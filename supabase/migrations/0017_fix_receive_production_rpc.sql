-- ============================================================================
-- Migration 0017: Fix receive_production_to_warehouse stock_movements columns
-- - Replaces non-existent stock_movements.created_by with user_id
-- - Populates stock_movements.organization_id
-- - Calls sync_production_order_totals(p_po_id) atomically at completion
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.receive_production_to_warehouse(
  p_org_id uuid,
  p_po_id uuid,
  p_receiving_date date,
  p_pic_receiver text,
  p_inspection_notes text,
  p_leftover_fabric_qty numeric,
  p_items jsonb,
  p_user_id uuid,
  p_idempotency_key text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_existing record;
  v_po record;
  v_rec_no text;
  v_rec_id uuid;
  v_item jsonb;
  v_po_item record;
  v_alloc record;
  v_alloc_id uuid;
  v_vendor_id uuid;
  v_rec_vendor_id uuid;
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
  v_rec_vendor_id := v_po.vendor_id;

  INSERT INTO public.production_receivings (
    organization_id, receiving_no, idempotency_key, production_order_id,
    vendor_id, receiving_date, pic_receiver, inspection_notes,
    leftover_fabric_returned_qty, created_by
  ) VALUES (
    p_org_id, v_rec_no, p_idempotency_key, p_po_id,
    v_rec_vendor_id, COALESCE(p_receiving_date, CURRENT_DATE), p_pic_receiver, p_inspection_notes,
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

    v_alloc_id := NULLIF(v_item->>'sewing_allocation_id', '')::uuid;
    v_vendor_id := NULLIF(v_item->>'vendor_id', '')::uuid;
    v_good := COALESCE((v_item->>'good_qty')::integer, 0);
    v_defect := COALESCE((v_item->>'defect_qty')::integer, 0);
    v_short := COALESCE((v_item->>'shortage_qty')::integer, 0);
    v_recv := COALESCE((v_item->>'received_qty')::integer, v_good + v_defect);
    v_sent := COALESCE((v_item->>'sent_by_vendor_qty')::integer, v_good + v_defect + v_short);
    v_unit_cost := COALESCE((v_item->>'unit_cost_applied')::numeric, 0);

    IF (v_good + v_defect + v_short) <= 0 THEN
      CONTINUE;
    END IF;

    IF v_good + v_defect > v_recv THEN
      RAISE EXCEPTION 'Jumlah Good + Defect melebihi jumlah diterima untuk SKU %', v_po_item.sku;
    END IF;

    IF v_alloc_id IS NOT NULL THEN
      SELECT * INTO v_alloc
      FROM public.production_sewing_allocations
      WHERE id = v_alloc_id
        AND production_order_id = p_po_id
        AND production_order_item_id = v_po_item.id
      FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Alokasi vendor jahit tidak ditemukan untuk SKU %', v_po_item.sku; END IF;

      v_vendor_id := v_alloc.vendor_id;
      v_remaining := GREATEST(0, v_alloc.allocated_qty - (v_alloc.good_received_qty + v_alloc.defect_qty + v_alloc.shortage_qty));
      IF (v_good + v_defect + v_short) > v_remaining THEN
        RAISE EXCEPTION 'Penerimaan SKU % (% pcs) melebihi sisa alokasi vendor (% pcs)', v_po_item.sku, (v_good + v_defect + v_short), v_remaining;
      END IF;

      UPDATE public.production_sewing_allocations
      SET good_received_qty = good_received_qty + v_good,
          defect_qty = defect_qty + v_defect,
          shortage_qty = shortage_qty + v_short,
          updated_at = now()
      WHERE id = v_alloc.id;
    ELSE
      v_remaining := GREATEST(0, GREATEST(COALESCE(v_po_item.cmt_dispatched_qty, 0), COALESCE(v_po_item.cut_completed_qty, 0), v_po_item.target_qty) - (v_po_item.good_received_qty + v_po_item.defect_qty + v_po_item.shortage_qty));
      IF (v_good + v_defect + v_short) > v_remaining THEN
        RAISE EXCEPTION 'Kuantitas penerimaan SKU % (%) melebihi sisa yang belum diterima (%)', v_po_item.sku, (v_good + v_defect + v_short), v_remaining;
      END IF;
    END IF;

    IF v_rec_vendor_id IS NULL AND v_vendor_id IS NOT NULL THEN
      v_rec_vendor_id := v_vendor_id;
      UPDATE public.production_receivings SET vendor_id = v_rec_vendor_id WHERE id = v_rec_id;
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
        organization_id, movement_code, variant_id, type, movement_category,
        quantity_delta, stock_before, stock_after,
        reference_type, reference_id, notes, user_id
      ) VALUES (
        p_org_id,
        v_rec_no || '-' || v_po_item.sku || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4),
        v_po_item.variant_id, 'IN', 'PRODUCTION_RECEIVING',
        v_good, v_before, v_after,
        'production_receiving', v_rec_id,
        'Penerimaan produksi ' || v_po.po_number || ' (' || v_rec_no || ')', p_user_id
      );

      v_batch_code := 'BCH-' || v_rec_no || '-' || left(v_po_item.sku, 8) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
      INSERT INTO public.inventory_batches (
        organization_id, batch_code, variant_id, source_type, source_reference_id,
        cost_basis, initial_qty, remaining_qty, unit_cost, notes, created_by
      ) VALUES (
        p_org_id, v_batch_code, v_po_item.variant_id, 'production', v_rec_id::text,
        'actual_production_cost', v_good, v_good, v_unit_cost,
        'Batch produksi ' || v_po.po_number, p_user_id
      )
      RETURNING id INTO v_batch_id;
    END IF;

    INSERT INTO public.production_receiving_items (
      receiving_id, production_order_item_id, sewing_allocation_id, vendor_id,
      variant_id, sku, sent_by_vendor_qty, received_qty, good_qty, defect_qty, shortage_qty,
      unit_cost_applied, warehouse_batch_id
    ) VALUES (
      v_rec_id, v_po_item.id, v_alloc_id, COALESCE(v_vendor_id, v_po.vendor_id),
      v_po_item.variant_id, v_po_item.sku, v_sent, v_recv, v_good, v_defect, v_short,
      v_unit_cost, v_batch_id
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

  UPDATE public.production_orders
  SET returned_to_warehouse_qty = returned_to_warehouse_qty + v_total_sent,
      updated_at = now()
  WHERE id = p_po_id;

  PERFORM public.sync_production_order_totals(p_po_id);

  SELECT status INTO v_new_status FROM public.production_orders WHERE id = p_po_id;

  INSERT INTO public.production_order_events (
    organization_id, production_order_id, event_type, event_label, quantity, actor_id, notes
  ) VALUES (
    p_org_id, p_po_id, 'WAREHOUSE_RECEIVED',
    'Penerimaan Warehouse ' || v_rec_no || ': ' || v_total_good || ' Good, ' || v_total_defect || ' Defect',
    v_total_good + v_total_defect, p_user_id, p_inspection_notes
  );

  RETURN jsonb_build_object(
    'duplicate', false,
    'receiving_id', v_rec_id,
    'receiving_no', v_rec_no,
    'good_qty', v_total_good,
    'defect_qty', v_total_defect,
    'po_status', v_new_status
  );
END;
$function$;

COMMIT;

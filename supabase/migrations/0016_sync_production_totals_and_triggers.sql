-- ============================================================================
-- Migration 0016: Production Order Cost Columns, Sync Function & Data Repair
-- Non-destructive migration:
-- 1. Adds missing estimated_cutting_cost & estimated_sewing_cost columns to
--    public.production_orders (root cause of silent PO sync failures & dropped
--    cutter_vendor_id during creation/cutting finalization).
-- 2. Creates public.sync_production_order_totals(p_po_id uuid) function as
--    authoritative DB-level rollup from production_order_items and
--    production_sewing_allocations.
-- 3. Repairs existing out-of-sync PO header totals & stuck reserved fabric
--    balances where cutting was finalized without a prior cutting dispatch.
-- ============================================================================

BEGIN;

-- 1. Add missing estimate columns referenced by orders, stages, and finance APIs
ALTER TABLE public.production_orders
  ADD COLUMN IF NOT EXISTS estimated_cutting_cost numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_sewing_cost numeric(14,2) NOT NULL DEFAULT 0;

-- 2. DB-level rollup function to keep PO header strictly aligned with SKUs & allocations
CREATE OR REPLACE FUNCTION public.sync_production_order_totals(p_po_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_po record;
  v_roll numeric(14,2) := 0;
  v_cut integer := 0;
  v_target_raw integer := 0;
  v_target integer := 0;
  v_alloc integer := 0;
  v_good integer := 0;
  v_defect integer := 0;
  v_short integer := 0;
  v_completed_sew integer := 0;
  v_received integer := 0;
  v_denom integer := 0;
  v_in_prod integer := 0;
  v_has_alloc boolean := false;
  v_all_alloc_done boolean := false;
  v_has_final_cut boolean := false;
  v_primary_vendor uuid;
  v_next_status text;
BEGIN
  SELECT * INTO v_po FROM public.production_orders WHERE id = p_po_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Sync each item's cmt_dispatched_qty from its sewing allocations
  UPDATE public.production_order_items i
  SET cmt_dispatched_qty = COALESCE((
    SELECT sum(a.allocated_qty)::integer
    FROM public.production_sewing_allocations a
    WHERE a.production_order_item_id = i.id
  ), 0)
  WHERE i.production_order_id = p_po_id;

  SELECT
    COALESCE(sum(estimated_fabric_qty), 0),
    COALESCE(sum(cut_completed_qty), 0),
    COALESCE(sum(target_qty), 0),
    COALESCE(sum(cmt_dispatched_qty), 0),
    COALESCE(sum(completed_sewing_qty), 0),
    COALESCE(sum(good_received_qty), 0),
    COALESCE(sum(defect_qty), 0),
    COALESCE(sum(shortage_qty), 0)
  INTO
    v_roll, v_cut, v_target_raw, v_alloc, v_completed_sew, v_good, v_defect, v_short
  FROM public.production_order_items
  WHERE production_order_id = p_po_id;

  SELECT EXISTS(SELECT 1 FROM public.production_sewing_allocations WHERE production_order_id = p_po_id)
  INTO v_has_alloc;

  IF v_has_alloc THEN
    SELECT bool_and((good_received_qty + defect_qty + shortage_qty) >= allocated_qty)
    INTO v_all_alloc_done
    FROM public.production_sewing_allocations
    WHERE production_order_id = p_po_id;

    SELECT vendor_id INTO v_primary_vendor
    FROM public.production_sewing_allocations
    WHERE production_order_id = p_po_id
    ORDER BY created_at ASC
    LIMIT 1;
  ELSE
    v_primary_vendor := v_po.vendor_id;
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.production_cutting_verifications
    WHERE production_order_id = p_po_id AND is_finalized = true
  ) INTO v_has_final_cut;

  v_target := CASE WHEN v_cut > 0 THEN v_cut ELSE v_target_raw END;
  v_denom := GREATEST(v_cut, v_alloc, v_target);
  v_received := v_good + v_defect + v_short;
  v_in_prod := GREATEST(0, v_alloc - v_received);

  IF v_po.status = 'CANCELLED' THEN
    v_next_status := 'CANCELLED';
  ELSIF v_denom > 0 AND v_received >= v_denom AND GREATEST(0, v_cut - v_alloc) = 0 AND (NOT v_has_alloc OR COALESCE(v_all_alloc_done, false)) THEN
    v_next_status := 'RECEIVED_BY_WAREHOUSE';
  ELSIF v_received > 0 THEN
    v_next_status := 'PARTIALLY_RECEIVED';
  ELSIF v_alloc > 0 OR v_has_alloc THEN
    v_next_status := 'IN_PRODUCTION';
  ELSIF v_has_final_cut OR v_cut > 0 THEN
    v_next_status := 'CUTTING_COMPLETED';
  ELSE
    v_next_status := v_po.status;
  END IF;

  UPDATE public.production_orders
  SET estimated_fabric_qty = CASE WHEN v_roll > 0 THEN v_roll ELSE estimated_fabric_qty END,
      target_qty = v_target,
      cut_completed_qty = v_cut,
      cmt_dispatched_qty = v_alloc,
      in_production_qty = v_in_prod,
      completed_sewing_qty = v_completed_sew,
      good_received_qty = v_good,
      defect_qty = v_defect,
      shortage_qty = v_short,
      vendor_id = v_primary_vendor,
      status = v_next_status,
      cutting_completed_at = CASE
        WHEN v_has_final_cut AND cutting_completed_at IS NULL THEN COALESCE(
          (SELECT max(verified_at) FROM public.production_cutting_verifications WHERE production_order_id = p_po_id AND is_finalized = true),
          now()
        )
        ELSE cutting_completed_at
      END,
      cutting_completed_by = CASE
        WHEN v_has_final_cut AND cutting_completed_by IS NULL THEN (
          SELECT verified_by FROM public.production_cutting_verifications
          WHERE production_order_id = p_po_id AND is_finalized = true
          ORDER BY verified_at DESC LIMIT 1
        )
        ELSE cutting_completed_by
      END,
      updated_at = now()
  WHERE id = p_po_id;
END;
$$;

-- 3. Backfill all existing POs & release stuck fabric reservations for finalized cutting
DO $$
DECLARE
  v_po_id uuid;
  v_resv record;
  v_rem numeric;
BEGIN
  FOR v_po_id IN SELECT id FROM public.production_orders LOOP
    PERFORM public.sync_production_order_totals(v_po_id);
  END LOOP;

  -- Release reserved_qty that was already consumed when cutting finalized without a prior cutting dispatch
  FOR v_resv IN
    SELECT r.id, r.fabric_id, r.production_order_id, r.reserved_qty, r.dispatched_qty, r.released_qty
    FROM public.production_order_fabric_reservations r
    JOIN public.production_orders po ON po.id = r.production_order_id
    WHERE po.status IN ('CUTTING_COMPLETED', 'CMT_PENDING_VERIFY', 'IN_PRODUCTION', 'PARTIALLY_RECEIVED', 'RECEIVED_BY_WAREHOUSE')
      AND (r.reserved_qty - r.dispatched_qty - r.released_qty) > 0
  LOOP
    v_rem := v_resv.reserved_qty - v_resv.dispatched_qty - v_resv.released_qty;

    UPDATE public.fabric_balances
    SET reserved_qty = GREATEST(0, reserved_qty - v_rem),
        updated_at = now()
    WHERE fabric_id = v_resv.fabric_id;

    UPDATE public.production_order_fabric_reservations
    SET dispatched_qty = dispatched_qty + v_rem,
        updated_at = now()
    WHERE id = v_resv.id;
  END LOOP;
END $$;

COMMIT;

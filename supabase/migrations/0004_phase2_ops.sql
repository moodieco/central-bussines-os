-- 0004_phase2_ops.sql
-- Phase 2: Finishing & QC, Stock Adjustments, Marketing Requests

CREATE TYPE finishing_status AS ENUM ('pending', 'in_progress', 'completed');
CREATE TYPE approval_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE request_status AS ENUM ('pending', 'approved', 'completed', 'rejected');

-- 1. Finishing & QC Batches
CREATE TABLE finishing_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_code TEXT UNIQUE NOT NULL,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  total_qty INT NOT NULL CHECK (total_qty > 0),
  completed_qty INT NOT NULL DEFAULT 0 CHECK (completed_qty >= 0),
  rejected_qty INT NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
  status finishing_status NOT NULL DEFAULT 'pending',
  notes TEXT,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Stock Adjustments (Discrepancy & Approval Workflow)
CREATE TABLE stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_code TEXT UNIQUE NOT NULL,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  system_qty INT NOT NULL,
  physical_qty INT NOT NULL,
  quantity_delta INT NOT NULL,
  reason TEXT NOT NULL,
  notes TEXT,
  status approval_status NOT NULL DEFAULT 'pending',
  requested_by UUID NOT NULL REFERENCES profiles(id),
  approved_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

-- 3. Marketing Stock Requests
CREATE TABLE marketing_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT UNIQUE NOT NULL,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INT NOT NULL CHECK (quantity > 0),
  purpose TEXT NOT NULL,
  notes TEXT,
  status request_status NOT NULL DEFAULT 'pending',
  requested_by UUID NOT NULL REFERENCES profiles(id),
  approved_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RPC: Complete Finishing Units -> Move to Ready Stock (available_qty)
CREATE OR REPLACE FUNCTION process_finishing_progress(
  p_batch_id UUID,
  p_passed_qty INT,
  p_rejected_qty INT,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_batch RECORD;
  v_new_completed INT;
  v_new_rejected INT;
  v_new_status finishing_status;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
BEGIN
  SELECT * INTO v_batch FROM finishing_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Finishing batch tidak ditemukan';
  END IF;

  v_new_completed := v_batch.completed_qty + GREATEST(0, p_passed_qty);
  v_new_rejected := v_batch.rejected_qty + GREATEST(0, p_rejected_qty);

  IF (v_new_completed + v_new_rejected) > v_batch.total_qty THEN
    RAISE EXCEPTION 'Total lolos + reject melebihi jumlah batch';
  END IF;

  IF (v_new_completed + v_new_rejected) = v_batch.total_qty THEN
    v_new_status := 'completed';
  ELSE
    v_new_status := 'in_progress';
  END IF;

  UPDATE finishing_batches
  SET completed_qty = v_new_completed,
      rejected_qty = v_new_rejected,
      status = v_new_status,
      updated_at = now()
  WHERE id = p_batch_id;

  IF p_passed_qty > 0 THEN
    INSERT INTO inventory_balances (variant_id, available_qty)
    VALUES (v_batch.variant_id, 0)
    ON CONFLICT (variant_id) DO NOTHING;

    SELECT available_qty INTO v_stock_before
    FROM inventory_balances WHERE variant_id = v_batch.variant_id FOR UPDATE;

    v_stock_after := v_stock_before + p_passed_qty;

    UPDATE inventory_balances
    SET available_qty = v_stock_after, updated_at = now()
    WHERE variant_id = v_batch.variant_id;

    v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

    INSERT INTO stock_movements (
      movement_code, variant_id, type, quantity_delta,
      stock_before, stock_after, reference_type, reference_id, user_id, notes
    )
    VALUES (
      v_mov_code, v_batch.variant_id, 'FINISHING_OUT', p_passed_qty,
      v_stock_before, v_stock_after, 'finishing_batch', p_batch_id, p_user_id,
      'Finishing QC Passed (' || v_batch.batch_code || ')'
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'status', v_new_status);
END;
$$;

-- RPC: Approve / Reject Stock Adjustment
CREATE OR REPLACE FUNCTION resolve_stock_adjustment(
  p_adjustment_id UUID,
  p_approver_id UUID,
  p_approve BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_adj RECORD;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
BEGIN
  SELECT * INTO v_adj FROM stock_adjustments WHERE id = p_adjustment_id FOR UPDATE;
  IF NOT FOUND OR v_adj.status <> 'pending' THEN
    RAISE EXCEPTION 'Adjustment tidak ditemukan atau sudah diproses';
  END IF;

  IF NOT p_approve THEN
    UPDATE stock_adjustments
    SET status = 'rejected', approved_by = p_approver_id, resolved_at = now()
    WHERE id = p_adjustment_id;
    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  INSERT INTO inventory_balances (variant_id, available_qty)
  VALUES (v_adj.variant_id, 0)
  ON CONFLICT (variant_id) DO NOTHING;

  SELECT available_qty INTO v_stock_before
  FROM inventory_balances WHERE variant_id = v_adj.variant_id FOR UPDATE;

  v_stock_after := GREATEST(0, v_stock_before + v_adj.quantity_delta);

  UPDATE inventory_balances
  SET available_qty = v_stock_after, updated_at = now()
  WHERE variant_id = v_adj.variant_id;

  UPDATE stock_adjustments
  SET status = 'approved', approved_by = p_approver_id, resolved_at = now()
  WHERE id = p_adjustment_id;

  v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO stock_movements (
    movement_code, variant_id, type, quantity_delta,
    stock_before, stock_after, reference_type, reference_id, user_id, notes
  )
  VALUES (
    v_mov_code, v_adj.variant_id, 'ADJUSTMENT', v_stock_after - v_stock_before,
    v_stock_before, v_stock_after, 'adjustment', p_adjustment_id, p_approver_id,
    v_adj.reason || COALESCE(' — ' || v_adj.notes, '')
  );

  RETURN jsonb_build_object('ok', true, 'status', 'approved', 'stock_after', v_stock_after);
END;
$$;

-- RLS Policies for Phase 2 tables
ALTER TABLE finishing_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "finishing_select_all" ON finishing_batches
  FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "finishing_write" ON finishing_batches
  FOR ALL USING (current_user_role() IN ('owner', 'admin', 'finishing'));

CREATE POLICY "adjustments_select" ON stock_adjustments
  FOR SELECT USING (current_user_role() IN ('owner', 'admin', 'warehouse'));
CREATE POLICY "adjustments_insert" ON stock_adjustments
  FOR INSERT WITH CHECK (current_user_role() IN ('owner', 'admin', 'warehouse'));

CREATE POLICY "requests_select" ON marketing_requests
  FOR SELECT USING (current_user_role() IN ('owner', 'admin', 'warehouse', 'marketer'));
CREATE POLICY "requests_insert" ON marketing_requests
  FOR INSERT WITH CHECK (current_user_role() IN ('owner', 'admin', 'marketer'));
CREATE POLICY "requests_update" ON marketing_requests
  FOR UPDATE USING (current_user_role() IN ('owner', 'admin', 'warehouse'));

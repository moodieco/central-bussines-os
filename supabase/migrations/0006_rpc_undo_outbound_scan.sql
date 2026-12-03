-- 0006_rpc_undo_outbound_scan.sql
-- Realtime atomic undo (-1) for an active outbound session.
-- Preserves append-only stock_movements ledger by recording a compensating ADJUSTMENT (+1).

CREATE OR REPLACE FUNCTION public.process_outbound_undo(
  p_session_id UUID,
  p_sku TEXT,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session RECORD;
  v_variant RECORD;
  v_net_qty INT;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
BEGIN
  -- 1. Lock active session
  SELECT id, session_code, status INTO v_session
  FROM outbound_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_session.status <> 'active' THEN
    RAISE EXCEPTION 'Sesi outbound tidak ditemukan atau sudah ditutup';
  END IF;

  -- 2. Lookup SKU
  SELECT id, sku INTO v_variant
  FROM product_variants
  WHERE sku = upper(trim(p_sku));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SKU tidak ditemukan';
  END IF;

  -- 3. Verify there is at least 1 net outbound unit for this SKU in this session
  SELECT COALESCE(SUM(quantity_delta), 0) INTO v_net_qty
  FROM stock_movements
  WHERE session_id = p_session_id
    AND variant_id = v_variant.id;

  IF v_net_qty >= 0 THEN
    RAISE EXCEPTION 'Tidak ada scan aktif untuk SKU % pada sesi ini', v_variant.sku;
  END IF;

  -- 4. Lock inventory_balances & restore +1
  INSERT INTO inventory_balances (variant_id, available_qty)
  VALUES (v_variant.id, 0)
  ON CONFLICT (variant_id) DO NOTHING;

  SELECT available_qty INTO v_stock_before
  FROM inventory_balances
  WHERE variant_id = v_variant.id
  FOR UPDATE;

  v_stock_after := v_stock_before + 1;

  UPDATE inventory_balances
  SET available_qty = v_stock_after, updated_at = now()
  WHERE variant_id = v_variant.id;

  -- 5. Append compensating movement to immutable ledger
  v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO stock_movements (
    movement_code, variant_id, type, quantity_delta,
    stock_before, stock_after, reference_type, reference_id, session_id, user_id, notes
  )
  VALUES (
    v_mov_code, v_variant.id, 'ADJUSTMENT', 1,
    v_stock_before, v_stock_after, 'outbound_undo', p_session_id, p_session_id, p_user_id,
    'Undo scan pada sesi ' || v_session.session_code
  );

  -- 6. Decrement session total_scanned
  UPDATE outbound_sessions
  SET total_scanned = GREATEST(0, total_scanned - 1)
  WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'ok', true,
    'sku', v_variant.sku,
    'stock_before', v_stock_before,
    'stock_after', v_stock_after
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_outbound_undo(UUID, TEXT, UUID)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

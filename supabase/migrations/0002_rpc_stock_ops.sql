-- 0002_rpc_stock_ops.sql
-- Atomic Stock Operations (Stock In & QR Outbound Scan)

-- 1. Atomic Stock In
CREATE OR REPLACE FUNCTION process_stock_in(
  p_reference_no TEXT,
  p_supplier_or_source TEXT,
  p_notes TEXT,
  p_user_id UUID,
  p_items JSONB -- Array of { "variant_id": "uuid", "quantity": int }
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

    INSERT INTO stock_in_items (stock_in_id, variant_id, quantity)
    VALUES (v_stock_in_id, v_variant_id, v_qty);

    -- Ensure balance row exists and lock it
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
      movement_code, variant_id, type, quantity_delta,
      stock_before, stock_after, reference_type, reference_id, user_id, notes
    )
    VALUES (
      v_mov_code, v_variant_id, 'IN', v_qty,
      v_stock_before, v_stock_after, 'stock_in', v_stock_in_id, p_user_id, p_notes
    );
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'stock_in_id', v_stock_in_id, 'reference_no', p_reference_no);
END;
$$;

-- 2. Atomic Outbound QR Scan (with Idempotency & Row Lock)
CREATE OR REPLACE FUNCTION process_outbound_scan(
  p_event_id UUID,
  p_session_id UUID,
  p_sku TEXT,
  p_user_id UUID,
  p_scanned_at TIMESTAMPTZ,
  p_device_info TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing RECORD;
  v_variant RECORD;
  v_balance RECORD;
  v_new_qty INT;
  v_mov_code TEXT;
BEGIN
  -- 1. Idempotency check
  SELECT status, rejection_reason, variant_id INTO v_existing
  FROM outbound_scan_events
  WHERE event_id = p_event_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', v_existing.status = 'synced',
      'duplicate', true,
      'status', v_existing.status,
      'reason', v_existing.rejection_reason
    );
  END IF;

  -- 2. Lookup active SKU
  SELECT id, sku, is_active INTO v_variant
  FROM product_variants
  WHERE sku = upper(trim(p_sku));

  IF NOT FOUND OR NOT v_variant.is_active THEN
    INSERT INTO outbound_scan_events (
      event_id, session_id, scanned_sku, user_id, device_info, status, rejection_reason, scanned_at
    )
    VALUES (
      p_event_id, p_session_id, p_sku, p_user_id, p_device_info, 'rejected', 'SKU tidak ditemukan atau nonaktif', p_scanned_at
    );
    RETURN jsonb_build_object('ok', false, 'reason', 'SKU tidak ditemukan atau nonaktif');
  END IF;

  -- 3. Row-level lock on inventory_balances
  -- Ensure balance row exists, then lock it
  INSERT INTO inventory_balances (variant_id, available_qty)
  VALUES (v_variant.id, 0)
  ON CONFLICT (variant_id) DO NOTHING;
  
  SELECT available_qty INTO v_balance
  FROM inventory_balances
  WHERE variant_id = v_variant.id
  FOR UPDATE;

  IF NOT FOUND OR v_balance.available_qty < 1 THEN
    INSERT INTO outbound_scan_events (
      event_id, session_id, variant_id, scanned_sku, user_id, device_info, status, rejection_reason, scanned_at
    )
    VALUES (
      p_event_id, p_session_id, v_variant.id, v_variant.sku, p_user_id, p_device_info, 'rejected', 'Stok habis (0 pcs)', p_scanned_at
    );
    RETURN jsonb_build_object('ok', false, 'reason', 'Stok habis (0 pcs)', 'available_qty', COALESCE(v_balance.available_qty, 0));
  END IF;

  -- 4. Deduct stock & record ledger atomically
  v_new_qty := v_balance.available_qty - 1;

  UPDATE inventory_balances
  SET available_qty = v_new_qty, updated_at = now()
  WHERE variant_id = v_variant.id;

  INSERT INTO outbound_scan_events (
    event_id, session_id, variant_id, scanned_sku, user_id, device_info, status, scanned_at
  )
  VALUES (
    p_event_id, p_session_id, v_variant.id, v_variant.sku, p_user_id, p_device_info, 'synced', p_scanned_at
  );

  v_mov_code := 'MOV-' || to_char(now(), 'YYYYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO stock_movements (
    movement_code, variant_id, type, quantity_delta,
    stock_before, stock_after, reference_type, reference_id, session_id, user_id
  )
  VALUES (
    v_mov_code, v_variant.id, 'OUT', -1,
    v_balance.available_qty, v_new_qty, 'outbound_scan', p_event_id, p_session_id, p_user_id
  );

  UPDATE outbound_sessions
  SET total_scanned = total_scanned + 1
  WHERE id = p_session_id;

  RETURN jsonb_build_object(
    'ok', true,
    'sku', v_variant.sku,
    'stock_before', v_balance.available_qty,
    'stock_after', v_new_qty
  );
END;
$$;

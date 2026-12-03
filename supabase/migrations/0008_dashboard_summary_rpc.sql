-- 0008_dashboard_summary_rpc.sql
-- Single RPC that returns everything the dashboard home screen needs in one
-- round-trip, avoiding N+1 queries from the client.

CREATE OR REPLACE FUNCTION public.get_dashboard_summary(
  p_user_id     UUID,
  p_role        user_role,
  p_today_start TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_inventory  BIGINT;
  v_active_sku_count BIGINT;
  v_stock_in_today   BIGINT;
  v_stock_out_today  BIGINT;
  v_my_scans_today   BIGINT;
  v_low_stock_items  JSONB;
  v_recent_movements JSONB;
BEGIN
  -- 1. Total inventory: sum of available_qty for active variants only
  SELECT COALESCE(SUM(ib.available_qty), 0)
    INTO v_total_inventory
    FROM inventory_balances ib
    JOIN product_variants pv ON pv.id = ib.variant_id
   WHERE pv.is_active = true;

  -- 2. Active SKU count
  SELECT COUNT(*)
    INTO v_active_sku_count
    FROM product_variants
   WHERE is_active = true;

  -- 3. Stock IN today
  SELECT COALESCE(SUM(sm.quantity_delta), 0)
    INTO v_stock_in_today
    FROM stock_movements sm
   WHERE sm.type = 'IN'
     AND sm.created_at >= p_today_start;

  -- 4. Stock OUT today (absolute value)
  SELECT COALESCE(SUM(ABS(sm.quantity_delta)), 0)
    INTO v_stock_out_today
    FROM stock_movements sm
   WHERE sm.type = 'OUT'
     AND sm.created_at >= p_today_start;

  -- 5. My scans today (current user's outbound movements)
  SELECT COALESCE(SUM(ABS(sm.quantity_delta)), 0)
    INTO v_my_scans_today
    FROM stock_movements sm
   WHERE sm.type = 'OUT'
     AND sm.user_id = p_user_id
     AND sm.created_at >= p_today_start;

  -- 6. Low-stock items (available_qty <= min_stock_threshold), limit 8
  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
    INTO v_low_stock_items
    FROM (
      SELECT pv.sku,
             p.name            AS product_name,
             pv.color || ' / ' || pv.size AS variant_label,
             ib.available_qty  AS qty,
             pv.min_stock_threshold AS threshold
        FROM inventory_balances ib
        JOIN product_variants pv ON pv.id = ib.variant_id
        JOIN products p          ON p.id  = pv.product_id
       WHERE pv.is_active = true
         AND ib.available_qty <= pv.min_stock_threshold
       ORDER BY ib.available_qty ASC, pv.sku
       LIMIT 8
    ) sub;

  -- 7. Recent movements (8 most recent)
  SELECT COALESCE(jsonb_agg(sub), '[]'::jsonb)
    INTO v_recent_movements
    FROM (
      SELECT pv.sku,
             pr.full_name      AS user_name,
             sm.quantity_delta,
             sm.created_at
        FROM stock_movements sm
        JOIN product_variants pv ON pv.id = sm.variant_id
        JOIN profiles pr         ON pr.id = sm.user_id
       ORDER BY sm.created_at DESC
       LIMIT 8
    ) sub;

  RETURN jsonb_build_object(
    'total_inventory',  v_total_inventory,
    'active_sku_count', v_active_sku_count,
    'stock_in_today',   v_stock_in_today,
    'stock_out_today',  v_stock_out_today,
    'my_scans_today',   v_my_scans_today,
    'low_stock_items',  v_low_stock_items,
    'recent_movements', v_recent_movements
  );
END;
$$;

-- Allow authenticated users and service_role to call this function
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(UUID, user_role, TIMESTAMPTZ)
  TO authenticated, service_role;

-- Tell PostgREST to pick up the new function
NOTIFY pgrst, 'reload schema';

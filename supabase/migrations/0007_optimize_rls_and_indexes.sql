-- 0007_optimize_rls_and_indexes.sql
-- Performance: rewrite every RLS policy to use the InitPlan / sub-select pattern
-- so PostgreSQL evaluates auth.uid() and current_user_role() once per statement
-- instead of once per row.  Also adds missing composite / FK indexes.

BEGIN;

-- ============================================================================
-- PART 1: Drop & recreate all RLS policies with (SELECT ...) wrapper
-- ============================================================================

-- ---- profiles ----------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_self_or_manager" ON profiles;
CREATE POLICY "profiles_select_self_or_manager" ON profiles
  FOR SELECT USING (
    id = (SELECT auth.uid())
    OR (SELECT current_user_role()) IN ('owner', 'admin')
  );

DROP POLICY IF EXISTS "profiles_update_owner" ON profiles;
CREATE POLICY "profiles_update_owner" ON profiles
  FOR UPDATE USING ((SELECT current_user_role()) = 'owner');

-- ---- products ----------------------------------------------------------------
DROP POLICY IF EXISTS "products_select_all" ON products;
CREATE POLICY "products_select_all" ON products
  FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "products_write_owner_admin" ON products;
CREATE POLICY "products_write_owner_admin" ON products
  FOR ALL USING ((SELECT current_user_role()) IN ('owner', 'admin'));

-- ---- product_variants --------------------------------------------------------
DROP POLICY IF EXISTS "variants_select_all" ON product_variants;
CREATE POLICY "variants_select_all" ON product_variants
  FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "variants_write_owner_admin" ON product_variants;
CREATE POLICY "variants_write_owner_admin" ON product_variants
  FOR ALL USING ((SELECT current_user_role()) IN ('owner', 'admin'));

-- ---- inventory_balances ------------------------------------------------------
DROP POLICY IF EXISTS "balances_select_all" ON inventory_balances;
CREATE POLICY "balances_select_all" ON inventory_balances
  FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "balances_write_owner_admin" ON inventory_balances;
CREATE POLICY "balances_write_owner_admin" ON inventory_balances
  FOR ALL USING ((SELECT current_user_role()) IN ('owner', 'admin'));

-- ---- stock_in_transactions ---------------------------------------------------
DROP POLICY IF EXISTS "stock_in_select_owner_admin" ON stock_in_transactions;
CREATE POLICY "stock_in_select_owner_admin" ON stock_in_transactions
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin'));

-- ---- stock_in_items ----------------------------------------------------------
DROP POLICY IF EXISTS "stock_in_items_select_owner_admin" ON stock_in_items;
CREATE POLICY "stock_in_items_select_owner_admin" ON stock_in_items
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin'));

-- ---- outbound_sessions -------------------------------------------------------
DROP POLICY IF EXISTS "outbound_sessions_select" ON outbound_sessions;
CREATE POLICY "outbound_sessions_select" ON outbound_sessions
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

DROP POLICY IF EXISTS "outbound_sessions_insert" ON outbound_sessions;
CREATE POLICY "outbound_sessions_insert" ON outbound_sessions
  FOR INSERT WITH CHECK ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

DROP POLICY IF EXISTS "outbound_sessions_update" ON outbound_sessions;
CREATE POLICY "outbound_sessions_update" ON outbound_sessions
  FOR UPDATE USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

-- ---- outbound_scan_events ----------------------------------------------------
DROP POLICY IF EXISTS "outbound_events_select" ON outbound_scan_events;
CREATE POLICY "outbound_events_select" ON outbound_scan_events
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

-- ---- stock_movements ---------------------------------------------------------
DROP POLICY IF EXISTS "movements_select_authorized" ON stock_movements;
CREATE POLICY "movements_select_authorized" ON stock_movements
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

-- ---- audit_logs --------------------------------------------------------------
DROP POLICY IF EXISTS "audit_logs_select_owner" ON audit_logs;
CREATE POLICY "audit_logs_select_owner" ON audit_logs
  FOR SELECT USING ((SELECT current_user_role()) = 'owner');

-- ---- finishing_batches (from 0004) -------------------------------------------
DROP POLICY IF EXISTS "finishing_select_all" ON finishing_batches;
CREATE POLICY "finishing_select_all" ON finishing_batches
  FOR SELECT USING ((SELECT auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "finishing_write" ON finishing_batches;
CREATE POLICY "finishing_write" ON finishing_batches
  FOR ALL USING ((SELECT current_user_role()) IN ('owner', 'admin', 'finishing'));

-- ---- stock_adjustments (from 0004) -------------------------------------------
DROP POLICY IF EXISTS "adjustments_select" ON stock_adjustments;
CREATE POLICY "adjustments_select" ON stock_adjustments
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

DROP POLICY IF EXISTS "adjustments_insert" ON stock_adjustments;
CREATE POLICY "adjustments_insert" ON stock_adjustments
  FOR INSERT WITH CHECK ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));

-- ---- marketing_requests (from 0004) ------------------------------------------
DROP POLICY IF EXISTS "requests_select" ON marketing_requests;
CREATE POLICY "requests_select" ON marketing_requests
  FOR SELECT USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse', 'marketer'));

DROP POLICY IF EXISTS "requests_insert" ON marketing_requests;
CREATE POLICY "requests_insert" ON marketing_requests
  FOR INSERT WITH CHECK ((SELECT current_user_role()) IN ('owner', 'admin', 'marketer'));

DROP POLICY IF EXISTS "requests_update" ON marketing_requests;
CREATE POLICY "requests_update" ON marketing_requests
  FOR UPDATE USING ((SELECT current_user_role()) IN ('owner', 'admin', 'warehouse'));


-- ============================================================================
-- PART 2: Missing composite & FK indexes
-- ============================================================================

-- FK lookup: product_variants.product_id → products
CREATE INDEX IF NOT EXISTS idx_variants_product_id
  ON product_variants(product_id);

-- Filtered SKU lookups on active variants
CREATE INDEX IF NOT EXISTS idx_variants_active_sku
  ON product_variants(is_active, sku);

-- Dashboard / list queries: user's sessions ordered by recency
CREATE INDEX IF NOT EXISTS idx_outbound_sessions_user_status
  ON outbound_sessions(user_id, status, started_at DESC);

-- Join acceleration: movements scoped to a session + variant
CREATE INDEX IF NOT EXISTS idx_movements_session_variant
  ON stock_movements(session_id, variant_id);

-- event_id on outbound_scan_events already has a UNIQUE constraint (which
-- creates an implicit unique index), so an extra btree index is unnecessary.
-- Skipping idx_scan_events_event_id.

-- inventory_balances.variant_id is the PRIMARY KEY, so it already has a
-- unique index.  Skipping idx_balances_variant.

-- Movement type + date for dashboard aggregation queries
CREATE INDEX IF NOT EXISTS idx_movements_type_created
  ON stock_movements(type, created_at DESC);

COMMIT;

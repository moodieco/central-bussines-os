-- 0003_rls_policies.sql
-- Row Level Security (RLS) for Central Warehouse OS

-- Helper to get current authenticated user's role
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = true;
$$;

-- Enable RLS on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_in_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_in_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbound_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbound_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: users can read own profile; owner/admin can read all; only owner can update roles
CREATE POLICY "profiles_select_self_or_manager" ON profiles
  FOR SELECT USING (
    id = auth.uid() OR current_user_role() IN ('owner', 'admin')
  );

CREATE POLICY "profiles_update_owner" ON profiles
  FOR UPDATE USING (current_user_role() = 'owner');

-- Products & Variants & Balances: all active authenticated users can read
CREATE POLICY "products_select_all" ON products
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "products_write_owner_admin" ON products
  FOR ALL USING (current_user_role() IN ('owner', 'admin'));

CREATE POLICY "variants_select_all" ON product_variants
  FOR SELECT USING (auth.uid() IS NOT NULL);

CREATE POLICY "variants_write_owner_admin" ON product_variants
  FOR ALL USING (current_user_role() IN ('owner', 'admin'));

CREATE POLICY "balances_select_all" ON inventory_balances
  FOR SELECT USING (auth.uid() IS NOT NULL);

-- Stock In: Owner & Admin only
CREATE POLICY "stock_in_select_owner_admin" ON stock_in_transactions
  FOR SELECT USING (current_user_role() IN ('owner', 'admin'));

CREATE POLICY "stock_in_items_select_owner_admin" ON stock_in_items
  FOR SELECT USING (current_user_role() IN ('owner', 'admin'));

-- Outbound Sessions & Scan Events: Owner, Admin, Warehouse
CREATE POLICY "outbound_sessions_select" ON outbound_sessions
  FOR SELECT USING (current_user_role() IN ('owner', 'admin', 'warehouse'));

CREATE POLICY "outbound_sessions_insert" ON outbound_sessions
  FOR INSERT WITH CHECK (current_user_role() IN ('owner', 'admin', 'warehouse'));

CREATE POLICY "outbound_sessions_update" ON outbound_sessions
  FOR UPDATE USING (current_user_role() IN ('owner', 'admin', 'warehouse'));

CREATE POLICY "outbound_events_select" ON outbound_scan_events
  FOR SELECT USING (current_user_role() IN ('owner', 'admin', 'warehouse'));

-- Stock Movements & Audit Logs: Append-only (No UPDATE / DELETE policies!)
CREATE POLICY "movements_select_authorized" ON stock_movements
  FOR SELECT USING (current_user_role() IN ('owner', 'admin', 'warehouse'));

CREATE POLICY "audit_logs_select_owner" ON audit_logs
  FOR SELECT USING (current_user_role() = 'owner');

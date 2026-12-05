-- ============================================================================
-- 0001_warehouse_os.sql
-- ============================================================================

-- >>> 0001_init_schema.sql
-- 0001_init_schema.sql
-- Central Warehouse OS — Core Schema (Phase 1 MVP)

-- Enums
CREATE TYPE user_role AS ENUM ('owner', 'admin', 'warehouse', 'finishing', 'marketer');
CREATE TYPE movement_type AS ENUM ('IN', 'OUT', 'ADJUSTMENT', 'FINISHING_IN', 'FINISHING_OUT');
CREATE TYPE session_status AS ENUM ('active', 'completed', 'exception');
CREATE TYPE scan_status AS ENUM ('synced', 'rejected');

-- 1. User Profiles
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'warehouse',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Auto-create profile when a new auth user is registered
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'warehouse')
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. Master Products
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  category TEXT,
  description TEXT,
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Product Variants / SKU (QR Identity)
CREATE TABLE product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sku TEXT UNIQUE NOT NULL,
  color TEXT NOT NULL,
  size TEXT NOT NULL,
  min_stock_threshold INT NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, color, size)
);

-- 4. Inventory Balances (Fast Lookup)
CREATE TABLE inventory_balances (
  variant_id UUID PRIMARY KEY REFERENCES product_variants(id) ON DELETE RESTRICT,
  available_qty INT NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  finishing_qty INT NOT NULL DEFAULT 0 CHECK (finishing_qty >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Stock In Transactions & Items
CREATE TABLE stock_in_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_no TEXT UNIQUE NOT NULL,
  supplier_or_source TEXT,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE stock_in_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_in_id UUID NOT NULL REFERENCES stock_in_transactions(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES product_variants(id),
  quantity INT NOT NULL CHECK (quantity > 0)
);

-- 6. Outbound Sessions
CREATE TABLE outbound_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_code TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES profiles(id),
  destination TEXT,
  status session_status NOT NULL DEFAULT 'active',
  total_scanned INT NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

-- 7. Outbound Scan Events (Individual Scan Log + Idempotency)
CREATE TABLE outbound_scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID UNIQUE NOT NULL,
  session_id UUID NOT NULL REFERENCES outbound_sessions(id),
  variant_id UUID REFERENCES product_variants(id),
  scanned_sku TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES profiles(id),
  device_info TEXT,
  status scan_status NOT NULL,
  rejection_reason TEXT,
  scanned_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Stock Movements Ledger (Immutable Audit Trail)
CREATE TABLE stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  movement_code TEXT UNIQUE NOT NULL,
  variant_id UUID NOT NULL REFERENCES product_variants(id),
  type movement_type NOT NULL,
  quantity_delta INT NOT NULL,
  stock_before INT NOT NULL,
  stock_after INT NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id UUID NOT NULL,
  session_id UUID REFERENCES outbound_sessions(id),
  user_id UUID NOT NULL REFERENCES profiles(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. Audit Logs
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES profiles(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX idx_variants_sku ON product_variants(sku);
CREATE INDEX idx_movements_variant_date ON stock_movements(variant_id, created_at DESC);
CREATE INDEX idx_movements_created_at ON stock_movements(created_at DESC);
CREATE INDEX idx_scan_events_session ON outbound_scan_events(session_id, created_at DESC);

-- >>> 0002_rpc_stock_ops.sql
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

-- >>> 0003_rls_policies.sql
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

-- >>> 0004_phase2_ops.sql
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

-- >>> 0005_fix_grants_and_profiles.sql
-- 0005_fix_grants_and_profiles.sql
-- Fix PostgreSQL schema/table/sequence/routine grants for Supabase roles,
-- backfill missing profiles for existing auth.users, and harden RPC search_path.

-- 1. Ensure Supabase API roles have access to public schema & objects
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON ROUTINES TO postgres, anon, authenticated, service_role;

-- 2. Backfill profiles for any auth.users created before trigger existed
-- If no owner exists yet, promote the earliest user to 'owner'
INSERT INTO public.profiles (id, full_name, role, is_active)
SELECT
  u.id,
  COALESCE(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)),
  COALESCE(
    (u.raw_user_meta_data->>'role')::user_role,
    CASE
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner')
      THEN 'owner'::user_role
      ELSE 'warehouse'::user_role
    END
  ),
  true
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = u.id
);

-- 3. Allow owner/admin to initialize inventory_balances when creating products/variants
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'inventory_balances'
      AND policyname = 'balances_write_owner_admin'
  ) THEN
    CREATE POLICY "balances_write_owner_admin" ON inventory_balances
      FOR ALL USING (current_user_role() IN ('owner', 'admin'));
  END IF;
END $$;

-- 4. Harden search_path on SECURITY DEFINER RPCs
ALTER FUNCTION public.process_outbound_scan(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TEXT)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.process_finishing_progress(UUID, INT, INT, UUID)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.resolve_stock_adjustment(UUID, UUID, BOOLEAN)
  SET search_path = public, pg_temp;

-- >>> 0006_rpc_undo_outbound_scan.sql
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

-- >>> 0007_optimize_rls_and_indexes.sql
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

-- >>> 0008_dashboard_summary_rpc.sql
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

-- >>> 0013_product_archive_and_hpp_guard.sql
-- Non-destructive migration: Product Archive metadata & retention support
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_products_is_active
  ON public.products (is_active, created_at DESC);

-- Ensure process_stock_in RPC also validates HPP when hpp_versions table exists
-- (Defense-in-depth alongside API route validation)
CREATE OR REPLACE FUNCTION public.check_variant_has_hpp(p_variant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_exists boolean := false;
BEGIN
  IF to_regclass('public.hpp_versions') IS NULL THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.hpp_versions
    WHERE variant_id = p_variant_id
      AND unit_cost > 0
      AND approval_status = 'APPROVED'
  ) INTO v_exists;

  RETURN v_exists;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_variant_has_hpp(uuid) TO authenticated;

-- ============================================================================
-- 0002_central_control_core.sql
-- ============================================================================

-- >>> 0009_core_platform.sql
-- 0009_core_platform.sql
-- Central Business OS — Shared Core Foundation
-- Non-destructive migration: extends profiles & audit_logs, adds organization,
-- multi-role RBAC, application registry, and platform settings.

-- 1. Organizations (Multi-company ready)
CREATE TABLE IF NOT EXISTS public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  legal_name TEXT,
  tax_id TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  currency TEXT NOT NULL DEFAULT 'IDR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Branches
CREATE TABLE IF NOT EXISTS public.branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  is_headquarters BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, code)
);

-- 3. Departments
CREATE TABLE IF NOT EXISTS public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, code)
);

-- 4. Application Registry
CREATE TABLE IF NOT EXISTS public.platform_apps (
  key TEXT PRIMARY KEY, -- 'warehouse' | 'finance' | 'control'
  name TEXT NOT NULL,
  description TEXT,
  base_path TEXT NOT NULL,
  icon TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'slate',
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Dynamic Roles & Granular Permissions
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  app_key TEXT NOT NULL REFERENCES public.platform_apps(key) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  can_approve BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (role_id, permission)
);

CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS public.user_app_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_key TEXT NOT NULL REFERENCES public.platform_apps(key) ON DELETE CASCADE,
  has_access BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, app_key)
);

-- 6. Platform Settings
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  setting_key TEXT NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, setting_key)
);

-- 7. Extend profiles & audit_logs non-destructively
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS branch_id UUID REFERENCES public.branches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS position_title TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS employee_code TEXT;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS app_key TEXT DEFAULT 'warehouse',
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL;

-- 8. Seed Default Organization, Branch, Departments
INSERT INTO public.organizations (code, name, legal_name, currency, timezone)
VALUES ('ORG-001', 'Central Business OS', 'Central Business OS Indonesia', 'IDR', 'Asia/Jakarta')
ON CONFLICT (code) DO NOTHING;

WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.branches (organization_id, code, name, is_headquarters)
SELECT id, 'HQ-01', 'Headquarters & Main Warehouse', true FROM org
ON CONFLICT (organization_id, code) DO NOTHING;

WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1),
     br AS (SELECT id FROM public.branches WHERE code = 'HQ-01' LIMIT 1)
INSERT INTO public.departments (organization_id, branch_id, code, name, description)
SELECT org.id, br.id, d.code, d.name, d.description
FROM org, br, (VALUES
  ('EXEC', 'Executive & Management', 'Owner & platform leadership'),
  ('WH', 'Warehouse Operations', 'Inventory, stock-in, outbound & QC'),
  ('FIN', 'Finance & Accounting', 'Cash, banking, HPP, valuation & accounting'),
  ('MKT', 'Marketing & Commercial', 'Marketing requests & commercial ops')
) AS d(code, name, description)
ON CONFLICT (organization_id, code) DO NOTHING;

-- Backfill profiles.organization_id & branch_id
UPDATE public.profiles
SET organization_id = (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1),
    branch_id = (SELECT id FROM public.branches WHERE code = 'HQ-01' LIMIT 1)
WHERE organization_id IS NULL;

-- 9. Seed 3 Active Applications
INSERT INTO public.platform_apps (key, name, description, base_path, icon, color, is_enabled, sort_order)
VALUES
  ('warehouse', 'Warehouse', 'Manajemen stok, produk & SKU, stock-in, outbound QR, dan QC', '/', 'Boxes', 'slate', true, 1),
  ('finance', 'Finance', 'Kas & bank, transaksi, piutang/hutang, HPP, valuasi stok, dan akuntansi', '/finance', 'Landmark', 'emerald', true, 2),
  ('control', 'Central Control', 'Pusat kendali user, role, hak akses, organisasi, dan audit log platform', '/control', 'ShieldCheck', 'indigo', true, 3)
ON CONFLICT (key) DO UPDATE
SET name = EXCLUDED.name,
    description = EXCLUDED.description,
    base_path = EXCLUDED.base_path,
    icon = EXCLUDED.icon,
    color = EXCLUDED.color;

-- 10. Seed System Roles
INSERT INTO public.roles (code, name, description, is_system)
VALUES
  ('owner', 'Owner / Super Admin', 'Akses penuh ke Warehouse, Finance, dan Central Control', true),
  ('admin', 'Operations Admin', 'Admin operasional Warehouse dan manajemen user terbatas', true),
  ('warehouse', 'Warehouse Staff', 'Operasional gudang, outbound scan, dan cek stok', true),
  ('finishing', 'Finishing & QC', 'Proses finishing dan quality control batch', true),
  ('marketer', 'Marketer', 'Cek stok dan pengajuan marketing requests', true),
  ('finance_manager', 'Finance Manager', 'Akses penuh Finance, approval transaksi, HPP & laporan', true),
  ('accountant', 'Accountant', 'Operasional Finance, jurnal akuntansi, dan buku besar', true)
ON CONFLICT (code) DO NOTHING;

-- Seed Role Permissions for system roles
WITH r AS (SELECT id, code FROM public.roles)
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, p.app_key, p.permission, p.can_approve
FROM r
JOIN (VALUES
  -- Owner gets everything
  ('owner', 'warehouse', 'inventory:read', true),
  ('owner', 'warehouse', 'product:write', true),
  ('owner', 'warehouse', 'stock_in:create', true),
  ('owner', 'warehouse', 'outbound:scan', true),
  ('owner', 'warehouse', 'qr:print', true),
  ('owner', 'warehouse', 'transactions:read', true),
  ('owner', 'warehouse', 'finishing:manage', true),
  ('owner', 'warehouse', 'requests:create', true),
  ('owner', 'warehouse', 'reports:read', true),
  ('owner', 'finance', 'finance:read', true),
  ('owner', 'finance', 'finance:write', true),
  ('owner', 'finance', 'finance:approve', true),
  ('owner', 'finance', 'hpp:manage', true),
  ('owner', 'finance', 'accounting:post', true),
  ('owner', 'control', 'users:manage', true),
  ('owner', 'control', 'roles:manage', true),
  ('owner', 'control', 'org:manage', true),
  ('owner', 'control', 'apps:manage', true),
  ('owner', 'control', 'settings:manage', true),
  ('owner', 'control', 'audit:read', true),
  -- Admin
  ('admin', 'warehouse', 'inventory:read', true),
  ('admin', 'warehouse', 'product:write', true),
  ('admin', 'warehouse', 'stock_in:create', true),
  ('admin', 'warehouse', 'outbound:scan', true),
  ('admin', 'warehouse', 'qr:print', true),
  ('admin', 'warehouse', 'transactions:read', true),
  ('admin', 'warehouse', 'finishing:manage', true),
  ('admin', 'warehouse', 'reports:read', true),
  ('admin', 'control', 'users:manage', false),
  ('admin', 'control', 'audit:read', false),
  -- Warehouse
  ('warehouse', 'warehouse', 'inventory:read', false),
  ('warehouse', 'warehouse', 'outbound:scan', false),
  ('warehouse', 'warehouse', 'qr:print', false),
  ('warehouse', 'warehouse', 'transactions:read', false),
  -- Finishing
  ('finishing', 'warehouse', 'inventory:read', false),
  ('finishing', 'warehouse', 'finishing:manage', false),
  ('finishing', 'warehouse', 'qr:print', false),
  -- Marketer
  ('marketer', 'warehouse', 'inventory:read', false),
  ('marketer', 'warehouse', 'requests:create', false),
  ('marketer', 'warehouse', 'reports:read', false),
  -- Finance Manager
  ('finance_manager', 'finance', 'finance:read', true),
  ('finance_manager', 'finance', 'finance:write', true),
  ('finance_manager', 'finance', 'finance:approve', true),
  ('finance_manager', 'finance', 'hpp:manage', true),
  ('finance_manager', 'finance', 'accounting:post', true),
  ('finance_manager', 'warehouse', 'inventory:read', false),
  -- Accountant
  ('accountant', 'finance', 'finance:read', false),
  ('accountant', 'finance', 'finance:write', false),
  ('accountant', 'finance', 'hpp:manage', false),
  ('accountant', 'finance', 'accounting:post', false)
) AS p(role_code, app_key, permission, can_approve)
ON r.code = p.role_code
ON CONFLICT (role_id, permission) DO NOTHING;

-- Backfill user_roles from existing profiles.role
INSERT INTO public.user_roles (user_id, role_id)
SELECT p.id, r.id
FROM public.profiles p
JOIN public.roles r ON r.code = p.role::text
ON CONFLICT (user_id, role_id) DO NOTHING;

-- Backfill user_app_access from existing profiles.role
INSERT INTO public.user_app_access (user_id, app_key, has_access)
SELECT p.id, a.key,
  CASE
    WHEN p.role = 'owner' THEN true
    WHEN p.role = 'admin' AND a.key IN ('warehouse', 'control') THEN true
    WHEN a.key = 'warehouse' THEN true
    ELSE false
  END
FROM public.profiles p
CROSS JOIN public.platform_apps a
ON CONFLICT (user_id, app_key) DO NOTHING;

-- Seed default platform settings
WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.platform_settings (organization_id, setting_key, setting_value)
SELECT id, s.k, s.v
FROM org, (VALUES
  ('general', '{"company_name":"Central Business OS","timezone":"Asia/Jakarta","currency":"IDR","date_format":"dd MMM yyyy"}'::jsonb),
  ('finance_policy', '{"default_costing_method":"FIFO","require_journal_approval":true,"require_hpp_approval":false}'::jsonb)
) AS s(k, v)
ON CONFLICT (organization_id, setting_key) DO NOTHING;

-- 11. RLS & Grants
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_app_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- Read policies for authenticated users
CREATE POLICY "core_org_select" ON public.organizations FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_branches_select" ON public.branches FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_departments_select" ON public.departments FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_apps_select" ON public.platform_apps FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_roles_select" ON public.roles FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_role_perms_select" ON public.role_permissions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "core_user_roles_select" ON public.user_roles FOR SELECT USING (user_id = auth.uid() OR current_user_role() IN ('owner', 'admin'));
CREATE POLICY "core_user_app_access_select" ON public.user_app_access FOR SELECT USING (user_id = auth.uid() OR current_user_role() IN ('owner', 'admin'));
CREATE POLICY "core_settings_select" ON public.platform_settings FOR SELECT USING (auth.uid() IS NOT NULL);

-- Write policies for owner
CREATE POLICY "core_org_write_owner" ON public.organizations FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_branches_write_owner" ON public.branches FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_departments_write_owner" ON public.departments FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_apps_write_owner" ON public.platform_apps FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_roles_write_owner" ON public.roles FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_role_perms_write_owner" ON public.role_permissions FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_user_roles_write_owner" ON public.user_roles FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_user_app_access_write_owner" ON public.user_app_access FOR ALL USING (current_user_role() = 'owner');
CREATE POLICY "core_settings_write_owner" ON public.platform_settings FOR ALL USING (current_user_role() = 'owner');

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, anon, authenticated, service_role;

-- >>> 0015_host_live_and_sales_permissions.sql
-- Non-destructive migration: Add Host Live role, Sales app & granular Sales permissions

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'host_live';

-- 1. Register Sales application in Platform Registry
INSERT INTO public.platform_apps (key, name, description, base_path, icon, color, is_enabled, sort_order)
VALUES (
  'sales',
  'Sales',
  'Penjualan, transaksi order, retur, rekonsiliasi outbound gudang, dan analitik',
  '/sales',
  'ShoppingBag',
  'amber',
  true,
  4
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  base_path = EXCLUDED.base_path,
  icon = EXCLUDED.icon,
  is_enabled = true;

-- 2. Create Host Live role in Central Control
INSERT INTO public.roles (code, name, description, is_system, is_active)
VALUES (
  'host_live',
  'Host Live',
  'Host live streaming dengan akses ke Sales dan cek ketersediaan stok',
  false,
  true
)
ON CONFLICT (code) DO NOTHING;

-- 3. Assign default granular permissions for Host Live (Sales + Inventory Read only, NO Finance/Control)
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, v.app_key, v.permission, false
FROM public.roles r
CROSS JOIN (
  VALUES
    ('sales', 'sales.view'),
    ('sales', 'sales.transaction.create'),
    ('warehouse', 'inventory:read')
) AS v(app_key, permission)
WHERE r.code = 'host_live'
ON CONFLICT DO NOTHING;

-- 4. Grant Owner & Admin full Sales permissions
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, 'sales', v.permission, (r.code = 'owner')
FROM public.roles r
CROSS JOIN (
  VALUES
    ('sales.view'),
    ('sales.transaction.create'),
    ('sales.transaction.edit'),
    ('sales.transaction.cancel'),
    ('sales.discount.manage'),
    ('sales.reports.view'),
    ('sales.reconciliation.view')
) AS v(permission)
WHERE r.code IN ('owner', 'admin')
ON CONFLICT DO NOTHING;

-- >>> 0018_roles_hierarchy_and_user_details.sql
-- 0018_roles_hierarchy_and_user_details.sql
-- Non-destructive migration:
-- 1. Add hierarchy_level to roles (1 = highest authority)
-- 2. Add standard hierarchy roles (super_admin, manager, supervisor, staff)
--    without deleting any existing roles in use.
-- 3. Ensure Host Live only has explicit Sales + inventory:read permissions.

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'super_admin';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'manager';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'supervisor';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'staff';

ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS hierarchy_level INT NOT NULL DEFAULT 50;

CREATE INDEX IF NOT EXISTS idx_roles_hierarchy ON public.roles (hierarchy_level ASC, name ASC);

-- Update existing system roles with hierarchy levels & clean labels
UPDATE public.roles SET name = 'Owner', hierarchy_level = 1 WHERE code = 'owner';
UPDATE public.roles SET hierarchy_level = 3 WHERE code = 'admin';
UPDATE public.roles SET hierarchy_level = 4 WHERE code = 'finance_manager';
UPDATE public.roles SET hierarchy_level = 5 WHERE code = 'accountant';
UPDATE public.roles SET hierarchy_level = 6 WHERE code IN ('warehouse', 'finishing', 'marketer');
UPDATE public.roles SET hierarchy_level = 7 WHERE code = 'host_live';

-- Seed new hierarchy roles safely
INSERT INTO public.roles (code, name, description, is_system, is_active, hierarchy_level)
VALUES
  ('super_admin', 'Super Admin', 'Administrator tingkat atas dengan akses lintas modul operasional & kontrol', true, true, 2),
  ('manager', 'Manager', 'Manajer operasional dengan wewenang persetujuan dan pelaporan', true, true, 4),
  ('supervisor', 'Supervisor', 'Pengawas harian operasional gudang, penjualan, dan tim', true, true, 5),
  ('staff', 'Staff', 'Staf operasional standar dengan akses sesuai penugasan', true, true, 6)
ON CONFLICT (code) DO UPDATE
SET hierarchy_level = EXCLUDED.hierarchy_level,
    name = EXCLUDED.name,
    is_active = true;

-- Assign default granular permissions for new hierarchy roles (idempotent)
WITH r AS (SELECT id, code FROM public.roles)
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, p.app_key, p.permission, p.can_approve
FROM r
JOIN (VALUES
  -- Super Admin: all operational & control permissions
  ('super_admin', 'warehouse', 'inventory:read', true),
  ('super_admin', 'warehouse', 'product:write', true),
  ('super_admin', 'warehouse', 'stock_in:create', true),
  ('super_admin', 'warehouse', 'outbound:scan', true),
  ('super_admin', 'warehouse', 'qr:print', true),
  ('super_admin', 'warehouse', 'transactions:read', true),
  ('super_admin', 'warehouse', 'finishing:manage', true),
  ('super_admin', 'warehouse', 'requests:create', true),
  ('super_admin', 'warehouse', 'reports:read', true),
  ('super_admin', 'finance', 'finance:read', true),
  ('super_admin', 'finance', 'finance:write', true),
  ('super_admin', 'finance', 'finance:approve', true),
  ('super_admin', 'finance', 'hpp:manage', true),
  ('super_admin', 'finance', 'accounting:post', true),
  ('super_admin', 'sales', 'sales.view', true),
  ('super_admin', 'sales', 'sales.transaction.create', true),
  ('super_admin', 'sales', 'sales.transaction.edit', true),
  ('super_admin', 'sales', 'sales.transaction.cancel', true),
  ('super_admin', 'sales', 'sales.discount.manage', true),
  ('super_admin', 'sales', 'sales.reports.view', true),
  ('super_admin', 'sales', 'sales.reconciliation.view', true),
  ('super_admin', 'control', 'users:manage', true),
  ('super_admin', 'control', 'roles:manage', true),
  ('super_admin', 'control', 'org:manage', true),
  ('super_admin', 'control', 'apps:manage', true),
  ('super_admin', 'control', 'settings:manage', false),
  ('super_admin', 'control', 'audit:read', true),
  -- Manager
  ('manager', 'warehouse', 'inventory:read', true),
  ('manager', 'warehouse', 'product:write', true),
  ('manager', 'warehouse', 'stock_in:create', true),
  ('manager', 'warehouse', 'outbound:scan', true),
  ('manager', 'warehouse', 'transactions:read', true),
  ('manager', 'warehouse', 'reports:read', true),
  ('manager', 'sales', 'sales.view', true),
  ('manager', 'sales', 'sales.transaction.create', true),
  ('manager', 'sales', 'sales.transaction.edit', true),
  ('manager', 'sales', 'sales.discount.manage', true),
  ('manager', 'sales', 'sales.reports.view', true),
  ('manager', 'sales', 'sales.reconciliation.view', true),
  -- Supervisor
  ('supervisor', 'warehouse', 'inventory:read', false),
  ('supervisor', 'warehouse', 'stock_in:create', true),
  ('supervisor', 'warehouse', 'outbound:scan', false),
  ('supervisor', 'warehouse', 'transactions:read', false),
  ('supervisor', 'warehouse', 'finishing:manage', true),
  ('supervisor', 'sales', 'sales.view', false),
  ('supervisor', 'sales', 'sales.transaction.create', false),
  -- Staff
  ('staff', 'warehouse', 'inventory:read', false),
  ('staff', 'warehouse', 'outbound:scan', false),
  ('staff', 'warehouse', 'qr:print', false)
) AS p(role_code, app_key, permission, can_approve)
ON r.code = p.role_code
ON CONFLICT (role_id, permission) DO NOTHING;

-- ============================================================================
-- 0003_finance_hpp_accounting_payroll.sql
-- ============================================================================

-- >>> 0010_finance_foundation.sql
-- 0010_finance_foundation.sql
-- Central Business OS — Phase 2: Finance Foundation
-- Cash & Bank, Transactions, Bank Reconciliation, AR & AP

-- 1. Cash & Bank Accounts
CREATE TABLE IF NOT EXISTS public.finance_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('bank', 'cash', 'petty_cash')),
  bank_name TEXT,
  account_number TEXT,
  currency TEXT NOT NULL DEFAULT 'IDR',
  opening_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(18,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Finance Transactions
CREATE TABLE IF NOT EXISTS public.finance_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  transaction_code TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'refund', 'supplier_payment', 'customer_receipt')),
  account_id UUID NOT NULL REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
  destination_account_id UUID REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
  counterparty_name TEXT,
  description TEXT,
  attachment_name TEXT,
  attachment_url TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Bank Reconciliations
CREATE TABLE IF NOT EXISTS public.bank_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.finance_accounts(id) ON DELETE CASCADE,
  statement_date DATE NOT NULL,
  statement_balance NUMERIC(18,2) NOT NULL,
  system_balance NUMERIC(18,2) NOT NULL,
  difference NUMERIC(18,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'matched' CHECK (status IN ('matched', 'discrepancy')),
  notes TEXT,
  reconciled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Accounts Receivable (Customer Invoices)
CREATE TABLE IF NOT EXISTS public.accounts_receivable (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  invoice_code TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_contact TEXT,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  total_amount NUMERIC(18,2) NOT NULL CHECK (total_amount > 0),
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'overdue')),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ar_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receivable_id UUID NOT NULL REFERENCES public.accounts_receivable(id) ON DELETE CASCADE,
  account_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'bank_transfer',
  reference_no TEXT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Accounts Payable (Supplier Bills)
CREATE TABLE IF NOT EXISTS public.accounts_payable (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  bill_code TEXT UNIQUE NOT NULL,
  supplier_name TEXT NOT NULL,
  supplier_contact TEXT,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  total_amount NUMERIC(18,2) NOT NULL CHECK (total_amount > 0),
  paid_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'overdue')),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ap_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payable_id UUID NOT NULL REFERENCES public.accounts_payable(id) ON DELETE CASCADE,
  account_id UUID REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL DEFAULT 'bank_transfer',
  reference_no TEXT,
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed default Cash & Bank accounts if empty
WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.finance_accounts (organization_id, code, name, account_type, bank_name, opening_balance, current_balance)
SELECT org.id, a.code, a.name, a.account_type, a.bank_name, 0, 0
FROM org, (VALUES
  ('ACC-BCA-01', 'BCA Operational', 'bank', 'Bank Central Asia'),
  ('ACC-CASH-01', 'Kas Utama Kantor', 'cash', NULL),
  ('ACC-PETTY-01', 'Petty Cash Gudang', 'petty_cash', NULL)
) AS a(code, name, account_type, bank_name)
ON CONFLICT (code) DO NOTHING;

-- RLS & Grants
ALTER TABLE public.finance_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_receivable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ar_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_payable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ap_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "fin_accounts_read" ON public.finance_accounts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_tx_read" ON public.finance_transactions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_recon_read" ON public.bank_reconciliations FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_ar_read" ON public.accounts_receivable FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_ar_pay_read" ON public.ar_payments FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_ap_read" ON public.accounts_payable FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "fin_ap_pay_read" ON public.ap_payments FOR SELECT USING (auth.uid() IS NOT NULL);

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;

-- >>> 0011_cost_hpp_inventory_batches.sql
-- 0011_cost_hpp_inventory_batches.sql
-- Central Business OS — Phase 3: Cost & HPP Management + Inventory Valuation & Batches
-- Preserves immutable HPP version history and historical batch costs.

-- 1. HPP Versions (Append-only version history per variant)
CREATE TABLE IF NOT EXISTS public.hpp_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  version_no INT NOT NULL,
  cost_type TEXT NOT NULL CHECK (cost_type IN ('standard_hpp', 'actual_purchase_cost', 'actual_production_cost', 'carrying_cost')),
  unit_cost NUMERIC(18,2) NOT NULL CHECK (unit_cost >= 0),
  cost_components JSONB NOT NULL DEFAULT '{}'::jsonb, -- e.g. { "material": 25000, "labor": 7000, "overhead": 3000 }
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  change_reason TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'approved' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  is_current BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (variant_id, version_no)
);

-- 2. Inventory Batches (Retains original cost per batch; never recalculated on new HPP)
CREATE TABLE IF NOT EXISTS public.inventory_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  batch_code TEXT UNIQUE NOT NULL,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (source_type IN ('opening_balance', 'stock_in', 'production', 'adjustment')),
  source_reference_id TEXT,
  cost_basis TEXT NOT NULL DEFAULT 'standard_hpp' CHECK (cost_basis IN ('standard_hpp', 'actual_purchase_cost', 'actual_production_cost', 'carrying_cost')),
  hpp_version_id UUID REFERENCES public.hpp_versions(id) ON DELETE SET NULL,
  initial_qty INT NOT NULL CHECK (initial_qty > 0),
  remaining_qty INT NOT NULL CHECK (remaining_qty >= 0),
  unit_cost NUMERIC(18,2) NOT NULL CHECK (unit_cost >= 0),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Batch Cost History & COGI (Cost of Goods Issued)
CREATE TABLE IF NOT EXISTS public.inventory_cogs_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES public.inventory_batches(id) ON DELETE RESTRICT,
  movement_reference TEXT,
  costing_method TEXT NOT NULL CHECK (costing_method IN ('FIFO', 'WEIGHTED_AVERAGE', 'SPECIFIC_ID')),
  qty_issued INT NOT NULL CHECK (qty_issued > 0),
  unit_cost NUMERIC(18,2) NOT NULL CHECK (unit_cost >= 0),
  total_cost NUMERIC(18,2) NOT NULL CHECK (total_cost >= 0),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_hpp_versions_variant ON public.hpp_versions(variant_id, version_no DESC);
CREATE INDEX IF NOT EXISTS idx_inv_batches_variant_rem ON public.inventory_batches(variant_id, received_at ASC) WHERE remaining_qty > 0;
CREATE INDEX IF NOT EXISTS idx_cogs_issues_variant ON public.inventory_cogs_issues(variant_id, issued_at DESC);

-- RLS & Grants
ALTER TABLE public.hpp_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_cogs_issues ENABLE ROW LEVEL SECURITY;

CREATE POLICY "hpp_versions_read" ON public.hpp_versions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "inv_batches_read" ON public.inventory_batches FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "cogs_issues_read" ON public.inventory_cogs_issues FOR SELECT USING (auth.uid() IS NOT NULL);

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;

-- >>> 0012_accounting_ledger.sql
-- 0012_accounting_ledger.sql
-- Central Business OS — Phase 4: Accounting Foundation
-- Chart of Accounts, Double-Entry Journals (Debit = Credit), Reversals, Period Closing

-- 1. Chart of Accounts (COA)
CREATE TABLE IF NOT EXISTS public.chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  is_system BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Accounting Periods (for Period Closing)
CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_code TEXT UNIQUE NOT NULL, -- e.g. '2026-12'
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Double-Entry Journal Entries (Immutable once posted; corrections via reversal)
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  journal_code TEXT UNIQUE NOT NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('draft', 'posted', 'reversed')),
  reversed_entry_id UUID REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  total_debit NUMERIC(18,2) NOT NULL CHECK (total_debit >= 0),
  total_credit NUMERIC(18,2) NOT NULL CHECK (total_credit >= 0),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (total_debit = total_credit)
);

CREATE TABLE IF NOT EXISTS public.journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.chart_of_accounts(id) ON DELETE RESTRICT,
  description TEXT,
  debit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

-- Seed Standard Chart of Accounts
WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.chart_of_accounts (organization_id, code, name, account_type, normal_balance, is_system)
SELECT org.id, c.code, c.name, c.t, c.nb, true
FROM org, (VALUES
  ('1101', 'Kas & Petty Cash', 'asset', 'debit'),
  ('1102', 'Bank BCA Operational', 'asset', 'debit'),
  ('1201', 'Piutang Usaha (Accounts Receivable)', 'asset', 'debit'),
  ('1301', 'Persediaan Barang Dagang (Inventory)', 'asset', 'debit'),
  ('2101', 'Hutang Usaha (Accounts Payable)', 'liability', 'credit'),
  ('3101', 'Modal Pemilik (Owner Equity)', 'equity', 'credit'),
  ('3201', 'Laba Ditahan (Retained Earnings)', 'equity', 'credit'),
  ('4101', 'Pendapatan Penjualan (Sales Revenue)', 'revenue', 'credit'),
  ('5101', 'Harga Pokok Penjualan (COGS / HPP)', 'expense', 'debit'),
  ('6101', 'Beban Operasional & Gudang', 'expense', 'debit')
) AS c(code, name, t, nb)
ON CONFLICT (code) DO NOTHING;

-- RLS & Grants
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "coa_read" ON public.chart_of_accounts FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "periods_read" ON public.accounting_periods FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "journals_read" ON public.journal_entries FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "journal_lines_read" ON public.journal_lines FOR SELECT USING (auth.uid() IS NOT NULL);

GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;

-- >>> 0014_finance_payroll.sql
-- Non-destructive migration: Finance Employee Compensation, Payroll & Dashboard Widget Preferences

CREATE TABLE IF NOT EXISTS public.employee_compensations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  employee_code text,
  department_name text,
  position_title text,
  basic_salary numeric(14,2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  bonus numeric(14,2) NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  allowances numeric(14,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  deductions numeric(14,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  other_components jsonb NOT NULL DEFAULT '{}'::jsonb,
  payment_schedule text NOT NULL DEFAULT 'MONTHLY' CHECK (payment_schedule IN ('MONTHLY', 'WEEKLY', 'CUSTOM')),
  payment_day integer DEFAULT 25,
  payment_account_id uuid REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id)
);

CREATE TABLE IF NOT EXISTS public.payroll_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  compensation_id uuid REFERENCES public.employee_compensations(id) ON DELETE SET NULL,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period_key text NOT NULL,
  period_label text NOT NULL,
  payment_due_date date NOT NULL DEFAULT CURRENT_DATE,
  basic_salary numeric(14,2) NOT NULL DEFAULT 0,
  bonus numeric(14,2) NOT NULL DEFAULT 0,
  allowances numeric(14,2) NOT NULL DEFAULT 0,
  deductions numeric(14,2) NOT NULL DEFAULT 0,
  net_amount numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PAID', 'CANCELLED')),
  paid_at timestamptz,
  payment_method text,
  payment_account_id uuid REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  payment_reference text,
  attachment_url text,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  paid_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, period_key)
);

CREATE INDEX IF NOT EXISTS idx_payroll_items_period
  ON public.payroll_items (period_key, status);

CREATE TABLE IF NOT EXISTS public.finance_dashboard_preferences (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  widgets jsonb NOT NULL DEFAULT '["cashflow_trend","profit_margin","ar_ap_aging","inventory_valuation"]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.employee_compensations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_dashboard_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "finance_payroll_read" ON public.employee_compensations;
CREATE POLICY "finance_payroll_read" ON public.employee_compensations
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "finance_payroll_items_read" ON public.payroll_items;
CREATE POLICY "finance_payroll_items_read" ON public.payroll_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "finance_widget_prefs_own" ON public.finance_dashboard_preferences;
CREATE POLICY "finance_widget_prefs_own" ON public.finance_dashboard_preferences
  FOR ALL TO authenticated USING (auth.uid() = profile_id) WITH CHECK (auth.uid() = profile_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.employee_compensations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payroll_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_dashboard_preferences TO authenticated;

-- ============================================================================
-- 0004_sales_and_hardening.sql
-- ============================================================================

-- >>> 0016_sales_platform.sql
-- Non-destructive migration: Sales Application + Warehouse & Finance Integration

CREATE TABLE IF NOT EXISTS public.sales_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  customer_name text NOT NULL,
  customer_contact text,
  channel text NOT NULL DEFAULT 'LIVE' CHECK (channel IN ('LIVE', 'DIRECT', 'MARKETPLACE', 'OTHER')),
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  subtotal numeric(14,2) NOT NULL DEFAULT 0,
  discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  total_amount numeric(14,2) NOT NULL DEFAULT 0,
  total_cogs numeric(14,2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'PAID' CHECK (payment_status IN ('PAID', 'UNPAID', 'PARTIAL', 'REFUNDED')),
  payment_method text NOT NULL DEFAULT 'TRANSFER',
  payment_account_id uuid REFERENCES public.finance_accounts(id) ON DELETE SET NULL,
  order_status text NOT NULL DEFAULT 'CONFIRMED' CHECK (order_status IN ('CONFIRMED', 'RETURNED', 'CANCELLED')),
  warehouse_reference_no text,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  ar_id uuid REFERENCES public.accounts_receivable(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id uuid NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2) NOT NULL DEFAULT 0,
  cogs_amount numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sales_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_no text UNIQUE NOT NULL,
  sales_order_id uuid NOT NULL REFERENCES public.sales_orders(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  refund_amount numeric(14,2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  restocked boolean NOT NULL DEFAULT true,
  warehouse_reference_no text,
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Extend stock_movements for Sales vs Warehouse Reconciliation
ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS movement_category text NOT NULL DEFAULT 'SALES',
  ADD COLUMN IF NOT EXISTS sales_order_id uuid REFERENCES public.sales_orders(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_orders_date ON public.sales_orders (order_date DESC, order_status);
CREATE INDEX IF NOT EXISTS idx_sales_order_items_variant ON public.sales_order_items (variant_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_sales_order ON public.stock_movements (sales_order_id, movement_category);

ALTER TABLE public.sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sales_orders_auth_read" ON public.sales_orders;
CREATE POLICY "sales_orders_auth_read" ON public.sales_orders
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "sales_order_items_auth_read" ON public.sales_order_items;
CREATE POLICY "sales_order_items_auth_read" ON public.sales_order_items
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "sales_returns_auth_read" ON public.sales_returns;
CREATE POLICY "sales_returns_auth_read" ON public.sales_returns
  FOR SELECT TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE ON public.sales_orders TO authenticated;
GRANT SELECT, INSERT ON public.sales_order_items TO authenticated;
GRANT SELECT, INSERT ON public.sales_returns TO authenticated;

-- >>> 0017_security_hpp_and_rls_hardening.sql
-- 0017_security_hpp_and_rls_hardening.sql
-- Security, Data Integrity & HPP Guard Hardening (Non-destructive)

BEGIN;

-- ============================================================================
-- 1. Fix check_variant_has_hpp case-sensitivity ('approved' lowercase)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_variant_has_hpp(p_variant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_exists boolean := false;
BEGIN
  IF to_regclass('public.hpp_versions') IS NULL THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.hpp_versions
    WHERE variant_id = p_variant_id
      AND unit_cost > 0
      AND lower(approval_status) = 'approved'
  ) INTO v_exists;

  RETURN v_exists;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_variant_has_hpp(uuid) TO authenticated, service_role;

-- ============================================================================
-- 2. Enforce HPP & active product guard inside process_stock_in RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.process_stock_in(
  p_reference_no TEXT,
  p_supplier_or_source TEXT,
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
  v_stock_in_id UUID;
  v_item JSONB;
  v_variant_id UUID;
  v_qty INT;
  v_stock_before INT;
  v_stock_after INT;
  v_mov_code TEXT;
  v_var_active BOOLEAN;
  v_prod_active BOOLEAN;
  v_sku TEXT;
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

    SELECT pv.sku, pv.is_active, p.is_active
      INTO v_sku, v_var_active, v_prod_active
      FROM product_variants pv
      JOIN products p ON p.id = pv.product_id
     WHERE pv.id = v_variant_id;

    IF NOT FOUND OR NOT v_var_active OR NOT v_prod_active THEN
      RAISE EXCEPTION 'SKU % tidak aktif atau sudah diarsipkan', COALESCE(v_sku, v_variant_id::text);
    END IF;

    IF NOT public.check_variant_has_hpp(v_variant_id) THEN
      RAISE EXCEPTION 'Stock cannot be added for SKU % because it does not have an approved HPP. Please enter the HPP in Finance first.', COALESCE(v_sku, v_variant_id::text);
    END IF;

    INSERT INTO stock_in_items (stock_in_id, variant_id, quantity)
    VALUES (v_stock_in_id, v_variant_id, v_qty);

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
      movement_code, variant_id, type, movement_category, quantity_delta,
      stock_before, stock_after, reference_type, reference_id, user_id, notes
    )
    VALUES (
      v_mov_code, v_variant_id, 'IN', 'STOCK_IN', v_qty,
      v_stock_before, v_stock_after, 'stock_in', v_stock_in_id, p_user_id, p_notes
    );
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'stock_in_id', v_stock_in_id, 'reference_no', p_reference_no);
END;
$$;

-- ============================================================================
-- 3. Atomic stock deduction helper RPC (prevents overselling race conditions)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.adjust_inventory_atomic(
  p_variant_id UUID,
  p_delta INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before INT;
  v_after INT;
BEGIN
  INSERT INTO inventory_balances (variant_id, available_qty)
  VALUES (p_variant_id, 0)
  ON CONFLICT (variant_id) DO NOTHING;

  SELECT available_qty INTO v_before
  FROM inventory_balances
  WHERE variant_id = p_variant_id
  FOR UPDATE;

  v_after := v_before + p_delta;
  IF v_after < 0 THEN
    RAISE EXCEPTION 'Stok tidak mencukupi (tersedia: %, diminta: %)', v_before, ABS(p_delta);
  END IF;

  UPDATE inventory_balances
  SET available_qty = v_after, updated_at = now()
  WHERE variant_id = p_variant_id;

  RETURN jsonb_build_object('ok', true, 'stock_before', v_before, 'stock_after', v_after);
END;
$$;

GRANT EXECUTE ON FUNCTION public.adjust_inventory_atomic(UUID, INT) TO authenticated, service_role;

-- ============================================================================
-- 4. Clean up movement_category on historical non-sales movements
-- ============================================================================
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_movements' AND column_name = 'movement_category'
  ) THEN
    UPDATE public.stock_movements
    SET movement_category = CASE
      WHEN type = 'IN' THEN 'STOCK_IN'
      WHEN type = 'ADJUSTMENT' THEN 'ADJUSTMENT'
      WHEN type IN ('FINISHING_IN', 'FINISHING_OUT') THEN 'FINISHING'
      WHEN type = 'OUT' AND reference_type = 'outbound_manual' AND sales_order_id IS NULL THEN 'INTERNAL'
      ELSE movement_category
    END
    WHERE type <> 'OUT' OR (reference_type = 'outbound_manual' AND sales_order_id IS NULL);
  END IF;
END $$;

-- ============================================================================
-- 5. Backend Permission Helper & Tightened RLS for Finance, Payroll, Sales
-- ============================================================================
CREATE OR REPLACE FUNCTION public.user_has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.is_active = true
      AND (
        p.role = 'owner'
        OR EXISTS (
          SELECT 1
          FROM public.user_roles ur
          JOIN public.roles r ON r.id = ur.role_id AND r.is_active = true
          JOIN public.role_permissions rp ON rp.role_id = r.id
          WHERE ur.user_id = p.id
            AND rp.permission = p_permission
        )
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.user_has_permission(TEXT) TO authenticated, service_role;

-- Finance tables: require finance:read
DROP POLICY IF EXISTS "fin_accounts_read" ON public.finance_accounts;
CREATE POLICY "fin_accounts_read" ON public.finance_accounts
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_tx_read" ON public.finance_transactions;
CREATE POLICY "fin_tx_read" ON public.finance_transactions
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_recon_read" ON public.bank_reconciliations;
CREATE POLICY "fin_recon_read" ON public.bank_reconciliations
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ar_read" ON public.accounts_receivable;
CREATE POLICY "fin_ar_read" ON public.accounts_receivable
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ar_pay_read" ON public.ar_payments;
CREATE POLICY "fin_ar_pay_read" ON public.ar_payments
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ap_read" ON public.accounts_payable;
CREATE POLICY "fin_ap_read" ON public.accounts_payable
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "fin_ap_pay_read" ON public.ap_payments;
CREATE POLICY "fin_ap_pay_read" ON public.ap_payments
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "hpp_versions_read" ON public.hpp_versions;
CREATE POLICY "hpp_versions_read" ON public.hpp_versions
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')) OR (SELECT public.user_has_permission('hpp:manage')));

DROP POLICY IF EXISTS "inv_batches_read" ON public.inventory_batches;
CREATE POLICY "inv_batches_read" ON public.inventory_batches
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "cogs_issues_read" ON public.inventory_cogs_issues;
CREATE POLICY "cogs_issues_read" ON public.inventory_cogs_issues
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "coa_read" ON public.chart_of_accounts;
CREATE POLICY "coa_read" ON public.chart_of_accounts
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "periods_read" ON public.accounting_periods;
CREATE POLICY "periods_read" ON public.accounting_periods
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "journals_read" ON public.journal_entries;
CREATE POLICY "journals_read" ON public.journal_entries
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "journal_lines_read" ON public.journal_lines;
CREATE POLICY "journal_lines_read" ON public.journal_lines
  FOR SELECT USING ((SELECT public.user_has_permission('finance:read')));

-- Payroll tables: strictly restricted (finance:write or finance:approve or own record)
DROP POLICY IF EXISTS "finance_payroll_read" ON public.employee_compensations;
CREATE POLICY "finance_payroll_read" ON public.employee_compensations
  FOR SELECT USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.user_has_permission('finance:write'))
    OR (SELECT public.user_has_permission('finance:approve'))
  );

DROP POLICY IF EXISTS "finance_payroll_items_read" ON public.payroll_items;
CREATE POLICY "finance_payroll_items_read" ON public.payroll_items
  FOR SELECT USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.user_has_permission('finance:write'))
    OR (SELECT public.user_has_permission('finance:approve'))
  );

-- Sales tables: require sales.view or finance:read
DROP POLICY IF EXISTS "sales_orders_auth_read" ON public.sales_orders;
CREATE POLICY "sales_orders_auth_read" ON public.sales_orders
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "sales_order_items_auth_read" ON public.sales_order_items;
CREATE POLICY "sales_order_items_auth_read" ON public.sales_order_items
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

DROP POLICY IF EXISTS "sales_returns_auth_read" ON public.sales_returns;
CREATE POLICY "sales_returns_auth_read" ON public.sales_returns
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

COMMIT;

-- >>> 0019_3nf_normalization_and_indexes.sql
-- 0019_3nf_normalization_and_indexes.sql
-- Non-destructive 3NF Normalization, Organization Scoping, Customer Master,
-- Composite Index Optimization & Shared Dashboard Widget Layouts

BEGIN;

-- ============================================================================
-- 1. Organization Scoping Consistency (Non-destructive + Backfill ORG-001)
-- ============================================================================
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.stock_in_transactions
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.outbound_sessions
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.employee_compensations
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.payroll_items
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

ALTER TABLE public.sales_returns
  ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE;

DO $$
DECLARE
  v_org_id UUID;
BEGIN
  SELECT id INTO v_org_id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1;
  IF v_org_id IS NOT NULL THEN
    UPDATE public.products SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.stock_in_transactions SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.outbound_sessions SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.stock_movements SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.employee_compensations SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.payroll_items SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.sales_orders SET organization_id = v_org_id WHERE organization_id IS NULL;
    UPDATE public.sales_returns SET organization_id = v_org_id WHERE organization_id IS NULL;
  END IF;
END $$;

-- ============================================================================
-- 2. Customer Master Table (3NF) — preserves snapshot columns on orders/AR
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sales_orders
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

ALTER TABLE public.accounts_receivable
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customers_read" ON public.customers;
CREATE POLICY "customers_read" ON public.customers
  FOR SELECT USING ((SELECT public.user_has_permission('sales.view')) OR (SELECT public.user_has_permission('finance:read')));

GRANT SELECT, INSERT, UPDATE ON public.customers TO authenticated;

-- ============================================================================
-- 3. Composite & Foreign-Key Index Optimization
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_org_active
  ON public.profiles (organization_id, is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_org_category
  ON public.products (organization_id, is_active, category);

CREATE INDEX IF NOT EXISTS idx_stock_movements_org_created
  ON public.stock_movements (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_org_date
  ON public.finance_transactions (organization_id, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_status_date
  ON public.finance_transactions (approval_status, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_fin_tx_account_date
  ON public.finance_transactions (account_id, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_ar_org_status_due
  ON public.accounts_receivable (organization_id, status, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_ap_org_status_due
  ON public.accounts_payable (organization_id, status, due_date ASC);

CREATE INDEX IF NOT EXISTS idx_hpp_org_variant_current
  ON public.hpp_versions (organization_id, variant_id, is_current);

CREATE INDEX IF NOT EXISTS idx_inv_batches_org_variant
  ON public.inventory_batches (organization_id, variant_id, received_at ASC);

CREATE INDEX IF NOT EXISTS idx_journals_org_date_status
  ON public.journal_entries (organization_id, entry_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_payroll_org_period
  ON public.payroll_items (organization_id, period_key, status);

CREATE INDEX IF NOT EXISTS idx_payroll_profile_due
  ON public.payroll_items (profile_id, payment_due_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_orders_org_date
  ON public.sales_orders (organization_id, order_date DESC, order_status);

CREATE INDEX IF NOT EXISTS idx_sales_orders_customer
  ON public.sales_orders (customer_id, order_date DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON public.audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_app_created
  ON public.audit_logs (app_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_org_name
  ON public.customers (organization_id, is_active, name);

-- ============================================================================
-- 4. Shared Dashboard Widget Builder Persistence (All 4 Apps)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.dashboard_widget_layouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_key TEXT NOT NULL CHECK (app_key IN ('warehouse', 'finance', 'sales', 'control')),
  layout JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (profile_id, app_key)
);

CREATE INDEX IF NOT EXISTS idx_widget_layouts_profile_app
  ON public.dashboard_widget_layouts (profile_id, app_key);

ALTER TABLE public.dashboard_widget_layouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "widget_layouts_own" ON public.dashboard_widget_layouts;
CREATE POLICY "widget_layouts_own" ON public.dashboard_widget_layouts
  FOR ALL TO authenticated
  USING (profile_id = (SELECT auth.uid()))
  WITH CHECK (profile_id = (SELECT auth.uid()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_widget_layouts TO authenticated;

COMMIT;

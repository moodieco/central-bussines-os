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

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

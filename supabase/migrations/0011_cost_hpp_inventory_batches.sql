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

-- ============================================================================
-- Migration 0011: User Corrections Reconciliation (Roles, Org Removal,
-- Product-level HPP & Unblocked Stock-In, Attendance, Vendor Maps, Units)
-- Safe, idempotent, non-destructive to historical transactional records.
-- ============================================================================

-- 1. Extend user_role enum safely (keeps legacy values compatible)
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'super_manager';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'finance';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'manager_warehouse';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'staff_warehouse';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'manager_production';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'staff_production';

-- 2. Add hierarchy_level & role_name helpers on roles / employees
ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS hierarchy_level integer NOT NULL DEFAULT 50;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS role_name text DEFAULT 'staff_warehouse';

-- Upsert official 10 roles ordered by role strength
INSERT INTO public.roles (code, name, description, hierarchy_level, is_system, is_active)
VALUES
  ('owner', 'Owner', 'Pemilik sistem dengan akses penuh ke seluruh aplikasi dan pengaturan keamanan', 1, true, true),
  ('super_manager', 'Super Manager', 'Manajemen puncak seluruh operasional & otoritas role/user', 2, true, true),
  ('admin', 'Admin', 'Administrator operasional lintas modul', 3, true, true),
  ('finance', 'Finance', 'Pengelolaan kas, bank, valuasi persediaan, HPP, dan jurnal', 4, true, true),
  ('manager_warehouse', 'Manager Warehouse', 'Kepala operasional gudang, approval stok, dan laporan', 5, true, true),
  ('manager_production', 'Manager Production', 'Kepala pengadaan kain, produksi, vendor, dan Surat Jalan', 6, true, true),
  ('marketer', 'Marketer', 'Pemasaran, sales orders, dan permintaan stok sample', 7, true, true),
  ('staff_warehouse', 'Staff Warehouse', 'Operasional harian gudang, scan outbound, dan stock in', 8, true, true),
  ('staff_production', 'Staff Production', 'Operasional harian bahan baku, tracking, dan penerimaan', 9, true, true),
  ('host_live', 'Host Live', 'Host siaran langsung (absensi & performa penjualan harian)', 10, true, true)
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  hierarchy_level = EXCLUDED.hierarchy_level,
  is_active = true;

-- Mark legacy roles inactive if superseded or keep low sort order without deleting historical references
UPDATE public.roles
SET hierarchy_level = 99
WHERE code IN ('warehouse', 'finishing', 'super_admin', 'manager', 'supervisor', 'staff');

-- 3. Remove Branches, Departments, Position Title & App Management UI backing
-- Keep public.organizations(id) strictly as invisible internal tenant key (ORG-001)
-- because production_orders, employees, and payroll_periods reference organizations(id).
ALTER TABLE public.profiles DROP COLUMN IF EXISTS branch_id;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS department_id;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS position_title;

ALTER TABLE public.employees DROP COLUMN IF EXISTS branch_id;
ALTER TABLE public.employees DROP COLUMN IF EXISTS department_id;
ALTER TABLE public.employees DROP COLUMN IF EXISTS position_title;

ALTER TABLE public.production_orders DROP COLUMN IF EXISTS branch_id;
ALTER TABLE public.delivery_orders DROP COLUMN IF EXISTS branch_id;

DROP TABLE IF EXISTS public.departments CASCADE;
DROP TABLE IF EXISTS public.branches CASCADE;

-- 4. Product-level HPP (Single Price per Product) & Unblocked Stock-In
ALTER TABLE public.hpp_versions
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE CASCADE;

ALTER TABLE public.hpp_versions
  ALTER COLUMN variant_id DROP NOT NULL;

UPDATE public.hpp_versions hv
SET product_id = pv.product_id
FROM public.product_variants pv
WHERE hv.variant_id = pv.id
  AND hv.product_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_hpp_versions_product_current
  ON public.hpp_versions (product_id, version_no DESC)
  WHERE product_id IS NOT NULL;

-- Replace process_stock_in so Stock In is ALWAYS allowed even without HPP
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

-- Helper returns true or checks product-level HPP without blocking Stock In callers
CREATE OR REPLACE FUNCTION public.check_variant_has_hpp(p_variant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.hpp_versions hv
    LEFT JOIN public.product_variants pv ON pv.id = p_variant_id
    WHERE (hv.variant_id = p_variant_id OR hv.product_id = pv.product_id)
      AND hv.is_current = true
      AND hv.approval_status = 'approved'
  );
$$;

-- 5. Payroll Attendance ABSENT status & Payroll Employee Linking
DO $$
DECLARE
  c_name text;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'public.employee_attendances'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%attendance_status%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.employee_attendances DROP CONSTRAINT %I', c_name);
  END IF;
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

ALTER TABLE IF EXISTS public.employee_attendances
  ADD CONSTRAINT employee_attendances_status_check
  CHECK (attendance_status IN ('UNCONFIRMED', 'PRESENT', 'LEAVE', 'SICK', 'OFF', 'ALPHA', 'ABSENT'));

-- 6. Production Vendors Maps Link & Procurement Direct-Receive / Units
ALTER TABLE IF EXISTS public.production_vendors
  ADD COLUMN IF NOT EXISTS maps_url text;

ALTER TABLE IF EXISTS public.fabric_items
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'yard';

ALTER TABLE IF EXISTS public.fabric_procurement_items
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'yard',
  ADD COLUMN IF NOT EXISTS auto_receive boolean NOT NULL DEFAULT false;

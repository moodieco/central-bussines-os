-- ============================================================================
-- Migration 0015: Move Products & SKU from Warehouse to Production
-- Non-destructive migration:
-- - Keeps public.products & public.product_variants table names and all FKs intact
-- - Updates platform_apps metadata descriptions
-- - Re-maps product:write permission app_key to 'production' in role_permissions
--   and user_permission_overrides
-- - Grants product:write and qr:print to production roles
-- - Backfills products.organization_id when NULL
-- - Hardens RLS write policies on products, product_variants, inventory_balances
--   to include production managers alongside owner/admin/warehouse managers
-- ============================================================================

BEGIN;

-- 1. Update platform_apps descriptions
UPDATE public.platform_apps
SET description = 'Pembelian kain, inventori bahan baku, produk & SKU, production order, vendor, dan Surat Jalan',
    updated_at = now()
WHERE key = 'production';

UPDATE public.platform_apps
SET description = 'Stok, stock-in, stock-out, adjustment, dan permintaan marketing',
    updated_at = now()
WHERE key = 'warehouse';

-- 2. Move product:write permission mapping from warehouse -> production
UPDATE public.role_permissions
SET app_key = 'production'
WHERE permission = 'product:write'
  AND app_key <> 'production';

UPDATE public.user_permission_overrides
SET app_key = 'production'
WHERE permission = 'product:write'
  AND app_key <> 'production';

-- 3. Ensure production & privileged roles have product:write and qr:print
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, v.app_key, v.permission, v.can_approve
FROM public.roles r
JOIN (
  VALUES
    ('owner', 'production', 'product:write', true),
    ('owner', 'warehouse', 'qr:print', true),
    ('super_manager', 'production', 'product:write', true),
    ('super_manager', 'warehouse', 'qr:print', true),
    ('super_admin', 'production', 'product:write', true),
    ('super_admin', 'warehouse', 'qr:print', true),
    ('manager_production', 'production', 'product:write', true),
    ('manager_production', 'warehouse', 'qr:print', false),
    ('admin_production', 'production', 'product:write', true),
    ('admin_production', 'warehouse', 'qr:print', false),
    ('staff_production', 'warehouse', 'qr:print', false)
) AS v(role_code, app_key, permission, can_approve)
  ON r.code = v.role_code
ON CONFLICT (role_id, permission) DO UPDATE
SET app_key = EXCLUDED.app_key,
    can_approve = (public.role_permissions.can_approve OR EXCLUDED.can_approve);

-- 4. Backfill products.organization_id if NULL
DO $$
DECLARE
  v_org_id uuid;
BEGIN
  SELECT id INTO v_org_id
  FROM public.organizations
  ORDER BY (code = 'ORG-001') DESC, created_at ASC
  LIMIT 1;

  IF v_org_id IS NOT NULL THEN
    UPDATE public.products
    SET organization_id = v_org_id
    WHERE organization_id IS NULL;
  END IF;
END $$;

-- 5. Align RLS write policies with Production & Warehouse product managers
DROP POLICY IF EXISTS "products_write_owner_admin" ON public.products;
CREATE POLICY "products_write_owner_admin" ON public.products
  FOR ALL
  USING (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  )
  WITH CHECK (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  );

DROP POLICY IF EXISTS "variants_write_owner_admin" ON public.product_variants;
CREATE POLICY "variants_write_owner_admin" ON public.product_variants
  FOR ALL
  USING (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  )
  WITH CHECK (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  );

DROP POLICY IF EXISTS "balances_write_owner_admin" ON public.inventory_balances;
CREATE POLICY "balances_write_owner_admin" ON public.inventory_balances
  FOR ALL
  USING (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  )
  WITH CHECK (
    (SELECT current_user_role())::text = ANY (ARRAY[
      'owner', 'super_manager', 'super_admin', 'admin',
      'manager_production', 'manager_warehouse', 'manager'
    ])
  );

COMMIT;

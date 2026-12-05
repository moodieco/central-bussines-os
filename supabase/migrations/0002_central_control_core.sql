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

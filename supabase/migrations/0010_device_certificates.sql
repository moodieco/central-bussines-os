-- 0010_device_certificates.sql
-- Non-destructive migration for Central Control:
-- 1. Device Management & Client Certificates (Private CA keys NEVER stored or sent to browsers)
-- 2. Individual User Permission Overrides (Role = base, admin can customize per user)

CREATE TABLE IF NOT EXISTS public.device_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  device_name text NOT NULL,
  device_os text NOT NULL,
  serial_number text UNIQUE NOT NULL,
  fingerprint_sha256 text UNIQUE NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED')),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoke_reason text,
  onboarding_token text UNIQUE,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_device_certs_org_status ON public.device_certificates (organization_id, status, expires_at);

ALTER TABLE public.device_certificates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_certs_org_admin" ON public.device_certificates;
CREATE POLICY "device_certs_org_admin" ON public.device_certificates
  FOR ALL USING (
    organization_id = public.current_user_org_id()
    AND (
      user_id = auth.uid()
      OR public.current_user_role() IN ('owner', 'super_admin', 'admin')
    )
  );

GRANT SELECT, INSERT, UPDATE ON public.device_certificates TO authenticated, service_role;

-- Individual User Permission Overrides
CREATE TABLE IF NOT EXISTS public.user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_key text NOT NULL REFERENCES public.platform_apps(key) ON DELETE CASCADE,
  permission text NOT NULL,
  effect text NOT NULL DEFAULT 'ALLOW' CHECK (effect IN ('ALLOW', 'DENY')),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, permission)
);

ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_perm_overrides_read" ON public.user_permission_overrides;
CREATE POLICY "user_perm_overrides_read" ON public.user_permission_overrides
  FOR SELECT USING (
    user_id = auth.uid() OR public.current_user_role() IN ('owner', 'super_admin', 'admin')
  );

DROP POLICY IF EXISTS "user_perm_overrides_write" ON public.user_permission_overrides;
CREATE POLICY "user_perm_overrides_write" ON public.user_permission_overrides
  FOR ALL USING (public.current_user_role() IN ('owner', 'super_admin'));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_permission_overrides TO authenticated, service_role;

-- 0009_payroll_standalone_and_attendance.sql
-- Non-destructive migration to promote Payroll as an independent CBOS application
-- and add non-penalizing Employee Attendance Confirmation & Snapshot support.

-- 1. Register standalone Payroll app in App Launcher
INSERT INTO public.platform_apps (key, name, description, base_path, icon, color, is_enabled, sort_order)
VALUES (
  'payroll',
  'Payroll',
  'Gaji, overtime, bonus builder, performa sesi, absensi & pembayaran karyawan',
  '/payroll',
  'Wallet',
  'sky',
  true,
  4
)
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  base_path = EXCLUDED.base_path,
  icon = EXCLUDED.icon,
  is_enabled = true,
  sort_order = 4;

UPDATE public.platform_apps SET sort_order = 5 WHERE key = 'control';

-- 2. Associate Payroll permissions with the standalone 'payroll' app key
UPDATE public.role_permissions
SET app_key = 'payroll'
WHERE permission LIKE 'finance.payroll.%';

-- Preserve access for existing users who already have Finance app access
INSERT INTO public.user_app_access (user_id, app_key, has_access)
SELECT uaa.user_id, 'payroll', uaa.has_access
FROM public.user_app_access uaa
WHERE uaa.app_key = 'finance'
ON CONFLICT (user_id, app_key) DO NOTHING;

-- 3. Employee Attendance Confirmation (Never defaults missing sessions to Alpha)
CREATE TABLE IF NOT EXISTS public.employee_attendances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  attendance_date date NOT NULL,
  attendance_status text NOT NULL DEFAULT 'UNCONFIRMED'
    CHECK (attendance_status IN ('UNCONFIRMED', 'PRESENT', 'LEAVE', 'SICK', 'OFF', 'ALPHA')),
  notes text,
  confirmed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_emp_att_org_date ON public.employee_attendances (organization_id, attendance_date DESC);

ALTER TABLE public.employee_attendances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "emp_att_org" ON public.employee_attendances;
CREATE POLICY "emp_att_org" ON public.employee_attendances
  FOR ALL USING (organization_id = public.current_user_org_id());

GRANT SELECT, INSERT, UPDATE ON public.employee_attendances TO authenticated, service_role;

-- 4. Store Attendance Snapshot inside Payroll Run Items so approved history is immutable
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS attendance_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb;

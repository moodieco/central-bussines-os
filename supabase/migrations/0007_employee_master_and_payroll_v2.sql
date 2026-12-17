-- 0007_employee_master_and_payroll_v2.sql
-- Non-destructive migration:
-- 1. Central Control Employee Master Data (single source of truth)
-- 2. Finance Payroll v2: Salary/Overtime Settings + Effective-Date History
-- 3. Dynamic Custom Bonus & Incentive Rule Builder
-- 4. Work Sessions, Host Sales Performance & Overtime Tracking
-- 5. Payroll Periods, Calculation Engine Snapshots, Approval & Double-Payment Prevention
-- 6. Strict Payroll Permissions & Organization-Isolated RLS

BEGIN;

-- ============================================================================
-- 1. PERMISSIONS FOR PAYROLL V2
-- ============================================================================
WITH r AS (SELECT id, code FROM public.roles)
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, 'finance', p.permission, p.can_approve
FROM r
JOIN (VALUES
  ('owner', 'finance.payroll.view', true),
  ('owner', 'finance.payroll.create', true),
  ('owner', 'finance.payroll.edit', true),
  ('owner', 'finance.payroll.calculate', true),
  ('owner', 'finance.payroll.approve', true),
  ('owner', 'finance.payroll.pay', true),
  ('owner', 'finance.payroll.reverse', true),
  ('owner', 'finance.payroll.salary.manage', true),
  ('owner', 'finance.payroll.bonus.manage', true),
  ('owner', 'finance.payroll.performance.view', true),
  ('owner', 'finance.payroll.export', true),
  ('finance_manager', 'finance.payroll.view', true),
  ('finance_manager', 'finance.payroll.create', true),
  ('finance_manager', 'finance.payroll.edit', true),
  ('finance_manager', 'finance.payroll.calculate', true),
  ('finance_manager', 'finance.payroll.approve', true),
  ('finance_manager', 'finance.payroll.pay', true),
  ('finance_manager', 'finance.payroll.reverse', true),
  ('finance_manager', 'finance.payroll.salary.manage', true),
  ('finance_manager', 'finance.payroll.bonus.manage', true),
  ('finance_manager', 'finance.payroll.performance.view', true),
  ('finance_manager', 'finance.payroll.export', true),
  ('accountant', 'finance.payroll.view', false),
  ('accountant', 'finance.payroll.performance.view', false)
) AS p(role_code, permission, can_approve)
  ON r.code = p.role_code
ON CONFLICT (role_id, permission) DO NOTHING;

-- ============================================================================
-- 2. CENTRAL CONTROL: EMPLOYEE MASTER DATA
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
  employee_code text NOT NULL,
  full_name text NOT NULL,
  phone text,
  email text,
  avatar_url text,
  position_title text,
  worker_type text NOT NULL DEFAULT 'staff',
  is_active boolean NOT NULL DEFAULT true,
  join_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, employee_code)
);

CREATE INDEX IF NOT EXISTS idx_employees_org_active ON public.employees (organization_id, is_active, worker_type);

-- Backfill existing profiles into Central Control employees without duplicating
INSERT INTO public.employees (
  organization_id, branch_id, department_id, profile_id,
  employee_code, full_name, phone, position_title, worker_type, is_active
)
SELECT
  COALESCE(p.organization_id, (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)),
  p.branch_id,
  p.department_id,
  p.id,
  COALESCE(NULLIF(p.employee_code, ''), 'EMP-' || upper(substr(replace(p.id::text, '-', ''), 1, 6))),
  p.full_name,
  p.phone,
  p.position_title,
  p.role::text,
  p.is_active
FROM public.profiles p
ON CONFLICT (profile_id) DO NOTHING;

-- ============================================================================
-- 3. EMPLOYEE SALARY & OVERTIME SETTINGS (Effective-Date History)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.employee_salary_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  payment_method text NOT NULL DEFAULT 'MONTHLY_FIXED' CHECK (
    payment_method IN ('MONTHLY_FIXED', 'DAILY_RATE', 'PER_SESSION', 'HOURLY', 'PER_MINUTE', 'PER_UNIT')
  ),
  base_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  overtime_eligible boolean NOT NULL DEFAULT false,
  overtime_rate_type text NOT NULL DEFAULT 'PER_MINUTE' CHECK (overtime_rate_type IN ('PER_HOUR', 'PER_MINUTE')),
  overtime_rate numeric(14,2) NOT NULL DEFAULT 0 CHECK (overtime_rate >= 0),
  overtime_min_minutes integer NOT NULL DEFAULT 0 CHECK (overtime_min_minutes >= 0),
  overtime_rounding text NOT NULL DEFAULT 'NONE' CHECK (overtime_rounding IN ('NONE', 'NEAREST_5', 'FLOOR_15', 'CEIL_15')),
  default_allowance numeric(14,2) NOT NULL DEFAULT 0 CHECK (default_allowance >= 0),
  default_deduction numeric(14,2) NOT NULL DEFAULT 0 CHECK (default_deduction >= 0),
  effective_start_date date NOT NULL DEFAULT CURRENT_DATE,
  effective_end_date date,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id)
);

CREATE TABLE IF NOT EXISTS public.employee_salary_histories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  salary_config_id uuid REFERENCES public.employee_salary_configs(id) ON DELETE SET NULL,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  change_notes text,
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. DYNAMIC BONUS & INCENTIVE RULE BUILDER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bonus_schemes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  bonus_category text NOT NULL DEFAULT 'SALES_BONUS' CHECK (
    bonus_category IN ('SALES_BONUS', 'SESSION_BONUS', 'ATTENDANCE_BONUS', 'PERFORMANCE_BONUS', 'SPECIAL_BONUS')
  ),
  calculation_period text NOT NULL DEFAULT 'WEEKLY' CHECK (
    calculation_period IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM')
  ),
  performance_indicator text NOT NULL DEFAULT 'UNITS_SOLD' CHECK (
    performance_indicator IN ('SALES_AMOUNT', 'UNITS_SOLD', 'SESSION_COUNT', 'OVERTIME_MINUTES', 'CUSTOM_METRIC')
  ),
  calculation_method text NOT NULL DEFAULT 'HIGHEST_TIER' CHECK (
    calculation_method IN ('HIGHEST_TIER', 'PROGRESSIVE_TIER', 'FIXED_BONUS', 'CUSTOM_RULE')
  ),
  threshold_operator text NOT NULL DEFAULT 'GTE' CHECK (
    threshold_operator IN ('GTE', 'GT', 'RANGE')
  ),
  custom_columns jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bonus_scheme_tiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scheme_id uuid NOT NULL REFERENCES public.bonus_schemes(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  threshold_min numeric(14,2) NOT NULL DEFAULT 0,
  threshold_max numeric(14,2),
  bonus_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (bonus_amount >= 0),
  extra_values jsonb NOT NULL DEFAULT '{}'::jsonb,
  label text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.employee_bonus_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  scheme_id uuid NOT NULL REFERENCES public.bonus_schemes(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, scheme_id)
);

-- ============================================================================
-- 5. WORK SESSIONS & WEEKLY PERFORMANCE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.work_session_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  default_start_time time,
  default_end_time time,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, code)
);

-- Seed default 3 sessions (S1, S2, S3) for default org
WITH org AS (SELECT id FROM public.organizations WHERE code = 'ORG-001' LIMIT 1)
INSERT INTO public.work_session_configs (organization_id, code, name, sort_order)
SELECT org.id, s.code, s.name, s.ord
FROM org, (VALUES
  ('S1', 'Sesi 1', 1),
  ('S2', 'Sesi 2', 2),
  ('S3', 'Sesi 3', 3)
) AS s(code, name, ord)
ON CONFLICT (organization_id, code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.work_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  session_date date NOT NULL,
  session_config_id uuid REFERENCES public.work_session_configs(id) ON DELETE SET NULL,
  session_code text NOT NULL,
  session_label text NOT NULL,
  start_time time,
  end_time time,
  sales_amount numeric(14,2) NOT NULL DEFAULT 0,
  units_sold numeric(14,2) NOT NULL DEFAULT 0,
  overtime_minutes integer NOT NULL DEFAULT 0,
  overtime_correction_reason text,
  overtime_authorized_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes text,
  verification_status text NOT NULL DEFAULT 'VERIFIED' CHECK (
    verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')
  ),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, employee_id, session_date, session_code)
);

CREATE INDEX IF NOT EXISTS idx_work_sessions_date ON public.work_sessions (organization_id, session_date DESC, employee_id);

-- ============================================================================
-- 6. PAYROLL PERIODS, CALCULATION SNAPSHOTS & PAYMENTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payroll_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_code text UNIQUE NOT NULL,
  period_label text NOT NULL,
  period_type text NOT NULL DEFAULT 'WEEKLY' CHECK (
    period_type IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM')
  ),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'CALCULATED', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'REVERSED')
  ),
  total_gross numeric(14,2) NOT NULL DEFAULT 0,
  total_deductions numeric(14,2) NOT NULL DEFAULT 0,
  total_net numeric(14,2) NOT NULL DEFAULT 0,
  total_paid numeric(14,2) NOT NULL DEFAULT 0,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  reversed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reverse_reason text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_id uuid NOT NULL REFERENCES public.payroll_periods(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  salary_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  overtime_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  bonus_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  performance_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  base_pay numeric(14,2) NOT NULL DEFAULT 0,
  session_pay numeric(14,2) NOT NULL DEFAULT 0,
  overtime_pay numeric(14,2) NOT NULL DEFAULT 0,
  bonus_pay numeric(14,2) NOT NULL DEFAULT 0,
  allowance_pay numeric(14,2) NOT NULL DEFAULT 0,
  adjustment_pay numeric(14,2) NOT NULL DEFAULT 0,
  gross_pay numeric(14,2) NOT NULL DEFAULT 0,
  deduction_amount numeric(14,2) NOT NULL DEFAULT 0,
  net_pay numeric(14,2) NOT NULL DEFAULT 0,
  paid_amount numeric(14,2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID')),
  calculation_warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_id, employee_id)
);

CREATE TABLE IF NOT EXISTS public.payroll_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  period_id uuid NOT NULL REFERENCES public.payroll_periods(id) ON DELETE RESTRICT,
  run_item_id uuid NOT NULL REFERENCES public.payroll_run_items(id) ON DELETE RESTRICT,
  payment_reference text UNIQUE NOT NULL,
  idempotency_key text UNIQUE,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  account_id uuid NOT NULL REFERENCES public.finance_accounts(id) ON DELETE RESTRICT,
  payment_method text NOT NULL DEFAULT 'TRANSFER',
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  finance_transaction_id uuid REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
  notes text,
  paid_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 7. STRICT RLS FOR EMPLOYEES & COMPENSATION DATA
-- ============================================================================
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_salary_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_salary_histories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bonus_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bonus_scheme_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_bonus_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_session_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_run_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "employees_org_read" ON public.employees
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (
      public.user_has_permission('users:manage')
      OR public.user_has_permission('finance.payroll.view')
      OR profile_id = auth.uid()
    )
  );

CREATE POLICY "salary_configs_strict_read" ON public.employee_salary_configs
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.salary.manage')
  );

CREATE POLICY "salary_histories_strict_read" ON public.employee_salary_histories
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.salary.manage')
  );

CREATE POLICY "bonus_schemes_org_read" ON public.bonus_schemes
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.view')
  );

CREATE POLICY "work_sessions_org_read" ON public.work_sessions
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND (
      public.user_has_permission('finance.payroll.performance.view')
      OR public.user_has_permission('finance.payroll.view')
    )
  );

CREATE POLICY "payroll_periods_org_read" ON public.payroll_periods
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.view')
  );

CREATE POLICY "payroll_items_strict_read" ON public.payroll_run_items
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.view')
  );

CREATE POLICY "payroll_payments_strict_read" ON public.payroll_payments
  FOR SELECT USING (
    organization_id = public.current_user_org_id()
    AND public.user_has_permission('finance.payroll.view')
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.employees,
  public.employee_salary_configs,
  public.employee_salary_histories,
  public.bonus_schemes,
  public.bonus_scheme_tiers,
  public.employee_bonus_assignments,
  public.work_session_configs,
  public.work_sessions,
  public.payroll_periods,
  public.payroll_run_items,
  public.payroll_payments
TO authenticated, service_role;

COMMIT;

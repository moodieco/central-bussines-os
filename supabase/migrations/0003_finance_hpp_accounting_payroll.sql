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

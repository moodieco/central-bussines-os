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

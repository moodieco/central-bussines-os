-- ============================================================================
-- Migration 0012: Evaluation 16/12/26 Enhancements
-- - Finance Transactions: capital_injection, prive, reconciliation types + is_censored
-- - Safe non-negative account balance constraint / RPC guard
-- - Seed default role_permissions for built-in system roles if empty
-- ============================================================================

-- 1. Expand finance_transactions type constraint & add is_censored flag
ALTER TABLE public.finance_transactions
  DROP CONSTRAINT IF EXISTS finance_transactions_type_check;

ALTER TABLE public.finance_transactions
  ADD CONSTRAINT finance_transactions_type_check
  CHECK (type IN (
    'income',
    'expense',
    'transfer',
    'refund',
    'supplier_payment',
    'customer_receipt',
    'capital_injection',
    'prive',
    'reconciliation'
  ));

ALTER TABLE public.finance_transactions
  ADD COLUMN IF NOT EXISTS is_censored BOOLEAN NOT NULL DEFAULT false;

-- 2. Prevent finance_accounts balance from going negative
UPDATE public.finance_accounts SET current_balance = 0 WHERE current_balance < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'finance_accounts_non_negative_balance'
  ) THEN
    ALTER TABLE public.finance_accounts
      ADD CONSTRAINT finance_accounts_non_negative_balance CHECK (current_balance >= 0);
  END IF;
END $$;

-- 3. Seed core permissions into role_permissions when an active system role has none
-- so User Manager & Context never collapse to 0 permissions before customization.
INSERT INTO public.role_permissions (role_id, app_key, permission, can_approve)
SELECT r.id, v.app_key, v.permission, v.can_approve
FROM public.roles r
CROSS JOIN (
  VALUES
    ('finance', 'finance', 'finance:read', false),
    ('finance', 'finance', 'finance:write', false),
    ('finance', 'finance', 'finance:approve', false),
    ('finance', 'finance', 'hpp:manage', false),
    ('finance', 'finance', 'accounting:post', false),
    ('finance', 'payroll', 'finance.payroll.view', false),
    ('finance', 'payroll', 'finance.payroll.create', false),
    ('finance', 'payroll', 'finance.payroll.edit', false),
    ('finance', 'payroll', 'finance.payroll.calculate', false),
    ('finance', 'payroll', 'finance.payroll.approve', false),
    ('finance', 'payroll', 'finance.payroll.pay', false),
    ('finance', 'payroll', 'finance.payroll.salary.manage', false),
    ('finance', 'payroll', 'finance.payroll.bonus.manage', false),
    ('finance', 'payroll', 'finance.payroll.performance.view', false),
    ('finance', 'payroll', 'finance.payroll.export', false),
    ('finance', 'production', 'production.cost.view', false),
    ('finance', 'warehouse', 'reports:read', false),
    ('manager_production', 'production', 'production.view', false),
    ('manager_production', 'production', 'production.order.create', false),
    ('manager_production', 'production', 'production.order.edit', false),
    ('manager_production', 'production', 'production.order.approve', true),
    ('manager_production', 'production', 'production.procurement.view', false),
    ('manager_production', 'production', 'production.procurement.create', false),
    ('manager_production', 'production', 'production.vendor.manage', false),
    ('manager_production', 'production', 'production.dispatch.create', false),
    ('manager_production', 'production', 'production.dispatch.approve', true),
    ('manager_production', 'production', 'production.tracking.view', false),
    ('manager_production', 'production', 'production.receiving.create', false),
    ('manager_production', 'production', 'production.receiving.approve', true),
    ('manager_production', 'production', 'production.delivery_order.create', false),
    ('manager_production', 'production', 'production.delivery_order.print', false),
    ('manager_production', 'production', 'production.cost.view', false),
    ('manager_production', 'production', 'production.reports.view', false),
    ('staff_production', 'production', 'production.view', false),
    ('staff_production', 'production', 'production.procurement.view', false),
    ('staff_production', 'production', 'production.dispatch.create', false),
    ('staff_production', 'production', 'production.tracking.view', false),
    ('staff_production', 'production', 'production.receiving.create', false),
    ('staff_production', 'production', 'production.delivery_order.create', false),
    ('staff_production', 'production', 'production.delivery_order.print', false),
    ('manager_warehouse', 'warehouse', 'inventory:read', false),
    ('manager_warehouse', 'warehouse', 'product:write', false),
    ('manager_warehouse', 'warehouse', 'stock_in:create', false),
    ('manager_warehouse', 'warehouse', 'outbound:scan', false),
    ('manager_warehouse', 'warehouse', 'qr:print', false),
    ('manager_warehouse', 'warehouse', 'transactions:read', false),
    ('manager_warehouse', 'warehouse', 'requests:create', false),
    ('manager_warehouse', 'warehouse', 'reports:read', false),
    ('manager_warehouse', 'production', 'production.view', false),
    ('manager_warehouse', 'production', 'production.tracking.view', false),
    ('manager_warehouse', 'production', 'production.receiving.create', false),
    ('manager_warehouse', 'production', 'production.receiving.approve', false),
    ('manager_warehouse', 'production', 'production.delivery_order.print', false),
    ('staff_warehouse', 'warehouse', 'inventory:read', false),
    ('staff_warehouse', 'warehouse', 'stock_in:create', false),
    ('staff_warehouse', 'warehouse', 'outbound:scan', false),
    ('staff_warehouse', 'warehouse', 'qr:print', false),
    ('staff_warehouse', 'warehouse', 'transactions:read', false)
) AS v(role_code, app_key, permission, can_approve)
WHERE r.code = v.role_code
  AND NOT EXISTS (
    SELECT 1 FROM public.role_permissions rp WHERE rp.role_id = r.id
  )
ON CONFLICT DO NOTHING;

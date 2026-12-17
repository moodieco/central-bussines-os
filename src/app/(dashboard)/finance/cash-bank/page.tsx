import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { CashBankManager } from "@/components/finance/CashBankManager";

export const dynamic = "force-dynamic";

export default async function CashBankPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const hasPayrollAccess =
    ctx.accessibleApps.some((a) => a.key === "payroll") ||
    ctx.permissions.includes("finance.payroll.view");
  const canViewSensitive =
    ctx.profile.role === "owner" ||
    ctx.permissions.includes("finance.sensitive.view") ||
    ctx.permissions.includes("finance.prive.manage");

  const admin = createAdminClient();

  const [accRes, reconRes, txRes] = await Promise.all([
    admin.from("finance_accounts").select("*").order("code"),
    admin
      .from("bank_reconciliations")
      .select("*, finance_accounts ( name, code )")
      .order("created_at", { ascending: false })
      .limit(30),
    admin
      .from("finance_transactions")
      .select(
        "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, approval_status, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)"
      )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const accountTransactions = (txRes.error ? [] : txRes.data ?? []).map((t) => {
    const isPayroll =
      t.category?.toLowerCase() === "payroll" ||
      t.transaction_code?.startsWith("PAY") ||
      t.attachment_name?.startsWith("payroll_period:");
    const isPriveOrSensitive =
      t.type === "prive" ||
      t.category?.toLowerCase() === "prive" ||
      Boolean(t.attachment_name?.startsWith("CENSORED:"));

    const masked = (isPayroll && !hasPayrollAccess) || (isPriveOrSensitive && !canViewSensitive);
    return {
      ...t,
      amount: masked ? 0 : Number(t.amount),
      is_censored: masked,
      counterparty_name: masked ? "Tersensor" : t.counterparty_name,
      description: masked ? "Detail transaksi tersensor" : t.description,
      account: Array.isArray(t.account) ? t.account[0] ?? null : t.account,
      dest: Array.isArray(t.dest) ? t.dest[0] ?? null : t.dest,
    };
  });

  return (
    <CashBankManager
      accounts={accRes.error ? [] : accRes.data ?? []}
      reconciliations={reconRes.error ? [] : reconRes.data ?? []}
      transactions={accountTransactions}
      canWrite={ctx.permissions.includes("finance:write")}
      migrationReady={!accRes.error}
    />
  );
}

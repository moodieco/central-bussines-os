import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { FinanceTransactionsManager } from "@/components/finance/FinanceTransactionsManager";

export default async function FinanceTransactionsPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [txRes, accRes] = await Promise.all([
    admin
      .from("finance_transactions")
      .select(
        "*, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)"
      )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    admin.from("finance_accounts").select("id, code, name").eq("is_active", true).order("code"),
  ]);

  return (
    <FinanceTransactionsManager
      transactions={txRes.error ? [] : txRes.data ?? []}
      accounts={accRes.error ? [] : accRes.data ?? []}
      canWrite={ctx.permissions.includes("finance:write")}
      canApprove={ctx.permissions.includes("finance:approve")}
      migrationReady={!txRes.error}
    />
  );
}

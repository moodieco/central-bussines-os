import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PaginationBar } from "@/components/kit/pagination-bar";
import { FinanceTransactionsManager } from "@/components/finance/FinanceTransactionsManager";

export default async function FinanceTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const ctx = await requireAppAccess("finance", "finance:read");
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();

  const [txRes, accRes] = await Promise.all([
    admin
      .from("finance_transactions")
      .select(
        "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
        { count: "exact" }
      )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to),
    admin.from("finance_accounts").select("id, code, name").eq("is_active", true).order("code"),
  ]);

  const rows = (txRes.error ? [] : txRes.data ?? []).map((t) => ({
    ...t,
    account: Array.isArray(t.account) ? t.account[0] ?? null : t.account,
    dest: Array.isArray(t.dest) ? t.dest[0] ?? null : t.dest,
  }));

  return (
    <div className="space-y-4">
      <FinanceTransactionsManager
        transactions={rows}
        accounts={accRes.error ? [] : accRes.data ?? []}
        canWrite={ctx.permissions.includes("finance:write")}
        canApprove={ctx.permissions.includes("finance:approve")}
        migrationReady={!txRes.error}
      />
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={txRes.count ?? (txRes.data?.length ?? 0)}
          basePath="/finance/transactions"
        />
      </div>
    </div>
  );
}

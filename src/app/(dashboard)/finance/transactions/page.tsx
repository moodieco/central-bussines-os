import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PaginationBar } from "@/components/kit/pagination-bar";
import { FinanceTransactionsManager } from "@/components/finance/FinanceTransactionsManager";

export const dynamic = "force-dynamic";

export default async function FinanceTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    type?: string;
    accountId?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
  }>;
}) {
  const ctx = await requireAppAccess("finance", "finance:read");
  const hasPayrollAccess =
    ctx.accessibleApps.some((a) => a.key === "payroll") ||
    ctx.permissions.includes("finance.payroll.view");
  const canManagePrive =
    ctx.profile.role === "owner" || ctx.permissions.includes("finance.prive.manage");
  const canViewSensitive =
    ctx.profile.role === "owner" ||
    ctx.permissions.includes("finance.sensitive.view") ||
    ctx.permissions.includes("finance.prive.manage");

  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filterType = sp.type ?? "ALL";
  const filterAccountId = sp.accountId ?? "ALL";
  const filterStatus = sp.status ?? "ALL";
  const filterDateFrom = sp.dateFrom ?? "";
  const filterDateTo = sp.dateTo ?? "";
  const filterSearch = (sp.search ?? "").trim();

  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();

  function applyFilters<T extends {
    eq: (col: string, val: string) => T;
    or: (expr: string) => T;
    gte: (col: string, val: string) => T;
    lte: (col: string, val: string) => T;
  }>(q: T): T {
    let next = q;
    if (filterType && filterType !== "ALL") next = next.eq("type", filterType);
    if (filterAccountId && filterAccountId !== "ALL") {
      next = next.or(`account_id.eq.${filterAccountId},destination_account_id.eq.${filterAccountId}`);
    }
    if (filterStatus && filterStatus !== "ALL") next = next.eq("approval_status", filterStatus);
    if (filterDateFrom) next = next.gte("transaction_date", filterDateFrom);
    if (filterDateTo) next = next.lte("transaction_date", filterDateTo);
    if (filterSearch) {
      next = next.or(
        `transaction_code.ilike.%${filterSearch}%,category.ilike.%${filterSearch}%,counterparty_name.ilike.%${filterSearch}%,description.ilike.%${filterSearch}%`
      );
    }
    return next;
  }

  let txQuery = admin
    .from("finance_transactions")
    .select(
      "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, is_censored, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
      { count: "exact" }
    )
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  txQuery = applyFilters(txQuery);

  const [txResInitial, accRes] = await Promise.all([
    txQuery,
    admin
      .from("finance_accounts")
      .select("id, code, name, current_balance")
      .eq("is_active", true)
      .order("code"),
  ]);

  let txData = txResInitial.data;
  let txError = txResInitial.error;
  let txCount = txResInitial.count;

  if (txError && txError.message.includes("is_censored")) {
    let fbQuery = admin
      .from("finance_transactions")
      .select(
        "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
        { count: "exact" }
      )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to);
    fbQuery = applyFilters(fbQuery);
    const fb = await fbQuery;
    txData = (fb.data ?? []).map((r) => ({ ...r, is_censored: false }));
    txError = fb.error;
    txCount = fb.count;
  }

  const rows = (txError ? [] : txData ?? []).map((t) => {
    const isPayroll =
      t.category?.toLowerCase() === "payroll" ||
      t.transaction_code?.startsWith("PAY") ||
      t.attachment_name?.startsWith("payroll_period:");
    const isPriveOrSensitive =
      t.type === "prive" ||
      t.category?.toLowerCase() === "prive" ||
      Boolean((t as { is_censored?: boolean }).is_censored) ||
      Boolean(t.attachment_name?.startsWith("CENSORED:"));

    const maskedByPayroll = isPayroll && !hasPayrollAccess;
    const maskedBySensitive = isPriveOrSensitive && !canViewSensitive;
    const masked = maskedByPayroll || maskedBySensitive;

    return {
      ...t,
      amount: masked ? 0 : Number(t.amount),
      is_censored: masked,
      counterparty_name: masked ? "Tersensor" : t.counterparty_name,
      description: masked
        ? maskedByPayroll
          ? "Detail penggajian tersensor (butuh akses Payroll)"
          : "Detail & nominal transaksi Prive/sensitif tersensor"
        : t.description,
      account: Array.isArray(t.account) ? t.account[0] ?? null : t.account,
      dest: Array.isArray(t.dest) ? t.dest[0] ?? null : t.dest,
    };
  });

  return (
    <div className="space-y-4">
      <FinanceTransactionsManager
        transactions={rows}
        accounts={accRes.error ? [] : accRes.data ?? []}
        canWrite={ctx.permissions.includes("finance:write")}
        canApprove={ctx.permissions.includes("finance:approve")}
        hasPayrollAccess={hasPayrollAccess}
        canManagePrive={canManagePrive}
        canViewSensitive={canViewSensitive}
        migrationReady={!txError}
        initialFilters={{
          type: filterType,
          accountId: filterAccountId,
          status: filterStatus,
          dateFrom: filterDateFrom,
          dateTo: filterDateTo,
          search: filterSearch,
        }}
      />
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={txCount ?? (txData?.length ?? 0)}
          basePath="/finance/transactions"
        />
      </div>
    </div>
  );
}

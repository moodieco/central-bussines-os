import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { AccountingManager } from "@/components/finance/AccountingManager";

export default async function AccountingPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [coaRes, journalsRes, periodsRes] = await Promise.all([
    admin.from("chart_of_accounts").select("*").order("code"),
    admin
      .from("journal_entries")
      .select(
        "*, journal_lines ( id, account_id, description, debit, credit, chart_of_accounts ( code, name, account_type ) )"
      )
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("accounting_periods")
      .select("*")
      .order("period_code", { ascending: false }),
  ]);

  return (
    <AccountingManager
      accounts={coaRes.error ? [] : coaRes.data ?? []}
      journals={journalsRes.error ? [] : journalsRes.data ?? []}
      periods={periodsRes.error ? [] : periodsRes.data ?? []}
      canPost={ctx.permissions.includes("accounting:post")}
      migrationReady={!coaRes.error}
    />
  );
}

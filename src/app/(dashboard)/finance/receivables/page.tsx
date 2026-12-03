import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ReceivablesPayablesManager } from "@/components/finance/ReceivablesPayablesManager";

export default async function ReceivablesPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [arRes, accRes] = await Promise.all([
    admin
      .from("accounts_receivable")
      .select("*, ar_payments(*)")
      .order("due_date", { ascending: true }),
    admin.from("finance_accounts").select("id, name").eq("is_active", true),
  ]);

  const items = (arRes.data ?? []).map((r) => ({
    id: r.id,
    code: r.invoice_code,
    party_name: r.customer_name,
    issue_date: r.issue_date,
    due_date: r.due_date,
    total_amount: r.total_amount,
    paid_amount: r.paid_amount,
    status: r.status,
    notes: r.notes,
    payments: r.ar_payments ?? [],
  }));

  return (
    <ReceivablesPayablesManager
      mode="ar"
      items={items}
      accounts={accRes.error ? [] : accRes.data ?? []}
      canWrite={ctx.permissions.includes("finance:write")}
      migrationReady={!arRes.error}
    />
  );
}

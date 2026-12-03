import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ReceivablesPayablesManager } from "@/components/finance/ReceivablesPayablesManager";

export default async function PayablesPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [apRes, accRes] = await Promise.all([
    admin
      .from("accounts_payable")
      .select("*, ap_payments(*)")
      .order("due_date", { ascending: true }),
    admin.from("finance_accounts").select("id, name").eq("is_active", true),
  ]);

  const items = (apRes.data ?? []).map((p) => ({
    id: p.id,
    code: p.bill_code,
    party_name: p.supplier_name,
    issue_date: p.issue_date,
    due_date: p.due_date,
    total_amount: p.total_amount,
    paid_amount: p.paid_amount,
    status: p.status,
    notes: p.notes,
    payments: p.ap_payments ?? [],
  }));

  return (
    <ReceivablesPayablesManager
      mode="ap"
      items={items}
      accounts={accRes.error ? [] : accRes.data ?? []}
      canWrite={ctx.permissions.includes("finance:write")}
      migrationReady={!apRes.error}
    />
  );
}

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { CashBankManager } from "@/components/finance/CashBankManager";

export default async function CashBankPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [accRes, reconRes] = await Promise.all([
    admin.from("finance_accounts").select("*").order("code"),
    admin
      .from("bank_reconciliations")
      .select("*, finance_accounts ( name, code )")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  return (
    <CashBankManager
      accounts={accRes.error ? [] : accRes.data ?? []}
      reconciliations={reconRes.error ? [] : reconRes.data ?? []}
      canWrite={ctx.permissions.includes("finance:write")}
      migrationReady={!accRes.error}
    />
  );
}

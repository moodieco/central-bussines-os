import { requireAppAccess } from "@/lib/core/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { ProcurementManager } from "@/components/production/ProcurementManager";

export const dynamic = "force-dynamic";

export default async function ProductionProcurementPage() {
  const ctx = await requireAppAccess("production", "production.procurement.view");
  const canCreate = ctx.permissions.includes("production.procurement.create");

  const admin = createAdminClient();
  const [purchasesRes, fabricsRes, accountsRes] = await Promise.all([
    admin
      .from("fabric_purchases")
      .select(
        `*,
        fabric_purchase_items ( id, fabric_id, unit, ordered_qty, received_qty, unit_price, line_total, fabrics ( name, fabric_code, color ) )`
      )
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50),
    admin
      .from("fabrics")
      .select("id, fabric_code, name, fabric_type, color, unit")
      .eq("is_active", true)
      .order("name"),
    admin
      .from("finance_accounts")
      .select("id, code, name, account_type")
      .eq("is_active", true)
      .order("name"),
  ]);

  return (
    <ProcurementManager
      initialPurchases={purchasesRes.data ?? []}
      fabrics={fabricsRes.data ?? []}
      financeAccounts={accountsRes.data ?? []}
      canCreate={canCreate}
      migrationReady={!purchasesRes.error}
    />
  );
}

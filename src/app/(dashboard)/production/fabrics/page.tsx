import { requireAppAccess } from "@/lib/core/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { FabricsManager } from "@/components/production/FabricsManager";

export const dynamic = "force-dynamic";

export default async function ProductionFabricsPage() {
  const ctx = await requireAppAccess("production", "production.procurement.view");
  const canCreate = ctx.permissions.includes("production.procurement.create");

  const admin = createAdminClient();
  const [fabricsRes, movementsRes] = await Promise.all([
    admin
      .from("fabrics")
      .select(
        "*, fabric_balances ( available_qty, reserved_qty, in_vendor_qty, consumed_qty, waste_qty )"
      )
      .order("name", { ascending: true }),
    admin
      .from("fabric_movements")
      .select("*, fabrics ( name, fabric_code, color, unit ), profiles ( full_name )")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return (
    <FabricsManager
      initialFabrics={fabricsRes.data ?? []}
      initialMovements={movementsRes.data ?? []}
      canCreate={canCreate}
      migrationReady={!fabricsRes.error}
    />
  );
}

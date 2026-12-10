import { requireAppAccess } from "@/lib/core/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { VendorsManager, type VendorRow } from "@/components/production/VendorsManager";

export const dynamic = "force-dynamic";

export default async function ProductionVendorsPage() {
  const ctx = await requireAppAccess("production", "production.view");
  const canManage = ctx.permissions.includes("production.vendor.manage");

  const admin = createAdminClient();
  const [vendorsRes, ordersRes] = await Promise.all([
    admin
      .from("production_vendors")
      .select("*")
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    admin
      .from("production_orders")
      .select(
        "id, vendor_id, status, production_order_items ( target_qty, in_progress_qty, completed_qty, received_good_qty )"
      ),
  ]);

  const migrationReady = !vendorsRes.error;
  const orders = ordersRes.data ?? [];

  const initialVendors: VendorRow[] = (vendorsRes.data ?? []).map((v) => {
    const vOrders = orders.filter((o) => o.vendor_id === v.id && o.status !== "CANCELLED");
    let totalTarget = 0;
    let inProgress = 0;
    let completed = 0;
    let received = 0;
    for (const o of vOrders) {
      const items = Array.isArray(o.production_order_items) ? o.production_order_items : [];
      for (const it of items) {
        totalTarget += Number(it.target_qty ?? 0);
        inProgress += Number(it.in_progress_qty ?? 0);
        completed += Number(it.completed_qty ?? 0);
        received += Number(it.received_good_qty ?? 0);
      }
    }
    return {
      ...v,
      default_rate_per_pcs: Number(v.default_rate_per_pcs ?? 0),
      stats: {
        total_orders: vOrders.length,
        total_target_qty: totalTarget,
        in_progress_qty: inProgress,
        completed_qty: completed,
        received_qty: received,
        pending_return_qty: Math.max(0, totalTarget - received),
      },
    };
  });

  return (
    <VendorsManager
      initialVendors={initialVendors}
      canManage={canManage}
      migrationReady={migrationReady}
    />
  );
}

import Link from "next/link";
import { createAdminClient } from "@/lib/db/server";
import { requireAppAccess } from "@/lib/core/context";
import { PageHeader } from "@/components/kit/page-header";
import { DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { buttonVariants } from "@/components/ui/button";
import {
  ProductionWidgetBoard,
  type ProductionWidgetBoardData,
} from "@/components/widgets/ProductionWidgetBoard";
import type { WidgetInstance } from "@/lib/widgets/types";
import { computePoMetricsFromChildren } from "@/lib/production/sync";

export default async function ProductionDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string; vendor_id?: string }>;
}) {
  const ctx = await requireAppAccess("production", "production.view");
  const { start, end, vendor_id } = await searchParams;
  const orgId = ctx.profile.organization_id;
  const admin = createAdminClient();

  let ordersQuery = admin
    .from("production_orders")
    .select(
      "id, po_number, order_date, target_date, vendor_id, target_qty, cut_completed_qty, cmt_dispatched_qty, in_production_qty, completed_sewing_qty, good_received_qty, defect_qty, shortage_qty, status, production_order_items ( id, estimated_fabric_qty, target_qty, cut_completed_qty, cmt_dispatched_qty, completed_sewing_qty, good_received_qty, defect_qty, shortage_qty, product_name )"
    )
    .order("order_date", { ascending: false })
    .limit(500);

  if (orgId) ordersQuery = ordersQuery.eq("organization_id", orgId);
  if (start) ordersQuery = ordersQuery.gte("order_date", start);
  if (end) ordersQuery = ordersQuery.lte("order_date", end);
  if (vendor_id) ordersQuery = ordersQuery.eq("vendor_id", vendor_id);

  const [ordersRes, fabricBalRes, procRes, vendorsRes, costsRes, eventsRes, layoutRes] =
    await Promise.all([
      ordersQuery,
      orgId
        ? admin.from("fabric_balances").select("available_qty, reserved_qty, in_vendor_qty").eq("organization_id", orgId)
        : Promise.resolve({ data: [], error: null }),
      orgId
        ? admin.from("fabric_procurement_items").select("ordered_qty, fabric_procurements!inner(organization_id)").eq("fabric_procurements.organization_id", orgId)
        : Promise.resolve({ data: [], error: null }),
      orgId
        ? admin.from("production_vendors").select("id, name").eq("organization_id", orgId)
        : Promise.resolve({ data: [], error: null }),
      orgId
        ? admin.from("production_costs").select("actual_amount, posted_status").eq("organization_id", orgId)
        : Promise.resolve({ data: [], error: null }),
      orgId
        ? admin
            .from("production_order_events")
            .select("id, event_label, quantity, created_at, production_orders ( po_number )")
            .eq("organization_id", orgId)
            .order("created_at", { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [], error: null }),
      admin
        .from("dashboard_widget_layouts")
        .select("layout")
        .eq("profile_id", ctx.profile.id)
        .eq("app_key", "production")
        .maybeSingle(),
    ]);

  const orders = ordersRes.error ? [] : ordersRes.data ?? [];
  const activeOrders = orders.filter(
    (o) => !["CANCELLED", "RECEIVED_BY_WAREHOUSE"].includes(o.status)
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const delayedOrdersCount = activeOrders.filter(
    (o) => o.target_date && String(o.target_date) < todayStr
  ).length;

  const balances = fabricBalRes.data ?? [];
  const fabricAvailable = balances.reduce((s, b) => s + Number(b.available_qty || 0), 0);
  const fabricAtVendor = balances.reduce((s, b) => s + Number(b.in_vendor_qty || 0), 0);
  const totalFabricPurchased = (procRes.data ?? []).reduce(
    (s, p) => s + Number(p.ordered_qty || 0),
    0
  );

  const nonCancelled = orders
    .filter((o) => o.status !== "CANCELLED")
    .map((o) => {
      const m = computePoMetricsFromChildren(
        (o.production_order_items ?? []) as Array<Record<string, number>>,
        [],
        o
      );
      return {
        ...o,
        target_qty: m.denom,
        in_production_qty: m.inProductionTotal,
        completed_sewing_qty: m.completedSewingTotal,
        good_received_qty: m.goodTotal,
        defect_qty: m.defectTotal,
        shortage_qty: m.shortageTotal,
      };
    });
  const totalTarget = nonCancelled.reduce((s, o) => s + Number(o.target_qty || 0), 0);
  const inSewingUnits = nonCancelled.reduce((s, o) => s + Number(o.in_production_qty || 0), 0);
  const completedSewingUnits = nonCancelled.reduce(
    (s, o) => s + Number(o.completed_sewing_qty || 0),
    0
  );
  const receivedWarehouseUnits = nonCancelled.reduce(
    (s, o) => s + Number(o.good_received_qty || 0),
    0
  );
  const unreturnedUnits = nonCancelled.reduce(
    (s, o) =>
      s +
      Math.max(
        0,
        Number(o.target_qty || 0) -
          Number(o.good_received_qty || 0) -
          Number(o.defect_qty || 0) -
          Number(o.shortage_qty || 0)
      ),
    0
  );

  const totalProductionCost = (costsRes.data ?? [])
    .filter((c) => c.posted_status !== "REVERSED")
    .reduce((s, c) => s + Number(c.actual_amount || 0), 0);

  const completionRate = totalTarget > 0 ? (receivedWarehouseUnits / totalTarget) * 100 : 0;

  const trendMap = new Map<string, number>();
  for (const o of nonCancelled) {
    const key = String(o.order_date).slice(0, 7);
    trendMap.set(key, (trendMap.get(key) ?? 0) + Number(o.good_received_qty || 0));
  }
  const periodTrend = Array.from(trendMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, value]) => ({ label, value }));

  const vendorPerformance = (vendorsRes.data ?? []).map((v) => {
    const vOrders = nonCancelled.filter((o) => o.vendor_id === v.id);
    return {
      id: v.id,
      name: v.name,
      totalJobs: vOrders.length,
      inProgress: vOrders.reduce((s, o) => s + Number(o.in_production_qty || 0), 0),
      completed: vOrders.reduce((s, o) => s + Number(o.completed_sewing_qty || 0), 0),
      unreturned: vOrders.reduce(
        (s, o) =>
          s +
          Math.max(
            0,
            Number(o.target_qty || 0) -
              Number(o.good_received_qty || 0) -
              Number(o.defect_qty || 0) -
              Number(o.shortage_qty || 0)
          ),
        0
      ),
    };
  });

  const recentEvents = (eventsRes.data ?? []).map((e) => {
    const po = Array.isArray(e.production_orders) ? e.production_orders[0] : e.production_orders;
    return {
      id: e.id,
      po_number: po?.po_number ?? "-",
      event_label: e.event_label,
      quantity: Number(e.quantity || 0),
      created_at: e.created_at,
    };
  });

  const cmtProdMap = new Map<
    string,
    { label: string; orderIds: Set<string>; orderedQty: number; receivedQty: number; remainingQty: number }
  >();
  for (const o of activeOrders) {
    for (const it of ((o as { production_order_items?: Array<{ product_name?: string; target_qty?: number; good_received_qty?: number }> }).production_order_items ?? [])) {
      const ordered = Number(it.target_qty ?? 0);
      const received = Number(it.good_received_qty ?? 0);
      const rem = Math.max(0, ordered - received);
      if (rem <= 0) continue;
      const name = it.product_name ?? "Produk";
      const cur = cmtProdMap.get(name) ?? {
        label: name,
        orderIds: new Set<string>(),
        orderedQty: 0,
        receivedQty: 0,
        remainingQty: 0,
      };
      cur.orderIds.add(o.id);
      cur.orderedQty += ordered;
      cur.receivedQty += received;
      cur.remainingQty += rem;
      cmtProdMap.set(name, cur);
    }
  }

  const boardData: ProductionWidgetBoardData = {
    activeOrdersCount: activeOrders.length,
    totalFabricPurchased,
    fabricAvailable,
    fabricAtVendor,
    inSewingUnits,
    completedSewingUnits,
    receivedWarehouseUnits,
    unreturnedUnits,
    delayedOrdersCount,
    totalProductionCost,
    completionRate,
    periodTrend,
    vendorPerformance,
    recentEvents,
    topCmtProducts: Array.from(cmtProdMap.values())
      .map((c) => ({
        label: c.label,
        orderCount: c.orderIds.size,
        orderedQty: c.orderedQty,
        receivedQty: c.receivedQty,
        remainingQty: c.remainingQty,
      }))
      .sort((a, b) => b.remainingQty - a.remainingQty),
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Production Dashboard"
        description="Pusat kendali pembelian kain, stok bahan baku, vendor penjahit, tracking produksi, dan penerimaan Warehouse."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/production/orders" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Production Orders
            </Link>
            <Link href="/production/orders" className={buttonVariants({ size: "sm" })}>
              Kelola PO &amp; Surat Jalan
            </Link>
          </div>
        }
      />

      <form method="GET" className="flex flex-wrap items-end gap-3 p-4 rounded-2xl bg-card border border-border/80">
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Dari Tanggal</label>
          <DateInputDDMMYY
            name="start"
            defaultValue={start ?? ""}
            className="w-40 h-9"
          />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Sampai Tanggal</label>
          <DateInputDDMMYY
            name="end"
            defaultValue={end ?? ""}
            className="w-40 h-9"
          />
        </div>
        <div>
          <label className="block text-xs text-muted-foreground mb-1">Vendor</label>
          <select
            name="vendor_id"
            defaultValue={vendor_id ?? ""}
            className="h-9 rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="">Semua Vendor</option>
            {(vendorsRes.data ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className={buttonVariants({ variant: "secondary", size: "sm" })}
        >
          Filter
        </button>
      </form>

      <ProductionWidgetBoard
        data={boardData}
        initialLayout={(layoutRes.data?.layout as WidgetInstance[] | null) ?? null}
      />
    </div>
  );
}

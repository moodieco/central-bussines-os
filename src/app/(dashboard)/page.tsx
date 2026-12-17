import Link from "next/link";
import { QrCode } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import {
  WarehouseWidgetBoard,
  type WarehouseWidgetData,
} from "@/components/widgets/WarehouseWidgetBoard";
import type { WidgetInstance } from "@/lib/widgets/types";

interface DashboardSummary {
  total_inventory: number;
  active_sku_count: number;
  stock_in_today: number;
  stock_out_today: number;
  my_scans_today: number;
  low_stock_items: {
    sku: string;
    product_name: string;
    variant_label: string;
    qty: number;
    threshold: number;
  }[];
  recent_movements: {
    sku: string;
    user_name: string;
    quantity_delta: number;
    created_at: string;
  }[];
}

async function fetchWarehouseFallback(
  supabase: Awaited<ReturnType<typeof createClient>>,
  profileId: string,
  todayIso: string
): Promise<{ stockOutToday: number; myScansToday: number }> {
  const { data: todayMovements } = await supabase
    .from("stock_movements")
    .select("type, quantity_delta, user_id")
    .eq("type", "OUT")
    .gte("created_at", todayIso);

  let stockOutToday = 0;
  let myScansToday = 0;

  for (const m of todayMovements ?? []) {
    stockOutToday += Math.abs(m.quantity_delta);
    if (m.user_id === profileId) {
      myScansToday += Math.abs(m.quantity_delta);
    }
  }

  return { stockOutToday, myScansToday };
}

export default async function OverviewPage() {
  const ctx = await requireAppAccess("warehouse");
  const profile = ctx.profile;
  const supabase = await createClient();
  const admin = createAdminClient();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const thirtyIso = thirtyDaysAgo.toISOString();

  if (profile.role === "warehouse") {
    const { data: rpcResult, error: rpcError } = await supabase.rpc(
      "get_dashboard_summary",
      {
        p_user_id: profile.id,
        p_role: profile.role,
        p_today_start: todayIso,
      }
    );

    let stockOutToday = 0;
    let myScansToday = 0;
    if (!rpcError && rpcResult) {
      const s = rpcResult as DashboardSummary;
      stockOutToday = s.stock_out_today;
      myScansToday = s.my_scans_today;
    } else {
      const wh = await fetchWarehouseFallback(supabase, profile.id, todayIso);
      stockOutToday = wh.stockOutToday;
      myScansToday = wh.myScansToday;
    }

    return (
      <div className="space-y-6 max-w-xl mx-auto">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Operasional Gudang
          </h1>
          <p className="text-sm text-muted-foreground">
            Halo, {profile.full_name}. Siap melakukan scanning barang keluar.
          </p>
        </div>

        <Link
          href="/stock-out"
          className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-900 text-white p-8 shadow-sm hover:bg-slate-800 transition-colors text-center"
        >
          <div className="h-14 w-14 rounded-2xl bg-white/10 flex items-center justify-center">
            <QrCode className="h-8 w-8" />
          </div>
          <div>
            <p className="text-lg font-semibold">
              Start Scanning (Quick Outbound)
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Buka kamera HP untuk scan QR produk keluar
            </p>
          </div>
        </Link>

        <div className="grid grid-cols-2 gap-4">
          <div className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs text-muted-foreground">Scan Anda Hari Ini</p>
            <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">
              {myScansToday} pcs
            </p>
          </div>
          <div className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs text-muted-foreground">Total Out Hari Ini</p>
            <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">
              {stockOutToday} pcs
            </p>
          </div>
        </div>
      </div>
    );
  }

  const [
    rpcRes,
    variantsRes,
    productsRes,
    mov30Res,
    batchesRes,
    adjRes,
    finishingRes,
    layoutRes,
    cmtRes,
  ] = await Promise.all([
    supabase.rpc("get_dashboard_summary", {
      p_user_id: profile.id,
      p_role: profile.role,
      p_today_start: todayIso,
    }),
    admin
      .from("product_variants")
      .select(
        "id, sku, color, size, min_stock_threshold, products!inner ( name, category, is_active ), inventory_balances ( available_qty )"
      )
      .eq("is_active", true)
      .eq("products.is_active", true),
    admin
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
    admin
      .from("stock_movements")
      .select("variant_id, type, movement_category, quantity_delta, created_at, product_variants ( sku, products ( name ) )")
      .gte("created_at", thirtyIso),
    admin.from("inventory_batches").select("remaining_qty, unit_cost").gt("remaining_qty", 0),
    admin
      .from("stock_adjustments")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    admin
      .from("finishing_batches")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending", "in_progress"]),
    admin
      .from("dashboard_widget_layouts")
      .select("layout")
      .eq("profile_id", profile.id)
      .eq("app_key", "warehouse")
      .maybeSingle(),
    admin
      .from("production_orders")
      .select("id, in_production_qty, status, production_order_items ( product_name, target_qty, good_received_qty )")
      .in("status", ["SENT_TO_VENDOR", "CMT_PENDING_VERIFY", "IN_PRODUCTION", "PARTIALLY_COMPLETED", "PARTIALLY_RECEIVED"])
      .limit(100),
  ]);

  const summary = !rpcRes.error && rpcRes.data ? (rpcRes.data as DashboardSummary) : null;

  let totalInventory = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  let overstockCount = 0;
  const categoryMap = new Map<string, number>();
  const lowStockFallback: DashboardSummary["low_stock_items"] = [];
  const slowCandidates: Array<{ sku: string; name: string; qty: number }> = [];

  for (const row of variantsRes.data ?? []) {
    const bal = Array.isArray(row.inventory_balances)
      ? row.inventory_balances[0]
      : row.inventory_balances;
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    const qty = Number(bal?.available_qty ?? 0);
    totalInventory += qty;
    const cat = prod?.category?.trim() || "Tanpa Kategori";
    categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + qty);

    if (qty <= 0) outOfStockCount++;
    if (qty <= row.min_stock_threshold) {
      lowStockCount++;
      lowStockFallback.push({
        sku: row.sku,
        product_name: prod?.name ?? "Produk",
        variant_label: `${row.color} / ${row.size}`,
        qty,
        threshold: row.min_stock_threshold,
      });
    }
    const overstockThreshold = Math.max(50, row.min_stock_threshold * 5);
    if (qty > overstockThreshold) {
      overstockCount++;
    }
    if (qty > 0) {
      slowCandidates.push({ sku: row.sku, name: prod?.name ?? "Produk", qty });
    }
  }

  let stockIn30d = 0;
  let stockOut30d = 0;
  const outBySku = new Map<string, { sku: string; name: string; outQty: number }>();
  const dailyMap = new Map<string, { date: string; inQty: number; outQty: number }>();
  const outboundCatMap = new Map<string, number>();

  for (const m of mov30Res.data ?? []) {
    const dayKey = String(m.created_at).slice(0, 10);
    const dayEntry = dailyMap.get(dayKey) ?? { date: dayKey, inQty: 0, outQty: 0 };

    if (m.type === "IN") {
      const q = Number(m.quantity_delta || 0);
      stockIn30d += q;
      dayEntry.inQty += q;
    }
    if (m.type === "OUT") {
      const q = Math.abs(Number(m.quantity_delta || 0));
      stockOut30d += q;
      dayEntry.outQty += q;
      const movCat = m.movement_category || "OPERATIONAL";
      outboundCatMap.set(movCat, (outboundCatMap.get(movCat) ?? 0) + q);

      const pv = Array.isArray(m.product_variants)
        ? m.product_variants[0]
        : m.product_variants;
      const prod = pv
        ? Array.isArray(pv.products)
          ? pv.products[0]
          : pv.products
        : null;
      const sku = pv?.sku ?? "-";
      const cur = outBySku.get(sku) ?? { sku, name: prod?.name ?? "Produk", outQty: 0 };
      cur.outQty += q;
      outBySku.set(sku, cur);
    }
    dailyMap.set(dayKey, dayEntry);
  }

  const topMovingProducts = Array.from(outBySku.values())
    .sort((a, b) => b.outQty - a.outQty)
    .slice(0, 6);

  const slowMovingProducts = slowCandidates
    .filter((c) => !outBySku.has(c.sku))
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 6);

  const inventoryValue = batchesRes.error
    ? 0
    : (batchesRes.data ?? []).reduce(
        (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
        0
      );

  const cmtProductMap = new Map<
    string,
    { label: string; orderIds: Set<string>; orderedQty: number; receivedQty: number; remainingQty: number }
  >();
  if (!cmtRes.error) {
    for (const po of cmtRes.data ?? []) {
      for (const it of (po.production_order_items ?? []) as Array<{ product_name?: string; target_qty?: number; good_received_qty?: number }>) {
        const ordered = Number(it.target_qty ?? 0);
        const received = Number(it.good_received_qty ?? 0);
        const activeQty = Math.max(0, ordered - received);
        if (activeQty <= 0) continue;
        const name = it.product_name ?? "Produk";
        const cur = cmtProductMap.get(name) ?? {
          label: name,
          orderIds: new Set<string>(),
          orderedQty: 0,
          receivedQty: 0,
          remainingQty: 0,
        };
        cur.orderIds.add(po.id);
        cur.orderedQty += ordered;
        cur.receivedQty += received;
        cur.remainingQty += activeQty;
        cmtProductMap.set(name, cur);
      }
    }
  }

  const widgetData: WarehouseWidgetData = {
    totalInventory: summary?.total_inventory ?? totalInventory,
    activeSkuCount: summary?.active_sku_count ?? (variantsRes.data?.length ?? 0),
    totalProductsCount: productsRes.count ?? 0,
    inventoryValue,
    lowStockCount,
    outOfStockCount,
    overstockCount,
    stockInToday: summary?.stock_in_today ?? 0,
    stockOutToday: summary?.stock_out_today ?? 0,
    stockIn30d,
    stockOut30d,
    pendingAdjustments: adjRes.count ?? 0,
    pendingFinishing: finishingRes.count ?? 0,
    categoryBreakdown: Array.from(categoryMap.entries())
      .map(([category, units]) => ({ category, units }))
      .sort((a, b) => b.units - a.units),
    dailyMovement: Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14),
    outboundByCategory: Array.from(outboundCatMap.entries())
      .map(([category, units]) => ({ category, units }))
      .sort((a, b) => b.units - a.units),
    topMovingProducts,
    slowMovingProducts,
    topCmtProducts: Array.from(cmtProductMap.values())
      .map((c) => ({
        label: c.label,
        qty: c.remainingQty,
        orderCount: c.orderIds.size,
        orderedQty: c.orderedQty,
        receivedQty: c.receivedQty,
        remainingQty: c.remainingQty,
      }))
      .sort((a, b) => b.remainingQty - a.remainingQty),
    lowStockItems: summary?.low_stock_items ?? lowStockFallback.slice(0, 8),
    recentMovements: summary?.recent_movements ?? [],
  };

  const initialLayout =
    !layoutRes.error && Array.isArray(layoutRes.data?.layout)
      ? (layoutRes.data.layout as WidgetInstance[])
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`Ringkasan gudang terpusat · Role: ${ROLE_LABELS[profile.role] ?? profile.role}`}
        meta={
          <Badge variant="outline" className="font-mono text-[11px]">
            Warehouse OS
          </Badge>
        }
      />

      <WarehouseWidgetBoard
        data={widgetData}
        initialLayout={initialLayout}
        canViewTransactions={profile.role !== "marketer"}
      />

      {/* Interactive Analytics, Charts & Filters */}
      <DashboardAnalytics />
    </div>
  );
}

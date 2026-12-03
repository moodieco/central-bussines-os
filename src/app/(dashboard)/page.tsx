import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Package,
  QrCode,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { DashboardAnalytics } from "@/components/dashboard/DashboardAnalytics";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/* ---------- types for the RPC result ---------- */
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

/* ---------- fallback helper: original JS aggregation ---------- */
async function fetchDashboardFallback(
  supabase: Awaited<ReturnType<typeof createClient>>,
  profileId: string,
  todayIso: string
): Promise<DashboardSummary> {
  const [{ data: balances }, { data: todayMovements }, { data: recentMovements }] =
    await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, sku, color, size, min_stock_threshold, products ( name ), inventory_balances ( available_qty )"
        )
        .eq("is_active", true),
      supabase
        .from("stock_movements")
        .select("type, quantity_delta, user_id")
        .gte("created_at", todayIso),
      supabase
        .from("stock_movements")
        .select(
          "id, type, quantity_delta, created_at, product_variants ( sku ), profiles ( full_name )"
        )
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

  let totalInventory = 0;
  const lowStockList: DashboardSummary["low_stock_items"] = [];

  for (const row of balances ?? []) {
    const bal = Array.isArray(row.inventory_balances)
      ? row.inventory_balances[0]
      : row.inventory_balances;
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    const qty = bal?.available_qty ?? 0;
    totalInventory += qty;

    if (qty <= row.min_stock_threshold) {
      lowStockList.push({
        sku: row.sku,
        product_name: prod?.name ?? "Produk",
        variant_label: `${row.color} / ${row.size}`,
        qty,
        threshold: row.min_stock_threshold,
      });
    }
  }

  let stockInToday = 0;
  let stockOutToday = 0;
  let myScansToday = 0;

  for (const m of todayMovements ?? []) {
    if (m.type === "IN") stockInToday += m.quantity_delta;
    if (m.type === "OUT") {
      stockOutToday += Math.abs(m.quantity_delta);
      if (m.user_id === profileId) {
        myScansToday += Math.abs(m.quantity_delta);
      }
    }
  }

  const recent: DashboardSummary["recent_movements"] = (recentMovements ?? []).map((m) => {
    const pv = Array.isArray(m.product_variants)
      ? m.product_variants[0]
      : m.product_variants;
    const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    return {
      sku: pv?.sku ?? "-",
      user_name: prof?.full_name ?? "-",
      quantity_delta: m.quantity_delta,
      created_at: m.created_at,
    };
  });

  return {
    total_inventory: totalInventory,
    active_sku_count: (balances ?? []).length,
    stock_in_today: stockInToday,
    stock_out_today: stockOutToday,
    my_scans_today: myScansToday,
    low_stock_items: lowStockList.slice(0, 8),
    recent_movements: recent,
  };
}

/* ---------- warehouse-only lightweight fallback ---------- */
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
  const profile = await requireUserProfile();
  const supabase = await createClient();

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  /* ---------- Try optimized RPC first ---------- */
  const { data: rpcResult, error: rpcError } = await supabase.rpc(
    "get_dashboard_summary",
    {
      p_user_id: profile.id,
      p_role: profile.role,
      p_today_start: todayIso,
    }
  );

  const usedRpc = !rpcError && rpcResult;
  let summary: DashboardSummary;

  if (usedRpc) {
    summary = rpcResult as DashboardSummary;
  } else if (profile.role === "warehouse") {
    // Lightweight: only fetch what warehouse view needs
    const wh = await fetchWarehouseFallback(supabase, profile.id, todayIso);
    summary = {
      total_inventory: 0,
      active_sku_count: 0,
      stock_in_today: 0,
      stock_out_today: wh.stockOutToday,
      my_scans_today: wh.myScansToday,
      low_stock_items: [],
      recent_movements: [],
    };
  } else {
    summary = await fetchDashboardFallback(supabase, profile.id, todayIso);
  }

  /* ---------- Warehouse view ---------- */
  if (profile.role === "warehouse") {
    return (
      <div className="space-y-6 max-w-xl mx-auto">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Operasional Gudang
          </h1>
          <p className="text-sm text-slate-500">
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
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Scan Anda Hari Ini</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {summary.my_scans_today} pcs
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">Total Out Hari Ini</p>
            <p className="text-2xl font-semibold text-slate-900 mt-1">
              {summary.stock_out_today} pcs
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Owner / Admin / Full dashboard view ---------- */
  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description={`Ringkasan gudang terpusat · Role: ${ROLE_LABELS[profile.role]}`}
        meta={
          <Badge variant="outline" className="font-mono text-[11px]">
            Warehouse OS
          </Badge>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Inventory"
          value={`${summary.total_inventory.toLocaleString("id-ID")} pcs`}
          hint="Seluruh unit siap jual"
          icon={<Boxes className="h-4 w-4" />}
        />
        <StatCard
          label="Total SKU Aktif"
          value={`${summary.active_sku_count} SKU`}
          hint="Varian terdaftar"
          icon={<Package className="h-4 w-4" />}
        />
        <StatCard
          label="Stock In Today"
          value={`+${summary.stock_in_today.toLocaleString("id-ID")} pcs`}
          hint="Barang masuk hari ini"
          icon={<ArrowDownLeft className="h-4 w-4" />}
        />
        <StatCard
          label="Stock Out Today"
          value={`-${summary.stock_out_today.toLocaleString("id-ID")} pcs`}
          hint="Barang keluar hari ini"
          icon={<ArrowUpRight className="h-4 w-4" />}
        />
      </div>

      {/* Interactive Analytics, Charts & Filters */}
      <DashboardAnalytics />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock Alert */}
        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-center justify-between border-b border-border/70 pb-3.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <CardTitle className="text-sm">
                Stok Perlu Perhatian ({summary.low_stock_items.length})
              </CardTitle>
            </div>
            <Link
              href="/inventory"
              className="text-xs font-medium text-primary hover:underline"
            >
              Lihat Semua
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {summary.low_stock_items.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">
                Semua stok SKU berada di atas batas minimum.
              </p>
            ) : (
              <div className="divide-y divide-border/70 max-h-80 overflow-y-auto">
                {summary.low_stock_items.map((item) => (
                  <Link
                    key={item.sku}
                    href={`/inventory/${encodeURIComponent(item.sku)}`}
                    className="px-5 py-3 flex items-center justify-between hover:bg-muted/40 transition-colors"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold text-foreground">
                        {item.sku}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.product_name} · {item.variant_label}
                      </p>
                    </div>
                    <Badge
                      variant={item.qty <= 0 ? "destructive" : "warning"}
                      className="tabular-nums"
                    >
                      {item.qty} pcs
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-center justify-between border-b border-border/70 pb-3.5">
            <CardTitle className="text-sm">Aktivitas Terbaru</CardTitle>
            {profile.role !== "marketer" && (
              <Link
                href="/transactions"
                className="text-xs font-medium text-primary hover:underline"
              >
                Lihat Ledger
              </Link>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {summary.recent_movements.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground text-center">
                Belum ada aktivitas pergerakan stok.
              </p>
            ) : (
              <div className="divide-y divide-border/70">
              {summary.recent_movements.map((m, idx) => (
                <div
                  key={idx}
                  className="px-5 py-3 flex items-center justify-between"
                >
                  <div>
                    <p className="text-xs font-medium text-foreground">
                      <span className="font-mono font-semibold">
                        {m.sku}
                      </span>{" "}
                      · {m.user_name}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(m.created_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                  <Badge
                    variant={m.quantity_delta >= 0 ? "success" : "warning"}
                    className="tabular-nums"
                  >
                    {m.quantity_delta >= 0
                      ? `+${m.quantity_delta}`
                      : m.quantity_delta}{" "}
                    pcs
                  </Badge>
                </div>
              ))}
            </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

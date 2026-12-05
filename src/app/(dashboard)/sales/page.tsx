import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  SalesWidgetBoard,
  type SalesWidgetBoardData,
} from "@/components/widgets/SalesWidgetBoard";
import type { WidgetInstance } from "@/lib/widgets/types";

export default async function SalesDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  const ctx = await requireAppAccess("sales", "sales.view");
  const { start, end } = await searchParams;
  const admin = createAdminClient();

  let ordersQuery = admin
    .from("sales_orders")
    .select(
      "id, order_no, customer_name, channel, order_date, total_amount, order_status, payment_status, sales_order_items ( variant_id, sku, product_name, quantity, line_total )"
    )
    .order("order_date", { ascending: false })
    .limit(500);

  if (start) ordersQuery = ordersQuery.gte("order_date", start);
  if (end) ordersQuery = ordersQuery.lte("order_date", end);

  const [ordersRes, returnsRes, outboundRes, layoutRes] = await Promise.all([
    ordersQuery,
    admin.from("sales_returns").select("quantity"),
    admin
      .from("stock_movements")
      .select("quantity_delta")
      .eq("type", "OUT")
      .eq("movement_category", "SALES"),
    admin
      .from("dashboard_widget_layouts")
      .select("layout")
      .eq("profile_id", ctx.profile.id)
      .eq("app_key", "sales")
      .maybeSingle(),
  ]);

  const migrationReady = !ordersRes.error;
  const rows = migrationReady ? ordersRes.data ?? [] : [];

  const confirmedOrders = rows.filter((o) => o.order_status === "CONFIRMED");
  const totalRevenue = confirmedOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const totalOrders = confirmedOrders.length;
  const unitsSold = confirmedOrders.reduce(
    (s, o) =>
      s +
      (o.sales_order_items ?? []).reduce(
        (is: number, it: { quantity: number }) => is + Number(it.quantity || 0),
        0
      ),
    0
  );
  const avgOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const outstandingAmount = confirmedOrders
    .filter((o) => o.payment_status === "UNPAID" || o.payment_status === "PARTIAL")
    .reduce((s, o) => s + Number(o.total_amount || 0), 0);

  const returnedCount = returnsRes.error ? 0 : (returnsRes.data?.length ?? 0);
  const returnedUnits = returnsRes.error
    ? 0
    : (returnsRes.data ?? []).reduce((s, r) => s + Number(r.quantity || 0), 0);

  const salesOutboundUnits = outboundRes.error
    ? 0
    : (outboundRes.data ?? []).reduce(
        (s, m) => s + Math.abs(Number(m.quantity_delta || 0)),
        0
      );

  const productAgg = new Map<string, { name: string; sku: string; units: number; revenue: number }>();
  const trendMap = new Map<string, { date: string; revenue: number; units: number }>();

  for (const o of confirmedOrders) {
    const dKey = String(o.order_date);
    const t = trendMap.get(dKey) ?? { date: dKey, revenue: 0, units: 0 };
    t.revenue += Number(o.total_amount || 0);

    for (const it of o.sales_order_items ?? []) {
      const q = Number(it.quantity || 0);
      t.units += q;
      const existing = productAgg.get(it.sku) ?? {
        name: it.product_name,
        sku: it.sku,
        units: 0,
        revenue: 0,
      };
      existing.units += q;
      existing.revenue += Number(it.line_total || 0);
      productAgg.set(it.sku, existing);
    }
    trendMap.set(dKey, t);
  }

  const channelMap = new Map<string, { channel: string; orders: number; revenue: number }>();
  const customerMap = new Map<string, { name: string; orders: number; revenue: number }>();
  for (const o of confirmedOrders) {
    const ch = (o as { channel?: string }).channel || "OTHER";
    const curCh = channelMap.get(ch) ?? { channel: ch, orders: 0, revenue: 0 };
    curCh.orders += 1;
    curCh.revenue += Number(o.total_amount || 0);
    channelMap.set(ch, curCh);

    const cust = (o as { customer_name?: string }).customer_name?.trim() || "Pelanggan";
    const curCust = customerMap.get(cust) ?? { name: cust, orders: 0, revenue: 0 };
    curCust.orders += 1;
    curCust.revenue += Number(o.total_amount || 0);
    customerMap.set(cust, curCust);
  }

  const pendingOrders = confirmedOrders
    .filter((o) => o.payment_status === "UNPAID" || o.payment_status === "PARTIAL")
    .slice(0, 8)
    .map((o) => ({
      id: o.id,
      orderNo: (o as { order_no?: string }).order_no || o.id.slice(0, 8),
      customerName: (o as { customer_name?: string }).customer_name || "Pelanggan",
      amount: Number(o.total_amount || 0),
      paymentStatus: o.payment_status,
      date: String(o.order_date),
    }));

  const recentSales = confirmedOrders.slice(0, 8).map((o) => ({
    id: o.id,
    orderNo: (o as { order_no?: string }).order_no || o.id.slice(0, 8),
    customerName: (o as { customer_name?: string }).customer_name || "Pelanggan",
    amount: Number(o.total_amount || 0),
    paymentStatus: o.payment_status,
    date: String(o.order_date),
  }));

  const widgetData: SalesWidgetBoardData = {
    totalRevenue,
    totalOrders,
    unitsSold,
    avgOrderValue,
    returnedCount,
    returnedUnits,
    outstandingAmount,
    salesOutboundUnits,
    uniqueCustomers: customerMap.size,
    channelBreakdown: Array.from(channelMap.values()).sort((a, b) => b.revenue - a.revenue),
    topCustomers: Array.from(customerMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5),
    pendingOrders,
    recentSales,
    topProducts: Array.from(productAgg.values())
      .sort((a, b) => b.units - a.units)
      .slice(0, 6),
    trendEntries: Array.from(trendMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 14),
  };

  const initialLayout =
    !layoutRes.error && Array.isArray(layoutRes.data?.layout)
      ? (layoutRes.data.layout as WidgetInstance[])
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Dashboard"
        description="Ringkasan penjualan, revenue, unit terjual, dan performa produk terintegrasi dengan Warehouse & Finance"
        meta={
          <Badge
            variant="outline"
            className="font-mono text-[11px] text-primary border-primary/30 bg-primary/5"
          >
            Sales OS
          </Badge>
        }
        actions={
          <>
            {ctx.permissions.includes("sales.reconciliation.view") && (
              <Link
                href="/sales/reconciliation"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Sales vs Warehouse
              </Link>
            )}
            {ctx.permissions.includes("sales.transaction.create") && (
              <Link
                href="/sales/transactions"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                + Buat Sales Order
              </Link>
            )}
          </>
        }
      />

      {!migrationReady && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground dark:text-warning">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0015_host_live_and_sales_permissions.sql
          </code>{" "}
          dan{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0016_sales_platform.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan modul Sales.
        </div>
      )}

      <SalesWidgetBoard data={widgetData} initialLayout={initialLayout} />
    </div>
  );
}

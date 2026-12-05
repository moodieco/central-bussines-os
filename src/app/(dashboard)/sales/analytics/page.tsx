import { BarChart3, RotateCcw, ShoppingBag, TrendingUp } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDate, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function SalesAnalyticsPage() {
  await requireAppAccess("sales", "sales.reports.view");
  const admin = createAdminClient();

  const [ordersRes, returnsRes] = await Promise.all([
    admin
      .from("sales_orders")
      .select("id, order_date, total_amount, total_cogs, order_status, channel, sales_order_items ( sku, product_name, quantity, line_total )")
      .order("order_date", { ascending: true })
      .limit(500),
    admin.from("sales_returns").select("quantity, refund_amount"),
  ]);

  const orders = ordersRes.error ? [] : ordersRes.data ?? [];
  const confirmed = orders.filter((o) => o.order_status === "CONFIRMED");
  const cancelledOrReturned = orders.filter((o) => o.order_status !== "CONFIRMED");

  const revenue = confirmed.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const cogs = confirmed.reduce((s, o) => s + Number(o.total_cogs || 0), 0);
  const grossProfit = revenue - cogs;
  const returnedUnits = (returnsRes.error ? [] : returnsRes.data ?? []).reduce(
    (s, r) => s + Number(r.quantity || 0),
    0
  );

  const byChannel = new Map<string, { revenue: number; orders: number }>();
  const byDay = new Map<string, { revenue: number; units: number }>();

  for (const o of confirmed) {
    const ch = byChannel.get(o.channel) ?? { revenue: 0, orders: 0 };
    ch.revenue += Number(o.total_amount || 0);
    ch.orders += 1;
    byChannel.set(o.channel, ch);

    const day = byDay.get(o.order_date) ?? { revenue: 0, units: 0 };
    day.revenue += Number(o.total_amount || 0);
    day.units += (o.sales_order_items ?? []).reduce(
      (s: number, it: { quantity: number }) => s + Number(it.quantity || 0),
      0
    );
    byDay.set(o.order_date, day);
  }

  const dayList = Array.from(byDay.entries()).slice(-14);
  const maxDayRev = Math.max(1, ...dayList.map(([, v]) => v.revenue));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Analytics"
        description="Analisis pendapatan, margin kotor (Revenue vs COGS), performa channel, dan tingkat retur."
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Gross Sales Revenue"
          value={formatIDR(revenue)}
          hint={`${confirmed.length} order terkonfirmasi`}
          icon={<TrendingUp className="h-4 w-4" />}
        />
        <StatCard
          label="Gross Margin (Rev - COGS)"
          value={formatIDR(grossProfit)}
          hint={`Total COGS: ${formatIDR(cogs)}`}
          icon={<BarChart3 className="h-4 w-4" />}
        />
        <StatCard
          label="Active Channels"
          value={`${byChannel.size} Channel`}
          hint="Live, Direct, Marketplace"
          icon={<ShoppingBag className="h-4 w-4" />}
        />
        <StatCard
          label="Returns & Cancellations"
          value={`${cancelledOrReturned.length} Order`}
          hint={`${returnedUnits} unit diretur`}
          icon={<RotateCcw className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="border-b border-border/70 pb-3.5">
            <CardTitle className="text-sm">Revenue &amp; Units Sold Over Time</CardTitle>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {dayList.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Belum ada data penjualan.
              </p>
            ) : (
              dayList.map(([date, val]) => (
                <div key={date} className="space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="font-medium text-foreground">{formatDate(date)}</span>
                    <span className="text-muted-foreground">
                      {val.units} pcs · <strong className="text-foreground">{formatIDR(val.revenue)}</strong>
                    </span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${Math.max(4, Math.round((val.revenue / maxDayRev) * 100))}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border/70 pb-3.5">
            <CardTitle className="text-sm">Performa Per Channel</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {byChannel.size === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">
                Belum ada data channel.
              </p>
            ) : (
              <div className="divide-y divide-border/70">
                {Array.from(byChannel.entries()).map(([channel, stats]) => (
                  <div key={channel} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-semibold text-foreground">{channel}</p>
                      <p className="text-muted-foreground">{stats.orders} order</p>
                    </div>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatIDR(stats.revenue)}
                    </span>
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

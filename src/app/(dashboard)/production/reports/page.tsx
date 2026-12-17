import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDate, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ProductionDailyReportPage() {
  await requireAppAccess("production", "production.view");
  const admin = createAdminClient();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [ordersRes, fabricRes, deliveryRes, activeRes, costsRes] = await Promise.all([
    admin
      .from("production_orders")
      .select("id, po_number, status, target_qty, good_received_qty, created_at")
      .gte("created_at", todayIso),
    admin
      .from("fabric_movements")
      .select("id, movement_type, qty_delta, created_at")
      .gte("created_at", todayIso),
    admin
      .from("delivery_orders")
      .select("id, sj_number, sj_type, status, created_at, delivery_order_items ( quantity )")
      .gte("created_at", todayIso),
    admin
      .from("production_orders")
      .select("id, po_number, status, target_qty, good_received_qty")
      .not("status", "in", "(CANCELLED,RECEIVED_BY_WAREHOUSE)")
      .order("order_date", { ascending: false })
      .limit(100),
    admin
      .from("production_costs")
      .select("actual_amount")
      .gte("created_at", todayIso),
  ]);

  const todayOrders = ordersRes.data ?? [];
  const todayFabricMovements = fabricRes.data ?? [];
  const todaySuratJalan = deliveryRes.data ?? [];
  const activeOrders = activeRes.data ?? [];

  const totalFabricIn = todayFabricMovements
    .filter((f) => f.movement_type === "PROCUREMENT_IN" || f.movement_type === "RETURN_FROM_VENDOR")
    .reduce((s, f) => s + Math.abs(Number(f.qty_delta ?? 0)), 0);
  const totalFabricUsed = todayFabricMovements
    .filter((f) => f.movement_type === "DISPATCH_TO_VENDOR" || f.movement_type === "CONSUME")
    .reduce((s, f) => s + Math.abs(Number(f.qty_delta ?? 0)), 0);
  const totalOrderTarget = todayOrders.reduce((s, o) => s + Number(o.target_qty ?? 0), 0);
  const totalSjQty = todaySuratJalan.reduce(
    (s, d) =>
      s +
      ((d.delivery_order_items ?? []) as Array<{ quantity?: number }>).reduce(
        (sub, i) => sub + Number(i.quantity ?? 0),
        0
      ),
    0
  );
  const totalCmtPending = activeOrders.reduce(
    (s, o) => s + Math.max(0, Number(o.target_qty ?? 0) - Number(o.good_received_qty ?? 0)),
    0
  );
  const todayCosts = (costsRes.data ?? []).reduce((s, c) => s + Number(c.actual_amount ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Production Daily Report"
        description={`Ringkasan aktivitas produksi, pengadaan kain, dan Surat Jalan hari ini (${formatDate(new Date())})`}
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Order Baru Hari Ini</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{todayOrders.length}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{totalOrderTarget} pcs target</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Kain Masuk Hari Ini</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">+{totalFabricIn.toFixed(1)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Kain Keluar Potong/CMT</p>
            <p className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">-{totalFabricUsed.toFixed(1)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Surat Jalan Terbit</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{todaySuratJalan.length}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{totalSjQty} pcs dikirim</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Masih di Vendor/Proses</p>
            <p className="text-2xl font-bold text-indigo-600 mt-1 tabular-nums">{totalCmtPending} pcs</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order Aktif & Progres Penerimaan</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 px-3 text-center">No. PO</th>
                  <th className="py-2 px-3 text-center">Status</th>
                  <th className="py-2 px-3 text-center">Target</th>
                  <th className="py-2 px-3 text-center">Diterima</th>
                  <th className="py-2 px-3 text-center">Belum Diterima</th>
                </tr>
              </thead>
              <tbody>
                {activeOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                      Tidak ada order aktif di pemotong atau vendor CMT.
                    </td>
                  </tr>
                ) : (
                  activeOrders.map((o) => (
                    <tr key={o.id} className="border-b border-border/50">
                      <td className="py-2 px-3 text-center font-mono font-semibold">{o.po_number}</td>
                      <td className="py-2 px-3 text-center">{o.status}</td>
                      <td className="py-2 px-3 text-center tabular-nums">{o.target_qty} pcs</td>
                      <td className="py-2 px-3 text-center tabular-nums text-emerald-600 font-medium">{o.good_received_qty} pcs</td>
                      <td className="py-2 px-3 text-center tabular-nums text-amber-600 font-medium">
                        {Math.max(0, Number(o.target_qty ?? 0) - Number(o.good_received_qty ?? 0))} pcs
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {todayCosts > 0 && (
            <p className="text-[11px] text-muted-foreground mt-3">
              Total biaya produksi tercatat hari ini: <strong>{formatIDR(todayCosts)}</strong>
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

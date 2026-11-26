import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

export default async function ReportsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "reports:read")) {
    redirect("/");
  }

  const supabase = await createClient();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [{ data: todayMovements }, { data: scanEvents }] = await Promise.all([
    supabase
      .from("stock_movements")
      .select("type, quantity_delta, product_variants ( sku, products ( name ) )")
      .gte("created_at", todayIso),
    supabase
      .from("outbound_scan_events")
      .select("status")
      .gte("created_at", todayIso),
  ]);

  let stockIn = 0;
  let stockOut = 0;
  let adjustmentNet = 0;
  const skuOutMap = new Map<string, { sku: string; name: string; qty: number }>();

  for (const m of todayMovements ?? []) {
    if (m.type === "IN") stockIn += m.quantity_delta;
    if (m.type === "ADJUSTMENT") adjustmentNet += m.quantity_delta;
    if (m.type === "OUT") {
      const absQty = Math.abs(m.quantity_delta);
      stockOut += absQty;
      const pv = Array.isArray(m.product_variants)
        ? m.product_variants[0]
        : m.product_variants;
      const prod = pv
        ? Array.isArray(pv.products)
          ? pv.products[0]
          : pv.products
        : null;
      const sku = pv?.sku ?? "-";
      const existing = skuOutMap.get(sku);
      if (existing) {
        existing.qty += absQty;
      } else {
        skuOutMap.set(sku, {
          sku,
          name: prod?.name ?? "Produk",
          qty: absQty,
        });
      }
    }
  }

  const mostOutgoing = Array.from(skuOutMap.values())
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 10);

  const totalScans = (scanEvents ?? []).length;
  const failedScans = (scanEvents ?? []).filter((s) => s.status === "rejected").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Warehouse Daily Report
        </h1>
        <p className="text-sm text-slate-500">
          Ringkasan operasional gudang hari ini (
          {new Date().toLocaleDateString("id-ID", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
          )
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Stock In</p>
          <p className="text-2xl font-semibold text-emerald-600 mt-1">
            +{stockIn} pcs
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Stock Out</p>
          <p className="text-2xl font-semibold text-amber-600 mt-1">
            -{stockOut} pcs
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Adjustment</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">
            {adjustmentNet >= 0 ? `+${adjustmentNet}` : adjustmentNet} pcs
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Total Scan</p>
          <p className="text-2xl font-semibold text-slate-900 mt-1">
            {totalScans}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Failed Scan</p>
          <p className="text-2xl font-semibold text-red-600 mt-1">
            {failedScans}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Most Outgoing SKU Hari Ini
          </h2>
        </div>
        {mostOutgoing.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">
            Belum ada barang keluar hari ini.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {mostOutgoing.map((item, idx) => (
              <div
                key={item.sku}
                className="px-5 py-3 flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold text-slate-400 w-5">
                    #{idx + 1}
                  </span>
                  <div>
                    <p className="font-mono text-xs font-semibold text-slate-900">
                      {item.sku}
                    </p>
                    <p className="text-xs text-slate-500">{item.name}</p>
                  </div>
                </div>
                <span className="text-sm font-semibold text-slate-900">
                  {item.qty} pcs
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireAppAccess } from "@/lib/core/context";
import { QRCodeImage } from "@/components/qr/QRCodeImage";
import { formatDateTime } from "@/lib/core/format";

export default async function InventoryDetailPage({
  params,
}: {
  params: Promise<{ sku: string }>;
}) {
  await requireAppAccess("warehouse", "inventory:read");
  const { sku } = await params;
  const normalizedSku = decodeURIComponent(sku).trim().toUpperCase();

  const supabase = await createClient();
  const { data: variant } = await supabase
    .from("product_variants")
    .select(
      `
      id,
      sku,
      color,
      size,
      min_stock_threshold,
      is_active,
      products ( id, product_code, name, category, description ),
      inventory_balances ( available_qty, finishing_qty, updated_at )
    `
    )
    .eq("sku", normalizedSku)
    .single();

  if (!variant) {
    notFound();
  }

  const product = Array.isArray(variant.products)
    ? variant.products[0]
    : variant.products;
  const balance = Array.isArray(variant.inventory_balances)
    ? variant.inventory_balances[0]
    : variant.inventory_balances;

  const { data: movements } = await supabase
    .from("stock_movements")
    .select("id, movement_code, type, quantity_delta, stock_before, stock_after, notes, created_at, profiles ( full_name )")
    .eq("variant_id", variant.id)
    .order("created_at", { ascending: false })
    .limit(50);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/inventory"
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Inventory
        </Link>
        <Link
          href={`/products/qr-labels?sku=${encodeURIComponent(variant.sku)}`}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800"
        >
          <Printer className="h-4 w-4" />
          Cetak Label QR
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <div>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">
              {product?.product_code}
            </span>
            <h1 className="text-2xl font-semibold text-slate-900 mt-2">
              {product?.name}
            </h1>
            <p className="text-sm text-slate-500">
              SKU: <strong className="font-mono text-slate-900">{variant.sku}</strong>{" "}
              · Warna: {variant.color} · Size: {variant.size}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-2">
            <div className="rounded-lg bg-slate-50 p-4 border border-slate-100">
              <p className="text-xs text-slate-500">Available Stock</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">
                {balance?.available_qty ?? 0} pcs
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 border border-slate-100">
              <p className="text-xs text-slate-500">Min Threshold</p>
              <p className="text-2xl font-semibold text-slate-900 mt-1">
                {variant.min_stock_threshold} pcs
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 border border-slate-100">
              <p className="text-xs text-slate-500">Status</p>
              <p className="text-sm font-semibold text-slate-900 mt-2">
                {variant.is_active ? "Active" : "Archived"}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col items-center justify-center text-center">
          <p className="text-xs font-medium text-slate-500 mb-3">
            QR Code SKU
          </p>
          <QRCodeImage value={variant.sku} size={140} />
          <p className="mt-3 font-mono text-sm font-bold text-slate-900">
            {variant.sku}
          </p>
        </div>
      </div>

      {/* Movement History */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Riwayat Pergerakan Stok (50 Terakhir)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Waktu</th>
                <th className="text-left font-medium px-5 py-3">Kode</th>
                <th className="text-left font-medium px-5 py-3">Tipe</th>
                <th className="text-right font-medium px-5 py-3">Qty</th>
                <th className="text-right font-medium px-5 py-3">Sebelum → Sesudah</th>
                <th className="text-left font-medium px-5 py-3">User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!movements || movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                    Belum ada pergerakan stok untuk SKU ini.
                  </td>
                </tr>
              ) : (
                movements.map((mov) => {
                  const userProfile = Array.isArray(mov.profiles)
                    ? mov.profiles[0]
                    : mov.profiles;

                  return (
                    <tr key={mov.id}>
                      <td className="px-5 py-3 text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(mov.created_at)}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700">
                        {mov.movement_code}
                      </td>
                      <td className="px-5 py-3 text-xs font-medium">
                        {mov.type}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-semibold ${
                          mov.quantity_delta >= 0
                            ? "text-emerald-600"
                            : "text-amber-600"
                        }`}
                      >
                        {mov.quantity_delta >= 0
                          ? `+${mov.quantity_delta}`
                          : mov.quantity_delta}
                      </td>
                      <td className="px-5 py-3 text-right text-xs text-slate-600">
                        {mov.stock_before} → {mov.stock_after}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700">
                        {userProfile?.full_name ?? "-"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

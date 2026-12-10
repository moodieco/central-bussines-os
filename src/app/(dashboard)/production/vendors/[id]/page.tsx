import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Clock, PackageCheck, Truck } from "lucide-react";
import { requireAppAccess } from "@/lib/core/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatIDR } from "@/lib/core/format";

export const dynamic = "force-dynamic";

export default async function VendorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAppAccess("production", "production.view");
  const { id } = await params;
  const admin = createAdminClient();

  const [vendorRes, ordersRes, dispatchesRes, receivingsRes] = await Promise.all([
    admin.from("production_vendors").select("*").eq("id", id).maybeSingle(),
    admin
      .from("production_orders")
      .select(
        "id, po_number, order_date, target_date, status, updated_at, production_order_items ( target_qty, in_progress_qty, completed_qty, received_good_qty )"
      )
      .eq("vendor_id", id)
      .order("order_date", { ascending: false }),
    admin
      .from("production_dispatches")
      .select(
        "id, dispatch_no, dispatch_date, target_output_qty, sender_pic, receiver_pic, production_dispatch_items ( quantity, unit, fabrics ( name, fabric_code ) )"
      )
      .eq("vendor_id", id)
      .order("dispatch_date", { ascending: false })
      .limit(20),
    admin
      .from("production_receivings")
      .select(
        "id, receiving_no, receiving_date, receiver_pic, production_receiving_items ( vendor_sent_qty, received_qty, good_qty, defective_qty, shortage_qty, product_variants ( sku ) )"
      )
      .eq("vendor_id", id)
      .order("receiving_date", { ascending: false })
      .limit(20),
  ]);

  if (vendorRes.error || !vendorRes.data) {
    notFound();
  }

  const vendor = vendorRes.data;
  const orders = (ordersRes.data ?? []).filter((o) => o.status !== "CANCELLED");

  let inProgress = 0;
  let completed = 0;
  let totalTarget = 0;
  let received = 0;
  let leadDaysSum = 0;
  let leadDaysCount = 0;

  for (const o of orders) {
    const items = Array.isArray(o.production_order_items) ? o.production_order_items : [];
    for (const it of items) {
      totalTarget += Number(it.target_qty ?? 0);
      inProgress += Number(it.in_progress_qty ?? 0);
      completed += Number(it.completed_qty ?? 0);
      received += Number(it.received_good_qty ?? 0);
    }
    if (o.status === "RECEIVED_BY_WAREHOUSE" && o.order_date && o.updated_at) {
      const diff =
        (new Date(o.updated_at).getTime() - new Date(o.order_date).getTime()) /
        (1000 * 60 * 60 * 24);
      if (diff >= 0) {
        leadDaysSum += diff;
        leadDaysCount += 1;
      }
    }
  }

  const avgDays = leadDaysCount > 0 ? (leadDaysSum / leadDaysCount).toFixed(1) : "-";

  return (
    <div className="space-y-6">
      <PageHeader
        title={vendor.name}
        description={`${vendor.vendor_code} • ${vendor.work_type} • Tarif Default ${formatIDR(Number(vendor.default_rate_per_pcs ?? 0))}/pcs`}
        actions={
          <Link
            href="/production/vendors"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Kembali ke Daftar Vendor
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Total Pekerjaan" value={orders.length} icon={<Building2 className="h-4 w-4" />} />
        <StatCard label="Sedang Dijahit" value={`${inProgress} pcs`} icon={<Clock className="h-4 w-4" />} />
        <StatCard label="Selesai Dijahit" value={`${completed} pcs`} icon={<PackageCheck className="h-4 w-4" />} />
        <StatCard label="Belum Kembali" value={`${Math.max(0, totalTarget - received)} pcs`} icon={<Truck className="h-4 w-4" />} />
        <StatCard label="Rata-rata Selesai" value={avgDays === "-" ? "-" : `${avgDays} hari`} icon={<Clock className="h-4 w-4" />} />
      </div>

      <Card className="p-5">
        <h3 className="text-sm font-semibold mb-3">Informasi Kontak & PIC</h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-muted-foreground">PIC:</span>
            <p className="font-medium mt-0.5">{vendor.pic_name || "-"}</p>
          </div>
          <div>
            <span className="text-muted-foreground">Kontak:</span>
            <p className="font-medium mt-0.5">{vendor.contact_person || "-"}</p>
          </div>
          <div>
            <span className="text-muted-foreground">Telepon:</span>
            <p className="font-medium mt-0.5">{vendor.phone || "-"}</p>
          </div>
          <div>
            <span className="text-muted-foreground">Alamat:</span>
            <p className="font-medium mt-0.5">{vendor.address || "-"}</p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h3 className="text-sm font-semibold mb-3">Histori Pengiriman Kain ke Vendor</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No. Pengiriman</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Bahan</TableHead>
                <TableHead className="text-right">Target Output</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(dispatchesRes.data ?? []).map((d) => {
                const items = Array.isArray(d.production_dispatch_items) ? d.production_dispatch_items : [];
                return (
                  <TableRow key={d.id}>
                    <TableCell className="font-mono text-xs">{d.dispatch_no}</TableCell>
                    <TableCell className="text-xs">{formatDate(d.dispatch_date)}</TableCell>
                    <TableCell className="text-xs">
                      {items.map((it: { quantity: number; unit: string; fabrics?: { name: string } | { name: string }[] | null }, idx: number) => {
                        const f = Array.isArray(it.fabrics) ? it.fabrics[0] : it.fabrics;
                        return (
                          <div key={idx}>
                            {f?.name ?? "Kain"}: {it.quantity} {it.unit}
                          </div>
                        );
                      })}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{d.target_output_qty} pcs</TableCell>
                  </TableRow>
                );
              })}
              {(dispatchesRes.data ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">
                    Belum ada pengiriman kain.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>

        <Card className="p-5">
          <h3 className="text-sm font-semibold mb-3">Histori Penerimaan Barang Jadi</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No. Penerimaan</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Layak Jual</TableHead>
                <TableHead>Cacat / Kurang</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(receivingsRes.data ?? []).map((r) => {
                const items = Array.isArray(r.production_receiving_items) ? r.production_receiving_items : [];
                const good = items.reduce((s: number, it: { good_qty: number }) => s + Number(it.good_qty ?? 0), 0);
                const def = items.reduce((s: number, it: { defective_qty: number }) => s + Number(it.defective_qty ?? 0), 0);
                const sh = items.reduce((s: number, it: { shortage_qty: number }) => s + Number(it.shortage_qty ?? 0), 0);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="font-mono text-xs">{r.receiving_no}</TableCell>
                    <TableCell className="text-xs">{formatDate(r.receiving_date)}</TableCell>
                    <TableCell className="text-xs font-semibold text-emerald-600">{good} pcs</TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline">{def} cacat / {sh} kurang</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
              {(receivingsRes.data ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">
                    Belum ada penerimaan barang jadi.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      </div>
    </div>
  );
}

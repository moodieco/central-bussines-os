import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, History, Layers, Tags } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDate, formatDateTime, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const COST_TYPE_LABELS: Record<string, string> = {
  standard_hpp: "Standard HPP",
  actual_purchase_cost: "Actual Purchase Cost",
  actual_production_cost: "Actual Production Cost",
  carrying_cost: "Inventory Carrying Cost",
};

export default async function HppVariantDetailPage({
  params,
}: {
  params: Promise<{ variantId: string }>;
}) {
  await requireAppAccess("finance", "finance:read");
  const { variantId } = await params;
  const admin = createAdminClient();

  const { data: variant } = await admin
    .from("product_variants")
    .select(
      "id, sku, color, size, products ( name, product_code, category )"
    )
    .eq("id", variantId)
    .single();

  if (!variant) {
    notFound();
  }

  const prod = Array.isArray(variant.products)
    ? variant.products[0]
    : variant.products;

  const [versionsRes, batchesRes] = await Promise.all([
    admin
      .from("hpp_versions")
      .select("*, profiles!hpp_versions_created_by_fkey ( full_name )")
      .eq("variant_id", variantId)
      .order("version_no", { ascending: false }),
    admin
      .from("inventory_batches")
      .select("id, batch_code, received_qty, remaining_qty, unit_cost, received_at")
      .eq("variant_id", variantId)
      .order("received_at", { ascending: false })
      .limit(20),
  ]);

  let versions = versionsRes.error ? null : versionsRes.data;
  if (versionsRes.error && versionsRes.error.message.includes("created_by")) {
    const fallback = await admin
      .from("hpp_versions")
      .select("*")
      .eq("variant_id", variantId)
      .order("version_no", { ascending: false });
    versions = fallback.data ?? [];
  }

  const ordered = versions ?? [];
  const currentApproved = ordered.find(
    (v) => v.approval_status === "APPROVED" && v.is_current
  ) ?? ordered.find((v) => v.approval_status === "APPROVED");

  const batches = batchesRes.error ? [] : batchesRes.data ?? [];
  const totalBatchUnits = batches.reduce((s, b) => s + Number(b.remaining_qty || 0), 0);
  const totalBatchValue = batches.reduce(
    (s, b) => s + Number(b.remaining_qty || 0) * Number(b.unit_cost || 0),
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`HPP Detail: ${variant.sku}`}
        description={`${prod?.name ?? "Produk"} (${prod?.product_code ?? "-"}) · ${variant.color} / ${variant.size}`}
        actions={
          <>
            <Link
              href="/finance/valuation?tab=hpp"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Valuation &amp; HPP
            </Link>
            <Link
              href="/finance/valuation?tab=hpp"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              + Update Versi HPP
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Latest Approved HPP"
          value={currentApproved ? formatIDR(currentApproved.unit_cost) : "Belum Ada"}
          hint={
            currentApproved
              ? `Versi v${currentApproved.version_no} · Berlaku ${formatDate(currentApproved.effective_date)}`
              : "Opsional (Stock-In tetap berjalan tanpa HPP)"
          }
          icon={<Tags className="h-4 w-4" />}
        />
        <StatCard
          label="Total Versi HPP"
          value={`${ordered.length} Versi`}
          hint="Riwayat append-only (tidak pernah ditimpa)"
          icon={<History className="h-4 w-4" />}
        />
        <StatCard
          label="Nilai Batch Stok Tersisa"
          value={formatIDR(totalBatchValue)}
          hint={`${totalBatchUnits.toLocaleString("id-ID")} pcs tetap memakai cost batch masing-masing`}
          icon={<Layers className="h-4 w-4" />}
        />
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-border/70 pb-3.5">
          <CardTitle className="text-sm">Riwayat Lengkap Perubahan HPP</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Versi</TableHead>
                <TableHead>Basis Biaya</TableHead>
                <TableHead className="text-right">Previous HPP</TableHead>
                <TableHead className="text-right">New HPP</TableHead>
                <TableHead className="text-right">Selisih</TableHead>
                <TableHead>Effective Date</TableHead>
                <TableHead>Alasan Perubahan</TableHead>
                <TableHead>Updated By</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ordered.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={9}
                    className="py-10 text-center text-xs text-muted-foreground"
                  >
                    Belum ada riwayat HPP untuk SKU ini.
                  </TableCell>
                </TableRow>
              ) : (
                ordered.map((v, idx) => {
                  const prev = ordered[idx + 1];
                  const prevCost = prev ? Number(prev.unit_cost) : null;
                  const newCost = Number(v.unit_cost);
                  const diff = prevCost !== null ? newCost - prevCost : null;
                  const prof = v.profiles
                    ? Array.isArray(v.profiles)
                      ? v.profiles[0]
                      : v.profiles
                    : null;

                  return (
                    <TableRow key={v.id}>
                      <TableCell className="text-xs font-semibold tabular-nums">
                        v{v.version_no}
                        {v.is_current && (
                          <Badge variant="success" className="ml-1.5">
                            Aktif
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {COST_TYPE_LABELS[v.cost_type] ?? v.cost_type}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                        {prevCost !== null ? formatIDR(prevCost) : "-"}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {formatIDR(newCost)}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {diff === null ? (
                          <span className="text-muted-foreground">Initial</span>
                        ) : diff === 0 ? (
                          <span className="text-muted-foreground">Rp0</span>
                        ) : (
                          <span
                            className={
                              diff > 0
                                ? "text-destructive font-medium"
                                : "text-success font-medium"
                            }
                          >
                            {diff > 0 ? `+${formatIDR(diff)}` : formatIDR(diff)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatDate(v.effective_date)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-xs">
                        {v.change_reason}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {prof?.full_name ?? "Finance"}
                        <span className="block text-[10px] tabular-nums">
                          {formatDateTime(v.created_at)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            v.approval_status === "APPROVED"
                              ? "success"
                              : v.approval_status === "REJECTED"
                                ? "destructive"
                                : "warning"
                          }
                        >
                          {v.approval_status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

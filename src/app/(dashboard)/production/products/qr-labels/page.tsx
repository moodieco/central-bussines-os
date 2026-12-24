import { redirect } from "next/navigation";
import { createClient } from "@/lib/db/server";
import { requireAppAccess } from "@/lib/core/context";
import { QRLabelGenerator } from "@/components/qr/QRLabelGenerator";

export default async function ProductionQRLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ sku?: string }>;
}) {
  const ctx = await requireAppAccess("production");
  if (
    !ctx.permissions.includes("qr:print") &&
    !ctx.permissions.includes("product:write")
  ) {
    redirect("/production");
  }

  const { sku } = await searchParams;
  const supabase = await createClient();

  const { data } = await supabase
    .from("product_variants")
    .select("id, sku, color, size, products ( name )")
    .eq("is_active", true)
    .order("sku", { ascending: true });

  const variants = (data ?? []).map((row) => {
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    return {
      id: row.id,
      sku: row.sku,
      color: row.color,
      size: row.size,
      product_name: prod?.name ?? "Produk",
    };
  });

  return <QRLabelGenerator variants={variants} initialSku={sku} />;
}

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { QRLabelGenerator } from "@/components/qr/QRLabelGenerator";

export default async function QRLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ sku?: string }>;
}) {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "qr:print")) {
    redirect("/");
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

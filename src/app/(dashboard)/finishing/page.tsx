import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { FinishingManager } from "@/components/finishing/FinishingManager";

export default async function FinishingPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "finishing:manage")) {
    redirect("/");
  }

  const supabase = await createClient();
  const [{ data: variantsData }, { data: batchesData }] = await Promise.all([
    supabase
      .from("product_variants")
      .select("id, sku, color, size, products ( name )")
      .eq("is_active", true)
      .order("sku", { ascending: true }),
    supabase
      .from("finishing_batches")
      .select("*, product_variants ( sku, products ( name ) )")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const variants = (variantsData ?? []).map((v) => {
    const p = Array.isArray(v.products) ? v.products[0] : v.products;
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: p?.name ?? "Produk",
    };
  });

  const batches = (batchesData ?? []).map((b) => {
    const pv = Array.isArray(b.product_variants)
      ? b.product_variants[0]
      : b.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;
    return {
      id: b.id,
      batch_code: b.batch_code,
      total_qty: b.total_qty,
      completed_qty: b.completed_qty,
      rejected_qty: b.rejected_qty,
      status: b.status,
      notes: b.notes,
      created_at: b.created_at,
      sku: pv?.sku ?? "-",
      product_name: prod?.name ?? "Produk",
    };
  });

  return <FinishingManager variants={variants} initialBatches={batches} />;
}

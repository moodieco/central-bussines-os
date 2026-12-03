import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ValuationManager } from "@/components/finance/ValuationManager";

export default async function ValuationPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [variantsRes, batchesRes, cogsRes] = await Promise.all([
    admin
      .from("product_variants")
      .select("id, sku, color, size, products ( name )")
      .eq("is_active", true)
      .order("sku"),
    admin
      .from("inventory_batches")
      .select(
        "*, product_variants ( id, sku, color, size, products ( name ) )"
      )
      .order("received_at", { ascending: false })
      .limit(300),
    admin
      .from("inventory_cogs_issues")
      .select("*, product_variants ( sku ), inventory_batches ( batch_code )")
      .order("issued_at", { ascending: false })
      .limit(100),
  ]);

  const variants = (variantsRes.data ?? []).map((v) => {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: prod?.name ?? "",
    };
  });

  return (
    <ValuationManager
      variants={variants}
      batches={batchesRes.error ? [] : batchesRes.data ?? []}
      cogsIssues={cogsRes.error ? [] : cogsRes.data ?? []}
      canManage={ctx.permissions.includes("hpp:manage")}
      migrationReady={!batchesRes.error}
    />
  );
}

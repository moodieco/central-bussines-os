import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ValuationManager } from "@/components/finance/ValuationManager";

export const dynamic = "force-dynamic";

export default async function ValuationPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requireAppAccess("finance", "finance:read");
  const { tab } = await searchParams;
  const admin = createAdminClient();

  const [productsRes, variantsRes, batchesRes, cogsRes, hppRes] = await Promise.all([
    admin
      .from("products")
      .select("id, product_code, name, category, is_active")
      .eq("is_active", true)
      .order("name"),
    admin
      .from("product_variants")
      .select("id, product_id, sku, color, size, products ( id, name )")
      .eq("is_active", true)
      .order("sku"),
    admin
      .from("inventory_batches")
      .select("*, product_variants ( id, product_id, sku, color, size, products ( id, name, product_code ) )")
      .order("received_at", { ascending: true })
      .limit(500),
    admin
      .from("inventory_cogs_issues")
      .select("*, product_variants ( sku ), inventory_batches ( batch_code )")
      .order("issued_at", { ascending: false })
      .limit(100),
    admin
      .from("hpp_versions")
      .select("id, product_id, variant_id, version_no, unit_cost, effective_date, change_reason, is_current, created_at, product_variants ( product_id )")
      .order("version_no", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const variants = (variantsRes.data ?? []).map((v) => {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    return {
      id: v.id,
      product_id: v.product_id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: prod?.name ?? "",
    };
  });

  // Fallback resolve product_id from variant if hpp_versions.product_id isn't backfilled yet
  const hppVersions = (hppRes.error ? [] : hppRes.data ?? []).map((h) => {
    const pv = Array.isArray(h.product_variants) ? h.product_variants[0] : h.product_variants;
    return {
      id: h.id,
      product_id: h.product_id ?? pv?.product_id ?? null,
      version_no: h.version_no,
      unit_cost: Number(h.unit_cost),
      effective_date: h.effective_date,
      change_reason: h.change_reason,
      is_current: h.is_current,
      created_at: h.created_at,
    };
  });

  return (
    <ValuationManager
      initialTab={tab === "hpp" ? "hpp" : "valuation"}
      products={productsRes.data ?? []}
      variants={variants}
      batches={batchesRes.error ? [] : batchesRes.data ?? []}
      cogsIssues={cogsRes.error ? [] : cogsRes.data ?? []}
      hppVersions={hppVersions}
      canManage={ctx.permissions.includes("hpp:manage") || ctx.permissions.includes("finance:write")}
      migrationReady={!batchesRes.error}
    />
  );
}

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { HppManager } from "@/components/finance/HppManager";

export default async function HppPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [variantsRes, versionsRes] = await Promise.all([
    admin
      .from("product_variants")
      .select("id, sku, color, size, products ( name )")
      .eq("is_active", true)
      .order("sku"),
    admin
      .from("hpp_versions")
      .select(
        "*, product_variants ( id, sku, color, size, products ( name, product_code ) )"
      )
      .order("created_at", { ascending: false })
      .limit(300),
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
    <HppManager
      variants={variants}
      versions={versionsRes.error ? [] : versionsRes.data ?? []}
      canManage={ctx.permissions.includes("hpp:manage")}
      canApprove={ctx.permissions.includes("finance:approve")}
      migrationReady={!versionsRes.error}
    />
  );
}

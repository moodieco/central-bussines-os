import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { HppManager } from "@/components/finance/HppManager";

export default async function HppPage({
  searchParams,
}: {
  searchParams: Promise<{ variantId?: string }>;
}) {
  const ctx = await requireAppAccess("finance", "finance:read");
  const { variantId } = await searchParams;
  const admin = createAdminClient();

  const [variantsRes, versionsRes] = await Promise.all([
    admin
      .from("product_variants")
      .select(
        "id, sku, color, size, products!inner ( name, product_code, category, is_active )"
      )
      .eq("is_active", true)
      .eq("products.is_active", true)
      .order("sku"),
    admin
      .from("hpp_versions")
      .select(
        "*, profiles!hpp_versions_created_by_fkey ( full_name ), product_variants ( id, sku, color, size, products ( name, product_code, category ) )"
      )
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  let versionsData = versionsRes.error ? null : versionsRes.data;
  let migrationReady = !versionsRes.error;

  if (versionsRes.error && versionsRes.error.message.includes("created_by")) {
    const fallback = await admin
      .from("hpp_versions")
      .select(
        "*, product_variants ( id, sku, color, size, products ( name, product_code, category ) )"
      )
      .order("created_at", { ascending: false })
      .limit(500);
    versionsData = fallback.error ? [] : fallback.data;
    migrationReady = !fallback.error;
  }

  const variants = (variantsRes.data ?? []).map((v) => {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: prod?.name ?? "",
      product_code: prod?.product_code ?? "",
      category: prod?.category ?? null,
    };
  });

  return (
    <HppManager
      variants={variants}
      versions={versionsData ?? []}
      canManage={ctx.permissions.includes("hpp:manage")}
      canApprove={ctx.permissions.includes("finance:approve")}
      migrationReady={migrationReady}
      initialVariantId={variantId}
    />
  );
}

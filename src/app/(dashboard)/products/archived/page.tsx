import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { getUserPlatformContext } from "@/lib/core/context";
import {
  ArchivedProductsManager,
  type ArchivedProductRow,
} from "@/components/products/ArchivedProductsManager";

export default async function ArchivedProductsPage() {
  const profile = await requireUserProfile();
  const ctx = await getUserPlatformContext();
  const canWrite = ctx
    ? ctx.permissions.includes("product:write")
    : hasPermission(profile.role, "product:write");
  if (!canWrite) {
    redirect("/");
  }

  const supabase = await createClient();
  let rows: ArchivedProductRow[] = [];

  const { data, error } = await supabase
    .from("products")
    .select(
      `
      id,
      product_code,
      name,
      category,
      archived_at,
      archived_by_profile:profiles!products_archived_by_fkey ( full_name ),
      product_variants (
        id,
        inventory_balances ( available_qty )
      )
    `
    )
    .eq("is_active", false)
    .order("archived_at", { ascending: false });

  if (error) {
    const fallback = await supabase
      .from("products")
      .select(
        `
        id,
        product_code,
        name,
        category,
        updated_at,
        product_variants (
          id,
          inventory_balances ( available_qty )
        )
      `
      )
      .eq("is_active", false)
      .order("updated_at", { ascending: false });

    rows = (fallback.data ?? []).map((p) => {
      const variants = p.product_variants ?? [];
      const totalStock = variants.reduce((sum, v) => {
        const b = Array.isArray(v.inventory_balances)
          ? v.inventory_balances[0]
          : v.inventory_balances;
        return sum + (b?.available_qty ?? 0);
      }, 0);
      return {
        id: p.id,
        product_code: p.product_code,
        name: p.name,
        category: p.category,
        archived_at: p.updated_at,
        archived_by_name: null,
        variant_count: variants.length,
        total_stock: totalStock,
      };
    });
  } else {
    rows = (data ?? []).map((p) => {
      const variants = p.product_variants ?? [];
      const totalStock = variants.reduce((sum, v) => {
        const b = Array.isArray(v.inventory_balances)
          ? v.inventory_balances[0]
          : v.inventory_balances;
        return sum + (b?.available_qty ?? 0);
      }, 0);
      const archProf = Array.isArray(p.archived_by_profile)
        ? p.archived_by_profile[0]
        : p.archived_by_profile;
      return {
        id: p.id,
        product_code: p.product_code,
        name: p.name,
        category: p.category,
        archived_at: p.archived_at,
        archived_by_name: archProf?.full_name ?? null,
        variant_count: variants.length,
        total_stock: totalStock,
      };
    });
  }

  return <ArchivedProductsManager initialProducts={rows} />;
}

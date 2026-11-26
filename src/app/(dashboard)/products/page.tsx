import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { ProductsManager } from "@/components/products/ProductsManager";

export default async function ProductsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "product:write")) {
    redirect("/");
  }

  const supabase = await createClient();
  const { data: products } = await supabase
    .from("products")
    .select(
      `
      id,
      product_code,
      name,
      category,
      is_active,
      product_variants (
        id,
        sku,
        color,
        size,
        min_stock_threshold,
        is_active,
        inventory_balances ( available_qty )
      )
    `
    )
    .order("created_at", { ascending: false });

  return <ProductsManager initialProducts={products ?? []} />;
}

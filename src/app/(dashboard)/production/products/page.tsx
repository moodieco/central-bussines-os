import { createClient } from "@/lib/db/server";
import { requireAppAccess } from "@/lib/core/context";
import { ProductsManager } from "@/components/products/ProductsManager";

export default async function ProductionProductsPage() {
  await requireAppAccess("production", "product:write");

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
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  return <ProductsManager initialProducts={products ?? []} />;
}

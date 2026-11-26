import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { InventoryTable } from "@/components/inventory/InventoryTable";
import type { InventoryItem } from "@/types/domain";

export default async function InventoryPage() {
  await requireUserProfile();
  const supabase = await createClient();

  const { data } = await supabase
    .from("product_variants")
    .select(
      `
      id,
      sku,
      color,
      size,
      min_stock_threshold,
      is_active,
      products ( id, product_code, name, category ),
      inventory_balances ( available_qty, finishing_qty, updated_at )
    `
    )
    .eq("is_active", true)
    .order("sku", { ascending: true });

  const items: InventoryItem[] = (data ?? []).map((row) => {
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    const bal = Array.isArray(row.inventory_balances)
      ? row.inventory_balances[0]
      : row.inventory_balances;

    return {
      variant_id: row.id,
      sku: row.sku,
      color: row.color,
      size: row.size,
      min_stock_threshold: row.min_stock_threshold,
      is_active: row.is_active,
      available_qty: bal?.available_qty ?? 0,
      finishing_qty: bal?.finishing_qty ?? 0,
      updated_at: bal?.updated_at ?? "",
      product: {
        id: prod?.id ?? "",
        product_code: prod?.product_code ?? "",
        name: prod?.name ?? "Produk",
        category: prod?.category ?? null,
      },
    };
  });

  return <InventoryTable items={items} />;
}

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { StockInForm } from "@/components/stock-in/StockInForm";

export default async function StockInPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "stock_in:create")) {
    redirect("/");
  }

  const supabase = await createClient();

  const [{ data: variantsData }, { data: recentData }] = await Promise.all([
    supabase
      .from("product_variants")
      .select(
        "id, sku, color, size, products ( name ), inventory_balances ( available_qty )"
      )
      .eq("is_active", true)
      .order("sku", { ascending: true }),
    supabase
      .from("stock_in_transactions")
      .select(
        `
        id,
        reference_no,
        supplier_or_source,
        notes,
        created_at,
        profiles ( full_name ),
        stock_in_items (
          quantity,
          product_variants ( sku, products ( name ) )
        )
      `
      )
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const variants = (variantsData ?? []).map((v) => {
    const p = Array.isArray(v.products) ? v.products[0] : v.products;
    const b = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: p?.name ?? "Produk",
      available_qty: b?.available_qty ?? 0,
    };
  });

  const recentTransactions = (recentData ?? []).map((t) => {
    const prof = Array.isArray(t.profiles) ? t.profiles[0] : t.profiles;
    return {
      id: t.id,
      reference_no: t.reference_no,
      supplier_or_source: t.supplier_or_source,
      notes: t.notes,
      created_at: t.created_at,
      user_name: prof?.full_name ?? "-",
      items: (t.stock_in_items ?? []).map((it) => {
        const pv = Array.isArray(it.product_variants)
          ? it.product_variants[0]
          : it.product_variants;
        const prod = pv
          ? Array.isArray(pv.products)
            ? pv.products[0]
            : pv.products
          : null;
        return {
          sku: pv?.sku ?? "-",
          product_name: prod?.name ?? "Produk",
          quantity: it.quantity,
        };
      }),
    };
  });

  return (
    <StockInForm
      variants={variants}
      recentTransactions={recentTransactions}
    />
  );
}

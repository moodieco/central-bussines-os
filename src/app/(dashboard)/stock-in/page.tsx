import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { getUserPlatformContext } from "@/lib/core/context";
import { StockInForm } from "@/components/stock-in/StockInForm";

export default async function StockInPage() {
  const profile = await requireUserProfile();
  const ctx = await getUserPlatformContext();
  const canCreate = ctx
    ? ctx.permissions.includes("stock_in:create")
    : hasPermission(profile.role, "stock_in:create");
  if (!canCreate) {
    redirect("/");
  }

  const supabase = await createClient();
  const admin = createAdminClient();

  const [{ data: variantsData }, { data: recentData }, { data: hppData, error: hppErr }] =
    await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, sku, color, size, products!inner ( name, is_active ), inventory_balances ( available_qty )"
        )
        .eq("is_active", true)
        .eq("products.is_active", true)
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
      admin
        .from("hpp_versions")
        .select("variant_id, unit_cost, effective_date, created_at")
        .eq("approval_status", "APPROVED")
        .gt("unit_cost", 0)
        .order("effective_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

  const hppMap = new Map<string, number>();
  if (!hppErr) {
    for (const h of hppData ?? []) {
      if (!hppMap.has(h.variant_id)) {
        hppMap.set(h.variant_id, Number(h.unit_cost));
      }
    }
  }

  const variants = (variantsData ?? []).map((v) => {
    const p = Array.isArray(v.products) ? v.products[0] : v.products;
    const b = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;
    const latestHpp = hppErr ? null : (hppMap.get(v.id) ?? null);
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: p?.name ?? "Produk",
      available_qty: b?.available_qty ?? 0,
      has_hpp: hppErr ? true : latestHpp !== null && latestHpp > 0,
      latest_hpp: latestHpp,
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

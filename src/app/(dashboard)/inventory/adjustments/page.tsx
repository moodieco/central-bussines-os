import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { AdjustmentsManager } from "@/components/inventory/AdjustmentsManager";

export default async function AdjustmentsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "transactions:read")) {
    redirect("/");
  }

  const supabase = await createClient();
  const [{ data: variantsData }, { data: adjData }] = await Promise.all([
    supabase
      .from("product_variants")
      .select("id, sku, products ( name ), inventory_balances ( available_qty )")
      .eq("is_active", true)
      .order("sku", { ascending: true }),
    supabase
      .from("stock_adjustments")
      .select(
        `
        *,
        product_variants ( sku, products ( name ) ),
        requester:profiles!stock_adjustments_requested_by_fkey ( full_name )
      `
      )
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const variants = (variantsData ?? []).map((v) => {
    const p = Array.isArray(v.products) ? v.products[0] : v.products;
    const b = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;
    return {
      id: v.id,
      sku: v.sku,
      product_name: p?.name ?? "Produk",
      available_qty: b?.available_qty ?? 0,
    };
  });

  const adjustments = (adjData ?? []).map((a) => {
    const pv = Array.isArray(a.product_variants)
      ? a.product_variants[0]
      : a.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;
    const req = Array.isArray(a.requester) ? a.requester[0] : a.requester;
    return {
      id: a.id,
      adjustment_code: a.adjustment_code,
      sku: pv?.sku ?? "-",
      product_name: prod?.name ?? "Produk",
      system_qty: a.system_qty,
      physical_qty: a.physical_qty,
      quantity_delta: a.quantity_delta,
      reason: a.reason,
      status: a.status,
      requester_name: req?.full_name ?? "-",
      created_at: a.created_at,
    };
  });

  return (
    <AdjustmentsManager
      variants={variants}
      initialAdjustments={adjustments}
      canApprove={profile.role === "owner" || profile.role === "admin"}
    />
  );
}

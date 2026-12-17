import { createClient } from "@/lib/supabase/server";
import { requireAppAccess } from "@/lib/core/context";
import { RequestsManager } from "@/components/requests/RequestsManager";

export default async function RequestsPage() {
  const ctx = await requireAppAccess("warehouse", "inventory:read");
  const profile = ctx.profile;
  const supabase = await createClient();

  const [{ data: variantsData }, { data: reqData }] = await Promise.all([
    supabase
      .from("product_variants")
      .select("id, sku, products ( name ), inventory_balances ( available_qty )")
      .eq("is_active", true)
      .order("sku", { ascending: true }),
    supabase
      .from("marketing_requests")
      .select(
        `
        *,
        product_variants ( sku, products ( name ) ),
        requester:profiles!marketing_requests_requested_by_fkey ( full_name )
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

  const requests = (reqData ?? []).map((r) => {
    const pv = Array.isArray(r.product_variants)
      ? r.product_variants[0]
      : r.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;
    const req = Array.isArray(r.requester) ? r.requester[0] : r.requester;
    return {
      id: r.id,
      request_code: r.request_code,
      sku: pv?.sku ?? "-",
      product_name: prod?.name ?? "Produk",
      quantity: r.quantity,
      purpose: r.purpose,
      status: r.status,
      requester_name: req?.full_name ?? "-",
      created_at: r.created_at,
    };
  });

  return (
    <RequestsManager
      variants={variants}
      initialRequests={requests}
      canCreate={ctx.permissions.includes("requests:create")}
      canManageStatus={
        ctx.permissions.includes("stock_in:create") ||
        ctx.permissions.includes("product:write") ||
        ["owner", "super_manager", "super_admin", "admin", "manager_warehouse", "warehouse"].includes(
          profile.role
        )
      }
    />
  );
}

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { StockInModeWrapper } from "@/components/stock-in/StockInModeWrapper";
import type { WarehousePoRow } from "@/components/stock-in/WarehouseProductionReceivingTable";

export default async function StockInPage() {
  const ctx = await requireAppAccess("warehouse", "stock_in:create");
  const canViewHpp =
    ctx.accessibleApps.some((a) => a.key === "finance") &&
    (ctx.permissions.includes("hpp:manage") || ctx.permissions.includes("finance:read"));

  const supabase = await createClient();
  const admin = createAdminClient();

  const [{ data: variantsData }, { data: recentData }, { data: hppData, error: hppErr }] =
    await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, product_id, sku, color, size, products!inner ( name, is_active ), inventory_balances ( available_qty )"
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
        .select("product_id, variant_id, unit_cost, effective_date, created_at")
        .in("approval_status", ["approved", "APPROVED"])
        .gt("unit_cost", 0)
        .order("effective_date", { ascending: false })
        .order("created_at", { ascending: false }),
    ]);

  const [{ data: poData }, { data: vendorRows }] = await Promise.all([
    admin
      .from("production_orders")
      .select(
        `
      id, po_number, order_date, status, target_qty, vendor_id, good_received_qty, defect_qty, shortage_qty,
      production_order_items (*)
    `
      )
      .neq("status", "CANCELLED")
      .order("created_at", { ascending: false })
      .limit(50),
    admin.from("production_vendors").select("id, name"),
  ]);

  const vendorNameMap = new Map((vendorRows ?? []).map((v) => [v.id, v.name]));

  const productionOrders: WarehousePoRow[] = (poData ?? []).map((po) => {
    const vName = po.vendor_id ? vendorNameMap.get(po.vendor_id) : undefined;
    return {
      id: po.id,
      po_number: po.po_number,
      order_date: po.order_date,
      status: po.status,
      target_qty: Number(po.target_qty ?? 0),
      good_received_qty: Number(po.good_received_qty ?? 0),
      defect_qty: Number(po.defect_qty ?? 0),
      shortage_qty: Number(po.shortage_qty ?? 0),
      vendor_name: vName ?? "-",
      items: ((po.production_order_items ?? []) as Array<Record<string, unknown>>).map((it) => ({
        id: String(it.id),
        sku: String(it.sku ?? "-"),
        product_name: String(it.product_name ?? "Produk"),
        color: String(it.color ?? "-"),
        size: String(it.size ?? "-"),
        target_qty: Number(it.target_qty ?? 0),
        cmt_dispatched_qty: Number(it.cmt_dispatched_qty ?? 0),
        good_received_qty: Number(it.good_received_qty ?? 0),
        defect_qty: Number(it.defect_qty ?? 0),
        shortage_qty: Number(it.shortage_qty ?? 0),
      })),
    };
  });

  const hppVariantMap = new Map<string, number>();
  const hppProductMap = new Map<string, number>();
  if (!hppErr) {
    for (const h of hppData ?? []) {
      const pid = (h as { product_id?: string | null }).product_id;
      if (pid && !hppProductMap.has(pid)) {
        hppProductMap.set(pid, Number(h.unit_cost));
      }
      if (h.variant_id && !hppVariantMap.has(h.variant_id)) {
        hppVariantMap.set(h.variant_id, Number(h.unit_cost));
      }
    }
  }

  const variants = (variantsData ?? []).map((v) => {
    const p = Array.isArray(v.products) ? v.products[0] : v.products;
    const b = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;
    const latestHpp = hppErr
      ? null
      : (hppProductMap.get(v.product_id) ?? hppVariantMap.get(v.id) ?? null);
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: p?.name ?? "Produk",
      available_qty: b?.available_qty ?? 0,
      has_hpp: hppErr ? true : latestHpp !== null && latestHpp > 0,
      latest_hpp: canViewHpp ? latestHpp : null,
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
    <StockInModeWrapper
      orders={productionOrders}
      variants={variants}
      recentTransactions={recentTransactions}
      canViewHpp={canViewHpp}
    />
  );
}

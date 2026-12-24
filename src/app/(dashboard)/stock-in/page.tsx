import { createClient, createAdminClient } from "@/lib/db/server";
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

  const [{ data: poData }, { data: vendorRows }, { data: allocRows, error: allocErr }] = await Promise.all([
    admin
      .from("production_orders")
      .select(
        `
      id, po_number, order_date, status, target_qty, cut_completed_qty, cmt_dispatched_qty, vendor_id, good_received_qty, defect_qty, shortage_qty,
      production_order_items (*)
    `
      )
      .in("status", [
        "CUTTING_COMPLETED",
        "CMT_PENDING_VERIFY",
        "SENT_TO_VENDOR",
        "IN_PRODUCTION",
        "PARTIALLY_COMPLETED",
        "COMPLETED",
        "PARTIALLY_RECEIVED",
        "RECEIVED_BY_WAREHOUSE",
      ])
      .order("created_at", { ascending: false })
      .limit(80),
    admin.from("production_vendors").select("id, name"),
    admin
      .from("production_sewing_allocations")
      .select("id, production_order_id, production_order_item_id, vendor_id, allocated_qty, good_received_qty, defect_qty, shortage_qty"),
  ]);

  const vendorNameMap = new Map((vendorRows ?? []).map((v) => [v.id, v.name]));
  const allocByPo = new Map<string, Array<Record<string, unknown>>>();
  if (!allocErr) {
    for (const a of allocRows ?? []) {
      const list = allocByPo.get(a.production_order_id) ?? [];
      list.push(a as Record<string, unknown>);
      allocByPo.set(a.production_order_id, list);
    }
  }

  // Spec §5.1: Only show POs where cutting is completed AND pieces are allocated to sewing vendors
  const productionOrders: WarehousePoRow[] = (poData ?? [])
    .filter((po) => {
      const hasCut = Number(po.cut_completed_qty ?? 0) > 0 || Number(po.target_qty ?? 0) > 0;
      const hasAlloc = (allocByPo.get(po.id)?.length ?? 0) > 0 || Number(po.cmt_dispatched_qty ?? 0) > 0;
      return hasCut && hasAlloc;
    })
    .map((po) => {
      const poItems = (po.production_order_items ?? []) as Array<Record<string, unknown>>;
      const poItemMap = new Map(poItems.map((it) => [String(it.id), it]));
      const poAllocs = (allocByPo.get(po.id) ?? []).map((a) => {
        const it = poItemMap.get(String(a.production_order_item_id));
        const vId = String(a.vendor_id);
        return {
          id: String(a.id),
          production_order_item_id: String(a.production_order_item_id),
          vendor_id: vId,
          vendor_name: vendorNameMap.get(vId) ?? "-",
          sku: String(it?.sku ?? "-"),
          product_name: String(it?.product_name ?? "Produk"),
          color: String(it?.color ?? "-"),
          size: String(it?.size ?? "-"),
          allocated_qty: Number(a.allocated_qty ?? 0),
          good_received_qty: Number(a.good_received_qty ?? 0),
          defect_qty: Number(a.defect_qty ?? 0),
          shortage_qty: Number(a.shortage_qty ?? 0),
        };
      });

      const sewingVendorNames = Array.from(new Set(poAllocs.map((a) => a.vendor_name).filter((n) => n !== "-")));
      const vName =
        sewingVendorNames.length > 0
          ? sewingVendorNames.join(", ")
          : po.vendor_id
          ? vendorNameMap.get(po.vendor_id)
          : undefined;

      return {
        id: po.id,
        po_number: po.po_number,
        order_date: po.order_date,
        status: po.status,
        target_qty: Math.max(Number(po.cmt_dispatched_qty ?? 0), Number(po.cut_completed_qty ?? 0), Number(po.target_qty ?? 0)),
        good_received_qty: Number(po.good_received_qty ?? 0),
        defect_qty: Number(po.defect_qty ?? 0),
        shortage_qty: Number(po.shortage_qty ?? 0),
        vendor_name: vName ?? "-",
        allocations: poAllocs,
        items: poItems.map((it) => ({
          id: String(it.id),
          sku: String(it.sku ?? "-"),
          product_name: String(it.product_name ?? "Produk"),
          color: String(it.color ?? "-"),
          size: String(it.size ?? "-"),
          target_qty: Math.max(Number(it.cmt_dispatched_qty ?? 0), Number(it.cut_completed_qty ?? 0), Number(it.target_qty ?? 0)),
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
      items: (t.stock_in_items ?? []).map((it: { quantity: number; product_variants?: { sku?: string; products?: { name?: string } | Array<{ name?: string }> } | Array<{ sku?: string; products?: { name?: string } | Array<{ name?: string }> }> }) => {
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

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import {
  SalesReconciliationView,
  type ReconciliationRow,
} from "@/components/sales/SalesReconciliationView";

export default async function SalesReconciliationPage() {
  await requireAppAccess("sales", "sales.reconciliation.view");
  const admin = createAdminClient();

  const [ordersRes, movRes, returnsRes] = await Promise.all([
    admin
      .from("sales_orders")
      .select(
        "id, order_status, warehouse_reference_no, sales_order_items ( variant_id, sku, product_name, quantity )"
      )
      .neq("order_status", "CANCELLED"),
    admin
      .from("stock_movements")
      .select(
        "id, variant_id, type, movement_category, sales_order_id, quantity_delta, product_variants ( sku, products ( name ) )"
      )
      .eq("type", "OUT"),
    admin.from("sales_returns").select("variant_id, quantity"),
  ]);

  const map = new Map<string, ReconciliationRow>();
  const nonSalesBreakdown: Record<string, number> = {};
  let unmatchedOutboundCount = 0;
  let salesWithoutOutboundCount = 0;

  for (const o of ordersRes.error ? [] : ordersRes.data ?? []) {
    if (!o.warehouse_reference_no) salesWithoutOutboundCount++;
    for (const it of o.sales_order_items ?? []) {
      const existing = map.get(it.variant_id) ?? {
        variant_id: it.variant_id,
        sku: it.sku,
        product_name: it.product_name,
        sales_units: 0,
        warehouse_outbound_units: 0,
        returned_units: 0,
        non_sales_outbound_units: 0,
        difference: 0,
        status: "MATCHED" as const,
      };
      existing.sales_units += Number(it.quantity || 0);
      map.set(it.variant_id, existing);
    }
  }

  for (const m of movRes.error ? [] : movRes.data ?? []) {
    const qty = Math.abs(Number(m.quantity_delta || 0));
    const category = (m as { movement_category?: string }).movement_category ?? "SALES";

    if (category !== "SALES") {
      nonSalesBreakdown[category] = (nonSalesBreakdown[category] ?? 0) + qty;
      continue;
    }

    if (!(m as { sales_order_id?: string | null }).sales_order_id) {
      unmatchedOutboundCount++;
    }

    const pv = Array.isArray(m.product_variants)
      ? m.product_variants[0]
      : m.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;

    const existing = map.get(m.variant_id) ?? {
      variant_id: m.variant_id,
      sku: pv?.sku ?? "-",
      product_name: prod?.name ?? "Produk",
      sales_units: 0,
      warehouse_outbound_units: 0,
      returned_units: 0,
      non_sales_outbound_units: 0,
      difference: 0,
      status: "MATCHED" as const,
    };
    existing.warehouse_outbound_units += qty;
    map.set(m.variant_id, existing);
  }

  for (const r of returnsRes.error ? [] : returnsRes.data ?? []) {
    const existing = map.get(r.variant_id);
    if (existing) {
      existing.returned_units += Number(r.quantity || 0);
    }
  }

  const rows: ReconciliationRow[] = Array.from(map.values()).map((r) => {
    const diff = r.sales_units - r.warehouse_outbound_units;
    return {
      ...r,
      difference: diff,
      status: diff === 0 ? "MATCHED" : "REQUIRES_INVESTIGATION",
    };
  });

  return (
    <SalesReconciliationView
      rows={rows}
      unmatchedOutboundCount={unmatchedOutboundCount}
      salesWithoutOutboundCount={salesWithoutOutboundCount}
      nonSalesBreakdown={nonSalesBreakdown}
    />
  );
}

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PaginationBar } from "@/components/kit/pagination-bar";
import { SalesTransactionsManager } from "@/components/sales/SalesTransactionsManager";

export default async function SalesTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const ctx = await requireAppAccess("sales", "sales.view");
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();

  const [variantsRes, accountsRes, ordersRes] = await Promise.all([
    admin
      .from("product_variants")
      .select(
        "id, sku, color, size, products!inner ( name, is_active ), inventory_balances ( available_qty )"
      )
      .eq("is_active", true)
      .eq("products.is_active", true)
      .order("sku"),
    admin
      .from("finance_accounts")
      .select("id, name")
      .eq("is_active", true)
      .order("name"),
    admin
      .from("sales_orders")
      .select(
        "id, order_no, customer_name, customer_contact, channel, order_date, subtotal, discount_amount, total_amount, total_cogs, payment_status, payment_method, order_status, warehouse_reference_no, notes, created_at, sales_order_items ( sku, product_name, quantity, unit_price )",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(from, to),
  ]);

  const variants = (variantsRes.data ?? []).map((v) => {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    const bal = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;
    return {
      id: v.id,
      sku: v.sku,
      color: v.color,
      size: v.size,
      product_name: prod?.name ?? "Produk",
      available_qty: bal?.available_qty ?? 0,
    };
  });

  const migrationReady = !ordersRes.error;

  return (
    <div className="space-y-4">
      <SalesTransactionsManager
        variants={variants}
        accounts={accountsRes.error ? [] : accountsRes.data ?? []}
        orders={migrationReady ? ordersRes.data ?? [] : []}
        canCreate={ctx.permissions.includes("sales.transaction.create")}
        canCancel={ctx.permissions.includes("sales.transaction.cancel")}
        canDiscount={ctx.permissions.includes("sales.discount.manage")}
        migrationReady={migrationReady}
      />
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={ordersRes.count ?? (ordersRes.data?.length ?? 0)}
          basePath="/sales/transactions"
        />
      </div>
    </div>
  );
}

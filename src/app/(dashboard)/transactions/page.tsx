import { createClient } from "@/lib/supabase/server";
import { requireAppAccess } from "@/lib/core/context";
import { PaginationBar } from "@/components/kit/pagination-bar";
import {
  TransactionsTable,
  type TransactionRow,
} from "@/components/transactions/TransactionsTable";

export const dynamic = "force-dynamic";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; type?: string; search?: string }>;
}) {
  await requireAppAccess("warehouse", "transactions:read");

  const { page: pageParam, type: typeParam, search: searchParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const typeFilter = (typeParam ?? "ALL").toUpperCase();
  const searchQuery = (searchParam ?? "").trim();
  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const supabase = await createClient();
  let query = supabase
    .from("stock_movements")
    .select(
      `
      id,
      movement_code,
      type,
      quantity_delta,
      stock_before,
      stock_after,
      reference_type,
      notes,
      created_at,
      product_variants ( sku, color, size, products ( name ) ),
      profiles ( full_name ),
      outbound_sessions ( session_code )
    `,
      { count: "exact" }
    )
    .order("created_at", { ascending: false });

  if (["IN", "OUT", "ADJUSTMENT"].includes(typeFilter)) {
    query = query.eq("type", typeFilter);
  }
  if (searchQuery) {
    query = query.or(`movement_code.ilike.%${searchQuery}%,notes.ilike.%${searchQuery}%`);
  }

  const { data, count } = await query.range(from, to);

  const rows: TransactionRow[] = (data ?? []).map((m) => {
    const pv = Array.isArray(m.product_variants)
      ? m.product_variants[0]
      : m.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;
    const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
    const sess = Array.isArray(m.outbound_sessions)
      ? m.outbound_sessions[0]
      : m.outbound_sessions;

    return {
      id: m.id,
      movement_code: m.movement_code,
      type: m.type,
      quantity_delta: m.quantity_delta,
      stock_before: m.stock_before,
      stock_after: m.stock_after,
      reference_type: m.reference_type,
      notes: m.notes,
      created_at: m.created_at,
      sku: pv?.sku ?? "-",
      product_name: prod?.name ?? "Produk",
      variant_label: pv ? `${pv.color} / ${pv.size}` : "-",
      user_name: prof?.full_name ?? "-",
      session_code: sess?.session_code ?? null,
    };
  });

  const extraParams = new URLSearchParams();
  if (typeFilter && typeFilter !== "ALL") extraParams.set("type", typeFilter);
  if (searchQuery) extraParams.set("search", searchQuery);
  const qs = extraParams.toString();

  return (
    <div className="space-y-4">
      <TransactionsTable
        rows={rows}
        initialType={typeFilter}
        initialSearch={searchQuery}
      />
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={count ?? rows.length}
          basePath={qs ? `/transactions?${qs}` : "/transactions"}
        />
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import {
  TransactionsTable,
  type TransactionRow,
} from "@/components/transactions/TransactionsTable";

export default async function TransactionsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "transactions:read")) {
    redirect("/");
  }

  const supabase = await createClient();
  const { data } = await supabase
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
    `
    )
    .order("created_at", { ascending: false })
    .limit(150);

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

  return <TransactionsTable rows={rows} />;
}

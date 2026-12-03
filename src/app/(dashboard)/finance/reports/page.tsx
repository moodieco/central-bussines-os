import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { FinanceReportsManager } from "@/components/finance/FinanceReportsManager";

export default async function FinanceReportsPage() {
  await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [txRes, batchesRes, hppRes] = await Promise.all([
    admin
      .from("finance_transactions")
      .select("transaction_code, transaction_date, type, category, amount, approval_status")
      .order("transaction_date", { ascending: false })
      .limit(300),
    admin
      .from("inventory_batches")
      .select("batch_code, source_type, remaining_qty, unit_cost, product_variants ( sku )")
      .order("received_at", { ascending: false })
      .limit(300),
    admin
      .from("hpp_versions")
      .select("version_no, cost_type, unit_cost, effective_date, change_reason, product_variants ( sku )")
      .order("created_at", { ascending: false })
      .limit(300),
  ]);

  const batches = (batchesRes.data ?? []).map((b) => {
    const pv = Array.isArray(b.product_variants)
      ? b.product_variants[0]
      : b.product_variants;
    return {
      batch_code: b.batch_code,
      sku: pv?.sku ?? "-",
      source_type: b.source_type,
      remaining_qty: b.remaining_qty,
      unit_cost: b.unit_cost,
    };
  });

  const hppHistory = (hppRes.data ?? []).map((h) => {
    const pv = Array.isArray(h.product_variants)
      ? h.product_variants[0]
      : h.product_variants;
    return {
      sku: pv?.sku ?? "-",
      version_no: h.version_no,
      cost_type: h.cost_type,
      unit_cost: h.unit_cost,
      effective_date: h.effective_date,
      change_reason: h.change_reason,
    };
  });

  return (
    <FinanceReportsManager
      transactions={txRes.error ? [] : txRes.data ?? []}
      batches={batchesRes.error ? [] : batches}
      hppHistory={hppRes.error ? [] : hppHistory}
    />
  );
}

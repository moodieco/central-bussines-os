import { createAdminClient } from "@/lib/supabase/admin";

export type CostingMethod = "FIFO" | "WEIGHTED_AVERAGE" | "SPECIFIC_ID";

export async function recordBatchReceipt(params: {
  variantId: string;
  qty: number;
  unitCost?: number | null;
  costBasis?:
    | "standard_hpp"
    | "actual_purchase_cost"
    | "actual_production_cost"
    | "carrying_cost";
  sourceType: "opening_balance" | "stock_in" | "production" | "adjustment";
  sourceReferenceId?: string | null;
  hppVersionId?: string | null;
  userId?: string | null;
  notes?: string | null;
}) {
  if (params.qty <= 0) return null;
  try {
    const admin = createAdminClient();
    let resolvedCost = params.unitCost ?? null;
    let resolvedHppId = params.hppVersionId ?? null;
    let resolvedBasis = params.costBasis ?? "standard_hpp";

    if (resolvedCost === null) {
      const { data: currentHpp, error: hppErr } = await admin
        .from("hpp_versions")
        .select("id, unit_cost, cost_type")
        .eq("variant_id", params.variantId)
        .eq("is_current", true)
        .eq("approval_status", "approved")
        .order("version_no", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (hppErr) return null; // Table may not exist yet before 0011 migration
      if (currentHpp) {
        resolvedCost = Number(currentHpp.unit_cost);
        resolvedHppId = currentHpp.id;
        resolvedBasis = currentHpp.cost_type as typeof resolvedBasis;
      } else {
        resolvedCost = 0;
      }
    }

    const batchCode = `BCH-${Date.now().toString().slice(-7)}-${Math.random()
      .toString(36)
      .slice(2, 5)
      .toUpperCase()}`;

    const { data, error } = await admin
      .from("inventory_batches")
      .insert({
        batch_code: batchCode,
        variant_id: params.variantId,
        source_type: params.sourceType,
        source_reference_id: params.sourceReferenceId ?? null,
        cost_basis: resolvedBasis,
        hpp_version_id: resolvedHppId,
        initial_qty: params.qty,
        remaining_qty: params.qty,
        unit_cost: resolvedCost,
        notes: params.notes ?? null,
        created_by: params.userId ?? null,
      })
      .select("*")
      .single();

    if (error) return null;
    return data;
  } catch {
    return null;
  }
}

export async function consumeInventoryBatches(params: {
  variantId: string;
  qtyOut: number;
  method?: CostingMethod;
  movementReference?: string | null;
  specificBatchId?: string | null;
  userId?: string | null;
}) {
  if (params.qtyOut <= 0) return { totalCogs: 0, issues: [] };
  try {
    const admin = createAdminClient();
    const method: CostingMethod = params.method ?? "FIFO";

    const query = admin
      .from("inventory_batches")
      .select("*")
      .eq("variant_id", params.variantId)
      .gt("remaining_qty", 0)
      .order("received_at", { ascending: true });

    const { data: batches, error } =
      method === "SPECIFIC_ID" && params.specificBatchId
        ? await admin
            .from("inventory_batches")
            .select("*")
            .eq("id", params.specificBatchId)
            .gt("remaining_qty", 0)
        : await query;

    if (error || !batches || batches.length === 0) {
      return { totalCogs: 0, issues: [] };
    }

    const totalAvail = batches.reduce((s, b) => s + Number(b.remaining_qty), 0);
    const totalVal = batches.reduce(
      (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
      0
    );
    const weightedAvgCost = totalAvail > 0 ? totalVal / totalAvail : 0;

    let remainingToIssue = params.qtyOut;
    let totalCogs = 0;
    const issues: unknown[] = [];

    for (const batch of batches) {
      if (remainingToIssue <= 0) break;
      const take = Math.min(remainingToIssue, Number(batch.remaining_qty));
      const effectiveUnitCost =
        method === "WEIGHTED_AVERAGE"
          ? Number(weightedAvgCost.toFixed(2))
          : Number(batch.unit_cost);
      const lineTotal = Number((take * effectiveUnitCost).toFixed(2));

      await admin
        .from("inventory_batches")
        .update({ remaining_qty: Number(batch.remaining_qty) - take })
        .eq("id", batch.id);

      const { data: issueRow } = await admin
        .from("inventory_cogs_issues")
        .insert({
          variant_id: params.variantId,
          batch_id: batch.id,
          movement_reference: params.movementReference ?? null,
          costing_method: method,
          qty_issued: take,
          unit_cost: effectiveUnitCost,
          total_cost: lineTotal,
          created_by: params.userId ?? null,
        })
        .select("*")
        .single();

      if (issueRow) issues.push(issueRow);
      totalCogs += lineTotal;
      remainingToIssue -= take;
    }

    return { totalCogs, issues };
  } catch {
    return { totalCogs: 0, issues: [] };
  }
}

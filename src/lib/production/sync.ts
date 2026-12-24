import type { createAdminClient } from "@/lib/db/server";

type AdminClient = ReturnType<typeof createAdminClient>;

export interface SyncablePoItem {
  estimated_fabric_qty?: number | null;
  target_qty?: number | null;
  cut_completed_qty?: number | null;
  cmt_dispatched_qty?: number | null;
  completed_sewing_qty?: number | null;
  good_received_qty?: number | null;
  defect_qty?: number | null;
  shortage_qty?: number | null;
}

export interface SyncableAllocation {
  production_order_item_id: string;
  vendor_id: string;
  allocated_qty?: number | null;
  good_received_qty?: number | null;
  defect_qty?: number | null;
  shortage_qty?: number | null;
}

export interface SyncedPoMetrics {
  rollTotal: number;
  cutTotal: number;
  targetTotal: number;
  allocatedTotal: number;
  unallocatedTotal: number;
  completedSewingTotal: number;
  goodTotal: number;
  defectTotal: number;
  shortageTotal: number;
  receivedTotal: number;
  inProductionTotal: number;
  denom: number;
  remaining: number;
  pct: number;
  allAllocDone: boolean;
  allItemsDone: boolean;
}

/**
 * Single source of truth for deriving PO-level totals from its items & sewing allocations.
 * Never trusts stale header columns when child item rows exist.
 */
export function computePoMetricsFromChildren(
  items: SyncablePoItem[],
  allocations: SyncableAllocation[] = [],
  headerFallback?: Partial<{
    estimated_fabric_qty: number;
    cutting_sent_fabric_qty: number;
    dispatched_fabric_qty: number;
    target_qty: number;
    cut_completed_qty: number;
    cmt_dispatched_qty: number;
    completed_sewing_qty: number;
    good_received_qty: number;
    defect_qty: number;
    shortage_qty: number;
    in_production_qty: number;
  }>
): SyncedPoMetrics {
  if (items.length === 0) {
    const cutTotal = Number(headerFallback?.cut_completed_qty ?? 0);
    const allocatedTotal = Number(headerFallback?.cmt_dispatched_qty ?? 0);
    const targetTotal = Math.max(cutTotal, Number(headerFallback?.target_qty ?? 0));
    const goodTotal = Number(headerFallback?.good_received_qty ?? 0);
    const defectTotal = Number(headerFallback?.defect_qty ?? 0);
    const shortageTotal = Number(headerFallback?.shortage_qty ?? 0);
    const receivedTotal = goodTotal + defectTotal + shortageTotal;
    const denom = Math.max(cutTotal, allocatedTotal, targetTotal);
    const remaining = Math.max(0, denom - receivedTotal);
    const rollTotal =
      Number(headerFallback?.cutting_sent_fabric_qty ?? 0) ||
      Number(headerFallback?.dispatched_fabric_qty ?? 0) ||
      Number(headerFallback?.estimated_fabric_qty ?? 0);
    return {
      rollTotal,
      cutTotal,
      targetTotal,
      allocatedTotal,
      unallocatedTotal: Math.max(0, cutTotal - allocatedTotal),
      completedSewingTotal: Number(headerFallback?.completed_sewing_qty ?? 0),
      goodTotal,
      defectTotal,
      shortageTotal,
      receivedTotal,
      inProductionTotal: Math.max(0, allocatedTotal - receivedTotal),
      denom,
      remaining,
      pct: denom > 0 ? Math.min(100, Math.round((receivedTotal / denom) * 100)) : 0,
      allAllocDone: false,
      allItemsDone: denom > 0 && receivedTotal >= denom,
    };
  }

  const allocByItem = new Map<string, number>();
  for (const al of allocations) {
    const prev = allocByItem.get(al.production_order_item_id) ?? 0;
    allocByItem.set(al.production_order_item_id, prev + Number(al.allocated_qty ?? 0));
  }

  let rollTotal = 0;
  let cutTotal = 0;
  let targetRawTotal = 0;
  let allocatedTotal = 0;
  let completedSewingTotal = 0;
  let goodTotal = 0;
  let defectTotal = 0;
  let shortageTotal = 0;

  for (const it of items) {
    const itemId = (it as { id?: string }).id;
    const itemRoll = Number(it.estimated_fabric_qty ?? 0);
    const itemCut = Number(it.cut_completed_qty ?? 0);
    const itemTarget = Number(it.target_qty ?? 0);
    const itemAlloc =
      itemId && allocations.length > 0
        ? (allocByItem.get(itemId) ?? 0)
        : Number(it.cmt_dispatched_qty ?? 0);
    const itemCompletedSewing = Number(it.completed_sewing_qty ?? 0);
    const itemGood = Number(it.good_received_qty ?? 0);
    const itemDefect = Number(it.defect_qty ?? 0);
    const itemShortage = Number(it.shortage_qty ?? 0);

    rollTotal += itemRoll;
    cutTotal += itemCut;
    targetRawTotal += itemTarget;
    allocatedTotal += itemAlloc;
    completedSewingTotal += itemCompletedSewing;
    goodTotal += itemGood;
    defectTotal += itemDefect;
    shortageTotal += itemShortage;
  }

  const targetTotal = cutTotal > 0 ? cutTotal : targetRawTotal;
  const denom = Math.max(cutTotal, allocatedTotal, targetTotal);
  const receivedTotal = goodTotal + defectTotal + shortageTotal;
  const unallocatedTotal = Math.max(0, cutTotal - allocatedTotal);
  const remaining = Math.max(0, denom - receivedTotal);
  const pct = denom > 0 ? Math.min(100, Math.round((receivedTotal / denom) * 100)) : 0;

  const allAllocDone =
    allocations.length > 0 &&
    allocations.every(
      (a) =>
        Number(a.good_received_qty ?? 0) +
          Number(a.defect_qty ?? 0) +
          Number(a.shortage_qty ?? 0) >=
        Number(a.allocated_qty ?? 0)
    );

  const allItemsDone = denom > 0 && receivedTotal >= denom && unallocatedTotal === 0;
  const inProductionTotal = Math.max(0, allocatedTotal - receivedTotal);

  return {
    rollTotal: rollTotal > 0 ? rollTotal : Number(headerFallback?.estimated_fabric_qty ?? 0),
    cutTotal,
    targetTotal,
    allocatedTotal,
    unallocatedTotal,
    completedSewingTotal,
    goodTotal,
    defectTotal,
    shortageTotal,
    receivedTotal,
    inProductionTotal,
    denom,
    remaining,
    pct,
    allAllocDone,
    allItemsDone,
  };
}

export function derivePoStatusFromMetrics(params: {
  currentStatus: string;
  hasFinalizedCutting: boolean;
  hasVerifiedCuttingDispatch: boolean;
  hasPendingCuttingDispatch: boolean;
  hasAllocations: boolean;
  metrics: SyncedPoMetrics;
}): string {
  const { currentStatus, hasFinalizedCutting, hasVerifiedCuttingDispatch, hasPendingCuttingDispatch, hasAllocations, metrics } = params;
  if (currentStatus === "CANCELLED") return "CANCELLED";

  if (metrics.denom > 0 && metrics.receivedTotal >= metrics.denom && metrics.unallocatedTotal === 0 && (!hasAllocations || metrics.allAllocDone)) {
    return "RECEIVED_BY_WAREHOUSE";
  }
  if (metrics.receivedTotal > 0) {
    return "PARTIALLY_RECEIVED";
  }
  if (metrics.allocatedTotal > 0 || hasAllocations) {
    return "IN_PRODUCTION";
  }
  if (hasFinalizedCutting || metrics.cutTotal > 0) {
    return "CUTTING_COMPLETED";
  }
  if (hasVerifiedCuttingDispatch || currentStatus === "IN_CUTTING") {
    return "IN_CUTTING";
  }
  if (hasPendingCuttingDispatch || currentStatus === "CUTTING_PENDING_VERIFY") {
    return "CUTTING_PENDING_VERIFY";
  }
  if (["APPROVED", "MATERIAL_PREP", "READY_TO_SEND"].includes(currentStatus)) {
    return currentStatus;
  }
  return "READY_TO_SEND";
}

/**
 * Re-synchronizes production_order_items.cmt_dispatched_qty and production_orders
 * aggregate columns + canonical status straight from database child tables.
 */
export async function syncProductionOrderInDb(
  admin: AdminClient,
  poId: string,
  orgId: string
): Promise<SyncedPoMetrics | null> {
  const [poRes, itemsRes, allocRes, cutVerifRes, dispRes] = await Promise.all([
    admin
      .from("production_orders")
      .select("id, status, vendor_id, estimated_fabric_qty, allocated_fabric_qty, cutting_sent_fabric_qty, dispatched_fabric_qty")
      .eq("id", poId)
      .eq("organization_id", orgId)
      .maybeSingle(),
    admin
      .from("production_order_items")
      .select("id, estimated_fabric_qty, target_qty, cut_completed_qty, cmt_dispatched_qty, completed_sewing_qty, good_received_qty, defect_qty, shortage_qty")
      .eq("production_order_id", poId),
    admin
      .from("production_sewing_allocations")
      .select("id, production_order_item_id, vendor_id, allocated_qty, good_received_qty, defect_qty, shortage_qty")
      .eq("production_order_id", poId),
    admin
      .from("production_cutting_verifications")
      .select("id, is_finalized")
      .eq("production_order_id", poId),
    admin
      .from("production_dispatches")
      .select("id, stage, verification_status")
      .eq("production_order_id", poId),
  ]);

  if (!poRes.data) return null;
  const po = poRes.data;
  const items = itemsRes.data ?? [];
  const allocs = allocRes.error ? [] : (allocRes.data ?? []);
  const cutVerifs = cutVerifRes.error ? [] : (cutVerifRes.data ?? []);
  const dispatches = dispRes.error ? [] : (dispRes.data ?? []);

  // Keep each item's cmt_dispatched_qty strictly equal to sum of its sewing allocations
  const allocSumByItem = new Map<string, number>();
  for (const a of allocs) {
    allocSumByItem.set(
      a.production_order_item_id,
      (allocSumByItem.get(a.production_order_item_id) ?? 0) + Number(a.allocated_qty ?? 0)
    );
  }
  for (const it of items) {
    const exactAlloc = allocSumByItem.get(it.id) ?? 0;
    if (Number(it.cmt_dispatched_qty ?? 0) !== exactAlloc) {
      await admin
        .from("production_order_items")
        .update({ cmt_dispatched_qty: exactAlloc })
        .eq("id", it.id);
      it.cmt_dispatched_qty = exactAlloc;
    }
  }

  const metrics = computePoMetricsFromChildren(items, allocs, po);
  const hasFinalizedCutting = cutVerifs.some((v) => v.is_finalized);
  const cuttingDispatches = dispatches.filter((d) => (d.stage ?? "CUTTING") === "CUTTING");
  const hasVerifiedCuttingDispatch = cuttingDispatches.some((d) => d.verification_status === "VERIFIED");
  const hasPendingCuttingDispatch = cuttingDispatches.some((d) => d.verification_status === "PENDING_VERIFICATION");

  const nextStatus = derivePoStatusFromMetrics({
    currentStatus: po.status,
    hasFinalizedCutting,
    hasVerifiedCuttingDispatch,
    hasPendingCuttingDispatch,
    hasAllocations: allocs.length > 0,
    metrics,
  });

  const primaryVendorId =
    allocs.length > 0 ? allocs[0].vendor_id : po.vendor_id ?? null;

  const { error: updErr } = await admin
    .from("production_orders")
    .update({
      estimated_fabric_qty: metrics.rollTotal,
      target_qty: metrics.targetTotal,
      cut_completed_qty: metrics.cutTotal,
      cmt_dispatched_qty: metrics.allocatedTotal,
      in_production_qty: metrics.inProductionTotal,
      completed_sewing_qty: metrics.completedSewingTotal,
      good_received_qty: metrics.goodTotal,
      defect_qty: metrics.defectTotal,
      shortage_qty: metrics.shortageTotal,
      vendor_id: primaryVendorId,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("id", poId);

  if (updErr) {
    throw new Error(`Gagal sinkronisasi header PO: ${updErr.message}`);
  }

  return metrics;
}

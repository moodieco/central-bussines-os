import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { consumeInventoryBatches, recordBatchReceipt } from "@/lib/finance/costing";

const createBatchSchema = z.object({
  mode: z.literal("receipt"),
  variant_id: z.string().uuid(),
  qty: z.coerce.number().int().positive(),
  unit_cost: z.coerce.number().min(0),
  source_type: z
    .enum(["opening_balance", "stock_in", "production", "adjustment"])
    .default("opening_balance"),
  cost_basis: z
    .enum([
      "standard_hpp",
      "actual_purchase_cost",
      "actual_production_cost",
      "carrying_cost",
    ])
    .default("actual_purchase_cost"),
  notes: z.string().trim().max(300).optional().nullable(),
});

const issueBatchSchema = z.object({
  mode: z.literal("issue"),
  variant_id: z.string().uuid(),
  qty_out: z.coerce.number().int().positive(),
  method: z.enum(["FIFO", "WEIGHTED_AVERAGE", "SPECIFIC_ID"]).default("FIFO"),
  specific_batch_id: z.string().uuid().optional().nullable(),
  movement_reference: z.string().trim().max(80).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [batchesRes, cogsRes] = await Promise.all([
    admin
      .from("inventory_batches")
      .select(
        "*, product_variants ( id, sku, color, size, products ( name ) )"
      )
      .order("received_at", { ascending: false })
      .limit(300),
    admin
      .from("inventory_cogs_issues")
      .select(
        "*, product_variants ( sku ), inventory_batches ( batch_code )"
      )
      .order("issued_at", { ascending: false })
      .limit(150),
  ]);

  if (batchesRes.error) {
    return NextResponse.json({ error: batchesRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    batches: batchesRes.data ?? [],
    cogsIssues: cogsRes.error ? [] : cogsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("hpp:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);

  if (body?.mode === "issue") {
    const parsed = issueBatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload issue tidak valid" }, { status: 400 });
    }
    const result = await consumeInventoryBatches({
      variantId: parsed.data.variant_id,
      qtyOut: parsed.data.qty_out,
      method: parsed.data.method,
      specificBatchId: parsed.data.specific_batch_id ?? null,
      movementReference: parsed.data.movement_reference ?? "MANUAL-COGI",
      userId: ctx.profile.id,
    });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      action: "INVENTORY_COGS_ISSUED",
      entityType: "inventory_cogs_issues",
      entityId: parsed.data.variant_id,
      metadata: {
        method: parsed.data.method,
        qty_out: parsed.data.qty_out,
        total_cogs: result.totalCogs,
      },
    });

    return NextResponse.json({ result });
  }

  const parsed = createBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload batch tidak valid" }, { status: 400 });
  }

  const batch = await recordBatchReceipt({
    variantId: parsed.data.variant_id,
    qty: parsed.data.qty,
    unitCost: parsed.data.unit_cost,
    costBasis: parsed.data.cost_basis,
    sourceType: parsed.data.source_type,
    userId: ctx.profile.id,
    notes: parsed.data.notes ?? undefined,
  });

  if (!batch) {
    return NextResponse.json(
      { error: "Gagal membuat inventory batch" },
      { status: 400 }
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "INVENTORY_BATCH_CREATED",
    entityType: "inventory_batches",
    entityId: batch.id,
    metadata: {
      batch_code: batch.batch_code,
      qty: batch.initial_qty,
      unit_cost: batch.unit_cost,
    },
  });

  return NextResponse.json({ batch }, { status: 201 });
}

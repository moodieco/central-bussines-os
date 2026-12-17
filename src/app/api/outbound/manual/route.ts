import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { consumeInventoryBatches } from "@/lib/finance/costing";

const manualStockOutSchema = z.object({
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  destination: z.string().trim().max(150).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  movement_category: z
    .enum(["INTERNAL", "DAMAGED", "TRANSFER", "SAMPLE", "SALES"])
    .default("INTERNAL"),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

function generateCode(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `${prefix}-${datePart}-${randPart}`;
}

export async function POST(request: Request) {
  const [ctx, rawBody] = await Promise.all([
    getUserPlatformContext(),
    request.json().catch(() => null),
  ]);
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = manualStockOutSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data Stock Out tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const profile = ctx.profile;
  const qtyByVariant = new Map<string, number>();
  for (const item of parsed.data.items) {
    qtyByVariant.set(
      item.variant_id,
      (qtyByVariant.get(item.variant_id) ?? 0) + item.quantity
    );
  }

  const variantIds = Array.from(qtyByVariant.keys());
  const admin = createAdminClient();

  const { data: variants, error: varError } = await admin
    .from("product_variants")
    .select("id, sku, is_active, inventory_balances ( available_qty )")
    .in("id", variantIds);

  if (varError) {
    return NextResponse.json({ error: varError.message }, { status: 500 });
  }

  const variantMap = new Map(
    (variants ?? []).map((v) => {
      const bal = Array.isArray(v.inventory_balances)
        ? v.inventory_balances[0]
        : v.inventory_balances;
      return [
        v.id,
        {
          id: v.id,
          sku: v.sku,
          is_active: v.is_active,
          available_qty: bal?.available_qty ?? 0,
        },
      ];
    })
  );

  let totalOutQty = 0;
  for (const [variantId, qty] of qtyByVariant.entries()) {
    const info = variantMap.get(variantId);
    if (!info || !info.is_active) {
      return NextResponse.json(
        { error: "Salah satu SKU tidak ditemukan atau nonaktif" },
        { status: 400 }
      );
    }
    if (info.available_qty < qty) {
      return NextResponse.json(
        {
          error: `Stok ${info.sku} tidak mencukupi (tersedia ${info.available_qty} pcs, diminta ${qty} pcs)`,
        },
        { status: 400 }
      );
    }
    totalOutQty += qty;
  }

  const sessionCode = generateCode("OUT-MAN");
  const nowIso = new Date().toISOString();

  const { data: session, error: sessError } = await admin
    .from("outbound_sessions")
    .insert({
      session_code: sessionCode,
      user_id: profile.id,
      destination: parsed.data.destination || "Manual Stock Out",
      status: "completed",
      total_scanned: totalOutQty,
      started_at: nowIso,
      closed_at: nowIso,
    })
    .select("id, session_code")
    .single();

  if (sessError || !session) {
    return NextResponse.json(
      { error: sessError?.message ?? "Gagal membuat sesi outbound manual" },
      { status: 500 }
    );
  }

  // Parallel atomic balance deductions across distinct variants (much faster than sequential awaits)
  const entries = Array.from(qtyByVariant.entries());
  const adjustOutcomes = await Promise.all(
    entries.map(async ([variantId, qty]) => {
      const info = variantMap.get(variantId)!;
      const { data: adjRes, error: balErr } = await admin.rpc("adjust_inventory_atomic", {
        p_variant_id: variantId,
        p_delta: -qty,
      });
      return { variantId, qty, info, adjRes, balErr };
    })
  );

  const failedAdj = adjustOutcomes.find((o) => o.balErr);
  if (failedAdj) {
    // Best-effort compensate any already-succeeded deductions in this batch
    await Promise.all(
      adjustOutcomes
        .filter((o) => !o.balErr)
        .map((o) =>
          admin.rpc("adjust_inventory_atomic", {
            p_variant_id: o.variantId,
            p_delta: o.qty,
          })
        )
    );
    return NextResponse.json(
      { error: `Gagal memperbarui stok ${failedAdj.info.sku}: ${failedAdj.balErr?.message}` },
      { status: 409 }
    );
  }

  const results: { sku: string; qty: number; stock_after: number }[] = [];
  const movementRows: Array<Record<string, unknown>> = [];

  for (const o of adjustOutcomes) {
    const stockBefore = Number(o.adjRes?.stock_before ?? o.info.available_qty);
    const stockAfter = Number(o.adjRes?.stock_after ?? stockBefore - o.qty);
    movementRows.push({
      movement_code: generateCode("MOV"),
      variant_id: o.variantId,
      type: "OUT",
      movement_category: parsed.data.movement_category,
      quantity_delta: -o.qty,
      stock_before: stockBefore,
      stock_after: stockAfter,
      reference_type: "outbound_manual",
      reference_id: session.id,
      session_id: session.id,
      user_id: profile.id,
      notes: parsed.data.notes || parsed.data.destination || "Stock Out Manual",
    });
    results.push({ sku: o.info.sku, qty: o.qty, stock_after: stockAfter });
  }

  // Single batch insert for stock_movements + parallel FIFO batch consumption
  const [movRes] = await Promise.all([
    admin.from("stock_movements").insert(movementRows),
    ...entries.map(([variantId, qty]) =>
      consumeInventoryBatches({
        variantId,
        qtyOut: qty,
        method: "FIFO",
        movementReference: sessionCode,
        userId: profile.id,
      })
    ),
  ]);

  if (movRes.error) {
    return NextResponse.json(
      { error: `Gagal mencatat mutasi stok: ${movRes.error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      session_code: session.session_code,
      total_qty: totalOutQty,
      items: results,
    },
    { status: 201 }
  );
}

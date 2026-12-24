import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/server";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { syncProductionOrderInDb } from "@/lib/production/sync";

const receivingSchema = z.object({
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  production_order_id: z.string().uuid(),
  receiving_date: z.string().min(8),
  pic_receiver: z.string().trim().max(100).optional().nullable(),
  inspection_notes: z.string().trim().max(500).optional().nullable(),
  leftover_fabric_returned_qty: z.coerce.number().min(0).default(0),
  items: z
    .array(
      z.object({
        production_order_item_id: z.string().uuid(),
        sewing_allocation_id: z.string().uuid().optional().nullable(),
        vendor_id: z.string().uuid().optional().nullable(),
        sent_by_vendor_qty: z.coerce.number().int().min(0),
        received_qty: z.coerce.number().int().min(0),
        good_qty: z.coerce.number().int().min(0),
        defect_qty: z.coerce.number().int().min(0).default(0),
        shortage_qty: z.coerce.number().int().min(0).default(0),
        unit_cost_applied: z.coerce.number().min(0).default(0),
      })
    )
    .min(1),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ receivings: [] });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("production_receivings")
    .select(
      `
      *,
      production_orders ( po_number, target_qty ),
      production_vendors ( name ),
      production_receiving_items (*)
    `
    )
    .eq("organization_id", orgId)
    .order("receiving_date", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ receivings: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.receiving.create") && !ctx.permissions.includes("stock_in:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = receivingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data penerimaan produksi tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  let { data, error } = await admin.rpc("receive_production_to_warehouse", {
    p_org_id: orgId,
    p_po_id: d.production_order_id,
    p_receiving_date: d.receiving_date,
    p_pic_receiver: d.pic_receiver ?? ctx.profile.full_name,
    p_inspection_notes: d.inspection_notes ?? null,
    p_leftover_fabric_qty: d.leftover_fabric_returned_qty,
    p_items: d.items,
    p_user_id: ctx.profile.id,
    p_idempotency_key: d.idempotency_key ?? null,
  });

  if (error && error.message.includes('has no field "branch_id"')) {
    // Fallback when remote RPC references v_po.branch_id on a schema without branch_id
    const { data: po } = await admin
      .from("production_orders")
      .select("*")
      .eq("id", d.production_order_id)
      .eq("organization_id", orgId)
      .single();

    if (!po) {
      return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });
    }
    if (po.status === "CANCELLED") {
      return NextResponse.json({ error: "Production Order sudah dibatalkan" }, { status: 400 });
    }

    const recNo = `REC-${Date.now().toString().slice(-8)}`;
    const { data: recRow, error: recErr } = await admin
      .from("production_receivings")
      .insert({
        organization_id: orgId,
        receiving_no: recNo,
        idempotency_key: d.idempotency_key ?? null,
        production_order_id: d.production_order_id,
        vendor_id: po.vendor_id,
        receiving_date: d.receiving_date,
        pic_receiver: d.pic_receiver ?? ctx.profile.full_name,
        inspection_notes: d.inspection_notes ?? null,
        leftover_fabric_returned_qty: d.leftover_fabric_returned_qty,
      })
      .select("id")
      .single();

    if (recErr || !recRow) {
      return NextResponse.json({ error: recErr?.message ?? "Gagal mencatat penerimaan" }, { status: 400 });
    }

    let totalGood = 0;
    let totalDefect = 0;
    let totalShortage = 0;

    for (const it of d.items) {
      const { data: poItem } = await admin
        .from("production_order_items")
        .select("*")
        .eq("id", it.production_order_item_id)
        .eq("production_order_id", d.production_order_id)
        .single();

      if (!poItem) continue;

      if (it.sewing_allocation_id) {
        const { data: alloc } = await admin
          .from("production_sewing_allocations")
          .select("*")
          .eq("id", it.sewing_allocation_id)
          .eq("production_order_id", d.production_order_id)
          .eq("production_order_item_id", poItem.id)
          .maybeSingle();

        if (!alloc) {
          return NextResponse.json(
            { error: `Alokasi vendor jahit tidak ditemukan untuk SKU ${poItem.sku}` },
            { status: 400 }
          );
        }
        const allocRem = Math.max(
          0,
          Number(alloc.allocated_qty) -
            (Number(alloc.good_received_qty) + Number(alloc.defect_qty ?? 0) + Number(alloc.shortage_qty ?? 0))
        );
        if (it.good_qty + it.defect_qty + it.shortage_qty > allocRem) {
          return NextResponse.json(
            { error: `Penerimaan SKU ${poItem.sku} melebihi sisa alokasi vendor (${allocRem})` },
            { status: 400 }
          );
        }
        await admin
          .from("production_sewing_allocations")
          .update({
            good_received_qty: Number(alloc.good_received_qty) + it.good_qty,
            defect_qty: Number(alloc.defect_qty ?? 0) + it.defect_qty,
            shortage_qty: Number(alloc.shortage_qty ?? 0) + it.shortage_qty,
            updated_at: new Date().toISOString(),
          })
          .eq("id", alloc.id);
      } else {
        const rem = Math.max(
          0,
          Math.max(Number(poItem.cmt_dispatched_qty ?? 0), Number(poItem.cut_completed_qty ?? 0), Number(poItem.target_qty ?? 0)) -
            (Number(poItem.good_received_qty) + Number(poItem.defect_qty ?? 0) + Number(poItem.shortage_qty ?? 0))
        );
        if (it.good_qty + it.defect_qty + it.shortage_qty > rem) {
          return NextResponse.json(
            { error: `Kuantitas penerimaan SKU ${poItem.sku} melebihi sisa (${rem})` },
            { status: 400 }
          );
        }
      }

      if (it.good_qty > 0) {
        const { data: bal } = await admin
          .from("inventory_balances")
          .select("available_qty")
          .eq("variant_id", poItem.variant_id)
          .maybeSingle();

        const currentAvail = Number(bal?.available_qty ?? 0);
        await admin
          .from("inventory_balances")
          .upsert(
            {
              variant_id: poItem.variant_id,
              available_qty: currentAvail + it.good_qty,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "variant_id" }
          );

        await admin.from("stock_movements").insert({
          organization_id: orgId,
          movement_code: `${recNo}-${poItem.sku}-${Date.now().toString().slice(-4)}`,
          variant_id: poItem.variant_id,
          type: "IN",
          movement_category: "PRODUCTION_RECEIVING",
          quantity_delta: it.good_qty,
          stock_before: currentAvail,
          stock_after: currentAvail + it.good_qty,
          reference_type: "production_receiving",
          reference_id: recRow.id,
          notes: `Penerimaan produksi ${po.po_number} (${recNo})`,
          user_id: ctx.profile.id,
        });

        await admin.from("inventory_batches").insert({
          organization_id: orgId,
          batch_code: `BCH-${recNo}-${String(poItem.sku).slice(0, 8)}-${Date.now().toString().slice(-4)}`,
          variant_id: poItem.variant_id,
          source_type: "production",
          source_reference_id: recRow.id,
          cost_basis: "actual_production_cost",
          initial_qty: it.good_qty,
          remaining_qty: it.good_qty,
          unit_cost: it.unit_cost_applied,
          notes: `Batch produksi ${po.po_number}`,
          created_by: ctx.profile.id,
        });
      }

      await admin.from("production_receiving_items").insert({
        receiving_id: recRow.id,
        production_order_item_id: poItem.id,
        variant_id: poItem.variant_id,
        sku: poItem.sku,
        sent_by_vendor_qty: it.sent_by_vendor_qty,
        received_qty: it.received_qty,
        good_qty: it.good_qty,
        defect_qty: it.defect_qty,
        shortage_qty: it.shortage_qty,
        unit_cost_applied: it.unit_cost_applied,
      });

      await admin
        .from("production_order_items")
        .update({
          good_received_qty: Number(poItem.good_received_qty) + it.good_qty,
          defect_qty: Number(poItem.defect_qty ?? 0) + it.defect_qty,
          shortage_qty: Number(poItem.shortage_qty ?? 0) + it.shortage_qty,
        })
        .eq("id", poItem.id);

      totalGood += it.good_qty;
      totalDefect += it.defect_qty;
      totalShortage += it.shortage_qty;
    }

    const effDenom = Math.max(
      Number(po.cmt_dispatched_qty ?? 0),
      Number(po.cut_completed_qty ?? 0),
      Number(po.target_qty ?? 0)
    );
    const nextGood = Number(po.good_received_qty ?? 0) + totalGood;
    const nextDefect = Number(po.defect_qty ?? 0) + totalDefect;
    const nextShortage = Number(po.shortage_qty ?? 0) + totalShortage;
    const nextStatus =
      effDenom > 0 && nextGood + nextDefect + nextShortage >= effDenom
        ? "RECEIVED_BY_WAREHOUSE"
        : "PARTIALLY_RECEIVED";

    await admin
      .from("production_orders")
      .update({
        good_received_qty: nextGood,
        defect_qty: nextDefect,
        shortage_qty: nextShortage,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", d.production_order_id);

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: d.production_order_id,
      event_type: "WAREHOUSE_RECEIVED",
      event_label: `Penerimaan Warehouse ${recNo}: ${totalGood} pcs layak jual`,
      quantity: totalGood,
      actor_id: ctx.profile.id,
      notes: d.inspection_notes ?? null,
    });

    data = { receiving_id: recRow.id, receiving_no: recNo, po_status: nextStatus };
    error = null;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await syncProductionOrderInDb(admin, d.production_order_id, orgId);

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "PRODUCTION_WAREHOUSE_RECEIVING",
    entityType: "production_receivings",
    entityId: data?.receiving_id,
    metadata: data,
  });

  return NextResponse.json(data, { status: 201 });
}

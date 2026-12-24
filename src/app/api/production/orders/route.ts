import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/server";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { computePoMetricsFromChildren, derivePoStatusFromMetrics, syncProductionOrderInDb } from "@/lib/production/sync";

const createOrderSchema = z.object({
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  order_date: z.string().min(8),
  target_date: z.string().optional().nullable(),
  vendor_id: z.string().uuid().optional().nullable(),
  cutter_vendor_id: z.string().uuid(),
  fabric_id: z.string().uuid().optional().nullable(),
  estimated_fabric_qty: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        target_qty: z.coerce.number().int().min(0).default(0),
        fabric_id: z.string().uuid(),
        estimated_fabric_qty: z.coerce.number().positive(),
      })
    )
    .min(1),
});

const orderActionSchema = z.object({
  id: z.string().uuid(),
  action: z.enum([
    "approve",
    "allocate_material",
    "vendor_confirm",
    "start_sewing",
    "update_sewing_progress",
    "cancel",
  ]),
  quantity: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ orders: [] });

  const { searchParams } = new URL(request.url);
  const vendorId = searchParams.get("vendor_id");
  const status = searchParams.get("status");
  const search = (searchParams.get("search") ?? "").trim().toLowerCase();

  const admin = createAdminClient();
  let q = admin
    .from("production_orders")
    .select(
      `
      *,
      fabric_items ( id, fabric_code, name, color, unit ),
      production_order_items (*),
      production_order_events ( id, event_type, event_label, quantity, notes, created_at, profiles ( full_name ) )
    `
    )
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })
    .limit(150);

  if (vendorId) q = q.eq("vendor_id", vendorId);
  if (status) q = q.eq("status", status);

  const [{ data, error }, { data: vendors }, { data: tariffSetting }, allocRes, { data: fabRes }] = await Promise.all([
    q,
    admin
      .from("production_vendors")
      .select("id, vendor_code, name, pic_name, sewing_rate, vendor_category")
      .eq("organization_id", orgId),
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "production_tariffs")
      .maybeSingle(),
    admin
      .from("production_sewing_allocations")
      .select("id, production_order_id, production_order_item_id, vendor_id, allocated_qty, good_received_qty, defect_qty, shortage_qty, notes")
      .eq("organization_id", orgId),
    admin
      .from("fabric_items")
      .select("id, fabric_code, name, color, unit")
      .eq("organization_id", orgId),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const vendorMap = new Map((vendors ?? []).map((v) => [v.id, v]));
  const fabricMap = new Map((fabRes ?? []).map((f) => [f.id, f]));
  const tariffs = ((tariffSetting?.setting_value as { tariffs?: Record<string, { cutting_rate: number; sewing_rate: number }> } | null)?.tariffs ?? {});

  const allocByPo = new Map<string, Array<Record<string, unknown>>>();
  if (!allocRes.error) {
    for (const a of allocRes.data ?? []) {
      const list = allocByPo.get(a.production_order_id) ?? [];
      list.push({
        ...a,
        vendor_name: vendorMap.get(a.vendor_id)?.name ?? "-",
      });
      allocByPo.set(a.production_order_id, list);
    }
  }

  let orders = (data ?? []).map((o) => {
    const poAllocs = (allocByPo.get(o.id) ?? []) as Array<{
      id: string;
      production_order_id: string;
      production_order_item_id: string;
      vendor_id: string;
      vendor_name: string;
      allocated_qty: number;
      good_received_qty: number;
      defect_qty: number;
      shortage_qty: number;
      notes?: string | null;
    }>;
    const allocSumByItem = new Map<string, number>();
    for (const a of poAllocs) {
      allocSumByItem.set(
        a.production_order_item_id,
        (allocSumByItem.get(a.production_order_item_id) ?? 0) + Number(a.allocated_qty ?? 0)
      );
    }
    const items = ((o.production_order_items ?? []) as Array<Record<string, unknown>>).map((it) => {
      const itemId = String(it.id);
      const syncedAlloc = poAllocs.length > 0 ? (allocSumByItem.get(itemId) ?? 0) : Number(it.cmt_dispatched_qty ?? 0);
      return {
        ...it,
        cmt_dispatched_qty: syncedAlloc,
        fabric_items: it.fabric_id ? fabricMap.get(String(it.fabric_id)) ?? null : null,
      };
    });
    const metrics = computePoMetricsFromChildren(items, poAllocs, o);
    const derivedStatus = derivePoStatusFromMetrics({
      currentStatus: String(o.status),
      hasFinalizedCutting: Boolean(o.cutting_completed_at),
      hasVerifiedCuttingDispatch: Number(o.cutting_sent_fabric_qty ?? 0) > 0,
      hasPendingCuttingDispatch: o.status === "CUTTING_PENDING_VERIFY",
      hasAllocations: poAllocs.length > 0,
      metrics,
    });
    return {
      ...o,
      estimated_fabric_qty: metrics.rollTotal,
      target_qty: metrics.targetTotal,
      cut_completed_qty: metrics.cutTotal,
      cmt_dispatched_qty: metrics.allocatedTotal,
      in_production_qty: metrics.inProductionTotal,
      completed_sewing_qty: metrics.completedSewingTotal,
      good_received_qty: metrics.goodTotal,
      defect_qty: metrics.defectTotal,
      shortage_qty: metrics.shortageTotal,
      status: derivedStatus,
      production_order_items: items,
      production_vendors: o.vendor_id
        ? vendorMap.get(o.vendor_id) ?? null
        : poAllocs.length > 0
        ? vendorMap.get(poAllocs[0].vendor_id) ?? null
        : null,
      cutter_vendor: o.cutter_vendor_id ? vendorMap.get(o.cutter_vendor_id) ?? null : null,
      sewing_allocations: poAllocs,
    };
  });

  if (search) {
    orders = orders.filter((o) => {
      const vendor = o.production_vendors;
      const items = (o.production_order_items ?? []) as Array<{ sku?: string; product_name?: string }>;
      return (
        String(o.po_number ?? "").toLowerCase().includes(search) ||
        String(vendor?.name ?? "").toLowerCase().includes(search) ||
        items.some(
          (it) =>
            String(it.sku ?? "").toLowerCase().includes(search) ||
            String(it.product_name ?? "").toLowerCase().includes(search)
        )
      );
    });
  }

  return NextResponse.json({ orders, tariffs });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.order.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data Production Order tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.idempotency_key) {
    const { data: existing } = await admin
      .from("production_orders")
      .select("*")
      .eq("idempotency_key", d.idempotency_key)
      .maybeSingle();
    if (existing) return NextResponse.json({ order: existing, duplicate: true });
  }

  const variantIds = Array.from(new Set(d.items.map((i) => i.variant_id)));
  const [{ data: variants }, { data: tariffSetting }] = await Promise.all([
    admin
      .from("product_variants")
      .select("id, product_id, sku, color, size, products ( name )")
      .in("id", variantIds),
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "production_tariffs")
      .maybeSingle(),
  ]);

  const variantMap = new Map((variants ?? []).map((v) => [v.id, v]));
  if (variantMap.size !== variantIds.length) {
    return NextResponse.json({ error: "Sebagian SKU produk tidak ditemukan" }, { status: 400 });
  }

  const tariffs = ((tariffSetting?.setting_value as { tariffs?: Record<string, { cutting_rate: number; sewing_rate: number }> } | null)?.tariffs ?? {});
  const primaryFabricId = d.fabric_id || d.items.find((i) => i.fabric_id)?.fabric_id || null;
  if (!primaryFabricId) {
    return NextResponse.json({ error: "Minimal satu baris wajib memilih jenis kain." }, { status: 400 });
  }
  const totalFabricQty = d.items.reduce((s, i) => s + Number(i.estimated_fabric_qty || 0), 0);

  // Aggregate roll requirements per fabric_id and validate Inventory Fabric availability
  const rollNeedsByFabric = new Map<string, number>();
  for (const it of d.items) {
    rollNeedsByFabric.set(it.fabric_id, (rollNeedsByFabric.get(it.fabric_id) ?? 0) + Number(it.estimated_fabric_qty));
  }
  const neededFabricIds = Array.from(rollNeedsByFabric.keys());
  const [{ data: balRows }, { data: fabItemRows }] = await Promise.all([
    admin
      .from("fabric_balances")
      .select("fabric_id, available_qty, reserved_qty")
      .eq("organization_id", orgId)
      .in("fabric_id", neededFabricIds),
    admin
      .from("fabric_items")
      .select("id, name, color, unit")
      .eq("organization_id", orgId)
      .in("id", neededFabricIds),
  ]);

  const balMap = new Map((balRows ?? []).map((b) => [b.fabric_id, b]));
  const fabInfoMap = new Map((fabItemRows ?? []).map((f) => [f.id, f]));
  for (const [fabId, needed] of rollNeedsByFabric.entries()) {
    const info = fabInfoMap.get(fabId);
    if (!info) {
      return NextResponse.json({ error: "Jenis kain tidak ditemukan di organisasi ini." }, { status: 400 });
    }
    const avail = Number(balMap.get(fabId)?.available_qty ?? 0);
    if (needed > avail) {
      return NextResponse.json(
        {
          error: `Stok Inventory Fabric tidak mencukupi untuk ${info.name} (${info.color}): dibutuhkan ${needed} roll, tersedia ${avail} roll.`,
        },
        { status: 400 }
      );
    }
  }

  let estCutting = 0;
  let estSewing = 0;
  for (const it of d.items) {
    const v = variantMap.get(it.variant_id)!;
    const pid = (v as { product_id?: string }).product_id ?? "";
    const t = tariffs[pid];
    if (t && it.target_qty > 0) {
      estCutting += Number(it.target_qty) * Number(t.cutting_rate || 0);
      estSewing += Number(it.target_qty) * Number(t.sewing_rate || 0);
    }
  }

  const totalTargetQty = d.items.reduce((s, i) => s + Number(i.target_qty || 0), 0);
  const { data: seqNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "PRODUCTION_ORDER",
    p_prefix: "PO",
  });
  const poNumber = seqNo ? String(seqNo) : `PO-${Date.now().toString().slice(-6)}`;

  const basePayload = {
    organization_id: orgId,
    po_number: poNumber,
    idempotency_key: d.idempotency_key ?? null,
    order_date: d.order_date,
    target_date: d.target_date ?? null,
    vendor_id: d.vendor_id ?? null,
    fabric_id: primaryFabricId,
    estimated_fabric_qty: totalFabricQty,
    allocated_fabric_qty: totalFabricQty,
    target_qty: totalTargetQty,
    status: "READY_TO_SEND",
    notes: d.notes ?? null,
    created_by: ctx.profile.id,
  };

  let { data: order, error: ordErr } = await admin
    .from("production_orders")
    .insert({
      ...basePayload,
      cutter_vendor_id: d.cutter_vendor_id,
      estimated_cutting_cost: estCutting,
      estimated_sewing_cost: estSewing,
    })
    .select()
    .single();

  if (ordErr && (ordErr.message.includes("estimated_cutting_cost") || ordErr.message.includes("estimated_sewing_cost"))) {
    const retry = await admin
      .from("production_orders")
      .insert({
        ...basePayload,
        cutter_vendor_id: d.cutter_vendor_id,
      })
      .select()
      .single();
    order = retry.data;
    ordErr = retry.error;
  }

  if (ordErr || !order) {
    return NextResponse.json({ error: ordErr?.message ?? "Gagal membuat Production Order" }, { status: 400 });
  }

  // Reserve required rolls per fabric_id atomically
  const nowIso = new Date().toISOString();
  for (const [fabId, needed] of rollNeedsByFabric.entries()) {
    const bal = balMap.get(fabId);
    if (bal) {
      await admin
        .from("fabric_balances")
        .update({
          available_qty: Math.max(0, Number(bal.available_qty) - needed),
          reserved_qty: Number(bal.reserved_qty) + needed,
          updated_at: nowIso,
        })
        .eq("fabric_id", fabId);
    }

    await admin.from("production_order_fabric_reservations").upsert(
      {
        organization_id: orgId,
        production_order_id: order.id,
        fabric_id: fabId,
        reserved_qty: needed,
        updated_at: nowIso,
      },
      { onConflict: "production_order_id,fabric_id" }
    );

    await admin.from("fabric_movements").insert({
      organization_id: orgId,
      movement_code: `RES-${poNumber}-${fabId.slice(0, 4)}-${Date.now().toString().slice(-4)}`,
      fabric_id: fabId,
      movement_type: "ALLOCATE",
      qty_delta: needed,
      bucket_from: "AVAILABLE",
      bucket_to: "RESERVED",
      reference_type: "production_order",
      reference_id: order.id,
      production_order_id: order.id,
      notes: `Reserve ${needed} roll untuk ${poNumber}`,
      created_by: ctx.profile.id,
    });
  }

  const itemPayloads = d.items.map((item) => {
    const v = variantMap.get(item.variant_id)!;
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    return {
      production_order_id: order.id,
      variant_id: item.variant_id,
      sku: v.sku,
      product_name: prod?.name ?? v.sku,
      color: v.color,
      size: v.size,
      target_qty: item.target_qty ?? 0,
      estimated_fabric_qty: item.estimated_fabric_qty,
      reserved_fabric_qty: item.estimated_fabric_qty,
      fabric_id: item.fabric_id || primaryFabricId,
    };
  });

  const itemInsert = await admin.from("production_order_items").insert(itemPayloads);
  if (itemInsert.error && itemInsert.error.message.includes("reserved_fabric_qty")) {
    await admin.from("production_order_items").insert(
      itemPayloads.map(({ reserved_fabric_qty: _r, ...rest }) => rest)
    );
  }

  await admin.from("production_order_events").insert({
    organization_id: orgId,
    production_order_id: order.id,
    event_type: "ORDER_CREATED",
    event_label: `Production Order ${poNumber} dibuat (${totalFabricQty} roll tervalidasi & di-reserve)`,
    quantity: totalFabricQty,
    actor_id: ctx.profile.id,
    notes: d.notes ?? null,
  });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "PRODUCTION_ORDER_CREATED",
    entityType: "production_orders",
    entityId: order.id,
    metadata: { po_number: poNumber, total_rolls: totalFabricQty, target_qty: totalTargetQty },
  });

  return NextResponse.json({ order }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = orderActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Aksi Production Order tidak valid" }, { status: 400 });
  }

  const { id, action, quantity, notes } = parsed.data;
  if (action === "approve" && !ctx.permissions.includes("production.order.approve")) {
    return NextResponse.json({ error: "Forbidden: butuh permission production.order.approve" }, { status: 403 });
  }
  if (action !== "approve" && !ctx.permissions.includes("production.order.edit")) {
    return NextResponse.json({ error: "Forbidden: butuh permission production.order.edit" }, { status: 403 });
  }

  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("production_orders")
    .select("*")
    .eq("id", id)
    .eq("organization_id", orgId)
    .single();

  if (!order) return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });
  if (order.status === "CANCELLED") {
    return NextResponse.json({ error: "Production Order sudah dibatalkan" }, { status: 409 });
  }

  if (action === "approve") {
    await admin
      .from("production_orders")
      .update({ status: "APPROVED", approved_by: ctx.profile.id, updated_at: new Date().toISOString() })
      .eq("id", id);
    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "APPROVED",
      event_label: "Production Order disetujui",
      quantity: order.target_qty,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  } else if (action === "allocate_material") {
    const qty = Number(quantity ?? order.estimated_fabric_qty);
    if (qty <= 0) return NextResponse.json({ error: "Jumlah alokasi kain harus > 0" }, { status: 400 });

    const { data: bal } = await admin
      .from("fabric_balances")
      .select("*")
      .eq("fabric_id", order.fabric_id)
      .eq("organization_id", orgId)
      .single();

    if (!bal || Number(bal.available_qty) < qty) {
      return NextResponse.json({ error: "Stok kain tersedia tidak mencukupi untuk alokasi" }, { status: 400 });
    }

    await admin
      .from("fabric_balances")
      .update({
        available_qty: Number(bal.available_qty) - qty,
        reserved_qty: Number(bal.reserved_qty) + qty,
        updated_at: new Date().toISOString(),
      })
      .eq("fabric_id", order.fabric_id);

    await admin.from("fabric_movements").insert({
      organization_id: orgId,
      movement_code: `ALC-${order.po_number}-${Date.now().toString().slice(-5)}`,
      fabric_id: order.fabric_id,
      movement_type: "ALLOCATE",
      qty_delta: qty,
      bucket_from: "AVAILABLE",
      bucket_to: "RESERVED",
      reference_type: "production_order",
      reference_id: order.id,
      production_order_id: order.id,
      notes: notes ?? `Alokasi kain untuk ${order.po_number}`,
      created_by: ctx.profile.id,
    });

    await admin
      .from("production_orders")
      .update({
        allocated_fabric_qty: Number(order.allocated_fabric_qty) + qty,
        status: "READY_TO_SEND",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "MATERIAL_PREPARED",
      event_label: `Material disiapkan & dialokasikan (${qty})`,
      quantity: qty,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  } else if (action === "vendor_confirm") {
    await admin
      .from("production_orders")
      .update({
        status: "IN_PRODUCTION",
        in_production_qty: order.target_qty - Number(order.completed_sewing_qty),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "VENDOR_CONFIRMED",
      event_label: "Vendor mengonfirmasi penerimaan bahan & memulai produksi",
      quantity: order.target_qty,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  } else if (action === "start_sewing") {
    const qty = Number(quantity ?? order.target_qty);
    await admin
      .from("production_orders")
      .update({
        status: "IN_PRODUCTION",
        in_production_qty: qty,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "IN_PRODUCTION",
      event_label: `Proses penjahitan dimulai (${qty} pcs)`,
      quantity: qty,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  } else if (action === "update_sewing_progress") {
    const completedAdd = Number(quantity ?? 0);
    if (completedAdd <= 0) return NextResponse.json({ error: "Jumlah selesai harus > 0" }, { status: 400 });
    const metrics = await syncProductionOrderInDb(admin, id, orgId);
    const effectiveDenom = metrics?.denom ?? Number(order.target_qty ?? 0);
    if (effectiveDenom <= 0) {
      return NextResponse.json(
        { error: "Hasil cutting belum dicatat. Selesaikan tahap pemotongan terlebih dahulu." },
        { status: 400 }
      );
    }
    const baseCompleted = metrics?.completedSewingTotal ?? Number(order.completed_sewing_qty ?? 0);
    const newCompleted = Math.min(effectiveDenom, baseCompleted + completedAdd);
    const remainingInProd = Math.max(0, effectiveDenom - newCompleted);

    await admin
      .from("production_orders")
      .update({
        completed_sewing_qty: newCompleted,
        in_production_qty: remainingInProd,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "SEWING_PROGRESS",
      event_label: `Penjahitan selesai +${completedAdd} pcs (Total selesai: ${newCompleted}/${effectiveDenom})`,
      quantity: completedAdd,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  } else if (action === "cancel") {
    if (Number(order.good_received_qty) > 0 || Number(order.dispatched_fabric_qty) > 0) {
      return NextResponse.json(
        { error: "Order yang sudah memiliki pengiriman kain / penerimaan gudang tidak dapat dibatalkan langsung" },
        { status: 409 }
      );
    }
    const nowIso = new Date().toISOString();
    const { data: reservations } = await admin
      .from("production_order_fabric_reservations")
      .select("*")
      .eq("production_order_id", id);

    for (const resv of reservations ?? []) {
      const remRes = Math.max(0, Number(resv.reserved_qty) - Number(resv.dispatched_qty) - Number(resv.released_qty));
      if (remRes <= 0) continue;
      const { data: bal } = await admin
        .from("fabric_balances")
        .select("*")
        .eq("fabric_id", resv.fabric_id)
        .eq("organization_id", orgId)
        .maybeSingle();
      if (bal) {
        await admin
          .from("fabric_balances")
          .update({
            reserved_qty: Math.max(0, Number(bal.reserved_qty) - remRes),
            available_qty: Number(bal.available_qty) + remRes,
            updated_at: nowIso,
          })
          .eq("fabric_id", resv.fabric_id);
      }
      await admin
        .from("production_order_fabric_reservations")
        .update({ released_qty: Number(resv.released_qty) + remRes, updated_at: nowIso })
        .eq("id", resv.id);
      await admin.from("fabric_movements").insert({
        organization_id: orgId,
        movement_code: `REL-${order.po_number}-${String(resv.fabric_id).slice(0, 4)}-${Date.now().toString().slice(-4)}`,
        fabric_id: resv.fabric_id,
        movement_type: "DEALLOCATE",
        qty_delta: remRes,
        bucket_from: "RESERVED",
        bucket_to: "AVAILABLE",
        reference_type: "production_order",
        reference_id: order.id,
        production_order_id: order.id,
        notes: `Pembatalan ${order.po_number}: kembalikan reserve ${remRes} roll`,
        created_by: ctx.profile.id,
      });
    }

    await admin
      .from("production_orders")
      .update({ status: "CANCELLED", updated_at: nowIso })
      .eq("id", id);
    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: id,
      event_type: "CANCELLED",
      event_label: "Production Order dibatalkan",
      quantity: 0,
      actor_id: ctx.profile.id,
      notes: notes ?? null,
    });
  }

  return NextResponse.json({ ok: true });
}

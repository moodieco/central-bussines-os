import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createFabricSchema = z.object({
  fabric_code: z.string().trim().min(2).max(50).optional(),
  name: z.string().trim().min(2).max(120),
  fabric_type: z.string().trim().min(2).max(80),
  color: z.string().trim().min(1).max(60).optional(),
  colors: z.array(z.string().trim().min(1).max(60)).optional(),
  unit: z.string().trim().min(1).max(30).default("roll").transform(() => "roll"),
  min_stock_threshold: z.coerce.number().min(0).default(0),
});

const adjustFabricSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["consume_from_vendor", "record_waste"]),
    fabric_id: z.string().uuid(),
    production_order_id: z.string().uuid().optional().nullable(),
    quantity: z.coerce.number().positive(),
    notes: z.string().trim().min(2).max(300),
  }),
  z.object({
    action: z.literal("adjust_available"),
    fabric_id: z.string().uuid(),
    production_order_id: z.string().uuid().optional().nullable(),
    quantity: z.coerce.number().refine((v) => v !== 0, "Jumlah adjustment tidak boleh 0"),
    notes: z.string().trim().min(2).max(300),
  }),
  z.object({
    action: z.literal("archive_item"),
    fabric_id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("archive_group"),
    name: z.string().trim().min(1),
    fabric_type: z.string().trim().min(1),
  }),
  z.object({
    action: z.literal("add_colors"),
    name: z.string().trim().min(1),
    fabric_type: z.string().trim().min(1),
    unit: z.string().trim().min(1).default("roll").transform(() => "roll"),
    min_stock_threshold: z.coerce.number().min(0).default(0),
    colors: z.array(z.string().trim().min(1).max(60)).min(1),
  }),
]);

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ fabrics: [], movements: [] });

  const admin = createAdminClient();
  const [fabricsRes, movementsRes] = await Promise.all([
    admin
      .from("fabric_items")
      .select("*, fabric_balances ( available_qty, reserved_qty, in_vendor_qty, consumed_qty, waste_qty, updated_at )")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    admin
      .from("fabric_movements")
      .select("*, fabric_items ( fabric_code, name, color, unit ), profiles ( full_name )")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (fabricsRes.error) {
    return NextResponse.json({ error: fabricsRes.error.message }, { status: 500 });
  }

  const activeFabrics = (fabricsRes.data ?? []).filter(
    (f) => (f as { is_active?: boolean | null }).is_active !== false
  );

  return NextResponse.json({
    fabrics: activeFabrics,
    movements: movementsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.procurement.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createFabricSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data kain tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const colorList =
    parsed.data.colors && parsed.data.colors.length > 0
      ? Array.from(new Set(parsed.data.colors.map((c) => c.trim()).filter(Boolean)))
      : parsed.data.color
      ? [parsed.data.color.trim()]
      : [];

  if (colorList.length === 0) {
    return NextResponse.json({ error: "Minimal 1 warna kain wajib diisi" }, { status: 400 });
  }

  const admin = createAdminClient();
  const createdFabrics = [];

  for (const clr of colorList) {
    let fabricCode = parsed.data.fabric_code;
    if (!fabricCode || colorList.length > 1) {
      const { data: seq } = await admin.rpc("next_document_number", {
        p_org_id: orgId,
        p_doc_type: "FABRIC",
        p_prefix: "FAB",
      });
      fabricCode = seq ? String(seq) : `FAB-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
    }

    const { data: fabric, error } = await admin
      .from("fabric_items")
      .insert({
        organization_id: orgId,
        fabric_code: fabricCode,
        name: parsed.data.name,
        fabric_type: parsed.data.fabric_type,
        color: clr,
        unit: parsed.data.unit,
        min_stock_threshold: parsed.data.min_stock_threshold,
        created_by: ctx.profile.id,
      })
      .select()
      .single();

    if (error || !fabric) {
      return NextResponse.json({ error: error?.message ?? "Gagal menyimpan kain" }, { status: 400 });
    }

    await admin.from("fabric_balances").insert({
      fabric_id: fabric.id,
      organization_id: orgId,
      available_qty: 0,
      reserved_qty: 0,
      in_vendor_qty: 0,
      consumed_qty: 0,
      waste_qty: 0,
    });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "production",
      organizationId: orgId,
      action: "FABRIC_ITEM_CREATED",
      entityType: "fabric_items",
      entityId: fabric.id,
      metadata: { fabric_code: fabricCode, name: fabric.name, color: clr },
    });

    createdFabrics.push(fabric);
  }

  return NextResponse.json({ fabric: createdFabrics[0], fabrics: createdFabrics }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !ctx.permissions.includes("production.order.edit") &&
    !ctx.permissions.includes("production.procurement.create")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = adjustFabricSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload kain tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.action === "archive_item") {
    const { error } = await admin
      .from("fabric_items")
      .update({ is_active: false })
      .eq("id", d.fabric_id)
      .eq("organization_id", orgId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (d.action === "archive_group") {
    const { error } = await admin
      .from("fabric_items")
      .update({ is_active: false })
      .eq("organization_id", orgId)
      .eq("name", d.name)
      .eq("fabric_type", d.fabric_type);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  if (d.action === "add_colors") {
    const uniqueColors = Array.from(new Set(d.colors.map((c) => c.trim()).filter(Boolean)));
    const { data: existingRows } = await admin
      .from("fabric_items")
      .select("id, color, is_active")
      .eq("organization_id", orgId)
      .eq("name", d.name)
      .eq("fabric_type", d.fabric_type);

    const activeColorSet = new Set(
      (existingRows ?? [])
        .filter((r) => (r as { is_active?: boolean | null }).is_active !== false)
        .map((r) => String(r.color ?? "").trim().toLowerCase())
    );

    const added = [];
    for (const clr of uniqueColors) {
      if (activeColorSet.has(clr.toLowerCase())) continue;
      const { data: seq } = await admin.rpc("next_document_number", {
        p_org_id: orgId,
        p_doc_type: "FABRIC",
        p_prefix: "FAB",
      });
      const fabricCode = seq ? String(seq) : `FAB-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
      const { data: created, error } = await admin
        .from("fabric_items")
        .insert({
          organization_id: orgId,
          fabric_code: fabricCode,
          name: d.name,
          fabric_type: d.fabric_type,
          color: clr,
          unit: d.unit,
          min_stock_threshold: d.min_stock_threshold,
          is_active: true,
          created_by: ctx.profile.id,
        })
        .select()
        .single();
      if (error || !created) {
        return NextResponse.json({ error: error?.message ?? "Gagal menambah warna kain" }, { status: 400 });
      }
      await admin.from("fabric_balances").insert({
        fabric_id: created.id,
        organization_id: orgId,
        available_qty: 0,
        reserved_qty: 0,
        in_vendor_qty: 0,
        consumed_qty: 0,
        waste_qty: 0,
      });
      added.push(created);
    }
    return NextResponse.json({ ok: true, added });
  }

  const { action, fabric_id, production_order_id, quantity, notes } = d;

  const { data: bal } = await admin
    .from("fabric_balances")
    .select("*")
    .eq("fabric_id", fabric_id)
    .eq("organization_id", orgId)
    .single();

  if (!bal) return NextResponse.json({ error: "Saldo kain tidak ditemukan" }, { status: 404 });

  const movCode = `FM-${Date.now().toString().slice(-8)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  if (action === "consume_from_vendor") {
    if (Number(bal.in_vendor_qty) < quantity) {
      return NextResponse.json({ error: "Stok kain di vendor tidak mencukupi" }, { status: 400 });
    }
    await admin
      .from("fabric_balances")
      .update({
        in_vendor_qty: Number(bal.in_vendor_qty) - quantity,
        consumed_qty: Number(bal.consumed_qty) + quantity,
        updated_at: new Date().toISOString(),
      })
      .eq("fabric_id", fabric_id);

    await admin.from("fabric_movements").insert({
      organization_id: orgId,
      movement_code: movCode,
      fabric_id,
      movement_type: "CONSUME",
      qty_delta: quantity,
      bucket_from: "IN_VENDOR",
      bucket_to: "CONSUMED",
      reference_type: "production_consumption",
      production_order_id: production_order_id ?? null,
      notes,
      created_by: ctx.profile.id,
    });
  } else if (action === "record_waste") {
    if (Number(bal.in_vendor_qty) < quantity) {
      return NextResponse.json({ error: "Stok kain di vendor tidak mencukupi untuk dicatat waste" }, { status: 400 });
    }
    await admin
      .from("fabric_balances")
      .update({
        in_vendor_qty: Number(bal.in_vendor_qty) - quantity,
        waste_qty: Number(bal.waste_qty) + quantity,
        updated_at: new Date().toISOString(),
      })
      .eq("fabric_id", fabric_id);

    await admin.from("fabric_movements").insert({
      organization_id: orgId,
      movement_code: movCode,
      fabric_id,
      movement_type: "WASTE",
      qty_delta: quantity,
      bucket_from: "IN_VENDOR",
      bucket_to: "WASTE",
      reference_type: "production_waste",
      production_order_id: production_order_id ?? null,
      notes,
      created_by: ctx.profile.id,
    });
  } else {
    const nextAvailable = Number(bal.available_qty) + quantity;
    if (nextAvailable < 0) {
      return NextResponse.json(
        { error: `Stok tersedia (${bal.available_qty}) tidak mencukupi untuk pengurangan ${Math.abs(quantity)}.` },
        { status: 400 }
      );
    }
    await admin
      .from("fabric_balances")
      .update({
        available_qty: nextAvailable,
        updated_at: new Date().toISOString(),
      })
      .eq("fabric_id", fabric_id);

    await admin.from("fabric_movements").insert({
      organization_id: orgId,
      movement_code: movCode,
      fabric_id,
      movement_type: "ADJUSTMENT",
      qty_delta: quantity,
      bucket_from: quantity < 0 ? "AVAILABLE" : "ADJUSTMENT",
      bucket_to: quantity < 0 ? "ADJUSTMENT" : "AVAILABLE",
      reference_type: "manual_adjustment",
      notes,
      created_by: ctx.profile.id,
    });
  }

  return NextResponse.json({ ok: true });
}

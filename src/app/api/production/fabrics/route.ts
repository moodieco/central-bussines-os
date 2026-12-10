import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/core/audit";
import { generateDocNo, requireProductionApi } from "@/lib/production/helpers";

const createFabricSchema = z.object({
  fabric_code: z.string().trim().min(2).max(50).optional(),
  name: z.string().trim().min(2).max(150),
  fabric_type: z.string().trim().min(2).max(100),
  color: z.string().trim().min(1).max(60),
  unit: z.string().trim().min(1).max(30).default("meter"),
  min_stock_threshold: z.coerce.number().min(0).default(0),
});

const adjustFabricSchema = z.object({
  fabric_id: z.string().uuid(),
  action: z.enum(["RESERVE", "UNRESERVE", "WASTE", "ADJUSTMENT"]),
  quantity: z.coerce.number().positive(),
  reference_id: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function GET() {
  const auth = await requireProductionApi("production.procurement.view");
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [fabricsRes, movementsRes] = await Promise.all([
    admin
      .from("fabrics")
      .select(
        "*, fabric_balances ( available_qty, reserved_qty, in_vendor_qty, consumed_qty, waste_qty, updated_at )"
      )
      .order("name", { ascending: true }),
    admin
      .from("fabric_movements")
      .select("*, fabrics ( name, fabric_code, color, unit ), profiles ( full_name )")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  if (fabricsRes.error) {
    return NextResponse.json({ error: fabricsRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    fabrics: fabricsRes.data ?? [],
    movements: movementsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const auth = await requireProductionApi("production.procurement.create");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createFabricSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data kain tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const fabricCode = parsed.data.fabric_code || generateDocNo("FAB");

  const { data: fabric, error } = await admin
    .from("fabrics")
    .insert({
      organization_id: auth.ctx.profile.organization_id ?? null,
      branch_id: auth.ctx.profile.branch_id ?? null,
      fabric_code: fabricCode,
      name: parsed.data.name,
      fabric_type: parsed.data.fabric_type,
      color: parsed.data.color,
      unit: parsed.data.unit,
      min_stock_threshold: parsed.data.min_stock_threshold,
      created_by: auth.ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await admin.from("fabric_balances").insert({ fabric_id: fabric.id });

  await recordAuditLog({
    userId: auth.ctx.profile.id,
    appKey: "production",
    action: "FABRIC_CREATED",
    entityType: "fabrics",
    entityId: fabric.id,
    metadata: { fabric_code: fabricCode, name: fabric.name },
  });

  return NextResponse.json({ fabric }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireProductionApi("production.procurement.create");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = adjustFabricSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data penyesuaian kain tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { fabric_id, action, quantity, reference_id, notes } = parsed.data;

  const { data: bal, error: balErr } = await admin
    .from("fabric_balances")
    .select("*")
    .eq("fabric_id", fabric_id)
    .single();

  if (balErr || !bal) {
    return NextResponse.json({ error: "Saldo kain tidak ditemukan" }, { status: 404 });
  }

  let availAfter = Number(bal.available_qty);
  let resAfter = Number(bal.reserved_qty);
  let wasteAfter = Number(bal.waste_qty);

  if (action === "RESERVE") {
    if (availAfter < quantity) {
      return NextResponse.json({ error: "Stok tersedia tidak cukup untuk dialokasikan" }, { status: 400 });
    }
    availAfter -= quantity;
    resAfter += quantity;
  } else if (action === "UNRESERVE") {
    if (resAfter < quantity) {
      return NextResponse.json({ error: "Stok alokasi tidak mencukupi" }, { status: 400 });
    }
    resAfter -= quantity;
    availAfter += quantity;
  } else if (action === "WASTE") {
    if (availAfter < quantity) {
      return NextResponse.json({ error: "Stok tersedia tidak cukup untuk dicatat sebagai waste" }, { status: 400 });
    }
    availAfter -= quantity;
    wasteAfter += quantity;
  } else if (action === "ADJUSTMENT") {
    availAfter += quantity;
  }

  const { error: updErr } = await admin
    .from("fabric_balances")
    .update({
      available_qty: availAfter,
      reserved_qty: resAfter,
      waste_qty: wasteAfter,
      updated_at: new Date().toISOString(),
    })
    .eq("fabric_id", fabric_id);

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  const movCode = generateDocNo("FMOV");
  await admin.from("fabric_movements").insert({
    organization_id: auth.ctx.profile.organization_id ?? null,
    movement_code: movCode,
    fabric_id,
    movement_type: action,
    quantity,
    available_before: bal.available_qty,
    available_after: availAfter,
    reserved_before: bal.reserved_qty,
    reserved_after: resAfter,
    in_vendor_before: bal.in_vendor_qty,
    in_vendor_after: bal.in_vendor_qty,
    reference_type: "manual_adjustment",
    reference_id: reference_id || movCode,
    notes: notes || null,
    user_id: auth.ctx.profile.id,
  });

  return NextResponse.json({ ok: true });
}

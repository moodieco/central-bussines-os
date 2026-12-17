import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createProcurementSchema = z.object({
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  purchase_date: z.string().min(8),
  supplier_name: z.string().trim().min(2).max(120),
  supplier_contact: z.string().trim().max(80).optional().nullable(),
  invoice_no: z.string().trim().max(80).optional().nullable(),
  additional_cost: z.coerce.number().min(0).default(0),
  payment_status: z.enum(["UNPAID", "PARTIAL", "PAID"]).default("UNPAID"),
  direct_receive: z.boolean().default(false),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        fabric_id: z.string().uuid(),
        ordered_qty: z.coerce.number().positive(),
        unit_price: z.coerce.number().min(0).default(0),
        unit: z.enum(["yard", "meter", "cm"]).optional(),
      })
    )
    .min(1),
});

const receiveProcurementSchema = z.object({
  action: z.literal("receive"),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  procurement_id: z.string().uuid(),
  procurement_item_id: z.string().uuid(),
  received_qty: z.coerce.number().positive(),
  actual_unit_cost: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.procurement.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ procurements: [], receipts: [] });

  const admin = createAdminClient();
  const [procRes, recRes] = await Promise.all([
    admin
      .from("fabric_procurements")
      .select("*, fabric_procurement_items (*)")
      .eq("organization_id", orgId)
      .order("purchase_date", { ascending: false })
      .limit(100),
    admin
      .from("fabric_receipts")
      .select("*, fabric_items ( fabric_code, name, color, unit )")
      .eq("organization_id", orgId)
      .order("received_at", { ascending: false })
      .limit(100),
  ]);

  if (procRes.error) {
    return NextResponse.json({ error: procRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    procurements: procRes.data ?? [],
    receipts: recRes.data ?? [],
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
  const parsed = createProcurementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data pembelian kain tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.idempotency_key) {
    const { data: existing } = await admin
      .from("fabric_procurements")
      .select("*")
      .eq("idempotency_key", d.idempotency_key)
      .maybeSingle();
    if (existing) return NextResponse.json({ procurement: existing, duplicate: true });
  }

  const fabricIds = Array.from(new Set(d.items.map((i) => i.fabric_id)));
  const { data: fabrics } = await admin
    .from("fabric_items")
    .select("id, fabric_type, name, color, unit")
    .eq("organization_id", orgId)
    .in("id", fabricIds);

  const fabricMap = new Map((fabrics ?? []).map((f) => [f.id, f]));
  if (fabricMap.size !== fabricIds.length) {
    return NextResponse.json({ error: "Sebagian jenis kain tidak ditemukan di organisasi ini" }, { status: 400 });
  }

  const subtotal = d.items.reduce((s, i) => s + i.ordered_qty * i.unit_price, 0);
  const totalAmount = subtotal + d.additional_cost;

  const { data: seqNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "FABRIC_PROCUREMENT",
    p_prefix: "FP",
  });
  const procNo = seqNo ? String(seqNo) : `FP-${Date.now().toString().slice(-6)}`;

  // Create linked Accounts Payable in Finance when unpaid/partial
  let payableId: string | null = null;
  if (totalAmount > 0 && d.payment_status !== "PAID") {
    const dueDate = new Date(d.purchase_date);
    dueDate.setDate(dueDate.getDate() + 14);
    const { data: ap } = await admin
      .from("accounts_payable")
      .insert({
        organization_id: orgId,
        bill_code: `AP-${procNo}`,
        supplier_name: d.supplier_name,
        supplier_contact: d.supplier_contact ?? null,
        issue_date: d.purchase_date,
        due_date: dueDate.toISOString().slice(0, 10),
        total_amount: totalAmount,
        paid_amount: 0,
        status: "unpaid",
        source_type: "fabric_procurement",
        idempotency_key: `ap-${procNo}`,
        notes: `Pembelian kain ${procNo} (${d.invoice_no ?? "No Invoice"})`,
        created_by: ctx.profile.id,
      })
      .select("id")
      .single();
    payableId = ap?.id ?? null;
  }

  const { data: proc, error: procErr } = await admin
    .from("fabric_procurements")
    .insert({
      organization_id: orgId,
      branch_id: ctx.profile.branch_id ?? null,
      procurement_no: procNo,
      idempotency_key: d.idempotency_key ?? null,
      purchase_date: d.purchase_date,
      supplier_name: d.supplier_name,
      supplier_contact: d.supplier_contact ?? null,
      invoice_no: d.invoice_no ?? null,
      status: "ORDERED",
      subtotal,
      additional_cost: d.additional_cost,
      total_amount: totalAmount,
      payment_status: d.payment_status,
      payable_id: payableId,
      notes: d.notes ?? null,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (procErr) return NextResponse.json({ error: procErr.message }, { status: 400 });

  if (payableId) {
    await admin.from("accounts_payable").update({ source_id: proc.id }).eq("id", payableId);
  }

  const { data: insertedItems } = await admin
    .from("fabric_procurement_items")
    .insert(
      d.items.map((item) => {
        const f = fabricMap.get(item.fabric_id)!;
        return {
          procurement_id: proc.id,
          fabric_id: item.fabric_id,
          fabric_type: f.fabric_type,
          fabric_name: f.name,
          color: f.color,
          unit: item.unit ?? f.unit ?? "yard",
          ordered_qty: item.ordered_qty,
          unit_price: item.unit_price,
          line_total: item.ordered_qty * item.unit_price,
        };
      })
    )
    .select();

  if (d.direct_receive && insertedItems && insertedItems.length > 0) {
    for (const it of insertedItems) {
      await admin.rpc("receive_fabric_procurement", {
        p_org_id: orgId,
        p_procurement_id: proc.id,
        p_procurement_item_id: it.id,
        p_qty: Number(it.ordered_qty),
        p_actual_unit_cost: Number(it.unit_price),
        p_user_id: ctx.profile.id,
        p_idempotency_key: `direct-rec-${it.id}`,
        p_notes: "Langsung Diterima saat pembelian",
      });
    }
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "FABRIC_PROCUREMENT_CREATED",
    entityType: "fabric_procurements",
    entityId: proc.id,
    metadata: { procurement_no: procNo, total_amount: totalAmount, payable_id: payableId },
  });

  return NextResponse.json({ procurement: proc }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.procurement.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = receiveProcurementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload penerimaan kain tidak valid" }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("receive_fabric_procurement", {
    p_org_id: orgId,
    p_procurement_id: d.procurement_id,
    p_procurement_item_id: d.procurement_item_id,
    p_qty: d.received_qty,
    p_actual_unit_cost: d.actual_unit_cost ?? null,
    p_user_id: ctx.profile.id,
    p_idempotency_key: d.idempotency_key ?? null,
    p_notes: d.notes ?? null,
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "FABRIC_PROCUREMENT_RECEIVED",
    entityType: "fabric_procurements",
    entityId: d.procurement_id,
    metadata: data,
  });

  return NextResponse.json(data);
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const dispatchSchema = z.object({
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  production_order_id: z.string().uuid(),
  dispatch_date: z.string().min(8),
  qty_sent: z.coerce.number().positive(),
  sender_pic: z.string().trim().max(100).optional().nullable(),
  receiver_pic: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  generate_surat_jalan: z.boolean().default(true),
  driver_name: z.string().trim().max(100).optional().nullable(),
  vehicle_no: z.string().trim().max(40).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ dispatches: [] });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("production_dispatches")
    .select(
      `
      *,
      production_orders ( po_number, target_qty ),
      production_vendors ( name, pic_name, phone, address ),
      fabric_items ( fabric_code, name, color, unit ),
      delivery_orders ( id, sj_number, status )
    `
    )
    .eq("organization_id", orgId)
    .order("dispatch_date", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ dispatches: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.dispatch.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = dispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data pengiriman kain tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  const { data: rpcRes, error: rpcErr } = await admin.rpc("dispatch_fabric_to_vendor", {
    p_org_id: orgId,
    p_po_id: d.production_order_id,
    p_qty: d.qty_sent,
    p_dispatch_date: d.dispatch_date,
    p_sender_pic: d.sender_pic ?? ctx.profile.full_name,
    p_receiver_pic: d.receiver_pic ?? null,
    p_notes: d.notes ?? null,
    p_user_id: ctx.profile.id,
    p_idempotency_key: d.idempotency_key ?? null,
  });

  if (rpcErr) return NextResponse.json({ error: rpcErr.message }, { status: 400 });

  let deliveryOrderId: string | null = null;
  let sjNumber: string | null = null;

  if (d.generate_surat_jalan && !rpcRes?.duplicate && rpcRes?.dispatch_id) {
    const [{ data: po }, { data: org }, { data: sjSetting }, { data: sjSeq }] = await Promise.all([
      admin
        .from("production_orders")
        .select("po_number, target_qty, vendor_id, fabric_items ( fabric_code, name, color, unit )")
        .eq("id", d.production_order_id)
        .single(),
      admin.from("organizations").select("name, address, phone").eq("id", orgId).single(),
      admin
        .from("platform_settings")
        .select("setting_value")
        .eq("organization_id", orgId)
        .eq("setting_key", "surat_jalan_template")
        .maybeSingle(),
      admin.rpc("next_document_number", { p_org_id: orgId, p_doc_type: "SURAT_JALAN", p_prefix: "SJ" }),
    ]);

    const tpl = (sjSetting?.setting_value ?? {}) as Record<string, string>;
    let v: { name?: string; pic_name?: string; address?: string; phone?: string } | null = null;
    if (po?.vendor_id) {
      const { data: vendorRow } = await admin
        .from("production_vendors")
        .select("name, pic_name, address, phone")
        .eq("id", po.vendor_id)
        .maybeSingle();
      v = vendorRow;
    }
    const f = po?.fabric_items ? (Array.isArray(po.fabric_items) ? po.fabric_items[0] : po.fabric_items) : null;
    sjNumber = sjSeq ? String(sjSeq) : `SJ-${Date.now().toString().slice(-6)}`;

    const { data: sj } = await admin
      .from("delivery_orders")
      .insert({
        organization_id: orgId,
        sj_number: sjNumber,
        sj_type: "FABRIC_TO_VENDOR",
        issue_date: d.dispatch_date,
        reference_type: "production_dispatch",
        reference_id: rpcRes.dispatch_id,
        status: "ISSUED",
        sender_company: tpl.company_name || org?.name || "Central Business OS",
        sender_address: tpl.company_address || org?.address || "",
        sender_contact: tpl.company_phone || org?.phone || "",
        origin_warehouse: "Gudang Bahan Baku",
        recipient_name: v?.name ?? "Vendor Penjahit",
        recipient_pic: d.receiver_pic ?? v?.pic_name ?? "",
        recipient_address: v?.address ?? "",
        recipient_phone: v?.phone ?? "",
        sender_pic: d.sender_pic ?? ctx.profile.full_name,
        driver_name: d.driver_name ?? null,
        vehicle_no: d.vehicle_no ?? null,
        notes: d.notes ?? `Pengiriman kain untuk ${po?.po_number ?? ""}`,
        prepared_by: ctx.profile.full_name,
        handed_over_by: d.sender_pic ?? ctx.profile.full_name,
        received_by: d.receiver_pic ?? v?.pic_name ?? "",
        template_snapshot: tpl,
        created_by: ctx.profile.id,
      })
      .select("id")
      .single();

    if (sj) {
      deliveryOrderId = sj.id;
      await admin.from("delivery_order_items").insert({
        delivery_order_id: sj.id,
        item_name: f?.name ?? "Kain Produksi",
        item_code: f?.fabric_code ?? null,
        variant_info: f?.color ?? null,
        quantity: d.qty_sent,
        unit: f?.unit ?? "meter",
        notes: `PO ${po?.po_number ?? ""} (Target ${po?.target_qty ?? 0} pcs)`,
      });
      await admin
        .from("production_dispatches")
        .update({ delivery_order_id: sj.id })
        .eq("id", rpcRes.dispatch_id);
    }
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "PRODUCTION_DISPATCH_CREATED",
    entityType: "production_dispatches",
    entityId: rpcRes?.dispatch_id,
    metadata: { ...rpcRes, delivery_order_id: deliveryOrderId, sj_number: sjNumber },
  });

  return NextResponse.json({ ...rpcRes, delivery_order_id: deliveryOrderId, sj_number: sjNumber }, { status: 201 });
}

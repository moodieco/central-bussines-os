import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createSjSchema = z.object({
  sj_type: z.enum([
    "FABRIC_TO_CUTTER",
    "CUT_GOODS_TO_CMT",
    "FABRIC_TO_VENDOR",
    "FINISHED_FROM_VENDOR",
    "INTER_WAREHOUSE",
  ]),
  issue_date: z.string().min(8),
  production_order_id: z.string().uuid().optional().nullable(),
  stage: z.enum(["GENERAL", "CUTTING", "CMT", "WAREHOUSE_RECEIVING"]).optional(),
  reference_type: z.string().trim().max(60).optional().nullable(),
  reference_id: z.string().uuid().optional().nullable(),
  status: z.enum(["DRAFT", "ISSUED"]).default("ISSUED"),
  sender_company: z.string().trim().min(2).max(160),
  sender_address: z.string().trim().max(300).optional().nullable(),
  sender_contact: z.string().trim().max(80).optional().nullable(),
  origin_warehouse: z.string().trim().max(120).optional().nullable(),
  recipient_name: z.string().trim().min(2).max(160),
  recipient_pic: z.string().trim().max(100).optional().nullable(),
  recipient_address: z.string().trim().max(300).optional().nullable(),
  recipient_phone: z.string().trim().max(40).optional().nullable(),
  sender_pic: z.string().trim().max(100).optional().nullable(),
  driver_name: z.string().trim().max(100).optional().nullable(),
  vehicle_no: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  prepared_by: z.string().trim().max(100).optional().nullable(),
  handed_over_by: z.string().trim().max(100).optional().nullable(),
  received_by: z.string().trim().max(100).optional().nullable(),
  items: z
    .array(
      z.object({
        item_name: z.string().trim().min(1).max(160),
        item_code: z.string().trim().max(60).optional().nullable(),
        sku: z.string().trim().max(60).optional().nullable(),
        variant_info: z.string().trim().max(100).optional().nullable(),
        quantity: z.coerce.number().positive(),
        unit: z.string().trim().min(1).max(30).default("pcs"),
        notes: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1),
});

const updateSjSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["issue", "verify", "reject", "cancel"]),
  verification_notes: z.string().trim().max(300).optional().nullable(),
  cancel_reason: z.string().trim().max(300).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view") && !ctx.permissions.includes("production.delivery_order.print")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ deliveryOrders: [], template: {} });

  const admin = createAdminClient();
  const [sjRes, tplRes, orgRes] = await Promise.all([
    admin
      .from("delivery_orders")
      .select("*, delivery_order_items (*)")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "surat_jalan_template")
      .maybeSingle(),
    admin.from("organizations").select("name, address, phone").eq("id", orgId).single(),
  ]);

  if (sjRes.error) return NextResponse.json({ error: sjRes.error.message }, { status: 500 });

  return NextResponse.json({
    deliveryOrders: sjRes.data ?? [],
    template: {
      company_name: orgRes.data?.name ?? "Central Business OS",
      company_address: orgRes.data?.address ?? "",
      company_phone: orgRes.data?.phone ?? "",
      ...(tplRes.data?.setting_value as Record<string, unknown> | undefined),
    },
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.delivery_order.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createSjSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data Surat Jalan tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  const [{ data: seqNo }, { data: tplRes }] = await Promise.all([
    admin.rpc("next_document_number", {
      p_org_id: orgId,
      p_doc_type: "SURAT_JALAN",
      p_prefix: "SJ",
    }),
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "surat_jalan_template")
      .maybeSingle(),
  ]);

  const sjNumber = seqNo ? String(seqNo) : `SJ-${Date.now().toString().slice(-6)}`;
  const snapshot = tplRes?.setting_value ?? {};

  const { data: sj, error } = await admin
    .from("delivery_orders")
    .insert({
      organization_id: orgId,
      sj_number: sjNumber,
      sj_type: d.sj_type,
      issue_date: d.issue_date,
      reference_type: d.reference_type ?? null,
      reference_id: d.reference_id ?? null,
      status: d.status,
      sender_company: d.sender_company,
      sender_address: d.sender_address ?? null,
      sender_contact: d.sender_contact ?? null,
      origin_warehouse: d.origin_warehouse ?? null,
      recipient_name: d.recipient_name,
      recipient_pic: d.recipient_pic ?? null,
      recipient_address: d.recipient_address ?? null,
      recipient_phone: d.recipient_phone ?? null,
      sender_pic: d.sender_pic ?? ctx.profile.full_name,
      driver_name: d.driver_name ?? null,
      vehicle_no: d.vehicle_no ?? null,
      notes: d.notes ?? null,
      prepared_by: d.prepared_by ?? ctx.profile.full_name,
      handed_over_by: d.handed_over_by ?? d.sender_pic ?? ctx.profile.full_name,
      received_by: d.received_by ?? d.recipient_pic ?? "",
      template_snapshot: snapshot,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await admin.from("delivery_order_items").insert(
    d.items.map((it) => ({
      delivery_order_id: sj.id,
      item_name: it.item_name,
      item_code: it.item_code ?? null,
      sku: it.sku ?? null,
      variant_info: it.variant_info ?? null,
      quantity: it.quantity,
      unit: it.unit,
      notes: it.notes ?? null,
    }))
  );

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "SURAT_JALAN_CREATED",
    entityType: "delivery_orders",
    entityId: sj.id,
    metadata: { sj_number: sjNumber, sj_type: d.sj_type, status: d.status },
  });

  return NextResponse.json({ deliveryOrder: sj }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.delivery_order.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = updateSjSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload update Surat Jalan tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  let updates: Record<string, unknown>;
  if (parsed.data.action === "issue") {
    updates = { status: "ISSUED", updated_at: nowIso };
  } else if (parsed.data.action === "verify") {
    updates = {
      status: "ISSUED",
      verification_status: "VERIFIED",
      verified_by: ctx.profile.id,
      verified_at: nowIso,
      verification_notes: parsed.data.verification_notes ?? null,
      updated_at: nowIso,
    };
  } else if (parsed.data.action === "reject") {
    updates = {
      verification_status: "REJECTED",
      verified_by: ctx.profile.id,
      verified_at: nowIso,
      verification_notes: parsed.data.verification_notes ?? "Ditolak saat verifikasi",
      updated_at: nowIso,
    };
  } else {
    updates = {
      status: "CANCELLED",
      verification_status: "CANCELLED",
      cancelled_by: ctx.profile.id,
      cancel_reason: parsed.data.cancel_reason ?? "Dibatalkan oleh admin",
      updated_at: nowIso,
    };
  }

  let { data, error } = await admin
    .from("delivery_orders")
    .update(updates)
    .eq("id", parsed.data.id)
    .eq("organization_id", orgId)
    .select()
    .single();

  if (error && error.message.includes("verification_status")) {
    const legacyUpdates =
      parsed.data.action === "cancel"
        ? {
            status: "CANCELLED",
            cancelled_by: ctx.profile.id,
            cancel_reason: parsed.data.cancel_reason ?? "Dibatalkan oleh admin",
            updated_at: nowIso,
          }
        : { status: "ISSUED", updated_at: nowIso };
    const retry = await admin
      .from("delivery_orders")
      .update(legacyUpdates)
      .eq("id", parsed.data.id)
      .eq("organization_id", orgId)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action:
      parsed.data.action === "verify"
        ? "SURAT_JALAN_VERIFIED"
        : parsed.data.action === "reject"
        ? "SURAT_JALAN_REJECTED"
        : parsed.data.action === "issue"
        ? "SURAT_JALAN_ISSUED"
        : "SURAT_JALAN_CANCELLED",
    entityType: "delivery_orders",
    entityId: parsed.data.id,
    metadata: { verification_notes: parsed.data.verification_notes ?? null },
  });

  return NextResponse.json({ deliveryOrder: data });
}

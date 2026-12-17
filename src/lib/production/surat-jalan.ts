import type { SupabaseClient } from "@supabase/supabase-js";

export interface AutoSuratJalanItemInput {
  item_name: string;
  item_code?: string | null;
  sku?: string | null;
  variant_info?: string | null;
  quantity: number;
  unit: string;
  notes?: string | null;
}

export interface AutoSuratJalanInput {
  admin: SupabaseClient;
  orgId: string;
  branchId?: string | null;
  userId: string;
  userName: string;
  productionOrderId?: string | null;
  stage: "CUTTING" | "CMT" | "WAREHOUSE_RECEIVING" | "GENERAL";
  sjType:
    | "FABRIC_TO_CUTTER"
    | "CUT_GOODS_TO_CMT"
    | "FABRIC_TO_VENDOR"
    | "FINISHED_FROM_VENDOR"
    | "INTER_WAREHOUSE";
  issueDate: string;
  referenceType: string;
  referenceId: string;
  recipientName: string;
  recipientPic?: string | null;
  recipientAddress?: string | null;
  recipientPhone?: string | null;
  recipientMapsUrl?: string | null;
  driverName?: string | null;
  vehicleNo?: string | null;
  notes?: string | null;
  items: AutoSuratJalanItemInput[];
}

export async function createAutoSuratJalan(input: AutoSuratJalanInput) {
  const { admin, orgId } = input;

  const [{ data: tplRow }, { data: orgRow }] = await Promise.all([
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "surat_jalan_template")
      .maybeSingle(),
    admin
      .from("organizations")
      .select("name, address, phone")
      .eq("id", orgId)
      .maybeSingle(),
  ]);

  const rawTpl = (tplRow?.setting_value ?? {}) as Record<string, unknown>;
  const snapshot = {
    company_name: String(rawTpl.company_name || orgRow?.name || "Central Business OS"),
    company_address: String(rawTpl.company_address || orgRow?.address || ""),
    company_phone: String(rawTpl.company_phone || orgRow?.phone || ""),
    document_title: String(rawTpl.document_title || "SURAT JALAN PENGIRIMAN PRODUKSI"),
    document_subtitle: String(
      rawTpl.document_subtitle || "Dokumen Resmi Pengiriman Kain ke Pemotong & Vendor CMT"
    ),
    prefix_cutter: String(rawTpl.prefix_cutter || "SJ-CUT"),
    prefix_cmt: String(rawTpl.prefix_cmt || "SJ-CMT"),
    default_origin_warehouse: String(
      rawTpl.default_origin_warehouse || "Gudang Bahan & Produksi Pusat"
    ),
    footer_note: String(
      rawTpl.footer_note ||
        rawTpl.footer_text ||
        "Harap periksa jenis barang, SKU/varian, dan kuantitas saat serah terima."
    ),
    label_prepared_by: String(rawTpl.label_prepared_by || "Disiapkan Oleh"),
    label_handed_over_by: String(rawTpl.label_handed_over_by || "Diserahkan Oleh"),
    label_received_by: String(rawTpl.label_received_by || "Diterima Oleh"),
    show_verification_badge:
      rawTpl.show_verification_badge === undefined ? true : Boolean(rawTpl.show_verification_badge),
    recipient_maps_url: input.recipientMapsUrl || null,
  };

  const prefix =
    input.stage === "CUTTING"
      ? snapshot.prefix_cutter
      : input.stage === "CMT"
      ? snapshot.prefix_cmt
      : "SJ";

  const { data: seqNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: `SURAT_JALAN_${input.stage}`,
    p_prefix: prefix,
  });

  const sjNumber = seqNo
    ? String(seqNo)
    : `${prefix}-${new Date().toISOString().slice(0, 7).replace("-", "")}-${Date.now().toString().slice(-4)}`;

  const fullPayload = {
    organization_id: orgId,
    sj_number: sjNumber,
    sj_type: input.sjType,
    issue_date: input.issueDate,
    reference_type: input.referenceType,
    reference_id: input.referenceId,
    production_order_id: input.productionOrderId ?? null,
    stage: input.stage,
    verification_status: "PENDING_VERIFICATION",
    status: "ISSUED",
    sender_company: snapshot.company_name,
    sender_address: snapshot.company_address,
    sender_contact: snapshot.company_phone,
    origin_warehouse: snapshot.default_origin_warehouse,
    recipient_name: input.recipientName,
    recipient_pic: input.recipientPic ?? null,
    recipient_address: input.recipientAddress ?? null,
    recipient_phone: input.recipientPhone ?? null,
    sender_pic: input.userName,
    driver_name: input.driverName ?? null,
    vehicle_no: input.vehicleNo ?? null,
    notes: input.notes ?? null,
    prepared_by: input.userName,
    handed_over_by: input.driverName || input.userName,
    received_by: input.recipientPic || input.recipientName,
    template_snapshot: snapshot,
    created_by: input.userId,
  };

  let { data: sj, error: sjErr } = await admin
    .from("delivery_orders")
    .insert(fullPayload)
    .select()
    .single();

  // Compatibility fallback if 0008 hasn't been applied to remote DB yet
  if (sjErr && (sjErr.message.includes("production_order_id") || sjErr.message.includes("sj_type") || sjErr.message.includes("verification_status"))) {
    const legacyPayload = {
      organization_id: orgId,
      sj_number: sjNumber,
      sj_type: input.sjType === "FINISHED_FROM_VENDOR" ? "FINISHED_FROM_VENDOR" : "FABRIC_TO_VENDOR",
      issue_date: input.issueDate,
      reference_type: input.referenceType,
      reference_id: input.referenceId,
      status: "ISSUED",
      sender_company: snapshot.company_name,
      sender_address: snapshot.company_address,
      sender_contact: snapshot.company_phone,
      origin_warehouse: snapshot.default_origin_warehouse,
      recipient_name: input.recipientName,
      recipient_pic: input.recipientPic ?? null,
      recipient_address: input.recipientAddress ?? null,
      recipient_phone: input.recipientPhone ?? null,
      sender_pic: input.userName,
      driver_name: input.driverName ?? null,
      vehicle_no: input.vehicleNo ?? null,
      notes: input.notes ?? null,
      prepared_by: input.userName,
      handed_over_by: input.driverName || input.userName,
      received_by: input.recipientPic || input.recipientName,
      template_snapshot: snapshot,
      created_by: input.userId,
    };
    const retry = await admin.from("delivery_orders").insert(legacyPayload).select().single();
    sj = retry.data;
    sjErr = retry.error;
  }

  if (sjErr || !sj) {
    throw new Error(sjErr?.message ?? "Gagal membuat Surat Jalan");
  }

  if (input.items.length > 0) {
    await admin.from("delivery_order_items").insert(
      input.items.map((it) => ({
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
  }

  return sj;
}

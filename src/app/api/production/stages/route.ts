import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/server";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { createAutoSuratJalan } from "@/lib/production/surat-jalan";
import { syncProductionOrderInDb } from "@/lib/production/sync";

const cuttingDispatchSchema = z.object({
  action: z.literal("cutting_dispatch"),
  production_order_id: z.string().uuid(),
  cutter_vendor_id: z.string().uuid(),
  fabric_id: z.string().uuid().optional(),
  qty_sent: z.coerce.number().positive(),
  dispatch_date: z.string().min(8),
  driver_name: z.string().trim().max(100).optional().nullable(),
  vehicle_no: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
});

const verifyDispatchSchema = z.object({
  action: z.literal("verify_dispatch"),
  dispatch_id: z.string().uuid(),
  verification_notes: z.string().trim().max(300).optional().nullable(),
});

const cuttingVerificationSchema = z.object({
  action: z.literal("verify_cutting_result"),
  production_order_id: z.string().uuid(),
  dispatch_id: z.string().uuid().optional().nullable(),
  fabric_sent_qty: z.coerce.number().min(0),
  fabric_used_qty: z.coerce.number().min(0),
  damaged_fabric_qty: z.coerce.number().min(0).default(0),
  missing_fabric_qty: z.coerce.number().min(0).default(0),
  leftover_fabric_qty: z.coerce.number().min(0).default(0),
  discrepancy_reason: z.string().trim().max(500).optional().nullable(),
  discrepancy_confirmed: z.boolean().default(false),
  is_finalized: z.boolean().default(false),
  cutting_service_rate: z.coerce.number().min(0).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  fabric_results: z
    .array(
      z.object({
        fabric_id: z.string().uuid(),
        fabric_name: z.string().optional(),
        color: z.string().optional(),
        unit: z.string().optional(),
        sent_qty: z.coerce.number().min(0).default(0),
        used_qty: z.coerce.number().min(0).default(0),
        damaged_qty: z.coerce.number().min(0).default(0),
        missing_qty: z.coerce.number().min(0).default(0),
        leftover_qty: z.coerce.number().min(0).default(0),
      })
    )
    .optional(),
  sku_results: z
    .array(
      z.object({
        production_order_item_id: z.string().uuid(),
        cut_completed_qty: z.coerce.number().int().min(0),
      })
    )
    .min(1),
});

const cmtDispatchSchema = z.object({
  action: z.literal("cmt_dispatch"),
  production_order_id: z.string().uuid(),
  vendor_id: z.string().uuid(),
  dispatch_date: z.string().min(8),
  driver_name: z.string().trim().max(100).optional().nullable(),
  vehicle_no: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  sewing_rate_override: z.coerce.number().min(0).optional(),
  idempotency_key: z.string().trim().max(120).optional().nullable(),
  items: z
    .array(
      z.object({
        production_order_item_id: z.string().uuid(),
        pcs_qty: z.coerce.number().int().positive(),
      })
    )
    .min(1),
});

const saveSewingAllocationsSchema = z.object({
  action: z.literal("save_sewing_allocations"),
  production_order_id: z.string().uuid(),
  issue_surat_jalan: z.boolean().default(false),
  dispatch_date: z.string().min(8).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  allocations: z
    .array(
      z.object({
        production_order_item_id: z.string().uuid(),
        vendor_id: z.string().uuid(),
        allocated_qty: z.coerce.number().int().min(0),
        notes: z.string().trim().max(300).optional().nullable(),
      })
    )
    .default([]),
});

const stagePostSchema = z.discriminatedUnion("action", [
  cuttingDispatchSchema,
  verifyDispatchSchema,
  cuttingVerificationSchema,
  cmtDispatchSchema,
  saveSewingAllocationsSchema,
]);

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ dispatches: [], cuttingVerifications: [], deliveryOrders: [], receivings: [] });

  const { searchParams } = new URL(request.url);
  const poId = searchParams.get("production_order_id");
  if (!poId) {
    return NextResponse.json({ error: "production_order_id wajib diisi" }, { status: 400 });
  }

  const admin = createAdminClient();
  const [dispRes, cutRes, sjRes, recRes, costRes, allocRes] = await Promise.all([
    admin
      .from("production_dispatches")
      .select("*, production_vendors ( id, name, pic_name, phone, address ), fabric_items ( fabric_code, name, color, unit ), delivery_orders ( id, sj_number, status )")
      .eq("organization_id", orgId)
      .eq("production_order_id", poId)
      .order("created_at", { ascending: false }),
    admin
      .from("production_cutting_verifications")
      .select("*, verifier:profiles!production_cutting_verifications_verified_by_fkey ( full_name )")
      .eq("organization_id", orgId)
      .eq("production_order_id", poId)
      .order("verified_at", { ascending: false }),
    admin
      .from("delivery_orders")
      .select("*, delivery_order_items (*)")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
    admin
      .from("production_receivings")
      .select("*, production_receiving_items (*)")
      .eq("organization_id", orgId)
      .eq("production_order_id", poId)
      .order("receiving_date", { ascending: false }),
    admin
      .from("production_costs")
      .select("id, cost_category, description, estimated_amount, actual_amount, posted_status, created_at")
      .eq("organization_id", orgId)
      .eq("production_order_id", poId)
      .order("created_at", { ascending: false }),
    admin
      .from("production_sewing_allocations")
      .select("*, production_vendors ( id, name )")
      .eq("organization_id", orgId)
      .eq("production_order_id", poId)
      .order("created_at", { ascending: true }),
  ]);

  const dispatches = dispRes.data ?? [];
  const dispatchIds = new Set(dispatches.map((d) => d.id));
  const deliveryOrders = (sjRes.data ?? []).filter(
    (sj) =>
      (sj as Record<string, unknown>).production_order_id === poId ||
      (sj.reference_id && (sj.reference_id === poId || dispatchIds.has(sj.reference_id)))
  );

  return NextResponse.json({
    dispatches,
    cuttingVerifications: cutRes.error ? [] : cutRes.data ?? [],
    deliveryOrders,
    receivings: recRes.data ?? [],
    costs: costRes.data ?? [],
    sewingAllocations: allocRes.error ? [] : allocRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = stagePostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload tahapan produksi tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.action === "cutting_dispatch") {
    if (!ctx.permissions.includes("production.dispatch.create")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (d.idempotency_key) {
      const { data: existing } = await admin
        .from("production_dispatches")
        .select("*")
        .eq("idempotency_key", d.idempotency_key)
        .maybeSingle();
      if (existing) return NextResponse.json({ dispatch: existing, duplicate: true });
    }

    const [{ data: po }, { data: cutter }] = await Promise.all([
      admin
        .from("production_orders")
        .select("*, fabric_items ( id, fabric_code, name, color, unit )")
        .eq("id", d.production_order_id)
        .eq("organization_id", orgId)
        .single(),
      admin
        .from("production_vendors")
        .select("*")
        .eq("id", d.cutter_vendor_id)
        .eq("organization_id", orgId)
        .single(),
    ]);

    if (!po) return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });
    if (!cutter) return NextResponse.json({ error: "Vendor pemotong tidak ditemukan" }, { status: 404 });

    const fabricId = d.fabric_id ?? po.fabric_id;
    const [{ data: bal }, { data: fabric }, { data: poResv }] = await Promise.all([
      admin
        .from("fabric_balances")
        .select("*")
        .eq("fabric_id", fabricId)
        .eq("organization_id", orgId)
        .maybeSingle(),
      admin.from("fabric_items").select("*").eq("id", fabricId).single(),
      admin
        .from("production_order_fabric_reservations")
        .select("*")
        .eq("production_order_id", po.id)
        .eq("fabric_id", fabricId)
        .maybeSingle(),
    ]);

    const poReservedRem = poResv
      ? Math.max(0, Number(poResv.reserved_qty) - Number(poResv.dispatched_qty) - Number(poResv.released_qty))
      : Math.max(0, Number(po.allocated_fabric_qty ?? 0) - Number(po.dispatched_fabric_qty ?? 0));
    const availForThisPo = Number(bal?.available_qty ?? 0) + Math.min(poReservedRem, Number(bal?.reserved_qty ?? 0));
    if (availForThisPo < d.qty_sent) {
      return NextResponse.json(
        { error: `Stok kain tidak mencukupi (tersedia+reserve PO ini: ${availForThisPo} roll, diminta: ${d.qty_sent} roll)` },
        { status: 400 }
      );
    }

    const { data: dspNo } = await admin.rpc("next_document_number", {
      p_org_id: orgId,
      p_doc_type: "CUTTING_DISPATCH",
      p_prefix: "DSP-CUT",
    });
    const dispatchNo = dspNo ? String(dspNo) : `DSP-CUT-${Date.now().toString().slice(-6)}`;

    const dispatchInsert: Record<string, unknown> = {
      organization_id: orgId,
      dispatch_no: dispatchNo,
      idempotency_key: d.idempotency_key ?? null,
      dispatch_date: d.dispatch_date,
      production_order_id: po.id,
      vendor_id: cutter.id,
      fabric_id: fabricId,
      qty_sent: d.qty_sent,
      unit: "roll",
      target_qty: po.target_qty,
      sender_pic: ctx.profile.full_name,
      receiver_pic: cutter.pic_name ?? cutter.name,
      notes: d.notes ?? null,
      stage: "CUTTING",
      verification_status: "PENDING_VERIFICATION",
      created_by: ctx.profile.id,
    };

    const { data: dispatch, error: dspErr } = await admin
      .from("production_dispatches")
      .insert(dispatchInsert)
      .select()
      .single();

    if (dspErr || !dispatch) {
      return NextResponse.json({ error: dspErr?.message ?? "Gagal membuat permintaan pengiriman pemotong" }, { status: 400 });
    }

    const sj = await createAutoSuratJalan({
      admin,
      orgId,
      userId: ctx.profile.id,
      userName: ctx.profile.full_name,
      productionOrderId: po.id,
      stage: "CUTTING",
      sjType: "FABRIC_TO_CUTTER",
      issueDate: d.dispatch_date,
      referenceType: "production_dispatch",
      referenceId: dispatch.id,
      recipientName: cutter.name,
      recipientPic: cutter.pic_name,
      recipientAddress: cutter.address,
      recipientPhone: cutter.phone,
      recipientMapsUrl: (cutter as { maps_url?: string | null }).maps_url ?? null,
      driverName: d.driver_name,
      vehicleNo: d.vehicle_no,
      notes: d.notes ?? `Pengiriman kain tahap pemotongan PO ${po.po_number}`,
      items: [
        {
          item_name: fabric?.name ?? "Kain Produksi",
          item_code: fabric?.fabric_code ?? null,
          sku: po.po_number,
          variant_info: fabric?.color ?? null,
          quantity: d.qty_sent,
          unit: "roll",
          notes: `Pemotongan untuk PO ${po.po_number}`,
        },
      ],
    });

    await admin
      .from("production_dispatches")
      .update({ delivery_order_id: sj.id })
      .eq("id", dispatch.id);

    await admin
      .from("production_orders")
      .update({
        cutter_vendor_id: cutter.id,
        status: "CUTTING_PENDING_VERIFY",
        updated_at: new Date().toISOString(),
      })
      .eq("id", po.id);

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: po.id,
      event_type: "CUTTING_DISPATCH_REQUESTED",
      event_label: `Permintaan kirim kain ke Pemotong ${cutter.name} (${d.qty_sent} roll) · SJ ${sj.sj_number} (Menunggu Verifikasi)`,
      quantity: d.qty_sent,
      actor_id: ctx.profile.id,
      notes: d.notes ?? null,
    });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "production",
      organizationId: orgId,
      action: "CUTTING_DISPATCH_CREATED",
      entityType: "production_dispatches",
      entityId: dispatch.id,
      metadata: { po_number: po.po_number, sj_number: sj.sj_number, qty_sent: d.qty_sent },
    });

    return NextResponse.json({ dispatch, suratJalan: sj }, { status: 201 });
  }

  if (d.action === "verify_dispatch") {
    if (!ctx.permissions.includes("production.dispatch.approve") && !ctx.permissions.includes("production.dispatch.create")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: dispatch } = await admin
      .from("production_dispatches")
      .select("*")
      .eq("id", d.dispatch_id)
      .eq("organization_id", orgId)
      .single();

    if (!dispatch) return NextResponse.json({ error: "Data pengiriman tidak ditemukan" }, { status: 404 });
    if (dispatch.verification_status === "VERIFIED") {
      return NextResponse.json({ duplicate: true, message: "Pengiriman sudah diverifikasi sebelumnya" });
    }

    const { data: po } = await admin
      .from("production_orders")
      .select("*")
      .eq("id", dispatch.production_order_id)
      .single();
    if (!po) return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });

    const nowIso = new Date().toISOString();
    const stage = dispatch.stage ?? "CUTTING";

    if (stage === "CUTTING") {
      const [{ data: bal }, { data: poResv }] = await Promise.all([
        admin
          .from("fabric_balances")
          .select("*")
          .eq("fabric_id", dispatch.fabric_id)
          .eq("organization_id", orgId)
          .single(),
        admin
          .from("production_order_fabric_reservations")
          .select("*")
          .eq("production_order_id", po.id)
          .eq("fabric_id", dispatch.fabric_id)
          .maybeSingle(),
      ]);

      const qty = Number(dispatch.qty_sent);
      const poResvRem = poResv
        ? Math.max(0, Number(poResv.reserved_qty) - Number(poResv.dispatched_qty) - Number(poResv.released_qty))
        : Math.max(0, Number(po.allocated_fabric_qty) - Number(po.dispatched_fabric_qty));
      const fromReserved = Math.min(qty, poResvRem, Number(bal?.reserved_qty ?? 0));
      const fromAvailable = qty - fromReserved;
      if (!bal || Number(bal.available_qty) < fromAvailable) {
        return NextResponse.json({ error: "Stok kain available tidak mencukupi saat verifikasi pengiriman" }, { status: 400 });
      }

      await admin
        .from("fabric_balances")
        .update({
          reserved_qty: Number(bal.reserved_qty) - fromReserved,
          available_qty: Number(bal.available_qty) - fromAvailable,
          in_vendor_qty: Number(bal.in_vendor_qty) + qty,
          updated_at: nowIso,
        })
        .eq("fabric_id", dispatch.fabric_id);

      if (poResv && fromReserved > 0) {
        await admin
          .from("production_order_fabric_reservations")
          .update({
            dispatched_qty: Number(poResv.dispatched_qty) + fromReserved,
            updated_at: nowIso,
          })
          .eq("id", poResv.id);
      }

      await admin.from("fabric_movements").insert({
        organization_id: orgId,
        movement_code: `${dispatch.dispatch_no}-VRF`,
        fabric_id: dispatch.fabric_id,
        movement_type: "DISPATCH_TO_VENDOR",
        qty_delta: qty,
        bucket_from: fromReserved > 0 ? "RESERVED/AVAILABLE" : "AVAILABLE",
        bucket_to: "IN_VENDOR",
        reference_type: "production_dispatch",
        reference_id: dispatch.id,
        production_order_id: po.id,
        notes: d.verification_notes ?? `Verifikasi pengiriman kain ke pemotong (${dispatch.dispatch_no})`,
        created_by: ctx.profile.id,
      });

      await admin
        .from("production_orders")
        .update({
          dispatched_fabric_qty: Number(po.dispatched_fabric_qty) + qty,
          cutting_sent_fabric_qty: Number(po.cutting_sent_fabric_qty ?? 0) + qty,
          cutting_in_progress_qty: Number(po.cutting_in_progress_qty ?? 0) + qty,
          status: "IN_CUTTING",
          updated_at: nowIso,
        })
        .eq("id", po.id);
    } else {
      const pcsQty = Number(dispatch.pcs_qty ?? 0);
      const alreadyReceived = Number(po.good_received_qty ?? 0) + Number(po.defect_qty ?? 0) + Number(po.shortage_qty ?? 0);
      await admin
        .from("production_orders")
        .update({
          in_production_qty: Number(po.in_production_qty ?? 0) + pcsQty,
          status: alreadyReceived > 0 ? "PARTIALLY_RECEIVED" : "IN_PRODUCTION",
          updated_at: nowIso,
        })
        .eq("id", po.id);
    }

    await admin
      .from("production_dispatches")
      .update({
        verification_status: "VERIFIED",
        verified_by: ctx.profile.id,
        verified_at: nowIso,
      })
      .eq("id", dispatch.id);

    if (dispatch.delivery_order_id) {
      await admin
        .from("delivery_orders")
        .update({
          verification_status: "VERIFIED",
          verified_by: ctx.profile.id,
          verified_at: nowIso,
          verification_notes: d.verification_notes ?? "Pengiriman diverifikasi melalui Production Order",
          updated_at: nowIso,
        })
        .eq("id", dispatch.delivery_order_id);
    }

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: po.id,
      event_type: stage === "CUTTING" ? "CUTTING_DISPATCH_VERIFIED" : "CMT_DISPATCH_VERIFIED",
      event_label:
        stage === "CUTTING"
          ? `Pengiriman kain ke Pemotong diverifikasi (${dispatch.dispatch_no})`
          : `Pengiriman hasil potong ke Vendor CMT diverifikasi (${dispatch.pcs_qty} pcs · ${dispatch.dispatch_no})`,
      quantity: stage === "CUTTING" ? Number(dispatch.qty_sent) : Number(dispatch.pcs_qty ?? 0),
      actor_id: ctx.profile.id,
      notes: d.verification_notes ?? null,
    });

    await syncProductionOrderInDb(admin, po.id, orgId);

    return NextResponse.json({ ok: true });
  }

  if (d.action === "verify_cutting_result") {
    if (!ctx.permissions.includes("production.order.edit")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: po } = await admin
      .from("production_orders")
      .select("*, production_order_items (*)")
      .eq("id", d.production_order_id)
      .eq("organization_id", orgId)
      .single();

    if (!po) return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });

    const { data: existingFinal } = await admin
      .from("production_cutting_verifications")
      .select("id")
      .eq("production_order_id", po.id)
      .eq("is_finalized", true)
      .limit(1);

    if (po.status === "CUTTING_COMPLETED" || (existingFinal && existingFinal.length > 0)) {
      return NextResponse.json(
        { error: "Tahap pemotongan sudah difinalisasi & terkunci." },
        { status: 409 }
      );
    }

    const fabricRows = d.fabric_results && d.fabric_results.length > 0 ? d.fabric_results : null;
    const effSentQty = fabricRows
      ? fabricRows.reduce((s, r) => s + Number(r.sent_qty || 0), 0)
      : d.fabric_sent_qty;
    const effUsedQty = fabricRows
      ? fabricRows.reduce((s, r) => s + Number(r.used_qty || 0), 0)
      : d.fabric_used_qty;
    const effDamagedQty = fabricRows
      ? fabricRows.reduce((s, r) => s + Number(r.damaged_qty || 0), 0)
      : d.damaged_fabric_qty;
    const effMissingQty = fabricRows
      ? fabricRows.reduce((s, r) => s + Number(r.missing_qty || 0), 0)
      : d.missing_fabric_qty;
    const effLeftoverQty = fabricRows
      ? fabricRows.reduce((s, r) => s + Number(r.leftover_qty || 0), 0)
      : d.leftover_fabric_qty;

    const totalCutPcs = d.sku_results.reduce((s, r) => s + r.cut_completed_qty, 0);
    const hasDiscrepancy = effDamagedQty > 0 || effMissingQty > 0;

    if (d.is_finalized && hasDiscrepancy && (!d.discrepancy_confirmed || !d.discrepancy_reason?.trim())) {
      return NextResponse.json(
        {
          error:
            "Terdapat kain rusak/hilang saat pemotongan. Wajib isi alasan selisih dan centang konfirmasi sebelum menyelesaikan pemotongan.",
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: verification, error: verErr } = await admin
      .from("production_cutting_verifications")
      .insert({
        organization_id: orgId,
        production_order_id: po.id,
        dispatch_id: d.dispatch_id ?? null,
        fabric_sent_qty: effSentQty,
        cut_pcs_qty: totalCutPcs,
        fabric_used_qty: effUsedQty,
        damaged_fabric_qty: effDamagedQty,
        missing_fabric_qty: effMissingQty,
        leftover_fabric_qty: effLeftoverQty,
        discrepancy_reason: d.discrepancy_reason ?? null,
        discrepancy_confirmed: d.discrepancy_confirmed,
        is_finalized: d.is_finalized,
        sku_breakdown: fabricRows
          ? { skus: d.sku_results, fabrics: fabricRows }
          : d.sku_results,
        notes: d.notes ?? null,
        verified_by: ctx.profile.id,
        verified_at: nowIso,
      })
      .select()
      .single();

    if (verErr) {
      return NextResponse.json({ error: verErr.message }, { status: 400 });
    }

    // Update per-SKU cut_completed_qty and sync target_qty to actual cut result (Spec §3.2)
    const poItemsMapForCut = new Map(
      ((po.production_order_items ?? []) as Array<{ id: string; sku: string; cmt_dispatched_qty?: number }>).map((it) => [it.id, it])
    );
    for (const r of d.sku_results) {
      const existingIt = poItemsMapForCut.get(r.production_order_item_id);
      if (!existingIt) continue;
      const alreadyAllocated = Number(existingIt.cmt_dispatched_qty ?? 0);
      if (r.cut_completed_qty < alreadyAllocated) {
        return NextResponse.json(
          {
            error: `Hasil cutting SKU ${existingIt.sku} (${r.cut_completed_qty} pcs) tidak boleh lebih kecil dari jumlah yang sudah dialokasikan ke vendor (${alreadyAllocated} pcs).`,
          },
          { status: 400 }
        );
      }
    }

    for (const r of d.sku_results) {
      const { error: itemUpdErr } = await admin
        .from("production_order_items")
        .update({
          cut_completed_qty: r.cut_completed_qty,
          target_qty: r.cut_completed_qty,
        })
        .eq("id", r.production_order_item_id)
        .eq("production_order_id", po.id);
      if (itemUpdErr) {
        return NextResponse.json({ error: itemUpdErr.message }, { status: 400 });
      }
    }

    // Reconcile fabric_balances per fabric row (consume from in_vendor_qty first, then PO's reserved_qty)
    const reconcileList = fabricRows ?? [
      {
        fabric_id: po.fabric_id,
        used_qty: effUsedQty,
        damaged_qty: effDamagedQty,
        missing_qty: effMissingQty,
        leftover_qty: effLeftoverQty,
      },
    ];

    for (const fItem of reconcileList) {
      const fTotalOut =
        Number(fItem.used_qty || 0) +
        Number(fItem.damaged_qty || 0) +
        Number(fItem.missing_qty || 0) +
        Number(fItem.leftover_qty || 0);
      if (fTotalOut <= 0) continue;

      const [{ data: bal }, { data: poResv }] = await Promise.all([
        admin
          .from("fabric_balances")
          .select("*")
          .eq("fabric_id", fItem.fabric_id)
          .eq("organization_id", orgId)
          .maybeSingle(),
        admin
          .from("production_order_fabric_reservations")
          .select("*")
          .eq("production_order_id", po.id)
          .eq("fabric_id", fItem.fabric_id)
          .maybeSingle(),
      ]);

      if (bal) {
        const fromInVendor = Math.min(fTotalOut, Number(bal.in_vendor_qty ?? 0));
        const remainingOut = fTotalOut - fromInVendor;
        const poResvRem = poResv
          ? Math.max(0, Number(poResv.reserved_qty) - Number(poResv.dispatched_qty) - Number(poResv.released_qty))
          : 0;
        const fromReserved = Math.min(remainingOut, poResvRem, Number(bal.reserved_qty ?? 0));

        await admin
          .from("fabric_balances")
          .update({
            in_vendor_qty: Math.max(0, Number(bal.in_vendor_qty) - fromInVendor),
            reserved_qty: Math.max(0, Number(bal.reserved_qty) - fromReserved),
            consumed_qty: Number(bal.consumed_qty) + Number(fItem.used_qty || 0),
            waste_qty:
              Number(bal.waste_qty) +
              Number(fItem.damaged_qty || 0) +
              Number(fItem.missing_qty || 0),
            available_qty: Number(bal.available_qty) + Number(fItem.leftover_qty || 0),
            updated_at: nowIso,
          })
          .eq("fabric_id", fItem.fabric_id);

        if (poResv && fromReserved > 0) {
          await admin
            .from("production_order_fabric_reservations")
            .update({
              dispatched_qty: Number(poResv.dispatched_qty) + fromReserved,
              updated_at: nowIso,
            })
            .eq("id", poResv.id);
        }

        if (Number(fItem.leftover_qty || 0) > 0) {
          await admin.from("fabric_movements").insert({
            organization_id: orgId,
            movement_code: `CUT-RET-${Date.now().toString().slice(-6)}-${String(fItem.fabric_id).slice(0, 4)}`,
            fabric_id: fItem.fabric_id,
            movement_type: "RETURN_FROM_VENDOR",
            qty_delta: Number(fItem.leftover_qty),
            bucket_from: "IN_VENDOR",
            bucket_to: "AVAILABLE",
            reference_type: "cutting_verification",
            reference_id: verification.id,
            production_order_id: po.id,
            notes: "Sisa bahan dari proses pemotongan dikembalikan ke stok available",
            created_by: ctx.profile.id,
          });
        }
        const fWaste = Number(fItem.damaged_qty || 0) + Number(fItem.missing_qty || 0);
        if (fWaste > 0) {
          await admin.from("fabric_movements").insert({
            organization_id: orgId,
            movement_code: `CUT-WST-${Date.now().toString().slice(-6)}-${String(fItem.fabric_id).slice(0, 4)}`,
            fabric_id: fItem.fabric_id,
            movement_type: "WASTE",
            qty_delta: fWaste,
            bucket_from: "IN_VENDOR",
            bucket_to: "WASTE",
            reference_type: "cutting_verification",
            reference_id: verification.id,
            production_order_id: po.id,
            notes: d.discrepancy_reason ?? "Kain rusak / hilang saat pemotongan",
            created_by: ctx.profile.id,
          });
        }
      }
    }

    // Recalculate estimated cutting & sewing costs from actual cut pcs using product tariffs
    const poItemsList = (po.production_order_items ?? []) as Array<{ id: string; variant_id: string }>;
    const variantIds = Array.from(new Set(poItemsList.map((it) => it.variant_id)));
    const [{ data: varRows }, { data: tariffSetting }] = await Promise.all([
      variantIds.length > 0
        ? admin.from("product_variants").select("id, product_id").in("id", variantIds)
        : Promise.resolve({ data: [] as Array<{ id: string; product_id: string }> }),
      admin
        .from("platform_settings")
        .select("setting_value")
        .eq("organization_id", orgId)
        .eq("setting_key", "production_tariffs")
        .maybeSingle(),
    ]);
    const varProdMap = new Map((varRows ?? []).map((v) => [v.id, v.product_id]));
    const tariffsMap =
      (tariffSetting?.setting_value as { tariffs?: Record<string, { cutting_rate: number; sewing_rate: number }> } | null)
        ?.tariffs ?? {};
    const cutByItemId = new Map(d.sku_results.map((r) => [r.production_order_item_id, r.cut_completed_qty]));
    let estCutting = 0;
    let estSewing = 0;
    for (const it of poItemsList) {
      const cutQty = Number(cutByItemId.get(it.id) ?? 0);
      const pid = varProdMap.get(it.variant_id);
      const t = pid ? tariffsMap[pid] : undefined;
      if (t && cutQty > 0) {
        estCutting += cutQty * Number(t.cutting_rate || 0);
        estSewing += cutQty * Number(t.sewing_rate || 0);
      }
    }

    const totalAccountedOut = effUsedQty + effDamagedQty + effMissingQty + effLeftoverQty;
    const poUpdates: Record<string, unknown> = {
      cut_completed_qty: totalCutPcs,
      target_qty: totalCutPcs,
      estimated_cutting_cost: estCutting,
      estimated_sewing_cost: estSewing,
      consumed_fabric_qty: Number(po.consumed_fabric_qty ?? 0) + effUsedQty,
      cutting_damaged_fabric_qty: Number(po.cutting_damaged_fabric_qty ?? 0) + effDamagedQty,
      cutting_missing_fabric_qty: Number(po.cutting_missing_fabric_qty ?? 0) + effMissingQty,
      cutting_leftover_fabric_qty: Number(po.cutting_leftover_fabric_qty ?? 0) + effLeftoverQty,
      cutting_in_progress_qty: Math.max(0, Number(po.cutting_in_progress_qty ?? 0) - totalAccountedOut),
      updated_at: nowIso,
    };

    if (d.is_finalized) {
      poUpdates.status = "CUTTING_COMPLETED";
      poUpdates.cutting_completed_at = nowIso;
      poUpdates.cutting_completed_by = ctx.profile.id;
    }

    const { error: poUpdErr } = await admin
      .from("production_orders")
      .update(poUpdates)
      .eq("id", po.id);

    if (poUpdErr) {
      return NextResponse.json(
        { error: `Gagal memperbarui header Production Order: ${poUpdErr.message}` },
        { status: 500 }
      );
    }

    await syncProductionOrderInDb(admin, po.id, orgId);

    // Log Finance obligation hook (Pending Cost or Estimated bill) on cutting finalization
    if (d.is_finalized && po.cutter_vendor_id) {
      const { data: cutter } = await admin
        .from("production_vendors")
        .select("id, name, phone, sewing_rate")
        .eq("id", po.cutter_vendor_id)
        .maybeSingle();

      const rate = d.cutting_service_rate ?? Number(cutter?.sewing_rate ?? 0);
      const amount = Math.round(rate * totalCutPcs);
      const idempKey = `cutting-cost-${verification.id}`;

      await admin.from("production_costs").insert({
        organization_id: orgId,
        production_order_id: po.id,
        cost_category: "CUTTING",
        description: `Jasa Pemotongan ${po.po_number} (${totalCutPcs} pcs)`,
        estimated_amount: amount,
        actual_amount: amount,
        quantity: totalCutPcs,
        unit_rate: rate,
        vendor_id: po.cutter_vendor_id,
        posted_status: amount > 0 ? "POSTED" : "DRAFT",
        billing_status: amount > 0 ? "UNPAID" : "PENDING_COST",
        idempotency_key: idempKey,
        created_by: ctx.profile.id,
      });

      if (cutter) {
        const billCode = `AP-CUT-${po.po_number}-${Date.now().toString().slice(-4)}`;
        await admin.from("accounts_payable").insert({
          organization_id: orgId,
          bill_code: billCode,
          supplier_name: cutter.name,
          supplier_contact: cutter.phone ?? null,
          issue_date: nowIso.slice(0, 10),
          due_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          total_amount: amount,
          paid_amount: 0,
          status: amount > 0 ? "unpaid" : "pending_cost",
          source_type: "production_cutting",
          source_id: verification.id,
          idempotency_key: `ap-${idempKey}`,
          notes: `Jasa pemotongan PO ${po.po_number} (${totalCutPcs} pcs)`,
          created_by: ctx.profile.id,
        });
      }
    }

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: po.id,
      event_type: d.is_finalized ? "CUTTING_COMPLETED" : "CUTTING_VERIFIED",
      event_label: `${d.is_finalized ? "Pemotongan selesai" : "Verifikasi hasil potong"}: ${totalCutPcs} pcs selesai, rusak ${effDamagedQty}, hilang ${effMissingQty}, sisa ${effLeftoverQty}`,
      quantity: totalCutPcs,
      actor_id: ctx.profile.id,
      notes: d.discrepancy_reason ?? d.notes ?? null,
    });

    return NextResponse.json({ verification }, { status: 201 });
  }

  if (d.action === "save_sewing_allocations") {
    if (
      !ctx.permissions.includes("production.dispatch.create") &&
      !ctx.permissions.includes("production.order.edit")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const [{ data: po }, { data: existingAllocs }, { data: orgVendors }] = await Promise.all([
      admin
        .from("production_orders")
        .select("*, production_order_items (*)")
        .eq("id", d.production_order_id)
        .eq("organization_id", orgId)
        .single(),
      admin
        .from("production_sewing_allocations")
        .select("*")
        .eq("production_order_id", d.production_order_id)
        .eq("organization_id", orgId),
      admin
        .from("production_vendors")
        .select("*")
        .eq("organization_id", orgId),
    ]);

    if (!po) {
      return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });
    }
    if (po.status === "CANCELLED") {
      return NextResponse.json({ error: "Production Order sudah dibatalkan" }, { status: 400 });
    }

    const poItemsMap = new Map(
      ((po.production_order_items ?? []) as Array<Record<string, unknown>>).map((it) => [String(it.id), it])
    );
    const vendorMap = new Map((orgVendors ?? []).map((v) => [v.id, v]));

    // Deduplicate/sum incoming allocations by (item_id::vendor_id)
    const desiredMap = new Map<string, { itemId: string; vendorId: string; qty: number; notes: string | null }>();
    for (const row of d.allocations) {
      if (!poItemsMap.has(row.production_order_item_id)) {
        return NextResponse.json({ error: "Item SKU tidak termasuk dalam PO ini" }, { status: 400 });
      }
      if (!vendorMap.has(row.vendor_id)) {
        return NextResponse.json({ error: "Vendor penjahit tidak ditemukan" }, { status: 400 });
      }
      const key = `${row.production_order_item_id}::${row.vendor_id}`;
      const prev = desiredMap.get(key);
      if (prev) {
        prev.qty += row.allocated_qty;
        if (row.notes) prev.notes = row.notes;
      } else {
        desiredMap.set(key, {
          itemId: row.production_order_item_id,
          vendorId: row.vendor_id,
          qty: row.allocated_qty,
          notes: row.notes ?? null,
        });
      }
    }

    // Validate against already-received floor per (item_id, vendor_id)
    const existingList = existingAllocs ?? [];
    const existingMap = new Map(
      existingList.map((a) => [`${a.production_order_item_id}::${a.vendor_id}`, a])
    );
    for (const ex of existingList) {
      const key = `${ex.production_order_item_id}::${ex.vendor_id}`;
      const received =
        Number(ex.good_received_qty ?? 0) +
        Number(ex.defect_qty ?? 0) +
        Number(ex.shortage_qty ?? 0);
      const desiredQty = desiredMap.get(key)?.qty ?? 0;
      if (desiredQty < received) {
        const it = poItemsMap.get(ex.production_order_item_id);
        const vName = vendorMap.get(ex.vendor_id)?.name ?? "Vendor";
        return NextResponse.json(
          {
            error: `Alokasi ${vName} untuk SKU ${String(it?.sku ?? "")} (${desiredQty} pcs) tidak boleh lebih kecil dari jumlah yang sudah diterima Warehouse (${received} pcs).`,
          },
          { status: 400 }
        );
      }
    }

    // Validate total allocated per SKU <= actual cutting result
    const totalAllocByItem = new Map<string, number>();
    for (const des of desiredMap.values()) {
      if (des.qty <= 0) continue;
      totalAllocByItem.set(des.itemId, (totalAllocByItem.get(des.itemId) ?? 0) + des.qty);
    }
    for (const [itemId, totalAlloc] of totalAllocByItem.entries()) {
      const it = poItemsMap.get(itemId)!;
      const cutMax = Number(it.cut_completed_qty ?? 0);
      if (totalAlloc > cutMax) {
        return NextResponse.json(
          {
            error: `Total alokasi SKU ${String(it.sku ?? "")} (${totalAlloc} pcs) melebihi hasil cutting aktual (${cutMax} pcs).`,
          },
          { status: 400 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const positiveDeltaByVendor = new Map<string, Array<{ itemId: string; pcsQty: number }>>();

    // Delete removed or zeroed unreceived allocations
    for (const ex of existingList) {
      const key = `${ex.production_order_item_id}::${ex.vendor_id}`;
      const desired = desiredMap.get(key);
      if (!desired || desired.qty <= 0) {
        const { error: delErr } = await admin
          .from("production_sewing_allocations")
          .delete()
          .eq("id", ex.id);
        if (delErr) {
          return NextResponse.json({ error: delErr.message }, { status: 400 });
        }
      }
    }

    // Upsert active allocations and record positive deltas for optional SJ/Finance
    for (const [key, des] of desiredMap.entries()) {
      if (des.qty <= 0) continue;
      const ex = existingMap.get(key);
      const prevQty = ex ? Number(ex.allocated_qty ?? 0) : 0;
      const delta = des.qty - prevQty;
      if (delta > 0) {
        const list = positiveDeltaByVendor.get(des.vendorId) ?? [];
        list.push({ itemId: des.itemId, pcsQty: delta });
        positiveDeltaByVendor.set(des.vendorId, list);
      }

      if (ex) {
        if (des.qty !== prevQty || (des.notes ?? null) !== (ex.notes ?? null)) {
          const { error: updErr } = await admin
            .from("production_sewing_allocations")
            .update({
              allocated_qty: des.qty,
              notes: des.notes ?? d.notes ?? ex.notes ?? null,
              updated_at: nowIso,
            })
            .eq("id", ex.id);
          if (updErr) {
            return NextResponse.json({ error: updErr.message }, { status: 400 });
          }
        }
      } else {
        const { error: insErr } = await admin
          .from("production_sewing_allocations")
          .insert({
            organization_id: orgId,
            production_order_id: po.id,
            production_order_item_id: des.itemId,
            vendor_id: des.vendorId,
            allocated_qty: des.qty,
            notes: des.notes ?? d.notes ?? null,
            created_by: ctx.profile.id,
          });
        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 400 });
        }
      }
    }

    // Optionally generate Surat Jalan CMT & Finance obligation for positive deltas per vendor
    const createdSjs: Array<{ id: string; sj_number: string; vendor_name: string }> = [];
    const dispatchDate = d.dispatch_date ?? nowIso.slice(0, 10);

    if (d.issue_surat_jalan && positiveDeltaByVendor.size > 0) {
      for (const [vId, items] of positiveDeltaByVendor.entries()) {
        const cmtVendor = vendorMap.get(vId);
        if (!cmtVendor) continue;
        const totalDeltaPcs = items.reduce((s, x) => s + x.pcsQty, 0);
        if (totalDeltaPcs <= 0) continue;

        const { data: dspNo } = await admin.rpc("next_document_number", {
          p_org_id: orgId,
          p_doc_type: "CMT_DISPATCH",
          p_prefix: "DSP-CMT",
        });
        const dispatchNo = dspNo ? String(dspNo) : `DSP-CMT-${Date.now().toString().slice(-6)}`;

        const { data: dispatch, error: dspErr } = await admin
          .from("production_dispatches")
          .insert({
            organization_id: orgId,
            dispatch_no: dispatchNo,
            dispatch_date: dispatchDate,
            production_order_id: po.id,
            vendor_id: cmtVendor.id,
            fabric_id: po.fabric_id,
            qty_sent: totalDeltaPcs,
            unit: "pcs",
            target_qty: totalDeltaPcs,
            pcs_qty: totalDeltaPcs,
            items_snapshot: items.map((x) => ({
              production_order_item_id: x.itemId,
              pcs_qty: x.pcsQty,
            })),
            stage: "CMT",
            verification_status: "VERIFIED",
            verified_by: ctx.profile.id,
            verified_at: nowIso,
            sender_pic: ctx.profile.full_name,
            receiver_pic: cmtVendor.pic_name ?? cmtVendor.name,
            notes: d.notes ?? null,
            created_by: ctx.profile.id,
          })
          .select()
          .single();

        if (dspErr || !dispatch) {
          return NextResponse.json(
            { error: dspErr?.message ?? `Gagal membuat dispatch CMT untuk ${cmtVendor.name}` },
            { status: 400 }
          );
        }

        const sjItems = items.map((x) => {
          const poItem = poItemsMap.get(x.itemId)!;
          return {
            item_name: String(poItem.product_name ?? poItem.sku),
            item_code: po.po_number,
            sku: String(poItem.sku),
            variant_info: `${poItem.color ?? ""} / ${poItem.size ?? ""}`.trim(),
            quantity: x.pcsQty,
            unit: "pcs",
            notes: "Alokasi hasil potong untuk penjahitan CMT",
          };
        });

        const sj = await createAutoSuratJalan({
          admin,
          orgId,
          userId: ctx.profile.id,
          userName: ctx.profile.full_name,
          productionOrderId: po.id,
          stage: "CMT",
          sjType: "CUT_GOODS_TO_CMT",
          issueDate: dispatchDate,
          referenceType: "production_dispatch",
          referenceId: dispatch.id,
          recipientName: cmtVendor.name,
          recipientPic: cmtVendor.pic_name,
          recipientAddress: cmtVendor.address,
          recipientPhone: cmtVendor.phone,
          recipientMapsUrl: (cmtVendor as { maps_url?: string | null }).maps_url ?? null,
          notes: d.notes ?? `Alokasi jahit CMT ${cmtVendor.name} untuk PO ${po.po_number}`,
          items: sjItems,
        });

        await admin
          .from("production_dispatches")
          .update({ delivery_order_id: sj.id })
          .eq("id", dispatch.id);

        createdSjs.push({ id: sj.id, sj_number: sj.sj_number, vendor_name: cmtVendor.name });

        const rate = Number(cmtVendor.sewing_rate ?? 0);
        const amount = Math.round(rate * totalDeltaPcs);
        const idempCostKey = `cmt-cost-${dispatch.id}`;
        await admin.from("production_costs").insert({
          organization_id: orgId,
          production_order_id: po.id,
          cost_category: "SEWING",
          description: `Jasa Jahit/CMT ${po.po_number} (${totalDeltaPcs} pcs · ${cmtVendor.name})`,
          estimated_amount: amount,
          actual_amount: amount,
          quantity: totalDeltaPcs,
          unit_rate: rate,
          vendor_id: cmtVendor.id,
          posted_status: amount > 0 ? "POSTED" : "DRAFT",
          billing_status: amount > 0 ? "UNPAID" : "PENDING_COST",
          idempotency_key: idempCostKey,
          created_by: ctx.profile.id,
        });

        await admin.from("accounts_payable").insert({
          organization_id: orgId,
          bill_code: `AP-CMT-${po.po_number}-${Date.now().toString().slice(-4)}`,
          supplier_name: cmtVendor.name,
          supplier_contact: cmtVendor.phone ?? null,
          issue_date: dispatchDate,
          due_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          total_amount: amount,
          paid_amount: 0,
          status: amount > 0 ? "unpaid" : "pending_cost",
          source_type: "production_cmt",
          source_id: dispatch.id,
          idempotency_key: `ap-${idempCostKey}`,
          notes: `Jasa jahit CMT ${cmtVendor.name} untuk PO ${po.po_number} (${totalDeltaPcs} pcs)`,
          created_by: ctx.profile.id,
        });
      }
    }

    const syncedMetrics = await syncProductionOrderInDb(admin, po.id, orgId);

    // Summarize allocation distribution for event log
    const byVendorSum = new Map<string, number>();
    for (const des of desiredMap.values()) {
      if (des.qty <= 0) continue;
      const vn = vendorMap.get(des.vendorId)?.name ?? "Vendor";
      byVendorSum.set(vn, (byVendorSum.get(vn) ?? 0) + des.qty);
    }
    const distSummary = Array.from(byVendorSum.entries())
      .map(([n, q]) => `${n}: ${q} pcs`)
      .join(", ");

    await admin.from("production_order_events").insert({
      organization_id: orgId,
      production_order_id: po.id,
      event_type: "SEWING_ALLOCATION_UPDATED",
      event_label: `Alokasi vendor jahit diperbarui (${syncedMetrics?.allocatedTotal ?? 0}/${syncedMetrics?.cutTotal ?? 0} pcs)${distSummary ? ` — ${distSummary}` : ""}`,
      quantity: syncedMetrics?.allocatedTotal ?? 0,
      actor_id: ctx.profile.id,
      notes: d.notes ?? null,
    });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "production",
      organizationId: orgId,
      action: "SEWING_ALLOCATION_SAVED",
      entityType: "production_orders",
      entityId: po.id,
      metadata: {
        po_number: po.po_number,
        allocated_total: syncedMetrics?.allocatedTotal ?? 0,
        cut_total: syncedMetrics?.cutTotal ?? 0,
        vendors: distSummary,
        surat_jalan_count: createdSjs.length,
      },
    });

    return NextResponse.json({
      ok: true,
      metrics: syncedMetrics,
      createdSuratJalans: createdSjs,
    });
  }

  // action === "cmt_dispatch"
  if (!ctx.permissions.includes("production.dispatch.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (d.idempotency_key) {
    const { data: existing } = await admin
      .from("production_dispatches")
      .select("*")
      .eq("idempotency_key", d.idempotency_key)
      .maybeSingle();
    if (existing) return NextResponse.json({ dispatch: existing, duplicate: true });
  }

  const [{ data: po }, { data: cmtVendor }] = await Promise.all([
    admin
      .from("production_orders")
      .select("*, production_order_items (*), fabric_items ( fabric_code, name, color, unit )")
      .eq("id", d.production_order_id)
      .eq("organization_id", orgId)
      .single(),
    admin
      .from("production_vendors")
      .select("*")
      .eq("id", d.vendor_id)
      .eq("organization_id", orgId)
      .single(),
  ]);

  if (!po) return NextResponse.json({ error: "Production Order tidak ditemukan" }, { status: 404 });
  if (!cmtVendor) return NextResponse.json({ error: "Vendor CMT tidak ditemukan" }, { status: 404 });

  const poItemsMap = new Map(
    ((po.production_order_items ?? []) as Array<Record<string, unknown>>).map((it) => [String(it.id), it])
  );

  let totalCmtSendPcs = 0;
  const sjItems = [];
  for (const itemReq of d.items) {
    const poItem = poItemsMap.get(itemReq.production_order_item_id);
    if (!poItem) {
      return NextResponse.json({ error: "Item SKU Production Order tidak valid" }, { status: 400 });
    }
    const availableCut =
      Number(poItem.cut_completed_qty ?? 0) - Number(poItem.cmt_dispatched_qty ?? 0);
    if (itemReq.pcs_qty > availableCut) {
      return NextResponse.json(
        {
          error: `Pengiriman ke CMT untuk SKU ${poItem.sku} (${itemReq.pcs_qty} pcs) melebihi sisa hasil potong yang tersedia (${availableCut} pcs).`,
        },
        { status: 400 }
      );
    }
    totalCmtSendPcs += itemReq.pcs_qty;
    sjItems.push({
      item_name: String(poItem.product_name ?? poItem.sku),
      item_code: po.po_number,
      sku: String(poItem.sku),
      variant_info: `${poItem.color ?? ""} / ${poItem.size ?? ""}`.trim(),
      quantity: itemReq.pcs_qty,
      unit: "pcs",
      notes: "Komponen hasil potong untuk penjahitan CMT",
    });
  }

  const totalAvailPoCut = Number(po.cut_completed_qty ?? 0) - Number(po.cmt_dispatched_qty ?? 0);
  if (totalCmtSendPcs > totalAvailPoCut) {
    return NextResponse.json(
      { error: `Total kirim CMT (${totalCmtSendPcs} pcs) melebihi sisa hasil potong PO (${totalAvailPoCut} pcs)` },
      { status: 400 }
    );
  }

  const { data: dspNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "CMT_DISPATCH",
    p_prefix: "DSP-CMT",
  });
  const dispatchNo = dspNo ? String(dspNo) : `DSP-CMT-${Date.now().toString().slice(-6)}`;

  const { data: dispatch, error: dspErr } = await admin
    .from("production_dispatches")
    .insert({
      organization_id: orgId,
      dispatch_no: dispatchNo,
      idempotency_key: d.idempotency_key ?? null,
      dispatch_date: d.dispatch_date,
      production_order_id: po.id,
      vendor_id: cmtVendor.id,
      fabric_id: po.fabric_id,
      qty_sent: totalCmtSendPcs,
      unit: "pcs",
      target_qty: po.target_qty,
      pcs_qty: totalCmtSendPcs,
      items_snapshot: d.items,
      stage: "CMT",
      verification_status: "PENDING_VERIFICATION",
      sender_pic: ctx.profile.full_name,
      receiver_pic: cmtVendor.pic_name ?? cmtVendor.name,
      notes: d.notes ?? null,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (dspErr || !dispatch) {
    return NextResponse.json({ error: dspErr?.message ?? "Gagal membuat pengiriman CMT" }, { status: 400 });
  }

  const sj = await createAutoSuratJalan({
    admin,
    orgId,
    userId: ctx.profile.id,
    userName: ctx.profile.full_name,
    productionOrderId: po.id,
    stage: "CMT",
    sjType: "CUT_GOODS_TO_CMT",
    issueDate: d.dispatch_date,
    referenceType: "production_dispatch",
    referenceId: dispatch.id,
    recipientName: cmtVendor.name,
    recipientPic: cmtVendor.pic_name,
    recipientAddress: cmtVendor.address,
    recipientPhone: cmtVendor.phone,
    recipientMapsUrl: (cmtVendor as { maps_url?: string | null }).maps_url ?? null,
    driverName: d.driver_name,
    vehicleNo: d.vehicle_no,
    notes: d.notes ?? `Pengiriman hasil potong ke Vendor CMT ${cmtVendor.name} untuk PO ${po.po_number}`,
    items: sjItems,
  });

  await admin.from("production_dispatches").update({ delivery_order_id: sj.id }).eq("id", dispatch.id);

  // Immediately lock allocated quantities per SKU & per Vendor in production_sewing_allocations (Spec §4)
  for (const itemReq of d.items) {
    const poItem = poItemsMap.get(itemReq.production_order_item_id);
    if (poItem) {
      await admin
        .from("production_order_items")
        .update({
          cmt_dispatched_qty: Number(poItem.cmt_dispatched_qty ?? 0) + itemReq.pcs_qty,
        })
        .eq("id", itemReq.production_order_item_id);
    }

    const { data: existingAlloc } = await admin
      .from("production_sewing_allocations")
      .select("id, allocated_qty")
      .eq("production_order_item_id", itemReq.production_order_item_id)
      .eq("vendor_id", cmtVendor.id)
      .maybeSingle();

    if (existingAlloc) {
      await admin
        .from("production_sewing_allocations")
        .update({
          allocated_qty: Number(existingAlloc.allocated_qty) + itemReq.pcs_qty,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existingAlloc.id);
    } else {
      await admin.from("production_sewing_allocations").insert({
        organization_id: orgId,
        production_order_id: po.id,
        production_order_item_id: itemReq.production_order_item_id,
        vendor_id: cmtVendor.id,
        allocated_qty: itemReq.pcs_qty,
        notes: d.notes ?? null,
        created_by: ctx.profile.id,
      });
    }
  }

  const poAlreadyReceived =
    Number(po.good_received_qty ?? 0) +
    Number(po.defect_qty ?? 0) +
    Number(po.shortage_qty ?? 0);
  await admin
    .from("production_orders")
    .update({
      vendor_id: po.vendor_id ?? cmtVendor.id,
      cmt_dispatched_qty: Number(po.cmt_dispatched_qty ?? 0) + totalCmtSendPcs,
      status: poAlreadyReceived > 0 ? "PARTIALLY_RECEIVED" : "CMT_PENDING_VERIFY",
      updated_at: new Date().toISOString(),
    })
    .eq("id", po.id);

  // Create Finance obligation for CMT sewing
  const rate = d.sewing_rate_override ?? Number(cmtVendor.sewing_rate ?? 0);
  const amount = Math.round(rate * totalCmtSendPcs);
  const idempCostKey = `cmt-cost-${dispatch.id}`;
  await admin.from("production_costs").insert({
    organization_id: orgId,
    production_order_id: po.id,
    cost_category: "SEWING",
    description: `Jasa Jahit/CMT ${po.po_number} (${totalCmtSendPcs} pcs · ${cmtVendor.name})`,
    estimated_amount: amount,
    actual_amount: amount,
    quantity: totalCmtSendPcs,
    unit_rate: rate,
    vendor_id: cmtVendor.id,
    posted_status: amount > 0 ? "POSTED" : "DRAFT",
    billing_status: amount > 0 ? "UNPAID" : "PENDING_COST",
    idempotency_key: idempCostKey,
    created_by: ctx.profile.id,
  });

  await admin.from("accounts_payable").insert({
    organization_id: orgId,
    bill_code: `AP-CMT-${po.po_number}-${Date.now().toString().slice(-4)}`,
    supplier_name: cmtVendor.name,
    supplier_contact: cmtVendor.phone ?? null,
    issue_date: d.dispatch_date,
    due_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    total_amount: amount,
    paid_amount: 0,
    status: amount > 0 ? "unpaid" : "pending_cost",
    source_type: "production_cmt",
    source_id: dispatch.id,
    idempotency_key: `ap-${idempCostKey}`,
    notes: `Jasa jahit CMT ${cmtVendor.name} untuk PO ${po.po_number} (${totalCmtSendPcs} pcs)`,
    created_by: ctx.profile.id,
  });

  await admin.from("production_order_events").insert({
    organization_id: orgId,
    production_order_id: po.id,
    event_type: "CMT_DISPATCH_CREATED",
    event_label: `Pengiriman ke Vendor CMT ${cmtVendor.name} (${totalCmtSendPcs} pcs) · SJ ${sj.sj_number} (Menunggu Verifikasi)`,
    quantity: totalCmtSendPcs,
    actor_id: ctx.profile.id,
    notes: d.notes ?? null,
  });

  await syncProductionOrderInDb(admin, po.id, orgId);

  return NextResponse.json({ dispatch, suratJalan: sj }, { status: 201 });
}

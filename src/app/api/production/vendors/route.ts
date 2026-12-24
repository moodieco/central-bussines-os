import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/server";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createVendorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contact_name: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  pic_name: z.string().trim().max(100).optional().nullable(),
  maps_url: z.string().trim().max(500).optional().nullable(),
  work_type: z.string().trim().min(2).max(80).default("Jahit"),
  vendor_category: z.enum(["production", "cutter", "fabric"]).default("production"),
  sewing_rate: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});

const updateVendorSchema = createVendorSchema.partial().extend({
  id: z.string().uuid(),
  is_active: z.boolean().optional(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ vendors: [] });

  const admin = createAdminClient();
  const [vendorsRes, ordersRes, dispatchesRes, receivingsRes, allocsRes] = await Promise.all([
    admin
      .from("production_vendors")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    admin
      .from("production_orders")
      .select("id, vendor_id, cutter_vendor_id, po_number, target_qty, cut_completed_qty, cmt_dispatched_qty, in_production_qty, completed_sewing_qty, good_received_qty, defect_qty, shortage_qty, status, created_at, updated_at")
      .eq("organization_id", orgId),
    admin
      .from("production_dispatches")
      .select("id, dispatch_no, vendor_id, dispatch_date, qty_sent, production_order_id")
      .eq("organization_id", orgId)
      .order("dispatch_date", { ascending: false })
      .limit(200),
    admin
      .from("production_receivings")
      .select("id, receiving_no, vendor_id, receiving_date, production_order_id")
      .eq("organization_id", orgId)
      .order("receiving_date", { ascending: false })
      .limit(200),
    admin
      .from("production_sewing_allocations")
      .select("production_order_id, vendor_id, allocated_qty, good_received_qty, defect_qty, shortage_qty")
      .eq("organization_id", orgId),
  ]);

  if (vendorsRes.error) {
    return NextResponse.json({ error: vendorsRes.error.message }, { status: 500 });
  }

  const orders = ordersRes.data ?? [];
  const dispatches = dispatchesRes.data ?? [];
  const receivings = receivingsRes.data ?? [];
  const allocs = allocsRes.error ? [] : (allocsRes.data ?? []);

  const enriched = (vendorsRes.data ?? []).map((v) => {
    const vCategory =
      (v as Record<string, unknown>).vendor_category ??
      ((v.work_type ?? "").toLowerCase().includes("potong")
        ? "cutter"
        : (v.work_type ?? "").toLowerCase().includes("kain") || (v.work_type ?? "").toLowerCase().includes("fabric")
        ? "fabric"
        : "production");

    const vAllocs = allocs.filter((a) => a.vendor_id === v.id);
    const allocPoIds = new Set(vAllocs.map((a) => a.production_order_id));

    let totalJobs = 0;
    let inProgressUnits = 0;
    let completedUnits = 0;
    let unreturnedUnits = 0;

    if (vCategory === "cutter") {
      const cOrders = orders.filter((o) => o.cutter_vendor_id === v.id && o.status !== "CANCELLED");
      totalJobs = cOrders.length;
      completedUnits = cOrders.reduce((s, o) => s + Number(o.cut_completed_qty || 0), 0);
      inProgressUnits = cOrders.filter((o) => Number(o.cut_completed_qty || 0) === 0).length;
      unreturnedUnits = 0;
    } else if (vAllocs.length > 0) {
      totalJobs = allocPoIds.size;
      for (const al of vAllocs) {
        const allocated = Number(al.allocated_qty || 0);
        const rec =
          Number(al.good_received_qty || 0) +
          Number(al.defect_qty || 0) +
          Number(al.shortage_qty || 0);
        completedUnits += Number(al.good_received_qty || 0);
        const rem = Math.max(0, allocated - rec);
        inProgressUnits += rem;
        unreturnedUnits += rem;
      }
    } else {
      const vOrders = orders.filter((o) => o.vendor_id === v.id && o.status !== "CANCELLED");
      totalJobs = vOrders.length;
      inProgressUnits = vOrders.reduce((s, o) => s + Number(o.in_production_qty || 0), 0);
      completedUnits = vOrders.reduce((s, o) => s + Number(o.good_received_qty || 0), 0);
      unreturnedUnits = vOrders.reduce(
        (s, o) =>
          s +
          Math.max(
            0,
            Number(o.target_qty || 0) -
              Number(o.good_received_qty || 0) -
              Number(o.defect_qty || 0) -
              Number(o.shortage_qty || 0)
          ),
        0
      );
    }

    return {
      ...v,
      vendor_category: vCategory,
      metrics: {
        totalJobs,
        inProgressUnits,
        completedUnits,
        unreturnedUnits,
        dispatchCount: dispatches.filter((d) => d.vendor_id === v.id).length,
        receivingCount: receivings.filter((r) => r.vendor_id === v.id).length,
      },
      recentDispatches: dispatches.filter((d) => d.vendor_id === v.id).slice(0, 10),
      recentReceivings: receivings.filter((r) => r.vendor_id === v.id).slice(0, 10),
    };
  });

  return NextResponse.json({ vendors: enriched });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.vendor.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createVendorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data vendor tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: seqData, error: seqErr } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "VENDOR",
    p_prefix: "VND",
  });
  const vendorCode = seqErr || !seqData ? `VND-${Date.now().toString().slice(-6)}` : String(seqData);

  let { data, error } = await admin
    .from("production_vendors")
    .insert({
      organization_id: orgId,
      vendor_code: vendorCode,
      ...parsed.data,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (error && (error.message.includes("vendor_category") || error.message.includes("maps_url"))) {
    const { vendor_category: _vc, maps_url: _mu, ...legacyPayload } = parsed.data;
    const retry = await admin
      .from("production_vendors")
      .insert({
        organization_id: orgId,
        vendor_code: vendorCode,
        ...legacyPayload,
        created_by: ctx.profile.id,
      })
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
    action: "PRODUCTION_VENDOR_CREATED",
    entityType: "production_vendors",
    entityId: data.id,
    metadata: { vendor_code: vendorCode, name: data.name },
  });

  return NextResponse.json({ vendor: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("production.vendor.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = updateVendorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload update vendor tidak valid" }, { status: 400 });
  }

  const { id, ...updates } = parsed.data;
  const admin = createAdminClient();
  let { data, error } = await admin
    .from("production_vendors")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("organization_id", orgId)
    .select()
    .single();

  if (error && (error.message.includes("vendor_category") || error.message.includes("maps_url"))) {
    const { vendor_category: _vc, maps_url: _mu, ...legacyUpdates } = updates;
    const retry = await admin
      .from("production_vendors")
      .update({ ...legacyUpdates, updated_at: new Date().toISOString() })
      .eq("id", id)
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
    action: "PRODUCTION_VENDOR_UPDATED",
    entityType: "production_vendors",
    entityId: id,
    metadata: updates,
  });

  return NextResponse.json({ vendor: data });
}

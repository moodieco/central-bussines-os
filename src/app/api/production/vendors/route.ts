import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditLog } from "@/lib/core/audit";
import { generateDocNo, requireProductionApi } from "@/lib/production/helpers";

const createVendorSchema = z.object({
  name: z.string().trim().min(2).max(150),
  contact_person: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  pic_name: z.string().trim().max(120).optional().nullable(),
  work_type: z.string().trim().min(2).max(80).default("Jahit"),
  default_rate_per_pcs: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});

const updateVendorSchema = createVendorSchema.partial().extend({
  id: z.string().uuid(),
  is_active: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireProductionApi("production.view");
  if (auth.error) return auth.error;

  const admin = createAdminClient();
  const [vendorsRes, ordersRes] = await Promise.all([
    admin
      .from("production_vendors")
      .select("*")
      .order("is_active", { ascending: false })
      .order("name", { ascending: true }),
    admin
      .from("production_orders")
      .select(
        "id, vendor_id, status, production_order_items ( target_qty, in_progress_qty, completed_qty, received_good_qty )"
      ),
  ]);

  if (vendorsRes.error) {
    return NextResponse.json({ error: vendorsRes.error.message, migrationRequired: true }, { status: 500 });
  }

  const orders = ordersRes.data ?? [];
  const vendors = (vendorsRes.data ?? []).map((v) => {
    const vOrders = orders.filter((o) => o.vendor_id === v.id && o.status !== "CANCELLED");
    let totalTarget = 0;
    let inProgress = 0;
    let completed = 0;
    let received = 0;
    for (const o of vOrders) {
      const items = Array.isArray(o.production_order_items) ? o.production_order_items : [];
      for (const it of items) {
        totalTarget += Number(it.target_qty ?? 0);
        inProgress += Number(it.in_progress_qty ?? 0);
        completed += Number(it.completed_qty ?? 0);
        received += Number(it.received_good_qty ?? 0);
      }
    }
    return {
      ...v,
      stats: {
        total_orders: vOrders.length,
        total_target_qty: totalTarget,
        in_progress_qty: inProgress,
        completed_qty: completed,
        received_qty: received,
        pending_return_qty: Math.max(0, totalTarget - received),
      },
    };
  });

  return NextResponse.json({ vendors });
}

export async function POST(request: Request) {
  const auth = await requireProductionApi("production.vendor.manage");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = createVendorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data vendor tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const vendorCode = generateDocNo("VND");
  const { data, error } = await admin
    .from("production_vendors")
    .insert({
      organization_id: auth.ctx.profile.organization_id ?? null,
      branch_id: auth.ctx.profile.branch_id ?? null,
      vendor_code: vendorCode,
      ...parsed.data,
      created_by: auth.ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAuditLog({
    userId: auth.ctx.profile.id,
    appKey: "production",
    action: "VENDOR_CREATED",
    entityType: "production_vendors",
    entityId: data.id,
    metadata: { vendor_code: vendorCode, name: data.name },
  });

  return NextResponse.json({ vendor: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireProductionApi("production.vendor.manage");
  if (auth.error) return auth.error;

  const body = await request.json().catch(() => null);
  const parsed = updateVendorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data update vendor tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { id, ...updates } = parsed.data;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("production_vendors")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAuditLog({
    userId: auth.ctx.profile.id,
    appKey: "production",
    action: "VENDOR_UPDATED",
    entityType: "production_vendors",
    entityId: id,
    metadata: updates,
  });

  return NextResponse.json({ vendor: data });
}

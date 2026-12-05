import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createHppSchema = z.object({
  variant_id: z.string().uuid(),
  cost_type: z.enum([
    "standard_hpp",
    "actual_purchase_cost",
    "actual_production_cost",
    "carrying_cost",
  ]),
  unit_cost: z.coerce.number().min(0),
  cost_components: z.record(z.coerce.number().min(0)).optional(),
  effective_date: z.string().min(8),
  change_reason: z.string().trim().min(3).max(300),
  auto_approve: z.boolean().optional(),
});

const approveHppSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["approve", "reject"]),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize")) || 50));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();
  const { data, error, count } = await admin
    .from("hpp_versions")
    .select(
      "id, variant_id, version_no, cost_type, unit_cost, cost_components, effective_date, change_reason, approval_status, is_current, created_at, product_variants ( id, sku, color, size, products ( name, product_code ) )",
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    versions: data ?? [],
    total: count ?? (data?.length ?? 0),
    page,
    pageSize,
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("hpp:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createHppSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data HPP tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: latest } = await admin
    .from("hpp_versions")
    .select("version_no")
    .eq("variant_id", parsed.data.variant_id)
    .order("version_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (latest?.version_no ?? 0) + 1;
  const canAutoApprove =
    (parsed.data.auto_approve ?? true) &&
    (ctx.permissions.includes("finance:approve") || ctx.profile.role === "owner");

  if (canAutoApprove) {
    await admin
      .from("hpp_versions")
      .update({ is_current: false })
      .eq("variant_id", parsed.data.variant_id)
      .eq("is_current", true);
  }

  const { data: version, error } = await admin
    .from("hpp_versions")
    .insert({
      variant_id: parsed.data.variant_id,
      version_no: nextVersion,
      cost_type: parsed.data.cost_type,
      unit_cost: parsed.data.unit_cost,
      cost_components: parsed.data.cost_components ?? {},
      effective_date: parsed.data.effective_date,
      change_reason: parsed.data.change_reason,
      approval_status: canAutoApprove ? "approved" : "pending",
      is_current: canAutoApprove,
      created_by: ctx.profile.id,
      approved_by: canAutoApprove ? ctx.profile.id : null,
      approved_at: canAutoApprove ? new Date().toISOString() : null,
    })
    .select("*")
    .single();

  if (error || !version) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal menyimpan versi HPP" },
      { status: 400 }
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "HPP_VERSION_CREATED",
    entityType: "hpp_versions",
    entityId: version.id,
    metadata: {
      variant_id: version.variant_id,
      version_no: version.version_no,
      cost_type: version.cost_type,
      unit_cost: version.unit_cost,
      reason: version.change_reason,
    },
  });

  return NextResponse.json({ version }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:approve")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = approveHppSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: ver } = await admin
    .from("hpp_versions")
    .select("*")
    .eq("id", parsed.data.id)
    .single();

  if (!ver) {
    return NextResponse.json({ error: "Versi HPP tidak ditemukan" }, { status: 404 });
  }

  const approve = parsed.data.action === "approve";
  if (approve) {
    await admin
      .from("hpp_versions")
      .update({ is_current: false })
      .eq("variant_id", ver.variant_id)
      .eq("is_current", true);
  }

  await admin
    .from("hpp_versions")
    .update({
      approval_status: approve ? "approved" : "rejected",
      is_current: approve,
      approved_by: ctx.profile.id,
      approved_at: new Date().toISOString(),
    })
    .eq("id", ver.id);

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: approve ? "HPP_VERSION_APPROVED" : "HPP_VERSION_REJECTED",
    entityType: "hpp_versions",
    entityId: ver.id,
    metadata: { version_no: ver.version_no, unit_cost: ver.unit_cost },
  });

  return NextResponse.json({ success: true });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createEmployeeSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  avatar_url: z.string().trim().max(300).optional().nullable(),
  worker_type: z.string().trim().min(2).max(50).default("staff_warehouse"),
  role_name: z.string().trim().min(2).max(50).optional(),
  join_date: z.string().min(8).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  profile_id: z.string().uuid().optional().nullable(),
});

const updateEmployeeSchema = createEmployeeSchema.partial().extend({
  id: z.string().uuid(),
  is_active: z.boolean().optional(),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const canView =
    ctx.permissions.includes("users:manage") ||
    ctx.permissions.includes("finance.payroll.view") ||
    ctx.permissions.includes("finance.payroll.performance.view");
  if (!canView) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ employees: [] });

  const { searchParams } = new URL(request.url);
  const activeOnly = searchParams.get("active_only") === "true";

  const admin = createAdminClient();
  let q = admin
    .from("employees")
    .select("id, employee_code, full_name, phone, email, worker_type, role_name, is_active, join_date, notes, profile_id, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false });

  if (activeOnly) q = q.eq("is_active", true);

  let empRes = await q;
  if (empRes.error) {
    // Fallback if role_name column hasn't migrated remotely yet
    let qFallback = admin
      .from("employees")
      .select("id, employee_code, full_name, phone, email, worker_type, is_active, join_date, notes, profile_id, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });
    if (activeOnly) qFallback = qFallback.eq("is_active", true);
    empRes = (await qFallback) as unknown as typeof empRes;
  }

  if (empRes.error) return NextResponse.json({ error: empRes.error.message }, { status: 500 });

  return NextResponse.json({
    employees: empRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("users:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data karyawan tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();
  const { data: seqNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "EMPLOYEE",
    p_prefix: "EMP",
  });
  const empCode = seqNo ? String(seqNo) : `EMP-${Date.now().toString().slice(-6)}`;
  const roleName = d.role_name ?? d.worker_type;

  let res = await admin
    .from("employees")
    .insert({
      organization_id: orgId,
      profile_id: d.profile_id ?? null,
      employee_code: empCode,
      full_name: d.full_name,
      phone: d.phone ?? null,
      email: d.email || null,
      avatar_url: d.avatar_url ?? null,
      worker_type: d.worker_type,
      role_name: roleName,
      join_date: d.join_date ?? new Date().toISOString().slice(0, 10),
      notes: d.notes ?? null,
      is_active: true,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (res.error && res.error.message.includes("role_name")) {
    res = await admin
      .from("employees")
      .insert({
        organization_id: orgId,
        profile_id: d.profile_id ?? null,
        employee_code: empCode,
        full_name: d.full_name,
        phone: d.phone ?? null,
        email: d.email || null,
        avatar_url: d.avatar_url ?? null,
        worker_type: d.worker_type,
        join_date: d.join_date ?? new Date().toISOString().slice(0, 10),
        notes: d.notes ?? null,
        is_active: true,
        created_by: ctx.profile.id,
      })
      .select()
      .single();
  }

  if (res.error || !res.data) {
    return NextResponse.json({ error: res.error?.message ?? "Gagal membuat karyawan" }, { status: 400 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    organizationId: orgId,
    action: "EMPLOYEE_CREATED",
    entityType: "employees",
    entityId: res.data.id,
    metadata: { employee_code: empCode, full_name: res.data.full_name, worker_type: res.data.worker_type },
  });

  return NextResponse.json({ employee: res.data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("users:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = updateEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload update karyawan tidak valid" }, { status: 400 });
  }

  const { id, ...updates } = parsed.data;
  const admin = createAdminClient();
  const payload: Record<string, unknown> = {
    ...updates,
    email: updates.email === "" ? null : updates.email,
    updated_at: new Date().toISOString(),
  };
  if (updates.worker_type && !updates.role_name) {
    payload.role_name = updates.worker_type;
  }

  let res = await admin
    .from("employees")
    .update(payload)
    .eq("id", id)
    .eq("organization_id", orgId)
    .select()
    .single();

  if (res.error && res.error.message.includes("role_name")) {
    delete payload.role_name;
    res = await admin
      .from("employees")
      .update(payload)
      .eq("id", id)
      .eq("organization_id", orgId)
      .select()
      .single();
  }

  if (res.error) return NextResponse.json({ error: res.error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    organizationId: orgId,
    action: updates.is_active === false ? "EMPLOYEE_DEACTIVATED" : "EMPLOYEE_UPDATED",
    entityType: "employees",
    entityId: id,
    metadata: updates,
  });

  return NextResponse.json({ employee: res.data });
}

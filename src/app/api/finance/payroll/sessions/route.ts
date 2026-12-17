import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const upsertSessionSchema = z.object({
  entries: z
    .array(
      z.object({
        employee_id: z.string().uuid(),
        session_date: z.string().min(8),
        session_code: z.string().trim().min(1).max(20),
        session_label: z.string().trim().min(1).max(60),
        start_time: z.string().optional().nullable(),
        end_time: z.string().optional().nullable(),
        sales_amount: z.coerce.number().min(0).default(0),
        units_sold: z.coerce.number().min(0).default(0),
        overtime_minutes: z.coerce.number().int().default(0),
        overtime_correction_reason: z.string().trim().max(300).optional().nullable(),
        notes: z.string().trim().max(300).optional().nullable(),
        verification_status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).default("VERIFIED"),
      })
    )
    .min(1),
});

const createSessionConfigSchema = z.object({
  action: z.literal("add_session_config"),
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(60),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.performance.view") && !ctx.permissions.includes("finance.payroll.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ sessions: [], configs: [] });

  const { searchParams } = new URL(request.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");
  const employeeId = searchParams.get("employee_id");

  const admin = createAdminClient();
  let q = admin
    .from("work_sessions")
    .select("*, employees ( id, employee_code, full_name, worker_type, is_active )")
    .eq("organization_id", orgId)
    .order("session_date", { ascending: false })
    .limit(500);

  if (start) q = q.gte("session_date", start);
  if (end) q = q.lte("session_date", end);
  if (employeeId) q = q.eq("employee_id", employeeId);

  const [sessRes, cfgRes] = await Promise.all([
    q,
    admin
      .from("work_session_configs")
      .select("*")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  if (sessRes.error) return NextResponse.json({ error: sessRes.error.message }, { status: 500 });
  return NextResponse.json({
    sessions: sessRes.data ?? [],
    configs: cfgRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.edit") && !ctx.permissions.includes("finance.payroll.create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);

  if (body?.action === "add_session_config") {
    const parsedCfg = createSessionConfigSchema.safeParse(body);
    if (!parsedCfg.success) {
      return NextResponse.json({ error: "Konfigurasi sesi tidak valid" }, { status: 400 });
    }
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("work_session_configs")
      .upsert(
        {
          organization_id: orgId,
          code: parsedCfg.data.code.toUpperCase(),
          name: parsedCfg.data.name,
          is_active: true,
        },
        { onConflict: "organization_id,code" }
      )
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ config: data }, { status: 201 });
  }

  const parsed = upsertSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data sesi kerja tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  // Negative overtime requires reason & approval permission
  for (const e of parsed.data.entries) {
    if (e.overtime_minutes < 0) {
      if (!e.overtime_correction_reason || e.overtime_correction_reason.length < 3) {
        return NextResponse.json(
          { error: "Input overtime negatif (koreksi) wajib menyertakan alasan koreksi." },
          { status: 400 }
        );
      }
      if (!ctx.permissions.includes("finance.payroll.approve") && ctx.profile.role !== "owner") {
        return NextResponse.json(
          { error: "Koreksi overtime negatif memerlukan otorisasi approver payroll." },
          { status: 403 }
        );
      }
    }
  }

  const admin = createAdminClient();
  const rows = parsed.data.entries.map((e) => ({
    organization_id: orgId,
    employee_id: e.employee_id,
    session_date: e.session_date,
    session_code: e.session_code,
    session_label: e.session_label,
    start_time: e.start_time || null,
    end_time: e.end_time || null,
    sales_amount: e.sales_amount,
    units_sold: e.units_sold,
    overtime_minutes: e.overtime_minutes,
    overtime_correction_reason: e.overtime_minutes < 0 ? e.overtime_correction_reason ?? null : null,
    overtime_authorized_by: e.overtime_minutes < 0 ? ctx.profile.id : null,
    notes: e.notes ?? null,
    verification_status: e.verification_status,
    verified_by: e.verification_status === "VERIFIED" ? ctx.profile.id : null,
    created_by: ctx.profile.id,
    updated_at: new Date().toISOString(),
  }));

  const { data, error } = await admin
    .from("work_sessions")
    .upsert(rows, { onConflict: "organization_id,employee_id,session_date,session_code" })
    .select();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    organizationId: orgId,
    action: "WORK_SESSIONS_UPSERTED",
    entityType: "work_sessions",
    metadata: { count: rows.length },
  });

  return NextResponse.json({ sessions: data ?? [] }, { status: 201 });
}

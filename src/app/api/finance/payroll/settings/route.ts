import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const salaryConfigSchema = z.object({
  employee_id: z.string().uuid(),
  payment_method: z.enum([
    "MONTHLY_FIXED",
    "WEEKLY_FIXED",
    "DAILY_RATE",
    "PER_SESSION",
    "HOURLY",
    "PER_MINUTE",
    "PER_UNIT",
  ]),
  base_amount: z.coerce.number().min(0),
  overtime_eligible: z.boolean().default(false),
  overtime_rate_type: z.enum(["PER_HOUR", "PER_MINUTE"]).default("PER_MINUTE"),
  overtime_rate: z.coerce.number().min(0).default(0),
  overtime_min_minutes: z.coerce.number().int().min(0).default(0),
  overtime_rounding: z.enum(["NONE", "NEAREST_5", "FLOOR_15", "CEIL_15"]).default("NONE"),
  default_allowance: z.coerce.number().min(0).default(0),
  default_deduction: z.coerce.number().min(0).default(0),
  effective_start_date: z.string().min(8),
  effective_end_date: z.string().optional().nullable(),
  is_active: z.boolean().default(true),
  notes: z.string().trim().max(400).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.salary.manage") && !ctx.permissions.includes("finance.payroll.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ configs: [], histories: [] });

  const admin = createAdminClient();
  const [cfgRes, histRes] = await Promise.all([
    admin
      .from("employee_salary_configs")
      .select("*, employees ( id, employee_code, full_name, worker_type, is_active )")
      .eq("organization_id", orgId)
      .order("updated_at", { ascending: false }),
    admin
      .from("employee_salary_histories")
      .select("*, employees ( employee_code, full_name )")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (cfgRes.error) return NextResponse.json({ error: cfgRes.error.message }, { status: 500 });
  return NextResponse.json({ configs: cfgRes.data ?? [], histories: histRes.data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.salary.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = salaryConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Konfigurasi gaji tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();
  const cleanUserNotes = (d.notes ?? "").replace(/\[MINGGUAN\]\s*/g, "").trim();
  const dbPaymentMethod = d.payment_method === "WEEKLY_FIXED" ? "MONTHLY_FIXED" : d.payment_method;
  const storedNotes =
    d.payment_method === "WEEKLY_FIXED"
      ? cleanUserNotes
        ? `[MINGGUAN] ${cleanUserNotes}`
        : "[MINGGUAN]"
      : cleanUserNotes || null;

  const { data: cfg, error } = await admin
    .from("employee_salary_configs")
    .upsert(
      {
        organization_id: orgId,
        employee_id: d.employee_id,
        payment_method: dbPaymentMethod,
        base_amount: d.base_amount,
        overtime_eligible: d.overtime_eligible,
        overtime_rate_type: d.overtime_rate_type,
        overtime_rate: d.overtime_rate,
        overtime_min_minutes: d.overtime_min_minutes,
        overtime_rounding: d.overtime_rounding,
        default_allowance: d.default_allowance,
        default_deduction: d.default_deduction,
        effective_start_date: d.effective_start_date,
        effective_end_date: d.effective_end_date || null,
        is_active: d.is_active,
        notes: storedNotes,
        updated_by: ctx.profile.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "employee_id" }
    )
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await admin.from("employee_salary_histories").insert({
    organization_id: orgId,
    employee_id: d.employee_id,
    salary_config_id: cfg.id,
    effective_date: d.effective_start_date,
    change_notes: d.notes || "Pembaruan konfigurasi gaji & overtime",
    snapshot_json: cfg,
    changed_by: ctx.profile.id,
  });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    organizationId: orgId,
    action: "PAYROLL_SALARY_CONFIG_UPDATED",
    entityType: "employee_salary_configs",
    entityId: cfg.id,
    metadata: { employee_id: d.employee_id, payment_method: d.payment_method, base_amount: d.base_amount },
  });

  return NextResponse.json({ config: cfg }, { status: 201 });
}

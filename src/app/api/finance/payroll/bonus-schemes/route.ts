import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { validateBonusTiers } from "@/lib/finance/payroll-engine";

const tierSchema = z.object({
  sort_order: z.coerce.number().int().min(0).default(0),
  threshold_min: z.coerce.number().min(0),
  threshold_max: z.coerce.number().min(0).optional().nullable(),
  bonus_amount: z.coerce.number().min(0),
  extra_values: z.record(z.unknown()).optional(),
  label: z.string().trim().max(80).optional().nullable(),
});

const createSchemeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  bonus_category: z.enum([
    "SALES_BONUS",
    "SESSION_BONUS",
    "ATTENDANCE_BONUS",
    "PERFORMANCE_BONUS",
    "SPECIAL_BONUS",
  ]),
  calculation_period: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY", "CUSTOM"]),
  performance_indicator: z.enum([
    "SALES_AMOUNT",
    "UNITS_SOLD",
    "SESSION_COUNT",
    "OVERTIME_MINUTES",
    "CUSTOM_METRIC",
  ]),
  calculation_method: z.enum([
    "HIGHEST_TIER",
    "PROGRESSIVE_TIER",
    "FIXED_BONUS",
    "CUSTOM_RULE",
  ]),
  threshold_operator: z.enum(["GTE", "GT", "RANGE"]).default("GTE"),
  custom_columns: z
    .array(z.object({ key: z.string(), label: z.string() }))
    .default([]),
  effective_date: z.string().min(8),
  notes: z.string().trim().max(400).optional().nullable(),
  tiers: z.array(tierSchema).min(1),
});

const assignSchema = z.object({
  action: z.enum(["assign_employee", "toggle_scheme", "update_tiers"]),
  scheme_id: z.string().uuid(),
  employee_id: z.string().uuid().optional(),
  is_active: z.boolean().optional(),
  tiers: z.array(tierSchema).optional(),
  custom_columns: z.array(z.object({ key: z.string(), label: z.string() })).optional(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.view") && !ctx.permissions.includes("finance.payroll.bonus.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ schemes: [], assignments: [] });

  const admin = createAdminClient();
  const [schemesRes, assignRes] = await Promise.all([
    admin
      .from("bonus_schemes")
      .select("*, bonus_scheme_tiers (*)")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false }),
    admin
      .from("employee_bonus_assignments")
      .select("*, employees ( id, employee_code, full_name ), bonus_schemes ( id, name, bonus_category )")
      .eq("organization_id", orgId),
  ]);

  if (schemesRes.error) return NextResponse.json({ error: schemesRes.error.message }, { status: 500 });
  return NextResponse.json({
    schemes: schemesRes.data ?? [],
    assignments: assignRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.bonus.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createSchemeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Skema bonus tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const d = parsed.data;
  const validation = validateBonusTiers(
    d.tiers.map((t, idx) => ({
      sort_order: t.sort_order ?? idx,
      threshold_min: t.threshold_min,
      threshold_max: t.threshold_max ?? null,
      bonus_amount: t.bonus_amount,
    })),
    d.threshold_operator
  );
  if (!validation.valid) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: scheme, error } = await admin
    .from("bonus_schemes")
    .insert({
      organization_id: orgId,
      name: d.name,
      bonus_category: d.bonus_category,
      calculation_period: d.calculation_period,
      performance_indicator: d.performance_indicator,
      calculation_method: d.calculation_method,
      threshold_operator: d.threshold_operator,
      custom_columns: d.custom_columns,
      effective_date: d.effective_date,
      is_active: true,
      notes: d.notes ?? null,
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await admin.from("bonus_scheme_tiers").insert(
    d.tiers.map((t, idx) => ({
      scheme_id: scheme.id,
      sort_order: t.sort_order ?? idx,
      threshold_min: t.threshold_min,
      threshold_max: t.threshold_max ?? null,
      bonus_amount: t.bonus_amount,
      extra_values: t.extra_values ?? {},
      label: t.label ?? null,
    }))
  );

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    organizationId: orgId,
    action: "BONUS_SCHEME_CREATED",
    entityType: "bonus_schemes",
    entityId: scheme.id,
    metadata: { name: scheme.name, method: scheme.calculation_method },
  });

  return NextResponse.json({ scheme }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.bonus.manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload update skema bonus tidak valid" }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  if (d.action === "assign_employee" && d.employee_id) {
    const { data, error } = await admin
      .from("employee_bonus_assignments")
      .upsert(
        {
          organization_id: orgId,
          employee_id: d.employee_id,
          scheme_id: d.scheme_id,
          is_active: true,
        },
        { onConflict: "employee_id,scheme_id" }
      )
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ assignment: data });
  }

  if (d.action === "toggle_scheme") {
    const { data, error } = await admin
      .from("bonus_schemes")
      .update({ is_active: d.is_active ?? false, updated_at: new Date().toISOString() })
      .eq("id", d.scheme_id)
      .eq("organization_id", orgId)
      .select()
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ scheme: data });
  }

  if (d.action === "update_tiers" && d.tiers) {
    const { data: scheme } = await admin
      .from("bonus_schemes")
      .select("threshold_operator")
      .eq("id", d.scheme_id)
      .eq("organization_id", orgId)
      .single();
    if (!scheme) return NextResponse.json({ error: "Skema tidak ditemukan" }, { status: 404 });

    const validation = validateBonusTiers(
      d.tiers.map((t, idx) => ({
        sort_order: t.sort_order ?? idx,
        threshold_min: t.threshold_min,
        threshold_max: t.threshold_max ?? null,
        bonus_amount: t.bonus_amount,
      })),
      scheme.threshold_operator
    );
    if (!validation.valid) return NextResponse.json({ error: validation.error }, { status: 400 });

    if (d.custom_columns) {
      await admin
        .from("bonus_schemes")
        .update({ custom_columns: d.custom_columns, updated_at: new Date().toISOString() })
        .eq("id", d.scheme_id);
    }

    await admin.from("bonus_scheme_tiers").delete().eq("scheme_id", d.scheme_id);
    await admin.from("bonus_scheme_tiers").insert(
      d.tiers.map((t, idx) => ({
        scheme_id: d.scheme_id,
        sort_order: t.sort_order ?? idx,
        threshold_min: t.threshold_min,
        threshold_max: t.threshold_max ?? null,
        bonus_amount: t.bonus_amount,
        extra_values: t.extra_values ?? {},
        label: t.label ?? null,
      }))
    );

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Aksi tidak dikenali" }, { status: 400 });
}

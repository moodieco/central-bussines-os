import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import {
  calculateEmployeePayroll,
  type BonusSchemeInput,
  type SalaryConfigInput,
  type WorkSessionInput,
} from "@/lib/finance/payroll-engine";

const createPeriodSchema = z.object({
  period_label: z.string().trim().min(2).max(80).optional(),
  period_type: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY", "CUSTOM"]).default("CUSTOM"),
  start_date: z.string().min(8).optional(),
  end_date: z.string().min(8),
  employee_ids: z.array(z.string().uuid()).optional(),
});

const periodActionSchema = z.object({
  period_id: z.string().uuid(),
  action: z.enum(["calculate", "submit_approval", "approve", "reverse", "pay"]),
  reverse_reason: z.string().trim().max(300).optional(),
  account_id: z.string().uuid().optional().nullable(),
  payment_date: z.string().optional(),
  payment_method: z.string().optional(),
  idempotency_key: z.string().optional().nullable(),
  run_item_id: z.string().uuid().optional().nullable(),
});

function buildEmployeeCalcInput(
  rawCfg: Record<string, unknown>,
  sessions: Record<string, unknown>[],
  assignments: Record<string, unknown>[],
  employeeId: string
) {
  const salaryConfig: SalaryConfigInput = {
    payment_method: String(rawCfg.payment_method) as SalaryConfigInput["payment_method"],
    base_amount: Number(rawCfg.base_amount),
    overtime_eligible: Boolean(rawCfg.overtime_eligible),
    overtime_rate_type: String(rawCfg.overtime_rate_type) as SalaryConfigInput["overtime_rate_type"],
    overtime_rate: Number(rawCfg.overtime_rate),
    overtime_min_minutes: Number(rawCfg.overtime_min_minutes),
    overtime_rounding: String(rawCfg.overtime_rounding) as SalaryConfigInput["overtime_rounding"],
    default_allowance: Number(rawCfg.default_allowance),
    default_deduction: Number(rawCfg.default_deduction),
  };

  const empSessions: WorkSessionInput[] = sessions
    .filter((s) => s.employee_id === employeeId)
    .map((s) => ({
      session_date: String(s.session_date),
      session_code: String(s.session_code),
      start_time: s.start_time ? String(s.start_time) : null,
      end_time: s.end_time ? String(s.end_time) : null,
      sales_amount: Number(s.sales_amount),
      units_sold: Number(s.units_sold),
      overtime_minutes: Number(s.overtime_minutes),
      verification_status: String(s.verification_status) as WorkSessionInput["verification_status"],
    }));

  const empSchemes: BonusSchemeInput[] = [];
  for (const a of assignments) {
    if (a.employee_id !== employeeId) continue;
    const sc = (Array.isArray(a.bonus_schemes) ? a.bonus_schemes[0] : a.bonus_schemes) as Record<string, unknown> | null;
    if (!sc || !sc.is_active) continue;
    const rawTiers = (sc.bonus_scheme_tiers ?? []) as Array<{
      sort_order: number;
      threshold_min: number;
      threshold_max: number | null;
      bonus_amount: number;
      label: string | null;
    }>;
    empSchemes.push({
      id: String(sc.id),
      name: String(sc.name),
      bonus_category: String(sc.bonus_category),
      performance_indicator: String(sc.performance_indicator) as BonusSchemeInput["performance_indicator"],
      calculation_method: String(sc.calculation_method) as BonusSchemeInput["calculation_method"],
      threshold_operator: String(sc.threshold_operator) as BonusSchemeInput["threshold_operator"],
      tiers: rawTiers.map((t) => ({
        sort_order: Number(t.sort_order),
        threshold_min: Number(t.threshold_min),
        threshold_max: t.threshold_max === null ? null : Number(t.threshold_max),
        bonus_amount: Number(t.bonus_amount),
        label: t.label,
      })),
    });
  }

  return { salaryConfig, empSessions, empSchemes };
}

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ periods: [], items: [], payments: [] });

  const admin = createAdminClient();
  const { searchParams } = new URL(request.url);
  const previewEndDate = searchParams.get("preview_end_date");

  // Compute live unpaid balances per employee from their last PAID payout up to previewEndDate
  if (previewEndDate) {
    const [empsRes, cfgsRes, assnRes, sessionsRes, paidItemsRes] = await Promise.all([
      admin.from("employees").select("id, full_name").eq("organization_id", orgId).eq("is_active", true),
      admin.from("employee_salary_configs").select("*").eq("organization_id", orgId).eq("is_active", true),
      admin
        .from("employee_bonus_assignments")
        .select("employee_id, bonus_schemes (*, bonus_scheme_tiers (*))")
        .eq("organization_id", orgId)
        .eq("is_active", true),
      admin
        .from("work_sessions")
        .select("*")
        .eq("organization_id", orgId)
        .lte("session_date", previewEndDate),
      admin
        .from("payroll_run_items")
        .select("employee_id, payment_status, payroll_periods ( end_date )")
        .eq("organization_id", orgId)
        .eq("payment_status", "PAID"),
    ]);

    const lastPaidEndMap = new Map<string, string>();
    for (const pi of paidItemsRes.data ?? []) {
      const pp = Array.isArray(pi.payroll_periods) ? pi.payroll_periods[0] : pi.payroll_periods;
      const endD = pp?.end_date ? String(pp.end_date) : "";
      if (!endD) continue;
      const cur = lastPaidEndMap.get(pi.employee_id) ?? "";
      if (endD > cur) lastPaidEndMap.set(pi.employee_id, endD);
    }

    const cfgMap = new Map((cfgsRes.data ?? []).map((c) => [c.employee_id, c]));
    const unpaidByEmployee: Record<string, { unpaidAmount: number; sinceDate: string | null }> = {};

    for (const emp of empsRes.data ?? []) {
      const rawCfg = cfgMap.get(emp.id);
      const lastPaid = lastPaidEndMap.get(emp.id) ?? null;
      if (!rawCfg) {
        unpaidByEmployee[emp.id] = { unpaidAmount: 0, sinceDate: lastPaid };
        continue;
      }

      const eligibleSessions = (sessionsRes.data ?? []).filter((s) => {
        if (s.employee_id !== emp.id) return false;
        if (lastPaid && String(s.session_date) <= lastPaid) return false;
        return true;
      });

      const { salaryConfig, empSessions, empSchemes } = buildEmployeeCalcInput(
        rawCfg,
        eligibleSessions,
        assnRes.data ?? [],
        emp.id
      );

      const calc = calculateEmployeePayroll({
        salaryConfig,
        sessions: empSessions,
        bonusSchemes: empSchemes,
      });

      // If monthly fixed & no sessions yet, still show configured base_pay if never paid for window
      const amount = empSessions.length === 0 && salaryConfig.payment_method !== "MONTHLY_FIXED" ? 0 : calc.net_pay;
      unpaidByEmployee[emp.id] = { unpaidAmount: amount, sinceDate: lastPaid };
    }

    return NextResponse.json({ unpaidByEmployee, preview_end_date: previewEndDate });
  }

  const [perRes, itemsRes, payRes] = await Promise.all([
    admin
      .from("payroll_periods")
      .select("*")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50),
    admin
      .from("payroll_run_items")
      .select("*, employees ( id, employee_code, full_name, worker_type )")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(500),
    admin
      .from("payroll_payments")
      .select("*, finance_accounts ( name ), payroll_run_items ( employees ( full_name, employee_code ) )")
      .eq("organization_id", orgId)
      .order("payment_date", { ascending: false })
      .limit(200),
  ]);

  if (perRes.error) return NextResponse.json({ error: perRes.error.message }, { status: 500 });
  return NextResponse.json({
    periods: perRes.data ?? [],
    items: itemsRes.data ?? [],
    payments: payRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.create") && !ctx.permissions.includes("finance.payroll.edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = createPeriodSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data periode payroll tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: seqNo } = await admin.rpc("next_document_number", {
    p_org_id: orgId,
    p_doc_type: "PAYROLL_PERIOD",
    p_prefix: "PAY",
  });
  const periodCode = seqNo ? String(seqNo) : `PAY-${Date.now().toString().slice(-6)}`;
  const endDate = parsed.data.end_date;
  const startDate = parsed.data.start_date ?? endDate;
  const label = parsed.data.period_label?.trim() || `Penggajian s/d ${endDate}`;

  const { data: period, error } = await admin
    .from("payroll_periods")
    .insert({
      organization_id: orgId,
      period_code: periodCode,
      period_label: label,
      period_type: parsed.data.period_type,
      start_date: startDate,
      end_date: endDate,
      status: "DRAFT",
      created_by: ctx.profile.id,
    })
    .select()
    .single();

  if (error || !period) return NextResponse.json({ error: error?.message ?? "Gagal membuat periode" }, { status: 400 });

  // If employee_ids are selected upfront, immediately compute each selected employee's unpaid balance since last PAID date!
  if (parsed.data.employee_ids && parsed.data.employee_ids.length > 0) {
    const selectedSet = new Set(parsed.data.employee_ids);
    const [{ data: employees }, { data: salaryConfigs }, { data: assignments }, { data: sessions }, paidItemsRes] =
      await Promise.all([
        admin.from("employees").select("id, full_name, employee_code").eq("organization_id", orgId).in("id", parsed.data.employee_ids),
        admin.from("employee_salary_configs").select("*").eq("organization_id", orgId).eq("is_active", true),
        admin
          .from("employee_bonus_assignments")
          .select("employee_id, bonus_schemes (*, bonus_scheme_tiers (*))")
          .eq("organization_id", orgId)
          .eq("is_active", true),
        admin.from("work_sessions").select("*").eq("organization_id", orgId).lte("session_date", endDate),
        admin
          .from("payroll_run_items")
          .select("employee_id, payment_status, payroll_periods ( end_date )")
          .eq("organization_id", orgId)
          .eq("payment_status", "PAID"),
      ]);

    const lastPaidEndMap = new Map<string, string>();
    for (const pi of paidItemsRes.data ?? []) {
      const pp = Array.isArray(pi.payroll_periods) ? pi.payroll_periods[0] : pi.payroll_periods;
      const dStr = pp?.end_date ? String(pp.end_date) : "";
      if (!dStr) continue;
      if (dStr > (lastPaidEndMap.get(pi.employee_id) ?? "")) lastPaidEndMap.set(pi.employee_id, dStr);
    }

    const cfgMap = new Map((salaryConfigs ?? []).map((c) => [c.employee_id, c]));
    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;

    for (const emp of employees ?? []) {
      if (!selectedSet.has(emp.id)) continue;
      const rawCfg = cfgMap.get(emp.id);
      const lastPaid = lastPaidEndMap.get(emp.id) ?? null;

      let basePay = 0;
      let sessionPay = 0;
      let overtimePay = 0;
      let bonusPay = 0;
      let allowancePay = 0;
      let grossPay = 0;
      let deductionAmount = 0;
      let netPay = 0;
      let billableMinutes = 0;
      let bonusBreakdown: unknown[] = [];
      let perfSnap: Record<string, unknown> = {};
      const warnings: string[] = [];

      if (rawCfg) {
        const eligibleSessions = (sessions ?? []).filter((s) => {
          if (s.employee_id !== emp.id) return false;
          if (lastPaid && String(s.session_date) <= lastPaid) return false;
          return true;
        });

        const { salaryConfig, empSessions, empSchemes } = buildEmployeeCalcInput(
          rawCfg,
          eligibleSessions,
          assignments ?? [],
          emp.id
        );
        const calc = calculateEmployeePayroll({
          salaryConfig,
          sessions: empSessions,
          bonusSchemes: empSchemes,
        });

        basePay = calc.base_pay;
        sessionPay = calc.session_pay;
        overtimePay = calc.overtime_pay;
        bonusPay = calc.bonus_pay;
        allowancePay = calc.allowance_pay;
        grossPay = calc.gross_pay;
        deductionAmount = calc.deduction_amount;
        netPay = empSessions.length === 0 && salaryConfig.payment_method !== "MONTHLY_FIXED" ? 0 : calc.net_pay;
        billableMinutes = calc.billable_overtime_minutes;
        bonusBreakdown = calc.bonus_breakdown;
        perfSnap = calc.performance_snapshot as unknown as Record<string, unknown>;
        if (empSessions.length === 0) {
          warnings.push("Belum Dikonfirmasi / belum ada sesi baru sejak penggajian terakhir.");
        }
      } else {
        warnings.push("Belum ada konfigurasi tarif gaji karyawan.");
      }

      await admin.from("payroll_run_items").upsert(
        {
          organization_id: orgId,
          period_id: period.id,
          employee_id: emp.id,
          salary_snapshot: rawCfg ?? {},
          overtime_snapshot: { billable_minutes: billableMinutes },
          bonus_snapshot: bonusBreakdown,
          performance_snapshot: perfSnap,
          base_pay: basePay,
          session_pay: sessionPay,
          overtime_pay: overtimePay,
          bonus_pay: bonusPay,
          allowance_pay: allowancePay,
          adjustment_pay: 0,
          gross_pay: grossPay,
          deduction_amount: deductionAmount,
          net_pay: netPay,
          payment_status: "UNPAID",
          calculation_warnings: warnings,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "period_id,employee_id" }
      );

      totalGross += grossPay;
      totalDed += deductionAmount;
      totalNet += netPay;
    }

    await admin
      .from("payroll_periods")
      .update({
        status: "APPROVED",
        approved_by: ctx.profile.id,
        approved_at: new Date().toISOString(),
        total_gross: totalGross,
        total_deductions: totalDed,
        total_net: totalNet,
      })
      .eq("id", period.id);
  }

  return NextResponse.json({ period }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = periodActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload aksi payroll tidak valid" }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  const { data: period } = await admin
    .from("payroll_periods")
    .select("*")
    .eq("id", d.period_id)
    .eq("organization_id", orgId)
    .single();
  if (!period) return NextResponse.json({ error: "Periode payroll tidak ditemukan" }, { status: 404 });

  if (d.action === "calculate") {
    if (!ctx.permissions.includes("finance.payroll.calculate")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (["APPROVED", "PARTIALLY_PAID", "PAID", "REVERSED"].includes(period.status)) {
      return NextResponse.json(
        { error: "Periode yang sudah di-approve/dibayar tidak dapat dihitung ulang." },
        { status: 409 }
      );
    }

    const [{ data: employees }, { data: salaryConfigs }, { data: assignments }, { data: sessions }, attRes] =
      await Promise.all([
        admin.from("employees").select("id, full_name, employee_code").eq("organization_id", orgId).eq("is_active", true),
        admin.from("employee_salary_configs").select("*").eq("organization_id", orgId).eq("is_active", true),
        admin
          .from("employee_bonus_assignments")
          .select("employee_id, bonus_schemes (*, bonus_scheme_tiers (*))")
          .eq("organization_id", orgId)
          .eq("is_active", true),
        admin
          .from("work_sessions")
          .select("*")
          .eq("organization_id", orgId)
          .gte("session_date", period.start_date)
          .lte("session_date", period.end_date),
        admin
          .from("employee_attendances")
          .select("employee_id, attendance_date, attendance_status, notes")
          .eq("organization_id", orgId)
          .gte("attendance_date", period.start_date)
          .lte("attendance_date", period.end_date),
      ]);
    const attendances = attRes.error ? [] : attRes.data ?? [];

    const cfgMap = new Map((salaryConfigs ?? []).map((c) => [c.employee_id, c]));
    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;

    for (const emp of employees ?? []) {
      const rawCfg = cfgMap.get(emp.id);
      if (!rawCfg) continue;

      const { salaryConfig, empSessions, empSchemes } = buildEmployeeCalcInput(
        rawCfg,
        sessions ?? [],
        assignments ?? [],
        emp.id
      );

      const calc = calculateEmployeePayroll({
        salaryConfig,
        sessions: empSessions,
        bonusSchemes: empSchemes,
      });

      const empAtt = attendances.filter((a) => a.employee_id === emp.id);
      const warnings = [...calc.warnings];
      if (empSessions.length === 0 && empAtt.length === 0) {
        warnings.push("Status kehadiran: Belum Dikonfirmasi (tidak menghasilkan potongan gaji otomatis).");
      } else if (empAtt.some((a) => a.attendance_status === "UNCONFIRMED")) {
        warnings.push("Terdapat hari dengan status Belum Dikonfirmasi (tidak menghasilkan potongan gaji otomatis).");
      }

      const upsertPayload: Record<string, unknown> = {
        organization_id: orgId,
        period_id: period.id,
        employee_id: emp.id,
        salary_snapshot: salaryConfig,
        overtime_snapshot: {
          eligible: salaryConfig.overtime_eligible,
          rate_type: salaryConfig.overtime_rate_type,
          rate: salaryConfig.overtime_rate,
          billable_minutes: calc.billable_overtime_minutes,
        },
        bonus_snapshot: calc.bonus_breakdown,
        performance_snapshot: calc.performance_snapshot,
        attendance_snapshot: empAtt,
        base_pay: calc.base_pay,
        session_pay: calc.session_pay,
        overtime_pay: calc.overtime_pay,
        bonus_pay: calc.bonus_pay,
        allowance_pay: calc.allowance_pay,
        adjustment_pay: calc.adjustment_pay,
        gross_pay: calc.gross_pay,
        deduction_amount: calc.deduction_amount,
        net_pay: calc.net_pay,
        calculation_warnings: warnings,
        updated_at: new Date().toISOString(),
      };

      const { error: upErr } = await admin.from("payroll_run_items").upsert(
        upsertPayload,
        { onConflict: "period_id,employee_id" }
      );
      if (upErr && upErr.message.includes("attendance_snapshot")) {
        const { attendance_snapshot: _attSnap, ...legacyUpsert } = upsertPayload;
        await admin.from("payroll_run_items").upsert(legacyUpsert, { onConflict: "period_id,employee_id" });
      }

      totalGross += calc.gross_pay;
      totalDed += calc.deduction_amount;
      totalNet += calc.net_pay;
    }

    await admin
      .from("payroll_periods")
      .update({
        status: "CALCULATED",
        total_gross: totalGross,
        total_deductions: totalDed,
        total_net: totalNet,
        updated_at: new Date().toISOString(),
      })
      .eq("id", period.id);

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "PAYROLL_CALCULATED",
      entityType: "payroll_periods",
      entityId: period.id,
      metadata: { total_gross: totalGross, total_net: totalNet },
    });

    return NextResponse.json({ ok: true, total_gross: totalGross, total_net: totalNet });
  }

  if (d.action === "submit_approval") {
    await admin
      .from("payroll_periods")
      .update({ status: "PENDING_APPROVAL", updated_at: new Date().toISOString() })
      .eq("id", period.id);
    return NextResponse.json({ ok: true });
  }

  if (d.action === "approve") {
    if (!ctx.permissions.includes("finance.payroll.approve")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    await admin
      .from("payroll_periods")
      .update({
        status: "APPROVED",
        approved_by: ctx.profile.id,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", period.id);

    // On period completion/approval, un-entered UNCONFIRMED dates become ABSENT (Absen)
    await admin
      .from("employee_attendances")
      .update({
        attendance_status: "ABSENT",
        notes: `Otomatis ditandai Absen saat periode ${period.period_code} selesai/disetujui`,
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", orgId)
      .gte("attendance_date", period.start_date)
      .lte("attendance_date", period.end_date)
      .eq("attendance_status", "UNCONFIRMED");

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "PAYROLL_APPROVED",
      entityType: "payroll_periods",
      entityId: period.id,
    });
    return NextResponse.json({ ok: true });
  }

  if (d.action === "reverse") {
    if (!ctx.permissions.includes("finance.payroll.reverse")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    await admin
      .from("payroll_periods")
      .update({
        status: "REVERSED",
        reversed_by: ctx.profile.id,
        reverse_reason: d.reverse_reason ?? "Reversal oleh admin finance",
        updated_at: new Date().toISOString(),
      })
      .eq("id", period.id);
    return NextResponse.json({ ok: true });
  }

  if (d.action === "pay") {
    if (!ctx.permissions.includes("finance.payroll.pay")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if (!["APPROVED", "PARTIALLY_PAID", "CALCULATED", "DRAFT"].includes(period.status)) {
      return NextResponse.json({ error: "Periode ini sudah selesai/dibatalkan." }, { status: 409 });
    }

    let accountId = d.account_id;
    if (!accountId) {
      const { data: firstAcc } = await admin.from("finance_accounts").select("id").limit(1).maybeSingle();
      accountId = firstAcc?.id ?? null;
    }

    const idemKey = d.idempotency_key || `pay-${period.id}-${d.run_item_id ?? "ALL"}`;
    const { data: dup } = await admin
      .from("payroll_payments")
      .select("id")
      .eq("idempotency_key", idemKey)
      .maybeSingle();
    if (dup) {
      return NextResponse.json({ duplicate: true, message: "Pembayaran sudah diproses sebelumnya." });
    }

    let itemsQuery = admin
      .from("payroll_run_items")
      .select("*, employees ( full_name, employee_code )")
      .eq("period_id", period.id)
      .neq("payment_status", "PAID");
    if (d.run_item_id) itemsQuery = itemsQuery.eq("id", d.run_item_id);

    const { data: unpaidItems } = await itemsQuery;
    if (!unpaidItems || unpaidItems.length === 0) {
      return NextResponse.json({ error: "Tidak ada item payroll yang belum dibayar." }, { status: 400 });
    }

    const payDate = d.payment_date ?? new Date().toISOString().slice(0, 10);
    const totalPayNeeded = unpaidItems.reduce(
      (sum, item) => sum + Math.max(0, Number(item.net_pay) - Number(item.paid_amount ?? 0)),
      0
    );

    if (totalPayNeeded > 0 && accountId) {
      const { adjustFinanceAccountBalance } = await import("@/lib/finance/accounts");
      const balCheck = await adjustFinanceAccountBalance({
        admin,
        accountId,
        delta: -totalPayNeeded,
      });
      if (!balCheck.ok) {
        return NextResponse.json({ error: balCheck.error }, { status: 400 });
      }
    }

    let paidSum = 0;

    for (const item of unpaidItems) {
      const due = Math.max(0, Number(item.net_pay) - Number(item.paid_amount ?? 0));

      if (due > 0 && accountId) {
        const payRef = `PAYREF-${period.period_code}-${item.id.slice(0, 6).toUpperCase()}`;
        await admin.from("payroll_payments").insert({
          organization_id: orgId,
          period_id: period.id,
          run_item_id: item.id,
          payment_reference: payRef,
          idempotency_key: `${idemKey}-${item.id}`,
          payment_date: payDate,
          account_id: accountId,
          payment_method: d.payment_method ?? "TRANSFER",
          amount: due,
          paid_by: ctx.profile.id,
        });
      }

      await admin
        .from("payroll_run_items")
        .update({
          paid_amount: Number(item.paid_amount ?? 0) + due,
          payment_status: "PAID",
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);

      paidSum += due;
    }

    const { data: remItems } = await admin
      .from("payroll_run_items")
      .select("payment_status, paid_amount, net_pay")
      .eq("period_id", period.id);
    const allItemsList = remItems ?? [];
    const allPaid = allItemsList.length > 0 && allItemsList.every((r) => r.payment_status === "PAID");

    if (allPaid) {
      // Only record into finance_transactions once ALL employees in the period are paid (e.g. 9/9)
      const totalPeriodPaid = allItemsList.reduce(
        (sum, r) => sum + Number(r.paid_amount ?? r.net_pay ?? 0),
        0
      );
      if (totalPeriodPaid > 0 && accountId) {
        const { data: existingFin } = await admin
          .from("finance_transactions")
          .select("id")
          .eq("attachment_name", `payroll_period:${period.id}`)
          .maybeSingle();

        if (!existingFin) {
          await admin.from("finance_transactions").insert({
            transaction_code: period.period_code,
            idempotency_key: `fin-payroll-period-${period.id}`,
            type: "expense",
            account_id: accountId,
            category: "Payroll",
            amount: totalPeriodPaid,
            transaction_date: payDate,
            counterparty_name: `Payroll (${allItemsList.length}/${allItemsList.length})`,
            description: `Penggajian Periode ${period.period_label} (${allItemsList.length}/${allItemsList.length} dibayarkan)`,
            attachment_name: `payroll_period:${period.id}`,
            approval_status: "approved",
            approved_by: ctx.profile.id,
            approved_at: new Date().toISOString(),
            created_by: ctx.profile.id,
          });
        }
      }

      // Mark un-entered UNCONFIRMED employees on period dates as ABSENT once period is fully paid
      await admin
        .from("employee_attendances")
        .update({
          attendance_status: "ABSENT",
          notes: `Otomatis ditandai Absen saat periode ${period.period_code} selesai dibayar`,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", orgId)
        .gte("attendance_date", period.start_date)
        .lte("attendance_date", period.end_date)
        .eq("attendance_status", "UNCONFIRMED");
    }

    await admin
      .from("payroll_periods")
      .update({
        total_paid: Number(period.total_paid ?? 0) + paidSum,
        status: allPaid ? "PAID" : "PARTIALLY_PAID",
        updated_at: new Date().toISOString(),
      })
      .eq("id", period.id);

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      organizationId: orgId,
      action: "PAYROLL_PAID",
      entityType: "payroll_periods",
      entityId: period.id,
      metadata: { paid_sum: paidSum, account_id: accountId },
    });

    return NextResponse.json({ ok: true, paid_sum: paidSum });
  }

  return NextResponse.json({ error: "Aksi tidak valid" }, { status: 400 });
}

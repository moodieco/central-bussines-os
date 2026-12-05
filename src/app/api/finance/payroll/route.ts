import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const upsertCompSchema = z.object({
  action: z.literal("upsert_compensation"),
  profile_id: z.string().uuid(),
  employee_code: z.string().trim().max(40).optional().nullable(),
  department_name: z.string().trim().max(80).optional().nullable(),
  position_title: z.string().trim().max(80).optional().nullable(),
  basic_salary: z.coerce.number().min(0),
  bonus: z.coerce.number().min(0).default(0),
  allowances: z.coerce.number().min(0).default(0),
  deductions: z.coerce.number().min(0).default(0),
  payment_schedule: z.enum(["MONTHLY", "WEEKLY", "CUSTOM"]).default("MONTHLY"),
  payment_day: z.coerce.number().int().min(1).max(31).default(25),
  payment_account_id: z.string().uuid().optional().nullable(),
  effective_date: z.string().min(8),
});

const generatePeriodSchema = z.object({
  action: z.literal("generate_period"),
  period_key: z.string().trim().min(4).max(20),
  period_label: z.string().trim().min(2).max(60),
  payment_due_date: z.string().min(8),
});

const payPayrollSchema = z.object({
  action: z.enum(["pay_single", "pay_batch"]),
  item_ids: z.array(z.string().uuid()).min(1),
  payment_account_id: z.string().uuid(),
  payment_method: z.string().trim().min(1).max(40).default("TRANSFER"),
  payment_date: z.string().min(8),
  payment_reference: z.string().trim().max(80).optional().nullable(),
  attachment_url: z.string().trim().max(300).optional().nullable(),
});

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ctx = await getUserPlatformContext();
  if (!ctx?.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();

  if (body?.action === "upsert_compensation") {
    const parsed = upsertCompSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Data kompensasi tidak valid", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { data, error } = await admin
      .from("employee_compensations")
      .upsert(
        {
          profile_id: d.profile_id,
          employee_code: d.employee_code || null,
          department_name: d.department_name || null,
          position_title: d.position_title || null,
          basic_salary: d.basic_salary,
          bonus: d.bonus,
          allowances: d.allowances,
          deductions: d.deductions,
          payment_schedule: d.payment_schedule,
          payment_day: d.payment_day,
          payment_account_id: d.payment_account_id || null,
          effective_date: d.effective_date,
          is_active: true,
          created_by: profile.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "profile_id" }
      )
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    await recordAuditLog({
      userId: profile.id,
      appKey: "finance",
      action: "PAYROLL_COMPENSATION_UPDATED",
      entityType: "employee_compensations",
      entityId: data.id,
      metadata: { profile_id: d.profile_id, basic_salary: d.basic_salary },
    });

    return NextResponse.json({ compensation: data }, { status: 201 });
  }

  if (body?.action === "generate_period") {
    const parsed = generatePeriodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Periode payroll tidak valid" }, { status: 400 });
    }

    const { period_key, period_label, payment_due_date } = parsed.data;
    const [{ data: comps }, { data: existing }] = await Promise.all([
      admin.from("employee_compensations").select("*").eq("is_active", true),
      admin.from("payroll_items").select("profile_id").eq("period_key", period_key),
    ]);

    const existingProfiles = new Set((existing ?? []).map((e) => e.profile_id));
    const toInsert = (comps ?? [])
      .filter((c) => !existingProfiles.has(c.profile_id))
      .map((c) => {
        const net =
          Number(c.basic_salary) +
          Number(c.bonus) +
          Number(c.allowances) -
          Number(c.deductions);
        return {
          compensation_id: c.id,
          profile_id: c.profile_id,
          period_key,
          period_label,
          payment_due_date,
          basic_salary: c.basic_salary,
          bonus: c.bonus,
          allowances: c.allowances,
          deductions: c.deductions,
          net_amount: Math.max(0, net),
          status: "UNPAID",
          payment_account_id: c.payment_account_id || null,
        };
      });

    if (toInsert.length > 0) {
      const { error } = await admin.from("payroll_items").insert(toInsert);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }

    return NextResponse.json({ created: toInsert.length });
  }

  if (body?.action === "pay_single" || body?.action === "pay_batch") {
    const parsed = payPayrollSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Data pembayaran gaji tidak valid", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { data: items, error: fetchErr } = await admin
      .from("payroll_items")
      .select("*, profiles!payroll_items_profile_id_fkey ( full_name )")
      .in("id", d.item_ids)
      .eq("status", "UNPAID");

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 400 });
    }
    if (!items || items.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada item gaji berstatus UNPAID yang dipilih (mencegah pembayaran ganda)." },
        { status: 409 }
      );
    }

    const { data: account } = await admin
      .from("finance_accounts")
      .select("id, name, current_balance")
      .eq("id", d.payment_account_id)
      .single();

    if (!account) {
      return NextResponse.json({ error: "Akun kas/bank tidak ditemukan" }, { status: 404 });
    }

    let runningBalance = Number(account.current_balance || 0);
    let paidCount = 0;

    for (const item of items) {
      const idempKey = `PAYROLL-${item.id}`;
      const prof = Array.isArray(item.profiles) ? item.profiles[0] : item.profiles;
      const empName = prof?.full_name ?? "Karyawan";
      const amount = Number(item.net_amount || 0);

      // Prevent duplicate financial transaction via idempotency_key
      const { data: existingTx } = await admin
        .from("finance_transactions")
        .select("id")
        .eq("idempotency_key", idempKey)
        .maybeSingle();

      let txId = existingTx?.id ?? null;

      if (!txId && amount > 0) {
        const txNo = `PAY-${item.period_key}-${item.id.slice(0, 6).toUpperCase()}`;
        const { data: createdTx, error: txErr } = await admin
          .from("finance_transactions")
          .insert({
            transaction_code: txNo,
            type: "expense",
            account_id: d.payment_account_id,
            category: "Payroll & Gaji",
            amount,
            transaction_date: d.payment_date,
            counterparty_name: empName,
            description: `Pembayaran Gaji ${item.period_label} · ${empName} (${d.payment_method})${d.payment_reference ? ` · Ref: ${d.payment_reference}` : ""}`,
            attachment_url: d.attachment_url || null,
            approval_status: "approved",
            approved_by: profile.id,
            approved_at: new Date().toISOString(),
            idempotency_key: idempKey,
            created_by: profile.id,
          })
          .select("id")
          .single();

        if (txErr) {
          return NextResponse.json({ error: txErr.message }, { status: 400 });
        }
        txId = createdTx.id;
        runningBalance -= amount;
      }

      const { error: updErr } = await admin
        .from("payroll_items")
        .update({
          status: "PAID",
          paid_at: new Date().toISOString(),
          payment_method: d.payment_method,
          payment_account_id: d.payment_account_id,
          payment_reference: d.payment_reference || null,
          attachment_url: d.attachment_url || null,
          finance_transaction_id: txId,
          paid_by: profile.id,
        })
        .eq("id", item.id)
        .eq("status", "UNPAID");

      if (!updErr) {
        paidCount++;
        await recordAuditLog({
          userId: profile.id,
          appKey: "finance",
          action: "PAYROLL_SALARY_PAID",
          entityType: "payroll_items",
          entityId: item.id,
          metadata: {
            employee: empName,
            period: item.period_key,
            amount,
            account: account.name,
          },
        });
      }
    }

    await admin
      .from("finance_accounts")
      .update({ current_balance: runningBalance })
      .eq("id", account.id);

    return NextResponse.json({ paid: paidCount });
  }

  return NextResponse.json({ error: "Action tidak dikenali" }, { status: 400 });
}

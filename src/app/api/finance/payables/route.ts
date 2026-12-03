import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createBillSchema = z.object({
  supplier_name: z.string().trim().min(2).max(120),
  supplier_contact: z.string().trim().max(100).optional().nullable(),
  issue_date: z.string().min(8),
  due_date: z.string().min(8),
  total_amount: z.coerce.number().positive(),
  notes: z.string().trim().max(300).optional().nullable(),
});

const paymentSchema = z.object({
  payable_id: z.string().uuid(),
  account_id: z.string().uuid().optional().nullable(),
  payment_date: z.string().min(8),
  amount: z.coerce.number().positive(),
  payment_method: z.string().trim().min(2).default("bank_transfer"),
  reference_no: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("accounts_payable")
    .select("*, ap_payments(*)")
    .order("due_date", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ payables: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createBillSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data tagihan tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const code = `BILL-${Date.now().toString().slice(-7)}`;
  const { data, error } = await admin
    .from("accounts_payable")
    .insert({
      bill_code: code,
      supplier_name: parsed.data.supplier_name,
      supplier_contact: parsed.data.supplier_contact ?? null,
      issue_date: parsed.data.issue_date,
      due_date: parsed.data.due_date,
      total_amount: parsed.data.total_amount,
      paid_amount: 0,
      status: "unpaid",
      notes: parsed.data.notes ?? null,
      created_by: ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "AP_BILL_CREATED",
    entityType: "accounts_payable",
    entityId: data.id,
    metadata: { code, supplier: data.supplier_name, total: data.total_amount },
  });

  return NextResponse.json({ payable: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data pembayaran tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: bill, error: billErr } = await admin
    .from("accounts_payable")
    .select("*")
    .eq("id", parsed.data.payable_id)
    .single();

  if (billErr || !bill) {
    return NextResponse.json({ error: "Tagihan tidak ditemukan" }, { status: 404 });
  }

  const remaining = Number(bill.total_amount) - Number(bill.paid_amount);
  if (parsed.data.amount > remaining + 0.01) {
    return NextResponse.json(
      { error: "Nominal pembayaran melebihi sisa hutang" },
      { status: 400 }
    );
  }

  await admin.from("ap_payments").insert({
    payable_id: bill.id,
    account_id: parsed.data.account_id ?? null,
    payment_date: parsed.data.payment_date,
    amount: parsed.data.amount,
    payment_method: parsed.data.payment_method,
    reference_no: parsed.data.reference_no ?? null,
    notes: parsed.data.notes ?? null,
    created_by: ctx.profile.id,
  });

  const newPaid = Number(bill.paid_amount) + parsed.data.amount;
  const newStatus = newPaid >= Number(bill.total_amount) - 0.01 ? "paid" : "partial";

  await admin
    .from("accounts_payable")
    .update({
      paid_amount: newPaid,
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bill.id);

  if (parsed.data.account_id) {
    const { data: acc } = await admin
      .from("finance_accounts")
      .select("id, current_balance")
      .eq("id", parsed.data.account_id)
      .single();
    if (acc) {
      await admin
        .from("finance_accounts")
        .update({
          current_balance: Number(acc.current_balance) - parsed.data.amount,
          updated_at: new Date().toISOString(),
        })
        .eq("id", acc.id);
    }
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "AP_PAYMENT_RECORDED",
    entityType: "accounts_payable",
    entityId: bill.id,
    metadata: { bill_code: bill.bill_code, amount: parsed.data.amount, status: newStatus },
  });

  return NextResponse.json({ success: true, status: newStatus });
}

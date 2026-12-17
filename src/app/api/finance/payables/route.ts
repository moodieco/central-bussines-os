import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { adjustFinanceAccountBalance, recordLinkedFinanceTransaction } from "@/lib/finance/accounts";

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
  account_id: z.string().uuid(),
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
      organization_id: ctx.profile.organization_id ?? null,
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
    return NextResponse.json({ error: "Data pembayaran tidak valid (akun kas/bank wajib dipilih)" }, { status: 400 });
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

  // Atomic check & deduct balance BEFORE creating payment record (no negative balance!)
  const balRes = await adjustFinanceAccountBalance({
    admin,
    accountId: parsed.data.account_id,
    delta: -parsed.data.amount,
  });
  if (!balRes.ok) {
    return NextResponse.json({ error: balRes.error }, { status: 400 });
  }

  const { data: paymentRow } = await admin
    .from("ap_payments")
    .insert({
      payable_id: bill.id,
      account_id: parsed.data.account_id,
      payment_date: parsed.data.payment_date,
      amount: parsed.data.amount,
      payment_method: parsed.data.payment_method,
      reference_no: parsed.data.reference_no ?? null,
      notes: parsed.data.notes ?? null,
      created_by: ctx.profile.id,
    })
    .select("id")
    .single();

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

  // Sync linked fabric_procurement or production_costs billing_status if applicable
  if (bill.source_type === "fabric_procurement" && bill.source_id) {
    await admin
      .from("fabric_procurements")
      .update({
        payment_status: newStatus === "paid" ? "PAID" : "PARTIAL",
        updated_at: new Date().toISOString(),
      })
      .eq("id", bill.source_id);
  }
  await admin
    .from("production_costs")
    .update({
      billing_status: newStatus === "paid" ? "PAID" : "PARTIAL",
    })
    .eq("payable_id", bill.id);

  // Record every AP settlement inside Finance Transactions
  await recordLinkedFinanceTransaction({
    admin,
    organizationId: ctx.profile.organization_id,
    transactionCode: `AP-${bill.bill_code}-${Date.now().toString().slice(-4)}`,
    idempotencyKey: paymentRow?.id ? `ap-pay-${paymentRow.id}` : undefined,
    type: "supplier_payment",
    accountId: parsed.data.account_id,
    category: "Accounts Payable",
    amount: parsed.data.amount,
    transactionDate: parsed.data.payment_date,
    counterpartyName: bill.supplier_name,
    description: `Pembayaran AP ${bill.bill_code}${parsed.data.reference_no ? ` · Ref: ${parsed.data.reference_no}` : ""}${bill.notes ? ` (${bill.notes})` : ""}`,
    attachmentName: parsed.data.reference_no ?? `ap_payable:${bill.id}`,
    userId: ctx.profile.id,
  });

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

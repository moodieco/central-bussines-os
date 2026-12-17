import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { adjustFinanceAccountBalance, recordLinkedFinanceTransaction } from "@/lib/finance/accounts";

const createInvoiceSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  customer_contact: z.string().trim().max(100).optional().nullable(),
  issue_date: z.string().min(8),
  due_date: z.string().min(8),
  total_amount: z.coerce.number().positive(),
  notes: z.string().trim().max(300).optional().nullable(),
});

const paymentSchema = z.object({
  receivable_id: z.string().uuid(),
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
    .from("accounts_receivable")
    .select("*, ar_payments(*)")
    .order("due_date", { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ receivables: data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data invoice tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const code = `INV-${Date.now().toString().slice(-7)}`;
  const { data, error } = await admin
    .from("accounts_receivable")
    .insert({
      organization_id: ctx.profile.organization_id ?? null,
      invoice_code: code,
      customer_name: parsed.data.customer_name,
      customer_contact: parsed.data.customer_contact ?? null,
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
    action: "AR_INVOICE_CREATED",
    entityType: "accounts_receivable",
    entityId: data.id,
    metadata: { code, customer: data.customer_name, total: data.total_amount },
  });

  return NextResponse.json({ receivable: data }, { status: 201 });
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
  const { data: inv, error: invErr } = await admin
    .from("accounts_receivable")
    .select("*")
    .eq("id", parsed.data.receivable_id)
    .single();

  if (invErr || !inv) {
    return NextResponse.json({ error: "Invoice tidak ditemukan" }, { status: 404 });
  }

  const remaining = Number(inv.total_amount) - Number(inv.paid_amount);
  if (parsed.data.amount > remaining + 0.01) {
    return NextResponse.json(
      { error: "Nominal pembayaran melebihi sisa piutang" },
      { status: 400 }
    );
  }

  const balRes = await adjustFinanceAccountBalance({
    admin,
    accountId: parsed.data.account_id,
    delta: parsed.data.amount,
  });
  if (!balRes.ok) {
    return NextResponse.json({ error: balRes.error }, { status: 400 });
  }

  const { data: paymentRow } = await admin
    .from("ar_payments")
    .insert({
      receivable_id: inv.id,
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

  const newPaid = Number(inv.paid_amount) + parsed.data.amount;
  const newStatus = newPaid >= Number(inv.total_amount) - 0.01 ? "paid" : "partial";

  await admin
    .from("accounts_receivable")
    .update({
      paid_amount: newPaid,
      status: newStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("id", inv.id);

  // Record every AR receipt inside Finance Transactions
  await recordLinkedFinanceTransaction({
    admin,
    organizationId: ctx.profile.organization_id,
    transactionCode: `AR-${inv.invoice_code}-${Date.now().toString().slice(-4)}`,
    idempotencyKey: paymentRow?.id ? `ar-pay-${paymentRow.id}` : undefined,
    type: "customer_receipt",
    accountId: parsed.data.account_id,
    category: "Accounts Receivable",
    amount: parsed.data.amount,
    transactionDate: parsed.data.payment_date,
    counterpartyName: inv.customer_name,
    description: `Pelunasan AR ${inv.invoice_code}${parsed.data.reference_no ? ` · Ref: ${parsed.data.reference_no}` : ""}${inv.notes ? ` (${inv.notes})` : ""}`,
    attachmentName: parsed.data.reference_no ?? `ar_receivable:${inv.id}`,
    userId: ctx.profile.id,
  });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "AR_PAYMENT_RECORDED",
    entityType: "accounts_receivable",
    entityId: inv.id,
    metadata: { invoice_code: inv.invoice_code, amount: parsed.data.amount, status: newStatus },
  });

  return NextResponse.json({ success: true, status: newStatus });
}

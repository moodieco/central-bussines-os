import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createTxSchema = z.object({
  idempotency_key: z.string().min(6).optional(),
  type: z.enum([
    "income",
    "expense",
    "transfer",
    "refund",
    "supplier_payment",
    "customer_receipt",
  ]),
  account_id: z.string().uuid(),
  destination_account_id: z.string().uuid().optional().nullable(),
  category: z.string().trim().min(2).max(100),
  amount: z.coerce.number().positive(),
  transaction_date: z.string().min(8),
  counterparty_name: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  attachment_name: z.string().trim().max(200).optional().nullable(),
  attachment_url: z.string().trim().max(500).optional().nullable(),
  auto_approve: z.boolean().optional(),
});

const approveTxSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["approve", "reject"]),
});

async function applyTransactionBalance(
  admin: ReturnType<typeof createAdminClient>,
  tx: {
    type: string;
    account_id: string;
    destination_account_id: string | null;
    amount: number;
  }
) {
  const { data: src } = await admin
    .from("finance_accounts")
    .select("id, current_balance")
    .eq("id", tx.account_id)
    .single();

  if (!src) throw new Error("Akun sumber tidak ditemukan");

  const amount = Number(tx.amount);
  const srcBal = Number(src.current_balance);

  if (tx.type === "income" || tx.type === "customer_receipt") {
    await admin
      .from("finance_accounts")
      .update({ current_balance: srcBal + amount, updated_at: new Date().toISOString() })
      .eq("id", src.id);
  } else if (
    tx.type === "expense" ||
    tx.type === "refund" ||
    tx.type === "supplier_payment"
  ) {
    await admin
      .from("finance_accounts")
      .update({ current_balance: srcBal - amount, updated_at: new Date().toISOString() })
      .eq("id", src.id);
  } else if (tx.type === "transfer" && tx.destination_account_id) {
    const { data: dst } = await admin
      .from("finance_accounts")
      .select("id, current_balance")
      .eq("id", tx.destination_account_id)
      .single();
    if (!dst) throw new Error("Akun tujuan tidak ditemukan");
    await admin
      .from("finance_accounts")
      .update({ current_balance: srcBal - amount, updated_at: new Date().toISOString() })
      .eq("id", src.id);
    await admin
      .from("finance_accounts")
      .update({
        current_balance: Number(dst.current_balance) + amount,
        updated_at: new Date().toISOString(),
      })
      .eq("id", dst.id);
  }
}

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize")) || 50));
  const type = searchParams.get("type");
  const search = (searchParams.get("search") ?? "").trim();
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();
  let query = admin
    .from("finance_transactions")
    .select(
      "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
      { count: "exact" }
    )
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (type && type !== "ALL") query = query.eq("type", type);
  if (search) {
    query = query.or(
      `transaction_code.ilike.%${search}%,category.ilike.%${search}%,counterparty_name.ilike.%${search}%`
    );
  }

  const { data, error, count } = await query;

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    transactions: data ?? [],
    total: count ?? (data?.length ?? 0),
    page,
    pageSize,
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data transaksi tidak valid" }, { status: 400 });
  }

  if (
    parsed.data.type === "transfer" &&
    (!parsed.data.destination_account_id ||
      parsed.data.destination_account_id === parsed.data.account_id)
  ) {
    return NextResponse.json(
      { error: "Transfer wajib memilih akun tujuan yang berbeda" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  if (parsed.data.idempotency_key) {
    const { data: existing } = await admin
      .from("finance_transactions")
      .select("*")
      .eq("idempotency_key", parsed.data.idempotency_key)
      .maybeSingle();
    if (existing) {
      return NextResponse.json({ transaction: existing, duplicate: true });
    }
  }

  const canAutoApprove =
    Boolean(parsed.data.auto_approve) &&
    ctx.permissions.includes("finance:approve");

  const code = `FIN-${Date.now().toString().slice(-8)}`;
  const { data: tx, error } = await admin
    .from("finance_transactions")
    .insert({
      transaction_code: code,
      idempotency_key: parsed.data.idempotency_key ?? null,
      type: parsed.data.type,
      account_id: parsed.data.account_id,
      destination_account_id: parsed.data.destination_account_id ?? null,
      category: parsed.data.category,
      amount: parsed.data.amount,
      transaction_date: parsed.data.transaction_date,
      counterparty_name: parsed.data.counterparty_name ?? null,
      description: parsed.data.description ?? null,
      attachment_name: parsed.data.attachment_name ?? null,
      attachment_url: parsed.data.attachment_url ?? null,
      approval_status: canAutoApprove ? "approved" : "pending",
      approved_by: canAutoApprove ? ctx.profile.id : null,
      approved_at: canAutoApprove ? new Date().toISOString() : null,
      created_by: ctx.profile.id,
    })
    .select("*")
    .single();

  if (error || !tx) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal menyimpan transaksi" },
      { status: 400 }
    );
  }

  if (canAutoApprove) {
    await applyTransactionBalance(admin, tx);
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "FINANCE_TRANSACTION_CREATED",
    entityType: "finance_transactions",
    entityId: tx.id,
    metadata: {
      code: tx.transaction_code,
      type: tx.type,
      amount: tx.amount,
      status: tx.approval_status,
    },
  });

  return NextResponse.json({ transaction: tx }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:approve")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = approveTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload approval tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: tx, error } = await admin
    .from("finance_transactions")
    .select("*")
    .eq("id", parsed.data.id)
    .single();

  if (error || !tx) {
    return NextResponse.json({ error: "Transaksi tidak ditemukan" }, { status: 404 });
  }
  if (tx.approval_status !== "pending") {
    return NextResponse.json(
      { error: "Transaksi sudah diproses sebelumnya" },
      { status: 409 }
    );
  }

  const newStatus = parsed.data.action === "approve" ? "approved" : "rejected";
  await admin
    .from("finance_transactions")
    .update({
      approval_status: newStatus,
      approved_by: ctx.profile.id,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", tx.id);

  if (newStatus === "approved") {
    await applyTransactionBalance(admin, tx);
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: `FINANCE_TRANSACTION_${newStatus.toUpperCase()}`,
    entityType: "finance_transactions",
    entityId: tx.id,
    metadata: { code: tx.transaction_code, amount: tx.amount },
  });

  return NextResponse.json({ success: true, status: newStatus });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { adjustFinanceAccountBalance } from "@/lib/finance/accounts";

const createTxSchema = z.object({
  idempotency_key: z.string().min(6).optional(),
  type: z.enum([
    "income",
    "expense",
    "transfer",
    "refund",
    "capital_injection",
    "prive",
    "supplier_payment",
    "customer_receipt",
    "reconciliation",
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
  is_censored: z.boolean().optional(),
});

const approveTxSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["approve", "reject"]),
});

function isInflowType(type: string, category?: string | null, desc?: string | null) {
  if (type === "income" || type === "customer_receipt" || type === "capital_injection") return true;
  if (type === "reconciliation") {
    return Boolean(desc?.includes("(+)") || category?.toLowerCase().includes("tambah"));
  }
  return false;
}

function isOutflowType(type: string) {
  return (
    type === "expense" ||
    type === "refund" ||
    type === "supplier_payment" ||
    type === "prive"
  );
}

async function applyTransactionBalance(
  admin: ReturnType<typeof createAdminClient>,
  tx: {
    type: string;
    account_id: string;
    destination_account_id: string | null;
    amount: number;
    category?: string | null;
    description?: string | null;
  }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const amount = Number(tx.amount);

  if (isInflowType(tx.type, tx.category, tx.description)) {
    const res = await adjustFinanceAccountBalance({
      admin,
      accountId: tx.account_id,
      delta: amount,
    });
    return res.ok ? { ok: true } : res;
  }

  if (isOutflowType(tx.type)) {
    const res = await adjustFinanceAccountBalance({
      admin,
      accountId: tx.account_id,
      delta: -amount,
    });
    return res.ok ? { ok: true } : res;
  }

  if (tx.type === "transfer" && tx.destination_account_id) {
    const debitRes = await adjustFinanceAccountBalance({
      admin,
      accountId: tx.account_id,
      delta: -amount,
    });
    if (!debitRes.ok) return debitRes;

    const creditRes = await adjustFinanceAccountBalance({
      admin,
      accountId: tx.destination_account_id,
      delta: amount,
    });
    if (!creditRes.ok) {
      // Compensate source account if destination failed
      await adjustFinanceAccountBalance({
        admin,
        accountId: tx.account_id,
        delta: amount,
      });
      return creditRes;
    }
    return { ok: true };
  }

  return { ok: true };
}

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const hasPayrollAccess =
    ctx.accessibleApps.some((a) => a.key === "payroll") ||
    ctx.permissions.includes("finance.payroll.view");
  const canViewSensitive =
    ctx.profile.role === "owner" ||
    ctx.permissions.includes("finance.sensitive.view") ||
    ctx.permissions.includes("finance.prive.manage");

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize")) || 50));
  const type = searchParams.get("type");
  const accountId = searchParams.get("accountId");
  const status = searchParams.get("status");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const search = (searchParams.get("search") ?? "").trim();
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();
  let query = admin
    .from("finance_transactions")
    .select(
      "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, is_censored, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
      { count: "exact" }
    )
    .order("transaction_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  if (type && type !== "ALL") query = query.eq("type", type);
  if (accountId && accountId !== "ALL") {
    query = query.or(`account_id.eq.${accountId},destination_account_id.eq.${accountId}`);
  }
  if (status && status !== "ALL") query = query.eq("approval_status", status);
  if (dateFrom) query = query.gte("transaction_date", dateFrom);
  if (dateTo) query = query.lte("transaction_date", dateTo);
  if (search) {
    query = query.or(
      `transaction_code.ilike.%${search}%,category.ilike.%${search}%,counterparty_name.ilike.%${search}%,description.ilike.%${search}%`
    );
  }

  let { data, error, count } = await query;

  // Fallback if is_censored column isn't migrated yet
  if (error && error.message.includes("is_censored")) {
    let fbQuery = admin
      .from("finance_transactions")
      .select(
        "id, transaction_code, type, account_id, destination_account_id, category, amount, transaction_date, counterparty_name, description, attachment_name, attachment_url, approval_status, created_at, account:finance_accounts!finance_transactions_account_id_fkey(name, code), dest:finance_accounts!finance_transactions_destination_account_id_fkey(name, code)",
        { count: "exact" }
      )
      .order("transaction_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, to);
    if (type && type !== "ALL") fbQuery = fbQuery.eq("type", type);
    if (accountId && accountId !== "ALL") {
      fbQuery = fbQuery.or(`account_id.eq.${accountId},destination_account_id.eq.${accountId}`);
    }
    if (status && status !== "ALL") fbQuery = fbQuery.eq("approval_status", status);
    if (dateFrom) fbQuery = fbQuery.gte("transaction_date", dateFrom);
    if (dateTo) fbQuery = fbQuery.lte("transaction_date", dateTo);
    if (search) {
      fbQuery = fbQuery.or(
        `transaction_code.ilike.%${search}%,category.ilike.%${search}%,counterparty_name.ilike.%${search}%,description.ilike.%${search}%`
      );
    }
    const fb = await fbQuery;
    data = (fb.data ?? []).map((row) => ({ ...row, is_censored: false }));
    error = fb.error;
    count = fb.count;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const sanitized = (data ?? []).map((t) => {
    const isPayroll =
      t.category?.toLowerCase() === "payroll" ||
      t.transaction_code?.startsWith("PAY") ||
      t.attachment_name?.startsWith("payroll_period:");
    const isPriveOrSensitive =
      t.type === "prive" ||
      t.category?.toLowerCase() === "prive" ||
      Boolean((t as { is_censored?: boolean }).is_censored) ||
      Boolean(t.attachment_name?.startsWith("CENSORED:"));

    const maskedByPayroll = isPayroll && !hasPayrollAccess;
    const maskedBySensitive = isPriveOrSensitive && !canViewSensitive;
    const masked = maskedByPayroll || maskedBySensitive;

    return {
      ...t,
      amount: masked ? 0 : Number(t.amount),
      is_censored: masked,
      counterparty_name: masked ? "Tersensor" : t.counterparty_name,
      description: masked
        ? maskedByPayroll
          ? "Detail penggajian tersensor (butuh akses Payroll)"
          : "Nominal transaksi sensitif/Prive tersensor (butuh izin Buka Sensor)"
        : t.description,
    };
  });

  return NextResponse.json({
    transactions: sanitized,
    total: count ?? (sanitized.length ?? 0),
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
    (parsed.data.type === "prive" || parsed.data.type === "capital_injection") &&
    ctx.profile.role !== "owner" &&
    !ctx.permissions.includes("finance.prive.manage")
  ) {
    return NextResponse.json(
      { error: "Akun Anda belum memiliki izin Prive & Tambah Modal." },
      { status: 403 }
    );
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

  // Validate & apply account balance BEFORE committing approved transaction (prevents negative balance)
  if (canAutoApprove) {
    const balResult = await applyTransactionBalance(admin, {
      type: parsed.data.type,
      account_id: parsed.data.account_id,
      destination_account_id: parsed.data.destination_account_id ?? null,
      amount: parsed.data.amount,
      category: parsed.data.category,
      description: parsed.data.description,
    });
    if (!balResult.ok) {
      return NextResponse.json({ error: balResult.error }, { status: 400 });
    }
  } else if (isOutflowType(parsed.data.type) || parsed.data.type === "transfer") {
    const { data: src } = await admin
      .from("finance_accounts")
      .select("name, current_balance")
      .eq("id", parsed.data.account_id)
      .single();
    if (!src) {
      return NextResponse.json({ error: "Akun sumber tidak ditemukan" }, { status: 404 });
    }
    if (Number(src.current_balance) < parsed.data.amount - 0.01) {
      return NextResponse.json(
        {
          error: `Saldo akun "${src.name}" tidak mencukupi (tersedia Rp ${Math.round(Number(src.current_balance)).toLocaleString("id-ID")}, diminta Rp ${Math.round(parsed.data.amount).toLocaleString("id-ID")}).`,
        },
        { status: 400 }
      );
    }
  }

  const prefix =
    parsed.data.type === "prive"
      ? "PRV"
      : parsed.data.type === "capital_injection"
      ? "MDL"
      : "FIN";
  const code = `${prefix}-${Date.now().toString().slice(-8)}`;
  const shouldCensor =
    Boolean(parsed.data.is_censored) || parsed.data.type === "prive";

  const insertPayload: Record<string, unknown> = {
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
    is_censored: shouldCensor,
  };

  let { data: tx, error } = await admin
    .from("finance_transactions")
    .insert(insertPayload)
    .select("*")
    .single();

  if (error && error.message.includes("is_censored")) {
    const { is_censored: _ic, ...noCensor } = insertPayload;
    if (shouldCensor) {
      noCensor.attachment_name = `CENSORED:${parsed.data.attachment_name ?? parsed.data.type}`;
    }
    const retry = await admin.from("finance_transactions").insert(noCensor).select("*").single();
    tx = retry.data;
    error = retry.error;
  }

  if (
    error &&
    (error.message.includes("finance_transactions_type_check") ||
      error.message.includes("check constraint"))
  ) {
    const { is_censored: _ic, ...compatPayload } = insertPayload;
    compatPayload.type = parsed.data.type === "capital_injection" ? "income" : "expense";
    compatPayload.category =
      parsed.data.type === "prive"
        ? "Prive"
        : parsed.data.type === "capital_injection"
        ? "Tambah Modal"
        : parsed.data.category;
    if (shouldCensor && !String(compatPayload.attachment_name ?? "").startsWith("CENSORED:")) {
      compatPayload.attachment_name = `CENSORED:${parsed.data.attachment_name ?? parsed.data.type}`;
    }
    const retry = await admin.from("finance_transactions").insert(compatPayload).select("*").single();
    tx = retry.data;
    error = retry.error;
  }

  if (error || !tx) {
    // Rollback balance deduction if DB insert failed after auto-approve
    if (canAutoApprove) {
      if (isInflowType(parsed.data.type, parsed.data.category, parsed.data.description)) {
        await adjustFinanceAccountBalance({ admin, accountId: parsed.data.account_id, delta: -parsed.data.amount });
      } else if (isOutflowType(parsed.data.type)) {
        await adjustFinanceAccountBalance({ admin, accountId: parsed.data.account_id, delta: parsed.data.amount });
      } else if (parsed.data.type === "transfer" && parsed.data.destination_account_id) {
        await adjustFinanceAccountBalance({ admin, accountId: parsed.data.destination_account_id, delta: -parsed.data.amount });
        await adjustFinanceAccountBalance({ admin, accountId: parsed.data.account_id, delta: parsed.data.amount });
      }
    }
    return NextResponse.json(
      { error: error?.message ?? "Gagal menyimpan transaksi" },
      { status: 400 }
    );
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "FINANCE_TRANSACTION_CREATED",
    entityType: "finance_transactions",
    entityId: tx.id,
    metadata: {
      code: tx.transaction_code,
      type: parsed.data.type,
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

  if (newStatus === "approved") {
    const balResult = await applyTransactionBalance(admin, tx);
    if (!balResult.ok) {
      return NextResponse.json({ error: balResult.error }, { status: 400 });
    }
  }

  await admin
    .from("finance_transactions")
    .update({
      approval_status: newStatus,
      approved_by: ctx.profile.id,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", tx.id);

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

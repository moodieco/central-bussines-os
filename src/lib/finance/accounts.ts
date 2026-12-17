import type { SupabaseClient } from "@supabase/supabase-js";

export type SupportedFinanceTxType =
  | "income"
  | "expense"
  | "transfer"
  | "refund"
  | "supplier_payment"
  | "customer_receipt"
  | "capital_injection"
  | "prive"
  | "reconciliation";

export async function adjustFinanceAccountBalance(params: {
  admin: SupabaseClient;
  accountId: string;
  delta: number;
}): Promise<{ ok: true; before: number; after: number; accountName: string } | { ok: false; error: string }> {
  const { admin, accountId, delta } = params;
  const { data: acc, error: accErr } = await admin
    .from("finance_accounts")
    .select("id, name, current_balance, is_active")
    .eq("id", accountId)
    .single();

  if (accErr || !acc) {
    return { ok: false, error: "Akun kas/bank tidak ditemukan" };
  }
  if (acc.is_active === false) {
    return { ok: false, error: `Akun ${acc.name} sedang nonaktif` };
  }

  const before = Number(acc.current_balance ?? 0);
  const after = Number((before + delta).toFixed(2));

  if (delta < 0 && after < -0.001) {
    return {
      ok: false,
      error: `Saldo akun "${acc.name}" tidak mencukupi (tersedia Rp ${Math.round(before).toLocaleString("id-ID")}, dibutuhkan Rp ${Math.round(Math.abs(delta)).toLocaleString("id-ID")}). Transaksi ditolak agar saldo tidak minus.`,
    };
  }

  // Atomic conditional update: prevents concurrent requests from pushing balance negative
  let query = admin
    .from("finance_accounts")
    .update({ current_balance: Math.max(0, after), updated_at: new Date().toISOString() })
    .eq("id", acc.id);

  if (delta < 0) {
    query = query.gte("current_balance", Math.abs(delta) - 0.01);
  }

  const { data: updated, error: updErr } = await query
    .select("current_balance")
    .maybeSingle();

  if (updErr || !updated) {
    return {
      ok: false,
      error: `Saldo akun "${acc.name}" tidak mencukupi atau berubah bersamaan. Silakan coba lagi.`,
    };
  }

  return { ok: true, before, after: Number(updated.current_balance), accountName: acc.name };
}

export async function recordLinkedFinanceTransaction(params: {
  admin: SupabaseClient;
  organizationId?: string | null;
  transactionCode: string;
  idempotencyKey?: string | null;
  type: SupportedFinanceTxType;
  accountId: string;
  destinationAccountId?: string | null;
  category: string;
  amount: number;
  transactionDate: string;
  counterpartyName?: string | null;
  description?: string | null;
  attachmentName?: string | null;
  userId: string;
  isCensored?: boolean;
}) {
  const { admin } = params;
  if (params.amount <= 0) return { data: null, error: null };

  if (params.idempotencyKey) {
    const { data: existing } = await admin
      .from("finance_transactions")
      .select("id, transaction_code")
      .eq("idempotency_key", params.idempotencyKey)
      .maybeSingle();
    if (existing) return { data: existing, error: null };
  }

  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    organization_id: params.organizationId ?? null,
    transaction_code: params.transactionCode,
    idempotency_key: params.idempotencyKey ?? null,
    type: params.type,
    account_id: params.accountId,
    destination_account_id: params.destinationAccountId ?? null,
    category: params.category,
    amount: params.amount,
    transaction_date: params.transactionDate,
    counterparty_name: params.counterpartyName ?? null,
    description: params.description ?? null,
    attachment_name: params.attachmentName ?? null,
    approval_status: "approved",
    approved_by: params.userId,
    approved_at: nowIso,
    created_by: params.userId,
    is_censored: Boolean(params.isCensored),
  };

  let res = await admin.from("finance_transactions").insert(payload).select("*").single();

  // Compatibility fallbacks if migration 0012 has not been applied yet on remote DB
  if (res.error && res.error.message.includes("is_censored")) {
    const { is_censored: _ic, ...noCensor } = payload;
    res = await admin.from("finance_transactions").insert(noCensor).select("*").single();
  }
  if (res.error && res.error.message.includes("organization_id")) {
    const { organization_id: _org, is_censored: _ic, ...noOrg } = payload;
    res = await admin.from("finance_transactions").insert(noOrg).select("*").single();
  }
  if (
    res.error &&
    (res.error.message.includes("finance_transactions_type_check") ||
      res.error.message.includes("check constraint"))
  ) {
    const mappedType =
      params.type === "capital_injection"
        ? "income"
        : params.type === "prive"
        ? "expense"
        : params.type === "reconciliation"
        ? "adjustment" in payload
          ? "expense"
          : params.category.toLowerCase().includes("tambah") || params.description?.includes("(+)")
          ? "income"
          : "expense"
        : params.type;
    const { is_censored: _ic, ...compatPayload } = payload;
    compatPayload.type = mappedType;
    res = await admin.from("finance_transactions").insert(compatPayload).select("*").single();
  }

  return res;
}

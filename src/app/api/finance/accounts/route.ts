import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";
import { recordLinkedFinanceTransaction } from "@/lib/finance/accounts";

const createAccountSchema = z.object({
  code: z.string().trim().max(30).optional().nullable(),
  name: z.string().trim().min(2).max(120),
  account_type: z.enum(["bank", "cash", "petty_cash"]),
  bank_name: z.string().trim().max(100).optional().nullable(),
  account_number: z.string().trim().max(60).optional().nullable(),
  opening_balance: z.coerce.number().min(0).default(0),
});

const reconcileSchema = z.object({
  account_id: z.string().uuid(),
  statement_date: z.string().min(8),
  statement_balance: z.coerce.number().min(0, "Saldo akun tidak boleh minus"),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [accountsRes, reconRes] = await Promise.all([
    admin.from("finance_accounts").select("*").order("code"),
    admin
      .from("bank_reconciliations")
      .select("*, finance_accounts ( name, code )")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (accountsRes.error) {
    return NextResponse.json({ error: accountsRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    accounts: accountsRes.data ?? [],
    reconciliations: reconRes.error ? [] : reconRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Data akun tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const prefix =
    parsed.data.account_type === "bank"
      ? "BANK"
      : parsed.data.account_type === "petty_cash"
      ? "PCASH"
      : "KAS";
  const autoCode = `${prefix}-${Date.now().toString().slice(-6)}`;
  const finalCode = parsed.data.code?.trim()
    ? parsed.data.code.trim().toUpperCase()
    : autoCode;

  const { data, error } = await admin
    .from("finance_accounts")
    .insert({
      code: finalCode,
      name: parsed.data.name,
      account_type: parsed.data.account_type,
      bank_name: parsed.data.bank_name ?? null,
      account_number: parsed.data.account_number ?? null,
      opening_balance: parsed.data.opening_balance,
      current_balance: parsed.data.opening_balance,
      created_by: ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "FINANCE_ACCOUNT_CREATED",
    entityType: "finance_accounts",
    entityId: data.id,
    metadata: { code: data.code, name: data.name, opening: data.opening_balance },
  });

  return NextResponse.json({ account: data }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = reconcileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data rekonsiliasi tidak valid (saldo tidak boleh minus)" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: acc, error: accErr } = await admin
    .from("finance_accounts")
    .select("id, current_balance, name, account_type")
    .eq("id", parsed.data.account_id)
    .single();

  if (accErr || !acc) {
    return NextResponse.json({ error: "Akun tidak ditemukan" }, { status: 404 });
  }

  const systemBal = Number(acc.current_balance);
  const newBal = Number(parsed.data.statement_balance);
  const diff = Number((newBal - systemBal).toFixed(2));
  const status = Math.abs(diff) < 0.01 ? "matched" : "discrepancy";

  // Update the actual account balance to match the reconciled balance for all account types
  if (Math.abs(diff) >= 0.01) {
    const { error: balErr } = await admin
      .from("finance_accounts")
      .update({
        current_balance: newBal,
        updated_at: new Date().toISOString(),
      })
      .eq("id", acc.id);
    if (balErr) {
      return NextResponse.json({ error: balErr.message }, { status: 500 });
    }
  }

  const { data, error } = await admin
    .from("bank_reconciliations")
    .insert({
      account_id: acc.id,
      statement_date: parsed.data.statement_date,
      statement_balance: newBal,
      system_balance: systemBal,
      difference: diff,
      status,
      notes: parsed.data.notes ?? null,
      reconciled_by: ctx.profile.id,
    })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (Math.abs(diff) >= 0.01) {
    await recordLinkedFinanceTransaction({
      admin,
      organizationId: ctx.profile.organization_id,
      transactionCode: `REC-${Date.now().toString().slice(-7)}`,
      idempotencyKey: `recon-${data.id}`,
      type: "reconciliation",
      accountId: acc.id,
      category: diff > 0 ? "Rekonsiliasi (+)" : "Rekonsiliasi (-)",
      amount: Math.abs(diff),
      transactionDate: parsed.data.statement_date,
      counterpartyName: acc.name,
      description: `Penyesuaian saldo rekonsiliasi (${diff > 0 ? "+" : "-"}${Math.round(Math.abs(diff)).toLocaleString("id-ID")})${parsed.data.notes ? ` · ${parsed.data.notes}` : ""}`,
      attachmentName: `reconciliation:${data.id}`,
      userId: ctx.profile.id,
    });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "ACCOUNT_RECONCILED",
    entityType: "bank_reconciliations",
    entityId: data.id,
    metadata: { account: acc.name, old_balance: systemBal, new_balance: newBal, difference: diff, status },
  });

  return NextResponse.json({ reconciliation: data, updated_balance: newBal });
}

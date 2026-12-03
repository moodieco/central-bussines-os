import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const coaSchema = z.object({
  mode: z.literal("coa"),
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  account_type: z.enum(["asset", "liability", "equity", "revenue", "expense"]),
  normal_balance: z.enum(["debit", "credit"]),
});

const journalSchema = z.object({
  mode: z.literal("journal"),
  entry_date: z.string().min(8),
  description: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z.object({
        account_id: z.string().uuid(),
        description: z.string().trim().max(200).optional().nullable(),
        debit: z.coerce.number().min(0),
        credit: z.coerce.number().min(0),
      })
    )
    .min(2),
});

const reverseSchema = z.object({
  mode: z.literal("reverse"),
  journal_id: z.string().uuid(),
  reason: z.string().trim().min(3).max(200),
});

const closePeriodSchema = z.object({
  mode: z.literal("close_period"),
  period_code: z.string().regex(/^\d{4}-\d{2}$/),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const [coaRes, journalsRes, periodsRes] = await Promise.all([
    admin.from("chart_of_accounts").select("*").order("code"),
    admin
      .from("journal_entries")
      .select(
        "*, journal_lines ( id, account_id, description, debit, credit, chart_of_accounts ( code, name, account_type ) )"
      )
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    admin
      .from("accounting_periods")
      .select("*")
      .order("period_code", { ascending: false }),
  ]);

  if (coaRes.error) {
    return NextResponse.json({ error: coaRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    accounts: coaRes.data ?? [],
    journals: journalsRes.error ? [] : journalsRes.data ?? [],
    periods: periodsRes.error ? [] : periodsRes.data ?? [],
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("accounting:post")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();

  if (body?.mode === "coa") {
    const parsed = coaSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Data COA tidak valid" }, { status: 400 });
    }
    const { data, error } = await admin
      .from("chart_of_accounts")
      .insert({
        code: parsed.data.code.toUpperCase(),
        name: parsed.data.name,
        account_type: parsed.data.account_type,
        normal_balance: parsed.data.normal_balance,
      })
      .select("*")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ account: data }, { status: 201 });
  }

  if (body?.mode === "journal") {
    const parsed = journalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Data jurnal tidak valid" }, { status: 400 });
    }

    const periodCode = parsed.data.entry_date.slice(0, 7);
    const { data: closedPeriod } = await admin
      .from("accounting_periods")
      .select("id")
      .eq("period_code", periodCode)
      .eq("status", "closed")
      .maybeSingle();

    if (closedPeriod) {
      return NextResponse.json(
        { error: `Periode akuntansi ${periodCode} sudah ditutup (closed)` },
        { status: 409 }
      );
    }

    const totalDebit = parsed.data.lines.reduce((s, l) => s + Number(l.debit), 0);
    const totalCredit = parsed.data.lines.reduce((s, l) => s + Number(l.credit), 0);

    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.001) {
      return NextResponse.json(
        {
          error: `Jurnal tidak seimbang: Total Debit (${totalDebit}) harus sama dengan Total Credit (${totalCredit})`,
        },
        { status: 400 }
      );
    }

    const journalCode = `JRN-${Date.now().toString().slice(-8)}`;
    const { data: entry, error: entryErr } = await admin
      .from("journal_entries")
      .insert({
        journal_code: journalCode,
        entry_date: parsed.data.entry_date,
        description: parsed.data.description,
        status: "posted",
        total_debit: totalDebit,
        total_credit: totalCredit,
        created_by: ctx.profile.id,
        posted_by: ctx.profile.id,
        posted_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (entryErr || !entry) {
      return NextResponse.json(
        { error: entryErr?.message ?? "Gagal memposting jurnal" },
        { status: 400 }
      );
    }

    await admin.from("journal_lines").insert(
      parsed.data.lines
        .filter((l) => l.debit > 0 || l.credit > 0)
        .map((l) => ({
          journal_id: entry.id,
          account_id: l.account_id,
          description: l.description ?? null,
          debit: l.debit,
          credit: l.credit,
        }))
    );

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      action: "JOURNAL_POSTED",
      entityType: "journal_entries",
      entityId: entry.id,
      metadata: { journal_code: journalCode, total_debit: totalDebit },
    });

    return NextResponse.json({ journal: entry }, { status: 201 });
  }

  if (body?.mode === "reverse") {
    const parsed = reverseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload reversal tidak valid" }, { status: 400 });
    }

    const { data: orig } = await admin
      .from("journal_entries")
      .select("*, journal_lines(*)")
      .eq("id", parsed.data.journal_id)
      .single();

    if (!orig) {
      return NextResponse.json({ error: "Jurnal tidak ditemukan" }, { status: 404 });
    }
    if (orig.status !== "posted") {
      return NextResponse.json(
        { error: "Hanya jurnal berstatus posted yang dapat di-reverse" },
        { status: 409 }
      );
    }

    const revCode = `REV-${Date.now().toString().slice(-8)}`;
    const { data: revEntry, error: revErr } = await admin
      .from("journal_entries")
      .insert({
        journal_code: revCode,
        entry_date: new Date().toISOString().slice(0, 10),
        description: `Reversal ${orig.journal_code}: ${parsed.data.reason}`,
        reference_type: "reversal",
        reference_id: orig.id,
        reversed_entry_id: orig.id,
        status: "posted",
        total_debit: orig.total_credit,
        total_credit: orig.total_debit,
        created_by: ctx.profile.id,
        posted_by: ctx.profile.id,
      })
      .select("*")
      .single();

    if (revErr || !revEntry) {
      return NextResponse.json({ error: "Gagal membuat jurnal reversal" }, { status: 400 });
    }

    const origLines = Array.isArray(orig.journal_lines) ? orig.journal_lines : [];
    await admin.from("journal_lines").insert(
      origLines.map((l: { account_id: string; debit: number; credit: number; description?: string }) => ({
        journal_id: revEntry.id,
        account_id: l.account_id,
        description: `Reversal: ${l.description ?? orig.description}`,
        debit: l.credit,
        credit: l.debit,
      }))
    );

    await admin
      .from("journal_entries")
      .update({ status: "reversed" })
      .eq("id", orig.id);

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      action: "JOURNAL_REVERSED",
      entityType: "journal_entries",
      entityId: orig.id,
      metadata: { original_code: orig.journal_code, reversal_code: revCode, reason: parsed.data.reason },
    });

    return NextResponse.json({ reversal: revEntry });
  }

  if (body?.mode === "close_period") {
    const parsed = closePeriodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Format periode harus YYYY-MM" }, { status: 400 });
    }
    const [year, month] = parsed.data.period_code.split("-").map(Number);
    const startDate = `${parsed.data.period_code}-01`;
    const endDate = new Date(year, month, 0).toISOString().slice(0, 10);

    await admin.from("accounting_periods").upsert(
      {
        period_code: parsed.data.period_code,
        start_date: startDate,
        end_date: endDate,
        status: "closed",
        closed_by: ctx.profile.id,
        closed_at: new Date().toISOString(),
      },
      { onConflict: "period_code" }
    );

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "finance",
      action: "ACCOUNTING_PERIOD_CLOSED",
      entityType: "accounting_periods",
      entityId: parsed.data.period_code,
      metadata: { period_code: parsed.data.period_code },
    });

    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Mode tidak dikenal" }, { status: 400 });
}

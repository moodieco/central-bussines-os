import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  FinanceWidgetBoard,
  type FinanceWidgetBoardData,
} from "@/components/widgets/FinanceWidgetBoard";
import type { WidgetInstance } from "@/lib/widgets/types";

export default async function FinanceDashboardPage() {
  const ctx = await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [accountsRes, txRes, arRes, apRes, batchesRes, payrollRes, layoutRes] =
    await Promise.all([
      admin.from("finance_accounts").select("id, name, account_type, current_balance"),
      admin
        .from("finance_transactions")
        .select("id, type, category, description, amount, transaction_date, approval_status")
        .eq("approval_status", "approved")
        .order("transaction_date", { ascending: false })
        .limit(500),
      admin.from("accounts_receivable").select("total_amount, paid_amount, status, due_date"),
      admin.from("accounts_payable").select("total_amount, paid_amount, status, due_date"),
      admin.from("inventory_batches").select("remaining_qty, unit_cost").gt("remaining_qty", 0),
      admin.from("payroll_items").select("net_amount, status"),
      admin
        .from("dashboard_widget_layouts")
        .select("layout")
        .eq("profile_id", ctx.profile.id)
        .eq("app_key", "finance")
        .maybeSingle(),
    ]);

  const migrationReady = !accountsRes.error;
  const accounts = accountsRes.data ?? [];
  const txs = txRes.data ?? [];

  const cashPosition = accounts.reduce(
    (s, a) => s + Number(a.current_balance ?? 0),
    0
  );
  const bankBalance = accounts
    .filter((a) => a.account_type === "bank")
    .reduce((s, a) => s + Number(a.current_balance ?? 0), 0);
  const cashOnlyBalance = accounts
    .filter((a) => a.account_type !== "bank")
    .reduce((s, a) => s + Number(a.current_balance ?? 0), 0);

  const revenue = txs
    .filter((t) => t.type === "income" || t.type === "customer_receipt")
    .reduce((s, t) => s + Number(t.amount), 0);
  const expenses = txs
    .filter(
      (t) =>
        t.type === "expense" ||
        t.type === "refund" ||
        t.type === "supplier_payment"
    )
    .reduce((s, t) => s + Number(t.amount), 0);
  const netProfit = revenue - expenses;

  const receivables = (arRes.data ?? []).reduce(
    (s, r) => s + Math.max(0, Number(r.total_amount) - Number(r.paid_amount)),
    0
  );
  const payables = (apRes.data ?? []).reduce(
    (s, p) => s + Math.max(0, Number(p.total_amount) - Number(p.paid_amount)),
    0
  );

  const todayStr = new Date().toISOString().slice(0, 10);
  const overdueCount =
    (arRes.data ?? []).filter(
      (r) => r.status !== "paid" && r.due_date && r.due_date < todayStr
    ).length +
    (apRes.data ?? []).filter(
      (p) => p.status !== "paid" && p.due_date && p.due_date < todayStr
    ).length;

  const inventoryValue = batchesRes.error
    ? 0
    : (batchesRes.data ?? []).reduce(
        (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
        0
      );
  const inventoryUnits = (batchesRes.data ?? []).reduce(
    (s, b) => s + Number(b.remaining_qty || 0),
    0
  );

  const payrollUnpaid = (payrollRes.error ? [] : payrollRes.data ?? [])
    .filter((p) => p.status === "UNPAID")
    .reduce((s, p) => s + Number(p.net_amount || 0), 0);
  const payrollPaid = (payrollRes.error ? [] : payrollRes.data ?? [])
    .filter((p) => p.status === "PAID")
    .reduce((s, p) => s + Number(p.net_amount || 0), 0);

  const monthBuckets = new Map<string, { inAmt: number; outAmt: number }>();
  for (const t of txs) {
    const m = String(t.transaction_date).slice(0, 7);
    const cur = monthBuckets.get(m) ?? { inAmt: 0, outAmt: 0 };
    if (t.type === "income" || t.type === "customer_receipt") {
      cur.inAmt += Number(t.amount);
    } else if (t.type !== "transfer") {
      cur.outAmt += Number(t.amount);
    }
    monthBuckets.set(m, cur);
  }
  const trendEntries = Array.from(monthBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-6)
    .map(([month, v]) => ({ month, inAmt: v.inAmt, outAmt: v.outAmt }));

  const expenseMap = new Map<string, number>();
  for (const t of txs) {
    if (t.type === "expense" || t.type === "refund" || t.type === "supplier_payment") {
      const cat = (t as { category?: string | null }).category?.trim() || t.type;
      expenseMap.set(cat, (expenseMap.get(cat) ?? 0) + Number(t.amount || 0));
    }
  }
  const expenseBreakdown = Array.from(expenseMap.entries())
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  const recentTransactions = txs.slice(0, 8).map((t) => ({
    id: t.id,
    type: t.type,
    description: (t as { description?: string | null }).description || t.type,
    amount: Number(t.amount || 0),
    date: String(t.transaction_date),
  }));

  const widgetData: FinanceWidgetBoardData = {
    cashPosition,
    bankBalance,
    cashOnlyBalance,
    revenue,
    expenses,
    netProfit,
    receivables,
    payables,
    overdueCount,
    inventoryValue,
    inventoryUnits,
    activeBatches: batchesRes.error ? 0 : (batchesRes.data?.length ?? 0),
    payrollPaid,
    payrollUnpaid,
    trendEntries,
    expenseBreakdown,
    recentTransactions,
  };

  const initialLayout =
    !layoutRes.error && Array.isArray(layoutRes.data?.layout)
      ? (layoutRes.data.layout as WidgetInstance[])
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Dashboard"
        description="Ringkasan posisi kas, profitabilitas, piutang, hutang, dan valuasi aset persediaan"
        meta={
          <Badge
            variant="outline"
            className="font-mono text-[11px] text-primary border-primary/30 bg-primary/5"
          >
            Finance OS
          </Badge>
        }
        actions={
          <>
            <Link
              href="/finance/hpp"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Kelola HPP
            </Link>
            <Link
              href="/finance/transactions"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              + Catat Transaksi
            </Link>
          </>
        }
      />

      {!migrationReady && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground dark:text-warning">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0010_finance_foundation.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan tabel Finance.
        </div>
      )}

      <FinanceWidgetBoard data={widgetData} initialLayout={initialLayout} />

      <div className="bg-card rounded-[20px] border border-border/50 shadow-surface p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            Saldo Akun Kas &amp; Bank
          </h2>
          <Link
            href="/finance/cash-bank"
            className="text-xs font-medium text-emerald-600 hover:underline"
          >
            Kelola
          </Link>
        </div>
        {accounts.length === 0 ? (
          <p className="text-xs text-muted-foreground py-8 text-center">
            Belum ada akun kas/bank.
          </p>
        ) : (
          <div className="divide-y divide-border/70">
            {accounts.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">{a.name}</p>
                  <p className="text-xs text-muted-foreground uppercase">{a.account_type}</p>
                </div>
                <span className="text-sm font-mono font-semibold text-foreground tabular-nums">
                  {formatIDR(a.current_balance)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

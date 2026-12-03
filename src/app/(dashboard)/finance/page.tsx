import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  Landmark,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";

export default async function FinanceDashboardPage() {
  await requireAppAccess("finance", "finance:read");
  const admin = createAdminClient();

  const [accountsRes, txRes, arRes, apRes, batchesRes] = await Promise.all([
    admin.from("finance_accounts").select("id, name, account_type, current_balance"),
    admin
      .from("finance_transactions")
      .select("id, type, amount, transaction_date, approval_status")
      .eq("approval_status", "approved")
      .order("transaction_date", { ascending: false })
      .limit(200),
    admin.from("accounts_receivable").select("total_amount, paid_amount"),
    admin.from("accounts_payable").select("total_amount, paid_amount"),
    admin.from("inventory_batches").select("remaining_qty, unit_cost"),
  ]);

  const migrationReady = !accountsRes.error;
  const accounts = accountsRes.data ?? [];
  const txs = txRes.data ?? [];

  const cashPosition = accounts.reduce(
    (s, a) => s + Number(a.current_balance ?? 0),
    0
  );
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

  const inventoryValue = batchesRes.error
    ? 0
    : (batchesRes.data ?? []).reduce(
        (s, b) => s + Number(b.remaining_qty) * Number(b.unit_cost),
        0
      );

  // Build simple monthly cashflow buckets (last 6 months)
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
    .slice(-6);
  const maxTrend = Math.max(
    1,
    ...trendEntries.flatMap(([, v]) => [v.inAmt, v.outAmt])
  );

  const kpis = [
    { label: "Cash Position", value: formatIDR(cashPosition), icon: Wallet, href: "/finance/cash-bank" },
    { label: "Revenue (Approved)", value: formatIDR(revenue), icon: ArrowDownLeft, href: "/finance/transactions" },
    { label: "Expenses (Approved)", value: formatIDR(expenses), icon: ArrowUpRight, href: "/finance/transactions" },
    { label: "Net Profit", value: formatIDR(netProfit), icon: TrendingUp, href: "/finance/reports" },
    { label: "Accounts Receivable", value: formatIDR(receivables), icon: Receipt, href: "/finance/receivables" },
    { label: "Accounts Payable", value: formatIDR(payables), icon: Landmark, href: "/finance/payables" },
    { label: "Inventory Asset Value", value: formatIDR(inventoryValue), icon: Boxes, href: "/finance/valuation" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Dashboard"
        description="Ringkasan posisi kas, arus kas, piutang, hutang, dan nilai aset persediaan"
        meta={
          <Badge variant="outline" className="font-mono text-[11px] text-primary border-primary/30 bg-primary/5">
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Link key={k.label} href={k.href} className="block group">
              <StatCard
                label={k.label}
                value={k.value}
                icon={<Icon className="h-4 w-4" />}
                className="transition-colors group-hover:border-primary/40"
              />
            </Link>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cash Flow Trend */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Arus Kas Bulanan (Inflow vs Outflow)
          </h2>
          {trendEntries.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Belum ada transaksi approved untuk grafik arus kas.
            </p>
          ) : (
            <div className="space-y-3">
              {trendEntries.map(([month, v]) => (
                <div key={month} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">{month}</span>
                    <span className="text-slate-500">
                      In {formatIDR(v.inAmt)} · Out {formatIDR(v.outAmt)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${Math.round((v.inAmt / maxTrend) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full"
                        style={{ width: `${Math.round((v.outAmt / maxTrend) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cash & Bank Accounts Summary */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Saldo Akun Kas & Bank
            </h2>
            <Link
              href="/finance/cash-bank"
              className="text-xs font-medium text-emerald-600 hover:underline"
            >
              Kelola
            </Link>
          </div>
          {accounts.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">
              Belum ada akun kas/bank.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {accounts.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{a.name}</p>
                    <p className="text-xs text-slate-400 uppercase">{a.account_type}</p>
                  </div>
                  <span className="text-sm font-mono font-semibold text-slate-900">
                    {formatIDR(a.current_balance)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

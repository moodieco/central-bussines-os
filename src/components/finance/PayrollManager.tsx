"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, Plus, Users, Wallet, X } from "lucide-react";
import { formatDate, formatDateTime, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface EmployeeProfile {
  id: string;
  full_name: string;
  role: string;
  department?: string | null;
  position?: string | null;
}

interface AccountOption {
  id: string;
  name: string;
  current_balance: number;
}

interface CompensationRow {
  id: string;
  profile_id: string;
  employee_code: string | null;
  department_name: string | null;
  position_title: string | null;
  basic_salary: number;
  bonus: number;
  allowances: number;
  deductions: number;
  payment_schedule: string;
  payment_day: number | null;
  payment_account_id: string | null;
  effective_date: string;
  profiles?: { full_name: string } | null;
}

interface PayrollItemRow {
  id: string;
  profile_id: string;
  period_key: string;
  period_label: string;
  payment_due_date: string;
  basic_salary: number;
  bonus: number;
  allowances: number;
  deductions: number;
  net_amount: number;
  status: string;
  paid_at: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  profiles?: { full_name: string } | null;
}

export function PayrollManager({
  employees,
  accounts,
  compensations,
  payrollItems,
  canWrite,
  migrationReady,
}: {
  employees: EmployeeProfile[];
  accounts: AccountOption[];
  compensations: CompensationRow[];
  payrollItems: PayrollItemRow[];
  canWrite: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"payroll" | "compensation" | "history">("payroll");
  const [showCompForm, setShowCompForm] = useState(false);
  const [payModalItems, setPayModalItems] = useState<PayrollItemRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Compensation form
  const [empId, setEmpId] = useState(employees[0]?.id ?? "");
  const [empCode, setEmpCode] = useState("");
  const [deptName, setDeptName] = useState("");
  const [posTitle, setPosTitle] = useState("");
  const [basicSalary, setBasicSalary] = useState("0");
  const [bonus, setBonus] = useState("0");
  const [allowances, setAllowances] = useState("0");
  const [deductions, setDeductions] = useState("0");
  const [schedule, setSchedule] = useState<"MONTHLY" | "WEEKLY" | "CUSTOM">("MONTHLY");
  const [paymentDay, setPaymentDay] = useState("25");
  const [compAccountId, setCompAccountId] = useState(accounts[0]?.id ?? "");
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));

  // Period generator
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [periodKey, setPeriodKey] = useState(currentMonth);
  const [periodLabel, setPeriodLabel] = useState(`Gaji ${currentMonth}`);
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));

  // Pay modal
  const [payAccountId, setPayAccountId] = useState(accounts[0]?.id ?? "");
  const [payMethod, setPayMethod] = useState("TRANSFER");
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRef, setPayRef] = useState("");
  const [payAttachment, setPayAttachment] = useState("");

  const unpaidItems = useMemo(
    () => payrollItems.filter((i) => i.status === "UNPAID"),
    [payrollItems]
  );
  const paidItems = useMemo(
    () => payrollItems.filter((i) => i.status === "PAID"),
    [payrollItems]
  );

  const totalUnpaidLiability = unpaidItems.reduce((s, i) => s + Number(i.net_amount || 0), 0);
  const totalPaid = paidItems.reduce((s, i) => s + Number(i.net_amount || 0), 0);

  async function handleSaveComp(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_compensation",
        profile_id: empId,
        employee_code: empCode || null,
        department_name: deptName || null,
        position_title: posTitle || null,
        basic_salary: Number(basicSalary) || 0,
        bonus: Number(bonus) || 0,
        allowances: Number(allowances) || 0,
        deductions: Number(deductions) || 0,
        payment_schedule: schedule,
        payment_day: Number(paymentDay) || 25,
        payment_account_id: compAccountId || null,
        effective_date: effectiveDate,
      }),
    });
    const json = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok) {
      setError(json?.error ?? "Gagal menyimpan kompensasi");
      return;
    }
    setShowCompForm(false);
    router.refresh();
  }

  async function handleGeneratePeriod() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "generate_period",
        period_key: periodKey,
        period_label: periodLabel,
        payment_due_date: dueDate,
      }),
    });
    const json = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok) {
      setError(json?.error ?? "Gagal membuat periode gaji");
      return;
    }
    router.refresh();
  }

  async function handleConfirmPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalItems || payModalItems.length === 0) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/finance/payroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: payModalItems.length > 1 ? "pay_batch" : "pay_single",
        item_ids: payModalItems.map((i) => i.id),
        payment_account_id: payAccountId,
        payment_method: payMethod,
        payment_date: payDate,
        payment_reference: payRef || null,
        attachment_url: payAttachment || null,
      }),
    });
    const json = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok) {
      setError(json?.error ?? "Gagal memproses pembayaran gaji");
      return;
    }
    setPayModalItems(null);
    setPayRef("");
    setPayAttachment("");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Compensation & Payroll"
        description="Kelola kompensasi karyawan, jadwal gaji, kewajiban payroll, dan pembayaran ke kas/bank."
        actions={
          canWrite && migrationReady ? (
            <>
              {unpaidItems.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPayModalItems(unpaidItems)}
                >
                  <Banknote className="h-3.5 w-3.5" />
                  Bayar Semua Unpaid ({unpaidItems.length})
                </Button>
              )}
              <Button size="sm" onClick={() => setShowCompForm((v) => !v)}>
                <Plus className="h-4 w-4" />
                Atur Kompensasi
              </Button>
            </>
          ) : undefined
        }
      />

      {!migrationReady && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground dark:text-warning">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0014_finance_payroll.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan modul Payroll.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Payroll Liability (Unpaid)"
          value={formatIDR(totalUnpaidLiability)}
          hint={`${unpaidItems.length} slip belum dibayar`}
          icon={<Wallet className="h-4 w-4" />}
        />
        <StatCard
          label="Total Gaji Dibayar"
          value={formatIDR(totalPaid)}
          hint={`${paidItems.length} transaksi selesai`}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatCard
          label="Karyawan Terdaftar Gaji"
          value={`${compensations.length} Orang`}
          hint="Data identitas dari Central Control"
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Total Kewajiban Periode"
          value={formatIDR(totalUnpaidLiability + totalPaid)}
          hint="Akumulasi gaji pokok + bonus - potongan"
          icon={<Banknote className="h-4 w-4" />}
        />
      </div>

      {showCompForm && (
        <Card className="p-5">
          <form onSubmit={handleSaveComp} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">
                Atur Kompensasi &amp; Jadwal Gaji Karyawan
              </h2>
              <button type="button" onClick={() => setShowCompForm(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Karyawan (Central Control)
                </label>
                <select
                  value={empId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setEmpId(id);
                    const emp = employees.find((x) => x.id === id);
                    if (emp) {
                      setDeptName(emp.department ?? "");
                      setPosTitle(emp.position ?? emp.role);
                    }
                  }}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({e.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  ID Karyawan
                </label>
                <input
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                  placeholder="EMP-001"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Departemen / Posisi
                </label>
                <input
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="Warehouse / Host Live"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Gaji Pokok (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={basicSalary}
                  onChange={(e) => setBasicSalary(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tunjangan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={allowances}
                  onChange={(e) => setAllowances(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Bonus (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bonus}
                  onChange={(e) => setBonus(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Potongan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  value={deductions}
                  onChange={(e) => setDeductions(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Jadwal Gaji
                </label>
                <select
                  value={schedule}
                  onChange={(e) =>
                    setSchedule(e.target.value as "MONTHLY" | "WEEKLY" | "CUSTOM")
                  }
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  <option value="MONTHLY">Bulanan (Monthly)</option>
                  <option value="WEEKLY">Mingguan (Weekly)</option>
                  <option value="CUSTOM">Custom</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tanggal Gajian
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={paymentDay}
                  onChange={(e) => setPaymentDay(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Akun Pembayaran Default
                </label>
                <select
                  value={compAccountId}
                  onChange={(e) => setCompAccountId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatIDR(a.current_balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Effective Date
                </label>
                <input
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowCompForm(false)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving ? "Menyimpan..." : "Simpan Kompensasi"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Tabs + Generate Payroll Period */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border bg-card p-1">
          {[
            { id: "payroll" as const, label: `Payroll Payable (${unpaidItems.length})` },
            { id: "compensation" as const, label: `Master Kompensasi (${compensations.length})` },
            { id: "history" as const, label: `Riwayat Pembayaran (${paidItems.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                tab === t.id
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {canWrite && migrationReady && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={periodKey}
              onChange={(e) => {
                setPeriodKey(e.target.value);
                setPeriodLabel(`Gaji ${e.target.value}`);
              }}
              placeholder="2026-12"
              className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs w-24"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs"
            />
            <Button variant="outline" size="sm" onClick={handleGeneratePeriod} disabled={saving}>
              Generate Slip Periode
            </Button>
          </div>
        )}
      </div>

      {tab === "payroll" && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Karyawan</TableHead>
                <TableHead>Periode</TableHead>
                <TableHead>Jatuh Tempo</TableHead>
                <TableHead className="text-right">Gaji Pokok</TableHead>
                <TableHead className="text-right">Bonus &amp; Tunjangan</TableHead>
                <TableHead className="text-right">Potongan</TableHead>
                <TableHead className="text-right">Net Payment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {unpaidItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-10 text-center text-xs text-muted-foreground">
                    Tidak ada gaji belum dibayar. Klik &quot;Generate Slip Periode&quot; untuk membuat daftar gaji periode baru.
                  </TableCell>
                </TableRow>
              ) : (
                unpaidItems.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-xs font-medium text-foreground">
                      {item.profiles?.full_name ?? "-"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.period_label}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {formatDate(item.payment_due_date)}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {formatIDR(item.basic_salary)}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums text-success">
                      +{formatIDR(Number(item.bonus) + Number(item.allowances))}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums text-destructive">
                      -{formatIDR(item.deductions)}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      {formatIDR(item.net_amount)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="warning">UNPAID</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {canWrite && (
                        <Button size="xs" onClick={() => setPayModalItems([item])}>
                          Pay
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {tab === "compensation" && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Karyawan</TableHead>
                <TableHead>Dept / Posisi</TableHead>
                <TableHead>Jadwal</TableHead>
                <TableHead className="text-right">Gaji Pokok</TableHead>
                <TableHead className="text-right">Tunjangan + Bonus</TableHead>
                <TableHead className="text-right">Potongan</TableHead>
                <TableHead className="text-right">Take Home</TableHead>
                <TableHead>Effective</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {compensations.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-xs text-muted-foreground">
                    Belum ada data kompensasi karyawan.
                  </TableCell>
                </TableRow>
              ) : (
                compensations.map((c) => {
                  const net = Number(c.basic_salary) + Number(c.allowances) + Number(c.bonus) - Number(c.deductions);
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="text-xs font-medium text-foreground">
                        {c.profiles?.full_name ?? "-"}
                        {c.employee_code && (
                          <span className="block font-mono text-[11px] text-muted-foreground">
                            {c.employee_code}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {c.department_name || "-"} {c.position_title ? `· ${c.position_title}` : ""}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {c.payment_schedule} (Tgl {c.payment_day ?? 25})
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatIDR(c.basic_salary)}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatIDR(Number(c.allowances) + Number(c.bonus))}
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        {formatIDR(c.deductions)}
                      </TableCell>
                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {formatIDR(net)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {formatDate(c.effective_date)}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {tab === "history" && (
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tanggal Bayar</TableHead>
                <TableHead>Karyawan</TableHead>
                <TableHead>Periode</TableHead>
                <TableHead>Metode</TableHead>
                <TableHead>Referensi</TableHead>
                <TableHead className="text-right">Jumlah Dibayar</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paidItems.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-xs text-muted-foreground">
                    Belum ada riwayat pembayaran gaji.
                  </TableCell>
                </TableRow>
              ) : (
                paidItems.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-xs text-muted-foreground tabular-nums">
                      {formatDateTime(item.paid_at)}
                    </TableCell>
                    <TableCell className="text-xs font-medium text-foreground">
                      {item.profiles?.full_name ?? "-"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.period_label}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.payment_method ?? "-"}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {item.payment_reference ?? "-"}
                    </TableCell>
                    <TableCell className="text-right text-xs font-semibold tabular-nums">
                      {formatIDR(item.net_amount)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="success">PAID</Badge>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Pay Modal */}
      {payModalItems && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-6">
            <form onSubmit={handleConfirmPay} className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-foreground">
                  Konfirmasi Pembayaran Gaji ({payModalItems.length} Slip)
                </h3>
                <button type="button" onClick={() => setPayModalItems(null)}>
                  <X className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
              <div className="rounded-lg bg-muted/50 p-3 text-xs flex justify-between">
                <span className="text-muted-foreground">Total Pembayaran:</span>
                <strong className="text-foreground tabular-nums">
                  {formatIDR(
                    payModalItems.reduce((s, i) => s + Number(i.net_amount || 0), 0)
                  )}
                </strong>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Akun Kas / Bank
                </label>
                <select
                  required
                  value={payAccountId}
                  onChange={(e) => setPayAccountId(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatIDR(a.current_balance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Tanggal Bayar
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Metode
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                  >
                    <option value="TRANSFER">Transfer Bank</option>
                    <option value="CASH">Kas Tunai</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Referensi Transfer / Bukti (opsional)
                </label>
                <input
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="TRF-202612-001"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPayModalItems(null)}>
                  Batal
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Memproses..." : "Bayar Sekarang"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

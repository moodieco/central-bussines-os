"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, Pencil, Plus, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { ConfirmActionDialog, DateInputDDMMYY, PaymentStatusBadge } from "@/components/kit/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  PayrollWidgetBoard,
  type PayrollWidgetBoardData,
} from "@/components/widgets/PayrollWidgetBoard";
import { formatDate, formatIDR, sanitizeCsvCell } from "@/lib/core/format";
import type { WidgetInstance } from "@/lib/widgets/types";

type TabId = "dashboard" | "salary" | "bonus" | "sessions" | "periods";

interface EmployeeOption {
  id: string;
  employee_code: string;
  full_name: string;
  worker_type: string;
  role_name?: string | null;
  is_active: boolean;
}

const ROLE_LABELS_PAYROLL: Record<string, string> = {
  owner: "Owner",
  super_manager: "Super Manager",
  admin: "Admin",
  finance: "Finance",
  manager_warehouse: "Manager Warehouse",
  staff_warehouse: "Staff Warehouse",
  manager_production: "Manager Production",
  staff_production: "Staff Production",
  marketer: "Marketer",
  host_live: "Host Live",
};

interface SalaryConfigRow {
  id: string;
  employee_id: string;
  payment_method: string;
  base_amount: number;
  overtime_eligible: boolean;
  overtime_rate_type: string;
  overtime_rate: number;
  overtime_min_minutes?: number;
  overtime_rounding?: string;
  default_allowance?: number;
  default_deduction?: number;
  effective_start_date: string;
  notes?: string | null;
  employees: { employee_code: string; full_name: string; worker_type: string } | null;
}

interface BonusSchemeRow {
  id: string;
  name: string;
  bonus_category: string;
  calculation_period: string;
  performance_indicator: string;
  calculation_method: string;
  threshold_operator: string;
  is_active: boolean;
  custom_columns: Array<{ key: string; label: string }>;
  bonus_scheme_tiers: Array<{
    id: string;
    threshold_min: number;
    threshold_max: number | null;
    bonus_amount: number;
    label: string | null;
    extra_values: Record<string, string>;
  }>;
}

interface WorkSessionRow {
  id: string;
  employee_id: string;
  session_date: string;
  session_code: string;
  session_label: string;
  units_sold: number;
  sales_amount: number;
  overtime_minutes: number;
  overtime_correction_reason?: string | null;
  verification_status: string;
  employees: { full_name: string; employee_code: string } | null;
}

interface AttendanceRow {
  id: string;
  employee_id: string;
  attendance_date: string;
  attendance_status: "UNCONFIRMED" | "PRESENT" | "LEAVE" | "SICK" | "OFF" | "ALPHA" | "ABSENT";
  notes: string | null;
}

interface PayrollPeriodRow {
  id: string;
  period_code: string;
  period_label: string;
  period_type: string;
  start_date: string;
  end_date: string;
  status: string;
  total_gross: number;
  total_deductions: number;
  total_net: number;
  total_paid: number;
}

interface PayrollRunItemRow {
  id: string;
  period_id: string;
  employee_id: string;
  base_pay: number;
  session_pay: number;
  overtime_pay: number;
  bonus_pay: number;
  allowance_pay: number;
  gross_pay: number;
  deduction_amount: number;
  net_pay: number;
  paid_amount?: number;
  payment_status: string;
  bonus_snapshot: Array<{ scheme_name: string; metric_value: number; bonus_amount: number }>;
  overtime_snapshot: { billable_minutes?: number };
  attendance_snapshot?: Array<{ attendance_date: string; attendance_status: string }>;
  calculation_warnings: string[];
  employees: { employee_code: string; full_name: string; worker_type: string } | null;
}

const ATT_LABELS: Record<string, string> = {
  UNCONFIRMED: "Belum Dikonfirmasi",
  PRESENT: "Hadir",
  LEAVE: "Izin",
  SICK: "Sakit",
  OFF: "Libur",
  ALPHA: "Alpha",
  ABSENT: "Absen",
};

export function PayrollAppWorkspace({
  initialWidgetLayout,
  initialTab = "dashboard",
  standaloneSection = false,
}: {
  initialWidgetLayout?: WidgetInstance[] | null;
  initialTab?: TabId;
  standaloneSection?: boolean;
}) {
  const [tab, setTab] = useState<TabId>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [salaryConfigs, setSalaryConfigs] = useState<SalaryConfigRow[]>([]);
  const [bonusSchemes, setBonusSchemes] = useState<BonusSchemeRow[]>([]);
  const [assignments, setAssignments] = useState<Array<{ id: string; employee_id: string; scheme_id: string; employees?: { full_name: string }; bonus_schemes?: { name: string } }>>([]);
  const [sessions, setSessions] = useState<WorkSessionRow[]>([]);
  const [sessionConfigs, setSessionConfigs] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [attendances, setAttendances] = useState<AttendanceRow[]>([]);
  const [periods, setPeriods] = useState<PayrollPeriodRow[]>([]);
  const [runItems, setRunItems] = useState<PayrollRunItemRow[]>([]);
  const [payments, setPayments] = useState<Array<{ id: string; payment_reference: string; payment_date: string; amount: number; finance_accounts?: { name: string }; payroll_run_items?: { employees?: { full_name: string } } }>>([]);
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; current_balance: number }>>([]);
  const [selectedPreview, setSelectedPreview] = useState<PayrollRunItemRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Incentive expandable cards & collapsed-by-default create/edit state
  const [expandedSchemeId, setExpandedSchemeId] = useState<string | null>(null);
  const [showCreateBonusForm, setShowCreateBonusForm] = useState(false);
  const [editingSchemeId, setEditingSchemeId] = useState<string | null>(null);
  const [editTiers, setEditTiers] = useState<
    Array<{ threshold_min: number; threshold_max: string; bonus_amount: number; label: string }>
  >([]);

  // Dashboard "Input Performa Pekerja" Modal
  const [showPerfModal, setShowPerfModal] = useState(false);
  const [perfModalDate, setPerfModalDate] = useState(new Date().toISOString().slice(0, 10));
  const [perfRows, setPerfRows] = useState<
    Array<{ role: string; employee_id: string; otSign: "+" | "-"; otMinutes: string; achievement: string }>
  >([{ role: "host_live", employee_id: "", otSign: "+", otMinutes: "", achievement: "" }]);
  const [perfSaving, setPerfSaving] = useState(false);

  // Employee Performance Role-based entry & Matrix Role Filter (no "Semua Role")
  const [perfRoleFilter, setPerfRoleFilter] = useState("host_live");
  const [perfEntryRole, setPerfEntryRole] = useState("host_live");
  const [perfEntryDate, setPerfEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [perfEntryRows, setPerfEntryRows] = useState<
    Array<{
      employee_id: string;
      attendance_status: AttendanceRow["attendance_status"];
      sessions: Record<string, { sales: string; ot: string }>;
    }>
  >([]);
  const [gridSaving, setGridSaving] = useState(false);

  // Salary role expand/minimize & per-employee edit modal
  const [expandedSalaryRoles, setExpandedSalaryRoles] = useState<Record<string, boolean>>({});
  const [expandedSalaryEmpId, setExpandedSalaryEmpId] = useState<string | null>(null);
  const [editingSalaryEmp, setEditingSalaryEmp] = useState<EmployeeOption | null>(null);

  // Payroll Period selection workflow (date + employees with auto-calculated unpaid amounts)
  const [cutoffDate, setCutoffDate] = useState(new Date().toISOString().slice(0, 10));
  const [unpaidPreviewMap, setUnpaidPreviewMap] = useState<
    Record<string, { unpaidAmount: number; sinceDate: string | null }>
  >({});
  const [periodEmpRows, setPeriodEmpRows] = useState<Array<{ role: string; employee_id: string }>>([
    { role: "host_live", employee_id: "" },
  ]);
  const [expandedPeriodId, setExpandedPeriodId] = useState<string | null>(null);
  const [confirmPayrollAction, setConfirmPayrollAction] = useState<{
    periodId: string;
    action: "calculate" | "submit_approval" | "approve" | "reverse" | "pay";
    runItemId?: string;
    label: string;
  } | null>(null);
  const [confirmCreatePeriodOpen, setConfirmCreatePeriodOpen] = useState(false);

  // Salary form (empty numeric defaults)
  const [salForm, setSalForm] = useState({
    employee_id: "",
    payment_method: "PER_SESSION",
    base_amount: "",
    overtime_eligible: true,
    overtime_rate_type: "PER_MINUTE",
    overtime_rate: "",
    overtime_min_minutes: "",
    overtime_rounding: "NONE",
    default_allowance: "",
    default_deduction: "",
    effective_start_date: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  // Bonus form (empty numeric defaults)
  const [bonusForm, setBonusForm] = useState({
    name: "",
    bonus_category: "SALES_BONUS",
    calculation_period: "WEEKLY",
    performance_indicator: "UNITS_SOLD",
    calculation_method: "HIGHEST_TIER",
    threshold_operator: "GTE",
    effective_date: new Date().toISOString().slice(0, 10),
  });
  const [customCols, setCustomCols] = useState<Array<{ key: string; label: string }>>([]);
  const [tiers, setTiers] = useState<Array<{ threshold_min: string; threshold_max: string; bonus_amount: string; label: string; extra_values: Record<string, string> }>>([
    { threshold_min: "", threshold_max: "", bonus_amount: "", label: "", extra_values: {} },
  ]);
  const [assignEmpId, setAssignEmpId] = useState("");
  const [assignSchemeId, setAssignSchemeId] = useState("");

  // Session & Attendance range
  const [perfRange, setPerfRange] = useState({
    start: new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10),
    end: new Date().toISOString().slice(0, 10),
  });
  const [sessForm, setSessForm] = useState({
    employee_id: "",
    session_date: new Date().toISOString().slice(0, 10),
    session_code: "S1",
    units_sold: "",
    sales_amount: "",
    overtime_minutes: "",
    overtime_correction_reason: "",
    notes: "",
  });

  const [periodForm, setPeriodForm] = useState({
    period_label: "",
    period_type: "WEEKLY",
    start_date: new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
    end_date: new Date().toISOString().slice(0, 10),
  });
  const [payAccountId, setPayAccountId] = useState("");

  async function loadAll() {
    const [empRes, salRes, bonRes, sesRes, attRes, perRes, accRes] = await Promise.all([
      fetch("/api/control/employees"),
      fetch("/api/finance/payroll/settings"),
      fetch("/api/finance/payroll/bonus-schemes"),
      fetch(`/api/finance/payroll/sessions?start=${perfRange.start}&end=${perfRange.end}`),
      fetch(`/api/finance/payroll/attendance?start=${perfRange.start}&end=${perfRange.end}`),
      fetch("/api/finance/payroll/periods"),
      fetch("/api/finance/accounts"),
    ]);
    const [empJ, salJ, bonJ, sesJ, attJ, perJ, accJ] = await Promise.all([
      empRes.json(),
      salRes.json(),
      bonRes.json(),
      sesRes.json(),
      attRes.json(),
      perRes.json(),
      accRes.json(),
    ]);
    setEmployees(empJ.employees ?? []);
    setSalaryConfigs(salJ.configs ?? []);
    setBonusSchemes(bonJ.schemes ?? []);
    setAssignments(bonJ.assignments ?? []);
    setSessions(sesJ.sessions ?? []);
    setSessionConfigs(sesJ.configs ?? [{ id: "1", code: "S1", name: "Sesi 1" }, { id: "2", code: "S2", name: "Sesi 2" }, { id: "3", code: "S3", name: "Sesi 3" }]);
    setAttendances(attJ.attendances ?? []);
    setPeriods(perJ.periods ?? []);
    setRunItems(perJ.items ?? perJ.runItems ?? []);
    setPayments(perJ.payments ?? []);
    setAccounts(accJ.accounts ?? []);
    if (!payAccountId && accJ.accounts?.[0]?.id) {
      setPayAccountId(accJ.accounts[0].id);
    }
    const prevRes = await fetch(`/api/finance/payroll/periods?preview_end_date=${cutoffDate}`);
    if (prevRes.ok) {
      const prevJ = await prevRes.json();
      setUnpaidPreviewMap(prevJ.unpaidByEmployee ?? {});
    }
  }

  async function refreshUnpaidPreview(dateStr: string) {
    setCutoffDate(dateStr);
    const res = await fetch(`/api/finance/payroll/periods?preview_end_date=${dateStr}`);
    if (res.ok) {
      const j = await res.json();
      setUnpaidPreviewMap(j.unpaidByEmployee ?? {});
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveSalaryConfig(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const res = await fetch("/api/finance/payroll/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...salForm,
        base_amount: Number(salForm.base_amount || 0),
        overtime_rate: Number(salForm.overtime_rate || 0),
        overtime_min_minutes: Number(salForm.overtime_min_minutes || 0),
        default_allowance: Number(salForm.default_allowance || 0),
        default_deduction: Number(salForm.default_deduction || 0),
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal menyimpan konfigurasi gaji");
    else {
      setMsg("Konfigurasi gaji karyawan berhasil disimpan (effective history tercatat).");
      setEditingSalaryEmp(null);
      await loadAll();
    }
  }

  async function saveBonusScheme(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const res = await fetch("/api/finance/payroll/bonus-schemes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...bonusForm,
        custom_columns: customCols,
        tiers: tiers.map((t, idx) => ({
          sort_order: idx,
          threshold_min: Number(t.threshold_min || 0),
          threshold_max: t.threshold_max === "" ? null : Number(t.threshold_max),
          bonus_amount: Number(t.bonus_amount || 0),
          label: t.label || null,
          extra_values: t.extra_values,
        })),
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal menyimpan skema bonus");
    else {
      setMsg("Skema bonus berhasil disimpan.");
      setShowCreateBonusForm(false);
      await loadAll();
    }
  }

  async function saveEditedTiers(schemeId: string) {
    setError(null);
    setMsg(null);
    const res = await fetch("/api/finance/payroll/bonus-schemes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_tiers",
        scheme_id: schemeId,
        tiers: editTiers.map((t, idx) => ({
          sort_order: idx,
          threshold_min: Number(t.threshold_min),
          threshold_max: t.threshold_max === "" ? null : Number(t.threshold_max),
          bonus_amount: Number(t.bonus_amount),
          label: t.label || null,
          extra_values: {},
        })),
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal memperbarui aturan bonus");
    else {
      setEditingSchemeId(null);
      setMsg("Aturan threshold bonus berhasil diperbarui.");
      await loadAll();
    }
  }

  async function assignBonus(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/finance/payroll/bonus-schemes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "assign_employee", employee_id: assignEmpId, scheme_id: assignSchemeId }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal meng-assign bonus");
    else {
      setMsg("Skema bonus berhasil ditugaskan ke karyawan.");
      await loadAll();
    }
  }

  async function saveSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const sc = sessionConfigs.find((c) => c.code === sessForm.session_code);
    const ot = Number(sessForm.overtime_minutes || 0);
    if (ot < 0 && (!sessForm.overtime_correction_reason || sessForm.overtime_correction_reason.trim().length < 3)) {
      setError("Overtime negatif wajib menyertakan alasan koreksi dan memerlukan approval approver payroll.");
      return;
    }

    const res = await fetch("/api/finance/payroll/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entries: [
          {
            employee_id: sessForm.employee_id,
            session_date: sessForm.session_date,
            session_code: sessForm.session_code,
            session_label: sc?.name ?? sessForm.session_code,
            units_sold: Number(sessForm.units_sold || 0),
            sales_amount: Number(sessForm.sales_amount || 0),
            overtime_minutes: ot,
            overtime_correction_reason: sessForm.overtime_correction_reason || null,
            notes: sessForm.notes || null,
          },
        ],
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal menyimpan sesi kerja");
    else {
      setMsg("Data sesi kerja & overtime berhasil dicatat.");
      await loadAll();
    }
  }

  async function updateAttendanceStatus(employeeId: string, date: string, status: AttendanceRow["attendance_status"]) {
    setError(null);
    setMsg(null);
    const res = await fetch("/api/finance/payroll/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employee_id: employeeId,
        attendance_date: date,
        attendance_status: status,
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal menyimpan status absensi");
    else {
      setMsg(`Status absensi tanggal ${date} diperbarui menjadi ${ATT_LABELS[status] ?? status}.`);
      await loadAll();
    }
  }

  async function handleSavePerfModal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const validRows = perfRows.filter((r) => r.employee_id);
    if (validRows.length === 0) {
      setError("Pilih minimal satu pekerja.");
      return;
    }

    // Enforce single input per employee per day via Quick Modal (subsequent edits go via Employee Performance tab)
    for (const r of validRows) {
      const exists = sessions.some(
        (s) => s.employee_id === r.employee_id && s.session_date === perfModalDate
      );
      if (exists) {
        const empName = employees.find((e) => e.id === r.employee_id)?.full_name ?? "Pekerja";
        setError(`${empName} sudah memiliki input pada tanggal ${perfModalDate}. Silakan edit di tab Employee Performance.`);
        return;
      }
    }

    setPerfSaving(true);
    const entries = validRows.map((r) => {
      const rawOt = Math.abs(Number(r.otMinutes || 0));
      const signedOt = r.otSign === "-" ? -rawOt : rawOt;
      const ach = Number(r.achievement || 0);
      return {
        employee_id: r.employee_id,
        session_date: perfModalDate,
        session_code: "S1",
        session_label: "Sesi 1",
        sales_amount: r.role === "host_live" ? ach : 0,
        units_sold: r.role === "host_live" ? 0 : ach,
        overtime_minutes: signedOt,
        overtime_correction_reason: signedOt < 0 ? "Koreksi OT via Input Performa" : null,
        notes: `Input Performa (${r.role})`,
      };
    });

    const res = await fetch("/api/finance/payroll/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries }),
    });
    const json = await res.json();
    setPerfSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan performa pekerja");
      return;
    }
    setMsg(`Performa ${entries.length} pekerja tanggal ${perfModalDate} berhasil dicatat.`);
    setPerfRows([{ role: "host_live", employee_id: "", otSign: "+", otMinutes: "", achievement: "" }]);
    setShowPerfModal(false);
    await loadAll();
  }

  function createPeriodFromSelection(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const empIds = Array.from(new Set(periodEmpRows.map((r) => r.employee_id).filter(Boolean)));
    if (empIds.length === 0) {
      setError("Pilih minimal 1 karyawan untuk periode penggajian.");
      return;
    }
    setConfirmCreatePeriodOpen(true);
  }

  async function executeCreatePeriodFromSelection() {
    setConfirmCreatePeriodOpen(false);
    const empIds = Array.from(new Set(periodEmpRows.map((r) => r.employee_id).filter(Boolean)));
    if (empIds.length === 0) return;
    const res = await fetch("/api/finance/payroll/periods", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        period_label: periodForm.period_label.trim() || `Penggajian s/d ${formatDate(cutoffDate)}`,
        period_type: "CUSTOM",
        start_date: cutoffDate,
        end_date: cutoffDate,
        employee_ids: empIds,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan periode payroll");
      return;
    }
    setPeriodForm({ ...periodForm, period_label: "" });
    setPeriodEmpRows([{ role: periodEmpRows[0]?.role ?? "host_live", employee_id: "" }]);
    setMsg(`Periode payroll ${json.period?.period_code} berhasil dibuat dengan ${empIds.length} karyawan.`);
    await loadAll();
  }

  async function runPeriodAction(
    periodId: string,
    action: "calculate" | "submit_approval" | "approve" | "reverse" | "pay",
    runItemId?: string
  ) {
    setError(null);
    setMsg(null);
    const reverseReason =
      action === "reverse" ? window.prompt("Alasan reversal payroll (wajib):") : undefined;
    if (action === "reverse" && (!reverseReason || reverseReason.trim().length < 3)) return;

    const res = await fetch("/api/finance/payroll/periods", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        period_id: periodId,
        action,
        run_item_id: runItemId ?? null,
        account_id: action === "pay" ? payAccountId : null,
        idempotency_key: action === "pay" ? `pay-${periodId}-${runItemId ?? "ALL"}-${Date.now()}` : null,
        reverse_reason: reverseReason ?? null,
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal memproses periode payroll");
    else {
      setMsg(`Aksi payroll "${action}" berhasil diproses.`);
      await loadAll();
    }
  }

  const activeEmployees = useMemo(() => employees.filter((e) => e.is_active), [employees]);

  const roleOptions = useMemo(() => {
    const map = new Map<string, string>(Object.entries(ROLE_LABELS_PAYROLL));
    for (const emp of employees) {
      const k = emp.role_name ?? emp.worker_type;
      if (k && !map.has(k)) {
        map.set(k, k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()));
      }
    }
    return Array.from(map.entries());
  }, [employees]);

  const salaryConfigByEmp = useMemo(() => {
    const m = new Map<string, SalaryConfigRow>();
    for (const c of salaryConfigs) {
      if (!m.has(c.employee_id)) m.set(c.employee_id, c);
    }
    return m;
  }, [salaryConfigs]);

  const weeklyDates = useMemo(() => {
    const s = new Set(sessions.map((r) => r.session_date));
    return Array.from(s).sort().reverse().slice(0, 14);
  }, [sessions]);

  const sessionLookup = useMemo(() => {
    const m = new Map<string, WorkSessionRow>();
    for (const r of sessions) {
      m.set(`${r.session_date}__${r.employee_id}__${r.session_code}`, r);
    }
    return m;
  }, [sessions]);

  const attendanceLookup = useMemo(() => {
    const m = new Map<string, AttendanceRow>();
    for (const a of attendances) {
      m.set(`${a.attendance_date}__${a.employee_id}`, a);
    }
    return m;
  }, [attendances]);

  // Populate role-based entry rows whenever role, date, or loaded sessions change
  useEffect(() => {
    const empsForRole = activeEmployees.filter(
      (e) => (e.role_name ?? e.worker_type) === perfEntryRole
    );
    const scList = sessionConfigs.length > 0 ? sessionConfigs : [
      { id: "1", code: "S1", name: "Sesi 1" },
      { id: "2", code: "S2", name: "Sesi 2" },
      { id: "3", code: "S3", name: "Sesi 3" },
    ];
    setPerfEntryRows(
      empsForRole.map((emp) => {
        const att = attendanceLookup.get(`${perfEntryDate}__${emp.id}`);
        const sessMap: Record<string, { sales: string; ot: string }> = {};
        let hasAnySess = false;
        for (const sc of scList) {
          const rec = sessionLookup.get(`${perfEntryDate}__${emp.id}__${sc.code}`);
          if (rec) hasAnySess = true;
          const achVal = rec
            ? perfEntryRole === "host_live"
              ? rec.sales_amount || rec.units_sold
              : rec.units_sold || rec.sales_amount
            : 0;
          sessMap[sc.code] = {
            sales: rec && achVal !== 0 ? String(achVal) : "",
            ot: rec && rec.overtime_minutes !== 0 ? String(rec.overtime_minutes) : "",
          };
        }
        return {
          employee_id: emp.id,
          attendance_status: att?.attendance_status ?? (hasAnySess ? "PRESENT" : "PRESENT"),
          sessions: sessMap,
        };
      })
    );
  }, [perfEntryRole, perfEntryDate, activeEmployees, sessionConfigs, sessionLookup, attendanceLookup]);

  function getPaymentMethodLabel(cfg: SalaryConfigRow) {
    if (cfg.payment_method === "WEEKLY_FIXED" || cfg.notes?.includes("[MINGGUAN]")) {
      return "Gaji Mingguan";
    }
    const labels: Record<string, string> = {
      MONTHLY_FIXED: "Gaji Tetap Bulanan",
      DAILY_RATE: "Gaji Harian",
      PER_SESSION: "Fee Per Sesi",
      HOURLY: "Fee Per Jam",
      PER_MINUTE: "Fee Per Menit",
      PER_UNIT: "Satuan / Per Unit",
    };
    return labels[cfg.payment_method] ?? cfg.payment_method;
  }

  function openSalaryEditor(emp: EmployeeOption) {
    const existing = salaryConfigByEmp.get(emp.id);
    const isWeekly =
      existing?.payment_method === "WEEKLY_FIXED" || existing?.notes?.includes("[MINGGUAN]");
    setSalForm({
      employee_id: emp.id,
      payment_method: isWeekly ? "WEEKLY_FIXED" : existing?.payment_method ?? "PER_SESSION",
      base_amount: existing ? String(existing.base_amount) : "",
      overtime_eligible: existing ? existing.overtime_eligible : true,
      overtime_rate_type: existing?.overtime_rate_type ?? "PER_MINUTE",
      overtime_rate: existing && existing.overtime_rate ? String(existing.overtime_rate) : "",
      overtime_min_minutes:
        existing?.overtime_min_minutes ? String(existing.overtime_min_minutes) : "",
      overtime_rounding: existing?.overtime_rounding ?? "NONE",
      default_allowance: existing?.default_allowance ? String(existing.default_allowance) : "",
      default_deduction: existing?.default_deduction ? String(existing.default_deduction) : "",
      effective_start_date:
        existing?.effective_start_date ?? new Date().toISOString().slice(0, 10),
      notes: (existing?.notes ?? "").replace(/\[MINGGUAN\]\s*/g, ""),
    });
    setEditingSalaryEmp(emp);
  }

  function estimateEmployeeBonus(empId: string): number {
    const empAssigns = assignments.filter((a) => a.employee_id === empId);
    if (empAssigns.length === 0) return 0;
    const empSessions = sessions.filter((s) => s.employee_id === empId);
    let totalBonus = 0;
    for (const a of empAssigns) {
      const scheme = bonusSchemes.find((s) => s.id === a.scheme_id && s.is_active);
      if (!scheme) continue;
      let metric = 0;
      if (scheme.performance_indicator === "UNITS_SOLD") {
        metric = empSessions.reduce((sum, r) => sum + Number(r.units_sold || 0), 0);
      } else if (scheme.performance_indicator === "SALES_AMOUNT") {
        metric = empSessions.reduce((sum, r) => sum + Number(r.sales_amount || 0), 0);
      } else if (scheme.performance_indicator === "SESSION_COUNT") {
        metric = empSessions.length;
      } else if (scheme.performance_indicator === "OVERTIME_MINUTES") {
        metric = empSessions.reduce((sum, r) => sum + Number(r.overtime_minutes || 0), 0);
      }
      const matched = (scheme.bonus_scheme_tiers ?? []).filter((t) => {
        if (scheme.threshold_operator === "GT") return metric > Number(t.threshold_min);
        if (scheme.threshold_operator === "RANGE") {
          const maxOk = t.threshold_max === null || metric <= Number(t.threshold_max);
          return metric >= Number(t.threshold_min) && maxOk;
        }
        return metric >= Number(t.threshold_min);
      });
      if (matched.length > 0) {
        if (scheme.calculation_method === "PROGRESSIVE_TIER") {
          totalBonus += matched.reduce((s, t) => s + Number(t.bonus_amount || 0), 0);
        } else {
          totalBonus += Math.max(...matched.map((t) => Number(t.bonus_amount || 0)));
        }
      }
    }
    return totalBonus;
  }

  async function saveRolePerformanceGrid(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const validRows = perfEntryRows.filter((r) => r.employee_id);
    if (validRows.length === 0) {
      setError("Tambahkan minimal 1 karyawan untuk menyimpan performa.");
      return;
    }
    setGridSaving(true);
    try {
      const entries: Array<Record<string, unknown>> = [];
      for (const row of validRows) {
        await fetch("/api/finance/payroll/attendance", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            employee_id: row.employee_id,
            attendance_date: perfEntryDate,
            attendance_status: row.attendance_status,
          }),
        });
        for (const sc of sessionConfigs) {
          const cell = row.sessions[sc.code] ?? { sales: "", ot: "" };
          if (cell.sales === "" && cell.ot === "") continue;
          const otVal = Number(cell.ot || 0);
          const salesOrUnit = Number(cell.sales || 0);
          entries.push({
            employee_id: row.employee_id,
            session_date: perfEntryDate,
            session_code: sc.code,
            session_label: sc.name,
            sales_amount: perfEntryRole === "host_live" ? salesOrUnit : 0,
            units_sold: perfEntryRole === "host_live" ? 0 : salesOrUnit,
            overtime_minutes: otVal,
            overtime_correction_reason:
              otVal < 0 ? "Koreksi OT via Employee Performance" : null,
            notes: `Input Performa (${perfEntryRole})`,
          });
        }
      }
      if (entries.length > 0) {
        const res = await fetch("/api/finance/payroll/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries }),
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error ?? "Gagal menyimpan sesi kerja");
          setGridSaving(false);
          return;
        }
      }
      setMsg(
        `Kehadiran & ${entries.length} sesi kerja tanggal ${formatDate(perfEntryDate)} berhasil disimpan.`
      );
      await loadAll();
    } finally {
      setGridSaving(false);
    }
  }

  function exportSessionsCsv() {
    const header = ["Tanggal", "Kode Karyawan", "Nama", "Sesi", "Unit Terjual", "Nominal Penjualan", "Overtime (Menit)"];
    const rows = sessions.map((s) => [
      s.session_date,
      s.employees?.employee_code ?? "-",
      s.employees?.full_name ?? "-",
      s.session_code,
      String(s.units_sold),
      String(s.sales_amount),
      String(s.overtime_minutes),
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => sanitizeCsvCell(c)).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `employee-performance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportPayrollPeriodCsv(period: PayrollPeriodRow) {
    const items = runItems.filter((i) => i.period_id === period.id);
    const header = ["Periode", "Kode", "Nama", "Gaji Tetap", "Fee Sesi", "Overtime", "Bonus", "Gross", "Potongan", "Net Pay", "Status"];
    const rows = items.map((it) => [
      period.period_code,
      it.employees?.employee_code ?? "-",
      it.employees?.full_name ?? "-",
      String(it.base_pay),
      String(it.session_pay),
      String(it.overtime_pay),
      String(it.bonus_pay),
      String(it.gross_pay),
      String(it.deduction_amount),
      String(it.net_pay),
      it.payment_status,
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => sanitizeCsvCell(c)).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-${period.period_code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const widgetData: PayrollWidgetBoardData = useMemo(() => {
    const perfMap = new Map<string, { name: string; unitsSold: number; sessions: number; overtimeMinutes: number }>();
    for (const s of sessions) {
      const name = s.employees?.full_name ?? "Karyawan";
      const cur = perfMap.get(s.employee_id) ?? { name, unitsSold: 0, sessions: 0, overtimeMinutes: 0 };
      cur.unitsSold += Number(s.units_sold || 0);
      cur.sessions += 1;
      cur.overtimeMinutes += Number(s.overtime_minutes || 0);
      perfMap.set(s.employee_id, cur);
    }
    const latestPeriod = periods[0];
    const latestItems = latestPeriod
      ? runItems.filter((i) => i.period_id === latestPeriod.id)
      : runItems;

    return {
      activeEmployeesCount: activeEmployees.length,
      sessionsCount: sessions.length,
      totalOvertimeMinutes: sessions.reduce((s, r) => s + Number(r.overtime_minutes || 0), 0),
      totalNetPayAllPeriods: periods.reduce((s, p) => s + Number(p.total_net || 0), 0),
      totalPaidAllPeriods: periods.reduce((s, p) => s + Number(p.total_paid || 0), 0),
      periods: periods.map((p) => ({
        id: p.id,
        period_code: p.period_code,
        period_label: p.period_label,
        status: p.status,
        total_net: Number(p.total_net || 0),
        total_paid: Number(p.total_paid || 0),
      })),
      topPerformers: Array.from(perfMap.values()).sort((a, b) => b.unitsSold - a.unitsSold),
      netPayByEmployee: latestItems.map((i) => ({
        label: i.employees?.full_name?.split(" ")[0] ?? "-",
        value: Number(i.net_pay || 0),
      })),
    };
  }, [activeEmployees.length, periods, runItems, sessions]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll & Employee Performance"
        description="Aplikasi mandiri penggajian: Employee Master Central Control, Salary & Overtime, Dynamic Bonus Builder, Employee Performance & Absensi, dan Pembayaran terintegrasi Finance."
      />

      {!standaloneSection ? (
        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {[
            { id: "dashboard", label: "Dashboard & Widget Builder" },
            { id: "salary", label: "Salary & Overtime Settings" },
            { id: "bonus", label: "Incentive & Bonus Rules" },
            { id: "sessions", label: "Employee Performance & Absensi" },
            { id: "periods", label: "Payroll Calculation & Payment" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as TabId)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                tab === t.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-card border border-border/80 text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : (tab === "periods" || tab === "salary") ? (
        <div className="flex flex-wrap gap-2 border-b border-border pb-3">
          {[
            { id: "periods", label: "Payroll" },
            { id: "salary", label: "Salary" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as TabId)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
                tab === t.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-card border border-border/80 text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>}

      {tab === "dashboard" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Catat performa &amp; overtime harian secara langsung atau pantau KPI payroll pada widget di bawah.
            </p>
            <Button
              size="sm"
              onClick={() => {
                setError(null);
                setShowPerfModal(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1.5" />
              Input Performa Pekerja
            </Button>
          </div>

          <PayrollWidgetBoard data={widgetData} initialLayout={initialWidgetLayout} />

          {showPerfModal && (
            <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
              <form
                onSubmit={handleSavePerfModal}
                className="bg-card text-card-foreground rounded-2xl border border-border shadow-xl w-full max-w-4xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-center justify-between border-b border-border pb-3">
                  <div>
                    <h3 className="text-base font-semibold">Input Performa Pekerja</h3>
                    <p className="text-xs text-muted-foreground">
                      Jika sudah terinput pada tanggal terpilih, perubahan hanya bisa dilakukan lewat tab Employee Performance.
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setShowPerfModal(false)}>
                    Tutup
                  </Button>
                </div>

                {error && <div className="p-2.5 rounded-lg bg-rose-500/10 text-xs text-rose-600">{error}</div>}

                <div className="max-w-xs">
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Tanggal Performa *</label>
                  <DateInputDDMMYY
                    required
                    value={perfModalDate}
                    onChange={(v) => setPerfModalDate(v)}
                    className="w-full"
                  />
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 text-[11px] font-semibold text-muted-foreground px-1">
                    <span className="col-span-2">Role</span>
                    <span className="col-span-3">Nama Karyawan</span>
                    <span className="col-span-2">Overtime (+/-)</span>
                    <span className="col-span-2">Menit OT</span>
                    <span className="col-span-2">Pencapaian</span>
                    <span className="col-span-1 text-center">Hapus</span>
                  </div>
                  {perfRows.map((row, idx) => {
                    const roleEmps = activeEmployees.filter(
                      (e) => !row.role || (e.role_name ?? e.worker_type) === row.role
                    );
                    const achPlaceholder =
                      row.role === "host_live" ? "Penjualan (Rp)" : "Pencapaian / Output";
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                        <select
                          value={row.role}
                          onChange={(e) => {
                            const role = e.target.value;
                            setPerfRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, role, employee_id: "" } : r))
                            );
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2"
                        >
                          {Object.entries(ROLE_LABELS_PAYROLL).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                        <select
                          required
                          value={row.employee_id}
                          onChange={(e) => {
                            const empId = e.target.value;
                            setPerfRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, employee_id: empId } : r))
                            );
                          }}
                          className="col-span-3 h-9 rounded-lg border border-border bg-background px-2"
                        >
                          <option value="">Pilih Karyawan</option>
                          {roleEmps.map((emp) => {
                            const already = sessions.some(
                              (s) => s.employee_id === emp.id && s.session_date === perfModalDate
                            );
                            return (
                              <option key={emp.id} value={emp.id} disabled={already}>
                                {emp.full_name}{already ? " (Sudah diinput)" : ""}
                              </option>
                            );
                          })}
                        </select>
                        <select
                          value={row.otSign}
                          onChange={(e) => {
                            const otSign = e.target.value as "+" | "-";
                            setPerfRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, otSign } : r))
                            );
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2"
                        >
                          <option value="+">+ Lembur</option>
                          <option value="-">- Koreksi</option>
                        </select>
                        <input
                          type="number"
                          min="0"
                          placeholder="Menit"
                          value={row.otMinutes}
                          onChange={(e) => {
                            const otMinutes = e.target.value;
                            setPerfRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, otMinutes } : r))
                            );
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2"
                        />
                        <input
                          type="number"
                          min="0"
                          placeholder={achPlaceholder}
                          value={row.achievement}
                          onChange={(e) => {
                            const achievement = e.target.value;
                            setPerfRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, achievement } : r))
                            );
                          }}
                          className="col-span-2 h-9 rounded-lg border border-border bg-background px-2"
                        />
                        <div className="col-span-1 flex justify-center">
                          {perfRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setPerfRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const lastRole = perfRows[perfRows.length - 1]?.role ?? "host_live";
                      setPerfRows((prev) => [
                        ...prev,
                        { role: lastRole, employee_id: "", otSign: "+", otMinutes: "", achievement: "" },
                      ]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" /> Tambah Baris
                  </Button>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="ghost" onClick={() => setShowPerfModal(false)}>
                      Batal
                    </Button>
                    <Button type="submit" size="sm" disabled={perfSaving}>
                      {perfSaving ? "Menyimpan..." : "Simpan Performa"}
                    </Button>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {tab === "salary" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Daftar Tarif Gaji &amp; Overtime per Role ({activeEmployees.length} Karyawan Aktif)
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Klik Role untuk expand/minimize. Klik nama karyawan untuk melihat detail gaji atau klik Edit untuk mengatur tarif. Karyawan aktif tanpa konfigurasi gaji ditandai merah.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {roleOptions.map(([roleKey, roleLabel]) => {
                const roleEmps = activeEmployees.filter(
                  (e) => (e.role_name ?? e.worker_type) === roleKey
                );
                if (roleEmps.length === 0) return null;
                const isRoleExpanded = expandedSalaryRoles[roleKey] ?? true;
                const missingCount = roleEmps.filter((e) => !salaryConfigByEmp.has(e.id)).length;
                return (
                  <div key={roleKey} className="rounded-xl border border-border bg-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSalaryRoles((prev) => ({ ...prev, [roleKey]: !isRoleExpanded }))
                      }
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 bg-muted/30 hover:bg-muted/50 text-left"
                    >
                      <div className="flex items-center gap-2">
                        {isRoleExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        <span className="font-semibold text-sm">{roleLabel}</span>
                        <Badge variant="outline">{roleEmps.length} Pekerja</Badge>
                        {missingCount > 0 && (
                          <Badge className="bg-rose-500/15 text-rose-600 border border-rose-400">
                            {missingCount} Belum Diatur
                          </Badge>
                        )}
                      </div>
                    </button>

                    {isRoleExpanded && (
                      <div className="p-3 space-y-2 border-t border-border/60">
                        {roleEmps.map((emp) => {
                          const cfg = salaryConfigByEmp.get(emp.id);
                          const isMissing = !cfg;
                          const isEmpOpen = expandedSalaryEmpId === emp.id;
                          return (
                            <div
                              key={emp.id}
                              className={`rounded-xl border transition-colors ${
                                isMissing
                                  ? "border-rose-400 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                  : "border-border/80 bg-background"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setExpandedSalaryEmpId(isEmpOpen ? null : emp.id)}
                                className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left"
                              >
                                <div className="flex items-center gap-2 text-sm font-semibold">
                                  {isEmpOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                  <span>{emp.full_name}</span>
                                  <span className={`text-xs font-mono ${isMissing ? "text-rose-600" : "text-muted-foreground"}`}>
                                    ({emp.employee_code})
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-xs">
                                  {isMissing ? (
                                    <Badge className="bg-rose-600 text-white">Belum Memiliki Tarif Gaji</Badge>
                                  ) : (
                                    <>
                                      <Badge variant="outline">{getPaymentMethodLabel(cfg)}</Badge>
                                      <span className="font-bold text-sm tabular-nums">{formatIDR(cfg.base_amount)}</span>
                                    </>
                                  )}
                                </div>
                              </button>

                              {isEmpOpen && (
                                <div
                                  className={`px-4 pb-3 pt-2 border-t text-xs flex flex-wrap items-center justify-between gap-3 ${
                                    isMissing ? "border-rose-300 text-rose-700 dark:text-rose-300" : "border-border/60 text-muted-foreground"
                                  }`}
                                >
                                  {isMissing ? (
                                    <div>
                                      Pekerja aktif ini belum memiliki konfigurasi tarif gaji dan overtime. Klik tombol Edit untuk mengatur.
                                    </div>
                                  ) : (
                                    <div className="space-y-1">
                                      <p>
                                        Tipe Penggajian: <strong className="text-foreground">{getPaymentMethodLabel(cfg)}</strong> · Nominal Dasar:{" "}
                                        <strong className="text-foreground">{formatIDR(cfg.base_amount)}</strong>
                                      </p>
                                      <p>
                                        Overtime:{" "}
                                        <strong className="text-foreground">
                                          {cfg.overtime_eligible
                                            ? `${formatIDR(cfg.overtime_rate)} (${cfg.overtime_rate_type === "PER_HOUR" ? "Per Jam" : "Per Menit"})`
                                            : "Tidak Berlaku"}
                                        </strong>{" "}
                                        · Tunjangan Default: {formatIDR(cfg.default_allowance ?? 0)} · Potongan Default:{" "}
                                        {formatIDR(cfg.default_deduction ?? 0)} · Mulai: {formatDate(cfg.effective_start_date)}
                                      </p>
                                    </div>
                                  )}
                                  <Button
                                    size="sm"
                                    variant={isMissing ? "destructive" : "outline"}
                                    onClick={() => openSalaryEditor(emp)}
                                  >
                                    <Pencil className="h-3.5 w-3.5 mr-1" /> {isMissing ? "Atur Tarif" : "Edit"}
                                  </Button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {editingSalaryEmp && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <form
                onSubmit={saveSalaryConfig}
                className="w-full max-w-lg rounded-2xl bg-card border border-border p-5 space-y-3 text-sm shadow-xl"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-base">Atur Tarif Gaji &amp; Overtime</h3>
                    <p className="text-xs text-muted-foreground">
                      {editingSalaryEmp.full_name} ({editingSalaryEmp.employee_code})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingSalaryEmp(null)}
                    className="p-1 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Tipe Penggajian *</label>
                  <select
                    value={salForm.payment_method}
                    onChange={(e) => setSalForm({ ...salForm, payment_method: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                  >
                    <option value="MONTHLY_FIXED">Gaji Tetap Bulanan</option>
                    <option value="WEEKLY_FIXED">Gaji Mingguan</option>
                    <option value="DAILY_RATE">Gaji Harian</option>
                    <option value="PER_SESSION">Fee Per Sesi</option>
                    <option value="HOURLY">Fee Per Jam</option>
                    <option value="PER_MINUTE">Fee Per Menit</option>
                    <option value="PER_UNIT">Satuan / Per Unit</option>
                  </select>
                </div>

                <input
                  type="number"
                  min="0"
                  required
                  placeholder="Nominal Gaji / Fee (Rp)"
                  value={salForm.base_amount}
                  onChange={(e) => setSalForm({ ...salForm, base_amount: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                />

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={salForm.overtime_eligible}
                    onChange={(e) => setSalForm({ ...salForm, overtime_eligible: e.target.checked })}
                  />
                  Berhak menerima Overtime
                </label>

                {salForm.overtime_eligible && (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={salForm.overtime_rate_type}
                      onChange={(e) => setSalForm({ ...salForm, overtime_rate_type: e.target.value })}
                      className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                    >
                      <option value="PER_MINUTE">Tarif / Menit</option>
                      <option value="PER_HOUR">Tarif / Jam</option>
                    </select>
                    <input
                      type="number"
                      min="0"
                      placeholder="Tarif Overtime (Rp)"
                      value={salForm.overtime_rate}
                      onChange={(e) => setSalForm({ ...salForm, overtime_rate: e.target.value })}
                      className="h-9 rounded-lg border border-border bg-background px-3 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="0"
                    placeholder="Tunjangan Default (Rp)"
                    value={salForm.default_allowance}
                    onChange={(e) => setSalForm({ ...salForm, default_allowance: e.target.value })}
                    className="h-9 rounded-lg border border-border bg-background px-3 text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    placeholder="Potongan Default (Rp)"
                    value={salForm.default_deduction}
                    onChange={(e) => setSalForm({ ...salForm, default_deduction: e.target.value })}
                    className="h-9 rounded-lg border border-border bg-background px-3 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Tanggal Mulai Berlaku</label>
                  <DateInputDDMMYY
                    value={salForm.effective_start_date}
                    onChange={(v) => setSalForm({ ...salForm, effective_start_date: v })}
                    className="w-full"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setEditingSalaryEmp(null)}>
                    Batal
                  </Button>
                  <Button type="submit">Simpan Tarif Gaji</Button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* INCENTIVE / BONUS: Expandable compact cards first; edit inside detail */}
      {tab === "bonus" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Skema Incentive &amp; Bonus</h2>
              <p className="text-xs text-muted-foreground">
                Klik kartu skema untuk melihat detail threshold dan mengubah aturan. Tidak ada asumsi ambang batas otomatis tanpa konfigurasi.
              </p>
            </div>
            <Button size="sm" onClick={() => setShowCreateBonusForm((v) => !v)}>
              <Plus className="h-4 w-4 mr-1" />
              {showCreateBonusForm ? "Tutup Form Skema Baru" : "Buat Skema Bonus Baru"}
            </Button>
          </div>

          {/* Expandable Summary Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bonusSchemes.length === 0 ? (
              <Card className="md:col-span-2">
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  Belum ada skema incentive/bonus terkonfigurasi. Klik &ldquo;Buat Skema Bonus Baru&rdquo; untuk menambahkan aturan bonus dinamis.
                </CardContent>
              </Card>
            ) : (
              bonusSchemes.map((s) => {
                const isExpanded = expandedSchemeId === s.id;
                const isEditing = editingSchemeId === s.id;
                const schemeAssignments = assignments.filter((a) => a.scheme_id === s.id);
                return (
                  <Card key={s.id} className="overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedSchemeId(isExpanded ? null : s.id)}
                      className="w-full text-left p-4 flex items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          <span className="font-semibold text-sm">{s.name}</span>
                          <Badge variant={s.is_active ? "default" : "secondary"}>
                            {s.is_active ? "Aktif" : "Nonaktif"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground pl-6">
                          {s.bonus_category} · {s.calculation_method} ({s.threshold_operator}) · {s.bonus_scheme_tiers?.length ?? 0} Tier · {schemeAssignments.length} Karyawan
                        </p>
                      </div>
                    </button>

                    {isExpanded && (
                      <CardContent className="pt-0 pb-4 px-4 border-t border-border/60 space-y-4 text-xs">
                        <div className="flex items-center justify-between pt-3">
                          <span className="text-muted-foreground">
                            Indikator: <strong>{s.performance_indicator}</strong> · Periode: <strong>{s.calculation_period}</strong>
                          </span>
                          {!isEditing && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingSchemeId(s.id);
                                setEditTiers(
                                  (s.bonus_scheme_tiers ?? []).map((t) => ({
                                    threshold_min: Number(t.threshold_min),
                                    threshold_max: t.threshold_max === null ? "" : String(t.threshold_max),
                                    bonus_amount: Number(t.bonus_amount),
                                    label: t.label ?? "",
                                  }))
                                );
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5 mr-1" /> Edit Aturan
                            </Button>
                          )}
                        </div>

                        {!isEditing ? (
                          <div className="space-y-1.5">
                            {(s.bonus_scheme_tiers ?? []).map((t) => (
                              <div key={t.id} className="flex justify-between p-2 rounded-lg bg-muted/30">
                                <span>
                                  {t.label ? `${t.label}: ` : ""}
                                  {s.threshold_operator === "RANGE"
                                    ? `${t.threshold_min} – ${t.threshold_max ?? "∞"}`
                                    : `${s.threshold_operator === "GT" ? ">" : "≥"} ${t.threshold_min}`}
                                </span>
                                <span className="font-bold tabular-nums">{formatIDR(t.bonus_amount)}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="space-y-2 p-3 rounded-xl border border-border bg-muted/20">
                            {editTiers.map((t, idx) => (
                              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                                <input
                                  type="number"
                                  min="0"
                                  value={t.threshold_min}
                                  onChange={(e) => {
                                    const threshold_min = Number(e.target.value);
                                    setEditTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, threshold_min } : row)));
                                  }}
                                  className="col-span-3 h-8 rounded border border-border bg-background px-2"
                                />
                                {s.threshold_operator === "RANGE" && (
                                  <input
                                    type="number"
                                    min="0"
                                    placeholder="Max"
                                    value={t.threshold_max}
                                    onChange={(e) => {
                                      const threshold_max = e.target.value;
                                      setEditTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, threshold_max } : row)));
                                    }}
                                    className="col-span-2 h-8 rounded border border-border bg-background px-2"
                                  />
                                )}
                                <input
                                  type="number"
                                  min="0"
                                  value={t.bonus_amount}
                                  onChange={(e) => {
                                    const bonus_amount = Number(e.target.value);
                                    setEditTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, bonus_amount } : row)));
                                  }}
                                  className="col-span-4 h-8 rounded border border-border bg-background px-2"
                                />
                                <input
                                  placeholder="Label"
                                  value={t.label}
                                  onChange={(e) => {
                                    const label = e.target.value;
                                    setEditTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, label } : row)));
                                  }}
                                  className="col-span-2 h-8 rounded border border-border bg-background px-2"
                                />
                                <button
                                  type="button"
                                  onClick={() => editTiers.length > 1 && setEditTiers(editTiers.filter((_, i) => i !== idx))}
                                  className="col-span-1 text-rose-500 flex justify-center"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                            <div className="flex justify-between pt-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setEditTiers([...editTiers, { threshold_min: 0, threshold_max: "", bonus_amount: 0, label: "" }])}
                              >
                                + Baris Tier
                              </Button>
                              <div className="flex gap-2">
                                <Button type="button" size="sm" variant="ghost" onClick={() => setEditingSchemeId(null)}>
                                  Batal
                                </Button>
                                <Button type="button" size="sm" onClick={() => saveEditedTiers(s.id)}>
                                  Simpan Perubahan
                                </Button>
                              </div>
                            </div>
                          </div>
                        )}

                        {schemeAssignments.length > 0 && (
                          <p className="text-muted-foreground">
                            Karyawan Terhubung: {schemeAssignments.map((a) => a.employees?.full_name).join(", ")}
                          </p>
                        )}
                      </CardContent>
                    )}
                  </Card>
                );
              })
            )}
          </div>

          {/* Assign Employee to Scheme */}
          <Card>
            <CardHeader><CardTitle className="text-base">Tugaskan Skema Bonus ke Karyawan</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={assignBonus} className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <select required value={assignEmpId} onChange={(e) => setAssignEmpId(e.target.value)} className="h-9 rounded-lg border border-border bg-background px-2">
                  <option value="">Pilih Pekerja *</option>
                  {activeEmployees.map((e) => (
                    <option key={e.id} value={e.id}>{e.full_name}</option>
                  ))}
                </select>
                <select required value={assignSchemeId} onChange={(e) => setAssignSchemeId(e.target.value)} className="h-9 rounded-lg border border-border bg-background px-2">
                  <option value="">Pilih Skema Bonus *</option>
                  {bonusSchemes.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <Button type="submit" size="sm">Assign Bonus</Button>
              </form>
            </CardContent>
          </Card>

          {/* Collapsed by default Dynamic Rule Builder Form */}
          {showCreateBonusForm && (
            <Card>
              <CardHeader><CardTitle className="text-base">Buat Skema Bonus Dinamis Baru</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={saveBonusScheme} className="space-y-3 text-sm">
                  <input
                    required
                    placeholder="Nama Skema Bonus *"
                    value={bonusForm.name}
                    onChange={(e) => setBonusForm({ ...bonusForm, name: e.target.value })}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3"
                  />
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <select value={bonusForm.bonus_category} onChange={(e) => setBonusForm({ ...bonusForm, bonus_category: e.target.value })} className="h-9 rounded-lg border border-border bg-background px-2">
                      <option value="SALES_BONUS">Bonus Penjualan</option>
                      <option value="SESSION_BONUS">Bonus Target Sesi</option>
                      <option value="ATTENDANCE_BONUS">Bonus Kehadiran</option>
                      <option value="PERFORMANCE_BONUS">Bonus Performa</option>
                      <option value="SPECIAL_BONUS">Bonus Khusus</option>
                    </select>
                    <select value={bonusForm.performance_indicator} onChange={(e) => setBonusForm({ ...bonusForm, performance_indicator: e.target.value })} className="h-9 rounded-lg border border-border bg-background px-2">
                      <option value="UNITS_SOLD">Jumlah Unit Terjual</option>
                      <option value="SALES_AMOUNT">Nominal Penjualan (Rp)</option>
                      <option value="SESSION_COUNT">Jumlah Sesi</option>
                      <option value="OVERTIME_MINUTES">Menit Overtime</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <select value={bonusForm.calculation_method} onChange={(e) => setBonusForm({ ...bonusForm, calculation_method: e.target.value })} className="h-9 rounded-lg border border-border bg-background px-2">
                      <option value="HIGHEST_TIER">Highest Achieved Tier</option>
                      <option value="PROGRESSIVE_TIER">Progressive Tier</option>
                      <option value="FIXED_BONUS">Fixed Bonus</option>
                      <option value="CUSTOM_RULE">Custom Rule</option>
                    </select>
                    <select value={bonusForm.threshold_operator} onChange={(e) => setBonusForm({ ...bonusForm, threshold_operator: e.target.value })} className="h-9 rounded-lg border border-border bg-background px-2">
                      <option value="GTE">Lebih dari atau sama dengan (&gt;=)</option>
                      <option value="GT">Lebih dari (&gt;)</option>
                      <option value="RANGE">Rentang Tertentu (Min - Max)</option>
                    </select>
                  </div>

                  <div className="border-t border-border/60 pt-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold">Baris Aturan Threshold</span>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const label = window.prompt("Nama kolom baru:");
                            if (label) setCustomCols([...customCols, { key: `col_${Date.now()}`, label }]);
                          }}
                        >
                          + Kolom
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setTiers([...tiers, { threshold_min: "", threshold_max: "", bonus_amount: "", label: "", extra_values: {} }])
                          }
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" /> Baris
                        </Button>
                      </div>
                    </div>

                    {tiers.map((t, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-xs">
                        <input
                          type="number"
                          min="0"
                          placeholder="Min"
                          value={t.threshold_min}
                          onChange={(e) => {
                            const threshold_min = e.target.value;
                            setTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, threshold_min } : row)));
                          }}
                          className="col-span-3 h-8 rounded-lg border border-border bg-background px-2"
                        />
                        {bonusForm.threshold_operator === "RANGE" && (
                          <input
                            type="number"
                            min="0"
                            placeholder="Max"
                            value={t.threshold_max}
                            onChange={(e) => {
                              const threshold_max = e.target.value;
                              setTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, threshold_max } : row)));
                            }}
                            className="col-span-2 h-8 rounded-lg border border-border bg-background px-2"
                          />
                        )}
                        <input
                          type="number"
                          min="0"
                          placeholder="Bonus (Rp)"
                          value={t.bonus_amount}
                          onChange={(e) => {
                            const bonus_amount = e.target.value;
                            setTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, bonus_amount } : row)));
                          }}
                          className="col-span-4 h-8 rounded-lg border border-border bg-background px-2"
                        />
                        <input
                          placeholder="Label"
                          value={t.label}
                          onChange={(e) => {
                            const label = e.target.value;
                            setTiers((prev) => prev.map((row, i) => (i === idx ? { ...row, label } : row)));
                          }}
                          className="col-span-2 h-8 rounded-lg border border-border bg-background px-2"
                        />
                        <button
                          type="button"
                          onClick={() => tiers.length > 1 && setTiers(tiers.filter((_, i) => i !== idx))}
                          className="col-span-1 text-rose-500 flex justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <Button type="submit" className="w-full">Simpan Skema Bonus</Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* EMPLOYEE PERFORMANCE & ATTENDANCE (Role-based merged entry + Role-filtered Matrix) */}
      {tab === "sessions" && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Input Performa &amp; Kehadiran per Role</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Pilih Role untuk menampilkan daftar pekerja beserta status kehadiran dan input Sesi 1–3.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={perfEntryRole}
                  onChange={(e) => {
                    const role = e.target.value;
                    setPerfEntryRole(role);
                    setPerfRoleFilter(role);
                  }}
                  className="h-9 rounded-lg border border-border bg-background px-2.5 font-medium"
                >
                  {roleOptions.map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
                <DateInputDDMMYY
                  value={perfEntryDate}
                  onChange={(v) => setPerfEntryDate(v)}
                  className="w-36 h-9"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const scMap: Record<string, { sales: string; ot: string }> = {};
                    for (const sc of sessionConfigs) scMap[sc.code] = { sales: "", ot: "" };
                    setPerfEntryRows((prev) => [
                      ...prev,
                      { employee_id: "", attendance_status: "PRESENT", sessions: scMap },
                    ]);
                  }}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" /> Tambah Karyawan
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveRolePerformanceGrid} className="space-y-3 text-xs">
                {(() => {
                  const roleEmps = activeEmployees.filter(
                    (emp) => (emp.role_name ?? emp.worker_type) === perfEntryRole
                  );
                  if (perfEntryRows.length === 0) {
                    return (
                      <div className="py-8 text-center text-muted-foreground rounded-xl border border-dashed border-border">
                        Belum ada karyawan aktif pada role ini. Tambahkan karyawan melalui Employee Master atau klik &ldquo;Tambah Karyawan&rdquo;.
                      </div>
                    );
                  }
                  return perfEntryRows.map((row, idx) => (
                    <div
                      key={`${row.employee_id || "new"}-${idx}`}
                      className="p-3.5 rounded-xl border border-border bg-muted/15 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                          <select
                            required
                            value={row.employee_id}
                            onChange={(e) => {
                              const empId = e.target.value;
                              setPerfEntryRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, employee_id: empId } : r))
                              );
                            }}
                            className="h-8 rounded-lg border border-border bg-background px-2.5 font-semibold min-w-[180px]"
                          >
                            <option value="">Pilih Karyawan *</option>
                            {roleEmps.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.full_name} ({emp.employee_code})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            value={row.attendance_status}
                            onChange={(e) => {
                              const status = e.target.value as AttendanceRow["attendance_status"];
                              setPerfEntryRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, attendance_status: status } : r
                                )
                              );
                            }}
                            className="h-8 rounded-lg border border-border bg-background px-2 font-medium"
                          >
                            <option value="PRESENT">Hadir</option>
                            <option value="LEAVE">Izin</option>
                            <option value="SICK">Sakit</option>
                            <option value="OFF">Libur</option>
                            <option value="ALPHA">Alpha</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setPerfEntryRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Hapus baris karyawan"
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        {sessionConfigs.map((sc) => {
                          const cell = row.sessions[sc.code] ?? { sales: "", ot: "" };
                          return (
                            <div
                              key={sc.code}
                              className="p-2.5 rounded-lg border border-border/70 bg-background space-y-1.5"
                            >
                              <div className="font-semibold text-[11px] text-muted-foreground">
                                {sc.name}
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  placeholder={
                                    perfEntryRole === "host_live" ? "Penjualan (Rp)" : "Unit / Hasil"
                                  }
                                  value={cell.sales}
                                  onChange={(e) => {
                                    const sales = e.target.value;
                                    setPerfEntryRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              sessions: {
                                                ...r.sessions,
                                                [sc.code]: { ...cell, sales },
                                              },
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                                />
                                <input
                                  type="number"
                                  placeholder="Overtime (mnt)"
                                  value={cell.ot}
                                  onChange={(e) => {
                                    const ot = e.target.value;
                                    setPerfEntryRows((prev) =>
                                      prev.map((r, i) =>
                                        i === idx
                                          ? {
                                              ...r,
                                              sessions: {
                                                ...r.sessions,
                                                [sc.code]: { ...cell, ot },
                                              },
                                            }
                                          : r
                                      )
                                    );
                                  }}
                                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ));
                })()}

                <div className="flex justify-end pt-1">
                  <Button type="submit" size="sm" disabled={gridSaving}>
                    {gridSaving ? "Menyimpan..." : "Simpan Performa & Kehadiran"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Matrix Performa Strictly Filtered by Role */}
          <Card>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Matriks Performa</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Filter wajib berdasarkan Role. Klik sel untuk memuat tanggal tersebut ke form di atas.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <DateInputDDMMYY
                  value={perfRange.start}
                  onChange={(v) => setPerfRange({ ...perfRange, start: v })}
                  className="w-32 h-8"
                />
                <span>s/d</span>
                <DateInputDDMMYY
                  value={perfRange.end}
                  onChange={(v) => setPerfRange({ ...perfRange, end: v })}
                  className="w-32 h-8"
                />
                <Button size="sm" variant="outline" onClick={loadAll}>Muat Range</Button>
                <select
                  value={perfRoleFilter}
                  onChange={(e) => setPerfRoleFilter(e.target.value)}
                  className="h-8 rounded-lg border border-border bg-background px-2.5 font-medium"
                >
                  {roleOptions.map(([k, lbl]) => (
                    <option key={k} value={k}>{lbl}</option>
                  ))}
                </select>
                <Button size="sm" variant="outline" onClick={exportSessionsCsv}>
                  <Download className="h-4 w-4 mr-1.5" /> Export CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {(() => {
                const roleEmps = activeEmployees.filter(
                  (e) => (e.role_name ?? e.worker_type) === perfRoleFilter
                );
                if (roleEmps.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-muted-foreground">
                      Tidak ada karyawan aktif pada role ini.
                    </div>
                  );
                }
                return (
                  <table className="w-full text-xs border-collapse border border-border/60">
                    <thead>
                      <tr className="border-b border-border bg-muted/30 text-center">
                        <th rowSpan={2} className="py-2 px-3 text-left sticky left-0 bg-card border-r border-border/60">
                          Tanggal
                        </th>
                        <th rowSpan={2} className="py-2 px-2.5 text-left border-r border-border/60">
                          Baris Data
                        </th>
                        {roleEmps.map((emp) => (
                          <th
                            key={emp.id}
                            colSpan={sessionConfigs.length}
                            className="py-2 px-2 text-center border-r border-border/60"
                          >
                            <div className="font-semibold text-foreground">{emp.full_name}</div>
                            <div className="text-[11px] font-medium text-emerald-600">
                              Total Insentif: {formatIDR(estimateEmployeeBonus(emp.id))}
                            </div>
                          </th>
                        ))}
                      </tr>
                      <tr className="border-b border-border bg-muted/20 text-center text-muted-foreground">
                        {roleEmps.map((emp) =>
                          sessionConfigs.map((sc) => (
                            <th
                              key={`${emp.id}-${sc.code}-sub`}
                              className="py-1.5 px-2 text-center whitespace-nowrap border-r border-border/40"
                            >
                              {sc.name}
                            </th>
                          ))
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {weeklyDates.length === 0 ? (
                        <tr>
                          <td
                            colSpan={2 + roleEmps.length * sessionConfigs.length}
                            className="py-6 text-center text-muted-foreground"
                          >
                            Belum ada data sesi kerja pada rentang tanggal ini.
                          </td>
                        </tr>
                      ) : (
                        weeklyDates.flatMap((d) => {
                          const otRow = (
                            <tr key={`${d}-ot`} className="border-b border-border/30">
                              <td
                                rowSpan={2}
                                className="py-2 px-3 font-medium tabular-nums sticky left-0 bg-card border-r border-b border-border/60 align-top"
                              >
                                {formatDate(d)}
                              </td>
                              <td className="py-1.5 px-2.5 font-medium text-muted-foreground border-r border-border/60 whitespace-nowrap">
                                Hasil Overtime
                              </td>
                              {roleEmps.map((emp) =>
                                sessionConfigs.map((sc) => {
                                  const anyEnteredThisSlot = roleEmps.some((peer) =>
                                    sessionLookup.has(`${d}__${peer.id}__${sc.code}`)
                                  );
                                  const rec = sessionLookup.get(`${d}__${emp.id}__${sc.code}`);
                                  const missingRed = !rec && anyEnteredThisSlot;
                                  return (
                                    <td
                                      key={`${d}-${emp.id}-${sc.code}-ot`}
                                      onClick={() => {
                                        setPerfEntryRole(perfRoleFilter);
                                        setPerfEntryDate(d);
                                      }}
                                      title="Klik untuk edit di form atas"
                                      className={`py-1.5 px-2 text-center tabular-nums cursor-pointer border-r border-border/40 ${
                                        missingRed
                                          ? "bg-rose-500/15 text-rose-600 font-semibold"
                                          : rec
                                          ? "text-foreground hover:bg-muted/40"
                                          : "text-muted-foreground hover:bg-muted/40"
                                      }`}
                                    >
                                      {rec ? `${rec.overtime_minutes > 0 ? `+${rec.overtime_minutes}` : rec.overtime_minutes} mnt` : "-"}
                                    </td>
                                  );
                                })
                              )}
                            </tr>
                          );

                          const salesRow = (
                            <tr key={`${d}-sales`} className="border-b border-border/60">
                              <td className="py-1.5 px-2.5 font-medium text-muted-foreground border-r border-border/60 whitespace-nowrap">
                                Hasil Penjualan
                              </td>
                              {roleEmps.map((emp) =>
                                sessionConfigs.map((sc) => {
                                  const anyEnteredThisSlot = roleEmps.some((peer) =>
                                    sessionLookup.has(`${d}__${peer.id}__${sc.code}`)
                                  );
                                  const rec = sessionLookup.get(`${d}__${emp.id}__${sc.code}`);
                                  const val = Number(rec?.sales_amount || rec?.units_sold || 0);
                                  const missingRed = !rec && anyEnteredThisSlot;
                                  return (
                                    <td
                                      key={`${d}-${emp.id}-${sc.code}-sales`}
                                      onClick={() => {
                                        setPerfEntryRole(perfRoleFilter);
                                        setPerfEntryDate(d);
                                      }}
                                      title="Klik untuk edit di form atas"
                                      className={`py-1.5 px-2 text-center tabular-nums cursor-pointer border-r border-border/40 ${
                                        missingRed
                                          ? "bg-rose-500/15 text-rose-600 font-semibold"
                                          : rec
                                          ? "text-foreground font-medium hover:bg-muted/40"
                                          : "text-muted-foreground hover:bg-muted/40"
                                      }`}
                                    >
                                      {rec ? (rec.sales_amount > 0 ? formatIDR(rec.sales_amount) : val) : "-"}
                                    </td>
                                  );
                                })
                              )}
                            </tr>
                          );

                          return [otRow, salesRow];
                        })
                      )}
                    </tbody>
                  </table>
                );
              })()}
            </CardContent>
          </Card>
        </div>
      )}

      {/* PERIODS & PAYMENT */}
      {tab === "periods" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Buat Periode Gaji Baru (Berdasarkan Tanggal Cut-off)</CardTitle>
              <p className="text-xs text-muted-foreground">
                Pilih tanggal dan karyawan yang akan digaji. Sistem otomatis menghitung total belum dibayar dari penggajian terakhir hingga tanggal tersebut.
              </p>
            </CardHeader>
            <CardContent>
              <form onSubmit={createPeriodFromSelection} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-muted-foreground mb-1">Tanggal Cut-off Gaji *</label>
                    <DateInputDDMMYY
                      required
                      value={cutoffDate}
                      onChange={(v) => refreshUnpaidPreview(v)}
                      className="w-full h-9"
                    />
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Label Periode (opsional)</label>
                    <input
                      placeholder="Contoh: Gaji Mingguan Desember"
                      value={periodForm.period_label}
                      onChange={(e) => setPeriodForm({ ...periodForm, period_label: e.target.value })}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3"
                    />
                  </div>
                  <div>
                    <label className="block text-muted-foreground mb-1">Akun Kas/Bank Pembayaran</label>
                    <select
                      value={payAccountId}
                      onChange={(e) => setPayAccountId(e.target.value)}
                      className="w-full h-9 rounded-lg border border-border bg-background px-2"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} ({formatIDR(a.current_balance)})</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 font-semibold text-muted-foreground px-1">
                    <span className="col-span-3">Role</span>
                    <span className="col-span-5">Nama Karyawan</span>
                    <span className="col-span-3 text-center">Belum Dibayar s/d Tanggal Ini</span>
                    <span className="col-span-1 text-center">Hapus</span>
                  </div>
                  {periodEmpRows.map((row, idx) => {
                    const roleEmps = activeEmployees.filter(
                      (e) => !row.role || (e.role_name ?? e.worker_type) === row.role
                    );
                    const preview = row.employee_id ? unpaidPreviewMap[row.employee_id] : null;
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <select
                          value={row.role}
                          onChange={(e) => {
                            const role = e.target.value;
                            setPeriodEmpRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, role, employee_id: "" } : r))
                            );
                          }}
                          className="col-span-3 h-9 rounded-lg border border-border bg-background px-2"
                        >
                          {Object.entries(ROLE_LABELS_PAYROLL).map(([k, lbl]) => (
                            <option key={k} value={k}>{lbl}</option>
                          ))}
                        </select>
                        <select
                          required
                          value={row.employee_id}
                          onChange={(e) => {
                            const empId = e.target.value;
                            setPeriodEmpRows((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, employee_id: empId } : r))
                            );
                          }}
                          className="col-span-5 h-9 rounded-lg border border-border bg-background px-2"
                        >
                          <option value="">Pilih Karyawan</option>
                          {roleEmps.map((emp) => (
                            <option key={emp.id} value={emp.id}>{emp.full_name} ({emp.employee_code})</option>
                          ))}
                        </select>
                        <div className="col-span-3 h-9 rounded-lg border border-border bg-muted/40 px-3 flex items-center justify-center font-mono font-semibold">
                          {row.employee_id ? formatIDR(preview?.unpaidAmount ?? 0) : "-"}
                        </div>
                        <div className="col-span-1 flex justify-center">
                          {periodEmpRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setPeriodEmpRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const lastRole = periodEmpRows[periodEmpRows.length - 1]?.role ?? "host_live";
                      setPeriodEmpRows((prev) => [...prev, { role: lastRole, employee_id: "" }]);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" /> Tambah Karyawan
                  </Button>
                  <Button type="submit" size="sm">Simpan Periode Gaji</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Daftar Periode Gaji ({periods.length})</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {periods.map((p) => {
                const pItems = runItems.filter((i) => i.period_id === p.id);
                const paidCount = pItems.filter((i) => i.payment_status === "PAID").length;
                const totalCount = pItems.length;
                const isOpen = expandedPeriodId === p.id;
                return (
                  <div key={p.id} className="rounded-xl border border-border bg-muted/20 overflow-hidden">
                    <div
                      onClick={() => setExpandedPeriodId(isOpen ? null : p.id)}
                      className="p-4 flex flex-wrap items-center justify-between gap-2 cursor-pointer hover:bg-muted/30"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        <span className="font-semibold">{p.period_label}</span>
                        <Badge variant="outline">{p.period_code}</Badge>
                        <Badge>{p.status}</Badge>
                        <Badge variant={paidCount === totalCount && totalCount > 0 ? "default" : "secondary"}>
                          {paidCount}/{totalCount} Sudah Dibayar
                        </Badge>
                      </div>
                      <span className="font-bold tabular-nums">{formatIDR(p.total_net)}</span>
                    </div>

                    {isOpen && (
                      <div className="p-4 pt-2 border-t border-border/60 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>Tanggal: {formatDate(p.end_date)} · Terbayar: {formatIDR(p.total_paid)}</span>
                          <div className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => exportPayrollPeriodCsv(p)}>
                              <Download className="h-3.5 w-3.5 mr-1" /> CSV
                            </Button>
                            {["APPROVED", "PARTIALLY_PAID", "PAID"].includes(p.status) && (
                              <Button size="sm" variant="ghost" onClick={() => runPeriodAction(p.id, "reverse")}>
                                Reverse
                              </Button>
                            )}
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {pItems.map((it) => (
                            <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 text-xs p-2.5 rounded-lg bg-background border border-border/60">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold">{it.employees?.full_name ?? "-"}</span>
                                <PaymentStatusBadge status={it.payment_status === "PAID" ? "PAID" : "UNPAID"} />
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold tabular-nums whitespace-nowrap">{formatIDR(it.net_pay)}</span>
                                {it.payment_status !== "PAID" && (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      setConfirmPayrollAction({
                                        periodId: p.id,
                                        action: "pay",
                                        runItemId: it.id,
                                        label: `Bayar gaji ${it.employees?.full_name ?? "karyawan"} sebesar ${formatIDR(it.net_pay)}?`,
                                      })
                                    }
                                  >
                                    Bayar Gaji
                                  </Button>
                                )}
                                <Button size="sm" variant="ghost" onClick={() => setSelectedPreview(it)}>
                                  Rincian
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {selectedPreview && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Payroll Snapshot Preview: {selectedPreview.employees?.full_name}</CardTitle>
                <Button size="sm" variant="ghost" onClick={() => setSelectedPreview(null)}>Tutup</Button>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex justify-between"><span>Gaji Pokok / Tetap</span><span className="tabular-nums">{formatIDR(selectedPreview.base_pay)}</span></div>
                <div className="flex justify-between"><span>Fee Sesi / Jam / Unit</span><span className="tabular-nums">{formatIDR(selectedPreview.session_pay)}</span></div>
                <div className="flex justify-between"><span>Overtime ({selectedPreview.overtime_snapshot?.billable_minutes ?? 0} mnt)</span><span className="tabular-nums">{formatIDR(selectedPreview.overtime_pay)}</span></div>
                <div className="flex justify-between"><span>Total Bonus</span><span className="tabular-nums">{formatIDR(selectedPreview.bonus_pay)}</span></div>
                {selectedPreview.bonus_snapshot?.map((b, idx) => (
                  <div key={idx} className="flex justify-between pl-4 text-muted-foreground">
                    <span>↳ {b.scheme_name} (Capaian: {b.metric_value})</span>
                    <span className="tabular-nums">{formatIDR(b.bonus_amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-semibold border-t border-border pt-2"><span>Gross Pay</span><span className="tabular-nums">{formatIDR(selectedPreview.gross_pay)}</span></div>
                <div className="flex justify-between text-rose-600"><span>Deduction</span><span className="tabular-nums">-{formatIDR(selectedPreview.deduction_amount)}</span></div>
                <div className="flex justify-between text-base font-bold border-t border-border pt-2"><span>Net Pay</span><span className="tabular-nums">{formatIDR(selectedPreview.net_pay)}</span></div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
      <ConfirmActionDialog
        open={confirmCreatePeriodOpen}
        onCancel={() => setConfirmCreatePeriodOpen(false)}
        onConfirm={executeCreatePeriodFromSelection}
        title="Buat Periode Penggajian?"
        description={`Buat periode gaji s/d ${formatDate(cutoffDate)} untuk ${Array.from(new Set(periodEmpRows.map((r) => r.employee_id).filter(Boolean))).length} karyawan?`}
        confirmLabel="Ya, Buat Periode"
      />

      <ConfirmActionDialog
        open={Boolean(confirmPayrollAction)}
        onCancel={() => setConfirmPayrollAction(null)}
        onConfirm={() => {
          if (!confirmPayrollAction) return;
          const act = confirmPayrollAction;
          setConfirmPayrollAction(null);
          runPeriodAction(act.periodId, act.action, act.runItemId);
        }}
        title="Konfirmasi Pembayaran Payroll?"
        description={confirmPayrollAction?.label ?? "Proses pembayaran gaji dan kurangi saldo akun terkait?"}
        confirmLabel="Ya, Proses Payroll"
      />
    </div>
  );
}

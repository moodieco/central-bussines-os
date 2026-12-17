"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Eye, Pencil, Plus, Search, UserCheck, UserX, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { DateInputDDMMYY } from "@/components/kit/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/core/format";

interface EmployeeRow {
  id: string;
  employee_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  worker_type: string;
  role_name?: string | null;
  is_active: boolean;
  join_date: string;
  notes: string | null;
  profile_id?: string | null;
}

interface RoleOpt {
  code: string;
  name: string;
  hierarchy_level?: number;
}

const DEFAULT_ROLE_OPTIONS: RoleOpt[] = [
  { code: "owner", name: "Owner", hierarchy_level: 1 },
  { code: "super_manager", name: "Super Manager", hierarchy_level: 2 },
  { code: "admin", name: "Admin", hierarchy_level: 3 },
  { code: "finance", name: "Finance", hierarchy_level: 4 },
  { code: "manager_warehouse", name: "Manager Warehouse", hierarchy_level: 5 },
  { code: "manager_production", name: "Manager Production", hierarchy_level: 6 },
  { code: "marketer", name: "Marketer", hierarchy_level: 7 },
  { code: "staff_warehouse", name: "Staff Warehouse", hierarchy_level: 8 },
  { code: "staff_production", name: "Staff Production", hierarchy_level: 9 },
  { code: "host_live", name: "Host Live", hierarchy_level: 10 },
];

type SortCol = "default" | "employee_code" | "full_name" | "role" | "join_date" | "status";

const EMPTY_FORM = {
  full_name: "",
  phone: "",
  email: "",
  worker_type: "host_live",
  join_date: new Date().toISOString().slice(0, 10),
  notes: "",
};

export default function ControlEmployeesPage() {
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleOpt[]>(DEFAULT_ROLE_OPTIONS);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ACTIVE" | "ALL" | "ARCHIVED">("ACTIVE");
  const [sortCol, setSortCol] = useState<SortCol>("default");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [detailEmp, setDetailEmp] = useState<EmployeeRow | null>(null);
  const [editEmp, setEditEmp] = useState<EmployeeRow | null>(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);

  async function load() {
    const [empRes, rolesRes] = await Promise.all([
      fetch("/api/control/employees"),
      fetch("/api/control/roles"),
    ]);
    const empJson = await empRes.json();
    if (!empRes.ok) setError(empJson.error ?? "Gagal memuat employee master");
    else setEmployees(empJson.employees ?? []);

    if (rolesRes.ok) {
      const rolesJson = await rolesRes.json();
      const loaded: RoleOpt[] = (rolesJson.roles ?? []).map(
        (r: { code: string; name: string; hierarchy_level?: number }, idx: number) => ({
          code: r.code,
          name: r.name,
          hierarchy_level: r.hierarchy_level ?? idx + 1,
        })
      );
      if (loaded.length > 0) setRoleOptions(loaded);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const roleLabelMap = useMemo(
    () => Object.fromEntries(roleOptions.map((r) => [r.code, r.name])),
    [roleOptions]
  );

  const roleOrderMap = useMemo(
    () => Object.fromEntries(roleOptions.map((r, i) => [r.code, r.hierarchy_level ?? i + 1])),
    [roleOptions]
  );

  function handleHeaderSort(col: Exclude<SortCol, "default">) {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
  }

  function SortBadge({ col }: { col: Exclude<SortCol, "default"> }) {
    if (sortCol !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />;
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = employees.filter((e) => {
      if (statusFilter === "ACTIVE" && !e.is_active) return false;
      if (statusFilter === "ARCHIVED" && e.is_active) return false;
      const roleCode = e.role_name ?? e.worker_type;
      if (roleFilter !== "ALL" && roleCode !== roleFilter) return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        (e.email ?? "").toLowerCase().includes(q)
      );
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const ra = roleOrderMap[a.role_name ?? a.worker_type] ?? 99;
      const rb = roleOrderMap[b.role_name ?? b.worker_type] ?? 99;
      if (sortCol === "default") {
        if (ra !== rb) return ra - rb;
        return a.full_name.localeCompare(b.full_name);
      }
      if (sortCol === "role") {
        if (ra !== rb) return (ra - rb) * dir;
        return a.full_name.localeCompare(b.full_name) * dir;
      }
      if (sortCol === "employee_code") return a.employee_code.localeCompare(b.employee_code) * dir;
      if (sortCol === "full_name") return a.full_name.localeCompare(b.full_name) * dir;
      if (sortCol === "join_date") return (a.join_date ?? "").localeCompare(b.join_date ?? "") * dir;
      if (sortCol === "status") return (Number(b.is_active) - Number(a.is_active)) * dir;
      return 0;
    });
  }, [employees, search, roleFilter, statusFilter, sortCol, sortDir, roleOrderMap]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/control/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        role_name: form.worker_type,
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal membuat karyawan");
      return;
    }
    setMsg(`Karyawan ${json.employee?.employee_code} (${json.employee?.full_name}) ditambahkan dan terhubung ke User Manager & Payroll.`);
    setForm(EMPTY_FORM);
    setShowAddModal(false);
    await load();
  }

  function openEdit(emp: EmployeeRow) {
    setDetailEmp(null);
    setEditEmp(emp);
    setEditForm({
      full_name: emp.full_name,
      phone: emp.phone ?? "",
      email: emp.email ?? "",
      worker_type: emp.role_name ?? emp.worker_type ?? "staff_warehouse",
      join_date: emp.join_date ?? new Date().toISOString().slice(0, 10),
      notes: emp.notes ?? "",
    });
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editEmp) return;
    setSaving(true);
    setError(null);
    const res = await fetch("/api/control/employees", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editEmp.id,
        ...editForm,
        role_name: editForm.worker_type,
      }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal memperbarui data karyawan");
      return;
    }
    setMsg(`Data karyawan ${editForm.full_name} berhasil diperbarui.`);
    setEditEmp(null);
    await load();
  }

  async function toggleStatus(emp: EmployeeRow) {
    const res = await fetch("/api/control/employees", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: emp.id, is_active: !emp.is_active }),
    });
    if (res.ok) {
      if (detailEmp?.id === emp.id) {
        setDetailEmp({ ...detailEmp, is_active: !emp.is_active });
      }
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employee Master Data"
        description="Sumber tunggal data pekerja/karyawan. Urutan role otomatis mengikuti tingkatan di Roles & Permissions."
        actions={
          <Button size="sm" onClick={() => setShowAddModal(true)}>
            <Plus className="h-4 w-4 mr-1.5" />
            Tambah Karyawan
          </Button>
        }
      />

      {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>}
      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, kode EMP, atau email..."
            className="w-full h-9 pl-9 pr-3 rounded-lg border border-border bg-card text-xs"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-3 text-xs"
        >
          <option value="ALL">Semua Role (Urut Tingkatan)</option>
          {roleOptions.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
          {(["ACTIVE", "ARCHIVED", "ALL"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                statusFilter === st ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {st === "ACTIVE" ? "Aktif" : st === "ARCHIVED" ? "Diarsipkan" : "Semua"}
            </button>
          ))}
        </div>
      </div>

      {/* Employee Table */}
      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-base">Daftar Karyawan ({filtered.length})</CardTitle>
          {sortCol !== "default" && (
            <button
              type="button"
              onClick={() => setSortCol("default")}
              className="text-xs text-primary hover:underline"
            >
              Reset ke Urutan Role
            </button>
          )}
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2.5 px-3 text-center">
                    <button type="button" onClick={() => handleHeaderSort("employee_code")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Kode <SortBadge col="employee_code" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button type="button" onClick={() => handleHeaderSort("full_name")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Nama Karyawan <SortBadge col="full_name" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button type="button" onClick={() => handleHeaderSort("role")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Role <SortBadge col="role" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">Akun Login</th>
                  <th className="py-2.5 px-3 text-center">
                    <button type="button" onClick={() => handleHeaderSort("join_date")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Tanggal Masuk <SortBadge col="join_date" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">
                    <button type="button" onClick={() => handleHeaderSort("status")} className="inline-flex items-center gap-1 hover:text-foreground">
                      Status <SortBadge col="status" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">
                      Tidak ada karyawan yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((e) => {
                    const roleKey = e.role_name ?? e.worker_type;
                    return (
                      <tr key={e.id} className="border-b border-border/50 hover:bg-muted/30">
                        <td className="py-2.5 px-3 text-center font-mono font-medium">{e.employee_code}</td>
                        <td className="py-2.5 px-3 text-center font-semibold">{e.full_name}</td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge variant="secondary">{roleLabelMap[roleKey] ?? roleKey}</Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {e.profile_id ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 font-medium">
                              <UserCheck className="h-3.5 w-3.5" /> Terhubung
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-muted-foreground">
                              <UserX className="h-3.5 w-3.5" /> Belum dibuat
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums">{formatDate(e.join_date)}</td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge variant={e.is_active ? "default" : "destructive"}>
                            {e.is_active ? "Aktif" : "Nonaktif"}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <Button size="sm" variant="outline" onClick={() => setDetailEmp(e)}>
                            <Eye className="h-3.5 w-3.5 mr-1" /> Detail
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="bg-card rounded-2xl border border-border shadow-xl w-full max-w-md p-5 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-semibold">Tambah Karyawan Baru</h3>
              <button type="button" onClick={() => setShowAddModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Nama Lengkap *</label>
              <input
                required
                placeholder="Nama Karyawan"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full h-9 rounded-lg border border-border bg-background px-3"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Role *</label>
                <select
                  value={form.worker_type}
                  onChange={(e) => setForm({ ...form, worker_type: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                >
                  {roleOptions.map((r) => (
                    <option key={r.code} value={r.code}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Tanggal Masuk</label>
                <DateInputDDMMYY
                  value={form.join_date}
                  onChange={(v) => setForm({ ...form, join_date: v })}
                  className="w-full"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Email</label>
                <input
                  type="email"
                  placeholder="Email (opsional)"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Kontak</label>
                <input
                  placeholder="No. Telepon"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Catatan</label>
              <textarea
                placeholder="Catatan karyawan"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[60px]"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">Kode Karyawan (`EMP-...`) digenerate otomatis oleh sistem.</p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>Batal</Button>
              <Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan"}</Button>
            </div>
          </form>
        </div>
      )}

      {/* Detail Modal */}
      {detailEmp && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-card rounded-2xl border border-border shadow-xl w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-semibold">{detailEmp.full_name}</h3>
                <p className="text-muted-foreground font-mono">{detailEmp.employee_code}</p>
              </div>
              <button type="button" onClick={() => setDetailEmp(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-muted-foreground block">Role</span>
                <strong>{roleLabelMap[detailEmp.role_name ?? detailEmp.worker_type] ?? detailEmp.worker_type}</strong>
              </div>
              <div>
                <span className="text-muted-foreground block">Status</span>
                <Badge variant={detailEmp.is_active ? "default" : "destructive"}>
                  {detailEmp.is_active ? "Aktif" : "Diarsipkan / Nonaktif"}
                </Badge>
              </div>
              <div>
                <span className="text-muted-foreground block">Email</span>
                <span>{detailEmp.email || "-"}</span>
              </div>
              <div>
                <span className="text-muted-foreground block">Tanggal Masuk</span>
                <span>{formatDate(detailEmp.join_date)}</span>
              </div>
            </div>
            {detailEmp.notes && (
              <div className="p-2.5 rounded-lg bg-muted/40">
                <span className="text-muted-foreground block mb-0.5">Catatan</span>
                <p>{detailEmp.notes}</p>
              </div>
            )}
            <div className="flex items-center justify-between pt-3 border-t border-border">
              <Button
                size="sm"
                variant={detailEmp.is_active ? "destructive" : "outline"}
                onClick={() => toggleStatus(detailEmp)}
              >
                {detailEmp.is_active ? "Nonaktifkan / Arsip" : "Aktifkan Kembali"}
              </Button>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setDetailEmp(null)}>Tutup</Button>
                <Button size="sm" onClick={() => openEdit(detailEmp)}>
                  <Pencil className="h-3.5 w-3.5 mr-1" /> Edit Data
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editEmp && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form onSubmit={handleUpdate} className="bg-card rounded-2xl border border-border shadow-xl w-full max-w-md p-5 space-y-3 text-sm">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-semibold">Edit Karyawan: {editEmp.employee_code}</h3>
              <button type="button" onClick={() => setEditEmp(null)}><X className="h-4 w-4" /></button>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Nama Lengkap *</label>
              <input
                required
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                className="w-full h-9 rounded-lg border border-border bg-background px-3"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Role *</label>
                <select
                  value={editForm.worker_type}
                  onChange={(e) => setEditForm({ ...editForm, worker_type: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                >
                  {roleOptions.map((r) => (
                    <option key={r.code} value={r.code}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Tanggal Masuk</label>
                <DateInputDDMMYY
                  value={editForm.join_date}
                  onChange={(v) => setEditForm({ ...editForm, join_date: v })}
                  className="w-full"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Email</label>
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                />
              </div>
              <div>
                <label className="block text-xs text-muted-foreground mb-1">Kontak</label>
                <input
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="w-full h-9 rounded-lg border border-border bg-background px-3"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-muted-foreground mb-1">Catatan</label>
              <textarea
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[60px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditEmp(null)}>Batal</Button>
              <Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan"}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

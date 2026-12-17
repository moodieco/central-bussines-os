"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Factory,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { getRolePermissions, ROLE_LABELS } from "@/lib/auth/rbac";
import { ALL_PERMISSION_GROUPS } from "@/lib/core/apps";
import { formatDateTime } from "@/lib/core/format";
import type { EnrichedUserProfile } from "@/app/(dashboard)/control/users/page";
import type { AppKey, Permission, UserRole } from "@/types/domain";

interface RolePermItem {
  app_key: AppKey;
  permission: string;
  can_approve: boolean;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  role_permissions?: RolePermItem[];
}

interface EmployeeOption {
  id: string;
  employee_code: string;
  full_name: string;
  email: string | null;
  worker_type: string;
  profile_id: string | null;
  is_active: boolean;
}

interface UserRoleRow {
  user_id: string;
  role_id: string;
}

interface UserAppRow {
  user_id: string;
  app_key: AppKey;
  has_access: boolean;
}

interface UserOverrideRow {
  user_id: string;
  app_key: AppKey;
  permission: string;
  effect: "ALLOW" | "DENY";
}

interface ControlUsersManagerProps {
  initialUsers: EnrichedUserProfile[];
  initialTotal: number;
  roles: RoleItem[];
  employees: EmployeeOption[];
  initialUserRoles: UserRoleRow[];
  initialUserApps: UserAppRow[];
  initialPermissionOverrides?: UserOverrideRow[];
  currentUserId: string;
  canManagePrivileged: boolean;
  migrationReady: boolean;
}

const APP_META: Record<AppKey, { label: string; Icon: typeof Boxes }> = {
  control: { label: "Central Control", Icon: Shield },
  finance: { label: "Finance", Icon: Banknote },
  payroll: { label: "Payroll", Icon: Banknote },
  production: { label: "Production", Icon: Factory },
  warehouse: { label: "Warehouse", Icon: Boxes },
};

const ALL_APP_KEYS: AppKey[] = ["control", "finance", "payroll", "production", "warehouse"];

const FALLBACK_ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "super_manager", label: "Super Manager" },
  { value: "admin", label: "Admin" },
  { value: "finance", label: "Finance" },
  { value: "manager_warehouse", label: "Manager Warehouse" },
  { value: "manager_production", label: "Manager Production" },
  { value: "marketer", label: "Marketer" },
  { value: "staff_warehouse", label: "Staff Warehouse" },
  { value: "staff_production", label: "Staff Production" },
  { value: "host_live", label: "Host Live" },
];

export function ControlUsersManager({
  initialUsers,
  initialTotal,
  roles,
  employees: initialEmployees,
  initialUserRoles,
  initialUserApps,
  initialPermissionOverrides = [],
  currentUserId,
  canManagePrivileged,
  migrationReady,
}: ControlUsersManagerProps) {
  const router = useRouter();
  const [users, setUsers] = useState<EnrichedUserProfile[]>(initialUsers);
  const [total, setTotal] = useState(initialTotal);
  const [employees, setEmployees] = useState<EmployeeOption[]>(initialEmployees);
  const [userRoles, setUserRoles] = useState<UserRoleRow[]>(initialUserRoles);
  const [userApps, setUserApps] = useState<UserAppRow[]>(initialUserApps);
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fetching, setFetching] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [detailUser, setDetailUser] = useState<EnrichedUserProfile | null>(null);
  const [editingUser, setEditingUser] = useState<EnrichedUserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Create form state (linked directly from Employee Master)
  const [selectedEmpId, setSelectedEmpId] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // Edit / Detail Password state
  const [editEmail, setEditEmail] = useState("");
  const [baseRole, setBaseRole] = useState<string>("staff_warehouse");
  const [selectedApps, setSelectedApps] = useState<AppKey[]>(["warehouse"]);
  const [userOverrides, setUserOverrides] = useState<UserOverrideRow[]>(initialPermissionOverrides);
  const [checkedPerms, setCheckedPerms] = useState<Set<string>>(new Set());
  const [newDirectPassword, setNewDirectPassword] = useState("");
  const [showPasswordBox, setShowPasswordBox] = useState(false);

  const roleOptions = useMemo(() => {
    if (roles.length > 0) {
      return roles.map((r) => ({ value: r.code, label: r.name }));
    }
    return FALLBACK_ROLE_OPTIONS;
  }, [roles]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  async function fetchUsers(targetPage: number, query: string) {
    setFetching(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(pageSize),
      });
      if (query) params.set("search", query);
      const res = await fetch(`/api/control/users?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users ?? []);
        setTotal(data.total ?? 0);
        if (data.userRoles) setUserRoles(data.userRoles);
        if (data.userAppAccess) setUserApps(data.userAppAccess);
        if (data.userPermissionOverrides) setUserOverrides(data.userPermissionOverrides);
        if (data.employees) setEmployees(data.employees);
      }
    } finally {
      setFetching(false);
    }
  }

  useEffect(() => {
    if (page === 1 && debouncedSearch === "" && users === initialUsers) return;
    fetchUsers(page, debouncedSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch]);

  const unlinkedEmployees = useMemo(
    () => employees.filter((e) => e.is_active && !e.profile_id),
    [employees]
  );

  function getDisplayApps(u: EnrichedUserProfile): AppKey[] {
    const appsForUser = userApps
      .filter((a) => a.user_id === u.id && a.has_access)
      .map((a) => a.app_key);
    if (appsForUser.length > 0) {
      return ALL_APP_KEYS.filter((k) => appsForUser.includes(k));
    }
    if (u.role === "owner" || u.role === "super_manager" || u.role === "super_admin") return ALL_APP_KEYS;
    if (u.role === "finance") return ["finance", "payroll"];
    if (u.role === "manager_production" || u.role === "staff_production") return ["production"];
    if (u.role === "admin") return ALL_APP_KEYS;
    return ["warehouse"];
  }

  function getRoleBasePermissions(roleCode: string): Set<string> {
    const dbRole = roles.find((r) => r.code === roleCode);
    if (dbRole && dbRole.role_permissions && dbRole.role_permissions.length > 0) {
      return new Set(dbRole.role_permissions.map((rp) => rp.permission));
    }
    return new Set(getRolePermissions(roleCode as UserRole));
  }

  function getUserEffectivePermissions(u: EnrichedUserProfile): string[] {
    const base = getRoleBasePermissions(u.role);
    const assignedRoleIds = new Set(userRoles.filter((r) => r.user_id === u.id).map((r) => r.role_id));
    for (const r of roles) {
      if (assignedRoleIds.has(r.id)) {
        for (const rp of r.role_permissions ?? []) {
          base.add(rp.permission);
        }
      }
    }
    for (const ov of userOverrides.filter((o) => o.user_id === u.id)) {
      if (ov.effect === "ALLOW") base.add(ov.permission);
      if (ov.effect === "DENY" && u.role !== "owner") base.delete(ov.permission);
    }
    return Array.from(base);
  }

  const detailPermissions = useMemo(() => {
    if (!detailUser) return [];
    return getUserEffectivePermissions(detailUser);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailUser, userRoles, roles, userOverrides]);

  function openDetail(u: EnrichedUserProfile) {
    setDetailUser(u);
    setShowPasswordBox(false);
    setNewDirectPassword("");
    setError(null);
    setMsg(null);
  }

  function openEditFromDetail(u: EnrichedUserProfile) {
    setDetailUser(null);
    setEditingUser(u);
    setEditEmail(u.email ?? "");
    const matchedRoleRow = roles.find((r) =>
      userRoles.some((ur) => ur.user_id === u.id && ur.role_id === r.id)
    );
    const empMatch = employees.find((e) => e.profile_id === u.id || e.employee_code === u.employee_code);
    const effectiveRole = matchedRoleRow?.code || u.role || empMatch?.worker_type || "staff_warehouse";
    setBaseRole(effectiveRole);
    setSelectedApps(getDisplayApps(u));
    setCheckedPerms(new Set(getUserEffectivePermissions(u)));
    setError(null);
  }

  function toggleApp(app: AppKey) {
    setSelectedApps((prev) => (prev.includes(app) ? prev.filter((a) => a !== app) : [...prev, app]));
  }

  function togglePermCheck(permKey: string, appKey?: AppKey) {
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      const willEnable = !next.has(permKey);
      if (willEnable) {
        next.add(permKey);
        if (appKey) {
          setSelectedApps((apps) => (apps.includes(appKey) ? apps : [...apps, appKey]));
        }
      } else {
        next.delete(permKey);
      }
      return next;
    });
  }

  function toggleGroupPerms(appKey: AppKey, perms: Array<{ key: Permission }>, enableAll: boolean) {
    setCheckedPerms((prev) => {
      const next = new Set(prev);
      for (const p of perms) {
        if (enableAll) next.add(p.key);
        else next.delete(p.key);
      }
      return next;
    });
    if (enableAll) {
      setSelectedApps((apps) => (apps.includes(appKey) ? apps : [...apps, appKey]));
    }
  }

  function handleRoleChangeInEdit(nextRole: string) {
    setBaseRole(nextRole);
    setCheckedPerms(getRoleBasePermissions(nextRole));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmpId) {
      setError("Pilih karyawan dari daftar Employee Master terlebih dahulu.");
      return;
    }
    setLoading(true);
    setError(null);
    setMsg(null);
    const res = await fetch("/api/control/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employee_id: selectedEmpId,
        email,
        password,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal membuat user");
      return;
    }
    setShowCreate(false);
    setSelectedEmpId("");
    setEmail("");
    setPassword("");
    setMsg("Akun user berhasil dibuat! Buka Detail -> Edit Permission untuk mengatur hak akses & aplikasi.");
    await fetchUsers(1, debouncedSearch);
    router.refresh();
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setLoading(true);
    setError(null);

    const roleBase = getRoleBasePermissions(baseRole);
    const overridesPayload: Array<{ app_key: AppKey; permission: string; effect: "ALLOW" | "DENY" }> = [];
    for (const grp of ALL_PERMISSION_GROUPS) {
      for (const p of grp.permissions) {
        const isChecked = checkedPerms.has(p.key);
        const inBase = roleBase.has(p.key);
        if (isChecked && !inBase) {
          overridesPayload.push({ app_key: grp.appKey, permission: p.key, effect: "ALLOW" });
        } else if (!isChecked && inBase) {
          overridesPayload.push({ app_key: grp.appKey, permission: p.key, effect: "DENY" });
        }
      }
    }

    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingUser.id,
        email: editEmail.trim() || undefined,
        role: baseRole,
        employee_code: editingUser.employee_code || null,
        app_keys: selectedApps,
        permission_overrides: overridesPayload,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal memperbarui user");
      return;
    }
    setEditingUser(null);
    setMsg("User & Employee Master berhasil diperbarui dan disinkronkan.");
    await fetchUsers(page, debouncedSearch);
    router.refresh();
  }

  async function handleToggleActive(u: EnrichedUserProfile) {
    const nextActive = !u.is_active;
    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: u.id, is_active: nextActive }),
    });
    if (res.ok) {
      setUsers((prev) => prev.map((x) => (x.id === u.id ? { ...x, is_active: nextActive } : x)));
      if (detailUser?.id === u.id) {
        setDetailUser({ ...detailUser, is_active: nextActive });
      }
    }
  }

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!detailUser) return;
    if (newDirectPassword.length < 6) {
      setError("Password baru minimal 6 karakter.");
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: detailUser.id,
        action: "set_password",
        password: newDirectPassword,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal mengubah password");
      return;
    }
    setNewDirectPassword("");
    setShowPasswordBox(false);
    setMsg(`Password akun ${detailUser.full_name} berhasil diperbarui.`);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">User Management</h1>
          <p className="text-sm text-muted-foreground">
            Terhubung langsung dengan Employee Master. Urutan daftar mengikuti tingkatan role.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManagePrivileged && (
            <Link
              href="/control/roles"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              <Shield className="h-3.5 w-3.5" /> Add / Kelola Role
            </Link>
          )}
          {canManagePrivileged && (
            <button
              type="button"
              onClick={() => {
                setShowCreate((v) => !v);
                setError(null);
                setMsg(null);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Plus className="h-4 w-4" />
              Tambah User
            </button>
          )}
        </div>
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi <code className="font-mono font-semibold">0011_user_corrections_reconciliation.sql</code> di Supabase SQL Editor untuk mengaktifkan seluruh role baru.
        </div>
      )}

      {msg && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {msg}
        </div>
      )}

      {/* Simplified Create User Form: Employee Master + Email + Password only */}
      {showCreate && (
        <form onSubmit={handleCreate} className="bg-card rounded-xl border border-border p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Buat Akun dari Employee Master</h2>
              <p className="text-xs text-muted-foreground">
                Karyawan wajib terdaftar di Employee Master. Atur akses aplikasi &amp; permission setelah dibuat lewat menu Detail → Edit Permission.
              </p>
            </div>
            <button type="button" onClick={() => setShowCreate(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">{error}</div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Pilih Karyawan *</label>
              <select
                required
                value={selectedEmpId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedEmpId(id);
                  const found = unlinkedEmployees.find((x) => x.id === id);
                  if (found?.email) setEmail(found.email);
                }}
                className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">-- Pilih Karyawan Belum Punya Akun --</option>
                {unlinkedEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employee_code} — {emp.full_name} ({ROLE_LABELS[emp.worker_type as UserRole] ?? emp.worker_type})
                  </option>
                ))}
              </select>
              {unlinkedEmployees.length === 0 && (
                <p className="text-[11px] text-amber-600 mt-1">
                  Semua karyawan sudah memiliki akun. Tambahkan dulu di Employee Master.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Email Login *</label>
              <input
                type="email"
                required
                placeholder="email@perusahaan.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Password Awal *</label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Min. 6 karakter"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-2 rounded-lg border border-border text-xs">
              Batal
            </button>
            <button
              type="submit"
              disabled={loading || unlinkedEmployees.length === 0}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {loading ? "Menyimpan..." : "Buat Akun"}
            </button>
          </div>
        </form>
      )}

      {/* Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, email, role, atau kode..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-input bg-card text-xs"
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {fetching ? "Memuat..." : `Total ${total} pengguna (urut tingkatan role)`}
        </span>
      </div>

      {/* Users Table */}
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th className="text-center font-medium px-4 py-3">Karyawan</th>
                <th className="text-center font-medium px-4 py-3">Role</th>
                <th className="text-center font-medium px-4 py-3">Terakhir Login</th>
                <th className="text-center font-medium px-4 py-3">Akses Aplikasi</th>
                <th className="text-center font-medium px-4 py-3">Status</th>
                <th className="text-center font-medium px-4 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const displayApps = getDisplayApps(u);

                return (
                  <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 text-center">
                      <p className="font-semibold text-foreground">
                        {u.full_name}
                        {isSelf && <span className="ml-1.5 text-[11px] text-primary">(Anda)</span>}
                      </p>
                      <p className="text-[11px] text-muted-foreground">{u.email ?? u.employee_code ?? "-"}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-muted text-foreground">
                        <ShieldCheck className="h-3 w-3" />
                        {ROLE_LABELS[u.role] ?? u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center text-muted-foreground tabular-nums whitespace-nowrap">
                      {u.last_sign_in_at ? formatDateTime(u.last_sign_in_at) : "Belum login"}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="inline-flex flex-wrap justify-center gap-1.5">
                        {displayApps.map((a) => {
                          const meta = APP_META[a];
                          const Icon = meta.Icon;
                          return (
                            <span
                              key={a}
                              title={meta.label}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-primary/10 text-primary"
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden xl:inline">{meta.label}</span>
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-600">
                          <UserCheck className="h-3.5 w-3.5" /> Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                          <UserX className="h-3.5 w-3.5" /> Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => openDetail(u)}
                        className="inline-flex items-center gap-1 font-medium px-2.5 py-1 rounded-lg border border-border hover:bg-muted transition-colors"
                      >
                        <Eye className="h-3.5 w-3.5" /> Detail
                      </button>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    Tidak ada pengguna yang cocok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border text-xs text-muted-foreground">
          <span className="tabular-nums">Halaman {page} dari {totalPages}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || fetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages || fetching}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Detail Modal */}
      {detailUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-card text-card-foreground rounded-2xl border border-border shadow-xl w-full max-w-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold text-foreground">{detailUser.full_name}</h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      detailUser.is_active ? "bg-emerald-500/10 text-emerald-600" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {detailUser.is_active ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {ROLE_LABELS[detailUser.role] ?? detailUser.role}
                  {detailUser.employee_code ? ` · ${detailUser.employee_code}` : ""}
                </p>
              </div>
              <button type="button" onClick={() => setDetailUser(null)} className="text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">{error}</div>
            )}
            {msg && (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700">{msg}</div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" /> Email Akun
                </p>
                <p className="font-medium text-foreground">{detailUser.email ?? "-"}</p>
              </div>
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> Terakhir Login / Online
                </p>
                <p className="font-medium text-foreground tabular-nums">
                  {detailUser.last_sign_in_at ? formatDateTime(detailUser.last_sign_in_at) : "Belum pernah login"}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="font-medium text-muted-foreground mb-1.5">Akses Aplikasi</p>
                <div className="flex flex-wrap gap-1.5">
                  {getDisplayApps(detailUser).map((a) => {
                    const meta = APP_META[a];
                    const Icon = meta.Icon;
                    return (
                      <span
                        key={a}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium bg-primary/10 text-primary"
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {meta.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="font-medium text-muted-foreground mb-1.5">Permissions ({detailPermissions.length})</p>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl border border-border bg-muted/10">
                  {detailPermissions.map((perm) => (
                    <span key={perm} className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-background border border-border">
                      {perm}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Direct Set Password Form (Owner & Super Manager) */}
            {canManagePrivileged && showPasswordBox && (
              <form onSubmit={handleUpdatePassword} className="p-3.5 rounded-xl border border-primary/30 bg-accent/30 space-y-2 text-xs">
                <p className="font-semibold text-foreground">Ubah Password Langsung</p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Password baru (min. 6 karakter)"
                    value={newDirectPassword}
                    onChange={(e) => setNewDirectPassword(e.target.value)}
                    className="flex-1 h-8 rounded-lg border border-border bg-background px-3"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="px-3 py-1 rounded-lg bg-primary text-primary-foreground font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    Simpan Password
                  </button>
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
              <div className="flex flex-wrap gap-2">
                {canManagePrivileged && detailUser.id !== currentUserId && (
                  <button
                    type="button"
                    onClick={() => handleToggleActive(detailUser)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                      detailUser.is_active
                        ? "border-rose-300 text-rose-600 hover:bg-rose-50"
                        : "border-emerald-300 text-emerald-600 hover:bg-emerald-50"
                    }`}
                  >
                    {detailUser.is_active ? "Nonaktifkan Akun" : "Aktifkan Akun"}
                  </button>
                )}
                {canManagePrivileged && (
                  <button
                    type="button"
                    onClick={() => setShowPasswordBox((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Ubah Password
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <button type="button" onClick={() => setDetailUser(null)} className="px-4 py-2 rounded-lg border border-border text-xs font-medium">
                  Tutup
                </button>
                {canManagePrivileged && (
                  <button
                    type="button"
                    onClick={() => openEditFromDetail(detailUser)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Permission
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-card text-card-foreground rounded-2xl border border-border shadow-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-foreground">Edit Permission: {editingUser.full_name}</h3>
                <p className="text-xs text-muted-foreground">Perubahan Email dan Role otomatis disinkronkan ke Employee Master.</p>
              </div>
              <button type="button" onClick={() => setEditingUser(null)} className="text-muted-foreground hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>
            {error && <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Email (Sync ke Employee Master)</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="email@perusahaan.com"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">Role (Sync ke Employee Master)</label>
                <select
                  value={baseRole}
                  onChange={(e) => handleRoleChangeInEdit(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  {roleOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">Akses Aplikasi</p>
              <div className="flex flex-wrap gap-2">
                {ALL_APP_KEYS.map((app) => {
                  const active = selectedApps.includes(app);
                  const meta = APP_META[app];
                  const Icon = meta.Icon;
                  return (
                    <button
                      key={app}
                      type="button"
                      onClick={() => toggleApp(app)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        active ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-border"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Individual Permissions directly visible with Checklists */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-foreground">
                  Permission Individual ({checkedPerms.size} aktif)
                </p>
                <button
                  type="button"
                  onClick={() => setCheckedPerms(getRoleBasePermissions(baseRole))}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Reset ke Default Role
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto border border-border rounded-xl p-3 space-y-4 text-xs">
                {(() => {
                  const roleBase = getRoleBasePermissions(baseRole);
                  return ALL_PERMISSION_GROUPS.map((grp) => {
                    const groupAllChecked = grp.permissions.every((p) => checkedPerms.has(p.key));
                    return (
                      <div key={grp.appKey} className="space-y-1.5">
                        <div className="flex items-center justify-between border-b border-border/60 pb-1">
                          <p className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
                            {grp.appLabel}
                            {!selectedApps.includes(grp.appKey) &&
                              grp.permissions.some((p) => checkedPerms.has(p.key)) && (
                                <span className="ml-2 normal-case text-amber-600 font-normal">
                                  (akses app akan diaktifkan)
                                </span>
                              )}
                          </p>
                          <button
                            type="button"
                            onClick={() => toggleGroupPerms(grp.appKey, grp.permissions, !groupAllChecked)}
                            className="text-[11px] font-medium text-primary hover:underline"
                          >
                            {groupAllChecked ? "Kosongkan" : "Pilih Semua"}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {grp.permissions.map((perm) => {
                            const checked = checkedPerms.has(perm.key as Permission);
                            const inBase = roleBase.has(perm.key);
                            const overrideState =
                              checked && !inBase
                                ? "custom-allow"
                                : !checked && inBase
                                ? "custom-deny"
                                : "default";
                            return (
                              <button
                                key={perm.key}
                                type="button"
                                role="checkbox"
                                aria-checked={checked}
                                onClick={() => togglePermCheck(perm.key, grp.appKey)}
                                className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left cursor-pointer transition-colors ${
                                  overrideState === "custom-allow"
                                    ? "bg-emerald-500/10 border-emerald-500/40 text-foreground"
                                    : overrideState === "custom-deny"
                                    ? "bg-amber-500/10 border-amber-500/40 text-amber-800 dark:text-amber-300"
                                    : checked
                                    ? "bg-primary/10 border-primary/30 text-foreground"
                                    : "bg-background border-border/60 text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                <span className="min-w-0 flex-1 truncate">
                                  {perm.label}
                                  {overrideState === "custom-allow" && (
                                    <span className="ml-1 text-[10px] font-semibold text-emerald-600">+Individu</span>
                                  )}
                                  {overrideState === "custom-deny" && (
                                    <span className="ml-1 text-[10px] font-semibold text-amber-600">-Diblokir</span>
                                  )}
                                </span>
                                <span
                                  className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                                    checked
                                      ? "bg-primary border-primary text-primary-foreground"
                                      : "border-input bg-card text-transparent"
                                  }`}
                                >
                                  <Check className="h-3 w-3" />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingUser(null)} className="px-4 py-2 rounded-lg border border-border text-sm font-medium">
                Batal
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {loading ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

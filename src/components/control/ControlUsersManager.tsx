"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { formatDateTime } from "@/lib/core/format";
import type { EnrichedUserProfile } from "@/app/(dashboard)/control/users/page";
import type { AppKey, UserRole } from "@/types/domain";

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

interface OrgItem {
  id: string;
  code: string;
  name: string;
}

interface BranchItem {
  id: string;
  code: string;
  name: string;
}

interface DeptItem {
  id: string;
  code: string;
  name: string;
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

interface ControlUsersManagerProps {
  initialUsers: EnrichedUserProfile[];
  initialTotal: number;
  roles: RoleItem[];
  organizations: OrgItem[];
  branches: BranchItem[];
  departments: DeptItem[];
  initialUserRoles: UserRoleRow[];
  initialUserApps: UserAppRow[];
  currentUserId: string;
  isOwner: boolean;
  migrationReady: boolean;
}

const APP_LABELS: Record<AppKey, string> = {
  warehouse: "Warehouse",
  finance: "Finance",
  production: "Production",
  control: "Central Control",
};

const ALL_APP_KEYS: AppKey[] = ["warehouse", "finance", "production", "control"];

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "super_admin", label: "Super Admin" },
  { value: "admin", label: "Admin" },
  { value: "admin_production", label: "Admin Production" },
  { value: "staff_production", label: "Staff Production" },
  { value: "manager", label: "Manager" },
  { value: "supervisor", label: "Supervisor" },
  { value: "staff", label: "Staff" },
  { value: "warehouse", label: "Warehouse" },
  { value: "finishing", label: "Finishing" },
  { value: "marketer", label: "Marketer" },
  { value: "host_live", label: "Host Live (Employee)" },
];

export function ControlUsersManager({
  initialUsers,
  initialTotal,
  roles,
  organizations,
  branches,
  departments,
  initialUserRoles,
  initialUserApps,
  currentUserId,
  isOwner,
  migrationReady,
}: ControlUsersManagerProps) {
  const router = useRouter();
  const [users, setUsers] = useState<EnrichedUserProfile[]>(initialUsers);
  const [total, setTotal] = useState(initialTotal);
  const [userRoles, setUserRoles] = useState<UserRoleRow[]>(initialUserRoles);
  const [userApps, setUserApps] = useState<UserAppRow[]>(initialUserApps);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fetching, setFetching] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [detailUser, setDetailUser] = useState<EnrichedUserProfile | null>(null);
  const [editingUser, setEditingUser] = useState<EnrichedUserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetLinkInfo, setResetLinkInfo] = useState<{
    email: string;
    link: string | null;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Create / Edit form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [baseRole, setBaseRole] = useState<UserRole>("staff");
  const [positionTitle, setPositionTitle] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [phone, setPhone] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? "");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [selectedApps, setSelectedApps] = useState<AppKey[]>(["warehouse"]);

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

  function getDisplayApps(u: EnrichedUserProfile): AppKey[] {
    const explicitRows = userApps.filter((a) => a.user_id === u.id);
    const appsForUser = explicitRows
      .filter((a) => a.has_access)
      .map((a) => a.app_key)
      .filter((k): k is AppKey => ALL_APP_KEYS.includes(k));
    if (explicitRows.length > 0) return appsForUser;
    if (u.role === "owner" || u.role === "super_admin") return ALL_APP_KEYS;
    if (u.role === "host_live") return [];
    if (u.role === "admin") return ["warehouse", "production", "control"];
    if (u.role === "admin_production" || u.role === "staff_production") return ["production"];
    return ["warehouse"];
  }

  function getUserAssignedRoles(userId: string): RoleItem[] {
    const ids = new Set(userRoles.filter((r) => r.user_id === userId).map((r) => r.role_id));
    return roles.filter((r) => ids.has(r.id));
  }

  const detailPermissions = useMemo(() => {
    if (!detailUser) return [];
    const assigned = getUserAssignedRoles(detailUser.id);
    const permMap = new Map<string, RolePermItem>();
    for (const r of assigned) {
      for (const rp of r.role_permissions ?? []) {
        const existing = permMap.get(rp.permission);
        if (!existing || rp.can_approve) {
          permMap.set(rp.permission, rp);
        }
      }
    }
    return Array.from(permMap.values());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailUser, userRoles, roles]);

  function openDetail(u: EnrichedUserProfile) {
    setDetailUser(u);
    setResetLinkInfo(null);
    setCopiedLink(false);
    setError(null);
  }

  function openEditFromDetail(u: EnrichedUserProfile) {
    setDetailUser(null);
    setEditingUser(u);
    setFullName(u.full_name);
    setBaseRole(u.role);
    setPositionTitle(u.position_title ?? "");
    setEmployeeCode(u.employee_code ?? "");
    setPhone(u.phone ?? "");
    setBranchId(u.branch_id ?? "");
    setDepartmentId(u.department_id ?? "");
    setSelectedRoleIds(
      userRoles.filter((r) => r.user_id === u.id).map((r) => r.role_id)
    );
    setSelectedApps(getDisplayApps(u));
    setError(null);
  }

  function toggleRole(id: string) {
    setSelectedRoleIds((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  }

  function toggleApp(app: AppKey) {
    setSelectedApps((prev) =>
      prev.includes(app) ? prev.filter((a) => a !== app) : [...prev, app]
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await fetch("/api/control/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        full_name: fullName,
        role: baseRole,
        position_title: positionTitle || null,
        employee_code: employeeCode || null,
        phone: phone || null,
        branch_id: branchId || null,
        department_id: departmentId || null,
        role_ids: selectedRoleIds,
        app_keys: selectedApps,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal membuat user");
      return;
    }
    setShowCreate(false);
    setEmail("");
    setPassword("");
    setFullName("");
    setPhone("");
    await fetchUsers(1, debouncedSearch);
    router.refresh();
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setLoading(true);
    setError(null);
    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingUser.id,
        full_name: fullName,
        role: baseRole,
        position_title: positionTitle || null,
        employee_code: employeeCode || null,
        phone: phone || null,
        branch_id: branchId || null,
        department_id: departmentId || null,
        role_ids: selectedRoleIds,
        app_keys: selectedApps,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal memperbarui user");
      return;
    }
    setEditingUser(null);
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
      setUsers((prev) =>
        prev.map((x) => (x.id === u.id ? { ...x, is_active: nextActive } : x))
      );
      if (detailUser?.id === u.id) {
        setDetailUser({ ...detailUser, is_active: nextActive });
      }
    }
  }

  async function handleResetPassword(u: EnrichedUserProfile) {
    setLoading(true);
    setError(null);
    setResetLinkInfo(null);
    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: u.id, action: "reset_password" }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Gagal membuat link reset password");
      return;
    }
    setResetLinkInfo({
      email: data.email ?? u.email ?? "",
      link: data.recovery_link ?? null,
    });
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            User Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Satu akun untuk seluruh aplikasi Central Business OS (Warehouse,
            Finance, Sales, Central Control)
          </p>
        </div>
        {isOwner && (
          <button
            onClick={() => {
              setShowCreate((v) => !v);
              setError(null);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Tambah User Platform
          </button>
        )}
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0009_core_platform.sql
          </code>{" "}
          dan{" "}
          <code className="font-mono font-semibold">
            0018_roles_hierarchy_and_user_details.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan seluruh fitur multi-role dan detail user.
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-card rounded-xl border border-border p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              Buat Akun Baru
            </h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Nama Lengkap *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Email Login *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Password Awal *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Nomor Telepon
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Primary Role
              </label>
              <select
                value={baseRole}
                onChange={(e) => setBaseRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Kode Karyawan
              </label>
              <input
                type="text"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="e.g. EMP-005"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">
                Akses Aplikasi
              </p>
              <div className="flex flex-wrap gap-2">
                {ALL_APP_KEYS.map((app) => (
                  <button
                    key={app}
                    type="button"
                    onClick={() => toggleApp(app)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      selectedApps.includes(app)
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-background text-muted-foreground border-border"
                    }`}
                  >
                    {APP_LABELS[app]}
                  </button>
                ))}
              </div>
            </div>
            {roles.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">
                  Platform Roles (Multi-role)
                </p>
                <div className="flex flex-wrap gap-2">
                  {roles.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => toggleRole(r.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                        selectedRoleIds.includes(r.id)
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-background text-muted-foreground border-border"
                      }`}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? "Menyimpan..." : "Simpan User"}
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
            placeholder="Cari nama, nomor telepon, atau kode..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-input bg-card text-xs"
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {fetching ? "Memuat..." : `Total ${total} pengguna`}
        </span>
      </div>

      {/* Users Table */}
      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border">
              <tr>
                <th className="text-left font-medium px-5 py-3">Karyawan</th>
                <th className="text-left font-medium px-5 py-3">Primary Role</th>
                <th className="text-left font-medium px-5 py-3">Nomor Telepon</th>
                <th className="text-left font-medium px-5 py-3">Akses Aplikasi</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const displayApps = getDisplayApps(u);

                return (
                  <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-foreground">
                        {u.full_name}
                        {isSelf && (
                          <span className="ml-2 text-[11px] text-indigo-600">
                            (Anda)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {u.email ?? u.employee_code ?? "-"}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-foreground">
                        <ShieldCheck className="h-3 w-3" />
                        {ROLE_LABELS[u.role] ?? u.role}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-muted-foreground tabular-nums">
                      {u.phone || "-"}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {displayApps.map((a) => (
                          <span
                            key={a}
                            className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                          >
                            {APP_LABELS[a]}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                          <UserCheck className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                          <UserX className="h-3.5 w-3.5" />
                          Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      <button
                        onClick={() => openDetail(u)}
                        className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-lg border border-border hover:bg-muted transition-colors"
                      >
                        <Eye className="h-3 w-3" />
                        Detail
                      </button>
                      {isOwner && !isSelf && (
                        <button
                          onClick={() => handleToggleActive(u)}
                          className="text-xs font-medium px-2.5 py-1 rounded-lg border border-border hover:bg-muted transition-colors"
                        >
                          {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-muted-foreground">
                    Tidak ada pengguna yang cocok.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border text-xs text-muted-foreground">
          <span className="tabular-nums">
            Halaman {page} dari {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || fetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages || fetching}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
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
                  <h3 className="text-lg font-semibold text-foreground">
                    {detailUser.full_name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      detailUser.is_active
                        ? "bg-emerald-500/10 text-emerald-600"
                        : "bg-muted text-muted-foreground"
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
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Core Identity Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" /> Email Akun
                </p>
                <p className="font-medium text-foreground">{detailUser.email ?? "-"}</p>
              </div>
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" /> Nomor Telepon
                </p>
                <p className="font-medium text-foreground tabular-nums">
                  {detailUser.phone ?? "-"}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" /> Organisasi &amp; Cabang
                </p>
                <p className="font-medium text-foreground">
                  {organizations.find((o) => o.id === detailUser.organization_id)?.name ?? "Central Business OS"}
                  {" · "}
                  {branches.find((b) => b.id === detailUser.branch_id)?.name ?? "-"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Dept: {departments.find((d) => d.id === detailUser.department_id)?.name ?? "-"}
                  {detailUser.position_title ? ` · ${detailUser.position_title}` : ""}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-border bg-muted/20 space-y-1">
                <p className="text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" /> Dibuat &amp; Login Terakhir
                </p>
                <p className="font-medium text-foreground tabular-nums">
                  Dibuat: {formatDateTime(detailUser.created_at)}
                </p>
                <p className="text-[11px] text-muted-foreground flex items-center gap-1 tabular-nums">
                  <Clock className="h-3 w-3" />
                  Login terakhir:{" "}
                  {detailUser.last_sign_in_at
                    ? formatDateTime(detailUser.last_sign_in_at)
                    : "Belum tersedia"}
                </p>
              </div>
            </div>

            {/* Apps & Roles */}
            <div className="space-y-3">
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1.5">
                  Aplikasi yang Dapat Diakses
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {getDisplayApps(detailUser).map((a) => (
                    <span
                      key={a}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
                    >
                      {APP_LABELS[a]}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1.5">
                  Role Terdaftar
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {getUserAssignedRoles(detailUser.id).length > 0 ? (
                    getUserAssignedRoles(detailUser.id).map((r) => (
                      <span
                        key={r.id}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-muted text-foreground"
                      >
                        {r.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      {ROLE_LABELS[detailUser.role] ?? detailUser.role} (Primary)
                    </span>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1.5">
                  Permissions ({detailPermissions.length})
                </p>
                {detailPermissions.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Mengikuti hak akses default role ({ROLE_LABELS[detailUser.role] ?? detailUser.role}).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl border border-border bg-muted/10">
                    {detailPermissions.map((p) => (
                      <span
                        key={p.permission}
                        className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-background border border-border text-foreground"
                      >
                        {p.permission}
                        {p.can_approve ? " (Approve)" : ""}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Reset Password Result */}
            {resetLinkInfo && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2 text-xs">
                <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Link Reset Password (Supabase Auth) berhasil dibuat untuk {resetLinkInfo.email}
                </p>
                {resetLinkInfo.link && (
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={resetLinkInfo.link}
                      className="flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(resetLinkInfo.link!);
                        setCopiedLink(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedLink ? "Tersalin" : "Salin"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
              <div className="flex flex-wrap gap-2">
                {isOwner && detailUser.id !== currentUserId && (
                  <button
                    type="button"
                    onClick={() => handleToggleActive(detailUser)}
                    className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted"
                  >
                    {detailUser.is_active ? "Nonaktifkan Akun" : "Aktifkan Akun"}
                  </button>
                )}
                {isOwner && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleResetPassword(detailUser)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset Password (Supabase Auth)
                  </button>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setDetailUser(null)}
                  className="px-4 py-2 rounded-lg border border-border text-xs font-medium"
                >
                  Tutup
                </button>
                {isOwner && detailUser.id !== currentUserId && (
                  <button
                    type="button"
                    onClick={() => openEditFromDetail(detailUser)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit User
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
              <h3 className="text-lg font-semibold text-foreground">
                Edit User: {editingUser.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Primary Role
                </label>
                <select
                  value={baseRole}
                  onChange={(e) => setBaseRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  No. Telepon
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Kode Karyawan
                </label>
                <input
                  type="text"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              {branches.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Cabang
                  </label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih Cabang --</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {departments.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Departemen
                  </label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih Departemen --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <p className="text-xs font-medium text-muted-foreground mb-2">
                Akses Aplikasi
              </p>
              <div className="flex flex-wrap gap-2">
                {ALL_APP_KEYS.map((app) => {
                  const active = selectedApps.includes(app);
                  return (
                    <button
                      key={app}
                      type="button"
                      onClick={() => toggleApp(app)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        active
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-background text-muted-foreground border-border"
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      {APP_LABELS[app]}
                    </button>
                  );
                })}
              </div>
            </div>

            {roles.length > 0 && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-2">
                  Platform Roles
                </p>
                <div className="flex flex-wrap gap-2">
                  {roles.map((r) => {
                    const active = selectedRoleIds.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => toggleRole(r.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                          active
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-background text-muted-foreground border-border"
                        }`}
                      >
                        {active && <Check className="h-3 w-3" />}
                        {r.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-lg border border-border text-sm font-medium"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={loading}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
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

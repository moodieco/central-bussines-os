"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, Plus, ShieldCheck, UserCheck, UserX, X } from "lucide-react";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import type { AppKey, UserProfile, UserRole } from "@/types/domain";

interface RoleItem {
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
  initialUsers: UserProfile[];
  roles: RoleItem[];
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
  control: "Central Control",
};

export function ControlUsersManager({
  initialUsers,
  roles,
  branches,
  departments,
  initialUserRoles,
  initialUserApps,
  currentUserId,
  isOwner,
  migrationReady,
}: ControlUsersManagerProps) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create form
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [baseRole, setBaseRole] = useState<UserRole>("warehouse");
  const [positionTitle, setPositionTitle] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [phone, setPhone] = useState("");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? "");
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [selectedApps, setSelectedApps] = useState<AppKey[]>(["warehouse"]);

  function openEdit(u: UserProfile) {
    setEditingUser(u);
    setFullName(u.full_name);
    setBaseRole(u.role);
    setPositionTitle(u.position_title ?? "");
    setEmployeeCode(u.employee_code ?? "");
    setPhone(u.phone ?? "");
    setBranchId(u.branch_id ?? "");
    setDepartmentId(u.department_id ?? "");
    setSelectedRoleIds(
      initialUserRoles.filter((r) => r.user_id === u.id).map((r) => r.role_id)
    );
    const explicitApps = initialUserApps
      .filter((a) => a.user_id === u.id && a.has_access)
      .map((a) => a.app_key);
    setSelectedApps(
      explicitApps.length > 0
        ? explicitApps
        : u.role === "owner"
        ? ["warehouse", "finance", "control"]
        : ["warehouse"]
    );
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
    router.refresh();
  }

  async function handleToggleActive(u: UserProfile) {
    const res = await fetch("/api/control/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: u.id, is_active: !u.is_active }),
    });
    if (res.ok) {
      setUsers((prev) =>
        prev.map((x) => (x.id === u.id ? { ...x, is_active: !x.is_active } : x))
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            User Management
          </h1>
          <p className="text-sm text-slate-500">
            Satu akun untuk seluruh aplikasi Central Business OS (Warehouse,
            Finance, Central Control)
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
          di Supabase SQL Editor untuk mengaktifkan multi-role, departemen, dan
          pengaturan akses aplikasi per user.
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Buat Akun Baru
            </h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-slate-400 hover:text-slate-700"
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
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Nama Lengkap *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Email Login *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Password *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Primary Role (Legacy / Warehouse)
              </label>
              <select
                value={baseRole}
                onChange={(e) => setBaseRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="warehouse">Warehouse</option>
                <option value="finishing">Finishing</option>
                <option value="marketer">Marketer</option>
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Jabatan / Posisi
              </label>
              <input
                type="text"
                value={positionTitle}
                onChange={(e) => setPositionTitle(e.target.value)}
                placeholder="e.g. Finance Staff"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Kode Karyawan
              </label>
              <input
                type="text"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                placeholder="e.g. EMP-005"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <p className="text-xs font-medium text-slate-600 mb-2">
                Akses Aplikasi
              </p>
              <div className="flex flex-wrap gap-2">
                {(["warehouse", "finance", "control"] as AppKey[]).map((app) => (
                  <button
                    key={app}
                    type="button"
                    onClick={() => toggleApp(app)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      selectedApps.includes(app)
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-600 border-slate-200"
                    }`}
                  >
                    {APP_LABELS[app]}
                  </button>
                ))}
              </div>
            </div>
            {roles.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-600 mb-2">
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
                          : "bg-white text-slate-600 border-slate-200"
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

      {/* Users Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Karyawan</th>
                <th className="text-left font-medium px-5 py-3">Primary Role</th>
                <th className="text-left font-medium px-5 py-3">Jabatan</th>
                <th className="text-left font-medium px-5 py-3">Akses Aplikasi</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-right font-medium px-5 py-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === currentUserId;
                const appsForUser = initialUserApps
                  .filter((a) => a.user_id === u.id && a.has_access)
                  .map((a) => a.app_key);
                const displayApps =
                  appsForUser.length > 0
                    ? appsForUser
                    : u.role === "owner"
                    ? (["warehouse", "finance", "control"] as AppKey[])
                    : (["warehouse"] as AppKey[]);

                return (
                  <tr key={u.id}>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">
                        {u.full_name}
                        {isSelf && (
                          <span className="ml-2 text-[11px] text-indigo-600">
                            (Anda)
                          </span>
                        )}
                      </p>
                      {u.employee_code && (
                        <p className="text-xs text-slate-400 font-mono">
                          {u.employee_code}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                        <ShieldCheck className="h-3 w-3" />
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {u.position_title ?? "-"}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {displayApps.map((a) => (
                          <span
                            key={a}
                            className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-50 text-indigo-700"
                          >
                            {APP_LABELS[a]}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      {u.is_active ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <UserCheck className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400">
                          <UserX className="h-3.5 w-3.5" />
                          Nonaktif
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right space-x-2">
                      {isOwner && !isSelf && (
                        <>
                          <button
                            onClick={() => openEdit(u)}
                            className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            onClick={() => handleToggleActive(u)}
                            className="text-xs font-medium px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50"
                          >
                            {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Modal */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-slate-900">
                Edit User: {editingUser.full_name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-slate-700"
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
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Primary Role
                </label>
                <select
                  value={baseRole}
                  onChange={(e) => setBaseRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="warehouse">Warehouse</option>
                  <option value="finishing">Finishing</option>
                  <option value="marketer">Marketer</option>
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Jabatan
                </label>
                <input
                  type="text"
                  value={positionTitle}
                  onChange={(e) => setPositionTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  No. Telepon
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              {branches.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Cabang
                  </label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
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
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Departemen
                  </label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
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
              <p className="text-xs font-medium text-slate-600 mb-2">
                Akses Aplikasi
              </p>
              <div className="flex flex-wrap gap-2">
                {(["warehouse", "finance", "control"] as AppKey[]).map((app) => {
                  const active = selectedApps.includes(app);
                  return (
                    <button
                      key={app}
                      type="button"
                      onClick={() => toggleApp(app)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${
                        active
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-600 border-slate-200"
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
                <p className="text-xs font-medium text-slate-600 mb-2">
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
                            : "bg-white text-slate-600 border-slate-200"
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
                className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium"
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

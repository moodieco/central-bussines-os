"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, KeyRound, Plus, Shield, X } from "lucide-react";
import { ALL_PERMISSION_GROUPS } from "@/lib/core/apps";
import type { AppKey } from "@/types/domain";

interface RolePermissionRow {
  id: string;
  app_key: AppKey;
  permission: string;
  can_approve: boolean;
}

interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
  role_permissions: RolePermissionRow[];
}

export function ControlRolesManager({
  initialRoles,
  migrationReady,
}: {
  initialRoles: RoleRow[];
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [roles] = useState(initialRoles);
  const [selectedRole, setSelectedRole] = useState<RoleRow | null>(
    initialRoles[0] ?? null
  );
  const [showCreate, setShowCreate] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [permState, setPermState] = useState<
    Record<string, { enabled: boolean; canApprove: boolean; appKey: AppKey }>
  >(() => buildPermMap(initialRoles[0] ?? null));

  function buildPermMap(role: RoleRow | null) {
    const map: Record<
      string,
      { enabled: boolean; canApprove: boolean; appKey: AppKey }
    > = {};
    for (const g of ALL_PERMISSION_GROUPS) {
      for (const p of g.permissions) {
        const match = role?.role_permissions.find(
          (rp) => rp.permission === p.key
        );
        map[p.key] = {
          enabled: Boolean(match),
          canApprove: Boolean(match?.can_approve),
          appKey: g.appKey,
        };
      }
    }
    return map;
  }

  function selectRole(role: RoleRow) {
    setSelectedRole(role);
    setPermState(buildPermMap(role));
    setMessage(null);
  }

  function togglePerm(key: string) {
    setPermState((prev) => ({
      ...prev,
      [key]: { ...prev[key], enabled: !prev[key].enabled },
    }));
  }

  function toggleApprove(key: string) {
    setPermState((prev) => ({
      ...prev,
      [key]: { ...prev[key], canApprove: !prev[key].canApprove },
    }));
  }

  async function handleSavePermissions() {
    if (!selectedRole) return;
    setSaving(true);
    setMessage(null);
    const permissions = Object.entries(permState)
      .filter(([, v]) => v.enabled)
      .map(([permission, v]) => ({
        app_key: v.appKey,
        permission,
        can_approve: v.canApprove,
      }));

    const res = await fetch("/api/control/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: selectedRole.id,
        code: selectedRole.code,
        name: selectedRole.name,
        description: selectedRole.description,
        is_active: selectedRole.is_active,
        permissions,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setMessage("Hak akses role berhasil disimpan.");
      router.refresh();
    } else {
      const data = await res.json();
      setMessage(data.error ?? "Gagal menyimpan role.");
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/control/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: newCode.toLowerCase().replace(/[^a-z0-9_]/g, "_"),
        name: newName,
        description: newDesc || null,
        permissions: [],
      }),
    });
    setSaving(false);
    if (res.ok) {
      setShowCreate(false);
      setNewCode("");
      setNewName("");
      setNewDesc("");
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Roles & Permissions
          </h1>
          <p className="text-sm text-slate-500">
            Atur hak akses granular dan wewenang approval lintas Warehouse,
            Finance, dan Central Control
          </p>
        </div>
        {migrationReady && (
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Buat Role Baru
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateRole}
          className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Kode Role (snake_case)
            </label>
            <input
              type="text"
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="finance_staff"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nama Role
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Finance Staff"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="p-2 rounded-lg border border-slate-200 text-slate-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {!migrationReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0009_core_platform.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan manajemen role dinamis.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2 h-fit">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 px-2 pb-1">
              Daftar Role ({roles.length}) · Tertinggi → Terendah
            </p>
            {roles.map((r, idx) => (
              <button
                key={r.id}
                onClick={() => selectRole(r)}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                  selectedRole?.id === r.id
                    ? "bg-indigo-50 border-indigo-200 text-indigo-900"
                    : "border-transparent hover:bg-slate-50 text-slate-700"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium flex items-center gap-2">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      #{idx + 1}
                    </span>
                    <KeyRound className="h-3.5 w-3.5" />
                    {r.name}
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {r.role_permissions.length} perm
                  </span>
                </div>
                {r.description && (
                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                    {r.description}
                  </p>
                )}
              </button>
            ))}
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
            {selectedRole ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
                      <Shield className="h-4 w-4 text-indigo-600" />
                      {selectedRole.name}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Kode: <code className="font-mono">{selectedRole.code}</code>
                    </p>
                  </div>
                  <button
                    onClick={handleSavePermissions}
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {saving ? "Menyimpan..." : "Simpan Permissions"}
                  </button>
                </div>

                {message && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
                    {message}
                  </div>
                )}

                <div className="space-y-6">
                  {ALL_PERMISSION_GROUPS.map((group) => (
                    <div key={group.appKey} className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        {group.appLabel}
                      </h3>
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {group.permissions.map((perm) => {
                          const state = permState[perm.key] ?? {
                            enabled: false,
                            canApprove: false,
                          };
                          return (
                            <div
                              key={perm.key}
                              className="flex items-center justify-between px-4 py-2.5 bg-white"
                            >
                              <div>
                                <p className="text-sm font-medium text-slate-900">
                                  {perm.label}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {perm.description}
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleApprove(perm.key)}
                                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                                    state.canApprove
                                      ? "bg-amber-50 border-amber-300 text-amber-800"
                                      : "border-slate-200 text-slate-400"
                                  }`}
                                >
                                  Can Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => togglePerm(perm.key)}
                                  className={`h-7 w-7 rounded-lg flex items-center justify-center border ${
                                    state.enabled
                                      ? "bg-indigo-600 border-indigo-600 text-white"
                                      : "border-slate-200 text-transparent"
                                  }`}
                                  aria-label={`Toggle ${perm.label}`}
                                >
                                  <Check className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Minus,
  Pencil,
  Plus,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { ALL_PERMISSION_GROUPS } from "@/lib/core/apps";
import { getRolePermissions } from "@/lib/auth/rbac";
import type { AppKey, UserRole } from "@/types/domain";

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
  hierarchy_level?: number;
  is_system: boolean;
  is_active: boolean;
  role_permissions: RolePermissionRow[];
}

function generateRoleCode(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function ControlRolesManager({
  initialRoles,
  migrationReady,
  canAddRole = false,
}: {
  initialRoles: RoleRow[];
  migrationReady: boolean;
  canAddRole?: boolean;
}) {
  const router = useRouter();
  const [roles, setRoles] = useState<RoleRow[]>(initialRoles);
  const [selectedRole, setSelectedRole] = useState<RoleRow | null>(
    initialRoles[0] ?? null
  );
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [expandedApps, setExpandedApps] = useState<Set<AppKey>>(
    () => new Set(["control", "finance", "payroll", "production", "warehouse"])
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [permState, setPermState] = useState<
    Record<string, { enabled: boolean; canApprove: boolean; appKey: AppKey }>
  >(() => buildPermMap(initialRoles[0] ?? null));

  function buildPermMap(role: RoleRow | null) {
    const map: Record<
      string,
      { enabled: boolean; canApprove: boolean; appKey: AppKey }
    > = {};
    const hasCustomSaved = Boolean(role && role.role_permissions && role.role_permissions.length > 0);
    const fallbackSet = role && !hasCustomSaved ? new Set(getRolePermissions(role.code as UserRole)) : null;

    for (const g of ALL_PERMISSION_GROUPS) {
      for (const p of g.permissions) {
        const match = role?.role_permissions.find(
          (rp) => rp.permission === p.key
        );
        const enabled = match ? true : Boolean(fallbackSet?.has(p.key as never));
        map[p.key] = {
          enabled,
          canApprove: Boolean(match?.can_approve || (fallbackSet && role?.code === "owner" && enabled)),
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
    setErrorMsg(null);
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

  function toggleAppGroup(appKey: AppKey) {
    setExpandedApps((prev) => {
      const next = new Set(prev);
      if (next.has(appKey)) next.delete(appKey);
      else next.add(appKey);
      return next;
    });
  }

  function toggleAllInApp(appKey: AppKey) {
    const grp = ALL_PERMISSION_GROUPS.find((g) => g.appKey === appKey);
    if (!grp) return;
    const allChecked = grp.permissions.every((p) => permState[p.key]?.enabled);
    setPermState((prev) => {
      const next = { ...prev };
      for (const p of grp.permissions) {
        next[p.key] = {
          ...(next[p.key] ?? { canApprove: false, appKey }),
          enabled: !allChecked,
          appKey,
        };
      }
      return next;
    });
  }

  async function refreshRolesList(keepRoleId?: string) {
    const res = await fetch("/api/control/roles");
    if (res.ok) {
      const data = await res.json();
      const nextRoles: RoleRow[] = data.roles ?? [];
      setRoles(nextRoles);
      const target =
        nextRoles.find((r) => r.id === (keepRoleId ?? selectedRole?.id)) ??
        nextRoles[0] ??
        null;
      setSelectedRole(target);
      setPermState(buildPermMap(target));
    }
  }

  async function handleSavePermissions() {
    if (!selectedRole) return;
    setSaving(true);
    setMessage(null);
    setErrorMsg(null);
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
      await refreshRolesList(selectedRole.id);
      router.refresh();
    } else {
      const data = await res.json();
      setErrorMsg(data.error ?? "Gagal menyimpan role.");
    }
  }

  async function handleCreateRole(e: React.FormEvent) {
    e.preventDefault();
    const generatedCode = generateRoleCode(newName);
    if (generatedCode.length < 2) {
      setErrorMsg("Nama role minimal 2 karakter alfanumerik.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setMessage(null);
    const res = await fetch("/api/control/roles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: generatedCode,
        name: newName.trim(),
        description: newDesc.trim() || null,
        permissions: [],
      }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (res.ok) {
      setShowCreate(false);
      setNewName("");
      setNewDesc("");
      setMessage(`Role "${data.role?.name}" (${data.role?.code}) berhasil dibuat.`);
      await refreshRolesList(data.role?.id);
      router.refresh();
    } else {
      setErrorMsg(data.error ?? "Gagal membuat role baru.");
    }
  }

  async function moveRoleOrder(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= roles.length) return;
    const copy = [...roles];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);
    const withLevels = copy.map((r, i) => ({ ...r, hierarchy_level: i + 1 }));
    setRoles(withLevels);
    const res = await fetch("/api/control/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reorder",
        orders: withLevels.map((r, i) => ({ id: r.id, hierarchy_level: i + 1 })),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setErrorMsg(data.error ?? "Gagal menyimpan urutan role.");
      await refreshRolesList();
    } else {
      setMessage("Urutan tingkatan role diperbarui & disinkronkan ke Employee Master.");
      router.refresh();
    }
  }

  async function handleDeleteRole(role: RoleRow) {
    if (role.code === "owner") return;
    if (!window.confirm(`Hapus role "${role.name}" (${role.code})?`)) return;
    setErrorMsg(null);
    setMessage(null);
    const res = await fetch(`/api/control/roles?id=${encodeURIComponent(role.id)}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErrorMsg(data.error ?? "Gagal menghapus role.");
      return;
    }
    setEditingRoleId(null);
    setMessage(`Role "${role.name}" berhasil dihapus.`);
    await refreshRolesList();
    router.refresh();
  }

  const generatedPreview = generateRoleCode(newName);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Roles &amp; Permissions
          </h1>
          <p className="text-sm text-muted-foreground">
            Atur tingkatan role dan hak akses granular per aplikasi (sinkron otomatis dengan Employee Master)
          </p>
        </div>
        {migrationReady && canAddRole && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" />
            Buat Role Baru
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateRole}
          className="bg-card rounded-xl border border-border p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Nama Role Baru *
            </label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Contoh: Staff Gudang"
              className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
            {generatedPreview && (
              <p className="text-[11px] text-muted-foreground mt-1">
                Kode otomatis: <code className="font-mono text-foreground">{generatedPreview}</code>
              </p>
            )}
          </div>
          <div className="md:col-span-6">
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Deskripsi Role
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Deskripsi tugas & wewenang role"
              className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </div>
          <div className="md:col-span-2 flex gap-2 justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 h-9 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              Simpan
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="h-9 px-2.5 rounded-lg border border-border text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {errorMsg && (
        <div className="rounded-lg bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {!migrationReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0011_user_corrections_reconciliation.sql
          </code>{" "}
          di Supabase SQL Editor untuk mengaktifkan manajemen role dinamis.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-card rounded-xl border border-border p-4 space-y-2 h-fit">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-2 pb-1">
              Daftar Role ({roles.length}) · Tertinggi → Terendah
            </p>
            {roles.map((r, idx) => {
              const isSelected = selectedRole?.id === r.id;
              const isEditingThis = editingRoleId === r.id;
              return (
                <div
                  key={r.id}
                  className={`rounded-lg border transition-colors ${
                    isSelected
                      ? "bg-accent/60 border-primary/40 text-foreground"
                      : "border-border/50 hover:bg-muted/40 text-foreground"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {canAddRole && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingRoleId(isEditingThis ? null : r.id);
                          }}
                          title="Edit posisi atau hapus role"
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                            isEditingThis
                              ? "bg-primary text-primary-foreground border-primary"
                              : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                          }`}
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          Edit
                        </button>
                      )}
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        #{idx + 1}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {r.role_permissions.length} perm
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => selectRole(r)}
                    className="w-full text-left px-3 pb-2.5 pt-0.5"
                  >
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="text-sm font-medium truncate">{r.name}</span>
                    </div>
                    {r.description && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                        {r.description}
                      </p>
                    )}
                  </button>

                  {isEditingThis && canAddRole && (
                    <div className="px-3 pb-2.5 pt-1.5 border-t border-border/60 flex items-center justify-between gap-2 bg-muted/30">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveRoleOrder(idx, -1)}
                          title="Naikkan tingkatan"
                          className="p-1.5 rounded border border-border bg-card text-foreground hover:bg-muted disabled:opacity-40"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === roles.length - 1}
                          onClick={() => moveRoleOrder(idx, 1)}
                          title="Turunkan tingkatan"
                          className="p-1.5 rounded border border-border bg-card text-foreground hover:bg-muted disabled:opacity-40"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {r.code !== "owner" && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRole(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-destructive/40 text-destructive text-[11px] font-medium hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3 w-3" /> Hapus Role
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="lg:col-span-2 bg-card rounded-xl border border-border p-5 space-y-5">
            {selectedRole ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
                      <Shield className="h-4 w-4 text-primary" />
                      {selectedRole.name}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Kode: <code className="font-mono">{selectedRole.code}</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSavePermissions}
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                  >
                    {saving ? "Menyimpan..." : "Simpan Permissions"}
                  </button>
                </div>

                {message && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                    {message}
                  </div>
                )}

                <div className="space-y-3">
                  {ALL_PERMISSION_GROUPS.map((group) => {
                    const isOpen = expandedApps.has(group.appKey);
                    const totalInGroup = group.permissions.length;
                    const checkedCount = group.permissions.filter(
                      (p) => permState[p.key]?.enabled
                    ).length;
                    const allChecked = totalInGroup > 0 && checkedCount === totalInGroup;
                    const someChecked = checkedCount > 0 && checkedCount < totalInGroup;

                    return (
                      <div
                        key={group.appKey}
                        className="border border-border rounded-xl overflow-hidden bg-card"
                      >
                        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-muted/40">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleAllInApp(group.appKey)}
                              title={`Pilih / hapus semua permission ${group.appLabel}`}
                              className={`h-5 w-5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                allChecked
                                  ? "bg-primary border-primary text-primary-foreground"
                                  : someChecked
                                  ? "bg-primary/20 border-primary text-primary"
                                  : "border-input bg-background text-transparent"
                              }`}
                            >
                              {allChecked ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : someChecked ? (
                                <Minus className="h-3.5 w-3.5" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleAppGroup(group.appKey)}
                              className="flex items-center gap-2 text-left flex-1 min-w-0"
                            >
                              <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
                                {group.appLabel}
                              </span>
                              <span className="text-[11px] text-muted-foreground tabular-nums">
                                ({checkedCount}/{totalInGroup})
                              </span>
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleAppGroup(group.appKey)}
                            className="p-1 text-muted-foreground hover:text-foreground"
                            aria-label={`Toggle ${group.appLabel}`}
                          >
                            {isOpen ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        </div>

                        {isOpen && (
                          <div className="divide-y divide-border/70 border-t border-border">
                            {group.permissions.map((perm) => {
                              const state = permState[perm.key] ?? {
                                enabled: false,
                                canApprove: false,
                              };
                              return (
                                <div
                                  key={perm.key}
                                  className="flex items-center justify-between px-4 py-2.5 bg-card"
                                >
                                  <div>
                                    <p className="text-sm font-medium text-foreground">
                                      {perm.label}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {perm.description}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => toggleApprove(perm.key)}
                                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                                        state.canApprove
                                          ? "bg-amber-500/15 border-amber-400/50 text-amber-700 dark:text-amber-300"
                                          : "border-border text-muted-foreground hover:text-foreground"
                                      }`}
                                    >
                                      Can Approve
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => togglePerm(perm.key)}
                                      className={`h-7 w-7 rounded-lg flex items-center justify-center border transition-colors ${
                                        state.enabled
                                          ? "bg-primary border-primary text-primary-foreground"
                                          : "border-input bg-background text-transparent"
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
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Boxes, Check, Factory, Landmark, ShieldCheck } from "lucide-react";
import type { AppKey, PlatformApp, UserProfile } from "@/types/domain";

const APP_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Boxes,
  Landmark,
  Factory,
  ShieldCheck,
};

interface UserAccessRow {
  user_id: string;
  app_key: AppKey;
  has_access: boolean;
}

export function ControlAppsManager({
  apps,
  users,
  userAccess,
  migrationReady,
}: {
  apps: PlatformApp[];
  users: UserProfile[];
  userAccess: UserAccessRow[];
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [savingKey, setSavingKey] = useState<string | null>(null);

  async function toggleAppEnabled(app: PlatformApp) {
    if (app.key === "control") return;
    setSavingKey(app.key);
    await fetch("/api/control/apps", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "app_status",
        key: app.key,
        is_enabled: !app.is_enabled,
      }),
    });
    setSavingKey(null);
    router.refresh();
  }

  async function toggleUserAccess(
    userId: string,
    appKey: AppKey,
    currentAccess: boolean
  ) {
    setSavingKey(`${userId}-${appKey}`);
    await fetch("/api/control/apps", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "user_access",
        user_id: userId,
        app_key: appKey,
        has_access: !currentAccess,
      }),
    });
    setSavingKey(null);
    router.refresh();
  }

  function hasAccess(u: UserProfile, appKey: AppKey): boolean {
    if (u.role === "owner") return true;
    const row = userAccess.find(
      (a) => a.user_id === u.id && a.app_key === appKey
    );
    if (row) return row.has_access;
    if (appKey === "warehouse") return true;
    if (appKey === "control" && u.role === "admin") return true;
    return false;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Application Management
        </h1>
        <p className="text-sm text-slate-500">
          Aktifkan modul platform dan atur akses aplikasi per pengguna
        </p>
      </div>

      {!migrationReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0009_core_platform.sql
          </code>{" "}
          di Supabase SQL Editor untuk menyimpan konfigurasi aplikasi.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {apps.map((app) => {
          const Icon = APP_ICONS[app.icon] ?? Boxes;
          return (
            <div
              key={app.key}
              className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900">{app.name}</h3>
                    <p className="text-xs text-slate-500 font-mono">
                      {app.base_path}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    app.is_enabled
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {app.is_enabled ? "Aktif" : "Nonaktif"}
                </span>
              </div>
              <p className="text-xs text-slate-600">{app.description}</p>
              <button
                type="button"
                disabled={app.key === "control" || !migrationReady || savingKey === app.key}
                onClick={() => toggleAppEnabled(app)}
                className="w-full py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {app.key === "control"
                  ? "CORE Module (Selalu Aktif)"
                  : app.is_enabled
                  ? "Nonaktifkan Modul"
                  : "Aktifkan Modul"}
              </button>
            </div>
          );
        })}
      </div>

      {/* Access Matrix */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">
            Matriks Akses Aplikasi per User
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">User</th>
                {apps.map((a) => (
                  <th key={a.key} className="text-center font-medium px-5 py-3">
                    {a.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-900">{u.full_name}</p>
                    <p className="text-xs text-slate-400">{u.role}</p>
                  </td>
                  {apps.map((a) => {
                    const allowed = hasAccess(u, a.key);
                    const isOwnerRow = u.role === "owner";
                    return (
                      <td key={a.key} className="px-5 py-3 text-center">
                        <button
                          type="button"
                          disabled={isOwnerRow || !migrationReady}
                          onClick={() => toggleUserAccess(u.id, a.key, allowed)}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${
                            allowed
                              ? "bg-indigo-600 border-indigo-600 text-white"
                              : "border-slate-200 text-transparent"
                          } disabled:opacity-60`}
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

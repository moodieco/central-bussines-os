"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { FileText, Settings } from "lucide-react";

interface ControlSettingsManagerProps {
  organizationId: string | null;
  generalSetting: Record<string, unknown>;
  financePolicy: Record<string, unknown>;
}

export function ControlSettingsManager({
  organizationId,
  generalSetting,
  financePolicy,
}: ControlSettingsManagerProps) {
  const router = useRouter();
  const [companyName, setCompanyName] = useState(
    String(generalSetting.company_name ?? "Central Business OS")
  );
  const [timezone, setTimezone] = useState(
    String(generalSetting.timezone ?? "Asia/Jakarta")
  );
  const [currency, setCurrency] = useState(
    String(generalSetting.currency ?? "IDR")
  );
  const [costingMethod, setCostingMethod] = useState(
    String(financePolicy.default_costing_method ?? "FIFO")
  );
  const [requireJournalApproval, setRequireJournalApproval] = useState(
    Boolean(financePolicy.require_journal_approval ?? true)
  );
  const [requireHppApproval, setRequireHppApproval] = useState(
    Boolean(financePolicy.require_hpp_approval ?? false)
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!organizationId) return;
    setSaving(true);
    setMsg(null);
    await Promise.all([
      fetch("/api/control/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organization_id: organizationId,
          setting_key: "general",
          setting_value: { company_name: companyName, timezone, currency },
        }),
      }),
      fetch("/api/control/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organization_id: organizationId,
          setting_key: "finance_policy",
          setting_value: {
            default_costing_method: costingMethod,
            require_journal_approval: requireJournalApproval,
            require_hpp_approval: requireHppApproval,
          },
        }),
      }),
    ]);
    setSaving(false);
    setMsg("Pengaturan platform berhasil disimpan.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          Platform Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Konfigurasi global perusahaan, zona waktu, mata uang, dan kebijakan
          costing Finance
        </p>
      </div>

      <div className="rounded-xl border border-primary/25 bg-accent/40 p-4 flex flex-wrap items-center justify-between gap-3 max-w-2xl">
        <div className="flex items-center gap-2.5 text-xs text-foreground">
          <FileText className="h-4 w-4 text-primary shrink-0" />
          <span>Ingin mengatur kop surat, prefix nomor, dan label TTD Surat Jalan?</span>
        </div>
        <Link
          href="/control/documents"
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
        >
          Buka Pengaturan Dokumen
        </Link>
      </div>

      {!organizationId ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Jalankan migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0009_core_platform.sql
          </code>{" "}
          di Supabase SQL Editor terlebih dahulu.
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="bg-card rounded-xl border border-border p-6 space-y-6 max-w-2xl"
        >
          {msg && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              {msg}
            </div>
          )}

          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" />
              Preferensi Umum
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Nama Platform / Perusahaan
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Mata Uang Default
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="IDR">IDR (Rupiah)</option>
                  <option value="USD">USD (US Dollar)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Zona Waktu
                </label>
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                  <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                  <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Metode Valuasi Persediaan Default
                </label>
                <select
                  value={costingMethod}
                  onChange={(e) => setCostingMethod(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                >
                  <option value="FIFO">FIFO (First-In, First-Out)</option>
                  <option value="WEIGHTED_AVERAGE">Weighted Average</option>
                  <option value="SPECIFIC_ID">Specific Identification</option>
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <h2 className="text-sm font-semibold text-foreground">
              Kebijakan Approval
            </h2>
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <input
                type="checkbox"
                checked={requireJournalApproval}
                onChange={(e) => setRequireJournalApproval(e.target.checked)}
                className="rounded border-input"
              />
              Wajibkan approval sebelum posting jurnal akuntansi
            </label>
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <input
                type="checkbox"
                checked={requireHppApproval}
                onChange={(e) => setRequireHppApproval(e.target.checked)}
                className="rounded border-input"
              />
              Wajibkan approval untuk setiap versi perubahan HPP baru
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {saving ? "Menyimpan..." : "Simpan Pengaturan"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, GitBranch, Layers, Plus } from "lucide-react";

interface OrgRow {
  id: string;
  code: string;
  name: string;
  legal_name: string | null;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  timezone: string;
}

interface BranchRow {
  id: string;
  organization_id: string;
  code: string;
  name: string;
  address: string | null;
  is_headquarters: boolean;
}

interface DeptRow {
  id: string;
  organization_id: string;
  code: string;
  name: string;
  description: string | null;
}

export function ControlOrgManager({
  organization,
  branches,
  departments,
}: {
  organization: OrgRow | null;
  branches: BranchRow[];
  departments: DeptRow[];
}) {
  const router = useRouter();
  const [name, setName] = useState(organization?.name ?? "Central Business OS");
  const [legalName, setLegalName] = useState(organization?.legal_name ?? "");
  const [taxId, setTaxId] = useState(organization?.tax_id ?? "");
  const [email, setEmail] = useState(organization?.email ?? "");
  const [phone, setPhone] = useState(organization?.phone ?? "");
  const [address, setAddress] = useState(organization?.address ?? "");
  const [currency, setCurrency] = useState(organization?.currency ?? "IDR");
  const [timezone, setTimezone] = useState(
    organization?.timezone ?? "Asia/Jakarta"
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [branchCode, setBranchCode] = useState("");
  const [branchName, setBranchName] = useState("");
  const [deptCode, setDeptCode] = useState("");
  const [deptName, setDeptName] = useState("");

  async function saveOrg(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/control/organization", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "organization",
        id: organization.id,
        name,
        legal_name: legalName || null,
        tax_id: taxId || null,
        email: email || null,
        phone: phone || null,
        address: address || null,
        currency,
        timezone,
      }),
    });
    setSaving(false);
    if (res.ok) {
      setMsg("Profil perusahaan diperbarui.");
      router.refresh();
    }
  }

  async function addBranch(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    const res = await fetch("/api/control/organization", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "branch",
        organization_id: organization.id,
        code: branchCode,
        name: branchName,
      }),
    });
    if (res.ok) {
      setBranchCode("");
      setBranchName("");
      router.refresh();
    }
  }

  async function addDept(e: React.FormEvent) {
    e.preventDefault();
    if (!organization) return;
    const res = await fetch("/api/control/organization", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "department",
        organization_id: organization.id,
        code: deptCode,
        name: deptName,
      }),
    });
    if (res.ok) {
      setDeptCode("");
      setDeptName("");
      router.refresh();
    }
  }

  if (!organization) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
        Jalankan migrasi{" "}
        <code className="font-mono font-semibold">
          supabase/migrations/0009_core_platform.sql
        </code>{" "}
        di Supabase SQL Editor terlebih dahulu.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Organization Management
        </h1>
        <p className="text-sm text-slate-500">
          Profil perusahaan, cabang operasional, dan struktur departemen
        </p>
      </div>

      <form
        onSubmit={saveOrg}
        className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Building2 className="h-4 w-4 text-indigo-600" />
          Company Profile
        </div>
        {msg && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
            {msg}
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nama Perusahaan
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Legal Entity Name
            </label>
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              NPWP / Tax ID
            </label>
            <input
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Email Perusahaan
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Telepon
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Mata Uang
              </label>
              <input
                type="text"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Timezone
              </label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Alamat
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            {saving ? "Menyimpan..." : "Simpan Profil Perusahaan"}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Branches */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            Cabang / Branches ({branches.length})
          </div>
          <div className="divide-y divide-slate-100">
            {branches.map((b) => (
              <div key={b.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-900">{b.name}</p>
                  <p className="text-xs text-slate-400 font-mono">{b.code}</p>
                </div>
                {b.is_headquarters && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    HQ
                  </span>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={addBranch} className="flex gap-2 pt-2 border-t border-slate-100">
            <input
              type="text"
              required
              placeholder="Kode (BR-02)"
              value={branchCode}
              onChange={(e) => setBranchCode(e.target.value)}
              className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Nama cabang baru"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah
            </button>
          </form>
        </div>

        {/* Departments */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Layers className="h-4 w-4 text-indigo-600" />
            Departemen ({departments.length})
          </div>
          <div className="divide-y divide-slate-100">
            {departments.map((d) => (
              <div key={d.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-900">{d.name}</p>
                  <p className="text-xs text-slate-400 font-mono">{d.code}</p>
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={addDept} className="flex gap-2 pt-2 border-t border-slate-100">
            <input
              type="text"
              required
              placeholder="Kode (OPS)"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Nama departemen"
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

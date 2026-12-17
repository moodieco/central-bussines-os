"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export interface SuratJalanTemplateConfig {
  company_name: string;
  company_address: string;
  company_phone: string;
  document_title: string;
  document_subtitle: string;
  prefix_cutter: string;
  prefix_cmt: string;
  default_origin_warehouse: string;
  footer_note: string;
  label_prepared_by: string;
  label_handed_over_by: string;
  label_received_by: string;
  show_verification_badge: boolean;
}

interface ControlDocumentsManagerProps {
  organizationId: string | null;
  initialTemplate: Partial<SuratJalanTemplateConfig>;
  orgDefaults: {
    name?: string | null;
    address?: string | null;
    phone?: string | null;
  };
}

export function ControlDocumentsManager({
  organizationId,
  initialTemplate,
  orgDefaults,
}: ControlDocumentsManagerProps) {
  const router = useRouter();
  const [tpl, setTpl] = useState<SuratJalanTemplateConfig>({
    company_name: String(initialTemplate.company_name ?? orgDefaults.name ?? "Central Business OS"),
    company_address: String(initialTemplate.company_address ?? orgDefaults.address ?? ""),
    company_phone: String(initialTemplate.company_phone ?? orgDefaults.phone ?? ""),
    document_title: String(initialTemplate.document_title ?? "SURAT JALAN PENGIRIMAN PRODUKSI"),
    document_subtitle: String(
      initialTemplate.document_subtitle ?? "Dokumen Resmi Pengiriman Kain ke Pemotong & Vendor CMT"
    ),
    prefix_cutter: String(initialTemplate.prefix_cutter ?? "SJ-CUT"),
    prefix_cmt: String(initialTemplate.prefix_cmt ?? "SJ-CMT"),
    default_origin_warehouse: String(
      initialTemplate.default_origin_warehouse ?? "Gudang Bahan & Produksi Pusat"
    ),
    footer_note: String(
      initialTemplate.footer_note ??
        "Harap periksa jenis barang, SKU/varian, dan kuantitas saat serah terima. Dokumen ini diterbitkan oleh Central Business OS."
    ),
    label_prepared_by: String(initialTemplate.label_prepared_by ?? "Disiapkan Oleh"),
    label_handed_over_by: String(initialTemplate.label_handed_over_by ?? "Diserahkan Oleh (Kurir / Driver)"),
    label_received_by: String(initialTemplate.label_received_by ?? "Diterima Oleh (Pemotong / Vendor CMT)"),
    show_verification_badge:
      initialTemplate.show_verification_badge === undefined
        ? true
        : Boolean(initialTemplate.show_verification_badge),
  });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!organizationId) return;
    setSaving(true);
    setMsg(null);
    setError(null);
    const res = await fetch("/api/control/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        organization_id: organizationId,
        setting_key: "surat_jalan_template",
        setting_value: tpl,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "Gagal menyimpan template Surat Jalan");
      return;
    }
    setMsg("Template Surat Jalan berhasil disimpan. Surat Jalan lama tetap menggunakan snapshot masing-masing.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pengaturan Dokumen & Template Surat Jalan"
        description="Kelola kop resmi, prefix nomor unik, catatan serah terima, dan label tanda tangan untuk pengiriman ke Pemotong maupun Vendor CMT."
      />

      <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-900 flex items-start gap-2.5">
        <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Kebijakan Snapshot Immutable</p>
          <p className="text-indigo-800/90 mt-0.5">
            Template ini digunakan otomatis saat Production Orders menerbitkan Surat Jalan untuk pengiriman ke pemotong maupun vendor CMT. Perubahan template hanya berlaku untuk dokumen baru dan tidak pernah mengubah Surat Jalan lama yang sudah diterbitkan.
          </p>
        </div>
      </div>

      {!organizationId ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
          Organization belum ditemukan. Konfigurasikan organization di menu Organization terlebih dahulu.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-600" />
                Konfigurasi Template Surat Jalan
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                {msg && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
                    {msg}
                  </div>
                )}
                {error && (
                  <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Nama Perusahaan (Kop Surat)
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      value={tpl.company_name}
                      onChange={(e) => setTpl({ ...tpl, company_name: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Kontak / Telepon Kop
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      value={tpl.company_phone}
                      onChange={(e) => setTpl({ ...tpl, company_phone: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Alamat Perusahaan (Kop Surat)
                  </label>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={tpl.company_address}
                    onChange={(e) => setTpl({ ...tpl, company_address: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Judul Dokumen
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      value={tpl.document_title}
                      onChange={(e) => setTpl({ ...tpl, document_title: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Gudang Asal Default
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                      value={tpl.default_origin_warehouse}
                      onChange={(e) => setTpl({ ...tpl, default_origin_warehouse: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Subjudul Dokumen
                  </label>
                  <input
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={tpl.document_subtitle}
                    onChange={(e) => setTpl({ ...tpl, document_subtitle: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Prefix Nomor Pemotong
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
                      value={tpl.prefix_cutter}
                      onChange={(e) => setTpl({ ...tpl, prefix_cutter: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Prefix Nomor Vendor CMT
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
                      value={tpl.prefix_cmt}
                      onChange={(e) => setTpl({ ...tpl, prefix_cmt: e.target.value.toUpperCase() })}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Label TTD 1
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      value={tpl.label_prepared_by}
                      onChange={(e) => setTpl({ ...tpl, label_prepared_by: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Label TTD 2
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      value={tpl.label_handed_over_by}
                      onChange={(e) => setTpl({ ...tpl, label_handed_over_by: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Label TTD 3
                    </label>
                    <input
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs"
                      value={tpl.label_received_by}
                      onChange={(e) => setTpl({ ...tpl, label_received_by: e.target.value })}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Catatan Kaki / Footer Resmi
                  </label>
                  <textarea
                    rows={2}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={tpl.footer_note}
                    onChange={(e) => setTpl({ ...tpl, footer_note: e.target.value })}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={tpl.show_verification_badge}
                    onChange={(e) => setTpl({ ...tpl, show_verification_badge: e.target.checked })}
                  />
                  Tampilkan badge status verifikasi dokumen pada hasil cetak & PDF
                </label>

                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={saving}>
                    {saving ? "Menyimpan..." : "Simpan Template Dokumen"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Live A4 Miniature Preview */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Preview Template Surat Jalan (A4)</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-xl border border-slate-300 bg-white text-slate-900 p-6 shadow-sm space-y-5 text-xs">
                <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
                  <div>
                    <p className="text-base font-bold tracking-tight uppercase">{tpl.company_name || "Perusahaan"}</p>
                    <p className="text-[11px] text-slate-600">{tpl.company_address || "Alamat belum diisi"}</p>
                    <p className="text-[11px] text-slate-600">Telp/Kontak: {tpl.company_phone || "-"}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">{tpl.document_title}</p>
                    <p className="text-[10px] text-slate-500">{tpl.document_subtitle}</p>
                    <p className="font-mono text-[11px] font-semibold mt-1">
                      {tpl.prefix_cutter || "SJ"}-202612-0001
                    </p>
                    {tpl.show_verification_badge && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                        MENUNGGU VERIFIKASI
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-slate-500">Asal / Gudang</p>
                    <p className="font-medium">{tpl.default_origin_warehouse}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Ref PO: PO-202612-0001 (Auto)</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-slate-500">Tujuan Pengiriman</p>
                    <p className="font-medium">[Otomatis sesuai Pemotong / Vendor CMT]</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Tanggal: [Tanggal Transaksi]</p>
                  </div>
                </div>

                <table className="w-full border border-slate-300 text-[11px]">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="border border-slate-300 px-2 py-1 text-left">Barang / Kain</th>
                      <th className="border border-slate-300 px-2 py-1 text-left">SKU / Varian</th>
                      <th className="border border-slate-300 px-2 py-1 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-500 italic">[Terisi otomatis dari PO]</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono text-slate-500">[SKU]</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right text-slate-500">[Qty]</td>
                    </tr>
                  </tbody>
                </table>

                <p className="text-[11px] text-slate-600 italic border-l-2 border-slate-300 pl-2">
                  {tpl.footer_note}
                </p>

                <div className="grid grid-cols-3 gap-4 pt-6 text-center text-[11px]">
                  <div>
                    <p className="text-slate-500">{tpl.label_prepared_by}</p>
                    <div className="h-12 border-b border-slate-400 mt-2" />
                  </div>
                  <div>
                    <p className="text-slate-500">{tpl.label_handed_over_by}</p>
                    <div className="h-12 border-b border-slate-400 mt-2" />
                  </div>
                  <div>
                    <p className="text-slate-500">{tpl.label_received_by}</p>
                    <div className="h-12 border-b border-slate-400 mt-2" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

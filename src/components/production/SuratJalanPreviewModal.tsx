"use client";

import { useState } from "react";
import { CheckCircle2, FileDown, Printer, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";
import { QRCodeImage } from "@/components/qr/QRCodeImage";
import { formatDate, formatDateTime } from "@/lib/core/format";

export interface SuratJalanDoc {
  id: string;
  sj_number: string;
  sj_type: string;
  stage?: string | null;
  issue_date: string;
  status: "DRAFT" | "ISSUED" | "CANCELLED";
  verification_status?: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "CANCELLED" | null;
  verified_at?: string | null;
  verification_notes?: string | null;
  sender_company: string;
  sender_address?: string | null;
  sender_contact?: string | null;
  origin_warehouse?: string | null;
  recipient_name: string;
  recipient_pic?: string | null;
  recipient_address?: string | null;
  recipient_phone?: string | null;
  sender_pic?: string | null;
  driver_name?: string | null;
  vehicle_no?: string | null;
  notes?: string | null;
  prepared_by?: string | null;
  handed_over_by?: string | null;
  received_by?: string | null;
  template_snapshot?: Record<string, unknown> | null;
  delivery_order_items?: Array<{
    id: string;
    item_name: string;
    item_code?: string | null;
    sku?: string | null;
    variant_info?: string | null;
    quantity: number;
    unit: string;
    notes?: string | null;
  }>;
}

const SJ_TYPE_LABELS: Record<string, string> = {
  FABRIC_TO_CUTTER: "Pengiriman Kain ke Pemotong",
  CUT_GOODS_TO_CMT: "Pengiriman Hasil Potong ke Vendor CMT",
  FABRIC_TO_VENDOR: "Pengiriman Kain ke Vendor",
  FINISHED_FROM_VENDOR: "Pengiriman Barang Jadi ke Warehouse",
  INTER_WAREHOUSE: "Perpindahan Antar Gudang",
};

interface Props {
  doc: SuratJalanDoc | null;
  onClose: () => void;
  onUpdated?: () => void;
}

export function SuratJalanPreviewModal({ doc, onClose, onUpdated }: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"verify" | "cancel" | null>(null);
  const [actionNotes, setActionNotes] = useState("");

  if (!doc) return null;

  const snap = (doc.template_snapshot ?? {}) as Record<string, unknown>;
  const companyName = String(snap.company_name || doc.sender_company || "Central Business OS");
  const companyAddress = String(snap.company_address || doc.sender_address || "");
  const companyPhone = String(snap.company_phone || doc.sender_contact || "");
  const docTitle = String(snap.document_title || "SURAT JALAN");
  const docSubtitle = String(snap.document_subtitle || SJ_TYPE_LABELS[doc.sj_type] || doc.sj_type);
  const footerNote = String(snap.footer_note || snap.footer_text || "");
  const labelPrepared = String(snap.label_prepared_by || "Dibuat Oleh,");
  const labelHanded = String(snap.label_handed_over_by || "Diserahkan Oleh,");
  const labelReceived = String(snap.label_received_by || "Diterima Oleh,");
  const showVerifyBadge =
    snap.show_verification_badge === undefined ? true : Boolean(snap.show_verification_badge);
  const recipientMapsUrl = snap.recipient_maps_url ? String(snap.recipient_maps_url) : null;

  const items = doc.delivery_order_items ?? [];
  const totalQty = items.reduce((s, it) => s + Number(it.quantity || 0), 0);
  const verStatus = doc.verification_status ?? (doc.status === "CANCELLED" ? "CANCELLED" : "PENDING_VERIFICATION");

  function handlePrintOrPdf() {
    const prevTitle = document.title;
    document.title = `${doc!.sj_number} - Surat Jalan`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  }

  async function executeAction() {
    if (!doc || !confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setBusy(true);
    setErr(null);
    const notes =
      action === "cancel"
        ? actionNotes.trim() || "Dibatalkan"
        : actionNotes.trim() || "";
    const res = await fetch("/api/production/surat-jalan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: doc.id,
        action,
        verification_notes: action === "verify" ? notes : undefined,
        cancel_reason: action === "cancel" ? notes : undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setErr(json.error ?? "Gagal memproses Surat Jalan");
      return;
    }
    setActionNotes("");
    onUpdated?.();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[1px] overflow-y-auto print:static print:inset-auto print:p-0 print:bg-transparent print:block print:overflow-visible">
      <div className="bg-card text-foreground border border-border rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-xl print:max-h-none print:overflow-visible print:border-0 print:shadow-none print:rounded-none print:max-w-none">
        {/* Non-print Action Bar */}
        <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 bg-card border-b border-border">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-sm">{doc.sj_number}</span>
            <Badge variant={verStatus === "VERIFIED" ? "default" : verStatus === "CANCELLED" ? "destructive" : "secondary"}>
              {verStatus}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {verStatus !== "VERIFIED" && doc.status !== "CANCELLED" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setActionNotes("");
                  setConfirmAction("verify");
                }}
              >
                <CheckCircle2 className="h-4 w-4 mr-1 text-emerald-600" /> Verifikasi Dokumen
              </Button>
            )}
            <Button size="sm" onClick={handlePrintOrPdf}>
              <Printer className="h-4 w-4 mr-1" /> Cetak A4
            </Button>
            <Button size="sm" variant="outline" onClick={handlePrintOrPdf} title="Pilih 'Save as PDF' di dialog print">
              <FileDown className="h-4 w-4 mr-1" /> Unduh PDF
            </Button>
            {doc.status !== "CANCELLED" && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setActionNotes("");
                  setConfirmAction("cancel");
                }}
              >
                <XCircle className="h-4 w-4 text-rose-500" />
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onClose} aria-label="Tutup">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {err && (
          <div className="no-print m-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600">
            {err}
          </div>
        )}

        {/* Printable A4 Sheet (Rendered Strictly From Immutable Template Snapshot) */}
        <div className="p-4 sm:p-6">
          <div className="print-a4-sheet bg-white text-zinc-900 border border-zinc-300 rounded-xl p-8 max-w-[210mm] mx-auto shadow-sm">
            <div className="flex items-start justify-between border-b-2 border-zinc-900 pb-4 mb-6">
              <div>
                <h2 className="text-xl font-bold tracking-tight uppercase">{companyName}</h2>
                {companyAddress && <p className="text-xs text-zinc-600 mt-0.5">{companyAddress}</p>}
                {companyPhone && <p className="text-xs text-zinc-600">Telp: {companyPhone}</p>}
                {doc.origin_warehouse && <p className="text-xs text-zinc-600">Asal: {doc.origin_warehouse}</p>}
              </div>
              <div className="text-right">
                <h1 className="text-xl font-extrabold tracking-widest uppercase">{docTitle}</h1>
                <p className="text-[11px] text-zinc-500">{docSubtitle}</p>
                <p className="text-sm font-mono font-bold mt-1">{doc.sj_number}</p>
                <p className="text-xs text-zinc-600">Tanggal: {formatDate(doc.issue_date)}</p>
                {showVerifyBadge && (
                  <span
                    className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      verStatus === "VERIFIED"
                        ? "bg-emerald-100 text-emerald-800"
                        : verStatus === "CANCELLED"
                        ? "bg-rose-100 text-rose-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {verStatus === "VERIFIED"
                      ? "TERVERIFIKASI"
                      : verStatus === "CANCELLED"
                      ? "DIBATALKAN"
                      : "MENUNGGU VERIFIKASI"}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6 mb-6 text-xs">
              <div className="p-3 rounded-lg border border-zinc-300 flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold uppercase text-[11px] text-zinc-500 mb-1">Kepada Yth.</p>
                  <p className="font-bold text-sm">{doc.recipient_name}</p>
                  {doc.recipient_pic && <p>PIC: {doc.recipient_pic}</p>}
                  {doc.recipient_address && <p>{doc.recipient_address}</p>}
                  {doc.recipient_phone && <p>Telp: {doc.recipient_phone}</p>}
                  {recipientMapsUrl && (
                    <p className="text-[10px] text-indigo-700 break-all mt-1">Maps: {recipientMapsUrl}</p>
                  )}
                </div>
                {recipientMapsUrl && (
                  <div className="flex flex-col items-center shrink-0">
                    <QRCodeImage value={recipientMapsUrl} size={68} />
                    <span className="text-[9px] text-zinc-500 mt-0.5">Scan Lokasi</span>
                  </div>
                )}
              </div>
              <div className="p-3 rounded-lg border border-zinc-300">
                <p className="font-bold uppercase text-[11px] text-zinc-500 mb-1">Informasi Pengiriman</p>
                <p>Jenis: {SJ_TYPE_LABELS[doc.sj_type] ?? doc.sj_type}</p>
                <p>Pengirim: {doc.sender_pic || "-"}</p>
                <p>Kurir / Supir: {doc.driver_name || "-"} {doc.vehicle_no ? `(${doc.vehicle_no})` : ""}</p>
                {doc.verified_at && (
                  <p className="text-emerald-700 font-medium">
                    Diverifikasi: {formatDateTime(doc.verified_at)}
                  </p>
                )}
              </div>
            </div>

            <table className="w-full text-xs border-collapse border border-zinc-300 mb-6">
              <thead>
                <tr className="bg-zinc-100">
                  <th className="border border-zinc-300 px-3 py-2 text-left w-10">No</th>
                  <th className="border border-zinc-300 px-3 py-2 text-left">Nama Barang</th>
                  <th className="border border-zinc-300 px-3 py-2 text-left">Kode / SKU / Varian</th>
                  <th className="border border-zinc-300 px-3 py-2 text-right w-24">Jumlah</th>
                  <th className="border border-zinc-300 px-3 py-2 text-left w-20">Satuan</th>
                  <th className="border border-zinc-300 px-3 py-2 text-left">Keterangan</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={it.id}>
                    <td className="border border-zinc-300 px-3 py-2">{i + 1}</td>
                    <td className="border border-zinc-300 px-3 py-2 font-medium">{it.item_name}</td>
                    <td className="border border-zinc-300 px-3 py-2 font-mono">
                      {[it.item_code, it.sku, it.variant_info].filter(Boolean).join(" / ") || "-"}
                    </td>
                    <td className="border border-zinc-300 px-3 py-2 text-right font-semibold tabular-nums">
                      {Number(it.quantity).toLocaleString("id-ID")}
                    </td>
                    <td className="border border-zinc-300 px-3 py-2">{it.unit}</td>
                    <td className="border border-zinc-300 px-3 py-2">{it.notes || "-"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-zinc-50 font-bold">
                  <td colSpan={3} className="border border-zinc-300 px-3 py-2 text-right">
                    Total Kuantitas
                  </td>
                  <td className="border border-zinc-300 px-3 py-2 text-right tabular-nums">
                    {totalQty.toLocaleString("id-ID")}
                  </td>
                  <td colSpan={2} className="border border-zinc-300 px-3 py-2" />
                </tr>
              </tfoot>
            </table>

            {doc.notes && (
              <div className="mb-8 p-3 rounded-lg border border-zinc-300 text-xs">
                <span className="font-bold">Catatan: </span>
                {doc.notes}
              </div>
            )}

            <div className="grid grid-cols-3 gap-6 text-center text-xs pt-4">
              <div>
                <p className="font-semibold mb-14">{labelPrepared}</p>
                <div className="border-t border-zinc-400 pt-1 mx-4">{doc.prepared_by || "( ...................... )"}</div>
              </div>
              <div>
                <p className="font-semibold mb-14">{labelHanded}</p>
                <div className="border-t border-zinc-400 pt-1 mx-4">{doc.handed_over_by || "( ...................... )"}</div>
              </div>
              <div>
                <p className="font-semibold mb-14">{labelReceived}</p>
                <div className="border-t border-zinc-400 pt-1 mx-4">{doc.received_by || "( ...................... )"}</div>
              </div>
            </div>

            {footerNote && (
              <p className="text-[10px] text-zinc-500 text-center mt-8 pt-3 border-t border-zinc-200">
                {footerNote}
              </p>
            )}
          </div>
        </div>
      </div>

      <ConfirmActionDialog
        open={Boolean(confirmAction)}
        onCancel={() => setConfirmAction(null)}
        onConfirm={executeAction}
        loading={busy}
        destructive={confirmAction === "cancel"}
        title={confirmAction === "verify" ? `Verifikasi Surat Jalan ${doc.sj_number}?` : `Batalkan Surat Jalan ${doc.sj_number}?`}
        description={
          confirmAction === "verify"
            ? "Surat Jalan akan ditandai TERVERIFIKASI. Pastikan barang fisik sesuai."
            : "Surat Jalan yang dibatalkan tidak lagi berlaku untuk pengiriman."
        }
        confirmLabel={confirmAction === "verify" ? "Ya, Verifikasi" : "Ya, Batalkan"}
      />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import QRCode from "qrcode";

interface VariantOption {
  id: string;
  sku: string;
  color: string;
  size: string;
  product_name: string;
}

export function QRLabelGenerator({
  variants,
  initialSku,
}: {
  variants: VariantOption[];
  initialSku?: string;
}) {
  const defaultSku =
    initialSku && variants.some((v) => v.sku === initialSku)
      ? initialSku
      : variants[0]?.sku ?? "";

  const [selectedSku, setSelectedSku] = useState(defaultSku);
  const [quantity, setQuantity] = useState(12);
  const [labelSize, setLabelSize] = useState<"sm" | "md" | "lg">("md");

  const activeVariant = variants.find((v) => v.sku === selectedSku);

  const sizeConfig = {
    sm: { qr: 72, cardClass: "w-36 p-2.5" },
    md: { qr: 96, cardClass: "w-44 p-3" },
    lg: { qr: 120, cardClass: "w-52 p-4" },
  }[labelSize];

  // Generate QR data URL ONCE per SKU/size change, then reuse across all labels
  const [qrDataUrl, setQrDataUrl] = useState("");
  useEffect(() => {
    if (!activeVariant) {
      setQrDataUrl("");
      return;
    }
    let active = true;
    QRCode.toDataURL(activeVariant.sku, {
      width: sizeConfig.qr * 2,
      margin: 1,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [activeVariant?.sku, sizeConfig.qr, activeVariant]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            QR Label Generator
          </h1>
          <p className="text-sm text-slate-500">
            Cetak stiker QR SKU untuk ditempel pada kemasan produk
          </p>
        </div>
        <button
          onClick={() => window.print()}
          disabled={!activeVariant}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          Print / Save PDF
        </button>
      </div>

      {/* Controls */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 no-print">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Pilih SKU / Varian
          </label>
          <select
            value={selectedSku}
            onChange={(e) => setSelectedSku(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            {variants.length === 0 ? (
              <option value="">Belum ada SKU aktif</option>
            ) : (
              variants.map((v) => (
                <option key={v.id} value={v.sku}>
                  {v.sku} — {v.product_name} ({v.color} / {v.size})
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Jumlah Label
          </label>
          <input
            type="number"
            min={1}
            max={200}
            value={quantity}
            onChange={(e) =>
              setQuantity(Math.min(200, Math.max(1, Number(e.target.value) || 1)))
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Ukuran Stiker
          </label>
          <select
            value={labelSize}
            onChange={(e) =>
              setLabelSize(e.target.value as "sm" | "md" | "lg")
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="sm">Kecil (40×30 mm)</option>
            <option value="md">Standar (50×30 mm)</option>
            <option value="lg">Besar (60×40 mm)</option>
          </select>
        </div>
      </div>

      {/* Printable Grid */}
      {activeVariant ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 print:border-0 print:p-0">
          <div className="flex flex-wrap gap-3">
            {Array.from({ length: quantity }).map((_, idx) => (
              <div
                key={idx}
                className={`${sizeConfig.cardClass} border border-dashed border-slate-300 rounded-lg flex flex-col items-center text-center break-inside-avoid`}
              >
                <p className="text-[11px] font-semibold text-slate-900 truncate w-full">
                  {activeVariant.product_name}
                </p>
                <p className="text-[10px] text-slate-500 mb-1.5">
                  {activeVariant.color} · {activeVariant.size}
                </p>
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt={`QR ${activeVariant.sku}`}
                    width={sizeConfig.qr}
                    height={sizeConfig.qr}
                  />
                ) : (
                  <div
                    style={{ width: sizeConfig.qr, height: sizeConfig.qr }}
                    className="bg-slate-100 animate-pulse rounded"
                  />
                )}
                <p className="mt-1.5 font-mono text-[11px] font-bold text-slate-900 tracking-wide">
                  {activeVariant.sku}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Tambahkan produk dan varian SKU terlebih dahulu di menu Products &amp; SKU.
        </div>
      )}
    </div>
  );
}

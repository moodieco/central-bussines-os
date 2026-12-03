"use client";

import { useState } from "react";
import { Check, Hash, Plus, Sparkles } from "lucide-react";

const LETTER_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL"] as const;
const NUMERIC_SIZES = [
  "27",
  "28",
  "29",
  "30",
  "31",
  "32",
  "33",
  "34",
  "36",
  "38",
  "40",
  "42",
  "44",
] as const;

export interface GeneratedVariantDraft {
  sku: string;
  color: string;
  size: string;
  min_stock_threshold: number;
}

interface BulkSizePickerProps {
  productCode: string;
  existingVariants: GeneratedVariantDraft[];
  onAddVariants: (items: GeneratedVariantDraft[]) => void;
}

function toSkuSegment(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function BulkSizePicker({
  productCode,
  existingVariants,
  onAddVariants,
}: BulkSizePickerProps) {
  const [color, setColor] = useState("");
  const [minThreshold, setMinThreshold] = useState(10);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [showNumericSizes, setShowNumericSizes] = useState(false);
  const [customSize, setCustomSize] = useState("");

  function toggleSize(size: string) {
    setSelectedSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size]
    );
  }

  function handleAddCustomSize() {
    const cleaned = customSize.trim().toUpperCase();
    if (!cleaned) return;
    if (!selectedSizes.includes(cleaned)) {
      setSelectedSizes((prev) => [...prev, cleaned]);
    }
    setCustomSize("");
  }

  function handleGenerate() {
    const trimmedColor = color.trim();
    if (!trimmedColor || selectedSizes.length === 0) return;

    const baseCode = toSkuSegment(productCode) || "SKU";
    const colorCode = toSkuSegment(trimmedColor) || "CLR";

    const existingKeys = new Set(
      existingVariants.map(
        (v) => `${v.color.trim().toLowerCase()}::${v.size.trim().toUpperCase()}`
      )
    );

    const nextItems: GeneratedVariantDraft[] = [];
    for (const size of selectedSizes) {
      const key = `${trimmedColor.toLowerCase()}::${size.toUpperCase()}`;
      if (existingKeys.has(key)) continue;
      nextItems.push({
        sku: `${baseCode}-${colorCode}-${toSkuSegment(size)}`,
        color: trimmedColor,
        size,
        min_stock_threshold: Math.max(0, Number(minThreshold) || 0),
      });
    }

    if (nextItems.length > 0) {
      onAddVariants(nextItems);
      setSelectedSizes([]);
      setColor("");
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>Tambah Cepat per Warna &amp; Multi-Size</span>
        </div>
        {selectedSizes.length > 0 && (
          <button
            type="button"
            onClick={() => setSelectedSizes([])}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            Reset pilihan ({selectedSizes.length})
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
            Warna
          </label>
          <input
            type="text"
            placeholder="Contoh: Blue, Black, Navy..."
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
            Min. Stok Alert
          </label>
          <input
            type="number"
            min={0}
            value={minThreshold}
            onChange={(e) => setMinThreshold(Number(e.target.value))}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {/* Letter Sizes */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
            Pilih Size (klik untuk memilih banyak sekaligus)
          </span>
          <button
            type="button"
            onClick={() => {
              const allSelected = LETTER_SIZES.every((s) =>
                selectedSizes.includes(s)
              );
              if (allSelected) {
                setSelectedSizes((prev) =>
                  prev.filter((s) => !(LETTER_SIZES as readonly string[]).includes(s))
                );
              } else {
                setSelectedSizes((prev) =>
                  Array.from(new Set([...prev, ...LETTER_SIZES]))
                );
              }
            }}
            className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Pilih Semua Huruf
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {LETTER_SIZES.map((size) => {
            const active = selectedSizes.includes(size);
            return (
              <button
                key={size}
                type="button"
                onClick={() => toggleSize(size)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  active
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-500"
                    : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                }`}
              >
                {active && <Check className="h-3 w-3" />}
                {size}
              </button>
            );
          })}
        </div>

        {/* Toggle button for numeric sizes */}
        <div className="pt-1 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNumericSizes((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
              showNumericSizes
                ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
            }`}
          >
            <Hash className="h-3 w-3" />
            {showNumericSizes ? "Sembunyikan Size Angka" : "Pilihan Size Angka (27–44)"}
          </button>

          <div className="flex items-center gap-1 ml-auto">
            <input
              type="text"
              placeholder="Size custom (All Size, 35...)"
              value={customSize}
              onChange={(e) => setCustomSize(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCustomSize();
                }
              }}
              className="w-36 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddCustomSize}
              className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              +Size
            </button>
          </div>
        </div>

        {showNumericSizes && (
          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/80 dark:border-slate-700">
            {NUMERIC_SIZES.map((size) => {
              const active = selectedSizes.includes(size);
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => toggleSize(size)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-500"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {size}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {color.trim() && selectedSizes.length > 0
            ? `Akan generate ${selectedSizes.length} varian (${color.trim()}: ${selectedSizes.join(", ")})`
            : "Isi warna lalu klik ukuran yang ingin ditambahkan"}
        </p>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={!color.trim() || selectedSizes.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-40 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Tambahkan ({selectedSizes.length})
        </button>
      </div>
    </div>
  );
}

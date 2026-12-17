"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Calendar, X } from "lucide-react";
import { formatDate } from "@/lib/core/format";
import { cn } from "@/lib/utils";

export function PaymentStatusBadge({
  status,
  className,
}: {
  status: string | null | undefined;
  className?: string;
}) {
  const norm = String(status ?? "unpaid").toUpperCase();
  const isPaid = norm === "PAID" || norm === "APPROVED" || norm === "COMPLETED" || norm === "MATCHED";
  const isPartial = norm === "PARTIAL" || norm === "PARTIALLY_PAID";
  const isRejected = norm === "REJECTED" || norm === "CANCELLED" || norm === "REVERSED";

  const colorClass = isPaid
    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
    : isRejected
    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
    : isPartial
    ? "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30"
    : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";

  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap uppercase",
        colorClass,
        className
      )}
    >
      {norm === "PAID" || norm === "UNPAID" || norm === "PARTIAL" ? norm : status ?? "UNPAID"}
    </span>
  );
}

export function ConfirmActionDialog({
  open,
  title = "Konfirmasi Tindakan",
  description,
  details,
  confirmLabel = "Ya, Lanjutkan (Y)",
  cancelLabel = "Tidak / Batal (N)",
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title?: string;
  description: string;
  details?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (loading) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loading, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
    >
      <div className="bg-card text-card-foreground border border-border rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border",
                destructive
                  ? "bg-rose-500/15 border-rose-500/30 text-rose-600"
                  : "bg-amber-500/15 border-amber-500/30 text-amber-600"
              )}
            >
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 id="confirm-action-title" className="text-sm font-semibold text-foreground">
                {title}
              </h3>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="text-muted-foreground hover:text-foreground disabled:opacity-40"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {details && details.length > 0 && (
          <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1 text-xs">
            {details.map((line, i) => (
              <p key={i} className="text-foreground font-medium break-words">
                • {line}
              </p>
            ))}
          </div>
        )}

        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-1.5">
          Are you sure? Tindakan ini memengaruhi data operasional/keuangan dan mencegah klik ganda.
        </p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            ref={cancelRef}
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg border border-border bg-background text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={cn(
              "px-4 py-2 rounded-lg text-xs font-semibold text-white transition-opacity disabled:opacity-50",
              destructive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-primary text-primary-foreground hover:opacity-90"
            )}
          >
            {loading ? "Memproses..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Date input that consistently displays DD/MM/YY while storing ISO YYYY-MM-DD value.
 */
export function DateInputDDMMYY({
  name,
  value,
  defaultValue,
  onChange,
  required,
  className,
  title,
  disabled,
}: {
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (nextIso: string) => void;
  required?: boolean;
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uncontrolledVal, setUncontrolledVal] = useState(defaultValue ?? "");
  const effectiveVal = value !== undefined ? value : uncontrolledVal;

  return (
    <div
      className={cn(
        "relative flex items-center h-10 rounded-lg border border-input bg-background px-3 text-sm focus-within:ring-2 focus-within:ring-ring/30",
        disabled && "opacity-60 cursor-not-allowed",
        className
      )}
      onClick={() => {
        if (disabled) return;
        const el = inputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
        if (el?.showPicker) {
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        } else {
          el?.focus();
        }
      }}
      title={title}
    >
      <span className="flex-1 font-mono text-sm tabular-nums text-foreground whitespace-nowrap select-none">
        {effectiveVal ? formatDate(effectiveVal) : "DD/MM/YY"}
      </span>
      <Calendar className="h-4 w-4 text-muted-foreground shrink-0 ml-2 pointer-events-none" />
      <input
        ref={inputRef}
        name={name}
        type="date"
        required={required}
        disabled={disabled}
        value={effectiveVal}
        onChange={(e) => {
          const next = e.target.value;
          if (value === undefined) setUncontrolledVal(next);
          onChange?.(next);
        }}
        aria-label={title ?? "Tanggal DD/MM/YY"}
        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer disabled:cursor-not-allowed"
      />
    </div>
  );
}

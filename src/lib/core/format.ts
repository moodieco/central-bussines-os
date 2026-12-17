export function formatIDR(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  const sign = safe < 0 ? "-" : "";
  const formatted = new Intl.NumberFormat("id-ID", {
    maximumFractionDigits: 0,
  }).format(Math.abs(safe));
  // Use non-breaking space between Rp and digits so currency prefix never wraps onto its own line
  return `${sign}Rp\u00A0${formatted}`;
}

/**
 * Standardized platform date format: DD/MM/YY
 * Respects company configured timezone (default: Asia/Jakarta).
 */
export function formatDate(
  value: string | Date | null | undefined,
  timeZone = "Asia/Jakarta"
): string {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    }).formatToParts(date);

    const d = parts.find((p) => p.type === "day")?.value ?? "00";
    const m = parts.find((p) => p.type === "month")?.value ?? "00";
    const y = parts.find((p) => p.type === "year")?.value ?? "00";
    return `${d}/${m}/${y}`;
  } catch {
    const d = String(date.getDate()).padStart(2, "0");
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const y = String(date.getFullYear()).slice(-2);
    return `${d}/${m}/${y}`;
  }
}

/**
 * Standardized platform date-time format: DD/MM/YY HH:mm
 */
export function formatDateTime(
  value: string | Date | null | undefined,
  timeZone = "Asia/Jakarta"
): string {
  if (!value) return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  const datePart = formatDate(date, timeZone);
  try {
    const timePart = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
    return `${datePart} ${timePart}`;
  } catch {
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    return `${datePart} ${hh}:${mm}`;
  }
}

/**
 * Neutralize spreadsheet CSV formula injection (=, +, -, @, tab, CR) on untrusted strings
 * while keeping pure numeric strings intact.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const isPureNumber = /^-?\d+(\.\d+)?$/.test(raw.trim());
  const neutralized =
    !isPureNumber && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

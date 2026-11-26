export interface CachedSkuInfo {
  id: string;
  sku: string;
  product_name: string;
  color: string;
  size: string;
  available_qty: number;
}

export const SAME_SKU_COOLDOWN_MS = 1200;

export class FrameDeduplicator {
  private lastSku: string | null = null;
  private lastTime = 0;

  shouldAccept(rawCode: string, now = Date.now()): boolean {
    const normalized = normalizeScannedSku(rawCode);
    if (!normalized) return false;

    if (
      this.lastSku === normalized &&
      now - this.lastTime < SAME_SKU_COOLDOWN_MS
    ) {
      return false;
    }

    this.lastSku = normalized;
    this.lastTime = now;
    return true;
  }

  reset() {
    this.lastSku = null;
    this.lastTime = 0;
  }
}

export function normalizeScannedSku(rawCode: string): string {
  const trimmed = rawCode.trim();
  if (!trimmed) return "";
  // Support both "TS-BLK-L" and legacy "SKU:TS-BLK-L"
  const withoutPrefix = trimmed.toUpperCase().startsWith("SKU:")
    ? trimmed.slice(4)
    : trimmed;
  return withoutPrefix.trim().toUpperCase();
}

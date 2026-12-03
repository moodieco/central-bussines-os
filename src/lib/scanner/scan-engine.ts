export interface CachedSkuInfo {
  id: string;
  sku: string;
  product_name: string;
  color: string;
  size: string;
  available_qty: number;
}

export const SAME_SKU_COOLDOWN_MS = 2000;

export class FrameDeduplicator {
  private lastSeenBySku = new Map<string, number>();

  shouldAccept(rawCode: string, now = Date.now()): boolean {
    const normalized = normalizeScannedSku(rawCode);
    if (!normalized) return false;

    const lastTime = this.lastSeenBySku.get(normalized);
    if (lastTime !== undefined && now - lastTime < SAME_SKU_COOLDOWN_MS) {
      return false;
    }

    this.lastSeenBySku.set(normalized, now);
    return true;
  }

  reset() {
    this.lastSeenBySku.clear();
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

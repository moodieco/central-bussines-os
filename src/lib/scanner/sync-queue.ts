export type LocalEventStatus = "pending" | "synced" | "rejected";

export interface QueuedScanEvent {
  event_id: string;
  session_id: string;
  sku: string;
  product_name: string;
  variant_label: string;
  scanned_at: string;
  device_info: string;
  status: LocalEventStatus;
  rejection_reason?: string;
  stock_after?: number;
  retries: number;
}

const STORAGE_KEY = "wh_os_scan_queue_v1";

export function loadScanQueue(): QueuedScanEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as QueuedScanEvent[]) : [];
  } catch {
    return [];
  }
}

export function saveScanQueue(events: QueuedScanEvent[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  } catch {
    // Ignore quota exceeded
  }
}

export async function sendScanEventToServer(
  event: QueuedScanEvent
): Promise<{
  ok: boolean;
  networkError?: boolean;
  reason?: string;
  stock_after?: number;
}> {
  try {
    const res = await fetch("/api/outbound/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_id: event.event_id,
        session_id: event.session_id,
        sku: event.sku,
        scanned_at: event.scanned_at,
        device_info: event.device_info,
      }),
    });

    if (!res.ok) {
      return { ok: false, networkError: res.status >= 500 };
    }

    const data = await res.json();
    return {
      ok: Boolean(data.ok),
      reason: data.reason,
      stock_after: data.stock_after,
    };
  } catch {
    return { ok: false, networkError: true };
  }
}

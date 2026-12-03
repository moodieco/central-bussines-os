"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CameraOff,
  CheckCircle2,
  History,
  Keyboard,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import { playScanFeedback, unlockScanFeedback } from "@/lib/scanner/audio";
import {
  FrameDeduplicator,
  normalizeScannedSku,
  type CachedSkuInfo,
} from "@/lib/scanner/scan-engine";
import {
  loadScanQueue,
  saveScanQueue,
  sendScanEventToServer,
  type QueuedScanEvent,
} from "@/lib/scanner/sync-queue";

interface OutboundSession {
  id: string;
  session_code: string;
  destination: string | null;
  status: "active" | "completed" | "exception";
  total_scanned: number;
  started_at: string;
}

interface FlashBanner {
  type: "success" | "error";
  title: string;
  subtitle: string;
}

export function QuickOutboundScanner({
  skuCatalog,
  initialActiveSession,
}: {
  skuCatalog: CachedSkuInfo[];
  initialActiveSession: OutboundSession | null;
}) {
  const [session, setSession] = useState<OutboundSession | null>(
    initialActiveSession
  );
  const [destination, setDestination] = useState("");
  const [startingSession, setStartingSession] = useState(false);
  const [closingSession, setClosingSession] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualSku, setManualSku] = useState("");
  const [flash, setFlash] = useState<FlashBanner | null>(null);
  const [queue, setQueue] = useState<QueuedScanEvent[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [undoTarget, setUndoTarget] = useState<{
    sku: string;
    product_name: string;
  } | null>(null);
  const [undoing, setUndoing] = useState(false);

  const scannerRef = useRef<unknown>(null);
  const startingCameraRef = useRef(false);
  const dedupRef = useRef(new FrameDeduplicator());
  const syncingRef = useRef(false);

  const skuMap = useMemo(() => {
    const map = new Map<string, CachedSkuInfo>();
    for (const item of skuCatalog) {
      map.set(item.sku.toUpperCase(), item);
    }
    return map;
  }, [skuCatalog]);

  // Load persisted queue & monitor online status
  useEffect(() => {
    setQueue(loadScanQueue());
    setIsOnline(navigator.onLine);

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  // Persist queue whenever it changes
  useEffect(() => {
    saveScanQueue(queue);
  }, [queue]);

  // Background sync worker
  const flushPendingQueue = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine) return;
    const current = loadScanQueue();
    const pendingItems = current.filter((e) => e.status === "pending");
    if (pendingItems.length === 0) return;

    syncingRef.current = true;
    try {
      for (const item of pendingItems) {
        const result = await sendScanEventToServer(item);
        if (result.networkError) {
          break; // Stop until network recovers
        }

        setQueue((prev) =>
          prev.map((q) => {
            if (q.event_id !== item.event_id) return q;
            if (result.ok) {
              return {
                ...q,
                status: "synced",
                stock_after: result.stock_after,
              };
            }
            return {
              ...q,
              status: "rejected",
              rejection_reason: result.reason ?? "Ditolak server",
            };
          })
        );

        if (!result.ok) {
          playScanFeedback("error");
          setFlash({
            type: "error",
            title: `Ditolak: ${item.sku}`,
            subtitle: result.reason ?? "Stok tidak mencukupi",
          });
        }
      }
    } finally {
      syncingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (queue.some((e) => e.status === "pending")) {
      const timer = setInterval(() => {
        flushPendingQueue();
      }, 3500);
      return () => clearInterval(timer);
    }
  }, [flushPendingQueue, queue]);

  const handleDetectedCode = useCallback(
    (rawCode: string) => {
      if (!session) return;
      if (!dedupRef.current.shouldAccept(rawCode)) return;

      const sku = normalizeScannedSku(rawCode);
      const cached = skuMap.get(sku);

      if (!cached) {
        playScanFeedback("error");
        setFlash({
          type: "error",
          title: "SKU Tidak Dikenal",
          subtitle: `Kode "${sku}" tidak terdaftar atau nonaktif`,
        });
        return;
      }

      playScanFeedback("success");
      const newEvent: QueuedScanEvent = {
        event_id: crypto.randomUUID(),
        session_id: session.id,
        sku: cached.sku,
        product_name: cached.product_name,
        variant_label: `${cached.color} · ${cached.size}`,
        scanned_at: new Date().toISOString(),
        device_info:
          typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 120) : "Web",
        status: "pending",
        retries: 0,
      };

      setFlash({
        type: "success",
        title: `+1 · ${cached.product_name} (${cached.color} · ${cached.size})`,
        subtitle: `${cached.sku} · Mengirim ke server...`,
      });

      setQueue((prev) => [newEvent, ...prev]);

      // Trigger immediate non-blocking sync
      setTimeout(() => {
        flushPendingQueue();
      }, 20);
    },
    [session, skuMap, flushPendingQueue]
  );

  async function startCamera() {
    if (startingCameraRef.current) return;
    startingCameraRef.current = true;
    setCameraError(null);
    unlockScanFeedback();

    try {
      await stopCamera();

      const viewport = document.getElementById("qr-reader-viewport");
      if (viewport) {
        viewport.innerHTML = "";
      }

      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
      const qr = new Html5Qrcode("qr-reader-viewport", {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      scannerRef.current = qr;
      setCameraActive(true);

      await qr.start(
        { facingMode: "environment" },
        {
          fps: 10,  // Reduced from 15 to save CPU on mobile
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1,
        },
        (decodedText) => {
          handleDetectedCode(decodedText);
        },
        () => {}
      );
    } catch {
      setCameraActive(false);
      setCameraError(
        "Tidak dapat mengakses kamera. Pastikan izin kamera aktif atau gunakan HTTPS."
      );
    } finally {
      startingCameraRef.current = false;
    }
  }

  async function stopCamera() {
    const qr = scannerRef.current as {
      stop?: () => Promise<void>;
      clear?: () => void;
    } | null;
    if (qr?.stop) {
      await qr.stop().catch(() => {});
      try {
        qr.clear?.();
      } catch {
        // Ignore clear errors if DOM already unmounted
      }
    }
    const viewport = document.getElementById("qr-reader-viewport");
    if (viewport) {
      viewport.innerHTML = "";
    }
    scannerRef.current = null;
    setCameraActive(false);
    dedupRef.current.reset();
  }

  useEffect(() => {
    return () => {
      const qr = scannerRef.current as { stop?: () => Promise<void> } | null;
      if (qr?.stop) {
        qr.stop().catch(() => {});
      }
    };
  }, []);

  async function handleStartSession() {
    setStartingSession(true);
    try {
      const res = await fetch("/api/outbound/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destination: destination || null }),
      });
      if (res.ok) {
        const json = await res.json();
        setSession(json.session);
        setDestination("");
      }
    } finally {
      setStartingSession(false);
    }
  }

  async function handleCloseSession() {
    if (!session) return;
    setClosingSession(true);
    try {
      await stopCamera();
      await flushPendingQueue();
      const res = await fetch(`/api/outbound/sessions/${session.id}/close`, {
        method: "POST",
      });
      if (res.ok) {
        setSession(null);
        setQueue((prev) => prev.filter((q) => q.session_id !== session.id));
        setFlash(null);
      }
    } finally {
      setClosingSession(false);
    }
  }

  async function handleConfirmUndo() {
    if (!session || !undoTarget || undoing) return;
    setUndoing(true);

    try {
      // Check if there is an unsynced pending event for this SKU first
      const pendingIndex = queue.findIndex(
        (q) =>
          q.session_id === session.id &&
          q.sku === undoTarget.sku &&
          q.status === "pending"
      );

      if (pendingIndex !== -1) {
        setQueue((prev) => prev.filter((_, idx) => idx !== pendingIndex));
        playScanFeedback("success");
        setFlash({
          type: "success",
          title: `Undo -1 · ${undoTarget.product_name}`,
          subtitle: `${undoTarget.sku} dibatalkan dari antrean sebelum sync`,
        });
        setUndoTarget(null);
        return;
      }

      const res = await fetch("/api/outbound/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: session.id,
          sku: undoTarget.sku,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        playScanFeedback("error");
        setFlash({
          type: "error",
          title: `Gagal Undo: ${undoTarget.sku}`,
          subtitle: json.error ?? "Gagal membatalkan scan",
        });
        setUndoTarget(null);
        return;
      }

      // Remove one synced event for this SKU from local session summary
      setQueue((prev) => {
        const idx = prev.findIndex(
          (q) =>
            q.session_id === session.id &&
            q.sku === undoTarget.sku &&
            q.status === "synced"
        );
        if (idx === -1) return prev;
        return prev.filter((_, i) => i !== idx);
      });

      playScanFeedback("success");
      setFlash({
        type: "success",
        title: `Undo -1 · ${undoTarget.product_name}`,
        subtitle: `${undoTarget.sku} · Stok dikembalikan +1 (Sisa stok: ${json.stock_after ?? "-"})`,
      });
      setUndoTarget(null);
    } catch {
      playScanFeedback("error");
      setFlash({
        type: "error",
        title: `Gagal Undo: ${undoTarget.sku}`,
        subtitle: "Koneksi bermasalah. Coba lagi saat online.",
      });
      setUndoTarget(null);
    } finally {
      setUndoing(false);
    }
  }

  const sessionEvents = useMemo(
    () => (session ? queue.filter((q) => q.session_id === session.id) : []),
    [queue, session]
  );

  const acceptedEvents = sessionEvents.filter((e) => e.status !== "rejected");
  const pendingCount = sessionEvents.filter((e) => e.status === "pending").length;
  const rejectedCount = sessionEvents.filter((e) => e.status === "rejected").length;

  const summaryBySku = useMemo(() => {
    const map = new Map<
      string,
      { sku: string; product_name: string; count: number; latest_stock?: number }
    >();
    for (const ev of acceptedEvents) {
      const existing = map.get(ev.sku);
      if (existing) {
        existing.count += 1;
        if (ev.stock_after !== undefined && existing.latest_stock === undefined) {
          existing.latest_stock = ev.stock_after;
        }
      } else {
        map.set(ev.sku, {
          sku: ev.sku,
          product_name: ev.product_name,
          count: 1,
          latest_stock: ev.stock_after,
        });
      }
    }
    return Array.from(map.values());
  }, [acceptedEvents]);

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Quick Outbound
          </h1>
          <p className="text-xs text-slate-500">
            Scan QR produk satu per satu · 1 scan = 1 pcs keluar
          </p>
        </div>
        <Link
          href="/stock-out/sessions"
          className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
        >
          <History className="h-3.5 w-3.5" />
          Sesi
        </Link>
      </div>

      {/* Connection & Sync Bar */}
      <div className="flex items-center justify-between rounded-xl bg-white border border-slate-200 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
              <Wifi className="h-3.5 w-3.5" />
              Connected
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
              <WifiOff className="h-3.5 w-3.5" />
              Offline Queue
            </span>
          )}
          <span className="text-slate-400">·</span>
          <span className="text-slate-600">
            {pendingCount > 0 ? `${pendingCount} Pending Sync` : "All Synced"}
          </span>
          {rejectedCount > 0 && (
            <>
              <span className="text-slate-400">·</span>
              <span className="text-red-600 font-medium">
                {rejectedCount} Rejected
              </span>
            </>
          )}
        </div>
        {pendingCount > 0 && (
          <button
            onClick={() => flushPendingQueue()}
            className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 font-medium"
          >
            <RefreshCw className="h-3 w-3" />
            Sync
          </button>
        )}
      </div>

      {/* No Active Session State */}
      {!session ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            Mulai Sesi Outbound Baru
          </h2>
          <p className="text-sm text-slate-500">
            Sesi mengelompokkan aktivitas pengeluaran barang untuk audit. Stok
            langsung berkurang setiap kali QR berhasil di-scan.
          </p>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Tujuan / Keterangan (opsional)
            </label>
            <input
              type="text"
              placeholder="Contoh: Packing Shopee Batch Pagi / Campaign"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            onClick={handleStartSession}
            disabled={startingSession}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white py-3 text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            {startingSession ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Mulai Sesi &amp; Siapkan Scanner
          </button>
        </div>
      ) : (
        <>
          {/* Active Session Info */}
          <div className="bg-slate-900 text-white rounded-xl p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                Sesi Aktif
              </p>
              <p className="font-mono text-sm font-bold">
                {session.session_code}
              </p>
              {session.destination && (
                <p className="text-xs text-slate-300 mt-0.5">
                  {session.destination}
                </p>
              )}
            </div>
            <button
              onClick={handleCloseSession}
              disabled={closingSession}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-medium"
            >
              <Square className="h-3.5 w-3.5" />
              {closingSession ? "Menutup..." : "Tutup Sesi"}
            </button>
          </div>

          {/* Camera Viewport */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div
              id="qr-reader-viewport"
              className={`w-full overflow-hidden rounded-xl bg-slate-950 ${
                cameraActive ? "h-[320px]" : "hidden"
              }`}
            />

            {!cameraActive ? (
              <button
                onClick={startCamera}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 text-white py-4 text-base font-semibold hover:bg-emerald-700 transition-colors"
              >
                <Camera className="h-5 w-5" />
                Start Scanning Camera
              </button>
            ) : (
              <button
                onClick={stopCamera}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-200 text-slate-700 py-2.5 text-sm font-medium hover:bg-slate-50"
              >
                <CameraOff className="h-4 w-4" />
                Stop Camera
              </button>
            )}

            {cameraError && (
              <p className="text-xs text-red-600 text-center">{cameraError}</p>
            )}

            {/* Manual SKU Fallback */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualSku.trim()) {
                  dedupRef.current.reset();
                  handleDetectedCode(manualSku);
                  setManualSku("");
                }
              }}
              className="flex gap-2 pt-1"
            >
              <div className="relative flex-1">
                <Keyboard className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Input SKU manual (Enter untuk +1)..."
                  value={manualSku}
                  onChange={(e) => setManualSku(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-medium hover:bg-slate-200"
              >
                Scan +1
              </button>
            </form>
          </div>

          {/* Instant Feedback Banner */}
          {flash && (
            <div
              className={`rounded-xl p-4 border flex items-start gap-3 transition-all ${
                flash.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-red-50 border-red-200 text-red-900"
              }`}
            >
              {flash.type === "success" ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-sm font-semibold">{flash.title}</p>
                <p className="text-xs opacity-80 mt-0.5">{flash.subtitle}</p>
              </div>
            </div>
          )}

          {/* Session KPI */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Total Scanned</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">
                {acceptedEvents.length} pcs
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs text-slate-500">Unique SKU</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">
                {summaryBySku.length}
              </p>
            </div>
          </div>

          {/* Session Summary */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Session Summary
              </h3>
            </div>
            {summaryBySku.length === 0 ? (
              <p className="p-5 text-center text-xs text-slate-500">
                Belum ada barang yang dipindai pada sesi ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {summaryBySku.map((s) => (
                  <div
                    key={s.sku}
                    className="px-4 py-3 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {s.sku}
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.product_name}
                        {s.latest_stock !== undefined
                          ? ` · Sisa stok: ${s.latest_stock}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-bold text-slate-900">
                        {s.count} pcs
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setUndoTarget({
                            sku: s.sku,
                            product_name: s.product_name,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 transition-colors"
                      >
                        <RotateCcw className="h-3 w-3" />
                        -1
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Undo Confirmation Modal */}
          {undoTarget && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4">
              <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-lg p-5 space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Konfirmasi Undo Scan (-1)
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Kurangi 1 pcs untuk{" "}
                    <strong className="font-mono text-slate-900">
                      {undoTarget.sku}
                    </strong>{" "}
                    ({undoTarget.product_name})? Stok di database akan langsung
                    dikembalikan +1 secara realtime.
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={undoing}
                    onClick={() => setUndoTarget(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={undoing}
                    onClick={handleConfirmUndo}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {undoing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Ya, Kurangi (-1)
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

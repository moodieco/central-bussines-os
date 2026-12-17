"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, ChevronDown, ChevronRight, Pencil, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { ConfirmActionDialog } from "@/components/kit/confirm-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/core/format";

interface FabricRow {
  id: string;
  fabric_code: string;
  name: string;
  fabric_type: string;
  color: string;
  unit: string;
  min_stock_threshold: number;
  fabric_balances: {
    available_qty: number;
    reserved_qty: number;
    in_vendor_qty: number;
    consumed_qty: number;
    waste_qty: number;
  } | null;
}

interface MovementRow {
  id: string;
  movement_code: string;
  movement_type: string;
  qty_delta: number;
  bucket_from: string | null;
  bucket_to: string | null;
  notes: string | null;
  created_at: string;
  fabric_items: { fabric_code: string; name: string; color: string; unit: string } | null;
}

interface FabricGroup {
  key: string;
  name: string;
  fabric_type: string;
  unit: string;
  totalAvailable: number;
  items: FabricRow[];
}

export default function FabricInventoryPage() {
  const [fabrics, setFabrics] = useState<FabricRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [confirmArchive, setConfirmArchive] = useState<
    | { kind: "item"; fabricId: string; label: string }
    | { kind: "group"; name: string; fabric_type: string }
    | { kind: "adjust" }
    | null
  >(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState({
    name: "",
    unit: "yard",
    fabric_type: "",
    min_stock_threshold: "",
  });
  const [colors, setColors] = useState<string[]>([""]);

  const [editingGroup, setEditingGroup] = useState<FabricGroup | null>(null);
  const [newEditColors, setNewEditColors] = useState<string[]>([""]);

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjForm, setAdjForm] = useState({
    fabric_id: "",
    quantity: "",
    notes: "",
  });

  async function load() {
    setLoading(true);
    const res = await fetch("/api/production/fabrics");
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal memuat inventori kain");
    else {
      setFabrics(json.fabrics ?? []);
      setMovements(json.movements ?? []);
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  const groupedFabrics = useMemo<FabricGroup[]>(() => {
    const map = new Map<string, FabricGroup>();
    for (const f of fabrics) {
      const k = `${f.name}__${f.fabric_type}`;
      const bal = Array.isArray(f.fabric_balances) ? f.fabric_balances[0] : f.fabric_balances;
      const avail = Number(bal?.available_qty ?? 0);
      const cur = map.get(k) ?? {
        key: k,
        name: f.name,
        fabric_type: f.fabric_type,
        unit: f.unit,
        totalAvailable: 0,
        items: [],
      };
      cur.totalAvailable += avail;
      cur.items.push(f);
      map.set(k, cur);
    }
    return Array.from(map.values());
  }, [fabrics]);

  function toggleGroup(k: string) {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const cleanColors = colors.map((c) => c.trim()).filter(Boolean);
    if (cleanColors.length === 0) {
      setError("Masukkan minimal 1 warna kain.");
      return;
    }

    const res = await fetch("/api/production/fabrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        fabric_type: form.fabric_type,
        unit: form.unit,
        min_stock_threshold: Number(form.min_stock_threshold || 0),
        colors: cleanColors,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Gagal menambah jenis kain");
      return;
    }
    setMsg(`${cleanColors.length} varian warna untuk ${form.name} berhasil disimpan.`);
    setForm({ name: "", unit: "yard", fabric_type: "", min_stock_threshold: "" });
    setColors([""]);
    setShowAddModal(false);
    await load();
  }

  async function handleAddEditColors(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGroup) return;
    setError(null);
    const cleanColors = newEditColors.map((c) => c.trim()).filter(Boolean);
    if (cleanColors.length === 0) return;

    const res = await fetch("/api/production/fabrics", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "add_colors",
        name: editingGroup.name,
        fabric_type: editingGroup.fabric_type,
        unit: editingGroup.unit,
        colors: cleanColors,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Gagal menambah warna kain");
      return;
    }
    setMsg(`Warna baru ditambahkan ke ${editingGroup.name}.`);
    setNewEditColors([""]);
    setEditingGroup(null);
    await load();
  }

  function handleArchiveItem(fabricId: string, label: string) {
    setConfirmArchive({ kind: "item", fabricId, label });
  }

  function handleArchiveGroup(grp: FabricGroup) {
    setConfirmArchive({ kind: "group", name: grp.name, fabric_type: grp.fabric_type });
  }

  function handleAdjustFabric(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    const qty = Number(adjForm.quantity);
    if (!adjForm.fabric_id || !Number.isFinite(qty) || qty === 0) {
      setError("Pilih kain dan masukkan jumlah selisih (+/-) bukan 0.");
      return;
    }
    if (adjForm.notes.trim().length < 2) {
      setError("Alasan adjustment kain wajib diisi.");
      return;
    }
    setConfirmArchive({ kind: "adjust" });
  }

  async function executeConfirmFabricAction() {
    if (!confirmArchive) return;
    const act = confirmArchive;
    setConfirmArchive(null);
    setError(null);

    if (act.kind === "item") {
      const res = await fetch("/api/production/fabrics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "archive_item", fabric_id: act.fabricId }),
      });
      const json = await res.json();
      if (!res.ok) setError(json.error ?? "Gagal mengarsipkan warna kain");
      else {
        setMsg(`Warna ${act.label} diarsipkan.`);
        setEditingGroup(null);
        await load();
      }
      return;
    }

    if (act.kind === "group") {
      const res = await fetch("/api/production/fabrics", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive_group",
          name: act.name,
          fabric_type: act.fabric_type,
        }),
      });
      const json = await res.json();
      if (!res.ok) setError(json.error ?? "Gagal mengarsipkan jenis kain");
      else {
        setMsg(`Jenis kain ${act.name} diarsipkan.`);
        setEditingGroup(null);
        await load();
      }
      return;
    }

    const qty = Number(adjForm.quantity);
    const res = await fetch("/api/production/fabrics", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "adjust_available",
        fabric_id: adjForm.fabric_id,
        quantity: qty,
        notes: adjForm.notes.trim(),
      }),
    });
    const json = await res.json();
    if (!res.ok) setError(json.error ?? "Gagal melakukan adjustment kain");
    else {
      setMsg("Adjustment stok kain berhasil dicatat.");
      setAdjForm({ fabric_id: "", quantity: "", notes: "" });
      setShowAdjustModal(false);
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Fabric Inventory"
          description="Master bahan baku kain dengan tampilan grup per jenis, edit varian warna, arsip, serta adjustment stok."
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowAdjustModal(true)}>
            <SlidersHorizontal className="h-4 w-4 mr-1.5" /> Fabric Adjustment
          </Button>
          <Button onClick={() => setShowAddModal(true)}>
            <Plus className="h-4 w-4 mr-1.5" /> Tambah Kain
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600">{error}</div>
      )}
      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-700">{msg}</div>
      )}

      {/* Full-width Product-style Grouped Expandable Fabric Inventory */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Persediaan Bahan Baku ({groupedFabrics.length} Jenis)</CardTitle>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExpandedGroups(new Set(groupedFabrics.map((g) => g.key)))}
            >
              Expand All
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setExpandedGroups(new Set())}>
              Minimize All
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat data kain...</p>
          ) : groupedFabrics.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada master kain. Klik &ldquo;Tambah Kain&rdquo; untuk memulai.</p>
          ) : (
            groupedFabrics.map((grp) => {
              const isOpen = expandedGroups.has(grp.key);
              return (
                <div key={grp.key} className="rounded-xl border border-border overflow-hidden bg-card">
                  <div className="px-4 py-3 flex items-center justify-between gap-3 bg-muted/30 hover:bg-muted/50 transition-colors">
                    <button
                      type="button"
                      onClick={() => toggleGroup(grp.key)}
                      className="flex items-center gap-2 flex-1 text-left"
                    >
                      {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      <div>
                        <p className="font-semibold text-sm text-foreground">{grp.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {grp.fabric_type} · {grp.items.length} warna ({grp.unit})
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="font-mono text-emerald-600">
                        Tersedia: {grp.totalAvailable.toLocaleString("id-ID")} {grp.unit}
                      </Badge>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingGroup(grp);
                          setNewEditColors([""]);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                      </Button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="overflow-x-auto border-t border-border/70">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground bg-muted/10">
                            <th className="py-2 px-3 text-center">Kode &amp; Warna</th>
                            <th className="py-2 px-2 text-center">Available</th>
                            <th className="py-2 px-2 text-center">Reserved</th>
                            <th className="py-2 px-2 text-center">In Vendor</th>
                            <th className="py-2 px-2 text-center">Consumed</th>
                            <th className="py-2 px-2 text-center">Waste</th>
                          </tr>
                        </thead>
                        <tbody>
                          {grp.items.map((f) => {
                            const b = Array.isArray(f.fabric_balances) ? f.fabric_balances[0] : f.fabric_balances;
                            return (
                              <tr key={f.id} className="border-b border-border/50 last:border-b-0">
                                <td className="py-2 px-3 text-center">
                                  <span className="font-semibold">{f.color}</span>{" "}
                                  <span className="font-mono text-muted-foreground">({f.fabric_code})</span>
                                </td>
                                <td className="py-2 px-2 text-center font-semibold text-emerald-600 tabular-nums">
                                  {Number(b?.available_qty ?? 0).toLocaleString("id-ID")}
                                </td>
                                <td className="py-2 px-2 text-center tabular-nums">
                                  {Number(b?.reserved_qty ?? 0).toLocaleString("id-ID")}
                                </td>
                                <td className="py-2 px-2 text-center font-semibold text-amber-600 tabular-nums">
                                  {Number(b?.in_vendor_qty ?? 0).toLocaleString("id-ID")}
                                </td>
                                <td className="py-2 px-2 text-center tabular-nums">
                                  {Number(b?.consumed_qty ?? 0).toLocaleString("id-ID")}
                                </td>
                                <td className="py-2 px-2 text-center text-rose-600 tabular-nums">
                                  {Number(b?.waste_qty ?? 0).toLocaleString("id-ID")}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audit Trail Pergerakan &amp; Adjustment Kain</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {movements.length === 0 ? (
            <p className="text-xs text-muted-foreground">Belum ada pergerakan kain.</p>
          ) : (
            movements.slice(0, 30).map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-muted/30 border border-border/50 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{m.movement_type}</Badge>
                  <span className="font-semibold">{m.fabric_items?.name ?? "-"} ({m.fabric_items?.color ?? "-"})</span>
                  <span className="text-muted-foreground">
                    {m.bucket_from} → {m.bucket_to}
                  </span>
                  {m.notes && <span className="text-muted-foreground italic">· {m.notes}</span>}
                </div>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="font-semibold">
                    {Number(m.qty_delta) > 0 ? `+${Number(m.qty_delta).toLocaleString("id-ID")}` : Number(m.qty_delta).toLocaleString("id-ID")}{" "}
                    {m.fabric_items?.unit ?? ""}
                  </span>
                  <span className="text-muted-foreground">{formatDateTime(m.created_at)}</span>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Modal Tambah Master Kain */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-2xl bg-card border border-border p-5 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Tambah Master Kain</h3>
              <button type="button" onClick={() => setShowAddModal(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <div className="grid grid-cols-12 gap-2">
              <input
                required
                placeholder="Nama Bahan *"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="col-span-8 h-9 rounded-lg border border-border bg-background px-3 text-sm"
              />
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="col-span-4 h-9 rounded-lg border border-border bg-background px-2 text-xs"
              >
                <option value="yard">yard</option>
                <option value="meter">meter</option>
                <option value="cm">cm</option>
              </select>
            </div>
            <div className="grid grid-cols-12 gap-2">
              <input
                required
                placeholder="Jenis Kain *"
                value={form.fabric_type}
                onChange={(e) => setForm({ ...form, fabric_type: e.target.value })}
                className="col-span-7 h-9 rounded-lg border border-border bg-background px-3 text-sm"
              />
              <input
                type="number"
                min={0}
                placeholder="Min Threshold"
                value={form.min_stock_threshold}
                onChange={(e) => setForm({ ...form, min_stock_threshold: e.target.value })}
                className="col-span-5 h-9 rounded-lg border border-border bg-background px-3 text-sm"
              />
            </div>
            <div className="space-y-2 border border-border rounded-xl p-2.5 bg-muted/20 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Varian Warna ({colors.length})</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setColors((prev) => [...prev, ""])}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Tambah Warna
                </Button>
              </div>
              {colors.map((c, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    required
                    placeholder={`Warna ${idx + 1}`}
                    value={c}
                    onChange={(e) => {
                      const val = e.target.value;
                      setColors((prev) => prev.map((x, i) => (i === idx ? val : x)));
                    }}
                    className="flex-1 h-8 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                  {colors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setColors((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-500 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>Batal</Button>
              <Button type="submit">Simpan Kain</Button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edit Fabric Group (Tambah Warna / Archive) */}
      {editingGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-card border border-border p-5 space-y-4 text-xs shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base">Edit Kain: {editingGroup.name}</h3>
                <p className="text-muted-foreground">{editingGroup.fabric_type} ({editingGroup.unit})</p>
              </div>
              <button type="button" onClick={() => setEditingGroup(null)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="font-semibold block">Warna Saat Ini ({editingGroup.items.length})</span>
              {editingGroup.items.map((f) => (
                <div key={f.id} className="flex items-center justify-between p-2 rounded-lg border border-border/70 bg-muted/20">
                  <span>
                    <strong>{f.color}</strong> <span className="font-mono text-muted-foreground">({f.fabric_code})</span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-rose-600 h-7"
                    onClick={() => handleArchiveItem(f.id, `${f.name} (${f.color})`)}
                  >
                    <Archive className="h-3.5 w-3.5 mr-1" /> Arsipkan
                  </Button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddEditColors} className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Tambah Warna Baru</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setNewEditColors((prev) => [...prev, ""])}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Baris Warna
                </Button>
              </div>
              {newEditColors.map((c, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <input
                    placeholder="Nama warna baru..."
                    value={c}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewEditColors((prev) => prev.map((x, i) => (i === idx ? val : x)));
                    }}
                    className="flex-1 h-8 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                  {newEditColors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setNewEditColors((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-500 p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => handleArchiveGroup(editingGroup)}
                >
                  <Archive className="h-3.5 w-3.5 mr-1" /> Arsipkan Jenis Kain Ini
                </Button>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => setEditingGroup(null)}>Tutup</Button>
                  <Button type="submit">Simpan Warna Baru</Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Fabric Adjustment */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleAdjustFabric} className="w-full max-w-md rounded-2xl bg-card border border-border p-5 space-y-3 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Fabric Adjustment</h3>
              <button type="button" onClick={() => setShowAdjustModal(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <p className="text-muted-foreground">
              Gunakan nilai positif untuk menambah atau negatif (mis. -5) untuk mengurangi stok tersedia.
            </p>
            <select
              required
              value={adjForm.fabric_id}
              onChange={(e) => setAdjForm({ ...adjForm, fabric_id: e.target.value })}
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="">Pilih Kain &amp; Warna *</option>
              {fabrics.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.color}) — Stok: {Number((Array.isArray(f.fabric_balances) ? f.fabric_balances[0] : f.fabric_balances)?.available_qty ?? 0)} {f.unit}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="0.01"
              required
              placeholder="Selisih Qty (mis: 10 atau -5) *"
              value={adjForm.quantity}
              onChange={(e) => setAdjForm({ ...adjForm, quantity: e.target.value })}
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-sm"
            />
            <textarea
              required
              placeholder="Alasan adjustment stok kain *"
              value={adjForm.notes}
              onChange={(e) => setAdjForm({ ...adjForm, notes: e.target.value })}
              className="w-full rounded-lg border border-border bg-background p-2.5 min-h-[70px] text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowAdjustModal(false)}>Batal</Button>
              <Button type="submit">Simpan Adjustment</Button>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionDialog
        open={Boolean(confirmArchive)}
        onCancel={() => setConfirmArchive(null)}
        onConfirm={executeConfirmFabricAction}
        destructive={confirmArchive?.kind !== "adjust"}
        title={
          confirmArchive?.kind === "item"
            ? `Arsipkan Warna ${confirmArchive.label}?`
            : confirmArchive?.kind === "group"
            ? `Arsipkan Jenis Kain ${confirmArchive.name}?`
            : "Simpan Adjustment Stok Kain?"
        }
        description={
          confirmArchive?.kind === "adjust"
            ? `Sesuaikan stok tersedia sebesar ${adjForm.quantity} dengan catatan "${adjForm.notes}"?`
            : "Kain yang diarsipkan akan disembunyikan dari daftar pembelian dan produksi aktif."
        }
        confirmLabel={confirmArchive?.kind === "adjust" ? "Ya, Simpan Adjustment" : "Ya, Arsipkan"}
      />
    </div>
  );
}

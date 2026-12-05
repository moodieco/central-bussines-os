"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, RotateCcw, Trash2, X } from "lucide-react";
import { formatDate, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface VariantOption {
  id: string;
  sku: string;
  product_name: string;
  color: string;
  size: string;
  available_qty: number;
}

interface AccountOption {
  id: string;
  name: string;
}

interface SalesOrderRow {
  id: string;
  order_no: string;
  customer_name: string;
  channel: string;
  order_date: string;
  total_amount: number;
  discount_amount: number;
  payment_status: string;
  payment_method: string;
  order_status: string;
  sales_order_items?: Array<{
    sku: string;
    product_name: string;
    quantity: number;
    unit_price: number;
  }>;
}

export function SalesTransactionsManager({
  variants,
  accounts,
  orders,
  canCreate,
  canCancel,
  canDiscount,
  migrationReady,
}: {
  variants: VariantOption[];
  accounts: AccountOption[];
  orders: SalesOrderRow[];
  canCreate: boolean;
  canCancel: boolean;
  canDiscount: boolean;
  migrationReady: boolean;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState("");
  const [customerContact, setCustomerContact] = useState("");
  const [channel, setChannel] = useState<"LIVE" | "DIRECT" | "MARKETPLACE" | "OTHER">("LIVE");
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentStatus, setPaymentStatus] = useState<"PAID" | "UNPAID">("PAID");
  const [paymentMethod, setPaymentMethod] = useState("TRANSFER");
  const [paymentAccountId, setPaymentAccountId] = useState(accounts[0]?.id ?? "");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [items, setItems] = useState<Array<{ variant_id: string; quantity: number; unit_price: number }>>([
    { variant_id: variants[0]?.id ?? "", quantity: 1, unit_price: 0 },
  ]);

  const subtotal = items.reduce((s, i) => s + i.quantity * i.unit_price, 0);
  const totalAmount = Math.max(0, subtotal - (Number(discountAmount) || 0));

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const idemp = `SLS-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const res = await fetch("/api/sales/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_order",
        idempotency_key: idemp,
        customer_name: customerName,
        customer_contact: customerContact || null,
        channel,
        order_date: orderDate,
        discount_amount: canDiscount ? Number(discountAmount) || 0 : 0,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        payment_account_id: paymentStatus === "PAID" ? paymentAccountId || null : null,
        items,
      }),
    });
    const json = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok) {
      setError(json?.error ?? "Gagal membuat order penjualan");
      return;
    }
    setShowForm(false);
    setCustomerName("");
    setCustomerContact("");
    setDiscountAmount("0");
    setItems([{ variant_id: variants[0]?.id ?? "", quantity: 1, unit_price: 0 }]);
    router.refresh();
  }

  async function handleReturnOrCancel(orderId: string, action: "return_order" | "cancel_order") {
    const reason = prompt(
      action === "return_order"
        ? "Masukkan alasan retur penjualan:"
        : "Masukkan alasan pembatalan order:"
    );
    if (!reason || reason.trim().length < 2) return;

    const res = await fetch("/api/sales/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        sales_order_id: orderId,
        reason,
        restock: true,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      setError(json?.error ?? "Gagal memproses retur/batal");
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales Transactions"
        description="Buat order penjualan terintegrasi dengan stok Warehouse dan pendapatan/piutang Finance."
        actions={
          canCreate && migrationReady && variants.length > 0 ? (
            <Button size="sm" onClick={() => setShowForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Buat Sales Order
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {error}
        </div>
      )}

      {showForm && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Order Penjualan Baru</h2>
              <button type="button" onClick={() => setShowForm(false)}>
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Nama Customer
                </label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama Pembeli / Username"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Kontak (Opsional)
                </label>
                <input
                  value={customerContact}
                  onChange={(e) => setCustomerContact(e.target.value)}
                  placeholder="08xx / @username"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Channel
                </label>
                <select
                  value={channel}
                  onChange={(e) =>
                    setChannel(e.target.value as "LIVE" | "DIRECT" | "MARKETPLACE" | "OTHER")
                  }
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  <option value="LIVE">Live Streaming</option>
                  <option value="DIRECT">Direct / WhatsApp</option>
                  <option value="MARKETPLACE">Marketplace</option>
                  <option value="OTHER">Lainnya</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Tanggal Order
                </label>
                <input
                  type="date"
                  required
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">Item Produk &amp; SKU (Stok Warehouse)</span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    setItems([
                      ...items,
                      { variant_id: variants[0]?.id ?? "", quantity: 1, unit_price: 0 },
                    ])
                  }
                >
                  + Tambah Item
                </Button>
              </div>

              {items.map((it, idx) => {
                const v = variants.find((x) => x.id === it.variant_id);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-2.5 rounded-lg bg-muted/40 border border-border/70"
                  >
                    <select
                      value={it.variant_id}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].variant_id = e.target.value;
                        setItems(next);
                      }}
                      className="sm:col-span-6 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    >
                      {variants.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.sku} — {opt.product_name} ({opt.color}/{opt.size}) · Stok: {opt.available_qty}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={v?.available_qty ?? 999999}
                      value={it.quantity}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].quantity = Math.max(1, Number(e.target.value) || 1);
                        setItems(next);
                      }}
                      placeholder="Qty"
                      className="sm:col-span-2 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      value={it.unit_price}
                      onChange={(e) => {
                        const next = [...items];
                        next[idx].unit_price = Math.max(0, Number(e.target.value) || 0);
                        setItems(next);
                      }}
                      placeholder="Harga Satuan (Rp)"
                      className="sm:col-span-3 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
                    />
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        className="sm:col-span-1 text-destructive flex justify-center"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Status Pembayaran
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as "PAID" | "UNPAID")}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  <option value="PAID">Lunas (Masuk Kas/Bank)</option>
                  <option value="UNPAID">Belum Bayar (Piutang AR)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Metode
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                >
                  <option value="TRANSFER">Transfer</option>
                  <option value="QRIS">QRIS</option>
                  <option value="CASH">Cash</option>
                  <option value="COD">COD</option>
                </select>
              </div>
              {paymentStatus === "PAID" && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Akun Penerima (Finance)
                  </label>
                  <select
                    value={paymentAccountId}
                    onChange={(e) => setPaymentAccountId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {canDiscount && (
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">
                    Diskon (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/70">
              <div className="text-xs text-muted-foreground tabular-nums">
                Total Order: <strong className="text-sm text-foreground">{formatIDR(totalAmount)}</strong>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                  Batal
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? "Memproses..." : "Konfirmasi & Potong Stok"}
                </Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>No. Order</TableHead>
              <TableHead>Tanggal</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Channel</TableHead>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Pembayaran</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-10 text-center text-xs text-muted-foreground">
                  Belum ada transaksi penjualan.
                </TableCell>
              </TableRow>
            ) : (
              orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {o.order_no}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatDate(o.order_date)}
                  </TableCell>
                  <TableCell className="text-xs font-medium text-foreground">
                    {o.customer_name}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{o.channel}</Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {(o.sales_order_items ?? [])
                      .map((it) => `${it.sku} (${it.quantity})`)
                      .join(", ")}
                  </TableCell>
                  <TableCell className="text-right text-xs font-semibold tabular-nums">
                    {formatIDR(o.total_amount)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={o.payment_status === "PAID" ? "success" : "warning"}>
                      {o.payment_status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        o.order_status === "CONFIRMED"
                          ? "success"
                          : o.order_status === "RETURNED"
                            ? "warning"
                            : "destructive"
                      }
                    >
                      {o.order_status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap space-x-1.5">
                    {canCancel && o.order_status === "CONFIRMED" && (
                      <>
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleReturnOrCancel(o.id, "return_order")}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retur
                        </Button>
                        <Button
                          variant="destructive"
                          size="xs"
                          onClick={() => handleReturnOrCancel(o.id, "cancel_order")}
                        >
                          Batal
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}

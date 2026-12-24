"use client";

import { useState } from "react";
import Link from "next/link";
import { ArchiveRestore, ArrowLeft, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/core/format";

export interface ArchivedProductRow {
  id: string;
  product_code: string;
  name: string;
  category: string | null;
  archived_at?: string | null;
  archived_by_name?: string | null;
  variant_count: number;
  total_stock: number;
}

export function ArchivedProductsManager({
  initialProducts,
}: {
  initialProducts: ArchivedProductRow[];
}) {
  const [products, setProducts] = useState<ArchivedProductRow[]>(initialProducts);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ArchivedProductRow | null>(null);

  async function handleRestore(product: ArchivedProductRow) {
    setError(null);
    setBusyId(product.id);
    try {
      const res = await fetch("/api/products", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: product.id, action: "restore" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "Gagal memulihkan produk.");
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
    } finally {
      setBusyId(null);
    }
  }

  async function handlePermanentDelete(product: ArchivedProductRow) {
    setError(null);
    setBusyId(product.id);
    try {
      const res = await fetch(`/api/products?id=${encodeURIComponent(product.id)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error ?? "Gagal menghapus produk permanen.");
        setConfirmDelete(null);
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      setConfirmDelete(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Archived Products"
        description="Produk yang diarsipkan tidak muncul di daftar aktif, namun riwayat stok dan keuangannya tetap aman."
        actions={
          <Link
            href="/production/products"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Products &amp; SKU
          </Link>
        }
      />

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {error}
        </div>
      )}

      <Card className="overflow-hidden">
        {products.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            Tidak ada produk yang diarsipkan saat ini.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kode Produk</TableHead>
                <TableHead>Nama Produk</TableHead>
                <TableHead>Kategori</TableHead>
                <TableHead className="text-right">Varian / Stok</TableHead>
                <TableHead>Tanggal Arsip</TableHead>
                <TableHead>Diarsipkan Oleh</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {p.product_code}
                  </TableCell>
                  <TableCell className="font-medium text-foreground">
                    {p.name}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.category ?? "-"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-xs">
                    <Badge variant="secondary">{p.variant_count} SKU</Badge>{" "}
                    <span className="text-muted-foreground ml-1">
                      ({p.total_stock.toLocaleString("id-ID")} pcs)
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(p.archived_at)}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.archived_by_name ?? "-"}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap space-x-2">
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={busyId === p.id}
                      onClick={() => handleRestore(p)}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      Restore
                    </Button>
                    <Button
                      variant="destructive"
                      size="xs"
                      disabled={busyId === p.id}
                      onClick={() => setConfirmDelete(p)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus Permanen
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-semibold text-foreground">
              Konfirmasi Hapus Permanen
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Anda akan menghapus produk{" "}
              <strong className="text-foreground">
                {confirmDelete.name} ({confirmDelete.product_code})
              </strong>{" "}
              secara permanen. Jika produk ini pernah memiliki transaksi stok,
              batch valuasi, HPP, atau penjualan, penghapusan akan ditolak otomatis
              untuk menjaga integritas data historis.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmDelete(null)}
              >
                Batal
              </Button>
              <Button
                variant="destructive"
                size="sm"
                disabled={busyId === confirmDelete.id}
                onClick={() => handlePermanentDelete(confirmDelete)}
              >
                Ya, Hapus Permanen
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

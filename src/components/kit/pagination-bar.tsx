"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBarProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange?: (nextPage: number) => void;
  basePath?: string;
  disabled?: boolean;
}

export function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
  basePath,
  disabled = false,
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  const prevDisabled = page <= 1 || disabled;
  const nextDisabled = page >= totalPages || disabled;

  const getHref = (targetPage: number) =>
    basePath ? `${basePath}?page=${targetPage}` : undefined;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-border text-xs text-muted-foreground">
      <span className="tabular-nums">
        Menampilkan {start}–{end} dari {total.toLocaleString("id-ID")} data (Hal {page}/{totalPages})
      </span>
      <div className="flex items-center gap-2">
        {basePath && !prevDisabled ? (
          <Link
            href={getHref(page - 1)!}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted text-foreground"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </Link>
        ) : (
          <button
            type="button"
            disabled={prevDisabled}
            onClick={() => onPageChange?.(Math.max(1, page - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
        )}

        {basePath && !nextDisabled ? (
          <Link
            href={getHref(page + 1)!}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted text-foreground"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <button
            type="button"
            disabled={nextDisabled}
            onClick={() => onPageChange?.(Math.min(totalPages, page + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-border hover:bg-muted disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

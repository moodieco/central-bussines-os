"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface FilterableProductOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
}

export function SearchableProductFilter({
  options,
  selected,
  onChange,
  placeholder = "Cari produk, kode, atau SKU...",
  emptyText = "Tidak ada produk/SKU yang cocok.",
  className,
}: {
  options: FilterableProductOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  emptyText?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 30);
    return options
      .filter((o) => {
        const hay = `${o.label} ${o.sublabel ?? ""} ${o.keywords ?? ""}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 30);
  }, [options, query]);

  function toggleValue(val: string) {
    if (selected.includes(val)) {
      onChange(selected.filter((v) => v !== val));
    } else {
      onChange([...selected, val]);
    }
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 py-1.5 min-h-[36px]">
        <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        {selected.map((val) => {
          const opt = options.find((o) => o.value === val);
          return (
            <span
              key={val}
              className="inline-flex items-center gap-1 rounded-md bg-primary/10 text-primary px-1.5 py-0.5 text-[11px] font-medium"
            >
              <span className="truncate max-w-[140px]">
                {opt?.label ?? val}
              </span>
              <button
                type="button"
                onClick={() => toggleValue(val)}
                className="hover:text-foreground"
                aria-label={`Hapus ${opt?.label ?? val}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={selected.length === 0 ? placeholder : "Tambah..."}
          className="flex-1 min-w-[120px] bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
        />
        {selected.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onChange([]);
              setQuery("");
            }}
            className="text-[11px] text-muted-foreground hover:text-foreground px-1"
            title="Hapus semua pilihan"
          >
            Reset
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-surface-raised p-1.5 z-40">
          {filtered.length === 0 ? (
            <p className="px-3 py-4 text-center text-xs text-muted-foreground">
              {emptyText}
            </p>
          ) : (
            filtered.map((opt) => {
              const isSelected = selected.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => toggleValue(opt.value)}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors",
                    isSelected
                      ? "bg-primary/10 text-primary font-medium"
                      : "hover:bg-muted text-foreground"
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{opt.label}</p>
                    {opt.sublabel && (
                      <p className="truncate text-[11px] text-muted-foreground">
                        {opt.sublabel}
                      </p>
                    )}
                  </div>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

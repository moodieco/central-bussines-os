"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { formatDateTime } from "@/lib/core/format";

export interface AuditLogEntry {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  app_key: string;
  user_name: string;
  created_at: string;
}

type SortKey = "created_at" | "app_key" | "user_name" | "action" | "entity_type";

export function AuditLogsTable({ logs }: { logs: AuditLogEntry[] }) {
  const [sortKey, setSortKey] = useState<SortKey>("created_at");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "created_at" ? "desc" : "asc");
    }
  }

  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...logs].sort((a, b) => {
      if (sortKey === "created_at") {
        return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
      }
      return String(a[sortKey] ?? "").localeCompare(String(b[sortKey] ?? "")) * dir;
    });
  }, [logs, sortKey, sortDir]);

  function SortIcon({ col }: { col: SortKey }) {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-50" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground border-b border-border">
          <tr>
            {(
              [
                { key: "created_at", label: "Waktu" },
                { key: "app_key", label: "Aplikasi" },
                { key: "user_name", label: "User" },
                { key: "action", label: "Aksi" },
                { key: "entity_type", label: "Entitas" },
              ] as const
            ).map((col) => (
              <th key={col.key} className="text-left font-medium px-5 py-3">
                <button
                  type="button"
                  onClick={() => toggleSort(col.key)}
                  className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                >
                  <span>{col.label}</span>
                  <SortIcon col={col.key} />
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {sorted.length === 0 ? (
            <tr>
              <td colSpan={5} className="px-5 py-10 text-center text-muted-foreground">
                Belum ada audit log tercatat.
              </td>
            </tr>
          ) : (
            sorted.map((log) => (
              <tr key={log.id} className="hover:bg-muted/20">
                <td className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                  {formatDateTime(log.created_at)}
                </td>
                <td className="px-5 py-3">
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-foreground uppercase">
                    {log.app_key}
                  </span>
                </td>
                <td className="px-5 py-3 text-xs font-medium text-foreground">
                  {log.user_name}
                </td>
                <td className="px-5 py-3 text-xs font-mono text-primary">
                  {log.action}
                </td>
                <td className="px-5 py-3 text-xs text-muted-foreground">
                  {log.entity_type}
                  {log.entity_id ? ` (${String(log.entity_id).slice(0, 8)})` : ""}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PaginationBar } from "@/components/kit/pagination-bar";
import { AuditLogsTable, type AuditLogEntry } from "@/components/control/AuditLogsTable";

export default async function ControlAuditLogsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await requireAppAccess("control", "audit:read");
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const pageSize = 50;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const admin = createAdminClient();

  const { data: logs, count } = await admin
    .from("audit_logs")
    .select("id, action, entity_type, entity_id, app_key, metadata, created_at, profiles ( full_name )", {
      count: "exact",
    })
    .order("created_at", { ascending: false })
    .range(from, to);

  const normalizedLogs: AuditLogEntry[] = (logs ?? []).map((log) => {
    const prof = Array.isArray(log.profiles) ? log.profiles[0] : log.profiles;
    const appKey =
      log.app_key ??
      (log.metadata as Record<string, string> | null)?.app_key ??
      "warehouse";
    return {
      id: log.id,
      action: log.action,
      entity_type: log.entity_type,
      entity_id: log.entity_id ? String(log.entity_id) : null,
      app_key: String(appKey),
      user_name: prof?.full_name ?? "System",
      created_at: log.created_at,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          Platform Audit Logs
        </h1>
        <p className="text-sm text-muted-foreground">
          Catatan aktivitas penting lintas Warehouse, Finance, Production, Payroll, dan Central Control
        </p>
      </div>

      <div className="bg-card rounded-xl border border-border overflow-hidden">
        <AuditLogsTable logs={normalizedLogs} />
        <PaginationBar
          page={page}
          pageSize={pageSize}
          total={count ?? (logs?.length ?? 0)}
          basePath="/control/logs"
        />
      </div>
    </div>
  );
}

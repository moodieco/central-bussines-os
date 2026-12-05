import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDateTime } from "@/lib/core/format";
import { PaginationBar } from "@/components/kit/pagination-bar";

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          Platform Audit Logs
        </h1>
        <p className="text-sm text-slate-500">
          Catatan aktivitas penting lintas Warehouse, Finance, dan Central
          Control
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Waktu</th>
                <th className="text-left font-medium px-5 py-3">Aplikasi</th>
                <th className="text-left font-medium px-5 py-3">User</th>
                <th className="text-left font-medium px-5 py-3">Aksi</th>
                <th className="text-left font-medium px-5 py-3">Entitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!logs || logs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-10 text-center text-slate-500"
                  >
                    Belum ada audit log tercatat.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const prof = Array.isArray(log.profiles)
                    ? log.profiles[0]
                    : log.profiles;
                  const appKey =
                    log.app_key ??
                    (log.metadata as Record<string, string> | null)?.app_key ??
                    "warehouse";
                  return (
                    <tr key={log.id}>
                      <td className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-5 py-3">
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 uppercase">
                          {appKey}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs font-medium text-slate-900">
                        {prof?.full_name ?? "System"}
                      </td>
                      <td className="px-5 py-3 text-xs font-mono text-indigo-700">
                        {log.action}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {log.entity_type}
                        {log.entity_id ? ` (${String(log.entity_id).slice(0, 8)})` : ""}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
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

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";

export default async function ControlAuditLogsPage() {
  await requireAppAccess("control", "audit:read");
  const admin = createAdminClient();

  const { data: logs } = await admin
    .from("audit_logs")
    .select("*, profiles ( full_name )")
    .order("created_at", { ascending: false })
    .limit(150);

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
                      <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString("id-ID")}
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
      </div>
    </div>
  );
}

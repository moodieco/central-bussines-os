import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

export default async function ActivityLogsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "users:manage")) {
    redirect("/");
  }

  const supabase = await createClient();
  const { data: logs } = await supabase
    .from("audit_logs")
    .select("*, profiles ( full_name )")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">
          System Activity Logs
        </h1>
        <p className="text-sm text-slate-500">
          Catatan keamanan dan perubahan sistem
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Waktu</th>
                <th className="text-left font-medium px-5 py-3">User</th>
                <th className="text-left font-medium px-5 py-3">Aksi</th>
                <th className="text-left font-medium px-5 py-3">Entitas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!logs || logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-slate-500">
                    Belum ada log aktivitas sistem.
                  </td>
                </tr>
              ) : (
                logs.map((log) => {
                  const prof = Array.isArray(log.profiles)
                    ? log.profiles[0]
                    : log.profiles;
                  return (
                    <tr key={log.id}>
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {new Date(log.created_at).toLocaleString("id-ID")}
                      </td>
                      <td className="px-5 py-3 text-xs font-medium text-slate-900">
                        {prof?.full_name ?? "-"}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-800">
                        {log.action}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {log.entity_type}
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

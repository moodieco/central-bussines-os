import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { formatDateTime } from "@/lib/core/format";

export default async function OutboundSessionsPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "outbound:scan")) {
    redirect("/");
  }

  const supabase = await createClient();
  const { data: sessions } = await supabase
    .from("outbound_sessions")
    .select("id, session_code, destination, status, total_scanned, started_at, closed_at, profiles ( full_name )")
    .order("started_at", { ascending: false })
    .limit(50);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/stock-out"
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Scanner
          </Link>
          <h1 className="text-2xl font-semibold text-slate-900">
            Outbound Sessions
          </h1>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium px-5 py-3">Session ID</th>
                <th className="text-left font-medium px-5 py-3">User</th>
                <th className="text-left font-medium px-5 py-3">Tujuan</th>
                <th className="text-right font-medium px-5 py-3">Total Scanned</th>
                <th className="text-left font-medium px-5 py-3">Status</th>
                <th className="text-left font-medium px-5 py-3">Mulai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!sessions || sessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                    Belum ada sesi outbound.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => {
                  const prof = Array.isArray(s.profiles)
                    ? s.profiles[0]
                    : s.profiles;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900">
                        {s.session_code}
                      </td>
                      <td className="px-5 py-3 text-slate-700">
                        {prof?.full_name ?? "-"}
                      </td>
                      <td className="px-5 py-3 text-slate-500 text-xs">
                        {s.destination ?? "-"}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-900">
                        {s.total_scanned} pcs
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            s.status === "active"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(s.started_at)}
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

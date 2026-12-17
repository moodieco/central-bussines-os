import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDate, formatDateTime } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ControlDailyReportPage() {
  await requireAppAccess("control", "audit:read");
  const admin = createAdminClient();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayIso = todayStart.toISOString();

  const [auditRes, usersRes, rolesRes, authUsersRes] = await Promise.all([
    admin
      .from("audit_logs")
      .select("id, action, entity_type, created_at, profiles ( full_name )")
      .gte("created_at", todayIso)
      .order("created_at", { ascending: false })
      .limit(100),
    admin.from("profiles").select("id, is_active"),
    admin.from("roles").select("id, is_active"),
    admin.auth.admin.listUsers({ perPage: 200 }),
  ]);

  const audits = auditRes.data ?? [];
  const users = usersRes.data ?? [];
  const activeRoles = (rolesRes.data ?? []).filter((r) => r.is_active).length;
  const authUsers = authUsersRes.data?.users ?? [];

  const activeUsers = users.filter((u) => u.is_active).length;
  const loggedInToday = authUsers.filter(
    (u) => u.last_sign_in_at && u.last_sign_in_at >= todayIso
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Central Control Daily Report"
        description={`Aktivitas sistem, login pengguna, role aktif, dan log audit hari ini (${formatDate(new Date())})`}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Aktivitas Audit Hari Ini</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{audits.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">User Login Hari Ini</p>
            <p className="text-2xl font-bold text-indigo-600 mt-1 tabular-nums">{loggedInToday}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Akun Aktif</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{activeUsers} / {users.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Role Aktif</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{activeRoles}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Log Audit Hari Ini</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 px-3 text-center">Waktu</th>
                  <th className="py-2 px-3 text-center">Aktor</th>
                  <th className="py-2 px-3 text-center">Aksi</th>
                  <th className="py-2 px-3 text-center">Objek</th>
                </tr>
              </thead>
              <tbody>
                {audits.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-muted-foreground">
                      Belum ada aktivitas audit yang tercatat hari ini.
                    </td>
                  </tr>
                ) : (
                  audits.map((a) => {
                    const actor = Array.isArray(a.profiles) ? a.profiles[0] : a.profiles;
                    return (
                      <tr key={a.id} className="border-b border-border/50">
                        <td className="py-2 px-3 text-center whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                        <td className="py-2 px-3 text-center">{actor?.full_name ?? "System"}</td>
                        <td className="py-2 px-3 text-center font-mono">{a.action}</td>
                        <td className="py-2 px-3 text-center font-mono">{a.entity_type ?? "-"}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

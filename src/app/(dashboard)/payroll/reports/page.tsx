import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { formatDate, formatIDR } from "@/lib/core/format";
import { PageHeader } from "@/components/kit/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function PayrollDailyReportPage() {
  await requireAppAccess("payroll", "finance.payroll.view");
  const admin = createAdminClient();
  const todayStr = new Date().toISOString().slice(0, 10);

  const [empRes, sessRes, attRes, paymentsRes] = await Promise.all([
    admin.from("employees").select("id, full_name, worker_type, is_active, profiles ( role )").eq("is_active", true),
    admin.from("work_sessions").select("id, employee_id, sales_amount, overtime_minutes, late_minutes").eq("session_date", todayStr),
    admin.from("employee_attendances").select("id, employee_id, attendance_status").eq("attendance_date", todayStr),
    admin.from("payroll_payments").select("id, amount, payment_date").eq("payment_date", todayStr),
  ]);

  const employees = empRes.data ?? [];
  const sessions = sessRes.data ?? [];
  const attendances = attRes.data ?? [];
  const payments = paymentsRes.data ?? [];

  const attMap = new Map(attendances.map((a) => [a.employee_id, a.attendance_status]));
  const totalSalesToday = sessions.reduce((s, x) => s + Number(x.sales_amount ?? 0), 0);
  const totalPaidToday = payments.reduce((s, p) => s + Number(p.amount ?? 0), 0);
  const confirmedCount = attendances.filter((a) => a.attendance_status !== "UNCONFIRMED").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payroll Daily Report"
        description={`Laporan absensi, performa sesi kerja, dan pembayaran gaji hari ini (${formatDate(new Date())})`}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Karyawan Aktif</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{employees.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Status Terkonfirmasi</p>
            <p className="text-2xl font-bold text-indigo-600 mt-1 tabular-nums">{confirmedCount} / {employees.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Pencapaian / Omzet Hari Ini</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{formatIDR(totalSalesToday)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Gaji Dibayarkan Hari Ini</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{formatIDR(totalPaidToday)}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ringkasan Absensi & Sesi Hari Ini</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 px-3 text-center">Nama Karyawan</th>
                  <th className="py-2 px-3 text-center">Role / Tipe</th>
                  <th className="py-2 px-3 text-center">Status Absensi</th>
                  <th className="py-2 px-3 text-center">Input Sesi</th>
                  <th className="py-2 px-3 text-center">Pencapaian</th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => {
                  const empSessions = sessions.filter((s) => s.employee_id === e.id);
                  const omzet = empSessions.reduce((s, x) => s + Number(x.sales_amount ?? 0), 0);
                  const prof = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
                  const roleLabel = prof?.role ?? e.worker_type ?? "-";
                  const st = attMap.get(e.id) ?? (empSessions.length > 0 ? "PRESENT" : "UNCONFIRMED");
                  return (
                    <tr key={e.id} className="border-b border-border/50">
                      <td className="py-2 px-3 text-center font-medium">{e.full_name}</td>
                      <td className="py-2 px-3 text-center">{roleLabel}</td>
                      <td className="py-2 px-3 text-center">{st}</td>
                      <td className="py-2 px-3 text-center tabular-nums">{empSessions.length} sesi</td>
                      <td className="py-2 px-3 text-center tabular-nums font-medium">{formatIDR(omzet)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

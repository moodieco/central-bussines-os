import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const ATTENDANCE_LABELS: Record<string, string> = {
  UNCONFIRMED: "Belum Dikonfirmasi",
  PRESENT: "Hadir",
  LEAVE: "Izin",
  SICK: "Sakit",
  OFF: "Libur",
  ALPHA: "Alpha",
};

const upsertAttendanceSchema = z.object({
  employee_id: z.string().uuid(),
  attendance_date: z.string().min(8),
  attendance_status: z.enum(["UNCONFIRMED", "PRESENT", "LEAVE", "SICK", "OFF", "ALPHA"]),
  notes: z.string().trim().max(300).optional().nullable(),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.performance.view") && !ctx.permissions.includes("finance.payroll.view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ attendances: [], labels: ATTENDANCE_LABELS });

  const { searchParams } = new URL(request.url);
  const start = searchParams.get("start");
  const end = searchParams.get("end");

  const admin = createAdminClient();
  let q = admin
    .from("employee_attendances")
    .select("*, employees ( id, employee_code, full_name ), confirmer:profiles!employee_attendances_confirmed_by_fkey ( full_name )")
    .eq("organization_id", orgId)
    .order("attendance_date", { ascending: false })
    .limit(500);

  if (start) q = q.gte("attendance_date", start);
  if (end) q = q.lte("attendance_date", end);

  const { data, error } = await q;
  if (error) {
    // Graceful return if migration 0009 hasn't been executed on remote yet
    return NextResponse.json({ attendances: [], labels: ATTENDANCE_LABELS, migrationPending: true });
  }

  return NextResponse.json({ attendances: data ?? [], labels: ATTENDANCE_LABELS });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance.payroll.edit") && !ctx.permissions.includes("finance.payroll.approve")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = upsertAttendanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload absensi tidak valid" }, { status: 400 });
  }

  const d = parsed.data;
  const admin = createAdminClient();

  // Do not mutate dates locked inside an APPROVED/PAID payroll period
  const { data: lockedPeriods } = await admin
    .from("payroll_periods")
    .select("period_code, status")
    .eq("organization_id", orgId)
    .in("status", ["APPROVED", "PARTIALLY_PAID", "PAID"])
    .lte("start_date", d.attendance_date)
    .gte("end_date", d.attendance_date);

  if ((lockedPeriods ?? []).length > 0) {
    return NextResponse.json(
      {
        error: `Tanggal ${d.attendance_date} masuk ke periode payroll yang sudah disetujui (${lockedPeriods![0].period_code}). Histori tidak dapat diubah.`,
      },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await admin
    .from("employee_attendances")
    .upsert(
      {
        organization_id: orgId,
        employee_id: d.employee_id,
        attendance_date: d.attendance_date,
        attendance_status: d.attendance_status,
        notes: d.notes ?? null,
        confirmed_by: ctx.profile.id,
        confirmed_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "organization_id,employee_id,attendance_date" }
    )
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "payroll",
    organizationId: orgId,
    action: "PAYROLL_ATTENDANCE_UPDATED",
    entityType: "employee_attendances",
    entityId: data.id,
    metadata: { employee_id: d.employee_id, date: d.attendance_date, status: d.attendance_status },
  });

  return NextResponse.json({ attendance: data });
}

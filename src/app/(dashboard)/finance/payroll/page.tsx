import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PayrollManager } from "@/components/finance/PayrollManager";

export default async function FinancePayrollPage() {
  const ctx = await requireAppAccess("finance", "finance:write");
  const admin = createAdminClient();

  const [empRes, accRes, compRes, itemsRes] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, role, position_title, departments ( name )")
      .eq("is_active", true)
      .order("full_name"),
    admin
      .from("finance_accounts")
      .select("id, name, current_balance")
      .eq("is_active", true)
      .order("name"),
    admin
      .from("employee_compensations")
      .select("*, profiles!employee_compensations_profile_id_fkey ( full_name )")
      .order("updated_at", { ascending: false }),
    admin
      .from("payroll_items")
      .select("*, profiles!payroll_items_profile_id_fkey ( full_name )")
      .order("payment_due_date", { ascending: false })
      .limit(200),
  ]);

  const migrationReady = !compRes.error && !itemsRes.error;

  const employees = (empRes.data ?? []).map((e) => {
    const dept = Array.isArray(e.departments) ? e.departments[0] : e.departments;
    return {
      id: e.id,
      full_name: e.full_name,
      role: e.role,
      department: dept?.name ?? null,
      position: e.position_title ?? null,
    };
  });

  const compensations = (compRes.data ?? []).map((c) => ({
    ...c,
    profiles: Array.isArray(c.profiles) ? c.profiles[0] : c.profiles,
  }));

  const payrollItems = (itemsRes.data ?? []).map((i) => ({
    ...i,
    profiles: Array.isArray(i.profiles) ? i.profiles[0] : i.profiles,
  }));

  return (
    <PayrollManager
      employees={employees}
      accounts={accRes.data ?? []}
      compensations={migrationReady ? compensations : []}
      payrollItems={migrationReady ? payrollItems : []}
      canWrite={ctx.permissions.includes("finance:write")}
      migrationReady={migrationReady}
    />
  );
}

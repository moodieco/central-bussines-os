import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PayrollAppWorkspace } from "@/components/payroll/PayrollAppWorkspace";
import type { WidgetInstance } from "@/lib/widgets/types";

export const dynamic = "force-dynamic";

export default async function PayrollPage() {
  const ctx = await requireAppAccess("payroll", "finance.payroll.view");
  const admin = createAdminClient();

  const { data: layoutRow } = await admin
    .from("dashboard_widget_layouts")
    .select("layout")
    .eq("profile_id", ctx.profile.id)
    .eq("app_key", "payroll")
    .maybeSingle();

  const initialWidgetLayout = Array.isArray(layoutRow?.layout)
    ? (layoutRow.layout as WidgetInstance[])
    : null;

  return (
    <PayrollAppWorkspace
      initialTab="dashboard"
      standaloneSection
      initialWidgetLayout={initialWidgetLayout}
    />
  );
}

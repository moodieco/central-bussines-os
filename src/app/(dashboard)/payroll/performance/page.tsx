import { requireAppAccess } from "@/lib/core/context";
import { PayrollAppWorkspace } from "@/components/payroll/PayrollAppWorkspace";

export const dynamic = "force-dynamic";

export default async function PayrollPerformancePage() {
  await requireAppAccess("payroll", "finance.payroll.view");
  return <PayrollAppWorkspace initialTab="sessions" standaloneSection />;
}

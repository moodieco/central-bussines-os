import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlSettingsManager } from "@/components/control/ControlSettingsManager";

export default async function ControlSettingsPage() {
  await requireAppAccess("control", "settings:manage");
  const admin = createAdminClient();

  const [orgRes, settingsRes] = await Promise.all([
    admin.from("organizations").select("id").order("created_at").limit(1),
    admin.from("platform_settings").select("*"),
  ]);

  const orgId = orgRes.error ? null : orgRes.data?.[0]?.id ?? null;
  const rows = settingsRes.error ? [] : settingsRes.data ?? [];
  const general =
    rows.find((r) => r.setting_key === "general")?.setting_value ?? {};
  const financePolicy =
    rows.find((r) => r.setting_key === "finance_policy")?.setting_value ?? {};

  return (
    <ControlSettingsManager
      organizationId={orgId}
      generalSetting={general as Record<string, unknown>}
      financePolicy={financePolicy as Record<string, unknown>}
    />
  );
}

import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import {
  ControlDocumentsManager,
  type SuratJalanTemplateConfig,
} from "@/components/control/ControlDocumentsManager";

export const dynamic = "force-dynamic";

export default async function ControlDocumentsPage() {
  await requireAppAccess("control", "settings:manage");
  const admin = createAdminClient();

  const [orgRes, tplRes] = await Promise.all([
    admin.from("organizations").select("id, name, address, phone").order("created_at").limit(1).maybeSingle(),
    admin.from("platform_settings").select("setting_value").eq("setting_key", "surat_jalan_template").limit(1).maybeSingle(),
  ]);

  const org = orgRes.data ?? null;
  const tplValue = (tplRes.data?.setting_value ?? {}) as Partial<SuratJalanTemplateConfig>;

  return (
    <ControlDocumentsManager
      organizationId={org?.id ?? null}
      initialTemplate={tplValue}
      orgDefaults={{
        name: org?.name ?? null,
        address: org?.address ?? null,
        phone: org?.phone ?? null,
      }}
    />
  );
}

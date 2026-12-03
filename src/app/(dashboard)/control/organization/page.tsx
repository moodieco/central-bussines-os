import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlOrgManager } from "@/components/control/ControlOrgManager";

export default async function ControlOrgPage() {
  await requireAppAccess("control", "org:manage");
  const admin = createAdminClient();

  const [orgsRes, branchesRes, deptsRes] = await Promise.all([
    admin.from("organizations").select("*").order("created_at").limit(1),
    admin.from("branches").select("*").order("is_headquarters", { ascending: false }),
    admin.from("departments").select("*").order("name"),
  ]);

  return (
    <ControlOrgManager
      organization={orgsRes.error ? null : orgsRes.data?.[0] ?? null}
      branches={branchesRes.error ? [] : branchesRes.data ?? []}
      departments={deptsRes.error ? [] : deptsRes.data ?? []}
    />
  );
}

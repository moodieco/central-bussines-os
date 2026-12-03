import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlRolesManager } from "@/components/control/ControlRolesManager";

export default async function ControlRolesPage() {
  const ctx = await requireAppAccess("control", "roles:manage");
  const admin = createAdminClient();

  const { data: roles, error } = await admin
    .from("roles")
    .select("*, role_permissions ( id, app_key, permission, can_approve )")
    .order("is_system", { ascending: false })
    .order("name", { ascending: true });

  return (
    <ControlRolesManager
      initialRoles={error ? [] : roles ?? []}
      migrationReady={ctx.migrationReady && !error}
    />
  );
}

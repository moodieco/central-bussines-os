import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlRolesManager } from "@/components/control/ControlRolesManager";

const ROLE_ORDER: Record<string, number> = {
  owner: 1,
  super_admin: 2,
  admin: 3,
  manager: 4,
  finance_manager: 4,
  supervisor: 5,
  accountant: 5,
  staff: 6,
  warehouse: 6,
  finishing: 6,
  marketer: 6,
  host_live: 7,
};

export default async function ControlRolesPage() {
  const ctx = await requireAppAccess("control", "roles:manage");
  const admin = createAdminClient();

  const { data: roles, error } = await admin
    .from("roles")
    .select("id, code, name, description, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )")
    .order("name", { ascending: true });

  const sortedRoles = [...(roles ?? [])].sort((a, b) => {
    const la = (a as { hierarchy_level?: number }).hierarchy_level ?? ROLE_ORDER[a.code] ?? 50;
    const lb = (b as { hierarchy_level?: number }).hierarchy_level ?? ROLE_ORDER[b.code] ?? 50;
    if (la !== lb) return la - lb;
    return a.name.localeCompare(b.name);
  });

  return (
    <ControlRolesManager
      initialRoles={error ? [] : sortedRoles}
      migrationReady={ctx.migrationReady && !error}
    />
  );
}

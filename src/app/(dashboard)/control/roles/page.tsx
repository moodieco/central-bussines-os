import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlRolesManager } from "@/components/control/ControlRolesManager";

const ROLE_ORDER: Record<string, number> = {
  owner: 1,
  super_manager: 2,
  super_admin: 2,
  admin: 3,
  finance: 4,
  manager_warehouse: 5,
  manager_production: 6,
  marketer: 7,
  staff_warehouse: 8,
  staff_production: 9,
  host_live: 10,
  manager: 50,
  supervisor: 51,
  staff: 52,
  warehouse: 53,
  finishing: 54,
};

export default async function ControlRolesPage() {
  const ctx = await requireAppAccess("control", "roles:manage");
  const admin = createAdminClient();

  let { data: roles, error } = await admin
    .from("roles")
    .select("id, code, name, description, hierarchy_level, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )")
    .order("hierarchy_level", { ascending: true })
    .order("name", { ascending: true });

  if (error && error.message.includes("hierarchy_level")) {
    const fallback = await admin
      .from("roles")
      .select("id, code, name, description, is_system, is_active, role_permissions ( id, app_key, permission, can_approve )")
      .order("name", { ascending: true });
    roles = (fallback.data ?? []).map((r) => ({ ...r, hierarchy_level: ROLE_ORDER[r.code] ?? 50 }));
    error = fallback.error;
  }

  const sortedRoles = [...(roles ?? [])]
    .filter((r) => !["warehouse", "finishing", "super_admin", "manager", "supervisor", "staff"].includes(r.code))
    .sort((a, b) => {
      const la = (a as { hierarchy_level?: number }).hierarchy_level ?? ROLE_ORDER[a.code] ?? 50;
      const lb = (b as { hierarchy_level?: number }).hierarchy_level ?? ROLE_ORDER[b.code] ?? 50;
      if (la !== lb) return la - lb;
      return a.name.localeCompare(b.name);
    });

  const canAddRole = ["owner", "super_manager", "super_admin"].includes(ctx.profile.role);

  return (
    <ControlRolesManager
      initialRoles={error ? [] : sortedRoles}
      migrationReady={ctx.migrationReady && !error}
      canAddRole={canAddRole}
    />
  );
}

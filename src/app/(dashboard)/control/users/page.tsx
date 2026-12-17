import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlUsersManager } from "@/components/control/ControlUsersManager";
import type { UserProfile } from "@/types/domain";

export interface EnrichedUserProfile extends UserProfile {
  email?: string | null;
  last_sign_in_at?: string | null;
}

const ROLE_STRENGTH_ORDER: Record<string, number> = {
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

export default async function ControlUsersPage() {
  const ctx = await requireAppAccess("control", "users:manage");
  const admin = createAdminClient();

  const [
    usersRes,
    rolesRes,
    employeesRes,
    userRolesRes,
    userAppsRes,
    overridesRes,
    authListRes,
  ] = await Promise.all([
    admin
      .from("profiles")
      .select("id, full_name, role, is_active, organization_id, employee_code, created_at, updated_at", {
        count: "exact",
      }),
    admin
      .from("roles")
      .select("id, code, name, hierarchy_level, role_permissions ( app_key, permission, can_approve )")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    admin
      .from("employees")
      .select("id, employee_code, full_name, email, worker_type, profile_id, is_active")
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
    admin.from("user_roles").select("user_id, role_id"),
    admin.from("user_app_access").select("user_id, app_key, has_access"),
    admin.from("user_permission_overrides").select("user_id, app_key, permission, effect"),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  const authMap = new Map(
    (authListRes.data?.users ?? []).map((au) => [
      au.id,
      { email: au.email ?? null, last_sign_in_at: au.last_sign_in_at ?? null },
    ])
  );

  const enrichedUsers: EnrichedUserProfile[] = ((usersRes.data as UserProfile[]) ?? [])
    .map((u) => {
      const authInfo = authMap.get(u.id);
      return {
        ...u,
        email: authInfo?.email ?? null,
        last_sign_in_at: authInfo?.last_sign_in_at ?? null,
      };
    })
    .sort((a, b) => {
      const ra = ROLE_STRENGTH_ORDER[a.role] ?? 50;
      const rb = ROLE_STRENGTH_ORDER[b.role] ?? 50;
      if (ra !== rb) return ra - rb;
      return a.full_name.localeCompare(b.full_name);
    });

  const sortedRoles = [...(rolesRes.data ?? [])].sort((a, b) => {
    const ra = (a as { hierarchy_level?: number }).hierarchy_level ?? ROLE_STRENGTH_ORDER[a.code] ?? 50;
    const rb = (b as { hierarchy_level?: number }).hierarchy_level ?? ROLE_STRENGTH_ORDER[b.code] ?? 50;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });

  return (
    <ControlUsersManager
      initialUsers={enrichedUsers.slice(0, 50)}
      initialTotal={usersRes.count ?? enrichedUsers.length}
      roles={rolesRes.error ? [] : sortedRoles}
      employees={employeesRes.error ? [] : employeesRes.data ?? []}
      initialUserRoles={userRolesRes.error ? [] : userRolesRes.data ?? []}
      initialUserApps={userAppsRes.error ? [] : userAppsRes.data ?? []}
      initialPermissionOverrides={overridesRes.error ? [] : overridesRes.data ?? []}
      currentUserId={ctx.profile.id}
      canManagePrivileged={["owner", "super_manager", "super_admin"].includes(ctx.profile.role)}
      migrationReady={ctx.migrationReady}
    />
  );
}

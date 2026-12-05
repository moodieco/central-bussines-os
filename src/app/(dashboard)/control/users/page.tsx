import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlUsersManager } from "@/components/control/ControlUsersManager";
import type { UserProfile } from "@/types/domain";

export interface EnrichedUserProfile extends UserProfile {
  email?: string | null;
  last_sign_in_at?: string | null;
}

export default async function ControlUsersPage() {
  const ctx = await requireAppAccess("control", "users:manage");
  const admin = createAdminClient();

  const [
    usersRes,
    rolesRes,
    orgsRes,
    branchesRes,
    deptsRes,
    userRolesRes,
    userAppsRes,
    authListRes,
  ] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "id, full_name, role, is_active, organization_id, branch_id, department_id, position_title, phone, employee_code, created_at, updated_at",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .range(0, 24),
    admin
      .from("roles")
      .select("id, code, name, role_permissions ( app_key, permission, can_approve )")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    admin.from("organizations").select("id, code, name").eq("is_active", true),
    admin.from("branches").select("id, code, name").eq("is_active", true),
    admin.from("departments").select("id, code, name").eq("is_active", true),
    admin.from("user_roles").select("user_id, role_id"),
    admin.from("user_app_access").select("user_id, app_key, has_access"),
    admin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);

  const authMap = new Map(
    (authListRes.data?.users ?? []).map((au) => [
      au.id,
      { email: au.email ?? null, last_sign_in_at: au.last_sign_in_at ?? null },
    ])
  );

  const enrichedUsers: EnrichedUserProfile[] = ((usersRes.data as UserProfile[]) ?? []).map(
    (u) => {
      const authInfo = authMap.get(u.id);
      return {
        ...u,
        email: authInfo?.email ?? null,
        last_sign_in_at: authInfo?.last_sign_in_at ?? null,
      };
    }
  );

  return (
    <ControlUsersManager
      initialUsers={enrichedUsers}
      initialTotal={usersRes.count ?? enrichedUsers.length}
      roles={rolesRes.error ? [] : (rolesRes.data ?? [])}
      organizations={orgsRes.error ? [] : (orgsRes.data ?? [])}
      branches={branchesRes.error ? [] : (branchesRes.data ?? [])}
      departments={deptsRes.error ? [] : (deptsRes.data ?? [])}
      initialUserRoles={userRolesRes.error ? [] : (userRolesRes.data ?? [])}
      initialUserApps={userAppsRes.error ? [] : (userAppsRes.data ?? [])}
      currentUserId={ctx.profile.id}
      isOwner={["owner", "super_admin"].includes(ctx.profile.role)}
      migrationReady={ctx.migrationReady}
    />
  );
}

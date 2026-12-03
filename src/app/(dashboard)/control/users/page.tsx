import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { ControlUsersManager } from "@/components/control/ControlUsersManager";
import type { UserProfile } from "@/types/domain";

export default async function ControlUsersPage() {
  const ctx = await requireAppAccess("control", "users:manage");
  const admin = createAdminClient();

  const [usersRes, rolesRes, branchesRes, deptsRes, userRolesRes, userAppsRes] =
    await Promise.all([
      admin
        .from("profiles")
        .select("*")
        .order("created_at", { ascending: false }),
      admin.from("roles").select("id, code, name").eq("is_active", true),
      admin.from("branches").select("id, code, name").eq("is_active", true),
      admin.from("departments").select("id, code, name").eq("is_active", true),
      admin.from("user_roles").select("user_id, role_id"),
      admin.from("user_app_access").select("user_id, app_key, has_access"),
    ]);

  return (
    <ControlUsersManager
      initialUsers={(usersRes.data as UserProfile[]) ?? []}
      roles={rolesRes.error ? [] : rolesRes.data ?? []}
      branches={branchesRes.error ? [] : branchesRes.data ?? []}
      departments={deptsRes.error ? [] : deptsRes.data ?? []}
      initialUserRoles={userRolesRes.error ? [] : userRolesRes.data ?? []}
      initialUserApps={userAppsRes.error ? [] : userAppsRes.data ?? []}
      currentUserId={ctx.profile.id}
      isOwner={ctx.profile.role === "owner"}
      migrationReady={ctx.migrationReady}
    />
  );
}

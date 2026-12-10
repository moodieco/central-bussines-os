import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUserProfileState } from "@/lib/auth/session";
import { getRolePermissions } from "@/lib/auth/rbac";
import { DEFAULT_PLATFORM_APPS } from "@/lib/core/apps";
import type {
  AppKey,
  Permission,
  PlatformApp,
  PlatformContext,
  UserRole,
} from "@/types/domain";

function getLegacyAccessibleAppKeys(role: UserRole): AppKey[] {
  if (role === "owner" || role === "super_admin") {
    return ["warehouse", "finance", "production", "control"];
  }
  if (role === "admin") return ["warehouse", "production", "control"];
  if (role === "admin_production" || role === "staff_production") {
    return ["production"];
  }
  if (role === "host_live") return [];
  return ["warehouse"];
}

export const getUserPlatformContext = cache(
  async (): Promise<PlatformContext | null> => {
    const { hasAuthUser, email, profile } = await getUserProfileState();
    if (!hasAuthUser || !profile || !profile.is_active) {
      return null;
    }

    const legacyPerms = getRolePermissions(profile.role);
    const legacyApps = getLegacyAccessibleAppKeys(profile.role);

    try {
      const supabase = await createClient();
      const [appsRes, accessRes, userRolesRes] = await Promise.all([
        supabase
          .from("platform_apps")
          .select("key, name, description, base_path, icon, color, is_enabled, sort_order")
          .eq("is_enabled", true)
          .order("sort_order", { ascending: true }),
        supabase
          .from("user_app_access")
          .select("app_key, has_access")
          .eq("user_id", profile.id),
        supabase
          .from("user_roles")
          .select(
            "role_id, roles ( code, name, is_active, role_permissions ( permission, can_approve ) )"
          )
          .eq("user_id", profile.id),
      ]);

      // If 0009_core_platform.sql hasn't been applied yet, fall back gracefully
      if (appsRes.error || accessRes.error || userRolesRes.error) {
        return {
          profile,
          email,
          accessibleApps: DEFAULT_PLATFORM_APPS.filter((a) =>
            legacyApps.includes(a.key)
          ),
          permissions: legacyPerms,
          approvalPermissions: profile.role === "owner" ? legacyPerms : [],
          roleCodes: [profile.role],
          roleNames: [profile.role],
          migrationReady: false,
        };
      }

      const dbApps = (appsRes.data ?? []) as Array<Omit<PlatformApp, "key"> & { key: string }>;
      // Filter out archived 'sales' app and ensure 'production' is available if migration not yet run
      const validAppKeys = new Set<string>(["warehouse", "finance", "production", "control"]);
      let enabledApps = dbApps.filter((a) => validAppKeys.has(a.key)) as PlatformApp[];
      if (!enabledApps.some((a) => a.key === "production")) {
        const prodDefault = DEFAULT_PLATFORM_APPS.find((a) => a.key === "production");
        if (prodDefault) {
          enabledApps = [...enabledApps, prodDefault].sort((a, b) => a.sort_order - b.sort_order);
        }
      }
      const accessRows = (accessRes.data ?? []) as {
        app_key: string;
        has_access: boolean;
      }[];

      const accessibleApps = enabledApps.filter((app) => {
        if (profile.role === "owner" || profile.role === "super_admin") return true;
        const explicit = accessRows.find((r) => r.app_key === app.key);
        if (explicit) return explicit.has_access;
        return legacyApps.includes(app.key);
      });

      const hasDbRoles = (userRolesRes.data ?? []).length > 0;
      const permSet = new Set<Permission>(
        profile.role === "owner" || !hasDbRoles ? legacyPerms : []
      );
      const approvalSet = new Set<Permission>(
        profile.role === "owner" ? legacyPerms : []
      );
      const roleCodes = new Set<string>(hasDbRoles ? [] : [profile.role]);
      const roleNames = new Set<string>();

      for (const ur of userRolesRes.data ?? []) {
        const roleObj = Array.isArray(ur.roles) ? ur.roles[0] : ur.roles;
        if (!roleObj || !roleObj.is_active) continue;
        roleCodes.add(roleObj.code);
        roleNames.add(roleObj.name);
        const rPerms = Array.isArray(roleObj.role_permissions)
          ? roleObj.role_permissions
          : [];
        for (const rp of rPerms) {
          permSet.add(rp.permission as Permission);
          if (rp.can_approve) {
            approvalSet.add(rp.permission as Permission);
          }
        }
      }

      return {
        profile,
        email,
        accessibleApps:
          accessibleApps.length > 0 || accessRows.length > 0 || legacyApps.length === 0
            ? accessibleApps
            : DEFAULT_PLATFORM_APPS.filter((a) => legacyApps.includes(a.key)),
        permissions: Array.from(permSet),
        approvalPermissions: Array.from(approvalSet),
        roleCodes: Array.from(roleCodes),
        roleNames:
          roleNames.size > 0 ? Array.from(roleNames) : [profile.role],
        migrationReady: true,
      };
    } catch {
      return {
        profile,
        email,
        accessibleApps: DEFAULT_PLATFORM_APPS.filter((a) =>
          legacyApps.includes(a.key)
        ),
        permissions: legacyPerms,
        approvalPermissions: profile.role === "owner" ? legacyPerms : [],
        roleCodes: [profile.role],
        roleNames: [profile.role],
        migrationReady: false,
      };
    }
  }
);

export async function requireAppAccess(
  appKey: AppKey,
  requiredPermission?: Permission
): Promise<PlatformContext> {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    redirect("/login");
  }
  const hasApp = ctx.accessibleApps.some((a) => a.key === appKey);
  if (!hasApp) {
    redirect("/");
  }
  if (requiredPermission && !ctx.permissions.includes(requiredPermission)) {
    redirect(appKey === "warehouse" ? "/" : `/${appKey}`);
  }
  return ctx;
}

export function contextHasPermission(
  ctx: PlatformContext,
  permission: Permission
): boolean {
  return ctx.permissions.includes(permission);
}

import { cache } from "react";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserProfileState } from "@/lib/auth/session";
import { getRolePermissions } from "@/lib/auth/rbac";
import { CANONICAL_APP_ORDER, DEFAULT_PLATFORM_APPS } from "@/lib/core/apps";
import type {
  AppKey,
  Permission,
  PlatformApp,
  PlatformContext,
  UserRole,
} from "@/types/domain";

function sortAppsCanonical(apps: PlatformApp[]): PlatformApp[] {
  const orderMap = new Map<AppKey, number>(
    CANONICAL_APP_ORDER.map((k, idx) => [k, idx])
  );
  return [...apps].sort(
    (a, b) => (orderMap.get(a.key) ?? 99) - (orderMap.get(b.key) ?? 99)
  );
}

function getLegacyAccessibleAppKeys(role: UserRole): AppKey[] {
  if (role === "owner" || role === "super_manager" || role === "super_admin") {
    return ["control", "finance", "payroll", "production", "warehouse"];
  }
  if (role === "admin") return ["control", "finance", "payroll", "production", "warehouse"];
  if (role === "finance") return ["finance", "payroll"];
  if (role === "manager_warehouse" || role === "staff_warehouse") return ["warehouse"];
  if (role === "manager_production" || role === "staff_production") return ["production"];
  if (role === "manager" || role === "supervisor") return ["payroll", "production", "warehouse"];
  if (role === "host_live") return ["warehouse"];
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
      // Auth is already verified above; read RBAC tables with service-role client
      // filtered by profile.id so individual overrides/roles are never hidden by RLS drift.
      const admin = createAdminClient();
      const [appsRes, accessRes, userRolesRes, overridesRes] = await Promise.all([
        admin
          .from("platform_apps")
          .select("key, name, description, base_path, icon, color, is_enabled, sort_order")
          .eq("is_enabled", true)
          .order("sort_order", { ascending: true }),
        admin
          .from("user_app_access")
          .select("app_key, has_access")
          .eq("user_id", profile.id),
        admin
          .from("user_roles")
          .select(
            "role_id, roles ( code, name, is_active, is_system, role_permissions ( permission, can_approve ) )"
          )
          .eq("user_id", profile.id),
        admin
          .from("user_permission_overrides")
          .select("permission, effect")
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

      const enabledApps = (appsRes.data ?? []) as PlatformApp[];
      const accessRows = (accessRes.data ?? []) as {
        app_key: AppKey;
        has_access: boolean;
      }[];

      const accessibleApps = enabledApps.filter((app) => {
        if (profile.role === "owner") return true;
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
        if (rPerms.length === 0) {
          // Preserve built-in role defaults when DB role_permissions has not been customized yet
          for (const fallbackPerm of getRolePermissions(roleObj.code as UserRole)) {
            permSet.add(fallbackPerm);
          }
        } else {
          for (const rp of rPerms) {
            permSet.add(rp.permission as Permission);
            if (rp.can_approve) {
              approvalSet.add(rp.permission as Permission);
            }
          }
        }
      }

      if (hasDbRoles && permSet.size === 0 && legacyPerms.length > 0) {
        for (const p of legacyPerms) {
          permSet.add(p);
        }
      }

      // Apply individual user permission overrides (Role = base, Admin can customize per user)
      if (!overridesRes.error && Array.isArray(overridesRes.data)) {
        for (const ov of overridesRes.data) {
          if (ov.effect === "ALLOW") {
            permSet.add(ov.permission as Permission);
          } else if (ov.effect === "DENY" && profile.role !== "owner") {
            permSet.delete(ov.permission as Permission);
            approvalSet.delete(ov.permission as Permission);
          }
        }
      }

      return {
        profile,
        email,
        accessibleApps: sortAppsCanonical(
          accessibleApps.length > 0
            ? accessibleApps
            : DEFAULT_PLATFORM_APPS.filter((a) => legacyApps.includes(a.key))
        ),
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
    const appBase = appKey === "warehouse" ? "/" : `/${appKey}`;
    const fallbackApp = ctx.accessibleApps.find((a) => a.base_path !== appBase);
    redirect(fallbackApp ? fallbackApp.base_path : "/apps");
  }
  if (requiredPermission && !ctx.permissions.includes(requiredPermission)) {
    // Avoid infinite self-redirect loops when requiredPermission belongs to app overview itself
    const appBase = appKey === "warehouse" ? "/" : `/${appKey}`;
    const fallbackApp = ctx.accessibleApps.find((a) => a.base_path !== appBase);
    redirect(fallbackApp ? fallbackApp.base_path : "/apps");
  }
  return ctx;
}

export function contextHasPermission(
  ctx: PlatformContext,
  permission: Permission
): boolean {
  return ctx.permissions.includes(permission);
}

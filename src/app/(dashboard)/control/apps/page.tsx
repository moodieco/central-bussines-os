import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { DEFAULT_PLATFORM_APPS } from "@/lib/core/apps";
import { ControlAppsManager } from "@/components/control/ControlAppsManager";
import type { PlatformApp, UserProfile } from "@/types/domain";

export default async function ControlAppsPage() {
  const ctx = await requireAppAccess("control", "apps:manage");
  const admin = createAdminClient();

  const [appsRes, usersRes, accessRes] = await Promise.all([
    admin.from("platform_apps").select("*").order("sort_order"),
    admin.from("profiles").select("*").order("full_name"),
    admin.from("user_app_access").select("user_id, app_key, has_access"),
  ]);

  return (
    <ControlAppsManager
      apps={
        appsRes.error || !appsRes.data?.length
          ? DEFAULT_PLATFORM_APPS
          : (appsRes.data as PlatformApp[])
      }
      users={(usersRes.data as UserProfile[]) ?? []}
      userAccess={accessRes.error ? [] : accessRes.data ?? []}
      migrationReady={ctx.migrationReady && !appsRes.error}
    />
  );
}

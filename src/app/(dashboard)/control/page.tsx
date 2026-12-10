import Link from "next/link";
import { Settings } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PageHeader } from "@/components/kit/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  ControlWidgetBoard,
  type ControlWidgetBoardData,
} from "@/components/widgets/ControlWidgetBoard";
import type { WidgetInstance } from "@/lib/widgets/types";

export default async function ControlOverviewPage() {
  const ctx = await requireAppAccess("control");
  const admin = createAdminClient();

  const [usersRes, rolesRes, branchesRes, appsRes, logsRes, layoutRes] = await Promise.all([
    admin.from("profiles").select("id, role, is_active, created_at"),
    admin.from("roles").select("id"),
    admin.from("branches").select("id"),
    admin.from("platform_apps").select("key, name, is_enabled"),
    admin
      .from("audit_logs")
      .select("id, action, entity_type, created_at, profiles ( full_name )")
      .order("created_at", { ascending: false })
      .limit(30),
    admin
      .from("dashboard_widget_layouts")
      .select("layout")
      .eq("profile_id", ctx.profile.id)
      .eq("app_key", "control")
      .maybeSingle(),
  ]);

  const users = usersRes.data ?? [];
  const totalUsers = users.length;
  const activeUsers = users.filter((u) => u.is_active).length;
  const inactiveUsers = totalUsers - activeUsers;
  const thirtyAgo = new Date();
  thirtyAgo.setDate(thirtyAgo.getDate() - 30);
  const newUsers30d = users.filter(
    (u) => u.created_at && new Date(u.created_at) >= thirtyAgo
  ).length;

  const roleCounts = new Map<string, number>();
  for (const u of users) {
    roleCounts.set(u.role, (roleCounts.get(u.role) ?? 0) + 1);
  }

  const mappedLogs = (logsRes.data ?? []).map((log) => {
    const prof = Array.isArray(log.profiles) ? log.profiles[0] : log.profiles;
    return {
      id: log.id,
      action: log.action,
      entity_type: log.entity_type,
      user_name: prof?.full_name ?? "System",
      created_at: log.created_at,
    };
  });

  const permissionChanges = mappedLogs
    .filter(
      (l) =>
        l.action.includes("ROLE") ||
        l.action.includes("USER") ||
        l.action.includes("APP")
    )
    .slice(0, 8);

  const entityCounts = new Map<string, number>();
  for (const l of mappedLogs) {
    entityCounts.set(l.entity_type, (entityCounts.get(l.entity_type) ?? 0) + 1);
  }

  const validAppKeys = new Set(["warehouse", "finance", "production", "control"]);
  const appsList = appsRes.error
    ? [
        { key: "warehouse", name: "Warehouse OS", is_enabled: true },
        { key: "finance", name: "Finance OS", is_enabled: true },
        { key: "production", name: "Production OS", is_enabled: true },
        { key: "control", name: "Central Control", is_enabled: true },
      ]
    : (appsRes.data ?? [])
        .filter((a) => validAppKeys.has(a.key))
        .map((a) => ({
          key: a.key,
          name: a.name ?? a.key,
          is_enabled: Boolean(a.is_enabled),
        }));

  const widgetData: ControlWidgetBoardData = {
    totalUsers,
    activeUsers,
    inactiveUsers,
    newUsers30d,
    totalRoles: rolesRes.error ? 5 : rolesRes.data?.length ?? 0,
    totalBranches: branchesRes.error ? 1 : branchesRes.data?.length ?? 0,
    activeApps: appsList.filter((a) => a.is_enabled).length,
    appsList,
    systemActivityByEntity: Array.from(entityCounts.entries())
      .map(([entity, count]) => ({ entity, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    roleDistribution: Array.from(roleCounts.entries())
      .map(([role, count]) => ({ role, count }))
      .sort((a, b) => b.count - a.count),
    recentLogs: mappedLogs.slice(0, 8),
    permissionChanges,
  };

  const initialLayout =
    !layoutRes.error && Array.isArray(layoutRes.data?.layout)
      ? (layoutRes.data.layout as WidgetInstance[])
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Central Control"
        description="Pusat kendali identitas pengguna, hak akses, organisasi, dan audit log Central Business OS"
        meta={
          <Badge
            variant="outline"
            className="font-mono text-[11px] text-primary border-primary/30 bg-primary/5"
          >
            CORE Administration
          </Badge>
        }
        actions={
          <Link
            href="/control/settings"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Settings className="h-3.5 w-3.5" />
            Platform Settings
          </Link>
        }
      />

      {!ctx.migrationReady && (
        <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-xs text-warning-foreground dark:text-warning">
          Catatan: Migrasi{" "}
          <code className="font-mono font-semibold">
            supabase/migrations/0009_core_platform.sql
          </code>{" "}
          belum dijalankan di Supabase SQL Editor. Mode fallback legacy aktif
          sehingga sistem tetap berjalan normal.
        </div>
      )}

      <ControlWidgetBoard data={widgetData} initialLayout={initialLayout} />
    </div>
  );
}

"use client";

import Link from "next/link";
import {
  Activity,
  Building2,
  KeyRound,
  LayoutGrid,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { DashboardWidgetBuilder } from "@/components/widgets/DashboardWidgetBuilder";
import {
  BentoBarChart,
  BentoDonutChart,
  BentoSegmentedBar,
  BentoSemiGauge,
} from "@/components/widgets/BentoCharts";
import { AnimatedCountUp } from "@/components/motion/MotionPrimitives";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/core/format";
import {
  CHART_SIZE_PRESETS,
  KPI_SIZE_PRESETS,
  LIST_SIZE_PRESETS,
  resolveWidgetSizePreset,
  WIDE_KPI_SIZE_PRESETS,
  type WidgetDefinition,
  type WidgetInstance,
} from "@/lib/widgets/types";

export interface ControlWidgetBoardData {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  newUsers30d: number;
  totalRoles: number;
  totalBranches: number;
  activeApps: number;
  appsList: Array<{ key: string; name: string; is_enabled: boolean }>;
  systemActivityByEntity: Array<{ entity: string; count: number }>;
  roleDistribution: Array<{ role: string; count: number }>;
  recentLogs: Array<{
    id: string;
    action: string;
    entity_type: string;
    user_name: string;
    created_at: string;
  }>;
  permissionChanges: Array<{
    id: string;
    action: string;
    user_name: string;
    created_at: string;
  }>;
}

export const CONTROL_WIDGET_DEFINITIONS: WidgetDefinition[] = [
  {
    id: "ctrl_total_users",
    appKey: "control",
    title: "Total Users",
    category: "Users",
    description: "Total seluruh pengguna platform",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "ctrl_active_users",
    appKey: "control",
    title: "Active Users",
    category: "Users",
    description: "Pengguna berstatus aktif",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "ctrl_inactive_users",
    appKey: "control",
    title: "Inactive Users",
    category: "Users",
    description: "Pengguna berstatus nonaktif",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "ctrl_new_users",
    appKey: "control",
    title: "New Users",
    category: "Users",
    description: "Pengguna baru terdaftar dalam 30 hari terakhir",
    defaultW: 2,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "small",
    sizePresets: KPI_SIZE_PRESETS,
  },
  {
    id: "ctrl_roles_count",
    appKey: "control",
    title: "Organization Overview",
    category: "Governance",
    description: "Jumlah role aktif, cabang, dan aplikasi terhubung",
    defaultW: 4,
    defaultH: 2,
    minW: 2,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: WIDE_KPI_SIZE_PRESETS,
  },
  {
    id: "ctrl_application_usage",
    appKey: "control",
    title: "Application Usage",
    category: "Platform",
    description: "Status modul aplikasi aktif di Central Business OS",
    defaultW: 6,
    defaultH: 3,
    minW: 4,
    minH: 2,
    defaultPreset: "medium",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "ctrl_role_distribution",
    appKey: "control",
    title: "Role Distribution",
    category: "Users",
    description: "Sebaran pengguna berdasarkan primary role",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "ctrl_system_activity",
    appKey: "control",
    title: "System Activity",
    category: "Governance",
    description: "Distribusi aktivitas sistem berdasarkan entitas audit",
    defaultW: 6,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "medium",
    sizePresets: CHART_SIZE_PRESETS,
  },
  {
    id: "ctrl_recent_logs",
    appKey: "control",
    title: "Recent Audit Logs",
    category: "Governance",
    description: "Aktivitas audit terbaru lintas aplikasi",
    defaultW: 8,
    defaultH: 4,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
  {
    id: "ctrl_permission_changes",
    appKey: "control",
    title: "Permission Changes",
    category: "Governance",
    description: "Riwayat perubahan role, permission, dan user",
    defaultW: 8,
    defaultH: 3,
    minW: 6,
    minH: 3,
    defaultPreset: "large",
    sizePresets: LIST_SIZE_PRESETS,
  },
];

export const CONTROL_DEFAULT_LAYOUT: WidgetInstance[] = [
  { instanceId: "ctrl-1", widgetId: "ctrl_active_users", x: 0, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "ctrl-2", widgetId: "ctrl_inactive_users", x: 4, y: 0, w: 2, h: 2, sizePreset: "small" },
  { instanceId: "ctrl-3", widgetId: "ctrl_new_users", x: 6, y: 0, w: 2, h: 2, sizePreset: "small" },
  { instanceId: "ctrl-4", widgetId: "ctrl_total_users", x: 8, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "ctrl-5", widgetId: "ctrl_roles_count", x: 12, y: 0, w: 4, h: 2, sizePreset: "medium" },
  { instanceId: "ctrl-6", widgetId: "ctrl_role_distribution", x: 0, y: 2, w: 8, h: 4, sizePreset: "large" },
  { instanceId: "ctrl-7", widgetId: "ctrl_recent_logs", x: 8, y: 2, w: 8, h: 4, sizePreset: "large" },
];

export function ControlWidgetBoard({
  data,
  initialLayout,
}: {
  data: ControlWidgetBoardData;
  initialLayout?: WidgetInstance[] | null;
}) {
  const { formatNumber, t } = usePreferences();
  return (
    <DashboardWidgetBuilder
      appKey="control"
      title="Central Control Overview"
      definitions={CONTROL_WIDGET_DEFINITIONS}
      defaultLayout={CONTROL_DEFAULT_LAYOUT}
      initialLayout={initialLayout}
      renderWidget={(instance, def) => {
        const preset = resolveWidgetSizePreset(def, instance);

        switch (instance.widgetId) {
          case "ctrl_total_users":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Total Users</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-violet text-violet-900 dark:text-violet-200 flex items-center justify-center">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  <AnimatedCountUp value={data.totalUsers} formatter={formatNumber} />
                </p>
                {preset === "large" && (
                  <BentoSegmentedBar
                    segments={[
                      { label: "Aktif", value: data.activeUsers, colorClass: "bg-success" },
                      { label: "Nonaktif", value: data.inactiveUsers, colorClass: "bg-muted-foreground/40" },
                    ]}
                  />
                )}
                {preset !== "small" && (
                  <Link href="/control/users" className="text-[11px] font-medium text-primary hover:underline">
                    Kelola Pengguna
                  </Link>
                )}
              </div>
            );

          case "ctrl_active_users":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Active Users</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-mint text-emerald-900 dark:text-emerald-200 flex items-center justify-center">
                    <UserCheck className="h-4 w-4" />
                  </span>
                </div>
                {preset === "large" ? (
                  <BentoSemiGauge
                    value={data.activeUsers}
                    max={Math.max(1, data.totalUsers)}
                    label={t("common.active")}
                    strokeColor="hsl(var(--success))"
                  />
                ) : (
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-success">
                    <AnimatedCountUp value={data.activeUsers} formatter={formatNumber} />
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {preset === "small"
                    ? "Aktif"
                    : `${data.totalUsers > 0 ? Math.round((data.activeUsers / data.totalUsers) * 100) : 0}% dari total akun`}
                </p>
              </div>
            );

          case "ctrl_inactive_users":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">Inactive Users</span>}
                  <span className="h-8 w-8 rounded-xl bg-muted text-muted-foreground flex items-center justify-center">
                    <UserX className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  {data.inactiveUsers}
                </p>
                <p className="text-[11px] text-muted-foreground">Akun nonaktif</p>
              </div>
            );

          case "ctrl_new_users":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  {preset !== "small" && <span className="font-medium">New Users (30h)</span>}
                  <span className="h-8 w-8 rounded-xl bg-bento-violet text-violet-900 dark:text-violet-200 flex items-center justify-center">
                    <UserPlus className="h-4 w-4" />
                  </span>
                </div>
                <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                  +{data.newUsers30d}
                </p>
                <p className="text-[11px] text-muted-foreground">30 hari terakhir</p>
              </div>
            );

          case "ctrl_roles_count":
            return (
              <div className="flex flex-col justify-between h-full gap-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-medium">Organization Overview</span>
                  <span className="h-8 w-8 rounded-xl bg-bento-violet text-violet-900 dark:text-violet-200 flex items-center justify-center">
                    <KeyRound className="h-4 w-4" />
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl bg-muted/40 px-2.5 py-2">
                    <span className="text-[10px] text-muted-foreground block">Roles</span>
                    <span className="text-base font-bold tabular-nums">{data.totalRoles}</span>
                  </div>
                  <div className="rounded-xl bg-muted/40 px-2.5 py-2">
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <Building2 className="h-2.5 w-2.5" /> Cabang
                    </span>
                    <span className="text-base font-bold tabular-nums">{data.totalBranches}</span>
                  </div>
                  <div className="rounded-xl bg-muted/40 px-2.5 py-2">
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                      <LayoutGrid className="h-2.5 w-2.5" /> Apps
                    </span>
                    <span className="text-base font-bold tabular-nums">{data.activeApps}</span>
                  </div>
                </div>
              </div>
            );

          case "ctrl_application_usage":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Application Registry</p>
                  <Link href="/control/apps" className="text-[11px] font-medium text-primary hover:underline">
                    Kelola Apps
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.appsList.map((app) => (
                    <div
                      key={app.key}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <span className="font-medium">{app.name}</span>
                      <Badge variant={app.is_enabled ? "success" : "secondary"}>
                        {app.is_enabled ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            );

          case "ctrl_role_distribution":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Role Distribution</p>
                  <Link href="/control/roles" className="text-[11px] font-medium text-primary hover:underline">
                    Kelola Role
                  </Link>
                </div>
                <BentoDonutChart
                  segments={data.roleDistribution.map((r) => ({
                    label: r.role,
                    value: r.count,
                  }))}
                  centerLabel={t("charts.total")}
                />
              </div>
            );

          case "ctrl_system_activity":
            return (
              <div className="space-y-3 h-full flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">System Activity by Entity</p>
                  <Activity className="h-3.5 w-3.5 text-primary" />
                </div>
                <BentoBarChart
                  data={data.systemActivityByEntity.map((e) => ({
                    label: e.entity,
                    value: e.count,
                  }))}
                  primaryLabel="Aktivitas"
                  heightClass={preset === "medium" ? "h-28" : "h-36"}
                />
              </div>
            );

          case "ctrl_recent_logs":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">Recent Audit Logs</p>
                  <Link href="/control/logs" className="text-[11px] font-medium text-primary hover:underline">
                    Lihat Semua
                  </Link>
                </div>
                <div className="space-y-2">
                  {data.recentLogs.slice(0, preset === "medium" ? 4 : 6).map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-2 text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-medium truncate">{l.action}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {l.user_name} · {l.entity_type}
                        </p>
                      </div>
                      <span className="text-[10px] text-muted-foreground tabular-nums shrink-0">
                        {formatDateTime(l.created_at)}
                      </span>
                    </div>
                  ))}
                  {data.recentLogs.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada aktivitas audit.
                    </p>
                  )}
                </div>
              </div>
            );

          case "ctrl_permission_changes":
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-foreground">
                    Permission &amp; Role Changes
                  </p>
                  <ShieldAlert className="h-3.5 w-3.5 text-primary" />
                </div>
                <div className="space-y-2">
                  {data.permissionChanges.slice(0, preset === "medium" ? 3 : 5).map((l) => (
                    <div
                      key={l.id}
                      className="flex items-center justify-between text-xs rounded-xl bg-muted/40 px-3 py-2"
                    >
                      <span className="font-mono truncate">{l.action}</span>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {l.user_name} · {formatDateTime(l.created_at)}
                      </span>
                    </div>
                  ))}
                  {data.permissionChanges.length === 0 && (
                    <p className="text-xs text-muted-foreground py-4 text-center">
                      Belum ada perubahan hak akses tercatat.
                    </p>
                  )}
                </div>
              </div>
            );

          default:
            return null;
        }
      }}
    />
  );
}

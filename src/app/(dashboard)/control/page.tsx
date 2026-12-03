import Link from "next/link";
import {
  Building2,
  KeyRound,
  LayoutGrid,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAppAccess } from "@/lib/core/context";
import { PageHeader } from "@/components/kit/page-header";
import { StatCard } from "@/components/kit/stat-card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function ControlOverviewPage() {
  const ctx = await requireAppAccess("control");
  const admin = createAdminClient();

  const [usersRes, rolesRes, branchesRes, appsRes, logsRes] = await Promise.all([
    admin.from("profiles").select("id, is_active"),
    admin.from("roles").select("id"),
    admin.from("branches").select("id"),
    admin.from("platform_apps").select("key, is_enabled"),
    admin
      .from("audit_logs")
      .select("id, action, entity_type, created_at, profiles ( full_name )")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const totalUsers = usersRes.data?.length ?? 0;
  const activeUsers =
    usersRes.data?.filter((u) => u.is_active).length ?? 0;
  const totalRoles = rolesRes.error ? 5 : rolesRes.data?.length ?? 0;
  const totalBranches = branchesRes.error ? 1 : branchesRes.data?.length ?? 0;
  const activeApps = appsRes.error
    ? 3
    : appsRes.data?.filter((a) => a.is_enabled).length ?? 3;

  const cards = [
    {
      label: "User Platform",
      value: `${activeUsers} / ${totalUsers}`,
      sub: "User aktif",
      href: "/control/users",
      icon: Users,
    },
    {
      label: "Roles & Permissions",
      value: String(totalRoles),
      sub: "Role terdaftar",
      href: "/control/roles",
      icon: KeyRound,
    },
    {
      label: "Cabang & Organisasi",
      value: String(totalBranches),
      sub: "Cabang aktif",
      href: "/control/organization",
      icon: Building2,
    },
    {
      label: "Aplikasi Aktif",
      value: String(activeApps),
      sub: "Warehouse, Finance, Control",
      href: "/control/apps",
      icon: LayoutGrid,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Central Control"
        description="Pusat kendali identitas pengguna, hak akses, organisasi, dan audit log Central Business OS"
        meta={
          <Badge variant="outline" className="font-mono text-[11px] text-primary border-primary/30 bg-primary/5">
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.label} href={c.href} className="block group">
              <StatCard
                label={c.label}
                value={c.value}
                hint={c.sub}
                icon={<Icon className="h-4 w-4" />}
                className="transition-colors group-hover:border-primary/40"
              />
            </Link>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between border-b border-border/70 pb-3.5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-primary" />
            <CardTitle className="text-sm">Audit Log Terbaru</CardTitle>
          </div>
          <Link
            href="/control/logs"
            className="text-xs font-medium text-primary hover:underline"
          >
            Lihat semua
          </Link>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-border/70">
          {(logsRes.data ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-xs text-muted-foreground">
              Belum ada aktivitas tercatat.
            </p>
          ) : (
            (logsRes.data ?? []).map((log) => {
              const prof = Array.isArray(log.profiles)
                ? log.profiles[0]
                : log.profiles;
              return (
                <div
                  key={log.id}
                  className="px-5 py-3 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      {log.action}
                    </span>
                    <span className="text-muted-foreground mx-1.5">·</span>
                    <span className="text-muted-foreground">{log.entity_type}</span>
                    <span className="text-muted-foreground ml-2">
                      oleh {prof?.full_name ?? "System"}
                    </span>
                  </div>
                  <span className="text-muted-foreground tabular-nums">
                    {new Date(log.created_at).toLocaleString("id-ID")}
                  </span>
                </div>
              );
            })
          )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

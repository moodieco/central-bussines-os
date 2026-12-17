"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  CheckSquare,
  ChevronRight,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FileText,
  GitCompareArrows,
  History,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  QrCode,
  Receipt,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Tags,
  Truck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getNavItemsForRole, NAV_ITEMS, ROLE_LABELS } from "@/lib/auth/rbac";
import {
  CONTROL_NAV_ITEMS,
  DEFAULT_PLATFORM_APPS,
  detectActiveApp,
  FINANCE_NAV_ITEMS,
  PAYROLL_NAV_ITEMS,
  PRODUCTION_NAV_ITEMS,
  type AppNavItem,
} from "@/lib/core/apps";
import { cn } from "@/lib/utils";
import type {
  AppKey,
  Permission,
  PlatformContext,
  UserProfile,
} from "@/types/domain";
import { ThemeToggle } from "./ThemeToggle";
import { AppLauncher } from "./AppLauncher";
import { ProfileMenu } from "./ProfileMenu";
import { usePreferences } from "@/components/providers/PreferencesProvider";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Archive,
  LayoutDashboard,
  Boxes,
  ArrowDownLeft,
  QrCode,
  History,
  Package,
  Printer,
  CheckSquare,
  SlidersHorizontal,
  ClipboardList,
  BarChart3,
  Users,
  ShieldAlert,
  Landmark,
  ShieldCheck,
  ArrowLeftRight,
  Receipt,
  FileSpreadsheet,
  Tags,
  Layers,
  BookOpen,
  KeyRound,
  Building2,
  LayoutGrid,
  Settings,
  Factory,
  FileText,
  Truck,
  PackageCheck,
  ShoppingBag,
  GitCompareArrows,
  Wallet,
};

const APP_BRANDING: Record<
  AppKey,
  {
    title: string;
    shortTitle: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
    pillClass: string;
    homeHref: string;
  }
> = {
  warehouse: {
    title: "Warehouse OS",
    shortTitle: "Warehouse",
    subtitle: "Central Business OS",
    icon: Boxes,
    badgeClass:
      "bg-bento-yellow text-zinc-900 dark:text-amber-100 border border-amber-300/60 dark:border-amber-500/30",
    pillClass:
      "bg-bento-yellow/80 text-zinc-900 dark:text-amber-200 border-amber-300/60 dark:border-amber-500/30",
    homeHref: "/",
  },
  finance: {
    title: "Finance OS",
    shortTitle: "Finance",
    subtitle: "Central Business OS",
    icon: Landmark,
    badgeClass:
      "bg-bento-mint text-emerald-900 dark:text-emerald-100 border border-emerald-300/60 dark:border-emerald-500/30",
    pillClass:
      "bg-bento-mint/80 text-emerald-900 dark:text-emerald-200 border-emerald-300/60 dark:border-emerald-500/30",
    homeHref: "/finance",
  },
  control: {
    title: "Central Control",
    shortTitle: "Control",
    subtitle: "CORE Administration",
    icon: ShieldCheck,
    badgeClass:
      "bg-bento-violet text-violet-900 dark:text-violet-100 border border-violet-300/60 dark:border-violet-500/30",
    pillClass:
      "bg-bento-violet/80 text-violet-900 dark:text-violet-200 border-violet-300/60 dark:border-violet-500/30",
    homeHref: "/control",
  },
  production: {
    title: "Production OS",
    shortTitle: "Production",
    subtitle: "Central Business OS",
    icon: Factory,
    badgeClass:
      "bg-bento-coral text-rose-900 dark:text-rose-100 border border-rose-300/60 dark:border-rose-500/30",
    pillClass:
      "bg-bento-coral/80 text-rose-900 dark:text-rose-200 border-rose-300/60 dark:border-rose-500/30",
    homeHref: "/production",
  },
  payroll: {
    title: "Payroll OS",
    shortTitle: "Payroll",
    subtitle: "Central Business OS",
    icon: Wallet,
    badgeClass:
      "bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-100 border border-sky-300/60 dark:border-sky-500/30",
    pillClass:
      "bg-sky-100/80 text-sky-900 dark:text-sky-200 border-sky-300/60 dark:border-sky-500/30",
    homeHref: "/payroll",
  },
};

interface AppShellProps {
  profile: UserProfile;
  platformContext?: PlatformContext | null;
  children: React.ReactNode;
}

export function AppShell({
  profile,
  platformContext,
  children,
}: AppShellProps) {
  const { t } = usePreferences();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [stickyApp, setStickyApp] = useState<AppKey | null>(null);

  useEffect(() => {
    const validApps: AppKey[] = ["warehouse", "finance", "production", "payroll", "control"];
    if (pathname.startsWith("/settings")) {
      const sp = new URLSearchParams(window.location.search);
      const qApp = sp.get("app") as AppKey | null;
      if (qApp && validApps.includes(qApp)) {
        setStickyApp(qApp);
        try {
          sessionStorage.setItem("cbos-active-app", qApp);
        } catch {
          // ignore
        }
        return;
      }
      try {
        const saved = sessionStorage.getItem("cbos-active-app") as AppKey | null;
        if (saved && validApps.includes(saved)) setStickyApp(saved);
      } catch {
        // ignore
      }
      return;
    }
    const detected = detectActiveApp(pathname);
    setStickyApp(detected);
    try {
      sessionStorage.setItem("cbos-active-app", detected);
    } catch {
      // ignore
    }
  }, [pathname]);

  const activeApp = detectActiveApp(pathname, stickyApp);
  const brand = APP_BRANDING[activeApp];
  const BrandIcon = brand.icon;

  const accessibleApps =
    platformContext?.accessibleApps ??
    DEFAULT_PLATFORM_APPS.filter((a) =>
      profile.role === "owner" ? true : a.key === "warehouse"
    );

  const userPermissions: Permission[] = platformContext?.permissions ?? [];

  const filterAppNav = (items: AppNavItem[]) =>
    items.filter((item) => {
      if (!item.requiredPermission) return true;
      if (platformContext) {
        return userPermissions.includes(item.requiredPermission);
      }
      return profile.role === "owner";
    });

  const navLabel = (rawLabel: string) => {
    const translated = t(`nav.${rawLabel}`);
    return translated === `nav.${rawLabel}` ? rawLabel : translated;
  };
  const groupLabel = (rawGroup: string) => {
    const translated = t(`navGroups.${rawGroup}`);
    return translated === `navGroups.${rawGroup}` ? rawGroup : translated;
  };

  let navItems: AppNavItem[] = [];
  let groups: string[] = [];

  if (activeApp === "finance") {
    navItems = filterAppNav(FINANCE_NAV_ITEMS);
    groups = ["Overview", "Operations", "Costing & Valuation", "Accounting"];
  } else if (activeApp === "payroll") {
    navItems = filterAppNav(PAYROLL_NAV_ITEMS);
    groups = ["Payroll"];
  } else if (activeApp === "control") {
    navItems = filterAppNav(CONTROL_NAV_ITEMS);
    groups = ["Core", "Access & Identity", "Platform", "Governance"];
  } else if (activeApp === "production") {
    navItems = filterAppNav(PRODUCTION_NAV_ITEMS);
    groups = ["Overview", "Raw Materials", "Production", "Management"];
  } else {
    navItems = filterAppNav(
      NAV_ITEMS.map((item) => ({
        label: item.label,
        href: item.href,
        icon: item.icon,
        group: item.group,
        requiredPermission: item.requiredPermission,
        exact: item.href === "/",
      }))
    );
    groups = ["General", "Products", "Operations", "Management"];
  }

  // Keyboard shortcuts: Cmd/Ctrl+K for command menu, Cmd/Ctrl+B for sidebar collapse
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setCollapsed((v) => !v);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const currentNavItem = useMemo(() => {
    return navItems.find((item) =>
      item.exact
        ? pathname === item.href
        : pathname === item.href || pathname.startsWith(`${item.href}/`)
    );
  }, [navItems, pathname]);

  const commandLinks = useMemo(() => {
    const allowedKeys = new Set(accessibleApps.map((a) => a.key));
    const list: Array<{ app: AppKey; appLabel: string; label: string; href: string; icon: string }> = [];
    if (allowedKeys.has("warehouse")) {
      for (const item of getNavItemsForRole(profile.role)) {
        list.push({ app: "warehouse", appLabel: "Warehouse", label: item.label, href: item.href, icon: item.icon });
      }
    }
    if (allowedKeys.has("finance")) {
      for (const item of filterAppNav(FINANCE_NAV_ITEMS)) {
        list.push({ app: "finance", appLabel: "Finance", label: item.label, href: item.href, icon: item.icon });
      }
    }
    if (allowedKeys.has("production")) {
      for (const item of filterAppNav(PRODUCTION_NAV_ITEMS)) {
        list.push({ app: "production", appLabel: "Production", label: item.label, href: item.href, icon: item.icon });
      }
    }
    if (allowedKeys.has("payroll")) {
      for (const item of filterAppNav(PAYROLL_NAV_ITEMS)) {
        list.push({ app: "payroll", appLabel: "Payroll", label: item.label, href: item.href, icon: item.icon });
      }
    }
    if (allowedKeys.has("control")) {
      for (const item of filterAppNav(CONTROL_NAV_ITEMS)) {
        list.push({ app: "control", appLabel: "Central Control", label: item.label, href: item.href, icon: item.icon });
      }
    }
    if (!cmdQuery.trim()) return list;
    const q = cmdQuery.toLowerCase();
    return list.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.appLabel.toLowerCase().includes(q) ||
        i.href.toLowerCase().includes(q)
    );
  }, [accessibleApps, cmdQuery, profile.role, userPermissions]);

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  const initials = profile.full_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  const renderSidebar = (isMobile = false) => {
    const isMini = !isMobile && collapsed;
    return (
      <div
        className={cn(
          "flex flex-col h-full bg-sidebar text-sidebar-foreground border-r border-sidebar-border transition-all duration-200",
          isMini ? "w-[68px]" : "w-64"
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            "h-14 flex items-center border-b border-sidebar-border shrink-0",
            isMini ? "justify-center px-2" : "justify-between px-4"
          )}
        >
          <Link
            href={brand.homeHref}
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div
              className={cn(
                "h-8 w-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm",
                brand.badgeClass
              )}
            >
              <BrandIcon className="h-4 w-4" />
            </div>
            {!isMini && (
              <div className="leading-tight min-w-0">
                <span className="block font-heading font-semibold text-sm tracking-tight text-sidebar-foreground truncate">
                  {brand.title}
                </span>
                <span className="block text-[10px] font-medium text-muted-foreground truncate">
                  {brand.subtitle}
                </span>
              </div>
            )}
          </Link>
          {isMobile && (
            <button
              onClick={() => setMobileOpen(false)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-sidebar-accent"
              aria-label="Tutup menu"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {groups.map((group) => {
            const items = navItems.filter((item) => item.group === group);
            if (items.length === 0) return null;

            return (
              <div key={group}>
                {!isMini && (
                  <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                    {groupLabel(group)}
                  </p>
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = ICON_MAP[item.icon] ?? Boxes;
                    const displayLabel = navLabel(item.label);
                    const isInvParent =
                      item.href === "/inventory" && pathname.startsWith("/inventory/adjustments");
                    const isProdParent =
                      item.href === "/products" && pathname.startsWith("/products/qr-labels");
                    const isParentOnly = isInvParent || isProdParent;
                    const active = item.exact
                      ? pathname === item.href
                      : isParentOnly
                      ? true
                      : pathname === item.href ||
                        pathname.startsWith(`${item.href}/`);

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={isMini ? displayLabel : undefined}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex items-center justify-between gap-2.5 rounded-xl text-[13px] font-medium transition-all duration-150",
                          isMini ? "justify-center px-2 py-2.5" : "px-3 py-2",
                          active
                            ? isParentOnly
                              ? "bg-sidebar-primary/15 text-sidebar-primary border border-sidebar-primary/30"
                              : "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                        )}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          {!isMini && <span className="truncate">{displayLabel}</span>}
                        </span>
                        {!isMini && isParentOnly && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sidebar-primary/15 text-sidebar-primary">
                            Parent
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <div
      data-app={activeApp}
      className="min-h-screen flex bg-page text-foreground"
    >
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 no-print">
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full">{renderSidebar(true)}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Chronicle Header */}
        <header className="sticky top-0 z-30 h-14 bg-background/90 backdrop-blur border-b border-border/80 flex items-center justify-between gap-3 px-4 md:px-6 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              aria-label="Buka menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              onClick={() => setCollapsed((v) => !v)}
              className="hidden lg:inline-flex p-1.5 -ml-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              title={collapsed ? "Perluas sidebar (⌘B)" : "Ciutkan sidebar (⌘B)"}
              aria-label="Toggle sidebar"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            {/* Breadcrumbs */}
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-sm min-w-0"
            >
              <Link
                href={brand.homeHref}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-medium border shrink-0",
                  brand.pillClass
                )}
              >
                <BrandIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{brand.shortTitle}</span>
              </Link>
              {currentNavItem && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  <span className="font-medium text-foreground truncate">
                    {navLabel(currentNavItem.label)}
                  </span>
                </>
              )}
            </nav>
          </div>

          {/* Right Toolbar */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setCmdQuery("");
                setCmdOpen(true);
              }}
              className="h-9 px-2.5 sm:w-52 rounded-lg border border-border/80 bg-card text-muted-foreground hover:text-foreground hover:bg-muted/60 flex items-center justify-between gap-2 text-xs transition-colors"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("common.searchPlaceholder")}</span>
              </span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ⌘K
              </kbd>
            </button>

            <ThemeToggle compact />
            <AppLauncher apps={accessibleApps} activeApp={activeApp} profile={profile} />
            <ProfileMenu
              profile={profile}
              email={platformContext?.email ?? null}
              activeApp={activeApp}
              onLogout={handleLogout}
            />
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Command Palette Modal (⌘K) */}
      {cmdOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4 no-print">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setCmdOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-popover text-popover-foreground shadow-surface-raised overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border/80">
              <Search className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder={t("common.commandPlaceholder")}
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
              />
              <button
                onClick={() => setCmdOpen(false)}
                className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-border text-muted-foreground hover:text-foreground"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {commandLinks.map((item) => {
                const Icon = ICON_MAP[item.icon] ?? Boxes;
                return (
                  <Link
                    key={`${item.app}-${item.href}`}
                    href={item.href}
                    onClick={() => setCmdOpen(false)}
                    className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm hover:bg-muted transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="font-medium text-foreground truncate">
                        {navLabel(item.label)}
                      </span>
                    </span>
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground shrink-0">
                      {item.appLabel}
                    </span>
                  </Link>
                );
              })}
              {commandLinks.length === 0 && (
                <p className="text-center text-xs text-muted-foreground py-6">
                  Tidak ada halaman yang cocok.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

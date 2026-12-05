import type { Permission, UserRole } from "@/types/domain";

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  owner: [
    "inventory:read",
    "product:write",
    "stock_in:create",
    "outbound:scan",
    "qr:print",
    "transactions:read",
    "finishing:manage",
    "requests:create",
    "reports:read",
    "finance:read",
    "finance:write",
    "finance:approve",
    "hpp:manage",
    "accounting:post",
    "sales.view",
    "sales.transaction.create",
    "sales.transaction.edit",
    "sales.transaction.cancel",
    "sales.discount.manage",
    "sales.reports.view",
    "sales.reconciliation.view",
    "users:manage",
    "roles:manage",
    "org:manage",
    "apps:manage",
    "settings:manage",
    "audit:read",
  ],
  super_admin: [
    "inventory:read",
    "product:write",
    "stock_in:create",
    "outbound:scan",
    "qr:print",
    "transactions:read",
    "finishing:manage",
    "requests:create",
    "reports:read",
    "finance:read",
    "finance:write",
    "finance:approve",
    "hpp:manage",
    "accounting:post",
    "sales.view",
    "sales.transaction.create",
    "sales.transaction.edit",
    "sales.transaction.cancel",
    "sales.discount.manage",
    "sales.reports.view",
    "sales.reconciliation.view",
    "users:manage",
    "roles:manage",
    "org:manage",
    "apps:manage",
    "audit:read",
  ],
  admin: [
    "inventory:read",
    "product:write",
    "stock_in:create",
    "outbound:scan",
    "qr:print",
    "transactions:read",
    "finishing:manage",
    "reports:read",
    "users:manage",
    "audit:read",
  ],
  manager: [
    "inventory:read",
    "product:write",
    "stock_in:create",
    "outbound:scan",
    "transactions:read",
    "reports:read",
    "sales.view",
    "sales.transaction.create",
    "sales.transaction.edit",
    "sales.discount.manage",
    "sales.reports.view",
    "sales.reconciliation.view",
  ],
  supervisor: [
    "inventory:read",
    "stock_in:create",
    "outbound:scan",
    "transactions:read",
    "finishing:manage",
    "sales.view",
    "sales.transaction.create",
  ],
  staff: [
    "inventory:read",
    "outbound:scan",
    "qr:print",
  ],
  warehouse: [
    "inventory:read",
    "outbound:scan",
    "qr:print",
    "transactions:read",
  ],
  finishing: [
    "inventory:read",
    "finishing:manage",
    "qr:print",
  ],
  marketer: [
    "inventory:read",
    "requests:create",
    "reports:read",
  ],
  host_live: [
    "inventory:read",
    "sales.view",
    "sales.transaction.create",
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function getRolePermissions(role: UserRole): Permission[] {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function getDefaultRouteForRole(role: UserRole): string {
  if (role === "warehouse") {
    return "/stock-out";
  }
  if (role === "host_live") {
    return "/sales";
  }
  return "/";
}

export interface NavItem {
  label: string;
  href: string;
  icon: string;
  group: "General" | "Products" | "Operations" | "Management";
  requiredPermission?: Permission;
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Overview", href: "/", icon: "LayoutDashboard", group: "General" },
  {
    label: "Inventory",
    href: "/inventory",
    icon: "Boxes",
    group: "General",
    requiredPermission: "inventory:read",
  },
  {
    label: "Stock In",
    href: "/stock-in",
    icon: "ArrowDownLeft",
    group: "General",
    requiredPermission: "stock_in:create",
  },
  {
    label: "Stock Out",
    href: "/stock-out",
    icon: "QrCode",
    group: "General",
    requiredPermission: "outbound:scan",
  },
  {
    label: "Transactions",
    href: "/transactions",
    icon: "History",
    group: "General",
    requiredPermission: "transactions:read",
  },
  {
    label: "Products & SKU",
    href: "/products",
    icon: "Package",
    group: "Products",
    requiredPermission: "product:write",
  },
  {
    label: "QR Labels",
    href: "/products/qr-labels",
    icon: "Printer",
    group: "Products",
    requiredPermission: "qr:print",
  },
  {
    label: "Finishing & QC",
    href: "/finishing",
    icon: "CheckSquare",
    group: "Operations",
    requiredPermission: "finishing:manage",
  },
  {
    label: "Adjustments",
    href: "/inventory/adjustments",
    icon: "SlidersHorizontal",
    group: "Operations",
    requiredPermission: "transactions:read",
  },
  {
    label: "Marketing Requests",
    href: "/requests",
    icon: "ClipboardList",
    group: "Operations",
    requiredPermission: "inventory:read",
  },
  {
    label: "Daily Report",
    href: "/reports",
    icon: "BarChart3",
    group: "Management",
    requiredPermission: "reports:read",
  },
];

export function getNavItemsForRole(role: UserRole): NavItem[] {
  return NAV_ITEMS.filter(
    (item) => !item.requiredPermission || hasPermission(role, item.requiredPermission)
  );
}

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: "Owner",
  super_admin: "Super Admin",
  admin: "Admin",
  manager: "Manager",
  supervisor: "Supervisor",
  staff: "Staff",
  warehouse: "Warehouse",
  finishing: "Finishing",
  marketer: "Marketer",
  host_live: "Host Live",
};

import type { AppKey, Permission, PlatformApp } from "@/types/domain";

export interface AppNavItem {
  label: string;
  href: string;
  icon: string;
  group: string;
  requiredPermission?: Permission;
  exact?: boolean;
}

export const DEFAULT_PLATFORM_APPS: PlatformApp[] = [
  {
    key: "warehouse",
    name: "Warehouse",
    description: "Stok, produk & SKU, stock-in, outbound QR, dan QC",
    base_path: "/",
    icon: "Boxes",
    color: "slate",
    is_enabled: true,
    sort_order: 1,
  },
  {
    key: "finance",
    name: "Finance",
    description: "Kas & bank, transaksi, piutang/hutang, HPP, valuasi, akuntansi",
    base_path: "/finance",
    icon: "Landmark",
    color: "emerald",
    is_enabled: true,
    sort_order: 2,
  },
  {
    key: "control",
    name: "Central Control",
    description: "Manajemen user, role, hak akses, organisasi, dan audit log",
    base_path: "/control",
    icon: "ShieldCheck",
    color: "indigo",
    is_enabled: true,
    sort_order: 3,
  },
  {
    key: "sales",
    name: "Sales",
    description: "Transaksi penjualan, retur, rekonsiliasi outbound, dan analitik",
    base_path: "/sales",
    icon: "ShoppingBag",
    color: "amber",
    is_enabled: true,
    sort_order: 4,
  },
];

export const SALES_NAV_ITEMS: AppNavItem[] = [
  {
    label: "Sales Dashboard",
    href: "/sales",
    icon: "LayoutDashboard",
    group: "Overview",
    requiredPermission: "sales.view",
    exact: true,
  },
  {
    label: "Sales Transactions",
    href: "/sales/transactions",
    icon: "ShoppingBag",
    group: "Operations",
    requiredPermission: "sales.view",
  },
  {
    label: "Sales vs Warehouse",
    href: "/sales/reconciliation",
    icon: "GitCompareArrows",
    group: "Operations",
    requiredPermission: "sales.reconciliation.view",
  },
  {
    label: "Sales Analytics",
    href: "/sales/analytics",
    icon: "BarChart3",
    group: "Reporting",
    requiredPermission: "sales.reports.view",
  },
];

export const FINANCE_NAV_ITEMS: AppNavItem[] = [
  {
    label: "Financial Dashboard",
    href: "/finance",
    icon: "LayoutDashboard",
    group: "Overview",
    requiredPermission: "finance:read",
    exact: true,
  },
  {
    label: "Transactions",
    href: "/finance/transactions",
    icon: "ArrowLeftRight",
    group: "Operations",
    requiredPermission: "finance:read",
  },
  {
    label: "Cash & Bank",
    href: "/finance/cash-bank",
    icon: "Landmark",
    group: "Operations",
    requiredPermission: "finance:read",
  },
  {
    label: "Accounts Receivable",
    href: "/finance/receivables",
    icon: "Receipt",
    group: "Operations",
    requiredPermission: "finance:read",
  },
  {
    label: "Accounts Payable",
    href: "/finance/payables",
    icon: "FileSpreadsheet",
    group: "Operations",
    requiredPermission: "finance:read",
  },
  {
    label: "Payroll & Gaji",
    href: "/finance/payroll",
    icon: "Users",
    group: "Operations",
    requiredPermission: "finance:read",
  },
  {
    label: "Cost & HPP",
    href: "/finance/hpp",
    icon: "Tags",
    group: "Costing & Valuation",
    requiredPermission: "finance:read",
  },
  {
    label: "Inventory Valuation",
    href: "/finance/valuation",
    icon: "Layers",
    group: "Costing & Valuation",
    requiredPermission: "finance:read",
  },
  {
    label: "Accounting & Ledger",
    href: "/finance/accounting",
    icon: "BookOpen",
    group: "Accounting",
    requiredPermission: "finance:read",
  },
  {
    label: "Finance Reports",
    href: "/finance/reports",
    icon: "BarChart3",
    group: "Accounting",
    requiredPermission: "finance:read",
  },
];

export const CONTROL_NAV_ITEMS: AppNavItem[] = [
  {
    label: "Control Overview",
    href: "/control",
    icon: "LayoutDashboard",
    group: "Core",
    exact: true,
  },
  {
    label: "User Management",
    href: "/control/users",
    icon: "Users",
    group: "Access & Identity",
    requiredPermission: "users:manage",
  },
  {
    label: "Roles & Permissions",
    href: "/control/roles",
    icon: "KeyRound",
    group: "Access & Identity",
    requiredPermission: "roles:manage",
  },
  {
    label: "Organization",
    href: "/control/organization",
    icon: "Building2",
    group: "Platform",
    requiredPermission: "org:manage",
  },
  {
    label: "App Management",
    href: "/control/apps",
    icon: "LayoutGrid",
    group: "Platform",
    requiredPermission: "apps:manage",
  },
  {
    label: "Audit Logs",
    href: "/control/logs",
    icon: "ShieldAlert",
    group: "Governance",
    requiredPermission: "audit:read",
  },
  {
    label: "Platform Settings",
    href: "/control/settings",
    icon: "Settings",
    group: "Governance",
    requiredPermission: "settings:manage",
  },
];

export function detectActiveApp(pathname: string): AppKey {
  if (pathname.startsWith("/finance")) return "finance";
  if (pathname.startsWith("/control")) return "control";
  if (pathname.startsWith("/sales")) return "sales";
  return "warehouse";
}

export const ALL_PERMISSION_GROUPS: {
  appKey: AppKey;
  appLabel: string;
  permissions: { key: Permission; label: string; description: string }[];
}[] = [
  {
    appKey: "warehouse",
    appLabel: "Warehouse",
    permissions: [
      { key: "inventory:read", label: "Inventory Read", description: "Lihat stok & dashboard" },
      { key: "product:write", label: "Product & SKU Write", description: "Buat & edit produk/SKU" },
      { key: "stock_in:create", label: "Stock In Create", description: "Input barang masuk" },
      { key: "outbound:scan", label: "Stock Out & Scan", description: "Scan QR & stock out manual" },
      { key: "qr:print", label: "QR Print", description: "Cetak label QR" },
      { key: "transactions:read", label: "Transactions Read", description: "Lihat mutasi & adjustment" },
      { key: "finishing:manage", label: "Finishing & QC", description: "Kelola batch finishing" },
      { key: "requests:create", label: "Marketing Requests", description: "Buat permintaan marketing" },
      { key: "reports:read", label: "Warehouse Reports", description: "Lihat laporan harian gudang" },
    ],
  },
  {
    appKey: "finance",
    appLabel: "Finance",
    permissions: [
      { key: "finance:read", label: "Finance Read", description: "Lihat dashboard, kas, transaksi, laporan" },
      { key: "finance:write", label: "Finance Write", description: "Buat transaksi, invoice, tagihan, akun kas" },
      { key: "finance:approve", label: "Finance Approve", description: "Setujui transaksi & rekonsiliasi" },
      { key: "hpp:manage", label: "Cost & HPP Manage", description: "Input & kelola versi HPP & batch" },
      { key: "accounting:post", label: "Accounting Post", description: "Posting jurnal & tutup periode" },
    ],
  },
  {
    appKey: "sales",
    appLabel: "Sales",
    permissions: [
      { key: "sales.view", label: "Sales View", description: "Lihat dashboard & transaksi penjualan" },
      { key: "sales.transaction.create", label: "Create Sales", description: "Buat order penjualan baru" },
      { key: "sales.transaction.edit", label: "Edit Sales", description: "Edit transaksi penjualan" },
      { key: "sales.transaction.cancel", label: "Cancel / Return Sales", description: "Batalkan order & proses retur" },
      { key: "sales.discount.manage", label: "Manage Discounts", description: "Atur diskon penjualan" },
      { key: "sales.reports.view", label: "Sales Analytics", description: "Lihat laporan & analitik penjualan" },
      { key: "sales.reconciliation.view", label: "Sales vs Warehouse", description: "Lihat dashboard rekonsiliasi outbound" },
    ],
  },
  {
    appKey: "control",
    appLabel: "Central Control",
    permissions: [
      { key: "users:manage", label: "User Management", description: "Kelola user & profil karyawan" },
      { key: "roles:manage", label: "Roles & Permissions", description: "Kelola role & hak akses" },
      { key: "org:manage", label: "Organization", description: "Kelola perusahaan, cabang & departemen" },
      { key: "apps:manage", label: "App Management", description: "Aktifkan modul & akses aplikasi" },
      { key: "audit:read", label: "Audit Logs", description: "Lihat audit log seluruh platform" },
      { key: "settings:manage", label: "Platform Settings", description: "Pengaturan global platform" },
    ],
  },
];

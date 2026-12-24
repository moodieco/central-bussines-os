import type { AppKey, Permission, PlatformApp } from "@/types/domain";

export interface AppNavItem {
  label: string;
  href: string;
  icon: string;
  group: string;
  requiredPermission?: Permission;
  exact?: boolean;
}

export const CANONICAL_APP_ORDER: AppKey[] = [
  "control",
  "finance",
  "payroll",
  "production",
  "warehouse",
];

export const DEFAULT_PLATFORM_APPS: PlatformApp[] = [
  {
    key: "control",
    name: "Central Control",
    description: "Manajemen karyawan, user, role, hak akses, dokumen, dan audit log",
    base_path: "/control",
    icon: "ShieldCheck",
    color: "indigo",
    is_enabled: true,
    sort_order: 1,
  },
  {
    key: "finance",
    name: "Finance",
    description: "Kas & bank, transaksi, piutang/hutang, valuasi, biaya produksi, akuntansi",
    base_path: "/finance",
    icon: "Landmark",
    color: "emerald",
    is_enabled: true,
    sort_order: 2,
  },
  {
    key: "payroll",
    name: "Payroll",
    description: "Performa sesi, gaji, insentif, dan pembayaran karyawan",
    base_path: "/payroll",
    icon: "Wallet",
    color: "violet",
    is_enabled: true,
    sort_order: 3,
  },
  {
    key: "production",
    name: "Production",
    description: "Pembelian kain, inventori bahan baku, produk & SKU, production order, vendor, dan Surat Jalan",
    base_path: "/production",
    icon: "Factory",
    color: "amber",
    is_enabled: true,
    sort_order: 4,
  },
  {
    key: "warehouse",
    name: "Warehouse",
    description: "Stok, stock-in, stock-out, adjustment, dan permintaan marketing",
    base_path: "/",
    icon: "Boxes",
    color: "slate",
    is_enabled: true,
    sort_order: 5,
  },
];

export const PRODUCTION_NAV_ITEMS: AppNavItem[] = [
  {
    label: "Production Dashboard",
    href: "/production",
    icon: "LayoutDashboard",
    group: "Overview",
    requiredPermission: "production.view",
    exact: true,
  },
  {
    label: "Fabric Procurement",
    href: "/production/procurement",
    icon: "ShoppingBag",
    group: "Raw Materials",
    requiredPermission: "production.procurement.view",
  },
  {
    label: "Fabric Inventory",
    href: "/production/fabrics",
    icon: "Layers",
    group: "Raw Materials",
    requiredPermission: "production.view",
  },
  {
    label: "Production Orders",
    href: "/production/orders",
    icon: "ClipboardList",
    group: "Production",
    requiredPermission: "production.view",
  },
  {
    label: "Products & SKU",
    href: "/production/products",
    icon: "Package",
    group: "Production",
    requiredPermission: "product:write",
  },
  {
    label: "Vendor",
    href: "/production/vendors",
    icon: "Users",
    group: "Management",
    requiredPermission: "production.view",
  },
  {
    label: "Daily Report",
    href: "/production/reports",
    icon: "BarChart3",
    group: "Management",
    requiredPermission: "production.view",
  },
];

export const PAYROLL_NAV_ITEMS: AppNavItem[] = [
  {
    label: "Dashboard",
    href: "/payroll",
    icon: "LayoutDashboard",
    group: "Payroll",
    requiredPermission: "finance.payroll.view",
    exact: true,
  },
  {
    label: "Employee Performance",
    href: "/payroll/performance",
    icon: "TrendingUp",
    group: "Payroll",
    requiredPermission: "finance.payroll.performance.view",
  },
  {
    label: "Payroll",
    href: "/payroll/payouts",
    icon: "Wallet",
    group: "Payroll",
    requiredPermission: "finance.payroll.view",
  },
  {
    label: "Incentive Rules",
    href: "/payroll/incentives",
    icon: "Tags",
    group: "Payroll",
    requiredPermission: "finance.payroll.bonus.manage",
  },
  {
    label: "Daily Report",
    href: "/payroll/reports",
    icon: "BarChart3",
    group: "Payroll",
    requiredPermission: "finance.payroll.view",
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
    label: "Inventory Valuation",
    href: "/finance/valuation",
    icon: "Layers",
    group: "Costing & Valuation",
    requiredPermission: "finance:read",
  },
  {
    label: "Production Costs",
    href: "/finance/production-costs",
    icon: "Factory",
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
    label: "Overview",
    href: "/control",
    icon: "LayoutDashboard",
    group: "Core",
    exact: true,
  },
  {
    label: "Employee Master",
    href: "/control/employees",
    icon: "Users",
    group: "Access & Identity",
    requiredPermission: "users:manage",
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
    label: "Daily Report",
    href: "/control/reports",
    icon: "BarChart3",
    group: "Governance",
    requiredPermission: "audit:read",
  },
  {
    label: "Pengaturan Dokumen",
    href: "/control/documents",
    icon: "FileText",
    group: "Governance",
    requiredPermission: "settings:manage",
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

export function detectActiveApp(pathname: string, fallbackApp?: AppKey | null): AppKey {
  if (pathname.startsWith("/finance")) return "finance";
  if (pathname.startsWith("/payroll")) return "payroll";
  if (pathname.startsWith("/control")) return "control";
  if (pathname.startsWith("/production")) return "production";
  if (pathname.startsWith("/settings") && fallbackApp) return fallbackApp;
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
      { key: "stock_in:create", label: "Stock In Create", description: "Input barang masuk" },
      { key: "outbound:scan", label: "Stock Out & Scan", description: "Scan QR & stock out manual" },
      { key: "qr:print", label: "QR Print", description: "Cetak label QR" },
      { key: "transactions:read", label: "Transactions Read", description: "Lihat mutasi & adjustment" },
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
      { key: "finance.prive.manage", label: "Prive & Tambah Modal", description: "Catat & lihat transaksi Prive / Tambah Modal" },
      { key: "finance.sensitive.view", label: "Lihat Nominal Sensitif (Sensor)", description: "Buka sensor transaksi Prive / sensitif di daftar transaksi" },
    ],
  },
  {
    appKey: "payroll",
    appLabel: "Payroll",
    permissions: [
      { key: "finance.payroll.view", label: "Payroll View", description: "Lihat dashboard & periode payroll" },
      { key: "finance.payroll.create", label: "Payroll Create", description: "Buat periode & entri payroll" },
      { key: "finance.payroll.edit", label: "Payroll Edit", description: "Edit sesi kerja & data payroll" },
      { key: "finance.payroll.calculate", label: "Payroll Calculate", description: "Jalankan kalkulasi payroll" },
      { key: "finance.payroll.approve", label: "Payroll Approve", description: "Approve periode payroll" },
      { key: "finance.payroll.pay", label: "Payroll Pay", description: "Proses pembayaran payroll" },
      { key: "finance.payroll.reverse", label: "Payroll Reverse", description: "Reverse/koreksi payroll" },
      { key: "finance.payroll.salary.manage", label: "Salary Settings", description: "Kelola tarif gaji & overtime" },
      { key: "finance.payroll.bonus.manage", label: "Bonus Rule Builder", description: "Kelola skema & tabel bonus" },
      { key: "finance.payroll.performance.view", label: "Performance View", description: "Lihat rekap performa & sesi kerja" },
      { key: "finance.payroll.export", label: "Payroll Export", description: "Export laporan payroll & performa" },
    ],
  },
  {
    appKey: "production",
    appLabel: "Production",
    permissions: [
      { key: "production.view", label: "Production View", description: "Lihat dashboard & data produksi" },
      { key: "production.order.create", label: "Create Production Order", description: "Buat Production Order baru" },
      { key: "production.order.edit", label: "Edit Production Order", description: "Edit Production Order" },
      { key: "production.order.approve", label: "Approve Production Order", description: "Setujui Production Order" },
      { key: "product:write", label: "Product & SKU Write", description: "Buat & edit produk/SKU" },
      { key: "production.procurement.view", label: "Procurement View", description: "Lihat pembelian kain" },
      { key: "production.procurement.create", label: "Procurement Create", description: "Buat & terima pembelian kain" },
      { key: "production.vendor.manage", label: "Vendor Manage", description: "Kelola direktori vendor penjahit" },
      { key: "production.dispatch.create", label: "Dispatch Create", description: "Kirim kain ke vendor" },
      { key: "production.dispatch.approve", label: "Dispatch Approve", description: "Setujui pengiriman ke vendor" },
      { key: "production.tracking.view", label: "Tracking View", description: "Lihat progres & timeline produksi" },
      { key: "production.receiving.create", label: "Receiving Create", description: "Catat penerimaan barang jadi" },
      { key: "production.receiving.approve", label: "Receiving Approve", description: "Finalisasi penerimaan ke Warehouse" },
      { key: "production.delivery_order.create", label: "Surat Jalan Create", description: "Buat & kelola Surat Jalan" },
      { key: "production.delivery_order.print", label: "Surat Jalan Print", description: "Preview & cetak Surat Jalan" },
      { key: "production.cost.view", label: "Production Cost View", description: "Lihat biaya produksi & HPP" },
      { key: "production.reports.view", label: "Production Reports", description: "Lihat laporan produksi" },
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

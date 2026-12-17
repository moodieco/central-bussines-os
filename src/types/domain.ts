export type UserRole =
  | "owner"
  | "super_manager"
  | "admin"
  | "finance"
  | "manager_warehouse"
  | "staff_warehouse"
  | "manager_production"
  | "staff_production"
  | "marketer"
  | "host_live"
  // Legacy backward-compatibility aliases
  | "super_admin"
  | "manager"
  | "supervisor"
  | "staff"
  | "warehouse"
  | "finishing";

export type AppKey = "warehouse" | "finance" | "production" | "payroll" | "control";

export type Permission =
  // Warehouse permissions
  | "inventory:read"
  | "product:write"
  | "stock_in:create"
  | "outbound:scan"
  | "qr:print"
  | "transactions:read"
  | "finishing:manage"
  | "requests:create"
  | "reports:read"
  // Finance permissions
  | "finance:read"
  | "finance:write"
  | "finance:approve"
  | "hpp:manage"
  | "accounting:post"
  | "finance.prive.manage"
  | "finance.sensitive.view"
  // Finance Payroll v2 permissions
  | "finance.payroll.view"
  | "finance.payroll.create"
  | "finance.payroll.edit"
  | "finance.payroll.calculate"
  | "finance.payroll.approve"
  | "finance.payroll.pay"
  | "finance.payroll.reverse"
  | "finance.payroll.salary.manage"
  | "finance.payroll.bonus.manage"
  | "finance.payroll.performance.view"
  | "finance.payroll.export"
  // Production permissions
  | "production.view"
  | "production.order.create"
  | "production.order.edit"
  | "production.order.approve"
  | "production.procurement.view"
  | "production.procurement.create"
  | "production.vendor.manage"
  | "production.dispatch.create"
  | "production.dispatch.approve"
  | "production.tracking.view"
  | "production.receiving.create"
  | "production.receiving.approve"
  | "production.delivery_order.create"
  | "production.delivery_order.print"
  | "production.cost.view"
  | "production.reports.view"
  // Central Control permissions
  | "users:manage"
  | "roles:manage"
  | "org:manage"
  | "apps:manage"
  | "settings:manage"
  | "audit:read";

export type StockMovementType =
  | "IN"
  | "OUT"
  | "ADJUSTMENT"
  | "FINISHING_IN"
  | "FINISHING_OUT";

export type OutboundSessionStatus = "active" | "completed" | "exception";
export type ScanStatus = "synced" | "rejected";

export interface UserProfile {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  organization_id?: string | null;
  branch_id?: string | null;
  department_id?: string | null;
  position_title?: string | null;
  phone?: string | null;
  employee_code?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformApp {
  key: AppKey;
  name: string;
  description: string;
  base_path: string;
  icon: string;
  color: string;
  is_enabled: boolean;
  sort_order: number;
}

export interface PlatformContext {
  profile: UserProfile;
  email: string | null;
  accessibleApps: PlatformApp[];
  permissions: Permission[];
  approvalPermissions: Permission[];
  roleCodes: string[];
  roleNames: string[];
  migrationReady: boolean;
}

export interface Product {
  id: string;
  product_code: string;
  name: string;
  category: string | null;
  description: string | null;
  image_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  sku: string;
  color: string;
  size: string;
  min_stock_threshold: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InventoryItem {
  variant_id: string;
  sku: string;
  color: string;
  size: string;
  min_stock_threshold: number;
  is_active: boolean;
  available_qty: number;
  finishing_qty: number;
  updated_at: string;
  product: {
    id: string;
    product_code: string;
    name: string;
    category: string | null;
  };
}

export interface StockMovementRecord {
  id: string;
  movement_code: string;
  variant_id: string;
  type: StockMovementType;
  quantity_delta: number;
  stock_before: number;
  stock_after: number;
  reference_type: string;
  reference_id: string;
  session_id: string | null;
  notes: string | null;
  created_at: string;
  user?: {
    full_name: string;
  } | null;
}

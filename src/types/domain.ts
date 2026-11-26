export type UserRole = "owner" | "admin" | "warehouse" | "finishing" | "marketer";

export type Permission =
  | "inventory:read"
  | "product:write"
  | "stock_in:create"
  | "outbound:scan"
  | "qr:print"
  | "transactions:read"
  | "finishing:manage"
  | "requests:create"
  | "reports:read"
  | "users:manage"
  | "settings:manage";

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
  created_at: string;
  updated_at: string;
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

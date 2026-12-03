import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { StockOutModeWrapper } from "@/components/scanner/StockOutModeWrapper";
import type { CachedSkuInfo } from "@/lib/scanner/scan-engine";

export default async function StockOutPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "outbound:scan")) {
    redirect("/");
  }

  const supabase = await createClient();

  const [{ data: variantsData }, { data: activeSession }] = await Promise.all([
    supabase
      .from("product_variants")
      .select(
        "id, sku, color, size, products ( name ), inventory_balances ( available_qty )"
      )
      .eq("is_active", true)
      .limit(2000),
    supabase
      .from("outbound_sessions")
      .select("id, session_code, destination, status, total_scanned, started_at")
      .eq("user_id", profile.id)
      .eq("status", "active")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const skuCatalog: CachedSkuInfo[] = (variantsData ?? []).map((v) => {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    const bal = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;

    return {
      id: v.id,
      sku: v.sku,
      product_name: prod?.name ?? "Produk",
      color: v.color,
      size: v.size,
      available_qty: bal?.available_qty ?? 0,
    };
  });

  return (
    <StockOutModeWrapper
      skuCatalog={skuCatalog}
      initialActiveSession={activeSession ?? null}
    />
  );
}

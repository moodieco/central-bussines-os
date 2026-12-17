import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { formatDate } from "@/lib/core/format";

type Granularity = "daily" | "weekly" | "monthly";

function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getBucketKeyAndLabel(
  date: Date,
  granularity: Granularity
): { key: string; label: string } {
  if (granularity === "monthly") {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const label = `${m}/${String(y).slice(-2)}`;
    return { key: `${y}-${m}`, label };
  }

  if (granularity === "weekly") {
    const ws = getWeekStart(date);
    const key = toDateKey(ws);
    const label = `W ${formatDate(ws)}`;
    return { key, label };
  }

  const key = toDateKey(date);
  const label = formatDate(date);
  return { key, label };
}

function generateEmptyBuckets(
  start: Date,
  end: Date,
  granularity: Granularity
): Map<string, { key: string; label: string; stockIn: number; stockOut: number; adjustmentNet: number }> {
  const map = new Map<
    string,
    { key: string; label: string; stockIn: number; stockOut: number; adjustmentNet: number }
  >();

  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  const endLimit = new Date(end);
  endLimit.setHours(23, 59, 59, 999);

  // Cap bucket count to prevent huge loops on extreme date ranges
  let guard = 0;
  while (cursor <= endLimit && guard < 400) {
    guard++;
    const { key, label } = getBucketKeyAndLabel(cursor, granularity);
    if (!map.has(key)) {
      map.set(key, { key, label, stockIn: 0, stockOut: 0, adjustmentNet: 0 });
    }
    if (granularity === "monthly") {
      cursor.setMonth(cursor.getMonth() + 1, 1);
    } else if (granularity === "weekly") {
      cursor.setDate(cursor.getDate() + 7);
    } else {
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return map;
}

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("inventory:read") && !ctx.permissions.includes("reports:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const now = new Date();
  const defaultStart = new Date(now);
  defaultStart.setDate(defaultStart.getDate() - 29);

  const startStr = searchParams.get("startDate") || toDateKey(defaultStart);
  const endStr = searchParams.get("endDate") || toDateKey(now);
  const rawGranularity = searchParams.get("granularity") || "daily";
  const granularity: Granularity =
    rawGranularity === "weekly" || rawGranularity === "monthly"
      ? rawGranularity
      : "daily";
  const movementType = searchParams.get("movementType") || "ALL";
  const categoryFilter = (searchParams.get("category") || "").trim();
  const skuFilter = (searchParams.get("sku") || "").trim().toLowerCase();
  const skusParam = (searchParams.get("skus") || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const selectedSkuSet = new Set(skusParam);

  const startDate = new Date(`${startStr}T00:00:00`);
  const endDate = new Date(`${endStr}T23:59:59.999`);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return NextResponse.json({ error: "Format tanggal tidak valid" }, { status: 400 });
  }

  const supabase = createAdminClient();

  let movQuery = supabase
    .from("stock_movements")
    .select(
      "id, type, quantity_delta, created_at, product_variants ( sku, products ( id, product_code, name, category ) )"
    )
    .gte("created_at", startDate.toISOString())
    .lte("created_at", endDate.toISOString())
    .order("created_at", { ascending: true });

  if (movementType !== "ALL") {
    movQuery = movQuery.eq("type", movementType);
  }

  const [{ data: movements, error: movError }, { data: variantsData }] =
    await Promise.all([
      movQuery,
      supabase
        .from("product_variants")
        .select(
          "sku, color, size, min_stock_threshold, is_active, products!inner ( id, product_code, name, category, is_active ), inventory_balances ( available_qty )"
        )
        .eq("is_active", true)
        .eq("products.is_active", true),
    ]);

  if (movError) {
    return NextResponse.json({ error: movError.message }, { status: 500 });
  }

  const buckets = generateEmptyBuckets(startDate, endDate, granularity);

  let totalIn = 0;
  let totalOut = 0;
  let totalAdj = 0;
  let totalMovements = 0;

  const skuAgg = new Map<
    string,
    { sku: string; productName: string; stockIn: number; stockOut: number; total: number }
  >();

  // Outbound comparison: total warehouse outbound vs individual product outbound over time
  const outboundByBucket = new Map<
    string,
    { key: string; label: string; totalOutbound: number; byProduct: Record<string, number> }
  >();
  for (const [k, b] of buckets.entries()) {
    outboundByBucket.set(k, {
      key: k,
      label: b.label,
      totalOutbound: 0,
      byProduct: {},
    });
  }
  const outboundProductTotals = new Map<
    string,
    { key: string; productCode: string; productName: string; totalOutbound: number }
  >();

  for (const m of movements ?? []) {
    const pv = Array.isArray(m.product_variants)
      ? m.product_variants[0]
      : m.product_variants;
    const prod = pv
      ? Array.isArray(pv.products)
        ? pv.products[0]
        : pv.products
      : null;

    const sku = pv?.sku ?? "-";
    const productKey = prod?.id ?? prod?.product_code ?? prod?.name ?? "unknown";
    const productCode = prod?.product_code ?? "-";
    const productName = prod?.name ?? "Produk";
    const category = prod?.category ?? "";

    if (categoryFilter && category !== categoryFilter) continue;
    if (
      selectedSkuSet.size > 0 &&
      !selectedSkuSet.has(sku.toLowerCase()) &&
      !selectedSkuSet.has(productKey.toLowerCase())
    ) {
      continue;
    }
    if (
      skuFilter &&
      !sku.toLowerCase().includes(skuFilter) &&
      !productName.toLowerCase().includes(skuFilter)
    ) {
      continue;
    }

    totalMovements++;
    const dt = new Date(m.created_at);
    const { key, label } = getBucketKeyAndLabel(dt, granularity);
    if (!buckets.has(key)) {
      buckets.set(key, { key, label, stockIn: 0, stockOut: 0, adjustmentNet: 0 });
    }
    const bucket = buckets.get(key)!;

    let inQty = 0;
    let outQty = 0;
    if (m.type === "IN" || m.type === "FINISHING_IN") {
      inQty = Math.abs(m.quantity_delta);
      totalIn += inQty;
      bucket.stockIn += inQty;
    } else if (m.type === "OUT" || m.type === "FINISHING_OUT") {
      outQty = Math.abs(m.quantity_delta);
      totalOut += outQty;
      bucket.stockOut += outQty;

      const ob = outboundByBucket.get(key);
      if (ob) {
        ob.totalOutbound += outQty;
        ob.byProduct[productKey] = (ob.byProduct[productKey] ?? 0) + outQty;
      }
      const existingProd = outboundProductTotals.get(productKey);
      if (existingProd) {
        existingProd.totalOutbound += outQty;
      } else {
        outboundProductTotals.set(productKey, {
          key: productKey,
          productCode,
          productName,
          totalOutbound: outQty,
        });
      }
    } else if (m.type === "ADJUSTMENT") {
      totalAdj += m.quantity_delta;
      bucket.adjustmentNet += m.quantity_delta;
      if (m.quantity_delta >= 0) {
        inQty = m.quantity_delta;
      } else {
        outQty = Math.abs(m.quantity_delta);
      }
    }

    const existingSku = skuAgg.get(sku);
    if (existingSku) {
      existingSku.stockIn += inQty;
      existingSku.stockOut += outQty;
      existingSku.total += inQty + outQty;
    } else {
      skuAgg.set(sku, {
        sku,
        productName,
        stockIn: inQty,
        stockOut: outQty,
        total: inQty + outQty,
      });
    }
  }

  const categoriesSet = new Set<string>();
  let ready = 0;
  let low = 0;
  let out = 0;

  const filterOptions: Array<{
    value: string;
    label: string;
    sublabel: string;
    keywords: string;
  }> = [];

  for (const v of variantsData ?? []) {
    const prod = Array.isArray(v.products) ? v.products[0] : v.products;
    const bal = Array.isArray(v.inventory_balances)
      ? v.inventory_balances[0]
      : v.inventory_balances;

    filterOptions.push({
      value: v.sku,
      label: `${v.sku} · ${prod?.name ?? "Produk"}`,
      sublabel: `${prod?.product_code ?? ""} · ${v.color ?? ""} / ${v.size ?? ""}`.trim(),
      keywords: `${v.sku} ${prod?.product_code ?? ""} ${prod?.name ?? ""} ${prod?.category ?? ""}`,
    });

    if (prod?.category) {
      categoriesSet.add(prod.category);
    }

    if (categoryFilter && (prod?.category ?? "") !== categoryFilter) continue;
    if (
      selectedSkuSet.size > 0 &&
      !selectedSkuSet.has(v.sku.toLowerCase()) &&
      !selectedSkuSet.has((prod?.id ?? "").toLowerCase())
    ) {
      continue;
    }
    if (
      skuFilter &&
      !v.sku.toLowerCase().includes(skuFilter) &&
      !(prod?.name ?? "").toLowerCase().includes(skuFilter)
    ) {
      continue;
    }

    const qty = bal?.available_qty ?? 0;
    if (qty <= 0) out++;
    else if (qty <= v.min_stock_threshold) low++;
    else ready++;
  }

  const series = Array.from(buckets.values()).map((b) => ({
    ...b,
    net: b.stockIn - b.stockOut + b.adjustmentNet,
  }));

  const topSkus = Array.from(skuAgg.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  return NextResponse.json({
    totals: {
      stockIn: totalIn,
      stockOut: totalOut,
      adjustmentNet: totalAdj,
      net: totalIn - totalOut + totalAdj,
      totalMovements,
    },
    series,
    topSkus,
    stockHealth: {
      ready,
      low,
      out,
      totalActiveSkus: ready + low + out,
    },
    categories: Array.from(categoriesSet).sort(),
    filterOptions,
    outboundAnalytics: {
      series: Array.from(outboundByBucket.values()),
      products: Array.from(outboundProductTotals.values()).sort(
        (a, b) => b.totalOutbound - a.totalOutbound
      ),
    },
  });
}

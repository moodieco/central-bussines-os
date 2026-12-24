import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/db/server";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const variantInputSchema = z.object({
  sku: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((v) => (v ? v.toUpperCase().replace(/\s+/g, "-") : "")),
  color: z.string().trim().min(1).max(60),
  size: z.string().trim().min(1).max(30),
  min_stock_threshold: z.coerce.number().int().min(0).default(10),
});

const createProductSchema = z.object({
  product_code: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v ? v.toUpperCase().replace(/\s+/g, "-") : "")),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  variants: z.array(variantInputSchema).min(1),
});

const archiveActionSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(["archive", "restore"]),
});

async function canWriteProducts() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return { ok: false as const, status: 401, profile: null };
  if (!ctx.permissions.includes("product:write")) return { ok: false as const, status: 403, profile: ctx.profile };
  return { ok: true as const, status: 200, profile: ctx.profile };
}

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const archived = searchParams.get("archived") === "true";

  const supabase = createAdminClient();
  let query = supabase
    .from("products")
    .select(
      `
      *,
      archived_by_profile:profiles!products_archived_by_fkey ( full_name ),
      product_variants (
        *,
        inventory_balances ( available_qty, finishing_qty, updated_at )
      )
    `
    )
    .eq("is_active", !archived)
    .order(archived ? "archived_at" : "created_at", { ascending: false });

  const { data, error } = await query;

  // Graceful fallback if 0013 migration (archived_by_fkey) hasn't been executed yet
  if (error && error.message.includes("archived_by")) {
    const fallback = await supabase
      .from("products")
      .select(
        `
        id, product_code, name, category, description, is_active, created_at,
        product_variants (
          *,
          inventory_balances ( available_qty, finishing_qty, updated_at )
        )
      `
      )
      .eq("is_active", !archived)
      .order("created_at", { ascending: false });
    return NextResponse.json({ products: fallback.data ?? [] });
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ products: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await canWriteProducts();
  if (!auth.ok || !auth.profile) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }
  const profile = auth.profile;

  const body = await request.json().catch(() => null);
  const parsed = createProductSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data produk tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { product_code: rawCode, name, category, description, variants } = parsed.data;
  const supabase = createAdminClient();
  const autoProdCode =
    rawCode && rawCode.length >= 2
      ? rawCode
      : `PRD-${name
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, "")
          .slice(0, 4) || "ITEM"}-${Date.now().toString().slice(-4)}`;

  const { data: product, error: prodError } = await supabase
    .from("products")
    .insert({
      product_code: autoProdCode,
      name,
      category: category || null,
      description: description || null,
      organization_id: profile.organization_id ?? null,
      created_by: profile.id,
    })
    .select()
    .single();

  if (prodError || !product) {
    return NextResponse.json(
      { error: prodError?.message ?? "Gagal membuat produk" },
      { status: 400 }
    );
  }

  const variantRows = variants.map((v) => ({
    product_id: product.id,
    sku:
      v.sku && v.sku.length >= 2
        ? v.sku
        : `${autoProdCode}-${v.color.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 3)}-${v.size.toUpperCase().replace(/[^A-Z0-9]+/g, "")}`,
    color: v.color,
    size: v.size,
    min_stock_threshold: v.min_stock_threshold,
  }));

  const { data: insertedVariants, error: varError } = await supabase
    .from("product_variants")
    .insert(variantRows)
    .select();

  if (varError || !insertedVariants) {
    await supabase.from("products").delete().eq("id", product.id);
    return NextResponse.json(
      { error: varError?.message ?? "Gagal membuat varian SKU" },
      { status: 400 }
    );
  }

  const balanceRows = (insertedVariants as Array<{ id: string }>).map((v) => ({
    variant_id: v.id,
    available_qty: 0,
    finishing_qty: 0,
  }));

  const { error: balError } = await supabase
    .from("inventory_balances")
    .insert(balanceRows);
  if (balError) {
    const insertedIds = (insertedVariants as Array<{ id: string }>).map((v) => v.id);
    await supabase.from("product_variants").delete().in("id", insertedIds);
    await supabase.from("products").delete().eq("id", product.id);
    return NextResponse.json({ error: balError.message }, { status: 400 });
  }

  await recordAuditLog({
    userId: profile.id,
    appKey: "production",
    organizationId: profile.organization_id ?? null,
    action: "PRODUCT_CREATED",
    entityType: "products",
    entityId: product.id,
    metadata: {
      product_code: product.product_code,
      name: product.name,
      variant_count: insertedVariants.length,
    },
  });

  return NextResponse.json(
    { product, variants: insertedVariants },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const auth = await canWriteProducts();
  if (!auth.ok || !auth.profile) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = archiveActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const { id, action } = parsed.data;
  const admin = createAdminClient();
  const isArchiving = action === "archive";

  const updatePayload: Record<string, unknown> = {
    is_active: !isArchiving,
    archived_at: isArchiving ? new Date().toISOString() : null,
    archived_by: isArchiving ? auth.profile.id : null,
  };

  let { data: updated, error } = await admin
    .from("products")
    .update(updatePayload)
    .eq("id", id)
    .select("id, product_code, name, is_active")
    .single();

  // Fallback if 0013 migration hasn't added archived_at/archived_by yet
  if (error && error.message.includes("archived_")) {
    const fallback = await admin
      .from("products")
      .update({ is_active: !isArchiving })
      .eq("id", id)
      .select("id, product_code, name, is_active")
      .single();
    updated = fallback.data;
    error = fallback.error;
  }

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message ?? "Produk tidak ditemukan" },
      { status: 400 }
    );
  }

  await recordAuditLog({
    userId: auth.profile.id,
    appKey: "production",
    organizationId: auth.profile.organization_id ?? null,
    action: isArchiving ? "PRODUCT_ARCHIVED" : "PRODUCT_RESTORED",
    entityType: "products",
    entityId: id,
    metadata: { product_code: updated.product_code, name: updated.name },
  });

  return NextResponse.json({ product: updated });
}

export async function DELETE(request: Request) {
  const auth = await canWriteProducts();
  if (!auth.ok || !auth.profile) {
    return NextResponse.json(
      { error: auth.status === 401 ? "Unauthorized" : "Forbidden" },
      { status: auth.status }
    );
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Product ID wajib diisi" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: product } = await admin
    .from("products")
    .select("id, product_code, name, is_active, product_variants ( id )")
    .eq("id", id)
    .single();

  if (!product) {
    return NextResponse.json({ error: "Produk tidak ditemukan" }, { status: 404 });
  }
  if (product.is_active) {
    return NextResponse.json(
      { error: "Arsipkan produk terlebih dahulu sebelum menghapus permanen." },
      { status: 400 }
    );
  }

  const variantIds = (product.product_variants ?? []).map((v: { id: string }) => v.id);

  if (variantIds.length > 0) {
    const refChecks = await Promise.all([
      admin.from("stock_movements").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("inventory_batches").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("hpp_versions").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("sales_order_items").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("production_order_items").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("production_receiving_items").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("stock_in_items").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("stock_adjustments").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("marketing_requests").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("outbound_scan_events").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("finishing_batches").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
      admin.from("inventory_cogs_issues").select("id", { count: "exact", head: true }).in("variant_id", variantIds),
    ]);

    const hasHistory = refChecks.some((r) => !r.error && (r.count ?? 0) > 0);

    if (hasHistory) {
      return NextResponse.json(
        {
          error:
            "Produk tidak dapat dihapus permanen karena memiliki riwayat order produksi, penerimaan, transaksi stok, batch valuasi, HPP, atau penjualan yang wajib dipertahankan. Biarkan di arsip atau pulihkan jika dibutuhkan.",
        },
        { status: 409 }
      );
    }

    await admin.from("inventory_balances").delete().in("variant_id", variantIds);
    await admin.from("product_variants").delete().in("id", variantIds);
  }

  const { error: delError } = await admin.from("products").delete().eq("id", id);
  if (delError) {
    return NextResponse.json({ error: delError.message }, { status: 400 });
  }

  await recordAuditLog({
    userId: auth.profile.id,
    appKey: "production",
    organizationId: auth.profile.organization_id ?? null,
    action: "PRODUCT_PERMANENTLY_DELETED",
    entityType: "products",
    entityId: id,
    metadata: { product_code: product.product_code, name: product.name },
  });

  return NextResponse.json({ success: true });
}

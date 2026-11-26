import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const variantInputSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .transform((v) => v.toUpperCase().replace(/\s+/g, "-")),
  color: z.string().trim().min(1).max(60),
  size: z.string().trim().min(1).max(30),
  min_stock_threshold: z.coerce.number().int().min(0).default(10),
});

const createProductSchema = z.object({
  product_code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .transform((v) => v.toUpperCase().replace(/\s+/g, "-")),
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  variants: z.array(variantInputSchema).min(1),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      `
      *,
      product_variants (
        *,
        inventory_balances ( available_qty, finishing_qty, updated_at )
      )
    `
    )
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ products: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "product:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createProductSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data produk tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { product_code, name, category, description, variants } = parsed.data;
  const supabase = await createClient();

  const { data: product, error: prodError } = await supabase
    .from("products")
    .insert({
      product_code,
      name,
      category: category || null,
      description: description || null,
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
    sku: v.sku,
    color: v.color,
    size: v.size,
    min_stock_threshold: v.min_stock_threshold,
  }));

  const { data: insertedVariants, error: varError } = await supabase
    .from("product_variants")
    .insert(variantRows)
    .select();

  if (varError || !insertedVariants) {
    return NextResponse.json(
      { error: varError?.message ?? "Gagal membuat varian SKU" },
      { status: 400 }
    );
  }

  const balanceRows = insertedVariants.map((v) => ({
    variant_id: v.id,
    available_qty: 0,
    finishing_qty: 0,
  }));

  await supabase.from("inventory_balances").insert(balanceRows);

  return NextResponse.json(
    { product, variants: insertedVariants },
    { status: 201 }
  );
}

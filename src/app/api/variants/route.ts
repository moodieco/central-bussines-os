import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const singleVariantFields = z.object({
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

const addVariantSchema = z.union([
  singleVariantFields.extend({
    product_id: z.string().uuid(),
  }),
  z.object({
    product_id: z.string().uuid(),
    variants: z.array(singleVariantFields).min(1),
  }),
]);

const updateVariantSchema = z.object({
  id: z.string().uuid(),
  sku: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .transform((v) => v.toUpperCase().replace(/\s+/g, "-"))
    .optional(),
  color: z.string().trim().min(1).max(60).optional(),
  size: z.string().trim().min(1).max(30).optional(),
  min_stock_threshold: z.coerce.number().int().min(0).optional(),
  is_active: z.boolean().optional(),
});

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_variants")
    .select(
      `
      *,
      products ( id, product_code, name, category ),
      inventory_balances ( available_qty, finishing_qty, updated_at )
    `
    )
    .order("sku", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ variants: data ?? [] });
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
  const parsed = addVariantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data varian tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const rows =
    "variants" in parsed.data
      ? parsed.data.variants.map((v) => ({
          product_id: parsed.data.product_id,
          ...v,
        }))
      : [parsed.data];

  const { data: insertedVariants, error } = await supabase
    .from("product_variants")
    .insert(rows)
    .select();

  if (error || !insertedVariants || insertedVariants.length === 0) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal menambah varian SKU" },
      { status: 400 }
    );
  }

  await supabase.from("inventory_balances").insert(
    insertedVariants.map((v) => ({
      variant_id: v.id,
      available_qty: 0,
      finishing_qty: 0,
    }))
  );

  return NextResponse.json(
    {
      variant: insertedVariants[0],
      variants: insertedVariants,
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "product:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateVariantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { id, ...fields } = parsed.data;
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (fields.sku !== undefined) updatePayload.sku = fields.sku;
  if (fields.color !== undefined) updatePayload.color = fields.color;
  if (fields.size !== undefined) updatePayload.size = fields.size;
  if (fields.min_stock_threshold !== undefined) {
    updatePayload.min_stock_threshold = fields.min_stock_threshold;
  }
  if (fields.is_active !== undefined) updatePayload.is_active = fields.is_active;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_variants")
    .update(updatePayload)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ variant: data });
}

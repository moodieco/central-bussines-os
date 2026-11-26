import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const addVariantSchema = z.object({
  product_id: z.string().uuid(),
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

const toggleVariantSchema = z.object({
  id: z.string().uuid(),
  is_active: z.boolean(),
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
  const { data: variant, error } = await supabase
    .from("product_variants")
    .insert(parsed.data)
    .select()
    .single();

  if (error || !variant) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal menambah varian SKU" },
      { status: 400 }
    );
  }

  await supabase.from("inventory_balances").insert({
    variant_id: variant.id,
    available_qty: 0,
    finishing_qty: 0,
  });

  return NextResponse.json({ variant }, { status: 201 });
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
  const parsed = toggleVariantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_variants")
    .update({ is_active: parsed.data.is_active, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.id)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ variant: data });
}

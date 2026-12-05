import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordBatchReceipt } from "@/lib/finance/costing";

const stockInSchema = z.object({
  supplier_or_source: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

function generateReferenceNo(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).substring(2, 7).toUpperCase();
  return `IN-${datePart}-${randPart}`;
}

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("stock_in:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stock_in_transactions")
    .select(
      `
      id,
      reference_no,
      supplier_or_source,
      notes,
      created_at,
      profiles ( full_name ),
      stock_in_items (
        id,
        quantity,
        product_variants ( sku, color, size, products ( name ) )
      )
    `
    )
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ transactions: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ctx = await getUserPlatformContext();
  const canCreate = ctx
    ? ctx.permissions.includes("stock_in:create")
    : hasPermission(profile.role, "stock_in:create");
  if (!canCreate) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = stockInSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Data Stock In tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const variantIds = Array.from(new Set(parsed.data.items.map((i) => i.variant_id)));

  // 1. Ensure no archived product/variant is used for Stock-In
  const { data: variantRows } = await admin
    .from("product_variants")
    .select("id, sku, is_active, products ( is_active )")
    .in("id", variantIds);

  const inactiveSkus = (variantRows ?? [])
    .filter((v) => {
      const prod = Array.isArray(v.products) ? v.products[0] : v.products;
      return !v.is_active || prod?.is_active === false;
    })
    .map((v) => v.sku);

  if (inactiveSkus.length > 0) {
    return NextResponse.json(
      {
        error: `Produk/SKU berikut sudah diarsipkan dan tidak dapat menerima stok masuk: ${inactiveSkus.join(", ")}`,
      },
      { status: 400 }
    );
  }

  // 2. Mandatory HPP validation before Stock-In
  const { data: hppRows, error: hppErr } = await admin
    .from("hpp_versions")
    .select("variant_id, unit_cost")
    .in("variant_id", variantIds)
    .eq("approval_status", "approved")
    .gt("unit_cost", 0);

  if (!hppErr) {
    const validHppIds = new Set((hppRows ?? []).map((h) => h.variant_id));
    const missingSkus = (variantRows ?? [])
      .filter((v) => !validHppIds.has(v.id))
      .map((v) => v.sku);

    if (missingSkus.length > 0 || validHppIds.size < variantIds.length) {
      return NextResponse.json(
        {
          error:
            "Stock cannot be added because this product does not have an HPP. Please enter the HPP in Finance first.",
          missing_hpp_skus: missingSkus,
        },
        { status: 400 }
      );
    }
  }

  const referenceNo = generateReferenceNo();
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("process_stock_in", {
    p_reference_no: referenceNo,
    p_supplier_or_source: parsed.data.supplier_or_source || null,
    p_notes: parsed.data.notes || null,
    p_user_id: profile.id,
    p_items: parsed.data.items,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  // Integrate with Finance Inventory Batches (uses latest approved HPP if unit_cost not provided)
  await Promise.all(
    parsed.data.items.map((item) =>
      recordBatchReceipt({
        variantId: item.variant_id,
        qty: item.quantity,
        sourceType: "stock_in",
        sourceReferenceId: referenceNo,
        userId: profile.id,
        notes: parsed.data.supplier_or_source || undefined,
      })
    )
  );

  return NextResponse.json({ result: data }, { status: 201 });
}

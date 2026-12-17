import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const createProductHppSchema = z.object({
  product_id: z.string().uuid().optional(),
  variant_id: z.string().uuid().optional(),
  unit_cost: z.coerce.number().min(0),
  effective_date: z.string().min(8).optional(),
  change_reason: z.string().trim().max(300).optional(),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("finance:read")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const productId = searchParams.get("product_id");

  const admin = createAdminClient();
  let query = admin
    .from("hpp_versions")
    .select("id, product_id, variant_id, version_no, cost_type, unit_cost, effective_date, change_reason, approval_status, is_current, created_at, products ( id, name, product_code, category )")
    .order("version_no", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);

  if (productId) {
    query = query.eq("product_id", productId);
  }

  const res = await query;
  if (res.error) {
    return NextResponse.json({ error: res.error.message }, { status: 500 });
  }

  return NextResponse.json({ versions: res.data ?? [] });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ctx.permissions.includes("hpp:manage") && !ctx.permissions.includes("finance:write")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = createProductHppSchema.safeParse(body);
  if (!parsed.success || (!parsed.data.product_id && !parsed.data.variant_id)) {
    return NextResponse.json({ error: "Produk dan nominal HPP wajib diisi" }, { status: 400 });
  }

  const admin = createAdminClient();
  let productId = parsed.data.product_id ?? null;

  if (!productId && parsed.data.variant_id) {
    const { data: v } = await admin
      .from("product_variants")
      .select("product_id")
      .eq("id", parsed.data.variant_id)
      .maybeSingle();
    productId = v?.product_id ?? null;
  }

  if (!productId) {
    return NextResponse.json({ error: "Produk tidak ditemukan" }, { status: 404 });
  }

  const effectiveDate = parsed.data.effective_date ?? new Date().toISOString().slice(0, 10);
  const changeReason = parsed.data.change_reason?.trim() || "Update HPP Produk";

  // Find next version across product_id
  const { data: latest } = await admin
    .from("hpp_versions")
    .select("version_no")
    .eq("product_id", productId)
    .order("version_no", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (latest?.version_no ?? 0) + 1;

  // Pick a fallback variant_id if remote DB hasn't dropped NOT NULL on variant_id yet
  const { data: firstVariant } = await admin
    .from("product_variants")
    .select("id")
    .eq("product_id", productId)
    .limit(1)
    .maybeSingle();

  await admin
    .from("hpp_versions")
    .update({ is_current: false })
    .eq("product_id", productId)
    .eq("is_current", true);

  let insertPayload: Record<string, unknown> = {
    product_id: productId,
    variant_id: null,
    version_no: nextVersion,
    cost_type: "standard_hpp",
    unit_cost: parsed.data.unit_cost,
    cost_components: {},
    effective_date: effectiveDate,
    change_reason: changeReason,
    approval_status: "approved",
    is_current: true,
    created_by: ctx.profile.id,
    approved_by: ctx.profile.id,
    approved_at: new Date().toISOString(),
  };

  let { data: version, error } = await admin
    .from("hpp_versions")
    .insert(insertPayload)
    .select("*")
    .single();

  // Graceful fallback if remote variant_id still NOT NULL or product_id not yet migrated
  if (error && (error.message.includes("variant_id") || error.message.includes("product_id")) && firstVariant?.id) {
    const { data: vLatest } = await admin
      .from("hpp_versions")
      .select("version_no")
      .eq("variant_id", firstVariant.id)
      .order("version_no", { ascending: false })
      .limit(1)
      .maybeSingle();

    await admin
      .from("hpp_versions")
      .update({ is_current: false })
      .eq("variant_id", firstVariant.id)
      .eq("is_current", true);

    insertPayload = {
      variant_id: firstVariant.id,
      version_no: (vLatest?.version_no ?? 0) + 1,
      cost_type: "standard_hpp",
      unit_cost: parsed.data.unit_cost,
      cost_components: {},
      effective_date: effectiveDate,
      change_reason: changeReason,
      approval_status: "approved",
      is_current: true,
      created_by: ctx.profile.id,
      approved_by: ctx.profile.id,
      approved_at: new Date().toISOString(),
    };
    const retry = await admin.from("hpp_versions").insert(insertPayload).select("*").single();
    version = retry.data;
    error = retry.error;
  }

  if (error || !version) {
    return NextResponse.json({ error: error?.message ?? "Gagal menyimpan HPP" }, { status: 400 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "finance",
    action: "PRODUCT_HPP_UPDATED",
    entityType: "hpp_versions",
    entityId: version.id,
    metadata: {
      product_id: productId,
      version_no: version.version_no,
      unit_cost: version.unit_cost,
      reason: changeReason,
    },
  });

  return NextResponse.json({ version }, { status: 201 });
}

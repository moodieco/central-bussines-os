import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const tariffItemSchema = z.object({
  product_id: z.string().uuid(),
  cutting_rate: z.coerce.number().min(0),
  sewing_rate: z.coerce.number().min(0),
});

const putTariffsSchema = z.object({
  tariffs: z.array(tariffItemSchema),
});

export type ProductionTariffMap = Record<string, { cutting_rate: number; sewing_rate: number }>;

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !ctx.permissions.includes("production.view") &&
    !ctx.permissions.includes("production.tracking.view") &&
    !ctx.permissions.includes("production.cost.view") &&
    !ctx.permissions.includes("finance:read") &&
    !ctx.permissions.includes("finance:write")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ tariffs: {}, products: [] });

  const admin = createAdminClient();
  const [setRes, prodRes] = await Promise.all([
    admin
      .from("platform_settings")
      .select("setting_value")
      .eq("organization_id", orgId)
      .eq("setting_key", "production_tariffs")
      .maybeSingle(),
    admin
      .from("products")
      .select("id, product_code, name, is_active, product_variants ( id )")
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  if (prodRes.error) {
    return NextResponse.json({ error: prodRes.error.message }, { status: 500 });
  }

  const products = (prodRes.data ?? []).map((p) => ({
    id: p.id,
    sku_prefix: p.product_code,
    product_code: p.product_code,
    name: p.name,
    product_variants: p.product_variants ?? [],
  }));

  const val = (setRes.data?.setting_value as { tariffs?: ProductionTariffMap } | null) ?? {};
  return NextResponse.json({
    tariffs: val.tariffs ?? {},
    products,
  });
}

export async function PUT(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (
    !ctx.permissions.includes("production.order.edit") &&
    !ctx.permissions.includes("production.order.create") &&
    !ctx.permissions.includes("production.vendor.manage") &&
    !ctx.permissions.includes("finance:write")
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const orgId = ctx.profile.organization_id;
  if (!orgId) return NextResponse.json({ error: "Organization tidak ditemukan" }, { status: 400 });

  const body = await request.json().catch(() => null);
  const parsed = putTariffsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Format tarif tidak valid", details: parsed.error.flatten() }, { status: 400 });
  }

  const map: ProductionTariffMap = {};
  for (const row of parsed.data.tariffs) {
    map[row.product_id] = {
      cutting_rate: Number(row.cutting_rate || 0),
      sewing_rate: Number(row.sewing_rate || 0),
    };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("platform_settings")
    .upsert(
      {
        organization_id: orgId,
        setting_key: "production_tariffs",
        setting_value: { tariffs: map },
        updated_by: ctx.profile.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,setting_key" }
    );

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "production",
    organizationId: orgId,
    action: "PRODUCTION_TARIFFS_UPDATED",
    entityType: "platform_settings",
    metadata: { count: parsed.data.tariffs.length },
  });

  return NextResponse.json({ tariffs: map });
}

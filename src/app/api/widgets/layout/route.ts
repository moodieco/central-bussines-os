import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { packLayout } from "@/lib/widgets/types";

const layoutSchema = z.object({
  app_key: z.enum(["warehouse", "finance", "production", "payroll", "control"]),
  layout: z.array(
    z.object({
      instanceId: z.string().min(1),
      widgetId: z.string().min(1),
      x: z.number().int().min(0).max(15),
      y: z.number().int().min(0).max(200),
      w: z.number().int().min(1).max(16),
      h: z.number().int().min(1).max(8),
      sizePreset: z.enum(["small", "medium", "large", "wide"]).optional(),
      config: z
        .object({
          period: z.enum(["today", "7d", "30d", "90d", "all"]).optional(),
          comparisonPeriod: z.enum(["none", "prev_period", "prev_month"]).optional(),
          category: z.string().optional(),
          warehouseId: z.string().optional(),
          sku: z.string().optional(),
          status: z.string().optional(),
          chartType: z.enum(["bar", "line", "list"]).optional(),
          displayMode: z.enum(["number", "percentage", "currency"]).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        })
        .optional(),
    })
  ),
});

export async function GET(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const rawAppKey = searchParams.get("app_key");
  const appKey = rawAppKey === "sales" ? "production" : rawAppKey;
  if (!appKey || !["warehouse", "finance", "production", "payroll", "control"].includes(appKey)) {
    return NextResponse.json({ error: "Invalid app_key" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("dashboard_widget_layouts")
    .select("layout, updated_at")
    .eq("profile_id", ctx.profile.id)
    .eq("app_key", appKey)
    .maybeSingle();

  // Compatibility fallback: if production has no saved layout yet, check legacy 'sales' layout
  if (!data && rawAppKey === "production") {
    const { data: legacyData } = await admin
      .from("dashboard_widget_layouts")
      .select("layout, updated_at")
      .eq("profile_id", ctx.profile.id)
      .eq("app_key", "sales")
      .maybeSingle();
    if (legacyData && Array.isArray(legacyData.layout)) {
      return NextResponse.json({ layout: legacyData.layout, persisted: true, migratedFrom: "sales" });
    }
  }

  if (error) {
    return NextResponse.json({ layout: null, persisted: false });
  }

  return NextResponse.json({
    layout: Array.isArray(data?.layout) ? data.layout : null,
    persisted: true,
  });
}

export async function POST(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const parsed = layoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Layout widget tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const packed = packLayout(parsed.data.layout);
  const admin = createAdminClient();

  const { error } = await admin.from("dashboard_widget_layouts").upsert(
    {
      profile_id: ctx.profile.id,
      app_key: parsed.data.app_key,
      layout: packed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "profile_id,app_key" }
  );

  if (error) {
    return NextResponse.json({ layout: packed, persisted: false });
  }

  return NextResponse.json({ layout: packed, persisted: true });
}

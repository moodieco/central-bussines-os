import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const toggleAppSchema = z.object({
  mode: z.literal("app_status"),
  key: z.enum(["warehouse", "finance", "production", "control"]),
  is_enabled: z.boolean(),
});

const userAccessSchema = z.object({
  mode: z.literal("user_access"),
  user_id: z.string().uuid(),
  app_key: z.enum(["warehouse", "finance", "production", "control"]),
  has_access: z.boolean(),
});

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("apps:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const admin = createAdminClient();

  if (body?.mode === "app_status") {
    const parsed = toggleAppSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
    }
    if (parsed.data.key === "control" && !parsed.data.is_enabled) {
      return NextResponse.json(
        { error: "Central Control (CORE) tidak boleh dinonaktifkan" },
        { status: 400 }
      );
    }

    const { error } = await admin
      .from("platform_apps")
      .update({ is_enabled: parsed.data.is_enabled, updated_at: new Date().toISOString() })
      .eq("key", parsed.data.key);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "APP_STATUS_UPDATED",
      entityType: "platform_apps",
      entityId: parsed.data.key,
      metadata: { is_enabled: parsed.data.is_enabled },
    });

    return NextResponse.json({ success: true });
  }

  if (body?.mode === "user_access") {
    const parsed = userAccessSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
    }

    const { error } = await admin.from("user_app_access").upsert(
      {
        user_id: parsed.data.user_id,
        app_key: parsed.data.app_key,
        has_access: parsed.data.has_access,
        updated_by: ctx.profile.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,app_key" }
    );

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await recordAuditLog({
      userId: ctx.profile.id,
      appKey: "control",
      action: "USER_APP_ACCESS_UPDATED",
      entityType: "user_app_access",
      entityId: parsed.data.user_id,
      metadata: { app_key: parsed.data.app_key, has_access: parsed.data.has_access },
    });

    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Mode tidak valid" }, { status: 400 });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { recordAuditLog } from "@/lib/core/audit";

const settingSchema = z.object({
  organization_id: z.string().uuid(),
  setting_key: z.string().min(2),
  setting_value: z.record(z.unknown()),
});

export async function PATCH(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("settings:manage")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = settingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload pengaturan tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from("platform_settings").upsert(
    {
      organization_id: parsed.data.organization_id,
      setting_key: parsed.data.setting_key,
      setting_value: parsed.data.setting_value,
      updated_by: ctx.profile.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,setting_key" }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await recordAuditLog({
    userId: ctx.profile.id,
    appKey: "control",
    action: "PLATFORM_SETTING_UPDATED",
    entityType: "platform_settings",
    entityId: parsed.data.setting_key,
    metadata: parsed.data.setting_value,
  });

  return NextResponse.json({ success: true });
}

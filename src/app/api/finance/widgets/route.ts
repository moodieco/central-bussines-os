import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserProfile } from "@/lib/auth/session";

const prefsSchema = z.object({
  widgets: z.array(z.string()).max(10),
});

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = prefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid widgets" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("finance_dashboard_preferences")
    .upsert(
      {
        profile_id: profile.id,
        widgets: parsed.data.widgets,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "profile_id" }
    );

  if (error) {
    return NextResponse.json({ ok: true, persisted: "local_only" });
  }

  return NextResponse.json({ ok: true, persisted: "database" });
}

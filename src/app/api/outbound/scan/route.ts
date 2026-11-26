import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const scanSchema = z.object({
  event_id: z.string().uuid(),
  session_id: z.string().uuid(),
  sku: z.string().trim().min(1).max(64),
  scanned_at: z.string().datetime(),
  device_info: z.string().max(200).optional().nullable(),
});

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload scan tidak valid", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("process_outbound_scan", {
    p_event_id: parsed.data.event_id,
    p_session_id: parsed.data.session_id,
    p_sku: parsed.data.sku,
    p_user_id: profile.id,
    p_scanned_at: parsed.data.scanned_at,
    p_device_info: parsed.data.device_info ?? null,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}

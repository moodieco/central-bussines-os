import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";

const createSessionSchema = z.object({
  destination: z.string().trim().max(150).optional().nullable(),
});

function generateSessionCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `OUT-${datePart}-${randPart}`;
}

export async function GET() {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outbound_sessions")
    .select("*, profiles ( full_name )")
    .order("started_at", { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ sessions: data ?? [] });
}

export async function POST(request: Request) {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(profile.role, "outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("outbound_sessions")
    .insert({
      session_code: generateSessionCode(),
      user_id: profile.id,
      destination: parsed.data.destination || null,
      status: "active",
    })
    .select()
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Gagal membuat sesi outbound" },
      { status: 400 }
    );
  }

  return NextResponse.json({ session: data }, { status: 201 });
}

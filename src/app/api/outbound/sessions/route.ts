import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";

const createSessionSchema = z.object({
  destination: z.string().trim().max(150).optional().nullable(),
});

function generateSessionCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const randPart = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `OUT-${datePart}-${randPart}`;
}

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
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
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!ctx.permissions.includes("outbound:scan")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("outbound_sessions")
    .insert({
      session_code: generateSessionCode(),
      user_id: ctx.profile.id,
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

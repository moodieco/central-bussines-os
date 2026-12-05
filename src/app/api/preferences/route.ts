import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getUserPlatformContext } from "@/lib/core/context";
import { DEFAULT_USER_PREFERENCES } from "@/lib/preferences/types";

const preferencesSchema = z.object({
  palette: z.enum(["mono", "pastel", "ocean", "sage"]).optional(),
  theme_mode: z.enum(["light", "dark", "system"]).optional(),
  language: z.enum(["id", "en"]).optional(),
});

export async function GET() {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("user_preferences")
      .select("palette, theme_mode, language, updated_at")
      .eq("profile_id", ctx.profile.id)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({
        preferences: DEFAULT_USER_PREFERENCES,
        persisted: !error,
      });
    }

    return NextResponse.json({
      preferences: {
        palette: data.palette ?? DEFAULT_USER_PREFERENCES.palette,
        theme_mode: data.theme_mode ?? DEFAULT_USER_PREFERENCES.theme_mode,
        language: data.language ?? DEFAULT_USER_PREFERENCES.language,
      },
      persisted: true,
    });
  } catch {
    return NextResponse.json({
      preferences: DEFAULT_USER_PREFERENCES,
      persisted: false,
    });
  }
}

export async function PUT(request: Request) {
  const ctx = await getUserPlatformContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = preferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid preferences payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("user_preferences")
    .select("palette, theme_mode, language")
    .eq("profile_id", ctx.profile.id)
    .maybeSingle();

  const nextPrefs = {
    palette:
      parsed.data.palette ??
      existing?.palette ??
      DEFAULT_USER_PREFERENCES.palette,
    theme_mode:
      parsed.data.theme_mode ??
      existing?.theme_mode ??
      DEFAULT_USER_PREFERENCES.theme_mode,
    language:
      parsed.data.language ??
      existing?.language ??
      DEFAULT_USER_PREFERENCES.language,
  };

  const { error } = await admin.from("user_preferences").upsert(
    {
      profile_id: ctx.profile.id,
      palette: nextPrefs.palette,
      theme_mode: nextPrefs.theme_mode,
      language: nextPrefs.language,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "profile_id" }
  );

  if (error) {
    return NextResponse.json(
      { error: error.message, persisted: false },
      { status: 500 }
    );
  }

  return NextResponse.json({ preferences: nextPrefs, persisted: true });
}

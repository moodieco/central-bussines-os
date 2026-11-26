import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserProfile } from "@/types/domain";

export async function getCurrentUserProfile(): Promise<UserProfile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  return (profile as UserProfile) ?? null;
}

export async function requireUserProfile(): Promise<UserProfile> {
  const profile = await getCurrentUserProfile();
  if (!profile || !profile.is_active) {
    redirect("/login");
  }
  return profile;
}

import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserProfile } from "@/types/domain";
import type { User } from "@supabase/supabase-js";

export interface UserProfileState {
  hasAuthUser: boolean;
  email: string | null;
  profile: UserProfile | null;
  error: string | null;
}

export const getUserProfileState = cache(async (): Promise<UserProfileState> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { hasAuthUser: false, email: null, profile: null, error: null };
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select(
      "id, full_name, role, is_active, organization_id, branch_id, department_id, position_title, phone, employee_code, created_at, updated_at"
    )
    .eq("id", user.id)
    .maybeSingle();

  return {
    hasAuthUser: true,
    email: user.email ?? null,
    profile: (profile as UserProfile) ?? null,
    error: error?.message ?? null,
  };
});

export async function getCurrentUserProfile(): Promise<UserProfile | null> {
  const { profile } = await getUserProfileState();
  return profile;
}

export async function requireUserProfile(): Promise<UserProfile> {
  const { hasAuthUser, profile } = await getUserProfileState();
  if (!hasAuthUser) {
    redirect("/login");
  }
  if (!profile || !profile.is_active) {
    redirect("/");
  }
  return profile;
}

/**
 * Lightweight auth check — returns the Supabase User without querying
 * the profiles table. Use when you only need to verify authentication
 * (not role/authorization) or when running auth + data queries in parallel.
 */
export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

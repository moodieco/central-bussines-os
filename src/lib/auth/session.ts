import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient, type AuthUserRecord } from "@/lib/db/server";
import type { UserProfile } from "@/types/domain";

export interface UserProfileState {
  hasAuthUser: boolean;
  email: string | null;
  profile: UserProfile | null;
  error: string | null;
}

export const getUserProfileState = cache(async (): Promise<UserProfileState> => {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();

  if (!user) {
    return { hasAuthUser: false, email: null, profile: null, error: null };
  }

  const { data: profile, error } = await db
    .from("profiles")
    .select(
      "id, full_name, role, is_active, organization_id, employee_code, created_at, updated_at"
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
 * Lightweight auth check — returns the authenticated User without querying
 * the profiles table.
 */
export const getAuthUser = cache(async (): Promise<AuthUserRecord | null> => {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  return user;
});

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUserProfile } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/rbac";
import { UsersManager } from "@/components/system/UsersManager";
import type { UserProfile } from "@/types/domain";

export default async function UsersPage() {
  const profile = await requireUserProfile();
  if (!hasPermission(profile.role, "users:manage")) {
    redirect("/");
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false });

  return (
    <UsersManager
      initialUsers={(data as UserProfile[]) ?? []}
      currentUserId={profile.id}
      isOwner={profile.role === "owner"}
    />
  );
}

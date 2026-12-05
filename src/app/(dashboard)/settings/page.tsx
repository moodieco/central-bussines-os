import { Suspense } from "react";
import { requireUserProfile } from "@/lib/auth/session";
import { getUserPlatformContext } from "@/lib/core/context";
import { SettingsView } from "@/components/settings/SettingsView";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const profile = await requireUserProfile();
  const ctx = await getUserPlatformContext();

  return (
    <Suspense fallback={null}>
      <SettingsView profile={profile} email={ctx?.email ?? null} />
    </Suspense>
  );
}

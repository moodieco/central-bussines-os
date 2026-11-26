import { requireUserProfile } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/AppShell";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const profile = await requireUserProfile();

  return <AppShell profile={profile}>{children}</AppShell>;
}

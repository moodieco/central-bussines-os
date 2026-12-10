import { redirect } from "next/navigation";
import { requireUserProfile } from "@/lib/auth/session";
import { getUserPlatformContext } from "@/lib/core/context";
import { getUserPreferencesServer } from "@/lib/preferences/server";
import { PreferencesProvider } from "@/components/providers/PreferencesProvider";
import { IconFolder } from "@/components/ui/icon-folder";
import type { AppKey } from "@/types/domain";

export const dynamic = "force-dynamic";

export default async function AppsSelectionPage() {
  const profile = await requireUserProfile();
  const [platformContext, initialPreferences] = await Promise.all([
    getUserPlatformContext(),
    getUserPreferencesServer(profile.id),
  ]);

  const accessibleApps = platformContext?.accessibleApps ?? [];

  // Single-app users go straight to their authorized app
  if (accessibleApps.length === 1) {
    redirect(accessibleApps[0].base_path);
  }

  // Fallback if employee has no app access
  if (accessibleApps.length === 0) {
    return (
      <PreferencesProvider initialPreferences={initialPreferences}>
        <main className="min-h-screen bg-page text-foreground flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-border bg-card p-6 text-center space-y-2 shadow-surface">
            <h1 className="text-lg font-bold text-foreground">Akses Aplikasi Belum Diaktifkan</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Akun Anda terdaftar sebagai karyawan di Central Control tanpa akses modul aplikasi. Hubungi Owner atau Admin untuk mengaktifkan akses aplikasi jika diperlukan.
            </p>
          </div>
        </main>
      </PreferencesProvider>
    );
  }

  return (
    <PreferencesProvider initialPreferences={initialPreferences}>
      <main className="min-h-screen bg-page text-foreground flex items-center justify-center p-6 md:p-10">
        <div className="w-full max-w-6xl mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {accessibleApps.map((app, index) => (
              <IconFolder
                key={app.key}
                appKey={app.key as AppKey}
                name={app.name}
                description={app.description}
                href={app.base_path}
                index={index}
              />
            ))}
          </div>
        </div>
      </main>
    </PreferencesProvider>
  );
}

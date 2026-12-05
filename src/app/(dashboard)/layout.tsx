import { redirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { getUserProfileState } from "@/lib/auth/session";
import { getUserPlatformContext } from "@/lib/core/context";
import { getUserPreferencesServer } from "@/lib/preferences/server";
import { PreferencesProvider } from "@/components/providers/PreferencesProvider";
import { AppShell } from "@/components/layout/AppShell";
import { SignOutButton } from "@/components/auth/SignOutButton";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { hasAuthUser, email, profile, error } = await getUserProfileState();

  if (!hasAuthUser) {
    redirect("/login");
  }

  if (!profile || !profile.is_active) {
    const isPermissionError = error?.toLowerCase().includes("permission denied");

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-sm p-8 space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                {!profile ? "Profil Akun Tidak Dapat Dimuat" : "Akun Dinonaktifkan"}
              </h1>
              <p className="text-xs text-slate-500">{email ?? "Authenticated User"}</p>
            </div>
          </div>

          {error ? (
            <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700 space-y-1">
              <p className="font-semibold">Error Database: {error}</p>
              {isPermissionError && (
                <p>
                  Jalankan migrasi{" "}
                  <code className="font-mono bg-red-100 px-1 rounded">
                    supabase/migrations/0005_fix_grants_and_profiles.sql
                  </code>{" "}
                  di Supabase SQL Editor untuk memberikan hak akses schema{" "}
                  <code className="font-mono bg-red-100 px-1 rounded">public</code>{" "}
                  ke role Supabase.
                </p>
              )}
            </div>
          ) : !profile ? (
            <p className="text-sm text-slate-600">
              Login berhasil, tetapi data profil Anda belum ada di tabel{" "}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                public.profiles
              </code>
              . Jalankan migrasi{" "}
              <code className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
                0005_fix_grants_and_profiles.sql
              </code>{" "}
              di Supabase SQL Editor atau hubungi Owner.
            </p>
          ) : (
            <p className="text-sm text-slate-600">
              Akun Anda saat ini berstatus nonaktif. Hubungi Owner untuk mengaktifkan
              kembali akses.
            </p>
          )}

          <div className="pt-2 flex items-center gap-3">
            <SignOutButton />
          </div>
        </div>
      </div>
    );
  }

  const [platformContext, initialPreferences] = await Promise.all([
    getUserPlatformContext(),
    getUserPreferencesServer(profile.id),
  ]);

  return (
    <PreferencesProvider initialPreferences={initialPreferences}>
      <AppShell profile={profile} platformContext={platformContext}>
        {children}
      </AppShell>
    </PreferencesProvider>
  );
}

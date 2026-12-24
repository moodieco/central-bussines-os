import { NextResponse } from "next/server";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/jwt";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Email dan password wajib diisi." },
      { status: 400 }
    );
  }

  try {
    const pool = getPool();
    const { rows } = await pool.query<{
      id: string;
      email: string;
      raw_user_meta_data: Record<string, unknown> | null;
    }>(`SELECT id, email, raw_user_meta_data FROM auth.authenticate_user($1, $2)`, [
      parsed.data.email.trim(),
      parsed.data.password,
    ]);

    const authUser = rows[0];
    if (!authUser) {
      return NextResponse.json(
        { error: "Email atau password salah. Silakan coba lagi." },
        { status: 401 }
      );
    }

    const profRes = await pool.query<{ role: string; is_active: boolean }>(
      `SELECT role, is_active FROM public.profiles WHERE id = $1 LIMIT 1`,
      [authUser.id]
    );
    const profile = profRes.rows[0];
    if (!profile || !profile.is_active) {
      return NextResponse.json(
        { error: "Akun belum aktif atau tidak memiliki profil." },
        { status: 403 }
      );
    }

    const token = await signSessionToken({
      sub: authUser.id,
      email: authUser.email,
      role: profile.role,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        id: authUser.id,
        email: authUser.email,
        role: profile.role,
      },
    });

    const isSecure =
      process.env.NODE_ENV === "production" &&
      (request.headers.get("x-forwarded-proto") === "https" ||
        request.url.startsWith("https://"));

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal menghubungi database PostgreSQL.",
      },
      { status: 500 }
    );
  }
}

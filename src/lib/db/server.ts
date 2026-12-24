import { cookies } from "next/headers";
import { getPool } from "./pool";
import { executeRpc, PgQueryBuilder } from "./query-builder";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/jwt";

export interface AuthUserRecord {
  id: string;
  email: string | null;
  last_sign_in_at: string | null;
  created_at?: string;
  user_metadata?: Record<string, unknown>;
}

function buildAuthFacade(currentUserPromise?: () => Promise<AuthUserRecord | null>) {
  const pool = getPool();

  return {
    async getUser(): Promise<{ data: { user: AuthUserRecord | null }; error: null }> {
      if (!currentUserPromise) {
        return { data: { user: null }, error: null };
      }
      const user = await currentUserPromise();
      return { data: { user }, error: null };
    },

    admin: {
      async listUsers(opts?: { page?: number; perPage?: number }) {
        const page = Math.max(1, opts?.page ?? 1);
        const perPage = Math.min(1000, Math.max(1, opts?.perPage ?? 200));
        const offset = (page - 1) * perPage;
        try {
          const res = await pool.query<{
            id: string;
            email: string | null;
            last_sign_in_at: string | null;
            created_at: string;
            raw_user_meta_data: Record<string, unknown> | null;
          }>(
            `SELECT id, email, last_sign_in_at, created_at, raw_user_meta_data
             FROM auth.users
             ORDER BY created_at DESC
             LIMIT $1 OFFSET $2`,
            [perPage, offset]
          );
          const users: AuthUserRecord[] = res.rows.map((r) => ({
            id: r.id,
            email: r.email,
            last_sign_in_at: r.last_sign_in_at,
            created_at: r.created_at,
            user_metadata: r.raw_user_meta_data ?? {},
          }));
          return { data: { users }, error: null };
        } catch (err) {
          return {
            data: { users: [] as AuthUserRecord[] },
            error: { message: err instanceof Error ? err.message : "Gagal memuat auth.users" },
          };
        }
      },

      async createUser(input: {
        email: string;
        password: string;
        email_confirm?: boolean;
        user_metadata?: Record<string, unknown>;
      }) {
        try {
          const res = await pool.query<{
            id: string;
            email: string;
            raw_user_meta_data: Record<string, unknown>;
            created_at: string;
          }>(
            `SELECT id, email, raw_user_meta_data, created_at
             FROM auth.create_standalone_user($1, $2, $3::jsonb)`,
            [input.email, input.password, JSON.stringify(input.user_metadata ?? {})]
          );
          const row = res.rows[0];
          if (!row) {
            return { data: { user: null }, error: { message: "Gagal membuat user" } };
          }
          const user: AuthUserRecord = {
            id: row.id,
            email: row.email,
            last_sign_in_at: null,
            created_at: row.created_at,
            user_metadata: row.raw_user_meta_data ?? {},
          };
          return { data: { user }, error: null };
        } catch (err) {
          return {
            data: { user: null },
            error: { message: err instanceof Error ? err.message : "Gagal membuat user" },
          };
        }
      },

      async updateUserById(
        userId: string,
        patch: { email?: string; password?: string; email_confirm?: boolean }
      ) {
        try {
          await pool.query(
            `SELECT auth.update_standalone_user($1::uuid, $2, $3)`,
            [userId, patch.email ?? null, patch.password ?? null]
          );
          return { data: { user: { id: userId, email: patch.email ?? null } }, error: null };
        } catch (err) {
          return {
            data: { user: null },
            error: { message: err instanceof Error ? err.message : "Gagal memperbarui user" },
          };
        }
      },
    },
  };
}

export function createAdminClient() {
  return {
    from(table: string) {
      return new PgQueryBuilder(table);
    },
    rpc(fnName: string, params?: Record<string, unknown>) {
      return executeRpc(fnName, params);
    },
    auth: buildAuthFacade(),
  };
}

export type DbClient = ReturnType<typeof createAdminClient>;

export async function createClient() {
  const getCurrentUser = async (): Promise<AuthUserRecord | null> => {
    try {
      const cookieStore = await cookies();
      const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
      const payload = await verifySessionToken(token);
      if (!payload?.sub) return null;
      const pool = getPool();
      const res = await pool.query<{
        id: string;
        email: string | null;
        last_sign_in_at: string | null;
        raw_user_meta_data: Record<string, unknown> | null;
      }>(
        `SELECT id, email, last_sign_in_at, raw_user_meta_data FROM auth.users WHERE id = $1 LIMIT 1`,
        [payload.sub]
      );
      const row = res.rows[0];
      if (!row) {
        return {
          id: payload.sub,
          email: payload.email ?? null,
          last_sign_in_at: null,
        };
      }
      return {
        id: row.id,
        email: row.email,
        last_sign_in_at: row.last_sign_in_at,
        user_metadata: row.raw_user_meta_data ?? {},
      };
    } catch {
      return null;
    }
  };

  return {
    from(table: string) {
      return new PgQueryBuilder(table);
    },
    rpc(fnName: string, params?: Record<string, unknown>) {
      return executeRpc(fnName, params);
    },
    auth: buildAuthFacade(getCurrentUser),
  };
}

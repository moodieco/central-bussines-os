import { Pool, types } from "pg";

// Return DATE, TIMESTAMP, TIMESTAMPTZ as strings (matching Supabase PostgREST)
// instead of JS Date objects, which break client-side string operations.
types.setTypeParser(1082, (val: string) => val);
types.setTypeParser(1114, (val: string) => val);
types.setTypeParser(1184, (val: string) => val);

declare global {
  // eslint-disable-next-line no-var
  var __cbosPgPool: Pool | undefined;
}

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Missing DATABASE_URL environment variable");
  }
  return new Pool({
    connectionString,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

export function getPool(): Pool {
  if (!globalThis.__cbosPgPool) {
    globalThis.__cbosPgPool = createPool();
  }
  return globalThis.__cbosPgPool;
}

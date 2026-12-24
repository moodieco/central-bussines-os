import { getPool } from "./pool";

export interface ColumnMeta {
  name: string;
  udtName: string;
  isArray: boolean;
}

export interface ForeignKeyMeta {
  constraintName: string;
  fromTable: string;
  fromCol: string;
  toTable: string;
  toCol: string;
  fromColIsUnique: boolean;
}

export interface ProcArgMeta {
  name: string;
  typeName: string;
  hasDefault: boolean;
}

export interface DbSchemaCache {
  tables: Map<string, Map<string, ColumnMeta>>;
  fks: ForeignKeyMeta[];
  procs: Map<string, { args: ProcArgMeta[]; returnsSet: boolean }>;
}

declare global {
  // eslint-disable-next-line no-var
  var __cbosDbSchemaPromise: Promise<DbSchemaCache> | undefined;
}

async function introspectSchema(): Promise<DbSchemaCache> {
  const pool = getPool();

  const [colsRes, fksRes, uniqRes, procsRes] = await Promise.all([
    pool.query<{ table_name: string; column_name: string; udt_name: string; data_type: string }>(`
      SELECT table_name, column_name, udt_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `),
    pool.query<{
      constraint_name: string;
      from_table: string;
      from_col: string;
      to_table: string;
      to_col: string;
    }>(`
      SELECT
        con.conname AS constraint_name,
        cls_from.relname AS from_table,
        att_from.attname AS from_col,
        cls_to.relname AS to_table,
        att_to.attname AS to_col
      FROM pg_constraint con
      JOIN pg_class cls_from ON cls_from.oid = con.conrelid
      JOIN pg_namespace ns_from ON ns_from.oid = cls_from.relnamespace AND ns_from.nspname = 'public'
      JOIN pg_class cls_to ON cls_to.oid = con.confrelid
      JOIN pg_namespace ns_to ON ns_to.oid = cls_to.relnamespace AND ns_to.nspname = 'public'
      JOIN pg_attribute att_from ON att_from.attrelid = con.conrelid AND att_from.attnum = con.conkey[1]
      JOIN pg_attribute att_to ON att_to.attrelid = con.confrelid AND att_to.attnum = con.confkey[1]
      WHERE con.contype = 'f'
        AND array_length(con.conkey, 1) = 1
    `),
    pool.query<{ table_name: string; col_name: string }>(`
      SELECT cls.relname AS table_name, att.attname AS col_name
      FROM pg_constraint con
      JOIN pg_class cls ON cls.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cls.relnamespace AND ns.nspname = 'public'
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      WHERE con.contype IN ('p', 'u')
        AND array_length(con.conkey, 1) = 1
    `),
    pool.query<{
      proname: string;
      proretset: boolean;
      pronargdefaults: number;
      arg_names: string[] | null;
      arg_types: string[] | null;
    }>(`
      SELECT
        p.proname,
        p.proretset,
        p.pronargdefaults,
        p.proargnames AS arg_names,
        ARRAY(
          SELECT format_type(t.oid, NULL)
          FROM unnest(p.proargtypes) WITH ORDINALITY AS a(oid, idx)
          JOIN pg_type t ON t.oid = a.oid
          ORDER BY a.idx
        ) AS arg_types
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
      WHERE p.prokind = 'f'
    `),
  ]);

  const tables = new Map<string, Map<string, ColumnMeta>>();
  for (const r of colsRes.rows) {
    let colMap = tables.get(r.table_name);
    if (!colMap) {
      colMap = new Map();
      tables.set(r.table_name, colMap);
    }
    colMap.set(r.column_name, {
      name: r.column_name,
      udtName: r.udt_name,
      isArray: r.data_type === "ARRAY",
    });
  }

  const uniqueColSet = new Set(uniqRes.rows.map((u) => `${u.table_name}.${u.col_name}`));
  const fks: ForeignKeyMeta[] = fksRes.rows.map((fk) => ({
    constraintName: fk.constraint_name,
    fromTable: fk.from_table,
    fromCol: fk.from_col,
    toTable: fk.to_table,
    toCol: fk.to_col,
    fromColIsUnique: uniqueColSet.has(`${fk.from_table}.${fk.from_col}`),
  }));

  const procs = new Map<string, { args: ProcArgMeta[]; returnsSet: boolean }>();
  for (const pr of procsRes.rows) {
    const names = pr.arg_names ?? [];
    const types = pr.arg_types ?? [];
    const total = types.length;
    const defaultStart = total - Number(pr.pronargdefaults ?? 0);
    const args: ProcArgMeta[] = types.map((t, idx) => ({
      name: names[idx] ?? `arg_${idx + 1}`,
      typeName: t,
      hasDefault: idx >= defaultStart,
    }));
    procs.set(pr.proname, { args, returnsSet: pr.proretset });
  }

  return { tables, fks, procs };
}

export function getDbSchema(): Promise<DbSchemaCache> {
  if (!globalThis.__cbosDbSchemaPromise) {
    globalThis.__cbosDbSchemaPromise = introspectSchema().catch((err) => {
      globalThis.__cbosDbSchemaPromise = undefined;
      throw err;
    });
  }
  return globalThis.__cbosDbSchemaPromise;
}

export function invalidateDbSchemaCache() {
  globalThis.__cbosDbSchemaPromise = undefined;
}

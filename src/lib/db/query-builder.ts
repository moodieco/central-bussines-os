import { getPool } from "./pool";
import { getDbSchema, type DbSchemaCache, type ForeignKeyMeta } from "./schema-cache";

export interface DbError {
  message: string;
  code?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DbRow = any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface DbResult<T = any> {
  data: T;
  error: DbError | null;
  count?: number | null;
}

interface ParsedRelation {
  kind: "relation";
  alias: string;
  targetTable: string;
  isInner: boolean;
  fkName: string | null;
  rawSelect: string;
}

interface ParsedColumn {
  kind: "column";
  name: string;
  alias: string;
}

type SelectToken = ParsedColumn | ParsedRelation;

interface FilterClause {
  type: "cmp" | "in" | "not_in" | "is" | "not_is" | "or";
  col: string;
  op?: string;
  val?: unknown;
  orExpr?: string;
}

interface OrderClause {
  col: string;
  ascending: boolean;
}

function assertIdent(ident: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) {
    throw new Error(`Invalid SQL identifier: ${ident}`);
  }
  return `"${ident}"`;
}

function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseSelect(selectStr: string): SelectToken[] {
  const tokens = splitTopLevelCommas(selectStr.trim() || "*");
  const out: SelectToken[] = [];

  for (const tok of tokens) {
    const parenIdx = tok.indexOf("(");
    if (parenIdx !== -1 && tok.endsWith(")")) {
      const head = tok.slice(0, parenIdx).trim();
      const inner = tok.slice(parenIdx + 1, -1).trim();
      // head format: [alias:]targetTable[!modifier]
      let alias = "";
      let rest = head;
      const colonIdx = head.indexOf(":");
      if (colonIdx !== -1) {
        alias = head.slice(0, colonIdx).trim();
        rest = head.slice(colonIdx + 1).trim();
      }
      let targetTable = rest;
      let modifier: string | null = null;
      const bangIdx = rest.indexOf("!");
      if (bangIdx !== -1) {
        targetTable = rest.slice(0, bangIdx).trim();
        modifier = rest.slice(bangIdx + 1).trim();
      }
      out.push({
        kind: "relation",
        alias: alias || targetTable,
        targetTable,
        isInner: modifier === "inner",
        fkName: modifier && modifier !== "inner" ? modifier : null,
        rawSelect: inner || "*",
      });
    } else {
      const colonIdx = tok.indexOf(":");
      if (colonIdx !== -1) {
        const alias = tok.slice(0, colonIdx).trim();
        const col = tok.slice(colonIdx + 1).trim();
        out.push({ kind: "column", name: col, alias });
      } else {
        out.push({ kind: "column", name: tok, alias: tok });
      }
    }
  }

  return out;
}

function resolveRelationFk(
  schema: DbSchemaCache,
  parentTable: string,
  targetTable: string,
  fkName: string | null
): { direction: "many_to_one" | "one_to_many"; fk: ForeignKeyMeta } | null {
  if (fkName) {
    const explicitForward = schema.fks.find(
      (f) => f.constraintName === fkName && f.fromTable === parentTable && f.toTable === targetTable
    );
    if (explicitForward) return { direction: "many_to_one", fk: explicitForward };

    const explicitReverse = schema.fks.find(
      (f) => f.constraintName === fkName && f.toTable === parentTable && f.fromTable === targetTable
    );
    if (explicitReverse) return { direction: "one_to_many", fk: explicitReverse };
  }

  const forward = schema.fks.find(
    (f) => f.fromTable === parentTable && f.toTable === targetTable
  );
  if (forward) return { direction: "many_to_one", fk: forward };

  const reverse = schema.fks.find(
    (f) => f.toTable === parentTable && f.fromTable === targetTable
  );
  if (reverse) return { direction: "one_to_many", fk: reverse };

  return null;
}

function serializeValueForColumn(
  schema: DbSchemaCache,
  tableName: string,
  colName: string,
  val: unknown
): unknown {
  if (val === undefined) return null;
  if (val === null) return null;
  const colMeta = schema.tables.get(tableName)?.get(colName);
  if (!colMeta) {
    if (typeof val === "object" && !(val instanceof Date) && !Array.isArray(val)) {
      return JSON.stringify(val);
    }
    return val;
  }
  if (colMeta.udtName === "jsonb" || colMeta.udtName === "json") {
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  if (colMeta.isArray) {
    return Array.isArray(val) ? val : [val];
  }
  if (typeof val === "object" && !(val instanceof Date)) {
    return JSON.stringify(val);
  }
  return val;
}

function parseOrToken(part: string): { col: string; op: string; rawVal: string } | null {
  const ops = ["ilike", "like", "neq", "gte", "lte", "eq", "gt", "lt", "is"];
  for (const op of ops) {
    const marker = `.${op}.`;
    const idx = part.indexOf(marker);
    if (idx !== -1) {
      return {
        col: part.slice(0, idx).trim(),
        op,
        rawVal: part.slice(idx + marker.length),
      };
    }
  }
  return null;
}

export class PgQueryBuilder<TData = DbRow[]> implements PromiseLike<DbResult<TData>> {
  private table: string;
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private selectSpec = "*";
  private countMode: "exact" | null = null;
  private headOnly = false;
  private payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
  private upsertConflict: string | null = null;
  private ignoreDuplicates = false;
  private filters: FilterClause[] = [];
  private orders: OrderClause[] = [];
  private limitNum: number | null = null;
  private rangeFrom: number | null = null;
  private rangeTo: number | null = null;
  private singleMode: "single" | "maybeSingle" | null = null;
  private hasSelectAfterMutation = false;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    if (this.op !== "select") {
      this.hasSelectAfterMutation = true;
    }
    this.selectSpec = columns;
    if (opts?.count) this.countMode = "exact";
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(values: Record<string, unknown> | Array<Record<string, unknown>>) {
    this.op = "insert";
    this.payload = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.op = "update";
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Array<Record<string, unknown>>,
    opts?: { onConflict?: string; ignoreDuplicates?: boolean }
  ) {
    this.op = "upsert";
    this.payload = values;
    this.upsertConflict = opts?.onConflict ?? null;
    this.ignoreDuplicates = Boolean(opts?.ignoreDuplicates);
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: "=", val });
    return this;
  }

  neq(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: "<>", val });
    return this;
  }

  gt(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: ">", val });
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: ">=", val });
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: "<", val });
    return this;
  }

  lte(col: string, val: unknown) {
    this.filters.push({ type: "cmp", col, op: "<=", val });
    return this;
  }

  like(col: string, val: string) {
    this.filters.push({ type: "cmp", col, op: "LIKE", val });
    return this;
  }

  ilike(col: string, val: string) {
    this.filters.push({ type: "cmp", col, op: "ILIKE", val });
    return this;
  }

  is(col: string, val: null | boolean) {
    this.filters.push({ type: "is", col, val });
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filters.push({ type: "in", col, val: vals });
    return this;
  }

  not(col: string, op: string, val: unknown) {
    if (op === "in") {
      let arr: unknown[] = [];
      if (Array.isArray(val)) {
        arr = val;
      } else if (typeof val === "string") {
        const inner = val.trim().replace(/^\(/, "").replace(/\)$/, "");
        arr = inner
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      }
      this.filters.push({ type: "not_in", col, val: arr });
    } else if (op === "is") {
      this.filters.push({ type: "not_is", col, val });
    } else {
      const sqlOp = op === "eq" ? "<>" : op === "ilike" ? "NOT ILIKE" : op;
      this.filters.push({ type: "cmp", col, op: sqlOp, val });
    }
    return this;
  }

  or(expr: string) {
    this.filters.push({ type: "or", col: "", orExpr: expr });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number) {
    this.limitNum = n;
    return this;
  }

  range(from: number, to: number) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }

  single(): PgQueryBuilder<DbRow> {
    this.singleMode = "single";
    return this as unknown as PgQueryBuilder<DbRow>;
  }

  maybeSingle(): PgQueryBuilder<DbRow | null> {
    this.singleMode = "maybeSingle";
    return this as unknown as PgQueryBuilder<DbRow | null>;
  }

  then<TResult1 = DbResult<TData>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<TData>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return (this.execute() as Promise<DbResult<TData>>).then(onfulfilled, onrejected);
  }

  private buildWhere(
    schema: DbSchemaCache,
    mainAlias: string,
    tokens: SelectToken[],
    params: unknown[]
  ): string {
    if (this.filters.length === 0) return "";
    const parts: string[] = [];

    const resolveColSql = (colPath: string): { sql: string; isNested: boolean; existsWrap?: (condSql: string) => string } => {
      if (!colPath.includes(".")) {
        return { sql: `${mainAlias}.${assertIdent(colPath)}`, isNested: false };
      }
      const [relPrefix, relCol] = colPath.split(".", 2);
      const relTok = tokens.find(
        (t): t is ParsedRelation =>
          t.kind === "relation" && (t.alias === relPrefix || t.targetTable === relPrefix)
      );
      const targetTable = relTok?.targetTable ?? relPrefix;
      const resolved = resolveRelationFk(schema, this.table, targetTable, relTok?.fkName ?? null);
      if (!resolved) {
        return { sql: `${mainAlias}.${assertIdent(relCol)}`, isNested: false };
      }
      const subAlias = `_sub_${targetTable}`;
      const joinCond =
        resolved.direction === "many_to_one"
          ? `${subAlias}.${assertIdent(resolved.fk.toCol)} = ${mainAlias}.${assertIdent(resolved.fk.fromCol)}`
          : `${subAlias}.${assertIdent(resolved.fk.fromCol)} = ${mainAlias}.${assertIdent(resolved.fk.toCol)}`;
      return {
        sql: `${subAlias}.${assertIdent(relCol)}`,
        isNested: true,
        existsWrap: (condSql: string) =>
          `EXISTS (SELECT 1 FROM public.${assertIdent(targetTable)} ${subAlias} WHERE ${joinCond} AND ${condSql})`,
      };
    };

    for (const f of this.filters) {
      if (f.type === "or" && f.orExpr) {
        const subParts: string[] = [];
        for (const rawPart of splitTopLevelCommas(f.orExpr)) {
          const parsed = parseOrToken(rawPart);
          if (!parsed) continue;
          const colSql = `${mainAlias}.${assertIdent(parsed.col)}`;
          if (parsed.op === "is") {
            if (parsed.rawVal === "null") subParts.push(`${colSql} IS NULL`);
            else if (parsed.rawVal === "true") subParts.push(`${colSql} IS TRUE`);
            else if (parsed.rawVal === "false") subParts.push(`${colSql} IS FALSE`);
          } else {
            const sqlOp =
              parsed.op === "eq"
                ? "="
                : parsed.op === "neq"
                ? "<>"
                : parsed.op === "gt"
                ? ">"
                : parsed.op === "gte"
                ? ">="
                : parsed.op === "lt"
                ? "<"
                : parsed.op === "lte"
                ? "<="
                : parsed.op === "like"
                ? "LIKE"
                : "ILIKE";
            params.push(parsed.rawVal);
            subParts.push(`${colSql} ${sqlOp} $${params.length}`);
          }
        }
        if (subParts.length > 0) parts.push(`(${subParts.join(" OR ")})`);
        continue;
      }

      const target = resolveColSql(f.col);
      let cond = "";
      if (f.type === "cmp") {
        params.push(f.val);
        cond = `${target.sql} ${f.op} $${params.length}`;
      } else if (f.type === "is") {
        cond =
          f.val === null
            ? `${target.sql} IS NULL`
            : f.val === true
            ? `${target.sql} IS TRUE`
            : `${target.sql} IS FALSE`;
      } else if (f.type === "not_is") {
        cond =
          f.val === null
            ? `${target.sql} IS NOT NULL`
            : f.val === true
            ? `${target.sql} IS NOT TRUE`
            : `${target.sql} IS NOT FALSE`;
      } else if (f.type === "in") {
        const arr = Array.isArray(f.val) ? f.val : [];
        if (arr.length === 0) {
          cond = "FALSE";
        } else {
          params.push(arr);
          cond = `${target.sql} = ANY($${params.length})`;
        }
      } else if (f.type === "not_in") {
        const arr = Array.isArray(f.val) ? f.val : [];
        if (arr.length === 0) {
          cond = "TRUE";
        } else {
          params.push(arr);
          cond = `(${target.sql} IS NULL OR NOT (${target.sql} = ANY($${params.length})))`;
        }
      }

      if (cond) {
        parts.push(target.isNested && target.existsWrap ? target.existsWrap(cond) : cond);
      }
    }

    return parts.length > 0 ? `WHERE ${parts.join(" AND ")}` : "";
  }

  private buildSelectColumns(tokens: SelectToken[], mainAlias: string, extraFkCols: string[]): string {
    const hasStar = tokens.some((t) => t.kind === "column" && t.name === "*");
    if (hasStar) return `${mainAlias}.*`;

    const cols = new Set<string>();
    for (const t of tokens) {
      if (t.kind === "column") {
        if (t.alias !== t.name) {
          cols.add(`${mainAlias}.${assertIdent(t.name)} AS ${assertIdent(t.alias)}`);
        } else {
          cols.add(`${mainAlias}.${assertIdent(t.name)}`);
        }
      }
    }
    for (const fkCol of extraFkCols) {
      cols.add(`${mainAlias}.${assertIdent(fkCol)}`);
    }
    if (cols.size === 0) return `${mainAlias}.*`;
    return Array.from(cols).join(", ");
  }

  private async hydrateRelations(
    schema: DbSchemaCache,
    parentTable: string,
    rows: Array<Record<string, unknown>>,
    tokens: SelectToken[]
  ): Promise<void> {
    if (rows.length === 0) return;
    const relTokens = tokens.filter((t): t is ParsedRelation => t.kind === "relation");
    if (relTokens.length === 0) return;

    const pool = getPool();

    await Promise.all(
      relTokens.map(async (rel) => {
        const resolved = resolveRelationFk(schema, parentTable, rel.targetTable, rel.fkName);
        if (!resolved) {
          for (const row of rows) row[rel.alias] = null;
          return;
        }

        const childTokens = parseSelect(rel.rawSelect);
        const childStar = childTokens.some((t) => t.kind === "column" && t.name === "*");
        const childRelTokens = childTokens.filter((t): t is ParsedRelation => t.kind === "relation");
        const childNeedCols = new Set<string>();
        if (!childStar) {
          for (const ct of childTokens) {
            if (ct.kind === "column") childNeedCols.add(ct.name);
          }
          for (const cr of childRelTokens) {
            const subRes = resolveRelationFk(schema, rel.targetTable, cr.targetTable, cr.fkName);
            if (subRes?.direction === "many_to_one") childNeedCols.add(subRes.fk.fromCol);
            else if (subRes?.direction === "one_to_many") childNeedCols.add(subRes.fk.toCol);
          }
        }

        const { direction, fk } = resolved;

        if (direction === "many_to_one") {
          const ids = Array.from(
            new Set(rows.map((r) => r[fk.fromCol]).filter((v) => v !== null && v !== undefined))
          );
          if (ids.length === 0) {
            for (const row of rows) row[rel.alias] = null;
            return;
          }
          childNeedCols.add(fk.toCol);
          const colList = childStar
            ? "*"
            : Array.from(childNeedCols).map(assertIdent).join(", ");
          const res = await pool.query<Record<string, unknown>>(
            `SELECT ${colList} FROM public.${assertIdent(rel.targetTable)} WHERE ${assertIdent(fk.toCol)} = ANY($1)`,
            [ids]
          );
          await this.hydrateRelations(schema, rel.targetTable, res.rows, childTokens);
          const byKey = new Map(res.rows.map((r) => [String(r[fk.toCol]), r]));
          for (const row of rows) {
            const key = row[fk.fromCol];
            row[rel.alias] = key !== null && key !== undefined ? byKey.get(String(key)) ?? null : null;
          }
        } else {
          const ids = Array.from(
            new Set(rows.map((r) => r[fk.toCol]).filter((v) => v !== null && v !== undefined))
          );
          if (ids.length === 0) {
            for (const row of rows) row[rel.alias] = fk.fromColIsUnique ? null : [];
            return;
          }
          childNeedCols.add(fk.fromCol);
          const colList = childStar
            ? "*"
            : Array.from(childNeedCols).map(assertIdent).join(", ");
          const res = await pool.query<Record<string, unknown>>(
            `SELECT ${colList} FROM public.${assertIdent(rel.targetTable)} WHERE ${assertIdent(fk.fromCol)} = ANY($1)`,
            [ids]
          );
          await this.hydrateRelations(schema, rel.targetTable, res.rows, childTokens);
          const grouped = new Map<string, Array<Record<string, unknown>>>();
          for (const r of res.rows) {
            const k = String(r[fk.fromCol]);
            const arr = grouped.get(k) ?? [];
            arr.push(r);
            grouped.set(k, arr);
          }
          for (const row of rows) {
            const k = row[fk.toCol];
            const matches = k !== null && k !== undefined ? grouped.get(String(k)) ?? [] : [];
            row[rel.alias] = fk.fromColIsUnique ? matches[0] ?? null : matches;
          }
        }
      })
    );
  }

  private async execute(): Promise<DbResult> {
    try {
      const schema = await getDbSchema();
      const pool = getPool();
      const tableSql = `public.${assertIdent(this.table)}`;

      if (this.op === "select") {
        const tokens = parseSelect(this.selectSpec);
        const relTokens = tokens.filter((t): t is ParsedRelation => t.kind === "relation");
        const extraFkCols: string[] = [];
        for (const rel of relTokens) {
          const resolved = resolveRelationFk(schema, this.table, rel.targetTable, rel.fkName);
          if (resolved?.direction === "many_to_one") extraFkCols.push(resolved.fk.fromCol);
          else if (resolved?.direction === "one_to_many") extraFkCols.push(resolved.fk.toCol);
        }

        const params: unknown[] = [];
        const whereSql = this.buildWhere(schema, "_m", tokens, params);

        let totalCount: number | null = null;
        if (this.countMode === "exact") {
          const cntRes = await pool.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM ${tableSql} _m ${whereSql}`,
            params
          );
          totalCount = cntRes.rows[0]?.cnt ?? 0;
        }

        if (this.headOnly) {
          return { data: null, error: null, count: totalCount };
        }

        const colsSql = this.buildSelectColumns(tokens, "_m", extraFkCols);
        const orderSql =
          this.orders.length > 0
            ? "ORDER BY " +
              this.orders
                .map((o) => `_m.${assertIdent(o.col)} ${o.ascending ? "ASC" : "DESC"}`)
                .join(", ")
            : "";

        let limitOffsetSql = "";
        const queryParams = [...params];
        if (this.rangeFrom !== null && this.rangeTo !== null) {
          const lim = Math.max(0, this.rangeTo - this.rangeFrom + 1);
          queryParams.push(lim, this.rangeFrom);
          limitOffsetSql = `LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`;
        } else if (this.limitNum !== null) {
          queryParams.push(this.limitNum);
          limitOffsetSql = `LIMIT $${queryParams.length}`;
        } else if (this.singleMode === "single" || this.singleMode === "maybeSingle") {
          limitOffsetSql = "LIMIT 2";
        }

        const sql = `SELECT ${colsSql} FROM ${tableSql} _m ${whereSql} ${orderSql} ${limitOffsetSql}`;
        const res = await pool.query<Record<string, unknown>>(sql, queryParams);
        await this.hydrateRelations(schema, this.table, res.rows, tokens);

        if (this.singleMode === "single") {
          if (res.rows.length === 0) {
            return { data: null, error: { message: "Row not found", code: "PGRST116" }, count: totalCount };
          }
          return { data: res.rows[0], error: null, count: totalCount };
        }
        if (this.singleMode === "maybeSingle") {
          return { data: res.rows[0] ?? null, error: null, count: totalCount };
        }
        return { data: res.rows, error: null, count: totalCount };
      }

      if (this.op === "insert" || this.op === "upsert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
        if (rows.length === 0) {
          return { data: [], error: null };
        }
        const colSet = new Set<string>();
        for (const r of rows) {
          for (const k of Object.keys(r)) {
            if (r[k] !== undefined) colSet.add(k);
          }
        }
        const cols = Array.from(colSet);
        const params: unknown[] = [];
        const valueGroups: string[] = [];

        for (const r of rows) {
          const placeholders: string[] = [];
          for (const c of cols) {
            params.push(serializeValueForColumn(schema, this.table, c, r[c]));
            placeholders.push(`$${params.length}`);
          }
          valueGroups.push(`(${placeholders.join(", ")})`);
        }

        let conflictSql = "";
        if (this.op === "upsert") {
          const conflictCols = (this.upsertConflict ?? "id")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          const conflictTarget = conflictCols.map(assertIdent).join(", ");
          const updateCols = cols.filter((c) => !conflictCols.includes(c));
          if (this.ignoreDuplicates || updateCols.length === 0) {
            conflictSql = `ON CONFLICT (${conflictTarget}) DO NOTHING`;
          } else {
            const setSql = updateCols
              .map((c) => `${assertIdent(c)} = EXCLUDED.${assertIdent(c)}`)
              .join(", ");
            conflictSql = `ON CONFLICT (${conflictTarget}) DO UPDATE SET ${setSql}`;
          }
        }

        const returningSql = this.hasSelectAfterMutation ? "RETURNING *" : "RETURNING *";
        const sql = `INSERT INTO ${tableSql} (${cols.map(assertIdent).join(", ")}) VALUES ${valueGroups.join(", ")} ${conflictSql} ${returningSql}`;
        const res = await pool.query<Record<string, unknown>>(sql, params);

        if (this.hasSelectAfterMutation) {
          const tokens = parseSelect(this.selectSpec);
          await this.hydrateRelations(schema, this.table, res.rows, tokens);
        }

        if (this.singleMode === "single") {
          if (res.rows.length === 0) {
            return { data: null, error: { message: "Insert returned no rows" } };
          }
          return { data: res.rows[0], error: null };
        }
        if (this.singleMode === "maybeSingle") {
          return { data: res.rows[0] ?? null, error: null };
        }
        return { data: res.rows, error: null };
      }

      if (this.op === "update") {
        const patch = (Array.isArray(this.payload) ? this.payload[0] : this.payload) ?? {};
        const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
        if (entries.length === 0) {
          return { data: this.singleMode ? null : [], error: null };
        }
        const params: unknown[] = [];
        const setParts: string[] = [];
        for (const [col, val] of entries) {
          params.push(serializeValueForColumn(schema, this.table, col, val));
          setParts.push(`${assertIdent(col)} = $${params.length}`);
        }
        const whereSql = this.buildWhere(schema, "_m", [], params);
        const sql = `UPDATE ${tableSql} _m SET ${setParts.join(", ")} ${whereSql} RETURNING _m.*`;
        const res = await pool.query<Record<string, unknown>>(sql, params);

        if (this.hasSelectAfterMutation) {
          const tokens = parseSelect(this.selectSpec);
          await this.hydrateRelations(schema, this.table, res.rows, tokens);
        }

        if (this.singleMode === "single") {
          if (res.rows.length === 0) {
            return { data: null, error: { message: "Row not found", code: "PGRST116" } };
          }
          return { data: res.rows[0], error: null };
        }
        if (this.singleMode === "maybeSingle") {
          return { data: res.rows[0] ?? null, error: null };
        }
        return { data: res.rows, error: null };
      }

      // delete
      const params: unknown[] = [];
      const whereSql = this.buildWhere(schema, "_m", [], params);
      const sql = `DELETE FROM ${tableSql} _m ${whereSql} RETURNING _m.*`;
      const res = await pool.query<Record<string, unknown>>(sql, params);
      if (this.singleMode === "single") {
        return { data: res.rows[0] ?? null, error: null };
      }
      if (this.singleMode === "maybeSingle") {
        return { data: res.rows[0] ?? null, error: null };
      }
      return { data: res.rows, error: null };
    } catch (err) {
      const pgErr = err as { message?: string; code?: string };
      return {
        data: null,
        error: {
          message: pgErr?.message ?? "PostgreSQL query error",
          code: pgErr?.code,
        },
        count: null,
      };
    }
  }
}

export async function executeRpc(
  fnName: string,
  params: Record<string, unknown> = {}
): Promise<DbResult> {
  try {
    const schema = await getDbSchema();
    const pool = getPool();
    const procMeta = schema.procs.get(fnName);
    const fnIdent = assertIdent(fnName);

    const argEntries = Object.entries(params).filter(([, v]) => v !== undefined);
    const sqlParams: unknown[] = [];
    const namedArgs: string[] = [];

    for (const [k, v] of argEntries) {
      assertIdent(k);
      const argMeta = procMeta?.args.find((a) => a.name === k);
      let boundVal = v;
      let castSuffix = "";
      if (argMeta?.typeName === "jsonb" || argMeta?.typeName === "json") {
        boundVal = typeof v === "string" ? v : JSON.stringify(v);
        castSuffix = `::${argMeta.typeName}`;
      } else if (v !== null && typeof v === "object" && !(v instanceof Date)) {
        boundVal = JSON.stringify(v);
        castSuffix = "::jsonb";
      } else if (argMeta?.typeName) {
        castSuffix = `::${argMeta.typeName}`;
      }
      sqlParams.push(boundVal);
      namedArgs.push(`${k} => $${sqlParams.length}${castSuffix}`);
    }

    const callExpr = `public.${fnIdent}(${namedArgs.join(", ")})`;
    if (procMeta?.returnsSet) {
      const res = await pool.query(`SELECT * FROM ${callExpr}`, sqlParams);
      return { data: res.rows, error: null };
    }
    const res = await pool.query<{ result: unknown }>(`SELECT ${callExpr} AS result`, sqlParams);
    return { data: res.rows[0]?.result ?? null, error: null };
  } catch (err) {
    const pgErr = err as { message?: string; code?: string };
    return {
      data: null,
      error: {
        message: pgErr?.message ?? "PostgreSQL RPC error",
        code: pgErr?.code,
      },
    };
  }
}

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";

const { Pool, types } = pg;
types.setTypeParser(20, (val) => Number(val));
types.setTypeParser(1700, (val) => Number(val));
types.setTypeParser(1082, (val) => val);
types.setTypeParser(1114, (val) => val.replace(" ", "T"));
types.setTypeParser(1184, (val) => val.replace(" ", "T"));

const ROOT = process.cwd();

function createPgQueryClient(connectionString) {
  const useSsl = process.env.DATABASE_SSL === "true" || connectionString.includes("sslmode=require");
  const pool = new Pool({
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  let schemaPromise = null;
  function getSchema() {
    if (!schemaPromise) {
      schemaPromise = pool
        .query(`
          SELECT table_name, column_name, udt_name, data_type
          FROM information_schema.columns
          WHERE table_schema = 'public'
        `)
        .then((res) => {
          const map = new Map();
          for (const r of res.rows) {
            if (!map.has(r.table_name)) map.set(r.table_name, new Map());
            map.get(r.table_name).set(r.column_name, {
              udtName: r.udt_name,
              isArray: r.data_type === "ARRAY",
            });
          }
          return map;
        });
    }
    return schemaPromise;
  }

  function serialize(schema, table, col, val) {
    if (val === undefined || val === null) return null;
    const meta = schema.get(table)?.get(col);
    if (meta && (meta.udtName === "jsonb" || meta.udtName === "json")) {
      return typeof val === "string" ? val : JSON.stringify(val);
    }
    if (meta && meta.isArray) {
      return Array.isArray(val) ? val : [val];
    }
    if (typeof val === "object" && !(val instanceof Date)) {
      return JSON.stringify(val);
    }
    return val;
  }

  class QueryBuilder {
    constructor(table) {
      this.table = table;
      this.op = "select";
      this.cols = "*";
      this.payload = null;
      this.conflict = null;
      this.filters = [];
      this.orders = [];
      this.limitVal = null;
      this.isSingle = false;
    }
    select(cols = "*") {
      this.cols = cols;
      return this;
    }
    upsert(payload, opts = {}) {
      this.op = "upsert";
      this.payload = payload;
      this.conflict = opts.onConflict ?? "id";
      return this;
    }
    update(payload) {
      this.op = "update";
      this.payload = payload;
      return this;
    }
    eq(col, val) {
      this.filters.push({ col, val });
      return this;
    }
    order(col, opts = {}) {
      this.orders.push({ col, asc: opts.ascending !== false });
      return this;
    }
    limit(n) {
      this.limitVal = n;
      return this;
    }
    single() {
      this.isSingle = true;
      return this;
    }
    then(onFulfilled, onRejected) {
      return this.exec().then(onFulfilled, onRejected);
    }
    async exec() {
      try {
        const schema = await getSchema();
        const tbl = `"public"."${this.table}"`;
        if (this.op === "select") {
          const params = [];
          const where = this.filters.length
            ? "WHERE " +
              this.filters
                .map((f) => {
                  params.push(f.val);
                  return `"${f.col}" = $${params.length}`;
                })
                .join(" AND ")
            : "";
          const order = this.orders.length
            ? "ORDER BY " + this.orders.map((o) => `"${o.col}" ${o.asc ? "ASC" : "DESC"}`).join(", ")
            : "";
          const lim = this.limitVal ? `LIMIT ${Number(this.limitVal)}` : "";
          const res = await pool.query(`SELECT ${this.cols} FROM ${tbl} ${where} ${order} ${lim}`, params);
          if (this.isSingle) {
            return res.rows[0]
              ? { data: res.rows[0], error: null }
              : { data: null, error: { message: `No row found in ${this.table}` } };
          }
          return { data: res.rows, error: null };
        }

        if (this.op === "upsert") {
          const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
          if (rows.length === 0) return { data: [], error: null };
          const colSet = new Set();
          for (const r of rows) {
            for (const k of Object.keys(r)) {
              if (r[k] !== undefined) colSet.add(k);
            }
          }
          const cols = Array.from(colSet);
          const params = [];
          const valGroups = rows.map((r) => {
            const ph = cols.map((c) => {
              params.push(serialize(schema, this.table, c, r[c]));
              return `$${params.length}`;
            });
            return `(${ph.join(", ")})`;
          });
          const conflictCols = this.conflict.split(",").map((s) => s.trim()).filter(Boolean);
          const updateCols = cols.filter((c) => !conflictCols.includes(c));
          const conflictSql =
            updateCols.length === 0
              ? `ON CONFLICT (${conflictCols.map((c) => `"${c}"`).join(", ")}) DO NOTHING`
              : `ON CONFLICT (${conflictCols.map((c) => `"${c}"`).join(", ")}) DO UPDATE SET ${updateCols
                  .map((c) => `"${c}" = EXCLUDED."${c}"`)
                  .join(", ")}`;
          const sql = `INSERT INTO ${tbl} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES ${valGroups.join(", ")} ${conflictSql} RETURNING *`;
          const res = await pool.query(sql, params);
          return { data: this.isSingle ? res.rows[0] ?? null : res.rows, error: null };
        }

        // update
        const entries = Object.entries(this.payload ?? {}).filter(([, v]) => v !== undefined);
        if (entries.length === 0) return { data: [], error: null };
        const params = [];
        const sets = entries.map(([c, v]) => {
          params.push(serialize(schema, this.table, c, v));
          return `"${c}" = $${params.length}`;
        });
        const where = this.filters.length
          ? "WHERE " +
            this.filters
              .map((f) => {
                params.push(f.val);
                return `"${f.col}" = $${params.length}`;
              })
              .join(" AND ")
          : "";
        const res = await pool.query(`UPDATE ${tbl} SET ${sets.join(", ")} ${where} RETURNING *`, params);
        return { data: this.isSingle ? res.rows[0] ?? null : res.rows, error: null };
      } catch (err) {
        return { data: null, error: { message: err?.message ?? String(err) } };
      }
    }
  }

  return {
    from(table) {
      return new QueryBuilder(table);
    },
    async close() {
      await pool.end();
    },
  };
}

function loadEnv() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error(".env.local tidak ditemukan di root project.");
  }
  const raw = fs.readFileSync(envPath, "utf8");
  const env = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    env[key] = val;
  }
  return env;
}

function deterministicUuid(seed) {
  const hash = crypto.createHash("sha256").update(`cbos-dummy:${seed}`).digest("hex");
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    "4" + hash.slice(13, 16),
    "8" + hash.slice(17, 20),
    hash.slice(20, 32),
  ].join("-");
}

function must(res, label) {
  if (res.error) {
    throw new Error(`[${label}] ${res.error.message}`);
  }
  return res.data;
}

// Replicate exact payroll-engine.ts calculation so dummy payroll matches app engine 100%
function applyOvertimeRounding(minutes, rounding) {
  if (minutes <= 0) return 0;
  switch (rounding) {
    case "NEAREST_5":
      return Math.round(minutes / 5) * 5;
    case "FLOOR_15":
      return Math.floor(minutes / 15) * 15;
    case "CEIL_15":
      return Math.ceil(minutes / 15) * 15;
    default:
      return minutes;
  }
}

function calculateOvertimePay(totalMinutes, cfg) {
  if (!cfg.overtime_eligible || totalMinutes <= 0 || totalMinutes < cfg.overtime_min_minutes) {
    return { billableMinutes: 0, amount: 0 };
  }
  const rounded = applyOvertimeRounding(totalMinutes, cfg.overtime_rounding);
  const perMin = cfg.overtime_rate_type === "PER_HOUR" ? cfg.overtime_rate / 60 : cfg.overtime_rate;
  return { billableMinutes: rounded, amount: Math.round(rounded * perMin * 100) / 100 };
}

function matchesThreshold(metric, tier, operator) {
  if (operator === "GT") return metric > tier.threshold_min;
  if (operator === "RANGE") {
    const maxOk = tier.threshold_max === null ? true : metric <= tier.threshold_max;
    return metric >= tier.threshold_min && maxOk;
  }
  return metric >= tier.threshold_min;
}

function evaluateBonusScheme(metricValue, scheme) {
  const sorted = [...scheme.tiers].sort((a, b) => a.threshold_min - b.threshold_min);
  if (sorted.length === 0) return { bonusAmount: 0, matchedTierLabel: null };
  if (scheme.calculation_method === "FIXED_BONUS") {
    const first = sorted[0];
    return matchesThreshold(metricValue, first, scheme.threshold_operator)
      ? { bonusAmount: first.bonus_amount, matchedTierLabel: first.label ?? `>= ${first.threshold_min}` }
      : { bonusAmount: 0, matchedTierLabel: null };
  }
  if (scheme.calculation_method === "PROGRESSIVE_TIER") {
    let total = 0;
    const labels = [];
    for (const tier of sorted) {
      if (matchesThreshold(metricValue, tier, scheme.threshold_operator)) {
        total += tier.bonus_amount;
        labels.push(tier.label ?? String(tier.threshold_min));
      }
    }
    return { bonusAmount: total, matchedTierLabel: labels.length ? labels.join(" + ") : null };
  }
  let best = null;
  for (const tier of sorted) {
    if (matchesThreshold(metricValue, tier, scheme.threshold_operator)) best = tier;
  }
  return {
    bonusAmount: best ? best.bonus_amount : 0,
    matchedTierLabel: best ? best.label ?? String(best.threshold_min) : null,
  };
}

function computeSessionDurationMinutes(s) {
  if (!s.start_time || !s.end_time) return 0;
  const [sh, sm] = s.start_time.split(":").map(Number);
  const [eh, em] = s.end_time.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 0;
}

function calculateEmployeePayroll(cfg, sessions, schemes) {
  const valid = sessions.filter((s) => s.verification_status !== "REJECTED");
  const sessionCount = valid.length;
  const uniqueDays = new Set(valid.map((s) => s.session_date)).size;
  const totalSalesAmount = valid.reduce((sum, s) => sum + Number(s.sales_amount || 0), 0);
  const totalUnitsSold = valid.reduce((sum, s) => sum + Number(s.units_sold || 0), 0);
  const totalOvertimeMinutes = valid.reduce((sum, s) => sum + Number(s.overtime_minutes || 0), 0);
  const totalWorkMinutes = valid.reduce((sum, s) => sum + computeSessionDurationMinutes(s), 0);

  let basePay = 0;
  let sessionPay = 0;
  switch (cfg.payment_method) {
    case "MONTHLY_FIXED":
      basePay = cfg.base_amount;
      break;
    case "DAILY_RATE":
      basePay = uniqueDays * cfg.base_amount;
      break;
    case "PER_SESSION":
      sessionPay = sessionCount * cfg.base_amount;
      break;
    case "HOURLY":
      sessionPay = Math.round((totalWorkMinutes / 60) * cfg.base_amount * 100) / 100;
      break;
    case "PER_MINUTE":
      sessionPay = Math.round(totalWorkMinutes * cfg.base_amount * 100) / 100;
      break;
    case "PER_UNIT":
      sessionPay = Math.round(totalUnitsSold * cfg.base_amount * 100) / 100;
      break;
  }

  const ot = calculateOvertimePay(totalOvertimeMinutes, cfg);
  const bonusBreakdown = schemes.map((sc) => {
    let metric = totalUnitsSold;
    if (sc.performance_indicator === "SALES_AMOUNT") metric = totalSalesAmount;
    else if (sc.performance_indicator === "SESSION_COUNT") metric = sessionCount;
    else if (sc.performance_indicator === "OVERTIME_MINUTES") metric = totalOvertimeMinutes;
    const ev = evaluateBonusScheme(metric, sc);
    return {
      scheme_id: sc.id,
      scheme_name: sc.name,
      category: sc.bonus_category,
      indicator: sc.performance_indicator,
      metric_value: metric,
      matched_tier: ev.matchedTierLabel,
      bonus_amount: ev.bonusAmount,
    };
  });

  const bonusPay = bonusBreakdown.reduce((sum, b) => sum + b.bonus_amount, 0);
  const allowancePay = cfg.default_allowance;
  const deductionAmount = cfg.default_deduction;
  const grossPay = basePay + sessionPay + ot.amount + bonusPay + allowancePay;
  const netPay = Math.max(0, grossPay - deductionAmount);

  return {
    base_pay: basePay,
    session_pay: sessionPay,
    overtime_pay: ot.amount,
    billable_overtime_minutes: ot.billableMinutes,
    bonus_pay: bonusPay,
    bonus_breakdown: bonusBreakdown,
    allowance_pay: allowancePay,
    adjustment_pay: 0,
    gross_pay: grossPay,
    deduction_amount: deductionAmount,
    net_pay: netPay,
    performance_snapshot: {
      session_count: sessionCount,
      unique_days: uniqueDays,
      total_sales_amount: totalSalesAmount,
      total_units_sold: totalUnitsSold,
      total_work_minutes: totalWorkMinutes,
      total_overtime_minutes: totalOvertimeMinutes,
    },
  };
}

async function main() {
  const env = loadEnv();
  const dbUrl = process.env.DATABASE_URL || env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error("DATABASE_URL wajib ada di environment atau .env.local");
  }

  const sb = createPgQueryClient(dbUrl);

  // 1. Resolve organization & owner user
  const org = must(
    await sb.from("organizations").select("id, code, name").eq("is_active", true).order("created_at").limit(1).single(),
    "fetch organizations"
  );
  const orgId = org.id;

  const ownerProfile = must(
    await sb.from("profiles").select("id, full_name, role").order("created_at").limit(1).single(),
    "fetch owner profile"
  );
  const actorId = ownerProfile.id;

  const sessionConfigs = must(
    await sb.from("work_session_configs").select("id, code, name").eq("organization_id", orgId),
    "fetch work_session_configs"
  );
  const sessionCfgMap = new Map(sessionConfigs.map((c) => [c.code, c]));

  console.log(`Seeding dummy data for org "${org.name}" (${orgId}) by ${ownerProfile.full_name}...`);

  // ============================================================================
  // 2. EMPLOYEES, SALARY CONFIGS, HISTORIES, BONUS SCHEMES & ASSIGNMENTS
  // ============================================================================
  const employeeDefs = [
    {
      code: "EMP-DMY-001",
      full_name: "Rina Oktaviani",
      phone: "081290112201",
      email: "rina.host@centralbusiness.id",
      worker_type: "host_live",
      role_name: "host_live",
      is_active: true,
      join_date: "2026-08-10",
      notes: "Host Live Shift Pagi & Siang (Spesialis Koleksi Linen)",
      salary: {
        payment_method: "PER_SESSION",
        base_amount: 85000,
        overtime_eligible: true,
        overtime_rate_type: "PER_MINUTE",
        overtime_rate: 500,
        overtime_min_minutes: 5,
        overtime_rounding: "NEAREST_5",
        default_allowance: 50000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-002",
      full_name: "Nadia Kusuma",
      phone: "081290112202",
      email: "nadia.host@centralbusiness.id",
      worker_type: "host_live",
      role_name: "host_live",
      is_active: true,
      join_date: "2026-09-01",
      notes: "Host Live Shift Sore & Malam",
      salary: {
        payment_method: "PER_SESSION",
        base_amount: 80000,
        overtime_eligible: true,
        overtime_rate_type: "PER_MINUTE",
        overtime_rate: 500,
        overtime_min_minutes: 5,
        overtime_rounding: "NEAREST_5",
        default_allowance: 50000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-003",
      full_name: "Bagus Pratama",
      phone: "081290112203",
      email: "bagus.host@centralbusiness.id",
      worker_type: "host_live",
      role_name: "host_live",
      is_active: true,
      join_date: "2026-10-05",
      notes: "Host Live Flash Sale & TikTok Shop",
      salary: {
        payment_method: "PER_SESSION",
        base_amount: 75000,
        overtime_eligible: true,
        overtime_rate_type: "PER_MINUTE",
        overtime_rate: 450,
        overtime_min_minutes: 5,
        overtime_rounding: "NEAREST_5",
        default_allowance: 35000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-004",
      full_name: "Dimas Saputra",
      phone: "081290112204",
      email: "dimas.wh@centralbusiness.id",
      worker_type: "staff_warehouse",
      role_name: "staff_warehouse",
      is_active: true,
      join_date: "2026-07-15",
      notes: "Staff Packing, Scan Outbound & QC Gudang Jadi",
      salary: {
        payment_method: "DAILY_RATE",
        base_amount: 135000,
        overtime_eligible: true,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 25000,
        overtime_min_minutes: 15,
        overtime_rounding: "FLOOR_15",
        default_allowance: 25000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-005",
      full_name: "Fitri Handayani",
      phone: "081290112205",
      email: "fitri.mgr@centralbusiness.id",
      worker_type: "manager_warehouse",
      role_name: "manager_warehouse",
      is_active: true,
      join_date: "2026-05-20",
      notes: "Kepala Operasional Gudang & Audit Stok",
      salary: {
        payment_method: "MONTHLY_FIXED",
        base_amount: 1450000,
        overtime_eligible: false,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 0,
        overtime_min_minutes: 0,
        overtime_rounding: "NONE",
        default_allowance: 100000,
        default_deduction: 25000,
      },
    },
    {
      code: "EMP-DMY-006",
      full_name: "Hendra Wijaya",
      phone: "081290112206",
      email: "hendra.prod@centralbusiness.id",
      worker_type: "staff_production",
      role_name: "staff_production",
      is_active: true,
      join_date: "2026-06-12",
      notes: "Admin Kain, Dispatch Vendor Cutting & CMT",
      salary: {
        payment_method: "DAILY_RATE",
        base_amount: 140000,
        overtime_eligible: true,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 25000,
        overtime_min_minutes: 15,
        overtime_rounding: "FLOOR_15",
        default_allowance: 25000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-007",
      full_name: "Sari Lestari",
      phone: "081290112207",
      email: "sari.prod@centralbusiness.id",
      worker_type: "manager_production",
      role_name: "manager_production",
      is_active: true,
      join_date: "2026-04-01",
      notes: "Manager Pengadaan Kain & Kontrol Kualitas Vendor",
      salary: {
        payment_method: "MONTHLY_FIXED",
        base_amount: 1550000,
        overtime_eligible: false,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 0,
        overtime_min_minutes: 0,
        overtime_rounding: "NONE",
        default_allowance: 125000,
        default_deduction: 25000,
      },
    },
    {
      code: "EMP-DMY-008",
      full_name: "Dewi Anggraini",
      phone: "081290112208",
      email: "dewi.fin@centralbusiness.id",
      worker_type: "finance",
      role_name: "finance",
      is_active: true,
      join_date: "2026-03-15",
      notes: "Staff Finance, Rekonsiliasi Bank & Payroll",
      salary: {
        payment_method: "MONTHLY_FIXED",
        base_amount: 1350000,
        overtime_eligible: false,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 0,
        overtime_min_minutes: 0,
        overtime_rounding: "NONE",
        default_allowance: 75000,
        default_deduction: 25000,
      },
    },
    {
      code: "EMP-DMY-009",
      full_name: "Rizky Ramadhan",
      phone: "081290112209",
      email: "rizky.mkt@centralbusiness.id",
      worker_type: "marketer",
      role_name: "marketer",
      is_active: true,
      join_date: "2026-09-20",
      notes: "Performance Marketer & Grosir Reseller",
      salary: {
        payment_method: "MONTHLY_FIXED",
        base_amount: 1200000,
        overtime_eligible: false,
        overtime_rate_type: "PER_HOUR",
        overtime_rate: 0,
        overtime_min_minutes: 0,
        overtime_rounding: "NONE",
        default_allowance: 75000,
        default_deduction: 0,
      },
    },
    {
      code: "EMP-DMY-010",
      full_name: "Bima Nugroho",
      phone: "081290112210",
      email: "bima.ex@centralbusiness.id",
      worker_type: "staff_warehouse",
      role_name: "staff_warehouse",
      is_active: false,
      join_date: "2026-02-01",
      notes: "Nonaktif per akhir November 2026",
      salary: null,
    },
  ];

  const empRows = employeeDefs.map((e) => ({
    id: deterministicUuid(`emp:${e.code}`),
    organization_id: orgId,
    employee_code: e.code,
    full_name: e.full_name,
    phone: e.phone,
    email: e.email,
    worker_type: e.worker_type,
    role_name: e.role_name,
    is_active: e.is_active,
    join_date: e.join_date,
    notes: e.notes,
    created_by: actorId,
  }));

  must(await sb.from("employees").upsert(empRows, { onConflict: "organization_id,employee_code" }), "upsert employees");

  const empByCode = new Map(empRows.map((e) => [e.employee_code, e]));

  const salaryConfigRows = [];
  const salaryHistoryRows = [];
  for (const def of employeeDefs) {
    if (!def.salary) continue;
    const emp = empByCode.get(def.code);
    const cfgId = deterministicUuid(`salcfg:${def.code}`);
    salaryConfigRows.push({
      id: cfgId,
      organization_id: orgId,
      employee_id: emp.id,
      ...def.salary,
      effective_start_date: "2026-12-01",
      is_active: true,
      notes: `Konfigurasi gaji standar ${def.role_name}`,
      updated_by: actorId,
    });
    salaryHistoryRows.push({
      id: deterministicUuid(`salhist:${def.code}:v1`),
      organization_id: orgId,
      employee_id: emp.id,
      salary_config_id: cfgId,
      effective_date: "2026-12-01",
      change_notes: "Penetapan skema gaji awal Desember 2026",
      snapshot_json: def.salary,
      changed_by: actorId,
    });
  }
  must(
    await sb.from("employee_salary_configs").upsert(salaryConfigRows, { onConflict: "employee_id" }),
    "upsert employee_salary_configs"
  );
  must(
    await sb.from("employee_salary_histories").upsert(salaryHistoryRows, { onConflict: "id" }),
    "upsert employee_salary_histories"
  );

  // Bonus Schemes
  const schemeDefs = [
    {
      key: "HOST_OMZET",
      name: "Komisi Omzet Host Live",
      bonus_category: "SALES_BONUS",
      calculation_period: "WEEKLY",
      performance_indicator: "SALES_AMOUNT",
      calculation_method: "HIGHEST_TIER",
      threshold_operator: "GTE",
      custom_columns: [{ key: "badge", label: "Level Target" }],
      tiers: [
        { sort_order: 1, threshold_min: 10000000, threshold_max: null, bonus_amount: 150000, label: "Silver (10 Jt+)", extra_values: { badge: "Silver" } },
        { sort_order: 2, threshold_min: 20000000, threshold_max: null, bonus_amount: 350000, label: "Gold (20 Jt+)", extra_values: { badge: "Gold" } },
        { sort_order: 3, threshold_min: 35000000, threshold_max: null, bonus_amount: 750000, label: "Platinum (35 Jt+)", extra_values: { badge: "Platinum" } },
      ],
      assignTo: ["EMP-DMY-001", "EMP-DMY-002", "EMP-DMY-003"],
    },
    {
      key: "HOST_UNITS",
      name: "Insentif Qty Terjual Mingguan",
      bonus_category: "PERFORMANCE_BONUS",
      calculation_period: "WEEKLY",
      performance_indicator: "UNITS_SOLD",
      calculation_method: "PROGRESSIVE_TIER",
      threshold_operator: "GTE",
      custom_columns: [],
      tiers: [
        { sort_order: 1, threshold_min: 150, threshold_max: null, bonus_amount: 75000, label: "150+ pcs", extra_values: {} },
        { sort_order: 2, threshold_min: 300, threshold_max: null, bonus_amount: 125000, label: "300+ pcs", extra_values: {} },
        { sort_order: 3, threshold_min: 500, threshold_max: null, bonus_amount: 200000, label: "500+ pcs", extra_values: {} },
      ],
      assignTo: ["EMP-DMY-001", "EMP-DMY-002", "EMP-DMY-003"],
    },
    {
      key: "ATTENDANCE_FULL",
      name: "Bonus Kehadiran Penuh Mingguan",
      bonus_category: "ATTENDANCE_BONUS",
      calculation_period: "WEEKLY",
      performance_indicator: "SESSION_COUNT",
      calculation_method: "FIXED_BONUS",
      threshold_operator: "GTE",
      custom_columns: [],
      tiers: [
        { sort_order: 1, threshold_min: 6, threshold_max: null, bonus_amount: 100000, label: "Hadir >= 6 Sesi/Hari", extra_values: {} },
      ],
      assignTo: ["EMP-DMY-004", "EMP-DMY-005", "EMP-DMY-006", "EMP-DMY-007", "EMP-DMY-008", "EMP-DMY-009"],
    },
  ];

  const schemeRows = [];
  const tierRows = [];
  const assignmentRows = [];
  const schemeObjByKey = new Map();

  for (const sc of schemeDefs) {
    const schemeId = deterministicUuid(`scheme:${sc.key}`);
    schemeRows.push({
      id: schemeId,
      organization_id: orgId,
      name: sc.name,
      bonus_category: sc.bonus_category,
      calculation_period: sc.calculation_period,
      performance_indicator: sc.performance_indicator,
      calculation_method: sc.calculation_method,
      threshold_operator: sc.threshold_operator,
      custom_columns: sc.custom_columns,
      effective_date: "2026-12-01",
      is_active: true,
      notes: "Skema insentif dummy Central Business OS",
      created_by: actorId,
    });
    for (const t of sc.tiers) {
      tierRows.push({
        id: deterministicUuid(`tier:${sc.key}:${t.sort_order}`),
        scheme_id: schemeId,
        ...t,
      });
    }
    for (const empCode of sc.assignTo) {
      const emp = empByCode.get(empCode);
      assignmentRows.push({
        id: deterministicUuid(`assign:${sc.key}:${empCode}`),
        organization_id: orgId,
        employee_id: emp.id,
        scheme_id: schemeId,
        is_active: true,
        effective_date: "2026-12-01",
      });
    }
    schemeObjByKey.set(sc.key, {
      id: schemeId,
      name: sc.name,
      bonus_category: sc.bonus_category,
      performance_indicator: sc.performance_indicator,
      calculation_method: sc.calculation_method,
      threshold_operator: sc.threshold_operator,
      tiers: sc.tiers,
    });
  }

  must(await sb.from("bonus_schemes").upsert(schemeRows, { onConflict: "id" }), "upsert bonus_schemes");
  must(await sb.from("bonus_scheme_tiers").upsert(tierRows, { onConflict: "id" }), "upsert bonus_scheme_tiers");
  must(
    await sb.from("employee_bonus_assignments").upsert(assignmentRows, { onConflict: "employee_id,scheme_id" }),
    "upsert employee_bonus_assignments"
  );

  // Work Sessions & Attendance (2026-12-01 to 2026-12-14)
  const dates14 = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const workSessionRows = [];
  const attendanceRows = [];

  dates14.forEach((dStr, dayIdx) => {
    const isSunday = dayIdx === 5 || dayIdx === 12; // Dec 6 & Dec 13 are Sundays in 2026!
    for (const def of employeeDefs) {
      if (!def.is_active) continue;
      const emp = empByCode.get(def.code);

      if (isSunday && def.worker_type !== "host_live") {
        attendanceRows.push({
          id: deterministicUuid(`att:${def.code}:${dStr}`),
          organization_id: orgId,
          employee_id: emp.id,
          attendance_date: dStr,
          attendance_status: "OFF",
          notes: "Libur mingguan",
          confirmed_by: actorId,
          confirmed_at: `${dStr}T09:00:00+07:00`,
        });
        continue;
      }

      // Give Nadia 1 sick day on Dec 10, Bagus 1 leave day on Dec 4
      if (def.code === "EMP-DMY-002" && dStr === "2026-12-10") {
        attendanceRows.push({
          id: deterministicUuid(`att:${def.code}:${dStr}`),
          organization_id: orgId,
          employee_id: emp.id,
          attendance_date: dStr,
          attendance_status: "SICK",
          notes: "Izin sakit demam",
          confirmed_by: actorId,
          confirmed_at: `${dStr}T09:00:00+07:00`,
        });
        continue;
      }
      if (def.code === "EMP-DMY-003" && dStr === "2026-12-04") {
        attendanceRows.push({
          id: deterministicUuid(`att:${def.code}:${dStr}`),
          organization_id: orgId,
          employee_id: emp.id,
          attendance_date: dStr,
          attendance_status: "LEAVE",
          notes: "Cuti keperluan keluarga",
          confirmed_by: actorId,
          confirmed_at: `${dStr}T09:00:00+07:00`,
        });
        continue;
      }

      attendanceRows.push({
        id: deterministicUuid(`att:${def.code}:${dStr}`),
        organization_id: orgId,
        employee_id: emp.id,
        attendance_date: dStr,
        attendance_status: "PRESENT",
        notes: "Hadir sesuai jadwal",
        confirmed_by: actorId,
        confirmed_at: `${dStr}T09:00:00+07:00`,
      });

      if (def.worker_type === "host_live") {
        const s1Cfg = sessionCfgMap.get("S1");
        const s2Cfg = sessionCfgMap.get("S2");
        const s3Cfg = sessionCfgMap.get("S3");
        const sessionsForHost =
          def.code === "EMP-DMY-001"
            ? [
                { code: "S1", label: s1Cfg?.name ?? "Sesi 1", start: "09:00", end: "11:30", units: 42 + (dayIdx % 5) * 6, sales: 3250000 + (dayIdx % 4) * 450000, ot: dayIdx % 3 === 0 ? 20 : 0 },
                { code: "S2", label: s2Cfg?.name ?? "Sesi 2", start: "13:00", end: "15:30", units: 36 + (dayIdx % 4) * 5, sales: 2800000 + (dayIdx % 5) * 350000, ot: dayIdx % 4 === 0 ? 15 : 0 },
              ]
            : def.code === "EMP-DMY-002"
            ? [
                { code: "S2", label: s2Cfg?.name ?? "Sesi 2", start: "15:30", end: "18:00", units: 34 + (dayIdx % 4) * 7, sales: 2650000 + (dayIdx % 3) * 420000, ot: dayIdx % 3 === 1 ? 25 : 0 },
                { code: "S3", label: s3Cfg?.name ?? "Sesi 3", start: "19:30", end: "22:00", units: 48 + (dayIdx % 5) * 6, sales: 3850000 + (dayIdx % 4) * 500000, ot: dayIdx % 2 === 0 ? 15 : 0 },
              ]
            : [
                { code: "S3", label: s3Cfg?.name ?? "Sesi 3", start: "20:00", end: "22:30", units: 28 + (dayIdx % 6) * 4, sales: 2150000 + (dayIdx % 4) * 300000, ot: dayIdx % 3 === 2 ? 30 : 0 },
              ];

        for (const s of sessionsForHost) {
          const cfgObj = sessionCfgMap.get(s.code);
          workSessionRows.push({
            id: deterministicUuid(`ws:${def.code}:${dStr}:${s.code}`),
            organization_id: orgId,
            employee_id: emp.id,
            session_date: dStr,
            session_config_id: cfgObj?.id ?? null,
            session_code: s.code,
            session_label: s.label,
            start_time: s.start,
            end_time: s.end,
            sales_amount: s.sales,
            units_sold: s.units,
            overtime_minutes: s.ot,
            notes: `Live streaming ${s.label} (${def.full_name})`,
            verification_status: "VERIFIED",
            verified_by: actorId,
            created_by: actorId,
          });
        }
      } else {
        const s1Cfg = sessionCfgMap.get("S1");
        const otMins = (def.worker_type === "staff_warehouse" || def.worker_type === "staff_production") && dayIdx % 3 === 0 ? 60 : 0;
        workSessionRows.push({
          id: deterministicUuid(`ws:${def.code}:${dStr}:S1`),
          organization_id: orgId,
          employee_id: emp.id,
          session_date: dStr,
          session_config_id: s1Cfg?.id ?? null,
          session_code: "S1",
          session_label: s1Cfg?.name ?? "Sesi 1",
          start_time: "08:30",
          end_time: "17:00",
          sales_amount: 0,
          units_sold: 0,
          overtime_minutes: otMins,
          notes: otMins > 0 ? "Lembur bongkar muat & QC stok" : "Operasional harian normal",
          verification_status: "VERIFIED",
          verified_by: actorId,
          created_by: actorId,
        });
      }
    }
  });

  must(
    await sb.from("employee_attendances").upsert(attendanceRows, { onConflict: "organization_id,employee_id,attendance_date" }),
    "upsert employee_attendances"
  );
  must(
    await sb.from("work_sessions").upsert(workSessionRows, { onConflict: "organization_id,employee_id,session_date,session_code" }),
    "upsert work_sessions"
  );

  // ============================================================================
  // 3. FINANCE ACCOUNTS (DEDICATED DUMMY BANK ACCOUNT)
  // ============================================================================
  const dummyBankId = deterministicUuid("finacc:ACC-MDR-DMY");
  const dummyCashId = deterministicUuid("finacc:ACC-CASH-DMY");

  // ============================================================================
  // 4. PRODUCTION VENDORS, FABRICS, PROCUREMENTS & RECEIPTS
  // ============================================================================
  const vendorDefs = [
    {
      vendor_code: "VND-DMY-001",
      name: "PT Tekstil Nusantara Jaya",
      contact_name: "Bapak Hendarto",
      phone: "022-5401122",
      address: "Jl. Cigondewah Kidul No. 88, Bandung",
      pic_name: "Hendarto",
      work_type: "Supplier Kain",
      vendor_category: "fabric",
      sewing_rate: 0,
      maps_url: "https://maps.google.com/?q=-6.9498,107.5644",
      notes: "Supplier utama Linen Crinkle, Rayon Viscose & Cotton Combed",
    },
    {
      vendor_code: "VND-DMY-002",
      name: "CV Potong Presisi Bandung",
      contact_name: "Kang Deden",
      phone: "081322004411",
      address: "Jl. Kopo Bihbul No. 45, Kab. Bandung",
      pic_name: "Deden",
      work_type: "Potong / Cutting",
      vendor_category: "cutter",
      sewing_rate: 3500,
      maps_url: "https://maps.google.com/?q=-6.9682,107.5812",
      notes: "Jasa potong pola komputer & QC gelaran kain",
    },
    {
      vendor_code: "VND-DMY-003",
      name: "Konveksi Berkah Garment",
      contact_name: "Ibu Murni",
      phone: "081578902233",
      address: "Jl. Soreang Banjaran KM 4, Kab. Bandung",
      pic_name: "Murni",
      work_type: "Jahit CMT",
      vendor_category: "production",
      sewing_rate: 18500,
      maps_url: "https://maps.google.com/?q=-7.0241,107.5305",
      notes: "Spesialis jahit atasan tunik, kemeja & dress halus",
    },
    {
      vendor_code: "VND-DMY-004",
      name: "Rumah Jahit Mandiri",
      contact_name: "Pak Agus",
      phone: "081766554433",
      address: "Jl. Moh. Toha No. 214, Bandung",
      pic_name: "Agus",
      work_type: "Jahit CMT",
      vendor_category: "production",
      sewing_rate: 16000,
      maps_url: "https://maps.google.com/?q=-6.9522,107.6118",
      notes: "Spesialis celana kulot, scuba & bawahan",
    },
  ];

  const vendorRows = vendorDefs.map((v) => ({
    id: deterministicUuid(`vendor:${v.vendor_code}`),
    organization_id: orgId,
    ...v,
    is_active: true,
    created_by: actorId,
  }));
  must(await sb.from("production_vendors").upsert(vendorRows, { onConflict: "organization_id,vendor_code" }), "upsert production_vendors");
  const vendorByCode = new Map(vendorRows.map((v) => [v.vendor_code, v]));

  const fabricDefs = [
    { fabric_code: "FAB-DMY-001", name: "Linen Crinkle Airflow", fabric_type: "Linen Crinkle", color: "Sage Green", unit: "roll", min_stock_threshold: 5, bal: { available_qty: 12, reserved_qty: 0, in_vendor_qty: 0, consumed_qty: 8, waste_qty: 0 } },
    { fabric_code: "FAB-DMY-002", name: "Linen Crinkle Airflow", fabric_type: "Linen Crinkle", color: "Oat Cream", unit: "roll", min_stock_threshold: 5, bal: { available_qty: 10, reserved_qty: 0, in_vendor_qty: 0, consumed_qty: 0, waste_qty: 0 } },
    { fabric_code: "FAB-DMY-003", name: "Cotton Combed 24s", fabric_type: "Cotton Combed", color: "Jet Black", unit: "roll", min_stock_threshold: 5, bal: { available_qty: 8, reserved_qty: 0, in_vendor_qty: 0, consumed_qty: 0, waste_qty: 0 } },
    { fabric_code: "FAB-DMY-004", name: "Rayon Viscose Premium", fabric_type: "Rayon Viscose", color: "Dusty Rose", unit: "roll", min_stock_threshold: 4, bal: { available_qty: 4, reserved_qty: 0, in_vendor_qty: 0, consumed_qty: 6, waste_qty: 0 } },
    { fabric_code: "FAB-DMY-005", name: "Scuba Crepe Stretch", fabric_type: "Scuba Crepe", color: "Espresso", unit: "roll", min_stock_threshold: 4, bal: { available_qty: 2, reserved_qty: 0, in_vendor_qty: 6, consumed_qty: 0, waste_qty: 0 } },
    { fabric_code: "FAB-DMY-006", name: "Shakila Twill", fabric_type: "Shakila", color: "Navy Midnight", unit: "roll", min_stock_threshold: 3, bal: { available_qty: 6, reserved_qty: 4, in_vendor_qty: 0, consumed_qty: 0, waste_qty: 0 } },
  ];

  const fabricRows = fabricDefs.map((f) => ({
    id: deterministicUuid(`fabric:${f.fabric_code}`),
    organization_id: orgId,
    fabric_code: f.fabric_code,
    name: f.name,
    fabric_type: f.fabric_type,
    color: f.color,
    unit: f.unit,
    min_stock_threshold: f.min_stock_threshold,
    is_active: true,
    created_by: actorId,
  }));
  must(await sb.from("fabric_items").upsert(fabricRows, { onConflict: "organization_id,fabric_code" }), "upsert fabric_items");
  const fabricByCode = new Map(fabricRows.map((f) => [f.fabric_code, f]));

  const fabricBalanceRows = fabricDefs.map((f) => ({
    fabric_id: fabricByCode.get(f.fabric_code).id,
    organization_id: orgId,
    ...f.bal,
  }));
  must(await sb.from("fabric_balances").upsert(fabricBalanceRows, { onConflict: "fabric_id" }), "upsert fabric_balances");

  // Fabric Procurements + AP + Receipts + Movements
  const procDefs = [
    {
      procurement_no: "FP-DMY-202612-001",
      purchase_date: "2026-12-01",
      supplier_name: "PT Tekstil Nusantara Jaya",
      supplier_contact: "022-5401122",
      invoice_no: "INV-TNJ-8801",
      status: "RECEIVED",
      payment_status: "PAID",
      additional_cost: 250000,
      notes: "Pembelian kain Linen Crinkle batch awal Desember",
      items: [
        { fabric_code: "FAB-DMY-001", ordered_qty: 500, received_qty: 500, unit_price: 34000 },
        { fabric_code: "FAB-DMY-002", ordered_qty: 300, received_qty: 300, unit_price: 34000 },
      ],
    },
    {
      procurement_no: "FP-DMY-202612-002",
      purchase_date: "2026-12-04",
      supplier_name: "PT Tekstil Nusantara Jaya",
      supplier_contact: "022-5401122",
      invoice_no: "INV-TNJ-8842",
      status: "RECEIVED",
      payment_status: "UNPAID",
      additional_cost: 150000,
      notes: "Restock Cotton Combed & Rayon Viscose",
      items: [
        { fabric_code: "FAB-DMY-003", ordered_qty: 250, received_qty: 250, unit_price: 42000 },
        { fabric_code: "FAB-DMY-004", ordered_qty: 300, received_qty: 300, unit_price: 36000 },
      ],
    },
    {
      procurement_no: "FP-DMY-202612-003",
      purchase_date: "2026-12-08",
      supplier_name: "CV Sinar Sandang Textile",
      supplier_contact: "081223344550",
      invoice_no: "INV-SST-2091",
      status: "PARTIAL_RECEIVED",
      payment_status: "PARTIAL",
      additional_cost: 100000,
      notes: "Pengiriman bertahap Scuba Crepe & Shakila Twill",
      items: [
        { fabric_code: "FAB-DMY-005", ordered_qty: 300, received_qty: 200, unit_price: 38000 },
        { fabric_code: "FAB-DMY-006", ordered_qty: 300, received_qty: 260, unit_price: 32000 },
      ],
    },
    {
      procurement_no: "FP-DMY-202612-004",
      purchase_date: "2026-12-14",
      supplier_name: "PT Tekstil Nusantara Jaya",
      supplier_contact: "022-5401122",
      invoice_no: "INV-TNJ-8910",
      status: "ORDERED",
      payment_status: "UNPAID",
      additional_cost: 0,
      notes: "PO kain Linen Crinkle Sage Green tambahan untuk produksi minggu ke-3",
      items: [
        { fabric_code: "FAB-DMY-001", ordered_qty: 250, received_qty: 0, unit_price: 34500 },
      ],
    },
  ];

  const apFromProcRows = [];
  const procRows = [];
  const procItemRows = [];
  const receiptRows = [];
  const fabricMovementRows = [];

  for (const p of procDefs) {
    const procId = deterministicUuid(`proc:${p.procurement_no}`);
    const subtotal = p.items.reduce((s, it) => s + it.ordered_qty * it.unit_price, 0);
    const totalAmount = subtotal + p.additional_cost;
    let payableId = null;

    if (p.payment_status !== "PAID") {
      payableId = deterministicUuid(`ap:${p.procurement_no}`);
      const paidAmt = p.payment_status === "PARTIAL" ? Math.round(totalAmount * 0.5) : 0;
      const d = new Date(p.purchase_date);
      d.setDate(d.getDate() + 14);
      apFromProcRows.push({
        id: payableId,
        organization_id: orgId,
        bill_code: `AP-${p.procurement_no}`,
        supplier_name: p.supplier_name,
        supplier_contact: p.supplier_contact,
        issue_date: p.purchase_date,
        due_date: d.toISOString().slice(0, 10),
        total_amount: totalAmount,
        paid_amount: paidAmt,
        status: p.payment_status === "PARTIAL" ? "partial" : "unpaid",
        source_type: "fabric_procurement",
        source_id: procId,
        idempotency_key: `ap-${p.procurement_no}`,
        notes: `Pembelian kain ${p.procurement_no} (${p.invoice_no})`,
        created_by: actorId,
      });
    }

    procRows.push({
      id: procId,
      organization_id: orgId,
      procurement_no: p.procurement_no,
      idempotency_key: `idemp-${p.procurement_no}`,
      purchase_date: p.purchase_date,
      supplier_name: p.supplier_name,
      supplier_contact: p.supplier_contact,
      invoice_no: p.invoice_no,
      status: p.status,
      subtotal,
      additional_cost: p.additional_cost,
      total_amount: totalAmount,
      payment_status: p.payment_status,
      payable_id: payableId,
      notes: p.notes,
      created_by: actorId,
      approved_by: actorId,
    });

    p.items.forEach((it, idx) => {
      const fab = fabricByCode.get(it.fabric_code);
      const itemId = deterministicUuid(`procitem:${p.procurement_no}:${it.fabric_code}`);
      procItemRows.push({
        id: itemId,
        procurement_id: procId,
        fabric_id: fab.id,
        fabric_type: fab.fabric_type,
        fabric_name: fab.name,
        color: fab.color,
        unit: fab.unit,
        ordered_qty: it.ordered_qty,
        received_qty: it.received_qty,
        unit_price: it.unit_price,
        line_total: it.ordered_qty * it.unit_price,
        auto_receive: p.status === "RECEIVED",
      });

      if (it.received_qty > 0) {
        const recNo = `FR-DMY-${p.procurement_no.slice(-3)}-${idx + 1}`;
        const recId = deterministicUuid(`rec:${recNo}`);
        receiptRows.push({
          id: recId,
          organization_id: orgId,
          receipt_no: recNo,
          idempotency_key: `idemp-${recNo}`,
          procurement_id: procId,
          procurement_item_id: itemId,
          fabric_id: fab.id,
          received_qty: it.received_qty,
          actual_unit_cost: it.unit_price,
          notes: `Penerimaan kain ${fab.name} (${fab.color})`,
          received_by: actorId,
          received_at: `${p.purchase_date}T11:30:00+07:00`,
        });
        fabricMovementRows.push({
          id: deterministicUuid(`fmov:${recNo}`),
          organization_id: orgId,
          movement_code: `${recNo}-MOV`,
          fabric_id: fab.id,
          movement_type: "PROCUREMENT_IN",
          qty_delta: it.received_qty,
          bucket_from: "SUPPLIER",
          bucket_to: "AVAILABLE",
          reference_type: "fabric_receipt",
          reference_id: recId,
          unit_cost: it.unit_price,
          notes: `Masuk gudang kain dari ${p.supplier_name}`,
          created_by: actorId,
          created_at: `${p.purchase_date}T11:30:00+07:00`,
        });
      }
    });
  }

  must(await sb.from("accounts_payable").upsert(apFromProcRows, { onConflict: "bill_code" }), "upsert AP from procurements");
  must(await sb.from("fabric_procurements").upsert(procRows, { onConflict: "procurement_no" }), "upsert fabric_procurements");
  must(await sb.from("fabric_procurement_items").upsert(procItemRows, { onConflict: "id" }), "upsert fabric_procurement_items");
  must(await sb.from("fabric_receipts").upsert(receiptRows, { onConflict: "receipt_no" }), "upsert fabric_receipts");

  // ============================================================================
  // 5. FINISHED PRODUCTS, VARIANTS, HPP, STOCK IN, BATCHES & OUTBOUND
  // ============================================================================
  const productDefs = [
    {
      product_code: "PRD-DMY-001",
      name: "Tunik Linen Airflow Premium",
      category: "Atasan",
      description: "Tunik bahan Linen Crinkle Airflow adem, kancing depan busui friendly",
      hpp: 68000,
      sellPrice: 149000,
      variants: [
        { sku: "DMY-TLA-SG-M", color: "Sage Green", size: "M", min: 10, stock: 46 },
        { sku: "DMY-TLA-SG-L", color: "Sage Green", size: "L", min: 10, stock: 38 },
        { sku: "DMY-TLA-SG-XL", color: "Sage Green", size: "XL", min: 10, stock: 8 }, // low stock
        { sku: "DMY-TLA-OC-M", color: "Oat Cream", size: "M", min: 10, stock: 24 },
        { sku: "DMY-TLA-OC-L", color: "Oat Cream", size: "L", min: 10, stock: 0 }, // out of stock
      ],
    },
    {
      product_code: "PRD-DMY-002",
      name: "Dress Rayon Viscose Midi",
      category: "Dress",
      description: "Midi dress rayon viscose motif polos elegan untuk harian & live sale",
      hpp: 82000,
      sellPrice: 179000,
      variants: [
        { sku: "DMY-DRV-DR-M", color: "Dusty Rose", size: "M", min: 10, stock: 35 },
        { sku: "DMY-DRV-DR-L", color: "Dusty Rose", size: "L", min: 10, stock: 29 },
        { sku: "DMY-DRV-DR-XL", color: "Dusty Rose", size: "XL", min: 8, stock: 6 }, // low stock
      ],
    },
    {
      product_code: "PRD-DMY-003",
      name: "Celana Scuba Highwaist",
      category: "Pants",
      description: "Celana kerja wanita bahan Scuba Crepe stretch tebal anti kusut",
      hpp: 54000,
      sellPrice: 125000,
      variants: [
        { sku: "DMY-CSH-ES-M", color: "Espresso", size: "M", min: 12, stock: 42 },
        { sku: "DMY-CSH-ES-L", color: "Espresso", size: "L", min: 12, stock: 34 },
        { sku: "DMY-CSH-ES-XL", color: "Espresso", size: "XL", min: 10, stock: 18 },
      ],
    },
    {
      product_code: "PRD-DMY-004",
      name: "Kemeja Shakila Oversize",
      category: "Atasan",
      description: "Kemeja oversize casual bahan Shakila Twill jatuh dan halus",
      hpp: 61000,
      sellPrice: 139000,
      variants: [
        { sku: "DMY-KSO-NV-M", color: "Navy Midnight", size: "M", min: 10, stock: 22 },
        { sku: "DMY-KSO-NV-L", color: "Navy Midnight", size: "L", min: 10, stock: 19 },
      ],
    },
  ];

  const productRows = [];
  const variantRows = [];
  const invBalanceRows = [];
  const hppRows = [];
  const variantBySku = new Map();
  const productByCode = new Map();

  for (const pd of productDefs) {
    const prodId = deterministicUuid(`prod:${pd.product_code}`);
    const pRow = {
      id: prodId,
      organization_id: orgId,
      product_code: pd.product_code,
      name: pd.name,
      category: pd.category,
      description: pd.description,
      is_active: true,
      created_by: actorId,
    };
    productRows.push(pRow);
    productByCode.set(pd.product_code, { ...pRow, hpp: pd.hpp, sellPrice: pd.sellPrice });

    hppRows.push({
      id: deterministicUuid(`hpp:${pd.product_code}:v1`),
      organization_id: orgId,
      product_id: prodId,
      variant_id: null,
      version_no: 1,
      cost_type: "standard_hpp",
      unit_cost: pd.hpp,
      cost_components: {},
      effective_date: "2026-12-01",
      change_reason: "Penetapan HPP standar Desember 2026",
      approval_status: "approved",
      is_current: true,
      created_by: actorId,
      approved_by: actorId,
      approved_at: "2026-12-01T08:00:00+07:00",
    });

    for (const v of pd.variants) {
      const varId = deterministicUuid(`var:${v.sku}`);
      const vRow = {
        id: varId,
        product_id: prodId,
        sku: v.sku,
        color: v.color,
        size: v.size,
        min_stock_threshold: v.min,
        is_active: true,
      };
      variantRows.push(vRow);
      variantBySku.set(v.sku, { ...vRow, product_name: pd.name, hpp: pd.hpp, sellPrice: pd.sellPrice });
      invBalanceRows.push({
        variant_id: varId,
        available_qty: v.stock,
        finishing_qty: 0,
      });
    }
  }

  must(await sb.from("products").upsert(productRows, { onConflict: "product_code" }), "upsert products");
  must(await sb.from("product_variants").upsert(variantRows, { onConflict: "sku" }), "upsert product_variants");
  must(await sb.from("inventory_balances").upsert(invBalanceRows, { onConflict: "variant_id" }), "upsert inventory_balances");
  must(await sb.from("hpp_versions").upsert(hppRows, { onConflict: "id" }), "upsert hpp_versions");

  // Stock-in & Outbound Sessions & Inventory Batches & Stock Movements
  const stockInId = deterministicUuid("stockin:IN-DMY-202612-001");
  must(
    await sb.from("stock_in_transactions").upsert(
      [
        {
          id: stockInId,
          organization_id: orgId,
          reference_no: "IN-DMY-202612-001",
          supplier_or_source: "Stok Awal & Finishing Gudang",
          notes: "Stock In awal koleksi Desember 2026",
          created_by: actorId,
          created_at: "2026-12-02T09:00:00+07:00",
        },
      ],
      { onConflict: "reference_no" }
    ),
    "upsert stock_in_transactions"
  );

  const outboundSessId = deterministicUuid("outsess:OUT-DMY-202612-001");
  must(
    await sb.from("outbound_sessions").upsert(
      [
        {
          id: outboundSessId,
          organization_id: orgId,
          session_code: "OUT-DMY-202612-001",
          user_id: actorId,
          destination: "Pengiriman Order Live & Shopee",
          status: "completed",
          total_scanned: 45,
          started_at: "2026-12-09T14:00:00+07:00",
          closed_at: "2026-12-09T16:30:00+07:00",
        },
      ],
      { onConflict: "session_code" }
    ),
    "upsert outbound_sessions"
  );

  const stockInItemRows = [];
  const batchRows = [];
  const stockMovRows = [];
  for (const pd of productDefs) {
    for (const v of pd.variants) {
      const varObj = variantBySku.get(v.sku);
      const initQty = v.stock + 10;
      stockInItemRows.push({
        id: deterministicUuid(`sii:${v.sku}`),
        stock_in_id: stockInId,
        variant_id: varObj.id,
        quantity: initQty,
      });
      batchRows.push({
        id: deterministicUuid(`bch:${v.sku}`),
        organization_id: orgId,
        batch_code: `BCH-DMY-${v.sku}`,
        variant_id: varObj.id,
        source_type: "stock_in",
        source_reference_id: stockInId,
        cost_basis: "standard_hpp",
        initial_qty: initQty,
        remaining_qty: v.stock,
        unit_cost: pd.hpp,
        received_at: "2026-12-02T09:00:00+07:00",
        notes: `Batch awal ${pd.name}`,
        created_by: actorId,
      });
      stockMovRows.push({
        id: deterministicUuid(`movin:${v.sku}`),
        organization_id: orgId,
        movement_code: `MOV-DMY-IN-${v.sku}`,
        variant_id: varObj.id,
        type: "IN",
        movement_category: "STOCK_IN",
        quantity_delta: initQty,
        stock_before: 0,
        stock_after: initQty,
        reference_type: "stock_in",
        reference_id: stockInId,
        user_id: actorId,
        notes: `Stock in awal ${v.sku}`,
        created_at: "2026-12-02T09:05:00+07:00",
      });
      stockMovRows.push({
        id: deterministicUuid(`movout:${v.sku}`),
        organization_id: orgId,
        movement_code: `MOV-DMY-OUT-${v.sku}`,
        variant_id: varObj.id,
        type: "OUT",
        movement_category: "SALES",
        quantity_delta: -10,
        stock_before: initQty,
        stock_after: v.stock,
        reference_type: "outbound_scan",
        reference_id: outboundSessId,
        session_id: outboundSessId,
        user_id: actorId,
        notes: `Outbound pengiriman live ${v.sku}`,
        created_at: "2026-12-09T15:30:00+07:00",
      });
    }
  }
  must(await sb.from("stock_in_items").upsert(stockInItemRows, { onConflict: "id" }), "upsert stock_in_items");
  must(await sb.from("inventory_batches").upsert(batchRows, { onConflict: "batch_code" }), "upsert inventory_batches");
  must(await sb.from("stock_movements").upsert(stockMovRows, { onConflict: "movement_code" }), "upsert stock_movements");

  // ============================================================================
  // 6. PRODUCTION ORDERS, DISPATCHES, CUTTING VERIFICATION, SURAT JALAN, RECEIVING & COSTS
  // ============================================================================
  const cutter = vendorByCode.get("VND-DMY-002");
  const cmt1 = vendorByCode.get("VND-DMY-003");
  const cmt2 = vendorByCode.get("VND-DMY-004");

  const po1Id = deterministicUuid("po:PO-DMY-202612-001");
  const po2Id = deterministicUuid("po:PO-DMY-202612-002");
  const po3Id = deterministicUuid("po:PO-DMY-202612-003");
  const po4Id = deterministicUuid("po:PO-DMY-202612-004");

  const fab1 = fabricByCode.get("FAB-DMY-001");
  const fab4 = fabricByCode.get("FAB-DMY-004");
  const fab5 = fabricByCode.get("FAB-DMY-005");
  const fab6 = fabricByCode.get("FAB-DMY-006");

  must(
    await sb.from("production_orders").upsert(
      [
        {
          id: po1Id,
          organization_id: orgId,
          po_number: "PO-DMY-202612-001",
          idempotency_key: "idemp-PO-DMY-001",
          order_date: "2026-12-02",
          target_date: "2026-12-10",
          vendor_id: cmt1.id,
          cutter_vendor_id: cutter.id,
          fabric_id: fab1.id,
          estimated_fabric_qty: 210,
          allocated_fabric_qty: 212,
          dispatched_fabric_qty: 212,
          consumed_fabric_qty: 200,
          waste_fabric_qty: 12,
          returned_fabric_qty: 12,
          cutting_sent_fabric_qty: 212,
          cutting_in_progress_qty: 0,
          cut_completed_qty: 120,
          cutting_damaged_fabric_qty: 4,
          cutting_missing_fabric_qty: 0,
          cutting_leftover_fabric_qty: 12,
          cutting_completed_at: "2026-12-04T15:00:00+07:00",
          cutting_completed_by: actorId,
          cmt_dispatched_qty: 120,
          target_qty: 120,
          in_production_qty: 0,
          completed_sewing_qty: 118,
          returned_to_warehouse_qty: 118,
          good_received_qty: 114,
          defect_qty: 4,
          shortage_qty: 2,
          status: "RECEIVED_BY_WAREHOUSE",
          notes: "Produksi Tunik Linen Sage Green batch Desember (selesai & diterima gudang)",
          created_by: actorId,
          approved_by: actorId,
        },
        {
          id: po2Id,
          organization_id: orgId,
          po_number: "PO-DMY-202612-002",
          idempotency_key: "idemp-PO-DMY-002",
          order_date: "2026-12-06",
          target_date: "2026-12-16",
          vendor_id: cmt1.id,
          cutter_vendor_id: cutter.id,
          fabric_id: fab4.id,
          estimated_fabric_qty: 240,
          allocated_fabric_qty: 240,
          dispatched_fabric_qty: 240,
          consumed_fabric_qty: 232,
          waste_fabric_qty: 8,
          returned_fabric_qty: 0,
          cutting_sent_fabric_qty: 240,
          cutting_in_progress_qty: 0,
          cut_completed_qty: 150,
          cutting_damaged_fabric_qty: 8,
          cutting_missing_fabric_qty: 0,
          cutting_leftover_fabric_qty: 0,
          cutting_completed_at: "2026-12-09T14:00:00+07:00",
          cutting_completed_by: actorId,
          cmt_dispatched_qty: 150,
          target_qty: 150,
          in_production_qty: 150,
          completed_sewing_qty: 0,
          returned_to_warehouse_qty: 0,
          good_received_qty: 0,
          defect_qty: 0,
          shortage_qty: 0,
          status: "IN_PRODUCTION",
          notes: "Produksi Dress Rayon Dusty Rose sedang dijahit di Konveksi Berkah Garment",
          created_by: actorId,
          approved_by: actorId,
        },
        {
          id: po3Id,
          organization_id: orgId,
          po_number: "PO-DMY-202612-003",
          idempotency_key: "idemp-PO-DMY-003",
          order_date: "2026-12-11",
          target_date: "2026-12-20",
          vendor_id: cmt2.id,
          cutter_vendor_id: cutter.id,
          fabric_id: fab5.id,
          estimated_fabric_qty: 180,
          allocated_fabric_qty: 180,
          dispatched_fabric_qty: 180,
          consumed_fabric_qty: 0,
          waste_fabric_qty: 0,
          returned_fabric_qty: 0,
          cutting_sent_fabric_qty: 180,
          cutting_in_progress_qty: 180,
          cut_completed_qty: 0,
          cutting_damaged_fabric_qty: 0,
          cutting_missing_fabric_qty: 0,
          cutting_leftover_fabric_qty: 0,
          cutting_completed_at: null,
          cutting_completed_by: null,
          cmt_dispatched_qty: 0,
          target_qty: 100,
          in_production_qty: 0,
          completed_sewing_qty: 0,
          returned_to_warehouse_qty: 0,
          good_received_qty: 0,
          defect_qty: 0,
          shortage_qty: 0,
          status: "IN_CUTTING",
          notes: "Celana Scuba Espresso sedang dalam proses cutting di CV Potong Presisi",
          created_by: actorId,
          approved_by: actorId,
        },
        {
          id: po4Id,
          organization_id: orgId,
          po_number: "PO-DMY-202612-004",
          idempotency_key: "idemp-PO-DMY-004",
          order_date: "2026-12-14",
          target_date: "2026-12-24",
          vendor_id: cmt1.id,
          cutter_vendor_id: cutter.id,
          fabric_id: fab6.id,
          estimated_fabric_qty: 120,
          allocated_fabric_qty: 120,
          dispatched_fabric_qty: 0,
          consumed_fabric_qty: 0,
          waste_fabric_qty: 0,
          returned_fabric_qty: 0,
          cutting_sent_fabric_qty: 0,
          cutting_in_progress_qty: 0,
          cut_completed_qty: 0,
          cutting_damaged_fabric_qty: 0,
          cutting_missing_fabric_qty: 0,
          cutting_leftover_fabric_qty: 0,
          cutting_completed_at: null,
          cutting_completed_by: null,
          cmt_dispatched_qty: 0,
          target_qty: 80,
          in_production_qty: 0,
          completed_sewing_qty: 0,
          returned_to_warehouse_qty: 0,
          good_received_qty: 0,
          defect_qty: 0,
          shortage_qty: 0,
          status: "APPROVED",
          notes: "Siap kirim kain Shakila Navy ke vendor cutting",
          created_by: actorId,
          approved_by: actorId,
        },
      ],
      { onConflict: "po_number" }
    ),
    "upsert production_orders"
  );

  // PO Items
  const vTlaM = variantBySku.get("DMY-TLA-SG-M");
  const vTlaL = variantBySku.get("DMY-TLA-SG-L");
  const vDrvM = variantBySku.get("DMY-DRV-DR-M");
  const vDrvL = variantBySku.get("DMY-DRV-DR-L");
  const vCshM = variantBySku.get("DMY-CSH-ES-M");
  const vCshL = variantBySku.get("DMY-CSH-ES-L");
  const vKsoM = variantBySku.get("DMY-KSO-NV-M");
  const vKsoL = variantBySku.get("DMY-KSO-NV-L");

  const poItemRows = [
    { id: deterministicUuid("poi:PO1:M"), production_order_id: po1Id, variant_id: vTlaM.id, sku: vTlaM.sku, product_name: vTlaM.product_name, color: vTlaM.color, size: vTlaM.size, target_qty: 60, cut_completed_qty: 60, cmt_dispatched_qty: 60, completed_sewing_qty: 59, good_received_qty: 57, defect_qty: 2, shortage_qty: 1, estimated_fabric_qty: 105 },
    { id: deterministicUuid("poi:PO1:L"), production_order_id: po1Id, variant_id: vTlaL.id, sku: vTlaL.sku, product_name: vTlaL.product_name, color: vTlaL.color, size: vTlaL.size, target_qty: 60, cut_completed_qty: 60, cmt_dispatched_qty: 60, completed_sewing_qty: 59, good_received_qty: 57, defect_qty: 2, shortage_qty: 1, estimated_fabric_qty: 105 },
    { id: deterministicUuid("poi:PO2:M"), production_order_id: po2Id, variant_id: vDrvM.id, sku: vDrvM.sku, product_name: vDrvM.product_name, color: vDrvM.color, size: vDrvM.size, target_qty: 75, cut_completed_qty: 75, cmt_dispatched_qty: 75, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 120 },
    { id: deterministicUuid("poi:PO2:L"), production_order_id: po2Id, variant_id: vDrvL.id, sku: vDrvL.sku, product_name: vDrvL.product_name, color: vDrvL.color, size: vDrvL.size, target_qty: 75, cut_completed_qty: 75, cmt_dispatched_qty: 75, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 120 },
    { id: deterministicUuid("poi:PO3:M"), production_order_id: po3Id, variant_id: vCshM.id, sku: vCshM.sku, product_name: vCshM.product_name, color: vCshM.color, size: vCshM.size, target_qty: 50, cut_completed_qty: 0, cmt_dispatched_qty: 0, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 90 },
    { id: deterministicUuid("poi:PO3:L"), production_order_id: po3Id, variant_id: vCshL.id, sku: vCshL.sku, product_name: vCshL.product_name, color: vCshL.color, size: vCshL.size, target_qty: 50, cut_completed_qty: 0, cmt_dispatched_qty: 0, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 90 },
    { id: deterministicUuid("poi:PO4:M"), production_order_id: po4Id, variant_id: vKsoM.id, sku: vKsoM.sku, product_name: vKsoM.product_name, color: vKsoM.color, size: vKsoM.size, target_qty: 40, cut_completed_qty: 0, cmt_dispatched_qty: 0, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 60 },
    { id: deterministicUuid("poi:PO4:L"), production_order_id: po4Id, variant_id: vKsoL.id, sku: vKsoL.sku, product_name: vKsoL.product_name, color: vKsoL.color, size: vKsoL.size, target_qty: 40, cut_completed_qty: 0, cmt_dispatched_qty: 0, completed_sewing_qty: 0, good_received_qty: 0, defect_qty: 0, shortage_qty: 0, estimated_fabric_qty: 60 },
  ];
  must(await sb.from("production_order_items").upsert(poItemRows, { onConflict: "id" }), "upsert production_order_items");

  // Delivery Orders (Surat Jalan) + Dispatches + Cutting Verifications + Receiving
  const sjPo1CutId = deterministicUuid("sj:SJ-DMY-202612-001");
  const sjPo1CmtId = deterministicUuid("sj:SJ-DMY-202612-002");
  const sjPo1RetId = deterministicUuid("sj:SJ-DMY-202612-003");
  const sjPo2CutId = deterministicUuid("sj:SJ-DMY-202612-004");
  const sjPo2CmtId = deterministicUuid("sj:SJ-DMY-202612-005");
  const sjPo3CutId = deterministicUuid("sj:SJ-DMY-202612-006");

  const dispPo1CutId = deterministicUuid("disp:DSP-DMY-001");
  const dispPo1CmtId = deterministicUuid("disp:DSP-DMY-002");
  const dispPo2CutId = deterministicUuid("disp:DSP-DMY-003");
  const dispPo2CmtId = deterministicUuid("disp:DSP-DMY-004");
  const dispPo3CutId = deterministicUuid("disp:DSP-DMY-005");

  const recPo1Id = deterministicUuid("prodrec:PRV-DMY-202612-001");

  must(
    await sb.from("delivery_orders").upsert(
      [
        {
          id: sjPo1CutId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-001",
          sj_type: "FABRIC_TO_CUTTER",
          issue_date: "2026-12-02",
          reference_type: "production_dispatch",
          reference_id: dispPo1CutId,
          production_order_id: po1Id,
          stage: "CUTTING",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-02T14:00:00+07:00",
          sender_company: org.name,
          origin_warehouse: "Gudang Bahan Baku Utama",
          recipient_name: cutter.name,
          recipient_pic: cutter.pic_name,
          recipient_address: cutter.address,
          recipient_phone: cutter.phone,
          sender_pic: "Hendra Wijaya",
          driver_name: "Ujang",
          vehicle_no: "D 8412 XY",
          prepared_by: "Hendra Wijaya",
          handed_over_by: "Ujang",
          received_by: "Deden",
          notes: "Kirim kain Linen Sage Green untuk cutting PO-DMY-202612-001",
          created_by: actorId,
        },
        {
          id: sjPo1CmtId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-002",
          sj_type: "CUT_GOODS_TO_CMT",
          issue_date: "2026-12-05",
          reference_type: "production_dispatch",
          reference_id: dispPo1CmtId,
          production_order_id: po1Id,
          stage: "CMT",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-05T10:30:00+07:00",
          sender_company: org.name,
          origin_warehouse: cutter.name,
          recipient_name: cmt1.name,
          recipient_pic: cmt1.pic_name,
          recipient_address: cmt1.address,
          recipient_phone: cmt1.phone,
          sender_pic: "Sari Lestari",
          driver_name: "Asep",
          vehicle_no: "D 9021 AB",
          prepared_by: "Sari Lestari",
          handed_over_by: "Asep",
          received_by: "Ibu Murni",
          notes: "Kirim 120 pcs potongan Tunik Linen ke CMT Berkah Garment",
          created_by: actorId,
        },
        {
          id: sjPo1RetId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-003",
          sj_type: "FINISHED_FROM_VENDOR",
          issue_date: "2026-12-10",
          reference_type: "production_receiving",
          reference_id: recPo1Id,
          production_order_id: po1Id,
          stage: "WAREHOUSE_RECEIVING",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-10T16:00:00+07:00",
          sender_company: cmt1.name,
          origin_warehouse: cmt1.address,
          recipient_name: org.name,
          recipient_pic: "Fitri Handayani",
          recipient_address: "Gudang Jadi Central Business OS",
          sender_pic: "Ibu Murni",
          driver_name: "Asep",
          vehicle_no: "D 9021 AB",
          prepared_by: "Ibu Murni",
          handed_over_by: "Asep",
          received_by: "Dimas Saputra",
          notes: "Retur barang jadi PO-DMY-202612-001 (114 good, 4 defect, 2 kurang)",
          created_by: actorId,
        },
        {
          id: sjPo2CutId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-004",
          sj_type: "FABRIC_TO_CUTTER",
          issue_date: "2026-12-06",
          reference_type: "production_dispatch",
          reference_id: dispPo2CutId,
          production_order_id: po2Id,
          stage: "CUTTING",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-06T13:00:00+07:00",
          sender_company: org.name,
          origin_warehouse: "Gudang Bahan Baku Utama",
          recipient_name: cutter.name,
          recipient_pic: cutter.pic_name,
          recipient_address: cutter.address,
          recipient_phone: cutter.phone,
          sender_pic: "Hendra Wijaya",
          driver_name: "Ujang",
          vehicle_no: "D 8412 XY",
          notes: "Kirim 240 yard Rayon Viscose Dusty Rose ke cutting",
          created_by: actorId,
        },
        {
          id: sjPo2CmtId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-005",
          sj_type: "CUT_GOODS_TO_CMT",
          issue_date: "2026-12-09",
          reference_type: "production_dispatch",
          reference_id: dispPo2CmtId,
          production_order_id: po2Id,
          stage: "CMT",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-09T16:00:00+07:00",
          sender_company: org.name,
          origin_warehouse: cutter.name,
          recipient_name: cmt1.name,
          recipient_pic: cmt1.pic_name,
          recipient_address: cmt1.address,
          recipient_phone: cmt1.phone,
          sender_pic: "Sari Lestari",
          driver_name: "Asep",
          vehicle_no: "D 9021 AB",
          notes: "Kirim 150 pcs potongan Dress Rayon ke CMT",
          created_by: actorId,
        },
        {
          id: sjPo3CutId,
          organization_id: orgId,
          sj_number: "SJ-DMY-202612-006",
          sj_type: "FABRIC_TO_CUTTER",
          issue_date: "2026-12-11",
          reference_type: "production_dispatch",
          reference_id: dispPo3CutId,
          production_order_id: po3Id,
          stage: "CUTTING",
          status: "ISSUED",
          verification_status: "VERIFIED",
          verified_by: actorId,
          verified_at: "2026-12-11T15:00:00+07:00",
          sender_company: org.name,
          origin_warehouse: "Gudang Bahan Baku Utama",
          recipient_name: cutter.name,
          recipient_pic: cutter.pic_name,
          recipient_address: cutter.address,
          recipient_phone: cutter.phone,
          sender_pic: "Hendra Wijaya",
          driver_name: "Ujang",
          vehicle_no: "D 8412 XY",
          notes: "Kirim 180 yard Scuba Espresso ke cutting",
          created_by: actorId,
        },
      ],
      { onConflict: "sj_number" }
    ),
    "upsert delivery_orders"
  );

  must(
    await sb.from("delivery_order_items").upsert(
      [
        { id: deterministicUuid("sji:1"), delivery_order_id: sjPo1CutId, item_name: "Linen Crinkle Airflow", item_code: fab1.fabric_code, variant_info: "Sage Green", quantity: 212, unit: "yard" },
        { id: deterministicUuid("sji:2a"), delivery_order_id: sjPo1CmtId, item_name: "Tunik Linen Airflow Premium (Potongan)", sku: vTlaM.sku, variant_info: "Sage Green · M", quantity: 60, unit: "pcs" },
        { id: deterministicUuid("sji:2b"), delivery_order_id: sjPo1CmtId, item_name: "Tunik Linen Airflow Premium (Potongan)", sku: vTlaL.sku, variant_info: "Sage Green · L", quantity: 60, unit: "pcs" },
        { id: deterministicUuid("sji:3a"), delivery_order_id: sjPo1RetId, item_name: "Tunik Linen Airflow Premium", sku: vTlaM.sku, variant_info: "Sage Green · M", quantity: 57, unit: "pcs" },
        { id: deterministicUuid("sji:3b"), delivery_order_id: sjPo1RetId, item_name: "Tunik Linen Airflow Premium", sku: vTlaL.sku, variant_info: "Sage Green · L", quantity: 57, unit: "pcs" },
        { id: deterministicUuid("sji:4"), delivery_order_id: sjPo2CutId, item_name: "Rayon Viscose Premium", item_code: fab4.fabric_code, variant_info: "Dusty Rose", quantity: 240, unit: "yard" },
        { id: deterministicUuid("sji:5a"), delivery_order_id: sjPo2CmtId, item_name: "Dress Rayon Viscose Midi (Potongan)", sku: vDrvM.sku, variant_info: "Dusty Rose · M", quantity: 75, unit: "pcs" },
        { id: deterministicUuid("sji:5b"), delivery_order_id: sjPo2CmtId, item_name: "Dress Rayon Viscose Midi (Potongan)", sku: vDrvL.sku, variant_info: "Dusty Rose · L", quantity: 75, unit: "pcs" },
        { id: deterministicUuid("sji:6"), delivery_order_id: sjPo3CutId, item_name: "Scuba Crepe Stretch", item_code: fab5.fabric_code, variant_info: "Espresso", quantity: 180, unit: "yard" },
      ],
      { onConflict: "id" }
    ),
    "upsert delivery_order_items"
  );

  must(
    await sb.from("production_dispatches").upsert(
      [
        { id: dispPo1CutId, organization_id: orgId, dispatch_no: "DSP-DMY-202612-001", idempotency_key: "idemp-DSP-DMY-001", dispatch_date: "2026-12-02", production_order_id: po1Id, vendor_id: cutter.id, fabric_id: fab1.id, qty_sent: 212, unit: "yard", stage: "CUTTING", pcs_qty: 0, target_qty: 120, sender_pic: "Hendra Wijaya", receiver_pic: "Deden", delivery_order_id: sjPo1CutId, verification_status: "VERIFIED", verified_by: actorId, verified_at: "2026-12-02T14:00:00+07:00", created_by: actorId },
        { id: dispPo1CmtId, organization_id: orgId, dispatch_no: "DSP-DMY-202612-002", idempotency_key: "idemp-DSP-DMY-002", dispatch_date: "2026-12-05", production_order_id: po1Id, vendor_id: cmt1.id, fabric_id: fab1.id, qty_sent: 200, unit: "pcs", stage: "CMT", pcs_qty: 120, target_qty: 120, sender_pic: "Sari Lestari", receiver_pic: "Ibu Murni", delivery_order_id: sjPo1CmtId, verification_status: "VERIFIED", verified_by: actorId, verified_at: "2026-12-05T10:30:00+07:00", created_by: actorId },
        { id: dispPo2CutId, organization_id: orgId, dispatch_no: "DSP-DMY-202612-003", idempotency_key: "idemp-DSP-DMY-003", dispatch_date: "2026-12-06", production_order_id: po2Id, vendor_id: cutter.id, fabric_id: fab4.id, qty_sent: 240, unit: "yard", stage: "CUTTING", pcs_qty: 0, target_qty: 150, sender_pic: "Hendra Wijaya", receiver_pic: "Deden", delivery_order_id: sjPo2CutId, verification_status: "VERIFIED", verified_by: actorId, verified_at: "2026-12-06T13:00:00+07:00", created_by: actorId },
        { id: dispPo2CmtId, organization_id: orgId, dispatch_no: "DSP-DMY-202612-004", idempotency_key: "idemp-DSP-DMY-004", dispatch_date: "2026-12-09", production_order_id: po2Id, vendor_id: cmt1.id, fabric_id: fab4.id, qty_sent: 232, unit: "pcs", stage: "CMT", pcs_qty: 150, target_qty: 150, sender_pic: "Sari Lestari", receiver_pic: "Ibu Murni", delivery_order_id: sjPo2CmtId, verification_status: "VERIFIED", verified_by: actorId, verified_at: "2026-12-09T16:00:00+07:00", created_by: actorId },
        { id: dispPo3CutId, organization_id: orgId, dispatch_no: "DSP-DMY-202612-005", idempotency_key: "idemp-DSP-DMY-005", dispatch_date: "2026-12-11", production_order_id: po3Id, vendor_id: cutter.id, fabric_id: fab5.id, qty_sent: 180, unit: "yard", stage: "CUTTING", pcs_qty: 0, target_qty: 100, sender_pic: "Hendra Wijaya", receiver_pic: "Deden", delivery_order_id: sjPo3CutId, verification_status: "VERIFIED", verified_by: actorId, verified_at: "2026-12-11T15:00:00+07:00", created_by: actorId },
      ],
      { onConflict: "dispatch_no" }
    ),
    "upsert production_dispatches"
  );

  // Fabric movements for dispatches & consumptions
  fabricMovementRows.push(
    { id: deterministicUuid("fmov:DSP1"), organization_id: orgId, movement_code: "FMOV-DMY-DSP1", fabric_id: fab1.id, movement_type: "DISPATCH_TO_VENDOR", qty_delta: 212, bucket_from: "AVAILABLE", bucket_to: "IN_VENDOR", reference_type: "production_dispatch", reference_id: dispPo1CutId, production_order_id: po1Id, unit_cost: 34000, notes: "Kirim kain cutting PO-DMY-202612-001", created_by: actorId, created_at: "2026-12-02T14:00:00+07:00" },
    { id: deterministicUuid("fmov:CON1"), organization_id: orgId, movement_code: "FMOV-DMY-CON1", fabric_id: fab1.id, movement_type: "CONSUME", qty_delta: 200, bucket_from: "IN_VENDOR", bucket_to: "CONSUMED", reference_type: "production_order", reference_id: po1Id, production_order_id: po1Id, unit_cost: 34000, notes: "Kain terpakai cutting PO-DMY-202612-001", created_by: actorId, created_at: "2026-12-04T15:00:00+07:00" },
    { id: deterministicUuid("fmov:RET1"), organization_id: orgId, movement_code: "FMOV-DMY-RET1", fabric_id: fab1.id, movement_type: "RETURN_FROM_VENDOR", qty_delta: 12, bucket_from: "IN_VENDOR", bucket_to: "AVAILABLE", reference_type: "production_receiving", reference_id: recPo1Id, production_order_id: po1Id, unit_cost: 34000, notes: "Sisa kain kembali dari vendor", created_by: actorId, created_at: "2026-12-10T16:00:00+07:00" },
    { id: deterministicUuid("fmov:DSP2"), organization_id: orgId, movement_code: "FMOV-DMY-DSP2", fabric_id: fab4.id, movement_type: "DISPATCH_TO_VENDOR", qty_delta: 240, bucket_from: "AVAILABLE", bucket_to: "IN_VENDOR", reference_type: "production_dispatch", reference_id: dispPo2CutId, production_order_id: po2Id, unit_cost: 36000, notes: "Kirim kain cutting PO-DMY-202612-002", created_by: actorId, created_at: "2026-12-06T13:00:00+07:00" },
    { id: deterministicUuid("fmov:CON2"), organization_id: orgId, movement_code: "FMOV-DMY-CON2", fabric_id: fab4.id, movement_type: "CONSUME", qty_delta: 232, bucket_from: "IN_VENDOR", bucket_to: "CONSUMED", reference_type: "production_order", reference_id: po2Id, production_order_id: po2Id, unit_cost: 36000, notes: "Kain terpakai cutting PO-DMY-202612-002", created_by: actorId, created_at: "2026-12-09T14:00:00+07:00" },
    { id: deterministicUuid("fmov:DSP3"), organization_id: orgId, movement_code: "FMOV-DMY-DSP3", fabric_id: fab5.id, movement_type: "DISPATCH_TO_VENDOR", qty_delta: 180, bucket_from: "AVAILABLE", bucket_to: "IN_VENDOR", reference_type: "production_dispatch", reference_id: dispPo3CutId, production_order_id: po3Id, unit_cost: 38000, notes: "Kirim kain cutting PO-DMY-202612-003", created_by: actorId, created_at: "2026-12-11T15:00:00+07:00" }
  );
  must(await sb.from("fabric_movements").upsert(fabricMovementRows, { onConflict: "movement_code" }), "upsert fabric_movements");

  // Cutting Verifications
  must(
    await sb.from("production_cutting_verifications").upsert(
      [
        {
          id: deterministicUuid("cutver:PO1"),
          organization_id: orgId,
          production_order_id: po1Id,
          dispatch_id: dispPo1CutId,
          fabric_sent_qty: 212,
          cut_pcs_qty: 120,
          fabric_used_qty: 196,
          damaged_fabric_qty: 4,
          missing_fabric_qty: 0,
          leftover_fabric_qty: 12,
          discrepancy_reason: "4 yard bagian pinggir kain cacat tenun",
          discrepancy_confirmed: true,
          is_finalized: true,
          sku_breakdown: [
            { sku: vTlaM.sku, cut_completed_qty: 60 },
            { sku: vTlaL.sku, cut_completed_qty: 60 },
          ],
          notes: "Cutting selesai presisi 120 pcs",
          verified_by: actorId,
          verified_at: "2026-12-04T15:00:00+07:00",
        },
        {
          id: deterministicUuid("cutver:PO2"),
          organization_id: orgId,
          production_order_id: po2Id,
          dispatch_id: dispPo2CutId,
          fabric_sent_qty: 240,
          cut_pcs_qty: 150,
          fabric_used_qty: 232,
          damaged_fabric_qty: 8,
          missing_fabric_qty: 0,
          leftover_fabric_qty: 0,
          discrepancy_reason: "Susut bahan rayon 8 yard saat potong massal",
          discrepancy_confirmed: true,
          is_finalized: true,
          sku_breakdown: [
            { sku: vDrvM.sku, cut_completed_qty: 75 },
            { sku: vDrvL.sku, cut_completed_qty: 75 },
          ],
          notes: "Cutting selesai 150 pcs siap kirim CMT",
          verified_by: actorId,
          verified_at: "2026-12-09T14:00:00+07:00",
        },
      ],
      { onConflict: "id" }
    ),
    "upsert production_cutting_verifications"
  );

  // PO Timeline Events
  must(
    await sb.from("production_order_events").upsert(
      [
        { id: deterministicUuid("poev:1"), organization_id: orgId, production_order_id: po1Id, event_type: "CREATED", event_label: "PO Produksi PO-DMY-202612-001 dibuat", quantity: 120, actor_id: actorId, created_at: "2026-12-02T09:00:00+07:00" },
        { id: deterministicUuid("poev:2"), organization_id: orgId, production_order_id: po1Id, event_type: "DISPATCH_CUTTING", event_label: "Kain 212 yard dikirim ke CV Potong Presisi", quantity: 212, actor_id: actorId, created_at: "2026-12-02T14:00:00+07:00" },
        { id: deterministicUuid("poev:3"), organization_id: orgId, production_order_id: po1Id, event_type: "CUTTING_VERIFIED", event_label: "Hasil cutting 120 pcs diverifikasi", quantity: 120, actor_id: actorId, created_at: "2026-12-04T15:00:00+07:00" },
        { id: deterministicUuid("poev:4"), organization_id: orgId, production_order_id: po1Id, event_type: "DISPATCH_CMT", event_label: "120 pcs dikirim ke Konveksi Berkah Garment", quantity: 120, actor_id: actorId, created_at: "2026-12-05T10:30:00+07:00" },
        { id: deterministicUuid("poev:5"), organization_id: orgId, production_order_id: po1Id, event_type: "WAREHOUSE_RECEIVING", event_label: "Diterima di Gudang: 114 baik, 4 cacat, 2 kurang", quantity: 114, actor_id: actorId, created_at: "2026-12-10T16:00:00+07:00" },
        { id: deterministicUuid("poev:6"), organization_id: orgId, production_order_id: po2Id, event_type: "DISPATCH_CMT", event_label: "150 pcs Dress Rayon sedang dijahit di CMT", quantity: 150, actor_id: actorId, created_at: "2026-12-09T16:00:00+07:00" },
        { id: deterministicUuid("poev:7"), organization_id: orgId, production_order_id: po3Id, event_type: "DISPATCH_CUTTING", event_label: "180 yard Scuba Crepe sedang dipotong", quantity: 180, actor_id: actorId, created_at: "2026-12-11T15:00:00+07:00" },
      ],
      { onConflict: "id" }
    ),
    "upsert production_order_events"
  );

  // Production Receiving + Receiving Items
  must(
    await sb.from("production_receivings").upsert(
      [
        {
          id: recPo1Id,
          organization_id: orgId,
          receiving_no: "PRV-DMY-202612-001",
          idempotency_key: "idemp-PRV-DMY-001",
          production_order_id: po1Id,
          vendor_id: cmt1.id,
          receiving_date: "2026-12-10",
          pic_receiver: "Fitri Handayani",
          inspection_notes: "QC Gudang: 114 pcs layak jual, 4 jahitan miring (defect), 2 hilang di vendor",
          leftover_fabric_returned_qty: 12,
          status: "POSTED",
          created_by: actorId,
        },
      ],
      { onConflict: "receiving_no" }
    ),
    "upsert production_receivings"
  );

  must(
    await sb.from("production_receiving_items").upsert(
      [
        {
          id: deterministicUuid("pri:PO1:M"),
          receiving_id: recPo1Id,
          production_order_item_id: deterministicUuid("poi:PO1:M"),
          variant_id: vTlaM.id,
          sku: vTlaM.sku,
          sent_by_vendor_qty: 59,
          received_qty: 59,
          good_qty: 57,
          defect_qty: 2,
          shortage_qty: 1,
          unit_cost_applied: 68000,
          warehouse_batch_id: deterministicUuid(`bch:${vTlaM.sku}`),
        },
        {
          id: deterministicUuid("pri:PO1:L"),
          receiving_id: recPo1Id,
          production_order_item_id: deterministicUuid("poi:PO1:L"),
          variant_id: vTlaL.id,
          sku: vTlaL.sku,
          sent_by_vendor_qty: 59,
          received_qty: 59,
          good_qty: 57,
          defect_qty: 2,
          shortage_qty: 1,
          unit_cost_applied: 68000,
          warehouse_batch_id: deterministicUuid(`bch:${vTlaL.sku}`),
        },
      ],
      { onConflict: "id" }
    ),
    "upsert production_receiving_items"
  );

  // Production Costs + Linked AP
  const apCutPo1Id = deterministicUuid("ap:BILL-CUT-PO1");
  const apSewPo1Id = deterministicUuid("ap:BILL-SEW-PO1");
  const apCutPo2Id = deterministicUuid("ap:BILL-CUT-PO2");
  const apOpsPkgId = deterministicUuid("ap:BILL-OPS-PKG");

  must(
    await sb.from("accounts_payable").upsert(
      [
        { id: apCutPo1Id, organization_id: orgId, bill_code: "AP-CUT-DMY-001", supplier_name: cutter.name, supplier_contact: cutter.phone, issue_date: "2026-12-04", due_date: "2026-12-18", total_amount: 420000, paid_amount: 420000, status: "paid", source_type: "production_cost", source_id: po1Id, idempotency_key: "ap-cut-dmy-001", notes: "Jasa Cutting PO-DMY-202612-001 (120 pcs @ Rp3.500)", created_by: actorId },
        { id: apSewPo1Id, organization_id: orgId, bill_code: "AP-SEW-DMY-001", supplier_name: cmt1.name, supplier_contact: cmt1.phone, issue_date: "2026-12-10", due_date: "2026-12-24", total_amount: 2109000, paid_amount: 1000000, status: "partial", source_type: "production_cost", source_id: po1Id, idempotency_key: "ap-sew-dmy-001", notes: "Ongkos Jahit CMT PO-DMY-202612-001 (114 good pcs @ Rp18.500)", created_by: actorId },
        { id: apCutPo2Id, organization_id: orgId, bill_code: "AP-CUT-DMY-002", supplier_name: cutter.name, supplier_contact: cutter.phone, issue_date: "2026-12-09", due_date: "2026-12-23", total_amount: 525000, paid_amount: 0, status: "unpaid", source_type: "production_cost", source_id: po2Id, idempotency_key: "ap-cut-dmy-002", notes: "Jasa Cutting PO-DMY-202612-002 (150 pcs @ Rp3.500)", created_by: actorId },
        { id: apOpsPkgId, organization_id: orgId, bill_code: "BILL-DMY-PKG-001", supplier_name: "CV Kemasan Indah Mandiri", supplier_contact: "081233449900", issue_date: "2026-12-05", due_date: "2026-12-12", total_amount: 1850000, paid_amount: 0, status: "overdue", source_type: "operational", idempotency_key: "ap-pkg-dmy-001", notes: "Pembelian Polymailer, Hangtag & Woven Label", created_by: actorId },
      ],
      { onConflict: "bill_code" }
    ),
    "upsert production & ops AP"
  );

  must(
    await sb.from("production_costs").upsert(
      [
        { id: deterministicUuid("pc:PO1:FAB"), organization_id: orgId, production_order_id: po1Id, cost_category: "FABRIC", description: "Pemakaian Kain Linen Sage Green (200 yard)", quantity: 200, unit_rate: 34000, estimated_amount: 7140000, actual_amount: 6800000, vendor_id: vendorByCode.get("VND-DMY-001").id, is_capitalized: true, posted_status: "POSTED", billing_status: "PAID", idempotency_key: "pc-dmy-po1-fab", created_by: actorId },
        { id: deterministicUuid("pc:PO1:CUT"), organization_id: orgId, production_order_id: po1Id, cost_category: "CUTTING", description: "Biaya Potong / Cutting 120 pcs", quantity: 120, unit_rate: 3500, estimated_amount: 420000, actual_amount: 420000, vendor_id: cutter.id, payable_id: apCutPo1Id, is_capitalized: true, posted_status: "POSTED", billing_status: "PAID", idempotency_key: "pc-dmy-po1-cut", created_by: actorId },
        { id: deterministicUuid("pc:PO1:SEW"), organization_id: orgId, production_order_id: po1Id, cost_category: "SEWING", description: "Biaya Jahit CMT Tunik Linen (114 pcs layak)", quantity: 114, unit_rate: 18500, estimated_amount: 2220000, actual_amount: 2109000, vendor_id: cmt1.id, payable_id: apSewPo1Id, is_capitalized: true, posted_status: "POSTED", billing_status: "PARTIALLY_PAID", idempotency_key: "pc-dmy-po1-sew", created_by: actorId },
        { id: deterministicUuid("pc:PO2:CUT"), organization_id: orgId, production_order_id: po2Id, cost_category: "CUTTING", description: "Biaya Potong / Cutting 150 pcs Dress Rayon", quantity: 150, unit_rate: 3500, estimated_amount: 525000, actual_amount: 525000, vendor_id: cutter.id, payable_id: apCutPo2Id, is_capitalized: true, posted_status: "POSTED", billing_status: "UNPAID", idempotency_key: "pc-dmy-po2-cut", created_by: actorId },
        { id: deterministicUuid("pc:PO2:SEW"), organization_id: orgId, production_order_id: po2Id, cost_category: "SEWING", description: "Estimasi Ongkos Jahit CMT Dress Rayon (menunggu selesai)", quantity: 150, unit_rate: 18500, estimated_amount: 2775000, actual_amount: 0, vendor_id: cmt1.id, is_capitalized: true, posted_status: "DRAFT", billing_status: "PENDING_COST", idempotency_key: "pc-dmy-po2-sew", created_by: actorId },
      ],
      { onConflict: "idempotency_key" }
    ),
    "upsert production_costs"
  );

  // ============================================================================
  // 7. CUSTOMERS, SALES ORDERS (PENJUALAN KAIN & PRODUK), RECEIVABLES (AR), FINANCE TRANSACTIONS & PAYROLL
  // ============================================================================
  const customerDefs = [
    { customer_code: "CUST-DMY-001", name: "Butik Melati Bandung", phone: "081221009911", email: "order@butikmelati.id", address: "Jl. Riau No. 112, Bandung", notes: "Reseller B2B reguler koleksi Linen & Dress" },
    { customer_code: "CUST-DMY-002", name: "Toko Busana Rizki Tanah Abang", phone: "081388776655", email: "rizki.ta@gmail.com", address: "Blok A Lt. 2 Los C No. 14, Tanah Abang, Jakarta", notes: "Pembeli grosir partai besar & kain gulungan" },
    { customer_code: "CUST-DMY-003", name: "Cantika Modest Surabaya", phone: "081554433221", email: "cantika.sby@yahoo.com", address: "Jl. Tunjungan No. 55, Surabaya", notes: "Reseller Jawa Timur" },
    { customer_code: "CUST-DMY-004", name: "Pelanggan Live TikTok & Shopee", phone: "-", email: null, address: "Marketplace Online", notes: "Rekap harian pesanan retail live streaming" },
    { customer_code: "CUST-DMY-005", name: "CV Mitra Konveksi Garut", phone: "081899007766", email: "mitra.garut@gmail.com", address: "Jl. Ahmad Yani No. 78, Garut", notes: "Pembeli B2B stok kain kelebihan / grosir kain" },
  ];

  const customerRows = customerDefs.map((c) => ({
    id: deterministicUuid(`cust:${c.customer_code}`),
    organization_id: orgId,
    ...c,
    is_active: true,
    created_by: actorId,
  }));
  must(await sb.from("customers").upsert(customerRows, { onConflict: "customer_code" }), "upsert customers");
  const custByCode = new Map(customerRows.map((c) => [c.customer_code, c]));

  // Accounts Receivable (AR)
  const arDefs = [
    {
      invoice_code: "INV-DMY-202612-001",
      customer_code: "CUST-DMY-001",
      issue_date: "2026-12-04",
      due_date: "2026-12-18",
      total_amount: 14900000,
      paid_amount: 14900000,
      status: "paid",
      notes: "Penjualan Grosir 100 pcs Tunik Linen Airflow Premium",
    },
    {
      invoice_code: "INV-DMY-202612-002",
      customer_code: "CUST-DMY-005",
      issue_date: "2026-12-07",
      due_date: "2026-12-21",
      total_amount: 8500000,
      paid_amount: 4500000,
      status: "partial",
      notes: "Penjualan Kain Linen & Rayon Sisa Lot (200 yard) ke CV Mitra Konveksi Garut",
    },
    {
      invoice_code: "INV-DMY-202612-003",
      customer_code: "CUST-DMY-002",
      issue_date: "2026-12-11",
      due_date: "2026-12-25",
      total_amount: 17900000,
      paid_amount: 0,
      status: "unpaid",
      notes: "Order Grosir 100 pcs Dress Rayon Viscose Midi",
    },
    {
      invoice_code: "INV-DMY-202612-004",
      customer_code: "CUST-DMY-003",
      issue_date: "2026-11-28",
      due_date: "2026-12-10",
      total_amount: 6250000,
      paid_amount: 0,
      status: "overdue",
      notes: "Tagihan 50 pcs Celana Scuba Highwaist (Jatuh Tempo)",
    },
  ];

  const arRows = arDefs.map((a) => {
    const cust = custByCode.get(a.customer_code);
    return {
      id: deterministicUuid(`ar:${a.invoice_code}`),
      organization_id: orgId,
      customer_id: cust.id,
      invoice_code: a.invoice_code,
      customer_name: cust.name,
      customer_contact: cust.phone,
      issue_date: a.issue_date,
      due_date: a.due_date,
      total_amount: a.total_amount,
      paid_amount: a.paid_amount,
      status: a.status,
      notes: a.notes,
      created_by: actorId,
    };
  });
  must(await sb.from("accounts_receivable").upsert(arRows, { onConflict: "invoice_code" }), "upsert accounts_receivable");

  // Historical Sales Orders + Items (referencing our variants & customers & AR)
  const salesOrderDefs = [
    {
      order_no: "SLS-DMY-202612-001",
      customer_code: "CUST-DMY-001",
      channel: "DIRECT",
      order_date: "2026-12-04",
      payment_status: "PAID",
      ar_code: "INV-DMY-202612-001",
      notes: "Penjualan B2B Tunik Linen Butik Melati",
      items: [
        { sku: "DMY-TLA-SG-M", qty: 50, price: 149000 },
        { sku: "DMY-TLA-SG-L", qty: 50, price: 149000 },
      ],
    },
    {
      order_no: "SLS-DMY-202612-002",
      customer_code: "CUST-DMY-004",
      channel: "LIVE",
      order_date: "2026-12-06",
      payment_status: "PAID",
      ar_code: null,
      notes: "Rekap Penjualan Live TikTok Minggu 1",
      items: [
        { sku: "DMY-DRV-DR-M", qty: 24, price: 179000 },
        { sku: "DMY-CSH-ES-M", qty: 30, price: 125000 },
      ],
    },
    {
      order_no: "SLS-DMY-202612-003",
      customer_code: "CUST-DMY-002",
      channel: "DIRECT",
      order_date: "2026-12-11",
      payment_status: "UNPAID",
      ar_code: "INV-DMY-202612-003",
      notes: "Order Grosir Tanah Abang Tempo 14 Hari",
      items: [
        { sku: "DMY-DRV-DR-M", qty: 50, price: 179000 },
        { sku: "DMY-DRV-DR-L", qty: 50, price: 179000 },
      ],
    },
    {
      order_no: "SLS-DMY-202612-004",
      customer_code: "CUST-DMY-004",
      channel: "MARKETPLACE",
      order_date: "2026-12-13",
      payment_status: "PAID",
      ar_code: null,
      notes: "Settlement Shopee Mall & Tokopedia Minggu 2",
      items: [
        { sku: "DMY-KSO-NV-M", qty: 20, price: 139000 },
        { sku: "DMY-TLA-OC-M", qty: 18, price: 149000 },
      ],
    },
  ];

  const salesOrderRows = [];
  const salesOrderItemRows = [];
  for (const so of salesOrderDefs) {
    const cust = custByCode.get(so.customer_code);
    const soId = deterministicUuid(`so:${so.order_no}`);
    let subtotal = 0;
    let totalCogs = 0;
    for (const it of so.items) {
      const vObj = variantBySku.get(it.sku);
      const lineTotal = it.qty * it.price;
      const lineCogs = it.qty * vObj.hpp;
      subtotal += lineTotal;
      totalCogs += lineCogs;
      salesOrderItemRows.push({
        id: deterministicUuid(`soi:${so.order_no}:${it.sku}`),
        sales_order_id: soId,
        variant_id: vObj.id,
        sku: vObj.sku,
        product_name: vObj.product_name,
        quantity: it.qty,
        unit_price: it.price,
        discount_amount: 0,
        line_total: lineTotal,
        cogs_amount: lineCogs,
      });
    }
    salesOrderRows.push({
      id: soId,
      organization_id: orgId,
      customer_id: cust.id,
      order_no: so.order_no,
      idempotency_key: `idemp-${so.order_no}`,
      customer_name: cust.name,
      customer_contact: cust.phone,
      channel: so.channel,
      order_date: so.order_date,
      subtotal,
      discount_amount: 0,
      total_amount: subtotal,
      total_cogs: totalCogs,
      payment_status: so.payment_status,
      payment_method: "TRANSFER",
      payment_account_id: dummyBankId,
      order_status: "CONFIRMED",
      warehouse_reference_no: so.order_no,
      ar_id: so.ar_code ? deterministicUuid(`ar:${so.ar_code}`) : null,
      notes: so.notes,
      created_by: actorId,
    });
  }

  // Upsert dummy finance accounts first with opening balance so FK payment_account_id works
  must(
    await sb.from("finance_accounts").upsert(
      [
        {
          id: dummyBankId,
          organization_id: orgId,
          code: "ACC-MDR-DMY",
          name: "Bank Mandiri Bisnis (Dummy)",
          account_type: "bank",
          bank_name: "Bank Mandiri",
          account_number: "1310019988776",
          currency: "IDR",
          opening_balance: 65000000,
          current_balance: 65000000,
          is_active: true,
          created_by: actorId,
        },
        {
          id: dummyCashId,
          organization_id: orgId,
          code: "ACC-KAS-DMY",
          name: "Kas Operasional Studio (Dummy)",
          account_type: "cash",
          currency: "IDR",
          opening_balance: 5000000,
          current_balance: 5000000,
          is_active: true,
          created_by: actorId,
        },
      ],
      { onConflict: "code" }
    ),
    "upsert dummy finance_accounts"
  );

  must(await sb.from("sales_orders").upsert(salesOrderRows, { onConflict: "order_no" }), "upsert sales_orders");
  must(await sb.from("sales_order_items").upsert(salesOrderItemRows, { onConflict: "id" }), "upsert sales_order_items");

  // AR & AP Payments
  must(
    await sb.from("ar_payments").upsert(
      [
        { id: deterministicUuid("arpay:1"), receivable_id: deterministicUuid("ar:INV-DMY-202612-001"), account_id: dummyBankId, payment_date: "2026-12-05", amount: 14900000, payment_method: "bank_transfer", reference_no: "TRF-BM-001", notes: "Pelunasan penuh Butik Melati", created_by: actorId },
        { id: deterministicUuid("arpay:2"), receivable_id: deterministicUuid("ar:INV-DMY-202612-002"), account_id: dummyBankId, payment_date: "2026-12-08", amount: 4500000, payment_method: "bank_transfer", reference_no: "TRF-MG-001", notes: "DP pembayaran penjualan kain 200 yard", created_by: actorId },
      ],
      { onConflict: "id" }
    ),
    "upsert ar_payments"
  );

  must(
    await sb.from("ap_payments").upsert(
      [
        { id: deterministicUuid("appay:1"), payable_id: apCutPo1Id, account_id: dummyBankId, payment_date: "2026-12-05", amount: 420000, payment_method: "bank_transfer", reference_no: "PAY-CUT-001", notes: "Lunas jasa cutting PO-DMY-202612-001", created_by: actorId },
        { id: deterministicUuid("appay:2"), payable_id: apSewPo1Id, account_id: dummyBankId, payment_date: "2026-12-11", amount: 1000000, payment_method: "bank_transfer", reference_no: "PAY-SEW-001", notes: "Termin 1 ongkos jahit CMT Berkah Garment", created_by: actorId },
        { id: deterministicUuid("appay:3"), payable_id: deterministicUuid("ap:FP-DMY-202612-003"), account_id: dummyBankId, payment_date: "2026-12-09", amount: 10550000, payment_method: "bank_transfer", reference_no: "PAY-SST-001", notes: "DP 50% pembelian kain Scuba & Shakila", created_by: actorId },
      ],
      { onConflict: "id" }
    ),
    "upsert ap_payments"
  );

  // ============================================================================
  // 8. PAYROLL PERIODS, RUN ITEMS, PAYMENTS & FINANCE TRANSACTIONS
  // ============================================================================
  const week1Dates = new Set(dates14.slice(0, 7)); // 2026-12-01 .. 2026-12-07
  const week2Dates = new Set(dates14.slice(7, 14)); // 2026-12-08 .. 2026-12-14

  const p1Id = deterministicUuid("payperiod:PAY-DMY-202612-W1");
  const p2Id = deterministicUuid("payperiod:PAY-DMY-202612-W2");

  // Compute Period 1 (PAID) and Period 2 (APPROVED)
  const calcForPeriod = (periodId, periodKey, dateSet, isPaid) => {
    const items = [];
    const payments = [];
    let totalGross = 0;
    let totalDed = 0;
    let totalNet = 0;
    let totalPaid = 0;

    for (const def of employeeDefs) {
      if (!def.is_active || !def.salary) continue;
      const emp = empByCode.get(def.code);
      const empSessions = workSessionRows.filter((ws) => ws.employee_id === emp.id && dateSet.has(ws.session_date));
      const empAtt = attendanceRows.filter((att) => att.employee_id === emp.id && dateSet.has(att.attendance_date));
      const empSchemes = schemeDefs
        .filter((sc) => sc.assignTo.includes(def.code))
        .map((sc) => schemeObjByKey.get(sc.key));

      const calc = calculateEmployeePayroll(def.salary, empSessions, empSchemes);
      totalGross += calc.gross_pay;
      totalDed += calc.deduction_amount;
      totalNet += calc.net_pay;
      if (isPaid) totalPaid += calc.net_pay;

      const runItemId = deterministicUuid(`pri:${periodKey}:${def.code}`);
      items.push({
        id: runItemId,
        organization_id: orgId,
        period_id: periodId,
        employee_id: emp.id,
        salary_snapshot: def.salary,
        overtime_snapshot: {
          eligible: def.salary.overtime_eligible,
          total_minutes: calc.performance_snapshot.total_overtime_minutes,
          billable_minutes: calc.billable_overtime_minutes,
          amount: calc.overtime_pay,
        },
        bonus_snapshot: calc.bonus_breakdown,
        performance_snapshot: calc.performance_snapshot,
        attendance_snapshot: empAtt.map((a) => ({ date: a.attendance_date, status: a.attendance_status })),
        base_pay: calc.base_pay,
        session_pay: calc.session_pay,
        overtime_pay: calc.overtime_pay,
        bonus_pay: calc.bonus_pay,
        allowance_pay: calc.allowance_pay,
        adjustment_pay: 0,
        gross_pay: calc.gross_pay,
        deduction_amount: calc.deduction_amount,
        net_pay: calc.net_pay,
        paid_amount: isPaid ? calc.net_pay : 0,
        payment_status: isPaid ? "PAID" : "UNPAID",
        calculation_warnings: [],
      });

      if (isPaid && calc.net_pay > 0) {
        const txId = deterministicUuid(`fintx:PAY:${periodKey}:${def.code}`);
        payments.push({
          tx: {
            id: txId,
            organization_id: orgId,
            transaction_code: `PAY-DMY-W1-${def.code.slice(-3)}`,
            idempotency_key: `idemp-pay-${periodKey}-${def.code}`,
            type: "expense",
            account_id: dummyBankId,
            category: "Payroll & Gaji",
            amount: calc.net_pay,
            transaction_date: "2026-12-08",
            counterparty_name: def.full_name,
            description: `Pembayaran Gaji Mingguan W1 · ${def.full_name} (${def.role_name})`,
            approval_status: "approved",
            approved_by: actorId,
            approved_at: "2026-12-08T17:00:00+07:00",
            created_by: actorId,
          },
          payment: {
            id: deterministicUuid(`paypmt:${periodKey}:${def.code}`),
            organization_id: orgId,
            period_id: periodId,
            run_item_id: runItemId,
            payment_reference: `PP-DMY-W1-${def.code.slice(-3)}`,
            idempotency_key: `idemp-pp-${periodKey}-${def.code}`,
            payment_date: "2026-12-08",
            account_id: dummyBankId,
            payment_method: "TRANSFER",
            amount: calc.net_pay,
            finance_transaction_id: txId,
            notes: `Transfer gaji W1 Desember 2026`,
            paid_by: actorId,
          },
        });
      }
    }

    return { items, payments, totalGross, totalDed, totalNet, totalPaid };
  };

  const w1 = calcForPeriod(p1Id, "W1", week1Dates, true);
  const w2 = calcForPeriod(p2Id, "W2", week2Dates, false);

  must(
    await sb.from("payroll_periods").upsert(
      [
        {
          id: p1Id,
          organization_id: orgId,
          period_code: "PAY-DMY-202612-W1",
          period_label: "Payroll Minggu 1 (1–7 Des 2026)",
          period_type: "WEEKLY",
          start_date: "2026-12-01",
          end_date: "2026-12-07",
          status: "PAID",
          total_gross: w1.totalGross,
          total_deductions: w1.totalDed,
          total_net: w1.totalNet,
          total_paid: w1.totalPaid,
          approved_by: actorId,
          approved_at: "2026-12-08T10:00:00+07:00",
          created_by: actorId,
        },
        {
          id: p2Id,
          organization_id: orgId,
          period_code: "PAY-DMY-202612-W2",
          period_label: "Payroll Minggu 2 (8–14 Des 2026)",
          period_type: "WEEKLY",
          start_date: "2026-12-08",
          end_date: "2026-12-14",
          status: "APPROVED",
          total_gross: w2.totalGross,
          total_deductions: w2.totalDed,
          total_net: w2.totalNet,
          total_paid: 0,
          approved_by: actorId,
          approved_at: "2026-12-15T09:00:00+07:00",
          created_by: actorId,
        },
      ],
      { onConflict: "period_code" }
    ),
    "upsert payroll_periods"
  );

  must(
    await sb.from("payroll_run_items").upsert([...w1.items, ...w2.items], { onConflict: "period_id,employee_id" }),
    "upsert payroll_run_items"
  );

  // Operational & Sales Finance Transactions
  const finTxRows = [
    ...w1.payments.map((p) => p.tx),
    {
      id: deterministicUuid("fintx:FIN-DMY-001"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-001",
      idempotency_key: "idemp-fin-dmy-001",
      type: "customer_receipt",
      account_id: dummyBankId,
      category: "Penjualan Grosir B2B",
      amount: 14900000,
      transaction_date: "2026-12-05",
      counterparty_name: "Butik Melati Bandung",
      description: "Pelunasan INV-DMY-202612-001 (100 pcs Tunik Linen Airflow)",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-05T11:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-002"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-002",
      idempotency_key: "idemp-fin-dmy-002",
      type: "income",
      account_id: dummyBankId,
      category: "Penjualan Live Streaming",
      amount: 8046000,
      transaction_date: "2026-12-06",
      counterparty_name: "TikTok Shop Settlement",
      description: "Settlement Penjualan Live Streaming Minggu 1 (SLS-DMY-202612-002)",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-06T20:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-003"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-003",
      idempotency_key: "idemp-fin-dmy-003",
      type: "customer_receipt",
      account_id: dummyBankId,
      category: "Penjualan Kain",
      amount: 4500000,
      transaction_date: "2026-12-08",
      counterparty_name: "CV Mitra Konveksi Garut",
      description: "DP Penjualan Kain Linen & Rayon Sisa Lot (INV-DMY-202612-002)",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-08T13:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-004"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-004",
      idempotency_key: "idemp-fin-dmy-004",
      type: "income",
      account_id: dummyBankId,
      category: "Penjualan Marketplace",
      amount: 5462000,
      transaction_date: "2026-12-13",
      counterparty_name: "Shopee Mall Settlement",
      description: "Pencairan Order Marketplace (SLS-DMY-202612-004)",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-13T18:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-005"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-005",
      idempotency_key: "idemp-fin-dmy-005",
      type: "supplier_payment",
      account_id: dummyBankId,
      category: "Pembelian Kain",
      amount: 27450000,
      transaction_date: "2026-12-01",
      counterparty_name: "PT Tekstil Nusantara Jaya",
      description: "Pembayaran Lunas Pembelian Kain FP-DMY-202612-001",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-01T15:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-006"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-006",
      idempotency_key: "idemp-fin-dmy-006",
      type: "supplier_payment",
      account_id: dummyBankId,
      category: "Pembelian Kain",
      amount: 10550000,
      transaction_date: "2026-12-09",
      counterparty_name: "CV Sinar Sandang Textile",
      description: "DP 50% Pembelian Kain Scuba & Shakila FP-DMY-202612-003",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-09T11:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-007"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-007",
      idempotency_key: "idemp-fin-dmy-007",
      type: "supplier_payment",
      account_id: dummyBankId,
      category: "Biaya Produksi & Vendor",
      amount: 1420000,
      transaction_date: "2026-12-11",
      counterparty_name: "CV Potong Presisi & Konveksi Berkah",
      description: "Pembayaran Cutting Lunas + Termin 1 CMT PO-DMY-202612-001",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-11T16:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-008"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-008",
      idempotency_key: "idemp-fin-dmy-008",
      type: "expense",
      account_id: dummyCashId,
      category: "Operasional Studio & Ekspedisi",
      amount: 1250000,
      transaction_date: "2026-12-12",
      counterparty_name: "JNE & Operasional Studio",
      description: "Biaya listrik studio live, internet & ongkir lokal kirim kain",
      approval_status: "approved",
      approved_by: actorId,
      approved_at: "2026-12-12T17:00:00+07:00",
      created_by: actorId,
    },
    {
      id: deterministicUuid("fintx:FIN-DMY-009"),
      organization_id: orgId,
      transaction_code: "FIN-DMY-202612-009",
      idempotency_key: "idemp-fin-dmy-009",
      type: "expense",
      account_id: dummyBankId,
      category: "Iklan & Promosi",
      amount: 3200000,
      transaction_date: "2026-12-14",
      counterparty_name: "TikTok Ads Indonesia",
      description: "Top up saldo iklan Live Streaming Minggu 2",
      approval_status: "pending",
      approved_by: null,
      approved_at: null,
      created_by: actorId,
    },
  ];

  must(await sb.from("finance_transactions").upsert(finTxRows, { onConflict: "transaction_code" }), "upsert finance_transactions");
  must(
    await sb.from("payroll_payments").upsert(w1.payments.map((p) => p.payment), { onConflict: "payment_reference" }),
    "upsert payroll_payments"
  );

  // Sync dummy account current balances cleanly from opening + approved transactions
  const bankApprovedDelta = finTxRows
    .filter((t) => t.account_id === dummyBankId && t.approval_status === "approved")
    .reduce((sum, t) => sum + (["income", "customer_receipt"].includes(t.type) ? t.amount : -t.amount), 0);
  const cashApprovedDelta = finTxRows
    .filter((t) => t.account_id === dummyCashId && t.approval_status === "approved")
    .reduce((sum, t) => sum + (["income", "customer_receipt"].includes(t.type) ? t.amount : -t.amount), 0);

  must(await sb.from("finance_accounts").update({ current_balance: 65000000 + bankApprovedDelta }).eq("id", dummyBankId), "update dummyBank balance");
  must(await sb.from("finance_accounts").update({ current_balance: 5000000 + cashApprovedDelta }).eq("id", dummyCashId), "update dummyCash balance");

  // ============================================================================
  // 9. ACCOUNTING PERIOD & SAMPLE DOUBLE-ENTRY JOURNAL ENTRIES
  // ============================================================================
  must(
    await sb.from("accounting_periods").upsert(
      [
        {
          id: deterministicUuid("accperiod:2026-12"),
          organization_id: orgId,
          period_code: "2026-12",
          start_date: "2026-12-01",
          end_date: "2026-12-31",
          status: "open",
        },
      ],
      { onConflict: "period_code" }
    ),
    "upsert accounting_periods"
  );

  const coaRows = must(
    await sb.from("chart_of_accounts").select("id, code").eq("organization_id", orgId),
    "fetch chart_of_accounts"
  );
  const coaMap = new Map(coaRows.map((c) => [c.code, c.id]));

  if (coaMap.has("1102") && coaMap.has("4101") && coaMap.has("1301") && coaMap.has("2101") && coaMap.has("6101")) {
    const j1Id = deterministicUuid("jrn:JRN-DMY-001");
    const j2Id = deterministicUuid("jrn:JRN-DMY-002");
    const j3Id = deterministicUuid("jrn:JRN-DMY-003");

    must(
      await sb.from("journal_entries").upsert(
        [
          {
            id: j1Id,
            organization_id: orgId,
            journal_code: "JRN-DMY-202612-001",
            entry_date: "2026-12-05",
            description: "Pengakuan Pendapatan Penjualan Grosir Butik Melati (INV-DMY-202612-001)",
            reference_type: "sales_order",
            reference_id: "SLS-DMY-202612-001",
            status: "posted",
            total_debit: 14900000,
            total_credit: 14900000,
            created_by: actorId,
            posted_by: actorId,
          },
          {
            id: j2Id,
            organization_id: orgId,
            journal_code: "JRN-DMY-202612-002",
            entry_date: "2026-12-04",
            description: "Pembelian Kain Cotton Combed & Rayon Kredit (FP-DMY-202612-002)",
            reference_type: "fabric_procurement",
            reference_id: "FP-DMY-202612-002",
            status: "posted",
            total_debit: 21450000,
            total_credit: 21450000,
            created_by: actorId,
            posted_by: actorId,
          },
          {
            id: j3Id,
            organization_id: orgId,
            journal_code: "JRN-DMY-202612-003",
            entry_date: "2026-12-08",
            description: "Pembayaran Payroll Mingguan W1 Desember 2026",
            reference_type: "payroll_period",
            reference_id: "PAY-DMY-202612-W1",
            status: "posted",
            total_debit: w1.totalPaid,
            total_credit: w1.totalPaid,
            created_by: actorId,
            posted_by: actorId,
          },
        ],
        { onConflict: "journal_code" }
      ),
      "upsert journal_entries"
    );

    must(
      await sb.from("journal_lines").upsert(
        [
          { id: deterministicUuid("jln:1a"), journal_id: j1Id, account_id: coaMap.get("1102"), description: "Kas/Bank diterima", debit: 14900000, credit: 0 },
          { id: deterministicUuid("jln:1b"), journal_id: j1Id, account_id: coaMap.get("4101"), description: "Pendapatan Penjualan", debit: 0, credit: 14900000 },
          { id: deterministicUuid("jln:2a"), journal_id: j2Id, account_id: coaMap.get("1301"), description: "Persediaan Kain Bertambah", debit: 21450000, credit: 0 },
          { id: deterministicUuid("jln:2b"), journal_id: j2Id, account_id: coaMap.get("2101"), description: "Hutang Supplier Kain", debit: 0, credit: 21450000 },
          { id: deterministicUuid("jln:3a"), journal_id: j3Id, account_id: coaMap.get("6101"), description: "Beban Gaji & Insentif Karyawan", debit: w1.totalPaid, credit: 0 },
          { id: deterministicUuid("jln:3b"), journal_id: j3Id, account_id: coaMap.get("1102"), description: "Pengeluaran Bank Mandiri Payroll", debit: 0, credit: w1.totalPaid },
        ],
        { onConflict: "id" }
      ),
      "upsert journal_lines"
    );
  }

  console.log("Dummy data seed completed successfully!");
  await sb.close();
  console.log({
    employees: empRows.length,
    work_sessions: workSessionRows.length,
    attendances: attendanceRows.length,
    payroll_periods: 2,
    payroll_w1_paid_total: w1.totalPaid,
    payroll_w2_approved_total: w2.totalNet,
    vendors: vendorRows.length,
    fabrics: fabricRows.length,
    fabric_procurements: procRows.length,
    production_orders: 4,
    delivery_orders: 6,
    products: productRows.length,
    variants: variantRows.length,
    customers: customerRows.length,
    sales_orders: salesOrderRows.length,
    accounts_receivable: arRows.length,
    finance_transactions: finTxRows.length,
  });
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});

import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;
const ROOT = process.cwd();

function loadDbUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envPath = path.join(ROOT, ".env.local");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const idx = trimmed.indexOf("=");
      if (trimmed.slice(0, idx).trim() === "DATABASE_URL") {
        return trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      }
    }
  }
  throw new Error("DATABASE_URL tidak ditemukan di environment atau .env.local");
}

async function main() {
  const [email, password, fullNameArg] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Usage: npm run create:owner -- <email> <password> "<Full Name>"');
    process.exit(1);
  }
  const fullName = fullNameArg || "Owner";

  const dbUrl = loadDbUrl();
  const useSsl = process.env.DATABASE_SSL === "true" || dbUrl.includes("sslmode=require");
  const pool = new Pool({
    connectionString: dbUrl,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
  });

  try {
    const orgRes = await pool.query(
      `SELECT id FROM public.organizations WHERE is_active = true ORDER BY created_at LIMIT 1`
    );
    let orgId = orgRes.rows[0]?.id ?? null;
    if (!orgId) {
      const insOrg = await pool.query(
        `INSERT INTO public.organizations (code, name, legal_name, currency, timezone)
         VALUES ('ORG-001', 'Central Business OS', 'Central Business OS', 'IDR', 'Asia/Jakarta')
         RETURNING id`
      );
      orgId = insOrg.rows[0].id;
    }

    const existing = await pool.query(
      `SELECT id FROM auth.users WHERE lower(email) = lower($1) LIMIT 1`,
      [email.trim()]
    );

    let userId;
    if (existing.rows[0]) {
      userId = existing.rows[0].id;
      await pool.query(`SELECT auth.update_standalone_user($1::uuid, $2, $3)`, [
        userId,
        email.trim(),
        password,
      ]);
      console.log(`Updated password/email for existing owner: ${email} (${userId})`);
    } else {
      const res = await pool.query(
        `SELECT id FROM auth.create_standalone_user($1, $2, $3::jsonb)`,
        [email.trim(), password, JSON.stringify({ full_name: fullName, role: "owner" })]
      );
      userId = res.rows[0].id;
      console.log(`Created owner user: ${email} (${userId})`);
    }

    await pool.query(
      `UPDATE public.profiles
       SET full_name = $1, role = 'owner', is_active = true, organization_id = COALESCE(organization_id, $2)
       WHERE id = $3`,
      [fullName, orgId, userId]
    );

    await pool.query(
      `INSERT INTO public.user_app_access (user_id, app_key, has_access)
       SELECT $1, app_key, true
       FROM unnest(ARRAY['control','finance','payroll','production','warehouse']) AS app_key
       ON CONFLICT (user_id, app_key) DO UPDATE SET has_access = true`,
      [userId]
    );

    console.log("Owner siap digunakan untuk login di /login.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Failed to create owner:", err);
  process.exit(1);
});

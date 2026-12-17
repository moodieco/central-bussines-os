#!/usr/bin/env bash
# ==============================================================================
# Central Business OS — Migrasi PostgreSQL (Schema public) Supabase -> Ubuntu VPS
# Jalankan script ini di Ubuntu VPS (via SSH dari MacBook) sebagai root/sudoer.
# ==============================================================================
set -euo pipefail

# Konfigurasi (dapat di-override via environment variables sebelum menjalankan)
DB_NAME="${DB_NAME:-cbos_prod}"
DB_USER="${DB_USER:-cbos_app}"
DB_PASSWORD="${DB_PASSWORD:-}"
SUPABASE_DIRECT_URL="${SUPABASE_DIRECT_URL:-}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/cbos-postgres}"
MIGRATION_DUMP="${BACKUP_ROOT}/supabase_public_initial_$(date +%Y%m%d_%H%M%S).sql"

if [[ $EUID -ne 0 ]]; then
  echo "ERROR: Jalankan dengan sudo -> sudo SUPABASE_DIRECT_URL='...' DB_PASSWORD='...' bash $0"
  exit 1
fi

if [[ -z "${SUPABASE_DIRECT_URL}" ]]; then
  echo "ERROR: SUPABASE_DIRECT_URL wajib diisi (Direct Connection / Session Pooler port 5432, BUKAN port 6543)."
  echo "Contoh:"
  echo "  SUPABASE_DIRECT_URL='postgresql://postgres:<PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres?sslmode=require'"
  exit 1
fi

if [[ -z "${DB_PASSWORD}" ]]; then
  read -rsp "Masukkan password baru untuk PostgreSQL role '${DB_USER}': " DB_PASSWORD
  echo ""
  if [[ ${#DB_PASSWORD} -lt 12 ]]; then
    echo "ERROR: Password minimal 12 karakter."
    exit 1
  fi
fi

echo "==> [1/6] Memastikan PostgreSQL 16/17 client & server terinstal di Ubuntu..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y postgresql postgresql-contrib ca-certificates gnupg lsb-release

# Pastikan pg_dump versi terbaru kompatibel dengan Supabase PostgreSQL (>= 15)
PG_VER="$(psql --version | awk '{print $3}' | cut -d. -f1)"
if [[ "${PG_VER}" -lt 15 ]]; then
  echo "==> Menambahkan PGDG repo agar pg_dump >= 15 sesuai server Supabase..."
  install -d /usr/share/postgresql-common/pgdg
  curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail https://www.postgresql.org/media/keys/ACCC4CF8.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -y
  apt-get install -y postgresql-16 postgresql-client-16
fi

systemctl enable --now postgresql

echo "==> [2/6] Menyiapkan role '${DB_USER}' dan database '${DB_NAME}'..."
sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASSWORD}';
  ELSE
    ALTER ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASSWORD}';
  END IF;
END
\$\$;

SELECT 'CREATE DATABASE ${DB_NAME} OWNER ${DB_USER}'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '${DB_NAME}')\gexec
SQL

echo "==> [3/6] Menyiapkan ekstensi & compatibility shim schema 'auth' agar tabel & RLS Supabase bebas error..."
sudo -u postgres psql -d "${DB_NAME}" -v ON_ERROR_STOP=1 <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE SCHEMA IF NOT EXISTS auth;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
$$;
SQL

echo "==> [4/6] Ekspor skema & data 'public' + 'auth.users' dari Supabase (--no-owner --no-acl)..."
mkdir -p "${BACKUP_ROOT}/daily"
chmod 700 "${BACKUP_ROOT}"

# Ekspor data user ID terlebih dahulu agar FK profiles.id -> auth.users(id) terpenuhi
pg_dump "${SUPABASE_DIRECT_URL}" \
  --no-owner \
  --no-acl \
  --data-only \
  --column-inserts \
  --table=auth.users \
  --file="${BACKUP_ROOT}/supabase_auth_users_tmp.sql" || true

pg_dump "${SUPABASE_DIRECT_URL}" \
  --schema=public \
  --no-owner \
  --no-acl \
  --clean \
  --if-exists \
  --format=plain \
  --file="${MIGRATION_DUMP}"

# Hapus SET statement khusus role Supabase bila ada & hilangkan trigger auth jika tidak dipakai di DB standalone
sed -i '/^SET default_table_access_method/d;/^SET transaction_timeout/d' "${MIGRATION_DUMP}"

echo "==> [5/6] Impor ke database lokal '${DB_NAME}' tanpa konflik owner/izin..."
sudo -u postgres psql -d "${DB_NAME}" -v ON_ERROR_STOP=1 -c "GRANT ALL ON SCHEMA public TO ${DB_USER}; ALTER SCHEMA public OWNER TO ${DB_USER};"
if [[ -s "${BACKUP_ROOT}/supabase_auth_users_tmp.sql" ]]; then
  PGOPTIONS='--client-min-messages=warning' sudo -u postgres psql -d "${DB_NAME}" -f "${BACKUP_ROOT}/supabase_auth_users_tmp.sql" || true
  rm -f "${BACKUP_ROOT}/supabase_auth_users_tmp.sql"
fi

PGOPTIONS='--client-min-messages=warning' psql \
  "postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:5432/${DB_NAME}" \
  -v ON_ERROR_STOP=1 \
  -f "${MIGRATION_DUMP}"

sudo -u postgres psql -d "${DB_NAME}" -v ON_ERROR_STOP=1 <<SQL
GRANT USAGE, CREATE ON SCHEMA public TO ${DB_USER};
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO ${DB_USER};
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO ${DB_USER};
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${DB_USER};
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO ${DB_USER};
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO ${DB_USER};
SQL

gzip -9f "${MIGRATION_DUMP}"
chmod 600 "${MIGRATION_DUMP}.gz"

echo "==> [6/6] Setup .pgpass & instalasi cron auto-backup harian (.sql.gz, retensi 7 hari)..."
cat > /root/.pgpass <<EOF
127.0.0.1:5432:${DB_NAME}:${DB_USER}:${DB_PASSWORD}
127.0.0.1:5432:*:postgres:*
EOF
chmod 600 /root/.pgpass

cat > /etc/cbos-backup.env <<EOF
DB_NAME=${DB_NAME}
DB_USER=${DB_USER}
DB_HOST=127.0.0.1
DB_PORT=5432
BACKUP_DIR=${BACKUP_ROOT}/daily
RETENTION_DAYS=7
EOF
chmod 600 /etc/cbos-backup.env

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install -m 700 "${SCRIPT_DIR}/vps-daily-backup.sh" /usr/local/bin/cbos-daily-backup.sh

# Jadwalkan setiap hari pukul 02:00 WIB (pastikan TZ VPS atau sesuaikan UTC)
CRON_LINE="0 2 * * * /usr/local/bin/cbos-daily-backup.sh >> /var/log/cbos-backup.log 2>&1"
(crontab -l 2>/dev/null | grep -v "cbos-daily-backup.sh"; echo "${CRON_LINE}") | crontab -

echo "============================================================================"
echo "SELESAI! Migrasi & auto-backup harian PostgreSQL aktif."
echo "- Dump awal terkompresi : ${MIGRATION_DUMP}.gz"
echo "- Lokasi backup harian  : ${BACKUP_ROOT}/daily"
echo "- Jadwal Cronjob        : 02:00 setiap hari (hapus file > 7 hari)"
echo "- Uji manual backup     : sudo /usr/local/bin/cbos-daily-backup.sh"
echo "============================================================================"

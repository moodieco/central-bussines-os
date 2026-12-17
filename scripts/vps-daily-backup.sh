#!/usr/bin/env bash
# ==============================================================================
# Central Business OS — Automated Daily PostgreSQL Backup (.sql.gz + 7d prune)
# ==============================================================================
set -euo pipefail

if [[ -f /etc/cbos-backup.env ]]; then
  # shellcheck disable=SC1091
  source /etc/cbos-backup.env
fi

DB_NAME="${DB_NAME:-cbos_prod}"
DB_USER="${DB_USER:-postgres}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/cbos-postgres/daily}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
TARGET_FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"
TMP_FILE="${TARGET_FILE}.tmp"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[$(date -Iseconds)] Memulai backup PostgreSQL '${DB_NAME}'..."

# Gunakan format plain + --no-owner --no-acl lalu gzip agar portabel ke server mana pun
PGPASSFILE="${PGPASSFILE:-/root/.pgpass}" pg_dump \
  -h "${DB_HOST}" \
  -p "${DB_PORT}" \
  -U "${DB_USER}" \
  -d "${DB_NAME}" \
  --schema=public \
  --no-owner \
  --no-acl \
  | gzip -9 > "${TMP_FILE}"

# Validasi integritas file gzip sebelum dijadikan backup resmi
gzip -t "${TMP_FILE}"
mv "${TMP_FILE}" "${TARGET_FILE}"
chmod 600 "${TARGET_FILE}"
sha256sum "${TARGET_FILE}" > "${TARGET_FILE}.sha256"
chmod 600 "${TARGET_FILE}.sha256"

# Hapus backup & checksum yang lebih lama dari RETENTION_DAYS (default 7 hari)
DELETED_COUNT="$(find "${BACKUP_DIR}" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.sha256" \) -mtime "+${RETENTION_DAYS}" -print -delete | wc -l)"

echo "[$(date -Iseconds)] Backup selesai: ${TARGET_FILE} ($(du -h "${TARGET_FILE}" | awk '{print $1}')). File kadaluarsa (> ${RETENTION_DAYS} hari) dihapus: ${DELETED_COUNT}."

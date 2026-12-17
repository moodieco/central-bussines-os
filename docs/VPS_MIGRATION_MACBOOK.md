# Panduan Migrasi Database Supabase ke Ubuntu VPS Mandiri (via MacBook)

Panduan ini menyiapkan PostgreSQL di **Ubuntu VPS mandiri** langsung dari terminal **MacBook** Anda, termasuk ekspor skema `public` Supabase via *Direct Connection String*, impor bebas konflik *owner/permission*, serta *cronjob auto-backup* harian terkompresi (`.sql.gz`) dengan pembersihan otomatis cadangan > 7 hari.

---

## Catatan Arsitektur Penting (App ↔ Database)

Aplikasi Next.js (`Central_Business-OS`) menggunakan `supabase-js` & `@supabase/ssr` yang berbicara ke REST/Auth API (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
- Jika Anda hanya memindahkan **database PostgreSQL** (misal untuk self-hosted PostgreSQL + [Self-Hosted Supabase / PostgREST / GoTrue Docker](https://supabase.com/docs/guides/self-hosting/docker) di VPS), Anda tetap perlu endpoint Supabase/PostgREST/GoTrue yang terhubung ke PostgreSQL VPS tersebut agar `createClient()` & `createAdminClient()` tetap bekerja.
- Script migrasi [vps-migrate-supabase.sh](file:///Users/fathanfirdaus/Projects/Central_Business-OS/scripts/vps-migrate-supabase.sh) secara otomatis menyiapkan schema `auth` + helper `auth.uid()`/`auth.role()` dan mengimpor UUID user dari `auth.users` sehingga seluruh migrasi `0001` s/d `0012` (termasuk FK `profiles.id -> auth.users(id)`) berjalan mulus tanpa error.

---

## Langkah 1 — Persiapan di MacBook & Upload Script ke VPS

Buka **Terminal.app / iTerm2** di MacBook Anda:

```bash
# 1. Uji koneksi SSH ke Ubuntu VPS dari MacBook (ganti user & IP VPS Anda)
ssh root@IP_VPS_UBUNTU

# Atau dari folder project di MacBook, salin dua script ke VPS:
cd /Users/fathanfirdaus/Projects/Central_Business-OS
scp scripts/vps-migrate-supabase.sh scripts/vps-daily-backup.sh root@IP_VPS_UBUNTU:/tmp/
```

---

## Langkah 2 — Ambil Direct Connection String dari Supabase Dashboard

> **PENTING:** `pg_dump` wajib memakai **Direct Connection** atau **Session Pooler (port `5432`)**, **JANGAN** memakai Transaction Pooler port `6543` karena `pg_dump` akan gagal pada prepared statements/SET parameter.

1. Masuk ke **Supabase Dashboard** → **Project Settings** → **Database** → **Connection string**.
2. Pilih tab **URI** dengan mode **Direct connection** (atau **Session pooler** IPv4 port `5432` jika VPS belum memakai IPv6):
   - Direct IPv6: `postgresql://postgres:[DB_PASSWORD]@db.[PROJECT_REF].supabase.co:5432/postgres?sslmode=require`
   - Session Pooler IPv4 (paling aman di VPS IPv4): `postgresql://postgres.[PROJECT_REF]:[DB_PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres?sslmode=require`

---

## Langkah 3 — Jalankan Instalasi & Migrasi Otomatis di Ubuntu VPS

Masuk ke VPS lewat SSH dari MacBook, lalu jalankan:

```bash
ssh root@IP_VPS_UBUNTU

# Pastikan zona waktu VPS sesuai WIB agar backup jam 02:00 tepat tengah malam
timedatectl set-timezone Asia/Jakarta

# Jalankan migrasi otomatis (PostgreSQL install + schema shim + pg_dump + restore + cron)
cd /tmp
chmod +x vps-migrate-supabase.sh vps-daily-backup.sh

sudo SUPABASE_DIRECT_URL="postgresql://postgres.<REF>:<DB_PASS>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
     DB_NAME="cbos_prod" \
     DB_USER="cbos_app" \
     DB_PASSWORD="<PASSWORD_BARU_MIN_16_KARAKTER>" \
     bash /tmp/vps-migrate-supabase.sh
```

Script di atas mengerjakan 6 hal secara atomik:
1. Instalasi `postgresql` (>= v15/16) dan `postgresql-contrib`.
2. Membuat role aplikasi `cbos_app` & database `cbos_prod`.
3. Menyiapkan schema `auth` (`auth.users`, `auth.uid()`, `auth.role()`) + ekstensi `pgcrypto` dan `uuid-ossp`.
4. Mengekspor skema `public` dari Supabase dengan flag `--no-owner --no-acl --clean --if-exists`.
5. Mengimpor ke `cbos_prod` menggunakan user `cbos_app` tanpa error konflik kepemilikan Supabase (`supabase_admin`, dll.), lalu mengatur `GRANT ALL ON ALL TABLES/SEQUENCES/FUNCTIONS`.
6. Menginstal [vps-daily-backup.sh](file:///Users/fathanfirdaus/Projects/Central_Business-OS/scripts/vps-daily-backup.sh) ke `/usr/local/bin/cbos-daily-backup.sh`, membuat `/root/.pgpass` (`chmod 600` — tanpa password di CLI/cron), dan menjadwalkan cronjob setiap hari jam **02:00 WIB**.

---

## Langkah 4 — Verifikasi Hasil Impor & Auto-Backup

Di terminal SSH VPS:

```bash
# Cek jumlah tabel pada skema public
sudo -u postgres psql -d cbos_prod -c "\dt public.*"

# Cek beberapa tabel kritikal hasil migrasi 0012
sudo -u postgres psql -d cbos_prod -c "SELECT count(*) AS users FROM public.profiles; SELECT count(*) AS role_perms FROM public.role_permissions;"

# Uji eksekusi manual script backup & cek hasil .sql.gz
sudo /usr/local/bin/cbos-daily-backup.sh
ls -lh /var/backups/cbos-postgres/daily/

# Pastikan cronjob aktif
crontab -l
```

---

## Langkah 5 (Opsional) — Tarik Cadangan Otomatis ke MacBook Anda

Jika Anda juga ingin menyimpan salinan cadangan di MacBook sebagai *offsite backup*, jalankan dari MacBook (bisa dipasang di `crontab` MacBook / LaunchAgent):

```bash
mkdir -p ~/Backups/cbos-vps
rsync -az --delete root@IP_VPS_UBUNTU:/var/backups/cbos-postgres/daily/ ~/Backups/cbos-vps/
```

---

## Cara Restore Cadangan Jika Terjadi Bencana

```bash
gunzip -c /var/backups/cbos-postgres/daily/cbos_prod_YYYYMMDD_020000.sql.gz \
  | psql -h 127.0.0.1 -U cbos_app -d cbos_prod -v ON_ERROR_STOP=1
```

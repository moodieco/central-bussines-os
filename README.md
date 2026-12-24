# Central Business OS (CBOS)

Platform operasional bisnis terpadu: **Central Control**, **Finance**, **Payroll**, **Production**, dan **Warehouse** (Next.js App Router + TypeScript + Tailwind CSS + PostgreSQL Mandiri + PWA).

Aplikasi ini berjalan **100% langsung di atas PostgreSQL** (lokal maupun Ubuntu VPS) tanpa bergantung pada layanan cloud Supabase.

## Setup Lokal & VPS

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Konfigurasi Environment:**
   Salin `.env.example` menjadi `.env.local` dan isi:
   - `DATABASE_URL` — Connection string PostgreSQL (mis. `postgresql://cbos_app:password@127.0.0.1:5432/cbos_prod`)
   - `AUTH_SECRET` — Secret HMAC untuk cookie sesi (`openssl rand -hex 32`)
   - `DATABASE_SSL` — `false` untuk PostgreSQL lokal/VPS atau `true` jika memakai SSL
3. **Jalankan Migrasi Database:**
   ```bash
   npm run db:migrate
   ```
   *(Atau jalankan seluruh file di `supabase/migrations/` `0001` s/d `0014` secara berurutan melalui `psql`.)*
4. **Buat Akun Owner Pertama:**
   ```bash
   npm run create:owner -- owner@perusahaan.com PasswordKuat123 "Nama Owner"
   ```
5. **(Opsional) Seed Data Dummy:**
   ```bash
   npm run seed:dummy
   ```
6. **Jalankan Development Server:**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000`.

## Scripts

- `npm run dev` — Jalankan server pengembangan
- `npm run build` — Build produksi
- `npm run typecheck` — Pemeriksaan TypeScript (`tsc --noEmit`)
- `npm run db:migrate` — Terapkan seluruh migrasi SQL ke PostgreSQL
- `npm run create:owner -- <email> <password> "<Nama>"` — Buat/reset akun Owner
- `npm run seed:dummy` — Seed data dummy ke PostgreSQL

## Dokumentasi Tambahan

- Panduan migrasi & backup PostgreSQL di Ubuntu VPS: [docs/VPS_MIGRATION_MACBOOK.md](docs/VPS_MIGRATION_MACBOOK.md)

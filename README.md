# Central Business OS (CBOS)

Platform operasional bisnis terpadu: **Central Control**, **Finance**, **Payroll**, **Production**, dan **Warehouse** (Next.js App Router + TypeScript + Tailwind CSS + Supabase PostgreSQL + PWA).

## Setup Lokal

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Konfigurasi Environment:**
   Salin `.env.example` menjadi `.env.local` dan isi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY`.
3. **Jalankan Migrasi Database:**
   Jalankan seluruh file di `supabase/migrations/` secara berurutan (`0001_warehouse_os.sql` s/d `0013_fabric_roll_and_production_revision.sql`) melalui **Supabase SQL Editor**.
4. **Jalankan Development Server:**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000`.

## Scripts

- `npm run dev` — Jalankan server pengembangan
- `npm run build` — Build produksi
- `npm run typecheck` — Pemeriksaan TypeScript (`tsc --noEmit`)
- `npm run seed:dummy` — Seed data dummy untuk pengujian (`scripts/seed-dummy-data.mjs`)

## Dokumentasi Tambahan

- Panduan migrasi database Supabase ke VPS mandiri: [docs/VPS_MIGRATION_MACBOOK.md](docs/VPS_MIGRATION_MACBOOK.md)

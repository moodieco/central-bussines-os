# Central Warehouse OS — WMS UMKM

Sistem manajemen gudang terpusat berbasis QR untuk UMKM (Next.js App Router + TypeScript + Tailwind CSS + Supabase PostgreSQL + PWA).

## Setup di VS Code

1. **Install Node.js (LTS)** jika belum terpasang di komputer Anda (`https://nodejs.org`).
2. **Buka folder project** `warehouse-os` di VS Code, lalu install dependencies:
   ```bash
   npm install
   ```
3. **Setup Supabase:**
   - Buat project baru di [Supabase](https://supabase.com).
   - Salin `.env.example` menjadi `.env.local` dan isi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY`.
   - Jalankan ketiga file migrasi SQL di folder `supabase/migrations/` secara berurutan melalui **Supabase SQL Editor**:
     1. `0001_init_schema.sql`
     2. `0002_rpc_stock_ops.sql`
     3. `0003_rls_policies.sql`
4. **Jalankan development server:**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000`.

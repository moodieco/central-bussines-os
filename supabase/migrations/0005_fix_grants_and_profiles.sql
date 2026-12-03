-- 0005_fix_grants_and_profiles.sql
-- Fix PostgreSQL schema/table/sequence/routine grants for Supabase roles,
-- backfill missing profiles for existing auth.users, and harden RPC search_path.

-- 1. Ensure Supabase API roles have access to public schema & objects
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO postgres, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON ROUTINES TO postgres, anon, authenticated, service_role;

-- 2. Backfill profiles for any auth.users created before trigger existed
-- If no owner exists yet, promote the earliest user to 'owner'
INSERT INTO public.profiles (id, full_name, role, is_active)
SELECT
  u.id,
  COALESCE(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)),
  COALESCE(
    (u.raw_user_meta_data->>'role')::user_role,
    CASE
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'owner')
      THEN 'owner'::user_role
      ELSE 'warehouse'::user_role
    END
  ),
  true
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id = u.id
);

-- 3. Allow owner/admin to initialize inventory_balances when creating products/variants
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'inventory_balances'
      AND policyname = 'balances_write_owner_admin'
  ) THEN
    CREATE POLICY "balances_write_owner_admin" ON inventory_balances
      FOR ALL USING (current_user_role() IN ('owner', 'admin'));
  END IF;
END $$;

-- 4. Harden search_path on SECURITY DEFINER RPCs
ALTER FUNCTION public.process_outbound_scan(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TEXT)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.process_finishing_progress(UUID, INT, INT, UUID)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.resolve_stock_adjustment(UUID, UUID, BOOLEAN)
  SET search_path = public, pg_temp;

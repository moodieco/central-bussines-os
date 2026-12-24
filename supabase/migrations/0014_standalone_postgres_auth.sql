-- ============================================================================
-- Migration 0014: Standalone PostgreSQL Auth (Zero Supabase Dependency)
-- Safe & idempotent on both fresh PostgreSQL and VPS databases migrated via
-- scripts/vps-migrate-supabase.sh.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE SCHEMA IF NOT EXISTS auth;

-- Ensure auth.users exists with password & sign-in tracking columns
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  encrypted_password text,
  email_confirmed_at timestamptz DEFAULT now(),
  last_sign_in_at timestamptz,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE auth.users
  ADD COLUMN IF NOT EXISTS encrypted_password text,
  ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_sign_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_auth_users_email_lower ON auth.users (lower(email));

-- Keep compatibility shims for legacy SQL policies/functions
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user::text);
$$;

-- Authenticate email + password against bcrypt hash in auth.users
CREATE OR REPLACE FUNCTION auth.authenticate_user(p_email text, p_password text)
RETURNS TABLE (
  id uuid,
  email text,
  raw_user_meta_data jsonb,
  last_sign_in_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_user record;
BEGIN
  SELECT u.id, u.email, u.encrypted_password, u.raw_user_meta_data, u.last_sign_in_at
  INTO v_user
  FROM auth.users u
  WHERE lower(u.email) = lower(trim(p_email))
  LIMIT 1;

  IF NOT FOUND OR v_user.encrypted_password IS NULL THEN
    RETURN;
  END IF;

  IF v_user.encrypted_password <> crypt(p_password, v_user.encrypted_password) THEN
    RETURN;
  END IF;

  UPDATE auth.users
  SET last_sign_in_at = now(),
      updated_at = now()
  WHERE auth.users.id = v_user.id;

  RETURN QUERY
  SELECT v_user.id, v_user.email, v_user.raw_user_meta_data, now();
END;
$$;

-- Create user in auth.users + ensure profiles row exists
CREATE OR REPLACE FUNCTION auth.create_standalone_user(
  p_email text,
  p_password text,
  p_meta jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  id uuid,
  email text,
  raw_user_meta_data jsonb,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_id uuid := gen_random_uuid();
  v_email text := lower(trim(p_email));
  v_full_name text;
  v_role text;
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'Email % sudah terdaftar', v_email;
  END IF;

  INSERT INTO auth.users (
    id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at
  ) VALUES (
    v_id,
    v_email,
    crypt(p_password, gen_salt('bf', 10)),
    now(),
    COALESCE(p_meta, '{}'::jsonb),
    now(),
    now()
  );

  v_full_name := COALESCE(NULLIF(p_meta->>'full_name', ''), split_part(v_email, '@', 1));
  v_role := COALESCE(NULLIF(p_meta->>'role', ''), 'staff_warehouse');

  INSERT INTO public.profiles (id, full_name, role, is_active)
  VALUES (v_id, v_full_name, v_role::public.user_role, true)
  ON CONFLICT (id) DO NOTHING;

  RETURN QUERY
  SELECT u.id, u.email, u.raw_user_meta_data, u.created_at
  FROM auth.users u
  WHERE u.id = v_id;
END;
$$;

-- Update email and/or password on auth.users
CREATE OR REPLACE FUNCTION auth.update_standalone_user(
  p_user_id uuid,
  p_email text DEFAULT NULL,
  p_password text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = auth, public, pg_temp
AS $$
BEGIN
  UPDATE auth.users
  SET email = COALESCE(NULLIF(lower(trim(p_email)), ''), email),
      encrypted_password = CASE
        WHEN p_password IS NOT NULL AND length(p_password) > 0
          THEN crypt(p_password, gen_salt('bf', 10))
        ELSE encrypted_password
      END,
      updated_at = now()
  WHERE id = p_user_id;

  RETURN FOUND;
END;
$$;

COMMIT;

-- =====================================================================
-- Gym Workout - Supabase RLS hardening + secrets copy table
-- Phase 2: run only AFTER the new code is deployed and verified.
-- =====================================================================
-- This file NEVER deletes data. It only:
--   1. creates a new table `user_secrets` (idempotent),
--   2. copies password / twoFactor* values into it (idempotent, originals stay),
--   3. replaces the old "allow everything" policies with deny-by-default ones
--      for the `anon` and `authenticated` roles.
--
-- Before running anything:
--   Supabase Dashboard -> Database -> Backups, and/or
--   pg_dump "$SUPABASE_DB_URL" -Fc -f gymworkout_before_rls.dump
--
-- IMPORTANT, read before step 3:
--   The web app talks to Supabase in two ways:
--     a) through /api/supabase on the server, with the SERVICE ROLE key
--        (this keeps working after RLS, service_role bypasses RLS), and
--     b) directly from the browser with the ANON key, but only when
--        VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are set at build time
--        (src/lib/supabaseService.ts, src/lib/storageService.ts).
--   If (b) is active, deny-by-default WILL break those screens.
--   Safe order: remove VITE_SUPABASE_* from Vercel, redeploy, confirm the app
--   still works (it falls back to the server proxy), and only then run step 3.
--
-- Re-runnable: every statement is IF NOT EXISTS / OR REPLACE / DROP POLICY IF EXISTS.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Secrets copy table (new home for hashes and 2FA material)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_secrets (
  user_id       TEXT PRIMARY KEY,
  username      TEXT,
  password_hash TEXT,
  two_factor_enabled      BOOLEAN DEFAULT FALSE,
  two_factor_secret       TEXT,
  two_factor_backup_codes JSONB,
  two_factor_created_at   TEXT,
  source        TEXT DEFAULT 'copy',
  copied_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.user_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_secrets FORCE ROW LEVEL SECURITY;

-- No client role may touch this table. Only the server (service_role) can.
DROP POLICY IF EXISTS "user_secrets deny anon" ON public.user_secrets;
CREATE POLICY "user_secrets deny anon" ON public.user_secrets
  FOR ALL TO anon USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "user_secrets deny authenticated" ON public.user_secrets;
CREATE POLICY "user_secrets deny authenticated" ON public.user_secrets
  FOR ALL TO authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON public.user_secrets FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. COPY (never move) the secrets out of user_accounts
--    ON CONFLICT DO UPDATE only fills rows that are still empty, so the
--    script can run many times without overwriting newer values.
-- ---------------------------------------------------------------------
INSERT INTO public.user_secrets (user_id, username, password_hash, two_factor_enabled, two_factor_secret, two_factor_backup_codes, two_factor_created_at, source)
SELECT
  ua.id,
  ua.username,
  ua.password,
  COALESCE(ua.two_factor_enabled, FALSE),
  ua.two_factor_secret,
  ua.two_factor_backup_codes,
  ua.two_factor_created_at,
  'copy_from_user_accounts'
FROM public.user_accounts ua
WHERE ua.password IS NOT NULL OR ua.two_factor_secret IS NOT NULL
ON CONFLICT (user_id) DO UPDATE
  SET password_hash = COALESCE(public.user_secrets.password_hash, EXCLUDED.password_hash),
      two_factor_secret = COALESCE(public.user_secrets.two_factor_secret, EXCLUDED.two_factor_secret),
      two_factor_backup_codes = COALESCE(public.user_secrets.two_factor_backup_codes, EXCLUDED.two_factor_backup_codes),
      two_factor_enabled = public.user_secrets.two_factor_enabled OR EXCLUDED.two_factor_enabled,
      updated_at = NOW();

-- ---------------------------------------------------------------------
-- 3. Deny-by-default for the client roles on every app table.
--    (service_role keeps full access: it is the server proxy.)
-- ---------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
  tables TEXT[] := ARRAY[
    'user_accounts', 'profiles', 'memories', 'date_plans', 'milestones',
    'letters', 'couple_questions', 'admin_settings', 'activity_logs',
    'workout_plans'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      -- Drop the old wide-open policies by name (safe if they do not exist).
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' access policy', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'Public access ' || t, t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'allow_all_' || t, t);
      -- Explicit deny for both client roles.
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' deny anon', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO anon USING (false) WITH CHECK (false)', t || ' deny anon', t);
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || ' deny authenticated', t);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (false) WITH CHECK (false)', t || ' deny authenticated', t);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END IF;
  END LOOP;
END $$;

-- Storage bucket `media-uploads` is intentionally left as-is: the browser uploads
-- to it directly, and tightening it needs a separate change to storageService.ts.

COMMIT;

-- =====================================================================
-- Verification (run after COMMIT, nothing is changed by these queries)
-- =====================================================================
-- How many accounts still carry a hash in the old table (they stay until you scrub):
--   SELECT count(*) FROM public.user_accounts WHERE password IS NOT NULL;
-- How many rows were copied:
--   SELECT count(*) FROM public.user_secrets;
-- Which policies remain on user_accounts:
--   SELECT policyname, roles, cmd FROM pg_policies WHERE tablename = 'user_accounts';

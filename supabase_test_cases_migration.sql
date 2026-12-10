-- Apply only to Supabase copy destinations that need the QA checklist.
BEGIN;
CREATE TABLE IF NOT EXISTS public.test_cases (
  id text PRIMARY KEY,
  area text,
  title text,
  steps text,
  expected text,
  title_ar text,
  steps_ar text,
  expected_ar text,
  activity_actions text[],
  priority text,
  status text,
  note text,
  created_at text,
  updated_by text,
  updated_at text,
  verified boolean,
  initialized boolean
);
ALTER TABLE public.test_cases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.test_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.test_cases TO service_role;
COMMIT;

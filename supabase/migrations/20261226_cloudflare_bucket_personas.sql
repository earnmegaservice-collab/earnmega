-- ============================================================================
-- Cloudflare Bucket Personas (`persona_kind = 'cf_bucket'`) Schema Support
-- Idempotent migration: safe to run multiple times.
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS persona_bucket TEXT DEFAULT NULL;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS persona_ai_provider TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_persona_kind_bucket
  ON public.profiles (persona_kind, persona_bucket)
  WHERE persona_kind IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_persona_seed_key
  ON public.profiles (persona_seed_key)
  WHERE persona_seed_key IS NOT NULL;

-- Ensure all persona portrait storage buckets are public so portraits load cleanly on horpal.com
UPDATE storage.buckets
SET public = true
WHERE id IN ('white-women', 'black-girls', 'white-men', 'black-boys', 'black-men')
  AND public IS DISTINCT FROM true;

NOTIFY pgrst, 'reload schema';

-- =====================================================================================
-- HORPAL EXPLORE SEARCH, DISCOVERY INDEXES & SAFE-SPACE POLISH
-- 100% idempotent: safe to run multiple times in the Supabase SQL Editor.
-- =====================================================================================

-- 1. Enable trigram extension for fast case-insensitive substring search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Fast search & discovery indexes on public.profiles
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (lower(username));

CREATE INDEX IF NOT EXISTS idx_profiles_full_name_lower
  ON public.profiles (lower(full_name));

CREATE INDEX IF NOT EXISTS idx_profiles_username_trgm
  ON public.profiles USING gin (lower(username) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_profiles_full_name_trgm
  ON public.profiles USING gin (lower(full_name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_profiles_safespace_discovery
  ON public.profiles (age_tier, gender, persona_kind, persona_is_ready);

CREATE INDEX IF NOT EXISTS idx_profiles_last_seen_at
  ON public.profiles (last_seen_at DESC);

-- 3. Refresh age_tier from authoritative date_of_birth (strictly 13-17 teen, 18+ adult)
UPDATE public.profiles
SET age_tier = public.compute_age_tier(date_of_birth)
WHERE date_of_birth IS NOT NULL
  AND age_tier IS DISTINCT FROM public.compute_age_tier(date_of_birth);

-- 4. Sync preferred_age_min / preferred_age_max with legacy min_age / max_age
--    Clamping teen strictly to 13..17 and adult to 18..80 (default 18..45 if null)
UPDATE public.profiles
SET
  preferred_age_min = CASE
    WHEN age_tier = 'teen' THEN LEAST(17, GREATEST(13, COALESCE(preferred_age_min, min_age, 13)))
    WHEN age_tier = 'adult' THEN LEAST(80, GREATEST(18, COALESCE(preferred_age_min, min_age, 18)))
    ELSE COALESCE(preferred_age_min, min_age, 18)
  END,
  preferred_age_max = CASE
    WHEN age_tier = 'teen' THEN LEAST(17, GREATEST(13, COALESCE(preferred_age_max, max_age, 17)))
    WHEN age_tier = 'adult' THEN LEAST(80, GREATEST(18, COALESCE(preferred_age_max, max_age, 45)))
    ELSE COALESCE(preferred_age_max, max_age, 45)
  END
WHERE preferred_age_min IS NULL
   OR preferred_age_max IS NULL
   OR (age_tier = 'teen' AND (preferred_age_min < 13 OR preferred_age_max > 17))
   OR (age_tier = 'adult' AND (preferred_age_min < 18 OR preferred_age_max > 80));

-- Ensure preferred_age_max >= preferred_age_min
UPDATE public.profiles
SET
  preferred_age_min = CASE WHEN age_tier = 'teen' THEN 13 ELSE 18 END,
  preferred_age_max = CASE WHEN age_tier = 'teen' THEN 17 ELSE 45 END
WHERE preferred_age_max < preferred_age_min;

-- Mirror back to legacy min_age / max_age columns where present
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'min_age'
  ) THEN
    UPDATE public.profiles
    SET min_age = preferred_age_min
    WHERE preferred_age_min IS NOT NULL AND min_age IS DISTINCT FROM preferred_age_min;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'max_age'
  ) THEN
    UPDATE public.profiles
    SET max_age = preferred_age_max
    WHERE preferred_age_max IS NOT NULL AND max_age IS DISTINCT FROM preferred_age_max;
  END IF;
END $$;

-- 5. Backfill profile_photos from valid avatar_url where profile_photos is null or empty
UPDATE public.profiles
SET profile_photos = jsonb_build_array(trim(avatar_url))
WHERE (profile_photos IS NULL OR profile_photos = '[]'::jsonb)
  AND avatar_url IS NOT NULL
  AND trim(avatar_url) ~ '^https?://';

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

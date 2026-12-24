-- =====================================================================================
-- PILLAR 1 (GLOBAL CHAT) — SAFE-SPACE ONBOARDING, AUTO GEO, 6-PHOTO SYNC, FACE VERIFICATION,
-- COIN-GATED LOCATION FIND & ADMIN COUNTRY VISIBILITY
--
-- 100% idempotent: safe to run many times in the Supabase SQL Editor.
-- RUN THIS BEFORE deploying the matching application code.
--
-- Pillar isolation is NOT touched: no entitlement column (has_paid_global_chat, has_paid_pillar2,
-- has_paid_pillar3, *_paystack_ref ...) is read-modified here, and the existing
-- trg_enforce_profiles_entitlement_integrity trigger is left exactly as-is.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROFILES: new columns (existing columns are reused, never duplicated)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles
  -- Identity & age tier
  ADD COLUMN IF NOT EXISTS gender TEXT,
  ADD COLUMN IF NOT EXISTS date_of_birth DATE,
  ADD COLUMN IF NOT EXISTS age_tier TEXT,
  -- Auto-detected, read-only location (never user-typed)
  ADD COLUMN IF NOT EXISTS country_code TEXT,
  ADD COLUMN IF NOT EXISTS country_name TEXT,
  ADD COLUMN IF NOT EXISTS region_name TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS region_group TEXT,
  ADD COLUMN IF NOT EXISTS location_source TEXT DEFAULT 'ip_auto',
  ADD COLUMN IF NOT EXISTS location_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS location_timezone_mismatch BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS allow_location_find BOOLEAN DEFAULT TRUE,
  -- 6-photo unified source of truth
  ADD COLUMN IF NOT EXISTS profile_photos JSONB DEFAULT '[]'::jsonb,
  -- Discovery preferences
  ADD COLUMN IF NOT EXISTS preferred_gender TEXT DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS preferred_age_min INT DEFAULT 18,
  ADD COLUMN IF NOT EXISTS preferred_age_max INT DEFAULT 45,
  ADD COLUMN IF NOT EXISTS preferred_region_scope TEXT DEFAULT 'country_first',
  -- Onboarding & facial verification
  ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_face_verified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS face_verification_status TEXT DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS face_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS face_verification_selfie_path TEXT;

-- Legacy & onboarding columns that existing code already reads/writes (no-ops when they already exist,
-- so the app never fails on PGRST204 / missing column and the photo mirror below is always valid).
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS username TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS location TEXT,
  ADD COLUMN IF NOT EXISTS min_age INT DEFAULT 18,
  ADD COLUMN IF NOT EXISTS max_age INT DEFAULT 45,
  ADD COLUMN IF NOT EXISTS "publicImages" JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS profile_images JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS prompt_1_q TEXT,
  ADD COLUMN IF NOT EXISTS prompt_1_a TEXT,
  ADD COLUMN IF NOT EXISTS prompt_2_q TEXT,
  ADD COLUMN IF NOT EXISTS prompt_2_a TEXT,
  ADD COLUMN IF NOT EXISTS prompt_3_q TEXT,
  ADD COLUMN IF NOT EXISTS prompt_3_a TEXT,
  ADD COLUMN IF NOT EXISTS interests TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS intent TEXT,
  ADD COLUMN IF NOT EXISTS looking_for TEXT,
  ADD COLUMN IF NOT EXISTS vibe TEXT,
  ADD COLUMN IF NOT EXISTS zodiac_sign TEXT,
  ADD COLUMN IF NOT EXISTS zodiac TEXT,
  ADD COLUMN IF NOT EXISTS education_level TEXT,
  ADD COLUMN IF NOT EXISTS education TEXT,
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS job TEXT,
  ADD COLUMN IF NOT EXISTS hobbies TEXT,
  ADD COLUMN IF NOT EXISTS communication_style TEXT,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_banned BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ghost_mode BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS coins INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS coin_balance INT DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_location_active BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS live_neighborhood TEXT,
  ADD COLUMN IF NOT EXISTS live_city TEXT,
  ADD COLUMN IF NOT EXISTS live_country TEXT,
  ADD COLUMN IF NOT EXISTS location_city TEXT,
  ADD COLUMN IF NOT EXISTS location_country TEXT,
  ADD COLUMN IF NOT EXISTS "liveLocation" TEXT;

-- -------------------------------------------------------------------------------------
-- 2. CONVERT ANY LEGACY ENUMS TO TEXT, DROP OLD CHECK CONSTRAINTS,
--    NORMALISE LEGACY VALUES, THEN ADD CANONICAL CHECK CONSTRAINTS
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_col TEXT;
BEGIN
  -- 2a. Convert any USER-DEFINED (enum) columns among safe-space columns to TEXT
  FOR v_col IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND data_type = 'USER-DEFINED'
      AND column_name IN (
        'gender', 'age_tier', 'preferred_gender', 'preferred_region_scope',
        'region_group', 'location_source', 'face_verification_status'
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE public.profiles ALTER COLUMN %1$I TYPE TEXT USING %1$I::text',
      v_col
    );
  END LOOP;

  -- 2b. Drop ANY pre-existing CHECK constraint attached to those 7 columns
  --     (catches legacy names like profiles_gender_check that reject ''other'')
  FOR r IN
    SELECT DISTINCT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'profiles'
      AND c.contype = 'c'
      AND a.attname IN (
        'gender', 'age_tier', 'preferred_gender', 'preferred_region_scope',
        'region_group', 'location_source', 'face_verification_status'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

UPDATE public.profiles
SET gender = CASE lower(trim(gender))
  WHEN 'female' THEN 'female' WHEN 'woman' THEN 'female' WHEN 'f' THEN 'female' WHEN 'girl' THEN 'female'
  WHEN 'male'   THEN 'male'   WHEN 'man'   THEN 'male'   WHEN 'm' THEN 'male'   WHEN 'boy'  THEN 'male'
  ELSE 'other'
END
WHERE gender IS NOT NULL AND trim(gender) <> '' AND gender NOT IN ('female', 'male', 'other');

UPDATE public.profiles SET gender = NULL WHERE gender IS NOT NULL AND trim(gender) = '';

UPDATE public.profiles SET preferred_gender = 'all'
WHERE preferred_gender IS NULL OR preferred_gender NOT IN ('female', 'male', 'all');

UPDATE public.profiles SET preferred_region_scope = 'country_first'
WHERE preferred_region_scope IS NULL
   OR preferred_region_scope NOT IN ('country_only', 'country_first', 'region', 'worldwide');

UPDATE public.profiles SET location_source = 'ip_auto'
WHERE location_source IS NULL OR location_source NOT IN ('ip_auto', 'gps_verified');

UPDATE public.profiles SET face_verification_status = 'unverified'
WHERE face_verification_status IS NULL
   OR face_verification_status NOT IN ('unverified', 'verified', 'pending_review', 'rejected');

UPDATE public.profiles SET age_tier = NULL
WHERE age_tier IS NOT NULL AND age_tier NOT IN ('teen', 'adult');

UPDATE public.profiles SET region_group = NULL
WHERE region_group IS NOT NULL AND region_group NOT IN (
  'west_africa', 'east_africa', 'southern_africa', 'north_africa', 'central_africa',
  'europe', 'north_america', 'south_america', 'asia', 'oceania', 'middle_east'
);

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_gender_chk
    CHECK (gender IS NULL OR gender IN ('female', 'male', 'other')),
  ADD CONSTRAINT profiles_age_tier_chk
    CHECK (age_tier IS NULL OR age_tier IN ('teen', 'adult')),
  ADD CONSTRAINT profiles_preferred_gender_chk
    CHECK (preferred_gender IN ('female', 'male', 'all')),
  ADD CONSTRAINT profiles_preferred_region_scope_chk
    CHECK (preferred_region_scope IN ('country_only', 'country_first', 'region', 'worldwide')),
  ADD CONSTRAINT profiles_region_group_chk
    CHECK (region_group IS NULL OR region_group IN (
      'west_africa', 'east_africa', 'southern_africa', 'north_africa', 'central_africa',
      'europe', 'north_america', 'south_america', 'asia', 'oceania', 'middle_east')),
  ADD CONSTRAINT profiles_location_source_chk
    CHECK (location_source IS NULL OR location_source IN ('ip_auto', 'gps_verified')),
  ADD CONSTRAINT profiles_face_status_chk
    CHECK (face_verification_status IN ('unverified', 'verified', 'pending_review', 'rejected'));

-- -------------------------------------------------------------------------------------
-- 3. BACKFILL profile_photos FROM WHICHEVER LEGACY PHOTO COLUMN EXISTS
--    ("publicImages" and/or profile_images, text[] or jsonb — to_jsonb() handles both)
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  col TEXT;
BEGIN
  FOR col IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name IN ('publicImages', 'profile_images')
  LOOP
    EXECUTE format(
      'UPDATE public.profiles
          SET profile_photos = to_jsonb(%1$I)
        WHERE (profile_photos IS NULL OR profile_photos = ''[]''::jsonb)
          AND %1$I IS NOT NULL
          AND jsonb_typeof(to_jsonb(%1$I)) = ''array''
          AND to_jsonb(%1$I) <> ''[]''::jsonb',
      col
    );
  END LOOP;
END $$;

-- Privacy clean-up: the old client-side radar stored raw GPS coordinates and a fabricated
-- "Accra, Ghana" fallback in a world-readable table. Those values are unverified and no longer
-- used anywhere, so remove them (coarse, server-verified country/city live in the new columns).
UPDATE public.profiles
SET latitude = NULL,
    longitude = NULL,
    live_neighborhood = NULL,
    live_city = NULL,
    live_country = NULL,
    location_city = NULL,
    location_country = NULL,
    "liveLocation" = NULL
WHERE latitude IS NOT NULL
   OR longitude IS NOT NULL
   OR live_neighborhood IS NOT NULL
   OR live_city IS NOT NULL
   OR live_country IS NOT NULL
   OR location_city IS NOT NULL
   OR location_country IS NOT NULL
   OR "liveLocation" IS NOT NULL;

-- -------------------------------------------------------------------------------------
-- 4. AGE-TIER HELPERS
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_age_tier(p_dob DATE)
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN p_dob IS NULL THEN NULL
    WHEN date_part('year', age(current_date, p_dob)) >= 18 THEN 'adult'
    WHEN date_part('year', age(current_date, p_dob)) >= 13 THEN 'teen'
    ELSE NULL
  END;
$$;

-- Teens turn 18: keep the stored (indexed) tier fresh. Safe to call any time / from cron.
CREATE OR REPLACE FUNCTION public.refresh_age_tiers()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.profiles
     SET age_tier = public.compute_age_tier(date_of_birth)
   WHERE date_of_birth IS NOT NULL
     AND age_tier IS DISTINCT FROM public.compute_age_tier(date_of_birth);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.refresh_age_tiers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_age_tiers() TO service_role;

-- Optional nightly refresh when pg_cron is available (silently skipped otherwise)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'horpal_refresh_age_tiers';
    PERFORM cron.schedule('horpal_refresh_age_tiers', '5 0 * * *', 'SELECT public.refresh_age_tiers();');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;

-- -------------------------------------------------------------------------------------
-- 5. PROFILES SAFETY-INTEGRITY TRIGGER
--    * Clients (anon/authenticated) can NEVER write DOB, age tier, geo, face-verification or
--      onboarding-completion columns — only verified server handlers (service role) can.
--    * DOB is immutable once set (even for server handlers, except postgres/admin SQL).
--    * age_tier is always derived from date_of_birth.
--    * Teens: Location Find forced OFF and city/region never stored.
--    * Discovery age range is clamped to the user's own safe age tier.
--    * profile_photos is validated (<= 6 string URLs) and avatar_url mirrors profile_photos[0].
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profiles_safe_space_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_client BOOLEAN := current_user IN ('anon', 'authenticated');
  v_photos JSONB;
BEGIN
  IF v_client THEN
    IF TG_OP = 'INSERT' THEN
      NEW.date_of_birth := NULL;
      NEW.age_tier := NULL;
      NEW.country_code := NULL;
      NEW.country_name := NULL;
      NEW.region_name := NULL;
      NEW.city := NULL;
      NEW.region_group := NULL;
      NEW.location_source := 'ip_auto';
      NEW.location_updated_at := NULL;
      NEW.location_timezone_mismatch := FALSE;
      NEW.is_face_verified := FALSE;
      NEW.face_verification_status := 'unverified';
      NEW.face_verified_at := NULL;
      NEW.face_verification_selfie_path := NULL;
      NEW.onboarding_completed := FALSE;
    ELSIF TG_OP = 'UPDATE' THEN
      IF (
        NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth OR
        NEW.age_tier IS DISTINCT FROM OLD.age_tier OR
        NEW.country_code IS DISTINCT FROM OLD.country_code OR
        NEW.country_name IS DISTINCT FROM OLD.country_name OR
        NEW.region_name IS DISTINCT FROM OLD.region_name OR
        NEW.city IS DISTINCT FROM OLD.city OR
        NEW.region_group IS DISTINCT FROM OLD.region_group OR
        NEW.location_source IS DISTINCT FROM OLD.location_source OR
        NEW.location_updated_at IS DISTINCT FROM OLD.location_updated_at OR
        NEW.location_timezone_mismatch IS DISTINCT FROM OLD.location_timezone_mismatch OR
        NEW.is_face_verified IS DISTINCT FROM OLD.is_face_verified OR
        NEW.face_verification_status IS DISTINCT FROM OLD.face_verification_status OR
        NEW.face_verified_at IS DISTINCT FROM OLD.face_verified_at OR
        NEW.face_verification_selfie_path IS DISTINCT FROM OLD.face_verification_selfie_path OR
        NEW.onboarding_completed IS DISTINCT FROM OLD.onboarding_completed
      ) THEN
        RAISE EXCEPTION 'Forbidden: date of birth, detected location, verification and onboarding status can only be set by verified server handlers.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- DOB is locked once set (only postgres / SQL-editor / supabase_admin may correct it)
  IF TG_OP = 'UPDATE'
     AND OLD.date_of_birth IS NOT NULL
     AND NEW.date_of_birth IS DISTINCT FROM OLD.date_of_birth
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Forbidden: date of birth is locked after onboarding.' USING ERRCODE = '42501';
  END IF;

  -- Age tier is ALWAYS derived from the DOB
  IF NEW.date_of_birth IS NOT NULL THEN
    NEW.age_tier := public.compute_age_tier(NEW.date_of_birth);
  END IF;

  -- Teens: no Location Find, no stored city / region
  IF NEW.age_tier = 'teen' THEN
    NEW.allow_location_find := FALSE;
    NEW.city := NULL;
    NEW.region_name := NULL;
  END IF;
  -- Adults who switch Location Find off: no stored city / region either
  IF NEW.allow_location_find IS NOT TRUE THEN
    NEW.city := NULL;
    NEW.region_name := NULL;
  END IF;

  -- Discovery preferences clamped to the user's own safe tier
  IF NEW.preferred_gender IS NULL OR NEW.preferred_gender NOT IN ('female', 'male', 'all') THEN
    NEW.preferred_gender := 'all';
  END IF;
  IF NEW.preferred_region_scope IS NULL
     OR NEW.preferred_region_scope NOT IN ('country_only', 'country_first', 'region', 'worldwide') THEN
    NEW.preferred_region_scope := 'country_first';
  END IF;
  IF NEW.age_tier = 'teen' THEN
    NEW.preferred_age_min := CASE WHEN NEW.preferred_age_min BETWEEN 13 AND 17 THEN NEW.preferred_age_min ELSE 13 END;
    NEW.preferred_age_max := CASE WHEN NEW.preferred_age_max BETWEEN 13 AND 17 THEN NEW.preferred_age_max ELSE 17 END;
    IF NEW.preferred_age_max < NEW.preferred_age_min THEN
      NEW.preferred_age_min := 13;
      NEW.preferred_age_max := 17;
    END IF;
  ELSIF NEW.age_tier = 'adult' THEN
    NEW.preferred_age_min := LEAST(65, GREATEST(18, COALESCE(NEW.preferred_age_min, 18)));
    NEW.preferred_age_max := LEAST(65, GREATEST(18, COALESCE(NEW.preferred_age_max, 45)));
    IF NEW.preferred_age_max < NEW.preferred_age_min THEN
      NEW.preferred_age_max := NEW.preferred_age_min;
    END IF;
  END IF;

  -- 6-photo source of truth
  IF NEW.profile_photos IS NULL OR jsonb_typeof(NEW.profile_photos) <> 'array' THEN
    NEW.profile_photos := '[]'::jsonb;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.profile_photos IS DISTINCT FROM OLD.profile_photos THEN
    SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb)
      INTO v_photos
      FROM (
        SELECT e, ord
          FROM jsonb_array_elements(NEW.profile_photos) WITH ORDINALITY AS t(e, ord)
         WHERE jsonb_typeof(e) = 'string' AND length(e #>> '{}') > 0
         ORDER BY ord
         LIMIT 6
      ) s;
    NEW.profile_photos := v_photos;
    IF jsonb_array_length(v_photos) > 0 THEN
      NEW.avatar_url := v_photos ->> 0;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.avatar_url := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_profiles_safe_space_integrity ON public.profiles;
CREATE TRIGGER trg_enforce_profiles_safe_space_integrity
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_profiles_safe_space_integrity();

-- Seed age_tier for rows that already have a DOB (no-op on a fresh column)
UPDATE public.profiles
   SET age_tier = public.compute_age_tier(date_of_birth)
 WHERE date_of_birth IS NOT NULL
   AND age_tier IS DISTINCT FROM public.compute_age_tier(date_of_birth);

-- -------------------------------------------------------------------------------------
-- 6. NEW TABLES
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.location_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_id UUID NOT NULL,
  target_id UUID NOT NULL,
  coins_spent INT NOT NULL,
  revealed_country TEXT,
  revealed_region TEXT,
  revealed_city TEXT,
  unlocked_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (viewer_id, target_id)
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL,
  blocked_id UUID NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS public.safety_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL,
  reported_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT DEFAULT 'open',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.location_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safety_reports ENABLE ROW LEVEL SECURITY;

-- location_unlocks: viewers can read ONLY their own unlocks; rows are written solely by the
-- atomic server RPC below (service role), never by clients.
DROP POLICY IF EXISTS "viewers read own location unlocks" ON public.location_unlocks;
CREATE POLICY "viewers read own location unlocks"
  ON public.location_unlocks FOR SELECT TO authenticated
  USING (auth.uid() = viewer_id);

-- user_blocks
DROP POLICY IF EXISTS "users read own blocks" ON public.user_blocks;
CREATE POLICY "users read own blocks"
  ON public.user_blocks FOR SELECT TO authenticated
  USING (auth.uid() = blocker_id OR auth.uid() = blocked_id);
DROP POLICY IF EXISTS "users create own blocks" ON public.user_blocks;
CREATE POLICY "users create own blocks"
  ON public.user_blocks FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = blocker_id AND blocker_id <> blocked_id);
DROP POLICY IF EXISTS "users remove own blocks" ON public.user_blocks;
CREATE POLICY "users remove own blocks"
  ON public.user_blocks FOR DELETE TO authenticated
  USING (auth.uid() = blocker_id);

-- safety_reports: reporters can file + read their own; admins use the service role
DROP POLICY IF EXISTS "users file own safety reports" ON public.safety_reports;
CREATE POLICY "users file own safety reports"
  ON public.safety_reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id AND reporter_id <> reported_id);
DROP POLICY IF EXISTS "users read own safety reports" ON public.safety_reports;
CREATE POLICY "users read own safety reports"
  ON public.safety_reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id);

GRANT SELECT ON public.location_unlocks TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_blocks TO authenticated;
GRANT SELECT, INSERT ON public.safety_reports TO authenticated;
GRANT ALL ON public.location_unlocks, public.user_blocks, public.safety_reports TO service_role;

-- -------------------------------------------------------------------------------------
-- 7. INDEXES FOR EXPLORE + ADMIN
-- -------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_age_tier_gender_country ON public.profiles (age_tier, gender, country_code);
CREATE INDEX IF NOT EXISTS idx_profiles_region_group ON public.profiles (region_group);
CREATE INDEX IF NOT EXISTS idx_profiles_onboarding_suspended ON public.profiles (onboarding_completed, is_suspended);
CREATE INDEX IF NOT EXISTS idx_profiles_country_code ON public.profiles (country_code);
CREATE INDEX IF NOT EXISTS idx_location_unlocks_viewer ON public.location_unlocks (viewer_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocker ON public.user_blocks (blocker_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON public.user_blocks (blocked_id);
CREATE INDEX IF NOT EXISTS idx_safety_reports_status_created ON public.safety_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reported ON public.safety_reports (reported_id);

-- -------------------------------------------------------------------------------------
-- 8. ATOMIC COIN-GATED LOCATION UNLOCK (service role only)
--    One transaction: re-use an existing unlock (no re-charge) OR lock viewer row, verify balance,
--    deduct, record unlock. Never charges on failure; never double-charges on races.
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.unlock_location_atomic(
  p_viewer UUID,
  p_target UUID,
  p_cost INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewer public.profiles%ROWTYPE;
  v_target public.profiles%ROWTYPE;
  v_existing public.location_unlocks%ROWTYPE;
  v_balance INT;
  v_new_balance INT;
BEGIN
  IF p_viewer IS NULL OR p_target IS NULL OR p_viewer = p_target OR p_cost IS NULL OR p_cost < 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'BAD_REQUEST');
  END IF;

  -- Serialise every unlock attempt of this viewer (prevents double charge races)
  SELECT * INTO v_viewer FROM public.profiles WHERE id = p_viewer FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VIEWER_NOT_FOUND');
  END IF;

  SELECT * INTO v_existing FROM public.location_unlocks WHERE viewer_id = p_viewer AND target_id = p_target;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true, 'already_unlocked', true, 'charged', 0,
      'country', v_existing.revealed_country, 'region', v_existing.revealed_region, 'city', v_existing.revealed_city
    );
  END IF;

  SELECT * INTO v_target FROM public.profiles WHERE id = p_target;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'TARGET_NOT_FOUND');
  END IF;

  -- Defence in depth (the API route performs the same checks with friendlier messages)
  IF public.compute_age_tier(v_viewer.date_of_birth) IS DISTINCT FROM 'adult'
     OR public.compute_age_tier(v_target.date_of_birth) IS DISTINCT FROM 'adult' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'MINOR_BLOCKED');
  END IF;
  IF v_target.allow_location_find IS NOT TRUE
     OR (COALESCE(NULLIF(trim(v_target.city), ''), NULLIF(trim(v_target.region_name), '')) IS NULL) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LOCATION_UNAVAILABLE');
  END IF;

  v_balance := CASE WHEN COALESCE(v_viewer.coins, 0) > 0 THEN v_viewer.coins ELSE COALESCE(v_viewer.coin_balance, 0) END;
  IF v_balance < p_cost THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INSUFFICIENT_COINS', 'balance', v_balance, 'required', p_cost);
  END IF;

  v_new_balance := v_balance - p_cost;
  UPDATE public.profiles SET coins = v_new_balance, coin_balance = v_new_balance WHERE id = p_viewer;

  INSERT INTO public.location_unlocks (viewer_id, target_id, coins_spent, revealed_country, revealed_region, revealed_city)
  VALUES (p_viewer, p_target, p_cost, v_target.country_name, v_target.region_name, v_target.city);

  RETURN jsonb_build_object(
    'ok', true, 'already_unlocked', false, 'charged', p_cost, 'balance', v_new_balance,
    'country', v_target.country_name, 'region', v_target.region_name, 'city', v_target.city
  );
END;
$$;
REVOKE ALL ON FUNCTION public.unlock_location_atomic(UUID, UUID, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unlock_location_atomic(UUID, UUID, INT) TO service_role;

-- -------------------------------------------------------------------------------------
-- 9. SAFE-SPACE WALL FOR CONNECT / DM / CALLS (database-level backstop, HTTP 403 via 42501)
--    Applies only to direct client calls (anon / authenticated JWTs). Service-role handlers,
--    admin SQL and AI / support bots are exempt.
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_pillar1_safe_space_pair(p_a UUID, p_b UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT := COALESCE(
    NULLIF(current_setting('request.jwt.claim.role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
  a public.profiles%ROWTYPE;
  b public.profiles%ROWTYPE;
  v_tier_a TEXT;
  v_tier_b TEXT;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RETURN;
  END IF;
  IF p_a IS NULL OR p_b IS NULL OR p_a = p_b THEN
    RETURN;
  END IF;
  -- Platform bots
  IF p_a IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
     OR p_b IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002') THEN
    RETURN;
  END IF;

  SELECT * INTO a FROM public.profiles WHERE id = p_a;
  SELECT * INTO b FROM public.profiles WHERE id = p_b;
  IF NOT FOUND OR a.id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Safe-Space target not found.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(a.is_bot, FALSE) OR COALESCE(b.is_bot, FALSE) THEN
    RETURN;
  END IF;

  IF NOT (COALESCE(a.has_paid_global_chat, FALSE) AND COALESCE(b.has_paid_global_chat, FALSE)) THEN
    RAISE EXCEPTION 'Forbidden: Global Chat is only available between active Pillar 1 members.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(a.is_suspended, FALSE) OR COALESCE(b.is_suspended, FALSE) THEN
    RAISE EXCEPTION 'Forbidden: account suspended.' USING ERRCODE = '42501';
  END IF;

  v_tier_a := public.compute_age_tier(a.date_of_birth);
  v_tier_b := public.compute_age_tier(b.date_of_birth);
  IF v_tier_a IS NULL OR v_tier_b IS NULL OR v_tier_a <> v_tier_b THEN
    RAISE EXCEPTION 'Forbidden: Safe-Space rule — teens (13-17) and adults (18+) cannot connect, message or call each other.' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_blocks
     WHERE (blocker_id = p_a AND blocked_id = p_b) OR (blocker_id = p_b AND blocked_id = p_a)
  ) THEN
    RAISE EXCEPTION 'Forbidden: one of these users has blocked the other.' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_pillar1_safe_space_pair(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_pillar1_safe_space_pair(UUID, UUID) TO service_role, postgres;

CREATE OR REPLACE FUNCTION public.trg_safe_space_chat_requests()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.assert_pillar1_safe_space_pair(NEW.sender_id, NEW.receiver_id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_safe_space_messages()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.receiver_id IS NOT NULL THEN
    PERFORM public.assert_pillar1_safe_space_pair(NEW.sender_id, NEW.receiver_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_safe_space_call_sessions()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.receiver_id IS NOT NULL AND COALESCE(NEW.is_group, FALSE) = FALSE THEN
    PERFORM public.assert_pillar1_safe_space_pair(NEW.caller_id, NEW.receiver_id);
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.chat_requests') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_safe_space_chat_requests ON public.chat_requests;
    CREATE TRIGGER trg_safe_space_chat_requests
      BEFORE INSERT ON public.chat_requests
      FOR EACH ROW EXECUTE FUNCTION public.trg_safe_space_chat_requests();
  END IF;
  IF to_regclass('public.messages') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_safe_space_messages ON public.messages;
    CREATE TRIGGER trg_safe_space_messages
      BEFORE INSERT ON public.messages
      FOR EACH ROW EXECUTE FUNCTION public.trg_safe_space_messages();
  END IF;
  IF to_regclass('public.call_sessions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_safe_space_call_sessions ON public.call_sessions;
    CREATE TRIGGER trg_safe_space_call_sessions
      BEFORE INSERT ON public.call_sessions
      FOR EACH ROW EXECUTE FUNCTION public.trg_safe_space_call_sessions();
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 10. STORAGE: public `profile-photos` (owner-only writes) + PRIVATE `face-verifications`
-- -------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos', 'profile-photos', TRUE, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = TRUE,
      file_size_limit = 5242880,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png'];

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('face-verifications', 'face-verifications', FALSE, 3145728, ARRAY['image/webp', 'image/jpeg'])
ON CONFLICT (id) DO UPDATE
  SET public = FALSE,
      file_size_limit = 3145728,
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg'];

DROP POLICY IF EXISTS "profile_photos_public_read" ON storage.objects;
CREATE POLICY "profile_photos_public_read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'profile-photos');

DROP POLICY IF EXISTS "profile_photos_owner_insert" ON storage.objects;
CREATE POLICY "profile_photos_owner_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "profile_photos_owner_update" ON storage.objects;
CREATE POLICY "profile_photos_owner_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "profile_photos_owner_delete" ON storage.objects;
CREATE POLICY "profile_photos_owner_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'profile-photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- face-verifications: intentionally NO client policies. Selfies are written and read only by the
-- server (service role) and reviewed by admins through short-lived signed URLs.

-- -------------------------------------------------------------------------------------
-- 11. PROFILES RLS POLICIES & SERVICE ROLE GRANTS (idempotent safety net)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'profiles_public_read'
  ) THEN
    CREATE POLICY "profiles_public_read"
      ON public.profiles FOR SELECT
      USING (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'profiles_owner_insert'
  ) THEN
    CREATE POLICY "profiles_owner_insert"
      ON public.profiles FOR INSERT TO authenticated
      WITH CHECK (auth.uid() = id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'profiles_owner_update'
  ) THEN
    CREATE POLICY "profiles_owner_update"
      ON public.profiles FOR UPDATE TO authenticated
      USING (auth.uid() = id)
      WITH CHECK (auth.uid() = id);
  END IF;
END $$;

GRANT ALL ON public.profiles TO service_role;

-- -------------------------------------------------------------------------------------
-- 12. PostgREST schema cache reload
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

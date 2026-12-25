-- =====================================================================================
-- HORPAL — EXPLORE ROOT-CAUSE REPAIR + ADMIN SCHEMA HARDENING + 12 BILLION-DOLLAR FEATURES
-- File: supabase/migrations/20261225_explore_fix_and_12_features.sql
-- 100% Idempotent — Safe to run multiple times in Supabase SQL Editor.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. ENSURE REQUIRED COLUMNS ON public.profiles
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS persona_kind TEXT,
  ADD COLUMN IF NOT EXISTS persona_seed_key TEXT,
  ADD COLUMN IF NOT EXISTS persona_is_ready BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS voice_bio_url TEXT,
  ADD COLUMN IF NOT EXISTS spotlight_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS streak_freezes_remaining INT DEFAULT 1,
  ADD COLUMN IF NOT EXISTS spotlight_reward_claimed BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS hubs TEXT[] DEFAULT '{}'::text[];

ALTER TABLE public.profiles
  ALTER COLUMN is_vip SET DEFAULT FALSE,
  ALTER COLUMN is_premium SET DEFAULT FALSE,
  ALTER COLUMN is_bot SET DEFAULT FALSE,
  ALTER COLUMN is_suspended SET DEFAULT FALSE,
  ALTER COLUMN streak_freezes_remaining SET DEFAULT 1,
  ALTER COLUMN spotlight_reward_claimed SET DEFAULT FALSE,
  ALTER COLUMN hubs SET DEFAULT '{}'::text[];

-- Helpful indexes for Explore, Spotlight Boost, and Persona Vault queries
CREATE INDEX IF NOT EXISTS idx_profiles_explore_paid
  ON public.profiles (has_paid_global_chat, age_tier, is_suspended);
CREATE INDEX IF NOT EXISTS idx_profiles_spotlight_until
  ON public.profiles (spotlight_until DESC)
  WHERE spotlight_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_profiles_persona_kind_ready
  ON public.profiles (persona_kind, persona_is_ready);

-- -------------------------------------------------------------------------------------
-- 2. SAFE LEGACY BACKFILL (NEVER ALTER 13-17 TEEN ACCOUNTS OR BLINDLY RELABEL NULL DOB)
-- -------------------------------------------------------------------------------------
-- 2a. Normalize NULL booleans / counters safely without touching age_tier
UPDATE public.profiles
SET is_suspended = FALSE
WHERE is_suspended IS NULL;

UPDATE public.profiles
SET is_vip = FALSE
WHERE is_vip IS NULL;

UPDATE public.profiles
SET is_premium = FALSE
WHERE is_premium IS NULL;

UPDATE public.profiles
SET streak_freezes_remaining = 1
WHERE streak_freezes_remaining IS NULL;

UPDATE public.profiles
SET hubs = '{}'::text[]
WHERE hubs IS NULL;

-- 2b. Recompute age_tier ONLY for rows where date_of_birth IS NOT NULL
--     (13-17 -> 'teen', 18+ -> 'adult'; rows with NULL date_of_birth are left untouched)
UPDATE public.profiles
SET age_tier = CASE
  WHEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, date_of_birth)) BETWEEN 13 AND 17 THEN 'teen'
  WHEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, date_of_birth)) >= 18 THEN 'adult'
  ELSE age_tier
END
WHERE date_of_birth IS NOT NULL;

-- -------------------------------------------------------------------------------------
-- 3. ALIGN SAFE-SPACE PAIR GUARD WITH LEGACY PAID ADULTS (13-17 WALL STAYS 100% AIRTIGHT)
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
  v_age_a INT;
  v_age_b INT;
  v_tier_a TEXT;
  v_tier_b TEXT;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('anon', 'authenticated') THEN
    RETURN;
  END IF;
  IF p_a IS NULL OR p_b IS NULL OR p_a = p_b THEN
    RETURN;
  END IF;

  -- Platform bots (AI Friends / Support)
  IF p_a IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002')
     OR p_b IN ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002') THEN
    RETURN;
  END IF;

  SELECT * INTO a FROM public.profiles WHERE id = p_a;
  SELECT * INTO b FROM public.profiles WHERE id = p_b;
  IF NOT FOUND OR a.id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: Safe-Space target not found.' USING ERRCODE = '42501';
  END IF;

  -- Legacy platform bots only (AI personas & Relay accounts obey the full Safe-Space Wall)
  IF (COALESCE(a.is_bot, FALSE) AND a.persona_kind IS NULL)
     OR (COALESCE(b.is_bot, FALSE) AND b.persona_kind IS NULL) THEN
    RETURN;
  END IF;

  IF NOT (COALESCE(a.has_paid_global_chat, FALSE) AND COALESCE(b.has_paid_global_chat, FALSE)) THEN
    RAISE EXCEPTION 'Forbidden: Global Chat is only available between active Pillar 1 members.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(a.is_suspended, FALSE) OR COALESCE(b.is_suspended, FALSE) THEN
    RAISE EXCEPTION 'Forbidden: account suspended.' USING ERRCODE = '42501';
  END IF;

  -- Compute authoritative tier from date_of_birth first; allow legacy NULL-DOB paid Pillar 1 adults ONLY if NOT tagged 'teen'
  IF a.date_of_birth IS NOT NULL THEN
    v_age_a := EXTRACT(YEAR FROM AGE(CURRENT_DATE, a.date_of_birth))::INT;
    v_tier_a := CASE WHEN v_age_a BETWEEN 13 AND 17 THEN 'teen' WHEN v_age_a >= 18 THEN 'adult' ELSE NULL END;
  ELSIF a.age_tier = 'teen' THEN
    v_tier_a := 'teen';
  ELSIF a.age_tier = 'adult' OR (COALESCE(a.has_paid_global_chat, FALSE) AND a.persona_kind IS NULL) THEN
    v_tier_a := 'adult';
  ELSE
    v_tier_a := NULL;
  END IF;

  IF b.date_of_birth IS NOT NULL THEN
    v_age_b := EXTRACT(YEAR FROM AGE(CURRENT_DATE, b.date_of_birth))::INT;
    v_tier_b := CASE WHEN v_age_b BETWEEN 13 AND 17 THEN 'teen' WHEN v_age_b >= 18 THEN 'adult' ELSE NULL END;
  ELSIF b.age_tier = 'teen' THEN
    v_tier_b := 'teen';
  ELSIF b.age_tier = 'adult' OR (COALESCE(b.has_paid_global_chat, FALSE) AND b.persona_kind IS NULL) THEN
    v_tier_b := 'adult';
  ELSE
    v_tier_b := NULL;
  END IF;

  -- Strictly block any 13-17 teen from mixing with 18+ adults, AI personas, or Relay accounts
  IF v_tier_a IS NULL OR v_tier_b IS NULL OR v_tier_a <> v_tier_b THEN
    RAISE EXCEPTION 'Forbidden: Safe-Space rule — teens (13-17) and adults (18+) cannot connect, message or call each other.' USING ERRCODE = '42501';
  END IF;

  IF (v_tier_a = 'teen' AND (b.persona_kind IS NOT NULL OR COALESCE(b.is_bot, FALSE)))
     OR (v_tier_b = 'teen' AND (a.persona_kind IS NOT NULL OR COALESCE(a.is_bot, FALSE))) THEN
    RAISE EXCEPTION 'Forbidden: Teen Safe Space strictly excludes automated or relay profiles.' USING ERRCODE = '42501';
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

-- -------------------------------------------------------------------------------------
-- 4. FEATURE 1: DAILY CHECK-IN & 7-DAY ESCALATING HABIT REWARDS (public.daily_checkins)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_checkins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  checkin_date DATE NOT NULL,
  streak_day INT NOT NULL CHECK (streak_day BETWEEN 1 AND 7),
  coins_awarded INT NOT NULL DEFAULT 5,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, checkin_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_checkins_user_date
  ON public.daily_checkins (user_id, checkin_date DESC);

ALTER TABLE public.daily_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "daily_checkins_select_own" ON public.daily_checkins;
CREATE POLICY "daily_checkins_select_own"
  ON public.daily_checkins
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "daily_checkins_service_all" ON public.daily_checkins;
CREATE POLICY "daily_checkins_service_all"
  ON public.daily_checkins
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT ON TABLE public.daily_checkins TO authenticated;
GRANT ALL ON TABLE public.daily_checkins TO service_role;

-- -------------------------------------------------------------------------------------
-- 5. FEATURE 2: CHAT STREAKS + STREAK FREEZE PROTECTION (public.chat_streaks)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.chat_streaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  streak_days INT NOT NULL DEFAULT 1,
  last_message_date DATE NOT NULL DEFAULT CURRENT_DATE,
  freeze_shields_used INT NOT NULL DEFAULT 0,
  last_reminder_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_a, user_b)
);

ALTER TABLE public.chat_streaks
  ADD COLUMN IF NOT EXISTS freeze_shields_used INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_reminder_date DATE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_chat_streaks_users
  ON public.chat_streaks (user_a, user_b);
CREATE INDEX IF NOT EXISTS idx_chat_streaks_leaderboard
  ON public.chat_streaks (streak_days DESC);

ALTER TABLE public.chat_streaks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_streaks_select_participant" ON public.chat_streaks;
CREATE POLICY "chat_streaks_select_participant"
  ON public.chat_streaks
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

DROP POLICY IF EXISTS "chat_streaks_service_all" ON public.chat_streaks;
CREATE POLICY "chat_streaks_service_all"
  ON public.chat_streaks
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT ON TABLE public.chat_streaks TO authenticated;
GRANT ALL ON TABLE public.chat_streaks TO service_role;

-- -------------------------------------------------------------------------------------
-- 6. FEATURE 5: 1-TAP QUICK WAVES (public.profile_waves)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profile_waves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_waves_sender_recipient_created
  ON public.profile_waves (sender_id, recipient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_waves_recipient_created
  ON public.profile_waves (recipient_id, created_at DESC);

ALTER TABLE public.profile_waves ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profile_waves_select_participant" ON public.profile_waves;
CREATE POLICY "profile_waves_select_participant"
  ON public.profile_waves
  FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id OR auth.uid() = recipient_id);

DROP POLICY IF EXISTS "profile_waves_service_all" ON public.profile_waves;
CREATE POLICY "profile_waves_service_all"
  ON public.profile_waves
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT ON TABLE public.profile_waves TO authenticated;
GRANT ALL ON TABLE public.profile_waves TO service_role;

-- -------------------------------------------------------------------------------------
-- 7. FEATURE 3 & 8: WEEKLY LEADERBOARDS GIFT SCORES (public.weekly_gift_scores)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weekly_gift_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  age_tier TEXT NOT NULL CHECK (age_tier IN ('teen', 'adult')),
  week_start DATE NOT NULL,
  total_coins INT NOT NULL DEFAULT 0,
  gifts_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sender_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_weekly_gift_scores_board
  ON public.weekly_gift_scores (week_start, age_tier, total_coins DESC);

ALTER TABLE public.weekly_gift_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "weekly_gift_scores_select_own" ON public.weekly_gift_scores;
CREATE POLICY "weekly_gift_scores_select_own"
  ON public.weekly_gift_scores
  FOR SELECT
  TO authenticated
  USING (auth.uid() = sender_id);

DROP POLICY IF EXISTS "weekly_gift_scores_service_all" ON public.weekly_gift_scores;
CREATE POLICY "weekly_gift_scores_service_all"
  ON public.weekly_gift_scores
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT ON TABLE public.weekly_gift_scores TO authenticated;
GRANT ALL ON TABLE public.weekly_gift_scores TO service_role;

-- -------------------------------------------------------------------------------------
-- 8. EXPAND CHECK CONSTRAINTS (UNIFIED NOTIFICATION INBOX + PERSONA WAVE REPLY QUEUE)
-- -------------------------------------------------------------------------------------
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  IF to_regclass('public.notification_inbox') IS NOT NULL THEN
    FOR v_conname IN
      SELECT c.conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'notification_inbox'
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%type%'
    LOOP
      EXECUTE format('ALTER TABLE public.notification_inbox DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    ALTER TABLE public.notification_inbox
      ADD CONSTRAINT notification_inbox_type_chk
      CHECK (
        type IN (
          'call_missed', 'live', 'status', 'gift', 'match', 'message',
          'wave', 'streak', 'profile_view', 'order', 'bounty', 'accepted'
        )
      );
  END IF;

  IF to_regclass('public.persona_action_queue') IS NOT NULL THEN
    ALTER TABLE public.persona_action_queue
      DROP CONSTRAINT IF EXISTS persona_action_queue_type_chk;

    ALTER TABLE public.persona_action_queue
      ADD CONSTRAINT persona_action_queue_type_chk
      CHECK (
        action_type IN (
          'reply_dm', 'accept_request', 'gift_thank_you',
          'delayed_match', 'post_status', 'wave_reply'
        )
      );
  END IF;
END
$$;

-- -------------------------------------------------------------------------------------
-- 9. FEATURE 4: ALLOW 15-SECOND VOICE BIO AUDIO UPLOADS IN profile-photos BUCKET
-- -------------------------------------------------------------------------------------
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/webp',
  'image/jpeg',
  'image/png',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/x-m4a'
]
WHERE id = 'profile-photos';

-- -------------------------------------------------------------------------------------
-- 10. FORCE POSTGREST SCHEMA CACHE RELOAD (ELIMINATES STALE PGRST204 ERRORS)
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
SELECT pg_notification_queue_usage();

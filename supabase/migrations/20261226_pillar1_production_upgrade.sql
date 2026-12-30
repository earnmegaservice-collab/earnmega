-- HorPal Pillar 1 Production Upgrade Migration
-- Covers Modules 1-10:
--   - Status unlocks & daily rotating AI status metadata (Module 1)
--   - AI profile generation & active-only Explore nudge persistence (Module 2)
--   - Live host session paywall ledger, live_streams defaults & hardened process_live_gift (Module 3)
--   - Push subscription user_agent tracking (Module 4)
--   - Offline gift celebration queue with animation_seen_at (Module 6)
--   - Voice Bio Storage bucket mobile audio MIME types & size limit (Module 7)
--   - Bucket-user discovery index & HorPal bio default (Module 8)
--   - Persona gift-hint cooldown persistence (Module 9)
--   - Realtime publication coverage (Module 10)

BEGIN;

-- ============================================================================
-- 1. PROFILES: AI Profile state, Explore nudge counter, discovery index, brand default
-- ============================================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS has_created_ai_profile BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_profile_prompt_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.profiles
  ALTER COLUMN bio SET DEFAULT 'HorPal member';

CREATE INDEX IF NOT EXISTS idx_profiles_persona_kind_bucket
  ON public.profiles (persona_kind, persona_bucket)
  WHERE has_paid_global_chat = TRUE;

-- ============================================================================
-- 2. MODULE 1: STATUS DAILY AI ROTATION & SERVER-SIDE STATUS UNLOCKS
-- ============================================================================
ALTER TABLE public.statuses
  ADD COLUMN IF NOT EXISTS daily_key TEXT,
  ADD COLUMN IF NOT EXISTS is_daily_ai BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_statuses_daily_ai_unique
  ON public.statuses (user_id, daily_key)
  WHERE is_daily_ai = TRUE AND daily_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_statuses_user_expires
  ON public.statuses (user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.status_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status_owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status_id UUID REFERENCES public.statuses(id) ON DELETE CASCADE,
  unlocked_date TEXT NOT NULL DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD'),
  coins_paid INTEGER NOT NULL DEFAULT 10,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_status_unlocks_user_owner_day
  ON public.status_unlocks (user_id, status_owner_id, unlocked_date);

CREATE INDEX IF NOT EXISTS idx_status_unlocks_user_id
  ON public.status_unlocks (user_id);

ALTER TABLE public.status_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS status_unlocks_owner_select ON public.status_unlocks;
CREATE POLICY status_unlocks_owner_select
  ON public.status_unlocks
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- ============================================================================
-- 3. MODULE 3: LIVE HOST SESSION PAYWALLS, BRAND DEFAULT & ATOMIC LIVE GIFTS
-- ============================================================================
ALTER TABLE public.live_streams
  ALTER COLUMN title SET DEFAULT 'Live on HorPal 🔥';

ALTER TABLE public.live_streams
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.live_host_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  room_name TEXT NOT NULL UNIQUE,
  stream_id UUID,
  coins_paid INTEGER NOT NULL DEFAULT 0,
  plan_tier TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_live_host_sessions_host_status
  ON public.live_host_sessions (host_id, status);

ALTER TABLE public.live_host_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_host_sessions_owner_select ON public.live_host_sessions;
CREATE POLICY live_host_sessions_owner_select
  ON public.live_host_sessions
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = host_id);

-- Harden live_gifts RLS (remove overly permissive public ALL policies)
ALTER TABLE public.live_gifts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all on live_gifts" ON public.live_gifts;
DROP POLICY IF EXISTS "Live gifts access" ON public.live_gifts;
DROP POLICY IF EXISTS live_gifts_auth_select ON public.live_gifts;
CREATE POLICY live_gifts_auth_select
  ON public.live_gifts
  FOR SELECT
  TO authenticated
  USING (TRUE);

-- Upgrade process_live_gift to sync BOTH coins & coin_balance and block AI/Relay/Bucket senders
CREATE OR REPLACE FUNCTION public.process_live_gift(
  p_stream_id UUID,
  p_gift_id TEXT,
  p_gift_name TEXT,
  p_gift_icon TEXT,
  p_coin_value INTEGER,
  p_combo_count INTEGER DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sender_id UUID := auth.uid();
  v_sender_username TEXT;
  v_sender_avatar TEXT;
  v_sender_persona TEXT;
  v_sender_is_bot BOOLEAN;
  v_current_balance INT;
  v_host_id UUID;
  v_host_balance INT;
  v_total_cost INT := GREATEST(1, COALESCE(p_coin_value, 1)) * GREATEST(1, COALESCE(p_combo_count, 1));
  v_gift_row_id UUID;
BEGIN
  IF v_sender_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to send a live gift';
  END IF;

  SELECT
    COALESCE(username, full_name, 'Member'),
    avatar_url,
    GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)),
    persona_kind,
    COALESCE(is_bot, FALSE)
  INTO
    v_sender_username,
    v_sender_avatar,
    v_current_balance,
    v_sender_persona,
    v_sender_is_bot
  FROM public.profiles
  WHERE id = v_sender_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sender profile not found';
  END IF;

  IF v_sender_persona IS NOT NULL OR v_sender_is_bot = TRUE THEN
    RAISE EXCEPTION 'Automated or relay profiles cannot send gifts';
  END IF;

  IF v_current_balance < v_total_cost THEN
    RAISE EXCEPTION 'Insufficient coin balance';
  END IF;

  UPDATE public.profiles
  SET
    coins = v_current_balance - v_total_cost,
    coin_balance = v_current_balance - v_total_cost,
    updated_at = now()
  WHERE id = v_sender_id;

  UPDATE public.live_streams
  SET
    total_coins_earned = COALESCE(total_coins_earned, 0) + v_total_cost,
    gift_goal_current = COALESCE(gift_goal_current, 0) + v_total_cost
  WHERE id = p_stream_id
  RETURNING host_id INTO v_host_id;

  IF v_host_id IS NULL THEN
    RAISE EXCEPTION 'Live stream not found';
  END IF;

  IF v_host_id <> v_sender_id THEN
    SELECT GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0))
    INTO v_host_balance
    FROM public.profiles
    WHERE id = v_host_id
    FOR UPDATE;

    UPDATE public.profiles
    SET
      coins = COALESCE(v_host_balance, 0) + v_total_cost,
      coin_balance = COALESCE(v_host_balance, 0) + v_total_cost,
      coins_gifted = COALESCE(coins_gifted, 0) + v_total_cost,
      updated_at = now()
    WHERE id = v_host_id;
  END IF;

  INSERT INTO public.live_gifts (
    stream_id, sender_id, sender_username, sender_avatar,
    gift_id, gift_name, gift_icon, coin_value, combo_count
  ) VALUES (
    p_stream_id, v_sender_id, v_sender_username, v_sender_avatar,
    p_gift_id, p_gift_name, p_gift_icon, p_coin_value, GREATEST(1, COALESCE(p_combo_count, 1))
  )
  RETURNING id INTO v_gift_row_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'id', v_gift_row_id,
    'host_id', v_host_id,
    'deducted', v_total_cost,
    'new_balance', v_current_balance - v_total_cost
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_live_gift(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_live_gift(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;

-- ============================================================================
-- 4. MODULE 4: PUSH SUBSCRIPTIONS USER AGENT & STALE CLEANUP SUPPORT
-- ============================================================================
ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS user_agent TEXT;

-- ============================================================================
-- 5. MODULE 6: OFFLINE GIFT QUEUE -> LIVE CELEBRATION ON APP OPEN
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pending_gift_animations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  sender_avatar TEXT,
  gift_id TEXT NOT NULL,
  gift_name TEXT NOT NULL,
  gift_icon TEXT,
  gift_image TEXT,
  coin_value INTEGER NOT NULL DEFAULT 10,
  message_id UUID,
  source TEXT NOT NULL DEFAULT 'chat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  animation_seen_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pending_gift_animations_unseen
  ON public.pending_gift_animations (recipient_id, created_at ASC)
  WHERE animation_seen_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pending_gift_animations_sender
  ON public.pending_gift_animations (sender_id);

ALTER TABLE public.pending_gift_animations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pending_gift_animations_recipient_select ON public.pending_gift_animations;
CREATE POLICY pending_gift_animations_recipient_select
  ON public.pending_gift_animations
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = recipient_id);

DROP POLICY IF EXISTS pending_gift_animations_recipient_update ON public.pending_gift_animations;
CREATE POLICY pending_gift_animations_recipient_update
  ON public.pending_gift_animations
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = recipient_id)
  WITH CHECK ((SELECT auth.uid()) = recipient_id);

-- ============================================================================
-- 6. MODULE 7: VOICE BIO & AVATAR STORAGE BUCKET HARDENING
-- ============================================================================
UPDATE storage.buckets
SET
  public = TRUE,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY[
    'image/webp', 'image/jpeg', 'image/png', 'image/gif',
    'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg',
    'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/wav',
    'audio/3gpp', 'audio/flac', 'video/webm', 'video/mp4'
  ]
WHERE id = 'profile-photos';

UPDATE storage.buckets
SET public = TRUE
WHERE id = 'avatars';

-- ============================================================================
-- 7. MODULE 9: PERSONA GIFT-HINT COOLDOWN PERSISTENCE
-- ============================================================================
ALTER TABLE public.persona_memories
  ADD COLUMN IF NOT EXISTS last_gift_hint_at TIMESTAMPTZ;

-- ============================================================================
-- 8. REALTIME PUBLICATION COVERAGE
-- ============================================================================
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['statuses', 'live_streams', 'live_comments', 'pending_gift_animations']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END;
$$;

COMMIT;

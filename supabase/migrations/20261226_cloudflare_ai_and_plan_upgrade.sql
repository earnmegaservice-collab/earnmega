-- =====================================================================================
-- HORPAL — CLOUDFLARE WORKERS AI ENGINE, PLAN UPGRADE, ATOMIC COIN RPCS & 10 FEATURES
-- File: supabase/migrations/20261226_cloudflare_ai_and_plan_upgrade.sql
-- 100% Idempotent — Applied live to rbyoqehpntitdjztnmbe via Supabase MCP.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROFILE COLUMNS FOR PLAN TIERS, GHOST MODE, AI FRIEND VIBE & VOICE TRANSCRIPTS
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS plan_tier TEXT DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS ghost_mode_enabled BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ai_friend_mode TEXT DEFAULT 'bestie',
  ADD COLUMN IF NOT EXISTS voice_bio_transcript TEXT;

ALTER TABLE public.profiles
  ALTER COLUMN plan_tier SET DEFAULT 'free',
  ALTER COLUMN ghost_mode_enabled SET DEFAULT FALSE,
  ALTER COLUMN ai_friend_mode SET DEFAULT 'bestie';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass AND conname = 'profiles_plan_tier_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_plan_tier_chk
      CHECK (plan_tier IS NULL OR lower(plan_tier) IN ('free', 'pro', 'premium', 'vip'));
  END IF;
END $$;

-- Safely synchronize plan_tier with existing subscription_tier / is_premium / is_vip / is_pro
UPDATE public.profiles
SET plan_tier = CASE
  WHEN COALESCE(is_premium, FALSE) = TRUE
    OR COALESCE(is_vip, FALSE) = TRUE
    OR lower(COALESCE(subscription_tier, '')) IN ('premium', 'vip')
    THEN 'premium'
  WHEN COALESCE(is_pro, FALSE) = TRUE
    OR lower(COALESCE(subscription_tier, '')) = 'pro'
    THEN 'pro'
  ELSE 'free'
END
WHERE plan_tier IS NULL
   OR (
     plan_tier = 'free'
     AND (
       COALESCE(is_premium, FALSE) = TRUE
       OR COALESCE(is_vip, FALSE) = TRUE
       OR COALESCE(is_pro, FALSE) = TRUE
       OR lower(COALESCE(subscription_tier, '')) IN ('pro', 'premium', 'vip')
     )
   );

-- Safely sync ghost_mode_enabled with legacy ghost_mode boolean
UPDATE public.profiles
SET ghost_mode_enabled = COALESCE(ghost_mode, FALSE)
WHERE ghost_mode_enabled IS NULL OR (ghost_mode = TRUE AND ghost_mode_enabled = FALSE);

UPDATE public.profiles
SET ai_friend_mode = 'bestie'
WHERE ai_friend_mode IS NULL OR trim(ai_friend_mode) = '';

CREATE INDEX IF NOT EXISTS idx_profiles_plan_tier
  ON public.profiles (plan_tier);

-- Optional transcript cache column on messages for DM voice notes
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS audio_transcript TEXT;

-- -------------------------------------------------------------------------------------
-- 2. ATOMIC COIN SPEND & REFUND RPCS (RACE-CONDITION PROOF, SERVICE-ROLE ONLY)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.spend_coins_atomic(
  p_user_id UUID,
  p_amount INT,
  p_reason TEXT DEFAULT 'spend'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance INT;
  v_curr_balance INT;
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', FALSE, 'new_balance', 0, 'error', 'INVALID_AMOUNT');
  END IF;

  UPDATE public.profiles
  SET
    coins = GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)) - p_amount,
    coin_balance = GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)) - p_amount,
    updated_at = NOW()
  WHERE id = p_user_id
    AND GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)) >= p_amount
  RETURNING coins INTO v_new_balance;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', TRUE,
      'new_balance', v_new_balance,
      'charged', p_amount,
      'reason', COALESCE(p_reason, 'spend')
    );
  END IF;

  SELECT GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0))
  INTO v_curr_balance
  FROM public.profiles
  WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'success', FALSE,
    'new_balance', COALESCE(v_curr_balance, 0),
    'error', 'INSUFFICIENT_COINS'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.spend_coins_atomic(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spend_coins_atomic(UUID, INT, TEXT) TO service_role, postgres;

CREATE OR REPLACE FUNCTION public.refund_coins_atomic(
  p_user_id UUID,
  p_amount INT,
  p_reason TEXT DEFAULT 'refund'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance INT;
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount <= 0 THEN
    RETURN jsonb_build_object('success', FALSE, 'new_balance', 0, 'error', 'INVALID_AMOUNT');
  END IF;

  UPDATE public.profiles
  SET
    coins = GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)) + p_amount,
    coin_balance = GREATEST(COALESCE(coins, 0), COALESCE(coin_balance, 0)) + p_amount,
    updated_at = NOW()
  WHERE id = p_user_id
  RETURNING coins INTO v_new_balance;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', TRUE,
      'new_balance', v_new_balance,
      'refunded', p_amount,
      'reason', COALESCE(p_reason, 'refund')
    );
  END IF;

  RETURN jsonb_build_object('success', FALSE, 'new_balance', 0, 'error', 'PROFILE_NOT_FOUND');
END;
$$;

REVOKE ALL ON FUNCTION public.refund_coins_atomic(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_coins_atomic(UUID, INT, TEXT) TO service_role, postgres;

-- -------------------------------------------------------------------------------------
-- 3. AI SUPPORT USAGE LOGS (ADMIN TELEMETRY & HELP BOT COIN REVENUE)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_support_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  bot_type TEXT NOT NULL,
  coins_charged INT NOT NULL DEFAULT 0,
  provider_used TEXT NOT NULL DEFAULT 'cloudflare',
  tokens_est INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_support_usage_created
  ON public.ai_support_usage_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_support_usage_user
  ON public.ai_support_usage_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_support_usage_bot_type
  ON public.ai_support_usage_logs (bot_type, created_at DESC);

ALTER TABLE public.ai_support_usage_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_support_usage_service_all" ON public.ai_support_usage_logs;
CREATE POLICY "ai_support_usage_service_all"
  ON public.ai_support_usage_logs
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL ON TABLE public.ai_support_usage_logs FROM anon, authenticated;
GRANT ALL ON TABLE public.ai_support_usage_logs TO service_role;

-- -------------------------------------------------------------------------------------
-- 4. AI FRIEND CONVERSATION MEMORY (STRICT OWN-USER RLS)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_friend_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  vibe_mode TEXT NOT NULL DEFAULT 'bestie',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_friend_messages_user_created
  ON public.ai_friend_messages (user_id, created_at DESC);

ALTER TABLE public.ai_friend_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_friend_messages_select_own" ON public.ai_friend_messages;
CREATE POLICY "ai_friend_messages_select_own"
  ON public.ai_friend_messages
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_friend_messages_insert_own" ON public.ai_friend_messages;
CREATE POLICY "ai_friend_messages_insert_own"
  ON public.ai_friend_messages
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_friend_messages_delete_own" ON public.ai_friend_messages;
CREATE POLICY "ai_friend_messages_delete_own"
  ON public.ai_friend_messages
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_friend_messages_service_all" ON public.ai_friend_messages;
CREATE POLICY "ai_friend_messages_service_all"
  ON public.ai_friend_messages
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT, INSERT, DELETE ON TABLE public.ai_friend_messages TO authenticated;
GRANT ALL ON TABLE public.ai_friend_messages TO service_role;

-- -------------------------------------------------------------------------------------
-- 5. CLOUDFLARE DAILY NEURON TRACKER (FREE 10,000 NEURONS/DAY MONITOR)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cloudflare_neuron_daily_log (
  day DATE PRIMARY KEY DEFAULT CURRENT_DATE,
  estimated_neurons INT NOT NULL DEFAULT 0,
  portraits_generated INT NOT NULL DEFAULT 0,
  text_requests INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.cloudflare_neuron_daily_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cf_neuron_daily_log_service_all" ON public.cloudflare_neuron_daily_log;
CREATE POLICY "cf_neuron_daily_log_service_all"
  ON public.cloudflare_neuron_daily_log
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL ON TABLE public.cloudflare_neuron_daily_log FROM anon, authenticated;
GRANT ALL ON TABLE public.cloudflare_neuron_daily_log TO service_role;

CREATE OR REPLACE FUNCTION public.log_cloudflare_neurons_atomic(
  p_neurons INT DEFAULT 0,
  p_portraits INT DEFAULT 0,
  p_text_requests INT DEFAULT 0
)
RETURNS public.cloudflare_neuron_daily_log
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.cloudflare_neuron_daily_log;
BEGIN
  INSERT INTO public.cloudflare_neuron_daily_log (day, estimated_neurons, portraits_generated, text_requests, updated_at)
  VALUES (
    (NOW() AT TIME ZONE 'UTC')::DATE,
    GREATEST(0, COALESCE(p_neurons, 0)),
    GREATEST(0, COALESCE(p_portraits, 0)),
    GREATEST(0, COALESCE(p_text_requests, 0)),
    NOW()
  )
  ON CONFLICT (day) DO UPDATE
  SET
    estimated_neurons = public.cloudflare_neuron_daily_log.estimated_neurons + GREATEST(0, COALESCE(p_neurons, 0)),
    portraits_generated = public.cloudflare_neuron_daily_log.portraits_generated + GREATEST(0, COALESCE(p_portraits, 0)),
    text_requests = public.cloudflare_neuron_daily_log.text_requests + GREATEST(0, COALESCE(p_text_requests, 0)),
    updated_at = NOW()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.log_cloudflare_neurons_atomic(INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_cloudflare_neurons_atomic(INT, INT, INT) TO service_role, postgres;

-- -------------------------------------------------------------------------------------
-- 6. PROFILE VIEWS (FOR "WHO VIEWED & WAVED AT YOU" + GHOST MODE PRIVACY)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profile_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewed_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_views_viewed_created
  ON public.profile_views (viewed_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_views_viewer_viewed_created
  ON public.profile_views (viewer_id, viewed_id, created_at DESC);

ALTER TABLE public.profile_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profile_views_select_own" ON public.profile_views;
CREATE POLICY "profile_views_select_own"
  ON public.profile_views
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = viewed_id OR (select auth.uid()) = viewer_id);

DROP POLICY IF EXISTS "profile_views_service_all" ON public.profile_views;
CREATE POLICY "profile_views_service_all"
  ON public.profile_views
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

GRANT SELECT ON TABLE public.profile_views TO authenticated;
GRANT ALL ON TABLE public.profile_views TO service_role;

-- -------------------------------------------------------------------------------------
-- 7. AUDIO TRANSCRIPT CACHE & BIO POLISH DAILY RATE LIMIT TABLE
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audio_transcript_cache (
  url_hash TEXT PRIMARY KEY,
  audio_url TEXT NOT NULL,
  transcript TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.audio_transcript_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audio_transcript_cache_service_all" ON public.audio_transcript_cache;
CREATE POLICY "audio_transcript_cache_service_all"
  ON public.audio_transcript_cache
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL ON TABLE public.audio_transcript_cache FROM anon, authenticated;
GRANT ALL ON TABLE public.audio_transcript_cache TO service_role;

CREATE TABLE IF NOT EXISTS public.bio_polish_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')::DATE,
  uses INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, day)
);

CREATE INDEX IF NOT EXISTS idx_bio_polish_usage_user_day
  ON public.bio_polish_usage (user_id, day DESC);

ALTER TABLE public.bio_polish_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bio_polish_usage_service_all" ON public.bio_polish_usage;
CREATE POLICY "bio_polish_usage_service_all"
  ON public.bio_polish_usage
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL ON TABLE public.bio_polish_usage FROM anon, authenticated;
GRANT ALL ON TABLE public.bio_polish_usage TO service_role;

-- -------------------------------------------------------------------------------------
-- 8. PROTECT plan_tier IN ENTITLEMENT INTEGRITY TRIGGER
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profiles_entitlement_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.has_paid_global_chat := FALSE;
      NEW.global_chat_paystack_ref := NULL;
      NEW.has_paid_pillar2 := FALSE;
      NEW.is_pillar2_paid := FALSE;
      NEW.pillar2_paid_at := NULL;
      NEW.pillar2_expires_at := NULL;
      NEW.license_activated_at := NULL;
      NEW.license_expires_at := NULL;
      NEW.pillar2_paystack_ref := NULL;
      NEW.has_paid_pillar3 := FALSE;
      NEW.pillar3_tier := 'none';
      NEW.pillar3_started_at := NULL;
      NEW.pillar3_expires_at := NULL;
      NEW.pillar3_paystack_ref := NULL;
      NEW.affiliate_balance := 0.00;
      NEW.available_balance_ghs := 0.00;
      NEW.affiliate_total_earned := 0.00;
      NEW.total_earnings_ghs := 0.00;
      NEW.affiliate_withdrawn := 0.00;
      NEW.total_withdrawn := 0.00;
      NEW.affiliate_total_sales := 0;
      NEW.subscription_tier := 'free';
      NEW.plan_tier := 'free';
      NEW.subscription_started_at := NULL;
      NEW.subscription_expires_at := NULL;
      NEW.is_banned := FALSE;
      NEW.is_wallet_frozen := FALSE;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF (
        NEW.has_paid_global_chat IS DISTINCT FROM OLD.has_paid_global_chat OR
        NEW.global_chat_paystack_ref IS DISTINCT FROM OLD.global_chat_paystack_ref OR
        NEW.has_paid_pillar2 IS DISTINCT FROM OLD.has_paid_pillar2 OR
        NEW.is_pillar2_paid IS DISTINCT FROM OLD.is_pillar2_paid OR
        NEW.pillar2_paid_at IS DISTINCT FROM OLD.pillar2_paid_at OR
        NEW.pillar2_expires_at IS DISTINCT FROM OLD.pillar2_expires_at OR
        NEW.license_activated_at IS DISTINCT FROM OLD.license_activated_at OR
        NEW.license_expires_at IS DISTINCT FROM OLD.license_expires_at OR
        NEW.pillar2_paystack_ref IS DISTINCT FROM OLD.pillar2_paystack_ref OR
        NEW.has_paid_pillar3 IS DISTINCT FROM OLD.has_paid_pillar3 OR
        NEW.pillar3_tier IS DISTINCT FROM OLD.pillar3_tier OR
        NEW.pillar3_started_at IS DISTINCT FROM OLD.pillar3_started_at OR
        NEW.pillar3_expires_at IS DISTINCT FROM OLD.pillar3_expires_at OR
        NEW.pillar3_paystack_ref IS DISTINCT FROM OLD.pillar3_paystack_ref OR
        NEW.affiliate_balance IS DISTINCT FROM OLD.affiliate_balance OR
        NEW.available_balance_ghs IS DISTINCT FROM OLD.available_balance_ghs OR
        NEW.affiliate_total_earned IS DISTINCT FROM OLD.affiliate_total_earned OR
        NEW.total_earnings_ghs IS DISTINCT FROM OLD.total_earnings_ghs OR
        NEW.affiliate_withdrawn IS DISTINCT FROM OLD.affiliate_withdrawn OR
        NEW.total_withdrawn IS DISTINCT FROM OLD.total_withdrawn OR
        NEW.affiliate_total_sales IS DISTINCT FROM OLD.affiliate_total_sales OR
        NEW.subscription_tier IS DISTINCT FROM OLD.subscription_tier OR
        NEW.plan_tier IS DISTINCT FROM OLD.plan_tier OR
        NEW.subscription_started_at IS DISTINCT FROM OLD.subscription_started_at OR
        NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at OR
        NEW.is_banned IS DISTINCT FROM OLD.is_banned OR
        NEW.is_wallet_frozen IS DISTINCT FROM OLD.is_wallet_frozen
      ) THEN
        RAISE EXCEPTION 'Forbidden: protected entitlement or balance columns can only be updated by verified server handlers.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- -------------------------------------------------------------------------------------
-- 9. RELOAD POSTGREST SCHEMA CACHE
-- -------------------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';

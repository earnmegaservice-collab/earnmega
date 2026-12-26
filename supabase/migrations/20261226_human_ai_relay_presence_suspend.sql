-- =====================================================================================
-- HORPAL LIVING COMMUNITY ENGINE, PRESENCE/TYPING & PER-PILLAR SUSPENSION UPGRADE
-- Date: 2026-12-26
-- 100% idempotent. Preserves 4-pillar isolation and 13-17 Teen Safe-Space wall.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROFILES: Per-pillar suspension + live WhatsApp typing/presence state
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS suspended_pillars TEXT[] DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS suspension_reason TEXT,
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS typing_to_user_id UUID,
  ADD COLUMN IF NOT EXISTS typing_until TIMESTAMPTZ;

UPDATE public.profiles
SET suspended_pillars = '{}'::TEXT[]
WHERE suspended_pillars IS NULL;

-- -------------------------------------------------------------------------------------
-- 2. COMMUNITY PULSE STATE + ATOMIC LOCK RPC (fixes 16h+ frozen Last Pulse)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.community_pulse_state
  ADD COLUMN IF NOT EXISTS last_queue_run_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour',
  ADD COLUMN IF NOT EXISTS last_presence_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour';

INSERT INTO public.community_pulse_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.claim_community_pulse_slot(
  p_kind TEXT,
  p_min_interval INTERVAL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_col TEXT;
  v_hit INT;
BEGIN
  v_col := CASE p_kind
    WHEN 'pulse' THEN 'last_pulse_at'
    WHEN 'request_sweep' THEN 'last_request_sweep_at'
    WHEN 'status_wave' THEN 'last_status_wave_at'
    WHEN 'queue' THEN 'last_queue_run_at'
    WHEN 'presence' THEN 'last_presence_at'
    ELSE NULL
  END;

  IF v_col IS NULL THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.community_pulse_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  EXECUTE format(
    'UPDATE public.community_pulse_state SET %1$I = NOW() WHERE id = 1 AND (%1$I IS NULL OR %1$I <= NOW() - $1)',
    v_col
  ) USING p_min_interval;

  GET DIAGNOSTICS v_hit = ROW_COUNT;
  RETURN v_hit > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_community_pulse_slot(TEXT, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_community_pulse_slot(TEXT, INTERVAL) TO service_role;

-- -------------------------------------------------------------------------------------
-- 3. COMMUNITY ENGINE SETTINGS: Natural Human Mode vs Fast Test Mode (15-45s)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.community_engine_settings
  ADD COLUMN IF NOT EXISTS speed_mode TEXT DEFAULT 'natural';

UPDATE public.community_engine_settings
SET speed_mode = COALESCE(NULLIF(speed_mode, ''), CASE WHEN reply_speed_mode = 'fast_test' THEN 'fast_test' ELSE 'natural' END)
WHERE id = 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'community_engine_settings' AND c.conname = 'community_engine_settings_speed_mode_chk'
  ) THEN
    ALTER TABLE public.community_engine_settings
      ADD CONSTRAINT community_engine_settings_speed_mode_chk
      CHECK (speed_mode IN ('natural', 'fast_test'));
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 4. PERSONA ACTION QUEUE: Support call_textback, status_view_react & cancelled status
-- -------------------------------------------------------------------------------------
ALTER TABLE public.persona_action_queue
  DROP CONSTRAINT IF EXISTS persona_action_queue_type_chk;

ALTER TABLE public.persona_action_queue
  ADD CONSTRAINT persona_action_queue_type_chk
  CHECK (
    action_type IN (
      'reply_dm',
      'accept_request',
      'gift_thank_you',
      'delayed_match',
      'post_status',
      'wave_reply',
      'call_textback',
      'status_view_react'
    )
  );

ALTER TABLE public.persona_action_queue
  DROP CONSTRAINT IF EXISTS persona_action_queue_status_chk;

ALTER TABLE public.persona_action_queue
  ADD CONSTRAINT persona_action_queue_status_chk
  CHECK (status IN ('pending', 'processing', 'done', 'failed', 'cancelled'));

-- -------------------------------------------------------------------------------------
-- 5. SUSPENSION APPEALS TABLE (with RLS + Admin review flow)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suspension_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  full_name TEXT,
  pillar TEXT NOT NULL,
  appeal_message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'suspension_appeals' AND c.conname = 'suspension_appeals_status_chk'
  ) THEN
    ALTER TABLE public.suspension_appeals
      ADD CONSTRAINT suspension_appeals_status_chk
      CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

ALTER TABLE public.suspension_appeals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.suspension_appeals FROM anon;
GRANT SELECT, INSERT ON public.suspension_appeals TO authenticated;
GRANT ALL ON public.suspension_appeals TO service_role;

DROP POLICY IF EXISTS "suspension_appeals_select_own" ON public.suspension_appeals;
CREATE POLICY "suspension_appeals_select_own"
  ON public.suspension_appeals
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "suspension_appeals_insert_own" ON public.suspension_appeals;
CREATE POLICY "suspension_appeals_insert_own"
  ON public.suspension_appeals
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "suspension_appeals_service_role_all" ON public.suspension_appeals;
CREATE POLICY "suspension_appeals_service_role_all"
  ON public.suspension_appeals
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- -------------------------------------------------------------------------------------
-- 6. PERFORMANCE INDEXES
-- -------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_suspension_appeals_user_created
  ON public.suspension_appeals (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_suspension_appeals_status_created
  ON public.suspension_appeals (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_connection_requests_receiver
  ON public.messages (receiver_id, created_at DESC)
  WHERE content LIKE '[CONNECTION_REQUEST:%';

CREATE INDEX IF NOT EXISTS idx_profiles_typing_target
  ON public.profiles (typing_to_user_id)
  WHERE typing_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_suspended_pillars_gin
  ON public.profiles USING GIN (suspended_pillars);

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

-- =====================================================================================
-- HORPAL LIVING COMMUNITY ENGINE
--   450 autonomous AI personas (persona_kind = 'groq_ai')
--   100 admin-managed colour-avatar relay accounts (persona_kind = 'admin_relay')
--
-- 100% idempotent: safe to run many times in the Supabase SQL Editor.
-- RUN THIS BEFORE deploying / using the matching application code.
--
-- Pillar isolation is NOT touched:
--   * trg_enforce_profiles_entitlement_integrity is left exactly as-is.
--   * trg_enforce_profiles_safe_space_integrity is left exactly as-is.
--   * No Pillar 1 / 2 / 3 pricing or ledger table is read or modified here.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1. PROFILES: persona columns (internal / server-admin side only; never rendered in UI)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS persona_kind TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS persona_is_ready BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS persona_timezone TEXT,
  ADD COLUMN IF NOT EXISTS persona_active_start_hour INT DEFAULT 8,
  ADD COLUMN IF NOT EXISTS persona_active_end_hour INT DEFAULT 23,
  ADD COLUMN IF NOT EXISTS persona_ethnicity_group TEXT,
  ADD COLUMN IF NOT EXISTS persona_voice_profile JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS persona_seed_key TEXT,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS is_online BOOLEAN DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'profiles' AND c.conname = 'profiles_persona_kind_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_persona_kind_chk
      CHECK (persona_kind IS NULL OR persona_kind IN ('groq_ai', 'admin_relay'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'profiles' AND c.conname = 'profiles_persona_ethnicity_chk'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_persona_ethnicity_chk
      CHECK (persona_ethnicity_group IS NULL OR persona_ethnicity_group IN ('black', 'white', 'asian', 'relay'));
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 2. STRICT 18+ WALL AT THE DATABASE LEVEL
--    Every persona / relay account MUST have a DOB between 1994 and 2005 (age_tier = 'adult').
--    It is impossible to ever insert or flip one of them into the 13-17 Teen Safe-Space tier.
--    (Fires before trg_enforce_profiles_safe_space_integrity, which then derives age_tier.)
-- -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_persona_adult_wall()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.persona_kind IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.date_of_birth IS NULL
     OR EXTRACT(YEAR FROM NEW.date_of_birth)::INT NOT BETWEEN 1994 AND 2005 THEN
    RAISE EXCEPTION 'Forbidden: persona / relay accounts must have a date of birth between 1994 and 2005 (18+ only).'
      USING ERRCODE = '42501';
  END IF;

  NEW.is_bot := TRUE;
  NEW.age_tier := 'adult';
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_persona_adult_wall ON public.profiles;
CREATE TRIGGER trg_enforce_persona_adult_wall
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_persona_adult_wall();

-- -------------------------------------------------------------------------------------
-- 3. LONG-TERM PERSONA MEMORY (per persona <-> user pair)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.persona_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  persona_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  facts JSONB DEFAULT '[]'::jsonb,
  relationship_stage TEXT DEFAULT 'new',
  last_interaction_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (persona_id, user_id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'persona_memories' AND c.conname = 'persona_memories_stage_chk'
  ) THEN
    ALTER TABLE public.persona_memories
      ADD CONSTRAINT persona_memories_stage_chk
      CHECK (relationship_stage IN ('new', 'warming_up', 'friendly', 'close'));
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 4. SCHEDULED ACTION QUEUE (realistic delays, offline replies, staggered accepts, matches)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.persona_action_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL,
  persona_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  payload JSONB DEFAULT '{}'::jsonb,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INT DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'persona_action_queue' AND c.conname = 'persona_action_queue_type_chk'
  ) THEN
    ALTER TABLE public.persona_action_queue
      ADD CONSTRAINT persona_action_queue_type_chk
      CHECK (action_type IN ('reply_dm', 'accept_request', 'gift_thank_you', 'delayed_match', 'post_status'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = 'persona_action_queue' AND c.conname = 'persona_action_queue_status_chk'
  ) THEN
    ALTER TABLE public.persona_action_queue
      ADD CONSTRAINT persona_action_queue_status_chk
      CHECK (status IN ('pending', 'processing', 'done', 'failed'));
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 5. SINGLETON PULSE LOCK (piggyback runner / external cron never double-executes)
-- -------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_pulse_state (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  last_pulse_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour',
  last_request_sweep_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour',
  last_status_wave_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '6 hours'
);

ALTER TABLE public.community_pulse_state
  ADD COLUMN IF NOT EXISTS last_queue_run_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour',
  ADD COLUMN IF NOT EXISTS last_presence_at TIMESTAMPTZ DEFAULT NOW() - INTERVAL '1 hour';

INSERT INTO public.community_pulse_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Atomic "claim a slot": returns TRUE for exactly ONE concurrent caller per interval.
CREATE OR REPLACE FUNCTION public.claim_community_pulse_slot(p_kind TEXT, p_min_interval INTERVAL)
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
-- 6. INDEXES
-- -------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_persona_action_queue_status_scheduled
  ON public.persona_action_queue (status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_persona_action_queue_persona_target
  ON public.persona_action_queue (persona_id, target_user_id, action_type);
CREATE INDEX IF NOT EXISTS idx_persona_memories_user
  ON public.persona_memories (user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_persona_kind_ready
  ON public.profiles (persona_kind, persona_is_ready);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_persona_seed_key
  ON public.profiles (persona_seed_key) WHERE persona_seed_key IS NOT NULL;

-- -------------------------------------------------------------------------------------
-- 7. RLS: persona tables are SERVICE ROLE ONLY (nothing leaks to anon / authenticated,
--    so users can never inspect persona memory / queues / pulse state from browser DevTools)
-- -------------------------------------------------------------------------------------
ALTER TABLE public.persona_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persona_action_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_pulse_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.persona_memories FROM anon, authenticated;
REVOKE ALL ON public.persona_action_queue FROM anon, authenticated;
REVOKE ALL ON public.community_pulse_state FROM anon, authenticated;

GRANT ALL ON public.persona_memories TO service_role;
GRANT ALL ON public.persona_action_queue TO service_role;
GRANT ALL ON public.community_pulse_state TO service_role;

DROP POLICY IF EXISTS "persona_memories_service_role_only" ON public.persona_memories;
CREATE POLICY "persona_memories_service_role_only"
  ON public.persona_memories FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "persona_action_queue_service_role_only" ON public.persona_action_queue;
CREATE POLICY "persona_action_queue_service_role_only"
  ON public.persona_action_queue FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "community_pulse_state_service_role_only" ON public.community_pulse_state;
CREATE POLICY "community_pulse_state_service_role_only"
  ON public.community_pulse_state FOR ALL TO service_role USING (true) WITH CHECK (true);

-- -------------------------------------------------------------------------------------
-- 8. SAFE-SPACE WALL STAYS CLOSED FOR PERSONAS
--    The original assert_pillar1_safe_space_pair() exempted EVERY is_bot profile from the
--    teen/adult wall. Personas and relay accounts are is_bot = TRUE (admin-side analytics),
--    so the exemption is narrowed to LEGACY platform bots only (persona_kind IS NULL).
--    A 13-17 teen can therefore NEVER message, request, gift or call any persona.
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
  -- Legacy bots only (personas / relay accounts have persona_kind set and obey the full wall)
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

-- -------------------------------------------------------------------------------------
-- 9. ADMIN-ONLY READ ACCESS FOR THE RELAY INBOX (live Supabase Realtime in /geemings-command-x9v2)
--    Master admins can SELECT messages / requests addressed to relay accounts. Nobody else.
-- -------------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.messages') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "relay_admin_read_messages" ON public.messages';
    EXECUTE $p$
      CREATE POLICY "relay_admin_read_messages"
        ON public.messages FOR SELECT TO authenticated
        USING (
          lower(coalesce(auth.jwt() ->> 'email', '')) = ANY (ARRAY[
            'horpalservice@gmail.com', 'geestablish@gmail.com', 'earnmegaservice@gmail.com',
            'geemingss@gmail.com', 'moses@horpal.com', 'admin@horpal.com'
          ])
          AND receiver_id IN (SELECT id FROM public.profiles WHERE persona_kind = 'admin_relay')
        )
    $p$;
  END IF;
  IF to_regclass('public.chat_requests') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "relay_admin_read_chat_requests" ON public.chat_requests';
    EXECUTE $p$
      CREATE POLICY "relay_admin_read_chat_requests"
        ON public.chat_requests FOR SELECT TO authenticated
        USING (
          lower(coalesce(auth.jwt() ->> 'email', '')) = ANY (ARRAY[
            'horpalservice@gmail.com', 'geestablish@gmail.com', 'earnmegaservice@gmail.com',
            'geemingss@gmail.com', 'moses@horpal.com', 'admin@horpal.com'
          ])
          AND receiver_id IN (SELECT id FROM public.profiles WHERE persona_kind = 'admin_relay')
        )
    $p$;
  END IF;
END $$;

-- -------------------------------------------------------------------------------------
-- 10. STORAGE: `profile-photos` bucket already allows image/webp, image/jpeg, image/png
--     (persona photos -> personas/<id>/n.webp, relay colour avatars -> relay/<id>.png,
--      status cards -> personas/<id>/status/<ts>.png). Re-assert idempotently.
-- -------------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-photos', 'profile-photos', TRUE, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE
  SET public = TRUE,
      file_size_limit = GREATEST(COALESCE(storage.buckets.file_size_limit, 0), 5242880),
      allowed_mime_types = ARRAY['image/webp', 'image/jpeg', 'image/png'];

-- -------------------------------------------------------------------------------------
-- 11. OPTIONAL: external scheduler (pg_cron + pg_net) — 100% reliable 15-30 minute pulses
--     WITHOUT any sub-daily Vercel cron. The app ALSO self-triggers a throttled pulse from
--     active Pillar 1 requests, so this is a belt-and-braces extra, not a requirement.
--
--     Run manually in the SQL editor after enabling pg_cron + pg_net (replace the 2 values):
--
--     SELECT cron.schedule(
--       'horpal_community_pulse', '*/20 * * * *',
--       $cron$ SELECT net.http_post(
--         url := 'https://www.horpal.com/api/cron/community-pulse',
--         headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>', 'Content-Type', 'application/json'),
--         body := '{}'::jsonb ) $cron$);
-- -------------------------------------------------------------------------------------

NOTIFY pgrst, 'reload schema';

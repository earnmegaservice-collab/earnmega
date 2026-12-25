-- =====================================================================================
-- HORPAL — STATUSES 24H/SAFE-SPACE, LIVE STREAMS SAFE-SPACE RLS & UNIQUE USERNAME INDEX
-- File: supabase/migrations/20261226_statuses_live_rls_username_polish.sql
-- 100% Idempotent — Applied live to rbyoqehpntitdjztnmbe via Supabase MCP.
-- =====================================================================================

-- 1. Guarantee profiles columns and case-insensitive unique username index
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_premium BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_bot BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS persona_kind TEXT,
  ADD COLUMN IF NOT EXISTS persona_seed_key TEXT,
  ADD COLUMN IF NOT EXISTS persona_is_ready BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS voice_bio_url TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_unique_lower
  ON public.profiles (lower(trim(username)))
  WHERE username IS NOT NULL AND trim(username) <> '';

-- 2. Upgrade public.statuses schema for 24h expiry, captions, and Safe-Space age_tier
ALTER TABLE public.statuses
  ADD COLUMN IF NOT EXISTS caption TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  ADD COLUMN IF NOT EXISTS age_tier TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.statuses'::regclass AND conname = 'statuses_age_tier_chk'
  ) THEN
    ALTER TABLE public.statuses
      ADD CONSTRAINT statuses_age_tier_chk
      CHECK (age_tier IS NULL OR age_tier IN ('teen', 'adult'));
  END IF;
END $$;

UPDATE public.statuses
SET expires_at = created_at + INTERVAL '24 hours'
WHERE expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_statuses_created_at ON public.statuses (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_statuses_user_expires ON public.statuses (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_statuses_age_tier_expires ON public.statuses (age_tier, expires_at DESC);

ALTER TABLE public.statuses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public statuses are viewable by everyone" ON public.statuses;
DROP POLICY IF EXISTS "Users can insert their own status" ON public.statuses;
DROP POLICY IF EXISTS "statuses_safe_space_select" ON public.statuses;
DROP POLICY IF EXISTS "statuses_owner_insert" ON public.statuses;
DROP POLICY IF EXISTS "statuses_owner_update" ON public.statuses;
DROP POLICY IF EXISTS "statuses_owner_delete" ON public.statuses;

CREATE POLICY "statuses_safe_space_select"
  ON public.statuses
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = user_id
    OR (
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.profiles vp
          WHERE vp.id = (select auth.uid()) AND vp.age_tier = 'teen'
        ) THEN (
          COALESCE(statuses.age_tier, 'teen') = 'teen'
          AND EXISTS (
            SELECT 1 FROM public.profiles op
            WHERE op.id = statuses.user_id
              AND op.age_tier = 'teen'
              AND op.persona_kind IS NULL
              AND COALESCE(op.is_bot, FALSE) = FALSE
          )
        )
        ELSE (
          COALESCE(statuses.age_tier, 'adult') <> 'teen'
          AND NOT EXISTS (
            SELECT 1 FROM public.profiles op
            WHERE op.id = statuses.user_id AND op.age_tier = 'teen'
          )
        )
      END
    )
  );

CREATE POLICY "statuses_owner_insert"
  ON public.statuses
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "statuses_owner_update"
  ON public.statuses
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "statuses_owner_delete"
  ON public.statuses
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- 3. Storage policies for statuses bucket (allow update/delete of own status media)
DROP POLICY IF EXISTS "statuses_owner_delete_storage" ON storage.objects;
CREATE POLICY "statuses_owner_delete_storage"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'statuses'
    AND (
      (storage.foldername(name))[1] = ((select auth.uid())::text)
      OR owner = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "statuses_owner_update_storage" ON storage.objects;
CREATE POLICY "statuses_owner_update_storage"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'statuses'
    AND (
      (storage.foldername(name))[1] = ((select auth.uid())::text)
      OR owner = (select auth.uid())
    )
  )
  WITH CHECK (bucket_id = 'statuses');

-- 4. Upgrade public.live_streams & public.live_viewer_sessions with Safe-Space RLS
ALTER TABLE public.live_streams
  ADD COLUMN IF NOT EXISTS host_age_tier TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.live_streams'::regclass AND conname = 'live_streams_host_age_tier_chk'
  ) THEN
    ALTER TABLE public.live_streams
      ADD CONSTRAINT live_streams_host_age_tier_chk
      CHECK (host_age_tier IS NULL OR host_age_tier IN ('teen', 'adult'));
  END IF;
END $$;

UPDATE public.live_streams ls
SET host_age_tier = CASE
  WHEN p.age_tier = 'teen' THEN 'teen'
  ELSE 'adult'
END
FROM public.profiles p
WHERE p.id = ls.host_id AND ls.host_age_tier IS NULL;

CREATE INDEX IF NOT EXISTS idx_live_streams_active ON public.live_streams (is_live, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_streams_host_id ON public.live_streams (host_id);

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on live_streams" ON public.live_streams;
DROP POLICY IF EXISTS "Live streams access" ON public.live_streams;
DROP POLICY IF EXISTS "live_streams_safe_space_select" ON public.live_streams;
DROP POLICY IF EXISTS "live_streams_owner_insert" ON public.live_streams;
DROP POLICY IF EXISTS "live_streams_safe_space_update" ON public.live_streams;
DROP POLICY IF EXISTS "live_streams_owner_delete" ON public.live_streams;

CREATE POLICY "live_streams_safe_space_select"
  ON public.live_streams
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = host_id
    OR (
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.profiles vp
          WHERE vp.id = (select auth.uid()) AND vp.age_tier = 'teen'
        ) THEN (
          COALESCE(live_streams.host_age_tier, 'adult') = 'teen'
          AND EXISTS (
            SELECT 1 FROM public.profiles hp
            WHERE hp.id = live_streams.host_id
              AND hp.age_tier = 'teen'
              AND hp.persona_kind IS NULL
              AND COALESCE(hp.is_bot, FALSE) = FALSE
          )
        )
        ELSE (
          COALESCE(live_streams.host_age_tier, 'adult') <> 'teen'
          AND NOT EXISTS (
            SELECT 1 FROM public.profiles hp
            WHERE hp.id = live_streams.host_id AND hp.age_tier = 'teen'
          )
        )
      END
    )
  );

CREATE POLICY "live_streams_owner_insert"
  ON public.live_streams
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = host_id);

CREATE POLICY "live_streams_safe_space_update"
  ON public.live_streams
  FOR UPDATE
  TO authenticated
  USING (
    (select auth.uid()) = host_id
    OR (
      is_live = TRUE
      AND COALESCE(status, 'live') <> 'ended'
      AND (
        CASE
          WHEN EXISTS (
            SELECT 1 FROM public.profiles vp
            WHERE vp.id = (select auth.uid()) AND vp.age_tier = 'teen'
          ) THEN COALESCE(live_streams.host_age_tier, 'adult') = 'teen'
          ELSE COALESCE(live_streams.host_age_tier, 'adult') <> 'teen'
        END
      )
    )
  )
  WITH CHECK (TRUE);

CREATE POLICY "live_streams_owner_delete"
  ON public.live_streams
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = host_id);

ALTER TABLE public.live_viewer_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "live_viewer_sessions_select" ON public.live_viewer_sessions;
DROP POLICY IF EXISTS "live_viewer_sessions_owner_insert" ON public.live_viewer_sessions;
DROP POLICY IF EXISTS "live_viewer_sessions_owner_update" ON public.live_viewer_sessions;
DROP POLICY IF EXISTS "live_viewer_sessions_owner_delete" ON public.live_viewer_sessions;

CREATE POLICY "live_viewer_sessions_select"
  ON public.live_viewer_sessions
  FOR SELECT
  TO authenticated
  USING (
    (select auth.uid()) = viewer_id
    OR EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_viewer_sessions.stream_id
        AND ls.host_id = (select auth.uid())
    )
  );

CREATE POLICY "live_viewer_sessions_owner_insert"
  ON public.live_viewer_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = viewer_id);

CREATE POLICY "live_viewer_sessions_owner_update"
  ON public.live_viewer_sessions
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = viewer_id)
  WITH CHECK ((select auth.uid()) = viewer_id);

CREATE POLICY "live_viewer_sessions_owner_delete"
  ON public.live_viewer_sessions
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = viewer_id);

-- 5. Ensure Living Community, Pillar 4, and Creator Bounty tables all have RLS enabled
ALTER TABLE public.persona_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.persona_action_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_pulse_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_engine_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_relay_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pillar4_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_order_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_country_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_custom_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_bounty_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_bounty_claims ENABLE ROW LEVEL SECURITY;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

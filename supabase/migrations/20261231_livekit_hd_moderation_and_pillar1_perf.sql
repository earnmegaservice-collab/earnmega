-- HorPal Live HD Overhaul: Moderation (Mute + Block), Viewers-Only Lock Chat,
-- Live Polls, Q&A Spotlight, Slow Mode, Editable Live Goal & Performance Indexes.

-- 1. Extend public.live_streams with viewers-only chat lock, pinned message, slow mode, and editable goal
ALTER TABLE public.live_streams
  ADD COLUMN IF NOT EXISTS is_chat_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pinned_message TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS slow_mode_seconds INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS goal_title TEXT DEFAULT 'Live Gift Goal',
  ADD COLUMN IF NOT EXISTS goal_target INTEGER NOT NULL DEFAULT 500;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'live_streams_slow_mode_seconds_check'
      AND conrelid = 'public.live_streams'::regclass
  ) THEN
    ALTER TABLE public.live_streams
      ADD CONSTRAINT live_streams_slow_mode_seconds_check
      CHECK (slow_mode_seconds >= 0 AND slow_mode_seconds <= 120);
  END IF;
END $$;

-- 2. Per-stream moderation table (mute / block scoped strictly to stream_id)
CREATE TABLE IF NOT EXISTS public.live_stream_moderation (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('mute', 'block')),
  username TEXT DEFAULT NULL,
  avatar_url TEXT DEFAULT NULL,
  created_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(stream_id, user_id, action)
);

CREATE INDEX IF NOT EXISTS idx_live_stream_moderation_stream_action
  ON public.live_stream_moderation (stream_id, action);

CREATE INDEX IF NOT EXISTS idx_live_stream_moderation_stream_user
  ON public.live_stream_moderation (stream_id, user_id);

ALTER TABLE public.live_stream_moderation ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_stream_moderation_select_host_or_self ON public.live_stream_moderation;
CREATE POLICY live_stream_moderation_select_host_or_self
  ON public.live_stream_moderation
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_moderation.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS live_stream_moderation_insert_host ON public.live_stream_moderation;
CREATE POLICY live_stream_moderation_insert_host
  ON public.live_stream_moderation
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_moderation.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS live_stream_moderation_delete_host ON public.live_stream_moderation;
CREATE POLICY live_stream_moderation_delete_host
  ON public.live_stream_moderation
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_moderation.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

-- 3. Real-time live polls
CREATE TABLE IF NOT EXISTS public.live_stream_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  host_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  options JSONB NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 60,
  ends_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_stream_polls_stream_active
  ON public.live_stream_polls (stream_id, is_active, created_at DESC);

ALTER TABLE public.live_stream_polls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_stream_polls_auth_select ON public.live_stream_polls;
CREATE POLICY live_stream_polls_auth_select
  ON public.live_stream_polls
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS live_stream_polls_host_insert ON public.live_stream_polls;
CREATE POLICY live_stream_polls_host_insert
  ON public.live_stream_polls
  FOR INSERT
  TO authenticated
  WITH CHECK (
    host_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_polls.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS live_stream_polls_host_update ON public.live_stream_polls;
CREATE POLICY live_stream_polls_host_update
  ON public.live_stream_polls
  FOR UPDATE
  TO authenticated
  USING (host_id = (SELECT auth.uid()))
  WITH CHECK (host_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS live_stream_polls_host_delete ON public.live_stream_polls;
CREATE POLICY live_stream_polls_host_delete
  ON public.live_stream_polls
  FOR DELETE
  TO authenticated
  USING (host_id = (SELECT auth.uid()));

-- 4. Poll votes (1 vote per user per poll)
CREATE TABLE IF NOT EXISTS public.live_stream_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.live_stream_polls(id) ON DELETE CASCADE,
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(poll_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_live_stream_poll_votes_poll
  ON public.live_stream_poll_votes (poll_id);

ALTER TABLE public.live_stream_poll_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_stream_poll_votes_auth_select ON public.live_stream_poll_votes;
CREATE POLICY live_stream_poll_votes_auth_select
  ON public.live_stream_poll_votes
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS live_stream_poll_votes_self_insert ON public.live_stream_poll_votes;
CREATE POLICY live_stream_poll_votes_self_insert
  ON public.live_stream_poll_votes
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

-- 5. Live Q&A questions + spotlight
CREATE TABLE IF NOT EXISTS public.live_stream_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id UUID NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  avatar_url TEXT DEFAULT NULL,
  question TEXT NOT NULL,
  is_spotlighted BOOLEAN NOT NULL DEFAULT FALSE,
  is_answered BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_stream_questions_stream
  ON public.live_stream_questions (stream_id, is_answered, created_at DESC);

ALTER TABLE public.live_stream_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS live_stream_questions_auth_select ON public.live_stream_questions;
CREATE POLICY live_stream_questions_auth_select
  ON public.live_stream_questions
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS live_stream_questions_self_insert ON public.live_stream_questions;
CREATE POLICY live_stream_questions_self_insert
  ON public.live_stream_questions
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS live_stream_questions_host_update ON public.live_stream_questions;
CREATE POLICY live_stream_questions_host_update
  ON public.live_stream_questions
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_questions.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS live_stream_questions_host_delete ON public.live_stream_questions;
CREATE POLICY live_stream_questions_host_delete
  ON public.live_stream_questions
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.live_streams ls
      WHERE ls.id = live_stream_questions.stream_id
        AND ls.host_id = (SELECT auth.uid())
    )
  );

-- 6. Realtime publication (idempotent)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_moderation;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_polls;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_stream_questions;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

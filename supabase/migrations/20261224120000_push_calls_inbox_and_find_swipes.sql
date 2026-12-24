-- ============================================================================
-- HorPal Flagship Migration: Push Subscriptions, Call Sessions, Notification Inbox & Find Swipes
-- Fully idempotent — safe to re-run on existing production databases.
-- Preserves all existing CallContext.tsx columns (room_id, receiver_id, audio/accepted).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. public.push_subscriptions
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT,
  notify_calls BOOLEAN DEFAULT TRUE,
  notify_live BOOLEAN DEFAULT TRUE,
  notify_statuses BOOLEAN DEFAULT TRUE,
  notify_gifts BOOLEAN DEFAULT TRUE,
  notify_messages BOOLEAN DEFAULT TRUE,
  quiet_hours_enabled BOOLEAN DEFAULT FALSE,
  quiet_start_hour INT DEFAULT 23,
  quiet_end_hour INT DEFAULT 7,
  timezone TEXT DEFAULT 'UTC',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS device_label TEXT,
  ADD COLUMN IF NOT EXISTS notify_calls BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notify_live BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notify_statuses BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notify_gifts BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS notify_messages BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS quiet_start_hour INT DEFAULT 23,
  ADD COLUMN IF NOT EXISTS quiet_end_hour INT DEFAULT 7,
  ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Deduplicate any duplicate endpoints before ensuring unique constraint
DELETE FROM public.push_subscriptions a
USING public.push_subscriptions b
WHERE a.endpoint = b.endpoint
  AND a.created_at < b.created_at;

CREATE UNIQUE INDEX IF NOT EXISTS idx_push_subscriptions_endpoint_unique
  ON public.push_subscriptions(endpoint);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage their own push subscriptions" ON public.push_subscriptions;
DROP POLICY IF EXISTS "push_subscriptions_manage_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_manage_own"
  ON public.push_subscriptions
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- 2. public.call_sessions (idempotent upgrade compatible with legacy CallContext)
CREATE TABLE IF NOT EXISTS public.call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  call_type TEXT NOT NULL DEFAULT 'video',
  room_name TEXT,
  room_id TEXT,
  caller_name TEXT NOT NULL DEFAULT 'Caller',
  caller_avatar TEXT,
  group_id UUID,
  group_name TEXT,
  is_group BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'ringing',
  participant_ids TEXT[] NOT NULL DEFAULT '{}',
  active_participant_ids TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ
);

ALTER TABLE public.call_sessions
  ADD COLUMN IF NOT EXISTS callee_id UUID,
  ADD COLUMN IF NOT EXISTS receiver_id UUID,
  ADD COLUMN IF NOT EXISTS room_name TEXT,
  ADD COLUMN IF NOT EXISTS room_id TEXT,
  ADD COLUMN IF NOT EXISTS caller_name TEXT DEFAULT 'Caller',
  ADD COLUMN IF NOT EXISTS caller_avatar TEXT,
  ADD COLUMN IF NOT EXISTS group_id UUID,
  ADD COLUMN IF NOT EXISTS group_name TEXT,
  ADD COLUMN IF NOT EXISTS is_group BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS participant_ids TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS active_participant_ids TEXT[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;

-- Backfill dual-alias columns safely
UPDATE public.call_sessions SET callee_id = receiver_id WHERE callee_id IS NULL AND receiver_id IS NOT NULL;
UPDATE public.call_sessions SET receiver_id = callee_id WHERE receiver_id IS NULL AND callee_id IS NOT NULL;
UPDATE public.call_sessions SET room_name = room_id WHERE room_name IS NULL AND room_id IS NOT NULL;
UPDATE public.call_sessions SET room_id = room_name WHERE room_id IS NULL AND room_name IS NOT NULL;

-- Relax old CHECK constraints to accept both legacy ('audio','accepted') and new ('voice','answered')
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'call_sessions_call_type_check' AND conrelid = 'public.call_sessions'::regclass) THEN
    ALTER TABLE public.call_sessions DROP CONSTRAINT call_sessions_call_type_check;
  END IF;
  ALTER TABLE public.call_sessions
    ADD CONSTRAINT call_sessions_call_type_check
    CHECK (call_type IN ('audio', 'voice', 'video'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'call_sessions_status_check' AND conrelid = 'public.call_sessions'::regclass) THEN
    ALTER TABLE public.call_sessions DROP CONSTRAINT call_sessions_status_check;
  END IF;
  ALTER TABLE public.call_sessions
    ADD CONSTRAINT call_sessions_status_check
    CHECK (status IN ('ringing', 'accepted', 'answered', 'declined', 'missed', 'ended'));
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_call_sessions_caller_status ON public.call_sessions(caller_id, status);
CREATE INDEX IF NOT EXISTS idx_call_sessions_callee_status ON public.call_sessions(callee_id, status);
CREATE INDEX IF NOT EXISTS idx_call_sessions_receiver_status ON public.call_sessions(receiver_id, status);
CREATE INDEX IF NOT EXISTS idx_call_sessions_room_name ON public.call_sessions(room_name);

ALTER TABLE public.call_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_sessions REPLICA IDENTITY FULL;

DROP POLICY IF EXISTS "call_sessions_select_policy" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_insert_policy" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_update_policy" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_delete_policy" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_participants_select" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_participants_insert" ON public.call_sessions;
DROP POLICY IF EXISTS "call_sessions_participants_update" ON public.call_sessions;

CREATE POLICY "call_sessions_participants_select"
  ON public.call_sessions
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = caller_id
    OR auth.uid() = callee_id
    OR auth.uid() = receiver_id
    OR auth.uid()::text = ANY(participant_ids)
  );

CREATE POLICY "call_sessions_participants_insert"
  ON public.call_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = caller_id);

CREATE POLICY "call_sessions_participants_update"
  ON public.call_sessions
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = caller_id
    OR auth.uid() = callee_id
    OR auth.uid() = receiver_id
    OR auth.uid()::text = ANY(participant_ids)
  )
  WITH CHECK (
    auth.uid() = caller_id
    OR auth.uid() = callee_id
    OR auth.uid() = receiver_id
    OR auth.uid()::text = ANY(participant_ids)
  );

GRANT SELECT, INSERT, UPDATE ON TABLE public.call_sessions TO authenticated;
GRANT ALL ON TABLE public.call_sessions TO service_role;

-- 3. public.notification_inbox
CREATE TABLE IF NOT EXISTS public.notification_inbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN ('call_missed', 'live', 'status', 'gift', 'match', 'message')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_inbox_user_created
  ON public.notification_inbox(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_inbox_user_unread
  ON public.notification_inbox(user_id, is_read)
  WHERE is_read = FALSE;

ALTER TABLE public.notification_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_inbox REPLICA IDENTITY FULL;

DROP POLICY IF EXISTS "notification_inbox_manage_own" ON public.notification_inbox;
CREATE POLICY "notification_inbox_manage_own"
  ON public.notification_inbox
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, UPDATE, DELETE ON TABLE public.notification_inbox TO authenticated;
GRANT ALL ON TABLE public.notification_inbox TO service_role;

-- 4. public.find_swipes
CREATE TABLE IF NOT EXISTS public.find_swipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('pass', 'like', 'superlike')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(viewer_id, target_id)
);

CREATE INDEX IF NOT EXISTS idx_find_swipes_viewer_created
  ON public.find_swipes(viewer_id, created_at DESC);

ALTER TABLE public.find_swipes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "find_swipes_manage_own" ON public.find_swipes;
CREATE POLICY "find_swipes_manage_own"
  ON public.find_swipes
  FOR ALL
  TO authenticated
  USING (auth.uid() = viewer_id)
  WITH CHECK (auth.uid() = viewer_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.find_swipes TO authenticated;
GRANT ALL ON TABLE public.find_swipes TO service_role;

-- 5. Enable Supabase Realtime cleanly for required tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['call_sessions', 'notification_inbox', 'notifications', 'messages', 'live_gifts'] LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Ensure updated_at helper trigger for push_subscriptions
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_call_sessions_updated_at ON public.call_sessions;
CREATE TRIGGER trg_call_sessions_updated_at
  BEFORE UPDATE ON public.call_sessions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

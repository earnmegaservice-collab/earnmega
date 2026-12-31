-- P0 Emergency Repair: Restore 1-on-1 DMs, Instant Chat/Gifts, and Rock-Solid 1-on-1 & Group Calling
-- Applied to project rbyoqehpntitdjztnmbe

-- 1. Missing compatibility columns referenced by live client & server code
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS coins_gifted integer NOT NULL DEFAULT 0;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS is_view_once boolean NOT NULL DEFAULT false;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS viewed_by jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS client_temp_id text;

-- 2. Full replica identity so Realtime UPDATE/DELETE payloads carry all columns
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.call_sessions REPLICA IDENTITY FULL;

-- 3. Idempotently ensure both tables are in supabase_realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'call_sessions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_sessions;
  END IF;
END $$;

-- 4. Expand call_sessions RLS policies so group members can SELECT and UPDATE their group's calls
DROP POLICY IF EXISTS call_sessions_participants_select ON public.call_sessions;
CREATE POLICY call_sessions_participants_select
  ON public.call_sessions
  FOR SELECT
  USING (
    ((SELECT auth.uid() AS uid) = caller_id)
    OR ((SELECT auth.uid() AS uid) = callee_id)
    OR ((SELECT auth.uid() AS uid) = receiver_id)
    OR (((SELECT auth.uid() AS uid))::text = ANY (participant_ids))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(call_sessions.group_id) AS is_room_member))
  );

DROP POLICY IF EXISTS call_sessions_participants_update ON public.call_sessions;
CREATE POLICY call_sessions_participants_update
  ON public.call_sessions
  FOR UPDATE
  USING (
    ((SELECT auth.uid() AS uid) = caller_id)
    OR ((SELECT auth.uid() AS uid) = callee_id)
    OR ((SELECT auth.uid() AS uid) = receiver_id)
    OR (((SELECT auth.uid() AS uid))::text = ANY (participant_ids))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(call_sessions.group_id) AS is_room_member))
  )
  WITH CHECK (
    ((SELECT auth.uid() AS uid) = caller_id)
    OR ((SELECT auth.uid() AS uid) = callee_id)
    OR ((SELECT auth.uid() AS uid) = receiver_id)
    OR (((SELECT auth.uid() AS uid))::text = ANY (participant_ids))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(call_sessions.group_id) AS is_room_member))
  );

-- 5. Composite performance indexes for sub-100ms 1-on-1 DM fetches & client_temp_id dedupe
CREATE INDEX IF NOT EXISTS idx_messages_dm_pair_created
  ON public.messages (sender_id, receiver_id, created_at DESC)
  WHERE room_id IS NULL AND group_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_dm_pair_rev_created
  ON public.messages (receiver_id, sender_id, created_at DESC)
  WHERE room_id IS NULL AND group_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_messages_client_temp_id
  ON public.messages (client_temp_id)
  WHERE client_temp_id IS NOT NULL;

-- 6. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';

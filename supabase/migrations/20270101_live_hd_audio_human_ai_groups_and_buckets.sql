-- Migration: 20270101_live_hd_audio_human_ai_groups_and_buckets.sql
-- Covers:
-- 1) Live Arena ghost-stream reaper heartbeat column + index
-- 2) AI persona gift-ask cooldown columns on persona_memories
-- 3) Group chat schema enhancements (bio, invite_code, pinned_message_id, muted_by, role, is_muted, last_read_at, reactions, read_by)
-- 4) Dedicated group_polls and group_poll_votes tables with RLS policies

-- 1. Live streams heartbeat column & index
ALTER TABLE public.live_streams
  ADD COLUMN IF NOT EXISTS last_heartbeat_at TIMESTAMPTZ DEFAULT NOW();

UPDATE public.live_streams
SET last_heartbeat_at = COALESCE(started_at, created_at, NOW())
WHERE last_heartbeat_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_live_streams_active_hb
  ON public.live_streams (is_live, status, last_heartbeat_at DESC);

-- 2. Persona gift-ask cooldown tracking
ALTER TABLE public.persona_memories
  ADD COLUMN IF NOT EXISTS last_gift_ask_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS messages_since_gift_ask INTEGER DEFAULT 0;

-- 3. Group rooms & participants & messages schema enhancements
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS invite_code TEXT,
  ADD COLUMN IF NOT EXISTS pinned_message_id UUID,
  ADD COLUMN IF NOT EXISTS muted_by UUID[] DEFAULT '{}';

CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_invite_code_unique
  ON public.rooms (invite_code)
  WHERE invite_code IS NOT NULL;

ALTER TABLE public.room_participants
  ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS is_muted BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS read_by UUID[] DEFAULT '{}';

-- 4. Group polls & votes tables
CREATE TABLE IF NOT EXISTS public.group_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL,
  question TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  allow_multiple BOOLEAN NOT NULL DEFAULT false,
  is_closed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.group_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.group_polls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  option_index INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (poll_id, user_id, option_index)
);

CREATE INDEX IF NOT EXISTS idx_group_polls_room_id ON public.group_polls (room_id);
CREATE INDEX IF NOT EXISTS idx_group_polls_message_id ON public.group_polls (message_id);
CREATE INDEX IF NOT EXISTS idx_group_poll_votes_poll_id ON public.group_poll_votes (poll_id);

ALTER TABLE public.group_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_poll_votes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'group_polls' AND policyname = 'group_polls_member_select'
  ) THEN
    CREATE POLICY group_polls_member_select ON public.group_polls
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.room_participants rp
          WHERE rp.room_id = group_polls.room_id AND rp.user_id = auth.uid() AND COALESCE(rp.is_deleted, false) = false
        )
        OR EXISTS (
          SELECT 1 FROM public.rooms r
          WHERE r.id = group_polls.room_id AND r.created_by = auth.uid()
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'group_polls' AND policyname = 'group_polls_member_insert'
  ) THEN
    CREATE POLICY group_polls_member_insert ON public.group_polls
      FOR INSERT TO authenticated
      WITH CHECK (
        creator_id = auth.uid()
        AND (
          EXISTS (
            SELECT 1 FROM public.room_participants rp
            WHERE rp.room_id = group_polls.room_id AND rp.user_id = auth.uid() AND COALESCE(rp.is_deleted, false) = false
          )
          OR EXISTS (
            SELECT 1 FROM public.rooms r
            WHERE r.id = group_polls.room_id AND r.created_by = auth.uid()
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'group_poll_votes' AND policyname = 'group_poll_votes_member_select'
  ) THEN
    CREATE POLICY group_poll_votes_member_select ON public.group_poll_votes
      FOR SELECT TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.group_polls gp
          WHERE gp.id = group_poll_votes.poll_id
          AND (
            EXISTS (
              SELECT 1 FROM public.room_participants rp
              WHERE rp.room_id = gp.room_id AND rp.user_id = auth.uid() AND COALESCE(rp.is_deleted, false) = false
            )
            OR EXISTS (
              SELECT 1 FROM public.rooms r
              WHERE r.id = gp.room_id AND r.created_by = auth.uid()
            )
          )
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'group_poll_votes' AND policyname = 'group_poll_votes_self_insert'
  ) THEN
    CREATE POLICY group_poll_votes_self_insert ON public.group_poll_votes
      FOR INSERT TO authenticated
      WITH CHECK (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'group_poll_votes' AND policyname = 'group_poll_votes_self_delete'
  ) THEN
    CREATE POLICY group_poll_votes_self_delete ON public.group_poll_votes
      FOR DELETE TO authenticated
      USING (user_id = auth.uid());
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

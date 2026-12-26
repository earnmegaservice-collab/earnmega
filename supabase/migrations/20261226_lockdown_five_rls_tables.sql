-- ============================================================================
-- HorPal Security Hardening Migration (2026-12-26)
-- Locks down the 5 flagged public tables with least-privilege, zero-breakage RLS:
--   1. public.messages
--   2. public.rooms
--   3. public.room_participants
--   4. public.wallet_deposits
--   5. public.affiliate_notifications
--
-- Design guarantees:
--   - Zero infinite RLS recursion via non-exposed `private` schema helpers.
--   - `(SELECT auth.uid())` initPlan caching + B-tree indexes on all policy columns.
--   - Explicit `TO authenticated` scoping; zero `anon` access to private tables.
--   - `service_role` bypasses RLS cleanly for Admin Relay Inbox, Paystack webhooks,
--     and autonomous Living Community AI Persona actions.
--   - Preserves DMs, Real-to-Real connection request acceptance, group chats,
--     invite-link joins, seen/read updates, wallet deposit reads, and affiliate
--     notification reads/mark-read.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Non-exposed `private` schema & SECURITY DEFINER membership helpers
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_master_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT LOWER(COALESCE((SELECT auth.jwt()) ->> 'email', '')) IN (
    'horpalservice@gmail.com',
    'geestablish@gmail.com',
    'earnmegaservice@gmail.com',
    'geemingss@gmail.com',
    'moses@horpal.com',
    'admin@horpal.com'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_room_member(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_room_id IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.room_participants rp
      WHERE rp.room_id = p_room_id
        AND rp.user_id = (SELECT auth.uid())
        AND COALESCE(rp.is_deleted, FALSE) = FALSE
    )
    OR EXISTS (
      SELECT 1
      FROM public.rooms r
      WHERE r.id = p_room_id
        AND r.created_by = (SELECT auth.uid())
    )
  );
$$;

CREATE OR REPLACE FUNCTION private.is_room_admin(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_room_id IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.rooms r
      WHERE r.id = p_room_id
        AND r.created_by = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1
      FROM public.room_participants rp
      WHERE rp.room_id = p_room_id
        AND rp.user_id = (SELECT auth.uid())
        AND LOWER(COALESCE(rp.role, '')) IN ('owner', 'admin')
        AND COALESCE(rp.is_deleted, FALSE) = FALSE
    )
  );
$$;

CREATE OR REPLACE FUNCTION private.room_allows_member_add(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_room_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.rooms r
    WHERE r.id = p_room_id
      AND COALESCE(r.only_admins_can_add_members, FALSE) = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION private.can_self_join_room(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_room_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.rooms r
    WHERE r.id = p_room_id
      AND COALESCE(r.approve_new_members, FALSE) = FALSE
      AND (
        COALESCE(r.is_official, FALSE) = TRUE
        OR EXISTS (
          SELECT 1
          FROM public.group_invites gi
          WHERE gi.group_id = r.id
            AND (gi.expires_at IS NULL OR gi.expires_at > NOW())
            AND (gi.max_uses IS NULL OR COALESCE(gi.uses, 0) < gi.max_uses)
        )
        OR EXISTS (
          SELECT 1
          FROM public.messages m
          WHERE m.room_id = r.id
            AND m.content LIKE '[GROUP_CONFIG_JSON]%'
            AND m.content LIKE '%"invite_code":"%'
        )
      )
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_master_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_master_admin() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_room_member(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_room_member(UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.is_room_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_room_admin(UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.room_allows_member_add(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.room_allows_member_add(UUID) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.can_self_join_room(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_self_join_room(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 1. Performance Indexes for RLS Policy Columns
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_messages_sender_created
  ON public.messages (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_receiver_created
  ON public.messages (receiver_id, created_at DESC)
  WHERE receiver_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_room_created
  ON public.messages (room_id, created_at DESC)
  WHERE room_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_group_created
  ON public.messages (group_id, created_at DESC)
  WHERE group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rooms_created_by
  ON public.rooms (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_room_participants_user_id
  ON public.room_participants (user_id, room_id);

-- ----------------------------------------------------------------------------
-- 2. public.messages — Replace legacy wide-open policies & enable RLS
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow API to insert messages" ON public.messages;
DROP POLICY IF EXISTS "Allow all message operations" ON public.messages;
DROP POLICY IF EXISTS "Allow users to delete messages" ON public.messages;
DROP POLICY IF EXISTS "Allow users to read their own messages" ON public.messages;
DROP POLICY IF EXISTS "Users can insert their own messages" ON public.messages;
DROP POLICY IF EXISTS "Users can read messages they sent or received" ON public.messages;
DROP POLICY IF EXISTS "messages_select_scoped" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_scoped" ON public.messages;
DROP POLICY IF EXISTS "messages_update_scoped" ON public.messages;
DROP POLICY IF EXISTS "messages_delete_scoped" ON public.messages;

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "messages_select_scoped"
  ON public.messages
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = sender_id
    OR (SELECT auth.uid()) = receiver_id
    OR (room_id IS NOT NULL AND (SELECT private.is_room_member(room_id)))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(group_id)))
    OR (SELECT private.is_master_admin())
  );

CREATE POLICY "messages_insert_scoped"
  ON public.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (SELECT auth.uid()) = sender_id
      AND (
        (room_id IS NULL AND group_id IS NULL)
        OR (room_id IS NOT NULL AND (SELECT private.is_room_member(room_id)))
        OR (group_id IS NOT NULL AND (SELECT private.is_room_member(group_id)))
      )
    )
    OR (
      -- Allows real-to-real receiver to accept an incoming connection request
      room_id IS NULL
      AND group_id IS NULL
      AND (SELECT auth.uid()) = receiver_id
      AND content = '[CONNECTION_REQUEST:accepted]'
    )
  );

CREATE POLICY "messages_update_scoped"
  ON public.messages
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = sender_id
    OR (SELECT auth.uid()) = receiver_id
    OR (room_id IS NOT NULL AND (SELECT private.is_room_member(room_id)))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(group_id)))
  )
  WITH CHECK (
    (SELECT auth.uid()) = sender_id
    OR (SELECT auth.uid()) = receiver_id
    OR (room_id IS NOT NULL AND (SELECT private.is_room_member(room_id)))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_member(group_id)))
  );

CREATE POLICY "messages_delete_scoped"
  ON public.messages
  FOR DELETE
  TO authenticated
  USING (
    (SELECT auth.uid()) = sender_id
    OR (room_id IS NULL AND group_id IS NULL AND (SELECT auth.uid()) = receiver_id)
    OR (room_id IS NOT NULL AND (SELECT private.is_room_admin(room_id)))
    OR (group_id IS NOT NULL AND (SELECT private.is_room_admin(group_id)))
  );

-- ----------------------------------------------------------------------------
-- 3. public.rooms — Member/creator scoped reads, creator insert, admin updates/deletes
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "rooms_select_scoped" ON public.rooms;
DROP POLICY IF EXISTS "rooms_insert_creator" ON public.rooms;
DROP POLICY IF EXISTS "rooms_update_admin" ON public.rooms;
DROP POLICY IF EXISTS "rooms_delete_admin" ON public.rooms;

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "rooms_select_scoped"
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (
    created_by = (SELECT auth.uid())
    OR COALESCE(is_official, FALSE) = TRUE
    OR (SELECT private.is_room_member(id))
    OR (SELECT private.can_self_join_room(id))
    OR (SELECT private.is_master_admin())
  );

CREATE POLICY "rooms_insert_creator"
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
  );

CREATE POLICY "rooms_update_admin"
  ON public.rooms
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_room_admin(id)))
  WITH CHECK ((SELECT private.is_room_admin(id)));

CREATE POLICY "rooms_delete_admin"
  ON public.rooms
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_room_admin(id)));

-- ----------------------------------------------------------------------------
-- 4. public.room_participants — Member reads, admin/invite inserts, role-safe updates
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "room_participants_select_scoped" ON public.room_participants;
DROP POLICY IF EXISTS "room_participants_insert_scoped" ON public.room_participants;
DROP POLICY IF EXISTS "room_participants_update_scoped" ON public.room_participants;
DROP POLICY IF EXISTS "room_participants_delete_scoped" ON public.room_participants;

ALTER TABLE public.room_participants ENABLE ROW LEVEL SECURITY;

CREATE POLICY "room_participants_select_scoped"
  ON public.room_participants
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_room_member(room_id))
    OR (SELECT private.is_master_admin())
  );

CREATE POLICY "room_participants_insert_scoped"
  ON public.room_participants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT private.is_room_admin(room_id))
    OR (
      user_id = (SELECT auth.uid())
      AND LOWER(COALESCE(role, 'member')) = 'member'
      AND (SELECT private.can_self_join_room(room_id))
    )
    OR (
      (SELECT private.is_room_member(room_id))
      AND (SELECT private.room_allows_member_add(room_id))
      AND LOWER(COALESCE(role, 'member')) = 'member'
    )
  );

CREATE POLICY "room_participants_update_scoped"
  ON public.room_participants
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_room_admin(room_id))
  )
  WITH CHECK (
    (SELECT private.is_room_admin(room_id))
    OR (
      user_id = (SELECT auth.uid())
      AND LOWER(COALESCE(role, 'member')) = 'member'
    )
  );

CREATE POLICY "room_participants_delete_scoped"
  ON public.room_participants
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.is_room_admin(room_id))
  );

-- ----------------------------------------------------------------------------
-- 5. public.wallet_deposits — Own-user SELECT only; writes strictly server service_role
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "wallet_deposits_select_own" ON public.wallet_deposits;

ALTER TABLE public.wallet_deposits ENABLE ROW LEVEL SECURITY;

CREATE POLICY "wallet_deposits_select_own"
  ON public.wallet_deposits
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 6. public.affiliate_notifications — Own-user SELECT & mark-read UPDATE only
--    (INSERT/DELETE strictly via server service_role)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "affiliate_notifications_select_own" ON public.affiliate_notifications;
DROP POLICY IF EXISTS "affiliate_notifications_update_read_own" ON public.affiliate_notifications;

ALTER TABLE public.affiliate_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "affiliate_notifications_select_own"
  ON public.affiliate_notifications
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "affiliate_notifications_update_read_own"
  ON public.affiliate_notifications
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- Prevent authenticated users from tampering with immutable notification columns on UPDATE
-- (only `read` may be changed by authenticated clients; service_role bypasses)
CREATE OR REPLACE FUNCTION private.guard_affiliate_notification_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', TRUE) = 'authenticated' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.subtitle IS DISTINCT FROM OLD.subtitle
       OR NEW.amount_ghs IS DISTINCT FROM OLD.amount_ghs
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Only read status can be updated on affiliate notifications.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_affiliate_notification_update ON public.affiliate_notifications;
CREATE TRIGGER trg_guard_affiliate_notification_update
  BEFORE UPDATE ON public.affiliate_notifications
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_affiliate_notification_update();

NOTIFY pgrst, 'reload schema';

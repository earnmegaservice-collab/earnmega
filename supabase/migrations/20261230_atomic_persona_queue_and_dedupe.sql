-- =====================================================================================
-- ATOMIC PERSONA ACTION QUEUE LOCKING & DEDUPLICATION
-- Prevents overlapping Vercel/heartbeat ticks from running the same action twice,
-- fixes stuck-job recovery using `locked_at` (instead of `created_at`),
-- cleans up any duplicate pending/processing rows, and enforces a unique partial index
-- preventing duplicate active accept_request / delayed_match jobs per (persona, user).
-- =====================================================================================

ALTER TABLE public.persona_action_queue
  ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;

-- 1. Cancel duplicate active accept_request / delayed_match rows per (persona_id, target_user_id)
--    Keep the earliest created_at row so the first scheduled accept wins.
WITH ranked_accepts AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY persona_id, target_user_id
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.persona_action_queue
  WHERE status IN ('pending', 'processing')
    AND action_type IN ('accept_request', 'delayed_match')
    AND target_user_id IS NOT NULL
)
UPDATE public.persona_action_queue q
SET status = 'cancelled',
    locked_at = NULL,
    last_error = COALESCE(q.last_error, 'Cancelled duplicate active accept/match job')
FROM ranked_accepts r
WHERE q.id = r.id
  AND r.rn > 1;

-- 2. Cancel older duplicate pending reply_dm rows per (persona_id, target_user_id)
--    Keep the newest created_at row so burst messages are coalesced into one reply.
WITH ranked_replies AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY persona_id, target_user_id
      ORDER BY created_at DESC, id DESC
    ) AS rn
  FROM public.persona_action_queue
  WHERE status = 'pending'
    AND action_type = 'reply_dm'
    AND target_user_id IS NOT NULL
)
UPDATE public.persona_action_queue q
SET status = 'cancelled',
    locked_at = NULL,
    last_error = COALESCE(q.last_error, 'Coalesced into newer reply_dm job')
FROM ranked_replies r
WHERE q.id = r.id
  AND r.rn > 1;

-- 3. Unique partial index preventing duplicate active accept_request / delayed_match jobs
CREATE UNIQUE INDEX IF NOT EXISTS uq_persona_action_queue_active_accept
  ON public.persona_action_queue (persona_id, target_user_id)
  WHERE status IN ('pending', 'processing')
    AND action_type IN ('accept_request', 'delayed_match')
    AND target_user_id IS NOT NULL;

-- 4. Partial index for fast due pending queue scans
CREATE INDEX IF NOT EXISTS idx_persona_action_queue_pending_due
  ON public.persona_action_queue (scheduled_for)
  WHERE status = 'pending';

-- 5. Atomic queue claim RPC using FOR UPDATE SKIP LOCKED
CREATE OR REPLACE FUNCTION public.claim_due_persona_actions(
  p_limit INT DEFAULT 12,
  p_job_id UUID DEFAULT NULL,
  p_target_user_id UUID DEFAULT NULL
)
RETURNS SETOF public.persona_action_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 12), 1), 25);
BEGIN
  -- Step A: Self-heal genuinely crashed 'processing' jobs older than 3 minutes since lock time
  UPDATE public.persona_action_queue
  SET status = 'pending',
      locked_at = NULL
  WHERE status = 'processing'
    AND COALESCE(attempts, 0) < 3
    AND COALESCE(locked_at, created_at) <= NOW() - INTERVAL '3 minutes';

  -- Step B: Atomically claim due pending rows with SKIP LOCKED
  IF p_job_id IS NOT NULL THEN
    RETURN QUERY
    WITH claimed AS (
      SELECT id
      FROM public.persona_action_queue
      WHERE id = p_job_id
        AND status = 'pending'
        AND COALESCE(attempts, 0) < 3
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE public.persona_action_queue q
    SET status = 'processing',
        attempts = COALESCE(q.attempts, 0) + 1,
        locked_at = NOW()
    FROM claimed c
    WHERE q.id = c.id
    RETURNING q.*;
  ELSE
    RETURN QUERY
    WITH claimed AS (
      SELECT id
      FROM public.persona_action_queue
      WHERE status = 'pending'
        AND COALESCE(attempts, 0) < 3
        AND scheduled_for <= NOW()
        AND (p_target_user_id IS NULL OR target_user_id = p_target_user_id)
      ORDER BY scheduled_for ASC
      LIMIT v_limit
      FOR UPDATE SKIP LOCKED
    )
    UPDATE public.persona_action_queue q
    SET status = 'processing',
        attempts = COALESCE(q.attempts, 0) + 1,
        locked_at = NOW()
    FROM claimed c
    WHERE q.id = c.id
    RETURNING q.*;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_persona_actions(INT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_persona_actions(INT, UUID, UUID) TO service_role;

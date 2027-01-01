-- =============================================================================
-- 20270101_admin_godmode_promo_recovery_affiliate_usd.sql
-- Admin God-Mode fixes, Treasury lockdown, atomic affiliate withdrawals,
-- promo / voucher / checkout-intent / email-broadcast tables, affiliate analytics.
-- 100% idempotent. Applied live via Supabase MCP (apply_migration).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. PROFILES: single source of truth for the affiliate wallet + admin controls
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS affiliate_available_balance  NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS affiliate_total_withdrawn    NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS affiliate_pending_withdrawal NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS affiliate_lifetime_earned    NUMERIC(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wallet_frozen                BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS wallet_frozen_reason         TEXT,
  ADD COLUMN IF NOT EXISTS muted_until                  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS explore_pinned               BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS explore_pinned_at            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS force_logout_at              TIMESTAMPTZ;

-- One-time reconciliation (idempotent: only touches rows not yet reconciled).
-- The payout RPC historically decremented ONLY affiliate_balance, so
-- affiliate_balance is the correct "available" figure. available_balance_ghs
-- went stale (=> withdrawn money was added back by max(...) readers: the 0+50=75 bug).
UPDATE public.profiles p
SET affiliate_available_balance  = GREATEST(0, COALESCE(p.affiliate_balance, 0)),
    affiliate_total_withdrawn    = GREATEST(COALESCE(p.affiliate_withdrawn, 0), COALESCE(p.total_withdrawn, 0)),
    affiliate_lifetime_earned    = GREATEST(COALESCE(p.affiliate_total_earned, 0), COALESCE(p.total_earnings_ghs, 0)),
    affiliate_pending_withdrawal = COALESCE((
      SELECT SUM(r.amount_ghs) FROM public.pillar2_payout_requests r
      WHERE r.user_id = p.id AND r.status IN ('pending', 'processing')
    ), 0),
    wallet_frozen   = COALESCE(p.is_wallet_frozen, FALSE),
    muted_until     = p.shadow_muted_until,
    explore_pinned  = COALESCE(p.is_pinned_explore, FALSE)
WHERE p.affiliate_available_balance = 0
  AND p.affiliate_total_withdrawn = 0
  AND p.affiliate_lifetime_earned = 0
  AND p.affiliate_pending_withdrawal = 0
  AND (
    COALESCE(p.affiliate_balance, 0) <> 0 OR COALESCE(p.available_balance_ghs, 0) <> 0
    OR COALESCE(p.affiliate_withdrawn, 0) <> 0 OR COALESCE(p.total_withdrawn, 0) <> 0
    OR COALESCE(p.affiliate_total_earned, 0) <> 0 OR COALESCE(p.total_earnings_ghs, 0) <> 0
    OR EXISTS (SELECT 1 FROM public.pillar2_payout_requests r WHERE r.user_id = p.id AND r.status IN ('pending','processing'))
  );

UPDATE public.profiles
SET wallet_frozen = COALESCE(is_wallet_frozen, FALSE)
WHERE wallet_frozen IS DISTINCT FROM COALESCE(is_wallet_frozen, FALSE);
UPDATE public.profiles
SET explore_pinned = COALESCE(is_pinned_explore, FALSE)
WHERE explore_pinned IS DISTINCT FROM COALESCE(is_pinned_explore, FALSE);
UPDATE public.profiles
SET muted_until = shadow_muted_until
WHERE muted_until IS DISTINCT FROM shadow_muted_until;

-- Mirror trigger: legacy columns (affiliate_balance, available_balance_ghs,
-- affiliate_withdrawn, total_withdrawn, affiliate_total_earned, total_earnings_ghs,
-- is_wallet_frozen, shadow_muted_until, is_pinned_explore) are kept in lock-step
-- with the new authoritative columns, so EVERY reader/writer sees ONE number.
CREATE OR REPLACE FUNCTION public.sync_profile_wallet_mirrors()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.affiliate_available_balance := GREATEST(0, COALESCE(NULLIF(NEW.affiliate_available_balance, 0), NEW.affiliate_balance, NEW.available_balance_ghs, 0));
    NEW.affiliate_balance := NEW.affiliate_available_balance;
    NEW.available_balance_ghs := NEW.affiliate_available_balance;
    NEW.affiliate_total_withdrawn := GREATEST(COALESCE(NULLIF(NEW.affiliate_total_withdrawn, 0), NEW.affiliate_withdrawn, NEW.total_withdrawn, 0), 0);
    NEW.affiliate_withdrawn := NEW.affiliate_total_withdrawn;
    NEW.total_withdrawn := NEW.affiliate_total_withdrawn;
    NEW.affiliate_lifetime_earned := GREATEST(COALESCE(NULLIF(NEW.affiliate_lifetime_earned, 0), NEW.affiliate_total_earned, NEW.total_earnings_ghs, 0), 0);
    NEW.affiliate_total_earned := NEW.affiliate_lifetime_earned;
    NEW.total_earnings_ghs := NEW.affiliate_lifetime_earned;
    NEW.wallet_frozen := COALESCE(NEW.wallet_frozen, NEW.is_wallet_frozen, FALSE);
    NEW.is_wallet_frozen := NEW.wallet_frozen;
    NEW.muted_until := COALESCE(NEW.muted_until, NEW.shadow_muted_until);
    NEW.shadow_muted_until := NEW.muted_until;
    NEW.explore_pinned := COALESCE(NEW.explore_pinned, NEW.is_pinned_explore, FALSE);
    NEW.is_pinned_explore := NEW.explore_pinned;
    RETURN NEW;
  END IF;

  -- Available balance trio (authoritative column wins, then legacy writers)
  IF NEW.affiliate_available_balance IS DISTINCT FROM OLD.affiliate_available_balance THEN
    NULL;
  ELSIF NEW.affiliate_balance IS DISTINCT FROM OLD.affiliate_balance THEN
    NEW.affiliate_available_balance := COALESCE(NEW.affiliate_balance, 0);
  ELSIF NEW.available_balance_ghs IS DISTINCT FROM OLD.available_balance_ghs THEN
    NEW.affiliate_available_balance := COALESCE(NEW.available_balance_ghs, 0);
  END IF;
  NEW.affiliate_available_balance := GREATEST(0, COALESCE(NEW.affiliate_available_balance, 0));
  NEW.affiliate_balance := NEW.affiliate_available_balance;
  NEW.available_balance_ghs := NEW.affiliate_available_balance;

  -- Lifetime withdrawn trio
  IF NEW.affiliate_total_withdrawn IS DISTINCT FROM OLD.affiliate_total_withdrawn THEN
    NULL;
  ELSIF NEW.affiliate_withdrawn IS DISTINCT FROM OLD.affiliate_withdrawn THEN
    NEW.affiliate_total_withdrawn := COALESCE(NEW.affiliate_withdrawn, 0);
  ELSIF NEW.total_withdrawn IS DISTINCT FROM OLD.total_withdrawn THEN
    NEW.affiliate_total_withdrawn := COALESCE(NEW.total_withdrawn, 0);
  END IF;
  NEW.affiliate_total_withdrawn := GREATEST(0, COALESCE(NEW.affiliate_total_withdrawn, 0));
  NEW.affiliate_withdrawn := NEW.affiliate_total_withdrawn;
  NEW.total_withdrawn := NEW.affiliate_total_withdrawn;

  -- Lifetime earned trio
  IF NEW.affiliate_lifetime_earned IS DISTINCT FROM OLD.affiliate_lifetime_earned THEN
    NULL;
  ELSIF NEW.affiliate_total_earned IS DISTINCT FROM OLD.affiliate_total_earned THEN
    NEW.affiliate_lifetime_earned := COALESCE(NEW.affiliate_total_earned, 0);
  ELSIF NEW.total_earnings_ghs IS DISTINCT FROM OLD.total_earnings_ghs THEN
    NEW.affiliate_lifetime_earned := COALESCE(NEW.total_earnings_ghs, 0);
  END IF;
  NEW.affiliate_lifetime_earned := GREATEST(0, COALESCE(NEW.affiliate_lifetime_earned, 0));
  NEW.affiliate_total_earned := NEW.affiliate_lifetime_earned;
  NEW.total_earnings_ghs := NEW.affiliate_lifetime_earned;

  -- Wallet frozen pair
  IF NEW.wallet_frozen IS DISTINCT FROM OLD.wallet_frozen THEN
    NEW.is_wallet_frozen := COALESCE(NEW.wallet_frozen, FALSE);
  ELSIF NEW.is_wallet_frozen IS DISTINCT FROM OLD.is_wallet_frozen THEN
    NEW.wallet_frozen := COALESCE(NEW.is_wallet_frozen, FALSE);
  END IF;
  NEW.wallet_frozen := COALESCE(NEW.wallet_frozen, FALSE);
  NEW.is_wallet_frozen := NEW.wallet_frozen;

  -- Mute pair
  IF NEW.muted_until IS DISTINCT FROM OLD.muted_until THEN
    NEW.shadow_muted_until := NEW.muted_until;
  ELSIF NEW.shadow_muted_until IS DISTINCT FROM OLD.shadow_muted_until THEN
    NEW.muted_until := NEW.shadow_muted_until;
  END IF;

  -- Explore pin pair
  IF NEW.explore_pinned IS DISTINCT FROM OLD.explore_pinned THEN
    NEW.is_pinned_explore := COALESCE(NEW.explore_pinned, FALSE);
  ELSIF NEW.is_pinned_explore IS DISTINCT FROM OLD.is_pinned_explore THEN
    NEW.explore_pinned := COALESCE(NEW.is_pinned_explore, FALSE);
  END IF;
  NEW.explore_pinned := COALESCE(NEW.explore_pinned, FALSE);
  NEW.is_pinned_explore := NEW.explore_pinned;
  IF NEW.explore_pinned IS TRUE AND COALESCE(OLD.explore_pinned, FALSE) IS NOT TRUE AND NEW.explore_pinned_at IS NOT DISTINCT FROM OLD.explore_pinned_at THEN
    NEW.explore_pinned_at := NOW();
  ELSIF NEW.explore_pinned IS NOT TRUE THEN
    NEW.explore_pinned_at := NULL;
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_sync_profile_wallet_mirrors ON public.profiles;
CREATE TRIGGER trg_sync_profile_wallet_mirrors
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_wallet_mirrors();

-- Clients (anon / authenticated) may NEVER touch any wallet / moderation column.
CREATE OR REPLACE FUNCTION public.enforce_profiles_entitlement_integrity()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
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
      NEW.affiliate_available_balance := 0.00;
      NEW.affiliate_total_withdrawn := 0.00;
      NEW.affiliate_pending_withdrawal := 0.00;
      NEW.affiliate_lifetime_earned := 0.00;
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
      NEW.wallet_frozen := FALSE;
      NEW.wallet_frozen_reason := NULL;
      NEW.muted_until := NULL;
      NEW.shadow_muted_until := NULL;
      NEW.explore_pinned := FALSE;
      NEW.is_pinned_explore := FALSE;
      NEW.explore_pinned_at := NULL;
      NEW.force_logout_at := NULL;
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
        NEW.affiliate_available_balance IS DISTINCT FROM OLD.affiliate_available_balance OR
        NEW.affiliate_total_withdrawn IS DISTINCT FROM OLD.affiliate_total_withdrawn OR
        NEW.affiliate_pending_withdrawal IS DISTINCT FROM OLD.affiliate_pending_withdrawal OR
        NEW.affiliate_lifetime_earned IS DISTINCT FROM OLD.affiliate_lifetime_earned OR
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
        NEW.is_wallet_frozen IS DISTINCT FROM OLD.is_wallet_frozen OR
        NEW.wallet_frozen IS DISTINCT FROM OLD.wallet_frozen OR
        NEW.wallet_frozen_reason IS DISTINCT FROM OLD.wallet_frozen_reason OR
        NEW.muted_until IS DISTINCT FROM OLD.muted_until OR
        NEW.shadow_muted_until IS DISTINCT FROM OLD.shadow_muted_until OR
        NEW.explore_pinned IS DISTINCT FROM OLD.explore_pinned OR
        NEW.is_pinned_explore IS DISTINCT FROM OLD.is_pinned_explore OR
        NEW.explore_pinned_at IS DISTINCT FROM OLD.explore_pinned_at OR
        NEW.force_logout_at IS DISTINCT FROM OLD.force_logout_at
      ) THEN
        RAISE EXCEPTION 'Forbidden: protected entitlement or balance columns can only be updated by verified server handlers.' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE INDEX IF NOT EXISTS idx_profiles_explore_pinned ON public.profiles (explore_pinned, explore_pinned_at DESC) WHERE explore_pinned IS TRUE;
CREATE INDEX IF NOT EXISTS idx_profiles_muted_until ON public.profiles (muted_until) WHERE muted_until IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. WITHDRAWAL TABLE: fraud flags + reject mode
-- -----------------------------------------------------------------------------
ALTER TABLE public.pillar2_payout_requests
  ADD COLUMN IF NOT EXISTS flagged_fraud BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS flag_reason   TEXT,
  ADD COLUMN IF NOT EXISTS reject_mode   TEXT,
  ADD COLUMN IF NOT EXISTS flagged_at    TIMESTAMPTZ;

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS minimum_payout_ghs NUMERIC(12,2) NOT NULL DEFAULT 5;

-- -----------------------------------------------------------------------------
-- 3. ADMIN WALLET LEDGER + atomic admin adjustment RPC
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_wallet_ledger (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  admin_email    TEXT,
  field          TEXT NOT NULL DEFAULT 'affiliate_available_balance',
  mode           TEXT NOT NULL CHECK (mode IN ('add', 'deduct', 'set')),
  amount         NUMERIC(12,2) NOT NULL,
  balance_before NUMERIC(12,2) NOT NULL,
  balance_after  NUMERIC(12,2) NOT NULL,
  note           TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_wallet_ledger_user ON public.admin_wallet_ledger (user_id, created_at DESC);
ALTER TABLE public.admin_wallet_ledger ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_adjust_affiliate_balance(
  p_user_id UUID, p_mode TEXT, p_amount NUMERIC, p_admin_email TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_amt NUMERIC(12,2);
  v_before NUMERIC(12,2);
  v_after NUMERIC(12,2);
BEGIN
  IF p_mode NOT IN ('add', 'deduct', 'set') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid mode');
  END IF;
  v_amt := ROUND(COALESCE(p_amount, 0), 2);
  IF v_amt < 0 OR v_amt > 10000000 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid amount');
  END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User not found');
  END IF;
  v_before := ROUND(COALESCE(v_prof.affiliate_available_balance, 0), 2);
  v_after := CASE p_mode
    WHEN 'set' THEN v_amt
    WHEN 'add' THEN v_before + v_amt
    ELSE GREATEST(0, v_before - v_amt) END;
  v_after := GREATEST(0, ROUND(v_after, 2));
  UPDATE public.profiles
     SET affiliate_available_balance = v_after, updated_at = NOW()
   WHERE id = p_user_id;
  INSERT INTO public.admin_wallet_ledger (user_id, admin_email, mode, amount, balance_before, balance_after, note)
  VALUES (p_user_id, p_admin_email, p_mode, v_amt, v_before, v_after, p_note);
  RETURN jsonb_build_object(
    'success', true, 'balance_before', v_before, 'balance_after', v_after,
    'affiliate_available_balance', v_after,
    'affiliate_total_withdrawn', v_prof.affiliate_total_withdrawn,
    'affiliate_pending_withdrawal', v_prof.affiliate_pending_withdrawal
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_adjust_affiliate_balance(UUID, TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_affiliate_balance(UUID, TEXT, NUMERIC, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 4. UNHACKABLE ATOMIC WITHDRAWAL REQUEST
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_affiliate_withdrawal_atomic(
  p_user_id UUID,
  p_amount NUMERIC,
  p_payout_method TEXT,
  p_account_holder_name TEXT,
  p_account_number TEXT,
  p_bank_or_network TEXT DEFAULT NULL,
  p_affiliate_phone TEXT DEFAULT NULL,
  p_affiliate_name TEXT DEFAULT NULL,
  p_affiliate_email TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_amount NUMERIC(12,2);
  v_prof public.profiles%ROWTYPE;
  v_min NUMERIC(12,2);
  v_before NUMERIC(12,2);
  v_after NUMERIC(12,2);
  v_req public.pillar2_payout_requests%ROWTYPE;
  v_holder TEXT;
  v_method TEXT;
  v_acct TEXT;
  v_is_crypto BOOLEAN;
  v_flag TEXT := NULL;
  v_recent INT;
  v_verified_left NUMERIC(12,2);
BEGIN
  v_amount := ROUND(COALESCE(p_amount, 0), 2);
  v_holder := TRIM(COALESCE(p_account_holder_name, ''));
  v_method := TRIM(COALESCE(p_payout_method, ''));
  v_acct := TRIM(COALESCE(p_account_number, ''));

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFILE_NOT_FOUND', 'http_status', 404, 'error', 'Affiliate profile not found.');
  END IF;

  IF COALESCE(v_prof.wallet_frozen, FALSE) OR COALESCE(v_prof.is_wallet_frozen, FALSE) THEN
    RETURN jsonb_build_object('success', false, 'code', 'WALLET_FROZEN', 'http_status', 403,
      'error', 'Your wallet is temporarily frozen for security review. Contact horpalservice@gmail.com.');
  END IF;
  IF COALESCE(v_prof.is_banned, FALSE) THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_RESTRICTED', 'http_status', 403, 'error', 'Your account is restricted from payouts.');
  END IF;
  IF char_length(v_holder) < 2 THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_HOLDER_REQUIRED', 'http_status', 400,
      'error', 'Account Holder Name is required (at least 2 characters).');
  END IF;
  IF v_method = '' OR char_length(v_acct) < 4 THEN
    RETURN jsonb_build_object('success', false, 'code', 'PAYOUT_DETAILS_REQUIRED', 'http_status', 400,
      'error', 'Payout method and a valid account / wallet number are required.');
  END IF;
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_AMOUNT', 'http_status', 400, 'error', 'Enter a withdrawal amount greater than 0.');
  END IF;

  SELECT COALESCE(minimum_payout_ghs, 5) INTO v_min FROM public.platform_settings WHERE id = 1;
  v_min := COALESCE(v_min, 5);
  IF v_amount < v_min THEN
    RETURN jsonb_build_object('success', false, 'code', 'BELOW_MINIMUM', 'http_status', 400,
      'error', format('Minimum withdrawal is %s.', TO_CHAR(v_min, 'FM999999990.00')), 'minimum_payout', v_min);
  END IF;

  v_before := ROUND(COALESCE(v_prof.affiliate_available_balance, 0), 2);
  IF v_amount > v_before THEN
    RETURN jsonb_build_object('success', false, 'code', 'INSUFFICIENT_BALANCE', 'http_status', 400,
      'error', format('Insufficient verified affiliate balance. Available: %s', TO_CHAR(v_before, 'FM999999990.00')),
      'available_balance', v_before);
  END IF;

  -- Anomaly detection (request is still recorded as evidence, but flagged for admin)
  v_is_crypto := v_method ILIKE '%usdt%' OR v_method ILIKE '%bep20%' OR v_method ILIKE '%crypto%' OR v_acct ~* '^0x[0-9a-f]{20,}$';
  v_verified_left := GREATEST(0, COALESCE(v_prof.affiliate_lifetime_earned, 0) - COALESCE(v_prof.affiliate_total_withdrawn, 0) - COALESCE(v_prof.affiliate_pending_withdrawal, 0));
  IF v_is_crypto AND v_amount > v_verified_left THEN
    v_flag := 'CRYPTO_EXCEEDS_VERIFIED_COMMISSIONS';
  END IF;
  IF char_length(v_holder) < 4 THEN
    v_flag := CONCAT_WS(' | ', v_flag, 'SHORT_ACCOUNT_HOLDER_NAME');
  END IF;
  SELECT COUNT(*) INTO v_recent FROM public.pillar2_payout_requests
   WHERE user_id = p_user_id AND created_at > NOW() - INTERVAL '24 hours';
  IF v_recent >= 2 THEN
    v_flag := CONCAT_WS(' | ', v_flag, 'RAPID_MULTI_REQUESTS');
  END IF;

  v_after := ROUND(v_before - v_amount, 2);

  UPDATE public.profiles
     SET affiliate_available_balance = v_after,
         affiliate_pending_withdrawal = ROUND(COALESCE(affiliate_pending_withdrawal, 0) + v_amount, 2),
         updated_at = NOW()
   WHERE id = p_user_id;

  INSERT INTO public.pillar2_payout_requests (
    user_id, affiliate_code, affiliate_name, affiliate_email, affiliate_phone, amount_ghs,
    payout_method, account_name, account_number, bank_or_network,
    balance_before_ghs, balance_after_ghs, status, admin_status_note,
    flagged_fraud, flag_reason, flagged_at
  ) VALUES (
    p_user_id,
    COALESCE(NULLIF(TRIM(v_prof.affiliate_code), ''), 'HP-' || UPPER(SUBSTRING(REPLACE(p_user_id::text, '-', ''), 1, 6))),
    COALESCE(NULLIF(TRIM(p_affiliate_name), ''), NULLIF(TRIM(v_prof.full_name), ''), NULLIF(TRIM(v_prof.username), ''), 'HorPal Affiliate'),
    COALESCE(NULLIF(TRIM(p_affiliate_email), ''), NULLIF(TRIM(v_prof.email), ''), ''),
    COALESCE(NULLIF(TRIM(p_affiliate_phone), ''), NULLIF(TRIM(v_prof.pillar2_phone), ''), NULLIF(TRIM(v_prof.phone_number), ''), NULLIF(TRIM(v_prof.phone), '')),
    v_amount, v_method, v_holder, v_acct,
    NULLIF(TRIM(COALESCE(p_bank_or_network, '')), ''),
    v_before, v_after, 'pending',
    CASE WHEN v_flag IS NULL THEN 'Awaiting Admin review' ELSE 'AUTO-FLAGGED: ' || v_flag END,
    v_flag IS NOT NULL, v_flag, CASE WHEN v_flag IS NULL THEN NULL ELSE NOW() END
  ) RETURNING * INTO v_req;

  RETURN jsonb_build_object(
    'success', true, 'request', to_jsonb(v_req),
    'balance_before_ghs', v_before, 'balance_after_ghs', v_after,
    'affiliate_available_balance', v_after,
    'affiliate_pending_withdrawal', ROUND(COALESCE(v_prof.affiliate_pending_withdrawal, 0) + v_amount, 2),
    'flagged', v_flag IS NOT NULL, 'flag_reason', v_flag
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.request_affiliate_withdrawal_atomic(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_affiliate_withdrawal_atomic(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Legacy RPC now delegates to the atomic one (same result shape) so no client path can bypass the guard.
CREATE OR REPLACE FUNCTION public.request_pillar2_payout_rpc(
  p_user_id UUID, p_amount_ghs NUMERIC, p_payout_method TEXT, p_account_name TEXT, p_account_number TEXT,
  p_bank_or_network TEXT DEFAULT NULL, p_affiliate_phone TEXT DEFAULT NULL,
  p_affiliate_name TEXT DEFAULT NULL, p_affiliate_email TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
  SELECT public.request_affiliate_withdrawal_atomic(
    p_user_id, p_amount_ghs, p_payout_method, p_account_name, p_account_number,
    p_bank_or_network, p_affiliate_phone, p_affiliate_name, p_affiliate_email);
$fn$;
REVOKE ALL ON FUNCTION public.request_pillar2_payout_rpc(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_pillar2_payout_rpc(UUID, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- Admin resolution: processing | paid | rejected (refund OR confiscate). Row-locked + idempotent.
DROP FUNCTION IF EXISTS public.admin_update_pillar2_payout_rpc(UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.admin_update_pillar2_payout_rpc(
  p_request_id UUID, p_next_status TEXT, p_admin_note TEXT DEFAULT NULL, p_reject_mode TEXT DEFAULT 'refund'
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_req public.pillar2_payout_requests%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_note TEXT;
  v_upd public.pillar2_payout_requests%ROWTYPE;
  v_mode TEXT := LOWER(COALESCE(NULLIF(TRIM(p_reject_mode), ''), 'refund'));
BEGIN
  IF p_next_status NOT IN ('processing', 'paid', 'rejected') THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid payout status transition.');
  END IF;
  IF v_mode NOT IN ('refund', 'confiscate') THEN v_mode := 'refund'; END IF;

  SELECT * INTO v_req FROM public.pillar2_payout_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Payout request not found.');
  END IF;
  IF v_req.status = 'paid' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This payout request is already marked as Paid & Settled.');
  END IF;
  IF v_req.status = 'rejected' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This payout request has already been Rejected.');
  END IF;
  v_note := NULLIF(TRIM(COALESCE(p_admin_note, '')), '');

  IF v_req.user_id IS NOT NULL THEN
    SELECT * INTO v_prof FROM public.profiles WHERE id = v_req.user_id FOR UPDATE;
  END IF;

  IF p_next_status = 'processing' THEN
    UPDATE public.pillar2_payout_requests
       SET status = 'processing', admin_status_note = COALESCE(v_note, 'Transfer Initiated by Admin'), updated_at = NOW()
     WHERE id = p_request_id RETURNING * INTO v_upd;

  ELSIF p_next_status = 'paid' THEN
    UPDATE public.pillar2_payout_requests
       SET status = 'paid', admin_status_note = COALESCE(v_note, 'Paid & Settled by Admin'),
           processed_at = NOW(), updated_at = NOW()
     WHERE id = p_request_id RETURNING * INTO v_upd;
    IF v_req.user_id IS NOT NULL THEN
      UPDATE public.profiles
         SET affiliate_total_withdrawn = ROUND(COALESCE(affiliate_total_withdrawn, 0) + v_req.amount_ghs, 2),
             affiliate_pending_withdrawal = GREATEST(0, ROUND(COALESCE(affiliate_pending_withdrawal, 0) - v_req.amount_ghs, 2)),
             updated_at = NOW()
       WHERE id = v_req.user_id;
    END IF;

  ELSE -- rejected
    IF v_mode = 'confiscate' THEN
      UPDATE public.pillar2_payout_requests
         SET status = 'rejected', reject_mode = 'confiscate', flagged_fraud = TRUE,
             flag_reason = COALESCE(flag_reason, 'ADMIN_CONFISCATED'), flagged_at = COALESCE(flagged_at, NOW()),
             admin_status_note = COALESCE(v_note, 'Rejected as fraud — funds confiscated'),
             processed_at = NOW(), updated_at = NOW()
       WHERE id = p_request_id RETURNING * INTO v_upd;
      IF v_req.user_id IS NOT NULL THEN
        UPDATE public.profiles
           SET affiliate_pending_withdrawal = GREATEST(0, ROUND(COALESCE(affiliate_pending_withdrawal, 0) - v_req.amount_ghs, 2)),
               wallet_frozen = TRUE,
               wallet_frozen_reason = COALESCE(wallet_frozen_reason, 'Withdrawal rejected as fraud'),
               updated_at = NOW()
         WHERE id = v_req.user_id;
      END IF;
    ELSE
      UPDATE public.pillar2_payout_requests
         SET status = 'rejected', reject_mode = 'refund',
             admin_status_note = COALESCE(v_note, 'Declined by Admin — funds returned to available balance'),
             processed_at = NOW(), updated_at = NOW()
       WHERE id = p_request_id RETURNING * INTO v_upd;
      IF v_req.user_id IS NOT NULL THEN
        UPDATE public.profiles
           SET affiliate_available_balance = ROUND(COALESCE(affiliate_available_balance, 0) + v_req.amount_ghs, 2),
               affiliate_pending_withdrawal = GREATEST(0, ROUND(COALESCE(affiliate_pending_withdrawal, 0) - v_req.amount_ghs, 2)),
               updated_at = NOW()
         WHERE id = v_req.user_id;
      END IF;
    END IF;
  END IF;

  IF v_req.user_id IS NOT NULL THEN
    SELECT * INTO v_prof FROM public.profiles WHERE id = v_req.user_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true, 'request', to_jsonb(v_upd), 'reject_mode', CASE WHEN p_next_status = 'rejected' THEN v_mode ELSE NULL END,
    'affiliate_balance', COALESCE(v_prof.affiliate_available_balance, 0),
    'affiliate_available_balance', COALESCE(v_prof.affiliate_available_balance, 0),
    'affiliate_withdrawn', COALESCE(v_prof.affiliate_total_withdrawn, 0),
    'affiliate_total_withdrawn', COALESCE(v_prof.affiliate_total_withdrawn, 0),
    'affiliate_pending_withdrawal', COALESCE(v_prof.affiliate_pending_withdrawal, 0)
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_update_pillar2_payout_rpc(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_pillar2_payout_rpc(UUID, TEXT, TEXT, TEXT) TO service_role;

-- Renewal-from-balance RPC: read/write ONLY the authoritative column.
CREATE OR REPLACE FUNCTION public.renew_pillar2_license_from_balance_rpc(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_current_bal NUMERIC(12,2);
  v_new_bal NUMERIC(12,2);
  v_now TIMESTAMPTZ := NOW();
  v_expires TIMESTAMPTZ := NOW() + INTERVAL '365 days';
  v_ref TEXT := 'BAL_REN_' || EXTRACT(EPOCH FROM v_now)::BIGINT || '_' || SUBSTRING(REPLACE(p_user_id::TEXT, '-', '') FROM 1 FOR 6);
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found.'; END IF;
  IF COALESCE(v_profile.wallet_frozen, FALSE) THEN
    RAISE EXCEPTION 'Your wallet is temporarily frozen for security review. Contact horpalservice@gmail.com.';
  END IF;
  v_current_bal := COALESCE(v_profile.affiliate_available_balance, 0.00);
  IF v_current_bal < 45.00 THEN
    RAISE EXCEPTION 'Insufficient affiliate balance (GH₵ %). You need at least GH₵ 45.00 to renew from balance.', v_current_bal;
  END IF;
  v_new_bal := ROUND(v_current_bal - 45.00, 2);
  UPDATE public.profiles
     SET affiliate_available_balance = v_new_bal,
         has_paid_pillar2 = TRUE, is_pillar2_paid = TRUE, pillar2_paid_at = v_now, pillar2_expires_at = v_expires,
         license_activated_at = v_now, license_expires_at = v_expires, pillar2_paystack_ref = v_ref, updated_at = v_now
   WHERE id = p_user_id;
  INSERT INTO public.pillar2_passes (paystack_reference, email, amount_ghs, pass_type, claimed_by_user_id, created_at)
  VALUES (v_ref, COALESCE(v_profile.email, v_profile.pillar2_email, 'partner@horpal.com'), 45.00, 'renewal_balance_1yr', p_user_id, v_now)
  ON CONFLICT (paystack_reference) DO NOTHING;
  RETURN jsonb_build_object('success', true, 'reference', v_ref, 'new_balance', v_new_bal,
    'pillar2_paid_at', v_now, 'pillar2_expires_at', v_expires);
END;
$fn$;

-- -----------------------------------------------------------------------------
-- 5. PRODUCT ACCESS (admin Grant / Revoke Course), PROMOS, CHECKOUT INTENTS, EMAIL
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_product_access (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,
  product_id       TEXT NOT NULL,
  granted_by_admin BOOLEAN DEFAULT TRUE,
  source           TEXT DEFAULT 'admin_grant',
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_user_product_access_user ON public.user_product_access (user_id);
ALTER TABLE public.user_product_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own product access" ON public.user_product_access;
CREATE POLICY "Users read own product access" ON public.user_product_access
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type  TEXT,
  actor_email TEXT,
  target_user TEXT,
  summary     TEXT,
  metadata    JSONB DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target ON public.admin_audit_logs (target_user, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_event ON public.admin_audit_logs (event_type, created_at DESC);

CREATE TABLE IF NOT EXISTS public.promo_codes (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  TEXT NOT NULL,
  kind                  TEXT NOT NULL DEFAULT 'discount' CHECK (kind IN ('discount', 'voucher')),
  discount_type         TEXT CHECK (discount_type IN ('percent', 'flat')),
  discount_value        NUMERIC(12,2),
  scope                 TEXT NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'pillar1', 'pillar2', 'pillar3', 'pillar4')),
  voucher_reward_type   TEXT CHECK (voucher_reward_type IN ('coins', 'pro_pass')),
  voucher_reward_amount INTEGER,
  max_uses              INTEGER,
  uses_count            INTEGER NOT NULL DEFAULT 0,
  revenue_ghs           NUMERIC(14,2) NOT NULL DEFAULT 0,
  expires_at            TIMESTAMPTZ,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_by            TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promo_codes_code ON public.promo_codes (UPPER(code));
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_id     UUID NOT NULL REFERENCES public.promo_codes(id) ON DELETE CASCADE,
  user_id      UUID,
  code         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'discount',
  paystack_ref TEXT,
  item_ref     TEXT,
  discount_ghs NUMERIC(12,2) DEFAULT 0,
  revenue_ghs  NUMERIC(12,2) DEFAULT 0,
  reward_note  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- strict 1-redemption-per-user for redeemable vouchers (nobody can farm it)
CREATE UNIQUE INDEX IF NOT EXISTS uq_promo_voucher_one_per_user
  ON public.promo_redemptions (promo_id, user_id) WHERE kind = 'voucher';
CREATE UNIQUE INDEX IF NOT EXISTS uq_promo_discount_one_per_ref
  ON public.promo_redemptions (promo_id, paystack_ref) WHERE kind = 'discount' AND paystack_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo ON public.promo_redemptions (promo_id, created_at DESC);
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.checkout_intents (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID,
  email               TEXT,
  full_name           TEXT,
  country             TEXT,
  pillar              TEXT,
  item_id             TEXT,
  item_name           TEXT,
  amount_ghs          NUMERIC(12,2),
  status              TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'paid', 'abandoned', 'failed')),
  paystack_ref        TEXT,
  promo_code          TEXT,
  checkout_url        TEXT,
  recovery_sent_at    TIMESTAMPTZ,
  recovery_count      INTEGER NOT NULL DEFAULT 0,
  recovery_promo_code TEXT,
  recovered           BOOLEAN NOT NULL DEFAULT FALSE,
  paid_at             TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_checkout_intents_ref ON public.checkout_intents (paystack_ref) WHERE paystack_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_checkout_intents_status ON public.checkout_intents (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkout_intents_user ON public.checkout_intents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkout_intents_email ON public.checkout_intents (LOWER(email));
ALTER TABLE public.checkout_intents ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_email_broadcasts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject          TEXT NOT NULL,
  body             TEXT NOT NULL,
  cta_label        TEXT,
  cta_url          TEXT,
  audience         TEXT NOT NULL DEFAULT 'all_real',
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'paused', 'completed', 'test')),
  total_recipients INTEGER NOT NULL DEFAULT 0,
  sent_count       INTEGER NOT NULL DEFAULT 0,
  failed_count     INTEGER NOT NULL DEFAULT 0,
  gmail_count      INTEGER NOT NULL DEFAULT 0,
  resend_count     INTEGER NOT NULL DEFAULT 0,
  created_by       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at     TIMESTAMPTZ
);
ALTER TABLE public.admin_email_broadcasts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.admin_email_broadcast_recipients (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_id UUID NOT NULL REFERENCES public.admin_email_broadcasts(id) ON DELETE CASCADE,
  user_id      UUID,
  email        TEXT NOT NULL,
  first_name   TEXT,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  provider     TEXT,
  error        TEXT,
  sent_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (broadcast_id, email)
);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_pending ON public.admin_email_broadcast_recipients (broadcast_id, status);
CREATE INDEX IF NOT EXISTS idx_broadcast_recipients_sent_day ON public.admin_email_broadcast_recipients (sent_at) WHERE status = 'sent';
ALTER TABLE public.admin_email_broadcast_recipients ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 6. AFFILIATE: product USD price, click tracking
-- -----------------------------------------------------------------------------
ALTER TABLE public.pillar2_products ADD COLUMN IF NOT EXISTS price_usd NUMERIC(12,2);

CREATE TABLE IF NOT EXISTS public.affiliate_link_clicks (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id     TEXT,
  affiliate_id   UUID,
  affiliate_code TEXT,
  country_code   TEXT,
  visitor_hash   TEXT,
  source         TEXT DEFAULT 'link',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_affiliate_link_clicks_aff ON public.affiliate_link_clicks (affiliate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_link_clicks_code ON public.affiliate_link_clicks (affiliate_code, created_at DESC);
ALTER TABLE public.affiliate_link_clicks ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 7. RLS LOCKDOWN (no client may ever write money / sales / payout rows)
-- -----------------------------------------------------------------------------
-- admin_audit_logs was readable by EVERYONE (leaked passwords in summaries!). Admin-only now.
DROP POLICY IF EXISTS "Allow read admin_audit_logs" ON public.admin_audit_logs;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Master admins read admin_audit_logs" ON public.admin_audit_logs;
CREATE POLICY "Master admins read admin_audit_logs" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (LOWER(COALESCE(auth.jwt() ->> 'email', '')) IN (
    'horpalservice@gmail.com', 'geestablish@gmail.com', 'earnmegaservice@gmail.com',
    'geemingss@gmail.com', 'moses@horpal.com', 'admin@horpal.com'));

-- Anyone could INSERT fake rows into affiliate_sales / affiliate_payouts / affiliate_profiles. Server (service_role) only.
DROP POLICY IF EXISTS "Insert verified sales" ON public.affiliate_sales;
DROP POLICY IF EXISTS "Affiliates can insert own payouts" ON public.affiliate_payouts;
DROP POLICY IF EXISTS "Users can update own affiliate profile" ON public.affiliate_profiles;
ALTER TABLE public.pillar2_payout_requests ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 8. FORENSIC LOCKDOWN of the suspicious USDT BEP20 withdrawal (evidence preserved)
-- -----------------------------------------------------------------------------
UPDATE public.pillar2_payout_requests
   SET flagged_fraud = TRUE,
       flag_reason = 'CRYPTO_EXCEEDS_VERIFIED_COMMISSIONS | SHORT_ACCOUNT_HOLDER_NAME | NO_SALES_NO_DEPOSITS | NO_ADMIN_AUDIT_TRAIL_FOR_BALANCE',
       flagged_at = COALESCE(flagged_at, NOW()),
       admin_status_note = 'LOCKED FOR FRAUD REVIEW — do NOT pay. GH₵ 50,000 balance has no verified commissions, sales or deposits behind it.'
 WHERE account_number ILIKE '0x467da810050d0e426875D%'
    OR (payout_method ILIKE '%usdt%' AND amount_ghs >= 1000);

UPDATE public.profiles
   SET wallet_frozen = TRUE,
       wallet_frozen_reason = 'Security review: unverified balance + USDT BEP20 withdrawal'
 WHERE id IN (SELECT user_id FROM public.pillar2_payout_requests WHERE flagged_fraud AND status IN ('pending', 'processing'))
   AND COALESCE(wallet_frozen, FALSE) IS NOT TRUE;

-- Phantom-balance evidence on the pending GH₵75 request (verified entitlement is GH₵50: 25 was double-counted).
UPDATE public.pillar2_payout_requests r
   SET flag_reason = COALESCE(r.flag_reason, 'BALANCE_BUG_PHANTOM_25'),
       flagged_at = COALESCE(r.flagged_at, NOW()),
       admin_status_note = 'REVIEW: verified entitlement is GH₵ 50.00 (lifetime 75 − paid 25). GH₵ 25 was a double-count from the legacy balance bug.'
 WHERE r.status = 'pending'
   AND r.amount_ghs = 75
   AND r.balance_before_ghs = 75
   AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = r.user_id AND p.affiliate_lifetime_earned = 75 AND p.affiliate_total_withdrawn = 25);

NOTIFY pgrst, 'reload schema';

-- Normalize legacy mirror columns once (trigger copies authoritative -> legacy).
UPDATE public.profiles SET updated_at = updated_at
 WHERE affiliate_balance IS DISTINCT FROM affiliate_available_balance
    OR available_balance_ghs IS DISTINCT FROM affiliate_available_balance
    OR affiliate_withdrawn IS DISTINCT FROM affiliate_total_withdrawn
    OR total_withdrawn IS DISTINCT FROM affiliate_total_withdrawn
    OR affiliate_total_earned IS DISTINCT FROM affiliate_lifetime_earned
    OR total_earnings_ghs IS DISTINCT FROM affiliate_lifetime_earned;
NOTIFY pgrst, 'reload schema';

-- >>> EXTRA SECTIONS APPENDED BELOW BY FEATURE WORK (promo RPCs, etc.) <<<

-- =============================================================================
-- COMPLEMENTARY MIGRATION: pillar2_orders, promo/voucher RPCs, mute triggers,
-- checkout_intents.affiliate_code, pillar2_products.price_usd backfill.
-- =============================================================================
ALTER TABLE public.pillar2_products
  ADD COLUMN IF NOT EXISTS price_updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE OR REPLACE FUNCTION public.touch_pillar2_product_price_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF NEW.price_ghs IS DISTINCT FROM OLD.price_ghs
     OR NEW.commission_rate IS DISTINCT FROM OLD.commission_rate THEN
    NEW.price_updated_at = NOW();
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_pillar2_products_price_updated ON public.pillar2_products;
CREATE TRIGGER trg_pillar2_products_price_updated
  BEFORE UPDATE ON public.pillar2_products
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_pillar2_product_price_updated_at();

CREATE TABLE IF NOT EXISTS public.pillar2_orders (
  reference TEXT PRIMARY KEY,
  order_type TEXT NOT NULL CHECK (order_type IN ('product', 'license', 'renewal')),
  product_id TEXT,
  product_title TEXT,
  include_order_bump BOOLEAN NOT NULL DEFAULT FALSE,
  buyer_user_id UUID,
  buyer_email TEXT NOT NULL,
  buyer_name TEXT,
  buyer_phone TEXT,
  affiliate_ref TEXT,
  affiliate_user_id UUID,
  expected_amount_pesewas INTEGER NOT NULL CHECK (expected_amount_pesewas >= 100),
  expected_currency TEXT NOT NULL DEFAULT 'GHS',
  expected_commission_pesewas INTEGER NOT NULL DEFAULT 0 CHECK (expected_commission_pesewas >= 0),
  expected_commission_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  paid_amount_pesewas INTEGER,
  paid_currency TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'fulfilled', 'amount_mismatch', 'currency_mismatch', 'failed')),
  paystack_payload JSONB,
  fulfilled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pillar2_orders_status ON public.pillar2_orders(status);
CREATE INDEX IF NOT EXISTS idx_pillar2_orders_product_id ON public.pillar2_orders(product_id);
CREATE INDEX IF NOT EXISTS idx_pillar2_orders_buyer_email ON public.pillar2_orders(buyer_email);
ALTER TABLE public.pillar2_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pillar2_orders FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pillar2_orders TO service_role;

ALTER TABLE public.pillar2_orders
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_ghs NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.checkout_intents
  ADD COLUMN IF NOT EXISTS affiliate_code TEXT;

UPDATE public.pillar2_products
   SET price_usd = ROUND((price_ghs / 12.0243)::numeric, 2)
 WHERE price_usd IS NULL
   AND COALESCE(price_ghs, 0) > 0;

CREATE OR REPLACE FUNCTION public.redeem_voucher_atomic(
  p_user_id UUID,
  p_code TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_promo public.promo_codes%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_clean_code TEXT := UPPER(TRIM(COALESCE(p_code, '')));
  v_amt INT;
  v_new_coins INT;
  v_base_exp TIMESTAMPTZ;
  v_new_exp TIMESTAMPTZ;
  v_note TEXT;
BEGIN
  IF v_clean_code = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'EMPTY_CODE', 'error', 'Please enter a voucher code.');
  END IF;

  SELECT * INTO v_promo
    FROM public.promo_codes
   WHERE UPPER(code) = v_clean_code
     AND kind = 'voucher'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CODE', 'error', 'Voucher code not found or invalid.');
  END IF;

  IF v_promo.is_active IS NOT TRUE THEN
    RETURN jsonb_build_object('success', false, 'code', 'INACTIVE_CODE', 'error', 'This voucher code is currently paused.');
  END IF;

  IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at < NOW() THEN
    RETURN jsonb_build_object('success', false, 'code', 'EXPIRED_CODE', 'error', 'This voucher code has expired.');
  END IF;

  IF v_promo.max_uses IS NOT NULL AND COALESCE(v_promo.uses_count, 0) >= v_promo.max_uses THEN
    RETURN jsonb_build_object('success', false, 'code', 'MAX_USES_REACHED', 'error', 'This voucher code has reached its redemption limit.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.promo_redemptions
     WHERE promo_id = v_promo.id
       AND user_id = p_user_id
       AND kind = 'voucher'
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_REDEEMED', 'error', 'You have already redeemed this voucher code.');
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'PROFILE_NOT_FOUND', 'error', 'Account profile not found.');
  END IF;

  IF v_promo.voucher_reward_type = 'coins' THEN
    v_amt := GREATEST(1, COALESCE(v_promo.voucher_reward_amount, 20));
    v_new_coins := GREATEST(COALESCE(v_prof.coins, 0), COALESCE(v_prof.coin_balance, 0)) + v_amt;
    v_note := format('+%s Coins credited', v_amt);

    INSERT INTO public.promo_redemptions (promo_id, user_id, code, kind, reward_note)
    VALUES (v_promo.id, p_user_id, v_promo.code, 'voucher', v_note);

    UPDATE public.profiles
       SET coins = v_new_coins,
           coin_balance = v_new_coins,
           updated_at = NOW()
     WHERE id = p_user_id;

    UPDATE public.promo_codes
       SET uses_count = COALESCE(uses_count, 0) + 1
     WHERE id = v_promo.id;

    RETURN jsonb_build_object(
      'success', true,
      'code', v_promo.code,
      'reward_type', 'coins',
      'reward_amount', v_amt,
      'new_coins', v_new_coins,
      'message', format('Success! +%s Coins added to your wallet.', v_amt)
    );
  ELSE
    v_amt := GREATEST(1, COALESCE(v_promo.voucher_reward_amount, 3));
    v_base_exp := GREATEST(NOW(), COALESCE(v_prof.subscription_expires_at, NOW()));
    v_new_exp := v_base_exp + make_interval(days => v_amt);
    v_note := format('%s-Day Pro Pass activated', v_amt);

    INSERT INTO public.promo_redemptions (promo_id, user_id, code, kind, reward_note)
    VALUES (v_promo.id, p_user_id, v_promo.code, 'voucher', v_note);

    UPDATE public.profiles
       SET subscription_tier = 'pro',
           plan_tier = 'pro',
           is_pro = TRUE,
           is_paid = TRUE,
           subscription_started_at = COALESCE(subscription_started_at, NOW()),
           subscription_expires_at = v_new_exp,
           updated_at = NOW()
     WHERE id = p_user_id;

    UPDATE public.promo_codes
       SET uses_count = COALESCE(uses_count, 0) + 1
     WHERE id = v_promo.id;

    RETURN jsonb_build_object(
      'success', true,
      'code', v_promo.code,
      'reward_type', 'pro_pass',
      'reward_amount', v_amt,
      'subscription_expires_at', v_new_exp,
      'message', format('Success! %s-Day Pro Pass activated on your account.', v_amt)
    );
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.redeem_voucher_atomic(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_voucher_atomic(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.record_promo_discount_redemption(
  p_code TEXT,
  p_user_id UUID,
  p_paystack_ref TEXT,
  p_item_ref TEXT,
  p_discount_ghs NUMERIC,
  p_revenue_ghs NUMERIC
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_promo public.promo_codes%ROWTYPE;
  v_clean_code TEXT := UPPER(TRIM(COALESCE(p_code, '')));
  v_clean_ref TEXT := NULLIF(TRIM(COALESCE(p_paystack_ref, '')), '');
  v_inserted_id UUID;
BEGIN
  IF v_clean_code = '' OR v_clean_ref IS NULL THEN
    RETURN jsonb_build_object('success', false, 'skipped', true);
  END IF;

  SELECT * INTO v_promo
    FROM public.promo_codes
   WHERE UPPER(code) = v_clean_code
     AND kind = 'discount'
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Promo code not found');
  END IF;

  INSERT INTO public.promo_redemptions (
    promo_id, user_id, code, kind, paystack_ref, item_ref, discount_ghs, revenue_ghs
  ) VALUES (
    v_promo.id,
    p_user_id,
    v_promo.code,
    'discount',
    v_clean_ref,
    p_item_ref,
    GREATEST(0, ROUND(COALESCE(p_discount_ghs, 0), 2)),
    GREATEST(0, ROUND(COALESCE(p_revenue_ghs, 0), 2))
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NOT NULL THEN
    UPDATE public.promo_codes
       SET uses_count = COALESCE(uses_count, 0) + 1,
           revenue_ghs = ROUND(COALESCE(revenue_ghs, 0) + GREATEST(0, COALESCE(p_revenue_ghs, 0)), 2)
     WHERE id = v_promo.id;
    RETURN jsonb_build_object('success', true, 'recorded', true, 'redemption_id', v_inserted_id);
  END IF;

  RETURN jsonb_build_object('success', true, 'recorded', false, 'duplicate', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.record_promo_discount_redemption(TEXT, UUID, TEXT, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_promo_discount_redemption(TEXT, UUID, TEXT, TEXT, NUMERIC, NUMERIC) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_not_muted_on_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_actor UUID;
  v_until TIMESTAMPTZ;
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_TABLE_NAME = 'messages' THEN
      v_actor := NEW.sender_id;
    ELSE
      v_actor := NEW.user_id;
    END IF;

    IF v_actor IS NOT NULL THEN
      SELECT muted_until INTO v_until FROM public.profiles WHERE id = v_actor;
      IF v_until IS NOT NULL AND v_until > NOW() THEN
        RAISE EXCEPTION 'USER_MUTED: You are temporarily muted until %', v_until USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_enforce_not_muted_messages ON public.messages;
CREATE TRIGGER trg_enforce_not_muted_messages
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_not_muted_on_write();

DROP TRIGGER IF EXISTS trg_enforce_not_muted_live_comments ON public.live_comments;
CREATE TRIGGER trg_enforce_not_muted_live_comments
  BEFORE INSERT ON public.live_comments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_not_muted_on_write();

DROP TRIGGER IF EXISTS trg_enforce_not_muted_statuses ON public.statuses;
CREATE TRIGGER trg_enforce_not_muted_statuses
  BEFORE INSERT ON public.statuses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_not_muted_on_write();

NOTIFY pgrst, 'reload schema';

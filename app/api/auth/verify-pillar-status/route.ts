import { NextRequest, NextResponse } from 'next/server';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';
import { checkPillarSuspension, pillarNumberToKey } from '@/lib/suspension';
import {
  PillarId,
  computeDaysLeft,
  getBounceBackWarningMessage,
  isValidPaystackRef,
} from '@/utils/pillarAccess';

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
  Pragma: 'no-cache',
  Expires: '0',
};

async function handleVerifyPillarStatus(userIdParam: string | null, pillarParam: string | null) {
  const admin = getAdminClient();

  const rawPillar = Number(pillarParam || 1);
  const targetPillar: PillarId = rawPillar === 2 ? 2 : rawPillar === 3 ? 3 : 1;

  if (!userIdParam || !userIdParam.trim()) {
    return NextResponse.json(
      {
        allowed: false,
        pillar: targetPillar,
        userId: '',
        email: '',
        pillar1Paid: false,
        pillar2Paid: false,
        pillar3Paid: false,
        entitlements: null,
        bounceMessage: getBounceBackWarningMessage(targetPillar, 'your account'),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const userId = userIdParam.trim();

  // Fetch user profile using SUPABASE_SERVICE_ROLE_KEY (includes per-pillar suspension fields)
  let { data: profile } = await admin
    .from('profiles')
    .select(
      'id, email, full_name, username, onboarding_completed, age_tier, account_password, is_suspended, is_banned, status, suspended_pillars, suspension_reason, suspended_at, has_paid_global_chat, global_chat_paystack_ref, has_paid_pillar2, pillar2_paystack_ref, pillar2_paid_at, pillar2_expires_at, has_paid_pillar3, pillar3_paystack_ref, pillar3_tier, pillar3_started_at, pillar3_expires_at'
    )
    .eq('id', userId)
    .maybeSingle();

  let userEmail = normalizeEmail(profile?.email);
  if (!userEmail) {
    try {
      const { data: authUser } = await admin.auth.admin.getUserById(userId);
      if (authUser?.user?.email) {
        userEmail = normalizeEmail(authUser.user.email);
      }
    } catch {
      // Ignore admin lookup failure
    }
  }

  const targetPillarKey = pillarNumberToKey(targetPillar);
  const suspension = checkPillarSuspension(profile, targetPillarKey);
  if (suspension.blocked) {
    return NextResponse.json(
      {
        allowed: false,
        code: 'PILLAR_SUSPENDED',
        error: `Your access to ${suspension.pillarLabel} has been suspended.`,
        suspended: true,
        is_suspended: true,
        is_full_account: suspension.isFullAccount,
        suspended_pillar: targetPillarKey,
        suspended_pillar_label: suspension.pillarLabel,
        suspended_pillars: suspension.suspendedPillars,
        suspension_reason: suspension.reason,
        suspended_at: suspension.suspendedAt,
        pillar: targetPillar,
        userId,
        email: userEmail || profile?.email || '',
        full_name: profile?.full_name || profile?.username || '',
        onboarding_completed: profile?.onboarding_completed === true,
        age_tier: profile?.age_tier || null,
        pillar1Paid: false,
        pillar2Paid: false,
        pillar3Paid: false,
        entitlements: {
          userId,
          email: userEmail || profile?.email || '',
          onboarding_completed: profile?.onboarding_completed === true,
          age_tier: profile?.age_tier || null,
          p1Paid: false,
          p1Ref: null,
          p2Paid: false,
          p2Ref: null,
          p2ExpiresAt: null,
          p2DaysLeft: 0,
          p3Paid: false,
          p3Ref: null,
          p3Tier: 'none',
          p3ExpiresAt: null,
          p3DaysLeft: 0,
        },
        bounceMessage: suspension.reason,
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  // Auto-claim any unclaimed Paystack passes in parallel ONLY for currently unpaid pillars
  let claimedAny = false;
  if (userEmail) {
    const needP1Claim = !profile?.has_paid_global_chat || !isValidPaystackRef(profile?.global_chat_paystack_ref);
    const needP2Claim = !profile?.has_paid_pillar2 || !isValidPaystackRef(profile?.pillar2_paystack_ref);
    const needP3Claim = !profile?.has_paid_pillar3 || !isValidPaystackRef(profile?.pillar3_paystack_ref);

    if (needP1Claim || needP2Claim || needP3Claim) {
      const claimTasks: Promise<boolean>[] = [];

      if (needP1Claim) {
        claimTasks.push(
          (async () => {
            const { data: p1Unclaimed } = await admin
              .from('global_chat_passes')
              .select('paystack_reference')
              .ilike('email', userEmail)
              .or(`claimed_by_user_id.is.null,claimed_by_user_id.eq.${userId}`)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (p1Unclaimed && isValidPaystackRef(p1Unclaimed.paystack_reference)) {
              await Promise.all([
                admin
                  .from('global_chat_passes')
                  .update({ claimed_by_user_id: userId })
                  .eq('paystack_reference', p1Unclaimed.paystack_reference),
                admin
                  .from('profiles')
                  .update({
                    email: userEmail,
                    has_paid_global_chat: true,
                    global_chat_paystack_ref: p1Unclaimed.paystack_reference,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', userId),
              ]);
              return true;
            }
            return false;
          })()
        );
      }

      if (needP2Claim) {
        claimTasks.push(
          (async () => {
            const { data: p2Unclaimed } = await admin
              .from('pillar2_passes')
              .select('paystack_reference, created_at')
              .ilike('email', userEmail)
              .or(`claimed_by_user_id.is.null,claimed_by_user_id.eq.${userId}`)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (p2Unclaimed && isValidPaystackRef(p2Unclaimed.paystack_reference)) {
              const paidAt = p2Unclaimed.created_at || new Date().toISOString();
              const expiresAt = new Date(new Date(paidAt).getTime() + 365 * 86_400_000).toISOString();
              await Promise.all([
                admin
                  .from('pillar2_passes')
                  .update({ claimed_by_user_id: userId })
                  .eq('paystack_reference', p2Unclaimed.paystack_reference),
                admin
                  .from('profiles')
                  .update({
                    email: userEmail,
                    has_paid_pillar2: true,
                    is_pillar2_paid: true,
                    pillar2_paid_at: paidAt,
                    pillar2_expires_at: expiresAt,
                    license_activated_at: paidAt,
                    license_expires_at: expiresAt,
                    pillar2_paystack_ref: p2Unclaimed.paystack_reference,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', userId),
              ]);
              return true;
            }
            return false;
          })()
        );
      }

      if (needP3Claim) {
        claimTasks.push(
          (async () => {
            const { data: p3Unclaimed } = await admin
              .from('pillar3_passes')
              .select('paystack_reference, plan_tier, duration_days, created_at')
              .ilike('email', userEmail)
              .or(`claimed_by_user_id.is.null,claimed_by_user_id.eq.${userId},user_id.eq.${userId}`)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (p3Unclaimed && isValidPaystackRef(p3Unclaimed.paystack_reference)) {
              const startedAt = p3Unclaimed.created_at || new Date().toISOString();
              const days = Number(p3Unclaimed.duration_days || 30);
              const expiresAt = new Date(new Date(startedAt).getTime() + days * 86_400_000).toISOString();
              await Promise.all([
                admin
                  .from('pillar3_passes')
                  .update({ user_id: userId, claimed_by_user_id: userId, claimed: true })
                  .eq('paystack_reference', p3Unclaimed.paystack_reference),
                admin
                  .from('profiles')
                  .update({
                    email: userEmail,
                    has_paid_pillar3: true,
                    pillar3_tier: p3Unclaimed.plan_tier || 'pro',
                    pillar3_started_at: startedAt,
                    pillar3_expires_at: expiresAt,
                    pillar3_paystack_ref: p3Unclaimed.paystack_reference,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', userId),
              ]);
              return true;
            }
            return false;
          })()
        );
      }

      const results = await Promise.all(claimTasks);
      claimedAny = results.some(Boolean);
    }

    // Re-read fresh profile row ONLY if at least one pass was actually claimed
    if (claimedAny) {
      const refreshed = await admin
        .from('profiles')
        .select(
          'id, email, full_name, username, onboarding_completed, age_tier, account_password, is_suspended, is_banned, status, suspended_pillars, suspension_reason, suspended_at, has_paid_global_chat, global_chat_paystack_ref, has_paid_pillar2, pillar2_paystack_ref, pillar2_paid_at, pillar2_expires_at, has_paid_pillar3, pillar3_paystack_ref, pillar3_tier, pillar3_started_at, pillar3_expires_at'
        )
        .eq('id', userId)
        .maybeSingle();
      if (refreshed.data) {
        profile = refreshed.data;
      }
    }
  }

  const nowMs = Date.now();
  const p1Ref = profile?.global_chat_paystack_ref ? String(profile.global_chat_paystack_ref).trim() : null;
  const p2Ref = profile?.pillar2_paystack_ref ? String(profile.pillar2_paystack_ref).trim() : null;
  const p2ExpiresAt = profile?.pillar2_expires_at ? String(profile.pillar2_expires_at) : null;
  const p2ExpiresMs = p2ExpiresAt ? new Date(p2ExpiresAt).getTime() : 0;
  const p3Ref = profile?.pillar3_paystack_ref ? String(profile.pillar3_paystack_ref).trim() : null;
  const p3ExpiresAt = profile?.pillar3_expires_at ? String(profile.pillar3_expires_at) : null;
  const p3ExpiresMs = p3ExpiresAt ? new Date(p3ExpiresAt).getTime() : 0;
  const p3Tier = String(profile?.pillar3_tier || 'none').toLowerCase();

  const shouldVerifyP1 = profile?.has_paid_global_chat === true && isValidPaystackRef(p1Ref);
  const shouldVerifyP2 =
    profile?.has_paid_pillar2 === true &&
    isValidPaystackRef(p2Ref) &&
    Number.isFinite(p2ExpiresMs) &&
    p2ExpiresMs > nowMs;
  const shouldVerifyP3 =
    profile?.has_paid_pillar3 === true &&
    isValidPaystackRef(p3Ref) &&
    p3Tier !== 'none' &&
    Number.isFinite(p3ExpiresMs) &&
    p3ExpiresMs > nowMs;

  // Verify all active pillar passes in parallel instead of sequentially
  const [pillar1Paid, pillar2Paid, pillar3Paid] = await Promise.all([
    shouldVerifyP1
      ? admin
          .from('global_chat_passes')
          .select('paystack_reference')
          .eq('paystack_reference', p1Ref!)
          .maybeSingle()
          .then(({ data }) => Boolean(data?.paystack_reference))
      : Promise.resolve(false),
    shouldVerifyP2
      ? admin
          .from('pillar2_passes')
          .select('paystack_reference')
          .eq('paystack_reference', p2Ref!)
          .maybeSingle()
          .then(async ({ data }) => {
            if (data?.paystack_reference) return true;
            const { data: p2Course } = await admin
              .from('pillar2_unlocked_courses')
              .select('paystack_reference')
              .eq('paystack_reference', p2Ref!)
              .limit(1)
              .maybeSingle();
            return Boolean(p2Course?.paystack_reference);
          })
      : Promise.resolve(false),
    shouldVerifyP3
      ? admin
          .from('pillar3_passes')
          .select('paystack_reference')
          .eq('paystack_reference', p3Ref!)
          .maybeSingle()
          .then(({ data }) => Boolean(data?.paystack_reference))
      : Promise.resolve(false),
  ]);

  const allowed =
    targetPillar === 1 ? pillar1Paid : targetPillar === 2 ? pillar2Paid : pillar3Paid;

  const isOnboarded = profile?.onboarding_completed === true;
  const ageTier = profile?.age_tier || null;

  const entitlements = {
    userId,
    email: userEmail || profile?.email || '',
    onboarding_completed: isOnboarded,
    age_tier: ageTier,
    full_name: profile?.full_name || null,
    username: profile?.username || null,
    p1Paid: pillar1Paid,
    p1Ref: pillar1Paid ? p1Ref : null,
    p2Paid: pillar2Paid,
    p2Ref: pillar2Paid ? p2Ref : null,
    p2ExpiresAt: pillar2Paid ? p2ExpiresAt : null,
    p2DaysLeft: pillar2Paid ? computeDaysLeft(p2ExpiresAt) : 0,
    p3Paid: pillar3Paid,
    p3Ref: pillar3Paid ? p3Ref : null,
    p3Tier: pillar3Paid ? p3Tier : 'none',
    p3ExpiresAt: pillar3Paid ? p3ExpiresAt : null,
    p3DaysLeft: pillar3Paid ? computeDaysLeft(p3ExpiresAt) : 0,
  };

  return NextResponse.json(
    {
      allowed,
      pillar: targetPillar,
      userId,
      email: entitlements.email,
      onboarding_completed: isOnboarded,
      age_tier: ageTier,
      account_password: profile?.account_password || null,
      pillar1Paid,
      pillar2Paid,
      pillar3Paid,
      entitlements,
      bounceMessage: allowed
        ? null
        : getBounceBackWarningMessage(targetPillar, entitlements.email || 'your account'),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    let userId = searchParams.get('userId');
    const pillar = searchParams.get('pillar') || '1';

    if (!userId) {
      const authUser = await getAuthedUser(req, getAdminClient());
      if (authUser?.id) userId = authUser.id;
    }

    return await handleVerifyPillarStatus(userId, pillar);
  } catch (err: any) {
    console.error('[/api/auth/verify-pillar-status GET] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Verification failed', allowed: false },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    let userId = body?.userId ? String(body.userId) : null;
    const pillar = body?.pillar ? String(body.pillar) : '1';

    if (!userId) {
      const authUser = await getAuthedUser(req, getAdminClient());
      if (authUser?.id) userId = authUser.id;
    }

    return await handleVerifyPillarStatus(userId, pillar);
  } catch (err: any) {
    console.error('[/api/auth/verify-pillar-status POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Verification failed', allowed: false },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

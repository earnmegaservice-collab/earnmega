import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceRoleClient, tryGetAuthedUser } from '@/lib/server/safeSpace';
import { checkRateLimit, getClientIp, verifyHumanPassToken } from '@/lib/security/humanVerify';
import {
  ALLOWED_PLATFORMS,
  BountyPlatform,
  canonicalizeVideoUrl,
  computeFraudFlags,
  resolveMilestoneTier,
} from '@/lib/bounty/urlAndFraud';
import { sendCreatorBountyClaimEmails } from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';

const MAX_PROOF_BYTES = 25 * 1024 * 1024; // 25 MB (screenshot or short screen-recording)
const ALLOWED_MIME_PREFIXES = ['image/', 'video/'];
const ALLOWED_PAYOUT_METHODS = new Set(['momo', 'bank_transfer', 'wise_international']);

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const rl = checkRateLimit(ip, 'bounty_claim', 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many submissions. Please wait ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (!user?.id) {
      return NextResponse.json(
        { success: false, error: 'Please sign in before submitting a bounty claim.' },
        { status: 401 }
      );
    }

    const formData = await request.formData();

    // Hidden honeypot
    const honeypot = String(formData.get('website_url') || '').trim();
    if (honeypot) {
      return NextResponse.json({ success: false, error: 'Submission could not be verified.' }, { status: 400 });
    }

    // Human verification shield
    const humanPassToken = String(formData.get('human_pass_token') || '').trim();
    if (!verifyHumanPassToken(humanPassToken)) {
      return NextResponse.json(
        { success: false, error: 'Please complete the human verification shield before submitting.' },
        { status: 400 }
      );
    }

    const platform = String(formData.get('platform') || '').trim().toLowerCase() as BountyPlatform;
    if (!ALLOWED_PLATFORMS.includes(platform)) {
      return NextResponse.json({ success: false, error: 'Invalid platform selected.' }, { status: 400 });
    }

    const rawVideoUrl = String(formData.get('video_url') || '').trim();
    const urlCheck = canonicalizeVideoUrl(platform, rawVideoUrl);
    if (!urlCheck.ok) {
      return NextResponse.json({ success: false, error: (urlCheck as { ok: false; error: string }).error }, { status: 400 });
    }

    const creatorHandle = String(formData.get('creator_handle') || '').trim();
    if (!creatorHandle) {
      return NextResponse.json({ success: false, error: 'Please provide your @handle.' }, { status: 400 });
    }

    const reportedViews = Math.floor(Number(formData.get('reported_views') || 0));
    const reportedLikes = Math.max(0, Math.floor(Number(formData.get('reported_likes') || 0)));
    const reportedComments = Math.max(0, Math.floor(Number(formData.get('reported_comments') || 0)));
    if (!Number.isFinite(reportedViews) || reportedViews < 100000) {
      return NextResponse.json(
        { success: false, error: 'Minimum milestone to submit a claim is 100,000 organic views.' },
        { status: 400 }
      );
    }

    const payoutMethod = String(formData.get('payout_method') || '').trim().toLowerCase();
    if (!ALLOWED_PAYOUT_METHODS.has(payoutMethod)) {
      return NextResponse.json({ success: false, error: 'Please choose a valid payout method.' }, { status: 400 });
    }

    const payoutDetails = String(formData.get('payout_details') || '').trim();
    if (payoutDetails.length < 5) {
      return NextResponse.json(
        { success: false, error: 'Please provide complete payout details (MoMo, Bank, or Wise).' },
        { status: 400 }
      );
    }

    const videoPublishedAt = String(formData.get('video_published_at') || '').trim() || null;
    const ownershipCodeConfirmed = String(formData.get('ownership_code_confirmed') || '') === 'true';

    // Load user's registration
    const { data: reg } = await admin
      .from('creator_bounty_registrations')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!reg?.creator_code) {
      return NextResponse.json(
        { success: false, error: 'Please complete Step 1 first to generate your Creator Code (HP-CR-XXXX).' },
        { status: 400 }
      );
    }

    // Validate proof file upload
    const proofFile = formData.get('analytics_proof');
    if (!(proofFile instanceof File) || proofFile.size === 0) {
      return NextResponse.json(
        { success: false, error: 'Please upload your Creator Studio analytics screenshot or screen-recording.' },
        { status: 400 }
      );
    }
    if (proofFile.size > MAX_PROOF_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Proof file is too large (max 25 MB).' },
        { status: 400 }
      );
    }
    if (!ALLOWED_MIME_PREFIXES.some((p) => (proofFile.type || '').startsWith(p))) {
      return NextResponse.json(
        { success: false, error: 'Proof must be an image screenshot or short video recording.' },
        { status: 400 }
      );
    }

    // Check duplicate canonical URL BEFORE uploading file
    const { data: dup } = await admin
      .from('creator_bounty_claims')
      .select('id')
      .eq('canonical_video_url', urlCheck.canonicalUrl)
      .maybeSingle();

    if (dup) {
      return NextResponse.json(
        {
          success: false,
          error: 'This video URL has already been submitted. Each unique viral video can only be claimed once.',
        },
        { status: 409 }
      );
    }

    // Upload analytics proof to PRIVATE bounty-proofs bucket
    const safeExt = (proofFile.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || 'bin';
    const objectPath = `${user.id}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${safeExt}`;
    const bytes = new Uint8Array(await proofFile.arrayBuffer());

    const { error: uploadErr } = await admin.storage
      .from('bounty-proofs')
      .upload(objectPath, bytes, {
        contentType: proofFile.type || 'application/octet-stream',
        upsert: false,
      });

    if (uploadErr) {
      console.error('[bounty/claim] Proof upload failed:', uploadErr);
      return NextResponse.json(
        { success: false, error: 'Failed to store your analytics proof securely. Please try again.' },
        { status: 500 }
      );
    }

    // Compute milestone tier and automated anti-fraud flags
    const milestone = resolveMilestoneTier(reportedViews);
    const fraud = computeFraudFlags({
      reportedViews,
      reportedLikes,
      reportedComments,
      videoPublishedAt,
      ownershipCodeConfirmed,
      claimHandle: creatorHandle,
      registeredHandle: reg.handle,
    });

    const { data: inserted, error: insErr } = await admin
      .from('creator_bounty_claims')
      .insert({
        registration_id: reg.id,
        user_id: user.id,
        creator_code: reg.creator_code,
        platform,
        video_url: urlCheck.cleanUrl,
        canonical_video_url: urlCheck.canonicalUrl,
        creator_handle: creatorHandle.startsWith('@') ? creatorHandle : `@${creatorHandle}`,
        reported_views: reportedViews,
        reported_likes: reportedLikes,
        reported_comments: reportedComments,
        milestone_tier: milestone.tier,
        reward_amount_ghs: milestone.rewardGhs,
        analytics_proof_path: objectPath,
        payout_method: payoutMethod,
        payout_details_encrypted_or_private: payoutDetails,
        video_published_at: videoPublishedAt,
        ownership_code_confirmed: ownershipCodeConfirmed,
        status: 'pending_audit',
        fraud_flags: fraud.flags,
      })
      .select(
        'id, creator_code, platform, video_url, creator_handle, reported_views, reported_likes, reported_comments, milestone_tier, reward_amount_ghs, payout_method, status, created_at'
      )
      .single();

    if (insErr) {
      if (String(insErr.message || '').toLowerCase().includes('unique')) {
        return NextResponse.json(
          { success: false, error: 'This video has already been submitted.' },
          { status: 409 }
        );
      }
      throw insErr;
    }

    // Non-blocking founder alert & creator receipt emails
    await sendCreatorBountyClaimEmails({
      id: inserted.id,
      creator_code: reg.creator_code,
      creator_handle: inserted.creator_handle,
      creator_email: reg.email || user.email || '',
      creator_name: reg.full_name || 'Creator',
      phone_whatsapp: reg.phone_whatsapp,
      platform,
      video_url: urlCheck.cleanUrl,
      reported_views: reportedViews,
      reported_likes: reportedLikes,
      reported_comments: reportedComments,
      milestone_tier: milestone.tier,
      reward_amount_ghs: milestone.rewardGhs,
      fraud_flags: fraud.flags,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      claim: inserted,
      message: 'Claim submitted! Our audit team will verify your analytics within 48–72 hours.',
    });
  } catch (err: any) {
    console.error('[/api/creator-bounty/claim] Error:', err);
    return NextResponse.json(
      { success: false, error: 'Unable to submit your claim right now. Please try again.' },
      { status: 500 }
    );
  }
}

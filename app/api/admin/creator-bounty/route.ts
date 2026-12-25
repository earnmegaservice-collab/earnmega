import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { sendCreatorBountyStatusEmail } from '@/lib/server/horpalEmails';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  try {
    const [{ data: claims }, { data: regs }] = await Promise.all([
      admin.from('creator_bounty_claims').select('*').order('created_at', { ascending: false }),
      admin.from('creator_bounty_registrations').select('*').order('created_at', { ascending: false }),
    ]);

    const regMap = new Map<string, any>();
    for (const r of regs || []) regMap.set(r.id, r);

    // Attach 15-minute signed URLs to inspect private analytics proofs in Admin
    const enriched = await Promise.all(
      (claims || []).map(async (c: any) => {
        let signedProofUrl: string | null = null;
        if (c.analytics_proof_path) {
          const { data: signed } = await admin.storage
            .from('bounty-proofs')
            .createSignedUrl(c.analytics_proof_path, 900);
          signedProofUrl = signed?.signedUrl || null;
        }
        const reg = regMap.get(c.registration_id) || null;
        return {
          ...c,
          signed_proof_url: signedProofUrl,
          registration: reg,
        };
      })
    );

    return NextResponse.json(
      { success: true, claims: enriched, registrations: regs || [] },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    console.error('[/api/admin/creator-bounty GET] Error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load bounty claims.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  try {
    const body = await request.json().catch(() => ({}));
    const claimId = String(body?.claim_id || '').trim();
    const status = String(body?.status || '').trim();
    const adminNotes = body?.admin_notes ? String(body.admin_notes).trim() : null;
    const payoutReference = body?.payout_reference ? String(body.payout_reference).trim() : null;

    if (!claimId || !['under_review', 'verified_winner', 'paid', 'rejected'].includes(status)) {
      return NextResponse.json({ success: false, error: 'Invalid claim ID or status.' }, { status: 400 });
    }

    const { data: existing } = await admin
      .from('creator_bounty_claims')
      .select('*, registration:creator_bounty_registrations(email, full_name)')
      .eq('id', claimId)
      .single();

    if (!existing) return NextResponse.json({ success: false, error: 'Claim not found.' }, { status: 404 });

    const patch: any = {
      status,
      admin_notes: adminNotes ?? existing.admin_notes,
      reviewed_at: new Date().toISOString(),
    };
    if (status === 'paid') {
      patch.paid_at = new Date().toISOString();
      if (payoutReference) patch.payout_reference = payoutReference;
    }

    const { data: updated, error } = await admin
      .from('creator_bounty_claims')
      .update(patch)
      .eq('id', claimId)
      .select('*')
      .single();
    if (error) throw error;

    const creatorEmail = (existing.registration as any)?.email || '';
    if (creatorEmail) {
      await sendCreatorBountyStatusEmail({
        email: creatorEmail,
        creatorCode: existing.creator_code,
        status,
        rewardGhs: Number(existing.reward_amount_ghs || 20000),
        payoutReference: payoutReference || updated.payout_reference,
        adminNotes,
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, claim: updated });
  } catch (err: any) {
    console.error('[/api/admin/creator-bounty POST] Error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Update failed.' }, { status: 500 });
  }
}

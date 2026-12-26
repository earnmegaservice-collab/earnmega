import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServiceRoleClient, resolveAuthedUser } from '@/lib/server/safeSpace';
import { sendSuspensionAppealEmail } from '@/lib/server/horpalEmails';
import { PILLAR_DISPLAY_LABELS, type SuspensionPillarKey } from '@/lib/suspension';

export const dynamic = 'force-dynamic';

const AppealSchema = z.object({
  pillar: z.enum(['pillar1', 'pillar2', 'pillar3', 'pillar4', 'all']).default('all'),
  appealMessage: z.string().min(10).max(2000),
  suspensionReason: z.string().max(1000).optional(),
  fullName: z.string().max(160).optional(),
  userEmail: z.string().email().optional(),
});

export async function GET(req: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await resolveAuthedUser(req, admin);

    const { data: appeals, error } = await admin
      .from('suspension_appeals')
      .select('id, pillar, appeal_message, status, admin_notes, reviewed_at, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(10);

    if (error) {
      return NextResponse.json({ success: true, appeals: [] });
    }
    return NextResponse.json({ success: true, appeals: appeals || [] });
  } catch {
    return NextResponse.json({ success: false, appeals: [] }, { status: 401 });
  }
}

export async function POST(req: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await resolveAuthedUser(req, admin);
    const parsed = AppealSchema.parse(await req.json());

    const { data: profile } = await admin
      .from('profiles')
      .select('id, email, full_name, username, suspension_reason, suspended_pillars, is_suspended')
      .eq('id', user.id)
      .maybeSingle();

    const userEmail = String(
      profile?.email || user.email || parsed.userEmail || ''
    )
      .trim()
      .toLowerCase();

    if (!userEmail || !userEmail.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Could not determine your account email.' },
        { status: 400 }
      );
    }

    const fullName =
      String(profile?.full_name || profile?.username || parsed.fullName || userEmail.split('@')[0]).trim();
    const pillarKey = parsed.pillar as SuspensionPillarKey;
    const pillarLabel = PILLAR_DISPLAY_LABELS[pillarKey] || pillarKey;
    const suspensionReason =
      String(profile?.suspension_reason || parsed.suspensionReason || 'Account suspension review').trim();

    const { data: appeal, error: insErr } = await admin
      .from('suspension_appeals')
      .insert({
        user_id: user.id,
        user_email: userEmail,
        full_name: fullName,
        pillar: pillarKey,
        appeal_message: parsed.appealMessage.trim(),
        status: 'pending',
      })
      .select('*')
      .single();

    if (insErr) {
      console.error('[appeals/submit] DB insert failed:', insErr);
      return NextResponse.json(
        { success: false, error: 'Could not record your appeal right now. Please try again.' },
        { status: 500 }
      );
    }

    // Immediately email full appeal directly to horpalservice@gmail.com via Gmail SMTP + Resend fallback
    const emailRes = await sendSuspensionAppealEmail({
      appealId: appeal.id,
      userId: user.id,
      fullName,
      userEmail,
      pillarKey,
      pillarLabel,
      suspensionReason,
      appealMessage: parsed.appealMessage.trim(),
    });

    await admin
      .from('admin_audit_logs')
      .insert({
        event_type: 'SUSPENSION_APPEAL',
        actor_email: userEmail,
        target_user: userEmail,
        summary: `[APPEAL SUBMITTED] ${fullName} (${userEmail}) appealed ${pillarLabel}: "${parsed.appealMessage.trim().slice(0, 140)}"`,
      })
      .then(() => {}, () => {});

    return NextResponse.json({
      success: true,
      appeal,
      emailDelivered: emailRes.sent,
      provider: emailRes.provider,
    });
  } catch (err: any) {
    console.error('[appeals/submit] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to submit appeal.' },
      { status: 400 }
    );
  }
}

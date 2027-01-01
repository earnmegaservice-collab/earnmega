import { NextResponse } from 'next/server';
import { getServiceRoleClient, resolveAuthedUser, safeSpaceErrorResponse } from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await resolveAuthedUser(request, admin);

    const body = await request.json().catch(() => ({}));
    const code = String(body?.code || '').trim().toUpperCase();
    if (!code) {
      return NextResponse.json({ success: false, error: 'Please enter a voucher code.' }, { status: 400 });
    }

    const { data, error } = await admin.rpc('redeem_voucher_atomic', {
      p_user_id: user.id,
      p_code: code,
    });

    if (error) {
      return NextResponse.json({ success: false, error: error.message || 'Could not redeem code.' }, { status: 400 });
    }

    if (!data?.success) {
      return NextResponse.json(
        { success: false, code: data?.code || 'REDEEM_FAILED', error: data?.error || 'Voucher could not be redeemed.' },
        { status: data?.code === 'ALREADY_REDEEMED' ? 409 : 400 }
      );
    }

    return NextResponse.json(data);
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

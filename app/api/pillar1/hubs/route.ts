import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SafeSpaceError,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';
import { normalizeInterestList } from '@/lib/pillar1/safeSpace';

export const dynamic = 'force-dynamic';

const AddHubSchema = z.object({
  hub: z.string().trim().min(2).max(40),
});

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });
    const body = AddHubSchema.parse(await request.json().catch(() => ({})));
    const cleanHub = body.hub.trim();

    const currentInterests = normalizeInterestList(profile.interests);
    const currentHubs = normalizeInterestList(profile.hubs);

    const nextInterests = Array.from(
      new Set([...currentInterests, cleanHub])
    ).slice(0, 20);
    const nextHubs = Array.from(
      new Set([...currentHubs, cleanHub])
    ).slice(0, 20);

    // Update interests always; update hubs best-effort in case hubs column is pending migration
    const { error: intErr } = await admin
      .from('profiles')
      .update({ interests: nextInterests })
      .eq('id', user.id);

    if (intErr) {
      throw new SafeSpaceError(500, 'DB_ERROR', 'Could not update your hubs right now.');
    }

    await admin
      .from('profiles')
      .update({ hubs: nextHubs })
      .eq('id', user.id)
      .then(() => {}, () => {});

    return NextResponse.json({
      success: true,
      hub: cleanHub,
      hubs: nextHubs,
      interests: nextInterests,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { loadMember, safeSpaceErrorResponse } from '@/lib/server/safeSpace';
import { isServerProOrPremium, logAiSupportUsage } from '@/lib/server/planTier';
import { cfTranscribeAudio, sanitizeWhiteLabelText } from '@/lib/cloudflare-ai';

export const dynamic = 'force-dynamic';
export const maxDuration = 35;

const TranscribeSchema = z.object({
  audioUrl: z.string().url().max(1500),
  messageId: z.string().uuid().optional(),
  profileId: z.string().uuid().optional(),
});

function isAllowedMediaHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
      ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.toLowerCase()
      : '';
    const r2Host = process.env.R2_PUBLIC_BASE_URL
      ? new URL(process.env.R2_PUBLIC_BASE_URL).hostname.toLowerCase()
      : '';
    return (
      host.endsWith('.supabase.co') ||
      host.endsWith('.r2.dev') ||
      host === 'horpal.com' ||
      host.endsWith('.horpal.com') ||
      (Boolean(supabaseHost) && host === supabaseHost) ||
      (Boolean(r2Host) && host === r2Host)
    );
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: false,
      requireOnboarded: false,
    });

    if (!isServerProOrPremium(profile)) {
      return NextResponse.json(
        {
          success: false,
          code: 'PRO_REQUIRED',
          error: 'Voice Bio & Voice Note Transcripts are exclusive to Pro & Premium members.',
        },
        { status: 403 }
      );
    }

    const body = TranscribeSchema.parse(await request.json().catch(() => ({})));
    if (!isAllowedMediaHost(body.audioUrl)) {
      return NextResponse.json(
        { success: false, error: 'Audio source is not from an authorized HorPal media host.' },
        { status: 400 }
      );
    }

    const urlHash = crypto.createHash('sha256').update(body.audioUrl).digest('hex');

    // 1. Check DB cache FIRST so Whisper only ever runs once per audio file!
    if (body.profileId) {
      const { data: targetProf } = await admin
        .from('profiles')
        .select('voice_bio_url, voice_bio_transcript')
        .eq('id', body.profileId)
        .maybeSingle();
      if (targetProf?.voice_bio_url === body.audioUrl && targetProf?.voice_bio_transcript) {
        return NextResponse.json({
          success: true,
          transcript: targetProf.voice_bio_transcript,
          cached: true,
        });
      }
    }

    if (body.messageId) {
      const { data: msgRow } = await admin
        .from('messages')
        .select('audio_url, audio_transcript')
        .eq('id', body.messageId)
        .maybeSingle();
      if (msgRow?.audio_transcript) {
        return NextResponse.json({
          success: true,
          transcript: msgRow.audio_transcript,
          cached: true,
        });
      }
    }

    const { data: cachedRow } = await admin
      .from('audio_transcript_cache')
      .select('transcript')
      .eq('url_hash', urlHash)
      .maybeSingle();

    if (cachedRow?.transcript) {
      return NextResponse.json({
        success: true,
        transcript: cachedRow.transcript,
        cached: true,
      });
    }

    // 2. Fetch audio file (cap at 10 MB)
    const audioRes = await fetch(body.audioUrl, { signal: AbortSignal.timeout(15000) });
    if (!audioRes.ok) {
      return NextResponse.json(
        { success: false, error: 'Could not download audio for transcription.' },
        { status: 400 }
      );
    }
    const audioBuf = Buffer.from(await audioRes.arrayBuffer());
    if (audioBuf.byteLength === 0 || audioBuf.byteLength > 10 * 1024 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Audio file is empty or exceeds 10 MB limit.' },
        { status: 400 }
      );
    }

    // 3. Transcribe with Cloudflare Whisper
    const tr = await cfTranscribeAudio({
      audioBuffer: audioBuf,
      mimeType: audioRes.headers.get('content-type') || 'audio/webm',
      adminClient: admin,
    });

    if (!tr.ok || !tr.text) {
      return NextResponse.json(
        { success: false, error: tr.error || 'Could not transcribe audio right now.' },
        { status: 503 }
      );
    }

    const cleanTranscript = sanitizeWhiteLabelText(tr.text);

    // 4. Cache permanently in DB
    await admin
      .from('audio_transcript_cache')
      .upsert(
        { url_hash: urlHash, audio_url: body.audioUrl, transcript: cleanTranscript },
        { onConflict: 'url_hash' }
      )
      .then(() => {}, () => {});

    if (body.profileId) {
      await admin
        .from('profiles')
        .update({ voice_bio_transcript: cleanTranscript })
        .eq('id', body.profileId)
        .eq('voice_bio_url', body.audioUrl)
        .then(() => {}, () => {});
    }

    if (body.messageId) {
      await admin
        .from('messages')
        .update({ audio_transcript: cleanTranscript })
        .eq('id', body.messageId)
        .then(() => {}, () => {});
    }

    void logAiSupportUsage(admin, {
      userId: user.id,
      botType: 'pillar1_whisper_transcribe',
      coinsCharged: 0,
      providerUsed: 'cloudflare_whisper',
      tokensEst: Math.ceil(cleanTranscript.length / 4),
    });

    return NextResponse.json({
      success: true,
      transcript: cleanTranscript,
      cached: false,
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

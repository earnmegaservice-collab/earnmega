import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SafeSpaceError,
  loadMember,
  safeSpaceErrorResponse,
  upsertProfileSafe,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const MAX_FRAME_BYTES = 450 * 1024;

const FaceVerifySchema = z
  .object({
    mode: z.enum(['verified', 'manual_review']),
    frame: z.string().max(620000).optional(),
    signals: z
      .object({
        consecutiveFrames: z.number().int().min(0).max(500).optional(),
        confidence: z.number().min(0).max(1).optional(),
        delegate: z.enum(['GPU', 'CPU', 'UPLOAD']).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

function decodeValidatedImage(dataUrl: string): { buffer: Buffer; ext: 'webp' | 'jpg'; mime: string } | null {
  const m = /^data:image\/(webp|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!m) return null;
  const declared = m[1] === 'webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_FRAME_BYTES) return null;

  // Validate magic bytes so arbitrary payloads are never stored
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  if (declared === 'webp' && !isWebp) return null;
  if (declared === 'jpg' && !isJpeg) return null;

  return {
    buffer,
    ext: isWebp ? 'webp' : 'jpg',
    mime: isWebp ? 'image/webp' : 'image/jpeg',
  };
}

export async function POST(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, { requirePillar1: true });
    const rawBody = await request.json().catch(() => null);
    const body = FaceVerifySchema.parse(rawBody);

    if (body.mode === 'verified') {
      if (profile.face_verification_status === 'rejected') {
        throw new SafeSpaceError(
          403,
          'REJECTED_USE_REVIEW',
          'Your previous verification was rejected by Admin. Please submit a Manual Review instead.'
        );
      }
      if (profile.is_face_verified === true && profile.face_verification_status === 'verified') {
        return NextResponse.json({
          success: true,
          status: 'verified',
          is_face_verified: true,
          already_verified: true,
        });
      }
      const frames = Number(body.signals?.consecutiveFrames || 0);
      if (frames < 5) {
        throw new SafeSpaceError(
          400,
          'INSUFFICIENT_FRAMES',
          'Please hold your face steady inside the oval until the scan finishes.'
        );
      }
    }

    let uploadedPath: string | null = null;
    if (body.frame) {
      const decoded = decodeValidatedImage(body.frame);
      if (!decoded) {
        throw new SafeSpaceError(400, 'INVALID_FRAME', 'Invalid verification image format or size.');
      }
      const path = `${user.id}/${Date.now()}.${decoded.ext}`;
      try {
        const { error: uploadErr } = await admin.storage
          .from('face-verifications')
          .upload(path, decoded.buffer, {
            contentType: decoded.mime,
            upsert: false,
          });
        if (!uploadErr) {
          uploadedPath = path;
        } else {
          console.warn('[complete-face-verification] optional private upload warning:', uploadErr.message);
        }
      } catch (e: any) {
        console.warn('[complete-face-verification] storage error:', e?.message || e);
      }
    }

    const coreFields: Record<string, any> =
      body.mode === 'verified'
        ? {
            is_face_verified: true,
            face_verification_status: 'verified',
            face_verified_at: new Date().toISOString(),
          }
        : {
            is_face_verified: false,
            face_verification_status: 'pending_review',
          };

    if (uploadedPath) {
      coreFields.face_verification_selfie_path = uploadedPath;
    }

    const optionalMirrors: Record<string, any> =
      body.mode === 'verified' ? { is_verified: true } : {};

    await upsertProfileSafe(
      admin,
      user.id,
      coreFields,
      optionalMirrors,
      'complete-face-verification',
      'Could not save verification status. Please try again.'
    );

    return NextResponse.json({
      success: true,
      status: body.mode === 'verified' ? 'verified' : 'pending_review',
      is_face_verified: body.mode === 'verified',
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

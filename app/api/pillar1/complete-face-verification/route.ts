import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Resend } from 'resend';
import {
  SafeSpaceError,
  loadMember,
  safeSpaceErrorResponse,
  upsertProfileSafe,
} from '@/lib/server/safeSpace';
import { sendGmailSmtp } from '@/lib/gmailSmtp';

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

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeValidatedImage(
  dataUrl: string
): { buffer: Buffer; ext: 'webp' | 'jpg' | 'png'; mime: string } | null {
  const m = /^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!m) return null;
  const declared = m[1] === 'webp' ? 'webp' : m[1] === 'png' ? 'png' : 'jpg';
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_FRAME_BYTES) return null;

  // Validate magic bytes so arbitrary payloads are never stored
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  const isJpeg =
    buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;

  if (declared === 'webp' && !isWebp) return null;
  if (declared === 'jpg' && !isJpeg) return null;
  if (declared === 'png' && !isPng) return null;

  return {
    buffer,
    ext: isWebp ? 'webp' : isPng ? 'png' : 'jpg',
    mime: isWebp ? 'image/webp' : isPng ? 'image/png' : 'image/jpeg',
  };
}

async function notifyAdminManualReview(params: {
  userId: string;
  name: string;
  username: string;
  email: string;
  country: string;
  hasSelfie: boolean;
  submittedAtIso: string;
}): Promise<{ emailSent: boolean; emailProvider: 'resend' | 'gmail_smtp' | null }> {
  const adminTo = (process.env.ADMIN_CONTACT_EMAIL || 'horpalservice@gmail.com').trim();
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://horpal.com'
  ).replace(/\/+$/, '');
  const adminUrl = `${siteUrl}/geemings-command-x9v2`;
  const formattedTime = new Date(params.submittedAtIso).toUTCString();
  const selfieStatus = params.hasSelfie
    ? 'Selfie attached (view inside Admin Command Center)'
    : 'Submitted without selfie (camera offline)';

  const subject = `⏳ Manual Verification Request: ${params.name} (${params.country})`;
  const text = [
    'A HorPal member requested manual face verification review.',
    '',
    `Name: ${params.name}`,
    `Username: ${params.username}`,
    `Email: ${params.email}`,
    `Country: ${params.country}`,
    `Selfie: ${selfieStatus}`,
    `Submitted: ${formattedTime} (${params.submittedAtIso})`,
    `User ID: ${params.userId}`,
    '',
    `Review & Approve/Reject: ${adminUrl}`,
  ].join('\n');

  const html = `
    <div style="font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #09090b; color: #f4f4f5; border-radius: 16px; overflow: hidden; border: 1px solid #f59e0b;">
      <div style="background: linear-gradient(135deg, #451a03 0%, #09090b 100%); padding: 24px 28px; border-bottom: 1px solid rgba(245, 158, 11, 0.35);">
        <div style="display: inline-block; padding: 4px 12px; border-radius: 999px; background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.5); color: #fbbf24; font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 10px;">
          HorPal Verification Approvals
        </div>
        <h2 style="margin: 0; font-size: 20px; font-weight: 900; color: #ffffff;">
          Manual Verification Requested
        </h2>
        <p style="margin: 8px 0 0; font-size: 13px; color: #d4d4d8;">
          A member is waiting for review in the Admin Command Center.
        </p>
      </div>
      <div style="padding: 24px 28px;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa; width: 130px;">Name</td>
            <td style="padding: 8px 0; color: #ffffff; font-weight: 700;">${escapeHtml(params.name)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa;">Username</td>
            <td style="padding: 8px 0; color: #e4e4e7;">${escapeHtml(params.username)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa;">Email</td>
            <td style="padding: 8px 0; color: #38bdf8;">${escapeHtml(params.email)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa;">Country</td>
            <td style="padding: 8px 0; color: #ffffff;">${escapeHtml(params.country)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa;">Selfie Status</td>
            <td style="padding: 8px 0; color: #fde68a;">${escapeHtml(selfieStatus)}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #a1a1aa;">Timestamp</td>
            <td style="padding: 8px 0; color: #e4e4e7;">${escapeHtml(formattedTime)}</td>
          </tr>
        </table>
        <div style="margin-top: 24px;">
          <a href="${escapeHtml(adminUrl)}" style="display: inline-block; padding: 12px 22px; border-radius: 10px; background: #10b981; color: #052e16; font-weight: 900; font-size: 13px; text-decoration: none; text-transform: uppercase; letter-spacing: 0.05em;">
            Open Verification Approvals
          </a>
        </div>
      </div>
    </div>
  `;

  let emailSent = false;
  let emailProvider: 'resend' | 'gmail_smtp' | null = null;
  let resendError: string | null = null;

  const resendKey = (process.env.RESEND_API_KEY || process.env.RESEND_API_KEY_MAIN || '').trim();
  if (resendKey) {
    try {
      const resend = new Resend(resendKey);
      const from = (
        process.env.RESEND_FROM_EMAIL || 'HorPal Verification <onboarding@resend.dev>'
      ).trim();
      const { error } = await resend.emails.send({
        from,
        to: adminTo,
        subject,
        html,
        text,
      });
      if (!error) {
        emailSent = true;
        emailProvider = 'resend';
      } else {
        resendError = error.message || 'Resend returned an error';
        console.warn('[complete-face-verification] Resend failed, falling back to Gmail SMTP:', resendError);
      }
    } catch (err: any) {
      resendError = err?.message || String(err);
      console.warn('[complete-face-verification] Resend exception, falling back to Gmail SMTP:', resendError);
    }
  }

  if (!emailSent) {
    try {
      const smtpResult = await sendGmailSmtp({
        to: adminTo,
        subject,
        html,
        text,
      });
      if (smtpResult.sent) {
        emailSent = true;
        emailProvider = 'gmail_smtp';
      } else {
        console.error('[complete-face-verification] Admin notification email failed on all providers:', {
          adminTo,
          resendError,
          gmailSmtpError: smtpResult.error || 'Unknown Gmail SMTP error',
        });
      }
    } catch (err: any) {
      console.error('[complete-face-verification] Gmail SMTP fallback exception:', {
        adminTo,
        resendError,
        gmailSmtpError: err?.message || String(err),
      });
    }
  }

  return { emailSent, emailProvider };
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
        let { error: uploadErr } = await admin.storage
          .from('face-verifications')
          .upload(path, decoded.buffer, {
            contentType: decoded.mime,
            upsert: false,
          });

        if (uploadErr && /not found|does not exist|bucket/i.test(uploadErr.message || '')) {
          try {
            await admin.storage.createBucket('face-verifications', { public: false });
            const retry = await admin.storage
              .from('face-verifications')
              .upload(path, decoded.buffer, {
                contentType: decoded.mime,
                upsert: false,
              });
            uploadErr = retry.error;
          } catch (bucketErr: any) {
            console.warn(
              '[complete-face-verification] createBucket retry warning:',
              bucketErr?.message || bucketErr
            );
          }
        }

        if (!uploadErr) {
          uploadedPath = path;
        } else {
          console.warn(
            '[complete-face-verification] optional private upload warning:',
            uploadErr.message
          );
        }
      } catch (e: any) {
        console.warn('[complete-face-verification] storage error:', e?.message || e);
      }
    }

    const nowIso = new Date().toISOString();
    const coreFields: Record<string, any> =
      body.mode === 'verified'
        ? {
            is_face_verified: true,
            face_verification_status: 'verified',
            face_verified_at: nowIso,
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

    if (body.mode === 'manual_review') {
      const displayName = String(
        profile?.full_name || profile?.username || user.email?.split('@')[0] || 'HorPal Member'
      ).trim();
      const displayUsername = profile?.username ? `@${String(profile.username).replace(/^@+/, '')}` : 'Not set';
      const displayEmail = String(profile?.email || user.email || 'Unknown').trim();
      const displayCountry = String(
        profile?.country_name || profile?.country_code || profile?.country || 'Not detected yet'
      ).trim();

      const { emailSent, emailProvider } = await notifyAdminManualReview({
        userId: user.id,
        name: displayName,
        username: displayUsername,
        email: displayEmail,
        country: displayCountry,
        hasSelfie: Boolean(uploadedPath),
        submittedAtIso: nowIso,
      });

      return NextResponse.json({
        success: true,
        status: 'pending_review',
        is_face_verified: false,
        selfie_uploaded: Boolean(uploadedPath),
        admin_notified: emailSent,
        email_provider: emailProvider,
      });
    }

    return NextResponse.json({
      success: true,
      status: 'verified',
      is_face_verified: true,
      selfie_uploaded: Boolean(uploadedPath),
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}

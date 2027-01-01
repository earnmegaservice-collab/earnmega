// Unified HorPal email sender: Gmail SMTP primary with automatic Resend fallback.
import { Resend } from 'resend';
import { sendGmailSmtp } from '@/lib/gmailSmtp';

export interface SendHorPalEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export interface SendHorPalEmailResult {
  sent: boolean;
  provider: 'gmail' | 'resend' | 'none';
  error?: string;
}

export async function sendHorPalEmail(
  opts: SendHorPalEmailOptions
): Promise<SendHorPalEmailResult> {
  const cleanTo = String(opts.to || '').trim().toLowerCase();
  if (!cleanTo || !cleanTo.includes('@')) {
    return { sent: false, provider: 'none', error: 'Invalid recipient email address' };
  }

  // 1. Primary: Gmail SMTP
  let gmailErr = 'Gmail SMTP failed';
  try {
    const gmailRes = await sendGmailSmtp({
      to: cleanTo,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      replyTo: opts.replyTo || 'horpalservice@gmail.com',
    });
    if (gmailRes?.sent) {
      return { sent: true, provider: 'gmail' };
    }
    gmailErr = String(gmailRes?.error || 'Gmail SMTP failed');
  } catch (e: any) {
    gmailErr = String(e?.message || 'Gmail SMTP exception');
  }

  // 2. Fallback: Resend API
  const resendKey =
    process.env.RESEND_API_KEY ||
    process.env.RESEND_API_KEY_MAIN ||
    process.env.RESEND_API_KEY_AFFILIATE;

  if (resendKey) {
    try {
      const resend = new Resend(resendKey);
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'HorPal Official <onboarding@resend.dev>';
      const { error } = await resend.emails.send({
        from: fromEmail,
        to: [cleanTo],
        replyTo: opts.replyTo || 'horpalservice@gmail.com',
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      });
      if (!error) {
        return { sent: true, provider: 'resend' };
      }
      return {
        sent: false,
        provider: 'none',
        error: `Gmail: ${gmailErr} | Resend: ${error.message || 'error'}`,
      };
    } catch (reErr: any) {
      return {
        sent: false,
        provider: 'none',
        error: `Gmail: ${gmailErr} | Resend: ${reErr?.message || 'exception'}`,
      };
    }
  }

  return {
    sent: false,
    provider: 'none',
    error: `Gmail: ${gmailErr} (Resend API key not configured)`,
  };
}

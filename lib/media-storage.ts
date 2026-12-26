// Zero-egress-ready Media Storage Abstraction.
// Automatically uploads to Cloudflare R2 (via lightweight AWS SigV4 PUT, zero SDK bloat)
// whenever R2_ACCOUNT_ID + R2_ACCESS_KEY_ID + R2_SECRET_ACCESS_KEY + R2_BUCKET_NAME + R2_PUBLIC_BASE_URL
// are configured, and seamlessly uses Supabase Storage today (or as automatic failover).

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface MediaUploadOptions {
  bucket: string;
  path: string;
  body: Buffer | Uint8Array;
  contentType: string;
  cacheControl?: string;
  upsert?: boolean;
}

export interface MediaUploadResult {
  ok: boolean;
  publicUrl: string | null;
  provider: 'r2' | 'supabase' | 'none';
  error?: string;
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
}

function getR2Config(): R2Config | null {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicBaseUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function sha256Hex(data: Buffer | Uint8Array | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986Path(rawPath: string): string {
  return rawPath
    .replace(/^\/+/, '')
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
}

async function putObjectToR2(cfg: R2Config, key: string, body: Buffer | Uint8Array, contentType: string, cacheControl: string): Promise<string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const cleanKey = encodeRfc3986Path(key);
  const canonicalUri = `/${encodeURIComponent(cfg.bucketName)}/${cleanKey}`;
  const payloadHash = sha256Hex(body);

  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'cache-control;content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const bodyBlob = new Blob([new Uint8Array(body)], { type: contentType });
  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      Host: host,
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: bodyBlob,
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`R2 upload failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  return `${cfg.publicBaseUrl}/${cleanKey}`;
}

export async function uploadMediaObject(
  admin: SupabaseClient,
  opts: MediaUploadOptions
): Promise<MediaUploadResult> {
  const cleanPath = opts.path.replace(/^\/+/, '');
  const cacheControl = opts.cacheControl || 'public, max-age=31536000, immutable';

  // 1. Prefer Cloudflare R2 when configured (zero egress fees)
  const r2 = getR2Config();
  if (r2) {
    try {
      const r2Key = `${opts.bucket}/${cleanPath}`;
      const publicUrl = await putObjectToR2(r2, r2Key, opts.body, opts.contentType, cacheControl);
      return { ok: true, publicUrl, provider: 'r2' };
    } catch (r2Err: any) {
      console.warn('[media-storage] R2 upload warning, falling back to Supabase Storage:', r2Err?.message);
    }
  }

  // 2. Supabase Storage primary / fallback
  try {
    const { error: uploadErr } = await admin.storage
      .from(opts.bucket)
      .upload(cleanPath, opts.body, {
        contentType: opts.contentType,
        upsert: opts.upsert !== false,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      return { ok: false, publicUrl: null, provider: 'none', error: uploadErr.message };
    }

    const { data: pub } = admin.storage.from(opts.bucket).getPublicUrl(cleanPath);
    if (!pub?.publicUrl) {
      return { ok: false, publicUrl: null, provider: 'none', error: 'Missing public URL' };
    }

    return { ok: true, publicUrl: pub.publicUrl, provider: 'supabase' };
  } catch (err: any) {
    return {
      ok: false,
      publicUrl: null,
      provider: 'none',
      error: err?.message || 'Storage upload failed',
    };
  }
}

import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface HealthCheckItem {
  id: string;
  label: string;
  category: 'schema' | 'table' | 'env';
  ok: boolean;
  code?: string | null;
  detail: string;
  sqlFix?: string;
}

const SCHEMA_RELOAD_SQL = `NOTIFY pgrst, 'reload schema';\nSELECT pg_notification_queue_usage();`;

export async function GET(request: Request) {
  const auth = await requireMasterAdmin(request);
  if (!auth.ok || !auth.admin) return auth.response!;
  const admin = auth.admin;

  const checks: HealthCheckItem[] = [];
  const sqlFixBlocks: string[] = [];

  // 1. Check required columns on public.profiles
  const profileColumnChecks: Array<{ col: string; sqlFix: string }> = [
    {
      col: 'is_vip',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT FALSE;',
    },
    {
      col: 'persona_kind',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS persona_kind TEXT DEFAULT NULL;',
    },
    {
      col: 'persona_bucket',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS persona_bucket TEXT DEFAULT NULL;',
    },
    {
      col: 'persona_ai_provider',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS persona_ai_provider TEXT DEFAULT NULL;',
    },
    {
      col: 'persona_seed_key',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS persona_seed_key TEXT;',
    },
    {
      col: 'persona_is_ready',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS persona_is_ready BOOLEAN DEFAULT FALSE;',
    },
    {
      col: 'voice_bio_url',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS voice_bio_url TEXT;',
    },
    {
      col: 'spotlight_until',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS spotlight_until TIMESTAMPTZ;',
    },
    {
      col: 'streak_freezes_remaining',
      sqlFix: 'ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS streak_freezes_remaining INT DEFAULT 1;',
    },
    {
      col: 'hubs',
      sqlFix: "ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hubs TEXT[] DEFAULT '{}';",
    },
  ];

  // 2. Check required tables
  const tableChecks: Array<{ table: string; label: string; migrationHint: string }> = [
    {
      table: 'service_catalog',
      label: 'Pillar 4 service_catalog',
      migrationHint: 'Run 20261225_pillar4_and_creator_bounty_master.sql',
    },
    {
      table: 'service_orders',
      label: 'Pillar 4 service_orders',
      migrationHint: 'Run 20261225_pillar4_and_creator_bounty_master.sql',
    },
    {
      table: 'creator_bounty_claims',
      label: 'creator_bounty_claims',
      migrationHint: 'Run 20261225_pillar4_and_creator_bounty_master.sql',
    },
    {
      table: 'profile_waves',
      label: 'profile_waves (Quick Wave)',
      migrationHint: 'Run 20261225_explore_fix_and_12_features.sql',
    },
    {
      table: 'chat_streaks',
      label: 'chat_streaks (Streak Freeze)',
      migrationHint: 'Run 20261225_explore_fix_and_12_features.sql',
    },
    {
      table: 'live_stream_moderation',
      label: 'live_stream_moderation (Mute/Block)',
      migrationHint: 'Run 20261231_livekit_hd_moderation_and_pillar1_perf.sql',
    },
    {
      table: 'live_stream_polls',
      label: 'live_stream_polls (Live Polls)',
      migrationHint: 'Run 20261231_livekit_hd_moderation_and_pillar1_perf.sql',
    },
    {
      table: 'live_stream_questions',
      label: 'live_stream_questions (Live Q&A)',
      migrationHint: 'Run 20261231_livekit_hd_moderation_and_pillar1_perf.sql',
    },
  ];

  const [colResults, tblResults] = await Promise.all([
    Promise.all(
      profileColumnChecks.map(async (item) => {
        const { error } = await admin.from('profiles').select(`id, ${item.col}`).limit(1);
        const ok = !error;
        if (!ok) {
          sqlFixBlocks.push(item.sqlFix);
        }
        return {
          id: `col_${item.col}`,
          label: `profiles.${item.col}`,
          category: 'schema' as const,
          ok,
          code: error?.code || null,
          detail: ok
            ? 'Column verified & readable'
            : `${error?.code || 'ERR'}: ${error?.message || 'Column missing or schema cache stale'}`,
          sqlFix: ok ? undefined : item.sqlFix,
        };
      })
    ),
    Promise.all(
      tableChecks.map(async (item) => {
        const { count, error } = await admin
          .from(item.table)
          .select('*', { count: 'exact', head: true });
        const ok = !error;
        return {
          id: `tbl_${item.table}`,
          label: item.label,
          category: 'table' as const,
          ok,
          code: error?.code || null,
          detail: ok
            ? `Live (${count ?? 0} rows)`
            : `${error?.code || 'ERR'}: ${error?.message || item.migrationHint}`,
          sqlFix: ok ? undefined : `-- ${item.migrationHint}`,
        };
      })
    ),
  ]);

  checks.push(...colResults, ...tblResults);

  // 3. Environment & Integration Keys (booleans only — NEVER expose secret values)
  const cfAiOk = Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim()
  );
  const groqOk = Boolean(process.env.GROQ_API_KEY?.trim());
  const magicHourOk = Boolean(process.env.MAGIC_HOUR_API_KEY?.trim());
  const r2Ok = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim() &&
      process.env.R2_PUBLIC_BASE_URL?.trim()
  );
  const paystackOk = Boolean(
    process.env.PAYSTACK_SECRET_KEY?.trim() &&
      process.env.PAYSTACK_SECRET_KEY !== 'sk_test_placeholder'
  );
  const gmailEnvOk = Boolean(
    (process.env.GMAIL_SMTP_USER || process.env.SMTP_USER) &&
      (process.env.GMAIL_SMTP_PASS || process.env.SMTP_PASS)
  );
  const livekitKeyOk = Boolean(process.env.LIVEKIT_API_KEY?.trim());
  const livekitSecretOk = Boolean(process.env.LIVEKIT_API_SECRET?.trim());
  const livekitUrlRaw = (process.env.NEXT_PUBLIC_LIVEKIT_URL || process.env.LIVEKIT_URL || '').trim();
  const { isProductionLiveKitUrl } = await import('@/lib/server/livekitToken');
  const livekitUrlOk = Boolean(livekitUrlRaw && isProductionLiveKitUrl(livekitUrlRaw));
  let livekitHostLabel = 'not configured';
  if (livekitUrlRaw) {
    try {
      livekitHostLabel = new URL(livekitUrlRaw).host;
    } catch {
      livekitHostLabel = 'invalid URL';
    }
  }
  const livekitOk = livekitKeyOk && livekitSecretOk && livekitUrlOk;

  let gmailDbOk = false;
  try {
    const { data: ps } = await admin
      .from('platform_settings')
      .select('gmail_smtp_user, gmail_smtp_app_password')
      .eq('id', 1)
      .maybeSingle();
    gmailDbOk = Boolean(ps?.gmail_smtp_user && ps?.gmail_smtp_app_password);
  } catch {
    gmailDbOk = false;
  }

  const [cfNeurons, mhAccount] = await Promise.all([
    import('@/lib/cloudflare-ai').then((m) => m.getCloudflareDailyNeuronStats(admin)),
    import('@/lib/cloudflare-ai').then((m) => m.getMagicHourAccountStatus()),
  ]);

  checks.push(
    {
      id: 'env_livekit_cloud',
      label: 'LIVEKIT_CLOUD_PRODUCTION',
      category: 'env',
      ok: livekitOk,
      detail: livekitOk
        ? `Live • Production WSS (${livekitHostLabel}) • API Key & Secret configured (H.264 / RED Audio)`
        : `Incomplete: key=${livekitKeyOk ? 'OK' : 'MISSING'}, secret=${livekitSecretOk ? 'OK' : 'MISSING'}, wssUrl=${livekitUrlOk ? livekitHostLabel : 'MISSING/NON-PROD'}`,
    },
    {
      id: 'env_cloudflare_ai',
      label: 'CLOUDFLARE_WORKERS_AI',
      category: 'env',
      ok: cfAiOk,
      detail: cfAiOk
        ? `OK • Today's Free Neurons: ~${cfNeurons.estimatedNeurons.toLocaleString()} / ${cfNeurons.dailyFreeLimit.toLocaleString()} (${cfNeurons.portraitsGenerated} portraits)`
        : 'Missing CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN',
    },
    {
      id: 'env_groq',
      label: 'GROQ_API_KEY',
      category: 'env',
      ok: groqOk || cfAiOk,
      detail: groqOk
        ? 'OK (Primary) • Auto-Failover Ready'
        : cfAiOk
        ? 'Auto-Failover Active (Cloudflare Workers AI)'
        : 'Missing GROQ_API_KEY in environment',
    },
    {
      id: 'env_magic_hour',
      label: 'MAGIC_HOUR_API_KEY',
      category: 'env',
      ok: magicHourOk || cfAiOk,
      detail: magicHourOk
        ? `Live Balance: ${mhAccount.detail}${cfAiOk ? ' (Cloudflare FLUX.1 Free Failover Ready)' : ''}`
        : 'Optional — Cloudflare FLUX.1 Free handles portraits automatically',
    },
    {
      id: 'env_r2_storage',
      label: 'CLOUDFLARE_R2_STORAGE',
      category: 'env',
      ok: true,
      detail: r2Ok
        ? 'Active (Zero-Egress R2 Storage)'
        : 'Ready when R2_* env vars are added (currently using Supabase Storage)',
    },
    {
      id: 'env_paystack',
      label: 'PAYSTACK_SECRET_KEY',
      category: 'env',
      ok: paystackOk,
      detail: paystackOk ? 'Live / Configured' : 'Missing or placeholder PAYSTACK_SECRET_KEY',
    },
    {
      id: 'env_gmail_smtp',
      label: 'GMAIL_SMTP',
      category: 'env',
      ok: gmailEnvOk || gmailDbOk,
      detail: gmailEnvOk
        ? 'Configured via ENV'
        : gmailDbOk
        ? 'Configured via Admin Settings'
        : 'Not configured yet (set in Admin SMTP or ENV)',
    }
  );

  const schemaIssues = checks.filter((c) => c.category !== 'env' && !c.ok);
  const envIssues = checks.filter((c) => c.category === 'env' && !c.ok);
  const hasPgrstCacheIssue = checks.some((c) => c.code === 'PGRST204' || c.code === 'PGRST205');

  const combinedSqlFix =
    sqlFixBlocks.length > 0 || schemaIssues.length > 0 || hasPgrstCacheIssue
      ? [
          ...sqlFixBlocks,
          ...(schemaIssues.some((s) => s.category === 'table')
            ? [
                '-- Run supabase/migrations/20261225_pillar4_and_creator_bounty_master.sql',
                '-- Run supabase/migrations/20261225_explore_fix_and_12_features.sql',
              ]
            : []),
          SCHEMA_RELOAD_SQL,
        ].join('\n')
      : SCHEMA_RELOAD_SQL;

  const overallStatus: 'healthy' | 'degraded' | 'action_needed' =
    schemaIssues.length > 0
      ? 'action_needed'
      : envIssues.length > 0
      ? 'degraded'
      : 'healthy';

  return NextResponse.json(
    {
      success: true,
      status: overallStatus,
      checkedAt: new Date().toISOString(),
      summary: {
        totalChecks: checks.length,
        passed: checks.filter((c) => c.ok).length,
        schemaIssues: schemaIssues.length,
        envWarnings: envIssues.length,
        staleSchemaCache: hasPgrstCacheIssue,
      },
      checks,
      sqlFix: combinedSqlFix,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

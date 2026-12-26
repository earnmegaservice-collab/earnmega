import { NextResponse } from 'next/server';
import { requireMasterAdmin } from '@/lib/server/adminAuth';
import { isCloudflareAiConfigured, isGroqConfigured } from '@/lib/ai/persona/groq';

export const dynamic = 'force-dynamic';

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  const auth = await requireMasterAdmin(req);
  if (!auth.ok) return auth.response;
  const { admin } = auth;

  try {
    const url = new URL(req.url);
    if (url.searchParams.get('export') === 'active_users') {
      const { data: realUsers, error } = await admin
        .from('profiles')
        .select('email, username, full_name, country_name, created_at, last_seen_at')
        .is('persona_kind', null)
        .or('is_bot.is.null,is_bot.eq.false')
        .not('email', 'ilike', '%@relay.horpal.com')
        .not('email', 'ilike', '%@personas.horpal.com')
        .not('email', 'ilike', '%@cfpersonas.horpal.com')
        .eq('has_paid_global_chat', true)
        .not('is_suspended', 'is', true)
        .not('is_banned', 'is', true)
        .order('created_at', { ascending: false })
        .limit(5000);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      const lines = ['email,username,full_name,country_name,created_at,last_seen_at'];
      for (const u of realUsers || []) {
        if (!u.email) continue;
        lines.push(
          [
            csvCell(u.email),
            csvCell(u.username),
            csvCell(u.full_name),
            csvCell(u.country_name),
            csvCell(u.created_at),
            csvCell(u.last_seen_at),
          ].join(',')
        );
      }

      return new NextResponse(lines.join('\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="horpal-active-users-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    const [
      realTotalRes,
      aiTotalRes,
      aiReadyRes,
      cfBucketTotalRes,
      cfBucketReadyRes,
      relayTotalRes,
      relayReadyRes,
      queuePendingRes,
      queueFailedRes,
      pulseRes,
      engineSettingsRes,
    ] = await Promise.all([
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .is('persona_kind', null)
        .or('is_bot.is.null,is_bot.eq.false')
        .not('email', 'ilike', '%@relay.horpal.com')
        .not('email', 'ilike', '%@personas.horpal.com')
        .not('email', 'ilike', '%@cfpersonas.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .or('persona_kind.eq.groq_ai,email.ilike.%@personas.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'groq_ai')
        .eq('persona_is_ready', true),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .or('persona_kind.eq.cf_bucket,email.ilike.%@cfpersonas.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'cf_bucket')
        .eq('persona_is_ready', true),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .or('persona_kind.eq.admin_relay,email.ilike.%@relay.horpal.com'),
      admin
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('persona_kind', 'admin_relay')
        .eq('persona_is_ready', true),
      admin
        .from('persona_action_queue')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
      admin
        .from('persona_action_queue')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'failed'),
      admin.from('community_pulse_state').select('*').eq('id', 1).maybeSingle(),
      admin.from('community_engine_settings').select('*').eq('id', 1).maybeSingle(),
    ]);

    const schemaErr =
      aiTotalRes.error?.code === '42703' || aiTotalRes.error?.code === '42P01'
        ? aiTotalRes.error.message
        : queuePendingRes.error?.code === '42P01'
        ? queuePendingRes.error.message
        : pulseRes.error?.code === '42P01'
        ? pulseRes.error.message
        : null;

    const aiTotal = aiTotalRes.count || 0;
    const aiReady = aiReadyRes.count || 0;
    const cfBucketTotal = cfBucketTotalRes.count || 0;
    const cfBucketReady = cfBucketReadyRes.count || 0;
    const relayTotal = relayTotalRes.count || 0;
    const relayReady = relayReadyRes.count || 0;
    const rawSpeed = engineSettingsRes.data?.speed_mode || engineSettingsRes.data?.reply_speed_mode || 'natural';

    const [
      cfDailyNeurons,
      magicHourStatus,
      helpBotRevenueRes,
    ] = await Promise.all([
      import('@/lib/cloudflare-ai').then((m) => m.getCloudflareDailyNeuronStats(admin)),
      import('@/lib/cloudflare-ai').then((m) => m.getMagicHourAccountStatus()),
      admin
        .from('ai_support_usage_logs')
        .select('coins_charged')
        .eq('bot_type', 'pillar1_help_bot')
        .limit(5000)
        .then(
          (r) => ({
            totalQuestions: (r.data || []).length,
            totalCoinsEarned: (r.data || []).reduce(
              (acc: number, row: any) => acc + Number(row.coins_charged || 0),
              0
            ),
          }),
          () => ({ totalQuestions: 0, totalCoinsEarned: 0 })
        ),
    ]);

    const cfAiConfigured = Boolean(
      process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim()
    );

    return NextResponse.json({
      success: true,
      realTotal: realTotalRes.count || 0,
      aiTotal,
      aiReady,
      aiPendingPhotos: Math.max(0, aiTotal - aiReady),
      cfBucketTotal,
      cfBucketReady,
      relayTotal,
      relayReady,
      queuePending: queuePendingRes.count || 0,
      queueFailed: queueFailedRes.count || 0,
      pulseState: pulseRes.data || null,
      speedMode: rawSpeed === 'fast_test' ? 'fast_test' : 'natural',
      engineSettings: engineSettingsRes.data || null,
      schemaReady: !schemaErr,
      schemaError: schemaErr,
      serviceRoleConfigured: Boolean(
        process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
      ),
      groqConfigured: isGroqConfigured(),
      cloudflareAiConfigured: isCloudflareAiConfigured() || cfAiConfigured,
      dailyNeurons: cfDailyNeurons,
      magicHourConfigured: Boolean(process.env.MAGIC_HOUR_API_KEY?.trim()),
      magicHourStatus,
      helpBotTelemetry: helpBotRevenueRes,
    });
  } catch (err: any) {
    console.error('[admin/relay/roster] error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not load roster status.' },
      { status: 500 }
    );
  }
}

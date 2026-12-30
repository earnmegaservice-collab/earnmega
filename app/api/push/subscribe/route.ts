import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getAdminClient, getAuthedUser } from '@/lib/server/paywall';

export const dynamic = 'force-dynamic';

async function resolveUser(req: Request, admin: ReturnType<typeof getAdminClient>) {
  const bearerUser = await getAuthedUser(req, admin).catch(() => null);
  if (bearerUser?.id) return bearerUser;

  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return (cookieStore as any).get(name)?.value;
          },
          set(name: string, value: string, options: CookieOptions) {
            (cookieStore as any).set({ name, value, ...options });
          },
          remove(name: string, options: CookieOptions) {
            (cookieStore as any).set({ name, value: '', ...options });
          },
        },
      }
    );
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user || null;
  } catch {
    return null;
  }
}

function sanitizePrefs(body: any) {
  const out: Record<string, any> = {};
  for (const key of [
    'notify_calls',
    'notify_live',
    'notify_statuses',
    'notify_gifts',
    'notify_messages',
    'quiet_hours_enabled',
  ]) {
    if (typeof body?.[key] === 'boolean') out[key] = body[key];
  }
  if (body?.quiet_start_hour !== undefined) {
    const n = Number(body.quiet_start_hour);
    if (Number.isFinite(n)) out.quiet_start_hour = Math.max(0, Math.min(23, Math.floor(n)));
  }
  if (body?.quiet_end_hour !== undefined) {
    const n = Number(body.quiet_end_hour);
    if (Number.isFinite(n)) out.quiet_end_hour = Math.max(0, Math.min(23, Math.floor(n)));
  }
  if (typeof body?.timezone === 'string' && body.timezone.trim()) {
    out.timezone = body.timezone.trim().slice(0, 64);
  }
  if (typeof body?.device_label === 'string' && body.device_label.trim()) {
    out.device_label = body.device_label.trim().slice(0, 80);
  }
  return out;
}

export async function GET(req: Request) {
  try {
    const admin = getAdminClient();
    const user = await resolveUser(req, admin);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { data: rows } = await admin
      .from('push_subscriptions')
      .select(
        'id, device_label, notify_calls, notify_live, notify_statuses, notify_gifts, notify_messages, quiet_hours_enabled, quiet_start_hour, quiet_end_hour, timezone, updated_at'
      )
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(10);

    const primary = rows?.[0] || null;
    return NextResponse.json({
      success: true,
      subscribed: Boolean(rows && rows.length > 0),
      deviceCount: rows?.length || 0,
      preferences: primary
        ? {
            notify_calls: primary.notify_calls !== false,
            notify_live: primary.notify_live !== false,
            notify_statuses: primary.notify_statuses !== false,
            notify_gifts: primary.notify_gifts !== false,
            notify_messages: primary.notify_messages !== false,
            quiet_hours_enabled: primary.quiet_hours_enabled === true,
            quiet_start_hour: Number(primary.quiet_start_hour ?? 23),
            quiet_end_hour: Number(primary.quiet_end_hour ?? 7),
            timezone: primary.timezone || 'UTC',
          }
        : {
            notify_calls: true,
            notify_live: true,
            notify_statuses: true,
            notify_gifts: true,
            notify_messages: true,
            quiet_hours_enabled: false,
            quiet_start_hour: 23,
            quiet_end_hour: 7,
            timezone: 'UTC',
          },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load preferences' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const admin = getAdminClient();
    const user = await resolveUser(req, admin);

    const resolvedUserId = user?.id || body?.userId;
    if (!resolvedUserId) {
      return NextResponse.json({ success: true, message: 'Skipped DB insert (unauthenticated)' });
    }

    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = body?.keys?.p256dh || body?.p256dh;
    const auth = body?.keys?.auth || body?.auth;

    if (!endpoint || !p256dh || !auth) {
      return NextResponse.json({ success: false, error: 'Missing push subscription keys' }, { status: 400 });
    }

    const prefs = sanitizePrefs(body);
    const userAgent =
      typeof body?.user_agent === 'string' && body.user_agent.trim()
        ? body.user_agent.trim().slice(0, 300)
        : (req.headers.get('user-agent') || '').slice(0, 300);

    const fullRow = {
      user_id: resolvedUserId,
      endpoint,
      p256dh,
      auth,
      user_agent: userAgent || null,
      updated_at: new Date().toISOString(),
      ...prefs,
    };

    // Try modern schema (unique on endpoint), then fallback for older migrations
    let { error } = await admin.from('push_subscriptions').upsert(fullRow, { onConflict: 'endpoint' });
    if (error) {
      const retry1 = await admin.from('push_subscriptions').upsert(fullRow, { onConflict: 'user_id,endpoint' });
      error = retry1.error;
    }
    if (error) {
      const minimalRow = { user_id: resolvedUserId, endpoint, p256dh, auth, user_agent: userAgent || null };
      const retry2 = await admin.from('push_subscriptions').upsert(minimalRow, { onConflict: 'user_id,endpoint' });
      if (retry2.error) {
        console.error('[push/subscribe] save error:', retry2.error);
        return NextResponse.json({ success: false, error: 'Database error' }, { status: 500 });
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('Error in subscribe route:', err);
    return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const admin = getAdminClient();
    const user = await resolveUser(req, admin);
    if (!user?.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const prefs = sanitizePrefs(body);
    if (Object.keys(prefs).length === 0) {
      return NextResponse.json({ success: true, updated: 0 });
    }

    const { error } = await admin
      .from('push_subscriptions')
      .update({ ...prefs, updated_at: new Date().toISOString() })
      .eq('user_id', user.id);

    if (error) {
      console.warn('[push/subscribe] preference update error:', error.message);
      return NextResponse.json({ success: false, error: 'Run the latest notification migration to save per-category toggles.' }, { status: 400 });
    }

    return NextResponse.json({ success: true, preferences: prefs });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to update preferences' }, { status: 500 });
  }
}

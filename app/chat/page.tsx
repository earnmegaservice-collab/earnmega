import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/**
 * Clean landing redirect for `/chat?...` deep links used by:
 * - Service Worker incoming call notifications (`/chat?incomingCall=<id>&autoAnswer=1`)
 * - 1-Tap Group Invite Links (`/chat?joinGroup=<code>`)
 * Preserves all query parameters while routing into Pillar 1 Global Chat (`/?tab=chats&...`).
 */
export default async function ChatDeepLinkPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  qs.set('tab', 'chats');

  for (const [k, v] of Object.entries(sp || {})) {
    if (k === 'tab' || v === undefined) continue;
    if (Array.isArray(v)) {
      v.forEach((item) => {
        if (item !== undefined) qs.append(k, String(item));
      });
    } else {
      qs.set(k, String(v));
    }
  }

  redirect(`/?${qs.toString()}`);
}

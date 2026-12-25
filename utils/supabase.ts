import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder_anon_key';

const globalForSupabase = globalThis as unknown as {
  __horpalSupabaseSingleton?: SupabaseClient;
};

function createSingletonClient(): SupabaseClient {
  if (typeof window !== 'undefined' && globalForSupabase.__horpalSupabaseSingleton) {
    return globalForSupabase.__horpalSupabaseSingleton;
  }

  const client = createClient(supabaseUrl, supabaseKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    },
  });

  // Guard supabase.channel once so stale/already-subscribed channels never crash with
  // "cannot add 'postgres_changes' callbacks for realtime:... after 'subscribe()'"
  if (!(client as any).__horpalChannelWrapped) {
    const originalChannel = client.channel.bind(client);
    client.channel = ((name: string, opts?: any) => {
      try {
        const existingChannels = typeof client.getChannels === 'function' ? client.getChannels() : [];
        const topic = `realtime:${name}`;
        for (const ch of existingChannels) {
          if (
            ch.topic === topic &&
            ((ch as any).joinedOnce || (ch as any).state === 'joined' || (ch as any).state === 'joining')
          ) {
            try {
              void client.removeChannel(ch);
              const arr = (client as any).realtime?.channels;
              if (Array.isArray(arr)) {
                const idx = arr.indexOf(ch);
                if (idx !== -1) arr.splice(idx, 1);
              }
            } catch {}
          }
        }
      } catch {}

      const ch = originalChannel(name, opts);
      if (ch && typeof ch.on === 'function' && !(ch as any).__safeOnWrapped) {
        const origOn = ch.on.bind(ch);
        (ch as any).on = (...args: any[]) => {
          try {
            return origOn(...(args as [any, any, any]));
          } catch (err) {
            console.warn('Realtime fallback to polling:', err);
            return ch;
          }
        };
        const origSubscribe = ch.subscribe.bind(ch);
        (ch as any).subscribe = (...args: any[]) => {
          try {
            return origSubscribe(...args);
          } catch (err) {
            console.warn('Realtime fallback to polling:', err);
            return ch;
          }
        };
        (ch as any).__safeOnWrapped = true;
      }
      return ch;
    }) as typeof client.channel;
    (client as any).__horpalChannelWrapped = true;
  }

  if (typeof window !== 'undefined') {
    globalForSupabase.__horpalSupabaseSingleton = client;
  }
  return client;
}

export const supabase = createSingletonClient();

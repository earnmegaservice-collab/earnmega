// Lightweight Groq Chat Completions client (no SDK bloat, relative-import safe).
// Never leaks provider names into customer-facing strings.

export interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GroqOptions {
  messages: GroqMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().length > 10);
}

export function getGroqModel(): string {
  return (process.env.GROQ_MODEL || 'openai/gpt-oss-20b').trim();
}

export async function callGroqChat(opts: GroqOptions): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20000);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: getGroqModel(),
        messages: opts.messages,
        temperature: opts.temperature ?? 0.88,
        max_tokens: opts.maxTokens ?? 260,
        top_p: 0.92,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('[persona:groq] HTTP', res.status, errText.slice(0, 200));
      return null;
    }

    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim().length > 0) {
      return content.trim();
    }
    return null;
  } catch (err: any) {
    console.warn('[persona:groq] request error:', err?.message || err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

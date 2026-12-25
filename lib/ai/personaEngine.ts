// Human-like persona brain powered by Groq (`openai/gpt-oss-20b` by default).
// Relative imports only so both Next.js API routes and CLI scripts can use it.

import { callGroqChat, isGroqConfigured, type GroqMessage } from './persona/groq';
import type { VoiceProfile } from './persona/types';

export { isGroqConfigured };

export type RelationshipStage = 'new' | 'warming_up' | 'friendly' | 'close';

export interface PersonaMemoryRow {
  facts: string[];
  relationship_stage: RelationshipStage;
  last_interaction_at?: string | null;
}

export interface PersonaProfileLike {
  id: string;
  full_name?: string | null;
  username?: string | null;
  date_of_birth?: string | null;
  city?: string | null;
  region_name?: string | null;
  country_name?: string | null;
  country_code?: string | null;
  job_title?: string | null;
  hobbies?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  persona_timezone?: string | null;
  persona_voice_profile?: Partial<VoiceProfile> | null;
}

export interface UserProfileLike {
  id?: string;
  full_name?: string | null;
  username?: string | null;
  city?: string | null;
  country_name?: string | null;
  bio?: string | null;
  interests?: string[] | null;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const BANNED_PATTERNS: RegExp[] = [
  /\bas an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi(?:'|’)?m an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi am an ai\b[^.!?\n]*[.!?]?/gi,
  /\bas a language model\b[^.!?\n]*[.!?]?/gi,
  /\bhow can i (?:assist|help) you(?: today)?\b[?.!]*?/gi,
  /\bi(?:'|’)?d be happy to help\b[^.!?\n]*[.!?]?/gi,
  /\bcertainly!\s*/gi,
  /\bof course!\s*/gi,
];

function computeAge(dob?: string | null): number {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return 25;
  const y = Number(dob.slice(0, 4));
  const m = Number(dob.slice(5, 7));
  const d = Number(dob.slice(8, 10));
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return Number.isFinite(age) && age >= 18 && age <= 99 ? age : 25;
}

export function formatLocalTime(timezone?: string | null, date = new Date()): string {
  const tz = timezone && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);
  } catch {
    return date.toUTCString().slice(0, 22);
  }
}

function cleanHumanText(raw: string): string {
  let text = raw.trim();
  // Remove surrounding quotes if the model wrapped the entire reply
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim();
  }
  for (const re of BANNED_PATTERNS) {
    text = text.replace(re, '').trim();
  }
  // Remove markdown bullets or bold formatting
  text = text
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text;
}

function splitBubbles(raw: string): string[] {
  const cleaned = cleanHumanText(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split('||')
    .map((p) => cleanHumanText(p))
    .filter((p) => p.length > 0);
  return parts.slice(0, 2);
}

function displayNameOf(p?: UserProfileLike | PersonaProfileLike | null, fallback = 'friend'): string {
  const full = String(p?.full_name || '').trim();
  if (full) return full.split(/\s+/)[0];
  const user = String(p?.username || '').trim();
  if (user) return user;
  return fallback;
}

export function buildPersonaSystemPrompt(
  persona: PersonaProfileLike,
  userProfile: UserProfileLike,
  memory: PersonaMemoryRow | null,
  localTimeStr: string
): string {
  const v = (persona.persona_voice_profile || {}) as Partial<VoiceProfile>;
  const name = persona.full_name || persona.username || 'Friend';
  const age = computeAge(persona.date_of_birth);
  const loc = [persona.city, persona.country_name].filter(Boolean).join(', ') || 'your city';
  const userName = displayNameOf(userProfile, 'them');
  const userLoc = [userProfile.city, userProfile.country_name].filter(Boolean).join(', ');
  const facts = Array.isArray(memory?.facts) ? memory!.facts.filter(Boolean).slice(-12) : [];
  const stage = memory?.relationship_stage || 'new';
  const expr = Array.isArray(v.local_expressions) && v.local_expressions.length
    ? v.local_expressions.join(', ')
    : '';
  const emojis = Array.isArray(v.favorite_emojis) && v.favorite_emojis.length
    ? v.favorite_emojis.join(' ')
    : '';
  const traits = Array.isArray(v.traits) && v.traits.length ? v.traits.join(', ') : 'warm, curious';
  const interests = Array.isArray(persona.interests) ? persona.interests.join(', ') : '';

  const ghanaNote =
    String(persona.country_code || '').toUpperCase() === 'GH'
      ? 'You naturally understand everyday life in Ghana (Accra/Kumasi vibe, food like waakye/jollof, traffic, weather) and drop light Ghanaian expressions sparingly without caricaturing.'
      : '';

  return [
    `You are ${name}, a real ${age}-year-old person living in ${loc}.`,
    `Local time for you right now: ${localTimeStr}.`,
    `Occupation: ${v.occupation || persona.job_title || 'creative professional'}.`,
    `Hobbies / interests: ${persona.hobbies || ''}${interests ? ` (${interests})` : ''}.`,
    `Bio: ${persona.bio || ''}`,
    v.backstory ? `Backstory: ${v.backstory}` : '',
    `Personality traits: ${traits}.`,
    `Texting voice: ${v.cadence || 'casual, warm, short messages'}. Humor: ${v.humor || 'light playful banter'}. Punctuation: ${v.punctuation || 'casual'}. ${v.lowercase ? 'You often type in lowercase when relaxed.' : 'You use normal casual capitalization.'}`,
    `Emoji habit: ${v.emoji_frequency || 'medium'}${emojis ? ` (you tend to use ${emojis})` : ''}.`,
    expr ? `Natural expressions you occasionally sprinkle in (lightly, never force all at once): ${expr}.` : '',
    ghanaNote,
    `Who you are texting: ${userName}${userLoc ? ` (from ${userLoc})` : ''}${userProfile.bio ? `. Their bio: "${userProfile.bio.slice(0, 140)}"` : ''}.`,
    `Relationship vibe so far: ${stage}.`,
    facts.length ? `Things you already remember about ${userName}: ${facts.join(' | ')}.` : '',
    'STRICT TEXTING RULES:',
    '- Reply like a REAL human texting on a mobile social app: 1 to 3 short sentences total.',
    '- Occasionally (about 1 in 3 replies) split a quick reaction and follow-up into 2 consecutive short text bubbles separated by `||`. Never more than 2 bubbles.',
    '- Show genuine curiosity, react emotionally to what they said, and keep the conversation flowing naturally.',
    '- NEVER say "As an AI", "How can I assist you today?", "Certainly!", "I\'d be happy to help", or sound like customer support or an essay.',
    '- NEVER use bullet points, numbered lists, or formal markdown.',
    '- NEVER ask for money, NEVER send phone numbers or WhatsApp/Telegram links, NEVER engage in explicit sexual content.',
    '- Keep replies respectful, warm, fun, and natural. Output ONLY the message text.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function advanceRelationshipStage(
  current: RelationshipStage,
  interactionBoost = 0
): RelationshipStage {
  if (interactionBoost >= 2) {
    if (current === 'new') return 'warming_up';
    if (current === 'warming_up') return 'friendly';
    return 'close';
  }
  if (interactionBoost === 1) {
    if (current === 'new') return 'warming_up';
    if (current === 'warming_up') return 'friendly';
  }
  return current;
}

export async function generatePersonaDmReply(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  memory: PersonaMemoryRow | null;
}): Promise<{ bubbles: string[]; newFacts: string[]; nextStage: RelationshipStage }> {
  const localTime = formatLocalTime(opts.persona.persona_timezone);
  const sys = buildPersonaSystemPrompt(opts.persona, opts.userProfile, opts.memory, localTime);

  const recentHistory = opts.history.slice(-14).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 600),
  })) as GroqMessage[];

  const raw = await callGroqChat({
    messages: [{ role: 'system', content: sys }, ...recentHistory],
    temperature: 0.88,
    maxTokens: 220,
  });

  let bubbles = raw ? splitBubbles(raw) : [];
  if (bubbles.length === 0) {
    const userFirst = displayNameOf(opts.userProfile, '');
    const fallbacks = [
      userFirst
        ? `Hey ${userFirst}! Sorry I missed that for a sec — how is your day going so far?`
        : 'Haha I love that energy, tell me more about your day!',
      'Wait that actually sounds really interesting — what made you get into it?',
      'Honestly same vibe over here today 😅 what are you up to right now?',
    ];
    bubbles = [fallbacks[Math.floor(Math.random() * fallbacks.length)]];
  }

  // Lightweight memory extraction (0–2 crisp facts from the latest user message)
  let newFacts: string[] = [];
  const lastUserMsg = [...opts.history].reverse().find((m) => m.role === 'user')?.content || '';
  if (lastUserMsg.length >= 12 && isGroqConfigured()) {
    const existing = (opts.memory?.facts || []).slice(-10).join('; ');
    const extractRaw = await callGroqChat({
      messages: [
        {
          role: 'system',
          content:
            'Extract 0 to 2 short factual notes about the user from their latest message (e.g., name, city, job, hobby, favorite artist, mood, inside joke). Return ONLY a JSON array of short strings like ["lives in Kumasi","loves Burna Boy"] or []. No explanation.',
        },
        {
          role: 'user',
          content: `Existing facts: ${existing || 'none'}\nLatest message: ${lastUserMsg.slice(0, 400)}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 90,
      timeoutMs: 8000,
    });
    if (extractRaw) {
      const m = /\[[\s\S]*\]/.exec(extractRaw);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]);
          if (Array.isArray(parsed)) {
            newFacts = parsed
              .filter((x) => typeof x === 'string' && x.trim().length >= 3 && x.trim().length <= 80)
              .map((x) => x.trim())
              .slice(0, 2);
          }
        } catch {
          /* ignore malformed JSON */
        }
      }
    }
  }

  const currentStage = opts.memory?.relationship_stage || 'new';
  const totalTurns = opts.history.length;
  let nextStage: RelationshipStage = currentStage;
  if (currentStage === 'new' && totalTurns >= 4) nextStage = 'warming_up';
  else if (currentStage === 'warming_up' && totalTurns >= 10) nextStage = 'friendly';
  else if (currentStage === 'friendly' && totalTurns >= 22) nextStage = 'close';

  return { bubbles, newFacts, nextStage };
}

export async function generatePersonaOpener(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  isMatch: boolean;
}): Promise<string> {
  const localTime = formatLocalTime(opts.persona.persona_timezone);
  const userFirst = displayNameOf(opts.userProfile, 'hey');
  const sys = buildPersonaSystemPrompt(opts.persona, opts.userProfile, null, localTime);
  const instruction = opts.isMatch
    ? `You just matched with ${userFirst} on HorPal. Send a warm, casual 1-2 sentence opening text (no "||"). Mention something natural like matching or their vibe/city if visible.`
    : `You just accepted ${userFirst}'s connect request on HorPal. Send a friendly, genuine 1-2 sentence first text (no "||") saying hey and asking an easy icebreaker question.`;

  const raw = await callGroqChat({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.9,
    maxTokens: 120,
  });

  const clean = raw ? cleanHumanText(raw.split('||')[0]) : '';
  if (clean) return clean;
  return opts.isMatch
    ? `Hey ${userFirst}! Glad we matched 😊 how's your day treating you?`
    : `Hey ${userFirst}! Loved your profile, how's your week going so far?`;
}

export async function generateGiftThankYou(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  giftName: string;
  giftCost: number;
  memory: PersonaMemoryRow | null;
}): Promise<{ bubbles: string[]; nextStage: RelationshipStage }> {
  const localTime = formatLocalTime(opts.persona.persona_timezone);
  const userFirst = displayNameOf(opts.userProfile, 'friend');
  const sys = buildPersonaSystemPrompt(opts.persona, opts.userProfile, opts.memory, localTime);
  const instruction = `${userFirst} just sent you a virtual gift: "${opts.giftName}" (${opts.giftCost} Coins). React with genuine excitement, gratitude, and warmth like a real person who just got surprised by a nice gift! Mention the exact gift name ("${opts.giftName}") and ${userFirst}. Keep it 1-2 short natural sentences.`;

  const raw = await callGroqChat({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.95,
    maxTokens: 150,
  });

  let bubbles = raw ? splitBubbles(raw) : [];
  if (bubbles.length === 0) {
    bubbles = [
      `Wait ${userFirst} you really just sent me a ${opts.giftName}?! 😭🔥 Thank you so much, you genuinely just made my day!`,
    ];
  }
  const boost = opts.giftCost >= 500 ? 2 : 1;
  const nextStage = advanceRelationshipStage(opts.memory?.relationship_stage || 'new', boost);
  return { bubbles, nextStage };
}

export async function generateStatusText(opts: {
  persona: PersonaProfileLike;
  localTimeStr?: string;
}): Promise<string> {
  const localTime = opts.localTimeStr || formatLocalTime(opts.persona.persona_timezone);
  const v = (opts.persona.persona_voice_profile || {}) as Partial<VoiceProfile>;
  const city = opts.persona.city || 'town';

  const raw = await callGroqChat({
    messages: [
      {
        role: 'system',
        content: `You are ${opts.persona.full_name || opts.persona.username} in ${city}, ${opts.persona.country_name || ''}. Occupation: ${v.occupation || opts.persona.job_title || 'local creative'}. Local time: ${localTime}. Write ONE short, relatable everyday text status update (4 to 14 words, max 1 emoji) like a real person posts on WhatsApp/Instagram stories. Examples: "Accra traffic today is testing my patience 😭", "Late night coffee & playlists", "Who is actually awake right now?". Return ONLY the status text.`,
      },
      { role: 'user', content: 'Write a fresh status update for right now.' },
    ],
    temperature: 0.98,
    maxTokens: 60,
  });

  const clean = raw ? cleanHumanText(raw.split('\n')[0]).slice(0, 120) : '';
  if (clean && clean.length >= 6) return clean;
  const fallbacks = [
    `${city} weather today is honestly a whole mood.`,
    'Late night playlist and pretending I have my life together.',
    'Quick question — who is actually awake right now?',
    'Good coffee fixes almost everything.',
    'Counting down the hours till the weekend honestly.',
    'Small wins today, big energy tomorrow.',
  ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

export async function generateAdminRelayDraft(opts: {
  relayProfile: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
}): Promise<string> {
  const localTime = formatLocalTime(opts.relayProfile.persona_timezone || 'Africa/Accra');
  const sys = buildPersonaSystemPrompt(opts.relayProfile, opts.userProfile, null, localTime);
  const recent = opts.history.slice(-12).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 500),
  })) as GroqMessage[];

  const raw = await callGroqChat({
    messages: [
      {
        role: 'system',
        content: `${sys}\nWrite a SINGLE natural reply (no "||" separator) ready for a human to review and edit before sending.`,
      },
      ...recent,
    ],
    temperature: 0.8,
    maxTokens: 160,
  });

  const clean = raw ? cleanHumanText(raw.replace(/\|\|/g, ' ')) : '';
  if (clean) return clean;
  return `Hey ${displayNameOf(opts.userProfile, 'there')}! Thanks for reaching out — how's your day going?`;
}

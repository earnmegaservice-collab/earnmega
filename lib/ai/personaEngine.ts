// Human-like persona brain powered by Groq with instant automatic failover to Cloudflare Workers AI.
// Relative imports only so both Next.js API routes and CLI scripts can use it.

import {
  callGroqChat,
  isAnyPersonaLlmConfigured,
  isCloudflareAiConfigured,
  isGroqConfigured,
  type GroqMessage,
} from './persona/groq';
import {
  buildLocalAuthenticityBlock,
  buildRichPersonaSystemPrompt,
  cleanHumanBubble,
  displayNameOf,
  getLocalTimeContext,
  looksRoboticOrAi,
  maybeInjectHumanTypo,
  resolvePersonaTimezone,
  splitIntoHumanBubbles,
  type PersonaPromptProfile,
  type PromptMemoryLike,
  type PromptUserLike,
} from '../living-community/persona-prompt';

export { isGroqConfigured, isCloudflareAiConfigured, isAnyPersonaLlmConfigured };

export type RelationshipStage = 'new' | 'warming_up' | 'friendly' | 'close';
export type PersonaMemoryRow = PromptMemoryLike;
export type PersonaProfileLike = PersonaPromptProfile;
export type UserProfileLike = PromptUserLike;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function formatLocalTime(timezone?: string | null, date = new Date()): string {
  return getLocalTimeContext(timezone, date).formatted;
}

export function buildPersonaSystemPrompt(
  persona: PersonaProfileLike,
  userProfile: UserProfileLike,
  memory: PersonaMemoryRow | null,
  localTimeStr?: string
): string {
  const ctx = getLocalTimeContext(resolvePersonaTimezone(persona));
  return buildRichPersonaSystemPrompt(persona, userProfile, memory, {
    ...ctx,
    formatted: localTimeStr || ctx.formatted,
  });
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

/**
 * Post-generation anti-AI rewrite pass: if the primary output sounds robotic, overly formal,
 * or like an AI essay, immediately rewrite it into 1-2 ultra-natural mobile text bubbles.
 */
async function sanitizeOrRewrite(
  raw: string | null,
  persona: PersonaProfileLike,
  maxBubbles = 3
): Promise<string[]> {
  if (!raw) return [];
  if (!looksRoboticOrAi(raw)) {
    return splitIntoHumanBubbles(raw, maxBubbles);
  }

  const city = persona.city || persona.country_name || 'town';
  const rewritten = await callGroqChat({
    messages: [
      {
        role: 'system',
        content: `Rewrite the draft below so it sounds 100% like a real young adult in ${city} texting casually on WhatsApp. Rules: 1-2 super short natural bubbles separated by ||, NO formal tone, NO em-dashes, NO markdown, NO AI phrasing, NO customer-support politeness. Output ONLY the rewritten text.`,
      },
      { role: 'user', content: raw.slice(0, 500) },
    ],
    temperature: 0.9,
    maxTokens: 160,
    timeoutMs: 10000,
  });

  return splitIntoHumanBubbles(rewritten || raw, maxBubbles);
}

export async function generatePersonaDmReply(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  memory: PersonaMemoryRow | null;
  enableTyposAndSplit?: boolean;
}): Promise<{ bubbles: string[]; newFacts: string[]; nextStage: RelationshipStage }> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const sys = buildRichPersonaSystemPrompt(opts.persona, opts.userProfile, opts.memory, timeCtx);

  const recentHistory = opts.history.slice(-16).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 600),
  })) as GroqMessage[];

  const raw = await callGroqChat({
    messages: [{ role: 'system', content: sys }, ...recentHistory],
    temperature: 0.9,
    maxTokens: 220,
  });

  const maxBubbles = opts.enableTyposAndSplit === false ? 1 : 3;
  let bubbles = await sanitizeOrRewrite(raw, opts.persona, maxBubbles);

  if (bubbles.length === 0) {
    const userFirst = displayNameOf(opts.userProfile, '');
    const city = opts.persona.city || '';
    const fallbacks = [
      userFirst
        ? `hey ${userFirst.toLowerCase()}, sorry just saw this! how's your day going so far?`
        : 'haha i love that energy, tell me more!',
      city
        ? `wait fr?? ${city.toLowerCase()} has been wild today too lol`
        : 'wait fr?? tell me what happened',
      'honestly same vibe over here today 😅 what are you up to rn?',
    ];
    bubbles = [fallbacks[Math.floor(Math.random() * fallbacks.length)]];
  } else {
    bubbles = maybeInjectHumanTypo(bubbles, opts.enableTyposAndSplit !== false);
  }

  // Persistent personal memory extraction (0-2 crisp facts from the latest user messages)
  let newFacts: string[] = [];
  const trailingUserMsgs: string[] = [];
  for (let i = opts.history.length - 1; i >= 0; i--) {
    if (opts.history[i].role === 'user') trailingUserMsgs.unshift(opts.history[i].content);
    else break;
  }
  const latestUserBurst = trailingUserMsgs.join(' | ').trim();

  if (latestUserBurst.length >= 10 && isAnyPersonaLlmConfigured()) {
    const existing = (opts.memory?.facts || []).slice(-12).join('; ');
    const extractRaw = await callGroqChat({
      messages: [
        {
          role: 'system',
          content:
            'Extract 0 to 2 short personal facts about the user from their latest message(s) (name, city, school/work, favorite food, hobbies, mood, exams, upcoming plans, music). Return ONLY a JSON array of short strings like ["studies architecture","loves coffee and football"] or []. No explanation.',
        },
        {
          role: 'user',
          content: `Existing facts: ${existing || 'none'}\nLatest message(s): ${latestUserBurst.slice(0, 450)}`,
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
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const userFirst = displayNameOf(opts.userProfile, '');
  const sys = buildRichPersonaSystemPrompt(opts.persona, opts.userProfile, null, timeCtx);
  const instruction = opts.isMatch
    ? `You just matched with ${userFirst || 'them'}. Send a short, super natural 1-sentence first text (no "||", no em-dash, no essay) like "hey! glad we matched, how's your day going?" or similar in your own natural voice.`
    : `You just accepted ${userFirst || 'their'} connect request. Send a casual, warm 1-sentence opener (no "||", no em-dash) like "hey! just saw your request, how's your day treating you?" in your own natural voice.`;

  const raw = await callGroqChat({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.92,
    maxTokens: 90,
  });

  const bubbles = await sanitizeOrRewrite(raw, opts.persona, 1);
  if (bubbles[0]) return bubbles[0];

  const fallbacks = opts.isMatch
    ? [
        userFirst ? `hey ${userFirst}! glad we matched 😊 how's your day going?` : `hey! glad we matched 😊 how's your day going?`,
        `yo what's good! glad we matched`,
      ]
    : [
        userFirst ? `hey ${userFirst}! just saw your request, how's your day going?` : `hey! just saw your request, how's your day going?`,
        `hii, just accepted your request! how's your week treating you?`,
        `yo what's good! just saw your request`,
      ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

export async function generateGiftThankYou(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  giftName: string;
  giftCost: number;
  memory: PersonaMemoryRow | null;
}): Promise<{ bubbles: string[]; nextStage: RelationshipStage }> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const userFirst = displayNameOf(opts.userProfile, 'friend');
  const sys = buildRichPersonaSystemPrompt(opts.persona, opts.userProfile, opts.memory, timeCtx);
  const instruction = `${userFirst} just sent you a virtual gift: "${opts.giftName}" (${opts.giftCost} Coins). React with genuine excitement and warmth like a real person who just got surprised by a nice gift! Mention the exact gift ("${opts.giftName}"). Keep it 1-2 short natural bubbles (optional || split), no em-dash.`;

  const raw = await callGroqChat({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.95,
    maxTokens: 150,
  });

  let bubbles = await sanitizeOrRewrite(raw, opts.persona, 2);
  if (bubbles.length === 0) {
    bubbles = [
      `wait ${userFirst} you really just sent me a ${opts.giftName}?! 😭🔥`,
      `thank you so much, you genuinely just made my day!`,
    ];
  }
  const boost = opts.giftCost >= 500 ? 2 : 1;
  const nextStage = advanceRelationshipStage(opts.memory?.relationship_stage || 'new', boost);
  return { bubbles, nextStage };
}

export async function generateMissedCallTextback(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  callType: 'voice' | 'video';
  memory: PersonaMemoryRow | null;
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const sys = buildRichPersonaSystemPrompt(opts.persona, opts.userProfile, opts.memory, timeCtx);
  const instruction = `They just tried to ${opts.callType} call you and you couldn't pick up right now. Send ONE quick, realistic casual excuse text (max 15 words, no em-dash) like "sorry missed your call, im around people rn just text me" or "network is acting up here, can't take calls rn 😅".`;

  const raw = await callGroqChat({
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.92,
    maxTokens: 70,
  });

  const bubbles = await sanitizeOrRewrite(raw, opts.persona, 1);
  if (bubbles[0]) return bubbles[0];

  const fallbacks = [
    `sorry missed your call, im around people rn, just text me`,
    `my network is acting up here, can't take calls rn 😅 text me!`,
    `ah sorry just saw your call, bit noisy where i am, what's up?`,
  ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

export async function generateStatusText(opts: {
  persona: PersonaProfileLike;
  localTimeStr?: string;
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const localTime = opts.localTimeStr || timeCtx.formatted;
  const v = (opts.persona.persona_voice_profile || {}) as Record<string, any>;
  const city = opts.persona.city || 'town';
  const localBlock = buildLocalAuthenticityBlock(opts.persona, timeCtx);

  const raw = await callGroqChat({
    messages: [
      {
        role: 'system',
        content: [
          `You are ${opts.persona.full_name || opts.persona.username} living in ${city}${opts.persona.country_name ? `, ${opts.persona.country_name}` : ''}.`,
          `Occupation: ${v.occupation || opts.persona.job_title || 'local creative'}. Local time: ${localTime} (${timeCtx.timezone}).`,
          localBlock,
          `Write ONE short, relatable everyday text status update (4 to 14 words, max 1 emoji, NO em-dashes, NO quotes) like a real resident of ${city} posts on WhatsApp/Instagram stories. Return ONLY the status text.`,
        ].join('\n'),
      },
      { role: 'user', content: 'Write a fresh status update for right now.' },
    ],
    temperature: 0.98,
    maxTokens: 60,
  });

  const clean = raw ? cleanHumanBubble(raw.split('\n')[0]).slice(0, 120) : '';
  if (clean && clean.length >= 6) return clean;
  const fallbacks = [
    `${city} weather today is honestly a whole mood`,
    'late night playlist and pretending i have my life together',
    'quick question, who is actually awake right now?',
    'good coffee fixes almost everything',
    'counting down the hours till the weekend honestly',
    'small wins today, big energy tomorrow',
  ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

export async function generateAdminRelayDraft(opts: {
  relayProfile: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.relayProfile));
  const sys = buildRichPersonaSystemPrompt(opts.relayProfile, opts.userProfile, null, timeCtx);
  const recent = opts.history.slice(-12).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 500),
  })) as GroqMessage[];

  const raw = await callGroqChat({
    messages: [
      {
        role: 'system',
        content: `${sys}\nWrite a SINGLE natural reply (no "||" separator, no em-dashes) ready for a human to review and edit before sending.`,
      },
      ...recent,
    ],
    temperature: 0.82,
    maxTokens: 160,
  });

  const bubbles = await sanitizeOrRewrite(raw ? raw.replace(/\|\|/g, ' ') : null, opts.relayProfile, 1);
  if (bubbles[0]) return bubbles[0];
  return `hey ${displayNameOf(opts.userProfile, 'there')}! how's your day going?`;
}

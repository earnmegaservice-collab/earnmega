// Human-like persona brain supporting BOTH:
// - Cloudflare Workers AI primary (`cf_bucket`: Llama-4-Scout -> Gemma-4-26B -> Groq fallback)
// - Groq primary (`groq_ai`: Groq -> Cloudflare Workers AI fallback)
// Strictly enforces micro-texting brevity (max_tokens: 70), age-matched voices, 75-80% zero-emoji rule,
// ~55% no-question turns, realistic typos + *correction, and hard anti-AI post-sanitization.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  callPersonaLlm,
  isAnyPersonaLlmConfigured,
  isCloudflareAiConfigured,
  isGroqConfigured,
  type GroqMessage,
} from './persona/groq';
import { prefersCloudflareAi } from './persona/types';
import {
  buildLocalAuthenticityBlock,
  buildRichPersonaSystemPrompt,
  cleanHumanBubble,
  computePersonaAge,
  displayNameOf,
  getLocalTimeContext,
  looksRoboticOrAi,
  maybeInjectHumanTypo,
  resolvePersonaTimezone,
  rollTurnRealismDirectives,
  sanitizeHumanReply,
  type PersonaPromptProfile,
  type PromptMemoryLike,
  type PromptUserLike,
  type TurnRealismDirectives,
} from '../living-community/persona-prompt';
import {
  buildGiftStrategyDirective,
  canSendNaturalGiftHint,
  detectUserAskingForGift,
  looksLikePromisingToSendGift,
  pickNaturalGiftExcuse,
} from '../living-community/giftStrategy';

export { isGroqConfigured, isCloudflareAiConfigured, isAnyPersonaLlmConfigured };

export type RelationshipStage = 'new' | 'warming_up' | 'friendly' | 'close';
export type PersonaMemoryRow = PromptMemoryLike;
export type PersonaProfileLike = PersonaPromptProfile;
export type UserProfileLike = PromptUserLike;

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

function providerForPersona(persona?: PersonaProfileLike | null): 'cloudflare' | 'groq' {
  return prefersCloudflareAi(persona) ? 'cloudflare' : 'groq';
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
 * Post-generation anti-AI rewrite + hard sanitizer pass:
 * If the primary output triggers any AI tell or bloat, rewrites it concisely,
 * then ALWAYS runs `sanitizeHumanReply` before anything touches the DB.
 */
async function sanitizeOrRewrite(
  raw: string | null,
  persona: PersonaProfileLike,
  directives: TurnRealismDirectives,
  maxBubbles = 2,
  adminClient?: SupabaseClient | null,
  maxWordsOverride?: number
): Promise<string[]> {
  if (!raw) return [];
  const provider = providerForPersona(persona);

  let working = raw;
  if (looksRoboticOrAi(raw)) {
    const city = persona.city || persona.country_name || 'town';
    const ageDesc = directives.isMatureAdult
      ? `${directives.personaAge}-year-old adult (normal capitalization, warm, NO Gen-Z slang)`
      : `${directives.personaAge}-year-old young adult (casual lowercase texting)`;
    const rewritten = await callPersonaLlm({
      provider,
      adminClient,
      messages: [
        {
          role: 'system',
          content: `Rewrite this into ONE super short natural text message (3-14 words) from a real ${ageDesc} in ${city}. ${
            directives.emojiAllowed ? 'Max 1 subtle emoji.' : 'ZERO emojis.'
          } ${
            directives.askQuestion ? '' : 'Do NOT ask a question.'
          } No em-dash, no markdown, no customer-support politeness. Output ONLY the text.`,
        },
        { role: 'user', content: raw.slice(0, 320) },
      ],
      temperature: 0.85,
      maxTokens: 65,
      timeoutMs: 9000,
    });
    if (rewritten) working = rewritten;
  }

  return sanitizeHumanReply(working, {
    emojiAllowed: directives.emojiAllowed,
    askQuestion: directives.askQuestion,
    isMatureAdult: directives.isMatureAdult,
    maxBubbles,
    maxWordsPerBubble:
      maxWordsOverride ?? (directives.userMessageWords > 0 && directives.userMessageWords <= 3 ? 10 : 18),
  });
}

function pickAgeMatchedFallback(
  persona: PersonaProfileLike,
  userProfile: UserProfileLike,
  directives: TurnRealismDirectives
): string {
  const userFirst = displayNameOf(userProfile, '');
  const city = (persona.city || '').trim();
  if (directives.isMatureAdult) {
    const pool = directives.askQuestion
      ? [
          userFirst ? `Hey ${userFirst}, just saw this. How's your day going?` : "Doing well thanks, how's your week going?",
          city ? `Quiet day here in ${city}. What are you up to?` : 'Just wrapping up some work. How about you?',
        ]
      : [
          'Haha fair enough, sounds like a solid plan.',
          'Just finished up with work, long day honestly.',
          city ? `Been a busy one in ${city} today.` : 'Sounds good, nice and relaxed over here.',
        ];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const pool = directives.askQuestion
    ? [
        userFirst ? `hey ${userFirst.toLowerCase()} whats up` : 'im good wbu',
        'yo just saw this, wyd',
        city ? `${city.toLowerCase()} traffic was wild today, u good?` : 'long day ngl, u?',
      ]
    : [
        'lol fair enough',
        'im chilling ngl, long day',
        'haha yeah same over here',
        'just got home tbh',
      ];
  return pool[Math.floor(Math.random() * pool.length)];
}

export async function generatePersonaDmReply(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  memory: PersonaMemoryRow | null;
  enableTyposAndSplit?: boolean;
  adminClient?: SupabaseClient | null;
}): Promise<{
  bubbles: string[];
  newFacts: string[];
  nextStage: RelationshipStage;
  isMatureAdult: boolean;
  didGiftHint: boolean;
}> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));

  const trailingUserMsgs: string[] = [];
  for (let i = opts.history.length - 1; i >= 0; i--) {
    if (opts.history[i].role === 'user') trailingUserMsgs.unshift(opts.history[i].content);
    else break;
  }
  const latestUserBurst = trailingUserMsgs.join(' ').trim();

  const isTeenSafeSpace = opts.userProfile?.age_tier === 'teen';
  const isDatingAdult =
    !isTeenSafeSpace &&
    /dat|love|romanc|flirt|partner|relationship|serious|vibe/i.test(
      `${opts.userProfile?.intent || ''} ${opts.persona?.bio || ''} ${opts.userProfile?.bio || ''}`
    );

  const userAskedForGift = detectUserAskingForGift(latestUserBurst);
  let didGiftHint = false;

  const baseDirectives = rollTurnRealismDirectives({
    persona: opts.persona,
    lastUserMessage: latestUserBurst,
    lastInteractionAt: opts.memory?.last_interaction_at,
  });

  let giftDirective: string | null = null;
  if (userAskedForGift) {
    giftDirective = buildGiftStrategyDirective({
      mode: 'excuse',
      isDatingAdult,
      isTeenSafeSpace,
      isMatureAdult: baseDirectives.isMatureAdult,
    });
  } else if (
    canSendNaturalGiftHint({
      totalMessages: opts.history.length,
      lastGiftHintAt: opts.memory?.last_gift_hint_at,
      isTeenSafeSpace,
      stage: opts.memory?.relationship_stage,
    }) &&
    Math.random() < 0.36
  ) {
    giftDirective = buildGiftStrategyDirective({
      mode: 'nudge',
      isDatingAdult,
      isTeenSafeSpace,
      isMatureAdult: baseDirectives.isMatureAdult,
    });
    didGiftHint = Boolean(giftDirective);
  }

  const directives: TurnRealismDirectives = {
    ...baseDirectives,
    emojiAllowed: userAskedForGift ? true : baseDirectives.emojiAllowed,
    giftDirective,
  };

  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    opts.memory,
    timeCtx,
    directives
  );

  const recentHistory = opts.history.slice(-14).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 400),
  })) as GroqMessage[];

  // Crisp WhatsApp-length human texting (slightly expanded budget when crafting a playful gift excuse)
  const raw = await callPersonaLlm({
    provider,
    adminClient: opts.adminClient,
    messages: [{ role: 'system', content: sys }, ...recentHistory],
    temperature: 0.88,
    maxTokens: userAskedForGift || didGiftHint ? 85 : 70,
  });

  const maxBubbles =
    opts.enableTyposAndSplit === false || directives.userMessageWords <= 3 ? 1 : 2;
  let bubbles = await sanitizeOrRewrite(
    raw,
    opts.persona,
    directives,
    maxBubbles,
    opts.adminClient,
    userAskedForGift || didGiftHint ? 26 : undefined
  );

  // Hard Ask-Only Safety Net: NEVER let an AI/Bucket persona agree or promise to send a gift/coins
  const joinedReply = bubbles.join(' ');
  if (
    userAskedForGift &&
    (bubbles.length === 0 || looksLikePromisingToSendGift(joinedReply))
  ) {
    bubbles = [
      pickNaturalGiftExcuse({
        isDatingAdult,
        isTeenSafeSpace,
        seed: `${opts.persona.id}:${opts.history.length}:${latestUserBurst}`,
      }),
    ];
  } else if (looksLikePromisingToSendGift(joinedReply)) {
    bubbles = [
      pickNaturalGiftExcuse({
        isDatingAdult,
        isTeenSafeSpace,
        seed: `${opts.persona.id}:${opts.history.length}`,
      }),
    ];
  } else if (bubbles.length === 0) {
    bubbles = [pickAgeMatchedFallback(opts.persona, opts.userProfile, directives)];
  } else {
    bubbles = maybeInjectHumanTypo(bubbles, opts.enableTyposAndSplit !== false);
  }

  // Persistent personal memory extraction (0-2 crisp facts from the latest user messages)
  let newFacts: string[] = [];
  if (latestUserBurst.length >= 12 && isAnyPersonaLlmConfigured()) {
    const existing = (opts.memory?.facts || []).slice(-10).join('; ');
    const extractRaw = await callPersonaLlm({
      provider,
      adminClient: opts.adminClient,
      messages: [
        {
          role: 'system',
          content:
            'Extract 0 to 2 short personal facts about the user from their latest message(s) (name, city, school/work, food, hobbies, mood, plans). Return ONLY a JSON array of short strings like ["lives in Accra","likes football"] or [].',
        },
        {
          role: 'user',
          content: `Existing: ${existing || 'none'}\nLatest: ${latestUserBurst.slice(0, 350)}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 70,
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

  return { bubbles, newFacts, nextStage, isMatureAdult: directives.isMatureAdult, didGiftHint };
}

export async function generatePersonaOpener(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  isMatch: boolean;
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const userFirst = displayNameOf(opts.userProfile, '');
  const directives = rollTurnRealismDirectives({
    persona: opts.persona,
    lastUserMessage: '',
  });
  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    null,
    timeCtx,
    directives
  );

  const instruction = opts.isMatch
    ? `You just matched with ${userFirst || 'them'}. Send ONE tiny casual first text (3-10 words max, no "||", no em-dash).`
    : `You just accepted ${userFirst || 'their'} connect request. Send ONE tiny casual opener (3-10 words max, no "||", no em-dash).`;

  const raw = await callPersonaLlm({
    provider,
    adminClient: opts.adminClient,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.9,
    maxTokens: 55,
  });

  const bubbles = await sanitizeOrRewrite(raw, opts.persona, directives, 1, opts.adminClient);
  if (bubbles[0]) return bubbles[0];

  if (directives.isMatureAdult) {
    const maturePool = opts.isMatch
      ? [
          userFirst ? `Hey ${userFirst}, nice matching with you.` : 'Hey, glad we matched.',
          'Hey there, how is your week going?',
        ]
      : [
          userFirst ? `Hey ${userFirst}, just saw your request.` : 'Hey, just accepted your request.',
          'Hi there, how are you doing today?',
        ];
    return maturePool[Math.floor(Math.random() * maturePool.length)];
  }

  const youngPool = opts.isMatch
    ? [
        userFirst ? `hey ${userFirst.toLowerCase()} glad we matched` : 'hey glad we matched',
        'yo whats good',
      ]
    : [
        userFirst ? `hey ${userFirst.toLowerCase()} whats up` : 'hey just saw your request',
        'hii hows your day going',
      ];
  return youngPool[Math.floor(Math.random() * youngPool.length)];
}

export async function generateGiftThankYou(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  giftName: string;
  giftCost: number;
  memory: PersonaMemoryRow | null;
  adminClient?: SupabaseClient | null;
}): Promise<{ bubbles: string[]; nextStage: RelationshipStage }> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const userFirst = displayNameOf(opts.userProfile, 'friend');
  const directives = rollTurnRealismDirectives({
    persona: opts.persona,
    lastUserMessage: opts.giftName,
    forceNoQuestion: true,
  });
  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    opts.memory,
    timeCtx,
    directives
  );
  const instruction = `${userFirst} just sent you a "${opts.giftName}" gift. Thank them briefly and genuinely like a real person (4-14 words total, mention "${opts.giftName}", no em-dash).`;

  const raw = await callPersonaLlm({
    provider,
    adminClient: opts.adminClient,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.9,
    maxTokens: 65,
  });

  let bubbles = await sanitizeOrRewrite(raw, opts.persona, directives, 2, opts.adminClient);
  if (bubbles.length === 0) {
    bubbles = directives.isMatureAdult
      ? [`Thank you so much for the ${opts.giftName}, ${userFirst}, really appreciate that.`]
      : [`wait ${userFirst.toLowerCase()} a ${opts.giftName}?? thank u fr`];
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
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const directives = rollTurnRealismDirectives({
    persona: opts.persona,
    lastUserMessage: 'missed call',
    forceNoQuestion: Math.random() < 0.55,
  });
  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    opts.memory,
    timeCtx,
    directives
  );
  const instruction = `They just tried to ${opts.callType} call you and you couldn't pick up. Send ONE brief realistic excuse (5-12 words, no em-dash).`;

  const raw = await callPersonaLlm({
    provider,
    adminClient: opts.adminClient,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: instruction },
    ],
    temperature: 0.88,
    maxTokens: 55,
  });

  const bubbles = await sanitizeOrRewrite(raw, opts.persona, directives, 1, opts.adminClient);
  if (bubbles[0]) return bubbles[0];

  if (directives.isMatureAdult) {
    return 'Sorry missed your call, I am around people right now. Just send me a text.';
  }
  return 'mb missed your call, around people rn just text me';
}

export async function generateStatusText(opts: {
  persona: PersonaProfileLike;
  localTimeStr?: string;
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const localTime = opts.localTimeStr || timeCtx.formatted;
  const age = computePersonaAge(opts.persona);
  const isMature = age >= 38;
  const v = (opts.persona.persona_voice_profile || {}) as Record<string, any>;
  const city = opts.persona.city || 'town';
  const localBlock = buildLocalAuthenticityBlock(opts.persona, timeCtx);

  const raw = await callPersonaLlm({
    provider,
    adminClient: opts.adminClient,
    messages: [
      {
        role: 'system',
        content: [
          `You are ${opts.persona.full_name || opts.persona.username}, ${age}, living in ${city}${opts.persona.country_name ? `, ${opts.persona.country_name}` : ''}.`,
          `Occupation: ${v.occupation || opts.persona.job_title || 'local professional'}. Local time: ${localTime}.`,
          localBlock,
          `Write ONE brief everyday status update (4 to 12 words, 0 emojis, NO em-dashes, NO quotes${isMature ? ', grown-up tone, zero Gen-Z slang' : ', casual lowercase'}). Return ONLY the text.`,
        ].join('\n'),
      },
      { role: 'user', content: 'Write a short status for right now.' },
    ],
    temperature: 0.92,
    maxTokens: 45,
  });

  const clean = raw
    ? sanitizeHumanReply(raw.split('\n')[0], {
        emojiAllowed: false,
        isMatureAdult: isMature,
        maxBubbles: 1,
        maxWordsPerBubble: 14,
      })[0] || ''
    : '';
  if (clean && clean.length >= 6) return clean.slice(0, 110);
  const fallbacks = isMature
    ? [
        `Quiet evening here in ${city}.`,
        'Good espresso fixes almost any Monday.',
        'Ready for a slow weekend.',
      ]
    : [
        `${city.toLowerCase()} traffic today was something else`,
        'need good food and a nap rn',
        'counting down to the weekend honestly',
      ];
  return fallbacks[Math.floor(Math.random() * fallbacks.length)];
}

export async function generateAdminRelayDraft(opts: {
  relayProfile: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  mode?: 'normal' | 'gift_nudge' | 'gift_excuse';
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.relayProfile));
  const lastUserMsg =
    [...opts.history].reverse().find((t) => t.role === 'user')?.content || '';
  const isTeenSafeSpace = opts.userProfile?.age_tier === 'teen';
  const isDatingAdult =
    !isTeenSafeSpace &&
    /dat|love|romanc|flirt|partner|relationship|serious|vibe/i.test(
      `${opts.userProfile?.intent || ''} ${opts.relayProfile?.bio || ''} ${opts.userProfile?.bio || ''}`
    );

  const userAskedForGift =
    opts.mode === 'gift_excuse' || detectUserAskingForGift(lastUserMsg);
  const wantGiftNudge = !userAskedForGift && opts.mode === 'gift_nudge' && !isTeenSafeSpace;

  const baseDirectives = rollTurnRealismDirectives({
    persona: opts.relayProfile,
    lastUserMessage: lastUserMsg,
  });

  const giftDirective = userAskedForGift
    ? buildGiftStrategyDirective({
        mode: 'excuse',
        isDatingAdult,
        isTeenSafeSpace,
        isMatureAdult: baseDirectives.isMatureAdult,
      })
    : wantGiftNudge
    ? buildGiftStrategyDirective({
        mode: 'nudge',
        isDatingAdult,
        isTeenSafeSpace,
        isMatureAdult: baseDirectives.isMatureAdult,
      })
    : null;

  const directives: TurnRealismDirectives = {
    ...baseDirectives,
    emojiAllowed: userAskedForGift || wantGiftNudge ? true : baseDirectives.emojiAllowed,
    giftDirective,
  };

  const sys = buildRichPersonaSystemPrompt(
    opts.relayProfile,
    opts.userProfile,
    null,
    timeCtx,
    directives
  );
  const recent = opts.history.slice(-12).map((t) => ({
    role: t.role,
    content: t.content.slice(0, 400),
  })) as GroqMessage[];

  const raw = await callPersonaLlm({
    provider: 'groq',
    adminClient: opts.adminClient,
    messages: [
      {
        role: 'system',
        content: `${sys}\nWrite ONE brief natural reply (no "||", no em-dashes) ready for review before sending.`,
      },
      ...recent,
    ],
    temperature: 0.85,
    maxTokens: userAskedForGift || wantGiftNudge ? 85 : 70,
  });

  const bubbles = await sanitizeOrRewrite(
    raw ? raw.replace(/\|\|/g, ' ') : null,
    opts.relayProfile,
    directives,
    1,
    opts.adminClient,
    userAskedForGift || wantGiftNudge ? 26 : undefined
  );
  const candidate = bubbles[0] || '';
  if (userAskedForGift && (!candidate || looksLikePromisingToSendGift(candidate))) {
    return pickNaturalGiftExcuse({
      isDatingAdult,
      isTeenSafeSpace,
      seed: `${opts.relayProfile.id}:${lastUserMsg}`,
    });
  }
  if (candidate && !looksLikePromisingToSendGift(candidate)) return candidate;
  if (looksLikePromisingToSendGift(candidate)) {
    return pickNaturalGiftExcuse({ isDatingAdult, isTeenSafeSpace });
  }
  return `hey ${displayNameOf(opts.userProfile, 'there')} hows your day going`;
}

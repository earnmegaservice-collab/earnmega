// Human-intelligence persona brain supporting BOTH:
// - Cloudflare Workers AI primary (`cf_bucket`: verified non-reasoning chain -> Groq failover)
// - Groq primary (`groq_ai`: verified non-reasoning chain -> Cloudflare Workers AI failover)
// Integrates Ask-Only Gift Strategy (`giftStrategy.ts`) while strictly prohibiting random
// off-topic fallback arrays: if all 4 live LLM tiers genuinely fail, throws
// `PersonaLlmUnavailableError` with full HTTP/model diagnostics so the queue logs it and retries.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  callPersonaLlmDetailed,
  isAnyPersonaLlmConfigured,
  isCloudflareAiConfigured,
  isGroqConfigured,
  type GroqMessage,
  type LlmAttemptDiagnostic,
} from './persona/groq';
import { prefersCloudflareAi } from './persona/types';
import {
  buildGiftStrategyDirective,
  canSendNaturalGiftHint,
  detectUserAskingForGift,
  looksLikePromisingToSendGift,
  pickNaturalGiftExcuse,
} from '../living-community/giftStrategy';
import {
  buildLocalAuthenticityBlock,
  buildRichPersonaSystemPrompt,
  buildStablePersonaIdentityCard,
  displayNameOf,
  getLocalTimeContext,
  hasHardAiLeak,
  maybeInjectHumanTypo,
  resolvePersonaTimezone,
  rollTurnRealismDirectives,
  sanitizeHumanReply,
  type PersonaPromptProfile,
  type PromptMemoryLike,
  type PromptUserLike,
  type TurnRealismDirectives,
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

export class PersonaLlmUnavailableError extends Error {
  public readonly attempts: LlmAttemptDiagnostic[];
  public readonly errorSummary: string;

  constructor(errorSummary: string, attempts: LlmAttemptDiagnostic[] = []) {
    super(`Persona LLM unavailable: ${errorSummary}`);
    this.name = 'PersonaLlmUnavailableError';
    this.errorSummary = errorSummary;
    this.attempts = attempts;
  }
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
 * Normalizes conversation history to strict alternating `{ role: 'user' | 'assistant', content }` turns:
 * - Strips internal `[CONNECTION_REQUEST:...]` markers and blank rows
 * - Combines consecutive same-sender messages cleanly with `\n` (prevents LLM rejections on adjacent same-role turns)
 * - Guarantees the final turn is ALWAYS `{ role: 'user' }` when any user message exists
 */
export function normalizeChatHistoryForLlm(history: ChatTurn[]): GroqMessage[] {
  const cleaned = history
    .map((t) => ({
      role: t.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: String(t.content || '').trim().slice(0, 500),
    }))
    .filter((t) => t.content.length > 0 && !t.content.startsWith('[CONNECTION_REQUEST:'));

  if (cleaned.length === 0) return [];

  const merged: GroqMessage[] = [];
  for (const turn of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === turn.role) {
      prev.content = `${prev.content}\n${turn.content}`.slice(0, 1200);
    } else {
      merged.push({ role: turn.role, content: turn.content });
    }
  }

  let sliced = merged.slice(-20);
  while (sliced.length > 0 && sliced[sliced.length - 1].role !== 'user') {
    sliced = sliced.slice(0, -1);
  }
  return sliced;
}

/**
 * Calls the 4-tier live LLM chain, sanitizes non-destructively, and retries ONCE ONLY
 * if the response is empty or literally leaks AI/assistant identity.
 * NEVER falls back to random canned sentences — throws `PersonaLlmUnavailableError` on total outage.
 */
async function generateValidatedBubbles(opts: {
  persona: PersonaProfileLike;
  systemPrompt: string;
  conversation: GroqMessage[];
  directives: TurnRealismDirectives;
  maxBubbles: number;
  maxTokens?: number;
  temperature?: number;
  adminClient?: SupabaseClient | null;
}): Promise<{
  bubbles: string[];
  providerUsed?: 'groq' | 'cloudflare';
  modelUsed?: string;
}> {
  const provider = providerForPersona(opts.persona);
  const maxWordsPerBubble = opts.directives.isSubstantive ? 32 : 18;
  const maxTokens = opts.maxTokens ?? 160;
  const temperature = opts.temperature ?? 0.85;

  const attemptRes = await callPersonaLlmDetailed({
    provider,
    adminClient: opts.adminClient,
    messages: [{ role: 'system', content: opts.systemPrompt }, ...opts.conversation],
    temperature,
    maxTokens,
  });

  if (!attemptRes.ok || !attemptRes.content) {
    throw new PersonaLlmUnavailableError(
      attemptRes.errorSummary || 'All LLM tiers failed',
      attemptRes.attempts
    );
  }

  let candidate = attemptRes.content;
  let bubbles = hasHardAiLeak(candidate)
    ? []
    : sanitizeHumanReply(candidate, {
        emojiAllowed: opts.directives.emojiAllowed,
        askQuestion: opts.directives.isSubstantive ? undefined : opts.directives.askQuestion,
        isMatureAdult: opts.directives.isMatureAdult,
        maxBubbles: opts.maxBubbles,
        maxWordsPerBubble,
      });

  if (bubbles.length > 0) {
    return {
      bubbles,
      providerUsed: attemptRes.providerUsed,
      modelUsed: attemptRes.modelUsed,
    };
  }

  // Exactly 1 fast LLM retry if the first response literally leaked "as an ai" / "language model" or was empty
  const retryRes = await callPersonaLlmDetailed({
    provider,
    adminClient: opts.adminClient,
    messages: [
      {
        role: 'system',
        content: `${opts.systemPrompt}\nIMPORTANT RETRY: Answer the user's last message directly, naturally, and in character with ZERO AI disclaimers or robotic phrasing.`,
      },
      ...opts.conversation,
    ],
    temperature: 0.72,
    maxTokens: 220,
  });

  if (!retryRes.ok || !retryRes.content) {
    throw new PersonaLlmUnavailableError(
      retryRes.errorSummary || 'LLM retry failed after empty/leaked output',
      [...attemptRes.attempts, ...retryRes.attempts]
    );
  }

  candidate = retryRes.content;
  if (hasHardAiLeak(candidate)) {
    throw new PersonaLlmUnavailableError(
      'LLM leaked AI identity on both primary and retry attempts',
      [...attemptRes.attempts, ...retryRes.attempts]
    );
  }

  bubbles = sanitizeHumanReply(candidate, {
    emojiAllowed: opts.directives.emojiAllowed,
    askQuestion: opts.directives.isSubstantive ? undefined : opts.directives.askQuestion,
    isMatureAdult: opts.directives.isMatureAdult,
    maxBubbles: opts.maxBubbles,
    maxWordsPerBubble,
  });

  if (bubbles.length === 0) {
    throw new PersonaLlmUnavailableError(
      'Sanitized output remained empty after retry',
      [...attemptRes.attempts, ...retryRes.attempts]
    );
  }

  return {
    bubbles,
    providerUsed: retryRes.providerUsed,
    modelUsed: retryRes.modelUsed,
  };
}

export async function generatePersonaDmReply(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  memory: PersonaMemoryRow | null;
  enableTyposAndSplit?: boolean;
  lastMessageGapLabel?: string | null;
  recentMessagesToUser?: string[];
  globalLastGiftAskAt?: string | null;
  skipMemoryExtraction?: boolean;
  adminClient?: SupabaseClient | null;
}): Promise<{
  bubbles: string[];
  newFacts: string[];
  nextStage: RelationshipStage;
  isMatureAdult: boolean;
  didGiftHint: boolean;
  providerUsed?: 'groq' | 'cloudflare';
  modelUsed?: string;
}> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));

  const conversation = normalizeChatHistoryForLlm(opts.history);
  if (conversation.length === 0) {
    throw new PersonaLlmUnavailableError('No user message found in conversation history');
  }

  const latestUserBurst = conversation[conversation.length - 1].content;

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
    elapsedGapLabel: opts.lastMessageGapLabel ?? null,
  });

  // Per-pair deterministic threshold between 18 and 30 real messages
  let pairHash = 2166136261;
  const pairKey = `${opts.persona.id}:${opts.userProfile?.id || ''}`;
  for (let i = 0; i < pairKey.length; i++) {
    pairHash ^= pairKey.charCodeAt(i);
    pairHash = Math.imul(pairHash, 16777619);
  }
  const minGiftAskThreshold = 18 + ((pairHash >>> 0) % 13);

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
      globalLastGiftAskAt: opts.globalLastGiftAskAt,
      minThreshold: minGiftAskThreshold,
      isTeenSafeSpace,
      stage: opts.memory?.relationship_stage,
    }) &&
    Math.random() < 0.20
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
    recentMessagesToUser: opts.recentMessagesToUser,
    totalThreadMessages: opts.history.length,
    isTeenSafeSpace,
  };

  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    opts.memory,
    timeCtx,
    directives
  );

  const maxBubbles =
    opts.enableTyposAndSplit === false || !baseDirectives.isSubstantive ? 1 : 2;
  const validated = await generateValidatedBubbles({
    persona: opts.persona,
    systemPrompt: sys,
    conversation,
    directives,
    maxBubbles,
    maxTokens: 160,
    temperature: 0.85,
    adminClient: opts.adminClient,
  });

  // Hard Ask-Only Safety Net: NEVER let an AI/Bucket persona agree or promise to send a gift/coins
  let bubbles = validated.bubbles;
  if (looksLikePromisingToSendGift(bubbles.join(' '))) {
    bubbles = [
      pickNaturalGiftExcuse({
        isDatingAdult,
        isTeenSafeSpace,
        seed: `${opts.persona.id}:${opts.history.length}:${latestUserBurst}`,
      }),
    ];
  } else {
    bubbles = maybeInjectHumanTypo(bubbles, opts.enableTyposAndSplit !== false, {
      isMatureAdult: directives.isMatureAdult,
      isSubstantive: directives.isSubstantive,
    });
  }

  // Persistent personal memory extraction (0-2 crisp facts from the latest user message burst)
  let newFacts: string[] = [];
  if (!opts.skipMemoryExtraction && latestUserBurst.length >= 10 && isAnyPersonaLlmConfigured()) {
    const existing = (opts.memory?.facts || []).slice(-12).join('; ');
    const extractRes = await callPersonaLlmDetailed({
      provider,
      adminClient: opts.adminClient,
      messages: [
        {
          role: 'system',
          content:
            'Extract 0 to 2 durable personal facts about the user from their latest message(s) (name, city, neighborhood, job/school, favorite food, hobbies, plans). Do NOT extract greetings or questions. Return ONLY a JSON array of short strings like ["name is Gerald","lives in Accra"] or [].',
        },
        {
          role: 'user',
          content: `Existing: ${existing || 'none'}\nLatest: ${latestUserBurst.slice(0, 400)}`,
        },
      ],
      temperature: 0.1,
      maxTokens: 160,
      timeoutMs: 9000,
    });
    if (extractRes.ok && extractRes.content) {
      const m = /\[[\s\S]*\]/.exec(extractRes.content);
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

  return {
    bubbles,
    newFacts,
    nextStage,
    isMatureAdult: directives.isMatureAdult,
    didGiftHint,
    providerUsed: validated.providerUsed,
    modelUsed: validated.modelUsed,
  };
}

const OPENER_VIBES: readonly string[] = [
  'a playful minimal two-word greeting',
  'a curious reaction to something specific in their profile or city',
  'a relaxed check-in matching your local time of day',
  'a dry one-word casual hello plus a tiny observation',
  'a warm mature compliment about their energy or profile photo',
  'a relatable micro-thought about what you are doing right now',
  'a lighthearted tease about finally matching or connecting',
  'a curious casual question about music, food, or weekend plans',
  'a breezy greeting mentioning the weather or vibe in your city',
  'a spontaneous friendly icebreaker without using any greeting cliché',
  'a chill honest remark about taking a quick break from work',
  'a charming understated opener that feels effortless and human',
  'a playful late-evening or morning mood check',
  'a short confident hello that invites easy banter',
  'a quirky relatable question about coffee, movies, or travel',
];

export async function generatePersonaOpener(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  isMatch: boolean;
  recentMessagesToUser?: string[];
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const userFirst = displayNameOf(opts.userProfile, '');
  const useFirstName = Boolean(userFirst) && Math.random() < 0.14; // strictly under 15% of openers
  const vibe = OPENER_VIBES[Math.floor(Math.random() * OPENER_VIBES.length)];
  const isTeenSafeSpace = opts.userProfile?.age_tier === 'teen';

  const directives = rollTurnRealismDirectives({
    persona: opts.persona,
    lastUserMessage: '',
  });
  directives.recentMessagesToUser = opts.recentMessagesToUser;
  directives.isTeenSafeSpace = isTeenSafeSpace;

  const sys = buildRichPersonaSystemPrompt(
    opts.persona,
    opts.userProfile,
    null,
    timeCtx,
    directives
  );

  const nameRule = useFirstName
    ? `You may lightly include their first name (${userFirst}) if natural.`
    : `Do NOT use their first name (${userFirst || 'them'}) in this opener.`;

  const instruction = opts.isMatch
    ? `You just matched. Send ONE short natural first message (3-11 words) using this vibe: ${vibe}. ${nameRule} Never ask how their day is going so far.`
    : `You just accepted their request. Send ONE short natural opener (3-11 words) using this vibe: ${vibe}. ${nameRule} Never ask how their day is going so far.`;

  const validated = await generateValidatedBubbles({
    persona: opts.persona,
    systemPrompt: sys,
    conversation: [{ role: 'user', content: instruction }],
    directives,
    maxBubbles: 1,
    maxTokens: 120,
    temperature: 0.94,
    adminClient: opts.adminClient,
  });

  return validated.bubbles[0];
}

export async function generateGiftThankYou(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  giftName: string;
  giftCost: number;
  memory: PersonaMemoryRow | null;
  adminClient?: SupabaseClient | null;
}): Promise<{ bubbles: string[]; nextStage: RelationshipStage }> {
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
  const instruction = `${userFirst} just sent you a "${opts.giftName}" gift. Thank them briefly and genuinely like a real person (5-15 words total, mention "${opts.giftName}", no em-dash).`;

  const validated = await generateValidatedBubbles({
    persona: opts.persona,
    systemPrompt: sys,
    conversation: [{ role: 'user', content: instruction }],
    directives,
    maxBubbles: 2,
    maxTokens: 220,
    temperature: 0.85,
    adminClient: opts.adminClient,
  });

  const boost = opts.giftCost >= 500 ? 2 : 1;
  const nextStage = advanceRelationshipStage(opts.memory?.relationship_stage || 'new', boost);
  return { bubbles: validated.bubbles, nextStage };
}

export async function generateMissedCallTextback(opts: {
  persona: PersonaProfileLike;
  userProfile: UserProfileLike;
  callType: 'voice' | 'video';
  memory: PersonaMemoryRow | null;
  adminClient?: SupabaseClient | null;
}): Promise<string> {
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
  const instruction = `They just tried to ${opts.callType} call you and you couldn't pick up. Send ONE brief realistic message (6-14 words, no em-dash).`;

  const validated = await generateValidatedBubbles({
    persona: opts.persona,
    systemPrompt: sys,
    conversation: [{ role: 'user', content: instruction }],
    directives,
    maxBubbles: 1,
    maxTokens: 220,
    temperature: 0.82,
    adminClient: opts.adminClient,
  });

  return validated.bubbles[0];
}

export async function generateStatusText(opts: {
  persona: PersonaProfileLike;
  localTimeStr?: string;
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const provider = providerForPersona(opts.persona);
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.persona));
  const localTime = opts.localTimeStr || timeCtx.formatted;
  const idCard = buildStablePersonaIdentityCard(opts.persona);
  const isMature = idCard.voiceTier === 'mature_40_60';
  const localBlock = buildLocalAuthenticityBlock(opts.persona, timeCtx);

  const res = await callPersonaLlmDetailed({
    provider,
    adminClient: opts.adminClient,
    messages: [
      {
        role: 'system',
        content: [
          `You are ${idCard.fullName}, ${idCard.age}, living in ${idCard.neighborhood}, ${idCard.city}${idCard.country ? `, ${idCard.country}` : ''}.`,
          `Occupation: ${idCard.occupation}. Local time: ${localTime}.`,
          localBlock,
          `Write ONE brief everyday status update (4 to 14 words, 0 emojis, NO em-dashes, NO quotes${isMature ? ', grown-up tone, zero Gen-Z slang' : ', casual lowercase'}). Return ONLY the text.`,
        ].join('\n'),
      },
      { role: 'user', content: 'Write a short status for right now.' },
    ],
    temperature: 0.9,
    maxTokens: 120,
  });

  if (!res.ok || !res.content) {
    throw new PersonaLlmUnavailableError(res.errorSummary || 'Status LLM failed', res.attempts);
  }

  const clean = sanitizeHumanReply(res.content.split('\n')[0], {
    emojiAllowed: false,
    isMatureAdult: isMature,
    maxBubbles: 1,
    maxWordsPerBubble: 16,
  })[0];

  if (!clean || clean.length < 4 || hasHardAiLeak(clean)) {
    throw new PersonaLlmUnavailableError('Generated status was empty or invalid', res.attempts);
  }
  return clean.slice(0, 120);
}

export async function generateAdminRelayDraft(opts: {
  relayProfile: PersonaProfileLike;
  userProfile: UserProfileLike;
  history: ChatTurn[];
  mode?: 'normal' | 'gift_nudge' | 'gift_excuse';
  adminClient?: SupabaseClient | null;
}): Promise<string> {
  const timeCtx = getLocalTimeContext(resolvePersonaTimezone(opts.relayProfile));
  const conversation = normalizeChatHistoryForLlm(opts.history);
  const lastUserMsg =
    conversation.length > 0 ? conversation[conversation.length - 1].content : '';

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

  const safeConversation: GroqMessage[] =
    conversation.length > 0
      ? conversation
      : [{ role: 'user', content: 'Write a brief natural hello opener ready for review.' }];

  const validated = await generateValidatedBubbles({
    persona: { ...opts.relayProfile, persona_kind: 'groq_ai', persona_ai_provider: 'groq' },
    systemPrompt: `${sys}\nWrite ONE brief natural reply (no "||", no em-dashes) ready for review before sending.`,
    conversation: safeConversation,
    directives,
    maxBubbles: 1,
    maxTokens: 220,
    temperature: 0.78,
    adminClient: opts.adminClient,
  });

  const candidate = validated.bubbles[0];
  if (looksLikePromisingToSendGift(candidate)) {
    return pickNaturalGiftExcuse({
      isDatingAdult,
      isTeenSafeSpace,
      seed: `${opts.relayProfile.id}:${lastUserMsg}`,
    });
  }
  return candidate;
}

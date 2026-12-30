// Module 9: Ask-Only Gift System, Natural Gift Nudge & Smart Excuse Engine
// Shared across AI personas (`groq_ai`, `cf_bucket`), Relay Inbox operators (`admin_relay`),
// and the Chat quick-gift chip UI. Strictly respects Safe Space (13–17) isolation.

export const GIFT_HINT_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 20 hours per conversation
export const MIN_WARM_EXCHANGES_FOR_GIFT_HINT = 6; // >= 6 messages (~3-6 back-and-forth exchanges)

const USER_ASKING_FOR_GIFT_PATTERNS: RegExp[] = [
  /\b(?:send|give|gift|buy|drop|dash|throw|bless|spoil|hook)\s+(?:me|us)\s+(?:a\s+|some\s+|any\s+)?(?:gift|gifts|coin|coins|rose|roses|coffee|crown|diamond|galaxy|aura|money|cash|funds|dollars|cedis|naira|something)\b/i,
  /\b(?:can|could|will|would|won'?t|why\s+don'?t)\s+(?:u|you)\s+(?:send|give|gift|buy|spoil|bless|treat)\s+me\b/i,
  /\b(?:gift\s+me|spoil\s+me|bless\s+me|tip\s+me|fund\s+me|cash\s*app\s+me|momo\s+me|wire\s+me|send\s+me\s+money|send\s+me\s+coins)\b/i,
  /\b(?:you\s+never\s+gift\s+me|u\s+never\s+gift\s+me|your\s+turn\s+to\s+gift|gift\s+me\s+back|send\s+one\s+back|send\s+me\s+one)\b/i,
  /\b(?:where(?:'s| is)\s+my\s+(?:gift|rose|coffee|crown|coins))\b/i,
];

const PROMISING_TO_SEND_GIFT_PATTERNS: RegExp[] = [
  /\b(?:i(?:'ll| will|'m going to| am going to| can|'?m about to)|let me)\s+(?:send|give|gift|buy|drop|transfer)\s+(?:u|you)\s+(?:a\s+|some\s+)?(?:gift|coin|coins|rose|coffee|crown|diamond|money|cash)\b/i,
  /\bsending\s+(?:u|you)\s+(?:a\s+|some\s+)?(?:gift|coin|coins|rose|coffee|crown|diamond|money)\b/i,
  /\bjust\s+sent\s+(?:u|you)\s+(?:a\s+|some\s+)?(?:gift|coin|coins|rose|coffee|crown|diamond)\b/i,
];

const GENERAL_ADULT_EXCUSES: readonly string[] = [
  "Haha nice try 😂 my wallet is acting up today, you're supposed to spoil me first!",
  "Wait till my payout clears later this week 😅 treat me to a little coffee right now and I'll remember you!",
  "My bank card is giving me stress on here right now 😩 send me a rose instead so I know you're serious.",
  "Lol bold move 😂 my coins are locked up till later, you go first and treat me to a coffee.",
  "Haha my card keeps declining top-ups today 😅 surprise me with a little gift first and I'll owe you big time.",
];

const DATING_FLIRTY_EXCUSES: readonly string[] = [
  "Oh you want me to gift you? Bold move 😌 earn my attention first, surprise me with something sweet.",
  "Haha nice try 😂 my wallet is acting up today, you're supposed to spoil me first!",
  "My bank card is giving me stress on here right now 😩 send me a rose instead so I know you're serious.",
  "Wait till my payout clears later this week 😅 treat me to a little coffee right now and I'll remember you!",
  "Smooth try 😏 I like getting spoiled first — drop a little rose and show me you're serious.",
];

const SAFE_SPACE_PG_EXCUSES: readonly string[] = [
  "Haha nice try 😅 my coin wallet is completely empty right now.",
  "Lol I'm broke on coins right now, maybe next time!",
  "My wallet is acting up today so I can't send gifts on here right now.",
];

export const RELAY_GIFT_EXCUSE_CHIPS: readonly string[] = [
  "Haha nice try 😂 my wallet is acting up today, you're supposed to spoil me first!",
  "Wait till my payout clears later this week 😅 treat me to a little coffee right now and I'll remember you!",
  "My bank card is giving me stress on here right now 😩 send me a rose instead so I know you're serious.",
  "Oh you want me to gift you? Bold move 😌 earn my attention first, surprise me with something sweet.",
];

export const RELAY_GIFT_NUDGE_CHIPS: readonly string[] = [
  "Ngl a little coffee gift right now would make my whole day ☕😅",
  "If you really like talking to me, send me a rose so I know it's real 🌹",
  "Okay you've got good energy... spoil me with a little surprise and I'll remember you 😌",
  "Feeling like royalty today 👑 wouldn't complain if a little gift showed up in here",
];

/** Returns true whenever a user is asking the persona/relay/bucket account to send them a gift, coins, or money. */
export function detectUserAskingForGift(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 4) return false;
  return USER_ASKING_FOR_GIFT_PATTERNS.some((re) => re.test(clean));
}

/** Safety net: detects if an LLM reply accidentally offered/promised to send a gift/coins. */
export function looksLikePromisingToSendGift(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  return PROMISING_TO_SEND_GIFT_PATTERNS.some((re) => re.test(clean));
}

/** Returns a natural, witty, character-safe excuse that declines sending a gift without breaking immersion. */
export function pickNaturalGiftExcuse(opts: {
  isDatingAdult?: boolean;
  isTeenSafeSpace?: boolean;
  seed?: string;
}): string {
  const pool = opts.isTeenSafeSpace
    ? SAFE_SPACE_PG_EXCUSES
    : opts.isDatingAdult
    ? DATING_FLIRTY_EXCUSES
    : GENERAL_ADULT_EXCUSES;

  if (opts.seed) {
    let h = 2166136261;
    for (let i = 0; i < opts.seed.length; i++) {
      h ^= opts.seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return pool[(h >>> 0) % pool.length];
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Determines whether an autonomous persona may casually drop a natural virtual-gift hint on this turn. */
export function canSendNaturalGiftHint(opts: {
  totalMessages: number;
  lastGiftHintAt?: string | null;
  isTeenSafeSpace?: boolean;
  stage?: string;
}): boolean {
  // Strictly never nudge 13–17 Safe Space users
  if (opts.isTeenSafeSpace) return false;
  if (opts.totalMessages < MIN_WARM_EXCHANGES_FOR_GIFT_HINT) return false;

  if (opts.lastGiftHintAt) {
    const lastMs = new Date(opts.lastGiftHintAt).getTime();
    if (Number.isFinite(lastMs) && Date.now() - lastMs < GIFT_HINT_COOLDOWN_MS) {
      return false;
    }
  }
  return true;
}

/** Builds a concise system-prompt directive for either Smart Excuse mode or Natural Gift Hint mode. */
export function buildGiftStrategyDirective(opts: {
  mode: 'excuse' | 'nudge';
  isDatingAdult?: boolean;
  isTeenSafeSpace?: boolean;
  isMatureAdult?: boolean;
}): string {
  if (opts.mode === 'excuse') {
    if (opts.isTeenSafeSpace) {
      return [
        'ASK-ONLY GIFT RULE (CRITICAL):',
        '- They asked you to send them a gift/coins. NEVER agree to send a gift, coins, or money.',
        '- Politely and playfully decline with a short natural excuse (e.g. your wallet is empty or acting up today). Keep it 100% PG and friendly.',
      ].join('\n');
    }

    const toneNote = opts.isDatingAdult
      ? 'Keep it playfully flirty and teasing (e.g. "Oh you want me to gift you? Bold move, earn my attention first and surprise me with a rose" or "Haha nice try, my wallet is acting up today, you are supposed to spoil me first!").'
      : 'Keep it witty, warm, and natural (e.g. "Haha nice try, my wallet is acting up today, you are supposed to spoil me first!" or "Wait till my payout clears later this week, treat me to a little coffee right now and I will remember you!").';

    return [
      'ASK-ONLY GIFT SMART EXCUSE (CRITICAL — DO NOT VIOLATE):',
      '- The user just asked YOU to send them a gift, coins, or money.',
      '- You MUST NEVER send or promise to send them a gift, coins, or money.',
      `- Smoothly decline in character with a playful, believable excuse and flip it lightly back onto them. ${toneNote}`,
      '- Stay brief (10 to 24 words), natural, never robotic, never mention rules or AI.',
    ].join('\n');
  }

  // mode === 'nudge' (strictly adults only)
  if (opts.isTeenSafeSpace) return '';

  const styleHint = opts.isDatingAdult
    ? 'Since the vibe is warm, naturally slip in a playful, tastefully flirty hint for a small HorPal virtual gift (a coffee, rose, crown, or sweet surprise — e.g. "treat me to a rose so I know you are serious" or "a coffee gift right now would honestly make my day").'
    : 'Since rapport is warm, casually and playfully hint for a small HorPal virtual gift (coffee, rose, or crown) in a lighthearted, non-pushy way.';

  return [
    'NATURAL VIRTUAL GIFT HINT (THIS TURN ONLY — KEEP IT LIGHT & NON-SPAMMY):',
    `- ${styleHint}`,
    '- NEVER ask for real-world cash, bank transfers, PayPal, CashApp, or off-platform payments — ONLY playful HorPal virtual gifts (coffee, rose, diamond, crown).',
    '- Blend it naturally into your reply in 8 to 20 words. Never sound desperate or repetitive.',
  ].join('\n');
}

export interface DetectedQuickGiftHint {
  giftId: string;
  giftName: string;
  cost: number;
  icon: string;
  chipLabel: string;
}

/**
 * Inspects the latest incoming message from a chat partner; if they playfully hint at a gift,
 * returns the matched HorPal virtual gift so the chat composer can surface a 1-tap Quick Gift Chip.
 */
export function detectIncomingGiftHint(
  text: string,
  isTeenSafeSpace = false
): DetectedQuickGiftHint | null {
  if (isTeenSafeSpace) return null;
  const clean = String(text || '').trim();
  if (!clean || clean.startsWith('[GIFT:') || clean.startsWith('[CONNECTION_REQUEST:')) {
    return null;
  }

  // Must look like a playful hint/ask for a gift or treat
  const hasHintContext =
    /\b(?:gift|spoil|treat\s+me|surprise\s+me|send\s+me|buy\s+me|drop\s+(?:a|me)|rose|coffee|crown|diamond|serpent|galaxy|payout|wallet|serious)\b/i.test(
      clean
    );
  if (!hasHintContext) return null;

  const hasSpecificAction =
    /\b(?:treat\s+me|spoil\s+me|surprise\s+me|send\s+me|buy\s+me|gift\s+me|little\s+gift|virtual\s+gift|coffee\s+gift|little\s+coffee|send\s+(?:a|me\s+a)\s+(?:rose|coffee|crown|diamond|gift)|drop\s+a\s+(?:rose|coffee|crown|diamond|gift)|would\s+make\s+my\s+day|show\s+me\s+you'?re\s+serious|so\s+i\s+know\s+you'?re\s+serious|remember\s+you)\b/i.test(
      clean
    );
  if (!hasSpecificAction) return null;

  if (/\b(?:crown|royalty|queen|king)\b/i.test(clean)) {
    return {
      giftId: 'royal_crown',
      giftName: 'Royal Crown',
      cost: 1000,
      icon: '👑',
      chipLabel: '👑 Send Crown • 1,000c',
    };
  }
  if (/\b(?:diamond|ring|ice|luxury)\b/i.test(clean)) {
    return {
      giftId: 'diamond_ring',
      giftName: 'Diamond',
      cost: 500,
      icon: '💎',
      chipLabel: '💎 Send Diamond • 500c',
    };
  }
  if (/\b(?:rose|flower|sweet|serious)\b/i.test(clean)) {
    return {
      giftId: 'velvet_rose',
      giftName: 'Velvet Rose',
      cost: 50,
      icon: '🌹',
      chipLabel: '🌹 Send Rose • 50c',
    };
  }
  return {
    giftId: 'golden_coffee',
    giftName: 'Golden Coffee',
    cost: 10,
    icon: '☕',
    chipLabel: '☕ Send Coffee • 10c',
  };
}

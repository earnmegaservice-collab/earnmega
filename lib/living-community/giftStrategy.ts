// Module 9: Ask-Only Gift System, Natural Gift Nudge & Smart Excuse Engine
// Shared across AI personas (`groq_ai`, `cf_bucket`), Relay Inbox operators (`admin_relay`),
// and the Chat quick-gift chip UI. Strictly respects Safe Space (13–17) isolation.

export const GIFT_HINT_COOLDOWN_MS = 48 * 60 * 60 * 1000; // 48 hours globally across ALL personas per user
export const MIN_WARM_EXCHANGES_FOR_GIFT_HINT = 18; // 18-30 real messages exchanged before eligible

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
  "My payment card is giving me issues today so I cannot send gifts right now.",
  "Coins are tight on my end today, maybe once my top-up stops acting up.",
  "Card keeps blocking top-ups on here tonight, not sure why.",
];

const DATING_FLIRTY_EXCUSES: readonly string[] = [
  "Nice try, my card is acting up tonight anyway.",
  "My top-up keeps failing today, so I owe you one later.",
  "Bold energy, though my wallet is locked up right now.",
];

const SAFE_SPACE_PG_EXCUSES: readonly string[] = [
  "My coin balance is empty right now, maybe another time.",
  "I do not have any coins to send gifts right now.",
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

const HORPAL_GIFT_ASK_SCENARIOS: readonly string[] = [
  'Scenario A: You were trying to join or watch a live stream on HorPal just now, came up a few coins short, and your card top-up keeps failing. Politely and casually ask in your own short voice if they could help with a tiny coin gift so you can watch.',
  'Scenario B: You wanted to unlock a friend status or try a fun feature inside HorPal, and your payment keeps declining/acting up. Playfully ask in your own short voice for a small gift boost.',
  'Scenario C: You had a slightly rough day and are enjoying chatting with them. Lightheartedly and warmly hint that a cute little rose or coffee gift would cheer you up right now.',
  'Scenario D: Mention casually that you are close to a small coin goal or thinking about going live later, and lightly ask if they can spare a tiny gift.',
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

/** Determines whether an autonomous persona may rarely drop a believable HorPal-native gift ask on this turn. */
export function canSendNaturalGiftHint(opts: {
  totalMessages: number;
  lastGiftHintAt?: string | null;
  globalLastGiftAskAt?: string | null;
  isTeenSafeSpace?: boolean;
  minThreshold?: number;
  stage?: string;
}): boolean {
  // Strictly never nudge 13–17 Safe Space users
  if (opts.isTeenSafeSpace) return false;
  const threshold = opts.minThreshold ?? MIN_WARM_EXCHANGES_FOR_GIFT_HINT;
  if (opts.totalMessages < threshold) return false;

  const checkCooldown = (ts?: string | null) => {
    if (!ts) return true;
    const ms = new Date(ts).getTime();
    if (!Number.isFinite(ms)) return true;
    return Date.now() - ms >= GIFT_HINT_COOLDOWN_MS;
  };

  if (!checkCooldown(opts.lastGiftHintAt)) return false;
  if (!checkCooldown(opts.globalLastGiftAskAt)) return false;
  return true;
}

/** Builds a concise pure-behavioral system-prompt directive with ZERO copy-paste example scripts. */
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
        '- They asked you to send them a gift or coins. NEVER agree or promise to send any gift, coins, or money.',
        '- Politely shrug it off in your own fresh short voice (under 12 words). Keep it 100% PG and friendly.',
      ].join('\n');
    }

    return [
      'ASK-ONLY GIFT RULE (CRITICAL):',
      '- The user asked YOU to send them a gift, coins, or money.',
      '- NEVER agree or promise to send them a gift, coins, or cash.',
      '- Deflect playfully in completely fresh words matching your age/voice (no canned phrases). Keep it brief (5 to 15 words), light, and non-robotic.',
    ].join('\n');
  }

  // mode === 'nudge' (strictly 18+ adults only)
  if (opts.isTeenSafeSpace) return '';

  const scenario =
    HORPAL_GIFT_ASK_SCENARIOS[Math.floor(Math.random() * HORPAL_GIFT_ASK_SCENARIOS.length)];

  return [
    'RARE NATURAL HORPAL GIFT ASK (THIS TURN ONLY — WRITE 100% FRESH IN YOUR OWN VOICE):',
    `- ${scenario}`,
    '- NEVER ask for real-world cash, bank transfers, PayPal, CashApp, or off-platform payments — ONLY a small HorPal virtual coin gift (rose, coffee, etc.).',
    '- Keep it short (6 to 18 words), genuine, warm, and non-desperate. Do NOT sound scripted.',
    '- If they ever decline or ignore a gift ask in future turns, immediately shrug it off warmly and continue chatting normally — NEVER beg or repeat.',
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

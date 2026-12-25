// Deterministic roster generator for:
//   - 450 autonomous AI personas (200 Black w/ 95 Ghana, 150 White, 100 Asian; 225F / 225M)
//   - 100 admin-controlled colour-avatar relay accounts (50F / 50M)
//
// Relative imports only so CLI scripts (`tsx`) and Next.js routes can both import directly.

import { LOCALES, type Locale, type Place } from './localeData';
import {
  PERSONA_MAX_BIRTH_YEAR,
  PERSONA_MIN_BIRTH_YEAR,
  type PersonaGender,
  type PersonaPrompt,
  type PersonaSpec,
  type RelayAvatarSpec,
  type VoiceProfile,
} from './types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function pickN<T>(rng: () => number, arr: readonly T[], count: number): T[] {
  const pool = [...arr];
  const out: T[] = [];
  const n = Math.min(count, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(rng() * pool.length);
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

function weightedPlace(rng: () => number, places: Place[]): { place: Place; index: number } {
  const total = places.reduce((s, p) => s + p.w, 0);
  let r = rng() * total;
  for (let i = 0; i < places.length; i++) {
    r -= places[i].w;
    if (r <= 0) return { place: places[i], index: i };
  }
  return { place: places[0], index: 0 };
}

function slugAscii(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const ZODIAC_BOUNDARIES: Array<[number, number, string]> = [
  [1, 19, 'Capricorn'],
  [2, 18, 'Aquarius'],
  [3, 20, 'Pisces'],
  [4, 19, 'Aries'],
  [5, 20, 'Taurus'],
  [6, 20, 'Gemini'],
  [7, 22, 'Cancer'],
  [8, 22, 'Leo'],
  [9, 22, 'Virgo'],
  [10, 22, 'Libra'],
  [11, 21, 'Scorpio'],
  [12, 21, 'Sagittarius'],
  [12, 31, 'Capricorn'],
];

function zodiacForDate(month: number, day: number): string {
  for (const [m, d, sign] of ZODIAC_BOUNDARIES) {
    if (month < m || (month === m && day <= d)) return sign;
  }
  return 'Capricorn';
}

function ageFromDob(dob: string): number {
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  const cm = now.getUTCMonth() + 1;
  const cd = now.getUTCDate();
  if (cm < m || (cm === m && cd < d)) age -= 1;
  return age;
}

const INTENTS = [
  'Making Friends',
  'Networking & Business',
  'Content Creation',
  'Building Communities',
  'Exploring the Hub',
  'Earning Rewards',
];

const VIBES = ['Introvert', 'Extrovert', 'Ambivert', 'Observer'];

const EDUCATIONS = [
  'College Student',
  'Undergraduate Degree',
  'Postgraduate Degree',
  'Self-Taught',
  'Entrepreneur',
];

const JOB_CATEGORIES = [
  'Tech & IT',
  'Finance & Crypto',
  'Healthcare',
  'Arts & Entertainment',
  'Business & Sales',
  'Student',
  'Freelancer',
];

const OCCUPATIONS: Record<string, string[]> = {
  'Tech & IT': [
    'frontend developer',
    'product designer',
    'data analyst',
    'QA engineer',
    'cybersecurity analyst',
    'systems administrator',
    'mobile app developer',
    'UX researcher',
    'IT support lead',
    'cloud engineer',
  ],
  'Finance & Crypto': [
    'accountant',
    'financial analyst',
    'banking associate',
    'fintech operations specialist',
    'tax consultant',
    'risk analyst',
    'payments product manager',
    'auditor',
  ],
  Healthcare: [
    'registered nurse',
    'pharmacist',
    'physiotherapist',
    'medical lab scientist',
    'dental hygienist',
    'clinical coordinator',
    'nutritionist',
    'optometrist',
  ],
  'Arts & Entertainment': [
    'photographer',
    'video editor',
    'graphic designer',
    'makeup artist',
    'fashion stylist',
    'music producer',
    'event host',
    'content creator',
    'interior designer',
    'illustrator',
  ],
  'Business & Sales': [
    'marketing strategist',
    'brand manager',
    'real-estate agent',
    'logistics coordinator',
    'HR specialist',
    'operations manager',
    'retail boutique owner',
    'business development lead',
    'project manager',
    'social media manager',
  ],
  Student: [
    'architecture student',
    'media & comms student',
    'computer science student',
    'economics student',
    'nursing student',
    'law student',
    'marketing student',
    'biomedical science student',
  ],
  Freelancer: [
    'freelance copywriter',
    'independent UI designer',
    'digital marketer',
    'web developer',
    'social media consultant',
    'podcast editor',
    'wedding photographer',
    'brand consultant',
  ],
};

const TOP_HOBBIES = [
  'Gaming',
  'Tech & Coding',
  'Fashion & Style',
  'Travel',
  'Music & Podcasting',
  'Sports & Fitness',
  'Art & Design',
];

const COMM_STYLES = ['Texting', 'Voice Notes', 'Video Calls', 'In-Person Meetups'];

const EXPLORE_CATEGORIES = [
  'Creatives',
  'Travel',
  'Nightlife',
  'Fitness',
  'Foodies',
  'Cinema',
  'Gaming',
  'Fashion',
  'Luxury',
  'Entrepreneurship',
  'Astrology',
  'Arts',
];

const INTERVIEW_INTERESTS = [
  'Foodie',
  'Nightlife',
  'Creative',
  'Techie',
  'Traveler',
  'Gamer',
  'Artist',
  'Musician',
  'Bookworm',
  'Gym Rat',
  'Yoga',
  'Texter',
  'Caller',
  'FaceTime',
  'Introvert',
  'Extrovert',
  'Ambivert',
  'Dog',
  'Cat',
  'Investor',
];

const PROMPT_QUESTIONS = [
  'My most chaotic daily habit is...',
  "I'll know I've made it when...",
  "The most spontaneous thing I've done is...",
  'A boundary I will never cross is...',
  'I geek out on...',
  'My love language is...',
];

const PROMPT_ANSWERS: Record<string, string[]> = {
  'My most chaotic daily habit is...': [
    'Opening 18 browser tabs and pretending I will read them all before Friday.',
    'Setting four alarms five minutes apart and still negotiating with the last one.',
    'Ordering iced coffee even when it is raining outside and I am already cold.',
    'Starting a playlist to clean my room and ending up rearranging my closet.',
    'Replying to texts in my head for 3 hours before actually hitting send.',
    'Drinking water only after realizing I have been running purely on vibes all morning.',
    'Saying I am five minutes away when I am still choosing my shoes.',
    'Voice-noting a 2-minute story when a single sentence would have done.',
    'Checking the fridge twice like new snacks magically spawned.',
    'Late-night cooking experiments at 11pm with whatever is left on the shelf.',
    'Watching one episode before sleep and somehow finishing half the season.',
    'Keeping notes in four different apps and forgetting which one has my list.',
    'Forgetting why I walked into a room at least twice a day.',
    'Taking 10 photos of good food before letting anyone touch it.',
  ],
  "I'll know I've made it when...": [
    'I can book a weekend flight without checking the price twice.',
    'My mom stops worrying about my bills and tells me to finally rest.',
    'I own a sunlit apartment with way too many plants and a proper espresso machine.',
    'My side project quietly pays my rent while I sleep.',
    'I take a whole week offline and nothing falls apart.',
    'I can spoil my family on random Tuesdays instead of waiting for holidays.',
    'I never have to wake up to an alarm unless I actually want to.',
    'My workspace has natural light, good speakers, and zero rush-hour commute.',
    'Friends fly in for my birthday dinner and I cover the whole table.',
    'I finally build something creative that strangers genuinely love.',
    'Peace of mind becomes my default mood instead of a weekend luxury.',
    'I can walk into a grocery store and never look at a price tag.',
  ],
  "The most spontaneous thing I've done is...": [
    'Booked a bus out of town on a Friday evening with one backpack and zero hotel plan.',
    'Said yes to a rooftop concert with strangers and met two of my closest friends.',
    'Cut my hair completely differently at midnight after watching one tutorial.',
    'Drove two hours just to try a street food spot someone recommended online.',
    'Joined a sunrise hike on 3 hours of sleep just to see if I could survive it.',
    'Bought concert tickets at 4pm for a show that started at 7pm.',
    'Hopped on a weekend coastal trip solely because the group chat dared me.',
    'Signed up for a pottery class alone and ended up loving it.',
    'Changed my entire travel itinerary mid-trip to chase better beaches.',
    'Started a mini business idea over brunch and shipped the first order that night.',
    'Went to a late-night karaoke spot on a work night and sang my heart out.',
    'Flew to visit a cousin for a weekend and stretched it into ten days.',
  ],
  'A boundary I will never cross is...': [
    'Disrespect disguised as jokes — kindness is non-negotiable for me.',
    'Lying about small things when honesty would have taken two seconds.',
    'Ignoring my peace just to keep awkward energy alive.',
    'People who treat waiters or drivers poorly. Instant dealbreaker.',
    'Chasing someone who clearly only likes attention, not genuine connection.',
    'Letting work spill over into every single Sunday evening.',
    'Gossiping about friends to sound interesting.',
    'Pretending to be someone else just to fit a room.',
    'Consistent flakiness without a simple heads-up text.',
    'Pressure to rush things before trust is actually built.',
    'Dismissing someone’s feelings just because you see it differently.',
    'Borrowing energy without reciprocating effort.',
  ],
  'I geek out on...': [
    'Film cinematography, hidden Easter eggs, and underrated soundtracks.',
    'Street food spots nobody posts about on social media.',
    'Smart architecture, cozy cafes, and clean minimalist interior design.',
    'Music production breakdowns and finding tiny indie artists early.',
    'History rabbit holes, documentaries, and weird geography trivia.',
    'Good typography, crisp UI apps, and how products make life smoother.',
    'Football tactics, match-day stats, and classic derby highlights.',
    'Specialty coffee beans, brewing ratios, and tasting notes.',
    'Vintage fashion pieces, thrift flips, and sneaker design history.',
    'Travel itineraries, flight hacks, and local neighborhood food maps.',
    'Sci-fi novels, psychology podcasts, and late-night deep talks.',
    'Home cooking techniques, spice blends, and upgrading simple recipes.',
  ],
  'My love language is...': [
    'Quality time — put the phones away and just laugh over good food.',
    'Sending random songs or memes that immediately remind me of you.',
    'Small acts of care like checking if you got home safely.',
    'Words of affirmation mixed with playful teasing so it stays balanced.',
    'Remembering tiny details I mentioned weeks ago without me repeating them.',
    'Unfiltered honesty and showing up when you said you would.',
    'Sharing playlists, snacks, and peaceful quiet moments.',
    'Thoughtful voice notes when texting feels too flat.',
    'Making boring errands actually fun together.',
    'Effort and consistency — big gestures are nice, steady energy wins.',
  ],
};

const BIO_OPENERS = [
  'Life hits different around {hood} when the playlist is right.',
  'Usually somewhere between {hood} deadlines and hunting down the best local food spot.',
  'Splitting my weeks in {city} between {occ} work and figuring out my next weekend escape.',
  'Just a {city}-based {occ} who takes good conversation and good food very seriously.',
  'Big on real energy, slow mornings, and finding hidden corners around {hood}.',
  'Based in {city} ({hood}) — half ambitious planner, half spontaneous detour.',
  'Working as a {occ} by day and collecting playlists, stories, and café receipts by night.',
  'Grounded in {city}, curious about everywhere else.',
  'Trying to balance hustle culture with actually enjoying {hood} sunsets.',
  'Equal parts calm homebody and “let’s step out for an hour” energy.',
  'Mostly spotted near {hood} with headphones on and iced coffee in hand.',
  'Creative-minded {occ} living in {city} and always down for honest banter.',
  'Raised on good humor, loud family dinners, and late-night drives around {city}.',
  'If we end up laughing at completely random things, we are already off to a great start.',
  'Living softly in {city} while quietly chasing big goals.',
];

const BIO_MIDDLES = [
  'When I am off the clock I am usually into {hobby1} and {hobby2}.',
  'Obsessed with {hobby1}, late-night {hobby2}, and honest people who skip small talk.',
  'My friends know me for strong opinions about {hobby1} and always recommending {hobby2}.',
  'Ask me about {hobby1} and I will probably talk your ear off for twenty minutes.',
  'Weakness for {hobby1}, good lighting, and conversations that jump from jokes to life goals.',
  'Currently upgrading my {hobby1} routine while trying not to neglect {hobby2}.',
  'Happy place: fresh air, {hobby1}, and catching up with people who actually listen.',
  'Still perfecting my balance between {hobby1}, gym days, and unapologetic rest.',
  'Fluent in dry sarcasm, {hobby1} talk, and sending reels at odd hours.',
  'Most weekends revolve around {hobby1}, trying a new spot for {hobby2}, or recharging solo.',
];

const BIO_CLOSERS = [
  'Say hi with your current favorite song or food spot.',
  'Here for genuine friends, smart minds, and easy conversations.',
  'Tell me something random you learned this week.',
  'No dry replies — give me real energy and I will match it twice over.',
  'Always happy to swap travel tips, music recs, or terrible jokes.',
  'Bonus points if you appreciate good banter and voice notes.',
  'Drop a line if you enjoy talking to someone who actually listens.',
  'Open to meeting cool people globally and learning new perspectives.',
  'Let’s skip the “wyd” loop and talk about something fun.',
  'Here to build real connections and enjoy good company.',
];

const HOBBY_PHRASES = [
  'discovering street food',
  'weekend road trips',
  'afrobeats & indie playlists',
  'evening walks',
  'classic cinema',
  'trying new cafes',
  'casual photography',
  'cooking from scratch',
  'late-night gaming',
  'vintage thrifting',
  'podcasts & documentaries',
  'morning workouts',
  'design rabbit holes',
  'good books',
  'rooftop hangouts',
  'live music sessions',
  'baking experiments',
  'football matches',
  'sketching & art',
  'beach sunsets',
  'board games',
  'specialty coffee',
  'travel vlogs',
  'home decor',
];

const CADENCES = [
  'short breezy replies, warm and natural',
  'quick conversational texts, asks follow-up questions',
  'relaxed chill cadence, occasionally splits thoughts into two short texts',
  'expressive and upbeat, reacts genuinely before replying',
  'thoughtful and playful, dry wit without being cold',
  'easygoing mobile-text rhythm, mixes short lines with warm curiosity',
];

const HUMORS = [
  'light playful teasing',
  'dry observational humor',
  'warm self-deprecating jokes',
  'meme-aware banter',
  'cheerful goofy energy',
  'subtle sarcasm with warmth',
];

const PUNCTUATIONS = [
  'casual minimal punctuation',
  'normal casual texting with occasional exclamation marks',
  'drops trailing periods on short messages',
  'uses ellipses softly when thinking',
];

const TRAIT_POOL = [
  'curious',
  'warm',
  'witty',
  'grounded',
  'ambitious',
  'empathetic',
  'playful',
  'observant',
  'loyal',
  'creative',
  'spontaneous',
  'thoughtful',
  'easygoing',
  'direct',
  'optimistic',
  'chill',
];

const EMOJI_SETS = [
  ['😂', '😭', '🔥', '✨'],
  ['😊', '🙌', '😌', '💛'],
  ['😅', '👀', '🤭', '💫'],
  ['🥲', '❤️', '☕', '🎶'],
  ['😎', '🤝', '🫶', '✨'],
  ['😂', '🙈', '🌸', '🎧'],
];

const PHOTO_HAIR_F = [
  'braids pulled loosely back',
  'natural curls framing her face',
  'short sleek bob haircut',
  'shoulder-length wavy hair',
  'soft ponytail with loose strands',
  'relaxed natural hair with subtle highlights',
  'long dark hair tucked behind one ear',
];

const PHOTO_HAIR_M = [
  'fresh low fade haircut',
  'neat short natural hair',
  'lightly styled messy medium hair',
  'clean-cut hair with light stubble',
  'short braids neatly kept',
  'casual textured crop haircut',
];

const PHOTO_OUTFITS_F = [
  'casual cotton t-shirt and small gold hoops',
  'oversized knit cardigan over a plain tank',
  'simple linen button-up shirt',
  'relaxed denim jacket over a white tee',
  'soft hoodie at home',
  'minimalist casual blouse',
];

const PHOTO_OUTFITS_M = [
  'plain crew-neck t-shirt',
  'open casual overshirt over a white tee',
  'simple relaxed hoodie',
  'casual polo shirt',
  'light denim jacket over a basic shirt',
  'clean linen short-sleeve shirt',
];

const PHOTO_BACKGROUNDS = [
  'sunny outdoor neighborhood cafe table',
  'casual apartment living room with warm window light',
  'tree-lined city street during late afternoon golden hour',
  'quiet public park bench in daylight',
  'bright balcony with greenery in the background',
  'cozy coffee shop interior with natural window light',
  'relaxed rooftop patio with blurred skyline',
];

const PHOTO_EXPRESSIONS = [
  'warm relaxed half-smile looking at camera',
  'genuine easy laugh slightly mid-motion',
  'calm confident natural smile',
  'friendly candid look with soft eyes',
  'subtle playful smirk in natural daylight',
];

// Explicit allocation summing to: 200 Black (95 GH), 150 White, 100 Asian = 450 total.
const ALLOCATIONS: Array<{ localeId: string; count: number }> = [
  // Black: 200
  { localeId: 'GH', count: 95 },
  { localeId: 'NG', count: 24 },
  { localeId: 'KE', count: 12 },
  { localeId: 'ZA', count: 12 },
  { localeId: 'GB_B', count: 12 },
  { localeId: 'US_B', count: 14 },
  { localeId: 'JM', count: 6 },
  { localeId: 'CI', count: 5 },
  { localeId: 'SN', count: 5 },
  { localeId: 'RW', count: 4 },
  { localeId: 'CM', count: 6 },
  { localeId: 'TZ', count: 5 },
  // White: 150
  { localeId: 'GB_W', count: 24 },
  { localeId: 'US_W', count: 26 },
  { localeId: 'CA_W', count: 14 },
  { localeId: 'DE', count: 14 },
  { localeId: 'FR', count: 12 },
  { localeId: 'ES', count: 12 },
  { localeId: 'IT', count: 12 },
  { localeId: 'NL', count: 10 },
  { localeId: 'AU', count: 10 },
  { localeId: 'IE', count: 6 },
  { localeId: 'SE', count: 5 },
  { localeId: 'PL', count: 3 },
  { localeId: 'PT', count: 2 },
  // Asian: 100
  { localeId: 'PH', count: 16 },
  { localeId: 'JP', count: 12 },
  { localeId: 'KR', count: 12 },
  { localeId: 'IN', count: 16 },
  { localeId: 'SG', count: 7 },
  { localeId: 'TH', count: 6 },
  { localeId: 'VN', count: 6 },
  { localeId: 'ID', count: 8 },
  { localeId: 'MY', count: 5 },
  { localeId: 'TW', count: 4 },
  { localeId: 'US_A', count: 3 },
  { localeId: 'GB_A', count: 3 },
  { localeId: 'CA_A', count: 2 },
];

function resolveTimezone(locale: Locale, placeIndex: number): string {
  if (typeof locale.tz === 'string') return locale.tz;
  return locale.tz[placeIndex % locale.tz.length] || locale.tz[0];
}

function buildPhotoPrompt(
  rng: () => number,
  locale: Locale,
  gender: PersonaGender,
  age: number,
  city: string
): string {
  const genderWord = gender === 'female' ? 'woman' : 'man';
  const hair = pick(rng, gender === 'female' ? PHOTO_HAIR_F : PHOTO_HAIR_M);
  const outfit = pick(rng, gender === 'female' ? PHOTO_OUTFITS_F : PHOTO_OUTFITS_M);
  const bg = pick(rng, PHOTO_BACKGROUNDS);
  const expr = pick(rng, PHOTO_EXPRESSIONS);
  const lookDetail =
    locale.eth === 'white'
      ? hair.replace(/braids[^,]*/i, 'natural shoulder-length hair')
      : hair;

  return `natural iPhone front-camera portrait of a ${age}-year-old ${locale.demonym} ${genderWord} (${locale.look}), ${lookDetail}, wearing a ${outfit}, ${expr}, authentic skin texture, candid everyday daylight, casual real-world background in ${city} (${bg}), slight natural imperfections, NOT studio gloss, NOT 3D render`;
}

function buildUniqueBio(
  rng: () => number,
  usedBios: Set<string>,
  city: string,
  neighborhood: string,
  occupation: string
): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    const opener = pick(rng, BIO_OPENERS)
      .replace('{city}', city)
      .replace('{hood}', neighborhood)
      .replace('{occ}', occupation);
    const [h1, h2] = pickN(rng, HOBBY_PHRASES, 2);
    const middle = pick(rng, BIO_MIDDLES)
      .replace('{hobby1}', h1)
      .replace('{hobby2}', h2);
    const closer = pick(rng, BIO_CLOSERS);
    const bio = `${opener} ${middle} ${closer}`;
    if (!usedBios.has(bio)) {
      usedBios.add(bio);
      return bio;
    }
  }
  const fallback = `Living in ${city} (${neighborhood}) as a ${occupation}, loving ${pick(rng, HOBBY_PHRASES)} and genuine talks. Say hi anytime.`;
  const unique = usedBios.has(fallback) ? `${fallback} (${Math.floor(rng() * 999)})` : fallback;
  usedBios.add(unique);
  return unique;
}

function buildUniqueUsername(
  rng: () => number,
  usedUsernames: Set<string>,
  firstName: string,
  lastName: string,
  city: string,
  birthYear: number
): string {
  const f = slugAscii(firstName.split(' ')[0]);
  const l = slugAscii(lastName.replace(/['’-]/g, ''));
  const c = slugAscii(city.split(' ')[0]);
  const yr = String(birthYear).slice(2);
  const patterns = [
    () => `${f}_${l}`,
    () => `${f}.${l}`,
    () => `${f}_${c}`,
    () => `${f}${yr}`,
    () => `${f}_${l.slice(0, 4)}${yr}`,
    () => `real${f}_${l.slice(0, 3)}`,
    () => `${f}${l.slice(0, 1)}_${c}`,
    () => `${f}.${c}${yr}`,
    () => `${l}_${f}`,
    () => `hey${f}_${yr}`,
  ];
  for (let i = 0; i < 30; i++) {
    const candidate = pick(rng, patterns)().slice(0, 22);
    if (candidate.length >= 4 && !usedUsernames.has(candidate)) {
      usedUsernames.add(candidate);
      return candidate;
    }
  }
  let n = 10;
  while (usedUsernames.has(`${f}_${l.slice(0, 4)}${n}`)) n++;
  const finalName = `${f}_${l.slice(0, 4)}${n}`.slice(0, 24);
  usedUsernames.add(finalName);
  return finalName;
}

function buildUniqueFullName(
  rng: () => number,
  usedNames: Set<string>,
  locale: Locale,
  gender: PersonaGender
): { firstName: string; lastName: string; fullName: string } {
  const firstPool = gender === 'female' ? locale.f : locale.m;
  for (let i = 0; i < 80; i++) {
    const first = pick(rng, firstPool);
    const last = pick(rng, locale.last);
    const full = `${first} ${last}`;
    if (!usedNames.has(full)) {
      usedNames.add(full);
      return { firstName: first, lastName: last, fullName: full };
    }
  }
  // Double-barrel fallback for tiny name pools so we never collide
  for (let i = 0; i < 200; i++) {
    const first = pick(rng, firstPool);
    const l1 = pick(rng, locale.last);
    const l2 = pick(rng, locale.last);
    if (l1 === l2) continue;
    const full = `${first} ${l1}-${l2}`;
    if (!usedNames.has(full)) {
      usedNames.add(full);
      return { firstName: first, lastName: `${l1}-${l2}`, fullName: full };
    }
  }
  throw new Error(`Could not produce unique fullName for locale ${locale.id}`);
}

function buildDob(rng: () => number): { dob: string; year: number; month: number; day: number } {
  const year =
    PERSONA_MIN_BIRTH_YEAR +
    Math.floor(rng() * (PERSONA_MAX_BIRTH_YEAR - PERSONA_MIN_BIRTH_YEAR + 1));
  const month = 1 + Math.floor(rng() * 12);
  const maxDay = month === 2 ? 28 : [4, 6, 9, 11].includes(month) ? 30 : 31;
  const day = 1 + Math.floor(rng() * maxDay);
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return { dob: `${year}-${mm}-${dd}`, year, month, day };
}

function buildPrompts(rng: () => number): PersonaPrompt[] {
  const chosen = pickN(rng, PROMPT_QUESTIONS, 3);
  return chosen.map((q) => ({ q, a: pick(rng, PROMPT_ANSWERS[q]) }));
}

function buildInterests(rng: () => number): string[] {
  const targetCount = 4 + Math.floor(rng() * 3); // 4..6
  const fromCategories = pickN(rng, EXPLORE_CATEGORIES, 2 + Math.floor(rng() * 2));
  const fromInterview = pickN(rng, INTERVIEW_INTERESTS, targetCount - fromCategories.length);
  const merged = Array.from(new Set([...fromCategories, ...fromInterview]));
  return merged.slice(0, 6);
}

function buildVoice(
  rng: () => number,
  locale: Locale,
  occupation: string,
  city: string,
  neighborhood: string,
  activeStart: number,
  activeEnd: number
): VoiceProfile {
  const emojiFreqOptions: VoiceProfile['emoji_frequency'][] = ['low', 'medium', 'medium', 'high'];
  const speedOptions: VoiceProfile['reply_speed_tier'][] = ['fast', 'normal', 'normal', 'slow'];
  const sleepStr = `${String(activeEnd).padStart(2, '0')}:30-${String(activeStart).padStart(2, '0')}:00`;
  const traits = pickN(rng, TRAIT_POOL, 4);
  const expr = pickN(rng, locale.expr, Math.min(4, locale.expr.length));
  return {
    cadence: pick(rng, CADENCES),
    humor: pick(rng, HUMORS),
    lowercase: rng() < 0.35,
    punctuation: pick(rng, PUNCTUATIONS),
    emoji_frequency: pick(rng, emojiFreqOptions),
    slang_level: locale.slang,
    local_expressions: expr,
    reply_speed_tier: pick(rng, speedOptions),
    sleep_hours: sleepStr,
    favorite_emojis: pick(rng, EMOJI_SETS),
    occupation,
    backstory: `Grew up nearby and now lives in ${neighborhood}, ${city}. Works as a ${occupation} and likes genuine conversations with good humor.`,
    traits,
    languages: locale.langs,
  };
}

// 18 flagship slots (Wave A portraits via built-in image generator):
// 6 GH (3F+3M across Accra, Kumasi, Cape Coast, Takoradi, Tamale),
// 2 NG (1F+1M), 1 ZA (F), 1 US_B (M), 4 White (GB_W F, US_W M, DE F, ES M),
// 4 Asian (PH F, JP M, KR F, IN M).
const FLAGSHIP_SLOTS: Array<{ localeId: string; gender: PersonaGender; cityHint?: string }> = [
  { localeId: 'GH', gender: 'female', cityHint: 'Accra' },
  { localeId: 'GH', gender: 'male', cityHint: 'Accra' },
  { localeId: 'GH', gender: 'female', cityHint: 'Kumasi' },
  { localeId: 'GH', gender: 'male', cityHint: 'Takoradi' },
  { localeId: 'GH', gender: 'female', cityHint: 'Cape Coast' },
  { localeId: 'GH', gender: 'male', cityHint: 'Tamale' },
  { localeId: 'NG', gender: 'female' },
  { localeId: 'NG', gender: 'male' },
  { localeId: 'ZA', gender: 'female' },
  { localeId: 'US_B', gender: 'male' },
  { localeId: 'GB_W', gender: 'female' },
  { localeId: 'US_W', gender: 'male' },
  { localeId: 'DE', gender: 'female' },
  { localeId: 'ES', gender: 'male' },
  { localeId: 'PH', gender: 'female' },
  { localeId: 'JP', gender: 'male' },
  { localeId: 'KR', gender: 'female' },
  { localeId: 'IN', gender: 'male' },
];

let cachedAiRoster: PersonaSpec[] | null = null;
let cachedRelayRoster: PersonaSpec[] | null = null;

export function buildPersonaRoster(): PersonaSpec[] {
  if (cachedAiRoster) return cachedAiRoster;

  const rng = mulberry32(20261224);
  const usedNames = new Set<string>();
  const usedUsernames = new Set<string>();
  const usedBios = new Set<string>();
  const usedEmails = new Set<string>();

  const specs: PersonaSpec[] = [];
  let seq = 0;

  for (const alloc of ALLOCATIONS) {
    const locale = LOCALES[alloc.localeId];
    if (!locale) throw new Error(`Missing locale ${alloc.localeId}`);

    for (let i = 0; i < alloc.count; i++) {
      seq += 1;
      const seedKey = `P${String(seq).padStart(3, '0')}`;
      const gender: PersonaGender = seq % 2 === 1 ? 'female' : 'male';
      const { place, index: placeIdx } = weightedPlace(rng, locale.places);
      const neighborhood = pick(rng, place.hoods);
      const timezone = resolveTimezone(locale, placeIdx);

      const { firstName, lastName, fullName } = buildUniqueFullName(rng, usedNames, locale, gender);
      const { dob, year, month, day } = buildDob(rng);
      const age = ageFromDob(dob);
      const username = buildUniqueUsername(rng, usedUsernames, firstName, lastName, place.city, year);
      const email = `persona.${seedKey.toLowerCase()}@personas.horpal.com`;
      usedEmails.add(email);

      const jobCategory = pick(rng, JOB_CATEGORIES);
      const occPool =
        locale.extraJobs && rng() < 0.45 ? locale.extraJobs : OCCUPATIONS[jobCategory];
      const occupation = pick(rng, occPool);
      const bio = buildUniqueBio(rng, usedBios, place.city, neighborhood, occupation);
      const activeStartHour = 6 + Math.floor(rng() * 6); // 6..11
      const activeEndHour = 20 + Math.floor(rng() * 4); // 20..23
      const intent = pick(rng, INTENTS);

      specs.push({
        seedKey,
        kind: 'groq_ai',
        ethnicity: locale.eth,
        localeId: locale.id,
        flagship: false,
        gender,
        firstName,
        fullName,
        username,
        email,
        dob,
        age,
        countryCode: locale.cc,
        countryName: locale.country,
        regionName: place.region,
        regionGroup: locale.rg,
        city: place.city,
        neighborhood,
        timezone,
        activeStartHour,
        activeEndHour,
        bio,
        prompts: buildPrompts(rng),
        interests: buildInterests(rng),
        intent,
        lookingFor: intent,
        vibe: pick(rng, VIBES),
        zodiac: zodiacForDate(month, day),
        education: pick(rng, EDUCATIONS),
        jobTitle: jobCategory,
        hobbies: pick(rng, TOP_HOBBIES),
        communicationStyle: pick(rng, COMM_STYLES),
        isFaceVerified: rng() < 0.7,
        voice: buildVoice(rng, locale, occupation, place.city, neighborhood, activeStartHour, activeEndHour),
        photoPrompt: buildPhotoPrompt(rng, locale, gender, age, place.city),
      });
    }
  }

  // Mark exactly 18 flagship slots
  const claimed = new Set<string>();
  for (const slot of FLAGSHIP_SLOTS) {
    let match = specs.find(
      (p) =>
        !claimed.has(p.seedKey) &&
        p.localeId === slot.localeId &&
        p.gender === slot.gender &&
        (!slot.cityHint || p.city === slot.cityHint)
    );
    if (!match) {
      match = specs.find(
        (p) => !claimed.has(p.seedKey) && p.localeId === slot.localeId && p.gender === slot.gender
      );
    }
    if (match) {
      match.flagship = true;
      claimed.add(match.seedKey);
    }
  }

  // Runtime invariants
  if (specs.length !== 450) throw new Error(`Expected 450 personas, got ${specs.length}`);
  if (usedNames.size !== 450 || usedUsernames.size !== 450 || usedBios.size !== 450 || usedEmails.size !== 450) {
    throw new Error('Duplicate persona identity detected');
  }
  for (const s of specs) {
    const yr = Number(s.dob.slice(0, 4));
    if (yr < PERSONA_MIN_BIRTH_YEAR || yr > PERSONA_MAX_BIRTH_YEAR) {
      throw new Error(`Persona ${s.seedKey} DOB out of 1994-2005 range: ${s.dob}`);
    }
  }

  cachedAiRoster = specs;
  return specs;
}

// 100 distinct luxury monogram colour palettes (34 gradients × 4 styles = 136 unique combos)
const RELAY_PALETTES: Array<[string, string, string]> = [
  ['#D4AF37', '#78350F', '#FFF8DC'], // Royal Gold
  ['#10B981', '#064E3B', '#ECFDF5'], // Emerald
  ['#2563EB', '#1E3A8A', '#EFF6FF'], // Cobalt
  ['#E11D48', '#881337', '#FFF1F2'], // Crimson
  ['#8B5CF6', '#4C1D95', '#F5F3FF'], // Amethyst
  ['#F97316', '#9A3412', '#FFF7ED'], // Coral Sunset
  ['#14B8A6', '#134E4A', '#F0FDFA'], // Deep Teal
  ['#BE185D', '#500724', '#FDF2F8'], // Midnight Rose
  ['#F59E0B', '#B45309', '#FFFBEB'], // Sunset Amber
  ['#0EA5E9', '#0C4A6E', '#F0F9FF'], // Cerulean
  ['#6366F1', '#312E81', '#EEF2FF'], // Indigo Night
  ['#EC4899', '#831843', '#FDF2F8'], // Berry Pink
  ['#22C55E', '#14532D', '#F0FDF4'], // Jade
  ['#A855F7', '#581C87', '#FAF5FF'], // Velvet Plum
  ['#EF4444', '#7F1D1D', '#FEF2F2'], // Ruby
  ['#06B6D4', '#164E63', '#ECFEFF'], // Lagoon
  ['#EAB308', '#713F12', '#FEFCE8'], // Champagne
  ['#3B82F6', '#172554', '#DBEAFE'], // Sapphire
  ['#FB7185', '#9F1239', '#FFF1F2'], // Flamingo
  ['#34D399', '#065F46', '#ECFDF5'], // Mint Leaf
  ['#818CF8', '#3730A3', '#EEF2FF'], // Periwinkle
  ['#F472B6', '#9D174D', '#FDF2F8'], // Orchid
  ['#FBBF24', '#92400E', '#FFFBEB'], // Honey Gold
  ['#2DD4BF', '#115E59', '#F0FDFA'], // Aqua
  ['#C084FC', '#6B21A8', '#FAF5FF'], // Lavender
  ['#FB923C', '#7C2D12', '#FFF7ED'], // Tangerine
  ['#4ADE80', '#166534', '#F0FDF4'], // Forest
  ['#38BDF8', '#075985', '#F0F9FF'], // Sky
  ['#F87171', '#991B1B', '#FEF2F2'], // Terracotta
  ['#A3E635', '#365314', '#F7FEE7'], // Lime Moss
  ['#E879F9', '#701A75', '#FDF4FF'], // Magenta
  ['#60A5FA', '#1E40AF', '#EFF6FF'], // Azure
  ['#FACC15', '#854D0E', '#FEFCE8'], // Sunburst
  ['#94A3B8', '#0F172A', '#F8FAFC'], // Obsidian Slate
];

const RELAY_STYLES: RelayAvatarSpec['style'][] = ['diagonal', 'radial', 'split', 'rings'];

const RELAY_ALLOCATIONS: Array<{ localeId: string; count: number }> = [
  { localeId: 'GH', count: 30 },
  { localeId: 'NG', count: 15 },
  { localeId: 'GB_B', count: 6 },
  { localeId: 'GB_W', count: 6 },
  { localeId: 'US_B', count: 6 },
  { localeId: 'US_W', count: 6 },
  { localeId: 'ZA', count: 8 },
  { localeId: 'KE', count: 7 },
  { localeId: 'CA_W', count: 6 },
  { localeId: 'DE', count: 5 },
  { localeId: 'PH', count: 5 },
];

export function buildRelayRoster(): PersonaSpec[] {
  if (cachedRelayRoster) return cachedRelayRoster;

  const rng = mulberry32(99001122);
  // Seed used sets with AI roster identities so there is ZERO cross-roster collision too
  const aiSpecs = buildPersonaRoster();
  const usedNames = new Set(aiSpecs.map((p) => p.fullName));
  const usedUsernames = new Set(aiSpecs.map((p) => p.username));
  const usedBios = new Set(aiSpecs.map((p) => p.bio));

  const specs: PersonaSpec[] = [];
  let seq = 0;

  for (const alloc of RELAY_ALLOCATIONS) {
    const locale = LOCALES[alloc.localeId];
    if (!locale) throw new Error(`Missing locale ${alloc.localeId}`);
    for (let i = 0; i < alloc.count; i++) {
      seq += 1;
      const seedKey = `R${String(seq).padStart(3, '0')}`;
      const gender: PersonaGender = seq % 2 === 1 ? 'female' : 'male';
      const { place, index: placeIdx } = weightedPlace(rng, locale.places);
      const neighborhood = pick(rng, place.hoods);
      const timezone = resolveTimezone(locale, placeIdx);

      const { firstName, lastName, fullName } = buildUniqueFullName(rng, usedNames, locale, gender);
      const { dob, year, month, day } = buildDob(rng);
      const age = ageFromDob(dob);
      const username = buildUniqueUsername(rng, usedUsernames, firstName, lastName, place.city, year);
      const email = `relay.${seedKey.toLowerCase()}@relay.horpal.com`;

      const jobCategory = pick(rng, JOB_CATEGORIES);
      const occPool =
        locale.extraJobs && rng() < 0.45 ? locale.extraJobs : OCCUPATIONS[jobCategory];
      const occupation = pick(rng, occPool);
      const bio = buildUniqueBio(rng, usedBios, place.city, neighborhood, occupation);
      const intent = pick(rng, INTENTS);

      const palette = RELAY_PALETTES[(seq - 1) % RELAY_PALETTES.length];
      const style = RELAY_STYLES[Math.floor((seq - 1) / RELAY_PALETTES.length) % RELAY_STYLES.length];
      const firstInit = (firstName.trim()[0] || 'H').toUpperCase();
      const lastInit = (lastName.trim()[0] || 'P').toUpperCase();

      specs.push({
        seedKey,
        kind: 'admin_relay',
        ethnicity: 'relay',
        localeId: locale.id,
        flagship: false,
        gender,
        firstName,
        fullName,
        username,
        email,
        dob,
        age,
        countryCode: locale.cc,
        countryName: locale.country,
        regionName: place.region,
        regionGroup: locale.rg,
        city: place.city,
        neighborhood,
        timezone,
        activeStartHour: 8,
        activeEndHour: 23,
        bio,
        prompts: buildPrompts(rng),
        interests: buildInterests(rng),
        intent,
        lookingFor: intent,
        vibe: pick(rng, VIBES),
        zodiac: zodiacForDate(month, day),
        education: pick(rng, EDUCATIONS),
        jobTitle: jobCategory,
        hobbies: pick(rng, TOP_HOBBIES),
        communicationStyle: pick(rng, COMM_STYLES),
        isFaceVerified: false, // Colour-avatar relay accounts never claim face verification
        voice: buildVoice(rng, locale, occupation, place.city, neighborhood, 8, 23),
        photoPrompt: '',
        avatar: {
          initials: `${firstInit}${lastInit}`,
          from: palette[0],
          to: palette[1],
          fg: palette[2],
          style,
        },
      });
    }
  }

  if (specs.length !== 100) throw new Error(`Expected 100 relay accounts, got ${specs.length}`);
  const paletteKeys = new Set(
    specs.map((s) => `${s.avatar!.from}|${s.avatar!.to}|${s.avatar!.style}`)
  );
  if (paletteKeys.size !== 100) {
    throw new Error(`Expected 100 unique relay palette/style combos, got ${paletteKeys.size}`);
  }
  for (const s of specs) {
    const yr = Number(s.dob.slice(0, 4));
    if (yr < PERSONA_MIN_BIRTH_YEAR || yr > PERSONA_MAX_BIRTH_YEAR) {
      throw new Error(`Relay ${s.seedKey} DOB out of 1994-2005 range: ${s.dob}`);
    }
  }

  cachedRelayRoster = specs;
  return specs;
}

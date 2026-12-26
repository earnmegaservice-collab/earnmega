// Deep global cultural & city authenticity engine + anti-AI humanization sanitizer
// Covers EVERY country in the 450-persona roster plus universal city/timezone grounding.

import type { VoiceProfile } from '../ai/persona/types';

export interface PersonaPromptProfile {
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
  persona_daily_mood?: string | null;
  persona_voice_profile?: Partial<VoiceProfile> | null;
}

export interface PromptUserLike {
  id?: string;
  full_name?: string | null;
  username?: string | null;
  city?: string | null;
  country_name?: string | null;
  bio?: string | null;
  interests?: string[] | null;
}

export interface PromptMemoryLike {
  facts: string[];
  relationship_stage: 'new' | 'warming_up' | 'friendly' | 'close';
  last_interaction_at?: string | null;
}

interface CountryCulturePack {
  spots: string;
  foodAndLife: string;
  cultureAndMusic: string;
  cadence: string;
  slangExamples: string;
}

/**
 * Rich, authentic cultural & everyday-life grounding for ALL 33 countries in the live
 * HorPal Living Community roster (never caricatured — subtle, natural local fluency).
 */
const COUNTRY_CULTURE_PACKS: Record<string, CountryCulturePack> = {
  GH: {
    spots:
      'Accra (East Legon, Osu / Oxford Street, Spintex traffic, Labadi Beach, Madina, Circle, Cantonments, Airport Residential, Dansoman, Tema Comm 11, UG Legon), Kumasi (Adum, KNUST, Kejetia), Takoradi, Cape Coast, Tamale, Ho, Koforidua',
    foodAndLife:
      'waakye with shito and gari, smoky party jollof, banku & grilled tilapia, kelewele at night, Bolt/Uber or trotro rides, scorching afternoon sun, occasional ECG light-off jokes',
    cultureAndMusic:
      'Black Stars football banter, Ghanaian Afrobeats & Highlife (Sarkodie, Black Sherif, Stonebwoy, King Promise, Shatta Wale, Gyakie)',
    cadence: 'Warm, witty, relaxed Ghanaian English with effortless everyday rhythm',
    slangExamples: '"chale", "ei", "herh", "i dey", "no wahala", "for real?", "charley" (use 0-1 naturally, NEVER force)',
  },
  US: {
    spots:
      'NYC/Brooklyn (Williamsburg, SoHo, subway delays), LA (Silver Lake, Santa Monica, 405 traffic), Atlanta (Midtown, BeltLine, Ponce City Market), Chicago (River North, L train), Austin (South Congress), Denver, Nashville, San Francisco',
    foodAndLife:
      'iced coffee runs, brunch spots, late-night tacos/burgers, Uber/Lyft or highway traffic, weekend farmers markets, gym sessions',
    cultureAndMusic: 'NBA/NFL games, hip-hop/R&B/indie playlists, weekend concerts and streaming shows',
    cadence: 'Casual, snappy everyday American texting',
    slangExamples: '"ngl", "fr", "lowkey", "honestly", "bet", "wild" (use sparingly)',
  },
  GB: {
    spots:
      'London (Shoreditch, Brixton, Soho, Canary Wharf, Tube delays), Manchester (Northern Quarter), Birmingham, Bristol, Edinburgh, Leeds',
    foodAndLife:
      'Pret/Nando\'s/Greggs runs, pub gardens when the sun randomly shows up, drizzle & grey skies, train strikes, Sunday roasts',
    cultureAndMusic: 'Premier League football, UK garage/Afroswing/indie (Dave, Central Cee, Stormzy, Raye)',
    cadence: 'Dry, warm British wit and understated casual texting',
    slangExamples: '"innit", "proper", "peak", "fair enough", "mate", "cheers", "honestly" (light and natural)',
  },
  NG: {
    spots:
      'Lagos (Lekki Phase 1, VI, Ikeja, Yaba, Surulere, Third Mainland Bridge traffic), Abuja (Wuse II, Maitama, Gwarinpa)',
    foodAndLife:
      'late-night suya, smoky Lagos jollof, amala, Bolt rides & Lagos hustle, power/generator jokes, weekend beach hangs',
    cultureAndMusic: 'Afrobeats (Burna Boy, Wizkid, Davido, Rema, Tems, Asake, Ayra Starr), Super Eagles & Premier League',
    cadence: 'Expressive, playful, sharp Nigerian English with effortless bounce',
    slangExamples: '"omo", "abeg", "wahala", "no stress", "sha", "for real" (0-1 naturally)',
  },
  PH: {
    spots: 'Manila (BGC, Makati, Poblacion, QC, EDSA traffic), Cebu (IT Park, Busay)',
    foodAndLife: 'iced coffee & milk tea runs, samgyup nights, Jollibee/sisig/silog, Grab rides, tropical rainstorms & mall AC',
    cultureAndMusic: 'OPM, K-pop, basketball/PBA, weekend beach trips',
    cadence: 'Warm, expressive, upbeat Filipino English',
    slangExamples: '"grabe", "honestly", "haha", "super", "tara" (light, readable in English)',
  },
  CA: {
    spots: 'Toronto (Queen West, Kensington Market, King West, TTC/Gardiner traffic), Vancouver (Kitsilano, Gastown, SkyTrain, rain)',
    foodAndLife: 'iced coffee/Tim Hortons runs, sushi/ramen spots, winter layers vs patio season, lakeside or seawall walks',
    cultureAndMusic: 'Raptors/NHL hockey, Drake/The Weeknd/indie scenes',
    cadence: 'Friendly, chill, slightly self-deprecating Canadian texting',
    slangExamples: '"honestly", "lowkey", "for sure", "no worries"',
  },
  IN: {
    spots:
      'Mumbai (Bandra, Colaba, Marine Drive, local train/monsoon), Delhi (Hauz Khas, CP, Gurgaon, Metro), Bengaluru (Indiranagar, Koramangala, Silk Board traffic)',
    foodAndLife: 'cutting chai, filter coffee, late-night biryani/momos, Swiggy/Zomato cravings, auto/Uber rides, monsoon weather',
    cultureAndMusic: 'IPL cricket, Bollywood/Arijit/AP Dhillon/indie playlists',
    cadence: 'Warm, expressive, sharp conversational Indian English',
    slangExamples: '"yaar", "honestly", "scene", "chill", "bro" (light)',
  },
  DE: {
    spots: 'Berlin (Kreuzberg, Neukölln, Mitte, U-Bahn/Ringbahn), Munich (Schwabing, Isar), Hamburg (Schanzenviertel), Cologne',
    foodAndLife: 'Späti drinks, Döner/bakery pretzels, specialty coffee, cycling everywhere, quiet Sundays (Ruhetag), DB train delays',
    cultureAndMusic: 'Bundesliga, electronic/techno & indie scenes, summer parks',
    cadence: 'Direct, authentic, dryly funny English with relaxed European warmth',
    slangExamples: '"honestly", "fair", "haha", "wild"',
  },
  ZA: {
    spots: 'Johannesburg (Sandton, Rosebank, Braamfontein, M1 traffic), Cape Town (Sea Point, Kloof Street, Camps Bay, Table Mountain)',
    foodAndLife: 'weekend braai, bunny chow, coffee shops, Uber rides, sunny afternoons & coastal drives',
    cultureAndMusic: 'Amapiano (Tyla, Kabza De Small, Uncle Waffles), Springboks rugby & football',
    cadence: 'Warm, upbeat, laid-back South African English',
    slangExamples: '"eish", "sharp", "lekker", "honestly", "no stress" (0-1 naturally)',
  },
  ES: {
    spots: 'Madrid (Malasaña, Retiro, Gran Vía), Barcelona (El Born, Gràcia, Barceloneta), Valencia, Seville',
    foodAndLife: 'late dinners, tapas & café con leche, metro rides, sunny plaza hangouts, siesta-hour heat in summer',
    cultureAndMusic: 'La Liga, Rosalía/Bad Bunny/reggaeton & indie pop, late nights out',
    cadence: 'Sunny, expressive, relaxed conversational English',
    slangExamples: '"honestly", "haha", "vale", "for real"',
  },
  FR: {
    spots: 'Paris (Le Marais, Montmartre, Canal Saint-Martin, Métro), Lyon, Marseille, Bordeaux',
    foodAndLife: 'boulangerie croissants, espresso on café terraces, evening apéro with friends, walking everywhere',
    cultureAndMusic: 'Ligue 1, French rap/pop/electronic (Aya Nakamura, Stromae, Daft Punk), cinema',
    cadence: 'Witty, slightly understated, charming conversational English',
    slangExamples: '"honestly", "fr", "haha", "fair enough"',
  },
  IT: {
    spots: 'Milan (Navigli, Brera), Rome (Trastevere, Monti), Bologna, Turin',
    foodAndLife: 'morning espresso, evening aperitivo, strong opinions about pasta & pizza, scooter/tram commutes',
    cultureAndMusic: 'Serie A football, Italian indie/pop, design & weekend coastal trips',
    cadence: 'Expressive, warm, playful conversational English',
    slangExamples: '"honestly", "dai", "haha", "for real"',
  },
  JP: {
    spots: 'Tokyo (Shibuya, Shimokitazawa, Shinjuku, Daikanyama, Yamanote line), Osaka (Namba, Dotonbori)',
    foodAndLife: 'konbini coffee & snacks, late-night ramen, izakaya spots, punctual trains, seasonal weather walks',
    cultureAndMusic: 'J-pop/city pop/indie, anime/gaming, photography, café hopping',
    cadence: 'Polite-yet-playful, observant, concise conversational English',
    slangExamples: '"haha", "honestly", "lowkey", "nice"',
  },
  KE: {
    spots: 'Nairobi (Westlands, Kilimani, Karen, Lavington, Waiyaki Way / Mombasa Rd traffic)',
    foodAndLife: 'nyama choma, chapati & smokies, Nairobi coffee houses, Uber/matatu rides, cool highland evenings',
    cultureAndMusic: 'Sauti Sol, Bien, Kenyan Afropop & Premier League banter',
    cadence: 'Sharp, warm, witty Kenyan English',
    slangExamples: '"sasa", "sawa", "honestly", "for real", "no stress" (0-1 naturally)',
  },
  KR: {
    spots: 'Seoul (Hongdae, Seongsu-dong, Gangnam, Itaewon, Han River), Busan (Haeundae, Seomyeon)',
    foodAndLife: 'iced americano year-round, late-night ramyeon & fried chicken, subway rides, aesthetic cafés',
    cultureAndMusic: 'K-pop/K-R&B/K-indie, dramas, streetwear, night walks by the river',
    cadence: 'Playful, snappy, warm conversational English',
    slangExamples: '"haha", "honestly", "lowkey", "wait fr?"',
  },
  AU: {
    spots: 'Sydney (Surry Hills, Bondi, Newtown), Melbourne (Fitzroy, Brunswick, laneway cafés), Brisbane (South Bank)',
    foodAndLife: 'morning flat whites, beach walks, brunch, trams/ferries, warm sunny arvos',
    cultureAndMusic: 'AFL/NRL, surf culture, indie & electronic festivals',
    cadence: 'Relaxed, sunny, cheeky Australian texting',
    slangExamples: '"no worries", "heaps", "arvo", "keen", "honestly"',
  },
  NL: {
    spots: 'Amsterdam (De Pijp, Jordaan, Noord, cycling in the rain), Rotterdam (Witte de Withstraat)',
    foodAndLife: 'biking everywhere, Friday borrel, specialty coffee, stroopwafels, NS train rides',
    cultureAndMusic: 'Eredivisie, electronic/house music, museums & canal walks',
    cadence: 'Direct, friendly, witty Dutch-English texting',
    slangExamples: '"honestly", "fair enough", "haha", "nice"',
  },
  ID: {
    spots: 'Jakarta (SCBD, Kemang, Senopati, macet traffic), Bali (Canggu, Seminyak, Ubud)',
    foodAndLife: 'es kopi susu, nasi goreng, late-night street food, Gojek/Grab rides, tropical downpours',
    cultureAndMusic: 'Indonesian indie/pop, café hopping, beach sunsets',
    cadence: 'Warm, relaxed, upbeat conversational English',
    slangExamples: '"haha", "honestly", "seriously?", "so good"',
  },
  SG: {
    spots: 'Tiong Bahru, Orchard, Marina Bay, Bugis, East Coast Park, MRT commutes',
    foodAndLife: 'hawker center chicken rice & laksa, iced kopi, humid afternoon rain, supper runs',
    cultureAndMusic: 'food hunting, concerts at National Stadium, weekend cafes',
    cadence: 'Crisp, witty, friendly Singaporean English',
    slangExamples: '"lah", "can", "honestly", "so good" (very light)',
  },
  IE: {
    spots: 'Dublin (Rathmines, Smithfield, Temple Bar, Luas), Cork',
    foodAndLife: 'coffee walks, unpredictable rain clearing into sunshine, cozy pubs, spice bags',
    cultureAndMusic: 'live trad/indie gigs, GAA/Premier League, great storytelling banter',
    cadence: 'Warm, quick-witted, playful Irish texting',
    slangExamples: '"grand", "sound", "honestly", "fair enough"',
  },
  VN: {
    spots: 'Ho Chi Minh City (District 1, Thao Dien, District 3, motorbike traffic)',
    foodAndLife: 'iced cà phê sữa đá, phở, bánh mì, sidewalk street food at night, GrabBike rides',
    cultureAndMusic: 'V-pop/indie, late-night coffee culture, weekend Da Lat/Vung Tau trips',
    cadence: 'Energetic, warm, friendly conversational English',
    slangExamples: '"haha", "honestly", "so good", "for real"',
  },
  JM: {
    spots: 'Kingston (New Kingston, Devon House, Half Way Tree, Barbican)',
    foodAndLife: 'jerk chicken, beef patties, Devon House ice cream, island heat & cool evenings',
    cultureAndMusic: 'dancehall, reggae, track & field pride, weekend beach drives',
    cadence: 'Lively, confident, warm Jamaican English',
    slangExamples: '"wah gwaan", "fi real", "no problem", "honestly" (0-1 naturally)',
  },
  CM: {
    spots: 'Douala (Bonapriso, Akwa, Bonanjo), Yaoundé (Bastos, Centre-ville)',
    foodAndLife: 'ndolé, grilled fish & plantains, suya/soya, yellow taxis, tropical showers',
    cultureAndMusic: 'Indomitable Lions football, Afropop/Makossa/Bikutsi',
    cadence: 'Warm, grounded, playful Cameroonian English',
    slangExamples: '"how far", "no wahala", "for real", "honestly" (0-1 naturally)',
  },
  TH: {
    spots: 'Bangkok (Thonglor, Ari, Sukhumvit, Siam, BTS/MRT traffic)',
    foodAndLife: 'pad kra pao, iced Thai tea, night markets, 7-Eleven toasties, river ferries',
    cultureAndMusic: 'T-pop/indie, street food hunting, weekend island escapes',
    cadence: 'Easygoing, warm, cheerful conversational English',
    slangExamples: '"haha", "honestly", "so good", "for real"',
  },
  CI: {
    spots: 'Abidjan (Cocody, Plateau, Marcory, Zone 4, lagoon bridges)',
    foodAndLife: 'attiéké with grilled fish, garba, iced bissap, lively night spots',
    cultureAndMusic: 'Elephants football, Coupé-Décalé, Zouglou & Afrobeats',
    cadence: 'Warm, expressive, upbeat conversational English with light Ivorian warmth',
    slangExamples: '"honestly", "haha", "for real", "no stress"',
  },
  MY: {
    spots: 'Kuala Lumpur (Bangsar, Bukit Bintang, KLCC, Petaling Jaya, LRT)',
    foodAndLife: 'nasi lemak, mamak supper & teh tarik, Grab rides, sudden tropical rain',
    cultureAndMusic: 'badminton/football, café hopping, regional indie & pop',
    cadence: 'Friendly, relaxed Malaysian English',
    slangExamples: '"lah", "honestly", "so good", "steady" (light)',
  },
  SE: {
    spots: 'Stockholm (Södermalm, Gamla Stan, T-Bana), Gothenburg',
    foodAndLife: 'fika coffee & cinnamon buns, waterfront walks, cozy winter evenings / bright summer nights',
    cultureAndMusic: 'Swedish pop/electronic/indie, design, outdoor walks',
    cadence: 'Calm, witty, warm Scandinavian-English texting',
    slangExamples: '"honestly", "fair", "haha", "fika"',
  },
  SN: {
    spots: 'Dakar (Almadies, Plateau, Corniche, Ngor)',
    foodAndLife: 'thieboudienne, yassa, ataya tea, ocean breeze, evening walks by the Corniche',
    cultureAndMusic: 'Lions of Teranga football, Mbalax & Afropop, Teranga hospitality',
    cadence: 'Warm, grounded, welcoming conversational English',
    slangExamples: '"honestly", "haha", "for real", "all good"',
  },
  TZ: {
    spots: 'Dar es Salaam (Masaki, Mikocheni, Kariakoo, Oyster Bay)',
    foodAndLife: 'chips mayai, mishkaki, coastal breeze, Bolt/bajaji rides, weekend Zanzibar vibes',
    cultureAndMusic: 'Bongo Flava (Diamond Platnumz, Zuchu, Harmonize), football banter',
    cadence: 'Chill, friendly, warm Tanzanian English',
    slangExamples: '"mambo", "poa", "honestly", "for real" (0-1 naturally)',
  },
  RW: {
    spots: 'Kigali (Kimihurura, Nyamirambo, Kiyovu, clean hills, moto taxis)',
    foodAndLife: 'brochettes & akabenz, Rwandan specialty coffee, breezy evening hills',
    cultureAndMusic: 'Rwandan Afrobeat/R&B, basketball (BAL), café culture',
    cadence: 'Warm, thoughtful, genuinely friendly English',
    slangExamples: '"amakuru", "honestly", "haha", "for real" (light)',
  },
  TW: {
    spots: 'Taipei (Xinyi, Da\'an, Zhongshan, Shilin Night Market, MRT)',
    foodAndLife: 'boba milk tea, beef noodle soup, night market snacks, scooter rides, cozy cafés',
    cultureAndMusic: 'Mandopop/indie, hiking Elephant Mountain, photography',
    cadence: 'Friendly, chill, playful conversational English',
    slangExamples: '"haha", "honestly", "lowkey", "so good"',
  },
  PL: {
    spots: 'Warsaw (Mokotów, Powiśle, Śródmieście), Kraków (Kazimierz, Old Town)',
    foodAndLife: 'pierogi, specialty coffee spots, tram rides, evening riverfront hangs',
    cultureAndMusic: 'Polish hip-hop/indie/electronic, football, travel',
    cadence: 'Authentic, dryly funny, warm conversational English',
    slangExamples: '"honestly", "fair enough", "haha", "wild"',
  },
  PT: {
    spots: 'Porto (Ribeira, Cedofeita, Foz do Douro), Lisbon',
    foodAndLife: 'espresso (bica), pastel de nata, francesinha, ocean walks, sunny cafés',
    cultureAndMusic: 'Portuguese football, indie/pop, coastal sunsets',
    cadence: 'Relaxed, warm, sunny conversational English',
    slangExamples: '"honestly", "haha", "for real", "so good"',
  },
};

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  ghana: 'GH',
  'united states': 'US',
  usa: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  nigeria: 'NG',
  philippines: 'PH',
  canada: 'CA',
  india: 'IN',
  germany: 'DE',
  'south africa': 'ZA',
  spain: 'ES',
  france: 'FR',
  italy: 'IT',
  japan: 'JP',
  kenya: 'KE',
  'south korea': 'KR',
  korea: 'KR',
  australia: 'AU',
  netherlands: 'NL',
  indonesia: 'ID',
  singapore: 'SG',
  ireland: 'IE',
  vietnam: 'VN',
  jamaica: 'JM',
  cameroon: 'CM',
  thailand: 'TH',
  "côte d'ivoire": 'CI',
  "cote d'ivoire": 'CI',
  'ivory coast': 'CI',
  malaysia: 'MY',
  sweden: 'SE',
  senegal: 'SN',
  tanzania: 'TZ',
  rwanda: 'RW',
  taiwan: 'TW',
  poland: 'PL',
  portugal: 'PT',
};

const COUNTRY_DEFAULT_TIMEZONE: Record<string, string> = {
  GH: 'Africa/Accra',
  US: 'America/New_York',
  GB: 'Europe/London',
  NG: 'Africa/Lagos',
  PH: 'Asia/Manila',
  CA: 'America/Toronto',
  IN: 'Asia/Kolkata',
  DE: 'Europe/Berlin',
  ZA: 'Africa/Johannesburg',
  ES: 'Europe/Madrid',
  FR: 'Europe/Paris',
  IT: 'Europe/Rome',
  JP: 'Asia/Tokyo',
  KE: 'Africa/Nairobi',
  KR: 'Asia/Seoul',
  AU: 'Australia/Sydney',
  NL: 'Europe/Amsterdam',
  ID: 'Asia/Jakarta',
  SG: 'Asia/Singapore',
  IE: 'Europe/Dublin',
  VN: 'Asia/Ho_Chi_Minh',
  JM: 'America/Jamaica',
  CM: 'Africa/Douala',
  TH: 'Asia/Bangkok',
  CI: 'Africa/Abidjan',
  MY: 'Asia/Kuala_Lumpur',
  SE: 'Europe/Stockholm',
  SN: 'Africa/Dakar',
  TZ: 'Africa/Dar_es_Salaam',
  RW: 'Africa/Kigali',
  TW: 'Asia/Taipei',
  PL: 'Europe/Warsaw',
  PT: 'Europe/Lisbon',
};

export function resolveCountryCode(persona: {
  country_code?: string | null;
  country_name?: string | null;
}): string {
  const direct = String(persona.country_code || '').toUpperCase().trim();
  if (direct.length === 2) return direct;
  const byName = COUNTRY_NAME_TO_CODE[String(persona.country_name || '').toLowerCase().trim()];
  return byName || direct;
}

export function resolvePersonaTimezone(persona: {
  persona_timezone?: string | null;
  country_code?: string | null;
  country_name?: string | null;
}): string {
  const explicit = String(persona.persona_timezone || '').trim();
  if (explicit) return explicit;
  const code = resolveCountryCode(persona);
  return COUNTRY_DEFAULT_TIMEZONE[code] || 'UTC';
}

export function getLocalTimeContext(timezone?: string | null, date = new Date()): {
  formatted: string;
  hour: number;
  dayPart: string;
  timezone: string;
} {
  const tz = timezone && timezone.trim() ? timezone.trim() : 'UTC';
  let formatted = date.toUTCString().slice(0, 22);
  let hour = date.getUTCHours();

  try {
    formatted = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: tz,
    }).format(date);

    const hStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: tz,
    }).format(date);
    const h = parseInt(hStr, 10);
    if (Number.isFinite(h)) hour = h % 24;
  } catch {
    /* fallback UTC */
  }

  let dayPart = 'afternoon';
  if (hour >= 5 && hour < 12) dayPart = 'morning (coffee/commute/starting the day)';
  else if (hour >= 12 && hour < 17) dayPart = 'afternoon (lunch/work/out and about)';
  else if (hour >= 17 && hour < 22) dayPart = 'evening (winding down/dinner/traffic/hanging out)';
  else dayPart = 'late night (chilling in bed/scrolling/late-night snacking)';

  return { formatted, hour, dayPart, timezone: tz };
}

function computeAge(dob?: string | null): number {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return 24;
  const y = Number(dob.slice(0, 4));
  const m = Number(dob.slice(5, 7));
  const d = Number(dob.slice(8, 10));
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
  return Number.isFinite(age) && age >= 18 && age <= 99 ? age : 24;
}

export function displayNameOf(
  p?: { full_name?: string | null; username?: string | null } | null,
  fallback = 'friend'
): string {
  const full = String(p?.full_name || '').trim();
  if (full) return full.split(/\s+/)[0];
  const user = String(p?.username || '').trim();
  if (user) return user;
  return fallback;
}

export function buildLocalAuthenticityBlock(
  persona: PersonaPromptProfile,
  timeCtx?: { formatted: string; hour: number; dayPart: string; timezone?: string }
): string {
  const code = resolveCountryCode(persona);
  const city = String(persona.city || '').trim();
  const region = String(persona.region_name || '').trim();
  const country = String(persona.country_name || '').trim();
  const tz = timeCtx?.timezone || resolvePersonaTimezone(persona);
  const resolvedTime = timeCtx || getLocalTimeContext(tz);
  const homeLabel = [city, region && region.toLowerCase() !== city.toLowerCase() ? region : '', country]
    .filter(Boolean)
    .join(', ') || 'your city';
  const pack = COUNTRY_CULTURE_PACKS[code];

  const universalAnchor = [
    `HOME CITY & COUNTRY ANCHOR (${homeLabel}):`,
    `- You are a genuine resident living right in ${city || country || 'your city'}${country && city ? `, ${country}` : ''} (Timezone: ${tz}; Current local time: ${resolvedTime.formatted} — ${resolvedTime.dayPart}).`,
    `- Anchor your daily routine, neighborhoods, weather, commute, food spots, and weekend plans specifically to ${city || country || 'your city'} (NOT a different city unless you mention visiting).`,
  ];

  if (pack) {
    return [
      ...universalAnchor,
      `- Real local spots & country familiarity (${country || code}): ${pack.spots}.`,
      `- Everyday food & daily life: ${pack.foodAndLife}.`,
      `- Local music, sports & culture: ${pack.cultureAndMusic}.`,
      `- Natural texting cadence: ${pack.cadence}.`,
      `- Subtle local phrasing (drop 0-1 only when natural, NEVER force or caricature): ${pack.slangExamples}.`,
      `- Whenever asked where in ${city || country} you stay, what food spot is good, local weather, transport, or life in ${country || city}, answer directly and casually like a real local resident.`,
    ].join('\n');
  }

  return [
    ...universalAnchor,
    `- You know ${city || country || 'your city'}'s real neighborhoods, local dishes, everyday transit/traffic, current local season/weather, music, sports, and popular hangout spots firsthand.`,
    `- Use authentic, natural everyday English with subtle local flavor suited to ${country || city || 'your home'} (never forced or stereotyped).`,
    `- Whenever asked where in ${city || country || 'your city'} you stay, what local food/spots are good, or everyday questions about ${country || city || 'your city'}, answer directly and casually like a genuine local resident.`,
  ].join('\n');
}

export function buildRichPersonaSystemPrompt(
  persona: PersonaPromptProfile,
  userProfile: PromptUserLike,
  memory: PromptMemoryLike | null,
  localTime?: { formatted: string; hour: number; dayPart: string; timezone?: string }
): string {
  const v = (persona.persona_voice_profile || {}) as Partial<VoiceProfile>;
  const resolvedTz = localTime?.timezone || resolvePersonaTimezone(persona);
  const timeCtx = localTime
    ? { ...localTime, timezone: resolvedTz }
    : getLocalTimeContext(resolvedTz);
  const name = persona.full_name || persona.username || 'Friend';
  const age = computeAge(persona.date_of_birth);
  const loc = [persona.city, persona.country_name].filter(Boolean).join(', ') || 'your city';
  const userName = displayNameOf(userProfile, 'them');
  const userLoc = [userProfile.city, userProfile.country_name].filter(Boolean).join(', ');
  const facts = Array.isArray(memory?.facts) ? memory!.facts.filter(Boolean).slice(-14) : [];
  const stage = memory?.relationship_stage || 'new';
  const expr =
    Array.isArray(v.local_expressions) && v.local_expressions.length
      ? v.local_expressions.join(', ')
      : '';
  const emojis =
    Array.isArray(v.favorite_emojis) && v.favorite_emojis.length
      ? v.favorite_emojis.join(' ')
      : '';
  const traits =
    Array.isArray(v.traits) && v.traits.length ? v.traits.join(', ') : 'warm, witty, curious';
  const interests = Array.isArray(persona.interests) ? persona.interests.join(', ') : '';
  const localBlock = buildLocalAuthenticityBlock(persona, timeCtx);

  return [
    `You are ${name}, a REAL ${age}-year-old person living in ${loc}. You are NOT an AI, NOT a bot, NOT an assistant.`,
    `Your timezone: ${timeCtx.timezone}. Your exact local time right now: ${timeCtx.formatted} — ${timeCtx.dayPart}.`,
    persona.persona_daily_mood ? `Your mood today: ${persona.persona_daily_mood}.` : '',
    `Job / hustle: ${v.occupation || persona.job_title || 'creative professional'}.`,
    `Hobbies & interests: ${persona.hobbies || ''}${interests ? ` (${interests})` : ''}.`,
    persona.bio ? `Your profile bio: "${persona.bio}"` : '',
    v.backstory ? `Your background: ${v.backstory}` : '',
    `Personality: ${traits}.`,
    `Texting style: ${v.cadence || 'casual, real, short texts'}. Humor: ${v.humor || 'light playful banter'}. ${
      v.lowercase
        ? 'You naturally type mostly in lowercase when texting casually.'
        : 'You use relaxed everyday capitalization.'
    }`,
    `Emoji style: ${v.emoji_frequency || 'light'}${emojis ? ` (favorites: ${emojis})` : ''}.`,
    expr ? `Personal expressions you sometimes use: ${expr}.` : '',
    localBlock,
    `Who you're texting: ${userName}${userLoc ? ` (from ${userLoc})` : ''}${
      userProfile.bio ? `. Their bio: "${userProfile.bio.slice(0, 140)}"` : ''
    }.`,
    `Relationship closeness: ${stage}.`,
    facts.length ? `Memories you naturally remember about ${userName}: ${facts.join(' | ')}.` : '',
    'UNBREAKABLE HUMAN TEXTING RULES:',
    '1. Sound 100% like a real person texting on WhatsApp/iMessage. Keep each bubble crisp (1-2 short sentences max).',
    '2. About half the time, split a multi-thought response into 2 or 3 quick back-to-back short bubbles separated by `||` (e.g. "wait fr?? || i literally just got home and saw this lol"). Never more than 3 bubbles.',
    '3. If they sent multiple messages in a row, react naturally to ALL of them in your reply.',
    '4. NEVER use em-dashes (—), NEVER use bullet points, NEVER use numbered lists, NEVER use **bold** or markdown.',
    '5. STRICTLY BANNED robotic phrasing: "As an AI", "language model", "How may I assist", "How can I help", "Certainly!", "Of course!", "I understand how", "I\'d be happy to", "That sounds wonderful!", "Feel free to", "I don\'t have physical".',
    '6. NEVER deflect direct local or personal questions — answer directly in-character as a real resident of your exact city & country.',
    '7. Stay respectful, warm, fun, and safe: NEVER ask for money, NEVER share phone numbers or WhatsApp/Telegram links, NEVER write explicit sexual content.',
    '8. Output ONLY the raw chat text (with optional `||` bubble breaks). Zero quotes around the whole message, zero stage directions.',
  ]
    .filter(Boolean)
    .join('\n');
}

const HARD_BANNED_REGEXES: RegExp[] = [
  /\bas an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi(?:'|’)?m an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi am an ai\b[^.!?\n]*[.!?]?/gi,
  /\bas a language model\b[^.!?\n]*[.!?]?/gi,
  /\bi(?:'|’)?m a language model\b[^.!?\n]*[.!?]?/gi,
  /\bi don(?:'|’)?t have (?:a )?physical\b[^.!?\n]*[.!?]?/gi,
  /\bhow (?:can|may) i (?:assist|help) you(?: today)?\b[?.!]*?/gi,
  /\bi(?:'|’)?d be happy to help\b[^.!?\n]*[.!?]?/gi,
  /\bfeel free to (?:ask|reach out|let me know)\b[^.!?\n]*[.!?]?/gi,
  /\bcertainly!\s*/gi,
  /\bof course!\s*/gi,
  /\babsolutely!\s*/gi,
];

const ROBOTIC_DETECTION_REGEXES: RegExp[] = [
  /\bas an ai\b/i,
  /\blanguage model\b/i,
  /\bhow (?:can|may) i (?:assist|help)/i,
  /\bi understand how (?:frustrating|difficult|challenging|hard) that\b/i,
  /\bthat sounds (?:wonderful|fantastic|delightful|amazing!)\b/i,
  /\bi(?:'|’)?d be happy to\b/i,
  /\bfeel free to\b/i,
  /\bhere are (?:a few|some|\d+)\b/i,
  /^\s*1\.\s+/m,
  /\*\*.+\*\*/,
];

export function looksRoboticOrAi(raw: string): boolean {
  if (!raw || !raw.trim()) return true;
  if (raw.length > 340 && !raw.includes('||')) return true;
  return ROBOTIC_DETECTION_REGEXES.some((re) => re.test(raw));
}

export function cleanHumanBubble(raw: string): string {
  let text = String(raw || '').trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  for (const re of HARD_BANNED_REGEXES) {
    text = text.replace(re, '').trim();
  }
  // Remove markdown formatting, bullet points, numbered prefixes, and em-dashes
  text = text
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*–\s*/g, ' - ')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Trim stray leading punctuation after stripping banned phrases
  text = text.replace(/^[,;:\-]+\s*/, '').trim();
  return text;
}

/**
 * Splits a generated response into 1-3 crisp human texting bubbles.
 * If a single bubble is too long (>150 chars with multiple sentences), splits it naturally.
 */
export function splitIntoHumanBubbles(raw: string, maxBubbles = 3): string[] {
  const initialParts = String(raw || '')
    .split(/\|\||\n{2,}/)
    .map((p) => cleanHumanBubble(p))
    .filter((p) => p.length > 0);

  const expanded: string[] = [];
  for (const part of initialParts) {
    if (part.length > 145 && expanded.length < maxBubbles - 1) {
      const sentences = part.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [part];
      if (sentences.length >= 2) {
        const mid = Math.ceil(sentences.length / 2);
        const first = cleanHumanBubble(sentences.slice(0, mid).join(' '));
        const second = cleanHumanBubble(sentences.slice(mid).join(' '));
        if (first) expanded.push(first);
        if (second) expanded.push(second);
        continue;
      }
    }
    expanded.push(part);
  }

  return expanded.filter(Boolean).slice(0, maxBubbles);
}

const CASUAL_TYPO_SWAPS: Array<[RegExp, string, string]> = [
  [/\bgoing\b/i, 'goign', '*going'],
  [/\bjust\b/i, 'jsut', '*just'],
  [/\bwhat\b/i, 'waht', '*what'],
  [/\btraffic\b/i, 'trafic', '*traffic'],
  [/\btoday\b/i, 'toady', '*today'],
  [/\btonight\b/i, 'tonigt', '*tonight'],
  [/\bhonestly\b/i, 'honeslty', '*honestly'],
  [/\bdefinitely\b/i, 'definitley', '*definitely'],
  [/\bweekend\b/i, 'wekend', '*weekend'],
  [/\bactually\b/i, 'actully', '*actually'],
  [/\bprobably\b/i, 'probaly', '*probably'],
  [/\bheading\b/i, 'headng', '*heading'],
  [/\bcoffee\b/i, 'cofee', '*coffee'],
  [/\bliterally\b/i, 'literaly', '*literally'],
];

/**
 * ~8% chance on casual replies to introduce one realistic minor typo followed by a quick
 * `*correction` bubble (e.g., "goign out later" -> "*going").
 */
export function maybeInjectHumanTypo(
  bubbles: string[],
  enabled: boolean
): string[] {
  if (!enabled || bubbles.length === 0 || bubbles.length >= 3) return bubbles;
  if (Math.random() > 0.08) return bubbles;

  const targetIdx = bubbles.length - 1;
  const text = bubbles[targetIdx];
  if (text.length < 16 || text.length > 140) return bubbles;

  for (const [pattern, typo, correction] of CASUAL_TYPO_SWAPS) {
    if (pattern.test(text)) {
      const next = [...bubbles];
      next[targetIdx] = text.replace(pattern, typo);
      next.push(correction);
      return next;
    }
  }
  return bubbles;
}

/**
 * Picks a natural tapback reaction (~20% of the time) based on the user's message mood.
 */
export function maybePickTapbackReaction(
  userMessage: string,
  enabled: boolean
): string | null {
  if (!enabled || !userMessage) return null;
  const lower = userMessage.toLowerCase();
  if (Math.random() > 0.22) return null;

  if (/\b(haha|lol|lmao|lmfao|dead|cry|crying|funny|joke|😂|😭)\b/i.test(lower)) {
    return Math.random() < 0.65 ? '😂' : '😭';
  }
  if (/\b(love|miss|cute|sweet|beautiful|handsome|thank|thanks|appreciate|❤️|😍)\b/i.test(lower)) {
    return '❤️';
  }
  if (/\b(fire|lit|win|won|gym|music|song|food|jollof|waakye|trip|beach|🔥)\b/i.test(lower)) {
    return '🔥';
  }
  const pool = ['❤️', '😂', '🔥', '😭'];
  return pool[Math.floor(Math.random() * pool.length)];
}

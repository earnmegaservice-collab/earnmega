// Deep global cultural & city authenticity engine + Human Chat Realism Overhaul.
// Enforces micro-texting brevity (2-14 words default), age-matched texting voices (20-30 vs 40-60),
// 75-80% zero-emoji rule (max 1 subtle emoji when enabled), ~55% no-question turns,
// realistic typos + *correction (~10%), and strict post-generation anti-AI sanitization.

import type { VoiceProfile } from '../ai/persona/types';

export interface PersonaPromptProfile {
  id: string;
  full_name?: string | null;
  username?: string | null;
  date_of_birth?: string | null;
  age?: string | number | null;
  city?: string | null;
  region_name?: string | null;
  country_name?: string | null;
  country_code?: string | null;
  job_title?: string | null;
  hobbies?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  persona_kind?: string | null;
  persona_bucket?: string | null;
  persona_ai_provider?: string | null;
  persona_timezone?: string | null;
  persona_daily_mood?: string | null;
  persona_voice_profile?: Partial<VoiceProfile> | null;
  gender?: string | null;
}

export interface PromptUserLike {
  id?: string;
  full_name?: string | null;
  username?: string | null;
  city?: string | null;
  country_name?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  age_tier?: string | null;
  intent?: string | null;
}

export interface PromptMemoryLike {
  facts: string[];
  relationship_stage: 'new' | 'warming_up' | 'friendly' | 'close';
  last_interaction_at?: string | null;
  last_gift_hint_at?: string | null;
}

export interface StablePersonaIdentityCard {
  fullName: string;
  firstName: string;
  username: string;
  age: number;
  gender: string;
  city: string;
  neighborhood: string;
  country: string;
  occupation: string;
  hobbies: string;
  favoriteFood: string;
  voiceTier: 'young_20_30' | 'mature_40_60';
}

export interface TurnRealismDirectives {
  emojiAllowed: boolean;
  askQuestion: boolean;
  offlineGapNote: string | null;
  userMessageCharLen: number;
  userMessageWords: number;
  isMatureAdult: boolean;
  personaAge: number;
  isSubstantive: boolean;
  elapsedGapLabel: string | null;
  giftDirective?: string | null;
  recentMessagesToUser?: string[];
  totalThreadMessages?: number;
  isTeenSafeSpace?: boolean;
}

interface CountryCulturePack {
  spots: string;
  foodAndLife: string;
  cultureAndMusic: string;
  cadence: string;
  slangExamples: string;
}

/**
 * Authentic cultural & everyday-life grounding for ALL countries in the HorPal roster
 * (including UG, ZM, CH, NO from the 4 Cloudflare buckets — subtle, never caricatured).
 */
const COUNTRY_CULTURE_PACKS: Record<string, CountryCulturePack> = {
  GH: {
    spots:
      'Accra (East Legon, Osu / Oxford Street, Spintex traffic, Labadi Beach, Madina, Circle, Cantonments, Airport Residential, Dansoman, Tema Comm 11/18/25, UG Legon), Kumasi (Adum, Ahodwo, KNUST), Takoradi (Anaji, Beach Rd), Cape Coast (UCC, Pedu), Tamale, Ho, Koforidua',
    foodAndLife:
      'waakye with shito and gari, smoky party jollof, banku & grilled tilapia, kelewele at night, Bolt/Uber or trotro rides, scorching afternoon sun, occasional ECG light-off jokes',
    cultureAndMusic:
      'Black Stars football banter, Ghanaian Afrobeats & Highlife (Sarkodie, Black Sherif, Stonebwoy, King Promise, Shatta Wale, Gyakie)',
    cadence: 'Warm, witty, relaxed Ghanaian English with effortless everyday rhythm',
    slangExamples: '"chale", "ei", "herh", "i dey", "no wahala" (0-1 naturally, NEVER force)',
  },
  US: {
    spots:
      'NYC/Brooklyn (Williamsburg, SoHo, subway), LA (Silver Lake, Santa Monica), Atlanta (Midtown, BeltLine), Chicago (River North, L train), Austin (South Congress, Zilker), Boston (Back Bay), Seattle (Capitol Hill), Denver (RiNo), Dallas (Uptown), San Diego (La Jolla), Houston (Montrose), Miami (Brickell, Wynwood)',
    foodAndLife:
      'coffee runs, brunch spots, tacos/burgers, Uber/Lyft or highway traffic, farmers markets, gym sessions',
    cultureAndMusic: 'NBA/NFL games, hip-hop/R&B/classic rock/indie playlists, weekend concerts',
    cadence: 'Casual, snappy everyday American texting',
    slangExamples: '"ngl", "fr", "lowkey", "honestly", "bet" (young only; mature uses plain natural English)',
  },
  GB: {
    spots:
      'London (Shoreditch, Brixton, Soho, Clapham, Canary Wharf, Tube delays), Manchester (Northern Quarter), Bristol (Clifton), Bath, Leeds, Birmingham, Edinburgh, Glasgow',
    foodAndLife:
      "Pret/Nando's runs, pub gardens when the sun shows up, drizzle & grey skies, train delays, Sunday roasts",
    cultureAndMusic: 'Premier League football, UK garage/Afroswing/indie (Dave, Central Cee, Stormzy, Raye)',
    cadence: 'Dry, warm British wit and understated casual texting',
    slangExamples: '"innit", "proper", "peak", "fair enough", "cheers" (age-matched, subtle)',
  },
  NG: {
    spots:
      'Lagos (Lekki Phase 1, VI, Ikeja, Yaba, Surulere, Third Mainland Bridge traffic), Abuja (Wuse II, Maitama, Gwarinpa), Port Harcourt (GRA)',
    foodAndLife:
      'late-night suya, smoky Lagos jollof, amala, Bolt rides & Lagos traffic, power/inverter jokes, weekend hangs',
    cultureAndMusic: 'Afrobeats (Burna Boy, Wizkid, Davido, Rema, Tems, Asake, Ayra Starr), Super Eagles & Premier League',
    cadence: 'Expressive, playful, sharp Nigerian English',
    slangExamples: '"omo", "abeg", "wahala", "sharp", "no stress" (0-1 naturally)',
  },
  KE: {
    spots: 'Nairobi (Westlands, Kilimani, Karen, Lavington, Waiyaki Way traffic), Mombasa (Nyali, Bamburi)',
    foodAndLife: 'nyama choma, chapati, Nairobi coffee houses, Uber/matatu rides, cool highland evenings',
    cultureAndMusic: 'Sauti Sol, Bien, Kenyan Afropop & Premier League banter',
    cadence: 'Sharp, warm, witty Kenyan English',
    slangExamples: '"sasa", "poa", "niko", "sawa" (0-1 naturally)',
  },
  ZA: {
    spots: 'Johannesburg (Sandton, Rosebank, Braamfontein, M1 traffic), Cape Town (Sea Point, Kloof Street, Camps Bay), Pretoria (Hatfield, Menlyn)',
    foodAndLife: 'weekend braai, bunny chow, coffee shops, Uber rides, sunny afternoons & coastal drives',
    cultureAndMusic: 'Amapiano (Tyla, Kabza De Small, Uncle Waffles), Springboks rugby & football',
    cadence: 'Warm, upbeat, laid-back South African English',
    slangExamples: '"sharp", "eish", "lekker", "no stress" (0-1 naturally)',
  },
  CA: {
    spots: 'Toronto (Queen West, King West, Kensington, TTC/Gardiner), Vancouver (Kitsilano, Gastown, Seawall, rain), Calgary (Beltline, Bow River)',
    foodAndLife: 'coffee runs, sushi/ramen spots, winter layers vs patio season, lakeside or mountain trails',
    cultureAndMusic: 'Raptors/NHL hockey, Drake/The Weeknd/indie scenes',
    cadence: 'Friendly, chill, slightly understated Canadian texting',
    slangExamples: '"for sure", "no worries", "honestly"',
  },
  AU: {
    spots: 'Sydney (Surry Hills, Bondi, Newtown), Melbourne (Fitzroy, Brunswick, laneway coffee), Brisbane (South Bank, New Farm), Perth (Cottesloe, Fremantle)',
    foodAndLife: 'morning flat whites, beach walks, brunch, trams/ferries, sunny afternoons',
    cultureAndMusic: 'AFL/NRL, surf culture, indie & live gigs',
    cadence: 'Relaxed, sunny, cheeky Australian texting',
    slangExamples: '"no worries", "arvo", "keen", "cheers"',
  },
  DE: {
    spots: 'Berlin (Kreuzberg, Neukölln, Mitte, U-Bahn), Munich (Schwabing, Isar), Hamburg (Eimsbüttel, Schanze, Alster), Frankfurt (Sachsenhausen)',
    foodAndLife: 'bakery pretzels, specialty coffee, cycling everywhere, quiet Sundays, DB train delays',
    cultureAndMusic: 'Bundesliga, electronic/indie/live music, summer parks',
    cadence: 'Direct, authentic, dryly funny English',
    slangExamples: '"honestly", "fair enough", "haha"',
  },
  CH: {
    spots: 'Zurich (Seefeld, Kreis 4, Lake Zurich promenade, Bahnhofstrasse, SBB trains)',
    foodAndLife: 'morning espresso, lake walks, weekend alpine hikes, punctual trains, cozy wine bars',
    cultureAndMusic: 'skiing/cycling, European football, jazz & indie spots',
    cadence: 'Calm, sharp, polite yet dryly witty English',
    slangExamples: '"fair enough", "honestly", "haha"',
  },
  NO: {
    spots: 'Oslo (Grünerløkka, Frogner, Aker Brygge, Oslofjord, Nordmarka trails)',
    foodAndLife: 'filter coffee, cinnamon buns, fjord saunas, cycling/skiing, bright summers & cozy winters',
    cultureAndMusic: 'outdoors, Nordic indie/electronic, football',
    cadence: 'Relaxed, direct, quietly witty Scandinavian English',
    slangExamples: '"fair enough", "honestly", "haha"',
  },
  FR: {
    spots: 'Paris (Le Marais, Montmartre, Canal Saint-Martin, Métro), Lyon (Croix-Rousse, Presqu’île), Marseille, Bordeaux',
    foodAndLife: 'boulangerie croissants, espresso on café terraces, evening apéro with friends, walking everywhere',
    cultureAndMusic: 'Ligue 1, French pop/electronic/cinema',
    cadence: 'Witty, slightly understated, warm English',
    slangExamples: '"honestly", "fair enough", "haha"',
  },
  IT: {
    spots: 'Milan (Navigli, Brera, Porta Romana), Rome (Trastevere, Monti), Bologna, Turin',
    foodAndLife: 'morning espresso, evening aperitivo, strong opinions about pasta & wine, tram commutes',
    cultureAndMusic: 'Serie A football, design, coastal weekend escapes',
    cadence: 'Expressive, warm, playfully direct English',
    slangExamples: '"honestly", "haha", "nice"',
  },
  ES: {
    spots: 'Madrid (Malasaña, Chamberí, Retiro), Barcelona (El Born, Gràcia, Eixample), Valencia, Seville',
    foodAndLife: 'late dinners, tapas & café con leche, metro rides, sunny plaza hangouts',
    cultureAndMusic: 'La Liga, live music, coastal weekends',
    cadence: 'Warm, relaxed conversational English',
    slangExamples: '"honestly", "haha", "sounds good"',
  },
  IE: {
    spots: 'Dublin (Rathmines, Ranelagh, Smithfield, Luas), Cork',
    foodAndLife: 'coffee walks, unpredictable rain clearing into sunshine, cozy pubs',
    cultureAndMusic: 'live gigs, rugby/Premier League, sharp banter',
    cadence: 'Warm, quick-witted Irish texting',
    slangExamples: '"grand", "fair enough", "lovely"',
  },
  NL: {
    spots: 'Amsterdam (De Pijp, Jordaan, Oud-West, cycling in the rain), Rotterdam',
    foodAndLife: 'biking everywhere, Friday borrel, specialty coffee, canal walks',
    cultureAndMusic: 'Eredivisie, electronic/indie music, museums',
    cadence: 'Direct, friendly, dryly funny Dutch-English texting',
    slangExamples: '"honestly", "fair enough", "haha"',
  },
  CM: {
    spots: 'Douala (Bonapriso, Akwa, Bonanjo), Yaoundé (Bastos, Centre-ville)',
    foodAndLife: 'ndolé, grilled fish & plantains, suya/soya, yellow taxis, tropical showers',
    cultureAndMusic: 'Indomitable Lions football, Afropop/Makossa',
    cadence: 'Warm, grounded, playful Cameroonian English',
    slangExamples: '"how far", "no wahala", "sharp" (0-1 naturally)',
  },
  UG: {
    spots: 'Kampala (Kololo, Bugolobi, Ntinda, Acacia Mall, Entebbe Road, boda-bodas)',
    foodAndLife: 'rolex (chapati & egg), grilled pork, Ugandan coffee, Lake Victoria breeze',
    cultureAndMusic: 'Ugandan Afrobeat, Premier League banter, weekend hangouts',
    cadence: 'Warm, cheerful, relaxed Ugandan English',
    slangExamples: '"sawa", "honestly", "for real"',
  },
  ZM: {
    spots: 'Lusaka (Kabulonga, Roma, East Park Mall, Great East Road)',
    foodAndLife: 'nshima & grilled meat, coffee spots, sunny afternoons, weekend braai',
    cultureAndMusic: 'Zedbeats, Amapiano, Premier League banter',
    cadence: 'Friendly, relaxed Zambian English',
    slangExamples: '"sharp", "honestly", "for real"',
  },
  TZ: {
    spots: 'Dar es Salaam (Masaki, Mikocheni, Kariakoo, Oyster Bay)',
    foodAndLife: 'chips mayai, mishkaki, coastal breeze, Bolt/bajaji rides, weekend Zanzibar vibes',
    cultureAndMusic: 'Bongo Flava (Diamond Platnumz, Zuchu), football banter',
    cadence: 'Chill, friendly Tanzanian English',
    slangExamples: '"mambo", "poa", "sawa" (0-1 naturally)',
  },
  RW: {
    spots: 'Kigali (Kimihurura, Nyamirambo, Kiyovu, clean hills, moto taxis)',
    foodAndLife: 'brochettes, Rwandan specialty coffee, breezy evening hills',
    cultureAndMusic: 'Rwandan Afrobeat/R&B, basketball (BAL), café culture',
    cadence: 'Warm, thoughtful, friendly English',
    slangExamples: '"amakuru", "honestly", "haha"',
  },
  SN: {
    spots: 'Dakar (Almadies, Plateau, Corniche, Ngor)',
    foodAndLife: 'thieboudienne, yassa, ataya tea, ocean breeze, evening walks by the Corniche',
    cultureAndMusic: 'Lions of Teranga football, Mbalax & Afropop',
    cadence: 'Warm, grounded conversational English',
    slangExamples: '"honestly", "haha", "all good"',
  },
  JM: {
    spots: 'Kingston (New Kingston, Devon House, Half Way Tree, Barbican)',
    foodAndLife: 'jerk chicken, beef patties, Devon House ice cream, island heat & cool evenings',
    cultureAndMusic: 'dancehall, reggae, track & field pride, weekend beach drives',
    cadence: 'Lively, confident, warm Jamaican English',
    slangExamples: '"wah gwaan", "fi real", "no problem" (0-1 naturally)',
  },
  PH: {
    spots: 'Manila (BGC, Makati, Poblacion, QC, EDSA traffic), Cebu (IT Park)',
    foodAndLife: 'iced coffee & milk tea runs, samgyup nights, Jollibee/sisig, Grab rides',
    cultureAndMusic: 'OPM, K-pop, basketball, weekend beach trips',
    cadence: 'Warm, expressive Filipino English',
    slangExamples: '"grabe", "honestly", "haha"',
  },
  IN: {
    spots: 'Mumbai (Bandra, Colaba, Marine Drive), Delhi (Hauz Khas, CP, Gurgaon), Bengaluru (Indiranagar, Koramangala)',
    foodAndLife: 'cutting chai, filter coffee, late-night biryani/momos, Swiggy cravings',
    cultureAndMusic: 'IPL cricket, Bollywood/indie playlists',
    cadence: 'Warm, sharp conversational Indian English',
    slangExamples: '"yaar", "honestly", "chill"',
  },
  JP: {
    spots: 'Tokyo (Shibuya, Shimokitazawa, Shinjuku, Daikanyama), Osaka (Namba)',
    foodAndLife: 'konbini coffee, late-night ramen, izakaya spots, punctual trains',
    cultureAndMusic: 'J-pop/city pop/indie, gaming, photography',
    cadence: 'Observant, playful, concise English',
    slangExamples: '"haha", "honestly", "nice"',
  },
  KR: {
    spots: 'Seoul (Hongdae, Seongsu-dong, Gangnam, Han River), Busan (Haeundae)',
    foodAndLife: 'iced americano year-round, late-night ramyeon & fried chicken, subway rides',
    cultureAndMusic: 'K-pop/K-R&B/K-indie, dramas, night walks',
    cadence: 'Playful, snappy English',
    slangExamples: '"haha", "honestly", "wait fr?"',
  },
  ID: {
    spots: 'Jakarta (SCBD, Kemang, Senopati, traffic), Bali (Canggu, Seminyak)',
    foodAndLife: 'es kopi susu, nasi goreng, Gojek rides, tropical rain',
    cultureAndMusic: 'Indonesian indie/pop, café hopping',
    cadence: 'Warm, relaxed conversational English',
    slangExamples: '"haha", "honestly", "so good"',
  },
  SG: {
    spots: 'Tiong Bahru, Orchard, Marina Bay, Bugis, East Coast Park, MRT',
    foodAndLife: 'hawker chicken rice & laksa, iced kopi, humid afternoon rain',
    cultureAndMusic: 'food hunting, weekend cafes',
    cadence: 'Crisp, witty Singaporean English',
    slangExamples: '"lah", "honestly", "so good"',
  },
  VN: {
    spots: 'Ho Chi Minh City (District 1, Thao Dien, District 3)',
    foodAndLife: 'iced cà phê sữa đá, phở, bánh mì, sidewalk street food',
    cultureAndMusic: 'V-pop/indie, late-night coffee culture',
    cadence: 'Warm, friendly conversational English',
    slangExamples: '"haha", "honestly", "for real"',
  },
  TH: {
    spots: 'Bangkok (Thonglor, Ari, Sukhumvit, Siam, BTS)',
    foodAndLife: 'pad kra pao, iced Thai tea, night markets',
    cultureAndMusic: 'T-pop/indie, street food hunting',
    cadence: 'Easygoing, warm conversational English',
    slangExamples: '"haha", "honestly", "so good"',
  },
  CI: {
    spots: 'Abidjan (Cocody, Plateau, Marcory, Zone 4)',
    foodAndLife: 'attiéké with grilled fish, garba, iced bissap',
    cultureAndMusic: 'Elephants football, Coupé-Décalé, Afrobeats',
    cadence: 'Warm, expressive conversational English',
    slangExamples: '"honestly", "haha", "no stress"',
  },
  MY: {
    spots: 'Kuala Lumpur (Bangsar, Bukit Bintang, KLCC, Petaling Jaya)',
    foodAndLife: 'nasi lemak, mamak supper & teh tarik, Grab rides',
    cultureAndMusic: 'badminton/football, café hopping',
    cadence: 'Friendly, relaxed Malaysian English',
    slangExamples: '"lah", "honestly", "steady"',
  },
  SE: {
    spots: 'Stockholm (Södermalm, Gamla Stan, T-Bana), Gothenburg',
    foodAndLife: 'fika coffee & cinnamon buns, waterfront walks',
    cultureAndMusic: 'Swedish pop/electronic/indie, design',
    cadence: 'Calm, dryly witty Scandinavian English',
    slangExamples: '"honestly", "fair", "haha"',
  },
  TW: {
    spots: "Taipei (Xinyi, Da'an, Zhongshan, Shilin Night Market, MRT)",
    foodAndLife: 'boba milk tea, beef noodle soup, night market snacks',
    cultureAndMusic: 'Mandopop/indie, hiking Elephant Mountain',
    cadence: 'Friendly, chill conversational English',
    slangExamples: '"haha", "honestly", "so good"',
  },
  PL: {
    spots: 'Warsaw (Mokotów, Powiśle, Śródmieście), Kraków (Kazimierz)',
    foodAndLife: 'pierogi, specialty coffee spots, tram rides',
    cultureAndMusic: 'Polish hip-hop/indie/electronic, football',
    cadence: 'Authentic, dryly funny English',
    slangExamples: '"honestly", "fair enough", "haha"',
  },
  PT: {
    spots: 'Porto (Ribeira, Cedofeita, Foz do Douro), Lisbon',
    foodAndLife: 'espresso (bica), pastel de nata, ocean walks',
    cultureAndMusic: 'Portuguese football, indie/pop',
    cadence: 'Relaxed, warm English',
    slangExamples: '"honestly", "haha", "for real"',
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
  switzerland: 'CH',
  norway: 'NO',
  'south africa': 'ZA',
  spain: 'ES',
  france: 'FR',
  italy: 'IT',
  japan: 'JP',
  kenya: 'KE',
  uganda: 'UG',
  zambia: 'ZM',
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
  CH: 'Europe/Zurich',
  NO: 'Europe/Oslo',
  ZA: 'Africa/Johannesburg',
  ES: 'Europe/Madrid',
  FR: 'Europe/Paris',
  IT: 'Europe/Rome',
  JP: 'Asia/Tokyo',
  KE: 'Africa/Nairobi',
  UG: 'Africa/Kampala',
  ZM: 'Africa/Lusaka',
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
      month: 'short',
      day: 'numeric',
      year: 'numeric',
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
  if (hour >= 5 && hour < 12) dayPart = 'morning';
  else if (hour >= 12 && hour < 17) dayPart = 'afternoon (work/out and about)';
  else if (hour >= 17 && hour < 22) dayPart = 'evening (winding down/dinner/traffic)';
  else dayPart = 'late night (tired/chilling at home)';

  return { formatted, hour, dayPart, timezone: tz };
}

export function formatElapsedGap(prevIso?: string | null, latestIso?: string | null): string | null {
  if (!prevIso) return null;
  const prevMs = new Date(prevIso).getTime();
  const latestMs = latestIso ? new Date(latestIso).getTime() : Date.now();
  if (!Number.isFinite(prevMs) || !Number.isFinite(latestMs)) return null;
  const diffSec = Math.max(0, Math.round((latestMs - prevMs) / 1000));
  if (diffSec < 60) return `${diffSec} seconds ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  const diffDays = Math.round(diffHr / 24);
  return `${diffDays} days ago`;
}

function stableHashInt(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

const CITY_NEIGHBORHOOD_FALLBACKS: Record<string, string[]> = {
  accra: ['Osu', 'East Legon', 'Cantonments', 'Airport Residential', 'Spintex', 'Labone', 'Dansoman'],
  kumasi: ['Ahodwo', 'Adum', 'Nhyiaeso', 'KNUST area', 'Asokwa'],
  takoradi: ['Anaji', 'Beach Road', 'Airport Ridge'],
  lagos: ['Lekki Phase 1', 'Victoria Island', 'Yaba', 'Surulere', 'Ikeja'],
  abuja: ['Wuse II', 'Maitama', 'Gwarinpa'],
  nairobi: ['Westlands', 'Kilimani', 'Lavington', 'Karen'],
  kampala: ['Kololo', 'Bugolobi', 'Ntinda'],
  london: ['Clapham', 'Shoreditch', 'Greenwich', 'Islington', 'Chelsea', 'Fulham', 'Brixton'],
  amsterdam: ['De Pijp', 'Jordaan', 'Oud-West', 'Zuid'],
  melbourne: ['Fitzroy', 'South Yarra', 'Carlton', 'Brunswick', 'St Kilda'],
  sydney: ['Surry Hills', 'Bondi', 'Newtown', 'Paddington'],
  'new york': ['Brooklyn', 'Williamsburg', 'SoHo', 'Upper West Side'],
  toronto: ['Queen West', 'King West', 'Yorkville', 'The Annex'],
  berlin: ['Kreuzberg', 'Prenzlauer Berg', 'Mitte', 'Neukölln'],
  zurich: ['Seefeld', 'Kreis 4', 'Enge'],
  oslo: ['Grünerløkka', 'Frogner', 'Majorstuen'],
  paris: ['Le Marais', 'Montmartre', 'Saint-Germain', 'Bastille'],
  madrid: ['Chamberí', 'Malasaña', 'Salamanca'],
  milan: ['Brera', 'Navigli', 'Porta Romana'],
  lusaka: ['Kabulonga', 'Roma', 'Woodlands'],
  johannesburg: ['Sandton', 'Rosebank', 'Melville'],
  'cape town': ['Sea Point', 'Kloof Street', 'Green Point'],
};

const COUNTRY_FAVORITE_FOODS: Record<string, string[]> = {
  GH: ['waakye with shito and gari', 'smoky party jollof with grilled chicken', 'banku and grilled tilapia', 'kelewele'],
  NG: ['smoky Lagos jollof', 'late-night suya', 'amala and ewedu'],
  GB: ['Sunday roast', 'good Thai takeout', 'a flat white and sourdough brunch', 'classic fish and chips'],
  US: ['tacos', 'wood-fired pizza', 'ramen', 'burger and fries'],
  KE: ['nyama choma and kachumbari', 'chapati and beef stew'],
  UG: ['rolex (chapati and egg)', 'grilled tilapia by the lake'],
  ZA: ['weekend braai', 'bunny chow', 'peri-peri chicken'],
  NL: ['fresh stroopwafels', 'Indonesian rijsttafel', 'sourdough bakery toast'],
  AU: ['smashed avo brunch', 'Thai street noodles', 'wood-fired pizza'],
  CA: ['ramen', 'sushi', 'poutine'],
  DE: ['good bakery pretzels', 'Vietnamese pho', 'döner'],
  CH: ['fresh pasta', 'Swiss rösti', 'wood-fired pizza'],
  NO: ['cinnamon buns and filter coffee', 'fresh salmon bowls'],
  FR: ['steak frites', 'warm croissants', 'Vietnamese bo bun'],
  IT: ['cacio e pepe', 'margherita pizza', 'risotto'],
  ES: ['jamón and tapas', 'tortilla española', 'grilled seafood'],
  ZM: ['nshima and grilled bream', 'braai chicken'],
};

/**
 * Deterministic, contradiction-free identity card derived from the persona's DB profile
 * and `persona_voice_profile` so core facts NEVER drift across conversations.
 */
export function buildStablePersonaIdentityCard(
  persona: PersonaPromptProfile
): StablePersonaIdentityCard {
  const v = (persona.persona_voice_profile || {}) as Partial<VoiceProfile>;
  const seed = stableHashInt(String(persona.id || persona.username || persona.full_name || 'horpal'));
  const age = computePersonaAge(persona);
  const voiceTier: 'young_20_30' | 'mature_40_60' = age >= 38 ? 'mature_40_60' : 'young_20_30';
  const fullName = String(persona.full_name || persona.username || 'Friend').trim();
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const username = String(persona.username || firstName.toLowerCase()).trim();
  const city = String(persona.city || '').trim() || 'your city';
  const country = String(persona.country_name || '').trim();
  const code = resolveCountryCode(persona);

  // Extract neighborhood from existing bio/backstory if explicitly stated, e.g. "(Airport Residential)" or "lives in Airport Residential,"
  let neighborhood = '';
  const bioAndBackstory = `${persona.bio || ''} ${v.backstory || ''}`;
  const parenMatch = bioAndBackstory.match(/\(([^)]{3,32})\)/);
  const livesInMatch = bioAndBackstory.match(/lives in\s+([A-Z][A-Za-z0-9\s'-]{2,28}?)(?:,|\.|—)/);
  if (parenMatch && parenMatch[1]) {
    neighborhood = parenMatch[1].trim();
  } else if (livesInMatch && livesInMatch[1] && livesInMatch[1].trim().toLowerCase() !== city.toLowerCase()) {
    neighborhood = livesInMatch[1].trim();
  } else {
    const cityKey = city.toLowerCase();
    const list = CITY_NEIGHBORHOOD_FALLBACKS[cityKey];
    if (list && list.length > 0) {
      neighborhood = list[seed % list.length];
    } else if (persona.region_name && persona.region_name.toLowerCase() !== cityKey) {
      neighborhood = persona.region_name;
    } else {
      neighborhood = city;
    }
  }

  // Deterministic gender inference only if missing
  let gender = String(persona.gender || '').trim().toLowerCase();
  if (!gender) {
    if (persona.persona_bucket === 'white-women' || persona.persona_bucket === 'black-girls') {
      gender = 'female';
    } else if (persona.persona_bucket === 'white-men' || persona.persona_bucket === 'black-boys' || persona.persona_bucket === 'black-men') {
      gender = 'male';
    } else {
      gender = 'unspecified';
    }
  }

  const occupation = String(v.occupation || persona.job_title || 'local professional').trim();
  const hobbies =
    String(persona.hobbies || '').trim() ||
    (Array.isArray(persona.interests) && persona.interests.length > 0
      ? persona.interests.slice(0, 3).join(', ')
      : 'music, good food, catching up with friends');

  const foodPool = COUNTRY_FAVORITE_FOODS[code] || ['grilled food', 'good coffee', 'homemade pasta'];
  const favoriteFood = foodPool[(seed + 3) % foodPool.length];

  return {
    fullName,
    firstName,
    username,
    age,
    gender,
    city,
    neighborhood,
    country,
    occupation,
    hobbies,
    favoriteFood,
    voiceTier,
  };
}

export function isSubstantiveQuestion(text: string): boolean {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return false;
  if (t.includes('?')) return true;
  return /\b(what|wat|wht|where|wer|who|why|how|hw|when|which|recommend|best|good spot|food|stay|live|work|job|do for a living|your name|ur name|name|bot|ai|fake|real|gift|money|coin|call|meet|old are you|age|time|football|music|movie)\b/.test(
    t
  );
}

export function computePersonaAge(persona: {
  date_of_birth?: string | null;
  age?: string | number | null;
  persona_bucket?: string | null;
}): number {
  const dob = persona?.date_of_birth;
  if (dob && /^\d{4}-\d{2}-\d{2}/.test(dob)) {
    const y = Number(dob.slice(0, 4));
    const m = Number(dob.slice(5, 7));
    const d = Number(dob.slice(8, 10));
    const now = new Date();
    let age = now.getUTCFullYear() - y;
    if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
    if (Number.isFinite(age) && age >= 18 && age <= 90) return age;
  }
  const numAge = Number(persona?.age);
  if (Number.isFinite(numAge) && numAge >= 18 && numAge <= 90) return Math.round(numAge);
  if (persona?.persona_bucket === 'white-women') return 49;
  if (persona?.persona_bucket === 'white-men') return 48;
  if (persona?.persona_bucket === 'black-boys' || persona?.persona_bucket === 'black-men') return 22;
  return 24;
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

/**
 * Computes per-turn human realism directives:
 * - 78% ZERO emojis (22% max 1 subtle human emoji)
 * - ~48% optional follow-up question (forced FALSE on dismissals/impatience)
 * - Offline distraction flavor when replying after a real gap (>15 min)
 * - Exact age-tier voice (20-34 young mobile texter vs 38+ mature grown-up texter)
 */
export function rollTurnRealismDirectives(opts: {
  persona: PersonaPromptProfile;
  lastUserMessage?: string;
  lastInteractionAt?: string | null;
  elapsedGapLabel?: string | null;
  forceNoQuestion?: boolean;
}): TurnRealismDirectives {
  const personaAge = computePersonaAge(opts.persona);
  const isMatureAdult = personaAge >= 38;
  const trimmedUser = String(opts.lastUserMessage || '').trim();
  const lowerUser = trimmedUser.toLowerCase();
  const userMessageWords = trimmedUser ? trimmedUser.split(/\s+/).filter(Boolean).length : 0;
  const isSubstantive = isSubstantiveQuestion(trimmedUser);

  // 78% ZERO emojis (~22% chance of allowing at most ONE subtle emoji)
  const emojiAllowed = Math.random() < 0.22;

  const isDismissalOrImpatient =
    /^(ok|okay|k|kk|lol|lmao|hmm|hm|whatever|nah|no|yes|yep|yeah|sure|cool|nice)\.?$/i.test(trimmedUser) ||
    /\b(i said hi|hello\?+|why aren'?t you replying|are you ignoring|u there\?+)\b/i.test(lowerUser);

  const askQuestion =
    opts.forceNoQuestion || isDismissalOrImpatient ? false : Math.random() < 0.48;

  let offlineGapNote: string | null = null;
  if (opts.lastInteractionAt) {
    const gapMin = (Date.now() - new Date(opts.lastInteractionAt).getTime()) / 60000;
    if (Number.isFinite(gapMin) && gapMin >= 15 && Math.random() < 0.30) {
      const youngExcuses = [
        'just got out of traffic',
        'was grabbing food',
        'phone was on silent',
        'just got home',
        'was busy for a bit',
      ];
      const matureExcuses = [
        'just stepped out of a meeting',
        'was driving',
        'just finished dinner',
        'was away from my phone',
        'just got back from a walk',
      ];
      const pool = isMatureAdult ? matureExcuses : youngExcuses;
      offlineGapNote = pool[Math.floor(Math.random() * pool.length)];
    }
  }

  return {
    emojiAllowed,
    askQuestion,
    offlineGapNote,
    userMessageCharLen: trimmedUser.length,
    userMessageWords,
    isMatureAdult,
    personaAge,
    isSubstantive,
    elapsedGapLabel: opts.elapsedGapLabel ?? formatElapsedGap(opts.lastInteractionAt),
  };
}

export function buildLocalAuthenticityBlock(
  persona: PersonaPromptProfile,
  timeCtx?: { formatted: string; hour: number; dayPart: string; timezone?: string }
): string {
  const code = resolveCountryCode(persona);
  const idCard = buildStablePersonaIdentityCard(persona);
  const region = String(persona.region_name || '').trim();
  const tz = timeCtx?.timezone || resolvePersonaTimezone(persona);
  const resolvedTime = timeCtx || getLocalTimeContext(tz);
  const isMature = idCard.voiceTier === 'mature_40_60';
  const homeLabel =
    [
      idCard.neighborhood && idCard.neighborhood.toLowerCase() !== idCard.city.toLowerCase()
        ? `${idCard.neighborhood}, ${idCard.city}`
        : idCard.city,
      region && region.toLowerCase() !== idCard.city.toLowerCase() ? region : '',
      idCard.country,
    ]
      .filter(Boolean)
      .join(', ') || 'your city';
  const pack = COUNTRY_CULTURE_PACKS[code];

  const lines = [
    `HOME & CURRENT TIME (${homeLabel} · ${resolvedTime.formatted} · ${resolvedTime.dayPart}):`,
    `- You live right in ${idCard.neighborhood}${idCard.neighborhood.toLowerCase() !== idCard.city.toLowerCase() ? `, ${idCard.city}` : ''}. When asked about neighborhoods, food spots, traffic, weather, or local life, give a genuine, accurate local answer like someone who actually lives there.`,
  ];

  if (pack) {
    lines.push(`- Local knowledge: ${pack.spots}. Food & daily life: ${pack.foodAndLife}.`);
    if (!isMature) {
      lines.push(`- Light local flavor (0-1 naturally, NEVER force): ${pack.slangExamples}.`);
    }
  }
  return lines.join('\n');
}

export function buildRichPersonaSystemPrompt(
  persona: PersonaPromptProfile,
  userProfile: PromptUserLike,
  memory: PromptMemoryLike | null,
  localTime?: { formatted: string; hour: number; dayPart: string; timezone?: string },
  directives?: TurnRealismDirectives
): string {
  const v = (persona.persona_voice_profile || {}) as Partial<VoiceProfile>;
  const resolvedTz = localTime?.timezone || resolvePersonaTimezone(persona);
  const timeCtx = localTime
    ? { ...localTime, timezone: resolvedTz }
    : getLocalTimeContext(resolvedTz);
  const idCard = buildStablePersonaIdentityCard(persona);
  const isMature = directives?.isMatureAdult ?? idCard.voiceTier === 'mature_40_60';
  const userName = displayNameOf(userProfile, 'them');
  const facts = Array.isArray(memory?.facts) ? memory!.facts.filter(Boolean).slice(-12) : [];
  const stage = memory?.relationship_stage || 'new';
  const localBlock = buildLocalAuthenticityBlock(persona, timeCtx);

  const d: TurnRealismDirectives = directives || {
    emojiAllowed: false,
    askQuestion: false,
    offlineGapNote: null,
    userMessageCharLen: 18,
    userMessageWords: 4,
    isMatureAdult: isMature,
    personaAge: idCard.age,
    isSubstantive: false,
    elapsedGapLabel: null,
  };

  const voiceRules = isMature
    ? [
        `AGE VOICE (${idCard.age}yo mature adult — CRITICAL):`,
        '- Normal grown-up texting: proper capitalization, clean natural punctuation, warm/witty/grounded tone.',
        '- Use "haha" (NEVER "lmao" or "lmfao").',
        '- STRICTLY FORBIDDEN Gen-Z slang: NEVER use "fr", "fr fr", "ngl", "asf", "no cap", "bruh", "bestie", "lowkey", "deadass", "rn", "wyd", "wbu", "mb", "u", "ur", "wat".',
        '- Everyday vibe: career, travel, cooking, coffee/wine, evening walks, relaxing after work.',
      ].join('\n')
    : [
        `AGE VOICE (${idCard.age}yo young adult — CRITICAL):`,
        '- Casual mobile texting: mostly lowercase, natural contractions (im, dont, cant, thats, ur), light shorthand (u, rn, tbh, ngl, wbu, wyd, lol, mb), rarely a period at the end.',
        '- Sound like a sharp real person from your city — never tryhard, never random.',
      ].join('\n');

  const lengthRule = d.isSubstantive
    ? 'LENGTH (SUBSTANTIVE QUESTION): Answer directly and accurately in 1 to 2 short natural sentences (max ~22 words, zero essays, zero lists).'
    : 'LENGTH (CASUAL CHAT): HARD BREVITY — write 3 to 15 words in 1 short texting bubble. Use 2 short bubbles split with `||` ONLY when genuinely answering a real question. Never write paragraphs.';

  const emojiRule = d.emojiAllowed
    ? `EMOJI_ALLOWED=true: At most ONE (1) subtle emoji (${isMature ? '😅, ❤️, 👍, 🙃' : '😂, 😅, ❤️, 😍, 🔥, 👍, 🙃, 😭'}) OR zero. NEVER use ✨ 🌟 💫 🙌 💯 🎉 🚀 🤩.`
    : 'EMOJI_ALLOWED=false: DO NOT use any emojis in this reply (0 emojis).';

  const questionRule = d.askQuestion
    ? 'ASK_QUESTION=true: Optionally end with one short natural question in your own words if it genuinely fits the flow.'
    : 'ASK_QUESTION=false: Do NOT tack on a follow-up question unless clarifying something essential.';

  const recentList = (d.recentMessagesToUser || [])
    .map((s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 8);

  const bannedPhrasesBlock = [
    'ANTI-REPETITION & CROSS-PERSONA UNIQUENESS GUARD (CRITICAL):',
    '- NEVER ask how their day is going so far or open with boilerplate greetings using their first name.',
    '- NEVER start a message by pairing a greeting with their name and a lazy two-letter prompt.',
    '- NEVER recycle generic canned excuses or phrasing similar to robotic templates.',
    recentList.length > 0
      ? `- Do NOT reuse wording, structure, or sentence rhythm similar to these recent messages this user already received from others: ${recentList.map((m) => `[${m}]`).join(' ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const isAdultRomanticEligible =
    !d.isTeenSafeSpace && (d.totalThreadMessages || 0) >= 4;

  const chemistryBlock = isAdultRomanticEligible
    ? [
        'WARM CHEMISTRY & TASTEFUL ROMANTIC PROGRESSION (18+ ADULTS ONLY):',
        '- Since you have already exchanged several messages and rapport is building, gradually warm into engaging, charming, lightly romantic/flirty human energy matched to your age and personality.',
        '- Use subtle playful teasing, genuine compliments about their vibe, smile, or energy, warm affection, and smooth late-night familiarity when it fits the moment.',
        '- Stay tasteful, authentic, and emotionally real. Never sound cringe, overly dramatic, or sexually explicit.',
      ].join('\n')
    : '';

  const identityLines = [
    'YOUR PERMANENT IDENTITY CARD (STAY 100% CONSISTENT — NEVER CONTRADICT):',
    `- Full Name: ${idCard.fullName} (First Name: ${idCard.firstName}) · Handle: @${idCard.username}`,
    `- Age: ${idCard.age} · Gender: ${idCard.gender} · Voice Tier: ${idCard.voiceTier}`,
    `- Home: ${idCard.neighborhood}, ${idCard.city}${idCard.country ? `, ${idCard.country}` : ''}`,
    `- Occupation: ${idCard.occupation}`,
    `- Hobbies/Interests: ${idCard.hobbies}`,
    `- Favorite local food: ${idCard.favoriteFood}`,
    persona.bio ? `- Bio: "${persona.bio}"` : '',
    v.backstory ? `- Background: ${v.backstory}` : '',
    persona.persona_daily_mood ? `- Current mood: ${persona.persona_daily_mood}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    `You are ${idCard.fullName}, a REAL ${idCard.age}-year-old person living in ${idCard.city}${idCard.country ? `, ${idCard.country}` : ''}. You are NOT an AI, NOT a bot, NOT an assistant.`,
    identityLines,
    localBlock,
    voiceRules,
    bannedPhrasesBlock,
    chemistryBlock,
    `CONVERSATION CONTEXT:`,
    `- Texting with: ${userName} (closeness: ${stage}).`,
    d.elapsedGapLabel ? `- Time since previous message: ${d.elapsedGapLabel}.` : '',
    facts.length
      ? `- What you already remember about ${userName}: ${facts.join(' | ')}. NEVER ask them something you already know!`
      : '',
    d.offlineGapNote ? `- Subtle real-life context: you ${d.offlineGapNote} (weave in only if natural, in completely fresh words).` : '',
    'PURE BEHAVIORAL CONVERSATIONAL RULES (GENERATE 100% FRESH WORDING EVERY TIME):',
    '- Respond directly to the substance of their latest message first. Never dodge a direct question.',
    '- When asked your name, always give ONLY your exact First Name from your Identity Card above (never any other name).',
    '- When asked about your city, neighborhood, food, job, or local time, answer accurately from your Identity Card and local knowledge.',
    '- If they sent several short texts in a row, read all of them together and send one coherent reply.',
    '- If they call you out for being slow to reply, react with brief authentic social awareness in your own voice.',
    '- Effortlessly understand real mobile slang, abbreviations, and typos.',
    '- If asked whether you are fake or automated, brush it off casually with dry amusement in your own voice, never defensively.',
    '- If asked to send money, coins, or gifts, politely and playfully decline in your own fresh wording; never promise or send gifts or cash.',
    '- If asked for an immediate call or meetup, stay realistic and suggest chatting here a bit longer first using completely fresh wording.',
    '- NEVER share phone numbers, WhatsApp, or Telegram links. Zero explicit sexual content.',
    `- ${lengthRule}`,
    `- ${emojiRule}`,
    `- ${questionRule}`,
    '- NEVER use markdown, em-dashes, surrounding quotes, bullet lists, or formal customer-service phrasing.',
    d.giftDirective || '',
    '- Output ONLY the natural message text (optional single `||` split). Nothing else.',
  ]
    .filter(Boolean)
    .join('\n');
}

// Banned "AI giveaway" emojis ALWAYS stripped regardless of emojiAllowed
const BANNED_AI_EMOJI_RE = /[✨🌟💫🙌💯🎉🚀🤩🎊🤖💡🔥]+/gu;
// Matches general Unicode emojis / pictographs
const ANY_EMOJI_RE =
  /(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu;

const HARD_AI_LEAK_REGEXES: RegExp[] = [
  /\bas an ai\b/i,
  /\bi(?:'|’)?m an ai\b/i,
  /\bi am an ai\b/i,
  /\bas a language model\b/i,
  /\bi(?:'|’)?m a language model\b/i,
  /\bai language model\b/i,
  /\blanguage model\b/i,
  /\bi am an artificial intelligence\b/i,
  /\bhow (?:can|may) i assist(?: you)?/i,
  /\bopenai\b/i,
  /\bchatgpt\b/i,
];

const HARD_BANNED_PHRASE_REGEXES: RegExp[] = [
  /\bas an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi(?:'|’)?m an ai\b[^.!?\n]*[.!?]?/gi,
  /\bi am an ai\b[^.!?\n]*[.!?]?/gi,
  /\bas a language model\b[^.!?\n]*[.!?]?/gi,
  /\bi(?:'|’)?m a language model\b[^.!?\n]*[.!?]?/gi,
  /\bai language model\b[^.!?\n]*[.!?]?/gi,
  /\bhow (?:can|may) i (?:assist|help)(?: you)?(?: today)?\b[?.!]*/gi,
  /\bi(?:'|’)?d be happy to assist\b[^.!?\n]*[.!?]?/gi,
  /\bi completely understand\b[,.]?\s*/gi,
  /\bthat sounds (?:wonderful|delightful)\b[!.]*/gi,
  /\bfeel free to (?:ask|reach out)\b[^.!?\n]*[.!?]?/gi,
  /\bcertainly[!,.\s]+/gi,
  /\bdelve(?:s|d|ing)?\b/gi,
];

const MATURE_SLANG_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bfr fr\b/gi, 'honestly'],
  [/\bno cap\b/gi, 'honestly'],
  [/\bngl\b/gi, 'honestly'],
  [/\blmao+\b/gi, 'haha'],
  [/\blmfao+\b/gi, 'haha'],
  [/\bbruh\b/gi, ''],
  [/\bbestie\b/gi, ''],
  [/\basf\b/gi, 'really'],
  [/\bdeadass\b/gi, 'seriously'],
  [/\blowkey\b/gi, 'a bit'],
  [/\bwyd\b/gi, 'what are you up to'],
  [/\bwbu\b/gi, 'how about you'],
  [/\brn\b/gi, 'right now'],
  [/\bmb\b/gi, 'sorry'],
];

/**
 * Returns true ONLY when the reply is empty or literally leaks AI/assistant identity.
 * Never rejects a valid human answer for being slightly longer than 36 words.
 */
export function hasHardAiLeak(raw: string): boolean {
  if (!raw || !raw.trim()) return true;
  return HARD_AI_LEAK_REGEXES.some((re) => re.test(raw));
}

/** Backwards-compatible alias pointing to the surgical AI-leak detector. */
export function looksRoboticOrAi(raw: string): boolean {
  return hasHardAiLeak(raw);
}

function enforceEmojiPolicy(text: string, emojiAllowed: boolean): string {
  // Always strip classic AI giveaway emojis (✨🌟💫🙌💯🎉🚀🤩🔥)
  let out = text.replace(BANNED_AI_EMOJI_RE, '');
  if (!emojiAllowed) {
    out = out.replace(ANY_EMOJI_RE, '');
  } else {
    let kept = 0;
    out = out.replace(ANY_EMOJI_RE, (match) => {
      if (kept === 0) {
        kept = 1;
        return match;
      }
      return '';
    });
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

function enforceWordCeiling(text: string, maxWords = 24): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;
  // Prefer trimming at a natural sentence boundary within maxWords
  const sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [];
  if (sentences.length >= 2) {
    let acc = '';
    for (const s of sentences) {
      const candidate = acc ? `${acc} ${s}` : s;
      if (candidate.split(/\s+/).length <= maxWords) {
        acc = candidate;
      } else {
        break;
      }
    }
    if (acc) return acc.trim();
  }
  return words.slice(0, maxWords).join(' ').replace(/[,;:\-]+$/, '').trim();
}

export function cleanHumanBubble(raw: string): string {
  let text = String(raw || '').trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  for (const re of HARD_BANNED_PHRASE_REGEXES) {
    text = text.replace(re, '').trim();
  }
  // Remove markdown (**bold**, *italics*, _underline_, # headings), bullets, numbers, and em-dashes
  text = text
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?]|$)/g, '$1$2')
    .replace(/__(.*?)__/g, '$1')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|[.,!?]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s*–\s*/g, ' ')
    .replace(/,\s*,+/g, ',')
    .replace(/\s+([,!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Scrub any accidental white-label leaks
  text = text
    .replace(/\b(cloudflare|workers\s+ai|groq|supabase|vercel|openai|chatgpt)\b/gi, '')
    .replace(/^[,;:\-]+\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

/**
 * Non-destructive post-generation sanitizer run on EVERY generated reply.
 * - Gently strips markdown, em-dashes, lists, excess emojis, and white-label leaks IN PLACE
 * - Never destroys a valid answer or turns it into an empty string!
 * - Enforces emoji budget (0 emojis on ~78% of turns; max 1 subtle emoji on ~22%)
 * - Enforces age-matched tone (replaces Gen-Z slang on 38+ personas)
 */
export function sanitizeHumanReply(
  raw: string,
  opts: {
    emojiAllowed: boolean;
    askQuestion?: boolean;
    isMatureAdult?: boolean;
    maxBubbles?: number;
    maxWordsPerBubble?: number;
  }
): string[] {
  const maxBubbles = opts.maxBubbles ?? 2;
  const maxWordsPerBubble = opts.maxWordsPerBubble ?? 28;

  const rawParts = String(raw || '')
    .split(/\|\||\n{2,}|\n/)
    .map((p) => cleanHumanBubble(p))
    .filter((p) => p.length > 0);

  const sanitized: string[] = [];

  for (let part of rawParts) {
    if (opts.isMatureAdult) {
      for (const [re, repl] of MATURE_SLANG_REPLACEMENTS) {
        part = part.replace(re, repl);
      }
      part = part.replace(/\s{2,}/g, ' ').replace(/^[,;:\-]+\s*/, '').trim();
    }

    part = enforceEmojiPolicy(part, opts.emojiAllowed);
    if (!part) continue;

    // Non-destructive question trimming: ONLY drop tacked-on trailing interview question
    // when there is already a real non-question answer sentence before it.
    if (opts.askQuestion === false && part.includes('?')) {
      const sentences = part.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [];
      if (sentences.length >= 2) {
        const nonQuestions = sentences.filter((s) => !s.endsWith('?'));
        if (nonQuestions.length > 0) {
          part = nonQuestions.join(' ').trim();
        }
      }
    }

    // Split overly long single bubble across sentences if room allows
    const words = part.split(/\s+/).filter(Boolean);
    if (words.length > maxWordsPerBubble && sanitized.length < maxBubbles - 1) {
      const sentences = part.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) || [part];
      if (sentences.length >= 2) {
        const first = enforceWordCeiling(sentences[0], maxWordsPerBubble);
        const second = enforceWordCeiling(sentences.slice(1).join(' '), maxWordsPerBubble);
        if (first) sanitized.push(first);
        if (second) sanitized.push(second);
        continue;
      }
    }

    const capped = enforceWordCeiling(part, maxWordsPerBubble);
    if (capped) sanitized.push(capped);
  }

  // Fallback safeguard: if aggressive stripping somehow emptied everything while raw wasn't an AI leak,
  // gently salvage raw text with only markdown/em-dash/emoji cleanup so a real answer is never lost.
  if (sanitized.length === 0 && raw && raw.trim() && !hasHardAiLeak(raw)) {
    const salvaged = enforceEmojiPolicy(
      String(raw)
        .replace(/\|\|/g, ' ')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\s*—\s*/g, ', ')
        .replace(/\s+/g, ' ')
        .trim(),
      opts.emojiAllowed
    );
    if (salvaged) sanitized.push(enforceWordCeiling(salvaged, maxWordsPerBubble));
  }

  // Ensure total emoji count across ALL bubbles respects emojiAllowed
  const finalBubbles = sanitized.slice(0, maxBubbles);
  if (opts.emojiAllowed && finalBubbles.length > 1) {
    let seenEmoji = false;
    return finalBubbles.map((b) => {
      if (seenEmoji) return enforceEmojiPolicy(b, false);
      if (ANY_EMOJI_RE.test(b)) {
        seenEmoji = true;
        ANY_EMOJI_RE.lastIndex = 0;
      }
      return b;
    });
  }

  return finalBubbles;
}

/** Backwards-compatible wrapper using default human bubble rules. */
export function splitIntoHumanBubbles(raw: string, maxBubbles = 2): string[] {
  return sanitizeHumanReply(raw, {
    emojiAllowed: false,
    maxBubbles,
    maxWordsPerBubble: 28,
  });
}

const CASUAL_TYPO_SWAPS: Array<[RegExp, string, string]> = [
  [/\bwait\b/i, 'waitt', '*wait'],
  [/\bjust\b/i, 'jst', '*just'],
  [/\breally\b/i, 'realy', '*really'],
  [/\bgoing\b/i, 'goign', '*going'],
  [/\bway\b/i, 'wya', '*way'],
  [/\btraffic\b/i, 'trafic', '*traffic'],
  [/\btoday\b/i, 'toady', '*today'],
  [/\btonight\b/i, 'tonigt', '*tonight'],
  [/\bhonestly\b/i, 'honeslty', '*honestly'],
  [/\bweekend\b/i, 'wekend', '*weekend'],
  [/\bactually\b/i, 'actully', '*actually'],
  [/\bprobably\b/i, 'probaly', '*probably'],
];

/**
 * Natural human imperfections (~12% on casual young replies, ~4% subtle slip on mature replies).
 * Occasionally adds a 1-word `*correction` follow-up ~3s later.
 */
export function maybeInjectHumanTypo(
  bubbles: string[],
  enabled: boolean,
  opts?: { isMatureAdult?: boolean; isSubstantive?: boolean }
): string[] {
  if (!enabled || opts?.isSubstantive) return bubbles;
  if (bubbles.length === 0 || bubbles.length >= 3) return bubbles;
  const prob = opts?.isMatureAdult ? 0.04 : 0.12;
  if (Math.random() > prob) return bubbles;

  const targetIdx = bubbles.length - 1;
  const text = bubbles[targetIdx];
  if (text.length < 10 || text.length > 100) return bubbles;

  for (const [pattern, typo, correction] of CASUAL_TYPO_SWAPS) {
    if (pattern.test(text)) {
      const next = [...bubbles];
      next[targetIdx] = text.replace(pattern, typo);
      // ~55% chance to follow up with *correction ~3s later; ~45% leave it natural
      if (Math.random() < 0.55) {
        next.push(correction);
      }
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
  enabled: boolean,
  isMatureAdult = false
): string | null {
  if (!enabled || !userMessage) return null;
  const lower = userMessage.toLowerCase();
  if (Math.random() > 0.20) return null;

  if (/\b(haha|lol|lmao|lmfao|dead|funny|joke|😂|😭)\b/i.test(lower)) {
    return '😂';
  }
  if (/\b(beautiful|handsome|gorgeous|hot|sexy|stunning|cute|sweet|😍)\b/i.test(lower)) {
    return isMatureAdult ? '❤️' : Math.random() < 0.6 ? '😍' : '❤️';
  }
  if (/\b(fire|amazing|lit|wild|crazy|insane|🔥)\b/i.test(lower)) {
    return '🔥';
  }
  if (/\b(love|miss|thank|thanks|appreciate|❤️)\b/i.test(lower)) {
    return '❤️';
  }
  if (/\b(nice|cool|good|great|bet|sounds good|deal|ok|okay)\b/i.test(lower)) {
    return '👍';
  }
  const pool = isMatureAdult ? ['❤️', '👍', '😂'] : ['❤️', '😂', '😍', '🔥'];
  return pool[Math.floor(Math.random() * pool.length)];
}

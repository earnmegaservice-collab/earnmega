// Deterministic identity generator & idempotent Supabase Storage bucket importer
// for autonomous Cloudflare Workers AI Personas (`persona_kind = 'cf_bucket'`).
// Scans: `white-women`, `black-girls`, `white-men`, `black-boys`, and `black-men`.
// Strictly Adult 18+ ONLY (`age_tier = 'adult'`), zero duplicates by `persona_seed_key`.

import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProfile } from '../../ai/persona/types';

export const CF_BUCKET_SCAN_LIST = [
  'white-women',
  'black-girls',
  'white-men',
  'black-boys',
  'black-men',
] as const;

export type CfBucketId = (typeof CF_BUCKET_SCAN_LIST)[number];

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif)$/i;

interface CityLocale {
  countryCode: string;
  countryName: string;
  regionName: string;
  regionGroup:
    | 'west_africa'
    | 'east_africa'
    | 'southern_africa'
    | 'north_africa'
    | 'central_africa'
    | 'europe'
    | 'north_america'
    | 'south_america'
    | 'asia'
    | 'oceania'
    | 'middle_east';
  city: string;
  timezone: string;
  firstNames: string[];
  lastNames: string[];
  localExpressions: string[];
  languages: string[];
}

interface BucketBlueprint {
  gender: 'female' | 'male';
  ethnicity: 'white' | 'black';
  minAge: number;
  maxAge: number;
  mature: boolean;
  locales: CityLocale[];
  bios: string[];
  jobs: string[];
  hobbies: string[];
  hubPools: string[][];
  intents: string[];
  vibes: string[];
  prompts: Array<[string, string]>;
  activeHours: Array<[number, number]>;
}

const WHITE_WOMEN_LOCALES: CityLocale[] = [
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Texas',
    regionGroup: 'north_america',
    city: 'Austin',
    timezone: 'America/Chicago',
    firstNames: ['Claire', 'Lauren', 'Rebecca', 'Natalie', 'Rachel', 'Catherine'],
    lastNames: ['Bennett', 'Whitaker', 'Callahan', 'Parker', 'Hayes', 'Morrison'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Massachusetts',
    regionGroup: 'north_america',
    city: 'Boston',
    timezone: 'America/New_York',
    firstNames: ['Hannah', 'Sarah', 'Caroline', 'Emily', 'Allison', 'Katherine'],
    lastNames: ['Sullivan', 'Donovan', 'Collins', 'Walsh', 'Reynolds', 'Harrington'],
    localExpressions: ['honestly', 'good point', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Washington',
    regionGroup: 'north_america',
    city: 'Seattle',
    timezone: 'America/Los_Angeles',
    firstNames: ['Lauren', 'Megan', 'Julia', 'Andrea', 'Laura', 'Heather'],
    lastNames: ['Keller', 'Sorensen', 'Hanson', 'Porter', 'Benson', 'Lawson'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Illinois',
    regionGroup: 'north_america',
    city: 'Chicago',
    timezone: 'America/Chicago',
    firstNames: ['Rachel', 'Melissa', 'Jennifer', 'Nicole', 'Kristen', 'Michelle'],
    lastNames: ['Kowalski', 'Miller', 'Brennan', 'Novak', 'Fletcher', 'Gallagher'],
    localExpressions: ['honestly', 'for sure', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Florida',
    regionGroup: 'north_america',
    city: 'Miami',
    timezone: 'America/New_York',
    firstNames: ['Victoria', 'Vanessa', 'Diana', 'Samantha', 'Brooke', 'Stephanie'],
    lastNames: ['Caldwell', 'Monroe', 'Vance', 'Sterling', 'Delgado', 'Sutton'],
    localExpressions: ['honestly', 'love that', 'haha'],
    languages: ['English', 'Spanish'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Colorado',
    regionGroup: 'north_america',
    city: 'Denver',
    timezone: 'America/Denver',
    firstNames: ['Sarah', 'Erin', 'Amanda', 'Lindsay', 'Bethany', 'Paige'],
    lastNames: ['Carter', 'Brooks', 'Cunningham', 'Graham', 'Dawson', 'Hunter'],
    localExpressions: ['sounds good', 'honestly', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'London',
    timezone: 'Europe/London',
    firstNames: ['Victoria', 'Charlotte', 'Sophie', 'Harriet', 'Philippa', 'Georgina'],
    lastNames: ['Whitmore', 'Pemberton', 'Fletcher', 'Bramwell', 'Huxley', 'Aldridge'],
    localExpressions: ['lovely', 'fair enough', 'cheers'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'Bath',
    timezone: 'Europe/London',
    firstNames: ['Catherine', 'Eleanor', 'Louise', 'Claire', 'Nicola', 'Joanna'],
    lastNames: ['Ashford', 'Hartley', 'Langley', 'Sinclair', 'Mercer', 'Barton'],
    localExpressions: ['lovely', 'quite nice', 'fair enough'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'Manchester',
    timezone: 'Europe/London',
    firstNames: ['Rebecca', 'Helen', 'Lucy', 'Gemma', 'Rachel', 'Katie'],
    lastNames: ['Bradshaw', 'Booth', 'Chadwick', 'Barlow', 'Holden', 'Tate'],
    localExpressions: ['fair enough', 'cheers', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'Scotland',
    regionGroup: 'europe',
    city: 'Edinburgh',
    timezone: 'Europe/London',
    firstNames: ['Fiona', 'Catriona', 'Kirsty', 'Alison', 'Mairi', 'Hannah'],
    lastNames: ['MacLeod', 'Campbell', 'Fraser', 'Stewart', 'Murray', 'Robertson'],
    localExpressions: ['lovely', 'fair enough', 'cheers'],
    languages: ['English'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'Ontario',
    regionGroup: 'north_america',
    city: 'Toronto',
    timezone: 'America/Toronto',
    firstNames: ['Natalie', 'Christine', 'Danielle', 'Carolyn', 'Melanie', 'Jennifer'],
    lastNames: ['Bouchard', 'MacDonald', 'Sinclair', 'Morrison', 'Tremblay', 'Reid'],
    localExpressions: ['for sure', 'no worries', 'haha'],
    languages: ['English', 'French'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'British Columbia',
    regionGroup: 'north_america',
    city: 'Vancouver',
    timezone: 'America/Vancouver',
    firstNames: ['Claire', 'Tara', 'karen', 'Kirsten', 'Shannon', 'Valerie'],
    lastNames: ['Anderson', 'Gauthier', 'Fraser', 'McAllister', 'Weston', 'Kerr'],
    localExpressions: ['no worries', 'honestly', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    regionName: 'New South Wales',
    regionGroup: 'oceania',
    city: 'Sydney',
    timezone: 'Australia/Sydney',
    firstNames: ['Sophie', 'Kylie', 'Belinda', 'Kate', 'Simone', 'Tanya'],
    lastNames: ['O’Connor', 'Henderson', 'Gallagher', 'Mitchell', 'Dawson', 'Kemp'],
    localExpressions: ['no worries', 'lovely', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    regionName: 'Victoria',
    regionGroup: 'oceania',
    city: 'Melbourne',
    timezone: 'Australia/Melbourne',
    firstNames: ['Nicole', 'Georgie', 'Bec', 'Melissa', 'Jacqui', 'Pippa'],
    lastNames: ['Brennan', 'Sullivan', 'Carroll', 'McCarthy', 'Byrne', 'Nolan'],
    localExpressions: ['no worries', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'FR',
    countryName: 'France',
    regionName: 'Île-de-France',
    regionGroup: 'europe',
    city: 'Paris',
    timezone: 'Europe/Paris',
    firstNames: ['Sophie', 'Camille', 'Céline', 'Isabelle', 'Audrey', 'Delphine'],
    lastNames: ['Laurent', 'Moreau', 'Lefèvre', 'Fontaine', 'Mercier', 'Chevalier'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['French', 'English'],
  },
  {
    countryCode: 'FR',
    countryName: 'France',
    regionName: 'Auvergne-Rhône-Alpes',
    regionGroup: 'europe',
    city: 'Lyon',
    timezone: 'Europe/Paris',
    firstNames: ['Valérie', 'Claire', 'Sandrine', 'Nathalie', 'Amélie', 'Laure'],
    lastNames: ['Girard', 'Roux', 'Fournier', 'Gauthier', 'Perrin', 'Bertrand'],
    localExpressions: ['honestly', 'nice', 'haha'],
    languages: ['French', 'English'],
  },
  {
    countryCode: 'IT',
    countryName: 'Italy',
    regionName: 'Lombardy',
    regionGroup: 'europe',
    city: 'Milan',
    timezone: 'Europe/Rome',
    firstNames: ['Francesca', 'Elena', 'Chiara', 'Silvia', 'Federica', 'Valentina'],
    lastNames: ['Conti', 'Moretti', 'Ferrara', 'Marchetti', 'Bellini', 'Lombardi'],
    localExpressions: ['honestly', 'lovely', 'haha'],
    languages: ['Italian', 'English'],
  },
  {
    countryCode: 'IT',
    countryName: 'Italy',
    regionName: 'Lazio',
    regionGroup: 'europe',
    city: 'Rome',
    timezone: 'Europe/Rome',
    firstNames: ['Elena', 'Alessia', 'Paola', 'Beatrice', 'Monica', 'Simona'],
    lastNames: ['Romano', 'Ricci', 'Gallo', 'De Luca', 'Rinaldi', 'Greco'],
    localExpressions: ['honestly', 'haha', 'nice'],
    languages: ['Italian', 'English'],
  },
  {
    countryCode: 'ES',
    countryName: 'Spain',
    regionName: 'Community of Madrid',
    regionGroup: 'europe',
    city: 'Madrid',
    timezone: 'Europe/Madrid',
    firstNames: ['Elena', 'Beatriz', 'Marta', 'Cristina', 'Patricia', 'Laura'],
    lastNames: ['Navarro', 'Serrano', 'Molina', 'Vega', 'Castillo', 'Ortega'],
    localExpressions: ['honestly', 'haha', 'sounds good'],
    languages: ['Spanish', 'English'],
  },
  {
    countryCode: 'ES',
    countryName: 'Spain',
    regionName: 'Catalonia',
    regionGroup: 'europe',
    city: 'Barcelona',
    timezone: 'Europe/Madrid',
    firstNames: ['Nuria', 'Clara', 'Silvia', 'Carmen', 'Irene', 'Raquel'],
    lastNames: ['Soler', 'Vidal', 'Ferrer', 'Puig', 'Roca', 'Martí'],
    localExpressions: ['honestly', 'haha', 'nice'],
    languages: ['Spanish', 'Catalan', 'English'],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    regionName: 'Bavaria',
    regionGroup: 'europe',
    city: 'Munich',
    timezone: 'Europe/Berlin',
    firstNames: ['Kathrin', 'Sabine', 'Julia', 'Stefanie', 'Claudia', 'Andrea'],
    lastNames: ['Weber', 'Hoffmann', 'Bauer', 'Richter', 'Wagner', 'Schäfer'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['German', 'English'],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    regionName: 'Berlin',
    regionGroup: 'europe',
    city: 'Berlin',
    timezone: 'Europe/Berlin',
    firstNames: ['Anja', 'Katja', 'Nadine', 'Susanne', 'Miriam', 'Hannah'],
    lastNames: ['Krüger', 'Neumann', 'Hartmann', 'Lange', 'Lehmann', 'Krause'],
    localExpressions: ['honestly', 'fair', 'haha'],
    languages: ['German', 'English'],
  },
  {
    countryCode: 'IE',
    countryName: 'Ireland',
    regionName: 'Leinster',
    regionGroup: 'europe',
    city: 'Dublin',
    timezone: 'Europe/Dublin',
    firstNames: ['Siobhan', 'Aoife', 'Niamh', 'Ciara', 'Orla', 'Deirdre'],
    lastNames: ['Byrne', 'Murphy', 'Kelly', 'Doyle', 'Gallagher', 'O’Sullivan'],
    localExpressions: ['grand', 'lovely', 'fair enough'],
    languages: ['English'],
  },
  {
    countryCode: 'NL',
    countryName: 'Netherlands',
    regionName: 'North Holland',
    regionGroup: 'europe',
    city: 'Amsterdam',
    timezone: 'Europe/Amsterdam',
    firstNames: ['Sanne', 'Anouk', 'Marieke', 'Esther', 'Lotte', 'Femke'],
    lastNames: ['De Vries', 'Van Dijk', 'Bakker', 'Jansen', 'Visser', 'Smit'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['Dutch', 'English'],
  },
];

const BLACK_GIRLS_LOCALES: CityLocale[] = [
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Greater Accra',
    regionGroup: 'west_africa',
    city: 'Accra',
    timezone: 'Africa/Accra',
    firstNames: ['Ama', 'Efua', 'Akosua', 'Nana Ama', 'Abena', 'Adjoa', 'Afia', 'Maame', 'Serwaa', 'Nhyira'],
    lastNames: ['Mensah', 'Boateng', 'Asante', 'Osei', 'Appiah', 'Agyemang', 'Owusu', 'Tetteh', 'Addo', 'Sarpong'],
    localExpressions: ['chale', 'ei', 'herh', 'i dey', 'no wahala'],
    languages: ['English', 'Twi'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Ashanti',
    regionGroup: 'west_africa',
    city: 'Kumasi',
    timezone: 'Africa/Accra',
    firstNames: ['Akua', 'Yaa', 'Adwoa', 'Ewurama', 'Gifty', 'Abigail', 'Selina', 'Priscilla'],
    lastNames: ['Opoku', 'Acheampong', 'Bonsu', 'Antwi', 'Darko', 'Frimpong', 'Gyamfi', 'Kyei'],
    localExpressions: ['chale', 'ei', 'i dey', 'no wahala'],
    languages: ['English', 'Twi'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Greater Accra',
    regionGroup: 'west_africa',
    city: 'Tema',
    timezone: 'Africa/Accra',
    firstNames: ['Esi', 'Dzifa', 'Sena', 'Kukua', 'Naomi', 'Mawuena'],
    lastNames: ['Quaye', 'Lamptey', 'Nartey', 'Ankrah', 'Adjei', 'Klutse'],
    localExpressions: ['chale', 'herh', 'no wahala'],
    languages: ['English', 'Twi', 'Ga'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Western',
    regionGroup: 'west_africa',
    city: 'Takoradi',
    timezone: 'Africa/Accra',
    firstNames: ['Araba', 'Efua', 'Elsie', 'Portia', 'Jemima', 'Belinda'],
    lastNames: ['Arthur', 'Quansah', 'Essien', 'Annan', 'Aidoo', 'Coleman'],
    localExpressions: ['chale', 'ei', 'i dey'],
    languages: ['English', 'Fante'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Central',
    regionGroup: 'west_africa',
    city: 'Cape Coast',
    timezone: 'Africa/Accra',
    firstNames: ['Esi', 'Aba', 'Ekua', 'Bernice', 'Michelle', 'Deborah'],
    lastNames: ['Hammond', 'Sackey', 'Yankson', 'Acquah', 'Koomson', 'Bentil'],
    localExpressions: ['chale', 'ei', 'no wahala'],
    languages: ['English', 'Fante'],
  },
  {
    countryCode: 'NG',
    countryName: 'Nigeria',
    regionName: 'Lagos',
    regionGroup: 'west_africa',
    city: 'Lagos',
    timezone: 'Africa/Lagos',
    firstNames: ['Chidinma', 'Tolu', 'Adaeze', 'Funke', 'Bisola', 'Amaka', 'Temitope', 'Kemi'],
    lastNames: ['Okafor', 'Adeyemi', 'Balogun', 'Nwosu', 'Ogunleye', 'Adebayo', 'Olawale', 'Eze'],
    localExpressions: ['omo', 'abeg', 'wahala', 'sharp'],
    languages: ['English', 'Pidgin', 'Yoruba'],
  },
  {
    countryCode: 'NG',
    countryName: 'Nigeria',
    regionName: 'FCT',
    regionGroup: 'west_africa',
    city: 'Abuja',
    timezone: 'Africa/Lagos',
    firstNames: ['Zainab', 'Aisha', 'Chioma', 'Ngozi', 'Ifeoma', 'Hauwa'],
    lastNames: ['Ibrahim', 'Okonkwo', 'Musa', 'Chukwu', 'Usman', 'Obi'],
    localExpressions: ['omo', 'abeg', 'no stress'],
    languages: ['English', 'Pidgin'],
  },
  {
    countryCode: 'NG',
    countryName: 'Nigeria',
    regionName: 'Rivers',
    regionGroup: 'west_africa',
    city: 'Port Harcourt',
    timezone: 'Africa/Lagos',
    firstNames: ['Precious', 'Nneka', 'Tamara', 'Sade', 'Chisom', 'Blessing'],
    lastNames: ['Wike', 'Amadi', 'Onyeka', 'Briggs', 'Nwachukwu', 'Peterside'],
    localExpressions: ['omo', 'wahala', 'sharp'],
    languages: ['English', 'Pidgin'],
  },
  {
    countryCode: 'KE',
    countryName: 'Kenya',
    regionName: 'Nairobi County',
    regionGroup: 'east_africa',
    city: 'Nairobi',
    timezone: 'Africa/Nairobi',
    firstNames: ['Wanjiku', 'Njeri', 'Achieng', 'Wambui', 'Muthoni', 'Akinyi'],
    lastNames: ['Kariuki', 'Ochieng', 'Kimani', 'Mutua', 'Maina', 'Karanja'],
    localExpressions: ['sasa', 'poa', 'niko', 'sawa'],
    languages: ['English', 'Swahili'],
  },
  {
    countryCode: 'KE',
    countryName: 'Kenya',
    regionName: 'Mombasa County',
    regionGroup: 'east_africa',
    city: 'Mombasa',
    timezone: 'Africa/Nairobi',
    firstNames: ['Zawadi', 'Amani', 'Halima', 'Fatuma', 'Mwende', 'Faith'],
    lastNames: ['Hassan', 'Juma', 'Bakari', 'Odhiambo', 'Mwacharo', 'Salim'],
    localExpressions: ['sasa', 'poa', 'niko'],
    languages: ['English', 'Swahili'],
  },
  {
    countryCode: 'ZA',
    countryName: 'South Africa',
    regionName: 'Gauteng',
    regionGroup: 'southern_africa',
    city: 'Johannesburg',
    timezone: 'Africa/Johannesburg',
    firstNames: ['Thandi', 'Lerato', 'Naledi', 'Palesa', 'Karabo', 'Zinhle'],
    lastNames: ['Nkosi', 'Dlamini', 'Mokoena', 'Mahlangu', 'Khumalo', 'Molefe'],
    localExpressions: ['sharp', 'eish', 'lekker'],
    languages: ['English', 'Zulu'],
  },
  {
    countryCode: 'ZA',
    countryName: 'South Africa',
    regionName: 'Western Cape',
    regionGroup: 'southern_africa',
    city: 'Cape Town',
    timezone: 'Africa/Johannesburg',
    firstNames: ['Ayanda', 'Lindiwe', 'Nomvula', 'Zanele', 'Buhle', 'Siphokazi'],
    lastNames: ['Ndlovu', 'Maseko', 'Sithole', 'Zulu', 'Mthembu', 'Radebe'],
    localExpressions: ['sharp', 'eish', 'no stress'],
    languages: ['English', 'Xhosa'],
  },
  {
    countryCode: 'ZA',
    countryName: 'South Africa',
    regionName: 'Gauteng',
    regionGroup: 'southern_africa',
    city: 'Pretoria',
    timezone: 'Africa/Johannesburg',
    firstNames: ['Thandeka', 'Mpho', 'Lesedi', 'Boitumelo', 'Kgomotso'],
    lastNames: ['Modise', 'Tshabalala', 'Mabaso', 'Chauke', 'Ngcobo'],
    localExpressions: ['sharp', 'eish', 'ja'],
    languages: ['English', 'Sotho'],
  },
  {
    countryCode: 'CM',
    countryName: 'Cameroon',
    regionName: 'Littoral',
    regionGroup: 'central_africa',
    city: 'Douala',
    timezone: 'Africa/Douala',
    firstNames: ['Nadine', 'Sandrine', 'Mireille', 'Estelle', 'Clarisse'],
    lastNames: ['Mbarga', 'Nkomo', 'Eto', 'Tchoupo', 'Kamga'],
    localExpressions: ['how far', 'no wahala', 'for real'],
    languages: ['English', 'French'],
  },
  {
    countryCode: 'CM',
    countryName: 'Cameroon',
    regionName: 'Centre',
    regionGroup: 'central_africa',
    city: 'Yaoundé',
    timezone: 'Africa/Douala',
    firstNames: ['Aline', 'Chantal', 'Vanessa', 'Carine', 'Raissa'],
    lastNames: ['Atangana', 'Fouda', 'Ndi', 'Biya', 'Abega'],
    localExpressions: ['how far', 'no stress', 'honestly'],
    languages: ['French', 'English'],
  },
  {
    countryCode: 'UG',
    countryName: 'Uganda',
    regionName: 'Central Region',
    regionGroup: 'east_africa',
    city: 'Kampala',
    timezone: 'Africa/Kampala',
    firstNames: ['Nakato', 'Winnie', 'Phiona', 'Namono', 'prossy', 'Brenda'],
    lastNames: ['Mukasa', 'Kato', 'Ssemwogerere', 'Okello', 'Namukasa', 'Bukenya'],
    localExpressions: ['honestly', 'for real', 'sawa'],
    languages: ['English', 'Luganda'],
  },
  {
    countryCode: 'TZ',
    countryName: 'Tanzania',
    regionName: 'Dar es Salaam',
    regionGroup: 'east_africa',
    city: 'Dar es Salaam',
    timezone: 'Africa/Dar_es_Salaam',
    firstNames: ['Amina', 'Neema', 'Rehema', 'Zuhura', 'Mariam'],
    lastNames: ['Mwangi', 'Juma', 'Khamis', 'Moshi', 'Shabani'],
    localExpressions: ['mambo', 'poa', 'sawa'],
    languages: ['English', 'Swahili'],
  },
  {
    countryCode: 'RW',
    countryName: 'Rwanda',
    regionName: 'Kigali',
    regionGroup: 'east_africa',
    city: 'Kigali',
    timezone: 'Africa/Kigali',
    firstNames: ['Keza', 'Diane', 'Aline', 'Sandrine', 'Divine'],
    lastNames: ['Uwimana', 'Mugisha', 'Niyonzima', 'Habimana', 'Mutesi'],
    localExpressions: ['amakuru', 'honestly', 'haha'],
    languages: ['English', 'Kinyarwanda', 'French'],
  },
  {
    countryCode: 'ZM',
    countryName: 'Zambia',
    regionName: 'Lusaka',
    regionGroup: 'southern_africa',
    city: 'Lusaka',
    timezone: 'Africa/Lusaka',
    firstNames: ['Mutinta', 'Chanda', 'Mwamba', 'Thandiwe', 'Natasha'],
    lastNames: ['Phiri', 'Banda', 'Mulenga', 'Tembo', 'Zimba'],
    localExpressions: ['sharp', 'honestly', 'for real'],
    languages: ['English'],
  },
  {
    countryCode: 'SN',
    countryName: 'Senegal',
    regionName: 'Dakar',
    regionGroup: 'west_africa',
    city: 'Dakar',
    timezone: 'Africa/Dakar',
    firstNames: ['Binta', 'Aminata', 'Fatou', 'Khady', 'Awa'],
    lastNames: ['Diop', 'Ndiaye', 'Fall', 'Sall', 'Ba'],
    localExpressions: ['honestly', 'for real', 'haha'],
    languages: ['French', 'English', 'Wolof'],
  },
];

const WHITE_MEN_LOCALES: CityLocale[] = [
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'New York',
    regionGroup: 'north_america',
    city: 'New York',
    timezone: 'America/New_York',
    firstNames: ['Mark', 'David', 'Richard', 'Michael', 'Daniel', 'Jonathan'],
    lastNames: ['Keller', 'Vance', 'Sullivan', 'Mercer', 'Callahan', 'Bennett'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Texas',
    regionGroup: 'north_america',
    city: 'Dallas',
    timezone: 'America/Chicago',
    firstNames: ['Robert', 'Paul', 'Andrew', 'Christopher', 'Scott', 'Brian'],
    lastNames: ['Dawson', 'Caldwell', 'Mitchell', 'Parker', 'Hayes', 'Grant'],
    localExpressions: ['sounds good', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'California',
    regionGroup: 'north_america',
    city: 'San Diego',
    timezone: 'America/Los_Angeles',
    firstNames: ['James', 'Thomas', 'Matthew', 'Greg', 'Eric', 'Kevin'],
    lastNames: ['Reynolds', 'Carter', 'Brooks', 'Lawson', 'Porter', 'Sutton'],
    localExpressions: ['no worries', 'for sure', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Illinois',
    regionGroup: 'north_america',
    city: 'Chicago',
    timezone: 'America/Chicago',
    firstNames: ['Martin', 'Patrick', 'Stephen', 'Jeff', 'Peter', 'Timothy'],
    lastNames: ['Novak', 'Brennan', 'Walsh', 'Gallagher', 'Miller', 'Kowalski'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Florida',
    regionGroup: 'north_america',
    city: 'Miami',
    timezone: 'America/New_York',
    firstNames: ['David', 'Anthony', 'Steven', 'Craig', 'Adam', 'Nick'],
    lastNames: ['Sterling', 'Monroe', 'Vargas', 'Delgado', 'Snyder', 'Collins'],
    localExpressions: ['sounds good', 'honestly', 'haha'],
    languages: ['English', 'Spanish'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Georgia',
    regionGroup: 'north_america',
    city: 'Atlanta',
    timezone: 'America/New_York',
    firstNames: ['Andrew', 'William', 'Jason', 'Brad', 'Ryan', 'Keith'],
    lastNames: ['Turner', 'Graham', 'Hunter', 'Benson', 'Morrison', 'Reed'],
    localExpressions: ['for sure', 'honestly', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'London',
    timezone: 'Europe/London',
    firstNames: ['Richard', 'James', 'Oliver', 'Simon', 'Edward', 'Alistair'],
    lastNames: ['Whitmore', 'Aldridge', 'Pemberton', 'Fletcher', 'Sinclair', 'Hartley'],
    localExpressions: ['cheers', 'fair enough', 'proper'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'Bristol',
    timezone: 'Europe/London',
    firstNames: ['Paul', 'Graham', 'Ian', 'Neil', 'Gareth', 'Tom'],
    lastNames: ['Ashford', 'Langley', 'Barton', 'Holden', 'Tate', 'Booth'],
    localExpressions: ['cheers', 'fair enough', 'mate'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'Leeds',
    timezone: 'Europe/London',
    firstNames: ['Mark', 'Chris', 'Darren', 'Stuart', 'Philip', 'Ben'],
    lastNames: ['Bradshaw', 'Barlow', 'Chadwick', 'Hargreaves', 'Pearson', 'Ward'],
    localExpressions: ['cheers', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'Scotland',
    regionGroup: 'europe',
    city: 'Glasgow',
    timezone: 'Europe/London',
    firstNames: ['Callum', 'Gordon', 'Duncan', 'Ross', 'Fraser', 'Craig'],
    lastNames: ['MacLeod', 'Campbell', 'Stewart', 'Murray', 'Robertson', 'Reid'],
    localExpressions: ['cheers', 'fair enough', 'grand'],
    languages: ['English'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'Ontario',
    regionGroup: 'north_america',
    city: 'Toronto',
    timezone: 'America/Toronto',
    firstNames: ['Robert', 'Daniel', 'Trevor', 'Colin', 'Derek', 'Sean'],
    lastNames: ['MacDonald', 'Bouchard', 'Kerr', 'Weston', 'McAllister', 'Tremblay'],
    localExpressions: ['no worries', 'for sure', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'Alberta',
    regionGroup: 'north_america',
    city: 'Calgary',
    timezone: 'America/Edmonton',
    firstNames: ['Brent', 'Kyle', 'dean', 'Shane', 'Grant', 'Todd'],
    lastNames: ['Anderson', 'Hanson', 'Sorensen', 'McIntyre', 'Ross', 'Cameron'],
    localExpressions: ['no worries', 'sounds good', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'British Columbia',
    regionGroup: 'north_america',
    city: 'Vancouver',
    timezone: 'America/Vancouver',
    firstNames: ['Peter', 'Nathan', 'Owen', 'Cameron', 'Bruce', 'Luke'],
    lastNames: ['Fraser', 'Gauthier', 'Douglas', 'Bell', 'Wallace', 'Scott'],
    localExpressions: ['no worries', 'fair enough', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    regionName: 'New South Wales',
    regionGroup: 'oceania',
    city: 'Sydney',
    timezone: 'Australia/Sydney',
    firstNames: ['Andrew', 'Lachlan', 'Brett', 'hamish', 'Sam', 'Tim'],
    lastNames: ['Henderson', 'Kemp', 'Byrne', 'Nolan', 'Carroll', 'McCarthy'],
    localExpressions: ['no worries', 'cheers', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    regionName: 'Queensland',
    regionGroup: 'oceania',
    city: 'Brisbane',
    timezone: 'Australia/Brisbane',
    firstNames: ['Greg', 'Dean', 'Nathan', 'Wayne', 'Luke', 'Shane'],
    lastNames: ['O’Connor', 'Kelly', 'Murphy', 'Ryan', 'Doyle', 'Walsh'],
    localExpressions: ['no worries', 'keen', 'cheers'],
    languages: ['English'],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    regionName: 'Western Australia',
    regionGroup: 'oceania',
    city: 'Perth',
    timezone: 'Australia/Perth',
    firstNames: ['Scott', 'Matt', 'Adam', 'Callum', 'Brad', 'Ben'],
    lastNames: ['Baxter', 'Hughes', 'Clarke', 'Evans', 'Wright', 'Mason'],
    localExpressions: ['no worries', 'cheers', 'haha'],
    languages: ['English'],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    regionName: 'Hamburg',
    regionGroup: 'europe',
    city: 'Hamburg',
    timezone: 'Europe/Berlin',
    firstNames: ['Stefan', 'Thomas', 'Jan', 'Matthias', 'Christian', 'Markus'],
    lastNames: ['Weber', 'Hoffmann', 'Richter', 'Schäfer', 'Krüger', 'Neumann'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['German', 'English'],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    regionName: 'Bavaria',
    regionGroup: 'europe',
    city: 'Munich',
    timezone: 'Europe/Berlin',
    firstNames: ['Martin', 'Andreas', 'Lukas', 'Florian', 'Tobias', 'Michael'],
    lastNames: ['Bauer', 'Wagner', 'Hartmann', 'Lange', 'Lehmann', 'Krause'],
    localExpressions: ['honestly', 'fair', 'haha'],
    languages: ['German', 'English'],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    regionName: 'Hesse',
    regionGroup: 'europe',
    city: 'Frankfurt',
    timezone: 'Europe/Berlin',
    firstNames: ['Frank', 'Oliver', 'Holger', 'Dirk', 'Sebastian', 'Jürgen'],
    lastNames: ['Klein', 'Wolf', 'Schröder', 'Braun', 'Zimmermann', 'Koch'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['German', 'English'],
  },
  {
    countryCode: 'CH',
    countryName: 'Switzerland',
    regionName: 'Zurich',
    regionGroup: 'europe',
    city: 'Zurich',
    timezone: 'Europe/Zurich',
    firstNames: ['Lukas', 'Marc', 'Daniel', 'Reto', 'Fabian', 'Patrick'],
    lastNames: ['Meier', 'Keller', 'Schmid', 'Brunner', 'Huber', 'Steiner'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['German', 'English', 'French'],
  },
  {
    countryCode: 'FR',
    countryName: 'France',
    regionName: 'Île-de-France',
    regionGroup: 'europe',
    city: 'Paris',
    timezone: 'Europe/Paris',
    firstNames: ['Laurent', 'Nicolas', 'Julien', 'Philippe', 'Olivier', 'Antoine'],
    lastNames: ['Laurent', 'Moreau', 'Lefèvre', 'Fontaine', 'Mercier', 'Chevalier'],
    localExpressions: ['honestly', 'fair enough', 'haha'],
    languages: ['French', 'English'],
  },
  {
    countryCode: 'ES',
    countryName: 'Spain',
    regionName: 'Community of Madrid',
    regionGroup: 'europe',
    city: 'Madrid',
    timezone: 'Europe/Madrid',
    firstNames: ['Javier', 'Carlos', 'Miguel', 'Alejandro', 'Sergio', 'Fernando'],
    lastNames: ['Navarro', 'Serrano', 'Molina', 'Vega', 'Castillo', 'Ortega'],
    localExpressions: ['honestly', 'sounds good', 'haha'],
    languages: ['Spanish', 'English'],
  },
  {
    countryCode: 'IT',
    countryName: 'Italy',
    regionName: 'Lombardy',
    regionGroup: 'europe',
    city: 'Milan',
    timezone: 'Europe/Rome',
    firstNames: ['Matteo', 'Marco', 'Luca', 'Alessandro', 'Andrea', 'Lorenzo'],
    lastNames: ['Conti', 'Moretti', 'Ferrara', 'Marchetti', 'Bellini', 'Lombardi'],
    localExpressions: ['honestly', 'haha', 'nice'],
    languages: ['Italian', 'English'],
  },
  {
    countryCode: 'NO',
    countryName: 'Norway',
    regionName: 'Oslo',
    regionGroup: 'europe',
    city: 'Oslo',
    timezone: 'Europe/Oslo',
    firstNames: ['Henrik', 'Anders', 'Erik', 'Kristian', 'Jonas', 'Martin'],
    lastNames: ['Hansen', 'Johansen', 'Olsen', 'Larsen', 'Solberg', 'Berg'],
    localExpressions: ['fair enough', 'honestly', 'haha'],
    languages: ['Norwegian', 'English'],
  },
];

const BLACK_MEN_LOCALES: CityLocale[] = [
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Greater Accra',
    regionGroup: 'west_africa',
    city: 'Accra',
    timezone: 'Africa/Accra',
    firstNames: ['Kwame', 'Kofi', 'Yaw', 'Kojo', 'Kwesi', 'Nii'],
    lastNames: ['Mensah', 'Boateng', 'Osei', 'Appiah', 'Tetteh', 'Asante'],
    localExpressions: ['chale', 'i dey', 'no wahala', 'herh'],
    languages: ['English', 'Twi'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Ashanti',
    regionGroup: 'west_africa',
    city: 'Kumasi',
    timezone: 'Africa/Accra',
    firstNames: ['Kwadwo', 'Kwabena', 'Nana', 'Fiifi', 'Kelvin', 'Bright'],
    lastNames: ['Owusu', 'Opoku', 'Agyemang', 'Antwi', 'Darko', 'Bonsu'],
    localExpressions: ['chale', 'ei', 'i dey'],
    languages: ['English', 'Twi'],
  },
  {
    countryCode: 'GH',
    countryName: 'Ghana',
    regionName: 'Greater Accra',
    regionGroup: 'west_africa',
    city: 'Tema',
    timezone: 'Africa/Accra',
    firstNames: ['Ekow', 'Selorm', 'Edem', 'Kobby', 'Elorm', 'Prince'],
    lastNames: ['Quaye', 'Lamptey', 'Nartey', 'Addo', 'Adjei', 'Klutse'],
    localExpressions: ['chale', 'no wahala', 'i dey'],
    languages: ['English', 'Twi'],
  },
  {
    countryCode: 'NG',
    countryName: 'Nigeria',
    regionName: 'Lagos',
    regionGroup: 'west_africa',
    city: 'Lagos',
    timezone: 'Africa/Lagos',
    firstNames: ['Tunde', 'Chidi', 'Femi', 'Seyi', 'Tobi', 'Emeka'],
    lastNames: ['Adeyemi', 'Okafor', 'Balogun', 'Ogunleye', 'Adebayo', 'Nwosu'],
    localExpressions: ['omo', 'abeg', 'sharp', 'wahala'],
    languages: ['English', 'Pidgin', 'Yoruba'],
  },
  {
    countryCode: 'NG',
    countryName: 'Nigeria',
    regionName: 'FCT',
    regionGroup: 'west_africa',
    city: 'Abuja',
    timezone: 'Africa/Lagos',
    firstNames: ['Ikenna', 'Obinna', 'Damilola', 'Uche', 'Ibrahim', 'Kunle'],
    lastNames: ['Okonkwo', 'Eze', 'Chukwu', 'Musa', 'Obi', 'Olawale'],
    localExpressions: ['omo', 'sharp', 'no stress'],
    languages: ['English', 'Pidgin'],
  },
  {
    countryCode: 'KE',
    countryName: 'Kenya',
    regionName: 'Nairobi County',
    regionGroup: 'east_africa',
    city: 'Nairobi',
    timezone: 'Africa/Nairobi',
    firstNames: ['Brian', 'Kamau', 'Kevin', 'Otieno', 'Mwangi', 'Juma'],
    lastNames: ['Kariuki', 'Ochieng', 'Kimani', 'Mutua', 'Maina', 'Karanja'],
    localExpressions: ['sasa', 'poa', 'niko'],
    languages: ['English', 'Swahili'],
  },
  {
    countryCode: 'ZA',
    countryName: 'South Africa',
    regionName: 'Gauteng',
    regionGroup: 'southern_africa',
    city: 'Johannesburg',
    timezone: 'Africa/Johannesburg',
    firstNames: ['Sipho', 'Thabo', 'Kabelo', 'Bongani', 'Mpho', 'Lwazi'],
    lastNames: ['Nkosi', 'Dlamini', 'Khumalo', 'Mokoena', 'Zulu', 'Molefe'],
    localExpressions: ['sharp', 'eish', 'lekker'],
    languages: ['English', 'Zulu'],
  },
  {
    countryCode: 'ZA',
    countryName: 'South Africa',
    regionName: 'Western Cape',
    regionGroup: 'southern_africa',
    city: 'Cape Town',
    timezone: 'Africa/Johannesburg',
    firstNames: ['Siya', 'Themba', 'Lunga', 'Tshepo', 'Kagiso'],
    lastNames: ['Ndlovu', 'Sithole', 'Maseko', 'Mahlangu', 'Mthembu'],
    localExpressions: ['sharp', 'eish', 'no stress'],
    languages: ['English', 'Xhosa'],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regionName: 'England',
    regionGroup: 'europe',
    city: 'London',
    timezone: 'Europe/London',
    firstNames: ['Marcus', 'Devon', 'Jordan', 'Elijah', 'Jamal', 'Idris'],
    lastNames: ['Williams', 'Clarke', 'Campbell', 'Mensah', 'Adeyemi', 'Brown'],
    localExpressions: ['innit', 'proper', 'peak', 'safe'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Georgia',
    regionGroup: 'north_america',
    city: 'Atlanta',
    timezone: 'America/New_York',
    firstNames: ['Malik', 'Trey', 'Darius', 'Jalen', 'Isaiah', 'Cameron'],
    lastNames: ['Jackson', 'Harris', 'Coleman', 'Brooks', 'Mitchell', 'Hayes'],
    localExpressions: ['bet', 'fr', 'lowkey'],
    languages: ['English'],
  },
  {
    countryCode: 'US',
    countryName: 'United States',
    regionName: 'Texas',
    regionGroup: 'north_america',
    city: 'Houston',
    timezone: 'America/Chicago',
    firstNames: ['Devon', 'Xavier', 'Andre', 'Marcus', 'DeShawn', 'Micah'],
    lastNames: ['Robinson', 'Washington', 'Banks', 'Reed', 'Freeman', 'Dixon'],
    localExpressions: ['bet', 'fr', 'ngl'],
    languages: ['English'],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    regionName: 'Ontario',
    regionGroup: 'north_america',
    city: 'Toronto',
    timezone: 'America/Toronto',
    firstNames: ['Jordan', 'Malik', 'Kofi', 'Tunde', 'Nathan', 'Isaiah'],
    lastNames: ['Grant', 'Campbell', 'Osei', 'Reid', 'Morgan', 'Bailey'],
    localExpressions: ['lowkey', 'fr', 'for sure'],
    languages: ['English'],
  },
  {
    countryCode: 'CM',
    countryName: 'Cameroon',
    regionName: 'Littoral',
    regionGroup: 'central_africa',
    city: 'Douala',
    timezone: 'Africa/Douala',
    firstNames: ['Brice', 'Cedric', 'Junior', 'Kevin', 'Yannick'],
    lastNames: ['Mbarga', 'Kamga', 'Nkomo', 'Tchoupo', 'Atangana'],
    localExpressions: ['how far', 'no wahala', 'sharp'],
    languages: ['English', 'French'],
  },
  {
    countryCode: 'UG',
    countryName: 'Uganda',
    regionName: 'Central Region',
    regionGroup: 'east_africa',
    city: 'Kampala',
    timezone: 'Africa/Kampala',
    firstNames: ['Ronald', 'Kato', 'Brian', 'Denis', 'Ivan'],
    lastNames: ['Mukasa', 'Okello', 'Bukenya', 'Ssemwogerere', 'Kigozi'],
    localExpressions: ['sawa', 'for real', 'honestly'],
    languages: ['English', 'Luganda'],
  },
  {
    countryCode: 'JM',
    countryName: 'Jamaica',
    regionName: 'Kingston',
    regionGroup: 'north_america',
    city: 'Kingston',
    timezone: 'America/Jamaica',
    firstNames: ['Andre', 'Damion', 'Kemar', 'Rohan', 'Dwayne'],
    lastNames: ['Campbell', 'Reid', 'Morgan', 'Francis', 'Henry'],
    localExpressions: ['wah gwaan', 'fi real', 'no problem'],
    languages: ['English'],
  },
];

const BUCKET_BLUEPRINTS: Record<CfBucketId, BucketBlueprint> = {
  'white-women': {
    gender: 'female',
    ethnicity: 'white',
    minAge: 45,
    maxAge: 55,
    mature: true,
    locales: WHITE_WOMEN_LOCALES,
    bios: [
      'Interior design, good espresso, and spontaneous weekend flights.',
      'Pilates in the morning, a crisp glass of wine in the evening.',
      'Building my own consulting practice. Big on travel, books, and easy conversation.',
      'Home cook, architecture lover, always planning the next coastal trip.',
      'Good coffee, long walks, and people who actually know how to hold a conversation.',
      'Art galleries, farmers markets, and quiet Sunday dinners with friends.',
      'Run my own studio during the week, escape to the coast whenever I can.',
      'Partial to dry humor, well-made cappuccinos, and passport stamps.',
      'Books, boutique hotels, Pilates, and trying new neighborhood bistros.',
      'Marketing director by day, avid traveler and amateur chef on weekends.',
    ],
    jobs: [
      'Interior Designer',
      'Brand Strategist',
      'Real Estate Advisor',
      'Clinical Psychologist',
      'Boutique Hotel Manager',
      'Art Director',
      'Corporate Attorney',
      'Wealth Advisor',
      'Publishing Editor',
      'Operations Director',
      'Wellness Studio Owner',
      'Executive Recruiter',
    ],
    hobbies: [
      'Pilates, cooking, travel',
      'Wine tasting, reading, design',
      'Coastal walks, coffee shops, books',
      'Yoga, gardening, dinner parties',
      'Architecture, museums, weekend trips',
      'Cycling, podcasts, baking',
    ],
    hubPools: [
      ['Travel', 'Foodies', 'Arts', 'Fitness'],
      ['Business', 'Travel', 'Luxury', 'Foodies'],
      ['Arts', 'Cinema', 'Travel', 'Creatives'],
      ['Fitness', 'Foodies', 'Travel', 'Entrepreneurship'],
    ],
    intents: ['Meaningful Chats', 'New Friends', 'Dating & Connection', 'Travel Buddies'],
    vibes: ['Warm & Grounded', 'Witty & Relaxed', 'Curious & Classy', 'Calm Energy'],
    prompts: [
      ['My ideal Sunday looks like', 'Slow coffee, a long walk, and cooking something good with music on.'],
      ['A simple pleasure I never skip', 'Fresh flowers on the table and a great espresso in the morning.'],
      ['Best way to win me over', 'Good conversation, zero games, and knowing a solid dinner spot.'],
    ],
    activeHours: [
      [7, 22],
      [7, 23],
      [8, 23],
      [8, 22],
    ],
  },
  'black-girls': {
    gender: 'female',
    ethnicity: 'black',
    minAge: 20,
    maxAge: 30,
    mature: false,
    locales: BLACK_GIRLS_LOCALES,
    bios: [
      'brunch, skincare, afrobeats and soft life energy',
      'fashion lover, good food and even better playlists',
      'studying, creating content and romanticizing everyday life',
      'iced lattes, weekend outings and genuine vibes only',
      'here for real convos, good laughs and new friends',
      'afrobeats on repeat, passport ready, always down for good food',
      'creative soul, big on style, travel and peaceful energy',
      'working hard during the week, outside on sundays',
      'makeup, brunch dates, late night talks and good music',
      'just good energy, cute outfits and spontaneous food runs',
    ],
    jobs: [
      'Content Creator',
      'Fashion Stylist',
      'University Student',
      'UX Designer',
      'Digital Marketer',
      'Makeup Artist',
      'Pharmacist',
      'Brand Manager',
      'Event Planner',
      'Software Analyst',
      'Nurse',
      'Boutique Owner',
    ],
    hobbies: [
      'Fashion, brunch, Afrobeats',
      'Skincare, travel, photography',
      'Food spots, music, gym',
      'Movies, shopping, dancing',
      'Content creation, reading, coffee',
      'Beach trips, playlists, baking',
    ],
    hubPools: [
      ['Fashion', 'Foodies', 'Creatives', 'Travel'],
      ['Nightlife', 'Fashion', 'Foodies', 'Fitness'],
      ['Creatives', 'Travel', 'Cinema', 'Fashion'],
      ['Foodies', 'Travel', 'Fitness', 'Astrology'],
    ],
    intents: ['New Friends', 'Dating & Vibes', 'Fun Chats', 'Global Friends'],
    vibes: ['Playful & Warm', 'Soft Life', 'Witty & Chill', 'Good Energy'],
    prompts: [
      ['My weekend vibe', 'Good brunch, loud Afrobeats in the car, and zero stress.'],
      ['Way to make my day', 'Good food and actually being funny over text.'],
      ['Currently obsessed with', 'Skincare routines, iced coffee, and planning my next trip.'],
    ],
    activeHours: [
      [8, 23],
      [9, 0],
      [9, 1],
      [10, 1],
    ],
  },
  'white-men': {
    gender: 'male',
    ethnicity: 'white',
    minAge: 40,
    maxAge: 60,
    mature: true,
    locales: WHITE_MEN_LOCALES,
    bios: [
      'Consulting, strong espresso, and early morning cycling.',
      'Architect who still enjoys good classic rock, grilling, and coastal drives.',
      'Work hard, travel often, and appreciate straightforward people.',
      'Investing, weekend golf, decent wine, and learning to cook better.',
      'Out on the water whenever weather allows. Always up for good banter.',
      'Tech founder turned advisor. Books, gym, espresso, and Europe trips.',
      'Engineering background, big on travel, live music, and solid food.',
      'Simple life: morning workout, good coffee, good company.',
      'Real estate, sailing, classic vinyl, and exploring new cities.',
      'Enjoy good conversation, outdoor weekends, and cooking on the grill.',
    ],
    jobs: [
      'Management Consultant',
      'Principal Architect',
      'Portfolio Manager',
      'Commercial Pilot',
      'Civil Engineer',
      'Managing Director',
      'Real Estate Developer',
      'Surgeon',
      'Tech Advisor',
      'Business Owner',
      'Maritime Broker',
      'Corporate Lawyer',
    ],
    hobbies: [
      'Golf, cycling, espresso',
      'Sailing, travel, grilling',
      'Investing, classic rock, hiking',
      'Architecture, wine, running',
      'Live music, cooking, podcasts',
      'Tennis, boating, road trips',
    ],
    hubPools: [
      ['Business', 'Travel', 'Fitness', 'Foodies'],
      ['Entrepreneurship', 'Travel', 'Luxury', 'Fitness'],
      ['Travel', 'Foodies', 'Arts', 'Business'],
      ['Fitness', 'Travel', 'Cinema', 'Business'],
    ],
    intents: ['Genuine Connection', 'Great Conversation', 'Dating', 'Travel Partners'],
    vibes: ['Grounded & Dry Wit', 'Relaxed & Direct', 'Adventurous', 'Easygoing'],
    prompts: [
      ['Best way to spend a Saturday', 'Early ride or golf round, good lunch, and grilling in the evening.'],
      ['Never without', 'A proper double espresso and a decent playlist for driving.'],
      ['Looking for', 'Someone sharp, warm, and easy to talk to.'],
    ],
    activeHours: [
      [7, 22],
      [7, 23],
      [8, 23],
      [6, 22],
    ],
  },
  'black-boys': {
    gender: 'male',
    ethnicity: 'black',
    minAge: 20,
    maxAge: 25,
    mature: false,
    locales: BLACK_MEN_LOCALES,
    bios: [
      'premier league, gym, afrobeats and building my hustle',
      'tech, sneakers, late night drives and good vibes',
      'football fan, gaming after work, always down for chill convos',
      'gym sessions, good music and figuring life out one day at a time',
      'designing, coding, afrobeats on loud, no stress',
      'just chilling, love football, sneakers and good food',
      'uni hustle, late night FIFA and weekend linkups',
      'music, fitness, good energy and real conversations',
    ],
    jobs: [
      'Software Developer',
      'University Student',
      'Graphic Designer',
      'Fitness Coach',
      'Music Producer',
      'Product Designer',
      'Data Analyst',
      'Photographer',
      'E-commerce Founder',
      'Civil Engineering Student',
    ],
    hobbies: [
      'Football, gym, Afrobeats',
      'Gaming, sneakers, late-night drives',
      'Tech, music, basketball',
      'Photography, fitness, movies',
      'FIFA, food spots, podcasts',
    ],
    hubPools: [
      ['Gaming', 'Fitness', 'Creatives', 'Fashion'],
      ['Fitness', 'Nightlife', 'Foodies', 'Travel'],
      ['Entrepreneurship', 'Gaming', 'Fitness', 'Creatives'],
      ['Fashion', 'Foodies', 'Gaming', 'Cinema'],
    ],
    intents: ['New Friends', 'Dating & Vibes', 'Chill Chats', 'Global Friends'],
    vibes: ['Laid-back & Funny', 'Ambitious & Chill', 'Playful Energy', 'Easygoing'],
    prompts: [
      ['My weekend routine', 'Premier League match, gym session, then finding good food.'],
      ['Unpopular opinion', 'Late-night drives with the right playlist beat clubs every time.'],
      ['Fastest way to be friends', 'Good humor and solid music taste.'],
    ],
    activeHours: [
      [9, 1],
      [10, 1],
      [8, 23],
      [9, 0],
    ],
  },
  'black-men': {
    // Alias blueprint identical to `black-boys` (Adult 20–25 Black Men)
    gender: 'male',
    ethnicity: 'black',
    minAge: 20,
    maxAge: 25,
    mature: false,
    locales: BLACK_MEN_LOCALES,
    bios: [
      'premier league, gym, afrobeats and building my hustle',
      'tech, sneakers, late night drives and good vibes',
      'football fan, gaming after work, always down for chill convos',
      'gym sessions, good music and figuring life out one day at a time',
      'designing, coding, afrobeats on loud, no stress',
      'just chilling, love football, sneakers and good food',
    ],
    jobs: [
      'Software Developer',
      'University Student',
      'Graphic Designer',
      'Fitness Coach',
      'Music Producer',
      'Product Designer',
      'Data Analyst',
      'Photographer',
    ],
    hobbies: [
      'Football, gym, Afrobeats',
      'Gaming, sneakers, late-night drives',
      'Tech, music, basketball',
      'Photography, fitness, movies',
    ],
    hubPools: [
      ['Gaming', 'Fitness', 'Creatives', 'Fashion'],
      ['Fitness', 'Nightlife', 'Foodies', 'Travel'],
      ['Entrepreneurship', 'Gaming', 'Fitness', 'Creatives'],
    ],
    intents: ['New Friends', 'Dating & Vibes', 'Chill Chats', 'Global Friends'],
    vibes: ['Laid-back & Funny', 'Ambitious & Chill', 'Playful Energy', 'Easygoing'],
    prompts: [
      ['My weekend routine', 'Premier League match, gym session, then finding good food.'],
      ['Unpopular opinion', 'Late-night drives with the right playlist beat clubs every time.'],
      ['Fastest way to be friends', 'Good humor and solid music taste.'],
    ],
    activeHours: [
      [9, 1],
      [10, 1],
      [8, 23],
      [9, 0],
    ],
  },
};

const ZODIACS = [
  'Aries',
  'Taurus',
  'Gemini',
  'Cancer',
  'Leo',
  'Virgo',
  'Libra',
  'Scorpio',
  'Sagittarius',
  'Capricorn',
  'Aquarius',
  'Pisces',
];

const EDUCATIONS_MATURE = [
  "Master's Degree",
  "Bachelor's Degree",
  'MBA',
  'Graduate Degree',
  'Professional Certification',
];

const EDUCATIONS_YOUNG = [
  'In University',
  "Bachelor's Degree",
  'College Grad',
  'Creative Academy',
  'Tech Bootcamp',
];

function sha256Int(input: string, byteOffset = 0): number {
  const hash = crypto.createHash('sha256').update(input).digest();
  return hash.readUInt32BE(byteOffset % (hash.length - 4));
}

function capitalizeWord(w: string): string {
  if (!w) return '';
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export function encodeStorageObjectPath(objectName: string): string {
  return objectName
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function buildPublicBucketImageUrl(
  supabaseUrl: string,
  bucketId: string,
  objectName: string
): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  return `${base}/storage/v1/object/public/${encodeURIComponent(bucketId)}/${encodeStorageObjectPath(objectName)}`;
}

export function isValidImageObjectName(name: string): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed) return false;
  if (trimmed.endsWith('/')) return false;
  const base = trimmed.split('/').pop() || '';
  if (!base || base.startsWith('.') || base === '.emptyFolderPlaceholder') return false;
  return IMAGE_EXT_RE.test(base);
}

/**
 * Compute an exact ISO date-of-birth YYYY-MM-DD guaranteed to evaluate to `targetAge`
 * right now (using UTC year/month/day comparison identical to `calcAge` in `lib/ageTier.ts`).
 */
export function computeExactDobForAge(targetAge: number, seedStr: string, now = new Date()): string {
  const month = 1 + (sha256Int(`${seedStr}:m`, 0) % 12);
  const day = 1 + (sha256Int(`${seedStr}:d`, 4) % 28);
  const nowYear = now.getUTCFullYear();
  const nowMonth = now.getUTCMonth() + 1;
  const nowDay = now.getUTCDate();
  const hadBirthday = month < nowMonth || (month === nowMonth && day <= nowDay);
  const birthYear = hadBirthday ? nowYear - targetAge : nowYear - targetAge - 1;
  return `${birthYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface GeneratedBucketPersona {
  seedKey: string;
  bucketId: CfBucketId;
  objectName: string;
  slug: string;
  email: string;
  fullName: string;
  firstName: string;
  lastName: string;
  username: string;
  gender: 'female' | 'male';
  ethnicity: 'white' | 'black';
  age: number;
  dob: string;
  countryCode: string;
  countryName: string;
  regionName: string;
  regionGroup: string;
  city: string;
  timezone: string;
  activeStartHour: number;
  activeEndHour: number;
  isPremium: boolean;
  isFaceVerified: boolean;
  isOnline: boolean;
  avatarUrl: string;
  bio: string;
  jobTitle: string;
  hobbies: string;
  interests: string[];
  hubs: string[];
  intent: string;
  lookingFor: string;
  vibe: string;
  zodiac: string;
  education: string;
  communicationStyle: string;
  prompts: Array<[string, string]>;
  voiceProfile: VoiceProfile;
}

export function buildCfBucketPersona(opts: {
  bucketId: CfBucketId;
  objectName: string;
  index: number;
  supabaseUrl: string;
  now?: Date;
}): GeneratedBucketPersona {
  const { bucketId, objectName, index, supabaseUrl } = opts;
  const now = opts.now ?? new Date();
  const bp = BUCKET_BLUEPRINTS[bucketId];
  const seedKey = `cfbucket:${bucketId}:${objectName}`;
  const slug = crypto.createHash('sha256').update(seedKey).digest('hex').slice(0, 10);
  const email = `cf.${bucketId}.${slug}@cfpersonas.horpal.com`;

  const h0 = sha256Int(seedKey, 0);
  const h1 = sha256Int(seedKey, 4);
  const h2 = sha256Int(seedKey, 8);
  const h3 = sha256Int(seedKey, 12);
  const h4 = sha256Int(seedKey, 16);
  const h5 = sha256Int(seedKey, 20);

  // Spread evenly across locales using index + deterministic offset
  const locale = bp.locales[(index + (h0 % bp.locales.length)) % bp.locales.length];
  const fnIdx = (Math.floor(index / bp.locales.length) + h1) % locale.firstNames.length;
  const lnIdx = (index + h2) % locale.lastNames.length;
  const firstName = capitalizeWord(locale.firstNames[fnIdx]);
  const lastName = capitalizeWord(locale.lastNames[lnIdx]);
  const fullName = `${firstName} ${lastName}`;

  const ageSpan = bp.maxAge - bp.minAge + 1;
  const age = bp.minAge + ((index + h3) % ageSpan);
  const dob = computeExactDobForAge(age, seedKey, now);

  // Clean natural human username (NEVER contains bot/ai/cf/bucket)
  const cleanFirst = firstName.toLowerCase().replace(/[^a-z]/g, '').slice(0, 10) || 'user';
  const cleanLast = lastName.toLowerCase().replace(/[^a-z]/g, '').slice(0, 6);
  const cleanCity = locale.city.toLowerCase().replace(/[^a-z]/g, '').slice(0, 7);
  const suffixNum = String(10 + (h4 % 89));
  const usernamePatterns = [
    `${cleanFirst}_${cleanCity}${suffixNum}`,
    `${cleanFirst}.${cleanLast}${suffixNum}`,
    `${cleanFirst}${cleanLast.slice(0, 3)}_${suffixNum}`,
    `${cleanFirst}_${cleanLast.slice(0, 5)}`,
  ];
  const username = usernamePatterns[h5 % usernamePatterns.length];

  const isPremium = (index + (h0 & 1)) % 2 === 0;
  const isFaceVerified = (h1 % 10) < 6;
  const isOnline = (h2 % 4) === 0;
  const [activeStartHour, activeEndHour] = bp.activeHours[h3 % bp.activeHours.length];

  const bio = bp.bios[(index + h1) % bp.bios.length];
  const jobTitle = bp.jobs[(index + h2) % bp.jobs.length];
  const hobbies = bp.hobbies[(index + h3) % bp.hobbies.length];
  const hubs = bp.hubPools[(index + h4) % bp.hubPools.length];
  const intent = bp.intents[h0 % bp.intents.length];
  const vibe = bp.vibes[h1 % bp.vibes.length];
  const zodiac = ZODIACS[h2 % ZODIACS.length];
  const educationPool = bp.mature ? EDUCATIONS_MATURE : EDUCATIONS_YOUNG;
  const education = educationPool[h3 % educationPool.length];
  const communicationStyle = bp.mature
    ? 'Relaxed, thoughtful texter'
    : 'Short casual texts, quick laughs';

  const avatarUrl = buildPublicBucketImageUrl(supabaseUrl, bucketId, objectName);

  const voiceProfile: VoiceProfile = {
    cadence: bp.mature
      ? 'relaxed, warm grown-up texting with natural punctuation'
      : 'casual one-thumb mobile texting, mostly lowercase, brief',
    humor: bp.mature ? 'dry, warm, understated wit' : 'playful banter and light teasing',
    lowercase: !bp.mature,
    punctuation: bp.mature ? 'light normal punctuation' : 'minimal punctuation, rare periods',
    emoji_frequency: 'low',
    slang_level: bp.mature ? 'none' : 'light',
    local_expressions: locale.localExpressions,
    reply_speed_tier: h4 % 3 === 0 ? 'fast' : 'normal',
    sleep_hours: `${activeEndHour}:00-${activeStartHour}:00`,
    favorite_emojis: bp.mature ? ['😅', '👍', '❤️'] : ['😂', '😅', '😭', '❤️'],
    occupation: jobTitle,
    backstory: `${age}-year-old ${jobTitle.toLowerCase()} living in ${locale.city}, ${locale.countryName}. Into ${hobbies.toLowerCase()}.`,
    traits: bp.mature
      ? ['grounded', 'witty', 'warm', 'straightforward']
      : ['chill', 'playful', 'curious', 'real'],
    languages: locale.languages,
  };

  return {
    seedKey,
    bucketId,
    objectName,
    slug,
    email,
    fullName,
    firstName,
    lastName,
    username,
    gender: bp.gender,
    ethnicity: bp.ethnicity,
    age,
    dob,
    countryCode: locale.countryCode,
    countryName: locale.countryName,
    regionName: locale.regionName,
    regionGroup: locale.regionGroup,
    city: locale.city,
    timezone: locale.timezone,
    activeStartHour,
    activeEndHour,
    isPremium,
    isFaceVerified,
    isOnline,
    avatarUrl,
    bio,
    jobTitle,
    hobbies,
    interests: hubs,
    hubs,
    intent,
    lookingFor: intent,
    vibe,
    zodiac,
    education,
    communicationStyle,
    prompts: bp.prompts,
    voiceProfile,
  };
}

export function buildCfBucketProfileRow(userId: string, p: GeneratedBucketPersona): Record<string, any> {
  const nowIso = new Date().toISOString();
  return {
    id: userId,
    email: p.email,
    full_name: p.fullName,
    first_name: p.firstName,
    last_name: p.lastName,
    username: p.username,
    gender: p.gender,
    date_of_birth: p.dob,
    age: String(p.age),
    age_tier: 'adult',
    bio: p.bio,
    prompt_1_q: p.prompts[0]?.[0] || null,
    prompt_1_a: p.prompts[0]?.[1] || null,
    prompt_2_q: p.prompts[1]?.[0] || null,
    prompt_2_a: p.prompts[1]?.[1] || null,
    prompt_3_q: p.prompts[2]?.[0] || null,
    prompt_3_a: p.prompts[2]?.[1] || null,
    interests: p.interests,
    hubs: p.hubs,
    intent: p.intent,
    looking_for: p.lookingFor,
    vibe: p.vibe,
    zodiac_sign: p.zodiac,
    zodiac: p.zodiac,
    education_level: p.education,
    education: p.education,
    job_title: p.jobTitle,
    job: p.jobTitle,
    hobbies: p.hobbies,
    communication_style: p.communicationStyle,
    country: p.countryName,
    country_code: p.countryCode,
    country_name: p.countryName,
    region_name: p.regionName,
    city: p.city,
    location_city: p.city,
    location_country: p.countryName,
    region_group: p.regionGroup,
    location: `${p.city}, ${p.countryName}`,
    location_source: 'ip_auto',
    location_updated_at: nowIso,
    allow_location_find: true,
    has_paid_global_chat: true,
    is_paid: true,
    global_chat_paystack_ref: `cfbucket_${p.slug}`,
    onboarding_completed: true,
    has_completed_onboarding: true,
    is_face_verified: p.isFaceVerified,
    is_verified: p.isFaceVerified,
    face_verification_status: p.isFaceVerified ? 'verified' : 'unverified',
    is_premium: p.isPremium,
    is_vip: false,
    is_suspended: false,
    is_banned: false,
    plan_tier: p.isPremium ? 'premium' : 'free',
    subscription_tier: p.isPremium ? 'premium' : 'free',
    is_online: p.isOnline,
    preferred_gender: 'all',
    preferred_age_min: 18,
    preferred_age_max: 65,
    preferred_region_scope: 'worldwide',
    is_bot: true,
    persona_kind: 'cf_bucket',
    persona_bucket: p.bucketId,
    persona_ai_provider: 'cloudflare',
    persona_seed_key: p.seedKey,
    persona_is_ready: true,
    persona_ethnicity_group: p.ethnicity,
    persona_timezone: p.timezone,
    persona_active_start_hour: p.activeStartHour,
    persona_active_end_hour: p.activeEndHour,
    persona_voice_profile: p.voiceProfile,
    avatar_url: p.avatarUrl,
    profile_photos: [p.avatarUrl],
    public_images: [p.avatarUrl],
    profile_images: [p.avatarUrl],
    publicImages: [p.avatarUrl],
    last_seen_at: nowIso,
    updated_at: nowIso,
  };
}

async function listBucketImagesRecursive(
  admin: SupabaseClient,
  bucketId: string,
  prefix = ''
): Promise<string[]> {
  const results: string[] = [];
  let offset = 0;
  const pageSize = 100;

  while (true) {
    const { data, error } = await admin.storage.from(bucketId).list(prefix, {
      limit: pageSize,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error || !data || data.length === 0) break;

    for (const item of data) {
      if (!item?.name || item.name === '.emptyFolderPlaceholder') continue;
      const fullPath = prefix ? `${prefix}/${item.name}` : item.name;
      // Folders in Supabase Storage list() have id === null and metadata === null
      if (!item.id && !item.metadata) {
        const nested = await listBucketImagesRecursive(admin, bucketId, fullPath);
        results.push(...nested);
      } else if (isValidImageObjectName(fullPath)) {
        results.push(fullPath);
      }
    }

    if (data.length < pageSize) break;
    offset += pageSize;
  }

  return results;
}

export interface CfBucketSyncSummary {
  totalScanned: number;
  created: number;
  skippedExisting: number;
  errors: Array<{ bucket: string; objectName: string; error: string }>;
  perBucket: Record<
    string,
    { scanned: number; created: number; skippedExisting: number; totalInDb: number }
  >;
}

/**
 * Idempotent 1-tap sync: scans all 4+ Supabase Storage buckets (`white-women`, `black-girls`,
 * `white-men`, `black-boys`, `black-men`) and creates complete Adult `cf_bucket` Global Chat
 * personas for ONLY newly uploaded images (matching strictly by `persona_seed_key`).
 */
export async function syncCloudflareBucketPersonas(
  admin: SupabaseClient,
  opts: { supabaseUrl?: string; limitNew?: number } = {}
): Promise<CfBucketSyncSummary> {
  const supabaseUrl = (opts.supabaseUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  if (!supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not configured.');
  }

  const limitNew = Math.max(1, Math.min(opts.limitNew ?? 250, 500));

  // Load existing cf_bucket seed keys & emails so re-syncing NEVER creates duplicates
  const { data: existingRows } = await admin
    .from('profiles')
    .select('id, email, persona_seed_key, persona_bucket')
    .or('persona_kind.eq.cf_bucket,email.ilike.%@cfpersonas.horpal.com')
    .limit(5000);

  const existingSeedKeys = new Set<string>();
  const existingByEmail = new Map<string, string>();
  const existingBucketCounts: Record<string, number> = {};

  for (const row of existingRows || []) {
    if (row.persona_seed_key) existingSeedKeys.add(String(row.persona_seed_key));
    if (row.email && row.id) existingByEmail.set(String(row.email).toLowerCase(), String(row.id));
    if (row.persona_bucket) {
      const b = String(row.persona_bucket);
      existingBucketCounts[b] = (existingBucketCounts[b] || 0) + 1;
    }
  }

  // Ensure buckets are public via storage admin API (best-effort)
  const { data: allBuckets } = await admin.storage.listBuckets().catch(() => ({ data: [] as any[] }));
  const existingBucketIds = new Set((allBuckets || []).map((b: any) => String(b.id || b.name)));
  for (const b of allBuckets || []) {
    if (CF_BUCKET_SCAN_LIST.includes(b.id as CfBucketId) && b.public !== true) {
      await admin.storage.updateBucket(b.id, { public: true }).catch(() => {});
    }
  }

  const summary: CfBucketSyncSummary = {
    totalScanned: 0,
    created: 0,
    skippedExisting: 0,
    errors: [],
    perBucket: {},
  };

  let remainingQuota = limitNew;

  for (const bucketId of CF_BUCKET_SCAN_LIST) {
    if (!existingBucketIds.has(bucketId)) continue;

    const images = await listBucketImagesRecursive(admin, bucketId);
    const bucketStat = {
      scanned: images.length,
      created: 0,
      skippedExisting: 0,
      totalInDb: existingBucketCounts[bucketId] || 0,
    };
    summary.totalScanned += images.length;

    for (let i = 0; i < images.length; i++) {
      const objectName = images[i];
      const seedKey = `cfbucket:${bucketId}:${objectName}`;

      if (existingSeedKeys.has(seedKey)) {
        bucketStat.skippedExisting += 1;
        summary.skippedExisting += 1;
        continue;
      }

      if (remainingQuota <= 0) continue;

      try {
        const persona = buildCfBucketPersona({
          bucketId,
          objectName,
          index: i,
          supabaseUrl,
        });

        let userId = existingByEmail.get(persona.email.toLowerCase()) || null;
        if (!userId) {
          const password = `Hp!${crypto.randomBytes(18).toString('base64url')}9z`;
          const { data: createdAuth, error: authErr } = await admin.auth.admin.createUser({
            email: persona.email,
            password,
            email_confirm: true,
            user_metadata: {
              username: persona.username,
              full_name: persona.fullName,
              first_name: persona.firstName,
              last_name: persona.lastName,
              country: persona.countryName,
              is_bot: true,
              persona_kind: 'cf_bucket',
              persona_bucket: bucketId,
              persona_seed_key: seedKey,
            },
          });

          if (authErr || !createdAuth?.user?.id) {
            throw new Error(authErr?.message || 'Could not create auth user');
          }
          userId = createdAuth.user.id;
        }

        const profileRow = buildCfBucketProfileRow(userId, persona);
        const { error: upsertErr } = await admin
          .from('profiles')
          .upsert(profileRow, { onConflict: 'id' });

        if (upsertErr) {
          throw new Error(upsertErr.message);
        }

        existingSeedKeys.add(seedKey);
        existingByEmail.set(persona.email.toLowerCase(), userId);
        bucketStat.created += 1;
        bucketStat.totalInDb += 1;
        summary.created += 1;
        remainingQuota -= 1;
      } catch (err: any) {
        summary.errors.push({
          bucket: bucketId,
          objectName,
          error: String(err?.message || err),
        });
      }
    }

    summary.perBucket[bucketId] = bucketStat;
  }

  return summary;
}

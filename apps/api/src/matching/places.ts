// Places a posting's location line can name, for the location label
// counted by code (no AI): a country by its name, its local name or a big
// city, and regions by the countries they cover. The profile's countries
// are the names the web app offers (COUNTRIES in apps/web/src/lib/profile.ts),
// so those are the keys here. Countries the profile can't pick are listed
// too: a posting that names only them is one that doesn't fit.

// Country → the ways a location line writes it: other names, then cities.
// Matched as whole words, ignoring case and accents.
const COUNTRIES: Record<string, string[]> = {
  Poland: [
    'Polska',
    'Warsaw',
    'Warszawa',
    'Krakow',
    'Wroclaw',
    'Gdansk',
    'Poznan',
    'Lodz',
    'Katowice',
    'Szczecin',
    'Lublin',
  ],
  Germany: [
    'Deutschland',
    'Berlin',
    'Munich',
    'Muenchen',
    'Hamburg',
    'Frankfurt',
    'Cologne',
    'Koln',
    'Stuttgart',
    'Dusseldorf',
  ],
  Netherlands: [
    'The Netherlands',
    'Holland',
    'Amsterdam',
    'Rotterdam',
    'Utrecht',
    'Eindhoven',
    'The Hague',
  ],
  Spain: ['Espana', 'Madrid', 'Barcelona', 'Valencia', 'Malaga', 'Seville'],
  Portugal: ['Lisbon', 'Lisboa', 'Porto'],
  Czechia: ['Czech Republic', 'Prague', 'Praha', 'Brno'],
  Ukraine: ['Kyiv', 'Kiev', 'Lviv', 'Kharkiv', 'Odesa'],
  'United Kingdom': [
    'UK',
    'U.K.',
    'Great Britain',
    'Britain',
    'Scotland',
    'Wales',
    'London',
    'Manchester',
    'Edinburgh',
    'Cambridge',
    'Bristol',
  ],
  Ireland: ['Dublin', 'Cork'],
  France: ['Paris', 'Lyon', 'Toulouse', 'Nantes', 'Marseille'],
  Italy: ['Italia', 'Milan', 'Milano', 'Rome', 'Roma', 'Turin', 'Torino'],
  Austria: ['Osterreich', 'Vienna', 'Wien', 'Graz'],
  Switzerland: ['Schweiz', 'Suisse', 'Zurich', 'Geneva', 'Basel', 'Lausanne'],
  Belgium: ['Brussels', 'Bruxelles', 'Antwerp', 'Ghent'],
  Sweden: ['Sverige', 'Stockholm', 'Gothenburg', 'Malmo'],
  Denmark: ['Copenhagen', 'Aarhus'],
  Norway: ['Oslo', 'Bergen'],
  Finland: ['Helsinki', 'Espoo', 'Tampere'],
  Estonia: ['Tallinn', 'Tartu'],
  Latvia: ['Riga'],
  Lithuania: ['Vilnius', 'Kaunas'],
  Romania: ['Bucharest', 'Cluj', 'Cluj-Napoca', 'Iasi'],
  Bulgaria: ['Sofia', 'Plovdiv'],
  Croatia: ['Zagreb'],
  Slovakia: ['Bratislava', 'Kosice'],
  Slovenia: ['Ljubljana'],
  Hungary: ['Budapest'],
  Greece: ['Athens', 'Thessaloniki'],
  Cyprus: ['Limassol', 'Nicosia'],
  Malta: ['Valletta'],
  Luxembourg: [],
  'United States': [
    'US',
    'U.S.',
    'USA',
    'U.S.A.',
    'United States of America',
    'New York',
    'NYC',
    'San Francisco',
    'SF',
    'Bay Area',
    'Seattle',
    'Austin',
    'Boston',
    'Chicago',
    'Los Angeles',
    'Denver',
    'Atlanta',
    'Miami',
    'Washington DC',
    // More cities and the states, by name and by the codes a location
    // line writes after a city ("Foster City, CA"); not the codes that are
    // words or other countries' codes (IN, OR, DE…)
    'Washington, DC',
    'Washington D.C.',
    'Washington',
    'Bellevue',
    'Redmond',
    'Mountain View',
    'Palo Alto',
    'Menlo Park',
    'Sunnyvale',
    'San Jose',
    'San Mateo',
    'Foster City',
    'Redwood City',
    'Oakland',
    'San Diego',
    'Portland',
    'Philadelphia',
    'Pittsburgh',
    'Houston',
    'Dallas',
    'Phoenix',
    'Salt Lake City',
    'Minneapolis',
    'Detroit',
    'Nashville',
    'Raleigh',
    'Charlotte',
    'Columbus',
    'Wichita',
    'Roanoke',
    'Kansas City',
    'St. Louis',
    'Las Vegas',
    'Alabama',
    'Alaska',
    'Arizona',
    'Arkansas',
    'California',
    'Colorado',
    'Connecticut',
    'Delaware',
    'Florida',
    'Hawaii',
    'Idaho',
    'Illinois',
    'Indiana',
    'Iowa',
    'Kansas',
    'Kentucky',
    'Louisiana',
    'Maine',
    'Maryland',
    'Massachusetts',
    'Michigan',
    'Minnesota',
    'Mississippi',
    'Missouri',
    'Montana',
    'Nebraska',
    'Nevada',
    'New Hampshire',
    'New Jersey',
    'New Mexico',
    'North Carolina',
    'North Dakota',
    'Ohio',
    'Oklahoma',
    'Oregon',
    'Pennsylvania',
    'Rhode Island',
    'South Carolina',
    'South Dakota',
    'Tennessee',
    'Texas',
    'Utah',
    'Vermont',
    'Virginia',
    'West Virginia',
    'Wisconsin',
    'Wyoming',
    'AZ',
    'CA',
    'CT',
    'FL',
    'IL',
    'KS',
    'KY',
    'MI',
    'MN',
    'MO',
    'NC',
    'NJ',
    'NV',
    'NY',
    'OH',
    'SC',
    'TN',
    'TX',
    'UT',
    'VA',
    'WA',
    'WI',
    'DC',
  ],
  Canada: [
    'Toronto',
    'Vancouver',
    'Montreal',
    'Ottawa',
    'Calgary',
    'Ontario',
    'Quebec',
    'British Columbia',
    'Alberta',
  ],
  // Not offered in the profile: here so a posting naming only them is
  // "doesn't fit" rather than "unclear"
  Serbia: ['Belgrade', 'Novi Sad'],
  Turkey: ['Turkiye', 'Istanbul', 'Ankara'],
  Israel: [
    'Tel Aviv',
    'Jerusalem',
    'Herzliya',
    'Haifa',
    'Ramat Gan',
    'Petah Tikva',
  ],
  // Europe outside the EU: a job "remote in Moldova" is for people there
  Moldova: ['Chisinau'],
  'North Macedonia': ['Macedonia', 'Skopje', 'Ohrid'],
  Albania: ['Tirana', 'Tirane'],
  'Bosnia and Herzegovina': ['Bosnia', 'Sarajevo'],
  Montenegro: ['Podgorica'],
  Kosovo: ['Pristina', 'Prishtina'],
  Belarus: ['Minsk'],
  Armenia: ['Yerevan'],
  Algeria: ['Algiers'],
  Morocco: ['Casablanca', 'Rabat'],
  Tunisia: ['Tunis'],
  'United Arab Emirates': ['UAE', 'Dubai', 'Abu Dhabi'],
  India: [
    'Bangalore',
    'Bengaluru',
    'Mumbai',
    'Delhi',
    'Hyderabad',
    'Pune',
    'Chennai',
    'Gurugram',
    'Gurgaon',
    'Noida',
    'Kolkata',
  ],
  Singapore: [],
  Japan: ['Tokyo'],
  Australia: ['Sydney', 'Melbourne', 'Brisbane'],
  'New Zealand': ['Auckland', 'Wellington'],
  Brazil: ['Brasil', 'Sao Paulo', 'Rio de Janeiro'],
  Mexico: ['Mexico City', 'Guadalajara'],
  Argentina: ['Buenos Aires'],
  Colombia: ['Bogota', 'Medellin'],
  Chile: ['Santiago'],
  Philippines: ['Manila'],
  'South Korea': ['Korea', 'Seoul'],
  Indonesia: ['Jakarta'],
  'South Africa': ['Cape Town', 'Johannesburg'],
  Nigeria: ['Lagos'],
  Egypt: ['Cairo'],
  China: ['Beijing', 'Shanghai', 'Shenzhen', 'Guangzhou', 'Hangzhou'],
  'Hong Kong': [],
  Taiwan: ['Taipei'],
  Thailand: ['Bangkok'],
  Malaysia: ['Kuala Lumpur'],
  Vietnam: ['Viet Nam', 'Hanoi', 'Ho Chi Minh City'],
  Pakistan: ['Karachi', 'Lahore', 'Islamabad'],
  Bangladesh: ['Dhaka'],
  Kuwait: ['Kuwait City'],
  Qatar: ['Doha'],
  'Saudi Arabia': ['KSA', 'Riyadh', 'Jeddah'],
  Kenya: ['Nairobi'],
  Iceland: ['Reykjavik'],
};

const EU = [
  'Poland',
  'Germany',
  'Netherlands',
  'Spain',
  'Portugal',
  'Czechia',
  'Ireland',
  'France',
  'Italy',
  'Austria',
  'Belgium',
  'Sweden',
  'Denmark',
  'Finland',
  'Estonia',
  'Latvia',
  'Lithuania',
  'Romania',
  'Bulgaria',
  'Croatia',
  'Slovakia',
  'Slovenia',
  'Hungary',
  'Greece',
  'Cyprus',
  'Malta',
  'Luxembourg',
];
const EUROPE = [
  ...EU,
  'United Kingdom',
  'Switzerland',
  'Norway',
  'Ukraine',
  'Serbia',
  'Iceland',
  'Moldova',
  'North Macedonia',
  'Albania',
  'Bosnia and Herzegovina',
  'Montenegro',
  'Kosovo',
  'Belarus',
];
const MIDDLE_EAST_AFRICA = [
  'Turkey',
  'Israel',
  'United Arab Emirates',
  'Egypt',
  'South Africa',
  'Nigeria',
  'Kuwait',
  'Qatar',
  'Saudi Arabia',
  'Kenya',
  'Armenia',
  'Algeria',
  'Morocco',
  'Tunisia',
];
const AMERICAS = [
  'United States',
  'Canada',
  'Mexico',
  'Brazil',
  'Argentina',
  'Colombia',
  'Chile',
];
const APAC = [
  'India',
  'Singapore',
  'Japan',
  'Australia',
  'New Zealand',
  'Philippines',
  'South Korea',
  'Indonesia',
  'China',
  'Hong Kong',
  'Taiwan',
  'Thailand',
  'Malaysia',
  'Vietnam',
  'Pakistan',
  'Bangladesh',
];
const EVERYWHERE = Object.keys(COUNTRIES);

// Region → its spellings and the countries it covers. A time zone a posting
// asks for ("CET") counts as the region of that zone.
const REGIONS: { names: string[]; countries: string[] }[] = [
  { names: ['EU', 'European Union'], countries: EU },
  {
    names: [
      'Europe',
      'European',
      'CET',
      'CEST',
      'Central Europe',
      'Eastern Europe',
      'Western Europe',
    ],
    countries: EUROPE,
  },
  { names: ['EMEA'], countries: [...EUROPE, ...MIDDLE_EAST_AFRICA] },
  { names: ['DACH'], countries: ['Germany', 'Austria', 'Switzerland'] },
  {
    names: ['Nordics', 'Scandinavia'],
    countries: ['Sweden', 'Denmark', 'Norway', 'Finland'],
  },
  {
    names: ['Baltics', 'Baltic States', 'Baltic countries', 'Baltic region'],
    countries: ['Estonia', 'Latvia', 'Lithuania'],
  },
  { names: ['Benelux'], countries: ['Belgium', 'Netherlands', 'Luxembourg'] },
  {
    names: ['North America', 'NAMER'],
    countries: ['United States', 'Canada', 'Mexico'],
  },
  { names: ['Americas', 'AMER', 'AMERS'], countries: AMERICAS },
  {
    names: ['LATAM', 'Latin America', 'South America'],
    countries: ['Mexico', 'Brazil', 'Argentina', 'Colombia', 'Chile'],
  },
  { names: ['APAC', 'Asia', 'Asia Pacific'], countries: APAC },
  {
    names: ['Worldwide', 'Anywhere', 'Global', 'Globally', 'Any location'],
    countries: EVERYWHERE,
  },
];

// Spellings that are also ordinary words or other things when written in
// lower case: matched only as written here, in capitals ("US", not "us")
const CASE_SENSITIVE = new Set([
  'US',
  'SF',
  'UK',
  'EU',
  'UAE',
  'CET',
  'CEST',
  'DACH',
  'APAC',
  'EMEA',
  'LATAM',
  'NYC',
  'AMER',
  'AMERS',
  'NAMER',
  'KSA',
  'AZ',
  'CA',
  'CT',
  'FL',
  'IL',
  'KS',
  'KY',
  'MI',
  'MN',
  'MO',
  'NC',
  'NJ',
  'NV',
  'NY',
  'OH',
  'SC',
  'TN',
  'TX',
  'UT',
  'VA',
  'WA',
  'WI',
  'DC',
]);

// Accents off and lower case, so "Kraków", "KRAKOW" and "krakow" are one.
// Letters with no decomposition are mapped by hand: "Łódź" is "lodz".
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', ß: 'ss', đ: 'd' };
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[łøßđ]/g, (c) => LETTERS[c]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type Place = { countries: string[]; region: boolean };

// One pattern for every spelling, longest first, so "United States of
// America" wins over "America" and "Cluj-Napoca" over "Cluj"
const SPELLINGS = new Map<string, Place>();
const add = (spelling: string, place: Place) => {
  const key = CASE_SENSITIVE.has(spelling) ? spelling : fold(spelling);
  SPELLINGS.set(key, place);
};
for (const [country, others] of Object.entries(COUNTRIES)) {
  for (const s of [country, ...others])
    add(s, { countries: [country], region: false });
}
for (const { names, countries } of REGIONS) {
  for (const s of names) add(s, { countries, region: true });
}
const alternatives = [...SPELLINGS.keys()]
  .sort((a, b) => b.length - a.length)
  .map(escape)
  .join('|');
// A spelling between non-letters: "US" in "Remote (US)", not in "Austin"
const PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${alternatives})(?![\\p{L}\\p{N}])`,
  'gu',
);

// The places a location line names. Two passes over one pattern: as written
// for the capital-only spellings, then folded for the rest.
export function placesIn(raw: string): Place[] {
  const found: Place[] = [];
  for (const [text, caseSensitive] of [
    [raw, true],
    [fold(raw), false],
  ] as const) {
    for (const m of text.matchAll(PATTERN)) {
      const key = m[1];
      if (CASE_SENSITIVE.has(key) !== caseSensitive) continue;
      const place = SPELLINGS.get(key);
      if (place) found.push(place);
    }
  }
  return found;
}

export type LocationFit = 'fits' | 'no' | 'unclear';

// fits: the line names one of my countries, or a region that covers one.
// no: it names places, none of them mine. unclear: it names none ("Remote",
// an empty line, a city the list doesn't know). Null when I haven't said
// where I can work: there is nothing to compare with.
export function locationFit(
  raw: string | null,
  myCountries: string[],
): LocationFit | null {
  if (!myCountries.length) return null;
  const places = raw ? placesIn(raw) : [];
  if (!places.length) return 'unclear';
  return countriesFit(
    places.flatMap((p) => p.countries),
    myCountries,
  );
}

// The label for a list of countries a job allows (the model's reading)
export function countriesFit(
  allowed: string[],
  myCountries: string[],
): LocationFit | null {
  if (!myCountries.length) return null;
  if (!allowed.length) return 'unclear';
  const mine = new Set(myCountries);
  return allowed.some((c) => mine.has(c)) ? 'fits' : 'no';
}

export type WorkMode = 'remote' | 'hybrid' | 'office';

// The work format a posting states in its title or location line, or null
// when it says nothing. Hybrid first: "Remote or hybrid" is not fully remote.
export function workModeOf(...texts: (string | null)[]): WorkMode | null {
  const text = fold(texts.filter(Boolean).join(' '));
  if (/\bhybrid\b/.test(text)) return 'hybrid';
  if (/\b(remote|anywhere|distributed|work from home|wfh)\b/.test(text))
    return 'remote';
  if (/\b(on-?site|in[- ]office|office[- ]based|in person)\b/.test(text))
    return 'office';
  return null;
}

// src/lib/places.ts
// Turns the location text on a job posting ("New York, NY; Remote - US") into
// places with coordinates, a workplace type, and the countries a remote job is
// open to. City coordinates come from public/places.txt (GeoNames, CC BY 4.0).

import COUNTRY_NAMES from "./countries.json";
import type { Home, Place, Workplace } from "./types";

export interface City {
  name: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
  pop: number;
}

const COUNTRIES = COUNTRY_NAMES as Record<string, string>;

/** Strips accents and punctuation: "Montréal" and "montreal" match, "St. Louis" and "Saint Louis" match. */
export function norm(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bsaint\b/g, "st")
    .replace(/\bst\./g, "st")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseCities(text: string): City[] {
  const out: City[] = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [name, region, country, lat, lon, pop] = line.split("|");
    out.push({ name, region, country, lat: Number(lat), lon: Number(lon), pop: Number(pop) });
  }
  return out;
}

// Other names companies use for big cities.
const CITY_ALIASES: Record<string, string> = {
  nyc: "new york city",
  "new york": "new york city",
  manhattan: "new york city",
  brooklyn: "new york city",
  sf: "san francisco",
  "bay area": "san francisco",
  "sf bay area": "san francisco",
  "san francisco bay area": "san francisco",
  "silicon valley": "san jose",
  "washington dc": "washington",
  "washington d c": "washington",
  dc: "washington",
  bangalore: "bengaluru",
  "tel aviv yafo": "tel aviv",
  "frankfurt am main": "frankfurt am main",
  "greater london": "london",
  la: "los angeles",
  "remote us": "",
  // Local spellings of cities the list stores in English.
  lisboa: "lisbon",
  warszawa: "warsaw",
  munchen: "munich",
  koln: "cologne",
  wien: "vienna",
  praha: "prague",
  roma: "rome",
  milano: "milan",
  firenze: "florence",
  napoli: "naples",
  "den haag": "the hague",
  bruxelles: "brussels",
  brussel: "brussels",
  geneve: "geneva",
  kobenhavn: "copenhagen",
  goteborg: "gothenburg",
  "ciudad de mexico": "mexico city",
  cdmx: "mexico city",
  "sao paulo": "sao paulo",
  "new delhi": "new delhi",
  gurgaon: "gurugram",
};

// Words around a city name that are not part of it: "San Francisco HQ", "Seattle Office".
const PLACE_NOISE = /\b(hq|headquarters|offices?|locations?|campus|in-office|on-?site|metro)\b/gi;

// Country words that are not in the GeoNames country names.
const COUNTRY_ALIASES: Record<string, string> = {
  us: "US",
  usa: "US",
  "u s": "US",
  "u s a": "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  "u k": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "great britain": "GB",
  "the netherlands": "NL",
  holland: "NL",
  "south korea": "KR",
  korea: "KR",
  uae: "AE",
  "czech republic": "CZ",
  turkiye: "TR",
};

// Regions that remote jobs name, and the countries in each.
const EUROPE = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "GB", "NO", "CH", "IS"];
export const REGIONS: Record<string, string[]> = {
  europe: EUROPE,
  eu: EUROPE,
  emea: [...EUROPE, "AE", "SA", "IL", "ZA", "EG", "NG", "KE", "MA", "TR"],
  "north america": ["US", "CA", "MX"],
  americas: ["US", "CA", "MX", "BR", "AR", "CL", "CO", "PE", "UY", "CR"],
  latam: ["MX", "BR", "AR", "CL", "CO", "PE", "UY", "CR", "EC", "GT"],
  "latin america": ["MX", "BR", "AR", "CL", "CO", "PE", "UY", "CR", "EC", "GT"],
  apac: ["AU", "NZ", "SG", "JP", "KR", "IN", "HK", "TW", "PH", "MY", "ID", "TH", "VN"],
  "asia pacific": ["AU", "NZ", "SG", "JP", "KR", "IN", "HK", "TW", "PH", "MY", "ID", "TH", "VN"],
  anz: ["AU", "NZ"],
};

const COUNTRY_BY_NAME = new Map<string, string>();
for (const [code, name] of Object.entries(COUNTRIES)) COUNTRY_BY_NAME.set(norm(name), code);
for (const [name, code] of Object.entries(COUNTRY_ALIASES)) COUNTRY_BY_NAME.set(name, code);

/** "United States", "USA", "US" and "U.S." all give "US". Two-letter codes count only in upper case. */
export function countryCode(text: string): string | null {
  const raw = text.trim();
  if (/^[A-Z]{2}$/.test(raw) && COUNTRIES[raw]) return raw === "UK" ? "GB" : raw;
  return COUNTRY_BY_NAME.get(norm(raw)) ?? null;
}

export const countryName = (code: string) => COUNTRIES[code] ?? code;

export interface Geocoder {
  find(label: string): { lat: number; lon: number; country: string; city: City } | null;
  search(prefix: string, limit?: number): City[];
  /** The closest city to a point, for naming the browser's location. */
  nearest(lat: number, lon: number): City | null;
}

export function makeGeocoder(cities: City[]): Geocoder {
  const byName = new Map<string, City[]>();
  for (const city of cities) {
    const key = norm(city.name);
    const list = byName.get(key);
    if (list) list.push(city);
    else byName.set(key, [city]);
  }
  // Cities come sorted by population, so the first match is the biggest.
  const pick = (name: string, hints: string[]): City | null => {
    const key = CITY_ALIASES[name] ?? name;
    const list = key ? byName.get(key) : undefined;
    if (!list) return null;
    for (const hint of hints) {
      const h = norm(hint);
      const code = countryCode(hint);
      const match = list.find((c) => norm(c.region) === h || c.country === code || (h.length === 2 && c.region.toLowerCase() === h));
      if (match) return match;
    }
    return list[0];
  };
  return {
    find(raw) {
      const label = raw.replace(PLACE_NOISE, " ");
      const parts = label.split(/,|\s+-\s+|\(|\)/).map((p) => norm(p)).filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const city = pick(parts[i], label.split(/,|\s+-\s+|\(|\)/).slice(i + 1).map((p) => p.trim()).filter(Boolean));
        if (city) return { lat: city.lat, lon: city.lon, country: city.country, city };
      }
      return null;
    },
    nearest(lat, lon) {
      let best: City | null = null;
      let bestKm = Infinity;
      for (const city of cities) {
        // A cheap box test first: most cities are far away.
        if (Math.abs(city.lat - lat) > 2 || Math.abs(city.lon - lon) > 3) continue;
        const km = distanceKm({ lat, lon }, city);
        if (km < bestKm) [best, bestKm] = [city, km];
      }
      return best;
    },
    search(prefix, limit = 8) {
      const p = norm(prefix);
      if (p.length < 2) return [];
      const [name, ...rest] = p.split(" ").length > 1 && prefix.includes(",") ? prefix.split(",").map(norm) : [p];
      const region = rest.join(" ");
      const out: City[] = [];
      for (const city of cities) {
        if (!norm(city.name).startsWith(name)) continue;
        if (region && !norm(city.region).startsWith(region) && !city.country.toLowerCase().startsWith(region)) continue;
        out.push(city);
        if (out.length >= limit) break;
      }
      return out;
    },
  };
}

export const cityLabel = (c: City) => [c.name, c.region, c.country].filter(Boolean).join(", ");

const REMOTE = /\b(remote|anywhere|work from home|wfh|distributed|virtual|home based|home-based)\b/i;

/** US state names and their postal codes. */
export const US_STATES: Record<string, string> = {
  Alabama: "AL", Alaska: "AK", Arizona: "AZ", Arkansas: "AR", California: "CA", Colorado: "CO", Connecticut: "CT", Delaware: "DE",
  "District of Columbia": "DC", Florida: "FL", Georgia: "GA", Hawaii: "HI", Idaho: "ID", Illinois: "IL", Indiana: "IN", Iowa: "IA",
  Kansas: "KS", Kentucky: "KY", Louisiana: "LA", Maine: "ME", Maryland: "MD", Massachusetts: "MA", Michigan: "MI", Minnesota: "MN",
  Mississippi: "MS", Missouri: "MO", Montana: "MT", Nebraska: "NE", Nevada: "NV", "New Hampshire": "NH", "New Jersey": "NJ",
  "New Mexico": "NM", "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", Ohio: "OH", Oklahoma: "OK", Oregon: "OR",
  Pennsylvania: "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", Tennessee: "TN", Texas: "TX", Utah: "UT",
  Vermont: "VT", Virginia: "VA", Washington: "WA", "West Virginia": "WV", Wisconsin: "WI", Wyoming: "WY", "Puerto Rico": "PR", Guam: "GU",
};

const STATE_BY_NAME = new Map(Object.entries(US_STATES).map(([name, code]) => [norm(name), code]));
const STATE_NAMES = new RegExp(`\\b(${Object.keys(US_STATES).sort((a, b) => b.length - a.length).join("|")})\\b`, "i");

/** "Florida", "California, United States", "Southern California": a US state, or null. */
export function stateCode(label: string): string | null {
  const t = norm(label.replace(/\(.*?\)/g, " "))
    .replace(/\b(united states( of america)?|usa|us)$/, "")
    .replace(/^(central|southern|northern|eastern|western|greater|north|south|east|west)\s+/, "")
    .replace(/\s+(state|area|region)$/, "")
    .trim();
  return STATE_BY_NAME.get(t) ?? null;
}

/** The state a title ends with, like "Therapist - Missouri" or "Therapist, 1099- Central California". */
export function titleState(title: string): string | null {
  const last = title.split(/\s[-–|]\s|-\s|\(|,/).pop() ?? "";
  const m = last.match(STATE_NAMES);
  return m ? (US_STATES[Object.keys(US_STATES).find((k) => k.toLowerCase() === m[1].toLowerCase())!] ?? null) : null;
}
const HYBRID = /\bhybrid\b/i;

/** Splits "New York, NY; Remote - US | London" into its places. */
export function splitLocations(text: string): string[] {
  return text
    .split(/;|\s\|\s|\n|\s+or\s+|\s\/\s(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The countries a remote label names, like "Remote - US" or "Remote (EMEA)". Empty when it names none. */
export function remoteCountriesOf(label: string): string[] {
  const out = new Set<string>();
  const text = label.replace(REMOTE, " ").replace(HYBRID, " ");
  for (const raw of text.split(/,|\s+-\s+|\(|\)|\/|\s+&\s+|\s+and\s+/)) {
    const piece = raw.trim();
    if (!piece) continue;
    const region = REGIONS[norm(piece)];
    if (region) region.forEach((c) => out.add(c));
    const code = countryCode(piece);
    if (code) out.add(code);
  }
  return [...out];
}

export interface ReadPlaces {
  places: Place[];
  workplace: Workplace;
  remoteCountries: string[];
  /** US states a remote job is limited to, like a therapist job that needs a state license. */
  remoteRegions?: string[];
}

/**
 * Reads location labels. `hint` is the workplace type the board states, when it
 * states one: it wins over what the text says.
 */
export function readPlaces(labels: string[], geo: Geocoder | null, hint?: Workplace, title = ""): ReadPlaces {
  const places: Place[] = [];
  const remoteCountries = new Set<string>();
  // States named on their own ("Florida", "Remote - Texas"): a remote job is limited to them.
  const states = new Set<string>();
  let remote = false;
  let hybrid = false;
  for (const label of labels.flatMap(splitLocations)) {
    if (REMOTE.test(label)) {
      remote = true;
      remoteCountriesOf(label).forEach((c) => remoteCountries.add(c));
      const rest = label.replace(REMOTE, "").replace(/[()]/g, " ").replace(/^\W+|\W+$/g, "");
      const state = stateCode(rest);
      if (state) {
        remoteCountries.add("US");
        states.add(state);
        continue;
      }
      // "Remote - Denver" names a city: use its country. Never for a country's own
      // name, which can also be a small town's ("USA" is a city in Japan).
      if (rest && !countryCode(rest)) {
        const found = geo?.find(rest);
        if (found) remoteCountries.add(found.country);
      }
      continue;
    }
    if (HYBRID.test(label)) hybrid = true;
    const clean = label.replace(HYBRID, "").replace(/^\W+|\W+$/g, "");
    const state = stateCode(clean);
    if (state) {
      // A whole state is a place with no point: "Florida" is not the town in Cuba.
      states.add(state);
      places.push({ label: clean, country: "US" });
      continue;
    }
    const found = geo?.find(clean);
    if (found) {
      places.push({ label: clean, lat: found.lat, lon: found.lon, country: found.country });
      continue;
    }
    const code = countryCode(clean.split(",").pop() ?? "");
    places.push(code ? { label: clean, country: code } : { label: clean });
  }
  // Some boards list only the office, with "(Remote)" in the title. "Remote sensing" and similar are not remote work.
  const titleRemote = /\bremote\b(?![- ](sensing|control|pilot|operations? center))/i.test(title);
  const workplace: Workplace = hint ?? (remote || titleRemote ? "remote" : hybrid ? "hybrid" : "onsite");
  // A remote job with no named country: use the countries of its listed cities, if any.
  if (workplace === "remote" && remoteCountries.size === 0) places.forEach((p) => p.country && remoteCountries.add(p.country));
  if (workplace === "remote" && states.size === 0) {
    const fromTitle = titleState(title);
    if (fromTitle) states.add(fromTitle);
  }
  const out: ReadPlaces = { places, workplace, remoteCountries: [...remoteCountries] };
  if (workplace === "remote" && states.size) {
    out.remoteRegions = [...states];
    if (!out.remoteCountries.length) out.remoteCountries = ["US"];
  }
  return out;
}

/** Great-circle distance in kilometers. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The nearest of a job's places to home, in kilometers, or null when none has coordinates. */
/** The job's place closest to home, or null when none has coordinates. */
export function nearestPlace(places: Place[], home: Home): Place | null {
  let best: Place | null = null;
  let bestKm = Infinity;
  for (const p of places) {
    if (p.lat === undefined || p.lon === undefined) continue;
    const d = distanceKm(home, { lat: p.lat, lon: p.lon });
    if (d < bestKm) [best, bestKm] = [p, d];
  }
  return best;
}

export function nearestKm(places: Place[], home: Home): number | null {
  let best: number | null = null;
  for (const p of places) {
    if (p.lat === undefined || p.lon === undefined) continue;
    const d = distanceKm(home, { lat: p.lat, lon: p.lon });
    if (best === null || d < best) best = d;
  }
  return best;
}

/** Whether a remote job is open to someone in this country. Unknown means open. */
export function remoteOpenTo(remoteCountries: string[], country: string | undefined, remoteRegions?: string[], region?: string): boolean {
  if (country && remoteCountries.length && !remoteCountries.includes(country)) return false;
  // A job limited to some US states is open to someone in one of them, or with no state known.
  if (remoteRegions?.length && country === "US" && region && !remoteRegions.includes(region)) return false;
  return true;
}

/** "NY" from a home label like "Syracuse, NY, US". */
export function homeRegion(label: string): string | undefined {
  const parts = label.split(",").map((p) => p.trim());
  return parts.length >= 3 ? parts[parts.length - 2] : undefined;
}

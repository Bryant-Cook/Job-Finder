// src/lib/jooble.ts
// Jooble, a job search engine that gathers postings from thousands of sites,
// fills in the jobs that company boards and USAJOBS miss: local clinics,
// schools, shops, and small employers. The Worker holds the key and calls
// Jooble. The page and the morning job read the answers with readJooble().

import { levelOf } from "./level";
import { isContract } from "./employment";
import { countryName, type Geocoder } from "./places";
import { believable } from "./salary";
import { findSkills } from "./skills";
import type { Job, Place, Preferences, Salary } from "./types";
import type { JoobleJob, JoobleQuery } from "./jooble-api";

export { joobleKey, trimJooble, type JoobleJob, type JoobleQuery } from "./jooble-api";

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const SEEN_PREFIX = "seen:";

/**
 * A stable title+company key stored alongside job IDs in `sent`, so a job that
 * reappears under another source (e.g. Workday -> Jooble) or a rotated Jooble ID
 * is never emailed twice.
 */
export function sentSignature(job: Pick<Job, "title" | "company">): string {
  return `${SEEN_PREFIX}${squash(job.title)}|${squash(job.company)}`;
}

/** Reads `seen:<title>|<company>` entries back into job-shaped pairs for `copyFinder`. */
export function readSentSignatures(sent: string[]): Array<Pick<Job, "title" | "company">> {
  const out: Array<Pick<Job, "title" | "company">> = [];
  for (const entry of sent) {
    if (!entry.startsWith(SEEN_PREFIX)) continue;
    const sep = entry.indexOf("|", SEEN_PREFIX.length);
    if (sep === -1) continue;
    const title = entry.slice(SEEN_PREFIX.length, sep);
    const company = entry.slice(sep + 1);
    if (title && company) out.push({ title, company });
  }
  return out;
}

/**
 * Finds copies of jobs the page or digest already has. Two listings are the same
 * opening when the titles match and one company name starts with the other:
 * job sites often use the full legal name, like "Capital One Financial Corp"
 * for "Capital One".
 */
export function copyFinder(jobs: Pick<Job, "title" | "company">[]): (job: Pick<Job, "title" | "company">) => boolean {
  const byTitle = new Map<string, string[]>();
  for (const j of jobs) {
    const title = squash(j.title);
    byTitle.set(title, [...(byTitle.get(title) ?? []), squash(j.company)]);
  }
  return (job) => {
    const company = squash(job.company);
    return (byTitle.get(squash(job.title)) ?? []).some(
      (other) => other === company || (Math.min(other.length, company.length) >= 4 && (other.startsWith(company) || company.startsWith(other))),
    );
  };
}

/**
 * Drops duplicate copies of the same opening from a list, keeping the first
 * occurrence (e.g. when Jooble returns two IDs for the same job, or Jooble and
 * Himalayas both list the same role).
 */
export function dedupeByCopy<T>(items: T[], jobOf: (item: T) => Pick<Job, "title" | "company">): T[] {
  const kept: Pick<Job, "title" | "company">[] = [];
  const out: T[] = [];
  for (const item of items) {
    const j = jobOf(item);
    if (copyFinder(kept)(j)) continue;
    kept.push(j);
    out.push(item);
  }
  return out;
}

const MAX_TERMS = 3;
// Jooble's own radius steps, in kilometers.
const RADIUS_STEPS = [0, 4, 8, 16, 26, 40, 80];
const KM_PER_MI = 1.609344;

/**
 * The searches a person's preferences ask Jooble for: one for each title, up to
 * three. One search for "a OR b OR c" spreads its 50 results thin, and most
 * would not have any of the titles in their own title.
 */
export function joobleQueries(prefs: Preferences): JoobleQuery[] {
  const terms = prefs.titles
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, MAX_TERMS);
  const remote = prefs.where === "remote" || !prefs.home;
  // "Syracuse, NY, US" becomes "Syracuse, NY": Jooble reads the city and state.
  const location = remote ? (prefs.home ? countryName(prefs.home.country) : "") : prefs.home!.label.replace(/^Near /, "").split(",").slice(0, 2).join(",").trim();
  const km = (prefs.unit === "mi" ? prefs.distance * KM_PER_MI : prefs.distance) || 40;
  const radiusKm = RADIUS_STEPS.find((s) => s >= km) ?? 80;
  const queries = terms.map((t) => ({ keywords: prefs.where === "remote" ? `${t} remote` : t, location, radiusKm }));
  // Near or remote: also one remote search across the country, for the first title.
  // Only one, because the free key allows 100 searches a day for everyone.
  if (prefs.where === "either" && prefs.home && terms.length) queries.push({ keywords: `${terms[0]} remote`, location: countryName(prefs.home.country), radiusKm });
  return queries;
}

const PER: Array<[RegExp, number, boolean]> = [
  [/\b(hour|hr|hourly)\b/i, 2080, true],
  [/\b(day|daily)\b/i, 260, false],
  [/\b(week|weekly|wk)\b/i, 52, false],
  [/\b(month|monthly|mo)\b/i, 12, false],
];
const CURRENCY: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR", "₹": "INR" };

/**
 * Jooble's pay text, like "$30 - $32 per hour", "$116k", or "$85,000 per week",
 * as a yearly range. Figures that cannot be real yearly pay are dropped.
 */
export function listedPay(text: string): Salary | undefined {
  const nums = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k)?\b/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1));
  if (!nums.length || nums.some((n) => !Number.isFinite(n) || n <= 0)) return undefined;
  const per = PER.find(([re]) => re.test(text));
  const factor = per ? per[1] : 1;
  const min = Math.round(nums[0] * factor);
  const max = Math.round((nums[1] ?? nums[0]) * factor);
  const currency = CURRENCY[text.trim()[0]] ?? "USD";
  const salary: Salary = per?.[2] ? { min, max, currency, hourly: true } : { min, max, currency };
  if (max < min || max > 1_000_000 || !believable(salary)) return undefined;
  return salary;
}

/** Jooble jobs as index jobs. Places come from the city list; remote is read from the words. */
export function readJooble(jobs: JoobleJob[], geo: Geocoder | null, homeCountry?: string): Job[] {
  return jobs
    .filter((j) => j.title && j.link)
    .map((j) => {
      const remote = /\bremote\b|work from home|\bwfh\b/i.test(`${j.title} ${j.location}`);
      const found = j.location && !/^remote$/i.test(j.location) ? geo?.find(j.location) : null;
      const places: Place[] = found ? [{ label: j.location, lat: found.lat, lon: found.lon, country: found.country }] : j.location ? [{ label: j.location }] : [];
      const job: Job = {
        id: `jooble:${j.id}`,
        source: "jooble",
        board: "jooble",
        company: j.company || j.source || "Employer not named",
        title: j.title,
        url: j.link,
        places,
        workplace: remote ? "remote" : "onsite",
        remoteCountries: remote ? [found?.country ?? homeCountry ?? ""].filter(Boolean) : [],
        skills: findSkills(`${j.title}\n${j.snippet}`),
      };
      const salary = j.salary ? listedPay(j.salary) : undefined;
      if (salary) job.salary = salary;
      const level = levelOf(j.title);
      if (level) job.level = level;
      if (j.updated) job.posted = `${j.updated.slice(0, 19)}Z`;
      if (isContract(j.title, j.snippet, j.type, j.company)) job.contract = true;
      return job;
    });
}

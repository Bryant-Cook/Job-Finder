// src/lib/rank.ts
// Filters jobs by a person's preferences and ranks the rest. Every point a job
// gets comes with a plain reason, so the list can say why a job ranks where it does.

import { levelLabel } from "./level";
import { countryName, homeRegion, nearestKm, nearestPlace, norm, remoteOpenTo } from "./places";
import { formatSalary } from "./salary";
import { readSkillWords } from "./skills";
import type { Job, Preferences } from "./types";

export interface Ranked {
  job: Job;
  score: number;
  /** Why the job matched, in order of weight. */
  reasons: string[];
  /** Distance to the nearest listed place, in the person's unit. */
  distance: number | null;
  /** True when the job is in the list only because it is remote. */
  remoteMatch: boolean;
  /** The job's office closest to home, to name first. */
  nearest?: string;
}

const KM_PER_MI = 1.609344;
const DAY = 86_400_000;

const terms = (text: string) =>
  text
    .split(/[,\n]/)
    .map((t) => norm(t))
    .filter(Boolean);

const compact = (s: string) => s.replace(/ /g, "");

/**
 * Whether a title contains a term. "front end" matches "Front-End" and "Frontend".
 * Short terms like "ui" must be whole words, so "ui" does not match "Guide".
 */
// Normalized titles, kept between searches: the page ranks about 20,000 jobs on each change.
const normalized = new Map<string, string>();
function normTitle(title: string): string {
  let t = normalized.get(title);
  if (t === undefined) {
    // Federal and hospital titles spell out "Information Technology": a search for "IT specialist" should find them.
    t = norm(title).replace(/\binformation technology\b/g, "information technology it");
    if (normalized.size > 60_000) normalized.clear();
    normalized.set(title, t);
  }
  return t;
}

export function titleHas(title: string, term: string): boolean {
  const t = normTitle(title);
  if (compact(term).length <= 3) return new RegExp(`(^| )${term}( |$)`).test(t);
  return compact(t).includes(compact(term));
}

export function ago(iso: string | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const days = Math.floor((now - Date.parse(iso)) / DAY);
  if (!Number.isFinite(days)) return null;
  if (days <= 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < 30) return `Posted ${days} days ago`;
  if (days < 365) {
    const months = Math.round(days / 30);
    return months <= 1 ? "Posted a month ago" : `Posted ${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years === 1 ? "Posted over a year ago" : `Posted over ${years} years ago`;
}

export interface RankOptions {
  now?: number;
  /** Jobs the person hid. */
  hidden?: Set<string>;
}

export function rank(jobs: Job[], prefs: Preferences, options: RankOptions = {}): Ranked[] {
  const now = options.now ?? Date.now();
  const titles = terms(prefs.titles);
  const exclude = terms(prefs.exclude);
  const follow = terms(prefs.companies);
  const wanted = readSkillWords(prefs.skills);
  const radiusKm = prefs.unit === "mi" ? prefs.distance * KM_PER_MI : prefs.distance;
  const toUnit = (km: number) => (prefs.unit === "mi" ? km / KM_PER_MI : km);
  const home = prefs.home;
  const region = home && home.country === "US" ? homeRegion(home.label) : undefined;
  const out: Ranked[] = [];

  for (const job of jobs) {
    if (options.hidden?.has(job.id)) continue;
    const reasons: string[] = [];
    let score = 0;

    // A company the person follows shows every job, whatever its title, level, place, or pay.
    const followed = follow.some((t) => titleHas(job.company, t));

    // Title words: at least one must match when any are given.
    if (titles.length) {
      const hit = titles.find((t) => titleHas(job.title, t));
      if (!hit && !followed) continue;
      if (hit) {
        score += 40;
        reasons.push(`Title matches “${hit}”`);
      }
    }
    if (followed) {
      score += 20;
      reasons.push(`You follow ${job.company}`);
    }
    if (exclude.some((t) => titleHas(job.title, t))) continue;
    if (prefs.hideContract && job.contract) continue;

    // Level.
    if (!followed && prefs.levels.length && job.level && !prefs.levels.includes(job.level)) continue;
    if (prefs.levels.length && job.level) {
      score += 10;
      reasons.push(levelLabel(job.level));
    }

    // Where.
    const km = home ? nearestKm(job.places, home) : null;
    const near = home !== null && km !== null && km <= radiusKm && job.workplace !== "remote";
    const remoteOk = job.workplace === "remote" && remoteOpenTo(job.remoteCountries, home?.country, job.remoteRegions, region);
    if (!followed) {
      if (prefs.where === "remote" && !remoteOk) continue;
      if (prefs.where === "near" && home && !near) continue;
      if (prefs.where === "either" && home && !near && !remoteOk) continue;
    }
    if (near && km !== null) {
      score += 8 * (1 - km / Math.max(radiusKm, 1)) + 4;
      reasons.push(`${Math.round(toUnit(km))} ${prefs.unit} away`);
    }
    if (remoteOk) {
      if (prefs.where !== "near") score += 4;
      const open = job.remoteRegions?.length
        ? ` in ${job.remoteRegions.slice(0, 3).join(", ")}${job.remoteRegions.length > 3 ? " and more" : ""}`
        : job.remoteCountries.length && job.remoteCountries.length <= 3
          ? ` in ${job.remoteCountries.map(countryName).join(", ")}`
          : "";
      reasons.push(`Remote${open}`);
    }

    // Pay. Only a salary in the person's currency can be compared with the floor.
    const s = job.salary;
    const comparable = s && s.currency === prefs.currency;
    if (!followed && prefs.salaryFloor > 0 && comparable && s.max < prefs.salaryFloor) continue;
    if (!followed && prefs.hideNoSalary && !s) continue;
    if (s) {
      if (comparable && prefs.salaryFloor > 0) score += 5 + Math.min(10, ((s.max - prefs.salaryFloor) / prefs.salaryFloor) * 20);
      reasons.push(formatSalary(s));
    }

    // Age.
    const posted = job.posted ? Date.parse(job.posted) : NaN;
    const ageDays = Number.isFinite(posted) ? (now - posted) / DAY : null;
    if (prefs.maxAge > 0 && ageDays !== null && ageDays > prefs.maxAge) continue;
    if (ageDays !== null) score += ageDays <= 3 ? 12 : ageDays <= 7 ? 8 : ageDays <= 30 ? 4 : 0;

    // Skills raise the rank; they never remove a job.
    const matched = wanted.filter((w) => job.skills.includes(w) || titleHas(job.title, norm(w)));
    if (matched.length) {
      score += Math.min(30, matched.length * 6);
      reasons.push(`Skills: ${matched.slice(0, 5).join(", ")}`);
    }

    const closest = near && home && job.places.length > 1 ? nearestPlace(job.places, home)?.label : undefined;
    out.push({ job, score: Math.round(score), reasons, distance: km === null ? null : toUnit(km), remoteMatch: remoteOk && !near, ...(closest ? { nearest: closest } : {}) });
  }

  return out.sort((a, b) => b.score - a.score || (Date.parse(b.job.posted ?? "") || 0) - (Date.parse(a.job.posted ?? "") || 0));
}

/**
 * A web search for a job's original posting. Jooble's own pages sit behind a
 * Cloudflare challenge that blocks visitors (HTTP 403), so Jooble listings link
 * directly here to find the employer's posting.
 */
export function originalSearchUrl(job: Pick<Job, "title" | "company" | "places">): string {
  const rawPlace = job.places[0]?.label ?? "";
  const place = /^(united states|usa|us|remote|worldwide|anywhere)$/i.test(rawPlace.trim()) ? "" : rawPlace;
  return `https://www.google.com/search?${new URLSearchParams({ q: `"${job.title}" "${job.company}" ${place}`.trim() })}`;
}

/** The link to open for a job: Jooble pages block visitors, so Jooble jobs open a web search for the original posting. */
export function jobOpenUrl(job: Pick<Job, "source" | "url" | "title" | "company" | "places">): string {
  return job.source === "jooble" ? originalSearchUrl(job) : job.url;
}

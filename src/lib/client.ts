// src/lib/client.ts
// The page's calls to the Worker, the lazy city list, and what the page keeps
// in localStorage. Nothing here runs on the server.

import { readJooble, type JoobleJob, type JoobleQuery } from "./jooble";
import { readHimalayas, type HimalayasJob } from "./remote-boards";
import { makeGeocoder, parseCities, type Geocoder } from "./places";
import { cleanBoards, cleanPreferences } from "./prefs";
import { readBoard } from "./sources";
import type { Board, Job, JobIndex, Preferences } from "./types";

const HEADERS = { "X-Requested-With": "job-finder" };

export interface DigestView {
  email: string;
  frequency: "daily" | "weekly";
  /** null when the server could not check. */
  confirmed: boolean | null;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T & { error?: string }> {
  try {
    const res = await fetch(path, { ...init, headers: { ...HEADERS, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) } });
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok && !body.error) return { ...body, error: `The server answered HTTP ${res.status}.` };
    return body;
  } catch {
    return { error: "The Job Finder's server did not answer. Check your connection and try again." } as T & { error?: string };
  }
}

export async function getIndex(): Promise<JobIndex | { error: string }> {
  const body = await call<JobIndex>("/api/index");
  if (body.error || !Array.isArray(body.jobs)) return { error: body.error ?? "The job list did not load." };
  return body;
}

/** The email settings, and roughly where the visitor is, from their connection. */
export const getMe = () => call<{ digest: DigestView | null; near?: { lat: number; lon: number } }>("/api/me");
/** True once this browser has saved a search, so a location guess never overwrites a choice. */
export const hasSavedPrefs = () => read(KEYS.prefs) !== null;
export const saveDigest = (email: string, frequency: "daily" | "weekly", prefs: Preferences, boards: Board[]) =>
  call<{ digest: DigestView | null }>("/api/digest", { method: "POST", body: JSON.stringify({ email, frequency, prefs, boards }) });
export const syncDigest = (prefs: Preferences, boards: Board[]) => call<{ digest: DigestView | null }>("/api/digest", { method: "PUT", body: JSON.stringify({ prefs, boards }) });
export const stopDigest = () => call<{ digest: null }>("/api/digest", { method: "DELETE" });

export interface JoobleResult {
  jobs: Job[];
  /** "limited" when today's Jooble searches are used up; "off" when the server has no key. */
  status: "ok" | "limited" | "off" | "error";
  error?: string;
}

/** Jooble searches through the Worker, one per title, read into index jobs. */
export async function searchJooble(queries: JoobleQuery[], homeCountry?: string): Promise<JoobleResult> {
  const [bodies, geo] = await Promise.all([
    Promise.all(queries.map((q) => call<{ jobs: JoobleJob[]; limited?: boolean; unavailable?: boolean }>(`/api/search?${new URLSearchParams({ k: q.keywords, l: q.location, r: String(q.radiusKm) })}`))),
    loadGeocoder().catch(() => null),
  ]);
  if (bodies.some((b) => b.unavailable)) return { jobs: [], status: "off" };
  const answered = bodies.filter((b) => !b.error && !b.limited);
  const seen = new Set<string>();
  const jobs = readJooble(answered.flatMap((b) => b.jobs ?? []), geo, homeCountry).filter((j) => !seen.has(j.id) && seen.add(j.id));
  if (answered.length) return { jobs, status: "ok" };
  if (bodies.some((b) => b.limited)) return { jobs: [], status: "limited" };
  return { jobs: [], status: "error", error: bodies[0]?.error };
}

/** Himalayas searches through the Worker (remote jobs), one per title. Failures give no jobs. */
export async function searchHimalayas(queries: Array<{ q: string; country: string }>): Promise<Job[]> {
  const bodies = await Promise.all(queries.map((x) => call<{ jobs?: HimalayasJob[] }>(`/api/remote?${new URLSearchParams(x)}`)));
  const seen = new Set<string>();
  return readHimalayas(bodies.flatMap((b) => b.jobs ?? [])).filter((j) => !seen.has(j.id) && seen.add(j.id));
}

let geocoderPromise: Promise<Geocoder> | null = null;
/** The city list loads once, the first time something needs it. */
export function loadGeocoder(): Promise<Geocoder> {
  geocoderPromise ??= fetch("/places.txt")
    .then((r) => {
      if (!r.ok) throw new Error("The city list did not load.");
      return r.text();
    })
    .then((text) => makeGeocoder(parseCities(text)))
    .catch((error) => {
      geocoderPromise = null;
      throw error;
    });
  return geocoderPromise;
}

/** A company someone added: its jobs, read through the Worker's relay. */
export async function loadBoard(board: Board): Promise<{ jobs: Job[]; company: string; error?: string }> {
  const [res, geo] = await Promise.all([
    fetch(`/api/board?${new URLSearchParams({ source: board.source, slug: board.slug })}`, { headers: HEADERS }).catch(() => null),
    loadGeocoder().catch(() => null),
  ]);
  if (!res) return { jobs: [], company: board.company, error: "The board did not answer." };
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) return { jobs: [], company: board.company, error: (body as { error?: string } | null)?.error ?? `HTTP ${res.status}` };
  const jobs = readBoard(board, body, geo);
  return { jobs, company: jobs[0]?.company ?? board.company };
}

// localStorage. Every read is cleaned, so old or edited data cannot break the page.
const KEYS = { prefs: "jf-prefs", boards: "jf-boards", marks: "jf-marks" };

export interface Marks {
  saved: Record<string, Job>;
  applied: Record<string, Job & { appliedAt: string }>;
  hidden: string[];
}

const read = (key: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the page still works for this visit.
  }
};

export const loadPrefs = (): Preferences => cleanPreferences(read(KEYS.prefs));
export const savePrefs = (p: Preferences) => write(KEYS.prefs, p);
export const loadBoards = (): Board[] => cleanBoards(read(KEYS.boards));
export const saveBoards = (b: Board[]) => write(KEYS.boards, b);

export function loadMarks(): Marks {
  const raw = (read(KEYS.marks) ?? {}) as Partial<Marks>;
  const isJob = (j: unknown): j is Job => !!j && typeof (j as Job).id === "string" && typeof (j as Job).title === "string" && typeof (j as Job).url === "string";
  const pick = <T,>(o: unknown) => Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).filter(([, j]) => isJob(j))) as Record<string, T>;
  return {
    saved: pick<Job>(raw.saved),
    applied: pick<Job & { appliedAt: string }>(raw.applied),
    hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((h): h is string => typeof h === "string").slice(-2000) : [],
  };
}
export const saveMarks = (m: Marks) => write(KEYS.marks, m);

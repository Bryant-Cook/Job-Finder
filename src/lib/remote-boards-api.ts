// src/lib/remote-boards-api.ts
// The parts of the Himalayas code the Worker needs: the trimmed job it caches.
// No imports, so the Worker stays small. Himalayas is a remote-jobs site with
// a free search API and no key.

export const HIMALAYAS_SEARCH = "https://himalayas.app/jobs/api/search";
/** Two pages of 20, for each title searched. */
export const HIMALAYAS_PAGES = 2;

/** The fields of a Himalayas job that the Worker keeps. */
export interface HimalayasJob {
  title: string;
  company: string;
  link: string;
  excerpt: string;
  /** Country names the job is open to. Empty means anywhere. */
  countries: string[];
  minSalary: number | null;
  maxSalary: number | null;
  currency: string;
  period: string;
  seniority: string[];
  categories: string[];
  /** Unix seconds. */
  pubDate: number;
  /** Like "Full Time" or "Contractor". Older cached answers lack it. */
  employmentType?: string;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export function trimHimalayas(raw: Record<string, unknown>): HimalayasJob {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  return {
    title: s("title").trim(),
    company: s("companyName").trim(),
    link: s("applicationLink") || s("guid"),
    excerpt: s("excerpt").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400),
    countries: list(raw.locationRestrictions),
    minSalary: num(raw.minSalary),
    maxSalary: num(raw.maxSalary),
    currency: s("currency") || "USD",
    period: s("salaryPeriod"),
    seniority: list(raw.seniority),
    categories: list(raw.categories).slice(0, 8),
    pubDate: num(raw.pubDate) ?? 0,
    employmentType: s("employmentType"),
  };
}

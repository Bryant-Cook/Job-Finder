// src/lib/remote-boards.ts
// Two remote-job sites, read into the index's job shape.
// - Remotive: its free feed (a small set of jobs) goes into the morning index.
//   Its terms ask that each job links to Remotive's page and names Remotive.
// - Himalayas: searched live, one search for each title, through the Worker.

import { listedPay } from "./jooble";
import { isContract } from "./employment";
import { levelOf } from "./level";
import { countryCode, remoteCountriesOf } from "./places";
import type { HimalayasJob } from "./remote-boards-api";
import { believable } from "./salary";
import { findSkills } from "./skills";
import type { Job, Level, Preferences, Salary } from "./types";

export { HIMALAYAS_PAGES, HIMALAYAS_SEARCH, trimHimalayas, type HimalayasJob } from "./remote-boards-api";

export const REMOTIVE_FEED = "https://remotive.com/api/remote-jobs";

interface RemotiveJob {
  id: number | string;
  url: string;
  title: string;
  company_name: string;
  tags?: string[];
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
  /** Like "full_time", "contract", or "freelance". */
  job_type?: string;
}

/** Remotive's feed as index jobs. */
export function readRemotive(body: unknown): Job[] {
  const jobs = (body as { jobs?: RemotiveJob[] } | null)?.jobs ?? [];
  return jobs
    .filter((j) => j.title && j.url)
    .map((j) => {
      const where = j.candidate_required_location ?? "";
      const job: Job = {
        id: `remotive:${j.id}`,
        source: "remotive",
        board: "remotive",
        company: j.company_name || "Employer not named",
        title: j.title.trim(),
        url: j.url,
        places: [],
        workplace: "remote",
        // "Worldwide" and similar name no country: open anywhere.
        remoteCountries: /worldwide|anywhere/i.test(where) ? [] : remoteCountriesOf(where),
        skills: findSkills(`${j.title}\n${(j.tags ?? []).join(", ")}\n${(j.description ?? "").replace(/<[^>]+>/g, " ").slice(0, 4000)}`),
      };
      const salary = j.salary ? listedPay(j.salary) : undefined;
      if (salary) job.salary = salary;
      const level = levelOf(j.title);
      if (level) job.level = level;
      if (j.publication_date) job.posted = `${j.publication_date.slice(0, 19)}Z`;
      if (isContract(j.title, (j.description ?? "").replace(/<[^>]+>/g, " "), j.job_type?.replace(/_/g, " "), j.company_name)) job.contract = true;
      return job;
    });
}

/** The Himalayas searches a person's titles ask for: remote work, in their country when known. */
export function himalayasQueries(prefs: Preferences): Array<{ q: string; country: string }> {
  if (prefs.where === "near") return [];
  return prefs.titles
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((q) => ({ q, country: prefs.home?.country ?? "" }));
}

const SENIORITY: Record<string, Level> = { Entry: "junior", Junior: "junior", "Mid-level": "mid", Senior: "senior", Manager: "manager", Director: "director", Executive: "director" };

function pay(h: HimalayasJob): Salary | undefined {
  if (!h.minSalary && !h.maxSalary) return undefined;
  const min = h.minSalary ?? h.maxSalary!;
  const max = h.maxSalary ?? min;
  const hourly = /hour/i.test(h.period);
  const factor = hourly ? 2080 : /month/i.test(h.period) ? 12 : 1;
  const salary: Salary = { min: Math.round(min * factor), max: Math.round(max * factor), currency: h.currency.toUpperCase(), ...(hourly ? { hourly: true } : {}) };
  return salary.max >= salary.min && believable(salary) ? salary : undefined;
}

/** Himalayas search results as index jobs. */
export function readHimalayas(jobs: HimalayasJob[]): Job[] {
  return jobs
    .filter((h) => h.title && h.link)
    .map((h) => {
      const job: Job = {
        id: `himalayas:${h.link.replace(/^https?:\/\/[^/]+/, "")}`,
        source: "himalayas",
        board: "himalayas",
        company: h.company || "Employer not named",
        title: h.title,
        url: h.link,
        places: [],
        workplace: "remote",
        remoteCountries: h.countries.map((c) => countryCode(c)).filter((c): c is string => !!c),
        skills: findSkills(`${h.title}\n${h.categories.join(", ").replace(/-/g, " ")}\n${h.excerpt}`),
      };
      const salary = pay(h);
      if (salary) job.salary = salary;
      const level = levelOf(h.title) ?? h.seniority.map((s) => SENIORITY[s]).find(Boolean);
      if (level) job.level = level;
      if (h.pubDate) job.posted = new Date(h.pubDate * 1000).toISOString();
      if (isContract(h.title, h.excerpt, h.employmentType, h.company)) job.contract = true;
      return job;
    });
}

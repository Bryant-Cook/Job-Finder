// src/lib/workday.ts
// Reads Workday career sites, which many large employers use (sports teams,
// banks, and software companies). Each site has a public JSON API, the same one its own
// pages call: POST .../jobs lists openings 20 at a time, and GET .../job/<path>
// returns one posting with its description. Only the Mac's morning job calls
// it, gently, because Workday answers fast callers with HTTP 429.

import { isContract } from "./employment";
import { levelOf } from "./level";
import { readPlaces, type Geocoder } from "./places";
import { findSalary } from "./salary";
import { findSkills } from "./skills";
import { htmlToText } from "./sources";
import type { Job, Workplace } from "./types";

export interface WorkdaySite {
  /** The first part of the host, like "sterlingmets" in sterlingmets.wd5.myworkdayjobs.com. */
  tenant: string;
  /** The Workday data center in the host, like "wd5". */
  dc: string;
  /** The career site's name in its URL, like "Mets" or "Capital_One". */
  site: string;
  company: string;
  /** For very large sites: search words, so the index keeps only jobs worth reading in full. */
  searches?: string[];
  /** The most postings to read for each search. */
  max?: number;
}

// Very large sites are searched only for web, design, and accessibility roles,
// so the morning run stays short and polite.
const WEB_SEARCHES = ["front end", "frontend", "front-end", "ui engineer", "web developer", "designer", "accessibility", "seo"];

export const WORKDAY_SITES: WorkdaySite[] = [
  { tenant: "sterlingmets", dc: "wd5", site: "Mets", company: "New York Mets" },
  { tenant: "capitalone", dc: "wd12", site: "Capital_One", company: "Capital One", searches: WEB_SEARCHES, max: 60 },
  { tenant: "salesforce", dc: "wd12", site: "External_Career_Site", company: "Salesforce", searches: WEB_SEARCHES, max: 60 },
];

export const workdayBase = (s: WorkdaySite) => `https://${s.tenant}.${s.dc}.myworkdayjobs.com`;
export const workdayApi = (s: WorkdaySite) => `${workdayBase(s)}/wday/cxs/${s.tenant}/${s.site}`;

/** One row of the list answer. */
export interface WorkdayListItem {
  title?: string;
  externalPath?: string;
}

/** The parts of one posting the index uses. */
export interface WorkdayPosting {
  title?: string;
  location?: string;
  additionalLocations?: string[];
  remoteType?: string;
  timeType?: string;
  startDate?: string;
  jobDescription?: string;
  externalUrl?: string;
}

// "Citi Field – Queens, New York" names a venue first: the place is after the dash.
const placeOf = (label: string) => label.split(/\s+[–—-]\s+/).pop()!.trim();

function workplaceOf(remoteType: string | undefined): Workplace | undefined {
  if (!remoteType) return undefined;
  if (/remote/i.test(remoteType)) return "remote";
  if (/hybrid|flex/i.test(remoteType)) return "hybrid";
  if (/on[- ]?site|office/i.test(remoteType)) return "onsite";
  return undefined;
}

/** One Workday posting as an index job. */
export function readWorkday(site: WorkdaySite, path: string, p: WorkdayPosting, geo: Geocoder | null): Job | null {
  const title = (p.title ?? "").trim().replace(/\s+/g, " ");
  if (!title) return null;
  const labels = [p.location ?? "", ...(p.additionalLocations ?? [])].filter(Boolean).map(placeOf);
  const { places, workplace, remoteCountries, remoteRegions } = readPlaces(labels, geo, workplaceOf(p.remoteType), title);
  const text = htmlToText(p.jobDescription ?? "");
  const job: Job = {
    id: `workday:${site.tenant}:${path.split("/").pop() ?? path}`,
    source: "workday",
    board: site.tenant,
    company: site.company,
    title,
    url: p.externalUrl || `${workdayBase(site)}/${site.site}${path}`,
    places,
    workplace,
    remoteCountries,
    skills: findSkills(`${title}\n${text}`),
  };
  if (remoteRegions) job.remoteRegions = remoteRegions;
  const level = levelOf(title);
  if (level) job.level = level;
  const salary = findSalary(text);
  if (salary) job.salary = salary;
  if (p.startDate && !Number.isNaN(Date.parse(p.startDate))) job.posted = new Date(p.startDate).toISOString();
  if (isContract(title, text, p.timeType, site.company)) job.contract = true;
  return job;
}

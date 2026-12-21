// src/lib/sources.ts
// Reads the three public job board APIs into one Job shape:
//   Greenhouse  https://boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true
//   Lever       https://api.lever.co/v0/postings/<slug>?mode=json
//   Ashby       https://api.ashbyhq.com/posting-api/job-board/<slug>?includeCompensation=true
// The same code runs in the browser (through the Worker's /api/board relay,
// because Greenhouse and Lever do not allow browser calls) and on the Mac.

import { isContract } from "./employment";
import { levelOf } from "./level";
import { readPlaces, type Geocoder } from "./places";
import { ashbySalary, believable, findSalary } from "./salary";
import { findSkills } from "./skills";
import type { Board, Job, Salary, Source, Workplace } from "./types";

export const API: Record<Source, (slug: string) => string> = {
  greenhouse: (slug) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`,
  lever: (slug) => `https://api.lever.co/v0/postings/${slug}?mode=json`,
  ashby: (slug) => `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`,
};

export const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/i;

/** Reads a board from a link or a "source:slug" pair. Returns null for anything else. */
export function parseBoard(input: string): Omit<Board, "company"> | null {
  const text = input.trim();
  const pair = text.match(/^(greenhouse|lever|ashby):([\w.-]+)$/i);
  if (pair) return { source: pair[1].toLowerCase() as Source, slug: pair[2].toLowerCase() };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
  const host = url.hostname.toLowerCase();
  const slug = (host.endsWith("greenhouse.io") ? url.searchParams.get("for") || first : first).toLowerCase();
  if (!SLUG.test(slug)) return null;
  if (/(^|\.)greenhouse\.io$/.test(host)) return { source: "greenhouse", slug: slug === "embed" ? (url.searchParams.get("for") ?? "").toLowerCase() : slug };
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") return { source: "lever", slug };
  if (host === "jobs.ashbyhq.com") return { source: "ashby", slug };
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: "...", euro: "€", pound: "£" };
function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}

/** Plain text from posting HTML. Greenhouse escapes its HTML, so entities are decoded first. */
export function htmlToText(html: string): string {
  return decode(decode(html).replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .trim();
}

const titleCase = (slug: string) => slug.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

interface Common {
  board: Board;
  id: string | number;
  title: string;
  url: string;
  labels: string[];
  workplace?: Workplace;
  salary?: Salary;
  text: string;
  department?: string;
  posted?: string;
  /** The board's job-type field, like Lever's "Contract" or Ashby's "FullTime". */
  type?: string;
}

function toJob(c: Common, geo: Geocoder | null): Job {
  const { places, workplace, remoteCountries, remoteRegions } = readPlaces(c.labels, geo, c.workplace, c.title);
  const title = c.title.trim().replace(/\s+/g, " ");
  const job: Job = {
    id: `${c.board.source}:${c.board.slug}:${c.id}`,
    source: c.board.source,
    board: c.board.slug,
    company: c.board.company,
    title,
    url: c.url,
    places,
    workplace,
    remoteCountries,
    skills: findSkills(`${title}\n${c.text}`),
  };
  if (remoteRegions) job.remoteRegions = remoteRegions;
  const level = levelOf(title);
  if (level) job.level = level;
  const salary = c.salary ?? findSalary(c.text);
  if (salary) job.salary = salary;
  if (c.department) job.department = c.department;
  if (c.posted) job.posted = c.posted;
  if (isContract(title, c.text, c.type, c.board.company)) job.contract = true;
  return job;
}

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  offices?: Array<{ name?: string; location?: string | null }>;
  departments?: Array<{ name?: string }>;
  content?: string;
  first_published?: string;
  updated_at?: string;
  company_name?: string;
}
interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  categories?: { location?: string; allLocations?: string[]; team?: string; department?: string; commitment?: string };
  workplaceType?: string;
  createdAt?: number;
  descriptionPlain?: string;
  additionalPlain?: string;
  lists?: Array<{ text?: string; content?: string }>;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
}
interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  department?: string;
  workplaceType?: string;
  isRemote?: boolean;
  isListed?: boolean;
  publishedAt?: string;
  employmentType?: string;
  descriptionPlain?: string;
  compensation?: unknown;
  address?: { postalAddress?: { addressCountry?: string; addressRegion?: string; addressLocality?: string } };
}

const leverWorkplace = (w?: string): Workplace | undefined => (w === "remote" ? "remote" : w === "hybrid" ? "hybrid" : w === "on-site" ? "onsite" : undefined);
const ashbyWorkplace = (w?: string, remote?: boolean): Workplace | undefined =>
  w === "Remote" ? "remote" : w === "Hybrid" ? "hybrid" : w === "OnSite" ? "onsite" : remote ? "remote" : undefined;

/** Reads one board's API response into jobs. `company` fills in when the board does not name itself. */
export function readBoard(board: Board, body: unknown, geo: Geocoder | null): Job[] {
  if (board.source === "greenhouse") {
    const jobs = ((body as { jobs?: GreenhouseJob[] })?.jobs ?? []).filter((j) => j && j.title);
    const name = jobs.find((j) => j.company_name)?.company_name;
    const b = { ...board, company: board.company || name || titleCase(board.slug) };
    return jobs.map((j) => {
      const labels = [j.location?.name ?? "", ...(j.offices ?? []).map((o) => o.location || o.name || "")].filter(Boolean);
      return toJob(
        {
          board: b,
          id: j.id,
          title: j.title,
          url: j.absolute_url,
          // The office list repeats the location: keep the first label plus offices it does not already say.
          labels: [...new Set(labels)].slice(0, 6),
          text: htmlToText(j.content ?? ""),
          department: j.departments?.[0]?.name,
          posted: j.first_published ?? j.updated_at,
        },
        geo,
      );
    });
  }
  if (board.source === "lever") {
    const jobs = (Array.isArray(body) ? (body as LeverJob[]) : []).filter((j) => j && j.text);
    const b = { ...board, company: board.company || titleCase(board.slug) };
    return jobs.map((j) => {
      const range = j.salaryRange;
      const salary: Salary | undefined =
        range?.min && range.currency && (!range.interval || range.interval.includes("year"))
          ? { min: range.min, max: range.max ?? range.min, currency: range.currency }
          : undefined;
      const leverPay = salary && believable(salary) ? salary : undefined;
      const lists = (j.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToText(l.content ?? "")}`).join("\n");
      return toJob(
        {
          board: b,
          id: j.id,
          title: j.text,
          url: j.hostedUrl,
          labels: j.categories?.allLocations?.length ? j.categories.allLocations : [j.categories?.location ?? ""].filter(Boolean),
          workplace: leverWorkplace(j.workplaceType),
          salary: leverPay,
          text: `${j.descriptionPlain ?? ""}\n${lists}\n${j.additionalPlain ?? ""}`,
          department: j.categories?.team ?? j.categories?.department,
          posted: j.createdAt ? new Date(j.createdAt).toISOString() : undefined,
          type: j.categories?.commitment,
        },
        geo,
      );
    });
  }
  const jobs = ((body as { jobs?: AshbyJob[] })?.jobs ?? []).filter((j) => j && j.title && j.isListed !== false);
  const b = { ...board, company: board.company || titleCase(board.slug) };
  return jobs.map((j) => {
    const addr = j.address?.postalAddress;
    const labels = [j.location ?? "", ...(j.secondaryLocations ?? []).map((s) => s.location ?? "")].filter(Boolean);
    // Ashby often writes only "Remote": the address names the country.
    if (labels.length === 1 && /^remote$/i.test(labels[0]) && addr?.addressCountry) labels[0] = `Remote - ${addr.addressCountry}`;
    return toJob(
      {
        board: b,
        id: j.id,
        title: j.title,
        url: j.jobUrl,
        labels,
        workplace: ashbyWorkplace(j.workplaceType, j.isRemote),
        salary: ashbySalary(j.compensation),
        text: j.descriptionPlain ?? "",
        department: j.department,
        posted: j.publishedAt,
        type: j.employmentType,
      },
      geo,
    );
  });
}

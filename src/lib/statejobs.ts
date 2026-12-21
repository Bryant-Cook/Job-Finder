// src/lib/statejobs.ts
// Reads StateJobsNY (statejobsny.com), where every New York State agency posts
// its openings: DEC, the Office of Information Technology Services, and the
// rest. The site has no API, so the Mac's morning job reads two pages: the
// table of all open vacancies, and each vacancy's details page (pay, city,
// telecommuting, duties). Details are cached by vacancy ID, so a morning run
// reads only the vacancies posted since the last run.

import { isContract } from "./employment";
import { levelOf } from "./level";
import { readPlaces, type Geocoder } from "./places";
import { findSkills } from "./skills";
import type { Job } from "./types";

export const STATEJOBS_TABLE = "https://statejobsny.com/public/vacancyTable.cfm";
export const statejobsUrl = (id: string) => `https://statejobsny.com/public/vacancyDetailsView.cfm?id=${id}`;

/** One row of the vacancy table. */
export interface StateRow {
  id: string;
  title: string;
  posted: string;
  agency: string;
  county: string;
}

/** The parts of a vacancy's details page that the index uses. */
export interface StateDetail {
  salary?: string;
  employmentType?: string;
  appointmentType?: string;
  telecommuting?: string;
  city?: string;
  duties?: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

export function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}

const cellText = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Every vacancy in the table page. */
export function readStateTable(html: string): StateRow[] {
  const rows: StateRow[] = [];
  for (const tr of html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []) {
    const id = tr.match(/vacancyDetailsView\.cfm\?id=(\d+)/)?.[1];
    if (!id) continue;
    const cells = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) ?? []).map(cellText);
    // Columns: Item #, Title, Grade, Posted, Deadline, Agency, County.
    if (cells.length < 7) continue;
    rows.push({ id, title: cells[1], posted: cells[3], agency: cells[5], county: cells[6] });
  }
  return rows;
}

/** The labeled fields of a details page, such as "Salary Range" and "City". */
export function readStateDetail(html: string): StateDetail {
  const text = decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<(br|\/p|\/tr|\/div|\/h\d|\/li|\/span)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .trim();
  const field = (label: string) => text.match(new RegExp(`^${label}\\s*\\n?\\s*(.+)$`, "m"))?.[1]?.trim();
  const duties = text.match(/^Duties Description\s*([\s\S]*?)\n(?:Minimum Qualifications|Additional Comments|Some positions)/m)?.[1]?.trim();
  return {
    salary: field("Salary Range"),
    employmentType: field("Employment Type"),
    appointmentType: field("Appointment Type"),
    telecommuting: field("Telecommuting allowed\\?"),
    city: field("City"),
    ...(duties ? { duties: duties.slice(0, 4000) } : {}),
  };
}

// "Environmental Conservation, Department of" reads as "NYS Department of Environmental Conservation".
export function agencyName(agency: string): string {
  const m = agency.match(/^(.+?),\s*(Department|Office|Division|Commission|Board|Council|Authority|Agency)\s+(of|for)(\s+the)?$/i);
  const name = m ? `NYS ${m[2]} ${m[3]}${m[4] ?? ""} ${m[1]}` : agency;
  const short = SHORT_NAMES[agency.toLowerCase()];
  return short ? `${name} (${short})` : name;
}

// The short names people use, so "DEC" finds the Department of Environmental Conservation.
const SHORT_NAMES: Record<string, string> = {
  "environmental conservation, department of": "DEC",
  "information technology services, office of": "ITS",
  "transportation, department of": "DOT",
  "health, department of": "DOH",
  "motor vehicles, department of": "DMV",
  "taxation and finance, department of": "DTF",
  "parks, recreation and historic preservation, office of": "Parks",
};

// "Ocean & Lakes Policy Analyst 1 (NY HELPS), Albany - Vacancy ID# 231039" keeps only the title.
const cleanTitle = (t: string) => t.replace(/\s*-\s*Vacancy ID\s*#?\s*\d+\s*$/i, "").replace(/\s+/g, " ").trim();

function readSalary(s: string | undefined): Job["salary"] | undefined {
  const m = s?.match(/\$\s?([\d,]+(?:\.\d+)?)\s*to\s*\$\s?([\d,]+(?:\.\d+)?)\s*(\w+)?/i);
  if (!m) return undefined;
  const min = Number(m[1].replace(/,/g, ""));
  const max = Number(m[2].replace(/,/g, ""));
  if (!min || !max) return undefined;
  return { min, max, currency: "USD", ...(/hour/i.test(m[3] ?? "") ? { hourly: true } : {}) };
}

function postedDate(mdy: string): string | undefined {
  const m = mdy.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return undefined;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return new Date(Date.UTC(year, Number(m[1]) - 1, Number(m[2]))).toISOString();
}

/** One vacancy as an index job. */
export function readStateJob(row: StateRow, detail: StateDetail | undefined, geo: Geocoder | null): Job | null {
  const title = cleanTitle(row.title);
  if (!title) return null;
  const where = detail?.city ? `${detail.city}, NY` : row.county ? `${row.county} County, NY` : "New York";
  // New York State telecommuting is part of the week, so a yes reads as hybrid.
  const hint = /^yes/i.test(detail?.telecommuting ?? "") ? "hybrid" : "onsite";
  const { places, workplace, remoteCountries, remoteRegions } = readPlaces([where], geo, hint, title);
  const company = agencyName(row.agency);
  const job: Job = {
    id: `statejobsny:${row.id}`,
    source: "statejobsny",
    board: "statejobsny",
    company,
    title,
    url: statejobsUrl(row.id),
    places,
    workplace,
    remoteCountries,
    skills: findSkills(`${title}\n${detail?.duties ?? ""}`),
  };
  if (remoteRegions) job.remoteRegions = remoteRegions;
  const level = levelOf(title);
  if (level) job.level = level;
  const salary = readSalary(detail?.salary);
  if (salary) job.salary = salary;
  const posted = postedDate(row.posted);
  if (posted) job.posted = posted;
  if (isContract(title, detail?.duties ?? "", `${detail?.employmentType ?? ""} ${detail?.appointmentType ?? ""}`, company)) job.contract = true;
  return job;
}

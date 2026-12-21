// src/lib/usajobs.ts
// Reads USAJOBS, the US federal government's job site, into the index's job
// shape. Only the Mac's morning job calls the USAJOBS API: the key stays in the
// credentials file and never reaches the page, the Worker, or the repo.

import { levelOf } from "./level";
import { US_STATES, type Geocoder } from "./places";
import { findSkills } from "./skills";
import type { Job, Place, Salary, Workplace } from "./types";

export const USAJOBS_SEARCH = "https://data.usajobs.gov/api/search";
/** Jobs open to the public, not only to current federal employees. Under the API's 10,000-result cap. */
export const USAJOBS_QUERY = { HiringPath: "public", ResultsPerPage: "500" };
/** Federal postings can list hundreds of duty stations. More than this adds size, not use. */
const MAX_PLACES = 25;
const HOURS_PER_YEAR = 2080;

interface UsaLocation {
  LocationName?: string;
  CountryCode?: string;
  CountrySubDivisionCode?: string;
  CityName?: string;
  Latitude?: number;
  Longitude?: number;
}

export interface UsaItem {
  MatchedObjectId?: string;
  MatchedObjectDescriptor: {
    PositionID?: string;
    PositionTitle: string;
    PositionURI: string;
    OrganizationName?: string;
    DepartmentName?: string;
    PositionLocation?: UsaLocation[];
    PositionRemuneration?: Array<{ MinimumRange?: string; MaximumRange?: string; RateIntervalCode?: string }>;
    PublicationStartDate?: string;
    QualificationSummary?: string;
    /** Permanent, Temporary, Term, and similar. */
    PositionOfferingType?: Array<{ Name?: string }>;
    UserArea?: { Details?: { JobSummary?: string; TeleworkEligible?: boolean; RemoteIndicator?: boolean; MajorDuties?: string[] } };
  };
}

/** "Syracuse, New York" becomes "Syracuse, NY". */
function placeOf(loc: UsaLocation, geo: Geocoder): Place | null {
  const name = (loc.LocationName ?? "").trim();
  if (!name || /^anywhere|^negotiable|^multiple locations/i.test(name)) return null;
  const state = loc.CountrySubDivisionCode ? US_STATES[loc.CountrySubDivisionCode] : undefined;
  const city = (loc.CityName ?? name).split(",")[0].trim();
  const us = !loc.CountryCode || loc.CountryCode === "United States";
  const label = us && state ? `${city}, ${state}` : name;
  if (typeof loc.Latitude === "number" && typeof loc.Longitude === "number" && (loc.Latitude || loc.Longitude)) {
    return { label, lat: Math.round(loc.Latitude * 1000) / 1000, lon: Math.round(loc.Longitude * 1000) / 1000, country: us ? "US" : undefined };
  }
  const found = geo.find(label);
  return found ? { label, lat: found.lat, lon: found.lon, country: found.country } : { label, country: us ? "US" : undefined };
}

function payOf(pay: UsaItem["MatchedObjectDescriptor"]["PositionRemuneration"]): Salary | undefined {
  const p = pay?.[0];
  const min = Number(p?.MinimumRange);
  const max = Number(p?.MaximumRange) || min;
  if (!p || !min) return undefined;
  if (p.RateIntervalCode === "PA") return { min: Math.round(min), max: Math.round(max), currency: "USD" };
  if (p.RateIntervalCode === "PH") return { min: Math.round(min * HOURS_PER_YEAR), max: Math.round(max * HOURS_PER_YEAR), currency: "USD", hourly: true };
  return undefined;
}

/** One page of USAJOBS search results, as index jobs. */
export function readUsajobs(items: UsaItem[], geo: Geocoder): Job[] {
  return items.map((item) => {
    const d = item.MatchedObjectDescriptor;
    const details = d.UserArea?.Details ?? {};
    const places = (d.PositionLocation ?? []).map((l) => placeOf(l, geo)).filter((p): p is Place => !!p).slice(0, MAX_PLACES);
    // Remote means the job can be done from anywhere in the US. Telework-eligible jobs
    // have a duty station and some days at home, which the index calls hybrid.
    const workplace: Workplace = details.RemoteIndicator ? "remote" : details.TeleworkEligible ? "hybrid" : "onsite";
    const text = [d.PositionTitle, details.JobSummary, ...(details.MajorDuties ?? []), d.QualificationSummary].filter(Boolean).join("\n");
    const id = item.MatchedObjectId ?? d.PositionID ?? d.PositionURI;
    return {
      id: `usajobs:public:${id}`,
      source: "usajobs",
      board: "public",
      company: d.OrganizationName || d.DepartmentName || "US federal government",
      title: d.PositionTitle.trim(),
      url: d.PositionURI.replace(":443/", "/"),
      places,
      workplace,
      remoteCountries: workplace === "remote" ? ["US"] : [],
      salary: payOf(d.PositionRemuneration),
      level: levelOf(d.PositionTitle),
      department: d.DepartmentName,
      skills: findSkills(text),
      posted: d.PublicationStartDate ? `${d.PublicationStartDate.slice(0, 19)}Z` : undefined,
      // Temporary and Term appointments end on a set date, like contract work.
      ...((d.PositionOfferingType ?? []).some((o) => /^(temporary|term|seasonal)\b/i.test(o.Name ?? "")) ? { contract: true as const } : {}),
    } satisfies Job;
  });
}

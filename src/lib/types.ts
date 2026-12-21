// src/lib/types.ts
// Shapes shared by the page, the Worker, and the Mac job that builds the index.

export type Source = "greenhouse" | "lever" | "ashby";
/** Where a job came from: a company board (Greenhouse, Lever, Ashby, or Workday), USAJOBS (US federal jobs), Jooble (a job search engine), StateJobsNY (New York State agencies), or a remote-jobs site. */
export type JobSource = Source | "usajobs" | "jooble" | "remotive" | "himalayas" | "workday" | "statejobsny";
export type Workplace = "remote" | "hybrid" | "onsite";
export type Level = "intern" | "junior" | "mid" | "senior" | "staff" | "principal" | "manager" | "director";

export interface Salary {
  min: number;
  max: number;
  /** ISO code, like USD or EUR. */
  currency: string;
  /** Hourly pay is turned into a yearly figure (x 2080) before it is stored. */
  hourly?: boolean;
}

/** One place a job can be done from. Remote places name a country or region and have no point. */
export interface Place {
  /** The text the company wrote, like "New York, NY" or "Remote - US". */
  label: string;
  lat?: number;
  lon?: number;
  /** ISO country code when it is known. */
  country?: string;
}

export interface Job {
  /** source:board:id, unique across all boards. */
  id: string;
  source: JobSource;
  board: string;
  company: string;
  title: string;
  url: string;
  places: Place[];
  workplace: Workplace;
  /** Countries a remote job is open to. Empty means anywhere or unknown. */
  remoteCountries: string[];
  /** US states a remote job is limited to, by postal code. Missing means the whole country. */
  remoteRegions?: string[];
  salary?: Salary;
  level?: Level;
  department?: string;
  /** Known skills named in the posting, lower-case, from the skills list. */
  skills: string[];
  /** When the job was first posted, ISO 8601. */
  posted?: string;
  /** Contract, freelance, part-time, or temporary work. Missing means permanent full-time or not stated. */
  contract?: true;
}

export interface Board {
  source: Source;
  /** The board's name in its URL, like "stripe" in boards.greenhouse.io/stripe. */
  slug: string;
  company: string;
}

export interface JobIndex {
  builtAt: string;
  boards: Array<Board & { jobs: number; error?: string }>;
  /** Job sites searched beyond company boards, like USAJOBS. */
  feeds?: Array<{ name: string; jobs: number; error?: string }>;
  jobs: Job[];
}

export interface Home {
  label: string;
  lat: number;
  lon: number;
  country: string;
}

export type WhereMode = "remote" | "near" | "either";

export interface Preferences {
  /** Words the job title should contain, like "front end, react developer". */
  titles: string;
  /** Skills that raise a job's rank, like "react, typescript". */
  skills: string;
  /** Words that remove a job, like "manager, contract". */
  exclude: string;
  /** Companies whose jobs always show, whatever the title, level, place, or pay, like "adobe, nasa". */
  companies: string;
  where: WhereMode;
  home: Home | null;
  /** In the chosen unit. */
  distance: number;
  unit: "mi" | "km";
  /** Yearly, in the chosen currency. 0 means no floor. */
  salaryFloor: number;
  currency: string;
  hideNoSalary: boolean;
  /** Removes contract, freelance, part-time, and temporary jobs. */
  hideContract: boolean;
  levels: Level[];
  /** Days. 0 means any age. */
  maxAge: number;
}

export const DEFAULT_PREFERENCES: Preferences = {
  titles: "",
  skills: "",
  exclude: "",
  companies: "",
  where: "either",
  home: null,
  distance: 50,
  unit: "mi",
  salaryFloor: 0,
  currency: "USD",
  hideNoSalary: false,
  hideContract: false,
  levels: [],
  maxAge: 0,
};

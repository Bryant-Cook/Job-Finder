// scripts/build-index.ts
// The morning run. launchd starts it every day at 5:30 AM (see
// scripts/com.morningreadout.jobs.plist). It reads every board in
// src/lib/boards.ts, builds one compact job index, stores it on the Worker, and
// emails each saved search the jobs it has not seen yet.
//
// Usage:
//   npx tsx scripts/build-index.ts             build, store, and send what is due
//   npx tsx scripts/build-index.ts --dry-run   build and print the emails; store and send nothing
//   npx tsx scripts/build-index.ts --send-all  send every digest, daily or weekly

import { execFileSync } from "node:child_process";
import { get as httpsGet } from "node:https";
import { rootCertificates } from "node:tls";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { BOARDS } from "../src/lib/boards";
import { buildDigest } from "../src/lib/email";
import { makeGeocoder, parseCities, type Geocoder } from "../src/lib/places";
import { rank } from "../src/lib/rank";
import { API, readBoard } from "../src/lib/sources";
import type { Board, Job, JobIndex, Preferences } from "../src/lib/types";
import { copyFinder, dedupeByCopy, joobleKey, joobleQueries, readJooble, readSentSignatures, sentSignature, type JoobleJob } from "../src/lib/jooble";
import { himalayasQueries, readHimalayas, readRemotive, REMOTIVE_FEED, type HimalayasJob } from "../src/lib/remote-boards";
import { readUsajobs, USAJOBS_QUERY, USAJOBS_SEARCH, type UsaItem } from "../src/lib/usajobs";
import { readStateDetail, readStateJob, readStateTable, STATEJOBS_TABLE, statejobsUrl, type StateDetail } from "../src/lib/statejobs";
import { readWorkday, WORKDAY_SITES, workdayApi, type WorkdayListItem, type WorkdayPosting } from "../src/lib/workday";

const API_BASE = process.env.JF_API ?? "https://jobs.morningreadout.com";
const CREDENTIALS = process.env.JF_CREDENTIALS ?? join(homedir(), "Documents/GitHub/Personal-Scripts/credentials.md");
const CACHE = join(homedir(), ".cache/job-finder");
const args = new Set(process.argv.slice(2));
const DRY = args.has("--dry-run");
const MAX_PER_EMAIL = 15;

function secret(name: string, envName: string, optional = false): string {
  if (process.env[envName]) return process.env[envName]!;
  const text = existsSync(CREDENTIALS) ? readFileSync(CREDENTIALS, "utf8") : "";
  const match = text.match(new RegExp(`^- \\*\\*${name}:\\*\\*\\s*(\\S+)`, "m"));
  if (!match) {
    if (optional) return "";
    throw new Error(`${name} is missing. Add it to ${CREDENTIALS} or set ${envName}.`);
  }
  return match[1];
}

const TOKEN = secret("jobsRunnerToken", "JF_TOKEN");
const AUTH = { Authorization: `Bearer ${TOKEN}` };

function notify(title: string, message: string) {
  try {
    execFileSync(join(homedir(), "bin/notify"), [title, message, `${API_BASE}/`]);
  } catch {
    // No notifier on this machine: the log has the message.
  }
}

/**
 * The Mac uses GeoNames' list of towns over 1,000 people, so small places like
 * Bastrop, TX get coordinates. The page uses the smaller 15,000+ list.
 */
async function geocoder(): Promise<Geocoder> {
  const file = join(CACHE, "places-1000.txt");
  if (!existsSync(file)) {
    mkdirSync(CACHE, { recursive: true });
    const zip = join(CACHE, "cities1000.zip");
    writeFileSync(zip, Buffer.from(await (await fetch("https://download.geonames.org/export/dump/cities1000.zip")).arrayBuffer()));
    const admin = await (await fetch("https://download.geonames.org/export/dump/admin1CodesASCII.txt")).text();
    const regions = new Map(admin.split("\n").map((l) => l.split("\t")).map(([code, , ascii]) => [code, ascii]));
    const CA: Record<string, string> = { "01": "AB", "02": "BC", "03": "MB", "04": "NB", "05": "NL", "07": "NS", "08": "ON", "09": "PE", "10": "QC", "11": "SK", "12": "YT", "13": "NT", "14": "NU" };
    const raw = execFileSync("unzip", ["-p", zip, "cities1000.txt"], { maxBuffer: 1 << 30 }).toString("utf8");
    const rows = raw
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("\t"))
      .map((f) => {
        const [cc, a1] = [f[8], f[10]];
        const region = cc === "US" ? a1 : cc === "CA" ? (CA[a1] ?? "") : (regions.get(`${cc}.${a1}`) ?? "");
        return { line: [f[2], region, cc, Number(f[4]).toFixed(3), Number(f[5]).toFixed(3), f[14] || "0"].join("|"), pop: Number(f[14] || 0) };
      })
      .sort((a, b) => b.pop - a.pop);
    writeFileSync(file, `# GeoNames cities1000, CC BY 4.0\n${rows.map((r) => r.line).join("\n")}\n`);
  }
  return makeGeocoder(parseCities(readFileSync(file, "utf8")));
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...AUTH, ...(init.headers ?? {}) } });
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(`${path} answered HTTP ${res.status}: ${body.error ?? "no message"}`);
  return body;
}

/** One board's jobs, with one retry. */
async function fetchBoard(board: Board, geo: Geocoder): Promise<{ jobs: Job[]; error?: string }> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(API[board.source](board.slug), { headers: { Accept: "application/json", "User-Agent": "MorningReadoutJobs/1.0" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { jobs: readBoard(board, await res.json(), geo) };
    } catch (error) {
      if (attempt === 2) return { jobs: [], error: (error as Error).message };
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  return { jobs: [] };
}

/**
 * Every public USAJOBS posting, 500 a page. Skipped with a warning when the key is
 * not in the credentials file, so the index still builds from company boards.
 */
/** Remotive's free feed, once a day: its terms ask for at most four calls a day. */
async function fetchRemotive(): Promise<{ jobs: Job[]; error?: string }> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(REMOTIVE_FEED, { headers: { "User-Agent": "MorningReadoutJobs/1.0" }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { jobs: readRemotive(await res.json()) };
    } catch (error) {
      if (attempt === 3) return { jobs: [], error: (error as Error).message };
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
  return { jobs: [] };
}

async function fetchUsajobs(geo: Geocoder): Promise<{ jobs: Job[]; error?: string }> {
  const key = secret("usajobsApiKey", "USAJOBS_KEY", true);
  const email = secret("usajobsEmail", "USAJOBS_EMAIL", true);
  if (!key || !email) return { jobs: [], error: "no USAJOBS key in the credentials file" };
  const headers = { Host: "data.usajobs.gov", "User-Agent": email, "Authorization-Key": key };
  const jobs: Job[] = [];
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    let body: { SearchResult: { SearchResultItems: UsaItem[]; UserArea?: { NumberOfPages?: string } } } | null = null;
    for (let attempt = 1; attempt <= 3 && !body; attempt++) {
      try {
        const res = await fetch(`${USAJOBS_SEARCH}?${new URLSearchParams({ ...USAJOBS_QUERY, Page: String(page) })}`, { headers });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        body = await res.json();
      } catch (error) {
        if (attempt === 3) return { jobs, error: `page ${page}: ${(error as Error).message}` };
        await new Promise((r) => setTimeout(r, 3000 * attempt));
      }
    }
    pages = Math.min(Number(body!.SearchResult.UserArea?.NumberOfPages ?? 1), 20);
    jobs.push(...readUsajobs(body!.SearchResult.SearchResultItems, geo));
  }
  return { jobs };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One Workday API call. Workday answers fast callers with 429 and occasionally drops connections, so calls are spaced out and retried on 429, 5xx, or network errors. */
async function workdayCall<T>(url: string, body?: unknown): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    await wait(1200);
    try {
      const res = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: { Accept: "application/json", "Accept-Language": "en-US", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return (await res.json()) as T;
      if ((res.status !== 429 && res.status < 500) || attempt === 4) throw new Error(`HTTP ${res.status}`);
      await wait((res.status === 429 ? 15_000 : 5_000) * attempt);
    } catch (error) {
      if (attempt === 4) throw error;
      await wait(5_000 * attempt);
    }
  }
}

// StateJobsNY's certificate chains to a newer SSL.com root that Node's own
// list lacks. Homebrew's Mozilla bundle has it, so those roots are added for
// this site only. Certificates are still checked.
const EXTRA_CA = ["/opt/homebrew/etc/ca-certificates/cert.pem", "/usr/local/etc/ca-certificates/cert.pem"].find((f) => existsSync(f));
const stateCa = EXTRA_CA ? [...rootCertificates, readFileSync(EXTRA_CA, "utf8")] : undefined;

function stateGet(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = httpsGet(url, { ca: stateCa, headers: { "User-Agent": "Mozilla/5.0 (Job Finder)" }, timeout: 30_000 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      res.setEncoding("utf8");
      let body = "";
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve(body));
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
  });
}

/** Every New York State vacancy. Details are cached by vacancy ID, so a run reads only new ones. */
async function fetchStateJobs(geo: Geocoder): Promise<{ jobs: Job[]; error?: string }> {
  const file = join(CACHE, "statejobsny-details.json");
  let rows;
  try {
    rows = readStateTable(await stateGet(STATEJOBS_TABLE));
  } catch (error) {
    return { jobs: [], error: `vacancy table: ${(error as Error).message}` };
  }
  const cached: Record<string, StateDetail> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const details: Record<string, StateDetail> = {};
  for (const row of rows) if (cached[row.id]) details[row.id] = cached[row.id];
  let failed = 0;
  await pool(
    rows.filter((row) => !details[row.id]),
    3,
    async (row) => {
      try {
        details[row.id] = readStateDetail(await stateGet(statejobsUrl(row.id)));
      } catch {
        failed++;
      }
      await wait(200);
    },
  );
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, JSON.stringify(details));
  const jobs = rows.map((row) => readStateJob(row, details[row.id], geo)).filter((j): j is Job => j !== null);
  return { jobs, ...(failed ? { error: `${failed} vacancy pages did not load; they are listed without pay or city` } : {}) };
}

/** Every listed Workday site, one at a time, one call at a time. */
async function fetchWorkday(geo: Geocoder): Promise<{ jobs: Job[]; error?: string }> {
  const jobs: Job[] = [];
  const errors: string[] = [];
  for (const site of WORKDAY_SITES) {
    try {
      const paths = new Set<string>();
      for (const searchText of site.searches ?? [""]) {
        const max = site.max ?? 400;
        for (let offset = 0; offset < max; offset += 20) {
          const page = await workdayCall<{ total?: number; jobPostings?: WorkdayListItem[] }>(`${workdayApi(site)}/jobs`, { limit: 20, offset, searchText, appliedFacets: {} });
          for (const item of page.jobPostings ?? []) if (item.externalPath) paths.add(item.externalPath);
          if ((page.jobPostings ?? []).length < 20 || offset + 20 >= (page.total ?? 0)) break;
        }
      }
      let failedDetails = 0;
      for (const path of paths) {
        try {
          const detail = await workdayCall<{ jobPostingInfo?: WorkdayPosting }>(`${workdayApi(site)}${path}`);
          const job = detail.jobPostingInfo ? readWorkday(site, path, detail.jobPostingInfo, geo) : null;
          if (job) jobs.push(job);
        } catch {
          failedDetails++;
        }
      }
      if (failedDetails) errors.push(`${site.company}: ${failedDetails} postings did not load`);
    } catch (error) {
      errors.push(`${site.company}: ${(error as Error).message}`);
    }
  }
  return { jobs, ...(errors.length ? { error: errors.join("; ") } : {}) };
}

async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await task(items[i]);
      }
    }),
  );
  return out;
}

interface DigestBrowser {
  id: string;
  digest: { email: string; frequency: "daily" | "weekly"; stopToken: string };
  prefs: Preferences;
  boards: Board[];
  sent: string[];
}

async function main() {
  const started = Date.now();
  const geo = await geocoder();

  // 1. Every board, eight at a time.
  const [results, usajobs, remotive, workday, statejobs] = await Promise.all([
    pool(BOARDS, 8, async (board) => ({ board, ...(await fetchBoard(board, geo)) })),
    fetchUsajobs(geo),
    fetchRemotive(),
    fetchWorkday(geo),
    fetchStateJobs(geo),
  ]);
  if (usajobs.error) console.error(`USAJOBS: ${usajobs.error}`);
  if (remotive.error) console.error(`Remotive: ${remotive.error}`);
  if (workday.error) console.error(`Workday: ${workday.error}`);
  if (statejobs.error) console.error(`StateJobsNY: ${statejobs.error}`);
  const seen = new Set<string>();
  const jobs: Job[] = [];
  for (const r of [...results, usajobs, remotive, workday, statejobs]) {
    for (const job of r.jobs) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      jobs.push(job);
    }
  }
  jobs.sort((a, b) => (Date.parse(b.posted ?? "") || 0) - (Date.parse(a.posted ?? "") || 0));
  const failed = results.filter((r) => r.error);
  const index: JobIndex = {
    builtAt: new Date().toISOString(),
    boards: results.map((r) => ({ ...r.board, jobs: r.jobs.length, ...(r.error ? { error: r.error } : {}) })),
    feeds: [
      { name: "USAJOBS", jobs: usajobs.jobs.length, ...(usajobs.error ? { error: usajobs.error } : {}) },
      { name: "Remotive", jobs: remotive.jobs.length, ...(remotive.error ? { error: remotive.error } : {}) },
      { name: "Workday (large employers)", jobs: workday.jobs.length, ...(workday.error ? { error: workday.error } : {}) },
      { name: "StateJobsNY (New York State agencies)", jobs: statejobs.jobs.length, ...(statejobs.error ? { error: statejobs.error } : {}) },
    ],
    jobs,
  };
  const body = JSON.stringify(index);
  writeFileSync(join(CACHE, "index.json"), body);
  console.log(`${index.builtAt} ${jobs.length} jobs from ${BOARDS.length - failed.length} of ${BOARDS.length} boards, ${usajobs.jobs.length} from USAJOBS, ${remotive.jobs.length} from Remotive, ${workday.jobs.length} from Workday, and ${statejobs.jobs.length} from StateJobsNY, ${(body.length / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - started) / 1000)} s.`);
  if (failed.length) console.error(`Boards that failed: ${failed.map((f) => `${f.board.slug} (${f.error})`).join(", ")}`);
  if (jobs.length < 1000) throw new Error(`Only ${jobs.length} jobs: the index was not stored, so yesterday's stays live.`);

  // 2. Store it. The Worker writes the body to KV without parsing it.
  if (!DRY) {
    // Stored already gzipped at the highest level: about a third smaller than Cloudflare's on-the-fly compression.
    const packed = gzipSync(body, { level: 9 });
    const stored = await api<{ bytes: number }>("/api/runner/index", {
      method: "PUT",
      body: packed,
      headers: { "Content-Type": "application/json", "Content-Encoding": "gzip", "Content-Length": String(packed.length), "X-Index-Built": index.builtAt },
    });
    console.log(`Stored the index (${stored.bytes} bytes gzipped).`);
  }

  // 3. Digests. Weekly ones go on Mondays. --index-only stores the index and sends nothing.
  if (args.has("--index-only")) return;
  const { browsers } = await api<{ browsers: DigestBrowser[] }>("/api/runner/state");
  const monday = new Date().getDay() === 1;
  const extraCache = new Map<string, Job[]>();
  const sendFailures: string[] = [];
  for (const browser of browsers) {
    if (!args.has("--send-all") && browser.digest.frequency === "weekly" && !monday) continue;
    // Companies this person added in the page.
    const extra: Job[] = [];
    for (const board of browser.boards) {
      const key = `${board.source}:${board.slug}`;
      if (BOARDS.some((b) => b.source === board.source && b.slug === board.slug)) continue;
      if (!extraCache.has(key)) extraCache.set(key, (await fetchBoard(board, geo)).jobs);
      extra.push(...extraCache.get(key)!);
    }
    // Jobs from other sites, through the Worker's cached Jooble search. Copies of index jobs are dropped.
    for (const q of joobleQueries(browser.prefs)) {
      const key = `jooble:${joobleKey(q)}`;
      if (!extraCache.has(key)) {
        const found = await api<{ jobs?: JoobleJob[]; limited?: boolean }>(`/api/search?${new URLSearchParams({ k: q.keywords, l: q.location, r: String(q.radiusKm) })}`).catch((error: Error) => {
          console.error(`Jooble: ${error.message}`);
          return { jobs: [] as JoobleJob[] };
        });
        const isCopy = copyFinder(jobs);
        extraCache.set(key, readJooble(found.jobs ?? [], geo, browser.prefs.home?.country).filter((j) => !isCopy(j)));
      }
      extra.push(...extraCache.get(key)!);
    }
    // Remote jobs from Himalayas, through the Worker's cached search.
    for (const x of himalayasQueries(browser.prefs)) {
      const key = `himalayas:${x.q.toLowerCase()}|${x.country}`;
      if (!extraCache.has(key)) {
        const found = await api<{ jobs?: HimalayasJob[] }>(`/api/remote?${new URLSearchParams(x)}`).catch((error: Error) => {
          console.error(`Himalayas: ${error.message}`);
          return { jobs: [] as HimalayasJob[] };
        });
        extraCache.set(key, readHimalayas(found.jobs ?? []));
      }
      extra.push(...extraCache.get(key)!);
    }
    const sent = new Set(browser.sent);
    const wasSentCopy = copyFinder([...jobs.filter((j) => sent.has(j.id)), ...readSentSignatures(browser.sent)]);
    const fresh = dedupeByCopy(
      rank([...jobs, ...extra], browser.prefs).filter((r) => !sent.has(r.job.id) && !wasSentCopy(r.job)),
      (r) => r.job,
    );
    if (!fresh.length) {
      console.log(`No new matches for ${browser.digest.email}.`);
      continue;
    }
    const top = fresh.slice(0, MAX_PER_EMAIL);
    const stopUrl = `${API_BASE}/stop?${new URLSearchParams({ b: browser.id, t: browser.digest.stopToken })}`;
    const email = buildDigest(top, fresh.length, browser.digest.frequency, stopUrl);
    if (DRY) {
      console.log(`\nTo: ${browser.digest.email}\nSubject: ${email.subject}\n\n${email.text.slice(0, 1500)}`);
      continue;
    }
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
      try {
        // Every match counts as sent (by both ID and title+company signature), so tomorrow's
        // email lists only jobs that are new by then—even if Jooble rotates IDs or a board fails.
        const sentIds = fresh.slice(0, 1500).flatMap((m) => [m.job.id, sentSignature(m.job)]);
        const r = await api<{ ok?: boolean; id?: string }>("/api/runner/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ browser: browser.id, ...email, sentIds }),
        });
        ok = !!r.ok;
        if (ok) console.log(`Sent "${email.subject}" to ${browser.digest.email} (${r.id}).`);
      } catch (error) {
        if (attempt === 3) sendFailures.push(`${browser.digest.email}: ${(error as Error).message}`);
        else await new Promise((r) => setTimeout(r, attempt * 5000));
      }
    }
  }
  if (failed.length > BOARDS.length / 4) notify("Job index: many boards failed", `${failed.length} of ${BOARDS.length} boards did not answer.`);
  if (sendFailures.length) notify("Job digest did not send", sendFailures.join(" "));
}

main().catch((error) => {
  console.error(`${new Date().toISOString()} ${(error as Error).message}`);
  notify("Job index did not build", (error as Error).message);
  process.exit(1);
});

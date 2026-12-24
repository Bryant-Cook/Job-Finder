// worker/index.ts
// Cloudflare Worker for the Job Finder (jobs.morningreadout.com). It serves the
// static Next.js export from ./out, plus:
//   /api/index    the daily job index the Mac builds (KV key "index")
//   /api/board    a relay to one public Greenhouse, Lever, or Ashby board, for
//                 companies people add themselves (those APIs block browser calls)
//   /api/me, /api/digest   one browser's morning email settings
//   /api/runner/* the Mac job: read digests, store the index, send emails
// It never parses job data: the free plan's 10 ms CPU limit is too short, so the
// index is stored and served as a stream, and ranking happens in the browser and on the Mac.

import { cleanBoards, cleanPreferences } from "../src/lib/prefs";
import { joobleKey, trimJooble, type JoobleQuery } from "../src/lib/jooble-api";
import { HIMALAYAS_PAGES, HIMALAYAS_SEARCH, trimHimalayas } from "../src/lib/remote-boards-api";
import { API, SLUG } from "../src/lib/sources";
import type { Board, Preferences, Source } from "../src/lib/types";

interface Env {
  ASSETS: Fetcher;
  DATA: KVNamespace;
  EMAIL?: SendEmail;
  RUNNER_TOKEN?: string;
  REPORT_FROM?: string;
  CF_EMAIL_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Jooble's API key, a secret. Without it, /api/search answers with no jobs. */
  JOOBLE_KEY?: string;
}

interface Digest {
  email: string;
  frequency: "daily" | "weekly";
  stopToken: string;
}

interface BrowserRecord {
  digest?: Digest;
  prefs?: Preferences;
  boards?: Board[];
  /** Jobs already emailed, so a digest only lists new ones. */
  sent?: string[];
  lastSent?: string;
  updatedAt: string;
}

const BROWSER_COOKIE = "jf_browser";
const APP_HEADER = "job-finder";
const EMAIL_RE = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,255}\.[a-z]{2,}$/i;
const MAX_SENT = 3000;
const INDEX_MAX_BYTES = 24 * 1024 * 1024;

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}

function noIndex(response: Response): Response {
  const out = new Response(response.body, response);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function fromApp(request: Request): boolean {
  if (request.headers.get("X-Requested-With") !== APP_HEADER) return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return new URL(origin).host === new URL(request.url).host;
}

// Jooble allows 100 searches a day on the free plan. Stop a little short, and
// keep each answer 12 hours so people with the same search share one call.
const JOOBLE_DAILY_CAP = 90;
const JOOBLE_CACHE_SECONDS = 12 * 60 * 60;

async function sha(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** GET /api/search?k=&l=&r= : one Jooble search, from the cache when it can be. */
async function joobleSearch(request: Request, env: Env, url: URL): Promise<Response> {
  const runner = fromRunner(request, env);
  if (!runner && !fromApp(request)) return json({ error: "This API only answers the Job Finder app." }, 403);
  const query: JoobleQuery = { keywords: (url.searchParams.get("k") ?? "").slice(0, 200), location: (url.searchParams.get("l") ?? "").slice(0, 100), radiusKm: Number(url.searchParams.get("r")) || 40 };
  if (!query.keywords.trim()) return json({ error: "Name a job title to search for." }, 400);
  if (!env.JOOBLE_KEY) return json({ jobs: [], unavailable: true });
  const cacheKey = `jooble:${await sha(joobleKey(query))}`;
  const cached = await env.DATA.get(cacheKey, "text");
  if (cached) return new Response(cached, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" } });
  if (!runner && (await limited(request, env, "search"))) return json({ jobs: [], error: "Too many searches. Wait a minute and try again." }, 429);
  const day = new Date().toISOString().slice(0, 10);
  const used = Number((await env.DATA.get(`jooble-day:${day}`)) ?? "0");
  if (used >= JOOBLE_DAILY_CAP) return json({ jobs: [], limited: true });
  await env.DATA.put(`jooble-day:${day}`, String(used + 1), { expirationTtl: 2 * 24 * 60 * 60 });
  const res = await fetch(`https://jooble.org/api/${env.JOOBLE_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keywords: query.keywords, location: query.location, radius: String(query.radiusKm), page: "1", ResultOnPage: "50" }),
  });
  if (!res.ok) return json({ jobs: [], error: `Jooble answered HTTP ${res.status}.` }, 502);
  const body = (await res.json()) as { totalCount?: number; jobs?: Array<Record<string, unknown>> };
  const out = JSON.stringify({ jobs: (body.jobs ?? []).map(trimJooble), total: body.totalCount ?? 0, searchedAt: new Date().toISOString() });
  await env.DATA.put(cacheKey, out, { expirationTtl: JOOBLE_CACHE_SECONDS });
  return new Response(out, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" } });
}

/** GET /api/remote?q=&country= : one Himalayas search (remote jobs), cached 12 hours. No key needed. */
async function himalayasSearch(request: Request, env: Env, url: URL): Promise<Response> {
  const runner = fromRunner(request, env);
  if (!runner && !fromApp(request)) return json({ error: "This API only answers the Job Finder app." }, 403);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const country = (url.searchParams.get("country") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  if (!q) return json({ error: "Name a job title to search for." }, 400);
  const cacheKey = `himalayas:${await sha(`${q.toLowerCase()}|${country}`)}`;
  const cached = await env.DATA.get(cacheKey, "text");
  if (cached) return new Response(cached, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" } });
  if (!runner && (await limited(request, env, "search"))) return json({ jobs: [], error: "Too many searches. Wait a minute and try again." }, 429);
  const pages = await Promise.all(
    Array.from({ length: HIMALAYAS_PAGES }, (_, i) =>
      fetch(`${HIMALAYAS_SEARCH}?${new URLSearchParams({ q, ...(country ? { country } : {}), page: String(i + 1) })}`, { headers: { "User-Agent": "MorningReadoutJobs/1.0" } })
        .then((r) => (r.ok ? (r.json() as Promise<{ jobs?: Array<Record<string, unknown>> }>) : { jobs: [] }))
        .catch(() => ({ jobs: [] as Array<Record<string, unknown>> })),
    ),
  );
  const out = JSON.stringify({ jobs: pages.flatMap((p) => p.jobs ?? []).map(trimHimalayas) });
  await env.DATA.put(cacheKey, out, { expirationTtl: JOOBLE_CACHE_SECONDS });
  return new Response(out, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" } });
}

function fromRunner(request: Request, env: Env): boolean {
  return !!env.RUNNER_TOKEN && request.headers.get("Authorization") === `Bearer ${env.RUNNER_TOKEN}`;
}

async function limited(request: Request, env: Env, bucket: string): Promise<boolean> {
  if (!env.LIMITER) return false;
  const { success } = await env.LIMITER.limit({ key: `${bucket}:${request.headers.get("CF-Connecting-IP") ?? "unknown"}` });
  return !success;
}

async function recipients(env: Env): Promise<Map<string, boolean> | null> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return null;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses?per_page=50`, {
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { result?: Array<{ email: string; verified?: string | null }> };
  return new Map((body.result ?? []).map((a) => [a.email.toLowerCase(), !!a.verified]));
}

async function addRecipient(env: Env, email: string): Promise<boolean> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return false;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return res.ok;
}

async function readBrowser(env: Env, id: string): Promise<BrowserRecord> {
  return (await env.DATA.get<BrowserRecord>(`browser:${id}`, "json")) ?? { updatedAt: new Date().toISOString() };
}

async function writeBrowser(env: Env, id: string, record: BrowserRecord) {
  record.updatedAt = new Date().toISOString();
  await env.DATA.put(`browser:${id}`, JSON.stringify(record));
}

/** The daily index, streamed from KV without parsing it. */
async function serveIndex(env: Env): Promise<Response> {
  const { value, metadata } = await env.DATA.getWithMetadata<{ builtAt?: string }>("index", "stream");
  if (!value) return json({ error: "The job index is not built yet. Try again later." }, 503);
  // The stored bytes are already gzipped: "manual" sends them as they are.
  return new Response(value, {
    encodeBody: "manual",
    headers: {
      "Content-Encoding": "gzip",
      "Content-Type": "application/json; charset=utf-8",
      // Browsers keep it 10 minutes. The index changes once a day.
      "Cache-Control": "public, max-age=600",
      "X-Index-Built": metadata?.builtAt ?? "",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Relays one public board, cached for 30 minutes at Cloudflare's edge. */
async function relayBoard(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromApp(request)) return json({ error: "This API only answers the Job Finder app." }, 403);
  if (await limited(request, env, "board")) return json({ error: "Too many boards at once. Wait a minute and try again." }, 429);
  const source = url.searchParams.get("source") as Source | null;
  const slug = (url.searchParams.get("slug") ?? "").toLowerCase();
  if (!source || !(source in API) || !SLUG.test(slug)) return json({ error: "Name a Greenhouse, Lever, or Ashby board." }, 400);
  const upstream = await fetch(API[source](slug), { cf: { cacheTtl: 1800, cacheEverything: true }, headers: { Accept: "application/json" } });
  if (upstream.status === 404) return json({ error: "That board does not exist, or it has no public job list." }, 404);
  if (!upstream.ok) return json({ error: `The board answered with HTTP ${upstream.status}.` }, 502);
  return new Response(upstream.body, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, max-age=600" } });
}

async function browserApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromApp(request)) return json({ error: "This API only answers the Job Finder app." }, 403);
  const existing = cookie(request, BROWSER_COOKIE);
  const id = existing && /^[0-9a-f-]{36}$/.test(existing) ? existing : crypto.randomUUID();
  const reply = (body: unknown, status = 200) => {
    const res = json(body, status);
    if (id !== existing) res.headers.append("Set-Cookie", `${BROWSER_COOKIE}=${id}; Max-Age=63072000; Path=/; HttpOnly; Secure; SameSite=Lax`);
    return res;
  };
  if (request.method !== "GET" && (await limited(request, env, "write"))) return reply({ error: "Too many changes. Wait a minute and try again." }, 429);
  const record = await readBrowser(env, id);
  const view = async () => {
    if (!record.digest) return { digest: null };
    const known = await recipients(env);
    return { digest: { email: record.digest.email, frequency: record.digest.frequency, confirmed: known?.get(record.digest.email.toLowerCase()) ?? null } };
  };

  if (url.pathname === "/api/me" && request.method === "GET") {
    // Roughly where the visitor is, from Cloudflare's reading of their connection. The page
    // uses it only to start a first visit near home. Nothing about it is stored.
    const cf = (request as Request & { cf?: { latitude?: string; longitude?: string } }).cf;
    const lat = Number(cf?.latitude);
    const lon = Number(cf?.longitude);
    return reply({ ...(await view()), ...(Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? { near: { lat, lon } } : {}) });
  }

  if (url.pathname === "/api/digest") {
    if (request.method === "DELETE") {
      delete record.digest;
      delete record.prefs;
      delete record.boards;
      delete record.sent;
      await writeBrowser(env, id, record);
      return reply({ digest: null });
    }
    let body: { email?: unknown; frequency?: unknown; prefs?: unknown; boards?: unknown };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return reply({ error: "Send JSON." }, 400);
    }
    // PUT keeps an existing digest's search in step with the page.
    if (request.method === "PUT") {
      if (!record.digest) return reply({ error: "There is no morning email to update." }, 404);
      record.prefs = cleanPreferences(body.prefs);
      record.boards = cleanBoards(body.boards);
      await writeBrowser(env, id, record);
      return reply(await view());
    }
    if (request.method === "POST") {
      const email = typeof body.email === "string" ? body.email.trim() : "";
      if (!EMAIL_RE.test(email)) return reply({ error: "Enter an email address, like you@example.com." }, 400);
      const known = await recipients(env);
      if (!known) return reply({ error: "Emails are not set up on this server yet." }, 503);
      let confirmed = known.get(email.toLowerCase());
      if (confirmed === undefined) {
        if (!(await addRecipient(env, email))) return reply({ error: "Cloudflare would not add that address. Check it and try again." }, 502);
        confirmed = false;
      }
      const sameAddress = record.digest?.email.toLowerCase() === email.toLowerCase();
      record.digest = { email, frequency: body.frequency === "weekly" ? "weekly" : "daily", stopToken: record.digest?.stopToken ?? crypto.randomUUID() };
      record.prefs = cleanPreferences(body.prefs);
      record.boards = cleanBoards(body.boards);
      if (!sameAddress) record.sent = [];
      await writeBrowser(env, id, record);
      return reply({ digest: { email, frequency: record.digest.frequency, confirmed } });
    }
  }
  return reply({ error: "Unknown request." }, 404);
}

async function runnerApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (!fromRunner(request, env)) return json({ error: "Not allowed." }, 403);

  if (url.pathname === "/api/runner/state" && request.method === "GET") {
    const browsers = [];
    let cursor: string | undefined;
    do {
      const page = await env.DATA.list({ prefix: "browser:", cursor });
      for (const key of page.keys) {
        const record = await env.DATA.get<BrowserRecord>(key.name, "json");
        if (record?.digest && record.prefs) {
          browsers.push({ id: key.name.slice(8), digest: record.digest, prefs: record.prefs, boards: record.boards ?? [], sent: record.sent ?? [], lastSent: record.lastSent ?? null });
        }
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return json({ browsers });
  }

  // The index arrives gzipped and goes straight to KV, unparsed and still compressed.
  if (url.pathname === "/api/runner/index" && request.method === "PUT") {
    const size = Number(request.headers.get("Content-Length") ?? "0");
    if (!request.body || !size || size > INDEX_MAX_BYTES) return json({ error: "Send the index with a Content-Length under 24 MB." }, 400);
    if (request.headers.get("Content-Encoding") !== "gzip") return json({ error: "Send the index gzipped." }, 400);
    const builtAt = request.headers.get("X-Index-Built") ?? new Date().toISOString();
    // The raw body keeps the gzip bytes: Workers do not unzip request.body for us when it is read as a stream.
    await env.DATA.put("index", await request.arrayBuffer(), { metadata: { builtAt } });
    return json({ ok: true, bytes: size });
  }

  if (url.pathname === "/api/runner/send" && request.method === "POST") {
    const body = (await request.json()) as { browser?: string; subject?: string; html?: string; text?: string; sentIds?: string[] };
    if (!body.browser || !/^[0-9a-f-]{36}$/.test(body.browser) || !body.subject || !body.html || !body.text) return json({ error: "Send browser, subject, html, and text." }, 400);
    const record = await env.DATA.get<BrowserRecord>(`browser:${body.browser}`, "json");
    if (!record?.digest) return json({ error: "That browser has no morning email." }, 404);
    if (!env.EMAIL) return json({ error: "The EMAIL binding is missing." }, 500);
    try {
      const result = await env.EMAIL.send({
        from: { name: "Morning Readout", email: env.REPORT_FROM ?? "reports@morningreadout.com" },
        to: record.digest.email,
        subject: body.subject.slice(0, 200),
        html: body.html,
        text: body.text,
      });
      const incoming = Array.isArray(body.sentIds) ? body.sentIds.filter((s) => typeof s === "string").slice(0, MAX_SENT) : [];
      record.sent = Array.from(new Set([...(record.sent ?? []), ...incoming])).slice(-MAX_SENT);
      record.lastSent = new Date().toISOString();
      await env.DATA.put(`browser:${body.browser}`, JSON.stringify(record));
      return json({ ok: true, id: result.messageId });
    } catch (error) {
      return json({ error: `Cloudflare did not send the email: ${(error as Error).message}` }, 502);
    }
  }
  return json({ error: "Unknown request." }, 404);
}

async function stopLink(env: Env, url: URL): Promise<Response> {
  const page = (message: string, status = 200) =>
    new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Job Finder</title><link rel="stylesheet" href="/notice.css"></head><body><main><h1>Job Finder</h1><p>${message}</p><p><a href="/">Open the Job Finder</a></p></main></body></html>`,
      { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
    );
  const id = url.searchParams.get("b") ?? "";
  const token = url.searchParams.get("t") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return page("This link is not complete.", 400);
  const record = await env.DATA.get<BrowserRecord>(`browser:${id}`, "json");
  if (!record?.digest || record.digest.stopToken !== token) return page("These emails were already stopped, or the link is not complete.", 404);
  delete record.digest;
  await writeBrowser(env, id, record);
  return page("Stopped. You will not get more job emails.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/stop" || url.pathname === "/stop/") return noIndex(await stopLink(env, url));
    // Pages are open to search engines; the email links and the API are not.
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (url.pathname === "/api/index" && request.method === "GET") return noIndex(await serveIndex(env));
    if (url.pathname === "/api/board" && request.method === "GET") return noIndex(await relayBoard(request, env, url));
    if (url.pathname === "/api/search" && request.method === "GET") return noIndex(await joobleSearch(request, env, url));
    if (url.pathname === "/api/remote" && request.method === "GET") return noIndex(await himalayasSearch(request, env, url));
    if (url.pathname.startsWith("/api/runner/")) return noIndex(await runnerApi(request, env, url));
    return noIndex(await browserApi(request, env, url));
  },
} satisfies ExportedHandler<Env>;

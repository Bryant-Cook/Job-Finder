// src/lib/jooble-api.ts
// The parts of the Jooble code the Worker needs: the search shape, its cache
// key, and the trimmed job it stores. No imports, so the Worker stays small.

/** One Jooble search: the words, the place, and how far around it. */
export interface JoobleQuery {
  keywords: string;
  location: string;
  /** Kilometers. Jooble pads results with far places, so the page filters by distance again. */
  radiusKm: number;
}

/** The fields of a Jooble job that the Worker keeps. */
export interface JoobleJob {
  id: string;
  title: string;
  location: string;
  snippet: string;
  salary: string;
  link: string;
  company: string;
  source: string;
  updated: string;
  /** Jooble's job type, like "Full-time" or "Contract". Older cached answers lack it. */
  type?: string;
}

/** The same search always gives the same key, so the Worker can share one answer. */
export function joobleKey(q: JoobleQuery): string {
  return [q.keywords.toLowerCase().replace(/\s+/g, " "), q.location.toLowerCase(), q.radiusKm].join("|");
}

const strip = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .replace(/^\W*\.\.\.|\.\.\.\W*$/g, "")
    .trim();

/** Trims a raw Jooble job to the fields the site keeps. The Worker stores this shape. */
export function trimJooble(raw: Record<string, unknown>): JoobleJob {
  const s = (k: string) => (typeof raw[k] === "string" ? (raw[k] as string) : "");
  return {
    // The id in the link is exact. Jooble's numeric id is too long for a JavaScript number
    // and loses its last digits, so two jobs could share one.
    id: s("link").match(/\/(?:jdp|away)\/(-?\d+)/)?.[1] ?? String(raw.id ?? s("link")),
    title: strip(s("title")),
    location: s("location").trim(),
    snippet: strip(s("snippet")).slice(0, 400),
    salary: s("salary").trim(),
    link: s("link"),
    company: strip(s("company")),
    source: s("source"),
    updated: s("updated"),
    type: s("type").trim(),
  };
}

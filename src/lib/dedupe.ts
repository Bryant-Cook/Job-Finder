// src/lib/dedupe.ts
// Deduplicates jobs across sources (e.g. a remote board copy of a company board
// posting) and across morning digests via normalized title+company signatures.

import type { Job } from "./types";

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const SEEN_PREFIX = "seen:";

/**
 * A stable title+company key stored alongside job IDs in `sent`, so a job that
 * reappears under another source or ID is never emailed twice.
 */
export function sentSignature(job: Pick<Job, "title" | "company">): string {
  return `${SEEN_PREFIX}${squash(job.title)}|${squash(job.company)}`;
}

/** Reads `seen:<title>|<company>` entries back into job-shaped pairs for `copyFinder`. */
export function readSentSignatures(sent: string[]): Array<Pick<Job, "title" | "company">> {
  const out: Array<Pick<Job, "title" | "company">> = [];
  for (const entry of sent) {
    if (!entry.startsWith(SEEN_PREFIX)) continue;
    const sep = entry.indexOf("|", SEEN_PREFIX.length);
    if (sep === -1) continue;
    const title = entry.slice(SEEN_PREFIX.length, sep);
    const company = entry.slice(sep + 1);
    if (title && company) out.push({ title, company });
  }
  return out;
}

/**
 * Finds copies of jobs the page or digest already has. Two listings are the same
 * opening when the titles match and one company name starts with the other:
 * job sites often use the full legal name, like "Capital One Financial Corp"
 * for "Capital One".
 */
export function copyFinder(jobs: Pick<Job, "title" | "company">[]): (job: Pick<Job, "title" | "company">) => boolean {
  const byTitle = new Map<string, string[]>();
  for (const j of jobs) {
    const title = squash(j.title);
    byTitle.set(title, [...(byTitle.get(title) ?? []), squash(j.company)]);
  }
  return (job) => {
    const company = squash(job.company);
    return (byTitle.get(squash(job.title)) ?? []).some(
      (other) => other === company || (Math.min(other.length, company.length) >= 4 && (other.startsWith(company) || company.startsWith(other))),
    );
  };
}

/**
 * Drops duplicate copies of the same opening from a list, keeping the first
 * occurrence.
 */
export function dedupeByCopy<T>(items: T[], jobOf: (item: T) => Pick<Job, "title" | "company">): T[] {
  const kept: Pick<Job, "title" | "company">[] = [];
  const out: T[] = [];
  for (const item of items) {
    const j = jobOf(item);
    if (copyFinder(kept)(j)) continue;
    kept.push(j);
    out.push(item);
  }
  return out;
}

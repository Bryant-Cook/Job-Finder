// src/components/JobList.tsx
// One page of jobs. Each row says why the job matched and has Save, Applied,
// and Hide. Titles open the company's own posting in a new tab.
"use client";

import { levelLabel } from "@/lib/level";
import { ago, originalSearchUrl, type Ranked } from "@/lib/rank";
import { formatSalary } from "@/lib/salary";
import type { Job } from "@/lib/types";

interface Props {
  items: Ranked[];
  saved: Set<string>;
  applied: Set<string>;
  hidden: Set<string>;
  onSave: (job: Job) => void;
  onApplied: (job: Job) => void;
  onHide: (job: Job) => void;
}

// Jobs from job sites say where they were found: Remotive's terms ask for it, and it tells
// people the link opens that site's page first.
const FOUND_ON: Partial<Record<Job["source"], string>> = { jooble: "Found through Jooble", remotive: "Found on Remotive", himalayas: "Found on Himalayas", statejobsny: "Found on StateJobsNY" };

function whereText(r: Ranked): string {
  const job = r.job;
  const labels = job.places.map((p) => p.label);
  // Name the office closest to home first: "New York, NY + 5 more", not "Atlanta, GA + 5 more".
  const first = r.nearest ?? labels[0] ?? "";
  const more = labels.length > 1 ? ` + ${labels.length - 1} more` : "";
  if (job.workplace === "remote") return first ? `Remote, or ${first}${more}` : "Remote";
  return `${job.workplace === "hybrid" ? "Hybrid · " : ""}${first || "Location not listed"}${more}`;
}

export default function JobList({ items, saved, applied, hidden, onSave, onApplied, onHide }: Props) {
  return (
    <ol className="jobs">
      {items.map((r) => {
        const job = r.job;
        const isSaved = saved.has(job.id);
        const isApplied = applied.has(job.id);
        const isHidden = hidden.has(job.id);
        const when = ago(job.posted);
        // The row already shows place, pay, and level: the chips say only what matched the search.
        const reasons = r.reasons.filter((x) => x.startsWith("Title matches") || x.startsWith("Skills:"));
        return (
          <li key={job.id} className="job">
            <article className="job__body" aria-labelledby={`t-${job.id}`}>
              <h3 className="job__title" id={`t-${job.id}`}>
                {/* No "noreferrer": Jooble blocks clicks that do not say where they came from.
                    The browser sends only this site's address, never the search. */}
                <a href={job.url} target="_blank" rel="noopener">
                  {job.title}
                  <span className="visually-hidden"> at {job.company} (opens the posting in a new tab)</span>
                </a>
              </h3>
              <p className="job__meta">
                <span className="job__company">{job.company}</span>
                <span>{whereText(r)}</span>
                {r.distance !== null && !r.remoteMatch && <span>{r.reasons.find((x) => x.endsWith(" away"))}</span>}
                {job.salary && <span className="job__pay">{formatSalary(job.salary)}</span>}
                {job.level && <span>{levelLabel(job.level)}</span>}
                {job.contract && <span>Contract, part-time, or temporary</span>}
                {when && <span>{when}</span>}
                {FOUND_ON[job.source] && <span>{FOUND_ON[job.source]}</span>}
                {job.source === "jooble" && (
                  <span>
                    <a href={originalSearchUrl(job)} target="_blank" rel="noopener noreferrer">
                      Find the original posting
                      <span className="visually-hidden"> for {job.title} at {job.company} (opens a web search in a new tab)</span>
                    </a>
                  </span>
                )}
              </p>
              {reasons.length > 0 && (
                <ul className="job__why" aria-label="Why it matched">
                  {reasons.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              )}
            </article>
            <div className="job__actions">
              <button type="button" className={isSaved ? "button button--small button--on" : "button button--small"} aria-pressed={isSaved} onClick={() => onSave(job)}>
                {isSaved ? "Saved" : "Save"}
                <span className="visually-hidden"> {job.title} at {job.company}</span>
              </button>
              <button type="button" className={isApplied ? "button button--small button--on" : "button button--small"} aria-pressed={isApplied} onClick={() => onApplied(job)}>
                {isApplied ? "Applied" : "Mark applied"}
                <span className="visually-hidden"> {job.title} at {job.company}</span>
              </button>
              <button type="button" className="button button--small" onClick={() => onHide(job)}>
                {isHidden ? "Show again" : "Hide"}
                <span className="visually-hidden"> {job.title} at {job.company}</span>
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

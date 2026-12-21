// src/components/Companies.tsx
// Which companies the search covers, and adding more by pasting a job board link.
"use client";

import { useId, useState } from "react";
import { parseBoard } from "@/lib/sources";
import type { Board, JobIndex } from "@/lib/types";

interface Props {
  index: JobIndex | null;
  extra: Array<Board & { jobs: number | null; error?: string }>;
  onAdd: (board: Board) => void;
  onRemove: (board: Board) => void;
}

const SOURCE_NAMES = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };
// "plus 8,343 federal jobs from USAJOBS", for each job site beyond company boards.
const feedText = (index: JobIndex) =>
  (index.feeds ?? [])
    .filter((f) => f.jobs > 0)
    .map((f) => ` plus ${f.jobs.toLocaleString("en-US")} ${f.name === "USAJOBS" ? "federal jobs from USAJOBS" : `jobs from ${f.name}`}`)
    .join("");

export default function Companies({ index, extra, onAdd, onRemove }: Props) {
  const id = useId();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const built = index ? new Date(index.builtAt) : null;

  function add(event: React.FormEvent) {
    event.preventDefault();
    const board = parseBoard(text);
    if (!board) {
      setError("Paste a job board link from Greenhouse, Lever, or Ashby, like https://jobs.lever.co/company.");
      return;
    }
    if (index?.boards.some((b) => b.source === board.source && b.slug === board.slug) || extra.some((b) => b.source === board.source && b.slug === board.slug)) {
      setError("That company is already in the search.");
      return;
    }
    setError("");
    setText("");
    onAdd({ ...board, company: "" });
  }

  return (
    <section className="companies" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Companies</h2>
      <p className="muted">
        {index
          ? `${index.boards.length} companies${feedText(index)}, ${index.jobs.length.toLocaleString("en-US")} open jobs in all, updated ${built!.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. The list refreshes every morning.`
          : "Loading the company list..."}
      </p>

      <form className="add" onSubmit={add} noValidate>
        <div className="add__field">
          <label htmlFor={`${id}-board`}>Add a company</label>
          <input
            id={`${id}-board`}
            type="text"
            inputMode="url"
            placeholder="https://jobs.lever.co/company"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
            aria-invalid={!!error}
          />
        </div>
        <div className="add__field">
          <span className="schedule__spacer" aria-hidden="true">
            &nbsp;
          </span>
          <button type="submit" className="button button--primary">
            Add company
          </button>
        </div>
        <p className="field__hint add__hint" id={`${id}-hint`}>
          Paste the company&apos;s careers link if it is hosted on Greenhouse, Lever, or Ashby. Added companies stay in this browser.
        </p>
        {error && (
          <p className="field__error add__hint" id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
      </form>

      {extra.length > 0 && (
        <>
          <h3>Added by you</h3>
          <ul className="companies__added">
            {extra.map((b) => (
              <li key={`${b.source}:${b.slug}`}>
                <span>
                  <strong>{b.company || b.slug}</strong> <span className="muted">{SOURCE_NAMES[b.source]}</span>{" "}
                  <span className={b.error ? "companies__error" : "muted"}>{b.error ? b.error : b.jobs === null ? "Loading..." : `${b.jobs} jobs`}</span>
                </span>
                <button type="button" className="link-button" onClick={() => onRemove(b)}>
                  Remove<span className="visually-hidden"> {b.company || b.slug}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {index && (
        <details className="companies__all">
          <summary>See all {index.boards.length} companies</summary>
          <ul className="companies__list">
            {[...index.boards]
              .sort((a, b) => a.company.localeCompare(b.company))
              .map((b) => (
                <li key={`${b.source}:${b.slug}`}>
                  {b.company} <span className="muted">{b.error ? "did not load today" : b.jobs.toLocaleString("en-US")}</span>
                </li>
              ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// src/components/SearchForm.tsx
// The search: what job, where, how much, and how senior. Results update as
// the person types, so there is no submit button.
"use client";

import { useId, useState } from "react";
import PlacePicker from "./PlacePicker";
import { LEVELS } from "@/lib/level";
import { CURRENCIES, DISTANCES, MAX_AGES } from "@/lib/prefs";
import { shareLink } from "@/lib/share";
import type { Level, Preferences, WhereMode } from "@/lib/types";

interface Props {
  prefs: Preferences;
  onChange: (next: Preferences) => void;
  onReset: () => void;
}

const WHERE: Array<{ id: WhereMode; label: string }> = [
  { id: "either", label: "Remote or nearby" },
  { id: "remote", label: "Remote only" },
  { id: "near", label: "Nearby only" },
];

export default function SearchForm({ prefs, onChange, onReset }: Props) {
  const id = useId();
  const f = (name: string) => `${id}-${name}`;
  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => onChange({ ...prefs, [key]: value });
  const [copied, setCopied] = useState("");
  const copyLink = async () => {
    const link = shareLink(prefs, `${window.location.origin}/`);
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Link copied. Anyone who opens it sees this search.");
    } catch {
      window.prompt("Copy this link:", link);
    }
  };
  const toggleLevel = (level: Level) => set("levels", prefs.levels.includes(level) ? prefs.levels.filter((l) => l !== level) : [...prefs.levels, level]);

  return (
    <section className="search" aria-labelledby={f("title")}>
      <div className="search__head">
        <h2 id={f("title")}>Your search</h2>
        <div className="search__actions">
          <button type="button" className="link-button" onClick={copyLink}>
            Copy a link to this search
          </button>
          <button type="button" className="link-button" onClick={onReset}>
            Clear search
          </button>
        </div>
        <p className="search__copied" role="status" aria-live="polite">
          {copied}
        </p>
      </div>
      <form className="search__form" onSubmit={(e) => e.preventDefault()} role="search" aria-label="Job search">
        <div className="search__field search__field--wide">
          <label htmlFor={f("titles")}>Job titles</label>
          <input
            id={f("titles")}
            type="text"
            placeholder="therapist, help desk, front end engineer"
            value={prefs.titles}
            onChange={(e) => set("titles", e.target.value)}
            aria-describedby={f("titles-hint")}
          />
          <p className="field__hint" id={f("titles-hint")}>
            Separate with commas. A job&apos;s title must contain one. &quot;Help desk&quot; also finds &quot;Helpdesk&quot;, and &quot;Front end&quot; finds &quot;Frontend&quot;.
          </p>
        </div>
        <div className="search__field search__field--wide">
          <label htmlFor={f("skills")}>Skills</label>
          <input
            id={f("skills")}
            type="text"
            placeholder="cbt, telehealth, active directory, react"
            value={prefs.skills}
            onChange={(e) => set("skills", e.target.value)}
            aria-describedby={f("skills-hint")}
          />
          <p className="field__hint" id={f("skills-hint")}>
            Jobs that ask for these rank higher. Skills never remove a job.
          </p>
        </div>

        <fieldset className="search__field search__where">
          <legend>Where</legend>
          <div className="toggle">
            {WHERE.map((w) => (
              <label key={w.id} className="toggle__option">
                <input type="radio" name={f("where")} value={w.id} checked={prefs.where === w.id} onChange={() => set("where", w.id)} />
                <span>{w.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="search__field search__place">
          <PlacePicker home={prefs.home} onChange={(home) => set("home", home)} />
        </div>
        <div className="search__field search__distance">
          <label htmlFor={f("distance")}>Distance</label>
          <div className="search__pair">
            <span className="select">
              <select id={f("distance")} value={prefs.distance} onChange={(e) => set("distance", Number(e.target.value))} disabled={prefs.where === "remote"}>
                {DISTANCES.map((d) => (
                  <option key={d} value={d}>
                    Within {d}
                  </option>
                ))}
              </select>
            </span>
            <span className="select">
              <select aria-label="Distance unit" value={prefs.unit} onChange={(e) => set("unit", e.target.value === "km" ? "km" : "mi")} disabled={prefs.where === "remote"}>
                <option value="mi">miles</option>
                <option value="km">km</option>
              </select>
            </span>
          </div>
        </div>

        <div className="search__field">
          <label htmlFor={f("salary")}>Minimum salary, per year</label>
          <div className="search__pair">
            <input
              id={f("salary")}
              type="text"
              inputMode="numeric"
              placeholder="0"
              value={prefs.salaryFloor ? prefs.salaryFloor.toLocaleString("en-US") : ""}
              onChange={(e) => set("salaryFloor", Number(e.target.value.replace(/\D/g, "").slice(0, 8)) || 0)}
              aria-describedby={f("salary-hint")}
            />
            <span className="select">
              <select aria-label="Currency" value={prefs.currency} onChange={(e) => set("currency", e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <p className="field__hint" id={f("salary-hint")}>
            Removes jobs whose listed top pay is lower. Pay in another currency is not compared.
          </p>
          <label className="check">
            <input type="checkbox" checked={prefs.hideNoSalary} onChange={(e) => set("hideNoSalary", e.target.checked)} />
            Hide jobs that list no pay
          </label>
        </div>
        <div className="search__field">
          <label htmlFor={f("age")}>Posted</label>
          <span className="select">
            <select id={f("age")} value={prefs.maxAge} onChange={(e) => set("maxAge", Number(e.target.value))}>
              {MAX_AGES.map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? "Any time" : d === 1 ? "In the last day" : `In the last ${d} days`}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="search__field">
          <label htmlFor={f("companies")}>Always show jobs at</label>
          <input id={f("companies")} type="text" placeholder="adobe, nasa" aria-describedby={f("companies-hint")} value={prefs.companies} onChange={(e) => set("companies", e.target.value)} />
          <p className="field__hint" id={f("companies-hint")}>
            Every job at these companies shows, whatever its title, level, place, or pay.
          </p>
        </div>
        <div className="search__field">
          <label htmlFor={f("exclude")}>Leave out titles with</label>
          <input id={f("exclude")} type="text" placeholder="intern, manager" value={prefs.exclude} onChange={(e) => set("exclude", e.target.value)} />
          <label className="check">
            <input type="checkbox" checked={prefs.hideContract} onChange={(e) => set("hideContract", e.target.checked)} />
            Hide contract, part-time, &amp; temporary jobs
          </label>
        </div>

        <fieldset className="search__field search__levels">
          <legend>Level</legend>
          <div className="chips">
            {LEVELS.map((l) => (
              <label key={l.id} className="chip">
                <input type="checkbox" checked={prefs.levels.includes(l.id)} onChange={() => toggleLevel(l.id)} />
                <span>{l.label}</span>
              </label>
            ))}
          </div>
          <p className="field__hint">None picked means every level. Titles that name no level always stay in.</p>
        </fieldset>
      </form>
    </section>
  );
}

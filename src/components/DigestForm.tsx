"use client";
// src/components/DigestForm.tsx
// Emails new matches for the current search. The same form as the other
// Morning Readout tools: where it goes, how often, and one button.

import { useId, useState } from "react";
import { saveDigest, stopDigest, type DigestView } from "@/lib/client";
import type { Board, Preferences } from "@/lib/types";

interface Props {
  current: DigestView | null;
  prefs: Preferences;
  boards: Board[];
  onChange: (digest: DigestView | null) => void;
}

export default function DigestForm({ current, prefs, boards, onChange }: Props) {
  const ids = { title: useId(), email: useId(), when: useId() };
  const [email, setEmail] = useState(current?.email ?? "");
  const [frequency, setFrequency] = useState<"daily" | "weekly">(current?.frequency ?? "daily");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const empty = !prefs.titles.trim() && !prefs.skills.trim();

  // The saved address arrives after the page loads: fill the form when it does.
  const [shownFor, setShownFor] = useState(current);
  if (current !== shownFor) {
    setShownFor(current);
    if (current) {
      setEmail(current.email);
      setFrequency(current.frequency);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await saveDigest(email.trim(), frequency, prefs, boards);
    setBusy(false);
    if (result.error) return setMessage(result.error);
    onChange(result.digest);
    const when = frequency === "daily" ? "each morning there are new matches" : "on Mondays when there are new matches";
    setMessage(
      result.digest?.confirmed === false
        ? `Saved. Cloudflare sent a confirmation email to ${email.trim()}. Click its link, and emails start ${when}.`
        : `Saved. You will get an email ${when}.`,
    );
  }

  async function stop() {
    setBusy(true);
    const result = await stopDigest();
    setBusy(false);
    if (result.error) return setMessage(result.error);
    onChange(null);
    setMessage("Stopped. No more job emails will be sent.");
  }

  return (
    <form className="schedule" onSubmit={submit} aria-labelledby={ids.title}>
      <h2 className="schedule__title" id={ids.title}>
        Email me new matches
      </h2>
      <div className="schedule__row">
        <div className="schedule__field">
          <label htmlFor={ids.email}>Send to</label>
          <input id={ids.email} type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="schedule__field">
          <label htmlFor={ids.when}>How often</label>
          <span className="select">
            <select id={ids.when} value={frequency} onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}>
              <option value="daily">Every morning</option>
              <option value="weekly">Every Monday morning</option>
            </select>
          </span>
        </div>
        <div className="schedule__field">
          <span className="schedule__spacer" aria-hidden="true">
            &nbsp;
          </span>
          <button type="submit" className="button button--primary schedule__save" disabled={busy || empty}>
            {busy ? "Saving…" : current ? "Update email" : "Save email"}
          </button>
        </div>
      </div>
      <p className="field__hint">
        {empty
          ? "Add job titles or skills to your search first. The email uses the search above."
          : "The email lists jobs that match the search above and that it has not sent before. It skips days with nothing new. A new address gets one confirmation email from Cloudflare first."}
      </p>
      {current && (
        <p className="muted">
          Now sending {current.frequency === "daily" ? "every morning" : "every Monday morning"} to {current.email}
          {current.confirmed === false ? ", once the address confirms Cloudflare's email" : ""}. Changes to your search update it.{" "}
          <button type="button" className="link-button" onClick={stop} disabled={busy}>
            Stop these emails
          </button>
        </p>
      )}
      <p className="status" role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}

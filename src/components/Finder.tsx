"use client";
// src/components/Finder.tsx
// The whole tool: loads the daily index, keeps the search and marks in this
// browser, ranks as the person types, and shows matches, saved, applied, and hidden jobs.

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Companies from "./Companies";
import DigestForm from "./DigestForm";
import JobList from "./JobList";
import SearchForm from "./SearchForm";
import { getIndex, getMe, hasSavedPrefs, loadBoard, loadBoards, loadGeocoder, loadMarks, loadPrefs, saveBoards, saveMarks, savePrefs, searchHimalayas, searchJooble, syncDigest, type DigestView, type JoobleResult, type Marks } from "@/lib/client";
import { readSharedSearch } from "@/lib/share";
import { joobleKey, joobleQueries } from "@/lib/jooble";
import { cityLabel } from "@/lib/places";
import { himalayasQueries } from "@/lib/remote-boards";
import { rank, type Ranked } from "@/lib/rank";
import { DEFAULT_PREFERENCES, type Board, type Job, type JobIndex, type Preferences } from "@/lib/types";

type Tab = "matches" | "saved" | "applied" | "hidden";
type Sort = "best" | "newest" | "pay";
const PAGE = 50;

const asRanked = (jobs: Job[]): Ranked[] => jobs.map((job) => ({ job, score: 0, reasons: [], distance: null, remoteMatch: false }));
const payOf = (r: Ranked) => r.job.salary?.max ?? -1;
const newest = (a: Ranked, b: Ranked) => (Date.parse(b.job.posted ?? "") || 0) - (Date.parse(a.job.posted ?? "") || 0);

const openingKey = (j: Job) => `${j.title}|${j.company}`.toLowerCase().replace(/[^a-z0-9|]+/g, "");

export default function Finder() {
  const [index, setIndex] = useState<JobIndex | null>(null);
  const [loadError, setLoadError] = useState("");
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [boards, setBoards] = useState<Board[]>([]);
  const [extraJobs, setExtraJobs] = useState<Record<string, { jobs: Job[]; company: string; error?: string }>>({});
  const requested = useRef(new Set<string>());
  const [marks, setMarks] = useState<Marks>({ saved: {}, applied: {}, hidden: [] });
  const [digest, setDigest] = useState<DigestView | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("matches");
  const [sort, setSort] = useState<Sort>("best");
  const [paging, setPaging] = useState({ key: "", shown: PAGE });
  const [pickedCompany, setCompany] = useState("");
  const [announce, setAnnounce] = useState("");
  const [jooble, setJooble] = useState<{ key: string; result: JoobleResult } | null>(null);
  const listTop = useRef<HTMLHeadingElement>(null);

  // Load what this browser saved, then the index and the email settings.
  useEffect(() => {
    let live = true;
    // Effects run only in the browser, so localStorage is there.
    // A shared link carries a search in its #fragment. It replaces this browser's
    // saved search only after the person agrees, because that search may feed their email.
    const shared = readSharedSearch(window.location.hash);
    if (shared) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const useShared = shared !== null && (!hasSavedPrefs() || window.confirm("Open the shared search? It replaces the search saved in this browser."));
    const saved = hasSavedPrefs() || useShared;
    (async () => {
      // localStorage exists only in the browser, so the saved state loads after the first render.
      await Promise.resolve();
      if (!live) return;
      setPrefs(useShared && shared ? shared : loadPrefs());
      setBoards(loadBoards());
      setMarks(loadMarks());
      setReady(true);
    })();
    getIndex().then((result) => live && ("error" in result ? setLoadError(result.error) : setIndex(result)));
    getMe().then(async (me) => {
      if (!live || me.error) return;
      setDigest(me.digest ?? null);
      // First visit: start from the city the connection is in. The person can change it,
      // and once a search is saved this never runs again.
      if (!saved && me.near) {
        const city = (await loadGeocoder().catch(() => null))?.nearest(me.near.lat, me.near.lon);
        if (live && city) setPrefs((p) => (p.home ? p : { ...p, home: { label: cityLabel(city), lat: city.lat, lon: city.lon, country: city.country } }));
      }
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (ready) savePrefs(prefs);
  }, [prefs, ready]);
  useEffect(() => {
    if (ready) saveMarks(marks);
  }, [marks, ready]);
  useEffect(() => {
    if (ready) saveBoards(boards);
  }, [boards, ready]);

  // Keep a saved email in step with the search, a second after the last change.
  useEffect(() => {
    if (!ready || !digest) return;
    const timer = setTimeout(() => void syncDigest(prefs, boards), 1000);
    return () => clearTimeout(timer);
  }, [prefs, boards, digest, ready]);

  // Companies this browser added load through the Worker's relay.
  useEffect(() => {
    for (const b of boards) {
      const key = `${b.source}:${b.slug}`;
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      loadBoard(b).then((result) => setExtraJobs((all) => ({ ...all, [key]: result })));
    }
  }, [boards]);

  // Jooble fills in jobs from thousands of other sites: one search for the titles and
  // place, most of a second after typing stops. The Worker caches it for everyone.
  const searchPrefs = useDeferredValue(prefs);
  const queries = useMemo(() => (ready ? joobleQueries(searchPrefs) : []), [ready, searchPrefs]);
  const remoteQueries = useMemo(() => (ready ? himalayasQueries(searchPrefs) : []), [ready, searchPrefs]);
  const queryKey = [...queries.map(joobleKey), ...remoteQueries.map((x) => `remote:${x.q}|${x.country}`)].join(" + ");
  const homeCountry = searchPrefs.home?.country;
  useEffect(() => {
    if (!queries.length) return;
    let live = true;
    const key = queryKey;
    const timer = setTimeout(() => {
      // Jooble for every kind of job, Himalayas for remote ones. One status line covers both.
      Promise.all([searchJooble(queries, homeCountry), searchHimalayas(remoteQueries)]).then(
        ([result, remote]) => live && setJooble({ key, result: { ...result, jobs: [...result.jobs, ...remote], status: result.status === "off" && remote.length ? "ok" : result.status } }),
      );
    }, 900);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // queryKey stands for queries: new objects with the same searches must not search again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, homeCountry]);
  const joobleNow = jooble && jooble.key === queryKey ? jooble.result : null;
  const joobleStatus: JoobleResult["status"] | "searching" | null = !queryKey ? null : joobleNow ? joobleNow.status : "searching";

  // Normalized title and company of every index job, so a Jooble copy of the same opening is dropped.
  const indexOpenings = useMemo(() => new Set((index?.jobs ?? []).map(openingKey)), [index]);
  const allJobs = useMemo(() => {
    const extra = Object.values(extraJobs).flatMap((x) => x?.jobs ?? []);
    const fromJooble = (joobleNow?.jobs ?? []).filter((j) => !indexOpenings.has(openingKey(j)));
    if (!extra.length && !fromJooble.length) return index?.jobs ?? [];
    const seen = new Set((index?.jobs ?? []).map((j) => j.id));
    return [...(index?.jobs ?? []), ...extra.filter((j) => !seen.has(j.id)), ...fromJooble];
  }, [index, extraJobs, joobleNow, indexOpenings]);

  // Ranking 20,000 jobs takes a moment, so typing stays smooth and the list catches up.
  // Jobs marked as applied leave the matches and live in the Applied tab.
  const hidden = useMemo(() => new Set([...marks.hidden, ...Object.keys(marks.applied)]), [marks.hidden, marks.applied]);
  const matches = useMemo(() => rank(allJobs, searchPrefs, { hidden }), [allJobs, searchPrefs, hidden]);
  const stale = searchPrefs !== prefs;

  const topCompanies = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of matches) counts.set(m.job.company, (counts.get(m.job.company) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [matches]);

  // A company filter ends when no match is from that company any more.
  const company = pickedCompany && matches.some((m) => m.job.company === pickedCompany) ? pickedCompany : "";

  const list: Ranked[] = useMemo(() => {
    let items: Ranked[];
    if (tab === "saved") items = asRanked(Object.values(marks.saved));
    else if (tab === "applied") items = asRanked(Object.values(marks.applied)).sort((a, b) => ((b.job as Job & { appliedAt: string }).appliedAt ?? "").localeCompare((a.job as Job & { appliedAt: string }).appliedAt ?? ""));
    else if (tab === "hidden") {
      const byId = new Map(allJobs.map((j) => [j.id, j]));
      items = asRanked(marks.hidden.map((id) => byId.get(id)).filter((j): j is Job => !!j));
    } else items = company ? matches.filter((m) => m.job.company === company) : matches;
    if (tab === "matches" && sort === "newest") items = [...items].sort(newest);
    if (tab === "matches" && sort === "pay") items = [...items].sort((a, b) => payOf(b) - payOf(a) || b.score - a.score);
    return items;
  }, [tab, sort, company, matches, marks, allJobs]);

  // A new search, tab, sort, or company starts again at the first page.
  const listKey = `${tab}|${sort}|${company}|${matches.length}|${searchPrefs === prefs ? JSON.stringify(searchPrefs) : ""}`;
  const shown = paging.key === listKey ? paging.shown : PAGE;
  const showMore = () => setPaging({ key: listKey, shown: shown + PAGE });

  const toggleSaved = useCallback(
    (job: Job) => {
      const saved = { ...marks.saved };
      if (saved[job.id]) delete saved[job.id];
      else saved[job.id] = job;
      setMarks({ ...marks, saved });
      setAnnounce(saved[job.id] ? `Saved ${job.title}.` : `Removed ${job.title} from saved jobs.`);
    },
    [marks],
  );
  const toggleApplied = useCallback(
    (job: Job) => {
      const applied = { ...marks.applied };
      if (applied[job.id]) delete applied[job.id];
      else applied[job.id] = { ...job, appliedAt: new Date().toISOString() };
      setMarks({ ...marks, applied });
      setAnnounce(applied[job.id] ? `Marked ${job.title} as applied. It moved to the Applied tab.` : `Unmarked ${job.title}.`);
    },
    [marks],
  );
  const toggleHidden = useCallback(
    (job: Job) => {
      const isHidden = marks.hidden.includes(job.id);
      setMarks({ ...marks, hidden: isHidden ? marks.hidden.filter((h) => h !== job.id) : [...marks.hidden, job.id] });
      setAnnounce(isHidden ? `${job.title} is back in your matches.` : `Hid ${job.title}. Find it again under Hidden.`);
    },
    [marks],
  );

  const extraView = boards.map((b) => {
    const loaded = extraJobs[`${b.source}:${b.slug}`] as { jobs: Job[]; company: string; error?: string } | undefined;
    return { ...b, company: loaded?.company || b.company, jobs: loaded ? loaded.jobs.length : null, error: loaded?.error };
  });

  const counts = { matches: matches.length, saved: Object.keys(marks.saved).length, applied: Object.keys(marks.applied).length, hidden: marks.hidden.length };
  const TABS: Array<{ id: Tab; label: string }> = [
    { id: "matches", label: "Matches" },
    { id: "saved", label: "Saved" },
    { id: "applied", label: "Applied" },
    { id: "hidden", label: "Hidden" },
  ];
  const noHome = (prefs.where === "near" || prefs.where === "either") && !prefs.home;
  const fromJoobleCount = joobleStatus === "ok" || joobleStatus === "limited" ? matches.filter((r) => r.job.source === "jooble" || r.job.source === "himalayas").length : 0;
  const joobleText =
    joobleStatus === "searching"
      ? "Also searching other job sites..."
      : joobleStatus === "ok"
        ? fromJoobleCount
          ? `Includes ${fromJoobleCount.toLocaleString("en-US")} from other job sites, found through Jooble and Himalayas.`
          : "Other job sites had nothing more for this search."
        : joobleStatus === "limited"
          ? "Other job sites are paused until tomorrow: today's searches are used up. Company boards and federal jobs still show."
          : joobleStatus === "error"
            ? "Other job sites did not answer. Company boards and federal jobs still show."
            : "";

  return (
    <>
      <SearchForm prefs={prefs} onChange={setPrefs} onReset={() => setPrefs(DEFAULT_PREFERENCES)} />

      <section className="results" aria-labelledby="results-title" aria-busy={!index && !loadError}>
        <div className="results__head">
          <div>
            <h2 id="results-title" ref={listTop} tabIndex={-1}>
              {!index && !loadError ? "Loading jobs..." : tab === "matches" ? `${counts.matches.toLocaleString("en-US")} ${counts.matches === 1 ? "job matches" : "jobs match"}` : TABS.find((t) => t.id === tab)!.label}
            </h2>
            <p className="muted results__note">
              {loadError
                ? loadError
                : noHome && tab === "matches"
                  ? "Add your location to sort jobs by distance and hide remote jobs that are not open in your country."
                  : tab === "matches"
                    ? "Best match puts title matches, skills, pay, and new postings first."
                    : tab === "hidden"
                      ? "Hidden jobs stay out of your matches. Show one again to bring it back."
                      : "Kept in this browser, even after the posting closes."}
            </p>
            {tab === "matches" && (
              <p className="muted results__note" aria-live="polite">
                {joobleText}
              </p>
            )}
          </div>
          {tab === "matches" && (
            <div className="results__sort">
              <label htmlFor="sort">Sort</label>
              <span className="select">
                <select id="sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="best">Best match</option>
                  <option value="newest">Newest</option>
                  <option value="pay">Highest pay</option>
                </select>
              </span>
            </div>
          )}
        </div>

        <div className="tabs" role="group" aria-label="Which jobs to show">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? "tabs__tab tabs__tab--on" : "tabs__tab"} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label} <span className="tabs__count">{counts[t.id].toLocaleString("en-US")}</span>
            </button>
          ))}
        </div>

        {tab === "matches" && topCompanies.length > 1 && (
          <div className="facets" role="group" aria-label="Show one company">
            <button type="button" className={company ? "facet" : "facet facet--on"} aria-pressed={!company} onClick={() => setCompany("")}>
              All companies
            </button>
            {topCompanies.map(([name, n]) => (
              <button key={name} type="button" className={company === name ? "facet facet--on" : "facet"} aria-pressed={company === name} onClick={() => setCompany(company === name ? "" : name)}>
                {name} <span className="facet__count">{n}</span>
              </button>
            ))}
          </div>
        )}

        <div className={stale ? "results__list results__list--stale" : "results__list"}>
          {list.length > 0 ? (
            <JobList
              items={list.slice(0, shown)}
              saved={new Set(Object.keys(marks.saved))}
              applied={new Set(Object.keys(marks.applied))}
              hidden={hidden}
              onSave={toggleSaved}
              onApplied={toggleApplied}
              onHide={toggleHidden}
            />
          ) : (
            index && (
              <p className="empty-note">
                {tab === "matches"
                  ? "No jobs match every part of this search. Try fewer title words, a larger distance, or a lower salary floor."
                  : tab === "saved"
                    ? "No saved jobs yet. Press Save on a job to keep it here."
                    : tab === "applied"
                      ? "Nothing marked as applied yet. After you apply on a company's site, press Mark applied to track it here."
                      : "No hidden jobs."}
              </p>
            )
          )}
        </div>
        {list.length > shown && (
          <button type="button" className="button button--secondary results__more" onClick={showMore}>
            Show {Math.min(PAGE, list.length - shown)} more of {(list.length - shown).toLocaleString("en-US")}
          </button>
        )}
        <p className="visually-hidden" role="status" aria-live="polite">
          {announce}
        </p>
      </section>

      <DigestForm current={digest} prefs={prefs} boards={boards} onChange={setDigest} />

      <Companies
        index={index}
        extra={extraView}
        onAdd={(b) => setBoards((all) => [...all, b])}
        onRemove={(b) => {
          setBoards((all) => all.filter((x) => !(x.source === b.source && x.slug === b.slug)));
          setExtraJobs((all) => {
            const next = { ...all };
            delete next[`${b.source}:${b.slug}`];
            return next;
          });
        }}
      />
    </>
  );
}

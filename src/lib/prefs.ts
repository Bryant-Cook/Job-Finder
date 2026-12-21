// src/lib/prefs.ts
// Cleans saved preferences and company lists, so old or hand-edited data from
// localStorage or the Worker cannot break the page.

import { LEVELS } from "./level";
import { SLUG } from "./sources";
import { DEFAULT_PREFERENCES, type Board, type Home, type Level, type Preferences, type WhereMode } from "./types";

export const CURRENCIES = ["USD", "CAD", "GBP", "EUR", "AUD", "NZD", "CHF", "SEK", "NOK", "DKK", "PLN", "INR", "SGD", "JPY", "BRL", "MXN", "ILS"];
export const DISTANCES = [10, 25, 50, 100, 250];
export const MAX_AGES = [0, 1, 3, 7, 14, 30, 60, 90];

const text = (v: unknown, max = 400) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

function cleanHome(v: unknown): Home | null {
  const h = v as Partial<Home> | null;
  if (!h || typeof h.lat !== "number" || typeof h.lon !== "number" || Math.abs(h.lat) > 90 || Math.abs(h.lon) > 180) return null;
  return { label: text(h.label, 120) || "Your location", lat: h.lat, lon: h.lon, country: /^[A-Z]{2}$/.test(h.country ?? "") ? h.country! : "" };
}

export function cleanPreferences(raw: unknown): Preferences {
  const p = (raw ?? {}) as Partial<Record<keyof Preferences, unknown>>;
  const where: WhereMode = p.where === "remote" || p.where === "near" || p.where === "either" ? p.where : DEFAULT_PREFERENCES.where;
  const levelIds = LEVELS.map((l) => l.id);
  return {
    titles: text(p.titles),
    skills: text(p.skills),
    exclude: text(p.exclude),
    companies: text(p.companies, 600),
    where,
    home: cleanHome(p.home),
    distance: num(p.distance, 1, 1000, DEFAULT_PREFERENCES.distance),
    unit: p.unit === "km" ? "km" : "mi",
    salaryFloor: Math.round(num(p.salaryFloor, 0, 10_000_000, 0)),
    currency: typeof p.currency === "string" && CURRENCIES.includes(p.currency) ? p.currency : "USD",
    hideNoSalary: p.hideNoSalary === true,
    hideContract: p.hideContract === true,
    levels: Array.isArray(p.levels) ? (p.levels.filter((l) => levelIds.includes(l as Level)) as Level[]) : [],
    maxAge: num(p.maxAge, 0, 365, 0),
  };
}

export const MAX_EXTRA_BOARDS = 20;

export function cleanBoards(raw: unknown): Board[] {
  if (!Array.isArray(raw)) return [];
  const out: Board[] = [];
  for (const b of raw) {
    const board = b as Partial<Board>;
    if ((board.source === "greenhouse" || board.source === "lever" || board.source === "ashby") && typeof board.slug === "string" && SLUG.test(board.slug)) {
      if (!out.some((x) => x.source === board.source && x.slug === board.slug)) out.push({ source: board.source, slug: board.slug.toLowerCase(), company: text(board.company, 80) });
    }
    if (out.length >= MAX_EXTRA_BOARDS) break;
  }
  return out;
}

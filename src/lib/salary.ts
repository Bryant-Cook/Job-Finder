// src/lib/salary.ts
// Finds a pay range in posting text, like "$140,000 - $180,000" or
// "€70K–€90K per year" or "$65/hr", and turns it into a yearly range.

import type { Salary } from "./types";

const SYMBOLS: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
const CODES = ["USD", "CAD", "AUD", "NZD", "EUR", "GBP", "CHF", "SEK", "NOK", "DKK", "PLN", "INR", "SGD", "JPY", "BRL", "MXN", "ILS"];
const HOURS_PER_YEAR = 2080;

// The lowest believable full-time yearly pay in each currency. Lower numbers are
// usually monthly pay without the word "month", so they are left out, not guessed.
const YEARLY_FLOOR: Record<string, number> = { SEK: 150_000, NOK: 150_000, DKK: 150_000, PLN: 40_000, JPY: 2_000_000, INR: 200_000, BRL: 24_000, MXN: 100_000, ILS: 60_000 };
export const believable = (s: Salary) => s.min >= (YEARLY_FLOOR[s.currency] ?? 15_000);

function amount(digits: string, suffix: string | undefined): number {
  const n = Number(digits.replace(/[,\s]/g, ""));
  return /k/i.test(suffix ?? "") ? n * 1000 : n;
}

// One money value: an optional code or symbol, digits, an optional K, an optional code after.
const MONEY = String.raw`(?:(USD|CAD|AUD|NZD|EUR|GBP|CHF|SEK|NOK|DKK|PLN|INR|SGD|JPY|BRL|MXN|ILS)\s?)?(?:(CA\$|C\$|A\$|US\$|NZ\$|S\$|[$€£¥₹])\s?)?(\d{1,3}(?:[,\s]\d{3})+|\d+(?:\.\d+)?)\s?([kK])?(?:\s?(USD|CAD|AUD|NZD|EUR|GBP|CHF|SEK|NOK|DKK|PLN|INR|SGD|JPY|BRL|MXN|ILS))?`;
const RANGE = new RegExp(`${MONEY}\\s*(?:-|–|—|to|and)\\s*${MONEY}(?:\\s*(?:USD|CAD|EUR|GBP))?\\s*(per\\s+hour|/\\s?hr|/\\s?hour|an\\s+hour|hourly)?`, "g");

function currencyOf(code?: string, symbol?: string): string | null {
  if (code) return code.toUpperCase();
  if (!symbol) return null;
  if (symbol === "CA$" || symbol === "C$") return "CAD";
  if (symbol === "A$") return "AUD";
  if (symbol === "NZ$") return "NZD";
  if (symbol === "S$") return "SGD";
  if (symbol === "US$") return "USD";
  return SYMBOLS[symbol] ?? null;
}

// Words before a range that say it is base pay, and words that say it is not.
const PAY_WORDS = /(salary|base pay|pay range|pay scale|base compensation|compensation range|annual|yearly|hourly|wage|ote|on-target|target earnings|pay transparency)/i;
const NOT_PAY = /(equity|bonus|relocation|stipend|sign-on|signing|401\(?k|grant|stock|rsu|allowance|reimburse|budget|revenue|funding|raised|valuation|arr\b|customers)/i;
const MONTHLY = /^\s*(?:[A-Z]{3}\s*)?(per\s+month|\/\s?month|\/\s?mo\b|monthly|a\s+month)/i;

/**
 * The most believable pay range in the text. A range needs a currency, and a
 * yearly range must sit between 10,000 and 2,000,000, so years, team sizes,
 * and funding rounds are not read as pay. Ranges after words like "salary" win
 * over others, and ranges after words like "equity" or "bonus" never count.
 */
export function findSalary(text: string): Salary | undefined {
  if (!text) return undefined;
  let fallback: Salary | undefined;
  for (const m of text.matchAll(RANGE)) {
    const [, code1, sym1, d1, k1, codeAfter1, code2, sym2, d2, k2, codeAfter2, hourlyWord] = m;
    const at = m.index ?? 0;
    const after = text.slice(at + m[0].length, at + m[0].length + 16);
    const before = text.slice(Math.max(0, at - 140), at);
    // "$50 - $100 million" is funding, not pay.
    if (/^\s*(million|billion|mm?\b|bn?\b)/i.test(after)) continue;
    // Only the nearest sentence before the range says what it is.
    const lead = before.split(/[.!?\n]\s/).pop() ?? before;
    if (NOT_PAY.test(lead)) continue;
    const currency = currencyOf(code1 ?? codeAfter1 ?? code2 ?? codeAfter2, sym1 ?? sym2);
    if (!currency || (!CODES.includes(currency) && !Object.values(SYMBOLS).includes(currency))) continue;
    let min = amount(d1, k1 ?? (k2 && Number(d1.replace(/\D/g, "")) < 1000 ? k2 : undefined));
    let max = amount(d2, k2);
    if (min > max) [min, max] = [max, min];
    if (min === max) continue;
    if (MONTHLY.test(after)) {
      min *= 12;
      max *= 12;
    }
    const hourly = !!hourlyWord || (max < 500 && min >= 10);
    if (hourly) {
      if (max > 500) continue;
      min *= HOURS_PER_YEAR;
      max *= HOURS_PER_YEAR;
    }
    if (min < 10_000 || max > 2_000_000 || max / min > 4) continue;
    const salary: Salary = { min: Math.round(min), max: Math.round(max), currency, ...(hourly ? { hourly: true } : {}) };
    if (!believable(salary)) continue;
    if (PAY_WORDS.test(before)) return salary;
    fallback ??= salary;
  }
  return fallback;
}

/** Ashby's structured pay: the yearly salary part, when there is one. */
export function ashbySalary(comp: unknown): Salary | undefined {
  const parts = (comp as { summaryComponents?: Array<{ compensationType?: string; interval?: string; currencyCode?: string; minValue?: number | null; maxValue?: number | null }> } | null)?.summaryComponents ?? [];
  for (const p of parts) {
    if (p.compensationType !== "Salary" || !p.currencyCode || !p.minValue) continue;
    const max = p.maxValue ?? p.minValue;
    const salary: Salary | null =
      p.interval === "1 YEAR"
        ? { min: p.minValue, max, currency: p.currencyCode }
        : p.interval === "1 HOUR"
          ? { min: p.minValue * HOURS_PER_YEAR, max: max * HOURS_PER_YEAR, currency: p.currencyCode, hourly: true }
          : p.interval === "1 MONTH"
            ? { min: p.minValue * 12, max: max * 12, currency: p.currencyCode }
            : null;
    if (salary && believable(salary)) return salary;
  }
  return undefined;
}

/** "$140K – $180K" or "€70K – €90K". */
export function formatSalary(s: Salary): string {
  const sym = Object.entries(SYMBOLS).find(([, code]) => code === s.currency)?.[0];
  const one = (n: number) => `${sym ?? ""}${n >= 1000 ? `${Math.round(n / 1000)}K` : n}`;
  const range = s.min === s.max ? one(s.min) : `${one(s.min)} – ${one(s.max)}`;
  return sym ? range : `${range} ${s.currency}`;
}

const PER: Array<[RegExp, number, boolean]> = [
  [/\b(hour|hr|hourly)\b/i, HOURS_PER_YEAR, true],
  [/\b(day|daily)\b/i, 260, false],
  [/\b(week|weekly|wk)\b/i, 52, false],
  [/\b(month|monthly|mo)\b/i, 12, false],
];

/**
 * Short listed pay text, like "$30 - $32 per hour", "$116k", or "$55k - $65k",
 * as a yearly range. Figures that cannot be real yearly pay are dropped.
 */
export function listedPay(text: string): Salary | undefined {
  const nums = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k)?\b/gi)].map((m) => Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1));
  if (!nums.length || nums.some((n) => !Number.isFinite(n) || n <= 0)) return undefined;
  const per = PER.find(([re]) => re.test(text));
  const factor = per ? per[1] : 1;
  const min = Math.round(nums[0] * factor);
  const max = Math.round((nums[1] ?? nums[0]) * factor);
  const currency = SYMBOLS[text.trim()[0]] ?? "USD";
  const salary: Salary = per?.[2] ? { min, max, currency, hourly: true } : { min, max, currency };
  if (max < min || max > 1_000_000 || !believable(salary)) return undefined;
  return salary;
}

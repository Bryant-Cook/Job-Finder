// src/lib/level.ts
// Reads a job's level from its title. Many titles name no level: those stay unknown.

import type { Level } from "./types";

export const LEVELS: Array<{ id: Level; label: string }> = [
  { id: "intern", label: "Intern" },
  { id: "junior", label: "Junior" },
  { id: "mid", label: "Mid-level" },
  { id: "senior", label: "Senior" },
  { id: "staff", label: "Staff" },
  { id: "principal", label: "Principal" },
  { id: "manager", label: "Manager" },
  { id: "director", label: "Director and up" },
];

// "Product manager" and similar are individual roles, not people managers.
const IC_MANAGER = /\b(product|program|project|account|success|community|marketing|partner|content|brand|campaign|channel|social media|office|case|territory|relationship|sales)\s+manager\b/i;

export function levelOf(title: string): Level | undefined {
  const t = title.replace(/[()[\],/|–—-]/g, " ");
  if (/\b(intern|internship|co-?op)\b/i.test(t)) return "intern";
  if (/\b(director|vice president|vp|svp|evp|head of|chief|cto|cfo|ceo|coo)\b/i.test(t)) return "director";
  if (/\b(principal|distinguished|fellow)\b/i.test(t)) return "principal";
  if (/\bstaff\b/i.test(t)) return "staff";
  if (/\bmanager\b/i.test(t) && !IC_MANAGER.test(t)) return "manager";
  if (/\b(senior|sr\.?|lead|iii|iv)\b/i.test(t)) return "senior";
  if (/\b(junior|jr\.?|entry[ -]level|graduate|new grad|apprentice)\b/i.test(t) || /\b(engineer|developer|analyst|designer|scientist)\s+i\b/i.test(t)) return "junior";
  if (/\b(mid[ -]level|intermediate)\b/i.test(t) || /\b(engineer|developer|analyst|designer|scientist)\s+ii\b/i.test(t)) return "mid";
  return undefined;
}

export const levelLabel = (l: Level) => LEVELS.find((x) => x.id === l)?.label ?? l;

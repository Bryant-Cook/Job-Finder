// src/lib/share.ts
// A link that carries a whole search, so a person can send a ready search to
// someone else. The search rides in the address's #fragment, which the browser
// never sends to the server, so it stays out of server logs.

import { cleanPreferences } from "./prefs";
import type { Preferences } from "./types";

const KEY = "search";

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const bin = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** The page's address with this search in it. Empty fields are left out to keep the link short. */
export function shareLink(prefs: Preferences, base: string): string {
  const slim = Object.fromEntries(Object.entries(prefs).filter(([, v]) => v !== "" && v !== null && !(Array.isArray(v) && !v.length)));
  return `${base}#${KEY}=${toBase64Url(JSON.stringify(slim))}`;
}

/** The search in an address's #fragment, or null when there is none or it does not read. */
export function readSharedSearch(hash: string): Preferences | null {
  const code = new URLSearchParams(hash.replace(/^#/, "")).get(KEY);
  if (!code || code.length > 6000) return null;
  try {
    return cleanPreferences(JSON.parse(fromBase64Url(code)));
  } catch {
    return null;
  }
}

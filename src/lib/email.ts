// src/lib/email.ts
// Builds the morning job email. Email apps ignore stylesheets, so this HTML uses
// inline styles and tables: the one place inline styles are allowed. Colors match
// the app's dark theme.

import { originalSearchUrl, type Ranked } from "./rank";
import { formatSalary } from "./salary";

export const APP_URL = "https://jobs.morningreadout.com/";

const C = { bg: "#10141a", surface: "#171d25", line: "#2a3340", text: "#e8ecf1", muted: "#9aa6b4", accent: "#c3a6ff" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// No Roboto: a machine with only an italic Roboto installed shows the whole email in italics.
const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

function where(r: Ranked): string {
  const job = r.job;
  if (r.remoteMatch) return "Remote";
  const first = job.places[0]?.label ?? "";
  const more = job.places.length > 1 ? ` + ${job.places.length - 1} more` : "";
  return `${job.workplace === "hybrid" ? "Hybrid, " : ""}${first}${more}`;
}

export function buildDigest(matches: Ranked[], total: number, frequency: "daily" | "weekly", stopUrl: string, date = new Date()) {
  const day = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const subject = `${matches.length} new ${matches.length === 1 ? "job matches" : "jobs match"} your search`;
  const rows = matches
    .map((r) => {
      const job = r.job;
      const meta = [job.company, where(r), job.salary ? formatSalary(job.salary) : "", job.contract ? "Contract, part-time, or temporary" : ""].filter(Boolean).join(" · ");
      const why = r.reasons.filter((x) => !x.startsWith("Remote") && !/^[$€£]/.test(x)).slice(0, 3).join("; ");
      return `<tr><td style="padding:14px 0;border-bottom:1px solid ${C.line}">
<a href="${esc(job.url)}" style="${font};font-size:16px;font-weight:600;color:${C.accent};text-decoration:underline">${esc(job.title)}</a>
<p style="margin:4px 0 0;${font};font-size:14px;color:${C.text}">${esc(meta)}</p>
${why ? `<p style="margin:4px 0 0;${font};font-size:13px;color:${C.muted}">${esc(why)}</p>` : ""}
${job.source === "jooble" ? `<p style="margin:4px 0 0;${font};font-size:13px"><a href="${esc(originalSearchUrl(job))}" style="color:${C.accent};text-decoration:underline">Find the original posting</a></p>` : ""}
</td></tr>`;
    })
    .join("");
  const more = total > matches.length ? `<p style="margin:16px 0 0;${font};font-size:14px;color:${C.text}">${total - matches.length} more match your search. <a href="${APP_URL}" style="color:${C.accent}">See them all</a></p>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px">
<tr><td style="padding:0 0 16px"><p style="margin:0;${font};font-size:14px;font-weight:700;color:${C.accent}">Morning Readout: jobs</p>
<p style="margin:4px 0 0;${font};font-size:24px;font-weight:600;color:${C.text}">${esc(day)}</p></td></tr>
<tr><td style="padding:4px 20px 20px;background:${C.surface};border:1px solid ${C.line};border-radius:8px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table>
${more}
<p style="margin:16px 0 0;${font};font-size:13px;color:${C.muted}">Jobs come from the companies' own public job boards. Apply on each company's site.</p>
</td></tr>
<tr><td style="padding:16px 0 0;${font};font-size:12px;color:${C.muted}">You get this ${frequency === "daily" ? "every morning there are new matches" : "on Mondays when there are new matches"}, because this address was saved in the Job Finder and confirmed. <a href="${esc(stopUrl)}" style="color:${C.muted}">Stop these emails</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `Morning Readout: jobs, ${day}`,
    "",
    ...matches.map((r) => `${r.job.title}\n${[r.job.company, where(r), r.job.salary ? formatSalary(r.job.salary) : ""].filter(Boolean).join(", ")}\n${r.job.url}\n${r.job.source === "jooble" ? `Find the original posting: ${originalSearchUrl(r.job)}\n` : ""}`),
    total > matches.length ? `${total - matches.length} more match your search: ${APP_URL}` : APP_URL,
    "",
    `Stop these emails: ${stopUrl}`,
  ].join("\n");
  return { subject, html, text };
}

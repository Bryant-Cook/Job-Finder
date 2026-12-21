// src/lib/employment.ts
// Reads whether a job is contract or temporary work. Some sites state the job
// type in a field (Lever, Ashby, Remotive, Himalayas, Jooble, USAJOBS). Others,
// like Greenhouse, say it only in the title or the posting text, so the words
// are read too. The text rules look for plain statements such as
// "Employment type: Contract" or "This is a 6-month contract", never the bare
// word "contract", which postings use for many other things.

/** A job-type field from a site, like "Contract", "Contractor", or "Temporary". */
const TYPE = /\b(contract|contractor|temporary|temp|freelance|fixed[- ]term|seasonal|part[- ]time)\b/i;

// "Contract Manager" and "Contracts Analyst" are full-time jobs about contracts, not contract work.
const ABOUT_CONTRACTS = /\bcontracts?\s+(manager|management|administrator|administration|specialist|analyst|attorney|lawyer|counsel|negotiator|compliance|coordinator|officer|lead|director|associate)\b/gi;

const TITLE = /\b(contract|contractor|c2h|c2c|1099|temp|temporary|freelance|freelancer|fixed[- ]term|seasonal|part[- ]time|ai trainer)\b|\$\s?\d+(\.\d+)?\s?(\/|\s|per\s)\s?(hr|hour)\b/i;

// Sites that only hire contractors, mostly to train AI models, paid by the hour or the task.
const GIG_COMPANIES = /^(mercor|dataannotation|data annotation|outlier|alignerr|xperteez technology|remotasks|micro1|invisible technologies|handshake ai|elitebrain)\b/i;

const TEXT = [
  /\b(employment|job|position|role|work|engagement)\s+type\s*:?\s*(contract|contractor|temporary|temp|freelance|fixed[- ]term)\b/i,
  /\bthis (?:is|will be) an? (?:\d+[- ]?(?:month|week|year)s?\s+|short[- ]term\s+|long[- ]term\s+|remote\s+|hybrid\s+|full[- ]time\s+|part[- ]time\s+|w-?2\s+|paid\s+)*(contract|temporary|temp|freelance|fixed[- ]term)\b/i,
  /\b\d+\s*\+?\s*[- ]?(?:month|week)s?\s+(?:contract|assignment|engagement)\b/i,
  /\bcontract[- ]to[- ](?:hire|perm|permanent)\b/i,
  /\b(?:w-?2|1099|c2c|corp[- ]to[- ]corp)\s+(?:contract|only|position|role|basis)\b/i,
  /\b(independent contractor|freelance basis|contract basis|paid (?:hourly|per task)|per task)\b/i,
];

/** True when a job is contract, freelance, part-time, or temporary work. */
export function isContract(title: string, text = "", type = "", company = ""): boolean {
  if (type && TYPE.test(type)) return true;
  if (GIG_COMPANIES.test(company.trim())) return true;
  if (TITLE.test(title.replace(/[()[\],/|–—-]/g, " ").replace(ABOUT_CONTRACTS, " "))) return true;
  return TEXT.some((rule) => rule.test(text));
}

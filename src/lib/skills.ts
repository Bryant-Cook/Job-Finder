// src/lib/skills.ts
// A fixed list of skills to look for in postings. The index stores only the
// skills a posting names, not its whole text, so it stays small. The list covers
// many kinds of work, not only software.

// Each entry: the name shown, then other ways postings write it.
const SKILLS: Array<[string, ...string[]]> = [
  // Front end
  ["javascript", "js", "es6"],
  ["typescript", "ts"],
  ["react", "react.js", "reactjs"],
  ["next.js", "nextjs"],
  ["vue", "vue.js", "vuejs"],
  ["nuxt"],
  ["angular"],
  ["svelte", "sveltekit"],
  ["html"],
  ["css", "css3"],
  ["sass", "scss"],
  ["tailwind", "tailwindcss"],
  ["accessibility", "a11y", "wcag"],
  ["web performance", "core web vitals", "performance optimization"],
  ["design systems", "design system", "component library"],
  ["storybook"],
  ["redux"],
  ["graphql"],
  ["webpack"],
  ["vite"],
  ["jest"],
  ["playwright"],
  ["cypress"],
  ["testing library"],
  ["d3", "d3.js"],
  ["three.js", "webgl"],
  ["react native"],
  ["swift", "swiftui"],
  ["kotlin"],
  ["flutter"],
  ["ios"],
  ["android"],
  // Back end and data
  ["node.js", "nodejs", "node"],
  ["python"],
  ["java"],
  ["go", "golang"],
  ["rust"],
  ["ruby", "rails", "ruby on rails"],
  ["php"],
  ["laravel"],
  ["wordpress"],
  ["c#", ".net", "dotnet"],
  ["c++"],
  ["scala"],
  ["elixir"],
  ["sql"],
  ["postgresql", "postgres"],
  ["mysql"],
  ["mongodb"],
  ["redis"],
  ["kafka"],
  ["spark"],
  ["snowflake"],
  ["dbt"],
  ["airflow"],
  ["rest", "rest api", "restful"],
  ["microservices"],
  ["machine learning", "ml"],
  ["deep learning"],
  ["llm", "llms", "large language models"],
  ["pytorch"],
  ["tensorflow"],
  ["data analysis", "data analytics"],
  ["statistics"],
  ["tableau"],
  ["power bi"],
  ["looker"],
  ["excel"],
  // Infrastructure
  ["aws", "amazon web services"],
  ["gcp", "google cloud"],
  ["azure"],
  ["cloudflare"],
  ["kubernetes", "k8s"],
  ["docker"],
  ["terraform"],
  ["linux"],
  ["ci/cd", "continuous integration"],
  ["security", "cybersecurity", "infosec"],
  ["networking"],
  // Commerce and platforms
  ["salesforce"],
  ["salesforce commerce cloud", "sfcc", "demandware"],
  ["shopify"],
  ["magento", "adobe commerce"],
  ["sap"],
  ["hubspot"],
  ["marketo"],
  ["contentful"],
  ["figma"],
  ["sketch"],
  ["adobe creative suite", "photoshop", "illustrator"],
  // IT support and systems
  ["active directory", "entra id", "azure ad"],
  ["microsoft 365", "office 365", "o365", "exchange online"],
  ["intune", "endpoint manager"],
  ["jamf"],
  ["windows server"],
  ["vmware", "vsphere"],
  ["cisco", "ccna"],
  ["comptia", "a+", "network+", "security+"],
  ["itil"],
  ["servicenow"],
  ["help desk", "helpdesk", "service desk", "desktop support"],
  ["powershell"],
  ["backup and recovery", "disaster recovery"],
  // Mental health and care
  ["cbt", "cognitive behavioral therapy"],
  ["dbt", "dialectical behavior therapy"],
  ["emdr"],
  ["trauma-informed care", "trauma informed", "trauma-focused"],
  ["substance use", "addiction", "sud"],
  ["telehealth", "telemedicine", "teletherapy"],
  ["case management"],
  ["crisis intervention"],
  ["group therapy"],
  ["child and adolescent", "children and adolescents", "adolescents"],
  ["couples and family", "family therapy", "marriage and family"],
  ["lcsw"],
  ["lmhc"],
  ["lpc", "lpcc"],
  ["lmft"],
  ["psychiatric nurse practitioner", "pmhnp"],
  ["ehr", "electronic health records", "epic ehr", "epic emr"],
  ["aba", "applied behavior analysis"],
  ["rbt", "registered behavior technician"],
  ["speech-language pathology", "speech language pathology", "communication disorders", "communication sciences"],
  ["slpa", "speech-language pathology assistant", "speech language pathology assistant"],
  ["early intervention"],
  ["special education", "sped"],
  // Work skills for many roles
  ["seo"],
  ["content marketing"],
  ["email marketing"],
  ["paid social", "paid media"],
  ["copywriting"],
  ["ux research", "user research"],
  ["product management", "roadmap"],
  ["project management"],
  ["agile", "scrum"],
  ["customer success"],
  ["account management"],
  ["sales", "b2b sales", "saas sales"],
  ["recruiting", "talent acquisition"],
  ["accounting", "gaap"],
  ["financial modeling", "fp&a"],
  ["legal", "contracts"],
  ["compliance"],
  ["operations"],
  ["supply chain", "logistics"],
  ["customer support", "technical support"],
  ["spanish", "bilingual spanish"],
  ["french"],
  ["german"],
  ["japanese"],
  ["mandarin"],
];

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\/#&]/g, "\\$&");
}

// One pattern for each skill. Word edges are spaces or punctuation, so "go" does not match "google".
const PATTERNS = SKILLS.map(([name, ...rest]) => {
  const words = [name, ...rest].map(escape).join("|");
  return { name, re: new RegExp(`(?:^|[^a-z0-9+#.])(?:${words})(?![a-z0-9+#])`, "i") };
});

// Words that are skills only in technical text. "Go" and "node" are everyday words elsewhere.
const NEEDS_CONTEXT = new Set(["go", "rest", "java", "ml", "ts", "js", "node", "operations", "sales", "legal"]);

export function findSkills(text: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const technical = /\b(software|engineer|developer|programming|code|stack)\b/.test(lower);
  const found: string[] = [];
  for (const { name, re } of PATTERNS) {
    if (NEEDS_CONTEXT.has(name) && !technical) continue;
    if (name === "go" && !/\b(golang|go\s*(?:lang|developer|engineer|services|backend|microservices)|in go\b|\bgo,|, go\b)/.test(lower)) continue;
    if (re.test(lower)) found.push(name);
  }
  return found;
}

/** Turns what a person typed, like "React, TS, a11y", into skill names from the list, plus any words not on it. */
export function readSkillWords(text: string): string[] {
  return text
    .split(/[,\n]/)
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean)
    .map((w) => SKILLS.find(([name, ...rest]) => name === w || rest.includes(w))?.[0] ?? w);
}

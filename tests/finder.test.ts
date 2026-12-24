// tests/finder.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isContract } from "@/lib/employment";
import { levelOf } from "@/lib/level";
import { countryCode, homeRegion, makeGeocoder, parseCities, readPlaces, remoteCountriesOf, splitLocations } from "@/lib/places";
import { cleanPreferences } from "@/lib/prefs";
import { ago, jobOpenUrl, originalSearchUrl, rank, titleHas } from "@/lib/rank";
import { buildDigest } from "@/lib/email";
import { ashbySalary, findSalary, formatSalary } from "@/lib/salary";
import { findSkills, readSkillWords } from "@/lib/skills";
import { parseBoard, readBoard } from "@/lib/sources";
import { DEFAULT_PREFERENCES, type Job } from "@/lib/types";
import { readUsajobs } from "@/lib/usajobs";
import { readWorkday, WORKDAY_SITES } from "@/lib/workday";
import { agencyName, readStateDetail, readStateJob, readStateTable } from "@/lib/statejobs";
import { copyFinder, dedupeByCopy, joobleQueries, listedPay, readJooble, readSentSignatures, sentSignature, trimJooble } from "@/lib/jooble";
import { himalayasQueries, readHimalayas, readRemotive, trimHimalayas } from "@/lib/remote-boards";

const geo = makeGeocoder(parseCities(readFileSync("public/places.txt", "utf8")));

describe("places", () => {
  it("finds cities with a state, province, or country hint", () => {
    expect(geo.find("Portland, OR")?.city.region).toBe("OR");
    expect(geo.find("Portland, ME")?.city.region).toBe("ME");
    expect(geo.find("London, UK")?.country).toBe("GB");
    expect(geo.find("London, ON")?.country).toBe("CA");
    expect(geo.find("Toronto, Ontario, Canada")?.country).toBe("CA");
    expect(geo.find("NYC")?.city.name).toBe("New York City");
    expect(geo.find("San Francisco HQ")?.city.name).toBe("San Francisco");
    expect(geo.find("Lisboa, Portugal")?.city.name).toBe("Lisbon");
    expect(geo.find("Montréal, QC")?.city.region).toBe("QC");
  });
  it("reads countries and regions in remote labels", () => {
    expect(countryCode("USA")).toBe("US");
    expect(countryCode("United Kingdom")).toBe("GB");
    expect(countryCode("in")).toBeNull();
    expect(remoteCountriesOf("Remote - US")).toEqual(["US"]);
    expect(remoteCountriesOf("Remote (US & Canada)").sort()).toEqual(["CA", "US"]);
    expect(remoteCountriesOf("Remote, EMEA")).toContain("DE");
  });
  it("splits a location list and sets the workplace", () => {
    expect(splitLocations("New York, NY; Remote - US | London")).toEqual(["New York, NY", "Remote - US", "London"]);
    const both = readPlaces(["New York, NY; Remote - US"], geo);
    expect(both.workplace).toBe("remote");
    expect(both.remoteCountries).toEqual(["US"]);
    expect(both.places[0].label).toBe("New York, NY");
    expect(readPlaces(["Hybrid - Austin, TX"], geo).workplace).toBe("hybrid");
    expect(readPlaces(["Austin, TX"], geo, "remote").workplace).toBe("remote");
  });
  it("names the nearest city to a point", () => {
    expect(geo.nearest(43.05, -76.15)?.name).toBe("Syracuse");
  });
});

describe("pay", () => {
  it("reads yearly, K, hourly, and monthly ranges", () => {
    expect(findSalary("The base salary range is $140,000 - $180,000 per year.")).toEqual({ min: 140000, max: 180000, currency: "USD" });
    expect(findSalary("Salary: $140K–$180K")).toEqual({ min: 140000, max: 180000, currency: "USD" });
    expect(findSalary("Pay range: $140-180K")).toEqual({ min: 140000, max: 180000, currency: "USD" });
    expect(findSalary("Compensation: €70,000 to €90,000")).toMatchObject({ currency: "EUR", min: 70000 });
    expect(findSalary("Pay: CA$120,000 - CA$150,000")).toMatchObject({ currency: "CAD" });
    expect(findSalary("Hourly wage $30 - $40 per hour")).toEqual({ min: 62400, max: 83200, currency: "USD", hourly: true });
    expect(findSalary("Salary 10,000 - 12,000 EUR per month")).toMatchObject({ min: 120000, max: 144000 });
  });
  it("skips equity, funding, and numbers that are not pay", () => {
    expect(findSalary("We raised $50 - $100 million last year.")).toBeUndefined();
    expect(findSalary("New hire equity: $16,000 - $24,000. Salary range: $150,000 - $190,000.")).toEqual({ min: 150000, max: 190000, currency: "USD" });
    expect(findSalary("Founded 2015 - 2020 with 200 - 300 people.")).toBeUndefined();
    expect(findSalary("Salary ¥804,949 - ¥1,088,971")).toBeUndefined();
  });
  it("reads Ashby's structured pay and formats ranges", () => {
    expect(ashbySalary({ summaryComponents: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "USD", minValue: 150000, maxValue: 200000 }] })).toEqual({ min: 150000, max: 200000, currency: "USD" });
    expect(ashbySalary({ summaryComponents: [] })).toBeUndefined();
    expect(formatSalary({ min: 140000, max: 180000, currency: "USD" })).toBe("$140K – $180K");
    expect(formatSalary({ min: 90000, max: 90000, currency: "CHF" })).toBe("90K CHF");
  });
});

describe("skills and levels", () => {
  it("finds skills at word edges only", () => {
    expect(findSkills("Software engineer with React, TypeScript, and WCAG accessibility. Google Cloud.")).toEqual(expect.arrayContaining(["react", "typescript", "accessibility", "gcp"]));
    expect(findSkills("We go to great lengths for customers.")).not.toContain("go");
    expect(findSkills("Backend engineer writing services in Go and Postgres.")).toEqual(expect.arrayContaining(["go", "postgresql"]));
    expect(readSkillWords("React, TS, a11y, Figma")).toEqual(["react", "typescript", "accessibility", "figma"]);
  });
  it("reads levels from titles", () => {
    expect(levelOf("Senior Frontend Engineer")).toBe("senior");
    expect(levelOf("Staff Software Engineer, Frontend")).toBe("staff");
    expect(levelOf("Engineering Manager, Web")).toBe("manager");
    expect(levelOf("Product Manager")).toBeUndefined();
    expect(levelOf("Software Engineer II")).toBe("mid");
    expect(levelOf("Software Engineer I")).toBe("junior");
    expect(levelOf("Head of Design")).toBe("director");
    expect(levelOf("Frontend Engineer")).toBeUndefined();
  });
});

describe("boards", () => {
  it("reads board links in their usual shapes", () => {
    expect(parseBoard("https://boards.greenhouse.io/stripe")).toEqual({ source: "greenhouse", slug: "stripe" });
    expect(parseBoard("job-boards.greenhouse.io/vercel/jobs/123")).toEqual({ source: "greenhouse", slug: "vercel" });
    expect(parseBoard("https://boards.greenhouse.io/embed/job_board?for=airbnb")).toEqual({ source: "greenhouse", slug: "airbnb" });
    expect(parseBoard("https://jobs.lever.co/palantir/abc")).toEqual({ source: "lever", slug: "palantir" });
    expect(parseBoard("https://jobs.ashbyhq.com/linear")).toEqual({ source: "ashby", slug: "linear" });
    expect(parseBoard("lever:rover")).toEqual({ source: "lever", slug: "rover" });
    expect(parseBoard("https://example.com/careers")).toBeNull();
  });
  it("reads a Greenhouse board, with escaped HTML and pay in the text", () => {
    const jobs = readBoard(
      { source: "greenhouse", slug: "acme", company: "" },
      { jobs: [{ id: 1, title: "Senior Front End Engineer", absolute_url: "https://x/1", location: { name: "Remote - US" }, company_name: "Acme", first_published: "2026-12-01T00:00:00Z", content: "&lt;p&gt;React and TypeScript.&lt;/p&gt;&lt;p&gt;Salary range: $150,000 &amp;mdash; $190,000 USD&lt;/p&gt;" }] },
      geo,
    );
    expect(jobs[0]).toMatchObject({ id: "greenhouse:acme:1", company: "Acme", workplace: "remote", remoteCountries: ["US"], level: "senior", salary: { min: 150000, max: 190000, currency: "USD" } });
    expect(jobs[0].skills).toEqual(expect.arrayContaining(["react", "typescript"]));
  });
});

const job = (over: Partial<Job>): Job => ({ id: over.title ?? "x", source: "greenhouse", board: "b", company: "Co", title: "Frontend Engineer", url: "https://x", places: [], workplace: "onsite", remoteCountries: [], skills: [], ...over });
const syracuse = { label: "Syracuse, NY, US", lat: 43.048, lon: -76.147, country: "US" };

describe("ranking", () => {
  it("matches title words across spellings, with whole words for short ones", () => {
    expect(titleHas("Front-End Engineer", "front end")).toBe(true);
    expect(titleHas("Frontend Engineer", "front end")).toBe(true);
    expect(titleHas("Brand Guide Writer", "ui")).toBe(false);
    expect(titleHas("Senior UI Engineer", "ui")).toBe(true);
    expect(titleHas("Information Technology Specialist (INFOSEC)", "it specialist")).toBe(true);
    expect(titleHas("Information Technology Specialist", "it")).toBe(true);
    expect(titleHas("IT Helpdesk Technician", "help desk")).toBe(true);
  });
  it("filters by place, pay, and level, and explains matches", () => {
    const jobs = [
      job({ title: "Frontend Engineer, Remote US", workplace: "remote", remoteCountries: ["US"], salary: { min: 150000, max: 190000, currency: "USD" }, skills: ["react"] }),
      job({ title: "Frontend Engineer, Remote UK", workplace: "remote", remoteCountries: ["GB"] }),
      job({ title: "Frontend Engineer, Rochester", places: [{ label: "Rochester, NY", lat: 43.155, lon: -77.616, country: "US" }] }),
      job({ title: "Frontend Engineer, Austin", places: [{ label: "Austin, TX", lat: 30.267, lon: -97.743, country: "US" }] }),
      job({ title: "Frontend Engineer, low pay", workplace: "remote", salary: { min: 60000, max: 80000, currency: "USD" } }),
      job({ title: "Backend Engineer", workplace: "remote" }),
      job({ title: "Staff Frontend Engineer", workplace: "remote", level: "staff" }),
    ];
    const prefs = cleanPreferences({ ...DEFAULT_PREFERENCES, titles: "frontend", skills: "react", home: syracuse, distance: 100, salaryFloor: 120000, levels: ["senior", "mid"] });
    const out = rank(jobs, prefs);
    const titles = out.map((r) => r.job.title);
    expect(titles[0]).toBe("Frontend Engineer, Remote US");
    expect(titles).toContain("Frontend Engineer, Rochester");
    expect(titles).not.toContain("Frontend Engineer, Remote UK");
    expect(titles).not.toContain("Frontend Engineer, Austin");
    expect(titles).not.toContain("Frontend Engineer, low pay");
    expect(titles).not.toContain("Backend Engineer");
    expect(titles).not.toContain("Staff Frontend Engineer");
    expect(out[0].reasons).toEqual(expect.arrayContaining(["Title matches “frontend”", "Remote in United States", "Skills: react"]));
    expect(out.find((r) => r.job.title.includes("Rochester"))?.reasons).toContain("74 mi away");
  });
  it("says how old a posting is", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(ago("2026-12-20T08:00:00Z", now)).toBe("Posted today");
    expect(ago("2026-12-10T08:00:00Z", now)).toBe("Posted 10 days ago");
    expect(ago("2020-01-01T00:00:00Z", now)).toBe("Posted over 6 years ago");
  });
});

describe("skills beyond software", () => {
  it("finds IT support and mental health skills", () => {
    expect(findSkills("Help desk technician: Active Directory, Intune, Microsoft 365, CompTIA A+ preferred.")).toEqual(expect.arrayContaining(["help desk", "active directory", "intune", "microsoft 365", "comptia"]));
    expect(findSkills("Licensed therapist (LCSW or LMHC) providing CBT and DBT via telehealth to adolescents.")).toEqual(expect.arrayContaining(["lcsw", "lmhc", "cbt", "dbt", "telehealth", "child and adolescent"]));
    expect(findSkills("An epic journey for our customers.")).not.toContain("ehr");
  });
});

describe("USAJOBS", () => {
  it("reads a federal posting with pay, places, and telework", () => {
    const [job] = readUsajobs(
      [
        {
          MatchedObjectId: "721962100",
          MatchedObjectDescriptor: {
            PositionTitle: "Psychologist (Clinical)",
            PositionURI: "https://www.usajobs.gov:443/job/721962100",
            OrganizationName: "Veterans Health Administration",
            DepartmentName: "Department of Veterans Affairs",
            PositionLocation: [{ LocationName: "Syracuse, New York", CountryCode: "United States", CountrySubDivisionCode: "New York", CityName: "Syracuse, New York", Latitude: 43.0481, Longitude: -76.1474 }],
            PositionRemuneration: [{ MinimumRange: "104000", MaximumRange: "135000", RateIntervalCode: "PA" }],
            PublicationStartDate: "2026-12-18T00:00:00.0000",
            UserArea: { Details: { JobSummary: "Provide CBT and EMDR to veterans, including telehealth.", TeleworkEligible: true, RemoteIndicator: false } },
          },
        },
      ],
      geo,
    );
    expect(job).toMatchObject({
      id: "usajobs:public:721962100",
      source: "usajobs",
      company: "Veterans Health Administration",
      url: "https://www.usajobs.gov/job/721962100",
      workplace: "hybrid",
      salary: { min: 104000, max: 135000, currency: "USD" },
      places: [{ label: "Syracuse, NY", lat: 43.048, lon: -76.147, country: "US" }],
      posted: "2026-12-18T00:00:00Z",
    });
    expect(job.skills).toEqual(expect.arrayContaining(["cbt", "emdr", "telehealth"]));
  });
});

describe("remote jobs limited to a state", () => {
  it("reads states as states, not as towns in other countries", () => {
    expect(readPlaces(["Florida (Remote)"], geo)).toMatchObject({ workplace: "remote", remoteCountries: ["US"], remoteRegions: ["FL"] });
    expect(readPlaces(["Remote - USA"], geo).remoteCountries).toEqual(["US"]);
    expect(readPlaces(["Remote", "Missouri"], geo)).toMatchObject({ remoteRegions: ["MO"] });
    expect(readPlaces(["California, United States"], geo, "remote")).toMatchObject({ remoteRegions: ["CA"] });
    expect(readPlaces(["Remote - US"], geo, undefined, "Mental Health Therapist, 1099- Southern California").remoteRegions).toEqual(["CA"]);
    expect(readPlaces(["Remote - US", "San Francisco, CA"], geo).remoteRegions).toBeUndefined();
    expect(readPlaces(["Remote - US"], geo, undefined, "Manager, Provider Partnerships - Asheville, NC").remoteRegions).toBeUndefined();
  });
  it("matches a state-limited remote job only to people in that state", () => {
    const jobs = [
      job({ title: "Therapist - Missouri", workplace: "remote", remoteCountries: ["US"], remoteRegions: ["MO"] }),
      job({ title: "Therapist - New York", workplace: "remote", remoteCountries: ["US"], remoteRegions: ["NY"] }),
      job({ title: "Therapist, anywhere in the US", workplace: "remote", remoteCountries: ["US"] }),
    ];
    const prefs = cleanPreferences({ ...DEFAULT_PREFERENCES, titles: "therapist", home: syracuse, where: "remote" });
    const out = rank(jobs, prefs);
    expect(out.map((r) => r.job.title).sort()).toEqual(["Therapist - New York", "Therapist, anywhere in the US"]);
    expect(out.find((r) => r.job.title === "Therapist - New York")?.reasons).toContain("Remote in NY");
    expect(homeRegion("Syracuse, NY, US")).toBe("NY");
  });
});

describe("Jooble", () => {
  it("builds one search for each title, near home or remote", () => {
    const prefs = cleanPreferences({ ...DEFAULT_PREFERENCES, titles: "teacher aide, behavior technician", home: syracuse, distance: 25 });
    expect(joobleQueries({ ...prefs, where: "near" })).toEqual([
      { keywords: "teacher aide", location: "Syracuse, NY", radiusKm: 80 },
      { keywords: "behavior technician", location: "Syracuse, NY", radiusKm: 80 },
    ]);
    // Near or remote adds one country-wide remote search for the first title.
    expect(joobleQueries({ ...prefs, where: "either" })).toHaveLength(3);
    expect(joobleQueries({ ...prefs, where: "either" })[2]).toEqual({ keywords: "teacher aide remote", location: "United States", radiusKm: 80 });
    expect(joobleQueries(cleanPreferences({ ...prefs, where: "remote" }))[0]).toEqual({ keywords: "teacher aide remote", location: "United States", radiusKm: 80 });
    expect(joobleQueries(cleanPreferences({ ...prefs, home: { ...syracuse, label: "Near Syracuse, NY, US" } }))[0].location).toBe("Syracuse, NY");
    expect(joobleQueries(cleanPreferences({ ...prefs, where: "near", titles: "a, b, c, d" }))).toHaveLength(3);
    expect(joobleQueries(cleanPreferences({ ...prefs, titles: "" }))).toEqual([]);
  });
  it("reads listed pay and drops numbers that cannot be yearly pay", () => {
    expect(listedPay("$30 - $32 per hour")).toEqual({ min: 62400, max: 66560, currency: "USD", hourly: true });
    expect(listedPay("$116k")).toEqual({ min: 116000, max: 116000, currency: "USD" });
    expect(listedPay("$16.5 per hour")).toMatchObject({ min: 34320, hourly: true });
    expect(listedPay("$85,000 per week")).toBeUndefined();
    expect(listedPay("$2,300 per day")).toEqual({ min: 598000, max: 598000, currency: "USD" });
    expect(listedPay("Competitive")).toBeUndefined();
  });
  it("reads jobs, with the town's coordinates and clean text", () => {
    const [j] = readJooble(
      [trimJooble({ id: 42, title: "Teacher <b>Aide</b>", location: "Syracuse, NY", snippet: "&nbsp;...Support students in <b>special education</b>...&nbsp;", salary: "$16 per hour", link: "https://jooble.org/away/42", company: "Onondaga Community College", source: "Lensa.com", updated: "2026-12-20T00:00:00.0000000" })],
      geo,
      "US",
    );
    expect(readJooble([trimJooble({ id: -7491354688653822000, title: "A", link: "https://jooble.org/jdp/-7491354688653822436" })], null)[0].id).toBe("jooble:-7491354688653822436");
    expect(j).toMatchObject({ id: "jooble:42", source: "jooble", title: "Teacher Aide", company: "Onondaga Community College", workplace: "onsite", salary: { min: 33280, hourly: true }, posted: "2026-12-20T00:00:00Z" });
    expect(j.places[0]).toMatchObject({ label: "Syracuse, NY", country: "US" });
    expect(j.places[0].lat).toBeCloseTo(43.05, 1);
    expect(j.skills).toContain("special education");
  });
});

describe("Remotive and Himalayas", () => {
  it("reads Remotive's feed as remote jobs with its link", () => {
    const [j] = readRemotive({ jobs: [{ id: 7, url: "https://remotive.com/remote-jobs/x/help-desk-7", title: "Help Desk Technician", company_name: "Acme", candidate_required_location: "USA", salary: "$55k - $65k", publication_date: "2026-12-18T17:17:18" }] });
    expect(j).toMatchObject({ id: "remotive:7", source: "remotive", url: "https://remotive.com/remote-jobs/x/help-desk-7", workplace: "remote", remoteCountries: ["US"], salary: { min: 55000, max: 65000 }, posted: "2026-12-18T17:17:18Z" });
    expect(j.skills).toContain("help desk");
    expect(readRemotive({ jobs: [{ id: 8, url: "https://remotive.com/8", title: "Writer", company_name: "B", candidate_required_location: "Worldwide" }] })[0].remoteCountries).toEqual([]);
  });
  it("reads Himalayas jobs: countries, pay, and seniority", () => {
    const [j] = readHimalayas([
      trimHimalayas({ title: "VP, Marketing", companyName: "Acme", applicationLink: "https://himalayas.app/companies/acme/jobs/vp-marketing", locationRestrictions: ["United States"], minSalary: "140000", maxSalary: "180000", salaryPeriod: "annual", currency: "USD", seniority: ["Executive"], categories: ["Marketing"], pubDate: "1797779029", excerpt: "<p>Lead b2b <b>advertising</b> sales.</p>" }),
    ]);
    expect(j).toMatchObject({ id: "himalayas:/companies/acme/jobs/vp-marketing", source: "himalayas", workplace: "remote", remoteCountries: ["US"], salary: { min: 140000, max: 180000, currency: "USD" }, level: "director" });
    expect(j.posted).toMatch(/^2026-/);
  });
  it("searches Himalayas only when remote work is wanted", () => {
    const prefs = cleanPreferences({ ...DEFAULT_PREFERENCES, titles: "vp marketing, ad sales", home: syracuse });
    expect(himalayasQueries({ ...prefs, where: "near" })).toEqual([]);
    expect(himalayasQueries({ ...prefs, where: "either" })).toEqual([{ q: "vp marketing", country: "US" }, { q: "ad sales", country: "US" }]);
  });
});

describe("remote in the title", () => {
  it("reads a remote job whose board lists only the office", () => {
    const r = readPlaces(["Los Angeles, CA, United States"], geo, undefined, "Staff Frontend Engineer, Platform (Remote)");
    expect(r.workplace).toBe("remote");
    expect(r.remoteCountries).toEqual(["US"]);
    expect(readPlaces(["Denver, CO"], geo, undefined, "Remote Sensing Analyst").workplace).toBe("onsite");
  });
});

describe("contract work", () => {
  it("reads job-type fields, titles, and plain statements in the text", () => {
    expect(isContract("Front End Engineer", "", "Contract")).toBe(true);
    expect(isContract("Front End Engineer", "", "Full-time")).toBe(false);
    expect(isContract("Front End Engineer", "", "FullTime")).toBe(false);
    expect(isContract("React Developer (Contract)", "")).toBe(true);
    expect(isContract("UI Engineer - Contract to Hire", "")).toBe(true);
    expect(isContract("Web Developer, C2C", "")).toBe(true);
    expect(isContract("Senior Frontend Engineer", "Employment type: Contract\nWe build tools.")).toBe(true);
    expect(isContract("Senior Frontend Engineer", "This is a 6-month contract with a chance to extend.")).toBe(true);
    expect(isContract("Senior Frontend Engineer", "A 12 month contract, remote.")).toBe(true);
    expect(isContract("Frontend Developer - Fully Remote | Upto $85/hr", "")).toBe(true);
    expect(isContract("UI Engineer (part-time work from home) - AI Trainer", "")).toBe(true);
    expect(isContract("Frontend Engineer - AI Coding Expert", "", "", "Mercor")).toBe(true);
    expect(isContract("Frontend / UI Engineer", "Pay: $80-100/hour equivalent (approximately $640-800 per task)")).toBe(true);
  });
  it("leaves full-time jobs that only mention contracts", () => {
    expect(isContract("Contract Manager", "")).toBe(false);
    expect(isContract("Senior Contracts Analyst", "")).toBe(false);
    expect(isContract("Template Engineer", "")).toBe(false);
    expect(isContract("Senior Frontend Engineer", "You will review vendor contracts. Contract type: Permanent. This is a full-time role.")).toBe(false);
  });
  it("hides contract jobs only when asked", () => {
    const base: Job = { id: "a", source: "lever", board: "x", company: "X", title: "Front End Engineer", url: "https://x", places: [], workplace: "remote", remoteCountries: [], skills: [] };
    const jobs: Job[] = [base, { ...base, id: "b", contract: true }];
    expect(rank(jobs, { ...DEFAULT_PREFERENCES }).length).toBe(2);
    expect(rank(jobs, { ...DEFAULT_PREFERENCES, hideContract: true }).map((r) => r.job.id)).toEqual(["a"]);
    expect(cleanPreferences({ hideContract: true }).hideContract).toBe(true);
    expect(cleanPreferences({}).hideContract).toBe(false);
  });
});

describe("Workday career sites", () => {
  const mets = WORKDAY_SITES.find((s) => s.tenant === "sterlingmets")!;
  it("reads a posting, with the venue dropped from the place", () => {
    const job = readWorkday(mets, "/job/Citi-Field/Applied-AI-Engineer_R123", { title: "Applied AI Engineer", location: "Citi Field – Queens, New York", timeType: "Full time", startDate: "2026-11-02", jobDescription: "<p>Build tools in Python and React. Salary: $120,000 - $150,000.</p>" }, null)!;
    expect(job.id).toBe("workday:sterlingmets:Applied-AI-Engineer_R123");
    expect(job.company).toBe("New York Mets");
    expect(job.url).toBe("https://sterlingmets.wd5.myworkdayjobs.com/Mets/job/Citi-Field/Applied-AI-Engineer_R123");
    expect(job.places[0]?.label).toBe("Queens, New York");
    expect(job.salary?.min).toBe(120000);
    expect(job.contract).toBeUndefined();
  });
  it("flags part-time and seasonal postings", () => {
    expect(readWorkday(mets, "/job/x/Tour-Guide_R1", { title: "Citi Field Tour Guide", location: "Citi Field – Queens, New York", timeType: "Part time" }, null)!.contract).toBe(true);
  });
  it("reads remote postings as remote", () => {
    expect(readWorkday(mets, "/job/x/Dev_R2", { title: "Web Developer", location: "New York, NY", remoteType: "Fully Remote" }, null)!.workplace).toBe("remote");
  });
});

describe("StateJobsNY", () => {
  const table = `<table><tr><th>Item #</th><th>Title</th></tr><tr><td>231017</td><td><a href="vacancyDetailsView.cfm?id=231017">Professional Engineer 1 &#x28;Environmental&#x29; - Vacancy ID&#x23; 231017</a></td><td>24</td><td>12&#x2f;18&#x2f;26</td><td>01&#x2f;06&#x2f;27</td><td>Environmental Conservation, Department of</td><td>Albany</td></tr></table>`;
  const page = `<div>Salary Range From $102406 to $127439 Annually</div><div>Employment Type Full-Time</div><div>Appointment Type</div><div>Permanent</div><div>Telecommuting allowed? Yes</div><div>City Albany</div><div>Duties Description Manage cleanup projects with GIS and JavaScript tools.</div><div>Minimum Qualifications</div>`;
  it("reads the vacancy table", () => {
    expect(readStateTable(table)).toEqual([{ id: "231017", title: "Professional Engineer 1 (Environmental) - Vacancy ID# 231017", posted: "12/18/26", agency: "Environmental Conservation, Department of", county: "Albany" }]);
  });
  it("names agencies the usual way", () => {
    expect(agencyName("Environmental Conservation, Department of")).toBe("NYS Department of Environmental Conservation (DEC)");
    expect(agencyName("Mental Health, Office of")).toBe("NYS Office of Mental Health");
  });
  it("reads a vacancy into a job", () => {
    const job = readStateJob(readStateTable(table)[0], readStateDetail(page), null)!;
    expect(job.title).toBe("Professional Engineer 1 (Environmental)");
    expect(job.company).toBe("NYS Department of Environmental Conservation (DEC)");
    expect(job.salary).toEqual({ min: 102406, max: 127439, currency: "USD" });
    expect(job.workplace).toBe("hybrid");
    expect(job.posted).toBe("2026-12-18T00:00:00.000Z");
    expect(job.contract).toBeUndefined();
  });
});

describe("followed companies", () => {
  const base: Job = { id: "x:1", source: "greenhouse", board: "b", company: "New York Mets", title: "Applied AI Engineer", url: "https://example.com", places: [{ label: "Queens, NY", lat: 40.72, lon: -73.79, country: "US" }], workplace: "onsite", remoteCountries: [], skills: [] };
  const prefs = { ...DEFAULT_PREFERENCES, titles: "front end developer", levels: ["senior" as const], salaryFloor: 140000, home: { label: "Syracuse, NY", lat: 43.05, lon: -76.15, country: "US" }, distance: 30 };
  it("hides other companies' jobs that miss the title, place, and pay", () => {
    expect(rank([{ ...base, company: "Acme" }], prefs)).toHaveLength(0);
  });
  it("shows every job at a followed company", () => {
    const r = rank([{ ...base, salary: { min: 90000, max: 110000, currency: "USD" } }], { ...prefs, companies: "mets, dec" });
    expect(r).toHaveLength(1);
    expect(r[0].reasons).toContain("You follow New York Mets");
  });
  it("matches a short agency name", () => {
    expect(rank([{ ...base, company: "NYS Department of Environmental Conservation (DEC)" }], { ...prefs, companies: "dec" })).toHaveLength(1);
  });
  it("still honors the contract filter and words to leave out", () => {
    expect(rank([{ ...base, contract: true }], { ...prefs, companies: "mets", hideContract: true })).toHaveLength(0);
    expect(rank([base], { ...prefs, companies: "mets", exclude: "engineer" })).toHaveLength(0);
  });
});

describe("shared search links", () => {
  it("carries a search through the link and back", async () => {
    const { shareLink, readSharedSearch } = await import("@/lib/share");
    const prefs = { ...DEFAULT_PREFERENCES, titles: "it manager, help desk", home: { label: "Albany, NY", lat: 42.6526, lon: -73.7562, country: "US" }, salaryFloor: 65000, hideContract: true };
    const link = shareLink(prefs, "https://jobs.morningreadout.com/");
    expect(link.startsWith("https://jobs.morningreadout.com/#search=")).toBe(true);
    expect(readSharedSearch(new URL(link).hash)).toEqual(prefs);
  });
  it("ignores a broken link", async () => {
    const { readSharedSearch } = await import("@/lib/share");
    expect(readSharedSearch("#search=%%%")).toBeNull();
    expect(readSharedSearch("")).toBeNull();
  });
});

describe("copyFinder", () => {
  const isCopy = copyFinder([{ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capital One" }]);
  it("treats a longer legal company name with the same title as a copy", () => {
    expect(isCopy({ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capital One Financial Corp" })).toBe(true);
  });
  it("keeps other titles and other companies", () => {
    expect(isCopy({ title: "Full-stack Engineer 4", company: "Capital One Financial Corp" })).toBe(false);
    expect(isCopy({ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capitol Federal" })).toBe(false);
  });
  it("matches previously sent jobs via stored title+company signatures even when Jooble rotates IDs", () => {
    const sent = [
      "workday:capitalone:Front-end-Engineer-5-SEO---Shopping--Remote-eligible-_R1002794-1",
      sentSignature({ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capital One" }),
    ];
    const wasSent = copyFinder(readSentSignatures(sent));
    expect(wasSent({ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capital One" })).toBe(true);
    expect(wasSent({ title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)", company: "Capital One Financial Corp" })).toBe(true);
    expect(wasSent({ title: "Senior Frontend Engineer", company: "Capital One" })).toBe(false);
  });
  it("deduplicates copies within a single list", () => {
    const items = [
      { id: "jooble:1", title: "Front-end Engineer 5 SEO", company: "Capital One" },
      { id: "jooble:2", title: "Front-end Engineer 5 SEO", company: "Capital One Financial Corp" },
      { id: "jooble:3", title: "UI Engineer", company: "Capital One" },
    ];
    expect(dedupeByCopy(items, (x) => x).map((x) => x.id)).toEqual(["jooble:1", "jooble:3"]);
  });
});

describe("Jooble link handling", () => {
  const joobleJob: Job = {
    id: "jooble:8637239360193511900",
    source: "jooble",
    board: "jooble",
    company: "Capital One",
    title: "Front-end Engineer 5 SEO - Shopping (Remote-eligible)",
    url: "https://jooble.org/jdp/8637239360193511900",
    places: [{ label: "United States" }],
    workplace: "remote",
    remoteCountries: ["US"],
    skills: ["seo"],
  };
  it("opens a web search for the original posting instead of Jooble's blocked link", () => {
    const url = jobOpenUrl(joobleJob);
    expect(url).toContain("https://www.google.com/search?");
    expect(url).not.toContain("jooble.org");
    expect(decodeURIComponent(url)).not.toContain("United States");
    expect(originalSearchUrl({ ...joobleJob, places: [{ label: "Syracuse, NY" }] })).toContain("Syracuse");
    expect(jobOpenUrl({ ...joobleJob, source: "greenhouse", url: "https://boards.greenhouse.io/acme/jobs/1" })).toBe("https://boards.greenhouse.io/acme/jobs/1");
  });
  it("does not put broken jooble.org links in the morning digest email", () => {
    const digest = buildDigest([{ job: joobleJob, score: 50, reasons: ["Title matches “front end engineer”"], distance: null, remoteMatch: true }], 1, "daily", "https://jobs.morningreadout.com/stop");
    expect(digest.html).not.toContain("jooble.org");
    expect(digest.text).not.toContain("jooble.org");
    expect(digest.html).toContain("https://www.google.com/search?");
    expect(digest.text).toContain("https://www.google.com/search?");
  });
});

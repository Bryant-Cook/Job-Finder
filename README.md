# Job Finder

[![Checks](https://github.com/Bryant-Cook/Job-Finder/actions/workflows/checks.yml/badge.svg)](https://github.com/Bryant-Cook/Job-Finder/actions/workflows/checks.yml)

![Job Finder with a remote search for front-end and React jobs filled in](docs/screenshot.png)

A job search over companies' own public job boards at https://jobs.morningreadout.com. Anyone can use it. Each browser keeps its own search, saved jobs, and applications, and nobody signs in.

## What it does

- Searches about 30,000 open jobs: 155 companies on Greenhouse, Lever, and Ashby (tech and mental health care employers), plus every USAJOBS federal posting that is open to the public and Remotive's free remote-jobs feed.
- Searches more job sites live for each person's titles: Jooble (a search engine over thousands of job sites) and Himalayas (remote jobs). The Worker caches each search for 12 hours.
- Filters by job title words, location and distance, remote work (only where it is open to your country), minimum pay, level, and posting age.
- Ranks by title match, skills, pay above your floor, distance, and how new the posting is. Each job says why it matched.
- Keeps Saved, Applied, and Hidden lists in the browser.
- Adds any other company whose careers page is on Greenhouse, Lever, or Ashby.
- Sends an optional morning email with jobs it has not sent before.

It never applies for you and never reads LinkedIn or Indeed. You apply on each company's own site, or through the job site's page for jobs found on Jooble, Remotive, or Himalayas. Those jobs say where they were found, as Remotive's terms ask.

## How it works

- `scripts/build-index.ts` runs on the Mac at 5:30 AM through launchd. It reads every board in `src/lib/boards.ts` the USAJOBS search API (`src/lib/usajobs.ts`), and Remotive's feed once a day (`src/lib/remote-boards.ts`). It finds each job's places, pay, level, and skills, and stores one index on the Worker. Then it emails each saved search its new matches.
- The page is a static Next.js export. It loads the index once and ranks it in the browser as you type (`src/lib/rank.ts`).
- A Cloudflare Worker (`worker/index.ts`) serves the page and the index, and keeps each browser's email settings in KV.
- The Worker also relays boards that people add, because Greenhouse and Lever block browser calls.
- `GET /api/search` asks Jooble (`src/lib/jooble.ts`), with the key in the Worker secret `JOOBLE_KEY`. The free key allows 100 searches a day, so the Worker stops at 90 and the page says so. `GET /api/remote` asks Himalayas, which needs no key.
- The Worker never parses job data, because the free plan's 10 ms CPU limit is too short.
- City coordinates come from GeoNames (CC BY 4.0): `public/places.txt` holds cities over 15,000 people for the page, and the Mac downloads the list of towns over 1,000 people.

## Commands

```sh
npm run preview          # build and serve on http://127.0.0.1:8801
npm test
npm run build-index -- --index-only   # rebuild the index now, send no emails
npm run typecheck
npm run lint
npm run build-index -- --dry-run   # build the index and print the emails; store and send nothing
npm run deploy
```

## Configuration

- Worker secrets: `RUNNER_TOKEN` (the morning job's key) and `CF_EMAIL_TOKEN` (adds Email Routing addresses). Put the same values in `.dev.vars` for local runs.
- The morning job reads `jobsRunnerToken` from the credentials file, or `JF_TOKEN` from the environment.
- For USAJOBS, it reads `usajobsApiKey` and `usajobsEmail` (the address the key is registered to), or `USAJOBS_KEY` and `USAJOBS_EMAIL`. The key stays on the Mac: the page and the Worker never see it. Without a key, the index builds from company boards only. Request a free key at https://developer.usajobs.gov/APIRequest/.

To install the morning job:

```sh
cp scripts/com.morningreadout.jobs.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.morningreadout.jobs.plist
```

The log is at `~/Library/Logs/morning-readout-jobs.log`.

## Adding a company to the index

Check that its board answers first, for example `https://boards-api.greenhouse.io/v1/boards/<slug>/jobs`, then add a line to `src/lib/boards.ts`.

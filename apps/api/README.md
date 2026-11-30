# CareerOops API

NestJS backend: owns the data and the business logic. How to run the whole project is in the [root README](../../README.md).

```bash
pnpm dev:api                               # from the repo root: start in watch mode on PORT (3000)
pnpm --filter @careeroops/api test         # unit tests (Vitest)
pnpm --filter @careeroops/api test:e2e     # HTTP tests against the app
pnpm --filter @careeroops/api test:db      # repository tests on real Postgres (careeroops_test); needs pnpm db:up
pnpm --filter @careeroops/api lint         # oxlint
LIVE_API=1 pnpm --filter @careeroops/api test live   # adapters and the board finder against the real Greenhouse, Lever, Ashby and Himalayas APIs
```

All routes live under `/api`. Configuration comes from the root `.env` and is validated at startup (`src/config/env.ts`): the app refuses to start if a variable is missing or malformed.

## Routes

| Route | What it does |
|---|---|
| `GET /api/health` | API and database status; 503 when the database is down |
| `GET /api/sources` | All sources with their company, job counts and newest run (`lastRun`), by company name. Counts: `openJobs`, `newJobs` (open, first seen in the last 7 days), `totalJobs` and `markedJobs` (with an application row): deleting the source keeps `markedJobs` and removes the rest. `failingDays`: days (in `INGEST_TZ`) with a failed sync since the last successful one, 0 while it works; the web app suggests the company moved after 3 |
| `POST /api/sources` | Adds the board from `{ "link" }` if the check answers `found`: 201 with the source, 409 if it is already a source (with `sourceId`), 422 if the link is not a supported board |
| `POST /api/sources/check` | Reads a job board out of `{ "link" }` and answers `found`, `duplicate`, `not_found`, `unsupported` or `aggregator` (a known aggregator with no adapter yet, which goes on the wishlist: the one thing a check saves). 502 if the board did not answer. The link may also be a company's name or site ("Linear", "n8n.io"): its board is looked for (`BoardFinder`: the name tried as a board ID on Greenhouse, Lever and Ashby, the one with more jobs if two; then board links on the site's page and `/careers`), and a found board comes with `foundBy` (`name` or `page`) and `boardUrl`, the link to add. Only public host names are fetched, never an IP or a local name |
| `POST /api/sources/check-batch` | `{ "links": [...] }`, 1 to 50: one result per link, in order, 5 boards checked at a time. Each line gets the single check's answer, plus `repeat` (with `sameAs`, the 0-based line that names the same board) and `unavailable` (the board did not answer: that line only, not a 502 for the list) |
| `POST /api/sources/import-batches` | `{ "links": [...] }`, 1 to 1000: checks the list in the background, 5 at a time with short pauses, each line the same check as `check-batch`. 202 with the list (`status: running`, `total`, `done`); 409 `import_busy` while another list is being checked. Starting a list deletes the finished one. A list cut short by a stopped API resumes at the next start |
| `GET /api/sources/import-batches/latest` | `{ batch, links, counts, items }`: the newest list, its links, results so far per status, and every line's result (as `check-batch`) once it is done; `{ batch: null }` before the first |
| `DELETE /api/sources/import-batches/:id` | 204: closes a finished list; 404 if there is none or it still runs |
| `GET /api/aggregators` | The aggregator catalog: `supported` (read by an adapter: Himalayas), `known` (each with `name`, `host`, `note`, and `wished`: on my wishlist) and my `requests` (`name`, `why`) |
| `POST /api/aggregators/wishes` | `{ "name" }` of a known aggregator onto the wishlist; 204, again is fine; 400 for a name the catalog lacks |
| `POST /api/aggregators/requests` | `{ "name", "why"? }`: an aggregator the catalog doesn't know, by name or link; a known one goes on the wishlist instead. 204 |
| `PATCH /api/sources/:id` | `{ "paused": true \| false }`: pauses or resumes a source; 404 if there is none |
| `POST /api/sources/:id/sync` | Reads the board and makes the source's jobs match it; 200 with the run (`new`, `updated`, `unchanged`, `closed` counts). 409 if the source is paused or already syncing, 422 if the board is gone, 502 if it did not answer: the run is recorded as failed and no job is closed |
| `DELETE /api/sources/:id` | 200 with `{ deletedJobs, keptJobs }`: its runs and the jobs I never touched are deleted; jobs with an application row (a status or a note) stay, closed and with no source. 404 if there is none |
| `POST /api/radar/runs` | "Sync all now": 202 with the new run (`status: running`), which syncs every watched source in the background. 409 `radar_busy` while another run is going |
| `GET /api/radar/latest` | `{ run, nextAt }`: the newest radar run, finished or not (`trigger`, `status`, `sourcesTotal`, `sourcesDone` (the progress while it runs), `sourcesFailed`, `newCount`, `closedCount`), `run: null` before the first one; `nextAt`: when the schedule runs next, null with `INGEST_CRON=off` |
| `GET /api/jobs` | The feed, newest first (`sort=fit`: best fit first, see Fit score): `{ items, nextCursor }`; each card carries `match` (null before the profile's first save). Filters: `q` (title or company), `companyId` (repeat it for several), `status` (an application status or `none`), `notInterested` (`show` by default, `hide`; picking `status=not_interested` shows them anyway), `posted` (`1d`, `7d`, `30d`), `new=true` (brought in by the last successful sync of its source), `closed` (`hide` by default, `include`, `only`), `location` (`fits`, `unclear`, `no`); from the model's reading (M6): `role` and `level` (repeat for several; a level range counts for both its levels; a job not read yet matches none), `workMode` (`remote`, `hybrid`, `office`: the reading's, else the location line's), `pay` (`stated`, or `not_below`: hides only jobs whose pay is known to be under my minimum). Pages: `limit` (1-50, default 20) and `cursor` (the `nextCursor` of the previous page) |
| `GET /api/jobs/facets` | For the same filters: jobs per company, per status, per posted window, per location label, per role family, level and work format, the pay counts (`stated`, `notBelow`), how many are new and how many the model has read (`read`), each counted without its own filter; plus `matching` (under every filter) and `all` (under none but `closed`) for "N of M jobs" |
| `GET /api/jobs/:id` | One job with its text, source (null once the source is deleted), my application, `copies` (the aggregator copies hidden behind it: `provider`, `applyUrl`), `duplicateOfId` (set when this job is such a copy), `reading` (what the model read out of the current posting: `data` with role, level, work format, places, pay, must-haves and nice-to-haves as groups of alternatives, summary; `model`, `promptVersion`, `extractedAt`; null until read) and `appliedVersion`: the posting as it was when I first marked it applied (`savedAt`, `changedAt`, `title`, `locationRaw`, `descriptionText`, `applyUrl`), only when the posting has changed since; 404 if there is none |
| `PUT /api/jobs/:id/application` | `{ status, note, cvId? }`; status and note required, null clears one; `cvId` is the CV I sent (null for none, left out to keep it, 400 `unknown_cv` for one that is gone): saves my status and note and answers `{ application }`. Both null deletes the row (`application: null`) with the saved version, and also the job itself if its source is already deleted (it was kept only for the mark). `appliedAt` is set the first time the status is `applied` and kept after; that first time also saves the posting as it is (`job_snapshots`). 404 if there is no such job |
| `GET /api/profile` | My profile: `version` (0 before the first save), `updatedAt`, `currency` (`EUR`, `USD`), `workModes`, `countries`, `language`, `facts` (`id`, `kind`, `text`, `skills`), `skills` (`name`, `level`: `strong`, `some`, `learning`, strongest first) and target `roles` (`title`, `level`, `minSalary`, `targetSalary`, `note`) |
| `PUT /api/profile` | The whole profile as the page edited it, with the `version` it started from: 200 with the saved profile and its new version. 409 `profile_stale` if another save came in between (nothing is written); 400 for a skill listed twice (React and React.js are one) or a fact id the profile doesn't have |
| `GET /api/profile/cvs` | My CVs, newest first: `id`, `filename`, `size`, `uploadedAt`, and `sentWith` (applications marked as sent with it) |
| `POST /api/profile/cvs` | `multipart/form-data` with the PDF in the field `file`: 201 with the CV. 400 `not_pdf` (checked by its first bytes), 409 `cv_duplicate` (the same file again, under any name), 413 over 5 MB |
| `GET /api/profile/cvs/:id/file` | The PDF itself, shown inline, with ETag and ranges; 404 if there is none |
| `POST /api/profile/cvs/:id/analyse` | Reads the CV with the model into pending suggestions (M7, see "Suggestions from my CVs"): `{ added, inProfile, suggestedBefore, costUsd, spentThisMonthUsd, budgetUsd }`. `?dryRun=true`: only `{ estimatedCostUsd, pages, spentThisMonthUsd, budgetUsd }`, no model call. 404 no such CV; 409 `cv_file_missing` when its file is gone from storage; 422 `cv_unreadable` with `reason` (`CV_NO_TEXT` a scan, `CV_ENCRYPTED`, `CV_TOO_LONG`, `CV_UNREADABLE`); 402 `budget_exceeded`; 503 `ai_not_configured` / `ai_unavailable`; 504 `ai_timeout`; 502 a failed model call |
| `GET /api/profile/suggestions` | Pending suggestions, newest first: `id`, `kind` (`fact`, `skill`, `role`), `data` (the item as drafted), `cv` (`id`, `filename`, or null once the CV is deleted) |
| `POST /api/profile/suggestions/:id/accept` | `{ data? }` (the item as I edited it): writes that one item into the profile and answers `{ suggestion, profile }`. 400 `validation_failed` for an item outside the profile's limits (a fact under 10 characters: edit it first); 409 `suggestion_decided` once accepted or rejected, 409 `profile_full` when the profile already holds the most facts, skills or roles its page saves |
| `POST /api/profile/suggestions/:id/reject` | 200 with the suggestion; it never comes back. 409 `suggestion_decided` |
| `DELETE /api/profile/cvs/:id` | 204: the CV and its file are deleted; applications sent with it keep their mark without the CV. 404 if there is none |
| `GET /api/skills` | The skill dictionary: `{ name, aliases }` per skill. Skill names are saved in their dictionary spelling |

Request bodies, path params and query strings are validated with Zod: a handler declares `@Body({ schema })`, `@Param('id', { schema })` or `@Query({ schema })`, and the `StandardSchemaValidationPipe` from `setupApp()` answers 400 when the input doesn't match.

## Aggregators

An aggregator's jobs come from many companies. Himalayas is the one supported ([decision 004](../../docs/decisions/004-himalayas.md)):

- A source is a saved search, added with the API's own link, `https://himalayas.app/jobs/api/search?q=typescript&country=PL&seniority=Senior`. Its `boardId` is the search in one spelling (`q=typescript&country=PL&seniority=Senior`); a search with no keywords and no country is refused.
- A search matching more than 300 jobs fails its sync instead of being read in part: a job past the last page would look gone and be closed.
- Each job is filed under its employer, made on first sight; the source itself belongs to a company named Himalayas.
- Their terms: the job links to its Himalayas page and Apply goes through it, the web app names Himalayas next to that link, expired jobs are left out, and the jobs go to no other job board.

## The aggregator catalog

`src/sources/aggregator-catalog.ts` lists the aggregators the radar knows: Himalayas has an adapter; Remotive, Jobicy, Remote OK, Arbeitnow and We Work Remotely don't yet (each note says why). A link to one of those, pasted into the check, answers `aggregator` and puts it on the wishlist (`aggregator_wishes`); so does a click in the Aggregators card, or a request by name. The wishlist decides which adapter comes next.

## One job, one card

The same job can come from a company's own board and from an aggregator. After every sync, `JobsRepository.linkDuplicates()` links each aggregator copy to its original (`jobs.duplicate_of_id`), and the feed shows the original only:

- The original is a job from a company's board with the same apply link, or the same company and title. Names and titles are compared by match keys that Postgres computes (`companies.name_key`, `jobs.title_key`): lower case, letters and digits, no legal form at the end, so "Netlify, Inc." is "netlify".
- Two aggregator copies are one job only with the same apply link: a company often posts one title twice (another country), and the aggregator lists both.
- My status and note move to the original, unless it has its own; then the copy keeps them and stays in the feed.
- A copy whose original is deleted with its source shows again. The job page of the original links its copies ("also on Himalayas").
- **Closing.** A company board closes a job at the first successful sync that doesn't list it. An aggregator's search results shift from day to day, so its job closes only after 3 successful syncs in a row without it (`jobs.missed_syncs`) and at least 2 days after it was last listed (three quick syncs are not three days), or at once when the board marks it expired. A copy with an original shows the original's status.

## Profile

`src/profile/` keeps what assessments will compare jobs with: target roles with salary, where and how I work, skills with a level, and facts about me. There is one profile (row `id = 1`), saved whole:

- **One save, one version.** `PUT /api/profile` writes everything in one transaction, so a failure halfway leaves the saved profile as it was. Each save bumps `profile.version`; an assessment will record the version it used, so it can tell it is out of date.
- **No silent overwrite.** The page sends the version it started from, and the update only matches that version (optimistic locking). Another tab's save in between makes it 409 `profile_stale` instead of losing that save.
- **Facts keep their ids.** A fact sent with an `id` is updated in place, one without is new, one left out is deleted. Assessments will cite facts by id (F12), so an edit must not renumber them. Skills and roles have no ids anyone refers to: they are replaced.
- **One spelling per skill.** `src/profile/skills.ts` maps aliases to one name (Postgres → PostgreSQL, React.js → React), compared without case, spaces, dots or hyphens; a skill not in the dictionary is kept as typed. The dictionary is for typing and duplicates only: the score without AI (M5) looks for dictionary skills in a posting, and the AI assessment (M7) will match a posting's skills to mine itself, so it works for any profession ([decision 006](../../docs/decisions/006-skill-matching.md)).

## Fit score

`src/matching/` counts how each job fits my profile, by code and without AI, into `job_matches` ([decision 008](../../docs/decisions/008-fit-score.md)). It is the baseline the AI assessment will be measured against.

- **Location label.** `places.ts` reads the job's location line: countries by name, local name or big city, and regions by the countries they cover (EU, Europe, EMEA, CET, Worldwide…). `fits` when it names one of my countries or a region with one, `no` when it names only other places, `unclear` when it names none ("Remote"). Null while my profile names no countries.
- **Rules before anything else.** A job is set aside (`filtered_by`) when its location is `no`, or its title is none of my target roles (`roles.ts`: the role's words together in the title, or its qualifier as a part of its own, "Software Engineer, Frontend"; level words and brackets don't count). It stays in the feed, grey, with the reason.
- **Score 0–100.** Skills 70: the dictionary skills a posting names (`posting-skills.ts`, plus my own skills the dictionary lacks), each counted by my level (strong 1, some 0.5, learning or missing 0). Location 15 and work format 15 (`fits`/my format 1, `no`/another 0). Anything unknown counts half.
- **With the model's reading (M6).** When `job_extractions` has a reading of the job's current content, the count uses it (`MATCHER_VERSION` 2):
  - **Location:** the countries and regions the model read (the text wins over a wider location line: "Baltic citizens only"). A country written another way or a region is looked up ("Polska", "Europe"); a name the list doesn't know is left out, since it may be a stray word, and hiding a job on a guess is worse than showing it. When the reading names no known place ("Remote" alone), the location line decides.
  - **Work format:** the one it read, unless `unstated`.
  - **Pay:** stored as the posting writes it, in its own currency, plus the same range per year (`salary.ts`: a working year of 220 days of 8 hours). Nothing converted is stored.
  - The feed's `match` carries `salary`, `belowMin` and `readByAi` (counted with a reading). See "Pay in my currency" below.
- **Recounted for free.** `MatchingService.refresh()` redoes the rows whose profile version, job hash, `MATCHER_VERSION` or model reading changed: after a profile save (before the answer), after every sync, after the model read new jobs, and at startup. The reading's time is compared to the microsecond (as text), so a row counted once isn't counted again for nothing. Refreshes run one after another; a row from an older profile never replaces a newer one.
- **Pay in my currency.** Converted when the feed is read, never stored, so it follows the rate: `exchange_rates` holds the ECB's daily euro reference rates (about 30 currencies, free, no key), which `src/rates/` fetches every working day at 16:30 in `INGEST_TZ` (`RATES_CRON`, after the ECB publishes) and at startup when the stored ones are a day old. A failed fetch keeps the last good rates. Each card shows the pay as written, and `inMyCurrency` per year with the `rateDate` used (null: same currency, no rate needed). A currency the ECB doesn't list (UAH, for one) is shown as written only, with no conversion and no `belowMin`.
- **Below my minimum** (`belowMin`): even the top of the range, in my currency, is under the minimum of the target role the title matched (roles sharing a title: the lowest; none if any has none). Computed with the conversion, so it moves with the rate too. Null when the pay, its rate or my minimum is unknown.
- **Best fit first.** `sort=fit` orders by one key: jobs no rule set aside (by score) above the ones a rule did (by score), then newest first; the cursor carries the key.

## CV files

My CVs are kept as files, unread until the analysis in M7 ([decision 007](../../docs/decisions/007-file-storage.md)):

- **Where.** On a `@nestjs/storage` disk: a `LocalDisk` on `FILES_DIR` (default `apps/api/storage`, ignored by git), an `InMemoryDisk` in tests. `cv_files` keeps the name, size, `sha256` and the `storage_key`. Back up that folder with the database.
- **Order.** An upload writes the file, then the row, and deletes the file if the row fails; a removal deletes the row, then the file. A row never points at a missing file.
- **Checks.** A PDF by its first bytes, not its name or declared type; 5 MB at most, enforced while reading; the same file twice is refused.
- **Applied.** `applications.cv_id` names the CV I sent. Removing that CV empties it (`ON DELETE SET NULL`); the mark stays.

## Suggestions from my CVs

`src/profile/suggestions*.ts` (M7). The model reads a CV into a draft (`services/ai`, `/v1/parse-cv`); the draft never writes the profile.

1. **The cost first.** `analyse?dryRun=true` reads the file and answers what the call would cost (an upper estimate) next to the month's spending and budget, without the model.
2. **Only what's new.** The profile's facts, skills and target roles go with the CV, and the answer is filtered again by code (`newSuggestions`): an item is the same as one in the profile by a key — a skill by the dictionary (`React.js` is React, `Postgres` is PostgreSQL), a role by its title's words, a fact by its kind and words, whatever the punctuation or case.
3. **Pending, once ever.** New items land in `cv_suggestions` as `pending`. `(kind, key)` is unique over every status, so a second CV, or the same CV again, never suggests an item twice, and an item I rejected never comes back.
4. **I decide each one.** Accept (as suggested, or as I edited it) or reject. Accepting writes that one item through the same save the profile page uses (a new profile version, the fit recounted, new target roles read by the model); a save that lost a race to another is tried again on the newer profile. A skill or role the profile got by hand meanwhile stays as I set it. Facts already confirmed are never changed or removed here.
5. **Each decision once.** A suggestion is claimed with a conditional update (`pending` → `accepted`), so two clicks can't apply it twice; if writing the profile then fails, it goes back to pending.
6. **The call** is logged in `llm_calls` (`task: parse_cv`) before the suggestions are stored, so its cost counts even if storing fails; every suggestion points at its call. AI errors become HTTP statuses by whose problem they are (`src/ai/ai-http.ts`): 422 the file, 402 the budget, 503/504 the AI service, 502 the model.

## Daily radar

`src/radar/` syncs every watched (not paused) source once a day. Why it is built this way: [decision 003](../../docs/decisions/003-daily-radar.md).

- **Schedule.** `INGEST_CRON` (default `0 7 * * *`) in `INGEST_TZ` (default `Europe/Warsaw`); `off` turns it off (the e2e tests do). Both are checked at startup.
- **Catch-up.** At startup, if the last run that got through (`succeeded` or `partial`) started before the last scheduled time (looking back 8 days), the radar runs at once with `trigger: catch_up`. It waits up to 90 s for the lock, which a crashed process holds until its 1-minute lease runs out. A run left `running` by a stopped process is marked `failed` first.
- **One run at a time.** A run holds the `radar:run` lock (table `locks`, through `@nestjs/locks`), so a second start answers 409, even from another API process.
- **Failures.** Each source is synced on its own: one failing board makes the run `partial`, not `failed`; `failed` means every source failed. A board call is retried up to 3 times with jittered backoff (`@nestjs/resilience`, preset `jobBoard`), but only for timeouts, network errors, 429 and 5xx. "Sync now" on one source tries once, so it answers after one timeout. A source being synced by hand at that moment is skipped, not failed. A run cut short (the API stopping) is `failed`, so the next start catches it up.
- Every run is a row in `radar_runs`.

## Eval set

`eval/jobs.jsonl` holds postings labelled by hand: one JSON object per line, the posting as it was (`id`, `company`, `title`, `location`, `text`) and `label` (`role`, `level`, `workMode`, `where`, `mustHave`, `niceToHave`, `note`, `labelledBy`). They are labelled before any model reads them, so the labels measure correctness, not agreement with a model.

`pnpm --filter @careeroops/api eval` reads them with the baseline without AI (`src/eval/baseline.ts`: the role and level from title words, the work format and countries by the fit score's rules, must-haves by the skill dictionary), prints the accuracy per field (`src/eval/metrics.ts`: exact match for role, level and work format; exact and overlapping country sets; precision, recall and F1 for must-haves) and saves the run in `eval/runs/`. `pnpm --filter @careeroops/api eval --model` reads them with the model too, through the AI service (start it with `pnpm dev:ai`; `AI_URL` and `AI_INTERNAL_TOKEN` come from the root `.env`), and prints the two side by side, with the cost, the tokens and the median time. The run file keeps every answer next to its scores, to see why a field missed. These calls don't go through `AiService`, so they aren't in `llm_calls`: the run file records their cost (about a cent for 20 postings).

- **Who labelled them.** The first 20 were drafted by Claude from the posting text, then checked by Olena (`labelledBy: "olena"`), so the numbers measure correctness. `eval/jobs.jsonl` is the source of truth: the labelling page still holds the first draft (no `niceToHave`, no ranges or alternatives), so don't export from it over the file. Edit the file, then run the eval again. Each run records the matcher version and the commit it was run from.
- **Labelling rules** (agreed 2026-11-28):
  - **Level** from the title first (Junior, Middle, Senior, Staff, Principal, Lead); a range stays a range (`"mid|senior"` for "Middle/Senior"), and the reader has to name the same set. Only a title without a level is read from the years asked.
  - **Must-haves** come from the requirements list only, not from the duties: the set prepares for interviews. Skills marked as a plus (nice to have, preferred, bonus) go to `niceToHave`, not scored yet. A posting whose only list is "Preferred" counts it as required.
  - **Alternatives** are one entry: `"React | Vue"` is found when any of them is, and a found alternative is never an extra.
  - **Where from:** the text wins over the location line when it is narrower ("Baltic and Polish citizens" over 150 countries). Only "Remote" with nothing else is `"Not stated"`.
- **First run** (2026-11-28, `eval/runs/2026-11-28T10-00-baseline.json`): role 85%, level 50%, work format 100%, where from 75% exact / 88% overlap, must-haves precision 54%, recall 73%. The misses are the baseline's known blind spots: it can't tell must-haves from nice-to-haves (precision), it misses skills outside the dictionary (.NET, TDD, DDD, marketing and recruiting skills), it reads the level from the title only ("3+ years" is mid), and it trusts long location lists that the text narrows ("Baltic and Polish citizens").
- **Checked labels** (2026-11-28, `eval/runs/2026-11-28T17-45-baseline.json`, after the rules above): role 90%, level 55%, work format 100%, where from 80% exact / 93% overlap, must-haves precision 58%, recall 72%, F1 64%. Must-haves without the duties and with alternatives raise precision; level is still the weakest field, since years and ranges are beyond title words. This is the number the model has to beat.
- **The model** (2026-11-29, gpt-6-luna, effort low; about $0.007 for the 20, $0.00035 a posting, 4 s each):

  | | Baseline | Prompt v1 | Prompt v2 |
  |---|---|---|---|
  | Role | 90% | 90% | 95% |
  | Level | 55% | 90% | **100%** |
  | Work format | 100% | 100% | 100% (95% in the other run) |
  | Where from, exact / overlap | 80% / 93% | 80% / 92% | 85% / 96% |
  | Must-haves precision / recall | 58% / 72% | 40% / 81% | 49% / **89%** (50% / 91%) |
  | Must-haves F1 | 64% | 54% | 63% (65%) |

  Runs: `eval/runs/2026-11-29T15-27-model.json` is v2 run from this branch's commit (reproducible); `…15-22` (v1) and `…15-24` (v2) were run before the commit, so their `commit` field names main without the eval code. The two v2 runs differ by a posting here and there: the model isn't deterministic, and on 20 postings one posting is 5 points. So a gap under about 5 points between two prompts says nothing; level (+45) and must-have recall (+17) are real, must-have F1 is a tie with the baseline. v1 lost on must-have precision through naming ("Test-Driven Development" for TDD, "REST APIs" for REST, each counted as both a miss and an extra), spoken languages and generic qualities ("maintainable code"), and on labelling rules the prompt didn't have (a "Senior … Manager" is senior, "Senior Staff" is staff, a "Full-Stack AI Engineer" is ai). v2 states them; it also showed the place list lacked "Baltic States", now added for the fit too.
- **Limits of these numbers.** The prompt was tuned on the same 20 postings it is measured on, so v2's figures are optimistic: a new set of labelled postings should check it before the next prompt change. Most of v2's remaining must-have "extras" are synonyms the exact match can't see ("Recruitment" for Recruiting, "Vector stores" for Vector databases, "Statistical reasoning" for Statistics) or requirements the label put under nice to have; a synonym-aware match (or a model judging each pair) would measure them fairly.

## Model calls

`src/ai/` (M6): every model task goes through `AiService`, which talks to the AI service (`services/ai`) with `AiClient`.

1. **Budget first.** The cost of this calendar month's calls (UTC, as providers bill) is summed from `llm_calls`. At `LLM_MONTHLY_BUDGET_USD` or above, the task fails with `budget_exceeded` before any call. Calls running at the same time pass the same check, so a batch can go over by its calls in flight: cents at extraction prices. A call cut off by the timeout is logged at $0, though the AI service may still finish it and pay: keep `AI_TIMEOUT_MS` above the service's own worst case. The OpenAI project's own limit is the last guard.
2. **The call.** `POST /v1/extract-job` with `X-Internal-Token` and a timeout (`AI_TIMEOUT_MS`, retry included). A posting is cut to the service's limits (title 300, location 1 000, text 40 000 characters), and one without a description is read from its title.
3. **Every answer checked.** `src/ai/extraction.ts` is the contract in zod. The AI service's Python tests and the API's tests both check `src/ai/extract-job.example.json`, so a change on one side only fails a test, not production.
4. **The call log, paid or failed.** Each call is a row in `llm_calls`: task, job, model, prompt version, status, tokens, cost, latency, attempts. A failed model call is logged with what the AI service says it spent, since it is still paid for. A refusal before calling (`ai_not_configured`, `budget_exceeded`) costs nothing and isn't logged. A job deleted during the call keeps its cost, without the job.
5. **The extraction stored** in `job_extractions`, one row per job, in the same transaction as its call: content hash, model, prompt version, the data, the call. Only a reading of the job's current content is stored, so a late answer for older content never replaces a newer one; if storing fails, the call is logged on its own. A new content hash means the job is read again; a new prompt version applies to new and changed postings only (the API doesn't know the current version until it calls).

Errors are `AiError` with a `code`:

| `code` | When | Logged as |
|---|---|---|
| `ai_not_configured` | No `AI_INTERNAL_TOKEN`; or the fake provider answered in production, whose placeholder is never stored | not logged / `ok`, nothing stored |
| `budget_exceeded` | This month's calls reached the budget | not logged |
| `ai_timeout` | No answer in `AI_TIMEOUT_MS` | `timeout` |
| `ai_unavailable` | Not reachable, wrong token (401), 5xx | `unavailable` |
| `ai_bad_response` | An answer outside the contract, or a request it refused (422) | `bad_response` |
| `llm_invalid_response` | The model's answer failed the schema twice | `invalid_response` |
| `llm_provider_error` | The provider behind it failed | `provider_error` |

Without `AI_INTERNAL_TOKEN` the API runs as before: tests and CI need no AI.

### Reading new and changed jobs

`ExtractionService` runs after every sync (in the background: "Sync now" doesn't wait for the model), after a profile save, and at startup, once the fit's own startup refresh is done. Runs go one at a time; asks that come while one waits join it, so the radar syncing twenty sources queues one more run, not twenty.

A job is read when all of these hold (`ExtractionsRepository.stale`):

- **Open and one card:** not closed, not an aggregator's copy of a job the radar has.
- **Recent:** posted (or first seen) in the last `EXTRACT_MAX_AGE_DAYS` (30). Older postings aren't worth money, and a first sync of a big board would otherwise read all of them.
- **Past the title filter (M5):** its fit is counted for this content and the title matches a target role. The location rule doesn't keep a job from the model: reading places is what the model does better. With no profile saved, nothing is read.
- **New or changed:** no extraction yet, or one of other content.
- **Not hopeless:** fewer than 2 failed readings since the content last changed. Every failure that may come from the posting counts: an answer that failed the schema twice, a provider refusal or error, an answer outside the contract, a timeout. Without this, a posting that fails every time would cost a call on every sync and, being among the newest, hold up the rest.

The newest `EXTRACT_MAX_PER_RUN` (200) go first, `AI_CONCURRENCY` (4) at a time, each through `AiService`, so the budget is checked before every call. A run stops at the first error that can't come from the job (`budget_exceeded`, `ai_unavailable`, `ai_not_configured`: not held against it), or at the third failure of any other kind, which points at the service or the provider rather than the postings. So an outage costs a few jobs a strike per run, not all of them: a known trade-off for never letting one bad posting block the queue. The calls already in flight finish, and what is left is read by the next run. A profile save starts a run since a new target role can let jobs past the title filter.

## Logs

Logs go through pino (`nestjs-pino`, `src/common/logger.ts`): one line per request (method, URL, status, time) and every `Logger` call, each with the request's id under `req.id`.

- **One id per request.** It is the `x-request-id` the response and any error body carry (`requestId()` makes it first), so the id a user quotes finds every line of that request.
- **What is logged.** Method, URL and status; never headers, cookies or bodies. 4xx is `warn`, 5xx `error`; the health check the web app polls is not logged.
- **Settings.** `LOG_LEVEL` (default `info`, `silent` in tests) and `LOG_FORMAT` (`pretty` while developing, `json` elsewhere, for a log collector).

## Demo sources

`pnpm db:seed` adds six public job boards (Vercel, GitLab, Elastic on Greenhouse; PostHog, Supabase on Ashby; Spotify on Lever: `src/seed/demo-sources.ts`). It writes rows only, so it is safe next to a running API; a board already there is skipped. "Sync all now" on Sources then loads their jobs.

## Errors

Every error has one shape, from `ApiExceptionFilter` (`src/common/api-exception.filter.ts`):

```json
{ "code": "validation_failed", "message": "status: Invalid option…", "details": ["status: Invalid option…"], "requestId": "1ab0a48f-…" }
```

- `code` is stable and machine-readable: `validation_failed`, `not_found`, `conflict`, `unprocessable`, `bad_gateway`, `invalid_cursor`, `internal_error`… The web app branches on it, not on the text.
- `message` is for people. `details` lists each validation problem.
- Fields a handler adds stay in the body, such as `sourceId` on a duplicate or `runId` on a failed sync.
- `requestId` is also in the `x-request-id` response header and in every log line of that request (see Logs). A caller may send its own `x-request-id` (up to 64 letters, digits, `.`, `_` or `-`); otherwise the API makes one.
- An unexpected error answers 500 `internal_error` with no details: the cause goes only to the log.

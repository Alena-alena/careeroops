import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type {
  DraftFact,
  DraftRole,
  DraftSkill,
  JobExtraction,
  Requirement,
} from '../ai/extraction.js';
import type { StoredSalary } from '../matching/salary.js';
import type { LetterContent } from '../letter/letter-content.js';
import type { ResumeContent } from '../resume/resume-content.js';

// Columns are camelCase here and snake_case in Postgres: `casing` in
// drizzle.config.ts and in DbModule does the mapping
const createdAt = () =>
  timestamp({ withTimezone: true }).notNull().defaultNow();

export const sourceProvider = pgEnum('source_provider', [
  'greenhouse',
  'lever',
  'ashby',
  // An aggregator: a source is a saved search, jobs of many companies
  'himalayas',
  // Systems common in Europe (M3): Personio and Teamtailor give an XML
  // feed, Workable its widget API, all without a key
  'personio',
  'teamtailor',
  'workable',
  // More aggregators, each a saved search like Himalayas: public feeds,
  // no key, each with terms to name it and link back to its listing
  'remotive',
  'jobicy',
  'remoteok',
  'arbeitnow',
  'weworkremotely',
  // Lever's EU instance (jobs.eu.lever.co): its own API host, same shape
  'lever_eu',
  // Workable's public job search across every Workable board: an
  // aggregator, a source is a search ("query=react&location=Poland")
  'workable_search',
  // A company's own careers page, read link by link: for a company whose
  // jobs are on no board system (AllStarsIT)
  'careers_page',
  // Djinni, the Ukrainian tech job site: a saved search, read from its
  // search pages, the one site that says how many people applied
  'djinni',
]);

export const applicationStatus = pgEnum('application_status', [
  'interested',
  'not_interested',
  'applied',
  'interview',
]);

export const ingestRunStatus = pgEnum('ingest_run_status', [
  'running',
  'succeeded',
  'failed',
]);

// Text reduced to what matching cares about: lower case, letters and digits
// in any script, single spaces. "Senior Engineer (Remote)" and "senior
// engineer - remote" give the same key.
const matchKey = (column: string) =>
  `btrim(regexp_replace(lower(${column}), '[^[:alnum:]]+', ' ', 'g'))`;

// A company can have several job boards, and its board can change
// (docs/companies.md), so the company and its sources are separate records
export const companies = pgTable(
  'companies',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    name: text().notNull().unique(),
    careersUrl: text(),
    createdAt: createdAt(),
    // The name as an aggregator's copy is matched on: the match key without
    // a legal form at the end ("Acme, Inc." and "ACME" are one company)
    nameKey: text().generatedAlwaysAs(
      sql.raw(
        `regexp_replace(${matchKey('name')}, '( (inc|llc|ltd|limited|gmbh|ag|sa|sas|bv|oy|ab|plc|corp|corporation|co|sp z o o))+$', '')`,
      ),
    ),
  },
  (t) => [index().on(t.nameKey)],
);

export const sources = pgTable(
  'sources',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    companyId: integer()
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    provider: sourceProvider().notNull(),
    // The ID in the board's API: `wizinc`, `mistral.ai`; read from the link
    boardId: text().notNull(),
    paused: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  // The same board added twice is the "duplicate" answer of the source check
  (t) => [unique('sources_provider_board_id_unique').on(t.provider, t.boardId)],
);

export const ingestRuns = pgTable(
  'ingest_runs',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    sourceId: integer()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    status: ingestRunStatus().notNull().default('running'),
    startedAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
    newCount: integer().notNull().default(0),
    updatedCount: integer().notNull().default(0),
    unchangedCount: integer().notNull().default(0),
    closedCount: integer().notNull().default(0),
    error: text(),
  },
  (t) => [
    // "Last run" of a source on the Sources page
    index().on(t.sourceId, t.startedAt.desc()),
    // At most one running sync per source: a second start fails on this
    // index instead of two runs writing the same jobs at once
    uniqueIndex('ingest_runs_one_running_per_source')
      .on(t.sourceId)
      .where(sql`${t.status} = 'running'`),
  ],
);

export const jobs = pgTable(
  'jobs',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // Null after the source is deleted: jobs I marked stay, the rest are deleted
    sourceId: integer().references(() => sources.id, { onDelete: 'set null' }),
    companyId: integer()
      .notNull()
      .references(() => companies.id, { onDelete: 'restrict' }),
    // The job's ID in the ATS: stable, unlike the title
    externalId: text().notNull(),
    title: text().notNull(),
    locationRaw: text(),
    descriptionText: text(),
    applyUrl: text().notNull(),
    postedAt: timestamp({ withTimezone: true }),
    // Hash of the normalized content: a changed hash means "updated"
    contentHash: text().notNull(),
    firstSeenAt: createdAt(),
    firstSeenRunId: integer().references(() => ingestRuns.id, {
      onDelete: 'set null',
    }),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // Set when a successful sync no longer sees the job
    closedAt: timestamp({ withTimezone: true }),
    // Successful syncs in a row that didn't list it. A company board closes a
    // job at the first; an aggregator's list shifts, so at the third.
    missedSyncs: integer().notNull().default(0),
    // When a sync last found the posting's content changed (a new hash);
    // null while it is as first seen
    contentChangedAt: timestamp({ withTimezone: true }),
    // The title as copies are matched on (matchKey)
    titleKey: text().generatedAlwaysAs(sql.raw(matchKey('title'))),
    // An aggregator's copy of a job the radar also has from the company's
    // own board: the feed shows the original only. Set after every sync
    // (JobsRepository.linkDuplicates); null again if the original goes.
    duplicateOfId: integer().references((): AnyPgColumn => jobs.id, {
      onDelete: 'set null',
    }),
    // How many people have applied, as the board said at the last sync;
    // null where it doesn't say (only Djinni does)
    applicants: integer(),
  },
  (t) => [
    // The upsert key of ingestion
    unique('jobs_source_id_external_id_unique').on(t.sourceId, t.externalId),
    index().on(t.companyId),
    // Deleting a source cascades to its runs, and each run sets this column
    // to NULL: without an index that is a full scan of jobs per run
    index().on(t.firstSeenRunId),
    // Finding a copy's original, and an original's copies
    index().on(t.titleKey),
    index().on(t.applyUrl),
    index().on(t.duplicateOfId),
    // The feed: open jobs, newest first, a page at a time. The order and the
    // keyset condition (first_seen_at, id) < (…) both use it; partial, so
    // closed jobs, which the feed hides by default, don't make it bigger.
    index('jobs_feed_idx')
      // NULLS FIRST is what ORDER BY … DESC means in Postgres; an index with
      // another null order can't serve that sort
      .on(t.firstSeenAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.closedAt} is null`),
  ],
);

// My data about a job: status, note, when I applied. A row means I touched
// the job. Kept apart from jobs, which ingestion overwrites; M2 adds the
// endpoint that writes it.
export const applications = pgTable('applications', {
  // restrict: a job I touched can't be deleted, whatever the code does
  jobId: integer()
    .primaryKey()
    .references(() => jobs.id, { onDelete: 'restrict' }),
  status: applicationStatus(),
  note: text(),
  appliedAt: timestamp({ withTimezone: true }),
  // The CV I sent; it stays empty when I don't say, and empties if that CV
  // is removed, the mark itself stays
  cvId: integer().references(() => cvFiles.id, { onDelete: 'set null' }),
  // Or the resume version tailored to this job that I sent (S2). One of the
  // two at most; the API checks it is one of this job's versions
  resumeId: integer().references((): AnyPgColumn => resumes.id, {
    onDelete: 'set null',
  }),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// The posting as it was when I first marked the job applied: it can change
// after, and what I applied to is what an interview will ask about. One row
// per job; kept when the status moves on, deleted with my mark.
export const jobSnapshots = pgTable('job_snapshots', {
  jobId: integer()
    .primaryKey()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  title: text().notNull(),
  locationRaw: text(),
  descriptionText: text(),
  applyUrl: text().notNull(),
  // Compared with the job's current hash: different means it changed
  contentHash: text().notNull(),
  savedAt: createdAt(),
});

// A long list of links checked in the background (51 to 1000; shorter ones
// are checked while the page waits). Only the latest is kept: starting a
// new list deletes the old one. Its lines are import_batch_items.
export const importBatchStatus = pgEnum('import_batch_status', [
  'running',
  'done',
]);

export const importBatches = pgTable(
  'import_batches',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    status: importBatchStatus().notNull().default('running'),
    total: integer().notNull(),
    // Lines with a result so far: the progress bar
    done: integer().notNull().default(0),
    createdAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  // One list checked at a time, kept by the database: a second start while
  // one runs is a unique violation, answered 409
  (t) => [
    uniqueIndex('import_batches_one_running')
      .on(t.status)
      .where(sql`${t.status} = 'running'`),
  ],
);

export const importBatchItems = pgTable(
  'import_batch_items',
  {
    batchId: integer()
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    // The line's place in the list, 0-based: results keep the list's order
    idx: integer().notNull(),
    link: text().notNull(),
    // The line's check result (BatchItem without the link); null until checked
    result: jsonb(),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.idx] })],
);

// Aggregators I'd like the radar to read: picked from the catalog of known
// ones (src/sources/aggregator-catalog.ts), added when I paste a link to one,
// or requested by name or link. The wishlist decides which adapter is next.
export const aggregatorWishKind = pgEnum('aggregator_wish_kind', [
  // In the catalog: a known aggregator with no adapter yet
  'known',
  // Not in the catalog: asked for by name or link
  'request',
]);

export const aggregatorWishes = pgTable(
  'aggregator_wishes',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    kind: aggregatorWishKind().notNull(),
    // The catalog's name, or what I typed; one wish per name (any case)
    name: text().notNull(),
    // Why it would help (a request), optional
    why: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('aggregator_wishes_name_unique').on(sql`lower(${t.name})`),
  ],
);

// My profile, filled in by hand (M4; the CV analysis drafts it in M7). One
// row: `version` grows on every save, so an assessment can say which profile
// it was made with, and a save from a stale page is refused.
export const salaryCurrency = pgEnum('salary_currency', ['EUR', 'USD']);
export const workMode = pgEnum('work_mode', ['remote', 'hybrid', 'office']);

export const profile = pgTable('profile', {
  // Always 1: a single-user app has one profile
  id: integer().primaryKey().default(1),
  // Every save: the page's guard against two tabs overwriting each other
  version: integer().notNull().default(0),
  // Only when what the model reads changes (facts, skills, target roles):
  // an assessment or a resume made before it is outdated. A salary, the
  // language or a country don't change what the model was told.
  fitVersion: integer().notNull().default(0),
  // One currency for every role's salary
  currency: salaryCurrency().notNull().default('EUR'),
  workModes: workMode()
    .array()
    .notNull()
    .default(sql`'{}'`),
  // Countries I can legally work from
  countries: text()
    .array()
    .notNull()
    .default(sql`'{}'`),
  // Of resumes and letters
  language: text().notNull().default('English'),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const factKind = pgEnum('fact_kind', [
  'role',
  'project',
  'achievement',
  'education',
  'certification',
  'language',
]);

// What I've done, in my words: the base of every assessment and resume. An
// id is stable across saves ("F12"), since the AI will quote facts by it.
export const profileFacts = pgTable('profile_facts', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  kind: factKind().notNull(),
  text: text().notNull(),
  // A role's project or company in a sentence or two ("Revuze is an
  // AI-powered consumer intelligence platform…"): printed on every resume
  // as written, never reworded by the model. Empty for other kinds
  about: text().notNull().default(''),
  // Skills the fact proves, by their dictionary name
  skills: text()
    .array()
    .notNull()
    .default(sql`'{}'`),
  position: integer().notNull(),
  createdAt: createdAt(),
});

export const skillLevel = pgEnum('skill_level', ['strong', 'some', 'learning']);

// My skills: one row per skill, named as in the dictionary (React, not
// React.js), so matching a posting finds them (M5)
export const profileSkills = pgTable('profile_skills', {
  name: text().primaryKey(),
  level: skillLevel().notNull(),
});

// The roles I'm looking for, each with its own salary: a switch into a new
// field can start lower. Yearly, gross, in the profile's currency.
export const targetRoles = pgTable('target_roles', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  title: text().notNull(),
  level: text().notNull(),
  minSalary: integer(),
  targetSalary: integer(),
  note: text(),
  position: integer().notNull(),
});

// The daily radar: one row per run over every watched source (each source's
// own attempt is still a row in ingest_runs). The Sources page and the feed
// show the latest; the catch-up at startup reads when the last one succeeded.
export const radarRunStatus = pgEnum('radar_run_status', [
  'running',
  'succeeded',
  // Some sources failed, the others synced
  'partial',
  'failed',
]);

export const radarRunTrigger = pgEnum('radar_run_trigger', [
  'schedule',
  // The API started after a scheduled time it had missed
  'catch_up',
  'manual',
]);

export const radarRuns = pgTable(
  'radar_runs',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    trigger: radarRunTrigger().notNull(),
    status: radarRunStatus().notNull().default('running'),
    startedAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
    sourcesTotal: integer().notNull().default(0),
    // Sources done so far, failed or not: the progress while it runs
    sourcesDone: integer().notNull().default(0),
    sourcesFailed: integer().notNull().default(0),
    newCount: integer().notNull().default(0),
    closedCount: integer().notNull().default(0),
  },
  (t) => [index().on(t.startedAt.desc())],
);

// Locks of @nestjs/locks, kept in this database (DrizzleLockStore): one row
// per lock key. The radar's run lock lives here, so a scheduled run, a
// catch-up and "Sync all now" never overlap, even across processes.
export const locks = pgTable('locks', {
  key: text().primaryKey(),
  // The holder's id; null once released
  owner: text(),
  fencingToken: bigint({ mode: 'number' }).notNull(),
  // On the database's clock, so every process agrees when a lock expires
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

// Fencing tokens for every key: a sequence never goes back, so they only grow
export const locksFencingTokenSeq = pgSequence('locks_fencing_token_seq');

// My CVs as uploaded files, kept as they are (M4); the analysis that reads
// them comes in M7. The file itself is on the storage disk under
// `storageKey`; this row is what the app knows about it.
export const cvFiles = pgTable('cv_files', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  // The name it was uploaded with, shown in the list and on download
  filename: text().notNull(),
  storageKey: text().notNull().unique(),
  // Bytes
  size: integer().notNull(),
  // The same file uploaded twice is one CV
  sha256: text().notNull().unique(),
  uploadedAt: createdAt(),
});

export const locationFit = pgEnum('location_fit', ['fits', 'no', 'unclear']);
export const matchFilter = pgEnum('match_filter', ['location', 'role']);

// How each job fits my profile, counted by code without AI (M5): a score,
// the location label and the rule that set it aside, if any. Free to
// recount, so MatchingService.refresh() redoes every row whose profile
// version or job content changed. Separate from jobs, which ingestion
// overwrites.
export const jobMatches = pgTable('job_matches', {
  jobId: integer()
    .primaryKey()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  // What it was counted from: a row with another profile version, another
  // job hash or older counting rules (MATCHER_VERSION) is counted again
  profileVersion: integer().notNull(),
  contentHash: text().notNull(),
  matcherVersion: integer().notNull(),
  score: integer().notNull(),
  // Null while my profile names no countries
  location: locationFit(),
  // As the posting states it; null when it doesn't
  workMode: workMode(),
  // The skills the posting names, with my level of each (null: I don't have it)
  skills: jsonb()
    .$type<{ name: string; level: 'strong' | 'some' | 'learning' | null }[]>()
    .notNull(),
  // The target role the title matches
  role: text(),
  filteredBy: matchFilter(),
  computedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  // From the model's reading (M6): the pay as written and per year, in the
  // posting's own currency. Converting it to mine needs the day's rate, so
  // the feed does that at read time (exchange_rates)
  salary: jsonb().$type<StoredSalary>(),
  // The extraction it was counted with (job_extractions.extracted_at): a
  // new reading means it is counted again. Null: counted without one
  extractedAt: timestamp({ withTimezone: true }),
});

export const llmCallStatus = pgEnum('llm_call_status', [
  'ok',
  // The answer failed the schema twice (the AI service's LLM_INVALID_RESPONSE)
  'invalid_response',
  // The provider failed (LLM_PROVIDER_ERROR)
  'provider_error',
  // The AI service didn't answer in AI_TIMEOUT_MS
  'timeout',
  // It wasn't reachable, or refused the call (wrong token, 5xx)
  'unavailable',
  // It answered something outside the contract
  'bad_response',
]);

// Every model call, paid or failed (M6): what the monthly budget is counted
// from, and the cost the interface shows. A failed call is logged too, with
// what the AI service says it spent.
export const llmCalls = pgTable(
  'llm_calls',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // extract_job now; analyse_cv in M7
    task: text().notNull(),
    // The job it was about, if any; the cost stays when the job goes
    jobId: integer().references(() => jobs.id, { onDelete: 'set null' }),
    // Null when the AI service didn't say (timeout, unreachable)
    model: text(),
    promptVersion: text(),
    status: llmCallStatus().notNull(),
    inputTokens: integer().notNull().default(0),
    outputTokens: integer().notNull().default(0),
    // US dollars; numeric so cents of cents add up exactly
    costUsd: numeric({ precision: 12, scale: 6, mode: 'number' })
      .notNull()
      .default(0),
    latencyMs: integer().notNull(),
    attempts: integer().notNull().default(0),
    // What went wrong, for the log; never the posting
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [
    // The budget sums this month's rows
    index().on(t.createdAt),
    // Deleting a job sets this to NULL: without an index, a scan per job
    index().on(t.jobId),
  ],
);

// What the model read out of a job (M6): one row per job, from the content
// it had then. A changed contentHash or a new prompt means it is read
// again. Separate from jobs, which ingestion overwrites.
export const jobExtractions = pgTable('job_extractions', {
  jobId: integer()
    .primaryKey()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  contentHash: text().notNull(),
  model: text().notNull(),
  promptVersion: text().notNull(),
  // The AI service's JobExtraction, checked against src/ai/extraction.ts
  data: jsonb().$type<JobExtraction>().notNull(),
  // The call that made it, for its cost
  llmCallId: integer().references(() => llmCalls.id, { onDelete: 'set null' }),
  extractedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const fitVerdict = pgEnum('fit_verdict', [
  'ready',
  'stretch',
  'not_yet',
]);

// How my confirmed profile fits a job, as the model judged it (M7). One row
// per assessment, newest last: my feedback on a verdict will point at the
// one I saw. A row is stale when my profile changed since (profileVersion)
// or the job did (contentHash); a new one is made by the button, never
// behind my back, since each costs a call. New jobs are assessed once
// automatically after they are read.
export const fitAssessments = pgTable(
  'fit_assessments',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    jobId: integer()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    // What it was judged from
    profileVersion: integer().notNull(),
    contentHash: text().notNull(),
    verdict: fitVerdict().notNull(),
    summary: text().notNull(),
    // Must-haves covered, 0–1; null when the job lists none
    coverage: numeric({ precision: 3, scale: 2, mode: 'number' }),
    // Each requirement with its status and the facts that show it,
    // checked against the profile before it was stored
    requirements: jsonb().$type<Requirement[]>().notNull(),
    model: text().notNull(),
    promptVersion: text().notNull(),
    llmCallId: integer().references(() => llmCalls.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.jobId, t.createdAt.desc())],
);

// My view of an assessment (M7): agree, or disagree with my own verdict
// (Ready or Not yet) and why. One per assessment, changed in place if I
// change my mind; a re-run is a new assessment with no feedback yet. The
// AI quality page counts agreement from these rows.
export const fitFeedback = pgTable(
  'fit_feedback',
  {
    assessmentId: integer()
      .primaryKey()
      .references(() => fitAssessments.id, { onDelete: 'cascade' }),
    agree: boolean().notNull(),
    // Null when I agree
    myVerdict: fitVerdict(),
    comment: text(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // A verdict of my own exactly when I disagree
  (t) => [
    check(
      'fit_feedback_verdict_when_disagreeing',
      sql`${t.agree} = (${t.myVerdict} is null)`,
    ),
  ],
);

// Euro reference rates of the European Central Bank (M6): how many units of
// each currency one euro buys, refreshed every working day (RatesService).
// The feed converts a posting's pay to my currency with the latest row at
// read time, so nothing stored goes stale. EUR itself is a row of 1.
export const exchangeRates = pgTable('exchange_rates', {
  currency: text().primaryKey(),
  perEur: numeric({ precision: 18, scale: 6, mode: 'number' }).notNull(),
  // The day the ECB published it
  rateDate: date({ mode: 'string' }).notNull(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const suggestionKind = pgEnum('suggestion_kind', [
  'fact',
  'skill',
  'role',
]);
export const suggestionStatus = pgEnum('suggestion_status', [
  'pending',
  'accepted',
  'rejected',
]);

// What the model suggested from my CVs (M7): each a fact, a skill or a
// target role, waiting for me. Nothing here is the profile: accepting one
// writes it into profile_facts, profile_skills or target_roles, and the
// model never touches those. Kept after a decision, so a CV analysed again
// doesn't suggest what I already rejected or accepted.
export const cvSuggestions = pgTable(
  'cv_suggestions',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // The CV it came from; null once that CV is deleted
    cvId: integer().references(() => cvFiles.id, { onDelete: 'set null' }),
    kind: suggestionKind().notNull(),
    // The item as the model drafted it: a DraftFact, DraftSkill or
    // DraftRole (src/ai/extraction.ts)
    data: jsonb().$type<DraftFact | DraftSkill | DraftRole>().notNull(),
    // What makes two suggestions the same item: the skill's dictionary key,
    // the role's title, the fact's kind and words (suggestions.ts)
    key: text().notNull(),
    status: suggestionStatus().notNull().default('pending'),
    // The model call that made it, for its cost
    llmCallId: integer().references(() => llmCalls.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
    decidedAt: timestamp({ withTimezone: true }),
  },
  // One suggestion per item ever: a later CV saying it again adds nothing
  (t) => [
    unique('cv_suggestions_kind_key_unique').on(t.kind, t.key),
    // Deleting a CV sets its suggestions' cv_id to NULL
    index().on(t.cvId),
  ],
);

// My contact details for the head of every resume (S2): one row, like
// profile. Apart from profile on purpose: changing a phone number is not a
// new profile version, so it doesn't mark every fit assessment outdated.
// Never sent to the model: code puts it into the resume when it is shown.
export const resumeContact = pgTable('resume_contact', {
  id: integer().primaryKey().default(1),
  // The name a resume shows unless a job picks another; one of fullNames
  fullName: text().notNull().default(''),
  // Every name I may put on a resume ("Olena Perepechyon", "Alena …")
  fullNames: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  // The email a resume shows unless a job picks another (resume_emails)
  email: text().notNull().default(''),
  // Every email I may put on a resume, in my order; email is one of them
  emails: text()
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  phone: text().notNull().default(''),
  location: text().notNull().default(''),
  // LinkedIn, GitHub, a site: label and https link, in my order
  links: jsonb()
    .$type<{ label: string; url: string }[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// The email and the name a job's resumes show, when I pick other ones than
// my defaults (one of resume_contact.emails / fullNames; null: the
// default). Not on the resume version: a version is never changed, and
// which contact goes with an application is a choice per job. The row goes
// when both are back to the default
export const resumeEmails = pgTable('resume_emails', {
  jobId: integer()
    .primaryKey()
    .references(() => jobs.id, { onDelete: 'cascade' }),
  email: text(),
  fullName: text(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

// Who wrote a resume version: the model, or me editing one
export const resumeSource = pgEnum('resume_source', ['ai', 'edit']);

// Resumes tailored to a job (S2), every version kept: a new tailoring and
// each save of my edits is the next version, numbered per job, so I can see
// which one went with an application. The content cites profile facts by id
// (checked before it is stored).
export const resumes = pgTable(
  'resumes',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    jobId: integer()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    source: resumeSource().notNull(),
    content: jsonb().$type<ResumeContent>().notNull(),
    // What it was made from: the profile version, and for an edit the
    // version it started from
    profileVersion: integer().notNull(),
    basedOnId: integer(),
    // The model's version only (null for an edit)
    model: text(),
    promptVersion: text(),
    llmCallId: integer().references(() => llmCalls.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
  },
  (t) => [unique('resumes_job_version_unique').on(t.jobId, t.version)],
);

// A cover letter and an experience summary written for a job, every
// version kept as resumes are: each writing and each save of my edits is
// the next version, numbered per job. Who wrote it: the model or my edit,
// as for resumes
export const letters = pgTable(
  'letters',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    jobId: integer()
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    source: resumeSource().notNull(),
    content: jsonb().$type<LetterContent>().notNull(),
    profileVersion: integer().notNull(),
    basedOnId: integer(),
    model: text(),
    promptVersion: text(),
    llmCallId: integer().references(() => llmCalls.id, {
      onDelete: 'set null',
    }),
    createdAt: createdAt(),
  },
  (t) => [unique('letters_job_version_unique').on(t.jobId, t.version)],
);

// Lines a check couldn't add (no board found, not found, no answer, a
// system or aggregator not supported), kept so I can see them later and
// what I may already get from a job-site search. One row per line as I
// typed it (case and spaces aside); a later check that finds its board
// removes it.
export const sourceMissStatus = pgEnum('source_miss_status', [
  'not_found',
  'unsupported',
  'unavailable',
  'aggregator',
]);

export const sourceMisses = pgTable(
  'source_misses',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // The line as typed the last time
    input: text().notNull(),
    // lower(trim(input)): one row per line however it was typed
    inputKey: text().notNull(),
    status: sourceMissStatus().notNull(),
    // The board it pointed to, when it was a board link or one was guessed
    provider: sourceProvider(),
    boardId: text(),
    // The aggregator's name, for status aggregator
    detail: text(),
    times: integer().notNull().default(1),
    firstSeenAt: createdAt(),
    lastCheckedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('source_misses_input_key_unique').on(t.inputKey)],
);

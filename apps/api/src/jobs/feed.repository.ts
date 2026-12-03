import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import type { Provider } from '../sources/board-link.js';
import {
  applications,
  companies,
  exchangeRates,
  ingestRuns,
  jobExtractions,
  jobMatches,
  jobSnapshots,
  jobs,
  profile,
  profileSkills,
  resumes,
  sources,
  targetRoles,
} from '../db/schema.js';
import { normalizeSkill, skillKey } from '../profile/skills.js';
import type { StoredSalary } from '../matching/salary.js';
import type { Level, Role } from '../eval/baseline.js';
import { LEVELS, ROLES } from '../eval/baseline.js';
import type { FitVerdict, JobExtraction } from '../ai/extraction.js';
import {
  FEW_APPLICANTS,
  likePattern,
  POSTED_DAYS,
  type Cursor,
  type FeedFilters,
  type Posted,
  type StatusFilter,
} from './feed.js';

export type ApplicationView = {
  status: (typeof applications.$inferSelect)['status'];
  note: string | null;
  appliedAt: Date | null;
  // The CV I sent, null when I didn't say
  cvId: number | null;
  // Or the resume version tailored to this job that I sent (S2)
  resumeId: number | null;
  updatedAt: Date;
};

// How the job fits my profile, counted by code (MatchingService)
export type MatchView = {
  score: number;
  location: (typeof jobMatches.$inferSelect)['location'];
  workMode: (typeof jobMatches.$inferSelect)['workMode'];
  skills: (typeof jobMatches.$inferSelect)['skills'];
  role: string | null;
  filteredBy: (typeof jobMatches.$inferSelect)['filteredBy'];
  // From the model's reading (M6): the pay, whether even its top is below
  // my minimum for the matched role (null when either side is unknown), and
  // whether the fit was counted with a reading at all
  salary: SalaryView | null;
  belowMin: boolean | null;
  readByAi: boolean;
};

// The pay as the posting writes it (and per year, same currency), and per
// year in my currency at the latest ECB rate, converted at read time. Null
// `inMyCurrency` when there is no rate for its currency; `rateDate` is the
// day of the rate used (null when no conversion was needed).
export type SalaryView = StoredSalary & {
  inMyCurrency: {
    min: number | null;
    max: number | null;
    currency: string;
    rateDate: string | null;
  } | null;
};

// The model's latest assessment of the job (M7), as the card shows it
export type FitSummary = {
  // The assessment's id: the card rates it (Agree / Disagree)
  id: number;
  verdict: FitVerdict;
  summary: string;
  // Must-haves covered, 0–1; null when the job lists none
  coverage: number | null;
  // Met and listed must-haves, the level included ("3 of 5 must-haves")
  mustMet: number;
  mustTotal: number;
  // The first must-have that is missing, else the first partial one
  mainGap: string | null;
  // My profile or the job changed since: the verdict may be different now
  stale: boolean;
  // My own verdict when I disagreed with this one; the card shows both
  myVerdict: FitVerdict | null;
  // I rated it, agreeing or not
  rated: boolean;
};

// One card of the feed
export type JobListItem = {
  id: number;
  title: string;
  company: { id: number; name: string };
  locationRaw: string | null;
  applyUrl: string;
  postedAt: Date | null;
  firstSeenAt: Date;
  closedAt: Date | null;
  // The last successful sync of its source brought it in
  isNew: boolean;
  application: ApplicationView | null;
  // Where it came from ("via Greenhouse"); null once the source is deleted
  provider: Provider | null;
  // How many people applied, where a site says (Djinni): its own count, or
  // that of a copy it hides; null where no site says
  applicants: number | null;
  // Null until my profile is first saved and the job is counted
  match: MatchView | null;
  // Null until the model assesses the job
  fit: FitSummary | null;
};

// The job page: the card plus the text and where it came from
export type JobDetail = JobListItem & {
  descriptionText: string | null;
  lastSeenAt: Date;
  // Null once the source is deleted (the job stays because I touched it)
  source: { id: number; provider: Provider; boardId: string } | null;
  // Aggregator copies of this job, hidden from the feed: "Also on Himalayas"
  copies: { provider: Provider; applyUrl: string }[];
  // This job is itself such a copy: the job the feed shows instead
  duplicateOfId: number | null;
  // What the model read out of the posting's current content (M6): the
  // "What the job asks for" block. Null until it is read
  reading: {
    data: JobExtraction;
    model: string;
    promptVersion: string;
    extractedAt: Date;
    // My level of each skill the reading names, as written there, when my
    // profile has it: matched through the skill dictionary, so "Postgres"
    // finds my PostgreSQL. A skill I don't have is left out
    myLevels: Record<string, 'strong' | 'some' | 'learning'>;
  } | null;
  // The posting as I applied to it, when it has changed since; null if it
  // hasn't or I haven't applied
  appliedVersion: {
    savedAt: Date;
    // When the sync found it changed
    changedAt: Date | null;
    title: string;
    locationRaw: string | null;
    descriptionText: string | null;
    applyUrl: string;
  } | null;
};

export type Facets = {
  companies: { id: number; name: string; count: number }[];
  // From the model's reading (M6): jobs by role family, by level (a range
  // counts for both of its levels), by work format, and by pay
  roles: Record<Role, number>;
  levels: Record<Level, number>;
  workModes: Record<'remote' | 'hybrid' | 'office', number>;
  pay: { stated: number; notBelow: number };
  // Jobs with a reading of their current content, under the other filters
  read: number;
  // Jobs by the latest AI verdict; none: not assessed (M7)
  fit: Record<FitVerdict | 'none', number>;
  // Jobs by location label; all 0 while my profile names no countries
  locations: Record<'fits' | 'unclear' | 'no', number>;
  statuses: { value: StatusFilter; count: number }[];
  posted: Record<Posted, number>;
  new: number;
  // Jobs few people applied to (Djinni's count), under the other filters
  few: number;
  // Jobs under every filter, and under none but `closed`
  matching: number;
  all: number;
};

// A facet ignores its own filter: the company list shows how many jobs each
// company has under the other filters, so picking a second company is
// still possible after picking one
type FacetName =
  | 'company'
  | 'status'
  | 'posted'
  | 'new'
  | 'few'
  | 'location'
  | 'role'
  | 'level'
  | 'workMode'
  | 'pay'
  | 'fit';

// The model's reading of the job's current content (job_extractions), or
// null: a reading of older content no longer describes the job
const reading = sql`(select ${jobExtractions.data} from ${jobExtractions} where ${jobExtractions.jobId} = ${jobs.id} and ${jobExtractions.contentHash} = ${jobs.contentHash})`;
const readRole = sql`(${reading}->>'role_family')`;
const hasLevel = (levels: readonly Level[]) =>
  sql`exists (select 1 from jsonb_array_elements_text(${reading}->'level') as l(v) where ${inArray(sql`l.v`, [...levels])})`;

// The date the feed filters "posted within" on: the board's own date when it
// gives one, else the day the radar first saw the job
// A card's applicant count: its own, or the highest of the copies it hides
// (Djinni's copy of a job the radar also has from the company's board)
const applicantCount = sql<
  number | null
>`coalesce(${jobs.applicants}, (select max(d.applicants) from jobs d where d.duplicate_of_id = ${jobs.id}))`;

const postedOn = sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt})`;

// Computed by Postgres, not by the API: first_seen_at is written with the
// database clock, so both sides of the comparison use the same clock
const daysAgo = (days: number) => sql`now() - make_interval(days => ${days})`;

// The latest assessment of the job (fit_assessments, M7): a correlated
// subquery on the (job_id, created_at desc) index, one row per card
const latestFit = (column: SQL) =>
  sql`(select ${column} from fit_assessments f where f.job_id = ${jobs.id} order by f.created_at desc, f.id desc limit 1)`;
const fitVerdict = latestFit(sql`f.verdict::text`);
// The card's view of it, built in SQL so a page is one query
const fitJson = latestFit(sql`json_build_object(
  'id', f.id,
  'verdict', f.verdict,
  'summary', f.summary,
  'coverage', f.coverage::float8,
  'mustMet', (select count(*) from jsonb_array_elements(f.requirements) r where r->>'importance' = 'must' and r->>'status' = 'met'),
  'mustTotal', (select count(*) from jsonb_array_elements(f.requirements) r where r->>'importance' = 'must'),
  'mainGap', (select r->>'requirement' from jsonb_array_elements(f.requirements) with ordinality as x(r, n)
              where r->>'importance' = 'must' and r->>'status' <> 'met'
              order by (r->>'status' = 'partial'), n limit 1),
  'myVerdict', (select fb.my_verdict from fit_feedback fb where fb.assessment_id = f.id),
  'rated', exists (select 1 from fit_feedback fb where fb.assessment_id = f.id),
  'stale', f.profile_version is distinct from (select ${profile.fitVersion} from ${profile} where ${profile.id} = 1)
           or f.content_hash <> ${jobs.contentHash}
)`);
// Verdicts best first, for "Best fit first"; a job not assessed is 0
const verdictRank = sql`case ${fitVerdict} when 'ready' then 3 when 'stretch' then 2 when 'not_yet' then 1 else 0 end`;

// "Best fit first" in one number, highest first: jobs no rule set aside
// first (5000+), then those a rule did; within each, the AI verdict
// (ready, stretch, not yet, none: thousands), then the score; -1 for a job
// not counted yet. A rule outranks the verdict: a job set aside after it
// was assessed (my countries changed) is not a best fit, whatever it got.
// One key keeps keyset pagination a single row comparison.
// Unlike first_seen_at the key can change between pages (a profile save
// recounts it), so a job may shift across a page boundary; the web app
// refetches every page after a save, which is enough for one user.
const fitKey = sql<number>`(case when ${jobMatches.score} is not null and ${jobMatches.filteredBy} is null then 5000 else 0 end + ${verdictRank} * 1000 + coalesce(${jobMatches.score}, -1))`;

// The pay converted to my currency, at read time, by the latest rates: a
// rate changes daily, so nothing converted is stored. The same currency
// needs no rate. Correlated subqueries: a page is 20 rows.
const salaryCurrency = sql`(${jobMatches.salary}->>'currency')`;
const myCurrency = sql`coalesce((select ${profile.currency}::text from ${profile} where ${profile.id} = 1), 'EUR')`;
const perEur = (currency: SQL) =>
  sql`(select ${exchangeRates.perEur} from ${exchangeRates} where ${exchangeRates.currency} = ${currency})`;
const inMine = (key: 'yearlyMin' | 'yearlyMax') => {
  const amount = sql`(${jobMatches.salary}->>${sql.raw(`'${key}'`)})::numeric`;
  return sql<
    number | null
  >`round(case when ${salaryCurrency} = ${myCurrency} then ${amount} else ${amount} / ${perEur(salaryCurrency)} * ${perEur(myCurrency)} end)::float8`;
};
// Can it be converted at all: the same currency, or both rates known
const convertible = sql<boolean>`(${salaryCurrency} = ${myCurrency} or (${perEur(salaryCurrency)} is not null and ${perEur(myCurrency)} is not null))`;
// My minimum for the role the title matched: yearly, in my currency. Roles
// sharing a title: the lowest, and none when any of them has none (a job
// is below my minimum only when it is below every one of them)
const myMinimum = sql`(select case when count(*) = count(${targetRoles.minSalary}) then min(${targetRoles.minSalary}) end from ${targetRoles} where ${targetRoles.title} = ${jobMatches.role})`;
// Below when even the top of the range is: a posting that may pay enough
// isn't flagged. Null when the pay, its rate or my minimum is unknown
const belowMin = sql<
  boolean | null
>`(coalesce(${inMine('yearlyMax')}, ${inMine('yearlyMin')}) < ${myMinimum})`;

@Injectable()
export class FeedRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  // The id of the newest successful run of every source: a job is "new"
  // when that run first saw it
  private lastRunIds() {
    return this.db
      .selectDistinctOn([ingestRuns.sourceId], { id: ingestRuns.id })
      .from(ingestRuns)
      .where(eq(ingestRuns.status, 'succeeded'))
      .orderBy(ingestRuns.sourceId, desc(ingestRuns.startedAt));
  }

  private isNew(): SQL<boolean> {
    return sql<boolean>`coalesce(${jobs.firstSeenRunId} in (${this.lastRunIds()}), false)`;
  }

  // Every value goes in as a bind parameter ($1, $2…), the q text too:
  // nothing a user types becomes SQL
  private where(f: FeedFilters, skip?: FacetName): SQL | undefined {
    const status = (s: StatusFilter) =>
      s === 'none' ? isNull(applications.jobId) : eq(applications.status, s);
    return and(
      // One job, one card: an aggregator's copy of a job we have from the
      // company is hidden, unless I marked the copy itself
      or(isNull(jobs.duplicateOfId), isNotNull(applications.jobId)),
      f.closed === 'hide' ? isNull(jobs.closedAt) : undefined,
      f.closed === 'only' ? isNotNull(jobs.closedAt) : undefined,
      f.q
        ? or(
            ilike(jobs.title, likePattern(f.q)),
            ilike(companies.name, likePattern(f.q)),
          )
        : undefined,
      f.companyId?.length && skip !== 'company'
        ? inArray(jobs.companyId, f.companyId)
        : undefined,
      // The card or a copy it hides came from this source
      f.sourceId
        ? sql`exists (select 1 from jobs src where src.source_id = ${f.sourceId} and (src.id = ${jobs.id} or src.duplicate_of_id = ${jobs.id}))`
        : undefined,
      f.fewApplicants && skip !== 'few'
        ? sql`${applicantCount} <= ${FEW_APPLICANTS}`
        : undefined,
      // Part of the status filter, so the status facet still counts them
      // and picking that status on purpose shows them anyway
      f.notInterested === 'hide' &&
        f.status !== 'not_interested' &&
        skip !== 'status'
        ? or(
            isNull(applications.status),
            ne(applications.status, 'not_interested'),
          )
        : undefined,
      f.status && skip !== 'status' ? status(f.status) : undefined,
      // A job a rule set aside is out of the way unless asked for: the feed
      // was mostly sales jobs and jobs in other countries, faded but listed.
      // Picking "Outside your countries" on purpose shows them anyway, and
      // one I marked (applied, interested…) never disappears
      f.setAside === 'hide' && f.location !== 'no' && skip !== 'location'
        ? or(isNull(jobMatches.filteredBy), isNotNull(applications.jobId))
        : undefined,
      f.posted && skip !== 'posted'
        ? gte(postedOn, daysAgo(POSTED_DAYS[f.posted]))
        : undefined,
      f.new && skip !== 'new' ? this.isNew() : undefined,
      f.location && skip !== 'location'
        ? eq(jobMatches.location, f.location)
        : undefined,
      f.role?.length && skip !== 'role' ? inArray(readRole, f.role) : undefined,
      f.level?.length && skip !== 'level' ? hasLevel(f.level) : undefined,
      f.workMode && skip !== 'workMode'
        ? eq(jobMatches.workMode, f.workMode)
        : undefined,
      f.pay === 'stated' && skip !== 'pay'
        ? isNotNull(jobMatches.salary)
        : undefined,
      f.pay === 'not_below' && skip !== 'pay'
        ? sql`${belowMin} is not true`
        : undefined,
      // The latest verdict, stale or not; none: never assessed
      f.fit?.length && skip !== 'fit'
        ? inArray(sql`coalesce(${fitVerdict}, 'none')`, f.fit)
        : undefined,
    );
  }

  private listColumns() {
    return {
      id: jobs.id,
      title: jobs.title,
      company: { id: companies.id, name: companies.name },
      locationRaw: jobs.locationRaw,
      applyUrl: jobs.applyUrl,
      postedAt: jobs.postedAt,
      firstSeenAt: jobs.firstSeenAt,
      closedAt: jobs.closedAt,
      isNew: this.isNew(),
      provider: sources.provider,
      applicants: applicantCount,
      // Flat, not a nested object: Drizzle turns a left-joined object into
      // null when some of its fields are null (a note without a status), so
      // withApplication() builds it from updatedAt, which is NOT NULL in a row
      applicationStatus: applications.status,
      applicationNote: applications.note,
      applicationAppliedAt: applications.appliedAt,
      applicationCvId: applications.cvId,
      applicationResumeId: applications.resumeId,
      applicationUpdatedAt: applications.updatedAt,
      // Flat for the same reason; the score is NOT NULL in a row
      matchScore: jobMatches.score,
      matchLocation: jobMatches.location,
      matchWorkMode: jobMatches.workMode,
      matchSkills: jobMatches.skills,
      matchRole: jobMatches.role,
      matchFilteredBy: jobMatches.filteredBy,
      matchSalary: jobMatches.salary,
      matchMyMin: inMine('yearlyMin'),
      matchMyMax: inMine('yearlyMax'),
      matchConvertible: convertible,
      matchMyCurrency: sql<string>`${myCurrency}`,
      matchRateDate: sql<
        string | null
      >`case when ${salaryCurrency} = ${myCurrency} then null else (select ${exchangeRates.rateDate}::text from ${exchangeRates} where ${exchangeRates.currency} = ${salaryCurrency}) end`,
      matchBelowMin: belowMin,
      matchExtractedAt: jobMatches.extractedAt,
      fit: sql<FitSummary | null>`${fitJson}`,
    };
  }

  // Newest first by the day the job was posted on its site (when the board
  // says; else the day the radar found it), not by when we found it: a
  // board synced for the first time brought old postings in as "today",
  // and the feed read 12 days, then 6, then 5. Keyset pagination: the next
  // page is "below the last row of this one" in (posted, id) order; rows
  // added meanwhile land above and never shift a page. Each row carries
  // `cursorAt`: its posted time as text, to the microsecond, for the next
  // page's cursor
  async feed(
    filters: FeedFilters,
    after: Cursor | undefined,
    limit: number,
    sort: 'new' | 'fit' = 'new',
  ): Promise<(JobListItem & { cursorAt: string; fitKey: number })[]> {
    const byFit = sort === 'fit';
    const rows = await this.db
      .select({
        ...this.listColumns(),
        cursorAt: sql<string>`to_char(${postedOn} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        fitKey,
      })
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .leftJoin(applications, eq(applications.jobId, jobs.id))
      .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
      .leftJoin(sources, eq(sources.id, jobs.sourceId))
      .where(
        and(
          this.where(filters),
          after && byFit
            ? sql`(${fitKey}, ${postedOn}, ${jobs.id}) < (${after.fit ?? -1}, ${after.at}::timestamptz, ${after.id})`
            : after
              ? sql`(${postedOn}, ${jobs.id}) < (${after.at}::timestamptz, ${after.id})`
              : undefined,
        ),
      )
      .orderBy(...(byFit ? [desc(fitKey)] : []), desc(postedOn), desc(jobs.id))
      .limit(limit);
    return rows.map(withApplication);
  }

  async facets(filters: FeedFilters): Promise<Facets> {
    // Each facet is its own query over the same joins, with every filter
    // but its own; the four run in parallel on the pool
    const statusValue = sql<StatusFilter>`coalesce(${applications.status}::text, 'none')`;
    const countSince = (days: number) =>
      sql<number>`count(*) filter (where ${postedOn} >= ${daysAgo(days)})`.mapWith(
        Number,
      );
    const countLocation = (value: 'fits' | 'unclear' | 'no') =>
      sql<number>`count(*) filter (where ${jobMatches.location} = ${value})`.mapWith(
        Number,
      );
    const counted = (where: SQL) =>
      sql<number>`count(*) filter (where ${where})`.mapWith(Number);
    const [
      byCompany,
      byStatus,
      [posted],
      [fresh],
      [totals],
      [locations],
      [roles],
      [levels],
      [workModes],
      [pay],
      [fits],
      [few],
    ] = await Promise.all([
      this.db
        .select({ id: companies.id, name: companies.name, count: count() })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(this.where(filters, 'company'))
        .groupBy(companies.id, companies.name)
        .orderBy(desc(count()), companies.name),
      this.db
        .select({ value: statusValue, count: count() })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(this.where(filters, 'status'))
        .groupBy(statusValue),
      // One pass, three counts
      this.db
        .select({
          '1d': countSince(1),
          '7d': countSince(7),
          '30d': countSince(30),
        })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(this.where(filters, 'posted')),
      this.db
        .select({
          count: sql<number>`count(*) filter (where ${this.isNew()})`.mapWith(
            Number,
          ),
        })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(this.where(filters, 'new')),
      // "N of M jobs": N under every filter, M under none but closed (the
      // same jobs the feed would show with every filter reset)
      this.db
        .select({
          matching:
            sql<number>`count(*) filter (where ${this.where(filters) ?? sql`true`})`.mapWith(
              Number,
            ),
          all: count(),
        })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(
          this.where({
            q: undefined,
            new: false,
            closed: filters.closed,
            notInterested: 'show',
            setAside: 'show',
          }),
        ),
      this.db
        .select({
          fits: countLocation('fits'),
          unclear: countLocation('unclear'),
          no: countLocation('no'),
        })
        .from(jobs)
        .innerJoin(companies, eq(companies.id, jobs.companyId))
        .leftJoin(applications, eq(applications.jobId, jobs.id))
        .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
        .where(this.where(filters, 'location')),
      this.facetCounts(
        filters,
        'role',
        Object.fromEntries(
          ROLES.map((r) => [r, counted(sql`${readRole} = ${r}`)]),
        ) as Record<Role, SQL<number>>,
      ),
      this.facetCounts(
        filters,
        'level',
        Object.fromEntries(
          LEVELS.map((l) => [l, counted(hasLevel([l]))]),
        ) as Record<Level, SQL<number>>,
      ),
      this.facetCounts(filters, 'workMode', {
        remote: counted(sql`${jobMatches.workMode} = 'remote'`),
        hybrid: counted(sql`${jobMatches.workMode} = 'hybrid'`),
        office: counted(sql`${jobMatches.workMode} = 'office'`),
      }),
      this.facetCounts(filters, 'pay', {
        stated: counted(sql`${jobMatches.salary} is not null`),
        notBelow: counted(sql`${belowMin} is not true`),
        read: counted(sql`${reading} is not null`),
      }),
      this.facetCounts(filters, 'fit', {
        ready: counted(sql`${fitVerdict} = 'ready'`),
        stretch: counted(sql`${fitVerdict} = 'stretch'`),
        not_yet: counted(sql`${fitVerdict} = 'not_yet'`),
        none: counted(sql`${fitVerdict} is null`),
      }),
      this.facetCounts(filters, 'few', {
        count: counted(sql`${applicantCount} <= ${FEW_APPLICANTS}`),
      }),
    ]);
    const { read, ...payCounts } = pay;
    return {
      companies: byCompany,
      roles,
      levels,
      workModes,
      pay: payCounts,
      read,
      fit: fits,
      locations,
      statuses: byStatus,
      posted,
      new: fresh.count,
      few: few.count,
      ...totals,
    };
  }

  // One pass over the feed's joins with every filter but `skip`, counting
  // each of `counts`
  private async facetCounts<K extends string>(
    filters: FeedFilters,
    skip: FacetName,
    counts: Record<K, SQL<number>>,
  ): Promise<[Record<K, number>]> {
    const rows = await this.db
      .select(counts as Record<string, SQL<number>>)
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .leftJoin(applications, eq(applications.jobId, jobs.id))
      .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
      .where(this.where(filters, skip));
    return rows as [Record<K, number>];
  }

  async findById(id: number): Promise<JobDetail | null> {
    const [row] = await this.db
      .select({
        ...this.listColumns(),
        descriptionText: jobs.descriptionText,
        lastSeenAt: jobs.lastSeenAt,
        duplicateOfId: jobs.duplicateOfId,
        contentHash: jobs.contentHash,
        contentChangedAt: jobs.contentChangedAt,
        snapshot: {
          savedAt: jobSnapshots.savedAt,
          title: jobSnapshots.title,
          locationRaw: jobSnapshots.locationRaw,
          descriptionText: jobSnapshots.descriptionText,
          applyUrl: jobSnapshots.applyUrl,
          contentHash: jobSnapshots.contentHash,
        },
        source: {
          id: sources.id,
          provider: sources.provider,
          boardId: sources.boardId,
        },
        readingData: jobExtractions.data,
        readingModel: jobExtractions.model,
        readingPromptVersion: jobExtractions.promptVersion,
        readingAt: jobExtractions.extractedAt,
      })
      .from(jobs)
      .innerJoin(companies, eq(companies.id, jobs.companyId))
      .leftJoin(applications, eq(applications.jobId, jobs.id))
      .leftJoin(jobMatches, eq(jobMatches.jobId, jobs.id))
      .leftJoin(sources, eq(sources.id, jobs.sourceId))
      .leftJoin(jobSnapshots, eq(jobSnapshots.jobId, jobs.id))
      // Only a reading of the current content describes the job
      .leftJoin(
        jobExtractions,
        and(
          eq(jobExtractions.jobId, jobs.id),
          eq(jobExtractions.contentHash, jobs.contentHash),
        ),
      )
      .where(eq(jobs.id, id));
    if (!row) return null;
    const copies = await this.db
      .select({ provider: sources.provider, applyUrl: jobs.applyUrl })
      .from(jobs)
      .innerJoin(sources, eq(sources.id, jobs.sourceId))
      // Only copies still listed: a closed one would link to a gone page
      .where(and(eq(jobs.duplicateOfId, id), isNull(jobs.closedAt)))
      .orderBy(jobs.id);
    const {
      contentHash,
      contentChangedAt,
      snapshot,
      readingData,
      readingModel,
      readingPromptVersion,
      readingAt,
      ...job
    } = row;
    const reading =
      readingData && readingModel && readingPromptVersion && readingAt
        ? {
            data: readingData,
            model: readingModel,
            promptVersion: readingPromptVersion,
            extractedAt: readingAt,
            myLevels: await this.myLevels(readingData),
          }
        : null;
    // Shown only when the posting differs from what I applied to. Hashes,
    // not dates: a sync running while I applied stamps its change with its
    // start, before my snapshot. (A snapshot moved from an aggregator copy
    // takes the original's hash, so two sources alone are no change.)
    const appliedVersion =
      snapshot && snapshot.contentHash !== contentHash
        ? {
            savedAt: snapshot.savedAt,
            changedAt: contentChangedAt,
            title: snapshot.title,
            locationRaw: snapshot.locationRaw,
            descriptionText: snapshot.descriptionText,
            applyUrl: snapshot.applyUrl,
          }
        : null;
    return {
      ...withApplication(job),
      copies: distinctCopies(job.applyUrl, copies),
      reading,
      appliedVersion,
    };
  }

  private async myLevels(
    data: JobExtraction,
  ): Promise<Record<string, 'strong' | 'some' | 'learning'>> {
    const key = (s: string) => skillKey(normalizeSkill(s));
    const mine = new Map(
      (await this.db.select().from(profileSkills)).map((s) => [
        key(s.name),
        s.level,
      ]),
    );
    const levels: Record<string, 'strong' | 'some' | 'learning'> = {};
    for (const skill of [...data.must_have, ...data.nice_to_have].flat()) {
      const level = mine.get(key(skill));
      if (level) levels[skill] = level;
    }
    return levels;
  }

  async exists(id: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(eq(jobs.id, id));
    return !!row;
  }

  // Whether a resume version was tailored to this job: only those can be
  // the one I sent with its application
  async isResumeOf(jobId: number, resumeId: number): Promise<boolean> {
    const [row] = await this.db
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.id, resumeId), eq(resumes.jobId, jobId)));
    return !!row;
  }

  // My status and note of a job. Both empty means "I never touched it":
  // the row is deleted, so the job counts as untouched again (deleting its
  // source would then remove it).
  async saveApplication(
    jobId: number,
    input: {
      status: ApplicationView['status'];
      note: string | null;
      // Left out: the CV and the resume stay as they were
      cvId?: number | null;
      resumeId?: number | null;
    },
  ): Promise<ApplicationView | null> {
    if (input.status === null && input.note === null) {
      await this.db.transaction(async (tx) => {
        await tx.delete(applications).where(eq(applications.jobId, jobId));
        // The version I applied to goes with my mark
        await tx.delete(jobSnapshots).where(eq(jobSnapshots.jobId, jobId));
        // A job without a source exists only because I had marked it when
        // its source was deleted. Unmarked, nothing would ever remove it,
        // so it goes now, as it would have gone with its source.
        await tx
          .delete(jobs)
          .where(and(eq(jobs.id, jobId), isNull(jobs.sourceId)));
      });
      return null;
    }
    const now = new Date();
    return this.db.transaction(async (tx) => {
      // Applied: keep the posting as it is now, once. A later status
      // (interview) keeps the first copy, as appliedAt keeps the first date.
      if (input.status === 'applied') {
        await tx
          .insert(jobSnapshots)
          .select(
            tx
              .select({
                jobId: jobs.id,
                title: jobs.title,
                locationRaw: jobs.locationRaw,
                descriptionText: jobs.descriptionText,
                applyUrl: jobs.applyUrl,
                contentHash: jobs.contentHash,
                savedAt: sql`now()`.as('saved_at'),
              })
              .from(jobs)
              .where(eq(jobs.id, jobId)),
          )
          .onConflictDoNothing();
      }
      const [row] = await tx
        .insert(applications)
        .values({
          jobId,
          ...input,
          appliedAt: input.status === 'applied' ? now : null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: applications.jobId,
          set: {
            status: input.status,
            note: input.note,
            ...(input.cvId !== undefined && { cvId: input.cvId }),
            ...(input.resumeId !== undefined && { resumeId: input.resumeId }),
            updatedAt: now,
            // The first time I applied stays, whatever the status becomes later
            appliedAt: sql`coalesce(${applications.appliedAt}, excluded.applied_at)`,
          },
        })
        .returning({
          status: applications.status,
          note: applications.note,
          appliedAt: applications.appliedAt,
          cvId: applications.cvId,
          resumeId: applications.resumeId,
          updatedAt: applications.updatedAt,
        });
      return row;
    });
  }
}

// The application fields of a row, as one object or null. A job I never
// touched has no applications row, so the left join gives NULL in every
// field; updatedAt is NOT NULL in a real row, so it tells the two apart.
function withApplication<
  T extends {
    applicationStatus: ApplicationView['status'];
    applicationNote: string | null;
    applicationAppliedAt: Date | null;
    applicationCvId: number | null;
    applicationResumeId: number | null;
    applicationUpdatedAt: Date | null;
    matchScore: number | null;
    matchLocation: MatchView['location'];
    matchWorkMode: MatchView['workMode'];
    matchSkills: MatchView['skills'] | null;
    matchRole: string | null;
    matchFilteredBy: MatchView['filteredBy'];
    matchSalary: StoredSalary | null;
    matchMyMin: number | null;
    matchMyMax: number | null;
    matchConvertible: boolean | null;
    matchMyCurrency: string;
    matchRateDate: string | null;
    matchBelowMin: boolean | null;
    matchExtractedAt: Date | null;
  },
>({
  applicationStatus: status,
  applicationNote: note,
  applicationAppliedAt: appliedAt,
  applicationCvId: cvId,
  applicationResumeId: resumeId,
  applicationUpdatedAt: updatedAt,
  matchScore: score,
  matchLocation: location,
  matchWorkMode: workMode,
  matchSkills: skills,
  matchRole: role,
  matchFilteredBy: filteredBy,
  matchSalary: stored,
  matchMyMin: myMin,
  matchMyMax: myMax,
  matchConvertible: convertible,
  matchMyCurrency: myCurrency,
  matchRateDate: rateDate,
  matchBelowMin: belowMin,
  matchExtractedAt: extractedAt,
  ...job
}: T) {
  const salary: SalaryView | null = stored
    ? {
        ...stored,
        inMyCurrency: convertible
          ? { min: myMin, max: myMax, currency: myCurrency, rateDate }
          : null,
      }
    : null;
  return {
    ...job,
    application: updatedAt
      ? { status, note, appliedAt, cvId, resumeId, updatedAt }
      : null,
    match:
      score === null || skills === null
        ? null
        : {
            score,
            location,
            workMode,
            skills,
            role,
            filteredBy,
            salary,
            belowMin,
            readByAi: extractedAt !== null,
          },
  };
}

// The copies worth a link: the same job found by two saved searches of one
// aggregator is one more row with the original's own link. A link the page
// shows already, or one listed before, is left out
export function distinctCopies<T extends { applyUrl: string }>(
  applyUrl: string,
  copies: T[],
): T[] {
  const seen = new Set([applyUrl]);
  return copies.filter((c) => !seen.has(c.applyUrl) && seen.add(c.applyUrl));
}

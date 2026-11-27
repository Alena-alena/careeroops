# 005. One job, one card: aggregator copies linked to the company's posting

- Status: Accepted
- Date: 2026-11-27

## Context

With Himalayas (decision 004) the same job can reach the feed twice: from the company's own board and from an aggregator. The prototype's rule: one job, one card; the company's own posting wins; duplicates are found by apply link, then by company and title; my status and notes move over to the posting that stays.

A Himalayas apply link always points to Himalayas, so it never equals the company's own link: for a company board versus an aggregator, company and title is what finds them.

## Decision

- **Match keys in Postgres.** `companies.name_key` and `jobs.title_key` are generated columns: lower case, letters and digits of any script, single spaces; the company key also drops a legal form at the end (Inc, GmbH, sp. z o.o.…). Being in the database, they are indexed and can't drift from the text.
- **A link, not a merge.** An aggregator copy gets `duplicate_of_id` pointing to its original; both rows stay. The feed hides a copy unless I marked the copy itself. Deleting the original's source sets the link to null (`on delete set null`), and the copy shows again.
- **Recomputed after every sync,** of any source, in one SQL statement over every aggregator copy (`JobsRepository.linkDuplicates`): either side can arrive first, and recomputing is idempotent. A failure there is logged and does not fail the sync.
- **The original,** in order: a job from a company board with the same apply link, or the same company and title; failing that, the oldest other aggregator copy with the same apply link. Two aggregator copies are never matched by title: a company often posts one title twice (another country), and the aggregator lists both. Two company-board jobs are never linked.
- **My data moves** to the original when it has none; otherwise the copy keeps it and stays visible, so no note is hidden.

## Alternatives considered

- **Merge into one row.** Simplest feed, but the copy's next sync would recreate it, and a closed aggregator copy could close the company's posting. Links keep each source's truth.
- **Match in TypeScript.** Easier to read than SQL, but it needs every job in memory after each sync; the SQL uses indexes and runs in one statement.
- **Fuzzy title matching (similarity).** Catches "Sr." versus "Senior", but also joins different jobs; exact keys first, fuzzy later if real misses show up.

## Consequences

- Easier: the feed and its counts exclude copies with one condition; the job page lists "also on Himalayas".
- Harder: a title worded differently on the aggregator ("Sr. Engineer") is not found. Revisit with real misses.
- Harder: the keys read letters with the database's locale (`[:alnum:]`): under a UTF-8 ctype, as in our Docker image, "Żabka" keeps its "ż"; a database created with the C locale would drop it and match differently. The DB test with "Żabka" guards this.
- Harder: a company with two postings of one title on its own board gets the aggregator copy linked to one of them.
- Harder: when the company's posting closes but the aggregator still lists the job, the card shows it closed, and the default feed (closed hidden) no longer shows it. That is the plan's rule, trust the original's status; the copy's page points to the original.
- Done next (M3): an aggregator's job closes after 3 successful syncs in a row without it (`jobs.missed_syncs`), not at the first: a search's results shift, a job can drop off one page for a day. An expired job closes at once (Himalayas' terms). A copy with an original keeps showing the original's status.

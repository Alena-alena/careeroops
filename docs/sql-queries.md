# Three questions to the database

Plain SQL against the tables the sync fills. Run them with `pnpm db:psql` from the repo root; they only read.

## 1. Open jobs per company

```sql
SELECT c.name,
       count(j.id) FILTER (WHERE j.closed_at IS NULL)     AS open_jobs,
       count(j.id) FILTER (WHERE j.closed_at IS NOT NULL) AS closed_jobs
FROM companies c
LEFT JOIN jobs j ON j.company_id = c.id
GROUP BY c.id, c.name
ORDER BY open_jobs DESC, c.name;
```

- `LEFT JOIN` keeps a company with no jobs yet (just added, never synced) as a row of zeros. An inner join would drop it.
- `count(j.id)`, not `count(*)`. For a company with no jobs, the left join gives one row with every `j.*` column NULL. `count(*)` counts that row, and since `j.closed_at IS NULL` holds for it, the company shows 1 open job. `count(j.id)` skips NULLs and gives 0. The first version of this query had exactly that bug.
- `count(…) FILTER (WHERE …)` counts two subsets in one pass, instead of two queries or `sum(CASE …)`.
- Grouped by company, not by source: a company with two boards gets one row. Jobs I kept from a deleted source (`source_id` is null) still count, because they keep `company_id`.

## 2. New jobs this week

```sql
SELECT c.name, j.title, j.location_raw, j.first_seen_at
FROM jobs j
JOIN companies c ON c.id = j.company_id
WHERE j.first_seen_at >= now() - interval '7 days'
  AND j.closed_at IS NULL
ORDER BY j.first_seen_at DESC;
```

- "New" means new to the radar: `first_seen_at` is set on the first insert and the upsert never overwrites it. It is not the date the company posted the job (`posted_at`, which some boards leave empty).
- The first sync of a big board makes every one of its jobs "new" that day. Hiding those needs the run that brought the job: `first_seen_run_id` points at it. Excluding each source's first run is a later feed rule.
- `closed_at IS NULL`: a job that appeared and closed again within the week is not worth showing.

## 3. Jobs that changed

There is no `updated_at` on `jobs`: the sync compares `content_hash`, counts the changes and moves on. So "which jobs changed" can be answered only per run:

```sql
SELECT c.name, r.started_at, r.updated_count, r.new_count, r.closed_count
FROM ingest_runs r
JOIN sources s ON s.id = r.source_id
JOIN companies c ON c.id = s.company_id
WHERE r.status = 'succeeded'
  AND r.updated_count > 0
  AND r.started_at >= now() - interval '7 days'
ORDER BY r.started_at DESC;
```

- Each run stores its counts, so this answers "where did something change, and when", not "what changed".
- To list the changed jobs themselves, the upsert would also have to write `updated_at`, but only when the hash differs: `updated_at = CASE WHEN jobs.content_hash <> excluded.content_hash THEN now() ELSE jobs.updated_at END`. To show what changed in the text, it would need a `job_versions` table with the old text. The feed's "Updated" badge (M2) is where this becomes worth it.

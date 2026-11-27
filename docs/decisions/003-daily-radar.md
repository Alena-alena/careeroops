# 003. The daily radar: Nest schedule, a lock in Postgres, retries only for errors that can pass

- Status: Accepted
- Date: 2026-11-27

## Context

M3 makes the radar run by itself: every watched source is synced once a day. It has to:

- run at a set local time, and run anyway if the API was off at that time (a laptop, not a server);
- never run twice at once: the schedule, a catch-up and "Sync all now" can meet, and in stage 5 there may be more than one API process;
- keep going when one board is down, and not give up on a board after one timeout.

## Decision

- **Schedule:** `@nestjs/schedule`. The job is registered in code through `SchedulerRegistry` from the validated `INGEST_CRON` and `INGEST_TZ`, not with a `@Cron()` decorator, so the time comes from configuration and `off` is possible.
- **Catch-up:** at startup, compare the start of the last run that got through with the last time the cron says a run was due (`lastScheduledAt`). Earlier means a run was missed: start one with `trigger: catch_up`.
- **One run at a time:** `@nestjs/locks` with our own store on Postgres (`DrizzleLockStore`, table `locks`). Taking the lock is one conditional upsert (free, or expired), so it is atomic across processes. The lock has a TTL and is renewed while the run goes on, so a crashed process frees it. Every take gets a greater fencing token, but no write checks it yet: a run that lost the lock stops at the next source, and finishes the one it is on.
- **Retries:** `@nestjs/resilience`, one named preset `jobBoard`: 3 tries, jittered backoff from 1 s. Only errors marked `retryable` are retried (timeout, network error, 429, 5xx). A 404 is an answer, and a 403 or an answer of the wrong shape would come back the same. Only the radar retries: "Sync now" on one source has a person waiting, so it tries once.
- **Isolation:** sources are synced one after another, each in its own try; the run is `succeeded`, `partial` or `failed`, and every run is a row in `radar_runs`.

## Alternatives considered

- **`pg_advisory_lock`.** No table needed. But a session lock belongs to one pool connection: it is easy to lose by taking and releasing on different connections, and a transaction lock would hold a transaction open for the whole run. The `locks` table is visible (`select * from locks`) and gives fencing tokens.
- **A queue (BullMQ, pg-boss).** Retries, schedules and locks out of the box, but it brings Redis or a worker model the project does not need yet. Worth it in stage 5 if runs grow or move to their own worker.
- **OS cron or a GitHub Actions schedule calling the API.** Nothing in the app, but no catch-up when the laptop was asleep, and the API must be reachable from outside.

## Consequences

- Easier: the radar lives in the API and is tested like the rest (unit with fakes, the lock store on real Postgres).
- Easier: "Sync all now" and the schedule go through the same `RadarService.start`, so they share the lock and the record.
- Harder: `@nestjs/locks` and `@nestjs/resilience` are new (0.0.x): versions are pinned, and upgrades are done on purpose.
- Harder: a run is in-process. If the API stops mid-run, that run is marked `failed` at the next start, and the catch-up runs again.

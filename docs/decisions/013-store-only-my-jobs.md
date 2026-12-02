# 013. A sync stores only my jobs

- Status: Accepted
- Date: 2026-12-02

## Context

The radar watches big company boards (Databricks, OpenAI, Stripe, Anthropic…). Each sync stored every job a board listed, then the fit (M5) set most of them aside by role or location. By 2 Dec 2026 the database held about 15,600 jobs and 387 of them were mine. The feed hid the rest (PR #106), but the count read "220 of 14,936". The database grew by thousands of jobs with every sync. Deleting them didn't help, because the next sync of the same boards brought them back.

## Decision

- **A sync drops a job that is none of mine before storing it.** It applies the fit's own rules, by code and without AI: the title matches none of my target roles, or the location line names only places that aren't mine (an office or hybrid job counts only in a country of mine). `MatchingService.relevance()` builds the check from the saved profile, and `SyncService.syncSource` filters the board's list with it.
- **A job I marked is always kept** (applied, interested, not interested…). Dropping it would close it while it is still open.
- **Salary is never a reason to drop a job.** A job paying below my minimum is stored and shown, with its "Below your minimum" pill.
- **Before the profile is first saved, everything is stored.** With no profile there is nothing to judge a job against.
- The jobs already stored that are none of mine are deleted once, by hand, after this ships.

## Consequences

- A board lists all its open jobs on every sync. So when a profile change makes a job mine (a new target role, another country), the next sync stores it. Nothing is lost, only delayed until that sync.
- A stored job that the board still lists but that is no longer mine (after a profile change) is closed by the next sync, as a job gone from the board would be. If I mark it, it stays open.
- A job whose location line names no place is kept: the AI reads it and the fit decides.
- The count under the feed now counts my jobs, closed ones and ones I marked Not interested included, not every opening of every company.

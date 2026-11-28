# 008. The fit score is counted by code, stored per job and recounted for free

- Status: Accepted
- Date: 2026-11-28

## Context

M5 gives every job a fit score and a location label before any model is involved. Two reasons: what code can decide (a job in the US when I can work only from Poland and Germany) shouldn't cost a model call, and the AI assessment later needs a baseline to be measured against.

The score depends on two things that change on their own: the job (a sync updates it) and my profile (a save bumps `profile.version`). The feed sorts and filters by the score, so it has to be in the database, not computed per request.

## Decision

- **A table, `job_matches`, one row per job**, with what it was counted from: `profile_version`, the job's `content_hash` and `matcher_version` (the version of the counting rules in code). A row that differs from the current three is stale.
- **One refresh redoes the stale rows**, 500 jobs at a time: after a profile save (awaited, so the feed shows the new scores straight away), after every sync and at startup. It is code only, so redoing everything is free; refreshes run one after another in the process, and an upsert never replaces a row from a newer profile with an older one.
- **Rules first.** A job outside my countries, or whose title is none of my target roles, is set aside (`filtered_by`) and shown grey with the reason, not hidden: a rule can be wrong, and I should be able to see what it set aside.
- **The score: skills 70, location 15, work format 15.** Skills are the dictionary skills the posting names ([decision 006](006-skill-matching.md)), each counted by my level: strong 1, some 0.5, learning or missing 0. Anything unknown counts half, so a posting that says nothing neither helps nor hurts.
- **Best fit first** sorts by one integer key (unfiltered jobs 101–201, filtered 0–100, uncounted -1), so keyset pagination stays a single row comparison.

## Alternatives considered

- **Compute the score in the feed query.** Always fresh, but skill matching over every posting's text on every page load, and no way to sort by it with an index-friendly cursor.
- **Recount only the jobs that changed.** Cheaper, but a profile save changes every job's score, so the cheap path is the rare one. Counting is fast enough (about a thousand jobs in well under a second) to redo them all.
- **Hide jobs a rule set aside.** A cleaner feed, but a wrong rule (a city the list doesn't know) would hide a good job silently. The Location filter hides them on request.
- **Title matching by any order of words.** Catches "Software Engineer, Frontend" for Frontend Engineer, but also "Product Security Engineer" for Product Engineer. Words must stand together, or the qualifier must be a part of the title of its own.

## Consequences

- Easier: the feed filters and sorts by plain columns; the score is the same every time for the same job and profile.
- Easier: the AI verdict (M6) can be compared with the score job by job.
- Harder: changing the counting needs `MATCHER_VERSION` raised, or old rows stay as they were.
- Harder: the place list and the skill dictionary are hand-made; a city or a skill they miss makes a job `unclear` or lowers its score. The labelled set (M5) measures how often.

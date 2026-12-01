# 004. Himalayas instead of Remotive as the first aggregator

- Status: Accepted
- Date: 2026-11-27

## Context

M3 adds the first job aggregator, to catch companies I don't know yet. The plan named Remotive. Its free API turned out to return 17 jobs for the whole site, about 5 of them in software, and to ignore its category filter. It also asks for at most 4 requests a day.

## Decision

Himalayas, through its free search API (`himalayas.app/jobs/api/search`):

- About 117,000 remote jobs; search by keywords, country, seniority and employment type, 20 jobs a page.
- No key needed; personal tools are allowed by its terms.
- A source is a saved search. Its `boardId` is the search's query string in one spelling, so the same search added twice is a duplicate, as a board is.
- A search wider than 300 jobs fails its sync (not retried) instead of being read in part, since a job past the last page read would look gone and be closed. The web form shows the count before adding and offers Add only up to 300.
- Pages are read about a second apart; the API caches answers for an hour, so a sync is cheap for them.
- Each job is filed under its employer (`companyName` on the adapter's job), with the company made on first sight. The source belongs to a company named Himalayas.

Their terms, and how we keep them:

- Name Himalayas as the source with a link to the job: every Himalayas job links to its page there, labelled "On Himalayas".
- Apply through `applicationLink`: it is the job's `applyUrl`.
- Remove expired jobs: they are left out of the list, so the sync closes them.
- Don't pass the jobs to other job boards: the app shows them only to me.

## Alternatives considered

- **Remotive as planned.** Follows the plan, but about 5 relevant jobs a month and no working category filter.
- **Jobicy.** Filters by industry and region with cursor pages and needs a credit link; smaller than Himalayas.
- **Remote OK.** The latest 100 jobs only, no search.
- **Arbeitnow.** Mostly German on-site jobs; few remote ones.

## Consequences

- Easier: one form adds a focused feed (keywords, country, seniority), and the same check-and-add flow as boards handles it.
- Harder: an aggregator's job and the company's own posting of it are two cards until the dedup task (M3) joins them.
- Harder: the site's own pages sit behind a bot check, so only the API's link can be pasted, not a link copied from the browser.
- Harder: a Himalayas job's date is when it was last updated (their `pubDate`), the closest they give to a posting date: an edited job reads as posted again.
- Harder: the employer companies stay after their search is deleted. They show nowhere (facets count jobs), and the dedup task decides what a company row is for aggregator jobs.
- Revisit if Himalayas adds a required key or lowers its limits, or when the aggregator catalog (M3) adds a second one.

## Update, 1 December 2026: five more job sites

The radar now reads Remotive, Jobicy, Remote OK, Arbeitnow and We Work Remotely the same way: a source is a saved search, kept as the site's API link in one canonical spelling, each job names its employer, and a job's link is its page on the site, which every one of their terms asks for. No key anywhere; the radar reads once a day, within each one's limits.

What each feed really is, checked that day:

| Site | Feed | Search |
|---|---|---|
| Remotive | the few dozen newest jobs, a day late | its API ignores `search` and `category`, so they are our filter |
| Jobicy | the last 7 days, 100 a page with a cursor | `tag`, `geo`, `industry`, honoured |
| Remote OK | the newest jobs with one tag | `tag`, honoured, but posters add dozens of unrelated tags; the role rule sets those jobs aside |
| Arbeitnow | every job, newest first, 300 a page | none: our filter over the 5 newest pages (`q`, `location`, `remote`) |
| We Work Remotely | RSS per category | the category; keywords are our filter |

- Harder: Jobicy and Arbeitnow only hold recent jobs, so a job older than their window drops out and closes after three syncs, though the employer may still be hiring.
- Harder: where the filter is ours, a site changing its feed (more pages, other fields) changes what a search finds without an error. The live tests are the place to notice.
- A page link of one of these sites pasted into Add sources is answered "add it as a search", not put on the wishlist.

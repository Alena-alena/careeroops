# 010. Personio, Teamtailor and Workable through their public feeds

- Status: Accepted
- Date: 2026-11-30

## Context

The last open task of M3: adapters for job board systems common in Europe, once checked to list their jobs without a key. Companies hiring in Poland and the EU often use Personio, Teamtailor or Workable rather than Greenhouse, Lever or Ashby.

Checked on 2026-11-30 with plain requests, no key and no browser:

| System | Feed | Unknown company | Format |
|---|---|---|---|
| Personio | `https://{company}.jobs.personio.de/xml` (also `.com`) | 404 | XML, every position with its text |
| Teamtailor | `https://{company}.teamtailor.com/jobs.rss` | 404 | RSS, every published job with its text (HTML, escaped) |
| Workable | `https://apply.workable.com/api/v1/widget/accounts/{account}` (`?details=true` adds the text) | 404 | JSON, the feed its job widget uses |
| Recruitee | `https://{company}.recruitee.com/api/offers/` | 404 | JSON |
| SmartRecruiters | `https://api.smartrecruiters.com/v1/companies/{id}/postings` | empty list | JSON |

Teamtailor's JSON API needs a key; its RSS feed doesn't.

## Decision

Personio, Teamtailor and Workable get adapters now, as the task names them. They are three more `SourceAdapter` classes and three values of the `source_provider` enum (migration 0021). Nothing else changes: ingestion, the radar, cross-source dedup and the feed treat their jobs like any other company board.

- **XML** is parsed with `fast-xml-parser` (no dependencies, typed, widely used), through one helper, `getXml` in `http.ts`, which answers like `getJson`: a 404 is "no board", anything unusable is `BoardUnavailableError`.
- **A feed that declares a DOCTYPE or an ENTITY is refused before parsing.** No job feed needs one. A response that has one is an HTML page in place of the feed, or XML that defines entities, which a parser could be made to expand without limit.
- **Personio is read without `?language=en`.** With it, a position written only in German comes back with no text.
- **Board links:** `{company}.jobs.personio.de|com`, `{company}.teamtailor.com`, `apply.workable.com/{account}`. A company on its own domain through Teamtailor (`careers.example.com`) is found by its name, or by a link on its careers page to its `teamtailor.com` address.
- **Finding a board by name** now asks six systems per guess, sent at once: at most 18 requests for a name, up from 9.

Recruitee and SmartRecruiters also answer without a key. They are left for when a company on my list needs them; each one is a class and an enum value.

## Consequences

- Company names come from each system's own field: Teamtailor's channel title and Workable's account name. Personio has no such field, so the name comes from the career page's title ("Jobs bei ottonova Holding AG" → "ottonova"), then from the positions' legal entity, then from the board ID.
- Personio's own subdomain is a sandbox of test postings, not a real board. The live test reads a customer's board instead (`LIVE_API=1 … eu-ats.adapter.live`).
- Before production, apply migration 0021 (`pnpm db:migrate`): it only adds enum values.

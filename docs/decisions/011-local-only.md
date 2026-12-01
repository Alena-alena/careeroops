# 011. No hosted copy: the app runs locally, shown by a recorded demo

- Status: Accepted
- Date: 2026-12-01

## Context

M7 ends with "Deploy to Render or Fly.io (if we decide to)" and "Record a short demo". There is no login until stage 5, so a public copy would expose my profile, my CVs and the AI budget: it needs a password at least.

A deploy was built and checked locally on the branch `feat/deploy-render`: one image where the NestJS API also serves the built web app, an HTTP Basic password in front of everything but `/api/health` (with a same-origin check on changes, so another site can't use a remembered password), and a Render Blueprint. On Render it needs three always-on parts:

| Part | Why it can't be free | Cost (Render, Dec 2026) |
|---|---|---|
| API + web | the daily radar runs inside it; CVs need a disk, which free instances don't have | $7/month + disk |
| AI service | must be private, reachable only from the API; private services are paid | $7/month |
| Postgres | the free database is deleted after 30 days | $6/month |

A free variant exists (two free Render web services and a free Neon database), but free services sleep after 15 minutes: the first visit waits about a minute, the first AI call after a sleep can outlast its timeout, the 07:00 radar only catches up when someone opens the page, uploaded CVs vanish on every restart, and the AI service has to be public behind its token.

## Decision

No hosted copy for now. The project is shown the way recruiters look at it anyway: the repository with its README, one command that runs the whole app (`pnpm app:up` on any machine with Docker), and a 3–5 minute recorded walkthrough (`docs/demo.md`). Running costs stay at the OpenAI calls only, capped at `LLM_MONTHLY_BUDGET_USD`.

## Alternatives

- **Render, paid (~$20/month).** Always on, private AI service, a disk for CVs. Rejected on cost for a portfolio project with one user.
- **Render free + Neon free.** $0, but a one-minute cold start is the first thing a recruiter would see, and CV files don't survive a restart.
- **Fly.io.** No free allowance for new accounts.

## Consequences

- The deploy work stays on `feat/deploy-render`, unmerged. If a hosted copy is needed later (an interview that wants a live link, or stage 5 with real logins), it is the starting point: the password gate and its tests, the one-image Dockerfile and `render.yaml`.
- Anyone can still run it: clone, `cp .env.example .env`, `pnpm app:up`.

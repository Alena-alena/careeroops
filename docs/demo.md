# The demo: a 4-minute walkthrough and the story behind it

A script for the recorded walkthrough (decision 011) and the project story for interviews. Numbers in **bold** come from the AI quality page; refresh them before recording.

## Before recording

- `pnpm app:up` from a clean clone is the honest start, but record on the dev setup with real data: a profile built from the CV, a few hundred jobs, assessments.
- Rate 20–30 verdicts first (Agree / Disagree on assessed jobs), so the agreement number is real, not "not measured yet".
- Run Sync now a few minutes before, so the feed has "New in the last sync" jobs and no failed-run banner.
- Window about 1440×900, light theme, browser zoom 100%, notifications off. Record with QuickTime (File → New Screen Recording) or Loom; voice over in English, unhurried.

## Script (about 4 minutes)

| Time | Screen | Say |
|---|---|---|
| 0:00–0:25 | Feed, top | "I'm a senior frontend engineer moving into AI product work. Job sites rank by keywords, not by whether my experience fits. CareerOops checks the boards I chose every morning, reads each posting with a model, and tells me which jobs are worth my time." |
| 0:25–1:00 | Feed: Fit filter, a Ready card, a Not yet card | "Every job gets two independent signals. A fit score counted by code: skills, location, work format, pay. And an AI verdict, Ready, Stretch or Not yet, with a one-paragraph reason. Worth applying shows only Ready and Stretch." |
| 1:00–1:50 | A Stretch job page: How you fit, scroll to Matches | "The verdict has to be grounded. The model may only cite facts from my profile by id, and code rejects an answer that cites a fact that doesn't exist. Here each match points at the facts behind it, and the main gap is named." |
| 1:50–2:20 | Disagree: pick Ready, type a reason, save | "When I disagree, I say so. Those ratings are how I measure the AI, not my gut." |
| 2:20–2:55 | Profile: CV card, Read with AI, the suggestions with Accept / Edit / Reject | "The profile comes from my CV, but nothing enters it unreviewed. The AI suggests facts and skills; I accept, edit or reject each one, and a later CV never rewrites what I confirmed." |
| 2:55–3:35 | AI quality page | "This page is the AI's report card. It agrees with me **N%** of the time across **M** ratings, goal 75%. It reads postings correctly **89%** of the time on a hand-labelled test set, goal 85%. And a job costs about **$0.001** to read and assess, under a hard monthly budget checked before every call." |
| 3:35–4:00 | Sources, then back to Feed | "Sources are company boards on Greenhouse, Lever, Ashby and three EU systems, plus saved searches on an aggregator. NestJS owns the data and the rules, a small Python service only talks to the model, and the whole thing starts with one docker command." |

Cut anything that runs long; the grounding (1:00–1:50) and the report card (2:55–3:35) are the two parts to keep.

## The story for interviews

**One line.** A job radar that gives every posting a code score and a grounded AI verdict, measures how often the AI agrees with me, and caps what it spends.

**The hardest decision: where the model is allowed to decide.** The easy version lets the model read the posting and the CV and say "good fit". I split it. Code does everything that has a right answer: parsing boards, deduplicating jobs, the location and pay rules, the skill score. The model only does the judgement, and it must cite profile facts by id, which code checks; an answer citing a missing fact is rejected and logged. Why: a verdict I can't trace back to my own facts is useless for deciding where to apply, and a model that can invent experience is worse than none.

**How I know it works.** Two separate numbers, because they fail differently. Reading accuracy compares extracted fields with hand labels: does it read the posting right. Agreement compares verdicts with my own ratings: does it judge like me. Low agreement with high accuracy points at the assessment prompt, not the extraction. Below about 20 ratings the page says the agreement number isn't reliable yet instead of showing a precise-looking percentage. Prompt changes are compared on the same labelled set before switching.

**Cost.** Every call is logged with its tokens and price and checked against a monthly cap before it is made. New jobs are read and assessed only up to a limit per sync, and a re-assessment after a profile change is a button that shows its price first, because it costs money for every job at once. Result: about **$0.001** per job.

**What I'd change for 1000 users.** Logins and a user id on every table; ingestion shared by all users and assessments per user; a queue instead of a cron inside the API process; per-user budgets; a hosted copy (the password-gated deploy is ready on a branch, decision 011).

**What I'd do differently.** Label the evaluation set before writing the first prompt, not after; it would have caught the weak field (required skills) earlier.

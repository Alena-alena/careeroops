# 014. Every paid AI call is one I ask for

- Status: Accepted
- Date: 2026-12-02
- Changes: M6 and M7, which read and assessed new jobs after every sync

## Context

The radar used to read every new job that passed the rules with the model (M6), and then assess it (M7), in the background after each sync. Two things went wrong with this. The month's budget moved with every sync, not with what I did: on 1 Dec reading alone cost $1.21. And the job page showed the AI's work on jobs I would never open.

## Decision

- **Nothing paid runs on its own.** `EXTRACT_MAX_PER_RUN` and `ASSESS_MAX_PER_RUN` default to 0, so a sync and the startup read and assess nothing. They still work if set, for a deliberate catch-up.
- **A job is shown as the posting.** Its card has the code's fit score, location and skills, all free. The AI's summary and verdict appear only once I ask for them.
- **Each AI action is a button, priced first:** Assess fit, and Write a resume (on the job page), as before. A job the AI hasn't read is read in the same click. Its price is then estimated from the mean cost of past calls of both tasks, half again on top, since the AI service can't price a call on a posting it hasn't read.
- `POST /api/jobs/:id/read` stays for reading alone.

## Consequences

- The feed's "Worth applying" and the verdict filter show only jobs I assessed.
- Until a job is read, its location label comes from the location line alone, so it may read "unclear" where the model would have found the country in the text.
- A budget jump can only follow a click of mine, and the AI quality page lists each one.

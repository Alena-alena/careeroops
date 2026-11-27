# 006. The model matches a posting's skills to mine; the dictionary is for typing

- Status: Accepted
- Date: 2026-11-27

## Context

M4 stores my skills by a dictionary name (`src/profile/skills.ts`: about 110 tech skills with their aliases), so Postgres and PostgreSQL are one skill. M5 scores jobs without AI on purpose: it finds dictionary skills in a posting's text, and that score is the baseline the model is later measured against. The open question was what the AI assessment (M7) should match skills with.

Matching through the dictionary would make the AI assessment only as good as a hand-written list. The list knows tech only: for a marketer or a nurse it is nearly empty, and "PPC" in a posting would never meet "Google Ads" in the profile. A skill the dictionary misses would count as a gap even when I have it.

## Decision

In the AI assessment (M7, `assess-fit`) the model maps a posting's requirements onto my profile's skills, in the call it makes anyway:

- The prompt carries my skill names and levels. For each requirement, the model answers either one of those names (the skill it means, however the posting spells it) or "missing".
- Code checks the answer as it checks fact references (F12): a skill name that isn't in my profile is rejected like an unknown fact, never stored.
- Gaps and partial matches are counted in code from that mapping and my levels (learning = gap, some = partial).

The dictionary stays for two jobs, neither of which needs it complete:

- Typing: suggestions while adding a skill, and one entry for React and React.js, so the profile has no duplicates.
- The M5 baseline: the score without AI looks for dictionary skills in a posting, as planned. Its blind spots (other professions, synonyms it lacks) are what the model's score is compared against, not something to fix in the list.

## Alternatives considered

- **The dictionary for the AI assessment too.** Deterministic and free, but tied to the list's coverage, which is tech only and hand-made. It stays as the baseline (M5) instead.
- **A full taxonomy (ESCO, about 13,000 skills in every field).** Covers other professions, but means importing and maintaining a large dataset for a single user today. Worth it when the app has several users (decision to be made then).
- **Embeddings to find the nearest dictionary skill.** Catches synonyms the list lacks, but adds a model, a vector store and a threshold to tune, for what the assessment call can already do.

## Consequences

- Easier: works for any profession with no list to keep up; a synonym the dictionary lacks still matches.
- Easier: no extra AI call or cost; the mapping is part of the assessment.
- Harder: the mapping is a model's judgement, so it can differ between runs. Each assessment saves it, and the eval set (M5) gets cases for synonyms and near misses (PPC vs Google Ads, Kubernetes vs Docker).
- Harder: the score without AI (M5) still sees only dictionary skills, so for skills outside the list it is weaker than the AI's. That gap is part of what the comparison shows.

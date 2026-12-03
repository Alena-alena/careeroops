# 012. Tailored resumes: built only from my facts, versioned per job, printed to PDF

- Status: Accepted
- Date: 2026-12-01

## Context

S2 starts with a resume tailored to each job I apply to; the cover letter comes later. The profile already holds what a resume needs: facts (roles, projects, achievements, education, certifications, languages) with stable ids, skills with levels, and the job as the model read it (its must-haves and nice-to-haves). The assessment (M7) showed the pattern that works: the model may cite facts only by id, and code rejects an answer that cites a fact that doesn't exist.

A resume raises the stakes. An assessment is read by me; a resume is read by a recruiter, and an invented number or employer in it is a lie told in my name.

## Decision

- **Only my facts.** The model receives the job's reading, my facts with their ids, my skills and target roles, and returns a resume in a fixed shape (`apps/api/src/resume/resume-content.ts`): a headline, a summary, one experience section per `role` fact with bullets chosen and reworded for the job, skills ordered by what the job asks first, and education, certifications and languages as their facts state them. Every bullet cites at least one fact id; the summary cites the facts it draws on.
- **Code checks it, not only the prompt.** Every cited id must exist in the profile, and every number and date in a bullet must appear in the facts it cites, so "cut load time by 40%" can't appear unless a fact says 40%. An answer that fails is sent back once with the reason, then refused, as with the assessment.
- **Contact details never reach the model.** Name, email, phone, location and links live in their own table, `resume_contact`, edited on the Profile page and inserted by code when a resume is shown or printed. Apart from `profile` on purpose: a new phone number is not a new profile version, so it doesn't mark every assessment outdated.
- **Every version is kept.** `resumes` holds one row per version per job: each tailoring by the model (`source = ai`, with its model, prompt version and call) and each save of my edits (`source = edit`, `based_on_id` the version it started from). Marking a job Applied will record which version went with it, as it records the CV.
- **PDF through the browser's print.** A print stylesheet lays the resume out on A4; "Download PDF" opens the print dialog. No PDF library on the server and nothing new to install. DOCX can come later if a recruiter asks for it.
- **Cost first, as everywhere.** Tailoring is a button that shows the price of one call before it runs, within the monthly budget. Nothing is tailored automatically.

## Update, 2 Dec 2026: my CV's layout, written for an ATS

The first resumes used the app's own layout. They now follow my own CV, and are written to pass an applicant tracking system:

- **Layout as my CV.** Name, headline, location, email and links (no phone); the summary; TECHNICAL SKILLS in groups ("Frontend: …"); EXPERIENCE by company, each with its project description and its roles ("Title • dates", bullets); EDUCATION last (the university, then "years degree", newest first). Languages only when the job asks for one other than English (Polish, German…): then my language facts follow Education, added by code. One column of plain text under standard headings, in Arial, as my CV is; the same layout on screen and in the PDF (`resume-sheet.tsx`).
- **What changes with the job, and what doesn't.** The model writes only the headline, the summary, the skill groups and each role's bullets (`tailor_resume/v2`). A role's project description is a new field on the role fact (`profile_facts.about`), edited on the Profile page and copied into the resume by code as written; education is copied from its facts the same way.
- **Years of experience.** The AI service counts them from the role dates and tells the model: "10 with every role; 8 without the oldest role". The summary may state that number or fewer, never more than the roles shown add up to, and only the oldest role may be left out.
- **Bold.** The model marks the job's key words in `**double asterisks**`, as my CV bolds them; the page prints them bold. An ATS reads bold text like any other.
- Older resumes keep their stored shape (a flat skills list, education and languages together) and show in the new layout.

## Update, 2 Dec 2026: prompt v3, written for the recruiter and the ATS

`tailor_resume/v3` writes for two readers, in this order:

- **The ATS.** Every must-have the person has goes in Skills, and into a bullet where a fact supports it. The job's spelling is kept only when it is the same skill ("React.js" for React). A broader category the job names is never added. The job's title opens the headline when the profile supports it.
- **The recruiter's first scan.**
  - The summary is built on the current role: years, the team and product now, the strongest result with numbers, then the current stack.
  - Dated technology (AngularJS, jQuery, Gulp…) never goes in the summary, only in the bullet of the role that used it.
  - Bullets per role follow recency: 5–7 for the current role, down to 2–3 for the oldest. Each bullet is action + what + how + the result with its number.
  - The current role is in the present tense.
  - Bold marks numbers and the job's must-haves, by the same rule in every role.

Code accepts as a skill what the Skills line holds, what a fact names ("AngularJS"), and the job's spelling of either. A part of a combined skill ("CSS" next to "HTML/CSS") is dropped.

Eval on three jobs against v2: no refusals, no weak lines, facts used 77–86% (v2: 73%).

## Cover letter and experience summary (2 Dec 2026)

Many application forms also ask for a cover letter and for a few sentences that "summarise your experience". Both should point at what the job asks for, so they are written per job, like a resume:

- **One call writes both.** `/v1/write-letter` (`write_letter/v1`) gets the same input as `/v1/tailor-resume`: the job as read, the facts with their ids, the skills, the target roles and the years of experience. It returns:
  - a cover letter: two short paragraphs, 120–180 words, with no greeting or sign-off;
  - an experience summary: 3–4 sentences, 60–90 words.
- **They are checked like a resume.** Each text cites the facts it uses, at least one, and the ids are checked on both sides. Code also refuses:
  - a number its facts or the role dates don't state, and more years of experience than the roles add up to;
  - a greeting, a sign-off, or markdown. The text is plain because it is pasted into a form.
- **They are stored and edited like a resume.** Rows go in `letters`, versioned per job like `resumes`; each edit is a new version, marked outdated when the profile changes. Each text has a Copy button.
- **They cost money only on a click** (decision 014). The price is shown first, and a job not yet read is read in the same click.

**Update, `write_letter/v2`.** The v1 letter retold the resume in prose: the model saw only the posting's one-line gist. Now:

- **The texts are picked by checkbox.** Either text or both is written, and each keeps its own versions.
- **The posting is sent too.** Its first 8,000 characters go to the model, escaped as data.
- **The letter is built the way hiring managers read one.** It has three short paragraphs, 170–250 words:
  1. why this role at this company: concrete things from the posting, each tied to the person's real work, with no stated feelings;
  2. how they'd be useful: the job's top needs, each with one result from the facts;
  3. who they are and how they work, ending on what they'd do in the role.
- **The summary stays about the person.**

**Update, `write_letter/v3`.** The v2 summary was thin. It was 4 sentences, picked a routine feature as its achievement, and once wrote "some experience with React…", which leaks a skill level. It now has two paragraphs, 130–190 words:

- the career arc, with employers by name and how the work grew;
- three signature results, chosen for scale, ownership or impact on a team, and for this job;
- how the person works, then the stack.

Code refuses hedged skills ("some experience with", "familiar with", "(some)") in either text.

## Alternatives

- **Let the model write freely and review it by hand.** Faster to build; but I would have to check every line of every resume against my memory, which is the work this is meant to save, and the eval could not measure grounding.
- **Contact details in `profile`.** One table fewer, but every edit would bump the profile version and make every fit assessment outdated.
- **A server-side PDF renderer (Puppeteer, a PDF library).** Pixel-exact output, but a headless browser or a new dependency in the API image for something the user's browser already does well.

## Consequences

- A resume can only be as good as the facts behind it: a missing achievement can't appear. The Profile's completeness card already points at what's missing.
- The number-and-date check needs care with formats ("2025" vs "’25", "40 %" vs "40%"); it normalises digits and is unit-tested on such cases.
- Steps: the contact details and these tables (this record); then `/v1/tailor-resume` with its checks; the API with cost and versions; the page with sources on hover, editing and print; which version went with an application; an eval of grounding.

## Resume prompt v4 (3 Dec 2026)

A Frontend Engineer posting on Dover asked for "security best practices" and code reviews. The v3 resume met neither, though the profile had the facts: the model saw only the job as read (its skills and a two-sentence summary), never the responsibilities. It also listed REST next to REST APIs and OAuth next to OAuth 2.0, wrote HTML where the job said HTML5, and padded a frontend resume with database tools.

v4:
- **The posting as published reaches the model**, as it already did for the cover letter: the first 8,000 characters, escaped.
- **It lists what the job asks first** (`coverage`, the schema's first field): each requirement with the facts that show it, or none. Code refuses a requirement whose facts no line cites. The resume card says "Shows N of M things this job asks for" and names the rest: add a fact for them if it is true, or answer them in the cover letter.
- **The job's spelling is used** whenever it is the same skill ("HTML5", "CSS3", "RESTful APIs"), and code accepts those spellings as mine.
- **One spelling per skill.** Code folds REST / REST APIs, OAuth / OAuth 2.0, HTML / HTML5 and Accessibility / Web accessibility into one entry. The job's spelling wins, otherwise the longer one; React and React Native stay apart.
- **15 to 25 skills**, only ones the job names or a bullet shows, and at most 3 backend skills for a frontend job.
- **The bullets that prove must-haves and named responsibilities come first**, and a duty ("Developed and maintained…") gives way to a concrete outcome.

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

## Alternatives

- **Let the model write freely and review it by hand.** Faster to build; but I would have to check every line of every resume against my memory, which is the work this is meant to save, and the eval could not measure grounding.
- **Contact details in `profile`.** One table fewer, but every edit would bump the profile version and make every fit assessment outdated.
- **A server-side PDF renderer (Puppeteer, a PDF library).** Pixel-exact output, but a headless browser or a new dependency in the API image for something the user's browser already does well.

## Consequences

- A resume can only be as good as the facts behind it: a missing achievement can't appear. The Profile's completeness card already points at what's missing.
- The number-and-date check needs care with formats ("2025" vs "’25", "40 %" vs "40%"); it normalises digits and is unit-tested on such cases.
- Steps: the contact details and these tables (this record); then `/v1/tailor-resume` with its checks; the API with cost and versions; the page with sources on hover, editing and print; which version went with an application; an eval of grounding.

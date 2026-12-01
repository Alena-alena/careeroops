import { Fragment } from 'react'
import type { Contact } from '@/lib/contact'
import type { GroundedLine, ResumeContent, ResumeRole } from '@/lib/resumes'

// A tailored resume laid out as my own CV (the first one I uploaded): name,
// headline, location, email and links; the summary; TECHNICAL SKILLS in
// groups; EXPERIENCE by company, each with its project and its roles; and
// EDUCATION, and LANGUAGES only when the job asks for one. One column of plain text with standard headings, so an ATS
// reads every part. The screen and the PDF share it: on screen each line
// that says something about me shows its facts on hover (`line`).

type Line = (line: GroundedLine, text: React.ReactNode) => React.ReactNode

export function ResumeLayout({
  content,
  contact,
  line = (_, text) => text,
  role = (_, header) => header,
}: {
  content: ResumeContent
  contact?: Contact
  line?: Line
  // A role's title and dates, wrapped (on screen: the role fact on hover)
  role?: (role: ResumeRole, header: React.ReactNode) => React.ReactNode
}) {
  const groups = content.skillGroups?.length ? content.skillGroups : null
  const education = content.other.filter((o) => o.kind === 'education')
  return (
    <div className="resume flex flex-col gap-3.5 text-[14px] leading-normal">
      <Head content={content} contact={contact} />
      <p>{line(content.summary, rich(content.summary.text))}</p>

      {(groups || content.skills.length > 0) && (
        <Section title="Technical Skills">
          {groups ? (
            <div className="flex flex-col gap-1">
              {groups.map((g) => (
                <p key={g.name}>
                  <b>{g.name}:</b> {g.skills.join(', ')}
                </p>
              ))}
            </div>
          ) : (
            <p>{content.skills.join(', ')}</p>
          )}
        </Section>
      )}

      {content.experience.length > 0 && (
        <Section title="Experience">
          {byCompany(content.experience).map((company, c) => {
            // One role: its title comes before the project, as in my CV;
            // several: the project heads them all
            const one = company.roles.length === 1
            const about = company.about && <p>{company.about}</p>
            return (
              <div key={c} className="resume-company flex flex-col gap-1">
                {company.name && <h5 className="text-[15.5px] font-bold">{company.name}</h5>}
                {!one && about}
                {company.roles.map((r) => (
                    <div key={r.roleFactId} className="resume-role flex flex-col gap-1">
                      {role(
                        r,
                        <p>
                          <b>{r.title}</b>
                          {r.title && r.dates && ' • '}
                          {r.dates}
                        </p>,
                      )}
                      {one && about}
                      {r.bullets.length > 0 && (
                        <ul className="flex list-disc flex-col gap-0.5 pl-5">
                          {r.bullets.map((b, i) => (
                            <li key={i}>{line(b, rich(b.text))}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                ))}
              </div>
            )
          })}
        </Section>
      )}

      {education.length > 0 && (
        <Section title="Education">
          {education.map((o) => {
            const e = degree(o.text)
            return (
              <div key={o.factId} className="flex flex-col">
                {e ? (
                  <>
                    <b>{e.institution}</b>
                    <span>
                      {e.years} {e.degree}
                    </span>
                  </>
                ) : (
                  <span>{o.text}</span>
                )}
              </div>
            )
          })}
        </Section>
      )}

      {/* Only when the job asks for a language other than English */}
      {(content.languages?.length ?? 0) > 0 && (
        <Section title="Languages">
          {content.languages!.map((l) => (
            <p key={l.factId}>{line({ text: l.text, factIds: [l.factId] }, l.text)}</p>
          ))}
        </Section>
      )}
    </div>
  )
}

// Name, headline, then location, email and links on their own lines, the
// links as full addresses: a printed "LinkedIn" leads nowhere. No phone, as
// in my CV
function Head({ content, contact }: { content: ResumeContent; contact?: Contact }) {
  return (
    <header className="flex flex-col">
      {contact?.fullName && <h3 className="text-[26px] leading-tight font-bold">{contact.fullName}</h3>}
      {content.headline && <p className="mt-1 mb-1.5 font-bold">{content.headline}</p>}
      <div className="flex flex-col italic">
        {contact?.location && <b>{contact.location}</b>}
        {contact?.email && (
          <span>
            <b>Email:</b>{' '}
            <a href={`mailto:${contact.email}`} className="underline">
              {contact.email}
            </a>
          </span>
        )}
        {contact?.links.map((l) => (
          <span key={l.url}>
            <b>{l.label}:</b>{' '}
            <a href={l.url} target="_blank" rel="noreferrer" className="underline">
              {l.url}
            </a>
          </span>
        ))}
      </div>
    </header>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="resume-heading border-b-2 pb-0.5 text-[16px] font-bold uppercase">{title}</h4>
      {children}
    </section>
  )
}

// **word** in a line prints in bold: the model marks the job's key words
// that way, and so can I when editing
function rich(text: string): React.ReactNode {
  const parts = text.split('**')
  // An unclosed ** shows as written rather than bolding the rest
  if (parts.length % 2 === 0) return text
  return parts.map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <Fragment key={i}>{p}</Fragment>))
}

type Company = { name: string; about: string; roles: ResumeRole[] }

// Roles next to each other at one company are one block under its name,
// with the newest role's project ("Revuze Project via AllstarsIT": Team Lead,
// then Senior Developer)
function byCompany(roles: ResumeRole[]): Company[] {
  const out: Company[] = []
  for (const role of roles) {
    const last = out.at(-1)
    const name = role.company.trim()
    if (last && name && last.name.toLowerCase() === name.toLowerCase()) {
      last.roles.push(role)
      last.about ||= role.about?.trim() ?? ''
    } else {
      out.push({ name, about: role.about?.trim() ?? '', roles: [role] })
    }
  }
  return out
}

// "Master’s Degree in Project Management, Taras Shevchenko National
// University of Kyiv, 2016–2018" as my CV prints it: the university, then
// "2016 – 2018 Master’s Degree…". Null when the fact isn't written that way
function degree(text: string): { degree: string; institution: string; years: string } | null {
  const parts = text.split(',').map((p) => p.trim())
  const years = parts.at(-1) ?? ''
  if (parts.length < 3 || !/^(19|20)\d{2}(\s*[–-]\s*((19|20)\d{2}|present))?$/i.test(years)) return null
  return {
    degree: parts[0],
    institution: parts.slice(1, -1).join(', '),
    years: years.replace(/\s*[–-]\s*/, ' – '),
  }
}

import { api } from '@/lib/api'

// Same shape as the API: Contact in apps/api/src/resume/contact.repository.ts.
// The head of every resume; never sent to the model
export type ContactLink = { label: string; url: string }
export type Contact = {
  // The one resumes show by default: one of fullNames
  fullName: string
  // Every name I may put on a resume
  fullNames: string[]
  // The one resumes show by default: one of emails
  email: string
  // Every email I may put on a resume, in my order
  emails: string[]
  phone: string
  location: string
  links: ContactLink[]
  updatedAt: string | null
}

export const contactKey = ['contact'] as const

export const fetchContact = () => api<Contact>('/profile/contact')
export const saveContact = ({ updatedAt: _updatedAt, ...c }: Contact) =>
  api<Contact>('/profile/contact', { method: 'PUT', body: c })

// What the API refuses, checked before sending so a half-typed field waits
// instead of failing: an email with an @ and a dot after it, https links
export const contactProblem = (c: Contact): string | null => {
  if (c.emails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) return 'An email looks incomplete'
  if (new Set(c.emails).size !== c.emails.length) return 'An email is listed twice'
  const names = c.fullNames.map((n) => n.trim())
  if (names.some((n) => !n)) return 'A name is empty'
  if (new Set(names).size !== names.length) return 'A name is listed twice'
  const bad = c.links.find((l) => !l.label.trim() || !/^https:\/\/\S+\.\S+/.test(l.url))
  if (bad) return 'Each link needs a name and a full https:// address'
  return null
}

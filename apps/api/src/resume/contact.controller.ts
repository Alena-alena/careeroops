import { Body, Controller, Get, Put } from '@nestjs/common';
import { z } from 'zod';
import { ContactRepository } from './contact.repository.js';

// A link on the resume: https only, since it is printed and clicked
const link = z.object({
  label: z.string().trim().min(1).max(40),
  url: z
    .url({ protocol: /^https$/, error: 'must be a full https:// link' })
    .max(300),
});

// Every field may stay empty: the resume leaves out what is not set.
// emails / fullNames: every email and name I may put on a resume; email /
// fullName: the ones resumes show by default, one of each list. A client
// that sends only the one has a list of it
export const contactBody = z
  .object({
    fullName: z.string().trim().max(120),
    fullNames: z.array(z.string().trim().min(1).max(120)).max(5).optional(),
    email: z.union([z.literal(''), z.email().max(200)]),
    emails: z.array(z.email().max(200)).max(5).optional(),
    phone: z.string().trim().max(40),
    location: z.string().trim().max(120),
    links: z.array(link).max(6),
  })
  .transform(({ emails, fullNames, ...c }) => ({
    ...c,
    emails: [...new Set(emails ?? (c.email ? [c.email] : []))],
    fullNames: [...new Set(fullNames ?? (c.fullName ? [c.fullName] : []))],
  }))
  .refine((c) => (c.emails.length ? c.emails.includes(c.email) : !c.email), {
    message: 'The email for resumes must be one of your emails',
    path: ['email'],
  })
  .refine(
    (c) =>
      c.fullNames.length ? c.fullNames.includes(c.fullName) : !c.fullName,
    {
      message: 'The name for resumes must be one of your names',
      path: ['fullName'],
    },
  );

@Controller('profile/contact')
export class ContactController {
  constructor(private readonly contact: ContactRepository) {}

  // Empty fields before the first save
  @Get()
  get() {
    return this.contact.get();
  }

  // Saved whole; not a new profile version, and never sent to the model
  @Put()
  save(@Body({ schema: contactBody }) body: z.infer<typeof contactBody>) {
    return this.contact.save(body);
  }
}

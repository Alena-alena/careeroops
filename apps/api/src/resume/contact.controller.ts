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

// Every field may stay empty: the resume leaves out what is not set
export const contactBody = z.object({
  fullName: z.string().trim().max(120),
  email: z.union([z.literal(''), z.email().max(200)]),
  phone: z.string().trim().max(40),
  location: z.string().trim().max(120),
  links: z.array(link).max(6),
});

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

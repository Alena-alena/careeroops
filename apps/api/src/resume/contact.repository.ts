import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DRIZZLE, type Db } from '../db/db.module.js';
import { resumeContact } from '../db/schema.js';

export type ContactLink = { label: string; url: string };

export type Contact = {
  // The one resumes show by default: one of fullNames, or '' with none
  fullName: string;
  fullNames: string[];
  // The one resumes show by default: one of emails, or '' with none
  email: string;
  emails: string[];
  phone: string;
  location: string;
  links: ContactLink[];
  // Null before the first save
  updatedAt: Date | null;
};

const EMPTY: Contact = {
  fullName: '',
  fullNames: [],
  email: '',
  emails: [],
  phone: '',
  location: '',
  links: [],
  updatedAt: null,
};

// My contact details for the head of a resume: one row, written whole
@Injectable()
export class ContactRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Db) {}

  async get(): Promise<Contact> {
    const [row] = await this.db
      .select()
      .from(resumeContact)
      .where(eq(resumeContact.id, 1));
    if (!row) return EMPTY;
    const { id: _id, ...contact } = row;
    return contact;
  }

  async save(input: Omit<Contact, 'updatedAt'>): Promise<Contact> {
    const [row] = await this.db
      .insert(resumeContact)
      .values({ id: 1, ...input })
      .onConflictDoUpdate({
        target: resumeContact.id,
        set: { ...input, updatedAt: sql`now()` },
      })
      .returning();
    const { id: _id, ...contact } = row;
    return contact;
  }
}

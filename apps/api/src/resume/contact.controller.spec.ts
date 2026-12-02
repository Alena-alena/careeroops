import { contactBody } from './contact.controller.js';

const valid = {
  fullName: 'Olena P.',
  email: 'olena@example.com',
  phone: '+48 600 000 000',
  location: 'Kraków',
  links: [{ label: 'LinkedIn', url: 'https://www.linkedin.com/in/example' }],
};

describe('contactBody', () => {
  it('takes a full contact, and an empty one', () => {
    expect(contactBody.safeParse(valid).success).toBe(true);
    expect(
      contactBody.safeParse({
        fullName: '',
        email: '',
        phone: '',
        location: '',
        links: [],
      }).success,
    ).toBe(true);
  });

  it('keeps several emails, the one for resumes among them', () => {
    const two = ['olena@example.com', 'olena.work@example.com'];
    expect(
      contactBody.parse({ ...valid, email: two[1], emails: two }),
    ).toMatchObject({ email: two[1], emails: two });
    // Sent without the list (an older page): the one email is the list
    expect(contactBody.parse(valid).emails).toEqual(['olena@example.com']);
    expect(
      contactBody.safeParse({
        ...valid,
        email: 'other@example.com',
        emails: two,
      }).success,
    ).toBe(false);
    expect(
      contactBody.safeParse({ ...valid, email: '', emails: two }).success,
    ).toBe(false);
    expect(
      contactBody.safeParse({
        ...valid,
        emails: [...two, 'a@b.co', 'c@d.co', 'e@f.co', 'g@h.co'],
      }).success,
    ).toBe(false);
  });

  it('keeps several names, the one for resumes among them', () => {
    const two = ['Olena P.', 'Alena P.'];
    expect(
      contactBody.parse({ ...valid, fullName: two[1], fullNames: two }),
    ).toMatchObject({ fullName: two[1], fullNames: two });
    expect(contactBody.parse(valid).fullNames).toEqual(['Olena P.']);
    expect(
      contactBody.safeParse({ ...valid, fullName: 'Someone', fullNames: two })
        .success,
    ).toBe(false);
  });

  it('refuses a broken email', () => {
    expect(contactBody.safeParse({ ...valid, email: 'olena@' }).success).toBe(
      false,
    );
  });

  it('takes https links only: they are printed and clicked', () => {
    for (const url of [
      'http://example.com',
      'javascript:alert(1)',
      'example.com',
    ]) {
      expect(
        contactBody.safeParse({ ...valid, links: [{ label: 'Site', url }] })
          .success,
      ).toBe(false);
    }
  });

  it('keeps the head short: at most six links', () => {
    const links = Array.from({ length: 7 }, (_, i) => ({
      label: `L${i}`,
      url: `https://example.com/${i}`,
    }));
    expect(contactBody.safeParse({ ...valid, links }).success).toBe(false);
  });
});

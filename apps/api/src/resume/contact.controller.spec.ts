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

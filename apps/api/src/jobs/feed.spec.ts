import { BadRequestException } from '@nestjs/common';
import { decodeCursor, encodeCursor, feedQuery, likePattern } from './feed.js';

describe('feed cursor', () => {
  it('round-trips the time and id', () => {
    const cursor = { at: '2026-11-27T10:00:00.123456Z', id: 42 };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('round-trips the fit key when sorted by fit', () => {
    const cursor = { at: '2026-11-27T10:00:00.123456Z', id: 42, fit: 187 };
    expect(decodeCursor(encodeCursor(cursor), 'fit')).toEqual(cursor);
  });

  it('refuses a newest-first cursor in the fit order', () => {
    const cursor = encodeCursor({ at: '2026-11-27T10:00:00Z', id: 1 });
    expect(() => decodeCursor(cursor, 'fit')).toThrow(BadRequestException);
  });

  it.each([
    ['not base64 JSON', 'nope'],
    ['a wrong shape', Buffer.from('{"id":1}').toString('base64url')],
    ['a bad date', Buffer.from('["yesterday",1]').toString('base64url')],
    [
      'a negative id',
      Buffer.from('["2026-11-27T10:00:00Z",-1]').toString('base64url'),
    ],
  ])('rejects %s with a 400', (_, cursor) => {
    expect(() => decodeCursor(cursor)).toThrow(BadRequestException);
  });
});

describe('likePattern', () => {
  it('escapes the ILIKE wildcards so they match themselves', () => {
    expect(likePattern('100%_\\')).toBe('%100\\%\\_\\\\%');
  });
});

describe('feedQuery', () => {
  it('fills the defaults and turns strings into values', () => {
    expect(
      feedQuery.parse({ companyId: '3', new: 'true', limit: '10', q: '  ' }),
    ).toEqual({
      // One value still becomes a list
      companyId: [3],
      new: true,
      closed: 'hide',
      notInterested: 'show',
      setAside: 'show',
      sort: 'new',
      limit: 10,
      q: undefined,
    });
  });

  it('reads several companies', () => {
    expect(feedQuery.parse({ companyId: ['3', '4'] }).companyId).toEqual([
      3, 4,
    ]);
  });

  it.each([
    ['an unknown status', { status: 'hired' }],
    ['a company id that is not a number', { companyId: ['3', 'x'] }],
    ['a limit over 50', { limit: '51' }],
    ['a posted window that does not exist', { posted: '2d' }],
    ['an unknown location label', { location: 'maybe' }],
    ['an unknown sort', { sort: 'salary' }],
  ])('rejects %s', (_, query) => {
    expect(feedQuery.safeParse(query).success).toBe(false);
  });
});

import { BadRequestException } from '@nestjs/common';
import { decodeCursor, encodeCursor, feedQuery, likePattern } from './feed.js';

describe('feed cursor', () => {
  it('round-trips the time and id', () => {
    const cursor = { at: '2026-11-27T10:00:00.123456Z', id: 42 };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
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
      companyId: 3,
      new: true,
      closed: 'hide',
      limit: 10,
      q: undefined,
    });
  });

  it.each([
    ['an unknown status', { status: 'hired' }],
    ['a limit over 50', { limit: '51' }],
    ['a posted window that does not exist', { posted: '2d' }],
  ])('rejects %s', (_, query) => {
    expect(feedQuery.safeParse(query).success).toBe(false);
  });
});

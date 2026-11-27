import { lastScheduledAt } from './schedule.js';

describe('lastScheduledAt', () => {
  const daily = '0 7 * * *';
  const tz = 'Europe/Warsaw';

  it('is today 07:00 Warsaw time once that has passed', () => {
    // 09:30 in Warsaw (UTC+1 in November)
    const now = new Date('2026-11-27T08:30:00Z');
    expect(lastScheduledAt(daily, tz, now)).toEqual(
      new Date('2026-11-27T06:00:00Z'),
    );
  });

  it('is yesterday 07:00 before today 07:00', () => {
    const now = new Date('2026-11-27T05:00:00Z');
    expect(lastScheduledAt(daily, tz, now)).toEqual(
      new Date('2026-11-26T06:00:00Z'),
    );
  });

  it('follows summer time: 07:00 Warsaw is 05:00 UTC in July', () => {
    const now = new Date('2026-07-10T12:00:00Z');
    expect(lastScheduledAt(daily, tz, now)).toEqual(
      new Date('2026-07-10T05:00:00Z'),
    );
  });

  it('counts the very minute it fires as passed', () => {
    const at = new Date('2026-11-27T06:00:00Z');
    expect(lastScheduledAt(daily, tz, at)).toEqual(at);
  });

  it('is null for a cron that has not fired in the last 8 days', () => {
    // 1 January only
    expect(
      lastScheduledAt('0 7 1 1 *', tz, new Date('2026-11-27T08:00:00Z')),
    ).toBeNull();
  });
});

import { CronTime } from 'cron';

// The last time `cron` fired in `timeZone`, at or before `now`; null if it
// didn't fire in the last 8 days. The catch-up compares it with the last
// radar run that finished: a time after it is a run the API missed.
export function lastScheduledAt(
  cron: string,
  timeZone: string,
  now: Date,
): Date | null {
  const time = new CronTime(cron, timeZone);
  // getNextDateFrom ignores the zone given to CronTime unless it is passed
  // here too: without it the machine's zone is used
  let next = time.getNextDateFrom(
    new Date(now.getTime() - 8 * 86_400_000),
    timeZone,
  );
  let last: Date | null = null;
  // Walk the occurrences forward; a cron firing every minute stops at the cap
  for (let i = 0; i < 20_000 && next.toMillis() <= now.getTime(); i++) {
    last = next.toJSDate();
    next = time.getNextDateFrom(next, timeZone);
  }
  return last;
}

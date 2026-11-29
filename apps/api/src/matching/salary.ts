// A posting's pay, as the model read it (M6). Stored as written, in the
// posting's own currency, plus the same range per year: a period change
// is arithmetic and never goes stale. The conversion to my currency
// depends on the day's exchange rate, so it is never stored: the feed
// converts at read time with the latest rates (src/rates/).

// Periods to a year of full-time work: 220 working days of 8 hours
const PER_YEAR = { year: 1, month: 12, day: 220, hour: 220 * 8 } as const;

export type Period = keyof typeof PER_YEAR;

export type PostingSalary = {
  min: number | null;
  max: number | null;
  currency: string;
  period: Period;
};

// As written, and per year in the same currency
export type StoredSalary = PostingSalary & {
  yearlyMin: number | null;
  yearlyMax: number | null;
};

export function perYear(salary: PostingSalary): StoredSalary {
  const year = (n: number | null) =>
    n === null ? null : Math.round(n * PER_YEAR[salary.period]);
  return {
    ...salary,
    yearlyMin: year(salary.min),
    yearlyMax: year(salary.max),
  };
}

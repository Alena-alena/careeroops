// A posting's pay, as the model read it, in my currency and per year: what
// the "below my minimum" rule and the salary filter compare (M6). Code
// only, no AI: the model reads the numbers, this converts them.

// Euros per unit of each currency: fixed, rounded, updated by hand. A
// salary filter needs "about this much", not today's rate, and fixed rates
// keep every recount the same. A currency missing here isn't converted.
// job_matches stores the converted pay: raise MATCHER_VERSION (score.ts)
// with any change here, or old rows keep the old rates.
export const RATES_AS_OF = '2026-11';
export const EUR_PER: Record<string, number> = {
  EUR: 1,
  USD: 0.92,
  GBP: 1.17,
  CHF: 1.05,
  PLN: 0.23,
  CZK: 0.04,
  HUF: 0.0025,
  RON: 0.2,
  BGN: 0.51,
  SEK: 0.087,
  NOK: 0.086,
  DKK: 0.134,
  UAH: 0.022,
  CAD: 0.67,
  AUD: 0.6,
  NZD: 0.55,
  INR: 0.011,
  BRL: 0.17,
  MXN: 0.05,
  ILS: 0.25,
  AED: 0.25,
  SGD: 0.69,
  JPY: 0.0061,
};

// Periods to a year of full-time work: 220 working days of 8 hours
const PER_YEAR = { year: 1, month: 12, day: 220, hour: 220 * 8 } as const;

export type Period = keyof typeof PER_YEAR;

export type PostingSalary = {
  min: number | null;
  max: number | null;
  currency: string;
  period: Period;
};

// The posting's numbers as written, and per year in my currency (null when
// its currency isn't in EUR_PER)
export type SalaryView = PostingSalary & {
  yearly: { min: number | null; max: number | null; currency: string } | null;
};

export function inMyCurrency(
  salary: PostingSalary,
  myCurrency: string,
): SalaryView {
  const from = EUR_PER[salary.currency];
  const to = EUR_PER[myCurrency];
  if (from === undefined || to === undefined)
    return { ...salary, yearly: null };
  const convert = (n: number | null) =>
    n === null ? null : Math.round((n * PER_YEAR[salary.period] * from) / to);
  return {
    ...salary,
    yearly: {
      min: convert(salary.min),
      max: convert(salary.max),
      currency: myCurrency,
    },
  };
}

// Below my minimum when even the top of the range is: a posting that may
// pay enough isn't set apart. Null when either side is unknown.
export function belowMinimum(
  salary: SalaryView | null,
  myMinimum: number | null,
): boolean | null {
  const top = salary?.yearly ? (salary.yearly.max ?? salary.yearly.min) : null;
  if (top === null || myMinimum === null) return null;
  return top < myMinimum;
}

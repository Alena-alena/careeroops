import { belowMinimum, EUR_PER, inMyCurrency } from './salary.js';

describe('inMyCurrency', () => {
  it('turns a range into a year of my currency', () => {
    expect(
      inMyCurrency({ min: 35, max: 45, currency: 'EUR', period: 'hour' }, 'EUR')
        .yearly,
    ).toEqual({ min: 35 * 1760, max: 45 * 1760, currency: 'EUR' });

    expect(
      inMyCurrency(
        { min: 20_000, max: null, currency: 'PLN', period: 'month' },
        'EUR',
      ).yearly,
    ).toEqual({
      min: Math.round(20_000 * 12 * EUR_PER.PLN),
      max: null,
      currency: 'EUR',
    });
  });

  it('converts through euros to any currency the profile can use', () => {
    const view = inMyCurrency(
      { min: 100_000, max: 120_000, currency: 'EUR', period: 'year' },
      'USD',
    );
    expect(view.yearly?.min).toBe(Math.round(100_000 / EUR_PER.USD));
    // The numbers as written stay next to it
    expect(view).toMatchObject({ min: 100_000, currency: 'EUR' });
  });

  it('leaves a currency it has no rate for unconverted', () => {
    expect(
      inMyCurrency({ min: 1, max: 2, currency: 'XYZ', period: 'year' }, 'EUR')
        .yearly,
    ).toBeNull();
  });
});

describe('belowMinimum', () => {
  const yearly = (min: number | null, max: number | null) => ({
    min,
    max,
    currency: 'EUR',
    period: 'year' as const,
    yearly: { min, max, currency: 'EUR' },
  });

  it('is below only when even the top of the range is', () => {
    expect(belowMinimum(yearly(40_000, 50_000), 60_000)).toBe(true);
    // May pay enough: not set apart
    expect(belowMinimum(yearly(40_000, 70_000), 60_000)).toBe(false);
    expect(belowMinimum(yearly(60_000, null), 60_000)).toBe(false);
    expect(belowMinimum(yearly(null, 59_999), 60_000)).toBe(true);
  });

  it("doesn't say when either side is unknown", () => {
    expect(belowMinimum(null, 60_000)).toBeNull();
    expect(belowMinimum(yearly(40_000, 50_000), null)).toBeNull();
    expect(
      belowMinimum(
        { min: 1, max: 2, currency: 'XYZ', period: 'year', yearly: null },
        60_000,
      ),
    ).toBeNull();
  });
});

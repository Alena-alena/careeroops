import { perYear } from './salary.js';

describe('perYear', () => {
  it('keeps the pay as written and adds it per year, same currency', () => {
    expect(
      perYear({ min: 35, max: 45, currency: 'PLN', period: 'hour' }),
    ).toEqual({
      min: 35,
      max: 45,
      currency: 'PLN',
      period: 'hour',
      yearlyMin: 35 * 1760,
      yearlyMax: 45 * 1760,
    });
  });

  it('counts a month as a twelfth, a day as one of 220, and keeps a missing end', () => {
    expect(
      perYear({ min: 5000, max: null, currency: 'EUR', period: 'month' }),
    ).toMatchObject({ yearlyMin: 60_000, yearlyMax: null });
    expect(
      perYear({ min: null, max: 400, currency: 'GBP', period: 'day' }),
    ).toMatchObject({ yearlyMin: null, yearlyMax: 88_000 });
  });
});

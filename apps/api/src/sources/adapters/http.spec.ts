import { retryAfterMs } from './http.js';

describe('retryAfterMs', () => {
  it('reads seconds or a date, and nothing else', () => {
    expect(retryAfterMs('30')).toBe(30_000);
    expect(retryAfterMs(null)).toBeUndefined();
    expect(retryAfterMs('soon')).toBeUndefined();
    const inTen = new Date(Date.now() + 10_000).toUTCString();
    expect(retryAfterMs(inTen)).toBeGreaterThan(8_000);
  });
});

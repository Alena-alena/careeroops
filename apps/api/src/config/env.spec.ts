import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/careeroops',
};

describe('validateEnv', () => {
  it('fills defaults for NODE_ENV and PORT', () => {
    expect(validateEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
    });
  });

  it('turns PORT from a string into a number', () => {
    expect(validateEnv({ ...valid, PORT: '4000' }).PORT).toBe(4000);
  });

  it('accepts postgresql:// as well as postgres://', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: 'postgresql://u:p@db/careeroops' }),
    ).not.toThrow();
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it.each(['mysql://u:p@localhost/db', 'postgres://', 'not a url'])(
    'rejects DATABASE_URL %s',
    (url) => {
      expect(() => validateEnv({ DATABASE_URL: url })).toThrow(
        /DATABASE_URL: must be a full postgres:\/\/ URL/,
      );
    },
  );

  it('lists every problem at once', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /PORT[\s\S]*DATABASE_URL|DATABASE_URL[\s\S]*PORT/,
    );
  });
});

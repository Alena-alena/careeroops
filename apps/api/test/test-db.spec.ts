import { testDatabaseUrl } from './test-db.js';

describe('testDatabaseUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('refuses a database whose name does not end in _test', () => {
    vi.stubEnv('TEST_DATABASE_URL', 'postgres://u:p@localhost:5432/careeroops');

    expect(() => testDatabaseUrl()).toThrow('must end in _test');
  });

  it('accepts a test database', () => {
    vi.stubEnv(
      'TEST_DATABASE_URL',
      'postgres://u:p@localhost:5432/careeroops_test',
    );

    expect(testDatabaseUrl()).toBe(
      'postgres://u:p@localhost:5432/careeroops_test',
    );
  });
});

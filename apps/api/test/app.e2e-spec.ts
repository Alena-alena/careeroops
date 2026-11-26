import { Test } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { RunsRepository } from './../src/ingestion/runs.repository.js';
import { setupApp } from './../src/setup-app.js';

describe('API (e2e)', () => {
  let app: INestApplication<App>;
  // Stands in for the Drizzle client, so no database is needed
  const execute = vi.fn();

  beforeAll(async () => {
    // Real env vars win over .env, so the test doesn't depend on a local .env file.
    // The pool is lazy and DRIZZLE is replaced, so nothing connects to this URL.
    vi.stubEnv('DATABASE_URL', 'postgres://test:test@localhost:5432/test');

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DRIZZLE)
      .useValue({ execute })
      // At startup the sync marks interrupted runs failed; there is no
      // database here, so that step is stubbed
      .overrideProvider(RunsRepository)
      .useValue({ failInterrupted: vi.fn().mockResolvedValue(0) })
      .compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
  });

  afterEach(() => {
    execute.mockReset();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('GET /api/health returns 200 when the DB answers', async () => {
    execute.mockResolvedValue({ rows: [{ '?column?': 1 }] });

    await request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok', api: 'ok', db: 'ok' });
  });

  it('GET /api/health returns 503 when the DB is down', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    execute.mockRejectedValue(new Error('ECONNREFUSED'));

    await request(app.getHttpServer())
      .get('/api/health')
      .expect(503)
      .expect({ status: 'error', api: 'ok', db: 'down' });
  });

  it.each([
    ['no links', { links: [] }],
    ['more than 50 links', { links: Array(51).fill('x') }],
    ['an empty line', { links: ['  '] }],
  ])('POST /api/sources/check-batch rejects %s with 400', async (_, body) => {
    await request(app.getHttpServer())
      .post('/api/sources/check-batch')
      .send(body)
      .expect(400);
  });

  it('POST /api/sources/check-batch answers 200 with a result per line', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/api/sources/check-batch')
      .send({ links: ['https://stripe.com/jobs', 'https://stripe.com/jobs'] })
      .expect(200);
    expect(body).toEqual([
      {
        link: 'https://stripe.com/jobs',
        status: 'unsupported',
        provider: null,
        boardId: null,
      },
      { link: 'https://stripe.com/jobs', status: 'repeat', sameAs: 0 },
    ]);
  });

  it('POST /api/sources/check rejects a body without a link', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/sources/check')
      .send({ url: 'https://job-boards.greenhouse.io/netlify' })
      .expect(400);

    expect(res.body.message).toEqual(
      expect.arrayContaining([expect.stringContaining('link')]),
    );
  });

  it('POST /api/sources/check answers unsupported for a careers page', async () => {
    await request(app.getHttpServer())
      .post('/api/sources/check')
      .send({ link: 'https://stripe.com/jobs' })
      .expect(200)
      .expect({ status: 'unsupported', provider: null, boardId: null });
  });

  it.each([
    [
      'PATCH with an id that is not a number',
      'patch',
      '/api/sources/abc',
      { paused: true },
    ],
    ['PATCH without paused', 'patch', '/api/sources/1', { paused: 'yes' }],
    ['DELETE with a negative id', 'delete', '/api/sources/-1', undefined],
    [
      'DELETE with an id beyond the integer range',
      'delete',
      '/api/sources/9999999999',
      undefined,
    ],
    ['POST without a link', 'post', '/api/sources', {}],
    [
      'a sync with an id that is not a number',
      'post',
      '/api/sources/abc/sync',
      undefined,
    ],
  ] as const)('answers 400 to %s', async (_, method, path, body) => {
    await request(app.getHttpServer())[method](path).send(body).expect(400);
    expect(execute).not.toHaveBeenCalled();
  });

  it('GET / is not served without the api prefix', () => {
    return request(app.getHttpServer()).get('/').expect(404);
  });
});

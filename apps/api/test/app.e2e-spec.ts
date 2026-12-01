import { BoardFinder } from '../src/sources/board-finder.js';
import { MissesRepository } from '../src/sources/misses.repository.js';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { DRIZZLE } from './../src/db/db.module.js';
import { RunsRepository } from './../src/ingestion/runs.repository.js';
import { RadarRepository } from './../src/radar/radar.repository.js';
import { setupApp } from './../src/setup-app.js';

describe('API (e2e)', () => {
  let app: INestApplication<App>;
  // Stands in for the Drizzle client, so no database is needed
  const execute = vi.fn();

  // DATABASE_URL comes from vitest.config.e2e.ts: it must be set before
  // AppModule is imported
  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DRIZZLE)
      .useValue({ execute })
      // At startup the sync marks interrupted runs failed; there is no
      // database here, so that step is stubbed
      .overrideProvider(RunsRepository)
      .useValue({ failInterrupted: vi.fn().mockResolvedValue(0) })
      // A name or a site would be looked for on real boards and pages: no
      // network in this test, so nothing is ever found
      .overrideProvider(BoardFinder)
      .useValue({ find: vi.fn().mockResolvedValue(null) })
      // Lines a check couldn't add are remembered in the database: no DB here
      .overrideProvider(MissesRepository)
      .useValue({
        record: vi.fn(),
        clear: vi.fn(),
        list: vi.fn().mockResolvedValue([]),
      })
      // The same for radar runs
      .overrideProvider(RadarRepository)
      .useValue({
        failInterrupted: vi.fn().mockResolvedValue(0),
        latest: vi.fn().mockResolvedValue(null),
      })
      // Uploaded files stay in memory, not in apps/api/storage
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({ default: 'files', disks: { files: new InMemoryDisk() } })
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
    await app?.close();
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
      .expect((res) =>
        // The health body, plus the fields every error has
        expect(res.body).toMatchObject({
          status: 'error',
          api: 'ok',
          db: 'down',
          code: 'unavailable',
        }),
      );
  });

  it('errors are { code, message, requestId }, and the id is in the header too', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/jobs?status=hired&limit=500')
      .expect(400);

    expect(res.body).toEqual({
      code: 'validation_failed',
      message: expect.stringContaining('status'),
      details: expect.arrayContaining([expect.stringContaining('limit')]),
      requestId: res.headers['x-request-id'],
    });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps a caller request id that is plain, replaces one that is not', async () => {
    const kept = await request(app.getHttpServer())
      .get('/api/nope')
      .set('x-request-id', 'trace-42')
      .expect(404);
    expect(kept.body).toMatchObject({
      code: 'not_found',
      requestId: 'trace-42',
    });

    const replaced = await request(app.getHttpServer())
      .get('/api/nope')
      .set('x-request-id', '<script>')
      .expect(404);
    expect(replaced.body.requestId).not.toBe('<script>');
  });

  it.each([
    [
      'a cursor this API did not give out',
      '/api/jobs?cursor=abc',
      'invalid_cursor',
    ],
    [
      'an unknown posted window',
      '/api/jobs/facets?posted=2d',
      'validation_failed',
    ],
    ['a job id that is not a number', '/api/jobs/abc', 'validation_failed'],
  ])('GET answers 400 to %s', async (_, path, code) => {
    const res = await request(app.getHttpServer()).get(path).expect(400);
    expect(res.body.code).toBe(code);
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown status', { status: 'hired', note: null }],
    ['a missing note', { status: 'applied' }],
    ['a note over 5000 characters', { status: null, note: 'x'.repeat(5001) }],
  ])('PUT /api/jobs/:id/application answers 400 to %s', async (_, body) => {
    await request(app.getHttpServer())
      .put('/api/jobs/1/application')
      .send(body)
      .expect(400);
    expect(execute).not.toHaveBeenCalled();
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

    expect(res.body.code).toBe('validation_failed');
    expect(res.body.message).toContain('link');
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

  it('GET /api/radar/latest answers run: null before the first run, and no next run with the schedule off', async () => {
    await request(app.getHttpServer())
      .get('/api/radar/latest')
      .expect(200)
      .expect({ run: null, nextAt: null });
  });

  it('POST /api/aggregators/wishes and /requests answer 400 for a missing name', async () => {
    for (const path of [
      '/api/aggregators/wishes',
      '/api/aggregators/requests',
    ]) {
      const { body } = await request(app.getHttpServer())
        .post(path)
        .send({ name: '  ' })
        .expect(400);
      expect(body).toMatchObject({ code: 'validation_failed' });
    }
  });

  it('POST /api/aggregators/wishes answers 400 for an aggregator the catalog lacks', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/api/aggregators/wishes')
      .send({ name: 'Nowhere Jobs' })
      .expect(400);
    expect(body.message).toMatch(/not a known aggregator/);
  });

  it('PUT /api/profile answers 400 for one skill listed twice under two spellings', async () => {
    const { body } = await request(app.getHttpServer())
      .put('/api/profile')
      .send({
        version: 0,
        currency: 'EUR',
        workModes: [],
        countries: [],
        language: 'English',
        facts: [],
        skills: [
          { name: 'React', level: 'strong' },
          { name: 'React.js', level: 'some' },
        ],
        roles: [],
      })
      .expect(400);
    expect(body.message).toMatch(/React is listed twice/);
  });

  it('PUT /api/profile answers 400 for a skill outside the dictionary listed twice', async () => {
    const { body } = await request(app.getHttpServer())
      .put('/api/profile')
      .send({
        version: 0,
        currency: 'EUR',
        workModes: [],
        countries: [],
        language: 'English',
        facts: [],
        skills: [
          { name: 'Data Viz', level: 'strong' },
          { name: 'data-viz', level: 'some' },
        ],
        roles: [],
      })
      .expect(400);
    expect(body.message).toMatch(/data-viz is listed twice/);
  });

  it('PUT /api/profile answers 400 for a fact too short to mean anything', async () => {
    await request(app.getHttpServer())
      .put('/api/profile')
      .send({
        version: 0,
        currency: 'EUR',
        workModes: [],
        countries: [],
        language: 'English',
        facts: [{ kind: 'role', text: 'Dev', skills: [] }],
        skills: [],
        roles: [],
      })
      .expect(400);
  });

  it('GET / is not served without the api prefix', () => {
    return request(app.getHttpServer()).get('/').expect(404);
  });

  it('POST /api/profile/cvs refuses a file that is not a PDF by its bytes', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/api/profile/cvs')
      .attach('file', Buffer.from('<html>hello</html>'), {
        filename: 'cv.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    expect(body.code).toBe('not_pdf');
    expect(execute).not.toHaveBeenCalled();
  });

  it('POST /api/profile/cvs answers 413 for a file over 5 MB', async () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 0x20);
    big.write('%PDF-1.7\n');
    await request(app.getHttpServer())
      .post('/api/profile/cvs')
      .attach('file', big, { filename: 'cv.pdf' })
      .expect(413);
  });

  it('POST /api/profile/cvs answers 400 without a file', async () => {
    await request(app.getHttpServer())
      .post('/api/profile/cvs')
      .field('other', 'x')
      .expect(400);
  });
});

import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import { AiClient, AiError } from './ai-client.js';
import example from './extract-job.example.json' with { type: 'json' };
import cvExample from './parse-cv.example.json' with { type: 'json' };

const TOKEN = 'test-token-0123456789';

const config = (values: Partial<Env> = {}) =>
  ({
    get: (key: keyof Env) =>
      ({
        AI_URL: 'http://ai.test/',
        AI_INTERNAL_TOKEN: TOKEN,
        AI_TIMEOUT_MS: 1000,
        ...values,
      })[key as string],
  }) as unknown as ConfigService<Env, true>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

const posting = { title: 'Senior Go Engineer', location: 'Poland', text: 'Go' };

const failure = (code: string) => ({
  detail: {
    code,
    message: 'went wrong',
    input_tokens: 900,
    output_tokens: 120,
    cost_usd: 0.0002,
    attempts: 2,
  },
});

// The AiError a call rejects with
const caught = async (call: Promise<unknown>): Promise<AiError> => {
  const err = await call.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AiError);
  return err as AiError;
};

describe('AiClient', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('posts the posting with the token and returns the checked answer', async () => {
    fetch.mockResolvedValue(json(example));
    const result = await new AiClient(config()).extractJob(posting);

    expect(result.data.level).toEqual(['mid', 'senior']);
    expect(result.prompt_version).toBe('extract_job/v1');
    const [url, init = {}] = fetch.mock.calls[0];
    // One slash between the base URL and the path
    expect(url).toBe('http://ai.test/v1/extract-job');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-internal-token']).toBe(
      TOKEN,
    );
    expect(JSON.parse(init.body as string)).toEqual(posting);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('asks for another prompt version only when the eval passes one', async () => {
    fetch.mockResolvedValue(json(example));
    await new AiClient(config()).extractJob(posting, 'extract_job/v1');
    expect(JSON.parse(fetch.mock.calls[0][1]?.body as string)).toEqual({
      ...posting,
      prompt_version: 'extract_job/v1',
    });
  });

  it('cuts a posting to the service limits and reads the title when there is no text', async () => {
    fetch.mockResolvedValue(json(example));
    await new AiClient(config()).extractJob({
      title: 'T'.repeat(400),
      location: null,
      text: '   ',
    });
    const body = JSON.parse(fetch.mock.calls[0][1]?.body as string) as {
      title: string;
      text: string;
      location: null;
    };
    expect(body.title).toHaveLength(300);
    expect(body.text).toHaveLength(300);
    expect(body.location).toBeNull();

    fetch.mockResolvedValue(json(example));
    await new AiClient(config()).extractJob({
      ...posting,
      text: 'x'.repeat(50_000),
    });
    const long = JSON.parse(fetch.mock.calls[1][1]?.body as string) as {
      text: string;
    };
    expect(long.text).toHaveLength(40_000);
  });

  it('refuses without a token and calls nothing', async () => {
    const client = new AiClient(config({ AI_INTERNAL_TOKEN: undefined }));
    expect(client.configured).toBe(false);
    expect((await caught(client.extractJob(posting))).code).toBe(
      'ai_not_configured',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('turns a failed model call into a typed error with what it spent', async () => {
    fetch.mockResolvedValue(json(failure('LLM_INVALID_RESPONSE'), 502));
    const err = await caught(new AiClient(config()).extractJob(posting));
    expect(err.code).toBe('llm_invalid_response');
    expect(err.spent).toEqual({
      inputTokens: 900,
      outputTokens: 120,
      costUsd: 0.0002,
      attempts: 2,
    });

    fetch.mockResolvedValue(json(failure('LLM_PROVIDER_ERROR'), 502));
    expect(
      (await caught(new AiClient(config()).extractJob(posting))).code,
    ).toBe('llm_provider_error');
  });

  it('says so when the tokens differ', async () => {
    fetch.mockResolvedValue(json({ detail: { code: 'UNAUTHORIZED' } }, 401));
    const err = await caught(new AiClient(config()).extractJob(posting));
    expect(err.code).toBe('ai_unavailable');
    expect(err.message).toMatch(/AI_INTERNAL_TOKEN/);
  });

  it('treats a 5xx without a model error as unavailable', async () => {
    fetch.mockResolvedValue(
      new Response('Internal Server Error', { status: 500 }),
    );
    expect(
      (await caught(new AiClient(config()).extractJob(posting))).code,
    ).toBe('ai_unavailable');
    fetch.mockResolvedValue(json({ unexpected: true }, 502));
    expect(
      (await caught(new AiClient(config()).extractJob(posting))).code,
    ).toBe('ai_unavailable');
  });

  it('reports a refused request and an answer outside the contract as bad responses', async () => {
    fetch.mockResolvedValue(json({ detail: [{ msg: 'field required' }] }, 422));
    expect(
      (await caught(new AiClient(config()).extractJob(posting))).code,
    ).toBe('ai_bad_response');

    fetch.mockResolvedValue(
      json({ ...example, data: { ...example.data, level: ['expert'] } }),
    );
    expect(
      (await caught(new AiClient(config()).extractJob(posting))).code,
    ).toBe('ai_bad_response');
  });

  it('tells a timeout from an unreachable service', async () => {
    fetch.mockRejectedValue(
      new DOMException('The operation timed out', 'TimeoutError'),
    );
    const timeout = await caught(new AiClient(config()).extractJob(posting));
    expect(timeout.code).toBe('ai_timeout');
    expect(timeout.spent.costUsd).toBe(0);

    fetch.mockRejectedValue(new TypeError('fetch failed'));
    const down = await caught(new AiClient(config()).extractJob(posting));
    expect(down.code).toBe('ai_unavailable');
    expect(down.message).toMatch(/http:\/\/ai\.test/);
  });
});

describe('AiClient errors', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('keeps the posting out of a 422 message', async () => {
    fetch.mockResolvedValue(
      json(
        {
          detail: [
            {
              loc: ['body', 'text'],
              msg: 'String should have at most 40000 characters',
              input: 'SECRET POSTING TEXT',
            },
          ],
        },
        422,
      ),
    );
    const err = await caught(new AiClient(config()).extractJob(posting));
    expect(err.message).toContain(
      'body.text: String should have at most 40000 characters',
    );
    expect(err.message).not.toContain('SECRET POSTING TEXT');
  });
});

describe('AiClient edge cases', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('keeps what a paid answer outside the contract spent', async () => {
    fetch.mockResolvedValue(
      json({ ...example, data: { ...example.data, role_family: 'robotics' } }),
    );
    const err = await caught(new AiClient(config()).extractJob(posting));
    expect(err.code).toBe('ai_bad_response');
    expect(err.message).toContain('data.role_family');
    expect(err.spent).toEqual({
      inputTokens: example.input_tokens,
      outputTokens: example.output_tokens,
      costUsd: example.cost_usd,
      attempts: example.attempts,
    });
  });

  it('never cuts an emoji in half', async () => {
    fetch.mockResolvedValue(json(example));
    await new AiClient(config()).extractJob({
      ...posting,
      text: 'x'.repeat(39_999) + '😀' + 'tail',
    });
    const { text } = JSON.parse(fetch.mock.calls[0][1]?.body as string) as {
      text: string;
    };
    expect(text).toBe('x'.repeat(39_999));
  });
});

describe('AiClient.parseCv', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });
  const input = {
    pdf: Buffer.from('%PDF-1.4 cv'),
    existingFacts: [{ id: 1, kind: 'role', text: 'Engineer, Acme' }],
    existingSkills: ['React'],
    existingRoles: [],
    dryRun: false,
  };

  it('sends the file as base64 with the profile, and checks the draft', async () => {
    fetch.mockResolvedValue(json(cvExample));
    const result = await new AiClient(config()).parseCv(input);
    expect(result.draft?.roles[0].level).toBe('Mid – Senior');
    const [url, init = {}] = fetch.mock.calls[0];
    expect(url).toBe('http://ai.test/v1/parse-cv');
    expect(JSON.parse(init.body as string)).toEqual({
      pdf_base64: Buffer.from('%PDF-1.4 cv').toString('base64'),
      existing_facts: input.existingFacts,
      existing_skills: ['React'],
      existing_roles: [],
      dry_run: false,
    });
  });

  it('turns an unreadable CV into cv_unreadable with the reason', async () => {
    fetch.mockResolvedValue(
      json({ detail: { code: 'CV_NO_TEXT', message: 'Probably a scan' } }, 422),
    );
    const err = await caught(new AiClient(config()).parseCv(input));
    expect(err.code).toBe('cv_unreadable');
    expect(err.reason).toBe('CV_NO_TEXT');
    expect(err.spent.costUsd).toBe(0);
  });

  it('keeps the cost of a draft outside the contract', async () => {
    fetch.mockResolvedValue(
      json({
        ...cvExample,
        draft: {
          ...cvExample.draft,
          roles: [{ title: 'X', level: 'Lead', reason: '' }],
        },
      }),
    );
    const err = await caught(new AiClient(config()).parseCv(input));
    expect(err.code).toBe('ai_bad_response');
    expect(err.spent.costUsd).toBe(cvExample.cost_usd);
  });
});

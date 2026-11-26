import {
  BoardUnavailableError,
  GreenhouseClient,
} from './greenhouse.client.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('GreenhouseClient', () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = new GreenhouseClient();

  beforeEach(() => vi.stubGlobal('fetch', fetch));
  afterEach(() => {
    fetch.mockReset();
    vi.unstubAllGlobals();
  });

  it('returns the board name and job count', async () => {
    fetch.mockImplementation(async (url) =>
      (url as string).endsWith('/jobs')
        ? json({ jobs: [{}, {}, {}] })
        : json({ name: 'Netlify' }),
    );

    await expect(client.getBoard('netlify')).resolves.toEqual({
      name: 'Netlify',
      jobCount: 3,
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://boards-api.greenhouse.io/v1/boards/netlify',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('returns null for a board that does not exist', async () => {
    fetch.mockResolvedValue(json({ status: 404 }, 404));

    await expect(client.getBoard('no-such-board')).resolves.toBeNull();
  });

  it('does not ask for jobs once the board is a 404', async () => {
    fetch.mockResolvedValueOnce(json({ status: 404 }, 404));
    fetch.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));

    await expect(client.getBoard('typo')).resolves.toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('throws BoardUnavailableError on a 5xx', async () => {
    fetch.mockResolvedValue(json({}, 503));

    await expect(client.getBoard('netlify')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });

  it.each([
    ['JSON of another shape', json({ board: 'x' })],
    ['an HTML page', new Response('<html>maintenance</html>', { status: 200 })],
  ])(
    'throws BoardUnavailableError on %s instead of crashing',
    async (_, answer) => {
      fetch.mockResolvedValue(answer);

      await expect(client.getBoard('netlify')).rejects.toBeInstanceOf(
        BoardUnavailableError,
      );
    },
  );

  it('throws BoardUnavailableError when the request fails or times out', async () => {
    fetch.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));

    await expect(client.getBoard('netlify')).rejects.toBeInstanceOf(
      BoardUnavailableError,
    );
  });
});

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Options } from 'pino-http';
import { loggerParams } from './logger.js';

const http = loggerParams({ LOG_LEVEL: 'info', LOG_FORMAT: 'json' })
  .pinoHttp as Options;

describe('loggerParams', () => {
  it('logs each request under the id requestId() gave it', () => {
    const req = { requestId: 'abc-123' } as unknown as IncomingMessage;
    expect(http.genReqId?.(req, {} as ServerResponse)).toBe('abc-123');
  });

  it('does not log the health check the web app polls', () => {
    const ignore = (
      http.autoLogging as { ignore: (req: IncomingMessage) => boolean }
    ).ignore;
    expect(ignore({ url: '/api/health' } as IncomingMessage)).toBe(true);
    expect(ignore({ url: '/api/jobs' } as IncomingMessage)).toBe(false);
  });

  it('logs 4xx as warn and 5xx or an error as error', () => {
    const level = (status: number, err?: Error) =>
      http.customLogLevel?.(
        {} as IncomingMessage,
        { statusCode: status } as ServerResponse,
        err,
      );
    expect(level(200)).toBe('info');
    expect(level(404)).toBe('warn');
    expect(level(502)).toBe('error');
    expect(level(200, new Error('x'))).toBe('error');
  });

  it('keeps headers and bodies out of request lines', () => {
    const req = http.serializers?.req({
      id: '1',
      method: 'GET',
      url: '/api/jobs',
      headers: { cookie: 'secret' },
    });
    expect(req).toEqual({ id: '1', method: 'GET', url: '/api/jobs' });
  });

  it('writes JSON unless asked for pretty lines', () => {
    expect(http.transport).toBeUndefined();
    const pretty = loggerParams({ LOG_LEVEL: 'info', LOG_FORMAT: 'pretty' })
      .pinoHttp as Options;
    expect(pretty.transport).toMatchObject({ target: 'pino-pretty' });
  });
});

import type { Request } from 'express';
import type { Params } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Env } from '../config/env.js';

// pino through nestjs-pino: one JSON line per request and per log call,
// each carrying the request's id (the same x-request-id the response and
// any error body have), so one id finds every line of a request. Nest's own
// Logger calls go through it too (main.ts: app.useLogger).
export function loggerParams(
  env: Pick<Env, 'LOG_LEVEL' | 'LOG_FORMAT'>,
): Params {
  return {
    pinoHttp: {
      level: env.LOG_LEVEL,
      // The id requestId() gave the request (it runs first, setup-app.ts)
      genReqId: (req: IncomingMessage) =>
        (req as Request).requestId ?? randomUUID(),
      // The web app polls the health check every few seconds
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      customLogLevel: (_req, res: ServerResponse, err?: Error) =>
        err || res.statusCode >= 500
          ? 'error'
          : res.statusCode >= 400
            ? 'warn'
            : 'info',
      // What a request line needs; never headers, cookies or bodies
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url,
        }),
        res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
      },
      // Readable lines while developing; JSON everywhere else
      transport:
        env.LOG_FORMAT === 'pretty'
          ? {
              target: 'pino-pretty',
              options: {
                singleLine: true,
                translateTime: 'SYS:HH:MM:ss',
                ignore: 'pid,hostname',
              },
            }
          : undefined,
    },
  };
}

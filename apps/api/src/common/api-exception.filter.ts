import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import type { Request } from 'express';

// The one shape of every error the API sends:
// { code, message, requestId, ...fields the thrower added (sourceId, runId) }
export type ApiErrorBody = {
  code: string;
  message: string;
  requestId: string | undefined;
  // Validation errors: one line per problem
  details?: string[];
  [extra: string]: unknown;
};

// A stable, machine-readable name per status: the web app can branch on
// `code` without parsing the message
const CODES: Record<number, string> = {
  400: 'bad_request',
  404: 'not_found',
  409: 'conflict',
  // body-parser's size limit
  413: 'payload_too_large',
  422: 'unprocessable',
  502: 'bad_gateway',
  503: 'unavailable',
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const requestId = ctx.getRequest<Request>().requestId;
    const [status, body] = toBody(exception, requestId);
    if (status >= 500 && !(exception instanceof HttpException)) {
      // Unexpected: the details stay in the log, whose line carries the
      // request's id (common/logger.ts)
      this.logger.error(
        String(exception),
        exception instanceof Error ? exception.stack : undefined,
      );
    }
    this.adapterHost.httpAdapter.reply(ctx.getResponse(), body, status);
  }
}

export function toBody(
  exception: unknown,
  requestId: string | undefined,
): [number, ApiErrorBody] {
  if (!(exception instanceof HttpException)) {
    return [
      HttpStatus.INTERNAL_SERVER_ERROR,
      {
        code: 'internal_error',
        message: 'Something went wrong on our side',
        requestId,
      },
    ];
  }
  const status = exception.getStatus();
  const response = exception.getResponse();
  // Nest's own shape is { statusCode, error, message }; throwers add fields
  // such as sourceId. statusCode and error are replaced by the HTTP status
  // and `code`; everything else is kept.
  const {
    statusCode: _statusCode,
    error: _error,
    message,
    code,
    ...extra
  } = typeof response === 'string'
    ? { message: response }
    : (response as Record<string, unknown>);
  // The validation pipe sends one message per problem
  const details = Array.isArray(message) ? message.map(String) : undefined;
  return [
    status,
    {
      ...extra,
      code:
        typeof code === 'string'
          ? code
          : details
            ? 'validation_failed'
            : (CODES[status] ?? `http_${status}`),
      message: details
        ? details.join('; ')
        : typeof message === 'string'
          ? message
          : exception.message,
      requestId,
      ...(details && { details }),
    },
  ];
}

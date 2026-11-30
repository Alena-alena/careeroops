import { HttpException, HttpStatus } from '@nestjs/common';
import { AiError, type AiErrorCode } from './ai-client.js';

// An AiError as the API answers it to the web app: a status that says
// whose problem it is, and the code, message and AI service reason in the
// usual error body (ApiExceptionFilter)
const STATUS: Record<AiErrorCode, number> = {
  ai_not_configured: HttpStatus.SERVICE_UNAVAILABLE,
  // Not the request's fault and not a server error: the month's money is
  // spent. 402 Payment Required says that, and nothing else uses it here
  budget_exceeded: HttpStatus.PAYMENT_REQUIRED,
  ai_timeout: HttpStatus.GATEWAY_TIMEOUT,
  ai_unavailable: HttpStatus.SERVICE_UNAVAILABLE,
  ai_bad_response: HttpStatus.BAD_GATEWAY,
  llm_invalid_response: HttpStatus.BAD_GATEWAY,
  llm_provider_error: HttpStatus.BAD_GATEWAY,
  cv_unreadable: HttpStatus.UNPROCESSABLE_ENTITY,
};

export function aiHttpError(err: unknown): unknown {
  if (!(err instanceof AiError)) return err;
  return new HttpException(
    {
      code: err.code,
      message: err.message,
      ...(err.reason ? { reason: err.reason } : {}),
    },
    STATUS[err.code],
  );
}

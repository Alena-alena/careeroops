import type { ResiliencePreset } from '@nestjs/resilience';
import { BoardUnavailableError } from './source-adapter.js';

export const JOB_BOARD_POLICY = 'jobBoard';

// How a sync treats a job board that fails: up to three tries, waiting about
// 1 s, then 2 s (random within that, so retries don't arrive in step), but
// only for failures a later try can fix: a timeout, a network error, 429 or
// a 5xx. A 404 is an answer (null, never an error); an answer of the wrong
// shape or a 403 would come back the same.
export const jobBoardPreset: ResiliencePreset = {
  retry: {
    attempts: 3,
    backoff: { delay: '1s', maxDelay: '10s' },
    retryIf: (error) =>
      error instanceof BoardUnavailableError && error.retryable,
  },
};

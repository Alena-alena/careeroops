import { ConflictException } from '@nestjs/common';

// The 409 a job the AI hasn't read answers an assessment or a resume with:
// the call that asked reads it first, then tries again
export function notRead(err: unknown): boolean {
  if (!(err instanceof ConflictException)) return false;
  const body = err.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    body.code === 'job_not_extracted'
  );
}

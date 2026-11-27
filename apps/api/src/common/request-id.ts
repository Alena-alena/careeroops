import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

// A caller's own id is kept only if it is short and plain: it ends up in
// logs and response headers, so arbitrary text is not echoed back
const SAFE_ID = /^[\w.-]{1,64}$/;

declare module 'express' {
  interface Request {
    requestId?: string;
  }
}

// Gives every request an id, returned in the x-request-id header and in
// every error body: a user reporting "it failed" can quote it, and the same
// id is in the log line of that failure
export function requestId(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header(REQUEST_ID_HEADER);
  req.requestId = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader(REQUEST_ID_HEADER, req.requestId);
  next();
}

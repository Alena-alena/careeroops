import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';

// What a deployed copy needs and development doesn't (decision 011):
// a password in front of everything, and the built web app served by the
// API itself, so one service is both.

// Render's health check calls this without the password
const OPEN_PATHS = new Set(['/api/health']);

// The browser's own password prompt (HTTP Basic). Only the password counts;
// any user name is accepted. Compared in constant time
export function passwordGate(password: string) {
  const expected = Buffer.from(password);
  return (req: Request, res: Response, next: NextFunction) => {
    if (OPEN_PATHS.has(req.path)) return next();
    const given = passwordFrom(req.headers.authorization);
    if (
      given &&
      given.length === expected.length &&
      timingSafeEqual(given, expected)
    )
      return next();
    res
      .status(401)
      .set('WWW-Authenticate', 'Basic realm="CareerOops", charset="UTF-8"')
      .json({
        code: 'password_required',
        message: 'This copy of CareerOops is private.',
      });
  };
}

function passwordFrom(header: string | undefined): Buffer | null {
  if (!header?.startsWith('Basic ')) return null;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  return colon < 0 ? null : Buffer.from(decoded.slice(colon + 1));
}

// The built web app: its files, and index.html for every other path that
// isn't the API, so the app's own router handles /feed/123 on a reload
export function serveWeb(app: NestExpressApplication, dir: string): void {
  const root = resolve(dir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) throw new Error(`WEB_DIR has no index.html: ${root}`);
  app.useStaticAssets(root, { index: false, maxAge: '1y', immutable: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.set('Cache-Control', 'no-cache').sendFile(index);
  });
}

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
      !given ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    ) {
      res
        .status(401)
        .set('WWW-Authenticate', 'Basic realm="CareerOops", charset="UTF-8"')
        .json({
          code: 'password_required',
          message: 'This copy of CareerOops is private.',
        });
      return;
    }
    // The browser sends a remembered password with requests other sites
    // make too, so a change (POST, PUT, DELETE…) must come from this app
    // itself: a form on another page can't delete a source here (CSRF)
    if (!SAFE_METHODS.has(req.method) && !sameOrigin(req)) {
      res
        .status(403)
        .json({
          code: 'cross_site',
          message: 'Changes are accepted only from the app itself.',
        });
      return;
    }
    next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Same origin by the browser's own word: Sec-Fetch-Site when it sends it,
// otherwise Origin against the Host the request came to. A request with
// neither (curl, a script) is not a browser and carries no stolen password
function sameOrigin(req: Request): boolean {
  const site = req.headers['sec-fetch-site'];
  if (typeof site === 'string')
    return site === 'same-origin' || site === 'none';
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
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

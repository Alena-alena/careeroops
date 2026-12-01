import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { passwordGate } from './web-host.js';

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

// Runs the gate on one request: whether it let it through, and the reply
function run(
  path: string,
  authorization?: string,
  extra: { method?: string; headers?: Record<string, string> } = {},
) {
  const res = {
    status: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const next = vi.fn() as NextFunction;
  passwordGate('a-long-demo-password')(
    {
      path,
      method: extra.method ?? 'GET',
      headers: { authorization, host: 'demo.example', ...extra.headers },
    } as unknown as Request,
    res as unknown as Response,
    next,
  );
  return { passed: vi.mocked(next).mock.calls.length === 1, res };
}

describe('passwordGate', () => {
  it('lets the right password through, whatever the user name', () => {
    expect(
      run('/api/jobs', basic('anyone', 'a-long-demo-password')).passed,
    ).toBe(true);
    expect(run('/feed/12', basic('', 'a-long-demo-password')).passed).toBe(
      true,
    );
  });

  it('asks the browser for the password otherwise', () => {
    for (const auth of [
      undefined,
      basic('olena', 'wrong'),
      basic('olena', 'a-long-demo-passwor'),
      'Bearer x',
      'Basic !!!',
    ]) {
      const { passed, res } = run('/api/profile', auth);
      expect(passed).toBe(false);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.set).toHaveBeenCalledWith(
        'WWW-Authenticate',
        'Basic realm="CareerOops", charset="UTF-8"',
      );
    }
  });

  it('accepts a change only from the app itself, not another site (CSRF)', () => {
    const auth = basic('u', 'a-long-demo-password');
    const post = (headers: Record<string, string>) =>
      run('/api/sources', auth, { method: 'POST', headers });
    expect(post({ 'sec-fetch-site': 'same-origin' }).passed).toBe(true);
    expect(post({ origin: 'https://demo.example' }).passed).toBe(true);
    expect(post({}).passed).toBe(true); // curl: no browser, no remembered password
    const cross = post({
      'sec-fetch-site': 'cross-site',
      origin: 'https://evil.example',
    });
    expect(cross.passed).toBe(false);
    expect(cross.res.status).toHaveBeenCalledWith(403);
    expect(post({ origin: 'https://evil.example' }).passed).toBe(false);
    // Reading stays open: the browser keeps another site from seeing the answer
    expect(
      run('/api/profile', auth, { headers: { 'sec-fetch-site': 'cross-site' } })
        .passed,
    ).toBe(true);
  });

  it('leaves the health check open, for the host to call', () => {
    expect(run('/api/health').passed).toBe(true);
  });

  it('keeps a colon in the password: only the first one ends the user name', () => {
    const next = vi.fn() as NextFunction;
    passwordGate('pass:with:colons')(
      {
        path: '/',
        headers: { authorization: basic('u', 'pass:with:colons') },
      } as Request,
      {} as Response,
      next,
    );
    expect(next).toHaveBeenCalledOnce();
  });
});

/**
 * Chef API CORS (src/server/cors.ts) — the allowlist that decides which
 * cross-origin callers receive an Access-Control-Allow-Origin header.
 *
 * Pins the pre-existing behaviour (native webview origins, *.up.railway.app
 * hosted builds, OPTIONS always 204 with headers only for allowed origins)
 * plus the CrazyGames slice-3 addition: exact origins from the
 * CHEF_CORS_ORIGINS environment variable. Look-alike hosts, scheme
 * mismatches, and unconfigured origins never match; malformed env entries
 * fail closed.
 */
import { describe, expect, it } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { apiCors, isAllowedApiOrigin, parseCorsOrigins } from '../server/cors';

const CG_ORIGINS = parseCorsOrigins('https://games.crazygames.com, https://www.crazygames.com');

describe('parseCorsOrigins', () => {
  it('parses a comma-separated list, trimming and deduping', () => {
    const parsed = parseCorsOrigins(' https://a.example.com ,https://b.example.com:8443, https://a.example.com ');
    expect([...parsed].sort()).toEqual(['https://a.example.com', 'https://b.example.com:8443']);
  });

  it('normalizes case, default ports, and a trailing slash', () => {
    expect([...parseCorsOrigins('HTTPS://Games.Example.COM:443/')]).toEqual(['https://games.example.com']);
  });

  it('drops entries with paths, queries, hashes, credentials, or bad shapes (fail closed)', () => {
    const parsed = parseCorsOrigins(
      [
        'https://ok.example.com',
        'https://bad.example.com/path',
        'https://bad.example.com/?x=1',
        'https://bad.example.com/#frag',
        'https://user:pass@bad.example.com',
        'ftp://bad.example.com',
        'not a url',
        '',
      ].join(','),
    );
    expect([...parsed]).toEqual(['https://ok.example.com']);
  });

  it('empty and undefined values parse to an empty set', () => {
    expect(parseCorsOrigins(undefined).size).toBe(0);
    expect(parseCorsOrigins('').size).toBe(0);
    expect(parseCorsOrigins(' , ').size).toBe(0);
  });
});

describe('isAllowedApiOrigin', () => {
  it('keeps the pre-existing native and Railway rules', () => {
    expect(isAllowedApiOrigin('capacitor://localhost', CG_ORIGINS)).toBe(true);
    expect(isAllowedApiOrigin('http://localhost', CG_ORIGINS)).toBe(true);
    expect(isAllowedApiOrigin('https://chef-production.up.railway.app', CG_ORIGINS)).toBe(true);
    expect(isAllowedApiOrigin(undefined, CG_ORIGINS)).toBe(false);
    expect(isAllowedApiOrigin('', CG_ORIGINS)).toBe(false);
  });

  it('allows exactly the configured portal origins', () => {
    expect(isAllowedApiOrigin('https://games.crazygames.com', CG_ORIGINS)).toBe(true);
    expect(isAllowedApiOrigin('https://www.crazygames.com', CG_ORIGINS)).toBe(true);
  });

  it('rejects look-alikes, subdomains, and scheme mismatches', () => {
    expect(isAllowedApiOrigin('https://games.crazygames.com.evil.example', CG_ORIGINS)).toBe(false);
    expect(isAllowedApiOrigin('https://sub.games.crazygames.com', CG_ORIGINS)).toBe(false);
    expect(isAllowedApiOrigin('http://games.crazygames.com', CG_ORIGINS)).toBe(false);
    expect(isAllowedApiOrigin('https://games.crazygames.com:8443', CG_ORIGINS)).toBe(false);
    expect(isAllowedApiOrigin('https://unrelated.example', CG_ORIGINS)).toBe(false);
  });

  it('with no env origins configured, portal origins are not allowed', () => {
    expect(isAllowedApiOrigin('https://games.crazygames.com', new Set())).toBe(false);
  });
});

interface FakeRes {
  headers: Record<string, string>;
  statusCode: number | null;
  ended: boolean;
  setHeader(name: string, value: string): void;
  status(code: number): FakeRes;
  end(): void;
}

function fakeRes(): FakeRes {
  return {
    headers: {},
    statusCode: null,
    ended: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    end() {
      this.ended = true;
    },
  };
}

function runCors(method: string, origin?: string): { res: FakeRes; nextCalled: boolean } {
  const req = { method, headers: origin ? { origin } : {} } as unknown as Request;
  const res = fakeRes();
  let nextCalled = false;
  const next: NextFunction = () => {
    nextCalled = true;
  };
  const prev = process.env.CHEF_CORS_ORIGINS;
  process.env.CHEF_CORS_ORIGINS = 'https://games.crazygames.com';
  try {
    apiCors(req, res as unknown as Response, next);
  } finally {
    if (prev === undefined) delete process.env.CHEF_CORS_ORIGINS;
    else process.env.CHEF_CORS_ORIGINS = prev;
  }
  return { res, nextCalled };
}

describe('apiCors middleware', () => {
  it('sets the allow headers for a configured portal origin and passes through', () => {
    const { res, nextCalled } = runCors('GET', 'https://games.crazygames.com');
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://games.crazygames.com');
    expect(res.headers['Access-Control-Allow-Headers']).toBe('Content-Type,Authorization');
    expect(res.headers['Vary']).toBe('Origin');
    expect(nextCalled).toBe(true);
  });

  it('sets no allow headers for an unconfigured origin', () => {
    const { res, nextCalled } = runCors('GET', 'https://evil.example');
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(nextCalled).toBe(true);
  });

  it('preflight from an allowed origin answers 204 with the allow headers', () => {
    const { res, nextCalled } = runCors('OPTIONS', 'https://games.crazygames.com');
    expect(res.statusCode).toBe(204);
    expect(res.ended).toBe(true);
    expect(res.headers['Access-Control-Allow-Origin']).toBe('https://games.crazygames.com');
    expect(nextCalled).toBe(false);
  });

  it('preflight from a disallowed origin answers 204 with NO allow-origin header (browser blocks)', () => {
    const { res, nextCalled } = runCors('OPTIONS', 'https://evil.example');
    expect(res.statusCode).toBe(204);
    expect(res.ended).toBe(true);
    expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
    expect(nextCalled).toBe(false);
  });
});

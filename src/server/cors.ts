/**
 * API CORS for the Chef server (extracted from index.ts, CrazyGames slice 3).
 *
 * The WL client calls the Chef API cross-origin from exactly three kinds of
 * places, and only these receive an Access-Control-Allow-Origin header:
 *  1. the native app webviews (Capacitor/Ionic localhost origins below);
 *  2. hosted browser builds on *.up.railway.app;
 *  3. exact origins listed in the CHEF_CORS_ORIGINS environment variable
 *     (comma-separated) — this is where the CrazyGames game-frame and
 *     preview origins go once the Preview probe (plan slice 2) has captured
 *     them. Nothing is hard-coded for a portal: an origin that is not
 *     configured is not allowed, and look-alike hosts never match because
 *     entries are compared as whole normalized origins.
 *
 * OPTIONS preflights always answer 204 (the historical behaviour); the
 * allow headers are attached only when the origin is allowed, so a
 * disallowed origin's preflight still carries no allow-origin header and
 * the browser blocks the call.
 */

import type { NextFunction, Request, Response } from 'express';

const NATIVE_API_ORIGINS = new Set([
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
]);

const RAILWAY_HOSTED_ORIGIN = /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i;

/**
 * Parse a CHEF_CORS_ORIGINS value into a set of normalized origins.
 * Entries must be bare origins (scheme://host[:port]); anything with a
 * path, query, hash, credentials, or an unparseable shape is dropped
 * (fail closed). Normalization is the URL parser's: scheme and host are
 * lowercased and default ports are removed, so `HTTPS://Example.COM:443/`
 * and `https://example.com` are the same entry.
 */
export function parseCorsOrigins(raw: string | undefined): ReadonlySet<string> {
  const origins = new Set<string>();
  if (!raw) return origins;
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    if (url.username || url.password) continue;
    if (url.search || url.hash) continue;
    if (url.pathname !== '/' && url.pathname !== '') continue;
    origins.add(url.origin);
  }
  return origins;
}

let cachedEnvRaw: string | undefined;
let cachedEnvOrigins: ReadonlySet<string> = new Set();

/** The CHEF_CORS_ORIGINS allowlist, parsed once per distinct env value. */
export function configuredCorsOrigins(): ReadonlySet<string> {
  const raw = process.env.CHEF_CORS_ORIGINS;
  if (raw !== cachedEnvRaw) {
    cachedEnvRaw = raw;
    cachedEnvOrigins = parseCorsOrigins(raw);
  }
  return cachedEnvOrigins;
}

export function isAllowedApiOrigin(
  origin?: string,
  extraOrigins: ReadonlySet<string> = configuredCorsOrigins(),
): boolean {
  if (!origin) return false;
  if (NATIVE_API_ORIGINS.has(origin)) return true;
  // Hosted browser builds are same-origin, but keeping the production host in
  // this allow-list makes API smoke tests and future custom-domain moves safe.
  if (RAILWAY_HOSTED_ORIGIN.test(origin)) return true;
  return extraOrigins.has(origin);
}

export function apiCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isAllowedApiOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

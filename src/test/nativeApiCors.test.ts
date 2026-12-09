import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const serverIndex = readFileSync(resolve(process.cwd(), 'src/server/index.ts'), 'utf8');
// The CORS implementation moved from index.ts to src/server/cors.ts
// (CrazyGames slice 3, for the CHEF_CORS_ORIGINS env allowlist); the
// contract this file pins is unchanged — only its home moved.
const serverCors = readFileSync(resolve(process.cwd(), 'src/server/cors.ts'), 'utf8');

describe('native API CORS contract', () => {
  it('allows Capacitor WebView origins to call server-authoritative Chef API routes', () => {
    expect(serverCors).toContain("'http://localhost'");
    expect(serverCors).toContain("'capacitor://localhost'");
    expect(serverIndex).toContain("app.use('/api', apiCors)");
  });

  it('answers API preflights with the headers required by authenticated Chef POSTs', () => {
    expect(serverCors).toContain('Access-Control-Allow-Origin');
    expect(serverCors).toContain("Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS'");
    expect(serverCors).toContain("Access-Control-Allow-Headers', 'Content-Type,Authorization'");
    expect(serverCors).toContain("req.method === 'OPTIONS'");
    expect(serverCors).toContain('res.status(204).end()');
  });

  it('keeps CORS scoped to /api instead of the static app shell', () => {
    expect(serverIndex).toContain("app.use('/api', apiCors)");
    expect(serverIndex).not.toContain('app.use(apiCors)');
  });
});

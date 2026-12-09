#!/usr/bin/env node
/**
 * Builds the Wasteland Loot client (`wl/`) into `dist/` for web & Capacitor packaging.
 *
 * Outputs:
 *   - dist/bundle.js   (esbuild bundle of wl/src/main.ts)
 *   - dist/index.html  (copied from wl/index.html)
 *   - dist/assets/     (copied from wl/assets/)
 *   - dist/privacy-policy.html, dist/data-deletion.html, dist/support.html,
 *     dist/app-ads.txt (copied from public/ — see below)
 */
import { copyFileSync, cpSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wlDir = join(root, 'wl');
const distDir = join(root, 'dist');

async function main() {
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  const backendMode = (process.env.VITE_BACKEND_MODE ?? 'live').trim().toLowerCase();
  const excludeMockPlugin = {
    name: 'exclude-mock-in-live-build',
    setup(build) {
      build.onResolve({ filter: /^\.\/(mockService|mockBackendAdapter)(\.ts)?$/ }, (args) => ({
        path: args.path,
        namespace: 'live-mock-excluded',
      }));
      build.onLoad({ filter: /.*/, namespace: 'live-mock-excluded' }, () => ({
        contents: `export class MockGameService { constructor() { throw new Error('MockGameService is excluded from live builds.'); } }`,
        loader: 'js',
      }));
    },
  };

  const bundlePath = join(distDir, 'bundle.js');
  await build({
    entryPoints: [join(wlDir, 'src', 'main.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    plugins: backendMode === 'mock' ? [] : [excludeMockPlugin],
    define: {
      __WL_CHEF_URL__: JSON.stringify(process.env.VITE_CHEF_URL ?? ''),
      __WL_BACKEND_MODE__: JSON.stringify(backendMode),
      __WL_GOOGLE_WEB_CLIENT_ID__: JSON.stringify(process.env.VITE_GOOGLE_WEB_CLIENT_ID ?? ''),
      __WL_ADMOB_REWARDED_CACHE_KEY_AD_UNIT_ID__: JSON.stringify(
        process.env.VITE_ADMOB_REWARDED_CACHE_KEY_AD_UNIT_ID ?? '',
      ),
      __WL_ADMOB_REWARDED_BENCH_TIME_AD_UNIT_ID__: JSON.stringify(
        process.env.VITE_ADMOB_REWARDED_BENCH_TIME_AD_UNIT_ID ?? '',
      ),
      __WL_ADMOB_TEST_ADS__: JSON.stringify(process.env.VITE_ADMOB_TEST_ADS ?? ''),
    },
    outfile: bundlePath,
  });

  copyFileSync(join(wlDir, 'index.html'), join(distDir, 'index.html'));
  cpSync(join(wlDir, 'assets'), join(distDir, 'assets'), { recursive: true });

  // Compliance pages + app-ads.txt the Chef server serves from dist/
  // even in app-only mode (COMPLIANCE_PAGES / APP_ADS_TXT_FILE in
  // src/server/webClient.ts) — keep this list tied to those constants.
  // Vite used to copy public/ into dist/ automatically; without this
  // explicit copy the WL build ships a dist/ missing all four files
  // and production 404s them (the Play privacy-policy rejection).
  const publicDir = join(root, 'public');
  for (const file of [
    'privacy-policy.html',
    'data-deletion.html',
    'support.html',
    'app-ads.txt',
  ]) {
    copyFileSync(join(publicDir, file), join(distDir, file));
  }

  const sizeKb = (statSync(bundlePath).size / 1024).toFixed(1);
  console.log(
    `build:wl complete -> dist/bundle.js (${sizeKb} kB), dist/index.html, dist/assets/, ` +
      'dist/{privacy-policy.html,data-deletion.html,support.html,app-ads.txt}',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

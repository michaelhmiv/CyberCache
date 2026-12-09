#!/usr/bin/env node
/**
 * Builds the Wasteland Loot client (`wl/`) into `dist/` for web & Capacitor packaging.
 *
 * Outputs:
 *   - dist/bundle.js   (esbuild bundle of wl/src/main.ts)
 *   - dist/index.html  (copied from wl/index.html)
 *   - dist/assets/     (copied from wl/assets/)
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

  const sizeKb = (statSync(bundlePath).size / 1024).toFixed(1);
  console.log(`build:wl complete -> dist/bundle.js (${sizeKb} kB), dist/index.html, dist/assets/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

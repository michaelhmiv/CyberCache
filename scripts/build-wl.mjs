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

  const bundlePath = join(distDir, 'bundle.js');
  await build({
    entryPoints: [join(wlDir, 'src', 'main.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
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

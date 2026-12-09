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
 *
 * CrazyGames flavour (PLAN.md section 5, slice 1 — packaging only):
 *   VITE_BUILD_FLAVOUR=crazygames VITE_CRAZYGAMES_PHASE=basic npm run build
 * builds into dist-crazygames/ instead of dist/ (the normal output is never
 * clobbered), defines __WL_CRAZYGAMES_BUILD__=true and
 * __WL_CRAZYGAMES_PHASE__="basic"|"full" (default "basic"; normal builds
 * define false / "basic"), injects the CrazyGames SDK v3 script tag into
 * the copied index.html only (replacing the placeholder comment in
 * wl/index.html, which normal builds strip so their output is unchanged),
 * refuses a non-live backend, warns when VITE_CHEF_URL is unset (the
 * bundle then falls back to the production Chef default at runtime), and
 * packs cybercache-crazygames.zip with index.html at the archive root.
 */
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wlDir = join(root, 'wl');
const distDir = join(root, 'dist');
const crazyGamesDistDir = join(root, 'dist-crazygames');
const crazyGamesZipPath = join(root, 'cybercache-crazygames.zip');

const CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const CRAZYGAMES_SDK_TAG = '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>';

function crazyGamesPlaceholderRegex() {
  return /^[ \t]*<!-- __WL_CRAZYGAMES_SDK__ -->[ \t]*\r?\n/gm;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    date: (((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff,
    time: ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff,
  };
}

function collectFiles(dir, baseDir = dir) {
  const files = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      files.push({
        fullPath,
        relPath: relative(baseDir, fullPath).split(sep).join('/'),
        size: statSync(fullPath).size,
      });
    }
  }
  return files;
}

/**
 * Minimal zip writer (deflate, no external tools, no dependencies):
 * local headers + central directory + end record, entries at their
 * archive-relative paths so index.html lands at the archive root.
 */
function writeZipArchive(zipPath, files) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  for (const file of files) {
    const data = readFileSync(file.fullPath);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const { date, time } = dosDateTime(statSync(file.fullPath).mtime);
    const nameBuffer = Buffer.from(file.relPath, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(time, 10);
    localHeader.writeUInt16LE(date, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localChunks.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(time, 12);
    centralHeader.writeUInt16LE(date, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralChunks.push(centralHeader, nameBuffer);

    offset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(files.length, 8);
  endRecord.writeUInt16LE(files.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(offset, 16);

  writeFileSync(zipPath, Buffer.concat([...localChunks, ...centralChunks, endRecord]));
}

async function main() {
  const backendMode = (process.env.VITE_BACKEND_MODE ?? 'live').trim().toLowerCase();

  const buildFlavour = (process.env.VITE_BUILD_FLAVOUR ?? '').trim().toLowerCase();
  if (buildFlavour !== '' && buildFlavour !== 'crazygames') {
    throw new Error(
      `build-wl: unknown VITE_BUILD_FLAVOUR "${buildFlavour}" (expected "crazygames" or unset).`,
    );
  }
  const isCrazyGamesBuild = buildFlavour === 'crazygames';

  const crazyGamesPhaseInput = (process.env.VITE_CRAZYGAMES_PHASE ?? 'basic').trim().toLowerCase();
  if (isCrazyGamesBuild && crazyGamesPhaseInput !== 'basic' && crazyGamesPhaseInput !== 'full') {
    throw new Error(
      `build-wl: unknown VITE_CRAZYGAMES_PHASE "${crazyGamesPhaseInput}" (expected "basic" or "full").`,
    );
  }
  const crazyGamesPhase = isCrazyGamesBuild ? crazyGamesPhaseInput : 'basic';

  if (isCrazyGamesBuild && backendMode !== 'live') {
    throw new Error(
      `build-wl: the CrazyGames flavour requires the live backend (VITE_BACKEND_MODE=live), got "${backendMode}" — ` +
        'a mock CrazyGames package is nonsense (the mock-exclusion plugin must be the active path).',
    );
  }
  if (isCrazyGamesBuild && !(process.env.VITE_CHEF_URL ?? '').trim()) {
    console.warn(
      'build-wl: WARNING: VITE_CHEF_URL is not set for the CrazyGames flavour build; the bundle will ' +
        'fall back to the production Chef default (https://chef-production.up.railway.app, from ' +
        'wl/src/api/liveAdapter.ts) at runtime. Set VITE_CHEF_URL explicitly if that is not intended.',
    );
  }

  const outDir = isCrazyGamesBuild ? crazyGamesDistDir : distDir;
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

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

  const bundlePath = join(outDir, 'bundle.js');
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
      __WL_CRAZYGAMES_BUILD__: isCrazyGamesBuild ? 'true' : 'false',
      __WL_CRAZYGAMES_PHASE__: JSON.stringify(crazyGamesPhase),
    },
    outfile: bundlePath,
  });

  const indexSource = readFileSync(join(wlDir, 'index.html'), 'utf8');
  const placeholderCount = (indexSource.match(crazyGamesPlaceholderRegex()) ?? []).length;
  if (placeholderCount !== 1) {
    throw new Error(
      `build-wl: expected exactly one CrazyGames SDK placeholder comment in wl/index.html, found ${placeholderCount}.`,
    );
  }
  const indexOutput = indexSource.replace(crazyGamesPlaceholderRegex(), () =>
    isCrazyGamesBuild ? `  ${CRAZYGAMES_SDK_TAG}\n` : '',
  );
  if (isCrazyGamesBuild) {
    const sdkTagCount = indexOutput.split(CRAZYGAMES_SDK_TAG).length - 1;
    const sdkTagIndex = indexOutput.indexOf(CRAZYGAMES_SDK_TAG);
    const bundleIndex = indexOutput.indexOf('src="bundle.js"');
    if (sdkTagCount !== 1 || sdkTagIndex < 0 || bundleIndex < 0 || sdkTagIndex > bundleIndex) {
      throw new Error('build-wl: CrazyGames SDK tag must appear exactly once in index.html, before bundle.js.');
    }
  } else if (indexOutput.includes(CRAZYGAMES_SDK_TAG) || indexOutput.includes(CRAZYGAMES_SDK_URL)) {
    throw new Error('build-wl: the CrazyGames SDK tag must never appear in a normal build output.');
  }
  writeFileSync(join(outDir, 'index.html'), indexOutput);
  cpSync(join(wlDir, 'assets'), join(outDir, 'assets'), { recursive: true });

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
    copyFileSync(join(publicDir, file), join(outDir, file));
  }

  const sizeKb = (statSync(bundlePath).size / 1024).toFixed(1);
  if (!isCrazyGamesBuild) {
    console.log(
      `build:wl complete -> dist/bundle.js (${sizeKb} kB), dist/index.html, dist/assets/, ` +
        'dist/{privacy-policy.html,data-deletion.html,support.html,app-ads.txt}',
    );
    return;
  }

  console.log(
    `build:wl complete -> dist-crazygames/bundle.js (${sizeKb} kB), dist-crazygames/index.html ` +
      `(CrazyGames SDK tag injected, phase=${crazyGamesPhase}), dist-crazygames/assets/, ` +
      'dist-crazygames/{privacy-policy.html,data-deletion.html,support.html,app-ads.txt}',
  );

  const packFiles = collectFiles(outDir);
  if (!packFiles.some((file) => file.relPath === 'index.html')) {
    throw new Error('build-wl: dist-crazygames/index.html is missing; cannot pack the CrazyGames zip.');
  }
  writeZipArchive(crazyGamesZipPath, packFiles);
  const zipBytes = statSync(crazyGamesZipPath).size;
  const uncompressedBytes = packFiles.reduce((sum, file) => sum + file.size, 0);
  console.log(
    `build:wl CrazyGames pack -> cybercache-crazygames.zip (${packFiles.length} files, ` +
      `${zipBytes} zip bytes, ${uncompressedBytes} bytes uncompressed)`,
  );
  const largestFiles = [...packFiles]
    .sort((a, b) => b.size - a.size || a.relPath.localeCompare(b.relPath))
    .slice(0, 5);
  console.log('build:wl largest files:');
  for (const file of largestFiles) {
    console.log(`  ${file.size} ${file.relPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

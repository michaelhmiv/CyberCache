/**
 * Lossless WebP conversion pipeline for the shipped sprite payload
 * (MWG performance program PR D, 2026-12-01).
 *
 * What it does:
 *   - Converts the manifest sprite families whose consumers are all
 *     URL-based (browser <img>/canvas/Pixi platform decoders) from PNG
 *     to LOSSLESS WebP, in place, and rewrites manifest.json srcs.
 *   - Every conversion is gated by a DECODE-COMPARE: the produced
 *     WebP is decoded back to PNG with dwebp and both PNGs are decoded
 *     with the repo's own codec (src/lib/pixel/pngCodec.ts); the RGBA
 *     buffers must be byte-identical, dimensions included. Any
 *     mismatch aborts the run (exit 1) before anything is committed —
 *     the workflow only commits a fully green run.
 *   - A file whose WebP is not smaller than its PNG stays PNG
 *     (recorded as no-gain, not a failure).
 *   - Right-sizes the two public icons to their slots
 *     (cybercache-logo.png -> 180x180 apple-touch-icon,
 *     favicon.png -> 48x48), via sharp when available.
 *
 * Tooling (deliberate): conversion uses the official libwebp binaries
 * (cwebp -lossless -exact) because sharp/libvips premultiplies on
 * save and zeroes the RGB stored under fully transparent pixels —
 * chroma-keyed sprites carry residue RGB there, so the sharp path
 * cannot pass a byte-identical decode-compare. cwebp -exact
 * preserves the full RGBA signal; verified byte-identical on the
 * sample batch (see cybercache-prep/mwg-audit/perf-pr-d-log.md).
 *
 * Scope exclusions (recorded in the report, by design):
 *   - Sprite families whose shipped bytes are DECODED or BYTE-COPIED
 *     by the repo's node-side tooling (the golden renderer
 *     src/test/golden/goldenScenes.ts, the wiki generator
 *     scripts/wiki-gen/images-w6.ts, the painted-render tests) stay
 *     PNG: that tooling's only codec is pngCodec.ts, which is
 *     PNG-only. Converting them is a separate toolchain program
 *     (a node WebP decoder), not an asset swap.
 *   - The zone-/arena- JPG paintings stay JPG: wiki-gen byte-copies
 *     them into wiki plates, so their format is part of the wiki's
 *     generated output.
 *   - src/assets/icons stays PNG: the icon masters pipeline
 *     (scripts/build-icon-masters.py) emits palette PNGs and
 *     src/test/iconMasters.test.ts pins PNG chunk structure
 *     (PLTE/tRNS) as the production invariant.
 *
 * Usage (on the Actions runner, see .github/workflows/sprites-webp.yml):
 *   npx tsx scripts/convert-sprites-webp.ts \
 *     --cwebp <path> --dwebp <path> --report <path>
 * Idempotent: entries already pointing at .webp are skipped.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { decodePng, type RgbaImage } from '../src/lib/pixel/pngCodec';

const REPO_ROOT = join(__dirname, '..');
const PIXEL_DIR = join(REPO_ROOT, 'src/assets/pixel');
const MANIFEST_PATH = join(PIXEL_DIR, 'manifest.json');

/** Manifest sprite-id prefixes converted by this pipeline. */
const INCLUDE_PREFIXES = [
  'skill-',
  'camp-',
  'item-',
  'mat-',
  'aprop-',
  'crate-',
  'wallet-',
  'vista-',
];

/** Individual manifest sprite ids converted alongside the prefixes. */
const INCLUDE_IDS = ['crate'];

/** Non-manifest shipped images converted by the same gate. */
const EXTRA_FILES = [join(REPO_ROOT, 'src/assets/auth-banner.png')];

const EXCLUSIONS: { scope: string; reason: string }[] = [
  {
    scope: 'manifest family belt- (11 sprites, 40,009 B)',
    reason:
      'the belt props are decoded by src/test/gearMounts.test.tsx raster proofs (composePartSet loader) through the gear keying in src/lib/pixel/gearMounts.ts — pngCodec-only node path, same exclusion class as the other node-decoded families',
  },
  {
    scope: 'manifest families set-/gear-/vehicle-/legendary-painting-/weapon-base-/boss-/enemy-/elite-/brute-/prop-/part-/rig-/hunter-/status-/glyph-',
    reason:
      'shipped bytes are decoded by node-side tooling (golden renderer, wiki-gen, painted-render tests) whose only codec is the pure-TS PNG codec (pngCodec.ts); needs a node WebP decoder program first',
  },
  {
    scope: 'manifest families zone-/arena- (JPEG paintings)',
    reason:
      'wiki-gen byte-copies them into wiki plates; their format is part of the generated wiki output',
  },
  {
    scope: 'src/assets/icons (261 palette PNGs, 639,302 B)',
    reason:
      'icon masters pipeline emits palette PNGs and src/test/iconMasters.test.ts pins PNG chunk structure (PLTE/tRNS) as the production invariant',
  },
  {
    scope: 'public/og-image.png (203,621 B)',
    reason:
      'social-card image, not named in the PR D brief; PNG kept as the scraper-safe common denominator',
  },
  {
    scope: 'test fixtures (src/test/golden/**, scripts/wiki-gen/assets/**, docs/pixel-samples/**)',
    reason: 'not shipped payload; golden baselines are comparison references',
  },
];

interface FileRecord {
  target: string;
  before: number;
  after: number | null;
  result: 'converted' | 'kept-no-gain' | 'already-webp';
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function imagesIdentical(a: RgbaImage, b: RgbaImage): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  if (a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) return false;
  }
  return true;
}

async function main(): Promise<void> {
  const cwebp = arg('cwebp', 'cwebp');
  const dwebp = arg('dwebp', 'dwebp');
  const reportPath = arg('report', join(REPO_ROOT, 'webp-conversion-report.json'));
  const toolVersion = execFileSync(cwebp, ['-version'], { encoding: 'utf8' }).trim();

  const tmp = mkdtempSync(join(tmpdir(), 'webp-convert-'));
  const manifestText = readFileSync(MANIFEST_PATH, 'utf8');
  const manifest = JSON.parse(manifestText) as {
    sprites: Record<string, { src: string }>;
  };

  const records: FileRecord[] = [];
  const failures: string[] = [];
  let manifestReplacements = 0;
  let newManifestText = manifestText;

  const convertOne = (absPath: string, label: string): 'converted' | 'kept' | 'skip' => {
    if (!existsSync(absPath)) {
      failures.push(`${label}: source file missing: ${absPath}`);
      return 'skip';
    }
    const srcBytes = new Uint8Array(readFileSync(absPath));
    let srcImg: RgbaImage;
    try {
      srcImg = decodePng(srcBytes);
    } catch (err) {
      failures.push(`${label}: source outside repo codec class: ${String(err)}`);
      return 'skip';
    }
    const webpPath = join(tmp, `${basename(absPath, '.png')}.webp`);
    const backPath = join(tmp, `${basename(absPath, '.png')}.back.png`);
    execFileSync(cwebp, ['-quiet', '-lossless', '-exact', '-z', '9', absPath, '-o', webpPath]);
    execFileSync(dwebp, ['-quiet', webpPath, '-o', backPath]);
    let backImg: RgbaImage;
    try {
      backImg = decodePng(new Uint8Array(readFileSync(backPath)));
    } catch (err) {
      failures.push(`${label}: decoded-back PNG outside repo codec class: ${String(err)}`);
      return 'skip';
    }
    if (!imagesIdentical(srcImg, backImg)) {
      failures.push(`${label}: DECODE-COMPARE MISMATCH — conversion is not pixel-identical`);
      return 'skip';
    }
    const webpSize = statSync(webpPath).size;
    if (webpSize >= srcBytes.length) {
      records.push({ target: label, before: srcBytes.length, after: null, result: 'kept-no-gain' });
      return 'kept';
    }
    const destPath = absPath.replace(/\.png$/, '.webp');
    writeFileSync(destPath, readFileSync(webpPath));
    unlinkSync(absPath);
    records.push({ target: label, before: srcBytes.length, after: webpSize, result: 'converted' });
    return 'converted';
  };

  // Manifest sprites.
  for (const [id, entry] of Object.entries(manifest.sprites)) {
    if (!INCLUDE_PREFIXES.some((p) => id.startsWith(p)) && !INCLUDE_IDS.includes(id)) continue;
    if (entry.src.endsWith('.webp')) {
      records.push({ target: id, before: 0, after: null, result: 'already-webp' });
      continue;
    }
    if (!entry.src.endsWith('.png')) continue;
    const absPath = join(PIXEL_DIR, entry.src);
    const outcome = convertOne(absPath, id);
    if (outcome === 'converted') {
      const oldRef = entry.src;
      const newRef = entry.src.replace(/\.png$/, '.webp');
      const occurrences = newManifestText.split(oldRef).length - 1;
      if (occurrences !== 1) {
        failures.push(`${id}: manifest src ${oldRef} occurs ${occurrences} times, expected 1`);
      } else {
        newManifestText = newManifestText.replace(oldRef, newRef);
        manifestReplacements++;
      }
    }
  }

  // Extra shipped images (import sites are updated in the same PR).
  for (const absPath of EXTRA_FILES) {
    if (absPath.endsWith('.png') && existsSync(absPath)) {
      convertOne(absPath, 'src/assets/auth-banner.png');
    }
  }

  // Public icons: right-size to slot (a deliberate resample, not a
  // format conversion — PNG stays for apple-touch-icon/favicon).
  const publicIcons: { file: string; from: string; to: string; before: number; after: number }[] = [];
  try {
    const sharp = (await import('sharp')).default as typeof import('sharp');
    const jobs = [
      { file: join(REPO_ROOT, 'public/cybercache-logo.png'), size: 180 },
      { file: join(REPO_ROOT, 'public/favicon.png'), size: 48 },
    ];
    for (const job of jobs) {
      const meta = await sharp(job.file).metadata();
      const before = statSync(job.file).size;
      if (meta.width && meta.width > job.size) {
        const out = await sharp(job.file).resize(job.size, job.size).png().toBuffer();
        writeFileSync(job.file, out);
        publicIcons.push({
          file: basename(job.file),
          from: `${meta.width}x${meta.height}`,
          to: `${job.size}x${job.size}`,
          before,
          after: out.length,
        });
      }
    }
  } catch {
    console.warn('sharp unavailable — public icon right-sizing skipped');
  }

  if (failures.length > 0) {
    console.error(`\nCONVERSION ABORTED — ${failures.length} failure(s):`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }

  if (manifestReplacements > 0) {
    writeFileSync(MANIFEST_PATH, newManifestText);
  }

  const converted = records.filter((r) => r.result === 'converted');
  const totalBefore = converted.reduce((s, r) => s + r.before, 0);
  const totalAfter = converted.reduce((s, r) => s + (r.after ?? 0), 0);
  const report = {
    tool: `libwebp cwebp/dwebp ${toolVersion}`,
    gate: 'decode-compare via repo pngCodec: RGBA byte-identical (incl. RGB under full transparency)',
    convertedCount: converted.length,
    keptNoGain: records.filter((r) => r.result === 'kept-no-gain').map((r) => r.target),
    convertedBytesBefore: totalBefore,
    convertedBytesAfter: totalAfter,
    publicIcons,
    exclusions: EXCLUSIONS,
    records,
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(
    `converted ${converted.length} files: ${totalBefore} -> ${totalAfter} B ` +
      `(-${totalBefore - totalAfter} B, ${(100 * (1 - totalAfter / Math.max(1, totalBefore))).toFixed(1)}%); ` +
      `manifest srcs rewritten: ${manifestReplacements}; public icons: ${JSON.stringify(publicIcons)}`,
  );
}

void main();

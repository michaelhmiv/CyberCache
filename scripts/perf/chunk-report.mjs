/**
 * Chunk report — MWG performance program PR A ("Measure").
 *
 * Analyzes a production build's dist/ output and tables what PR E
 * (vendor chunking) needs to decide from evidence instead of
 * suspicion:
 *   - every JS chunk's shipped size (raw + gzip),
 *   - the entry chunk (the one index.html loads) and its module
 *     composition by package / app source,
 *   - the framer-motion family's footprint (framer-motion +
 *     motion-dom + motion-utils), in the entry chunk and overall,
 *   - the entry chunk's static/dynamic import edges.
 *
 * Method: per-module attribution comes from the build's sourcemaps
 * (`sourcesContent` byte lengths) — PRE-minification source bytes.
 * Percentages therefore show composition, not shipped bytes; the
 * shipped truth is the raw/gzip columns. Build with sourcemaps:
 *   npm run build -- --sourcemap
 *
 * Usage:
 *   node scripts/perf/chunk-report.mjs [--dist dist] [--out report.md]
 * The markdown report goes to stdout and, when --out is given, to
 * that file as well.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.resolve(ROOT, argValue('--dist', 'dist'));
const OUT = argValue('--out', null);

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const pct = (part, whole) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—');

function walk(dir, ext, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, ext, acc);
    else if (entry.name.endsWith(ext)) acc.push(full);
  }
  return acc;
}

/** 'node_modules/framer-motion/dist/es/index.mjs' → 'framer-motion';
 *  'src/App.tsx' → '(app src)'; anything else → '(other)'. */
function moduleOwner(source) {
  const normalized = source.replace(/\\/g, '/');
  const nm = normalized.lastIndexOf('node_modules/');
  if (nm >= 0) {
    const rest = normalized.slice(nm + 'node_modules/'.length);
    const parts = rest.split('/');
    return parts[0].startsWith('@') && parts[1] ? `${parts[0]}/${parts[1]}` : parts[0];
  }
  if (/(^|\/)src\//.test(normalized)) return '(app src)';
  return '(other)';
}

const FRAMER_FAMILY = new Set(['framer-motion', 'motion-dom', 'motion-utils']);

function analyzeChunk(file) {
  const code = fs.readFileSync(file);
  const raw = code.length;
  const gzip = zlib.gzipSync(code, { level: 9 }).length;
  const owners = new Map();
  let attributed = 0;
  const mapFile = `${file}.map`;
  if (fs.existsSync(mapFile)) {
    try {
      const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      const sources = map.sources ?? [];
      const contents = map.sourcesContent ?? [];
      sources.forEach((source, i) => {
        const bytes = contents[i] ? Buffer.byteLength(contents[i]) : 0;
        if (!bytes) return;
        attributed += bytes;
        const owner = moduleOwner(source);
        owners.set(owner, (owners.get(owner) ?? 0) + bytes);
      });
    } catch {
      /* a chunk without a readable map still reports its sizes */
    }
  }
  // Import edges, read off the built code: `from"./x.js"` /
  // `import"./x.js"` are static; `import("./x.js")` is dynamic.
  const text = code.toString('utf8');
  const staticEdges = new Set();
  const dynamicEdges = new Set();
  for (const m of text.matchAll(/(?:from|import)\s*["']\.\/([\w.-]+\.js)["']/g)) staticEdges.add(m[1]);
  for (const m of text.matchAll(/import\s*\(\s*["']\.\/([\w.-]+\.js)["']\s*\)/g)) dynamicEdges.add(m[1]);
  return {
    name: path.basename(file),
    raw,
    gzip,
    owners,
    attributed,
    staticEdges: [...staticEdges],
    dynamicEdges: [...dynamicEdges],
  };
}

if (!fs.existsSync(DIST)) {
  console.error(`dist not found at ${DIST} — run a production build first (npm run build -- --sourcemap)`);
  process.exit(1);
}

const chunkFiles = walk(DIST, '.js').filter((f) => !f.endsWith('.js.map'));
const chunks = chunkFiles.map(analyzeChunk).sort((a, b) => b.raw - a.raw);
const totalRaw = chunks.reduce((a, c) => a + c.raw, 0);
const totalGzip = chunks.reduce((a, c) => a + c.gzip, 0);

const indexHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const entryMatch = indexHtml.match(/<script[^>]+type="module"[^>]+src="[^"]*\/([\w.-]+\.js)"/);
const entryName = entryMatch?.[1] ?? null;
const entry = chunks.find((c) => c.name === entryName) ?? null;

const cssFiles = walk(DIST, '.css');
const cssRaw = cssFiles.reduce((a, f) => a + fs.statSync(f).size, 0);

// Framer-motion family rollup across all chunks + inside the entry.
const familyByPackage = new Map();
let familyInEntry = 0;
for (const chunk of chunks) {
  for (const [owner, bytes] of chunk.owners) {
    if (!FRAMER_FAMILY.has(owner)) continue;
    familyByPackage.set(owner, (familyByPackage.get(owner) ?? 0) + bytes);
    if (entry && chunk.name === entry.name) familyInEntry += bytes;
  }
}
const familyTotal = [...familyByPackage.values()].reduce((a, b) => a + b, 0);

const lines = [];
lines.push('# Chunk report — CyberCache production build');
lines.push('');
lines.push(`Generated ${new Date().toISOString()} from \`${path.relative(ROOT, DIST)}\` (sourcemap build).`);
lines.push('Per-module bytes are sourcemap `sourcesContent` lengths (pre-minification): composition, not shipped size.');
lines.push('Shipped truth = the raw / gzip columns.');
lines.push('');
lines.push(`**JS total:** ${kb(totalRaw)} raw · ${kb(totalGzip)} gzip across ${chunks.length} chunks. **CSS total:** ${kb(cssRaw)} raw.`);
if (entry) {
  lines.push(`**Entry chunk:** \`${entry.name}\` — ${kb(entry.raw)} raw (${pct(entry.raw, totalRaw)} of JS) · ${kb(entry.gzip)} gzip.`);
}
lines.push('');
lines.push('## Chunks by shipped size');
lines.push('');
lines.push('| Chunk | Raw | Gzip | % of JS (raw) | Role |');
lines.push('|---|---:|---:|---:|---|');
for (const chunk of chunks) {
  const role = entry && chunk.name === entry.name ? 'entry' : 'lazy/dynamic';
  lines.push(`| \`${chunk.name}\` | ${kb(chunk.raw)} | ${kb(chunk.gzip)} | ${pct(chunk.raw, totalRaw)} | ${role} |`);
}
lines.push('');

if (entry) {
  lines.push(`## Entry chunk composition — \`${entry.name}\``);
  lines.push('');
  lines.push(`Attributed source bytes: ${kb(entry.attributed)}. Shares are of attributed bytes.`);
  lines.push('');
  lines.push('| Owner | Source bytes | Share |');
  lines.push('|---|---:|---:|');
  const owners = [...entry.owners.entries()].sort((a, b) => b[1] - a[1]);
  for (const [owner, bytes] of owners.slice(0, 15)) {
    lines.push(`| ${owner} | ${kb(bytes)} | ${pct(bytes, entry.attributed)} |`);
  }
  const rest = owners.slice(15).reduce((a, [, b]) => a + b, 0);
  if (rest > 0) lines.push(`| (remaining ${owners.length - 15} owners) | ${kb(rest)} | ${pct(rest, entry.attributed)} |`);
  lines.push('');
  lines.push('### Entry chunk import edges');
  lines.push('');
  lines.push(`Static: ${entry.staticEdges.length ? entry.staticEdges.map((e) => `\`${e}\``).join(', ') : '(none)'}`);
  lines.push('');
  lines.push(`Dynamic: ${entry.dynamicEdges.length ? entry.dynamicEdges.map((e) => `\`${e}\``).join(', ') : '(none)'}`);
  lines.push('');
}

lines.push('## Framer-motion family (framer-motion + motion-dom + motion-utils)');
lines.push('');
if (familyTotal === 0) {
  lines.push('No framer-motion family modules found in any chunk map.');
} else {
  lines.push('| Package | Source bytes (all chunks) |');
  lines.push('|---|---:|');
  for (const [pkg, bytes] of [...familyByPackage.entries()].sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${pkg} | ${kb(bytes)} |`);
  }
  lines.push('');
  lines.push(
    entry
      ? `In the entry chunk: **${kb(familyInEntry)}** of source bytes (${pct(familyInEntry, entry.attributed)} of the entry's attributed bytes).`
      : 'Entry chunk not identified; family-in-entry not computed.',
  );
}
lines.push('');

const report = lines.join('\n');
console.log(report);
if (OUT) {
  const outPath = path.resolve(ROOT, OUT);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, report);
  console.error(`wrote ${outPath}`);
}

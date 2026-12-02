/**
 * Chunk-budget pins for the entry's static import graph (PR-04, boot
 * import split; baseline: docs/perf-baseline-2026-12-01.md).
 *
 * The 2026-12-01 measurement found the entry chunk lean (6.7% of JS)
 * but its STATIC graph dragging two heavy chunks at boot: the PxIcon
 * chunk (830 KB — fn-* painting bytes base64-inlined) and the chunk
 * named for skillTreeVisuals (623 KB — inlined sprite bytes + data).
 * These tests pin the structural fixes so the weight cannot quietly
 * come back:
 *
 *  1. Raster assets are never inlined into JS (vite.config.ts carries
 *     an assetsInlineLimit callback that refuses png/webp/jpg/gif).
 *  2. The extended painted-icon atlas is NOT reachable from the
 *     entry's static import graph — it loads with the lazy screens or
 *     App's idle warm-up. The shell/HUD core set stays reachable.
 *  3. src/content/actionSkills.ts (a boot-path content consumer) reads
 *     skill-tree identity from the lightweight skillTreeMeta module,
 *     not the visual registry.
 *
 * The numeric before/after (chunk report + LoAF) lives in
 * docs/perf-boot-split.md and the perf-measure CI lane; this suite
 * pins the graph shape that produces those numbers.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');

function resolveSpecifier(spec: string, fromFile: string): string | null {
  let base: string | null = null;
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2));
  else if (spec.startsWith('./') || spec.startsWith('../')) base = resolve(dirname(fromFile), spec);
  if (!base) return null; // bare package specifier — not app graph
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.json`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && !candidate.endsWith('.json')) return candidate;
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const STATIC_IMPORT_RE =
  /(?:^|\n)\s*(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+)['"]([^'"]+)['"]/g;

/** Every file reachable from `entry` through STATIC imports only. */
function staticGraph(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(STATIC_IMPORT_RE)) {
      const target = resolveSpecifier(match[1], file);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return seen;
}

describe('entry static import graph — chunk budget (PR-04)', () => {
  const graph = staticGraph(join(SRC, 'main.tsx'));

  it('does not statically reach the extended painted-icon atlas', () => {
    expect(graph.has(join(SRC, 'lib/pixel/iconPaintingsExtended.ts'))).toBe(false);
  });

  it('does statically reach the core painted-icon set (shell/HUD glyphs)', () => {
    expect(graph.has(join(SRC, 'lib/pixel/iconPaintingsCore.ts'))).toBe(true);
  });

  it('keeps the core painting census small (shell/HUD only)', async () => {
    const { CORE_PAINTED_GLYPHS } = await import('@/lib/pixel/iconPaintingsCore');
    expect(CORE_PAINTED_GLYPHS.length).toBeLessThanOrEqual(20);
  });

  it('actionSkills reads skill-tree identity from skillTreeMeta, not the visual registry', () => {
    const text = readFileSync(join(SRC, 'content/actionSkills.ts'), 'utf8');
    expect(text).toContain("from '../constants/skillTreeMeta'");
    expect(text).not.toContain('skillTreeVisuals');
  });

  it('skillTreeVisuals derives from skillTreeMeta (single meta source)', () => {
    const text = readFileSync(join(SRC, 'constants/skillTreeVisuals.ts'), 'utf8');
    expect(text).toContain("from './skillTreeMeta'");
  });

  it('vite never inlines raster image bytes into JS chunks', () => {
    const config = readFileSync(join(ROOT, 'vite.config.ts'), 'utf8');
    expect(config).toContain('assetsInlineLimit');
    expect(config).toMatch(/png\|webp/);
  });
});

/**
 * MWG performance program PR B (brief: cybercache-prep/mwg-audit/
 * perf-brief.md; Modern Web Guidance v1.0.3, pinned) — the brand
 * fonts are self-hosted:
 *
 *  - src/index.css carries NO Google Fonts @import (the three-deep
 *    cold-start chain HTML → CSS → Google CSS → font files is gone).
 *  - Both families are declared with local @font-face rules whose
 *    subset split and unicode-ranges mirror exactly what Google
 *    Fonts served for the old @import (Bebas Neue 400: latin +
 *    latin-ext; Chakra Petch 400/600/700: thai + vietnamese +
 *    latin-ext + latin), each with font-display: swap.
 *  - Every referenced woff2 exists in public/fonts/ and is a real
 *    woff2 binary (wOF2 magic).
 *  - index.html preloads only the two latin body faces (Chakra
 *    Petch 400 + 700) — the MWG preload-priority cap.
 *  - The body rule carries font-size-adjust: from-font so a
 *    fallback swap cannot reflow text at a different x-height.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve('src/index.css'), 'utf8');
const html = readFileSync(resolve('index.html'), 'utf8');

const EXPECTED_FACES: Array<{ family: string; weight: number; file: string }> = [
  { family: 'Bebas Neue', weight: 400, file: 'bebas-neue-400-latin-ext.woff2' },
  { family: 'Bebas Neue', weight: 400, file: 'bebas-neue-400-latin.woff2' },
  { family: 'Chakra Petch', weight: 400, file: 'chakra-petch-400-thai.woff2' },
  { family: 'Chakra Petch', weight: 400, file: 'chakra-petch-400-vietnamese.woff2' },
  { family: 'Chakra Petch', weight: 400, file: 'chakra-petch-400-latin-ext.woff2' },
  { family: 'Chakra Petch', weight: 400, file: 'chakra-petch-400-latin.woff2' },
  { family: 'Chakra Petch', weight: 600, file: 'chakra-petch-600-thai.woff2' },
  { family: 'Chakra Petch', weight: 600, file: 'chakra-petch-600-vietnamese.woff2' },
  { family: 'Chakra Petch', weight: 600, file: 'chakra-petch-600-latin-ext.woff2' },
  { family: 'Chakra Petch', weight: 600, file: 'chakra-petch-600-latin.woff2' },
  { family: 'Chakra Petch', weight: 700, file: 'chakra-petch-700-thai.woff2' },
  { family: 'Chakra Petch', weight: 700, file: 'chakra-petch-700-vietnamese.woff2' },
  { family: 'Chakra Petch', weight: 700, file: 'chakra-petch-700-latin-ext.woff2' },
  { family: 'Chakra Petch', weight: 700, file: 'chakra-petch-700-latin.woff2' },
];

/** Extract the @font-face block whose src points at `file`. */
function faceBlockFor(file: string): string {
  const blocks = css.match(/@font-face\s*{[^}]*}/g) ?? [];
  const hit = blocks.find((b) => b.includes(`/fonts/${file}`));
  if (!hit) throw new Error(`no @font-face block references ${file}`);
  return hit;
}

describe('self-hosted brand fonts (MWG performance PR B)', () => {
  it('has no Google Fonts request left in the stylesheet', () => {
    expect(css).not.toContain('fonts.googleapis.com');
    expect(css).not.toContain('fonts.gstatic.com');
    expect(css).not.toMatch(/@import\s+url\(['"]?https?:/);
  });

  it('declares exactly the mirrored subset faces, each with swap + unicode-range', () => {
    const blocks = css.match(/@font-face\s*{[^}]*}/g) ?? [];
    expect(blocks).toHaveLength(EXPECTED_FACES.length);
    for (const face of EXPECTED_FACES) {
      const block = faceBlockFor(face.file);
      expect(block).toContain(`font-family: '${face.family}'`);
      expect(block).toContain(`font-weight: ${face.weight}`);
      expect(block).toContain('font-display: swap');
      expect(block).toContain('unicode-range:');
    }
  });

  it('keeps the latin unicode-range identical to what Google served', () => {
    // The latin range from the css2 response for both families.
    const LATIN =
      'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
    expect(faceBlockFor('bebas-neue-400-latin.woff2')).toContain(LATIN);
    expect(faceBlockFor('chakra-petch-400-latin.woff2')).toContain(LATIN);
    expect(faceBlockFor('chakra-petch-600-latin.woff2')).toContain(LATIN);
    expect(faceBlockFor('chakra-petch-700-latin.woff2')).toContain(LATIN);
  });

  it('ships every referenced file as a real woff2 binary', () => {
    for (const face of EXPECTED_FACES) {
      const bytes = readFileSync(resolve(`public/fonts/${face.file}`));
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('wOF2');
      expect(bytes.length).toBeGreaterThan(1000);
    }
  });

  it('preloads only the two latin body faces in index.html', () => {
    const preloads = html.match(/<link rel="preload" as="font"[^>]*>/g) ?? [];
    expect(preloads).toHaveLength(2);
    expect(html).toContain('href="/fonts/chakra-petch-400-latin.woff2"');
    expect(html).toContain('href="/fonts/chakra-petch-700-latin.woff2"');
    for (const tag of preloads) {
      expect(tag).toContain('type="font/woff2"');
      expect(tag).toContain('crossorigin');
    }
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });

  it('normalizes fallback sizing with font-size-adjust: from-font', () => {
    expect(css).toContain('font-size-adjust: from-font');
  });
});

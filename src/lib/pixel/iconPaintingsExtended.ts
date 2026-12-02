// ── Extended painted icons — the lazy atlas (PR-04 boot import split) ───────
// Every fn-* painting outside the shell/HUD core set
// (iconPaintingsCore.ts). This module is a separate chunk: it is NOT
// statically imported by the entry graph. It registers its URL table
// as a side effect when it evaluates, which happens when:
//   - a React.lazy screen module imports it (every screen in App.tsx's
//     lazy registry does, so a screen's glyphs are painted before the
//     screen first renders), or
//   - App's idle warm-up dynamically imports it after first paint.
// Until it lands, <PxIcon> renders the glyph's stencil SVG — the same
// fallback glyphs without paintings have always used — and swaps to
// the painting on registration (see iconPaintingRegistry.ts).

import { registerIconPaintings } from './iconPaintingRegistry';

const modules = import.meta.glob<string>(
  [
    '@/assets/icons/fn-*.png',
    '!@/assets/icons/fn-{anvil,calendar,check,chevL,chevR,clock,cog,coin,crate,key,nodes,orders,wheel}*.png',
  ],
  { eager: true, query: '?url', import: 'default' },
);

const table: Record<string, string> = {};
for (const [path, url] of Object.entries(modules)) {
  const stem = path.split('/').pop()!.replace(/\.png$/, '');
  table[stem] = url;
}
registerIconPaintings(table);

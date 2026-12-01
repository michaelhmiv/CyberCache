// ── Core painted icons — the shell/HUD set (PR-04 boot import split) ────────
// The glyphs the app shell itself renders before any lazy screen can
// load: App's back affordance, ResourceBar, VehicleStripChip, and
// DashboardTopBar's claim-chip row (census: the PxIcon names appearing
// in src/App.tsx, src/components/layout/{ResourceBar,VehicleStripChip}
// and src/components/dashboard/DashboardTopBar.tsx, plus LoginStreak's
// fixed `check`). These stay on the entry's static graph — as a URL
// table only; since the vite de-inlining change the painting BYTES are
// separate files the browser fetches when an <img> references them.
// Every other fn-* painting lives in iconPaintingsExtended.ts.

import { registerIconPaintings } from './iconPaintingRegistry';

/** The core glyph census. Keep in step with the shell files above. */
export const CORE_PAINTED_GLYPHS: readonly string[] = [
  'anvil',
  'calendar',
  'check',
  'chevL',
  'chevR',
  'clock',
  'cog',
  'coin',
  'crate',
  'key',
  'nodes',
  'orders',
  'wheel',
];

const modules = import.meta.glob<string>(
  '@/assets/icons/fn-{anvil,calendar,check,chevL,chevR,clock,cog,coin,crate,key,nodes,orders,wheel}*.png',
  { eager: true, query: '?url', import: 'default' },
);

const table: Record<string, string> = {};
for (const [path, url] of Object.entries(modules)) {
  const stem = path.split('/').pop()!.replace(/\.png$/, '');
  table[stem] = url;
}
registerIconPaintings(table);

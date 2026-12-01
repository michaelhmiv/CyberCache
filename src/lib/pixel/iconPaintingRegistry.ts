// ── Painted-icon asset registry (PR-04 boot import split) ───────────────────
// The fn-* painting URL tables used to be one eager glob inside
// iconPaintings.ts, so every painting's URL (and, before the vite
// de-inlining change, its base64 bytes) rode the entry chunk's static
// import graph. The tables now live in two modules:
//   - iconPaintingsCore.ts    — the shell/HUD glyph set, registered
//                               eagerly: App, BottomNav, ResourceBar,
//                               VehicleStripChip, DashboardTopBar render
//                               before anything lazy can load.
//   - iconPaintingsExtended.ts — every other glyph, registered when the
//                               module evaluates: lazy screens import it
//                               for side effects, and App warms it with
//                               a dynamic import after first paint.
// This registry is the seam between them: registration bumps a version
// counter, and <PxIcon> subscribes via useSyncExternalStore so a glyph
// that first rendered as its stencil swaps to the painting the moment
// the extended atlas lands. Painted look at rest is unchanged — the
// same files, selected by the same census rules in iconPaintings.ts.

const assets = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

/** Register a stem → URL table (idempotent; later writes win). */
export function registerIconPaintings(table: Record<string, string>): void {
  let changed = false;
  for (const [stem, url] of Object.entries(table)) {
    if (assets.get(stem) !== url) {
      assets.set(stem, url);
      changed = true;
    }
  }
  if (changed) {
    version += 1;
    for (const listener of listeners) listener();
  }
}

/** The registered painting URL for a filename stem, or undefined. */
export function iconPaintingAsset(stem: string): string | undefined {
  return assets.get(stem);
}

/** Whether any painting table has registered a stem. */
export function hasIconPaintingAsset(stem: string): boolean {
  return assets.has(stem);
}

export function subscribeIconPaintings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getIconPaintingsVersion(): number {
  return version;
}

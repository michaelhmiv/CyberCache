# Wasteland Loot Client (`wl/`)

Self-contained TypeScript client for **CyberCache: Wasteland Loot**, landed in the CyberCache repository as Program Step 0.

## What this is

- `wl/src/` — Slice-0-aligned Wasteland Loot client source (canonical CyberCache catalog, async `IGameService` seam, `MockGameService`, and `liveAdapter.ts` skeleton).
- `wl/index.html` — Packaged HTML shell with zero external network requests (fonts, sprites, backgrounds, and audio are bundled locally under `wl/assets/`).
- `wl/assets/` — Local fonts, sprites, backgrounds, and audio assets.
- `wl/tsconfig.json` — Standalone TypeScript configuration governing `wl/src/`.

## Build & Typecheck

From the repository root:

```bash
npm run build:wl     # Bundles wl/src/main.ts -> dist/bundle.js, copies wl/index.html and wl/assets/ -> dist/
npm run build        # Runs build:wl (Capacitor consumes dist/ via webDir: "dist")
npm run typecheck:wl # Runs tsc --noEmit -p wl/tsconfig.json
```

## Wiring Roadmap (Slices 1–8)

In Step 0, `wl/` runs against the local `MockGameService` with no live backend calls. Subsequent program slices (per `WIREUP.md §5`) wire `wl/src/api/liveAdapter.ts` to the production Chef server (`src/server/`):

1. **Slice 1:** Auth, session lifecycle & boot hydration
2. **Slice 2:** Gear, loadout, salvage, reforge, presets, vehicles & cache opening
3. **Slice 3:** Roaming loop, 3s tick claims, death/resurrect & offline settlement
4. **Slice 4:** Hunters, skill trees, action skills, Cache Rank & research
5. **Slice 5:** Bosses, Endless & weekly World Boss
6. **Slice 6:** Crafting workshop, extraction & dispatch
7. **Slice 7:** Player market, vendor, service boards & manufacturer standing
8. **Slice 8:** Login streak, contracts, collections, standings, profile stats & mock retirement

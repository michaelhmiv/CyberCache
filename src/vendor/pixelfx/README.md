# Vendored: pixelfx (subset)

Code-drawn pixel effects, copied from **patch-gg/pixelfx** at commit
**`5294518ce7c72e48b6100a744596e0acf57f2826`** (2026-11-12 — the repo
has no tags or releases, so the pin is the commit SHA).

- **License:** MIT — see `LICENSE` in this folder. Several files also
  carry in-file credit headers for Sprite Fusion's open-source VFX
  (MIT, © 2026 Hugo Duprez); those headers are part of the artifact
  and stay verbatim in every copy.
- **Never** copy anything from upstream's `gallery/fonts` — the Patch
  Pixel font is Patch's own and is NOT covered by the MIT grant
  (upstream `NOTICE.md`).
- **Updates are a new ruling, not a bump.** This is a pinned copy, not
  a dependency: nothing here auto-updates, and re-pinning means
  re-auditing the diff like any other adoption.

## What was taken (and only this)

- `src/core/` — `math`, `color`, `particles`, `shapes`, `sim`,
  `painter`, `fx` (the brief's runtime subset), plus three modules
  the subset cannot load without, taken verbatim for exactly that
  reason:
  - `font` — `painter.js` statically imports `rasterText` /
    `textWidth` / `FONTS` from it. (This is pixelfx's code-drawn
    raster font, a different artifact from the carved-out gallery
    font. Shipped surfaces never draw text with it — game UI text
    stays in the DOM under the type floor.)
  - `actor` — `fx.js` statically imports `stockActor` from it, and
    the status effects resolve their stand-in through it. It depends
    only on `color`.
  - `poses` — `spawn/disintegrate` and `status/petrified` reference
    its `READY` pose constant at module scope. Data constants only;
    no rig machinery.
- `src/fx/pickups/` — `_lib` + collect-burst, coin-spin,
  crystal-shard, gem-spin, key-glint.
- `src/fx/spawn/` — `_lib` + coin-drop, poof, disintegrate.
- `src/fx/status/` — `_lib` + all 13 status loops.
- `src/fx/impacts/` — `_lib` + crit-hit, hit-spark.
- `tools/` — `render.mjs`, `check.mjs`, `lib/fxlib.mjs`,
  `lib/png.mjs`. **CI only, never shipped** (nothing in the app
  imports from `tools/`).

Deliberately NOT taken: the act/rig/scene/chain core modules and the
acted character system (CyberCache combat is server-simulated
presentation over painted figures — there is no character rig to
attach them to), the other ~220 effects, and upstream's agent skill.

## The one adapted file

`src/core/index.js` is the upstream barrel with the act/rig/scene/
chain re-exports removed (those modules are not vendored, so the
verbatim barrel would not resolve). It is marked as adapted in its
header comment. Every other copied file is byte-identical to the
pinned upstream.

## How the tools run in CI

`check.mjs` and `fxlib.mjs` statically import the full upstream core
(act validation, backdrops), which this subset deliberately excludes.
The `fx-check` CI job therefore checks out pixelfx at the pin,
overlays these vendored files onto it (every file except the adapted
barrel), and runs the tools there — the code being checked and
rendered is byte-identical to what ships. Contact sheets are
rendered by `scripts/fx/contact-sheets.ts` with CyberCache game
palettes and `light: 0`.

## Shipped-surface law (adoption brief, 2026-12-04)

- Palettes are CyberCache game hexes only, built by
  `src/lib/pixel/pixelfx.ts`; stock pixelfx ramps never ship.
- `light: 0` everywhere — the additive light buffer stays OFF until
  the owner makes a per-surface ruling (DESIGN.md §12, OPEN).
- Presentation only, seeded from beat ids; items are server-awarded
  before any effect mounts.

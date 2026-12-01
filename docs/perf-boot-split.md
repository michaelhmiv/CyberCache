# Boot import split — PR-04 (Engagement & Retention program)

Follow-up to `docs/perf-baseline-2026-12-01.md` (MWG PR A "Measure"),
which found the entry chunk itself lean (6.7% of JS) but its static
import graph dragging two heavy chunks at boot: `PxIcon` (830.2 KB
raw / 449.0 KB gzip) and the chunk named for `skillTreeVisuals`
(623.0 KB raw / 245.8 KB gzip in the baseline's build; 661.5 / 284.4
in the fresh build measured for this PR — chunk hashes and grouping
vary slightly between builds).

## What the weight actually was

Per-module sourcemap attribution on a fresh master build
(`a03bb781`, this PR's base) showed the two chunks were not code:

- **PxIcon chunk (836 KB of attributed source):** ~820 KB was the
  `fn-*.png` icon paintings, base64-inlined by Vite's default
  `assetsInlineLimit` (4 KB) because `iconPaintings.ts` glob-imported
  them with `?url`. The stencil data (`icons.ts`) is 13 KB.
- **skillTreeVisuals chunk (663 KB attributed):** 389 KB was sprite
  assets inlined the same way through the manifest glob (545 `?url`
  modules), 260 KB was `legendaryAuthoredData.ts` (real data), ~14 KB
  was code. `skillTreeVisuals.ts` itself is 1.7 KB — the brief's
  premise that the visuals module was heavy was wrong; the chunk is
  named for a facade module, not for its contents.

## What changed

1. **Raster assets are never inlined** (`vite.config.ts`):
   `assetsInlineLimit` is now a callback that refuses png/webp/jpg/
   gif. Painting and sprite bytes ship as files; the browser/native
   shell fetches each one only when an `<img>`, canvas, or Pixi
   texture references it, and caches it independently of the JS.
2. **Painting partition** (`iconPaintingsCore.ts` /
   `iconPaintingsExtended.ts` / `iconPaintingRegistry.ts`): the
   shell/HUD glyph set (13 glyphs censused from App, BottomNav,
   ResourceBar, VehicleStripChip, DashboardTopBar) registers eagerly;
   the extended atlas is its own chunk, registered when a lazy screen
   imports it (every screen in App's lazy registry does) or when
   App's idle warm-up dynamically imports it. `<PxIcon>` subscribes
   to the registry and swaps a stencil for its painting when the
   atlas lands; the fixed width/height box means no layout shift.
   Painted look at rest is unchanged — same files, same census
   selection rules.
3. **Skill-tree meta extraction** (`src/constants/skillTreeMeta.ts`):
   `SKILL_TREE_META` (id, icon, colors, label, description; ~2 KB,
   dependency-light) is the single source for the meta fields.
   `skillTreeVisuals.ts` derives its records from it, and the
   boot-path content consumer `src/content/actionSkills.ts` now
   imports the meta module instead of the visual registry.
4. **Chunk-budget pins** (`src/test/chunkBudget.test.ts`): a static
   source-graph walk from `src/main.tsx` asserts the extended atlas
   is not statically reachable, the core set is, the core census
   stays ≤20 glyphs, and the vite de-inlining rule stays in place.

## Measured before / after (sourcemap production builds, local)

| Metric | Before (`a03bb781`) | After (this PR) | Δ |
|---|---:|---:|---:|
| Entry static closure (19 chunks) | 2,065.0 KB raw / 881.9 KB gzip | 896.4 KB raw / 186.4 KB gzip | **−1,168.6 KB raw / −695.5 KB gzip** |
| PxIcon chunk | 830.2 KB / 449.0 KB | 16.0 KB / 5.1 KB | −814.2 / −443.9 |
| skillTreeVisuals chunk | 661.5 KB / 284.4 KB | 307.1 KB / 32.8 KB | −354.4 / −251.6 |
| Extended atlas chunk (new, lazy) | — | 24.0 KB / 4.5 KB | not in entry graph |
| Total JS (all chunks) | 5,473.3 KB / 2,015.3 KB | 4,117.1 KB / 1,174.8 KB | −1,356.2 / −840.5 |

Both brief targets are met: entry static graph −≥1.1 MB raw
(−1,168.6 KB) and −≥550 KB gzip (−695.5 KB). What remains in the
skillTreeVisuals chunk is real data (legendary authored data + the
sprite manifest table) that boot-path code genuinely reads — it is
no longer carrying image bytes.

## LoAF / `cp` / `te` identification

The baseline's top boot scripts were minified entry-chunk listeners
(`cp` 7 frames / 363 ms, `te` 5 / 186 ms). Identifying them needs an
unminified dev-build LoAF pass against the e2e fixture (real Chef +
Postgres), which is the perf-measure lane's environment, not this
VM's. The perf-measure CI lane ran on this PR (run 46720261894, head
`d4cb638f`): **21 long frames / 2,131 ms total; boot 14 frames /
1,460 ms = 68.5% share** (worst frame 322 ms). Against the baseline
(18 / 1,811 ms; boot 67%), **the boot-share target (<50%) is NOT
met** — the share is flat within run-to-run noise on the throttled
runner. The top scripts are unchanged: `cp` (6 frames / 428 ms) and
`te` (6 / 247 ms), both entry-chunk event listeners, plus one
238 ms `http`-chunk resolve-promise frame during session settle.
Reading: boot long-frame time in this fixture is listener/CPU work,
not byte weight — removing 1.36 MB of JS did not move it, which is
itself the useful measurement. The dev-build identification of
`cp`/`te` remains the open follow-up, and it is now clearly the
highest-value next step for boot LoAF (the byte problem is solved;
the listener problem is named but not yet identified).

## Dropped from the brief, honestly

- **`belt-*` WebP conversion: NOT done.** The 11 belt sprites
  (40,009 B) are decoded by `src/test/gearMounts.test.tsx` raster
  proofs through the repo's pure-TS PNG codec, and the toolchain has
  no Node WebP decoder (the PR D pipeline documents the same wall:
  "needs a node WebP decoder program first"). Sprites are fetched on
  demand from the manifest, not parsed at boot, so the family's boot
  cost is zero either way; the ~20 KB payload upside does not justify
  weakening the raster proofs or hand-rolling a VP8L decoder in this
  PR. It belongs to the node-WebP-decoder follow-up that also unlocks
  the ~34.8 MB node-decoded families PR D left as PNG.

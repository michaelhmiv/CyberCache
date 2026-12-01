# Performance baseline — 2026-12-01 (MWG program, PR A "Measure")

The numbers the rest of the MWG performance program is scoped from.
Produced by the `perf-measure` CI lane (`.github/workflows/perf-measure.yml`,
run 46637003818, head `af068bb9`): a sourcemap production build analyzed by
`scripts/perf/chunk-report.mjs`, and a scripted guest session driven by
`scripts/perf/loaf-run.mjs` with the LoAF probe (`src/lib/perf/longFrameProbe.ts`)
switched on via `?loafProbe=1`.

**Method, honestly:** the LoAF session ran in desktop Chromium with
SwiftShader WebGL on a CI runner, phone viewport 412×915 @2x, 4x CPU
throttle (the e2e lane's conditions), against the real Chef + Postgres
fixture. Absolute durations are a throttled runner's, not a phone's —
the *ranking* is the signal. Production minification strips most
function names, so LoAF attribution is reliable at chunk granularity
and partial at function granularity (surviving names only). WKWebView
has no LoAF API; this measures the Chromium path.

## Chunk graph (production build, sourcemap analysis)

- **416 JS chunks · 5,431.2 KB raw · 1,975.6 KB gzip · CSS 96.2 KB raw.**
- **Entry chunk: 364.5 KB raw / 122.7 KB gzip — 6.7% of all JS.** The
  shell is already lean; Rollup's default code-splitting is doing the
  work the audit suspected was missing.
- Entry composition (sourcemap-attributed source bytes, 1,071.2 KB):
  react-dom 49.7% · app src 47.4% · **framer-motion 1.7% (18.4 KB)** ·
  scheduler 0.9% · lucide-react 0.2%.
- **Framer-motion family verdict — the audit's suspicion is refuted.**
  Family total across all chunks: motion-dom 337.2 KB + framer-motion
  125.1 KB + motion-utils 10.6 KB of source bytes, but only 18.4 KB
  sits in the entry; the rest already rides lazy chunks.
- **The real cold-start weight is the entry's static import graph.**
  The entry statically imports 19 chunks, including the build's two
  largest: `PxIcon` (**830.2 KB raw / 449.0 KB gzip**, 15.3% of all JS)
  and `skillTreeVisuals` (**623.0 KB raw / 245.8 KB gzip**, 11.5%),
  plus `workshopSlice` (243.2 KB) and `inventorySlice` (133.6 KB).
  Screens are lazy, but these data/icon chunks are fetched at boot
  because statically-imported modules pull them in.

Largest chunks overall (all lazy-loaded except where noted above):
PxIcon 830.2 KB · skillTreeVisuals 623.0 KB · PixelWeapon 410.8 KB ·
entry 364.5 KB · stageCore 296.2 KB · HomeScreen 268.7 KB ·
workshopSlice 243.2 KB.

## LoAF — scripted guest session (boot → play 21 s → Gear first open → tab switches → play 10 s)

**18 long frames (>50 ms) · 1,811 ms total · worst frame 354 ms.**

By phase:

| Phase | Frames | Total ms | Worst ms |
|---|---:|---:|---:|
| boot | 11 | 1,216 | 354 |
| tab-switches | 5 | 304 | 75 |
| play | 1 | 175 | 175 |
| gear-first-open | 1 | 116 | 116 |
| play-2 | 0 | 0 | — |

By script (minified names as shipped; chunk + invoker are the
reliable attribution):

| Script | Invoker | Frames | Total ms | Worst ms |
|---|---|---:|---:|---:|
| `cp` (entry chunk) | event-listener | 7 | 363 | 86 |
| (unnamed, `http` chunk) | resolve-promise | 1 | 208 | 208 |
| `te` (entry chunk) | event-listener | 5 | 186 | 52 |
| entry chunk | module-script | 1 | 143 | 143 |
| chefClient chunk | resolve-promise | 1 | 26 | 26 |

By source: the entry chunk owns 13 script-attributed frame-rows /
692 ms of script time; the `http` chunk 208 ms in one boot frame;
everything else is noise-level.

**Reading:** boot owns two-thirds of long-frame time (module
evaluation + the session/HTTP settle + first-paint listeners). Steady
play is nearly clean under throttle — one 175 ms frame in the first
play window, none in the second; the 3 s claim application does not
show up as a recurring long frame. Gear's first open produced a
single 116 ms frame; the multi-second stage-task storm documented in
the #569 era does **not** reproduce in this environment. Warm tab
switches cost 60–75 ms frames — real but small.

## What this scopes

- **PR E (vendor chunking): DROP as framed.** The brief said to drop
  it if the shell proved lean; it did (6.7% of JS, framer-motion at
  1.7% of the entry). Manual vendor chunking would move almost
  nothing. The measured opportunity that replaces it is the entry's
  *static import graph* (PxIcon + skillTreeVisuals ≈ 1.45 MB raw
  fetched at boot) — an import-structure question, not a bundler
  config question, and it needs its own scoping before anyone builds
  it.
- **Slicing work (break-up-long-tasks):** no proven target in steady
  play. The candidates the probe actually names are boot-phase: the
  entry chunk's event listeners (`cp`, `te`) and the 208 ms
  resolve-promise frame in the `http` chunk during session settle.
  Identifying `cp`/`te` precisely needs a dev-build (unminified) LoAF
  run — the probe already works there via the DEV gate.
- **PR C (tab panes):** warm switches at 60–75 ms/frame under 4x
  throttle are the baseline its before/after compares against.

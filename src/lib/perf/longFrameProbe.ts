/**
 * Long-Frame Probe — Long Animation Frames (LoAF) instrumentation
 * for the MWG performance program, PR A ("Measure"; brief:
 * cybercache-prep/mwg-audit/perf-brief.md). The performance audit
 * (PERFORMANCE.md, guides identify-inp-causes + identify-heavy-scripts)
 * found the app has boot-stage instrumentation but nothing that
 * records WHICH scripts make frames exceed 50 ms — every runtime
 * performance suspicion (the Gear startup storm, the 3 s claim
 * application) was unmeasured. This module is that measurement.
 *
 * Diagnostic ONLY: the probe never mutates gameplay, rendering, or
 * any store. It appends normalized long-frame rows to one ring
 * buffer (last ~500 rows) exposed for dumping via
 * `window.__cybercacheLoafProbe` — the same DEV probe surface
 * pattern as `window.__cybercacheResumeProbe` in
 * src/lib/pixel/resumeProbe.ts, whose gate this module mirrors.
 *
 * Gating: the probe is ACTIVE only when one of these holds —
 *   1. a DEV build (`import.meta.env.DEV`),
 *   2. the query flag `?loafProbe=1` is in the page URL,
 *   3. the on-device storage flag `cc:loafProbe` = '1' in
 *      localStorage (a Capacitor app launched from its icon has no
 *      URL to hang a query string on).
 * With none of these set, `installLongFrameProbe()` returns false,
 * no observer is created, no surface is exposed, and the module
 * costs one boolean check at boot.
 *
 * Engine support: LoAF entries (`long-animation-frame`, with
 * per-script attribution) exist in Chromium 123+ — desktop Chrome
 * and the Android WebView. WKWebView (iOS) and Firefox have no
 * LoAF; where `longtask` entries exist the probe falls back to
 * them (durations only, coarse attribution), and where neither
 * exists the probe reports mode 'unsupported' and observes nothing.
 */

export const LONG_FRAME_PROBE_MAX_ROWS = 500;
export const LONG_FRAME_PROBE_QUERY_FLAG = 'loafProbe';
export const LONG_FRAME_PROBE_STORAGE_KEY = 'cc:loafProbe';
/** The phase every frame lands in until the first mark. */
export const LONG_FRAME_PROBE_BOOT_PHASE = 'boot';

export type LongFrameProbeMode = 'loaf' | 'longtask' | 'unsupported';

/** One script's contribution to a long frame, normalized from a
 *  LoAF `PerformanceScriptTiming` (or synthesized for a longtask). */
export interface LongFrameScript {
  sourceUrl: string;
  sourceFunctionName: string;
  invokerType: string;
  /** ms this script ran inside the frame. */
  duration: number;
  /** Synchronous style+layout the script forced, ms (LoAF only). */
  forcedStyleAndLayoutDuration: number;
}

export type LongFrameProbeRow =
  | {
      kind: 'frame';
      /** performance.now() timeline: the frame's startTime. */
      t: number;
      duration: number;
      blockingDuration: number;
      /** Rendering-phase style/layout split (LoAF only; 0 else). */
      styleDuration: number;
      layoutDuration: number;
      /** The phase in effect when the frame was captured. */
      phase: string;
      scripts: LongFrameScript[];
    }
  | { kind: 'phase'; t: number; label: string };

export type LongFrameRow = Extract<LongFrameProbeRow, { kind: 'frame' }>;

export interface LongFrameProbeBuffer {
  push: (row: LongFrameProbeRow) => void;
  /** A copy of the buffered rows, oldest first. Mutating the
   *  returned array never touches the buffer. */
  snapshot: () => LongFrameProbeRow[];
  clear: () => void;
  size: () => number;
}

/** A fixed-capacity ring buffer: once full, each push evicts the
 *  oldest row, so the buffer always holds the LAST `max` rows. */
export function createLongFrameProbeBuffer(max = LONG_FRAME_PROBE_MAX_ROWS): LongFrameProbeBuffer {
  const rows: LongFrameProbeRow[] = [];
  return {
    push: (row) => {
      rows.push(row);
      if (rows.length > max) rows.splice(0, rows.length - max);
    },
    snapshot: () => [...rows],
    clear: () => {
      rows.length = 0;
    },
    size: () => rows.length,
  };
}

let sharedBuffer: LongFrameProbeBuffer | null = null;

export function getLongFrameProbeBuffer(): LongFrameProbeBuffer {
  sharedBuffer ??= createLongFrameProbeBuffer();
  return sharedBuffer;
}

let currentPhase = LONG_FRAME_PROBE_BOOT_PHASE;

/** The phase subsequent frames are attributed to. */
export function getLongFramePhase(): string {
  return currentPhase;
}

/** Move the phase marker: frames captured after this call carry
 *  `label`, and a phase row lands in the buffer so a raw dump shows
 *  the scenario boundaries on the same timeline. The scripted
 *  measurement run marks 'play', 'gear-first-open', 'tab-switches',
 *  …; a developer can mark from the console the same way. */
export function markLongFramePhase(label: string): void {
  currentPhase = label;
  getLongFrameProbeBuffer().push({ kind: 'phase', t: performance.now(), label });
}

// ── Entry normalization (pure; structural inputs so tests can feed
// fakes without real Performance entries) ────────────────────────

export interface LoafScriptLike {
  sourceURL?: string;
  sourceFunctionName?: string;
  invokerType?: string;
  duration?: number;
  forcedStyleAndLayoutDuration?: number;
}

export interface LoafEntryLike {
  startTime: number;
  duration: number;
  blockingDuration?: number;
  styleDuration?: number;
  layoutDuration?: number;
  scripts?: LoafScriptLike[];
}

export interface LongTaskEntryLike {
  startTime: number;
  duration: number;
  attribution?: Array<{ name?: string; containerType?: string }>;
}

const round = (n: number | undefined): number => Math.round(n ?? 0);

export function normalizeLoafEntry(entry: LoafEntryLike, phase: string): LongFrameRow {
  return {
    kind: 'frame',
    t: round(entry.startTime),
    duration: round(entry.duration),
    blockingDuration: round(entry.blockingDuration),
    styleDuration: round(entry.styleDuration),
    layoutDuration: round(entry.layoutDuration),
    phase,
    scripts: (entry.scripts ?? []).map((s) => ({
      sourceUrl: s.sourceURL ?? '',
      sourceFunctionName: s.sourceFunctionName ?? '',
      invokerType: s.invokerType ?? '',
      duration: round(s.duration),
      forcedStyleAndLayoutDuration: round(s.forcedStyleAndLayoutDuration),
    })),
  };
}

/** A longtask carries no script list — synthesize one script row
 *  from its coarse attribution so the summary's by-script table
 *  stays uniform across modes (the row is honestly labeled: the
 *  function name is the task attribution, usually 'unknown'). */
export function normalizeLongTaskEntry(entry: LongTaskEntryLike, phase: string): LongFrameRow {
  const attribution = entry.attribution?.[0];
  return {
    kind: 'frame',
    t: round(entry.startTime),
    duration: round(entry.duration),
    blockingDuration: Math.max(0, round(entry.duration) - 50),
    styleDuration: 0,
    layoutDuration: 0,
    phase,
    scripts: [
      {
        sourceUrl: '',
        sourceFunctionName: attribution?.name ?? 'longtask',
        invokerType: attribution?.containerType ?? '',
        duration: round(entry.duration),
        forcedStyleAndLayoutDuration: 0,
      },
    ],
  };
}

// ── Aggregation (pure) ───────────────────────────────────────────

export interface LongFramePhaseSummary {
  phase: string;
  frames: number;
  totalDuration: number;
  maxDuration: number;
}

export interface LongFrameScriptSummary {
  /** `function@url` (or the bare url / function when one is empty). */
  key: string;
  sourceUrl: string;
  sourceFunctionName: string;
  invokerType: string;
  count: number;
  totalDuration: number;
  maxDuration: number;
  totalForcedStyleAndLayoutDuration: number;
}

export interface LongFrameSourceSummary {
  sourceUrl: string;
  count: number;
  totalDuration: number;
  maxDuration: number;
}

export interface LongFrameTopFrame {
  t: number;
  phase: string;
  duration: number;
  blockingDuration: number;
  topScript: string | null;
}

export interface LongFrameSummary {
  frameCount: number;
  totalDuration: number;
  maxDuration: number;
  byPhase: LongFramePhaseSummary[];
  /** Worst offenders first: total script ms across all frames. */
  byScript: LongFrameScriptSummary[];
  /** Same rollup at chunk granularity — the view that scopes
   *  vendor-chunk work (PR E). */
  bySource: LongFrameSourceSummary[];
  /** The 10 longest individual frames, longest first. */
  topFrames: LongFrameTopFrame[];
}

export function summarizeLongFrames(rows: LongFrameProbeRow[]): LongFrameSummary {
  const frames = rows.filter((r): r is LongFrameRow => r.kind === 'frame');
  const phases = new Map<string, LongFramePhaseSummary>();
  const scripts = new Map<string, LongFrameScriptSummary>();
  const sources = new Map<string, LongFrameSourceSummary>();
  let totalDuration = 0;
  let maxDuration = 0;

  for (const frame of frames) {
    totalDuration += frame.duration;
    maxDuration = Math.max(maxDuration, frame.duration);
    const phaseRow = phases.get(frame.phase) ?? { phase: frame.phase, frames: 0, totalDuration: 0, maxDuration: 0 };
    phaseRow.frames += 1;
    phaseRow.totalDuration += frame.duration;
    phaseRow.maxDuration = Math.max(phaseRow.maxDuration, frame.duration);
    phases.set(frame.phase, phaseRow);

    for (const script of frame.scripts) {
      const key = script.sourceFunctionName
        ? `${script.sourceFunctionName}@${script.sourceUrl}`
        : script.sourceUrl || '(unattributed)';
      const scriptRow = scripts.get(key) ?? {
        key,
        sourceUrl: script.sourceUrl,
        sourceFunctionName: script.sourceFunctionName,
        invokerType: script.invokerType,
        count: 0,
        totalDuration: 0,
        maxDuration: 0,
        totalForcedStyleAndLayoutDuration: 0,
      };
      scriptRow.count += 1;
      scriptRow.totalDuration += script.duration;
      scriptRow.maxDuration = Math.max(scriptRow.maxDuration, script.duration);
      scriptRow.totalForcedStyleAndLayoutDuration += script.forcedStyleAndLayoutDuration;
      if (script.invokerType && !scriptRow.invokerType) scriptRow.invokerType = script.invokerType;
      scripts.set(key, scriptRow);

      const sourceKey = script.sourceUrl || '(unattributed)';
      const sourceRow = sources.get(sourceKey) ?? { sourceUrl: sourceKey, count: 0, totalDuration: 0, maxDuration: 0 };
      sourceRow.count += 1;
      sourceRow.totalDuration += script.duration;
      sourceRow.maxDuration = Math.max(sourceRow.maxDuration, script.duration);
      sources.set(sourceKey, sourceRow);
    }
  }

  const byTotal = <T extends { totalDuration: number }>(a: T, b: T) => b.totalDuration - a.totalDuration;
  return {
    frameCount: frames.length,
    totalDuration,
    maxDuration,
    byPhase: [...phases.values()].sort(byTotal),
    byScript: [...scripts.values()].sort(byTotal),
    bySource: [...sources.values()].sort(byTotal),
    topFrames: [...frames]
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 10)
      .map((frame) => {
        const top = [...frame.scripts].sort((a, b) => b.duration - a.duration)[0];
        return {
          t: frame.t,
          phase: frame.phase,
          duration: frame.duration,
          blockingDuration: frame.blockingDuration,
          topScript: top ? (top.sourceFunctionName ? `${top.sourceFunctionName}@${top.sourceUrl}` : top.sourceUrl || '(unattributed)') : null,
        };
      }),
  };
}

// ── Gate (mirrors isResumeProbeEnabled) ──────────────────────────

export interface LongFrameProbeGateEnv {
  dev?: boolean;
  search?: string;
  storage?: Pick<Storage, 'getItem'> | null;
}

function defaultGateEnv(): LongFrameProbeGateEnv {
  let search: string | undefined;
  let storage: Pick<Storage, 'getItem'> | null;
  try {
    search = typeof window !== 'undefined' ? window.location.search : undefined;
  } catch {
    search = undefined;
  }
  try {
    storage = typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    storage = null;
  }
  return {
    dev: (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true,
    search,
    storage,
  };
}

export function isLongFrameProbeEnabled(env: LongFrameProbeGateEnv = defaultGateEnv()): boolean {
  if (env.dev) return true;
  if (env.search) {
    try {
      if (new URLSearchParams(env.search).get(LONG_FRAME_PROBE_QUERY_FLAG) === '1') return true;
    } catch {
      /* a malformed search string is not a flag */
    }
  }
  try {
    if (env.storage?.getItem(LONG_FRAME_PROBE_STORAGE_KEY) === '1') return true;
  } catch {
    /* storage can throw in hardened WebViews; absence is not a flag */
  }
  return false;
}

// ── Observer ─────────────────────────────────────────────────────

export interface PerformanceObserverLike {
  observe: (options: { type: string; buffered: boolean }) => void;
  disconnect: () => void;
}

export type PerformanceObserverFactory = (
  callback: (list: { getEntries: () => unknown[] }) => void,
) => PerformanceObserverLike;

/** Mode selection, pure: LoAF where it exists, longtask as the
 *  duration-only fallback, nothing where neither exists. */
export function detectLongFrameProbeMode(supportedEntryTypes: readonly string[]): LongFrameProbeMode {
  if (supportedEntryTypes.includes('long-animation-frame')) return 'loaf';
  if (supportedEntryTypes.includes('longtask')) return 'longtask';
  return 'unsupported';
}

function defaultSupportedEntryTypes(): readonly string[] {
  try {
    const po = (globalThis as unknown as { PerformanceObserver?: { supportedEntryTypes?: readonly string[] } })
      .PerformanceObserver;
    return po?.supportedEntryTypes ?? [];
  } catch {
    return [];
  }
}

function defaultObserverFactory(): PerformanceObserverFactory {
  return (callback) =>
    new PerformanceObserver((list) => callback(list as { getEntries: () => unknown[] })) as PerformanceObserverLike;
}

export interface LongFrameProbeHandle {
  mode: LongFrameProbeMode;
  stop: () => void;
}

let activeHandle: LongFrameProbeHandle | null = null;

/** Stop the running probe (if any) and disconnect its observer. */
export function stopLongFrameProbe(): void {
  activeHandle?.stop();
  activeHandle = null;
}

export function startLongFrameProbe(options?: {
  factory?: PerformanceObserverFactory;
  supportedEntryTypes?: readonly string[];
  buffer?: LongFrameProbeBuffer;
}): LongFrameProbeHandle {
  if (activeHandle) return activeHandle;
  const mode = detectLongFrameProbeMode(options?.supportedEntryTypes ?? defaultSupportedEntryTypes());
  if (mode === 'unsupported') {
    activeHandle = {
      mode,
      stop: () => {
        activeHandle = null;
      },
    };
    return activeHandle;
  }
  const buffer = options?.buffer ?? getLongFrameProbeBuffer();
  const factory = options?.factory ?? defaultObserverFactory();
  const entryType = mode === 'loaf' ? 'long-animation-frame' : 'longtask';
  const observer = factory((list) => {
    for (const raw of list.getEntries()) {
      const row =
        mode === 'loaf'
          ? normalizeLoafEntry(raw as LoafEntryLike, currentPhase)
          : normalizeLongTaskEntry(raw as LongTaskEntryLike, currentPhase);
      buffer.push(row);
    }
  });
  observer.observe({ type: entryType, buffered: true });
  activeHandle = {
    mode,
    stop: () => {
      observer.disconnect();
      activeHandle = null;
    },
  };
  return activeHandle;
}

// ── Install + window surface ─────────────────────────────────────

export interface LongFrameProbeSurface {
  enabled: true;
  mode: LongFrameProbeMode;
  dump: () => LongFrameProbeRow[];
  summary: () => LongFrameSummary;
  mark: (label: string) => void;
  clear: () => void;
  size: () => number;
}

/** Expose the dump surface the measurement run (and a developer in
 *  WebView remote debugging) reads:
 *  `window.__cybercacheLoafProbe.summary()`. */
export function exposeLongFrameProbeSurface(mode: LongFrameProbeMode): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { __cybercacheLoafProbe?: LongFrameProbeSurface };
  w.__cybercacheLoafProbe = {
    enabled: true,
    mode,
    dump: () => getLongFrameProbeBuffer().snapshot(),
    summary: () => summarizeLongFrames(getLongFrameProbeBuffer().snapshot()),
    mark: (label) => markLongFramePhase(label),
    clear: () => getLongFrameProbeBuffer().clear(),
    size: () => getLongFrameProbeBuffer().size(),
  };
}

/**
 * The one boot call (main.tsx). Flag off → returns false and does
 * nothing at all: no observer, no surface, no listeners. Flag on →
 * starts the observer and exposes the dump surface. Never throws —
 * a diagnostic must not be able to break boot.
 */
export function installLongFrameProbe(
  env: LongFrameProbeGateEnv = defaultGateEnv(),
  options?: { factory?: PerformanceObserverFactory; supportedEntryTypes?: readonly string[] },
): boolean {
  try {
    if (!isLongFrameProbeEnabled(env)) return false;
    const handle = startLongFrameProbe(options);
    exposeLongFrameProbeSurface(handle.mode);
    return true;
  } catch {
    return false;
  }
}

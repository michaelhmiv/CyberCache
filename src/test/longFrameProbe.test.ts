import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONG_FRAME_PROBE_MAX_ROWS,
  LONG_FRAME_PROBE_STORAGE_KEY,
  createLongFrameProbeBuffer,
  detectLongFrameProbeMode,
  getLongFramePhase,
  getLongFrameProbeBuffer,
  installLongFrameProbe,
  isLongFrameProbeEnabled,
  markLongFramePhase,
  normalizeLoafEntry,
  normalizeLongTaskEntry,
  startLongFrameProbe,
  stopLongFrameProbe,
  summarizeLongFrames,
  type LoafEntryLike,
  type LongFrameProbeRow,
  type PerformanceObserverFactory,
} from '@/lib/perf/longFrameProbe';

const loafEntry = (over: Partial<LoafEntryLike> = {}): LoafEntryLike => ({
  startTime: 100.4,
  duration: 120.6,
  blockingDuration: 70.2,
  styleDuration: 10.5,
  layoutDuration: 5.4,
  scripts: [
    {
      sourceURL: 'https://x/assets/index-abc.js',
      sourceFunctionName: 'applyClaim',
      invokerType: 'event-listener',
      duration: 80.3,
      forcedStyleAndLayoutDuration: 12.6,
    },
  ],
  ...over,
});

function fakeFactory() {
  const state = {
    callback: null as null | ((list: { getEntries: () => unknown[] }) => void),
    observed: [] as Array<{ type: string; buffered: boolean }>,
    disconnected: false,
  };
  const factory: PerformanceObserverFactory = (cb) => {
    state.callback = cb;
    return {
      observe: (opts) => {
        state.observed.push(opts);
      },
      disconnect: () => {
        state.disconnected = true;
      },
    };
  };
  const feed = (entries: unknown[]) => state.callback?.({ getEntries: () => entries });
  return { factory, state, feed };
}

beforeEach(() => {
  getLongFrameProbeBuffer().clear();
});

afterEach(() => {
  stopLongFrameProbe();
  getLongFrameProbeBuffer().clear();
  const w = window as unknown as { __cybercacheLoafProbe?: unknown };
  delete w.__cybercacheLoafProbe;
});

describe('long-frame probe gate', () => {
  it('is off by default (no dev, no flag)', () => {
    expect(isLongFrameProbeEnabled({ dev: false, search: '', storage: null })).toBe(false);
    expect(isLongFrameProbeEnabled({ dev: false, search: '?other=1', storage: null })).toBe(false);
  });

  it('turns on for a DEV build', () => {
    expect(isLongFrameProbeEnabled({ dev: true, search: '', storage: null })).toBe(true);
  });

  it('turns on for ?loafProbe=1', () => {
    expect(isLongFrameProbeEnabled({ dev: false, search: '?loafProbe=1', storage: null })).toBe(true);
    expect(isLongFrameProbeEnabled({ dev: false, search: '?loafProbe=0', storage: null })).toBe(false);
  });

  it('turns on for the storage flag', () => {
    const storage = { getItem: (k: string) => (k === LONG_FRAME_PROBE_STORAGE_KEY ? '1' : null) };
    expect(isLongFrameProbeEnabled({ dev: false, search: '', storage })).toBe(true);
  });

  it('survives a throwing storage and a malformed search string', () => {
    const storage = {
      getItem: () => {
        throw new Error('hardened webview');
      },
    };
    expect(isLongFrameProbeEnabled({ dev: false, search: '?loafProbe', storage })).toBe(false);
  });
});

describe('long-frame probe ring buffer', () => {
  it('keeps the last N rows, oldest evicted first', () => {
    const buffer = createLongFrameProbeBuffer(3);
    for (let i = 0; i < 5; i += 1) buffer.push({ kind: 'phase', t: i, label: `p${i}` });
    expect(buffer.size()).toBe(3);
    expect(buffer.snapshot().map((r) => (r.kind === 'phase' ? r.label : '?'))).toEqual(['p2', 'p3', 'p4']);
  });

  it('default capacity is the probe cap', () => {
    const buffer = createLongFrameProbeBuffer();
    for (let i = 0; i < LONG_FRAME_PROBE_MAX_ROWS + 10; i += 1) buffer.push({ kind: 'phase', t: i, label: 'x' });
    expect(buffer.size()).toBe(LONG_FRAME_PROBE_MAX_ROWS);
  });

  it('snapshot is a copy — mutating it never touches the buffer', () => {
    const buffer = createLongFrameProbeBuffer();
    buffer.push({ kind: 'phase', t: 1, label: 'a' });
    const snap = buffer.snapshot();
    snap.length = 0;
    expect(buffer.size()).toBe(1);
  });
});

describe('entry normalization', () => {
  it('normalizes a LoAF entry: rounded timings, mapped scripts, phase attached', () => {
    const row = normalizeLoafEntry(loafEntry(), 'play');
    expect(row).toMatchObject({
      kind: 'frame',
      t: 100,
      duration: 121,
      blockingDuration: 70,
      styleDuration: 11,
      layoutDuration: 5,
      phase: 'play',
    });
    expect(row.scripts).toEqual([
      {
        sourceUrl: 'https://x/assets/index-abc.js',
        sourceFunctionName: 'applyClaim',
        invokerType: 'event-listener',
        duration: 80,
        forcedStyleAndLayoutDuration: 13,
      },
    ]);
  });

  it('normalizes a scriptless LoAF entry (pure rendering long frame)', () => {
    const row = normalizeLoafEntry(loafEntry({ scripts: [] }), 'boot');
    expect(row.scripts).toEqual([]);
    expect(row.duration).toBe(121);
  });

  it('normalizes a longtask entry with a synthesized attribution script', () => {
    const row = normalizeLongTaskEntry(
      { startTime: 50, duration: 130, attribution: [{ name: 'unknown', containerType: 'window' }] },
      'gear-first-open',
    );
    expect(row.duration).toBe(130);
    expect(row.blockingDuration).toBe(80);
    expect(row.scripts).toEqual([
      { sourceUrl: '', sourceFunctionName: 'unknown', invokerType: 'window', duration: 130, forcedStyleAndLayoutDuration: 0 },
    ]);
  });
});

describe('summarizeLongFrames', () => {
  const rows: LongFrameProbeRow[] = [
    { kind: 'phase', t: 0, label: 'boot' },
    normalizeLoafEntry(loafEntry({ startTime: 10, duration: 100 }), 'boot'),
    normalizeLoafEntry(
      loafEntry({
        startTime: 200,
        duration: 300,
        scripts: [
          { sourceURL: 'https://x/assets/index-abc.js', sourceFunctionName: 'applyClaim', invokerType: 'event-listener', duration: 150, forcedStyleAndLayoutDuration: 0 },
          { sourceURL: 'https://x/assets/gear-def.js', sourceFunctionName: 'buildGear', invokerType: '', duration: 90, forcedStyleAndLayoutDuration: 4 },
        ],
      }),
      'gear-first-open',
    ),
    normalizeLoafEntry(loafEntry({ startTime: 600, duration: 60, scripts: [] }), 'gear-first-open'),
  ];

  it('rolls up totals, phases, scripts, and sources — worst first', () => {
    const s = summarizeLongFrames(rows);
    expect(s.frameCount).toBe(3);
    expect(s.totalDuration).toBe(460);
    expect(s.maxDuration).toBe(300);
    expect(s.byPhase[0]).toMatchObject({ phase: 'gear-first-open', frames: 2, totalDuration: 360, maxDuration: 300 });
    expect(s.byScript[0]).toMatchObject({ sourceFunctionName: 'applyClaim', count: 2, totalDuration: 230 });
    expect(s.bySource[0]).toMatchObject({ sourceUrl: 'https://x/assets/index-abc.js', count: 2, totalDuration: 230 });
    expect(s.bySource[1]).toMatchObject({ sourceUrl: 'https://x/assets/gear-def.js', totalDuration: 90 });
  });

  it('top frames name their biggest script (or null for scriptless frames)', () => {
    const s = summarizeLongFrames(rows);
    expect(s.topFrames[0]).toMatchObject({ duration: 300, phase: 'gear-first-open', topScript: 'applyClaim@https://x/assets/index-abc.js' });
    expect(s.topFrames[2]).toMatchObject({ duration: 60, topScript: null });
  });

  it('an empty buffer summarizes to zeros', () => {
    const s = summarizeLongFrames([]);
    expect(s).toMatchObject({ frameCount: 0, totalDuration: 0, maxDuration: 0 });
    expect(s.byScript).toEqual([]);
  });
});

describe('mode detection', () => {
  it('prefers LoAF, falls back to longtask, else unsupported', () => {
    expect(detectLongFrameProbeMode(['long-animation-frame', 'longtask'])).toBe('loaf');
    expect(detectLongFrameProbeMode(['longtask'])).toBe('longtask');
    expect(detectLongFrameProbeMode(['measure'])).toBe('unsupported');
    expect(detectLongFrameProbeMode([])).toBe('unsupported');
  });
});

describe('observer wiring (fake PerformanceObserver)', () => {
  it('observes long-animation-frame buffered and records normalized rows under the current phase', () => {
    const { factory, state, feed } = fakeFactory();
    const handle = startLongFrameProbe({ factory, supportedEntryTypes: ['long-animation-frame'] });
    expect(handle.mode).toBe('loaf');
    expect(state.observed).toEqual([{ type: 'long-animation-frame', buffered: true }]);
    markLongFramePhase('play');
    feed([loafEntry()]);
    const frames = getLongFrameProbeBuffer().snapshot().filter((r) => r.kind === 'frame');
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ phase: 'play', duration: 121 });
    handle.stop();
    expect(state.disconnected).toBe(true);
  });

  it('falls back to longtask entries when LoAF is unsupported', () => {
    const { factory, state, feed } = fakeFactory();
    const handle = startLongFrameProbe({ factory, supportedEntryTypes: ['longtask'] });
    expect(handle.mode).toBe('longtask');
    expect(state.observed).toEqual([{ type: 'longtask', buffered: true }]);
    feed([{ startTime: 5, duration: 90, attribution: [{ name: 'unknown', containerType: 'window' }] }]);
    const frames = getLongFrameProbeBuffer().snapshot().filter((r) => r.kind === 'frame');
    expect(frames).toHaveLength(1);
    expect(frames[0]).toMatchObject({ duration: 90 });
    handle.stop();
  });

  it('creates no observer when neither entry type is supported', () => {
    const { factory, state } = fakeFactory();
    const handle = startLongFrameProbe({ factory, supportedEntryTypes: [] });
    expect(handle.mode).toBe('unsupported');
    expect(state.observed).toEqual([]);
    handle.stop();
  });

  it('is idempotent while running', () => {
    const { factory } = fakeFactory();
    const a = startLongFrameProbe({ factory, supportedEntryTypes: ['longtask'] });
    const b = startLongFrameProbe({ factory, supportedEntryTypes: ['longtask'] });
    expect(b).toBe(a);
    a.stop();
  });
});

describe('installLongFrameProbe — flag-off inertness', () => {
  it('flag off: returns false, creates no observer, exposes no surface', () => {
    const { factory, state } = fakeFactory();
    const on = installLongFrameProbe(
      { dev: false, search: '', storage: null },
      { factory, supportedEntryTypes: ['long-animation-frame'] },
    );
    expect(on).toBe(false);
    expect(state.observed).toEqual([]);
    const w = window as unknown as { __cybercacheLoafProbe?: unknown };
    expect(w.__cybercacheLoafProbe).toBeUndefined();
    expect(getLongFrameProbeBuffer().size()).toBe(0);
  });

  it('flag on + unsupported engine: returns true, surface reports unsupported, still no observer', () => {
    const { factory, state } = fakeFactory();
    const on = installLongFrameProbe({ dev: true, search: '', storage: null }, { factory, supportedEntryTypes: [] });
    expect(on).toBe(true);
    expect(state.observed).toEqual([]);
    const w = window as unknown as { __cybercacheLoafProbe?: { mode: string; summary: () => { frameCount: number } } };
    expect(w.__cybercacheLoafProbe?.mode).toBe('unsupported');
    expect(w.__cybercacheLoafProbe?.summary().frameCount).toBe(0);
  });

  it('flag on + LoAF: surface summary reflects fed frames and phase marks', () => {
    const { factory, feed } = fakeFactory();
    const on = installLongFrameProbe(
      { dev: false, search: '?loafProbe=1', storage: null },
      { factory, supportedEntryTypes: ['long-animation-frame'] },
    );
    expect(on).toBe(true);
    const w = window as unknown as {
      __cybercacheLoafProbe?: { mark: (l: string) => void; summary: () => { frameCount: number; byPhase: Array<{ phase: string }> } };
    };
    w.__cybercacheLoafProbe?.mark('gear-first-open');
    expect(getLongFramePhase()).toBe('gear-first-open');
    feed([loafEntry()]);
    const summary = w.__cybercacheLoafProbe?.summary();
    expect(summary?.frameCount).toBe(1);
    expect(summary?.byPhase[0]?.phase).toBe('gear-first-open');
  });

  it('never throws, even with a throwing observer factory', () => {
    const factory: PerformanceObserverFactory = () => {
      throw new Error('nope');
    };
    expect(
      installLongFrameProbe({ dev: true, search: '', storage: null }, { factory, supportedEntryTypes: ['long-animation-frame'] }),
    ).toBe(false);
  });

  it('vi is wired (sanity: fake timers available to future timing pins)', () => {
    expect(typeof vi.fn).toBe('function');
  });
});

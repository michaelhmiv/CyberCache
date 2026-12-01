/**
 * Idle chunk prefetch (MWG perf program PR F):
 * - Gear warming hidden-mounts its pane (useIdleWarmOnce); Market
 *   fetches on mount, so Market + Hunter are warmed chunk-only —
 *   import() of the same specifiers the React.lazy definitions use.
 * - The prefetch fires exactly once, during idle time, and only
 *   while gameplay is quiet: no Chef claim in flight, no recent
 *   pointer/key input, document visible.
 * - A blocked pass re-arms on a later idle pass, bounded; then it
 *   gives up silently and the chunks are paid on first tap.
 * - Loader failures are swallowed — prefetch is pure opportunism.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useIdleChunkPrefetch, type ChunkLoader } from '@/hooks/useIdleChunkPrefetch';

const readSource = (rel: string) =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', rel), 'utf8');

interface IdleStub {
  callbacks: Map<number, (d: { didTimeout: boolean; timeRemaining: () => number }) => void>;
  nextId: number;
}

function stubIdleCallback(): IdleStub {
  const stub: IdleStub = { callbacks: new Map(), nextId: 1 };
  (window as unknown as { requestIdleCallback: unknown }).requestIdleCallback = (
    cb: IdleStub['callbacks'] extends Map<number, infer T> ? T : never,
    _opts?: { timeout: number },
  ) => {
    const id = stub.nextId++;
    stub.callbacks.set(id, cb as never);
    return id;
  };
  (window as unknown as { cancelIdleCallback: unknown }).cancelIdleCallback = (id: number) => {
    stub.callbacks.delete(id);
  };
  return stub;
}

function dropIdleCallback() {
  delete (window as unknown as { requestIdleCallback?: unknown }).requestIdleCallback;
  delete (window as unknown as { cancelIdleCallback?: unknown }).cancelIdleCallback;
}

/** Invoke the oldest pending idle callback the way the browser would. */
function runNextIdle(stub: IdleStub) {
  const entry = [...stub.callbacks.entries()][0];
  expect(entry, 'expected a pending idle callback').toBeTruthy();
  const [id, cb] = entry;
  stub.callbacks.delete(id);
  act(() => cb({ didTimeout: false, timeRemaining: () => 10 }));
}

function setDocumentHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
}

afterEach(() => {
  dropIdleCallback();
  delete (document as unknown as { hidden?: boolean }).hidden;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const okLoader = () => vi.fn<ChunkLoader>(() => Promise.resolve({}));

describe('useIdleChunkPrefetch', () => {
  it('does not fire synchronously; fires every loader when the idle pass runs with gates clear', () => {
    const stub = stubIdleCallback();
    const market = okLoader();
    const hunter = okLoader();
    renderHook(() => useIdleChunkPrefetch(true, [market, hunter], { isClaimInFlight: () => false }));
    expect(market).not.toHaveBeenCalled();
    expect(hunter).not.toHaveBeenCalled();
    expect(stub.callbacks.size).toBe(1);
    runNextIdle(stub);
    expect(market).toHaveBeenCalledTimes(1);
    expect(hunter).toHaveBeenCalledTimes(1);
  });

  it('passes the shared idle timeout (2500) to requestIdleCallback', () => {
    let seenOpts: { timeout: number } | undefined;
    (window as unknown as { requestIdleCallback: unknown }).requestIdleCallback = (
      _cb: unknown,
      opts?: { timeout: number },
    ) => {
      seenOpts = opts;
      return 1;
    };
    renderHook(() => useIdleChunkPrefetch(true, [okLoader()], { isClaimInFlight: () => false }));
    expect(seenOpts?.timeout).toBe(2500);
  });

  it('does not fire while disabled; arms when enabled', () => {
    const stub = stubIdleCallback();
    const market = okLoader();
    const { rerender } = renderHook(({ on }) => useIdleChunkPrefetch(on, [market], { isClaimInFlight: () => false }), {
      initialProps: { on: false },
    });
    expect(stub.callbacks.size).toBe(0);
    rerender({ on: true });
    expect(stub.callbacks.size).toBe(1);
    runNextIdle(stub);
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('defers while a claim is in flight, then fires on the re-armed pass once the claim clears', () => {
    const stub = stubIdleCallback();
    let claimInFlight = true;
    const probe = vi.fn(() => claimInFlight);
    const market = okLoader();
    renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: probe }));
    runNextIdle(stub);
    expect(market).not.toHaveBeenCalled();
    // Blocked pass re-armed instead of giving up immediately.
    expect(stub.callbacks.size).toBe(1);
    claimInFlight = false;
    runNextIdle(stub);
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('defers within the input-quiet window after pointer input; fires on a later pass once it lapses', () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const stub = stubIdleCallback();
    const market = okLoader();
    renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: () => false }));
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    runNextIdle(stub);
    expect(market).not.toHaveBeenCalled();
    vi.setSystemTime(11_500); // 1.5 s after the tap — still inside the quiet window
    runNextIdle(stub);
    expect(market).not.toHaveBeenCalled();
    vi.setSystemTime(12_001); // past the 2 s quiet window
    runNextIdle(stub);
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('defers while the document is hidden; fires once visible again', () => {
    const stub = stubIdleCallback();
    const market = okLoader();
    setDocumentHidden(true);
    renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: () => false }));
    runNextIdle(stub);
    expect(market).not.toHaveBeenCalled();
    setDocumentHidden(false);
    runNextIdle(stub);
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('falls back to the 1200 ms timer when requestIdleCallback is unavailable', () => {
    dropIdleCallback();
    vi.useFakeTimers();
    const market = okLoader();
    renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: () => false }));
    expect(market).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1199);
    });
    expect(market).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('fires exactly once across repeat idle passes and re-renders', () => {
    const stub = stubIdleCallback();
    const market = okLoader();
    const { rerender } = renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: () => false }));
    const [firstCb] = [...stub.callbacks.values()];
    runNextIdle(stub);
    rerender();
    // Even if the original callback were invoked again, no re-fire.
    act(() => firstCb({ didTimeout: false, timeRemaining: () => 10 }));
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('swallows loader rejections and synchronous throws; sibling loaders still run', () => {
    const stub = stubIdleCallback();
    const rejecting = vi.fn<ChunkLoader>(() => Promise.reject(new Error('chunk 404')));
    const throwing = vi.fn<ChunkLoader>(() => {
      throw new Error('sync boom');
    });
    const market = okLoader();
    renderHook(() =>
      useIdleChunkPrefetch(true, [rejecting, throwing, market], { isClaimInFlight: () => false }),
    );
    expect(() => runNextIdle(stub)).not.toThrow();
    expect(rejecting).toHaveBeenCalledTimes(1);
    expect(throwing).toHaveBeenCalledTimes(1);
    expect(market).toHaveBeenCalledTimes(1);
  });

  it('gives up silently after a bounded number of blocked passes', () => {
    const stub = stubIdleCallback();
    const probe = vi.fn(() => true); // claim never clears
    const market = okLoader();
    renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: probe }));
    let guard = 0;
    while (stub.callbacks.size > 0 && guard < 20) {
      runNextIdle(stub);
      guard += 1;
    }
    expect(stub.callbacks.size).toBe(0); // nothing left scheduled
    expect(probe.mock.calls.length).toBeGreaterThan(1); // it did re-arm
    expect(probe.mock.calls.length).toBeLessThanOrEqual(10); // and it is bounded
    expect(market).not.toHaveBeenCalled();
  });

  it('cancels the pending pass on unmount', () => {
    const stub = stubIdleCallback();
    const market = okLoader();
    const { unmount } = renderHook(() => useIdleChunkPrefetch(true, [market], { isClaimInFlight: () => false }));
    expect(stub.callbacks.size).toBe(1);
    unmount();
    expect(stub.callbacks.size).toBe(0);
    expect(market).not.toHaveBeenCalled();
  });
});

describe('ticker claim probe', () => {
  const slice = readSource('src/store/slices/idleTickerSlice.ts');

  it('exports isTickClaimInFlight as a read of the canonical ticking flag', () => {
    expect(slice).toContain('export function isTickClaimInFlight(): boolean');
    expect(slice).toContain('return ticking;');
  });
});

describe('App shell — prefetch source pins', () => {
  const app = readSource('src/App.tsx');

  it('arms the prefetch only while signed in, settled, and on Home', () => {
    expect(app).toContain("useIdleChunkPrefetch(!!user && !loading && activeTab === 'home'");
  });

  it('prefetches exactly the Market and Hunter lazy specifiers (chunk-only, no mount)', () => {
    expect(app).toContain("() => import('./screens/MarketScreen')");
    expect(app).toContain("() => import('./screens/ProfileScreen')");
    // The screens themselves stay React.lazy — prefetch never eager-imports them.
    expect(app).toContain('const MarketScreen = React.lazy(');
    expect(app).toContain('const ProfileScreen = React.lazy(');
    expect(app).not.toContain("import { MarketScreen } from");
    expect(app).not.toContain("import { ProfileScreen } from");
  });
});

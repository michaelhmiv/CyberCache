import { useEffect, useRef } from 'react';
import { isTickClaimInFlight } from '@/store/slices/idleTickerSlice';

type IdleCallbackHandle = number;
interface IdleDeadlineLike {
  didTimeout: boolean;
  timeRemaining: () => number;
}
type RequestIdleCallbackLike = (
  cb: (deadline: IdleDeadlineLike) => void,
  opts?: { timeout: number },
) => IdleCallbackHandle;

export type ChunkLoader = () => Promise<unknown>;

export interface IdleChunkPrefetchOptions {
  /**
   * Yield-to-gameplay probe: while a Chef claim cycle is in flight,
   * the prefetch defers. Defaults to the ticker's canonical
   * isTickClaimInFlight; injected in tests.
   */
  isClaimInFlight?: () => boolean;
}

/** Idle scheduling constants — the same shape as useIdleWarmOnce. */
const IDLE_TIMEOUT_MS = 2500;
const TIMER_FALLBACK_MS = 1200;
/**
 * Input is "recent" for this long after the last pointer/key press.
 * A player mid-roam taps constantly; the prefetch only lands in a
 * genuine lull, never on top of active play.
 */
const INPUT_QUIET_MS = 2000;
/**
 * Bounded re-arms: each blocked idle pass may reschedule this many
 * times, then the prefetch gives up silently — the chunks are simply
 * paid on first tap, exactly as before this hook existed.
 */
const MAX_PASSES = 6;

/**
 * useIdleChunkPrefetch — fire the given chunk loaders exactly once,
 * during browser idle time, and only while gameplay is quiet.
 *
 * The chunk-only sibling of useIdleWarmOnce (audit #569): Gear's
 * warming hidden-MOUNTS its pane, which is safe only because the
 * Gear pane fetches nothing on mount. Market fetches on mount, so
 * Market and Hunter are warmed by import() alone — the lazy chunk
 * is fetched and parsed in a calm window, the pane itself still
 * mounts (and fetches) on first visit.
 *
 * Yield-to-gameplay gates, checked on every idle pass:
 * - a Chef claim cycle is in flight (isTickClaimInFlight),
 * - pointer/key input landed within INPUT_QUIET_MS,
 * - the document is hidden.
 * A blocked pass re-arms on a later idle pass, bounded by
 * MAX_PASSES, then gives up silently. Loader rejections are
 * swallowed: a failed prefetch degrades to today's pay-on-tap.
 */
export function useIdleChunkPrefetch(
  enabled: boolean,
  loaders: ReadonlyArray<ChunkLoader>,
  options?: IdleChunkPrefetchOptions,
): void {
  const loadersRef = useRef(loaders);
  // Track the latest closures without letting caller re-renders
  // (fresh inline loaders every render) reschedule the prefetch.
  useEffect(() => {
    loadersRef.current = loaders;
  });
  const probeRef = useRef(options?.isClaimInFlight);
  useEffect(() => {
    probeRef.current = options?.isClaimInFlight;
  });
  const firedRef = useRef(false);

  useEffect(() => {
    if (!enabled || firedRef.current) return undefined;
    let cancelled = false;
    let passes = 0;
    let cancelPending: (() => void) | null = null;
    // 0 = no input seen since arming; the stamp only ever moves
    // forward, so a stale stamp reads as "quiet" and lets the pass
    // through — the safe direction.
    let lastInputAt = 0;
    const stampInput = () => {
      lastInputAt = Date.now();
    };
    window.addEventListener('pointerdown', stampInput, { passive: true });
    window.addEventListener('keydown', stampInput);

    const fire = () => {
      firedRef.current = true;
      for (const load of loadersRef.current) {
        try {
          void Promise.resolve(load()).catch(() => {
            // Swallowed: prefetch failure = pay on first tap.
          });
        } catch {
          // A loader that throws synchronously is swallowed too.
        }
      }
    };

    const attempt = () => {
      if (cancelled || firedRef.current) return;
      passes += 1;
      const probe = probeRef.current ?? isTickClaimInFlight;
      const inputRecent = lastInputAt > 0 && Date.now() - lastInputAt < INPUT_QUIET_MS;
      const blocked = document.hidden || probe() || inputRecent;
      if (blocked) {
        if (passes < MAX_PASSES) schedule();
        return;
      }
      fire();
    };

    const schedule = () => {
      const ric = (window as unknown as { requestIdleCallback?: RequestIdleCallbackLike })
        .requestIdleCallback;
      if (typeof ric === 'function') {
        const id = ric(attempt, { timeout: IDLE_TIMEOUT_MS });
        cancelPending = () => {
          const cic = (
            window as unknown as { cancelIdleCallback?: (id: IdleCallbackHandle) => void }
          ).cancelIdleCallback;
          if (typeof cic === 'function') cic(id);
        };
        return;
      }
      const id = setTimeout(attempt, TIMER_FALLBACK_MS);
      cancelPending = () => clearTimeout(id);
    };

    schedule();
    return () => {
      cancelled = true;
      if (cancelPending) cancelPending();
      window.removeEventListener('pointerdown', stampInput);
      window.removeEventListener('keydown', stampInput);
    };
  }, [enabled]);
}

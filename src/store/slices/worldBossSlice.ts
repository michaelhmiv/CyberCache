/**
 * World Boss store (issue #223, PR-09) — the client mirror of the
 * Chef's weekly World Boss truth (PR-08). This slice owns NO game
 * math: the cycle, the shared tier pool, the caller's contribution,
 * and past payouts are the server's records, read through
 * worldBossService and held verbatim. Attempts send intent only
 * (nonce + risk); the Chef prices the server-derived loadout and
 * its response replaces the mirror.
 *
 * Side effects ride the loads, at the one place server truth lands:
 *  - the final-6-hours cycle reminder syncs from the loaded
 *    cycle's week window (PR-05's hook; it self-gates on the
 *    player's opt-in, permission, and quiet hours);
 *  - settled history is handed to the announcements store, whose
 *    World Boss citizen raises the auto-paid notice chip;
 *  - a settled (non-replay) attempt reports PR-06's
 *    trackWorldBossAttempt with a coarse damage band.
 */
import { create } from 'zustand';
import {
  fetchWorldBossCurrent,
  fetchWorldBossHistory,
  postWorldBossAttempt,
  worldBossDamageBand,
  type WorldBossAttemptResponse,
  type WorldBossCurrent,
  type WorldBossHistoryEntry,
} from '@/lib/api/worldBossService';
import { isApiError } from '@/lib/api/http';
import { trackWorldBossAttempt } from '@/lib/analytics/analytics';
import { scheduleWorldBossFinalHoursReminder } from '@/lib/notifications/localReminders';
import { weekWindow } from '@/content/leaderboards';
import { useAnnouncementsStore } from './announcementsSlice';
import type { RiskSetting } from '@/types/game';

export interface WorldBossAttemptError {
  message: string;
  status: number;
}

interface WorldBossState {
  current: WorldBossCurrent | null;
  history: WorldBossHistoryEntry[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  attempting: boolean;
  attemptError: WorldBossAttemptError | null;
  lastAttempt: WorldBossAttemptResponse | null;
  /** Seq-stamped door intent (the market-stop pattern): doors
   *  elsewhere in the app bump this to open the World Boss view on
   *  Home; the Home screen consumes the nonce it has not seen. */
  openNonce: number;
  requestOpen: () => void;
  load: () => Promise<void>;
  attempt: (risk: RiskSetting) => Promise<WorldBossAttemptResponse | null>;
  clearAttemptError: () => void;
}

let loadInFlight = false;
let nonceCounter = 0;

function nextAttemptNonce(): string {
  nonceCounter += 1;
  return `world-boss-attempt-${Date.now()}-${nonceCounter}`;
}

/** Side effects for a landed current+history pair. Fire-and-forget:
 *  a reminder or announcement failure never eats the mirror. */
function syncWorldBossSideEffects(current: WorldBossCurrent, history: WorldBossHistoryEntry[]): void {
  try {
    const { end } = weekWindow(current.cycle.isoWeek);
    void scheduleWorldBossFinalHoursReminder(new Date(end)).catch(() => undefined);
  } catch {
    // A malformed week key must not break the surface.
  }
  useAnnouncementsStore.getState().observeWorldBossHistory(history);
}

export const useWorldBossStore = create<WorldBossState>()((set, get) => ({
  current: null,
  history: [],
  loading: false,
  loaded: false,
  error: null,
  attempting: false,
  attemptError: null,
  lastAttempt: null,
  openNonce: 0,

  requestOpen: () => set((s) => ({ openNonce: s.openNonce + 1 })),

  load: async () => {
    if (loadInFlight) return;
    loadInFlight = true;
    set({ loading: true });
    try {
      const [current, history] = await Promise.all([fetchWorldBossCurrent(), fetchWorldBossHistory(12)]);
      set({ current, history, loaded: true, error: null });
      syncWorldBossSideEffects(current, history);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : 'The World Boss record could not be read.' });
    } finally {
      loadInFlight = false;
      set({ loading: false });
    }
  },

  attempt: async (risk) => {
    const state = get();
    if (state.attempting || !state.current) return null;
    const attemptedTier = state.current.cycle.currentTier;
    const chassisId = state.current.cycle.chassisId;
    set({ attempting: true, attemptError: null });
    try {
      const result = await postWorldBossAttempt(nextAttemptNonce(), risk);
      set({ lastAttempt: result });
      if (!result.idempotentReplay) {
        trackWorldBossAttempt({
          boss_id: chassisId,
          tier: attemptedTier,
          damage_band: worldBossDamageBand(result.damage),
        });
      }
      // The pool moved: re-read the mirror so the panel, the tier
      // bar, and the milestone track all print the Chef's new truth.
      try {
        const current = await fetchWorldBossCurrent();
        set({ current });
      } catch {
        // The attempt settled; a stale mirror is corrected on the
        // next load and never eats the result.
      }
      return result;
    } catch (err) {
      set({
        attemptError: {
          message: err instanceof Error ? err.message : 'The World Boss attempt failed.',
          status: isApiError(err) ? err.status : 0,
        },
      });
      return null;
    } finally {
      set({ attempting: false });
    }
  },

  clearAttemptError: () => set({ attemptError: null }),
}));

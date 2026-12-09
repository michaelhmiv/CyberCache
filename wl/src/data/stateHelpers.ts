// Pure UI/state helper functions decoupled from the mock implementation
// so UI modules access game logic strictly through IGameService (Slice 0 Deliverable 4).

import type { ElementType, GameState, Rarity } from '../types';

export interface StageFxEvent {
  kind:
    | 'shot'
    | 'hit'
    | 'kill'
    | 'loot'
    | 'craft'
    | 'extract'
    | 'skill'
    | 'death'
    | 'tickGain'
    | 'benchReady'
    | 'levelUp'
    | 'lowAlert'
    | 'gimmick'
    | 'upgradeToast'
    | 'execute'
    | 'overkill'
    | 'ambush'
    | 'pack'
    | 'multikill'
    | 'equip'
    | 'shieldBreak'
    | 'shieldRecharge'
    | 'bark';
  damage?: number;
  crit?: boolean;
  rarity?: Rarity;
  element?: ElementType;
  cr?: number;
  scrap?: number;
  xp?: number;
  count?: number;
  message?: string;
  itemId?: string;
  itemName?: string;
  deltaPwr?: number;
  dpsDelta?: number;
  barkTrigger?: 'crit' | 'bossKill' | 'lowHp';
}

/** Daily rollover day string aligned to 08:00 UTC (3:00 AM ET). */
export function getRolloverUtcDay(nowMs = Date.now()): string {
  const shifted = new Date(nowMs - 8 * 3600_000);
  return shifted.toISOString().slice(0, 10);
}

/** Local time string corresponding to 08:00 UTC rollover. */
export function getLocalRolloverLabel(): string {
  const now = new Date();
  const rolloverUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 0, 0));
  return rolloverUtc.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function getMilestoneProgress(
  state: GameState,
  milestoneId: string,
): { current: number; target: number; ready: boolean; label: string } {
  const m = state.milestones;
  switch (milestoneId) {
    case 'ms_roam_kill': {
      const cur = Math.min(1, Math.max(state.run.kills, state.lifetime.totalKills));
      return { current: cur, target: 1, ready: cur >= 1, label: `${cur}/1 Kill` };
    }
    case 'ms_equip_upgrade': {
      const cur = Math.min(1, m.equippedCount);
      return { current: cur, target: 1, ready: cur >= 1, label: `${cur}/1 Equipped` };
    }
    case 'ms_first_boss': {
      const done = state.run.bossFirstClearedIds.includes('dune_tyrant');
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Cleared' : '0/1 Harrow' };
    }
    case 'ms_craft_item': {
      const cur = Math.min(1, m.craftQueuedCount);
      return { current: cur, target: 1, ready: cur >= 1, label: `${cur}/1 Crafted` };
    }
    case 'ms_push_endless': {
      const done = m.endlessRunsStarted >= 1;
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Pushed' : '0/1 Endless' };
    }
    case 'ms_send_dispatch': {
      const anyActive = state.dispatch.some((d) => d.status === 'active' || d.status === 'ready');
      const done = m.dispatchStartedCount >= 1 || anyActive;
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Sent' : '0/1 Dispatch' };
    }
    case 'ms_start_research': {
      const done = Boolean(state.research.activeCourseId) || state.research.completedIds.length > 0;
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Enrolled' : '0/1 Course' };
    }
    case 'ms_market_action': {
      const anyMine = state.market.listings.some((l) => l.isMine);
      const done = m.marketActionCount >= 1 || anyMine;
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Trade' : '0/1 Market' };
    }
    case 'ms_cache_rank': {
      const done = m.cacheTokensSpent >= 1 || state.account.cacheRank >= 2;
      return { current: done ? 1 : 0, target: 1, ready: done, label: done ? '1/1 Unlocked' : '0/1 Rank' };
    }
    default:
      return { current: 0, target: 1, ready: false, label: '0/1' };
  }
}

export function isOnboardingStepReady(state: GameState, step: number): boolean {
  switch (step) {
    case 0:
      return Math.max(state.run.kills, state.lifetime.totalKills) >= 1;
    case 1:
      return state.milestones.equippedCount >= 1;
    case 2:
      return state.milestones.cachesCracked >= 1;
    case 3:
      return state.milestones.craftQueuedCount >= 1;
    case 4:
      return state.run.bossFirstClearedIds.includes('dune_tyrant');
    default:
      return false;
  }
}

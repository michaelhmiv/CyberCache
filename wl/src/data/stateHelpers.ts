// Pure UI/state helper functions decoupled from the mock implementation
// so UI modules access game logic strictly through IGameService (Slice 0 Deliverable 4).

import type { ElementType, GameState, Rarity } from '../types';
import { isLiveBackendMode } from './featureFlags';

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

function formatMilestoneLabel(milestoneId: string, cur: number, done: boolean): string {
  switch (milestoneId) {
    case 'ms_roam_kill':
      return `${cur}/1 Kill`;
    case 'ms_equip_upgrade':
      return `${cur}/1 Equipped`;
    case 'ms_first_boss':
      return done ? '1/1 Cleared' : '0/1 Harrow';
    case 'ms_craft_item':
      return `${cur}/1 Crafted`;
    case 'ms_push_endless':
      return done ? '1/1 Pushed' : '0/1 Endless';
    case 'ms_send_dispatch':
      return done ? '1/1 Sent' : '0/1 Dispatch';
    case 'ms_start_research':
      return done ? '1/1 Enrolled' : '0/1 Course';
    case 'ms_market_action':
      return done ? '1/1 Trade' : '0/1 Market';
    case 'ms_cache_rank':
      return done ? '1/1 Unlocked' : '0/1 Rank';
    default:
      return `${cur}/1`;
  }
}

export function getMilestoneProgress(
  state: GameState,
  milestoneId: string,
): { current: number; target: number; ready: boolean; claimable: boolean; label: string } {
  const m = state.milestones;
  const server = m.serverStatus?.[milestoneId];
  if (server) {
    const cur = Math.min(server.target, Math.max(0, Math.trunc(server.current)));
    return {
      current: cur,
      target: server.target,
      ready: server.completed,
      claimable: server.claimable,
      label: formatMilestoneLabel(milestoneId, cur, server.completed),
    };
  }

  // Fallback for mock mode or pre-hydration live checklist.
  // In live mode, claimable stays strictly false until the server reports claimable=true.
  const live = isLiveBackendMode();
  const alreadyClaimed = m.claimedIds.includes(milestoneId);
  const finish = (cur: number, done: boolean) => ({
    current: cur,
    target: 1,
    ready: done,
    claimable: live ? false : done && !alreadyClaimed,
    label: formatMilestoneLabel(milestoneId, cur, done),
  });

  switch (milestoneId) {
    case 'ms_roam_kill': {
      const cur = Math.min(1, Math.max(state.run.kills, state.lifetime.totalKills));
      return finish(cur, cur >= 1);
    }
    case 'ms_equip_upgrade': {
      const cur = Math.min(1, m.equippedCount);
      return finish(cur, cur >= 1);
    }
    case 'ms_first_boss': {
      const done = state.run.bossFirstClearedIds.includes('dune_tyrant');
      return finish(done ? 1 : 0, done);
    }
    case 'ms_craft_item': {
      const cur = Math.min(1, m.craftQueuedCount);
      return finish(cur, cur >= 1);
    }
    case 'ms_push_endless': {
      const done = state.lifetime.bestEndlessDepth >= 1 || (!live && m.endlessRunsStarted >= 1);
      return finish(done ? 1 : 0, done);
    }
    case 'ms_send_dispatch': {
      const anyActive = state.dispatch.some((d) => d.status === 'active' || d.status === 'ready');
      const done = m.dispatchStartedCount >= 1 || anyActive;
      return finish(done ? 1 : 0, done);
    }
    case 'ms_start_research': {
      const done = Boolean(state.research.activeCourseId) || state.research.completedIds.length > 0;
      return finish(done ? 1 : 0, done);
    }
    case 'ms_market_action': {
      const anyMine = state.market.listings.some((l) => l.isMine);
      const done = m.marketActionCount >= 1 || anyMine;
      return finish(done ? 1 : 0, done);
    }
    case 'ms_cache_rank': {
      const done = m.cacheTokensSpent >= 1 || state.account.cacheRank >= 2;
      return finish(done ? 1 : 0, done);
    }
    default:
      return finish(0, false);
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

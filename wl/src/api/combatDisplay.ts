import { getMonster } from '../../../src/constants/monsters';
import type { RoamingCombatTick, RoamingHit, RoamingKillCycle } from '../../../src/types/roamingCombat';
import type { GameState, RunSession } from '../types';
import type { StageFxEvent } from '../data/stateHelpers';

export function monsterName(id: string): string {
  return getMonster(id)?.name ?? id.replaceAll('_', ' ');
}

export function showRoamingTarget(run: RunSession, cycle: RoamingKillCycle | null): void {
  run.enemyMode = 'roam';
  run.enemyName = cycle?.currentTargetId ? monsterName(cycle.currentTargetId) : '';
  run.enemyMaxHp = cycle?.currentTargetId ? Math.max(0, cycle.currentTargetHpMax) : 0;
  run.enemyHp = Math.max(0, Math.min(run.enemyMaxHp, cycle?.currentTargetHp ?? 0));
}

/** The boss simulator returns a percentage on defeat, and omits it on victory. */
export function bossEndHp(max: number, victory: boolean, remainingPct?: number): number {
  if (victory) return 0;
  return Math.min(max, Math.max(1, Math.round(max * (remainingPct ?? 100) / 100)));
}

export function recordCombatTicks(state: GameState, ticks: RoamingCombatTick[], now: number, tickMs: number): void {
  const run = state.run;
  const primary = state.inventory.find((i) => i.id === state.hunters[state.activeHunterId].loadout.primary);
  for (const [index, tick] of ticks.entries()) {
    const kills = tick.hits.filter((hit) => hit.after === 0).length;
    const damage = tick.hits.reduce((sum, hit) => sum + hit.damage, 0);
    run.recentTickKills = [...(run.recentTickKills ?? []), kills].slice(-10);
    const entry = {
      id: `roam-${tick.tick}`,
      tickNum: tick.tick,
      ts: now - (ticks.length - 1 - index) * tickMs,
      enemyName: tick.hits.map((hit) => monsterName(hit.targetId)).join(', '),
      totalDmg: damage,
      baseDmg: damage,
      isCrit: false,
      critMult: 1,
      element: primary?.element ?? 'kinetic',
      elementMult: 1,
      mutatorMult: 1,
      incomingDmg: tick.damageTaken,
      effectiveDps: Math.round(tick.effectiveDps),
      mitigatedPct: Math.round(tick.mitigation * 1000) / 10,
      killed: kills > 0,
      killsThisTick: kills,
    };
    run.recentTickLogs = [entry, ...(run.recentTickLogs ?? [])].slice(0, 10);
  }
}

// Play only confirmed hits. Keep the outgoing target visible through the
// collapse, then swap to the settled target (which may have the same ID).
// Limit catch-up playback to one claim interval after a long suspension.
export class RoamingPlayback {
  private hits: RoamingHit[] = [];
  private elapsed = 0;
  private impacted = false;

  clear(): void {
    this.hits = [];
    this.elapsed = 0;
    this.impacted = false;
  }

  start(run: RunSession, ticks: RoamingCombatTick[]): void {
    this.clear();
    this.hits = ticks.flatMap((tick) => tick.hits).slice(-3);
    this.prepare(run);
  }

  private prepare(run: RunSession): void {
    const hit = this.hits[0];
    if (!hit) return;
    run.enemyName = monsterName(hit.targetId);
    run.enemyMaxHp = hit.maxHp;
    run.enemyHp = hit.before;
  }

  advance(state: GameState, dt: number, cycle: RoamingKillCycle | null, emit: (fx: StageFxEvent) => void): void {
    const hit = this.hits[0];
    if (!hit) return;
    const { run } = state;
    this.elapsed += dt;
    if (!this.impacted && this.elapsed >= 0.15) {
      this.impacted = true;
      run.enemyHp = hit.after;
      if (run.viewMode === 'roam') {
        const primary = state.inventory.find((i) => i.id === state.hunters[state.activeHunterId].loadout.primary);
        emit({ kind: 'hit', damage: hit.damage, element: primary?.element, rarity: primary?.rarity });
        if (hit.after === 0) emit({ kind: 'kill' });
      }
    }
    if (this.elapsed >= 0.75) {
      this.hits.shift();
      this.elapsed = 0;
      this.impacted = false;
      if (this.hits.length) this.prepare(run);
      else showRoamingTarget(run, cycle);
    }
  }
}

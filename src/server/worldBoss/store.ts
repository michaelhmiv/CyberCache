/**
 * WorldBossStore — the Weekly World Boss state + settlement seam
 * (migration 0107, issue #223; content owner src/content/worldBoss.ts).
 *
 * The Pg implementation is a thin shell over the SQL appliers:
 * cc_world_boss_ensure_cycle materializes a week's facts
 * (chassis / modifiers / adaptive Tier 1 HP snapshotted at
 * creation), cc_apply_world_boss_attempt burns the shared pool and
 * escalates Overkill tiers atomically under the cycle row lock,
 * and cc_settle_world_boss_week pays the week's 60/40 split
 * exactly once. The in-memory store mirrors the same observable
 * semantics over its seed for tests, sharing the payout planner
 * (planWorldBossPayouts) and the rotation/HP math with the content
 * module — the SQL twins of those rules are parity-pinned against
 * the same fixtures.
 *
 * Settlement rides the daily heartbeat (the 0035 leaderboard
 * pattern — no new cron): every week whose close has passed and
 * whose cycle is unsettled settles; settled weeks are no-ops and
 * a failure retries the week whole tomorrow.
 */
import type { Pool } from 'pg';
import {
  WORLD_BOSS_CHASSIS_BY_ID,
  WORLD_BOSS_MODIFIER_BY_ID,
  chassisForWeek,
  modifiersForWeek,
  nextTierHp,
  personalMilestoneFor,
  planWorldBossPayouts,
  tier1HpFor,
  weekKeyOf,
  WORLD_BOSS_LEVER_DEFAULTS,
  type WorldBossChassisDef,
  type WorldBossCycleFacts,
  type WorldBossLeverValues,
  type WorldBossModifierDef,
} from '../../content/worldBoss';
import { applyXp } from '../writes/store';

export interface WorldBossContributionView {
  totalDamage: number;
  attemptsCount: number;
  highestAttempt: number;
  personalTierClaimed: number;
}

export interface WorldBossCurrentView {
  cycle: WorldBossCycleFacts;
  chassis: WorldBossChassisDef;
  modifiers: WorldBossModifierDef[];
  contribution: WorldBossContributionView | null;
  /** Caller's attempts so far in the current UTC day. */
  attemptsToday: number;
  dailyAttemptCap: number;
  /** Highest personal milestone the caller's damage has reached. */
  personalMilestone: number;
}

export interface WorldBossAttemptResult {
  isoWeek: string;
  chassisId: string;
  damage: number;
  /** Tiers this attempt cleared (≥0; >1 on a boundary-crossing hit). */
  tiersCleared: number;
  currentTier: number;
  tierHpMax: number;
  tierHpRemaining: number;
  tiersClearedTotal: number;
  contribution: { totalDamage: number; attemptsCount: number; highestAttempt: number };
  idempotentReplay: boolean;
}

export interface WorldBossHistoryEntry {
  isoWeek: string;
  chassisId: string;
  tiersCleared: number;
  settledAt: string | null;
  contribution: WorldBossContributionView | null;
  payout: { credits: number; xp: number; cacheKeys: number } | null;
}

export interface WorldBossSettlementSummary {
  settledWeeks: string[];
  payoutsPaid: number;
  creditsPaid: number;
  cacheKeysPaid: number;
}

export interface WorldBossStore {
  /** Current week's facts (materializing the cycle on first touch) + the caller's standing. */
  getCurrent(
    playerId: string,
    levers: WorldBossLeverValues,
    now: Date,
  ): Promise<WorldBossCurrentView>;
  /** Apply one Chef-priced attempt through the atomic applier. */
  applyAttempt(
    playerId: string,
    input: { nonce: string; damage: number; facts: Record<string, unknown> },
    levers: WorldBossLeverValues,
    now: Date,
  ): Promise<WorldBossAttemptResult>;
  /** The caller's past weeks: cycle outcomes, own contribution, own payout. */
  getHistory(playerId: string, limit?: number): Promise<WorldBossHistoryEntry[]>;
  /** Settle every closed, unsettled week. Safe at any cadence. */
  settleClosedWorldBossWeeks(now: Date): Promise<WorldBossSettlementSummary>;
}

type Row = Record<string, unknown>;

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function cycleFactsFromRow(row: Row): WorldBossCycleFacts {
  const modifiers = Array.isArray(row.modifiers) ? (row.modifiers as unknown[]) : [];
  return {
    isoWeek: String(row.iso_week),
    chassisId: String(row.chassis_id),
    modifierIds: modifiers.map((m) => String(m)),
    currentTier: num(row.current_tier),
    tierHpMax: num(row.tier_hp_max),
    tierHpRemaining: num(row.tier_hp_remaining),
    tier1Hp: num(row.tier1_hp),
    tiersCleared: num(row.tiers_cleared),
    settledAt:
      row.settled_at === null || row.settled_at === undefined
        ? null
        : row.settled_at instanceof Date
          ? row.settled_at.toISOString()
          : String(row.settled_at),
  };
}

function currentView(
  cycle: WorldBossCycleFacts,
  contribution: WorldBossContributionView | null,
  attemptsToday: number,
  dailyAttemptCap: number,
): WorldBossCurrentView {
  const chassis = WORLD_BOSS_CHASSIS_BY_ID.get(cycle.chassisId) ?? {
    id: cycle.chassisId,
    name: cycle.chassisId,
    dossier: '',
    artKey: '',
    element: 'Kinetic',
    dpsBase: 0,
    shieldFraction: 0,
    armorFraction: 0,
    resistances: [],
    weaknesses: [],
    mechanic: { id: 'wb_unknown', name: 'Unknown', description: '', checkType: 'dps' as const },
  } as WorldBossChassisDef;
  return {
    cycle,
    chassis,
    modifiers: cycle.modifierIds
      .map((id) => WORLD_BOSS_MODIFIER_BY_ID.get(id))
      .filter((m): m is WorldBossModifierDef => !!m),
    contribution,
    attemptsToday,
    dailyAttemptCap,
    personalMilestone: contribution
      ? personalMilestoneFor(contribution.totalDamage, cycle.tier1Hp)
      : 0,
  };
}

// ---------------------------------------------------------------------------
// Postgres implementation — thin shell over the 0107 appliers.
// ---------------------------------------------------------------------------

export class PgWorldBossStore implements WorldBossStore {
  constructor(private readonly pool: Pool) {}

  async getCurrent(
    playerId: string,
    levers: WorldBossLeverValues,
    now: Date,
  ): Promise<WorldBossCurrentView> {
    const weekKey = weekKeyOf(now);
    const ensured = await this.pool.query<{ result: Row }>(
      'select public.cc_world_boss_ensure_cycle($1) as result',
      [weekKey],
    );
    const cycleRow = (ensured.rows[0]?.result ?? {}) as Row;
    // The ensure function returns the cycle as jsonb with camelCase
    // column names from to_jsonb — normalize through a direct read
    // so the row shape matches the table exactly.
    const { rows } = await this.pool.query(
      'select * from public.world_boss_cycles where iso_week = $1',
      [cycleRow.iso_week ?? weekKey],
    );
    const cycle = cycleFactsFromRow((rows[0] ?? cycleRow) as Row);

    const contrib = await this.pool.query(
      `select total_damage, attempts_count, highest_attempt, personal_tier_claimed
         from public.world_boss_contributions
        where iso_week = $1 and user_id = $2`,
      [cycle.isoWeek, playerId],
    );
    const contribution: WorldBossContributionView | null = contrib.rows[0]
      ? {
          totalDamage: num(contrib.rows[0].total_damage),
          attemptsCount: num(contrib.rows[0].attempts_count),
          highestAttempt: num(contrib.rows[0].highest_attempt),
          personalTierClaimed: num(contrib.rows[0].personal_tier_claimed),
        }
      : null;

    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const attempts = await this.pool.query<{ count: unknown }>(
      `select count(*) as count from public.verified_action_ledger
        where user_id = $1 and action_type = 'cc_apply_world_boss_attempt'
          and created_at >= $2::timestamptz
          and created_at < ($2::timestamptz + interval '1 day')`,
      [playerId, dayStart.toISOString()],
    );
    return currentView(
      cycle,
      contribution,
      num(attempts.rows[0]?.count),
      levers.worldBossDailyAttemptCap,
    );
  }

  async applyAttempt(
    playerId: string,
    input: { nonce: string; damage: number; facts: Record<string, unknown> },
  ): Promise<WorldBossAttemptResult> {
    const { rows } = await this.pool.query<{ result: Row }>(
      'select public.cc_apply_world_boss_attempt($1, $2, $3, $4::jsonb) as result',
      [playerId, input.nonce, Math.trunc(input.damage), JSON.stringify(input.facts ?? {})],
    );
    const r = (rows[0]?.result ?? {}) as Row;
    const contribution = (r.contribution ?? {}) as Row;
    return {
      isoWeek: String(r.iso_week),
      chassisId: String(r.chassis_id),
      damage: num(r.damage),
      tiersCleared: num(r.tiers_cleared),
      currentTier: num(r.current_tier),
      tierHpMax: num(r.tier_hp_max),
      tierHpRemaining: num(r.tier_hp_remaining),
      tiersClearedTotal: num(r.tiers_cleared_total),
      contribution: {
        totalDamage: num(contribution.total_damage),
        attemptsCount: num(contribution.attempts_count),
        highestAttempt: num(contribution.highest_attempt),
      },
      idempotentReplay: r.idempotent_replay === true,
    };
  }

  async getHistory(playerId: string, limit = 12): Promise<WorldBossHistoryEntry[]> {
    const { rows } = await this.pool.query(
      `select c.iso_week, c.chassis_id, c.tiers_cleared, c.settled_at,
              ct.total_damage, ct.attempts_count, ct.highest_attempt, ct.personal_tier_claimed,
              p.credits as payout_credits, p.xp as payout_xp, p.cache_keys as payout_keys
         from public.world_boss_cycles c
         left join public.world_boss_contributions ct
           on ct.iso_week = c.iso_week and ct.user_id = $1
         left join (
           select iso_week, sum(credits) as credits, sum(xp) as xp,
                  sum(cache_keys) as cache_keys
             from public.world_boss_payouts
            where user_id = $1
            group by iso_week
         ) p on p.iso_week = c.iso_week
        order by c.iso_week desc
        limit $2`,
      [playerId, Math.max(1, Math.min(52, Math.trunc(limit) || 12))],
    );
    return (rows as Row[]).map((row) => ({
      isoWeek: String(row.iso_week),
      chassisId: String(row.chassis_id),
      tiersCleared: num(row.tiers_cleared),
      settledAt:
        row.settled_at === null || row.settled_at === undefined
          ? null
          : row.settled_at instanceof Date
            ? row.settled_at.toISOString()
            : String(row.settled_at),
      contribution:
        row.attempts_count === null || row.attempts_count === undefined
          ? null
          : {
              totalDamage: num(row.total_damage),
              attemptsCount: num(row.attempts_count),
              highestAttempt: num(row.highest_attempt),
              personalTierClaimed: num(row.personal_tier_claimed),
            },
      payout:
        row.payout_credits === null || row.payout_credits === undefined
          ? null
          : {
              credits: num(row.payout_credits),
              xp: num(row.payout_xp),
              cacheKeys: num(row.payout_keys),
            },
    }));
  }

  async settleClosedWorldBossWeeks(now: Date): Promise<WorldBossSettlementSummary> {
    const currentWeek = weekKeyOf(now);
    const { rows } = await this.pool.query<{ iso_week: string }>(
      `select iso_week from public.world_boss_cycles
        where settled_at is null and iso_week < $1
        order by iso_week asc`,
      [currentWeek],
    );
    const summary: WorldBossSettlementSummary = {
      settledWeeks: [],
      payoutsPaid: 0,
      creditsPaid: 0,
      cacheKeysPaid: 0,
    };
    for (const row of rows) {
      const settled = await this.pool.query<{ result: Row }>(
        'select public.cc_settle_world_boss_week($1) as result',
        [row.iso_week],
      );
      const result = (settled.rows[0]?.result ?? {}) as Row;
      if (result.settled === true && result.already_settled !== true) {
        summary.settledWeeks.push(row.iso_week);
        summary.payoutsPaid += num(result.participants_paid);
        summary.creditsPaid += num(result.credits_paid);
        summary.cacheKeysPaid += num(result.cache_keys_paid);
      }
    }
    return summary;
  }
}

// ---------------------------------------------------------------------------
// In-memory implementation (tests; single-process dev) — mirrors the
// appliers' observable semantics over its seed.
// ---------------------------------------------------------------------------

export interface WorldBossProfileSeed {
  id: string;
  credits: number;
  cacheTokens: number;
  playerLevel: number;
  playerXp: number;
}

export interface WorldBossCycleSeed extends WorldBossCycleFacts {
  createdAt: string;
}

export interface WorldBossContributionSeed extends WorldBossContributionView {
  isoWeek: string;
  userId: string;
}

export interface WorldBossPayoutSeed {
  isoWeek: string;
  userId: string;
  kind: 'personal' | 'communal';
  milestone: number | null;
  credits: number;
  xp: number;
  cacheKeys: number;
  nonce: string;
  paidAt: string;
}

export interface WorldBossLedgerSeed {
  userId: string;
  actionType: string;
  idempotencyKey: string;
  resultPayload: Record<string, unknown>;
  createdAt: string;
}

export interface WorldBossSeed {
  profiles: WorldBossProfileSeed[];
  cycles: WorldBossCycleSeed[];
  contributions: WorldBossContributionSeed[];
  payouts: WorldBossPayoutSeed[];
  ledger: WorldBossLedgerSeed[];
}

export function emptyWorldBossSeed(): WorldBossSeed {
  return { profiles: [], cycles: [], contributions: [], payouts: [], ledger: [] };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export class InMemoryWorldBossStore implements WorldBossStore {
  readonly seed: WorldBossSeed;
  private readonly levers: WorldBossLeverValues;

  constructor(
    seed: WorldBossSeed = emptyWorldBossSeed(),
    levers: WorldBossLeverValues = WORLD_BOSS_LEVER_DEFAULTS,
  ) {
    this.seed = seed;
    this.levers = levers;
  }

  private ensureCycle(weekKey: string, levers: WorldBossLeverValues, now: Date): WorldBossCycleSeed {
    const existing = this.seed.cycles.find((c) => c.isoWeek === weekKey);
    if (existing) return existing;
    const priorWeek = new Date(Date.parse(`${weekKey}T00:00:00.000Z`) - 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const prior = this.seed.contributions.filter(
      (c) => c.isoWeek === priorWeek && c.attemptsCount > 0,
    );
    const tier1Hp = tier1HpFor(
      prior.length,
      median(prior.map((c) => c.totalDamage / c.attemptsCount)),
      levers,
    );
    const cycle: WorldBossCycleSeed = {
      isoWeek: weekKey,
      chassisId: chassisForWeek(weekKey).id,
      modifierIds: modifiersForWeek(weekKey).map((m) => m.id),
      currentTier: 1,
      tierHpMax: tier1Hp,
      tierHpRemaining: tier1Hp,
      tier1Hp,
      tiersCleared: 0,
      settledAt: null,
      createdAt: now.toISOString(),
    };
    this.seed.cycles.push(cycle);
    return cycle;
  }

  async getCurrent(
    playerId: string,
    levers: WorldBossLeverValues,
    now: Date,
  ): Promise<WorldBossCurrentView> {
    const cycle = this.ensureCycle(weekKeyOf(now), levers, now);
    const found = this.seed.contributions.find(
      (c) => c.isoWeek === cycle.isoWeek && c.userId === playerId,
    );
    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const attemptsToday = this.seed.ledger.filter(
      (row) =>
        row.userId === playerId &&
        row.actionType === 'cc_apply_world_boss_attempt' &&
        Date.parse(row.createdAt) >= dayStart &&
        Date.parse(row.createdAt) < dayStart + 24 * 60 * 60 * 1000,
    ).length;
    return currentView(
      cycle,
      found ? { ...found } : null,
      attemptsToday,
      levers.worldBossDailyAttemptCap,
    );
  }

  async applyAttempt(
    playerId: string,
    input: { nonce: string; damage: number; facts: Record<string, unknown> },
    levers: WorldBossLeverValues,
    now: Date,
  ): Promise<WorldBossAttemptResult> {
    const damage = Math.min(Math.max(Math.trunc(input.damage) || 0, 0), 1_000_000_000_000);
    if (damage <= 0) {
      throw new Error('world_boss_invalid_damage: Attempt damage must be positive');
    }
    if (!this.seed.profiles.some((p) => p.id === playerId)) {
      throw new Error('Profile not found');
    }
    const prior = this.seed.ledger.find(
      (row) =>
        row.userId === playerId &&
        row.actionType === 'cc_apply_world_boss_attempt' &&
        row.idempotencyKey === input.nonce,
    );
    if (prior) {
      return { ...(prior.resultPayload as unknown as WorldBossAttemptResult), idempotentReplay: true };
    }
    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const attemptsToday = this.seed.ledger.filter(
      (row) =>
        row.userId === playerId &&
        row.actionType === 'cc_apply_world_boss_attempt' &&
        Date.parse(row.createdAt) >= dayStart &&
        Date.parse(row.createdAt) < dayStart + 24 * 60 * 60 * 1000,
    ).length;
    if (attemptsToday >= levers.worldBossDailyAttemptCap) {
      throw new Error(
        `world_boss_daily_cap: Daily world boss attempt cap reached (${levers.worldBossDailyAttemptCap} attempts)`,
      );
    }

    const cycle = this.ensureCycle(weekKeyOf(now), levers, now);
    if (cycle.settledAt) {
      throw new Error('world_boss_week_settled: The current week is already settled');
    }
    let contribution = this.seed.contributions.find(
      (c) => c.isoWeek === cycle.isoWeek && c.userId === playerId,
    );
    if (!contribution) {
      contribution = {
        isoWeek: cycle.isoWeek,
        userId: playerId,
        totalDamage: 0,
        attemptsCount: 0,
        highestAttempt: 0,
        personalTierClaimed: 0,
      };
      this.seed.contributions.push(contribution);
    }

    let left = damage;
    let cleared = 0;
    while (left > 0) {
      if (left < cycle.tierHpRemaining) {
        cycle.tierHpRemaining -= left;
        left = 0;
      } else {
        left -= cycle.tierHpRemaining;
        cleared += 1;
        cycle.currentTier += 1;
        cycle.tierHpMax = nextTierHp(cycle.tierHpMax, levers);
        cycle.tierHpRemaining = cycle.tierHpMax;
        if (cleared > 1000) throw new Error('world_boss_escalation_overflow: Attempt cleared too many tiers');
      }
    }
    cycle.tiersCleared += cleared;
    contribution.totalDamage += damage;
    contribution.attemptsCount += 1;
    contribution.highestAttempt = Math.max(contribution.highestAttempt, damage);

    const result: WorldBossAttemptResult = {
      isoWeek: cycle.isoWeek,
      chassisId: cycle.chassisId,
      damage,
      tiersCleared: cleared,
      currentTier: cycle.currentTier,
      tierHpMax: cycle.tierHpMax,
      tierHpRemaining: cycle.tierHpRemaining,
      tiersClearedTotal: cycle.tiersCleared,
      contribution: {
        totalDamage: contribution.totalDamage,
        attemptsCount: contribution.attemptsCount,
        highestAttempt: contribution.highestAttempt,
      },
      idempotentReplay: false,
    };
    this.seed.ledger.push({
      userId: playerId,
      actionType: 'cc_apply_world_boss_attempt',
      idempotencyKey: input.nonce,
      resultPayload: result as unknown as Record<string, unknown>,
      createdAt: now.toISOString(),
    });
    return result;
  }

  async getHistory(playerId: string, limit = 12): Promise<WorldBossHistoryEntry[]> {
    const cap = Math.max(1, Math.min(52, Math.trunc(limit) || 12));
    return [...this.seed.cycles]
      .sort((a, b) => (a.isoWeek < b.isoWeek ? 1 : -1))
      .slice(0, cap)
      .map((cycle) => {
        const contribution = this.seed.contributions.find(
          (c) => c.isoWeek === cycle.isoWeek && c.userId === playerId,
        );
        const payouts = this.seed.payouts.filter(
          (p) => p.isoWeek === cycle.isoWeek && p.userId === playerId,
        );
        return {
          isoWeek: cycle.isoWeek,
          chassisId: cycle.chassisId,
          tiersCleared: cycle.tiersCleared,
          settledAt: cycle.settledAt,
          contribution: contribution ? { ...contribution } : null,
          payout: payouts.length
            ? {
                credits: payouts.reduce((sum, p) => sum + p.credits, 0),
                xp: payouts.reduce((sum, p) => sum + p.xp, 0),
                cacheKeys: payouts.reduce((sum, p) => sum + p.cacheKeys, 0),
              }
            : null,
        };
      });
  }

  async settleClosedWorldBossWeeks(now: Date): Promise<WorldBossSettlementSummary> {
    const currentWeek = weekKeyOf(now);
    const summary: WorldBossSettlementSummary = {
      settledWeeks: [],
      payoutsPaid: 0,
      creditsPaid: 0,
      cacheKeysPaid: 0,
    };
    const due = this.seed.cycles
      .filter((c) => !c.settledAt && c.isoWeek < currentWeek)
      .sort((a, b) => (a.isoWeek < b.isoWeek ? -1 : 1));
    for (const cycle of due) {
      const contributions = this.seed.contributions.filter((c) => c.isoWeek === cycle.isoWeek);
      const planned = planWorldBossPayouts({
        tier1Hp: cycle.tier1Hp,
        tiersCleared: cycle.tiersCleared,
        contributions: contributions.map((c) => ({
          userId: c.userId,
          totalDamage: c.totalDamage,
          attemptsCount: c.attemptsCount,
        })),
        levers: this.levers,
      });
      for (const payout of planned) {
        const profile = this.seed.profiles.find((p) => p.id === payout.userId);
        if (!profile) continue;
        if (payout.personalMilestone > 0) {
          this.pushPayout(cycle.isoWeek, payout.userId, {
            kind: 'personal',
            milestone: payout.personalMilestone,
            credits: payout.personalCredits,
            xp: payout.personalXp,
            cacheKeys: payout.personalKeys,
          }, now);
        }
        if (cycle.tiersCleared > 0 || payout.communalKeys > 0) {
          this.pushPayout(cycle.isoWeek, payout.userId, {
            kind: 'communal',
            milestone: null,
            credits: payout.communalCredits,
            xp: payout.communalXp,
            cacheKeys: payout.communalKeys,
          }, now);
        }
        if (payout.creditsAwarded > 0 || payout.xpAwarded > 0 || payout.cacheKeysAwarded > 0) {
          profile.credits += payout.creditsAwarded;
          profile.cacheTokens += payout.cacheKeysAwarded;
          const xp = applyXp(profile.playerLevel, profile.playerXp, payout.xpAwarded);
          profile.playerLevel = xp.player_level;
          profile.playerXp = xp.player_xp;
        }
        const contribution = contributions.find((c) => c.userId === payout.userId);
        if (contribution) contribution.personalTierClaimed = payout.personalMilestone;
        this.seed.ledger.push({
          userId: payout.userId,
          actionType: 'cc_settle_world_boss_week',
          idempotencyKey: `world-boss-settle:${cycle.isoWeek}:${payout.userId}`,
          resultPayload: {
            iso_week: cycle.isoWeek,
            credits_awarded: payout.creditsAwarded,
            xp_awarded: payout.xpAwarded,
            cache_keys_awarded: payout.cacheKeysAwarded,
            personal_milestone: payout.personalMilestone,
            tiers_cleared: cycle.tiersCleared,
          },
          createdAt: now.toISOString(),
        });
        summary.payoutsPaid += 1;
        summary.creditsPaid += payout.creditsAwarded;
        summary.cacheKeysPaid += payout.cacheKeysAwarded;
      }
      cycle.settledAt = now.toISOString();
      summary.settledWeeks.push(cycle.isoWeek);
    }
    return summary;
  }

  private pushPayout(
    isoWeek: string,
    userId: string,
    payout: { kind: 'personal' | 'communal'; milestone: number | null; credits: number; xp: number; cacheKeys: number },
    now: Date,
  ): void {
    const nonce = `world-boss-payout:${isoWeek}:${userId}:${payout.kind}`;
    if (this.seed.payouts.some((p) => p.nonce === nonce)) return;
    this.seed.payouts.push({
      isoWeek,
      userId,
      kind: payout.kind,
      milestone: payout.milestone,
      credits: payout.credits,
      xp: payout.xp,
      cacheKeys: payout.cacheKeys,
      nonce,
      paidAt: now.toISOString(),
    });
  }
}

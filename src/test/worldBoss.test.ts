/**
 * Weekly World Boss (migration 0107, issue #223) — the server
 * engine's contract suite.
 *
 * Covered:
 *  1. Content rotation: FNV-1a modifier picks are deterministic per
 *     ISO week (golden pins), always two DISTINCT modifiers; the
 *     chassis rotation walks all four chassis across the months.
 *  2. Adaptive Tier 1 HP: the ratified formula
 *     max(participants, 8) × medianAttemptDamage × 4.5 at the
 *     brief's edge cases (0 / 4 / 12 / 500 participants) with the
 *     cold-start floors engaging exactly where specified.
 *  3. SQL parity: the 0107 seed rows (chassis / modifiers /
 *     milestones) match the TypeScript content defs field for
 *     field — the two cannot drift silently.
 *  4. Store contract (InMemoryWorldBossStore, the Pg twin's
 *     behavior mirror): pool burn, Overkill tier rollover at the
 *     exact boundary, nonce idempotency, the daily cap, exactly-
 *     once settlement paying the planner's rows into profiles.
 *  5. Payout planner fixtures: the 60/40 personal/communal ladder,
 *     the weekly key cap, the reward scalar (keys never scale),
 *     zero-damage exclusion.
 *  6. Economy meter parity: the in-memory metrics fold counts
 *     world boss settlement credits (inside the minted total),
 *     attempts, and tiers cleared — the same attribution the SQL
 *     function in 0107 implements.
 *  7. Route identity (HTTP): no token → 401; a body playerId that
 *     disagrees with the token → 403; a body claiming damage is
 *     never read (the applied damage is the server's own roll).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_LEVER_DEFAULTS,
  WORLD_BOSS_MODIFIERS,
  WORLD_BOSS_PERSONAL_MILESTONES,
  chassisForWeek,
  modifiersForWeek,
  nextTierHp,
  planWorldBossPayouts,
  tier1HpFor,
  weekKeyOf,
  type WorldBossLeverValues,
} from '../content/worldBoss';
import {
  InMemoryWorldBossStore,
  emptyWorldBossSeed,
  type WorldBossSeed,
} from '../server/worldBoss/store';
import {
  InMemoryEconomyStore,
  emptyEconomySeed,
  type EconomySeed,
} from '../server/economy/memory';
import { mountWorldBossRoutes } from '../server/gameplay/routes';
import type { ChefGameplayStore } from '../server/gameplay/store';
import { zeroResearchBonuses } from '../content/research';
import { issueAccessToken } from '../server/auth/tokens';
import { applyXp } from '../server/writes/store';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SECRET = 'test-secret-at-least-32-chars-long!!';
const LEVERS: WorldBossLeverValues = { ...WORLD_BOSS_LEVER_DEFAULTS };

const MON_DEC_07 = new Date('2026-12-07T12:00:00.000Z'); // Monday
const MON_DEC_14 = new Date('2026-12-14T12:00:00.000Z');

// ---------------------------------------------------------------------------
// 1 + 2. Content rotation & adaptive HP
// ---------------------------------------------------------------------------

describe('world boss content rotation', () => {
  it('pins the FNV-1a modifier picks for known weeks', () => {
    expect(modifiersForWeek('2026-12-07').map((m) => m.id)).toEqual([
      'wb_mod_plated_hide',
      'wb_mod_thermal_hardening',
    ]);
    expect(modifiersForWeek('2026-11-30').map((m) => m.id)).toEqual([
      'wb_mod_overclocked_servos',
      'wb_mod_corrosive_rain',
    ]);
    expect(modifiersForWeek('2027-01-04').map((m) => m.id)).toEqual([
      'wb_mod_thermal_hardening',
      'wb_mod_plated_hide',
    ]);
  });

  it('always picks two distinct modifiers, deterministically, for a year of weeks', () => {
    const start = Date.UTC(2026, 0, 5); // a Monday
    for (let w = 0; w < 52; w++) {
      const week = weekKeyOf(new Date(start + w * 7 * 24 * 3600 * 1000));
      const first = modifiersForWeek(week).map((m) => m.id);
      const second = modifiersForWeek(week).map((m) => m.id);
      expect(first).toEqual(second);
      expect(first).toHaveLength(2);
      expect(first[0]).not.toBe(first[1]);
      for (const id of first) expect(WORLD_BOSS_MODIFIERS.some((m) => m.id === id)).toBe(true);
    }
  });

  it('rotates the chassis monthly through all four chassis', () => {
    expect(chassisForWeek('2026-11-30').id).toBe('wb_thornmother');
    expect(chassisForWeek('2026-12-07').id).toBe('wb_storm_regent');
    expect(chassisForWeek('2027-01-04').id).toBe('wb_foundry_leviathan');
    const seen = new Set<string>();
    for (let m = 0; m < 8; m++) {
      const monday = new Date(Date.UTC(2026, 8 + m, 7)); // ~monthly Mondays
      seen.add(chassisForWeek(weekKeyOf(monday)).id);
    }
    expect(seen.size).toBe(4);
    expect(WORLD_BOSS_CHASSIS).toHaveLength(4);
  });

  it('prices the adaptive Tier 1 HP formula at the brief edge cases', () => {
    const cold = WORLD_BOSS_LEVER_DEFAULTS.worldBossColdStartMedianDamage; // 40000
    // 0 participants, no telemetry: both floors engage.
    expect(tier1HpFor(0, 0)).toBe(8 * cold * 4.5);
    // 4 participants: the participant floor engages; a below-floor
    // median is replaced by the cold-start median.
    expect(tier1HpFor(4, 10000)).toBe(8 * cold * 4.5);
    expect(tier1HpFor(4, 50000)).toBe(8 * 50000 * 4.5);
    // 12 participants at a real median: the formula straight.
    expect(tier1HpFor(12, 50000)).toBe(12 * 50000 * 4.5);
    // 500 participants: no ceiling games.
    expect(tier1HpFor(500, 60000)).toBe(500 * 60000 * 4.5);
    // The lever moves the factor.
    expect(tier1HpFor(12, 50000, { worldBossTier1HpFactor: 2 })).toBe(12 * 50000 * 2);
  });

  it('escalates tier HP by the scaling factor, rounded', () => {
    expect(nextTierHp(1_440_000)).toBe(2_304_000);
    expect(nextTierHp(101, { worldBossTierScalingFactor: 1.5 })).toBe(152);
  });
});

// ---------------------------------------------------------------------------
// 3. SQL parity — the 0107 seeds mirror the content defs
// ---------------------------------------------------------------------------

describe('0107 seed parity with src/content/worldBoss.ts', () => {
  const sql = readFileSync(
    resolve(process.cwd(), 'db/migrations/0107_weekly_world_boss.sql'),
    'utf8',
  );

  it('seeds every chassis with matching combat numbers', () => {
    for (const c of WORLD_BOSS_CHASSIS) {
      const row = new RegExp(
        `\\('${c.id}', \\d+, '[^']+', '${c.element}', (\\d+), ([\\d.]+), ([\\d.]+)`,
      ).exec(sql);
      expect(row, `chassis row for ${c.id}`).not.toBeNull();
      expect(Number(row![1])).toBe(c.dpsBase);
      expect(Number(row![2])).toBeCloseTo(c.shieldFraction, 6);
      expect(Number(row![3])).toBeCloseTo(c.armorFraction, 6);
      expect(sql).toContain(`'${c.artKey}'`);
    }
  });

  it('seeds every modifier with matching multipliers and deltas', () => {
    for (const m of WORLD_BOSS_MODIFIERS) {
      const row = new RegExp(
        `\\('${m.id}', \\d+, '[^']+', ([\\d.]+), ([\\d.]+), '[^']*'::jsonb, ([\\d.]+), ([\\d.]+)\\)`,
      ).exec(sql);
      expect(row, `modifier row for ${m.id}`).not.toBeNull();
      expect(Number(row![1])).toBeCloseTo(m.bossDpsMult, 6);
      expect(Number(row![2])).toBeCloseTo(m.attemptDamageMult, 6);
      expect(Number(row![3])).toBeCloseTo(m.shieldFractionDelta, 6);
      expect(Number(row![4])).toBeCloseTo(m.armorFractionDelta, 6);
      // The added resistances ride the jsonb column verbatim.
      expect(sql).toContain(`'${m.id}'`);
    }
  });

  it('seeds the personal milestone ladder identically', () => {
    for (const ms of WORLD_BOSS_PERSONAL_MILESTONES) {
      const row = new RegExp(
        `\\(${ms.milestone}, ([\\d.]+), (\\d+), (\\d+), (\\d+)\\)`,
      ).exec(sql);
      expect(row, `milestone row ${ms.milestone}`).not.toBeNull();
      expect(Number(row![1])).toBeCloseTo(ms.damageFraction, 6);
      expect(Number(row![2])).toBe(ms.credits);
      expect(Number(row![3])).toBe(ms.xp);
      expect(Number(row![4])).toBe(ms.cacheKeys);
    }
  });

  it('keeps cores out of the payouts table entirely', () => {
    const start = sql.indexOf('create table if not exists public.world_boss_payouts');
    const block = sql.slice(start, sql.indexOf(');', start));
    expect(start).toBeGreaterThan(-1);
    expect(block).not.toContain('core');
  });
});

// ---------------------------------------------------------------------------
// 4 + 5. Store contract & payout planner
// ---------------------------------------------------------------------------

function seedWithProfiles(ids: string[]): WorldBossSeed {
  const seed = emptyWorldBossSeed();
  for (const id of ids) {
    seed.profiles.push({ id, credits: 0, cacheTokens: 0, playerLevel: 30, playerXp: 0 });
  }
  return seed;
}

describe('InMemoryWorldBossStore', () => {
  it('materializes a cold-start cycle from the content rotation', async () => {
    const store = new InMemoryWorldBossStore(seedWithProfiles([A]));
    const view = await store.getCurrent(A, LEVERS, MON_DEC_07);
    expect(view.cycle.isoWeek).toBe('2026-12-07');
    expect(view.cycle.chassisId).toBe('wb_storm_regent');
    expect(view.cycle.modifierIds).toEqual(['wb_mod_plated_hide', 'wb_mod_thermal_hardening']);
    expect(view.cycle.tier1Hp).toBe(1_440_000);
    expect(view.cycle.currentTier).toBe(1);
    expect(view.contribution).toBeNull();
    expect(view.attemptsToday).toBe(0);
  });

  it('adapts Tier 1 HP from the prior week median attempt damage', async () => {
    const seed = seedWithProfiles([A]);
    // 12 prior-week participants, each averaging 50,000 per attempt.
    seed.cycles.push({
      isoWeek: '2026-11-30', chassisId: 'wb_thornmother',
      modifierIds: ['wb_mod_overclocked_servos', 'wb_mod_corrosive_rain'],
      currentTier: 3, tierHpMax: 2_560_000, tierHpRemaining: 0,
      tier1Hp: 1_000_000, tiersCleared: 2, settledAt: '2026-12-07T00:00:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    for (let i = 0; i < 12; i++) {
      seed.contributions.push({
        isoWeek: '2026-11-30', userId: `u${i}`, totalDamage: 500_000,
        attemptsCount: 10, highestAttempt: 60_000, personalTierClaimed: 0,
      });
    }
    const store = new InMemoryWorldBossStore(seed);
    const view = await store.getCurrent(A, LEVERS, MON_DEC_07);
    expect(view.cycle.tier1Hp).toBe(12 * 50_000 * 4.5);
  });

  it('burns the shared pool and rolls Overkill tiers at the exact boundary', async () => {
    const seed = seedWithProfiles([A]);
    seed.cycles.push({
      isoWeek: '2026-12-07', chassisId: 'wb_storm_regent',
      modifierIds: ['wb_mod_plated_hide', 'wb_mod_thermal_hardening'],
      currentTier: 1, tierHpMax: 1000, tierHpRemaining: 1000,
      tier1Hp: 1000, tiersCleared: 0, settledAt: null,
      createdAt: '2026-12-07T00:00:00.000Z',
    });
    const store = new InMemoryWorldBossStore(seed);
    // 1000 (tier 1) + 1600 (tier 2) exactly: both clear, tier 3 opens full.
    const applied = await store.applyAttempt(
      A, { nonce: 'wb-nonce-boundary-1', damage: 2600, facts: {} }, LEVERS, MON_DEC_07,
    );
    expect(applied.tiersCleared).toBe(2);
    expect(applied.currentTier).toBe(3);
    expect(applied.tierHpMax).toBe(2560);
    expect(applied.tierHpRemaining).toBe(2560);
    expect(applied.contribution.totalDamage).toBe(2600);
    // A partial burn leaves the pool where the math puts it.
    const second = await store.applyAttempt(
      A, { nonce: 'wb-nonce-boundary-2', damage: 560, facts: {} }, LEVERS, MON_DEC_07,
    );
    expect(second.tiersCleared).toBe(0);
    expect(second.tierHpRemaining).toBe(2000);
  });

  it('replays a nonce without double-applying damage', async () => {
    const store = new InMemoryWorldBossStore(seedWithProfiles([A]));
    const first = await store.applyAttempt(
      A, { nonce: 'wb-nonce-replay-1', damage: 5000, facts: {} }, LEVERS, MON_DEC_07,
    );
    const replay = await store.applyAttempt(
      A, { nonce: 'wb-nonce-replay-1', damage: 999_999, facts: {} }, LEVERS, MON_DEC_07,
    );
    expect(first.idempotentReplay).toBe(false);
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.damage).toBe(5000);
    expect(replay.contribution.totalDamage).toBe(5000);
    expect(replay.contribution.attemptsCount).toBe(1);
  });

  it('enforces the daily attempt cap from the live lever', async () => {
    const store = new InMemoryWorldBossStore(seedWithProfiles([A]));
    const levers = { ...LEVERS, worldBossDailyAttemptCap: 2 };
    await store.applyAttempt(A, { nonce: 'wb-nonce-cap-1', damage: 10, facts: {} }, levers, MON_DEC_07);
    await store.applyAttempt(A, { nonce: 'wb-nonce-cap-2', damage: 10, facts: {} }, levers, MON_DEC_07);
    await expect(
      store.applyAttempt(A, { nonce: 'wb-nonce-cap-3', damage: 10, facts: {} }, levers, MON_DEC_07),
    ).rejects.toThrow(/world_boss_daily_cap/);
  });

  it('settles a closed week exactly once and pays profiles', async () => {
    const seed = seedWithProfiles([A, B]);
    seed.cycles.push({
      isoWeek: '2026-11-30', chassisId: 'wb_thornmother',
      modifierIds: ['wb_mod_overclocked_servos', 'wb_mod_corrosive_rain'],
      currentTier: 8, tierHpMax: 16_777_216, tierHpRemaining: 5_000_000,
      tier1Hp: 1_000_000, tiersCleared: 7, settledAt: null,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    seed.contributions.push(
      {
        isoWeek: '2026-11-30', userId: A, totalDamage: 300_000, attemptsCount: 10,
        highestAttempt: 40_000, personalTierClaimed: 0,
      },
      {
        isoWeek: '2026-11-30', userId: B, totalDamage: 500, attemptsCount: 1,
        highestAttempt: 500, personalTierClaimed: 0,
      },
    );
    const store = new InMemoryWorldBossStore(seed);

    const settled = await store.settleClosedWorldBossWeeks(MON_DEC_07);
    expect(settled.settledWeeks).toEqual(['2026-11-30']);
    expect(settled.payoutsPaid).toBe(2);
    expect(settled.creditsPaid).toBe(8300 + 2100);

    const profileA = seed.profiles.find((p) => p.id === A)!;
    // A: personal ladder through milestone 5 (6200 cr / 3100 xp / 1 key)
    //    + communal 7 tiers (2100 cr / 1050 xp / 2 keys).
    expect(profileA.credits).toBe(8300);
    expect(profileA.cacheTokens).toBe(3);
    const expectedXpA = applyXp(30, 0, 4150);
    expect(profileA.playerLevel).toBe(expectedXpA.player_level);
    expect(profileA.playerXp).toBe(expectedXpA.player_xp);
    const profileB = seed.profiles.find((p) => p.id === B)!;
    // B: no personal milestone; communal only.
    expect(profileB.credits).toBe(2100);
    expect(profileB.cacheTokens).toBe(2);
    expect(
      seed.contributions.find((c) => c.userId === A)?.personalTierClaimed,
    ).toBe(5);
    // Payout rows exist per kind with the planner's amounts.
    expect(seed.payouts.filter((p) => p.userId === A).map((p) => p.kind).sort())
      .toEqual(['communal', 'personal']);

    // Exactly once: a later heartbeat settles nothing and pays nothing.
    const again = await store.settleClosedWorldBossWeeks(MON_DEC_14);
    expect(again.settledWeeks).toEqual([]);
    expect(seed.profiles.find((p) => p.id === A)!.credits).toBe(8300);
  });

  it('skips orphaned contributions whose profile was deleted and still settles the week (0111)', async () => {
    const seed = seedWithProfiles([A]);
    const GHOST = '992cb9e0-9794-4857-8190-f30c99ff22ce';
    // GHOST intentionally has no profiles row.
    seed.cycles.push({
      isoWeek: '2026-11-30',
      chassisId: 'wb_thornmother',
      modifierIds: ['wb_mod_overclocked_servos', 'wb_mod_corrosive_rain'],
      currentTier: 4,
      tierHpMax: 2_560_000,
      tierHpRemaining: 1_000_000,
      tier1Hp: 1_000_000,
      tiersCleared: 3,
      settledAt: null,
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    seed.contributions.push(
      { isoWeek: '2026-11-30', userId: GHOST, totalDamage: 200_000, attemptsCount: 2, highestAttempt: 100_000, personalTierClaimed: 0 },
      { isoWeek: '2026-11-30', userId: A, totalDamage: 200_000, attemptsCount: 2, highestAttempt: 100_000, personalTierClaimed: 0 },
    );
    const store = new InMemoryWorldBossStore(seed);
    const settled = await store.settleClosedWorldBossWeeks(MON_DEC_07);
    expect(settled.settledWeeks).toEqual(['2026-11-30']);
    expect(settled.payoutsPaid).toBe(1);
    expect(seed.payouts.every((p) => p.userId === A)).toBe(true);
    expect(seed.ledger.every((l) => l.userId === A)).toBe(true);

    const migrationSql = readFileSync(
      resolve(process.cwd(), 'db/migrations/0111_world_boss_settle_skip_deleted_profiles.sql'),
      'utf8',
    );
    expect(migrationSql).toContain('select * into m from public.profiles where id = c.user_id for update;');
    expect(migrationSql).toContain('if not found then');
    expect(migrationSql).toContain('continue;');
  });
});

describe('planWorldBossPayouts', () => {
  it('pays the personal ladder cumulatively and the communal rate per tier', () => {
    const plan = planWorldBossPayouts({
      tier1Hp: 1_000_000,
      tiersCleared: 7,
      contributions: [
        { userId: A, totalDamage: 300_000, attemptsCount: 10 }, // 30% → milestone 5
        { userId: B, totalDamage: 50_000, attemptsCount: 4 }, // 5% → milestone 2
        { userId: 'ghost', totalDamage: 0, attemptsCount: 1 }, // excluded
      ],
    });
    const byUser = new Map(plan.map((p) => [p.userId, p]));
    expect(byUser.get(A)).toMatchObject({
      personalMilestone: 5, personalCredits: 6200, personalXp: 3100, personalKeys: 1,
      communalCredits: 2100, communalXp: 1050, communalKeys: 2,
      creditsAwarded: 8300, xpAwarded: 4150, cacheKeysAwarded: 3,
    });
    expect(byUser.get(B)).toMatchObject({
      personalMilestone: 2, personalCredits: 600, personalXp: 300, personalKeys: 0,
      communalCredits: 2100, communalXp: 1050, communalKeys: 2,
    });
    expect(byUser.has('ghost')).toBe(false);
  });

  it('caps communal keys by the weekly lever and never scales keys', () => {
    const plan = planWorldBossPayouts({
      tier1Hp: 1_000_000,
      tiersCleared: 40, // 13 keys uncapped
      contributions: [{ userId: A, totalDamage: 300_000, attemptsCount: 10 }],
      levers: { worldBossRewardScalar: 2, worldBossWeeklyKeyCap: 3 },
    });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      communalKeys: 3,
      communalCredits: 40 * 300 * 2,
      personalKeys: 1, // milestone key unscaled
      personalCredits: 6200 * 2,
    });
  });
});

// ---------------------------------------------------------------------------
// 6. Economy meter parity (in-memory fold)
// ---------------------------------------------------------------------------

describe('economy meters — world boss attribution', () => {
  it('folds settlement credits into the minted total and counts attempts/tiers', async () => {
    const day = '2026-12-07';
    const at = (h: number) => `${day}T${String(h).padStart(2, '0')}:00:00.000Z`;
    const seed: EconomySeed = {
      ...emptyEconomySeed(),
      ledger: [
        { action_type: 'cc_apply_world_boss_attempt', created_at: at(1), result_payload: { damage: 100, tiers_cleared: 1 } },
        { action_type: 'cc_apply_world_boss_attempt', created_at: at(2), result_payload: { damage: 200, tiers_cleared: 0 } },
        { action_type: 'cc_apply_world_boss_attempt', created_at: at(3), result_payload: { damage: 300, tiers_cleared: 2 } },
        { action_type: 'cc_settle_world_boss_week', created_at: at(4), result_payload: { credits_awarded: 8300, xp_awarded: 4150, cache_keys_awarded: 3 } },
        { action_type: 'cc_settle_world_boss_week', created_at: at(5), result_payload: { credits_awarded: 2700, xp_awarded: 1350, cache_keys_awarded: 2 } },
      ],
    };
    const store = new InMemoryEconomyStore(seed);
    const m = await store.computeMetricsForDay(day);
    expect(m.worldBossAttempts).toBe(3);
    expect(m.worldBossTiersCleared).toBe(3);
    expect(m.creditsMintedWorldBoss).toBe(11_000);
    expect(m.creditsMintedTotal).toBe(11_000);
  });
});

// ---------------------------------------------------------------------------
// 7. Route identity over HTTP
// ---------------------------------------------------------------------------

const openServers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (openServers.length) await openServers.pop()?.();
});

function listen(app: express.Express): Promise<string> {
  return new Promise((resolveListen) => {
    const server = app.listen(0);
    server.on('listening', () => {
      const { port } = server.address() as AddressInfo;
      openServers.push(() => new Promise<void>((r) => server.close(() => r())));
      resolveListen(`http://127.0.0.1:${port}`);
    });
  });
}

function stubGameplayStore(): ChefGameplayStore {
  return {
    getBossProfile: async () => ({
      player_level: 30,
      credits: 1000,
      consumables: {},
      boss_state: {},
      skill_spends: {},
      action_skill_charge: 0,
      action_skill_selection: null,
      active_hunter_id: null,
      cache_rank_spends: {},
    }),
    getEquippedItems: async () => [],
    getDeathRecord: async () => null,
    getResearchBonuses: async () => zeroResearchBonuses(),
  } as unknown as ChefGameplayStore;
}

describe('world boss routes — JWT identity', () => {
  async function boot() {
    const worldBossStore = new InMemoryWorldBossStore(seedWithProfiles([A, B]));
    const app = express();
    app.use(express.json());
    mountWorldBossRoutes(app, stubGameplayStore(), worldBossStore, {
      jwtSecret: SECRET,
      now: () => MON_DEC_07,
    });
    const base = await listen(app);
    return { base, worldBossStore };
  }

  it('rejects unauthenticated reads and attempts', async () => {
    const { base } = await boot();
    const current = await fetch(`${base}/api/world-boss/current`);
    expect(current.status).toBe(401);
    const attempt = await fetch(`${base}/api/world-boss/attempt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nonce: 'wb-route-nonce-1' }),
    });
    expect(attempt.status).toBe(401);
  });

  it('rejects a body playerId that disagrees with the token (403)', async () => {
    const { base } = await boot();
    const tokenA = issueAccessToken(SECRET, A, false);
    const res = await fetch(`${base}/api/world-boss/attempt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ playerId: B, nonce: 'wb-route-nonce-2', damage: 999_999_999 }),
    });
    expect(res.status).toBe(403);
  });

  it('never reads a claimed damage — the server roll lands on the token identity', async () => {
    const { base, worldBossStore } = await boot();
    const tokenA = issueAccessToken(SECRET, A, false);
    const res = await fetch(`${base}/api/world-boss/attempt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ nonce: 'wb-route-nonce-3', damage: 999_999_999 }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { damage: number; verified: boolean };
    expect(body.verified).toBe(true);
    // An unarmed level-30 build prices a small deterministic damage —
    // emphatically not the claimed figure.
    expect(body.damage).toBeGreaterThanOrEqual(1);
    expect(body.damage).toBeLessThan(999_999_999);
    const viewA = await worldBossStore.getCurrent(A, LEVERS, MON_DEC_07);
    const viewB = await worldBossStore.getCurrent(B, LEVERS, MON_DEC_07);
    expect(viewA.contribution?.totalDamage).toBe(body.damage);
    expect(viewB.contribution).toBeNull();
  });
});

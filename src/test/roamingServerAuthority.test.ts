/**
 * Server-owned roaming authority & survival state (R01, #557, migration 0106).
 *
 * Adversarial and lifecycle verification across:
 *   1. Forged or omitted `body.survival` is ignored; server-persisted
 *      `profiles.roaming_survival_state` owns HP/shield/death.
 *   2. Missing / non-roaming / wrong-area `active_actions` returns 409 and pays 0
 *      (including race between route pre-check and atomic applier).
 *   3. Atomic DB wall-clock pacing across independent handler instances
 *      (simulating restarts and multi-instance Railway deploys).
 *   4. Legitimate 3s ticker cadence succeeds indefinitely without hitting 429.
 *   5. Offline settlement handoff clears `roaming_survival_state` and blocks an
 *      immediate post-settlement 20-tick burst.
 *   6. Resurrection clears both `death_state` and `roaming_survival_state` so the
 *      next roaming claim starts alive at full canonical HP/shield.
 *   7. Migration 0106 SQL contract verification.
 */
import express from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROAMING_AREAS } from '@/constants/roamingAreas';
import { computeCanonicalMaxHp } from '@/lib/combat/damageContract';
import { buildStarterWeaponPayload } from '../server/lib/starterWeapon';
import { issueAccessToken } from '../server/auth/tokens';
import { InMemoryChefGameplayStore } from '../server/gameplay/memory';
import { mountGameplayRoutes } from '../server/gameplay/routes';
import { createClaimHandler } from '../server/routes/roamingHandler';

const SECRET = 'test-secret-at-least-32-chars-long!!';
const PLAYER_A = '11111111-1111-4111-8111-111111111111';
const PLAYER_B = '22222222-2222-4222-8222-222222222222';
const PLAYER_C = '33333333-3333-4333-8333-333333333333';

const SAFE_AREA = ROAMING_AREAS[0];
const TOP_AREA = ROAMING_AREAS.reduce(
  (best, area) => (area.unlockLevel > best.unlockLevel ? area : best),
  ROAMING_AREAS[0],
);
const OTHER_AREA = ROAMING_AREAS.find((a) => a.id !== SAFE_AREA.id) ?? TOP_AREA;

const openServers: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (openServers.length) await openServers.pop()?.();
});

async function listen(app: express.Express): Promise<string> {
  const server = app.listen(0);
  await new Promise<void>((resolveListen) => server.once('listening', resolveListen));
  openServers.push(
    () =>
      new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      }),
  );
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function makeFullServer(
  store: InMemoryChefGameplayStore,
  opts: { enforceWallClockPacing?: boolean; now?: () => Date } = {},
) {
  const app = express();
  app.use(express.json());
  mountGameplayRoutes(app, store, {
    jwtSecret: SECRET,
    enforceWallClockPacing: opts.enforceWallClockPacing,
    now: opts.now,
  });
  const base = await listen(app);
  return {
    base,
    tokenA: issueAccessToken(SECRET, PLAYER_A, false),
    tokenB: issueAccessToken(SECRET, PLAYER_B, false),
    tokenC: issueAccessToken(SECRET, PLAYER_C, false),
  };
}

async function makeStandaloneClaimServer(
  store: InMemoryChefGameplayStore,
  opts: { enforceWallClockPacing?: boolean; now?: () => Date } = {},
) {
  const app = express();
  app.use(express.json());
  app.post(
    '/api/claim',
    createClaimHandler(store, {
      jwtSecret: SECRET,
      enforceWallClockPacing: opts.enforceWallClockPacing,
      now: opts.now,
    }),
  );
  return listen(app);
}

async function post(
  base: string,
  path: string,
  body: unknown,
  token?: string,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe('roaming server authority (R01, #557, migration 0106)', () => {
  it('returns the ordered hits even when both kills have already spawned a full-health replacement', async () => {
    const store = new InMemoryChefGameplayStore();
    const salvage = vi.spyOn(store, 'applyAutoSalvage');
    store.seedProfile({ id: PLAYER_A, player_level: 12 });
    store.seedActiveAction({ user_id: PLAYER_A, active_action: 'roaming_loot', target_id: SAFE_AREA.id });
    store.seedItem({
      id: 'starter', owner_user_id: PLAYER_A, runtime_state: 'equipped', equipped_slot: 'primary',
      payload: buildStarterWeaponPayload('starter'),
    });
    const { base, tokenA } = await makeFullServer(store);
    const { status, json } = await post(base, '/api/claim', { areaId: SAFE_AREA.id, ticks: 2, tickCount: 2 }, tokenA);
    expect(status).toBe(200);
    // This seed drops gear on the second tick. Even single-digit claim
    // numbers must pass the settlement nonce validator.
    expect(salvage).toHaveBeenCalledOnce();
    await expect(salvage.mock.results[0].value).resolves.toBeDefined();
    expect(json.combatTicks).toMatchObject([
      { tick: 1, hits: [{ targetId: 'dustwaste_raider', before: 45, maxHp: 45, after: 0 }] },
      { tick: 2, hits: [{ targetId: 'dustwaste_drone', before: 35, maxHp: 35, after: 0 }] },
    ]);
    expect(json.killCycle).toMatchObject({ currentTargetHp: 80, currentTargetHpMax: 80, monstersKilledCount: 2 });
    expect(json.survival).toMatchObject({ maxHp: computeCanonicalMaxHp(12, 0, 0), maxShield: 0 });
  });

  it('1. ignores forged or omitted body.survival and uses server-persisted roaming_survival_state', async () => {
    const store = new InMemoryChefGameplayStore();
    const { base, tokenA, tokenB, tokenC } = await makeFullServer(store);

    const lowSurvival = {
      currentHp: 1,
      shieldHp: 0,
      shieldNovaArmed: false,
      trickleArmed: true,
      tickCount: 0,
    };

    for (const id of [PLAYER_A, PLAYER_B, PLAYER_C]) {
      store.seedProfile({
        id,
        player_level: 60,
        credits: 5000,
        roaming_survival_state: { ...lowSurvival },
      });
      store.seedActiveAction({
        user_id: id,
        active_action: 'roaming_loot',
        target_id: TOP_AREA.id,
      });
    }

    const honest = await post(
      base,
      '/api/claim',
      {
        areaId: TOP_AREA.id,
        ticks: 20,
        tickCount: 20,
        survival: { currentHp: 1, shieldHp: 0, maxHp: 700, trickleArmed: true },
      },
      tokenA,
    );
    const forgedGodHp = await post(
      base,
      '/api/claim',
      {
        areaId: TOP_AREA.id,
        ticks: 20,
        tickCount: 20,
        survival: {
          currentHp: 999_999,
          shieldHp: 999_999,
          maxHp: 999_999,
          trickleArmed: true,
          shieldNovaArmed: true,
        },
      },
      tokenB,
    );
    const omittedSurvival = await post(
      base,
      '/api/claim',
      {
        areaId: TOP_AREA.id,
        ticks: 20,
        tickCount: 20,
      },
      tokenC,
    );

    expect(honest.status).toBe(200);
    expect(forgedGodHp.status).toBe(200);
    expect(omittedSurvival.status).toBe(200);

    // All three must die identically — forged HP does not heal, and omitting
    // body.survival no longer disables survival modeling.
    expect((honest.json.survival as Record<string, unknown>).isDead).toBe(true);
    expect((forgedGodHp.json.survival as Record<string, unknown>).isDead).toBe(true);
    expect((omittedSurvival.json.survival as Record<string, unknown>).isDead).toBe(true);
    expect((forgedGodHp.json.survival as Record<string, unknown>).currentHp).toBe(0);
    expect((omittedSurvival.json.survival as Record<string, unknown>).currentHp).toBe(0);
    expect(await store.getDeathRecord(PLAYER_B)).not.toBeNull();
    expect(await store.getDeathRecord(PLAYER_C)).not.toBeNull();
    expect(store.profiles.get(PLAYER_B)!.roaming_survival_state).toMatchObject({
      currentHp: 0,
      shieldHp: 0,
      tickCount: 20,
    });
  });

  it('2. rejects missing, non-roaming, wrong-area, and raced active_actions with 409 and pays 0', async () => {
    const store = new InMemoryChefGameplayStore();
    const { base, tokenA } = await makeFullServer(store);
    store.seedProfile({ id: PLAYER_A, player_level: 10, credits: 100 });

    const assertNothingPaid = () => {
      const p = store.profiles.get(PLAYER_A)!;
      expect(p.credits).toBe(100);
      expect(p.player_xp).toBe(0);
      expect(p.last_claimed_tick).toBe(0);
      expect(store.items.size).toBe(0);
      expect(store.ledger.size).toBe(0);
    };

    // 2a. No active_actions row at all.
    const noAction = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 5, tickCount: 5 },
      tokenA,
    );
    expect(noAction.status).toBe(409);
    expect(noAction.json.error).toBe('not_roaming');
    assertNothingPaid();

    // 2b. Non-roaming activities ('crafting', 'extraction').
    for (const kind of ['crafting', 'extraction'] as const) {
      store.seedActiveAction({ user_id: PLAYER_A, active_action: kind, target_id: SAFE_AREA.id });
      const res = await post(
        base,
        '/api/claim',
        { areaId: SAFE_AREA.id, ticks: 5, tickCount: 5 },
        tokenA,
      );
      expect(res.status).toBe(409);
      expect(res.json.error).toBe('not_roaming');
      assertNothingPaid();
    }

    // 2c. Roaming in a different area.
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: OTHER_AREA.id,
    });
    const wrongArea = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 5, tickCount: 5 },
      tokenA,
    );
    expect(wrongArea.status).toBe(409);
    expect(wrongArea.json.error).toBe('area_mismatch');
    assertNothingPaid();

    // 2d. Race condition: active_action flips after pre-check, before applyChefRewards.
    const racingStore = new (class extends InMemoryChefGameplayStore {
      override async getActiveAction(playerId: string) {
        const row = await super.getActiveAction(playerId);
        // Simulate another request switching active_actions right after pre-check.
        this.activeActions.set(playerId, {
          user_id: playerId,
          active_action: 'crafting',
          target_id: null,
          started_at: new Date().toISOString(),
          last_heartbeat_at: new Date().toISOString(),
          activity_payload: {},
        });
        return row;
      }
    })();
    racingStore.seedProfile({ id: PLAYER_A, player_level: 10, credits: 100 });
    racingStore.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
    });
    const raceBase = await makeStandaloneClaimServer(racingStore);
    const raceRes = await post(
      raceBase,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 5, tickCount: 5 },
      tokenA,
    );
    expect(raceRes.status).toBe(409);
    expect(raceRes.json.error).toBe('not_roaming');
    expect(racingStore.profiles.get(PLAYER_A)!.credits).toBe(100);
    expect(racingStore.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(0);
    expect(racingStore.ledger.size).toBe(0);
  });

  it('3. enforces atomic DB wall-clock pacing across two separate handler instances', async () => {
    let clockMs = 1_700_000_000_000;
    const now = () => new Date(clockMs);
    const sharedStore = new InMemoryChefGameplayStore(now);
    sharedStore.seedProfile({ id: PLAYER_A, player_level: 10, credits: 0 });
    sharedStore.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
    });

    const instanceA = await makeStandaloneClaimServer(sharedStore, {
      enforceWallClockPacing: true,
      now,
    });
    const instanceB = await makeStandaloneClaimServer(sharedStore, {
      enforceWallClockPacing: true,
      now,
    });
    const tokenA = issueAccessToken(SECRET, PLAYER_A, false);

    // First 20-tick claim on Instance A succeeds (initial claim sets bankedTicks = 4).
    const first = await post(
      instanceA,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 20, tickCount: 20 },
      tokenA,
    );
    expect(first.status).toBe(200);
    const creditsAfterFirst = sharedStore.profiles.get(PLAYER_A)!.credits;
    const ledgerAfterFirst = sharedStore.ledger.size;

    // Immediate 20-tick burst on Instance B is rejected with 429 and pays 0.
    const burst = await post(
      instanceB,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 20, tickCount: 40 },
      tokenA,
    );
    expect(burst.status).toBe(429);
    expect(burst.json.error).toBe('claim_rate_limited');
    expect(sharedStore.profiles.get(PLAYER_A)!.credits).toBe(creditsAfterFirst);
    expect(sharedStore.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(20);
    expect(sharedStore.ledger.size).toBe(ledgerAfterFirst);

    // Advancing the store clock by 60s (20 ticks) allows Claim 2 on Instance B.
    clockMs += 60_000;
    const afterWait = await post(
      instanceB,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 20, tickCount: 40 },
      tokenA,
    );
    expect(afterWait.status).toBe(200);
    expect(sharedStore.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(40);
  });

  it('4. allows legitimate 3s ticker cadence indefinitely without hitting 429', async () => {
    let clockMs = 1_700_000_000_000;
    const now = () => new Date(clockMs);
    const store = new InMemoryChefGameplayStore(now);
    store.seedProfile({ id: PLAYER_A, player_level: 10 });
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
    });
    const base = await makeStandaloneClaimServer(store, {
      enforceWallClockPacing: true,
      now,
    });
    const tokenA = issueAccessToken(SECRET, PLAYER_A, false);

    for (let tick = 1; tick <= 15; tick++) {
      const res = await post(
        base,
        '/api/claim',
        { areaId: SAFE_AREA.id, ticks: 1, tickCount: tick },
        tokenA,
      );
      expect(res.status).toBe(200);
      clockMs += 3_000;
    }
    expect(store.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(15);
  });

  it('5. offline-settle handoff clears roaming_survival_state and blocks immediate post-settlement burst', async () => {
    let clockMs = 1_700_000_000_000;
    const now = () => new Date(clockMs);
    const store = new InMemoryChefGameplayStore(now);
    store.seedProfile({
      id: PLAYER_A,
      player_level: 10,
      roaming_survival_state: {
        currentHp: 12,
        shieldHp: 0,
        shieldNovaArmed: false,
        trickleArmed: true,
        tickCount: 0,
      },
    });
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
      started_at: new Date(clockMs).toISOString(),
      last_heartbeat_at: new Date(clockMs).toISOString(),
    });
    const { base, tokenA } = await makeFullServer(store, {
      enforceWallClockPacing: true,
      now,
    });

    // Foreground claim persists lowered survival state.
    const c1 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 1 },
      tokenA,
    );
    expect(c1.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_survival_state).not.toBeNull();

    // Advance 2 minutes and run offline settlement.
    clockMs += 120_000;
    const settle = await post(
      base,
      '/api/settle-offline',
      { playerId: PLAYER_A, settlementNonce: 'settle:r01-handoff-1' },
      tokenA,
    );
    expect(settle.status).toBe(200);
    expect(settle.json.settled).toBe(true);
    expect(store.profiles.get(PLAYER_A)!.roaming_survival_state).toBeNull();

    const settledTick = store.profiles.get(PLAYER_A)!.last_claimed_tick;
    expect(settledTick).toBeGreaterThan(1);

    // Immediate 20-tick burst right after offline settlement must be rate-limited
    // because cc_apply_chef_rewards anchors against greatest(last_roaming_claim_at, last_roaming_settled_at).
    const postSettleBurst = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 20, tickCount: settledTick + 20 },
      tokenA,
    );
    expect(postSettleBurst.status).toBe(429);
    expect(postSettleBurst.json.error).toBe('claim_rate_limited');

    // A normal 1-tick claim after 3s succeeds and starts from full canonical HP.
    clockMs += 3_000;
    const afterSettle = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: settledTick + 1 },
      tokenA,
    );
    expect(afterSettle.status).toBe(200);
    const canonicalMaxHp = computeCanonicalMaxHp(10, 0, 0);
    const survival = afterSettle.json.survival as Record<string, unknown>;
    expect(survival.isDead).toBe(false);
    expect(Number(survival.currentHp)).toBeGreaterThan(12);
    expect(Number(survival.currentHp)).toBeLessThanOrEqual(canonicalMaxHp);
  });

  it('6. resurrection clears both death_state and roaming_survival_state so next claim starts alive at full HP', async () => {
    const store = new InMemoryChefGameplayStore();
    store.seedProfile({
      id: PLAYER_A,
      player_level: 60,
      credits: 100_000,
      roaming_survival_state: {
        currentHp: 1,
        shieldHp: 0,
        shieldNovaArmed: false,
        trickleArmed: true,
        tickCount: 0,
      },
    });
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: TOP_AREA.id,
    });
    const { base, tokenA } = await makeFullServer(store);

    // Lethal claim records death + 0 HP survival state.
    const lethal = await post(
      base,
      '/api/claim',
      { areaId: TOP_AREA.id, ticks: 20, tickCount: 20 },
      tokenA,
    );
    expect(lethal.status).toBe(200);
    expect((lethal.json.survival as Record<string, unknown>).isDead).toBe(true);
    expect(await store.getDeathRecord(PLAYER_A)).not.toBeNull();
    expect(store.profiles.get(PLAYER_A)!.roaming_survival_state).toMatchObject({
      currentHp: 0,
      shieldHp: 0,
      tickCount: 20,
    });

    // Resurrect clears both death_state and roaming_survival_state.
    const revive = await post(
      base,
      '/api/resurrect',
      { playerId: PLAYER_A, method: 'paid', nonce: 'resurrect:r01-reset-1' },
      tokenA,
    );
    expect(revive.status).toBe(200);
    expect(revive.json.resurrected).toBe(true);
    expect(await store.getDeathRecord(PLAYER_A)).toBeNull();
    expect(store.profiles.get(PLAYER_A)!.roaming_survival_state).toBeNull();

    // Switch to safe area and claim 1 tick — starts fresh alive near full canonical HP.
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
    });
    const nextClaim = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 21 },
      tokenA,
    );
    expect(nextClaim.status).toBe(200);
    const survival = nextClaim.json.survival as Record<string, unknown>;
    const canonicalMaxHp = computeCanonicalMaxHp(60, 0, 0);
    expect(survival.isDead).toBe(false);
    expect(Number(survival.currentHp)).toBeGreaterThan(canonicalMaxHp * 0.8);
    expect(Number(survival.currentHp)).toBeLessThanOrEqual(canonicalMaxHp);
  });

  it('7. migration 0106 SQL enforces active_actions, strict atomic wall-clock pacing, revokes, and cc_resurrect reset', () => {
    const sql = readFileSync(
      resolve(process.cwd(), 'db/migrations/0106_roaming_authority_r01.sql'),
      'utf8',
    );
    expect(sql).toContain('add column if not exists roaming_survival_state jsonb');
    expect(sql).toContain('add column if not exists last_roaming_claim_at timestamptz');
    expect(sql).toContain('add column if not exists roaming_claim_banked_ticks numeric(10, 4) not null default 4');
    expect(sql).toContain('drop function if exists public.cc_apply_chef_rewards(');
    expect(sql).toContain('_ticks integer default 1');
    expect(sql).toContain('_enforce_pacing boolean default true');
    expect(sql).toContain('roaming_not_active');
    expect(sql).toContain('roaming_area_mismatch');
    expect(sql).toContain('claim_rate_limited');
    expect(sql).toContain('greatest(p.last_roaming_claim_at, p.last_roaming_settled_at)');
    expect(sql).toContain('base_banked_ticks := least(coalesce(p.roaming_claim_banked_ticks, 4::numeric), 2::numeric)');
    expect(sql).toContain('if claimed_ticks > available_ticks then');
    expect(sql).not.toContain('ceil(available_ticks + 2');
    expect(sql).toContain('revoke execute on function public.cc_apply_chef_rewards(');
    expect(sql).toContain(') from public;');
    expect(sql).toContain('create or replace function public.cc_resurrect(');
    expect(sql).toContain('roaming_survival_state = null');
  });

  it('8. blocks zero-dt small-tick (ticks <= 2) and 1ms ticks=3 bursts once initial bank is drained', async () => {
    let clockMs = 1_700_000_000_000;
    const now = () => new Date(clockMs);
    const store = new InMemoryChefGameplayStore(now);
    store.seedProfile({ id: PLAYER_A, player_level: 10, credits: 0 });
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
    });
    const base = await makeStandaloneClaimServer(store, {
      enforceWallClockPacing: true,
      now,
    });
    const tokenA = issueAccessToken(SECRET, PLAYER_A, false);

    // Bootstrap claim initializes bank to 4.
    const c0 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 2, tickCount: 2 },
      tokenA,
    );
    expect(c0.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_claim_banked_ticks).toBe(4);

    // Drain the 4-tick bank at dt = 0ms (2 + 2 = 4).
    const c1 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 2, tickCount: 4 },
      tokenA,
    );
    expect(c1.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_claim_banked_ticks).toBe(2);

    const c2 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 2, tickCount: 6 },
      tokenA,
    );
    expect(c2.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_claim_banked_ticks).toBe(0);

    const creditsBeforeSpam = store.profiles.get(PLAYER_A)!.credits;
    const xpBeforeSpam = store.profiles.get(PLAYER_A)!.player_xp;
    const ledgerBeforeSpam = store.ledger.size;

    // Subsequent ticks: 2 and ticks: 1 claims at dt = 0ms must return 429 and pay 0.
    const spamTwo = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 2, tickCount: 8 },
      tokenA,
    );
    expect(spamTwo.status).toBe(429);
    expect(spamTwo.json.error).toBe('claim_rate_limited');

    const spamOne = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 7 },
      tokenA,
    );
    expect(spamOne.status).toBe(429);
    expect(spamOne.json.error).toBe('claim_rate_limited');

    // Even at dt = 1ms, ticks: 3 and ticks: 1 must still return 429 and pay 0.
    clockMs += 1;
    const spamThreeAt1ms = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 3, tickCount: 9 },
      tokenA,
    );
    expect(spamThreeAt1ms.status).toBe(429);
    expect(spamThreeAt1ms.json.error).toBe('claim_rate_limited');

    expect(store.profiles.get(PLAYER_A)!.credits).toBe(creditsBeforeSpam);
    expect(store.profiles.get(PLAYER_A)!.player_xp).toBe(xpBeforeSpam);
    expect(store.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(6);
    expect(store.ledger.size).toBe(ledgerBeforeSpam);

    // Waiting a full 3s cadence allows 1 tick again.
    clockMs += 3_000;
    const afterCadence = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 7 },
      tokenA,
    );
    expect(afterCadence.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(7);
  });

  it('9. caps stale accumulated banked ticks after offline settlement to block post-settle 20-tick burst', async () => {
    let clockMs = 1_700_000_000_000;
    const now = () => new Date(clockMs);
    const store = new InMemoryChefGameplayStore(now);
    store.seedProfile({ id: PLAYER_A, player_level: 10, credits: 0 });
    store.seedActiveAction({
      user_id: PLAYER_A,
      active_action: 'roaming_loot',
      target_id: SAFE_AREA.id,
      started_at: new Date(clockMs).toISOString(),
      last_heartbeat_at: new Date(clockMs).toISOString(),
    });
    const { base, tokenA } = await makeFullServer(store, {
      enforceWallClockPacing: true,
      now,
    });

    // Step 1: Initial foreground claim -> banked = 4.
    const c1 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 1 },
      tokenA,
    );
    expect(c1.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_claim_banked_ticks).toBe(4);

    // Step 2: Advance clock 60s+ (20 ticks) and claim 1 tick -> accumulates 23 banked ticks.
    clockMs += 60_000;
    const c2 = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: 2 },
      tokenA,
    );
    expect(c2.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.roaming_claim_banked_ticks).toBeGreaterThanOrEqual(20);

    // Step 3: Go offline for 2 minutes and run POST /api/settle-offline.
    clockMs += 120_000;
    const settle = await post(
      base,
      '/api/settle-offline',
      { playerId: PLAYER_A, settlementNonce: 'settle:r01-stale-bank-1' },
      tokenA,
    );
    expect(settle.status).toBe(200);
    expect(settle.json.settled).toBe(true);

    const settledTick = store.profiles.get(PLAYER_A)!.last_claimed_tick;
    const creditsAfterSettle = store.profiles.get(PLAYER_A)!.credits;
    const xpAfterSettle = store.profiles.get(PLAYER_A)!.player_xp;
    const ledgerAfterSettle = store.ledger.size;

    // Step 4: Immediate (dt = 0ms) 20-tick foreground claim must be rejected with 429 and pay 0.
    const burst = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 20, tickCount: settledTick + 20 },
      tokenA,
    );
    expect(burst.status).toBe(429);
    expect(burst.json.error).toBe('claim_rate_limited');
    expect(store.profiles.get(PLAYER_A)!.credits).toBe(creditsAfterSettle);
    expect(store.profiles.get(PLAYER_A)!.player_xp).toBe(xpAfterSettle);
    expect(store.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(settledTick);
    expect(store.ledger.size).toBe(ledgerAfterSettle);

    // Step 5: A legitimate 1-tick claim still succeeds after settlement.
    clockMs += 3_000;
    const legit = await post(
      base,
      '/api/claim',
      { areaId: SAFE_AREA.id, ticks: 1, tickCount: settledTick + 1 },
      tokenA,
    );
    expect(legit.status).toBe(200);
    expect(store.profiles.get(PLAYER_A)!.last_claimed_tick).toBe(settledTick + 1);
  });
});

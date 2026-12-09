/**
 * Guided Milestones (migration 0109, owner-ruled 2026-12-09).
 *
 * Covers:
 *  - Catalog parity across src/content/guidedMilestones.ts, wl/src/data/catalog.ts,
 *    and db/migrations/0109_guided_milestones.sql.
 *  - JWT auth enforcement and body validation (401 / 400).
 *  - Unmet-condition rejection (409, zero rewards minted).
 *  - All 9 server-evaluated predicates + exact catalog reward landing
 *    (credits, unified Scrap, cache keys, Cache Rank tokens, GenericFuelCell).
 *  - Double-claim rejection (409, zero duplicate rewards).
 *  - Endless depth-0 negative check (depth_reached >= 1 required).
 */
import express from 'express';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GUIDED_MILESTONE_DEFS,
  GUIDED_MILESTONE_IDS,
  type GuidedMilestoneId,
} from '@/content/guidedMilestones';
import { GUIDED_MILESTONES as WL_CATALOG_MILESTONES } from '../../wl/src/data/catalog';
import { mountMilestonesRoutes } from '../server/gameplay/routes';
import { InMemoryChefGameplayStore } from '../server/gameplay/memory';
import { issueAccessToken } from '../server/auth/tokens';

const SECRET = 'test-secret-at-least-32-chars-long!!';
const PLAYER_A = '11111111-1111-4111-8111-111111111111';
const PLAYER_B = '22222222-2222-4222-8222-222222222222';

type Json = Record<string, unknown>;

async function startHarness(store: InMemoryChefGameplayStore) {
  const app = express();
  app.use(express.json());
  mountMilestonesRoutes(app, store, { jwtSecret: SECRET });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return { server, baseUrl };
}

async function reqJson(
  baseUrl: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; body: Json }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers: {
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const body = (await res.json()) as Json;
  return { status: res.status, body };
}

describe('guided milestones — catalog & migration parity', () => {
  it('content definitions match wl/src/data/catalog.ts exactly (all 9 milestones & rewards)', () => {
    expect(GUIDED_MILESTONE_DEFS.length).toBe(9);
    expect(WL_CATALOG_MILESTONES.length).toBe(9);

    for (let i = 0; i < GUIDED_MILESTONE_DEFS.length; i += 1) {
      const srv = GUIDED_MILESTONE_DEFS[i];
      const wl = WL_CATALOG_MILESTONES[i];
      expect(srv.id).toBe(wl.id);
      expect(srv.step).toBe(wl.step);
      expect(srv.title).toBe(wl.title);
      expect(srv.goalText).toBe(wl.goalText);
      expect(srv.rewards.credits).toBe(wl.rewardCr);
      expect(srv.rewards.scrap).toBe(wl.rewardScrap);
      expect(srv.rewards.cacheKeys).toBe(wl.rewardKeys ?? 0);
      expect(srv.rewards.cacheRankTokens).toBe(wl.rewardTokens ?? 0);
      expect(srv.rewards.fuelCells).toBe(wl.rewardFuel ?? 0);
    }
  });

  it('migration 0109 seeds every milestone with matching reward numbers and revokes service functions', () => {
    const sql = readFileSync(
      join(__dirname, '../..', 'db', 'migrations', '0109_guided_milestones.sql'),
      'utf8',
    );
    for (const def of GUIDED_MILESTONE_DEFS) {
      expect(sql).toContain(`'${def.id}'`);
      const rowPattern = new RegExp(
        `'${def.id}'\\s*,\\s*${def.step}\\s*,[\\s\\S]*?${def.rewards.credits}\\s*,\\s*${def.rewards.scrap}\\s*,\\s*${def.rewards.cacheKeys}\\s*,\\s*${def.rewards.cacheRankTokens}\\s*,\\s*${def.rewards.fuelCells}`,
      );
      expect(sql).toMatch(rowPattern);
    }
    expect(sql).toContain('revoke all on function public.cc_evaluate_guided_milestones(uuid) from public');
    expect(sql).toContain('revoke all on function public.cc_claim_guided_milestone(uuid, text) from public');
  });
});

describe('guided milestones — HTTP routes & server authority', () => {
  const servers: Array<ReturnType<ReturnType<typeof express>['listen']>> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await new Promise<void>((r) => s.close(() => r()));
    }
  });

  function seedFreshPlayer(store: InMemoryChefGameplayStore, id: string) {
    store.seedProfile({
      id,
      credits: 1000,
      materials: { Scrap: 100 },
      cache_tokens: 2,
      cache_rank_tokens: 1,
      consumables: {},
      boss_state: {},
      cache_rank_spends: {},
    });
  }

  function satisfyCondition(store: InMemoryChefGameplayStore, playerId: string, id: GuidedMilestoneId) {
    const p = store.profiles.get(playerId)!;
    switch (id) {
      case 'ms_roam_kill':
        store.contractStats.set(`${playerId}:combat.roaming_kills`, 1);
        break;
      case 'ms_equip_upgrade':
        store.milestoneEquipActors.add(playerId);
        break;
      case 'ms_first_boss':
        p.boss_state = { defeatedBossIds: ['dune_tyrant'] };
        break;
      case 'ms_craft_item':
        store.craftJobs.push({
          id: 'job-1',
          owner_user_id: playerId,
          bench: 1,
          recipe_id: 'recipe_medkit',
          status: 'queued',
          quantity_total: 1,
          quantity_done: 0,
          accrued_ms: 0,
          unit_duration_ms: 30_000,
          escrow_credits: 0,
          escrow_scrap: 10,
          escrow_materials: {},
          escrow_essences: {},
          escrow_cores: 0,
          catalyst_mode: 'none',
          quality_bonus: 0,
          speed_mult: 1,
          created_at: new Date().toISOString(),
          last_settled_at: new Date().toISOString(),
          kind: 'craft',
        } as unknown as (typeof store.craftJobs)[number]);
        break;
      case 'ms_push_endless':
        store.endlessRuns.push({
          id: 'run-1',
          user_id: playerId,
          status: 'active',
          started_at: new Date().toISOString(),
          ended_at: null,
          start_level: 10,
          risk: 'Balanced',
          prepared_consumables: {},
          depth_reached: 1,
          escrow_credits: 0,
          escrow_xp: 0,
          escrow_scrap: 0,
          entry_fee: 0,
          milestone_drops: [],
          paid_credits: 0,
          paid_xp: 0,
          paid_scrap: 0,
          payout_fraction: null,
          encounters: [],
        });
        break;
      case 'ms_send_dispatch':
        store.dispatchMissions.push({
          id: 'disp-1',
          user_id: playerId,
          kind: 'foot',
          contract_id: 'c1',
          status: 'active',
          started_at: new Date().toISOString(),
          ends_at: new Date(Date.now() + 60_000).toISOString(),
          settled_at: null,
          terms: {},
          committed_item_ids: [],
          committed_vehicle_id: null,
          outcome: null,
        } as unknown as (typeof store.dispatchMissions)[number]);
        break;
      case 'ms_start_research':
        store.researchEnrollments.set(playerId, {
          course_id: 'salvage_1',
          enrolled_at: new Date().toISOString(),
          completes_at: new Date(Date.now() + 3_600_000).toISOString(),
          cost_credits: 500,
          duration_ms: 3_600_000,
        });
        break;
      case 'ms_market_action':
        store.milestoneMarketActors.add(playerId);
        break;
      case 'ms_cache_rank':
        p.cache_rank_spends = { credits: 1 };
        break;
    }
  }

  it('requires JWT auth on GET /api/milestones/me and POST /api/milestones/claim', async () => {
    const store = new InMemoryChefGameplayStore();
    const { server, baseUrl } = await startHarness(store);
    servers.push(server);

    const getRes = await reqJson(baseUrl, '/api/milestones/me');
    expect(getRes.status).toBe(401);

    const postRes = await reqJson(baseUrl, '/api/milestones/claim', {
      method: 'POST',
      body: { milestoneId: 'ms_roam_kill' },
    });
    expect(postRes.status).toBe(401);
  });

  it('rejects unknown or missing milestoneId with 400', async () => {
    const store = new InMemoryChefGameplayStore();
    seedFreshPlayer(store, PLAYER_A);
    const { server, baseUrl } = await startHarness(store);
    servers.push(server);
    const token = issueAccessToken(SECRET, PLAYER_A, true);

    const missing = await reqJson(baseUrl, '/api/milestones/claim', {
      method: 'POST',
      token,
      body: {},
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error).toBe('unknown_milestone');

    const bad = await reqJson(baseUrl, '/api/milestones/claim', {
      method: 'POST',
      token,
      body: { milestoneId: 'ms_does_not_exist' },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('unknown_milestone');
  });

  it('rejects claiming an unmet milestone (409) and mints nothing', async () => {
    const store = new InMemoryChefGameplayStore();
    seedFreshPlayer(store, PLAYER_A);
    const { server, baseUrl } = await startHarness(store);
    servers.push(server);
    const token = issueAccessToken(SECRET, PLAYER_A, true);

    const me = await reqJson(baseUrl, '/api/milestones/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.total).toBe(9);
    expect(me.body.claimedCount).toBe(0);
    expect(me.body.completedCount).toBe(0);

    for (const id of GUIDED_MILESTONE_IDS) {
      const claim = await reqJson(baseUrl, '/api/milestones/claim', {
        method: 'POST',
        token,
        body: { milestoneId: id, playerId: PLAYER_B }, // forged playerId ignored
      });
      expect(claim.status).toBe(409);
      expect(claim.body.error).toBe('milestone_not_complete');
    }

    const p = store.profiles.get(PLAYER_A)!;
    expect(p.credits).toBe(1000);
    expect(p.materials.Scrap).toBe(100);
    expect(p.cache_tokens).toBe(2);
    expect(p.cache_rank_tokens).toBe(1);
  });

  it('does not satisfy ms_push_endless with an endless run at depth_reached = 0', async () => {
    const store = new InMemoryChefGameplayStore();
    seedFreshPlayer(store, PLAYER_A);
    store.endlessRuns.push({
      id: 'run-zero',
      user_id: PLAYER_A,
      status: 'active',
      started_at: new Date().toISOString(),
      ended_at: null,
      start_level: 10,
      risk: 'Balanced',
      prepared_consumables: {},
      depth_reached: 0,
      escrow_credits: 0,
      escrow_xp: 0,
      escrow_scrap: 0,
      entry_fee: 0,
      milestone_drops: [],
      paid_credits: 0,
      paid_xp: 0,
      paid_scrap: 0,
      payout_fraction: null,
      encounters: [],
    });
    const { server, baseUrl } = await startHarness(store);
    servers.push(server);
    const token = issueAccessToken(SECRET, PLAYER_A, true);

    const claim = await reqJson(baseUrl, '/api/milestones/claim', {
      method: 'POST',
      token,
      body: { milestoneId: 'ms_push_endless' },
    });
    expect(claim.status).toBe(409);
    expect(claim.body.error).toBe('milestone_not_complete');
  });

  it('grants exact catalog rewards for every milestone and rejects every double-claim with 409', async () => {
    const store = new InMemoryChefGameplayStore();
    seedFreshPlayer(store, PLAYER_A);
    const { server, baseUrl } = await startHarness(store);
    servers.push(server);
    const token = issueAccessToken(SECRET, PLAYER_A, true);

    let expectedCredits = 1000;
    let expectedScrap = 100;
    let expectedKeys = 2;
    let expectedTokens = 1;
    let expectedFuel = 0;

    for (const def of GUIDED_MILESTONE_DEFS) {
      satisfyCondition(store, PLAYER_A, def.id);

      // Verify GET /api/milestones/me marks it completed & claimable
      const meBefore = await reqJson(baseUrl, '/api/milestones/me', { token });
      expect(meBefore.status).toBe(200);
      const rowBefore = (meBefore.body.milestones as Array<Record<string, unknown>>).find(
        (m) => m.id === def.id,
      );
      expect(rowBefore?.completed).toBe(true);
      expect(rowBefore?.claimed).toBe(false);
      expect(rowBefore?.claimable).toBe(true);

      // Claim once -> 200 and exact catalog rewards land
      const claim = await reqJson(baseUrl, '/api/milestones/claim', {
        method: 'POST',
        token,
        body: { milestoneId: def.id },
      });
      expect(claim.status).toBe(200);
      expect(claim.body.verified).toBe(true);
      expect(claim.body.milestoneId).toBe(def.id);
      expect(claim.body.rewards).toEqual(def.rewards);

      expectedCredits += def.rewards.credits;
      expectedScrap += def.rewards.scrap;
      expectedKeys += def.rewards.cacheKeys;
      expectedTokens += def.rewards.cacheRankTokens;
      expectedFuel += def.rewards.fuelCells;

      const p = store.profiles.get(PLAYER_A)!;
      expect(p.credits).toBe(expectedCredits);
      expect(p.materials.Scrap).toBe(expectedScrap);
      expect(p.cache_tokens).toBe(expectedKeys);
      expect(p.cache_rank_tokens).toBe(expectedTokens);
      expect(p.consumables.GenericFuelCell ?? 0).toBe(expectedFuel);

      // Double-claim -> 409 and balances unchanged
      const replay = await reqJson(baseUrl, '/api/milestones/claim', {
        method: 'POST',
        token,
        body: { milestoneId: def.id },
      });
      expect(replay.status).toBe(409);
      expect(replay.body.error).toBe('milestone_already_claimed');
      expect(p.credits).toBe(expectedCredits);
      expect(p.materials.Scrap).toBe(expectedScrap);
      expect(p.cache_tokens).toBe(expectedKeys);
      expect(p.cache_rank_tokens).toBe(expectedTokens);
      expect(p.consumables.GenericFuelCell ?? 0).toBe(expectedFuel);
    }

    const meAfter = await reqJson(baseUrl, '/api/milestones/me', { token });
    expect(meAfter.body.claimedCount).toBe(9);
    expect(meAfter.body.completedCount).toBe(9);
    expect(meAfter.body.claimedIds).toEqual([...GUIDED_MILESTONE_IDS]);
  });
});

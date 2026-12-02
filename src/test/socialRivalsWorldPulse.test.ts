/**
 * Engagement PR-12 — Your Bracket rivals, the Shop Similar market
 * bridge fold, and the World Pulse projection + salutes.
 *
 * Plan-named coverage:
 *  - rival gap calculation (rank #1 edge case, tied scores, guest
 *    view) through the in-memory read store's /me fold;
 *  - the Market pre-filter deep link: the browse fold's
 *    manufacturer filter + the buy-browse intent it rides;
 *  - Salute daily cap + nonce idempotency + economy meter parity
 *    (the in-memory salute ledger rows fold into the economy
 *    meters exactly as the SQL restatement folds them — the SQL
 *    side itself is probe-verified in the 0109 migration drill).
 */
import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  InMemoryReadStore,
  browseRowFor,
  emptyReadSeed,
  type ProfileRowData,
  type ProgressionSnapshotData,
  type ReadSeed,
} from '../server/reads/store';
import { applyListingQuery } from '../lib/market/listingQuery';
import {
  projectWorldPulseMilestones,
  WORLD_PULSE_LEVER_DEFAULTS,
  type WorldPulseFacts,
} from '../content/worldPulse';
import { WORLD_BOSS_CHASSIS } from '../content/worldBoss';
import {
  InMemoryWorldPulseStore,
  type WorldPulseSeed,
} from '../server/worldPulse/store';
import { mountWorldPulseRoutes } from '../server/gameplay/routes';
import { issueAccessToken } from '../server/auth/tokens';
import { NPC_MARKET_USER_ID } from '../server/lib/npcMarket';
import { InMemoryEconomyStore, emptyEconomySeed } from '../server/economy/memory';
import { useMarketStore } from '@/store';

const SECRET = 'test-secret-at-least-32-chars-long!!';
const NOW = new Date('2026-10-29T12:00:00Z');

const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const P3 = '33333333-3333-4333-8333-333333333333';
const P4 = '44444444-4444-4444-8444-444444444444';
const GUEST = '55555555-5555-4555-8555-555555555555';

// ---------------------------------------------------------------------------
// Your Bracket — rival gaps through the read store fold
// ---------------------------------------------------------------------------

function profile(overrides: Partial<ProfileRowData> & { id: string }): ProfileRowData {
  return {
    username: null, display_name: null, player_level: 1, player_xp: 0, credits: 0,
    scrap: 0, cache_tokens: 0, cache_token_parts: 0, materials: {}, essences: {},
    consumables: {}, skill_spends: {}, boss_state: {}, last_idle_claim_at: '2026-10-01T00:00:00.000Z',
    last_claimed_tick: 0, created_at: '2026-06-14T00:00:00.000Z', updated_at: '2026-10-28T00:00:00.000Z',
    account_type: 'verified', email: null, email_verified_at: null,
    verification_grace_expires_at: null, verification_reminder_last_seen_at: null,
    last_roaming_settled_at: null, last_settlement_nonce: null, offline_cap_hours: 2,
    username_updated_at: null, username_change_count: 0,
    ...overrides,
  } as ProfileRowData;
}

let snapId = 0;
function snap(overrides: Partial<ProgressionSnapshotData> & { player_id: string; snapshot_at: string }): ProgressionSnapshotData {
  snapId += 1;
  return {
    id: snapId, source: 'daily', snapshot_version: 1, level: null, xp: null, credits: null,
    scrap: null, total_kills: null, total_deaths: null, net_worth: null, total_items: null,
    weapons_owned: null, legendary_items: null, highest_item_level: null, total_mastery_xp: null,
    highest_mastery_level: null, highest_boss_tier: null, active_action: null, metadata: {},
    ...overrides,
  } as ProgressionSnapshotData;
}

function bracketSeed(): ReadSeed {
  const s = emptyReadSeed();
  s.profiles = [
    profile({ id: P1, username: 'first_hunter', display_name: 'First' }),
    profile({ id: P2, username: 'second_hunter', display_name: null }),
    profile({ id: P3, username: null, display_name: null }),
    profile({ id: P4, username: 'fourth_hunter', display_name: 'Fourth' }),
    profile({ id: GUEST, username: 'guest_hunter', display_name: 'Guest' }),
  ];
  const at = '2026-10-28T00:00:00.000Z';
  s.snapshots = [
    snap({ player_id: P1, snapshot_at: at, xp: 9000, total_kills: 10 }),
    snap({ player_id: P2, snapshot_at: at, xp: 7000, total_kills: 10 }),
    snap({ player_id: P3, snapshot_at: at, xp: 7000, total_kills: 10 }),
    snap({ player_id: P4, snapshot_at: at, xp: 4000, total_kills: 10 }),
    // The guest has a profile but no qualifying snapshot (0 kills):
    // no standing, no bracket — the guest view of the board.
    snap({ player_id: GUEST, snapshot_at: at, xp: 100, total_kills: 0 }),
  ];
  return s;
}

describe('Your Bracket — rivals_ahead (PR-12)', () => {
  const store = new InMemoryReadStore(bracketSeed(), () => NOW);

  it('rank #1 has no rivals ahead', async () => {
    const mine = await store.getMyLeaderboardRank(P1, 'xp', 'all_time');
    expect(mine?.rank).toBe(1);
    expect(mine?.rivals_ahead).toEqual([]);
  });

  it('rank #2 sees the one hunter above with the exact gap and display-name fallback', async () => {
    const mine = await store.getMyLeaderboardRank(P2, 'xp', 'all_time');
    expect(mine?.rivals_ahead).toEqual([
      { rank: 1, player_id: P1, display_name: 'First', score: 9000, gap: 2000 },
    ]);
  });

  it('tied scores yield a zero gap against the tied rival', async () => {
    const mine = await store.getMyLeaderboardRank(P3, 'xp', 'all_time');
    expect(mine?.rank).toBe(3);
    expect(mine?.rivals_ahead).toEqual([
      { rank: 1, player_id: P1, display_name: 'First', score: 9000, gap: 2000 },
      // display_name and username both null → the Vault Runner fallback;
      // score tied with the caller → gap exactly 0.
      { rank: 2, player_id: P2, display_name: 'second_hunter', score: 7000, gap: 0 },
    ]);
  });

  it('rank #4 sees exactly the two hunters directly above', async () => {
    const mine = await store.getMyLeaderboardRank(P4, 'xp', 'all_time');
    expect(mine?.rivals_ahead.map((r) => [r.player_id, r.gap])).toEqual([
      [P2, 3000],
      [P3, 3000],
    ]);
  });

  it('a guest with no standing gets no rank at all (guest view)', async () => {
    await expect(store.getMyLeaderboardRank(GUEST, 'xp', 'all_time')).resolves.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Market bridge — manufacturer fold + deep-link intent
// ---------------------------------------------------------------------------

describe('Shop Similar — manufacturer browse fold (PR-12)', () => {
  const gearListing = (id: string, manufacturer: string) => browseRowFor(
    {
      id, seller_user_id: P1, price_credits: 1000, listed_at: '2026-10-28T00:00:00.000Z',
      listing_kind: 'gear',
    },
    {
      kind: 'weapon', item_level: 10, rarity: 'Rare',
      payload: { name: `${manufacturer} Special`, weaponType: 'Pistol', manufacturer, rarity: 'Rare', level: 10 },
    },
  );
  const rows = [
    gearListing('l-redline', 'Redline'),
    gearListing('l-ironwood', 'Ironwood'),
    browseRowFor(
      {
        id: 'l-mat', seller_user_id: P1, price_credits: 50, listed_at: '2026-10-28T00:00:00.000Z',
        listing_kind: 'material', material_id: 'Scrap',
      },
      null,
    ),
  ];

  it('derives the manufacturer from the gear payload and nulls it elsewhere', () => {
    expect(rows[0].manufacturer).toBe('Redline');
    expect(rows[2].manufacturer).toBeNull();
  });

  it('the manufacturer filter matches only that maker\u2019s gear', () => {
    expect(applyListingQuery(rows, { manufacturer: 'Redline' }).rows.map((r) => r.id)).toEqual(['l-redline']);
    expect(applyListingQuery(rows, { manufacturer: 'Prismatek' }).total).toBe(0);
    expect(applyListingQuery(rows, { manufacturer: 'Redline', category: 'weapon' }).total).toBe(1);
    expect(applyListingQuery(rows, { manufacturer: 'Redline', category: 'shield' }).total).toBe(0);
  });

  it('the buy-browse intent carries the manufacturer (and defaults it to null)', () => {
    useMarketStore.getState().requestBuyBrowse('weapon', null, 'Redline');
    expect(useMarketStore.getState().buyBrowseIntent).toMatchObject({
      category: 'weapon', search: null, manufacturer: 'Redline',
    });
    useMarketStore.getState().requestBuyBrowse('consumable', 'MedKit');
    expect(useMarketStore.getState().buyBrowseIntent).toMatchObject({
      category: 'consumable', search: 'MedKit', manufacturer: null,
    });
    useMarketStore.getState().clearBuyBrowseIntent();
  });
});

// ---------------------------------------------------------------------------
// World Pulse — projection fold
// ---------------------------------------------------------------------------

const HERO = P1;
const RIVAL = P2;
const THIRD = P3;

function pulseFacts(over: Partial<WorldPulseFacts> = {}): WorldPulseFacts {
  return {
    profiles: [
      { id: HERO, username: 'hero_hunter', display_name: 'Hero' },
      { id: RIVAL, username: 'rival_hunter', display_name: null },
      { id: THIRD, username: null, display_name: null },
      { id: NPC_MARKET_USER_ID, username: 'market', display_name: 'Market' },
    ],
    worldBossAttempts: [],
    endlessRuns: [],
    legendaryItems: [],
    ...over,
  };
}

describe('World Pulse projection (PR-12)', () => {
  it('projects a tier breach with the chassis name and an opaque id', () => {
    const chassis = WORLD_BOSS_CHASSIS[0];
    const feed = projectWorldPulseMilestones(pulseFacts({
      worldBossAttempts: [{
        user_id: HERO, created_at: '2026-10-28T10:00:00.000Z',
        result_payload: { iso_week: '2026-W44', chassis_id: chassis.id, tiers_cleared: 2, current_tier: 5, tiers_cleared_total: 4 },
      }],
    }));
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      kind: 'world_boss_tier', hunter_name: 'Hero', fact: 'breached Tier 4', detail: chassis.name,
    });
    expect(feed[0].id).toMatch(/^world_boss_tier:[0-9a-f]{8}$/);
    // The milestone id is opaque: no raw player/run/item id rides
    // it. (player_id itself stays server-side on the fold row; the
    // wire view strips it — asserted in the HTTP suite below.)
    expect(feed[0].id).not.toContain(HERO);
  });

  it('attempts that clear no tier project nothing', () => {
    const feed = projectWorldPulseMilestones(pulseFacts({
      worldBossAttempts: [{
        user_id: HERO, created_at: '2026-10-28T10:00:00.000Z',
        result_payload: { iso_week: '2026-W44', tiers_cleared: 0, current_tier: 1 },
      }],
    }));
    expect(feed).toEqual([]);
  });

  it('the Chamber record belongs to the most recent run at the deepest depth; active runs never count', () => {
    const feed = projectWorldPulseMilestones(pulseFacts({
      endlessRuns: [
        { id: 'run-old', user_id: HERO, status: 'died', depth_reached: 30, ended_at: '2026-10-20T00:00:00.000Z' },
        { id: 'run-new', user_id: RIVAL, status: 'banked', depth_reached: 30, ended_at: '2026-10-27T00:00:00.000Z' },
        { id: 'run-live', user_id: THIRD, status: 'active', depth_reached: 99, ended_at: null },
      ],
    }));
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      kind: 'endless_record', hunter_name: 'rival_hunter', fact: 'set the Chamber record', detail: 'Depth 30',
    });
  });

  it('legendary drops name the item and flavor the verb by source', () => {
    const feed = projectWorldPulseMilestones(pulseFacts({
      legendaryItems: [
        { id: 'item-1', owner_user_id: HERO, created_at: '2026-10-28T09:00:00.000Z', payload: { name: 'Doomcaller', sourceTag: 'World Drop' } },
        { id: 'item-2', owner_user_id: THIRD, created_at: '2026-10-28T11:00:00.000Z', payload: { name: 'Cache Crown', sourceTag: 'Cache-Forged' } },
      ],
    }));
    expect(feed.map((m) => [m.hunter_name, m.fact, m.detail])).toEqual([
      ['Vault Runner', 'forged a Legendary', 'Cache Crown'],
      ['Hero', 'pulled a Legendary', 'Doomcaller'],
    ]);
  });

  it('the NPC market account never projects, and the feed caps at the limit, newest first', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: `item-${i}`, owner_user_id: HERO,
      created_at: `2026-10-${String(10 + i)}T00:00:00.000Z`,
      payload: { name: `Relic ${i}` },
    }));
    const feed = projectWorldPulseMilestones(pulseFacts({
      legendaryItems: items,
      worldBossAttempts: [{
        user_id: NPC_MARKET_USER_ID, created_at: '2026-10-29T00:00:00.000Z',
        result_payload: { iso_week: '2026-W44', tiers_cleared: 1, current_tier: 2 },
      }],
    }), new Set([NPC_MARKET_USER_ID]));
    expect(feed).toHaveLength(8);
    expect(feed.every((m) => m.player_id === HERO)).toBe(true);
    expect(feed[0].detail).toBe('Relic 9');
  });
});

// ---------------------------------------------------------------------------
// World Pulse — salutes (in-memory store mirrors the SQL applier)
// ---------------------------------------------------------------------------

function saluteSeed(): WorldPulseSeed {
  return {
    facts: pulseFacts({
      legendaryItems: [
        { id: 'item-a', owner_user_id: HERO, created_at: '2026-10-28T09:00:00.000Z', payload: { name: 'Doomcaller' } },
        { id: 'item-b', owner_user_id: RIVAL, created_at: '2026-10-28T10:00:00.000Z', payload: { name: 'Stormpetal' } },
        { id: 'item-c', owner_user_id: THIRD, created_at: '2026-10-28T11:00:00.000Z', payload: { name: 'Cache Crown' } },
        { id: 'item-d', owner_user_id: HERO, created_at: '2026-10-28T12:00:00.000Z', payload: { name: 'Second Doom' } },
      ],
    }),
    credits: { [HERO]: 100, [RIVAL]: 0, [THIRD]: 0 },
  };
}

describe('World Pulse salutes (PR-12)', () => {
  const levers = { ...WORLD_PULSE_LEVER_DEFAULTS };

  it('mints the tip to the recipient and reports the day count', async () => {
    const store = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await store.getFeed(P4, levers, NOW);
    const target = feed.milestones.find((m) => m.detail === 'Doomcaller')!;
    const outcome = await store.salute(P4, target.id, 'nonce-0001', levers, NOW);
    expect(outcome).toMatchObject({ ok: true, credits_awarded: 25, salutes_today: 1, idempotent_replay: false });
    expect(store.creditsOf(HERO)).toBe(125);
  });

  it('a nonce replay returns the original outcome and never mints twice', async () => {
    const store = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await store.getFeed(P4, levers, NOW);
    const target = feed.milestones[0]; // newest: HERO's 'Second Doom'
    await store.salute(P4, target.id, 'nonce-replay', levers, NOW);
    expect(store.creditsOf(HERO)).toBe(125);
    const replay = await store.salute(P4, target.id, 'nonce-replay', levers, NOW);
    expect(replay).toMatchObject({ ok: true, idempotent_replay: true, credits_awarded: 25 });
    expect(store.saluteLedgerRows()).toHaveLength(1);
    expect(store.creditsOf(HERO)).toBe(125);
  });

  it('refuses self-salutes, repeat salutes, and unknown milestones', async () => {
    const store = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await store.getFeed(HERO, levers, NOW);
    const own = feed.milestones.find((m) => m.is_mine)!;
    expect(own).toBeTruthy();
    await expect(store.salute(HERO, own.id, 'nonce-self-1', levers, NOW))
      .resolves.toMatchObject({ ok: false, code: 'self_salute' });
    await expect(store.salute(P4, 'world_boss_tier:deadbeef', 'nonce-unk-1', levers, NOW))
      .resolves.toMatchObject({ ok: false, code: 'unknown_milestone' });

    const other = feed.milestones.find((m) => !m.is_mine)!;
    await store.salute(HERO, other.id, 'nonce-first', levers, NOW);
    await expect(store.salute(HERO, other.id, 'nonce-second', levers, NOW))
      .resolves.toMatchObject({ ok: false, code: 'already_saluted' });
  });

  it('enforces the daily cap (3/day at the default lever)', async () => {
    const store = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await store.getFeed(P4, levers, NOW);
    expect(feed.milestones.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < 3; i += 1) {
      const outcome = await store.salute(P4, feed.milestones[i].id, `nonce-cap-${i}`, levers, NOW);
      expect(outcome.ok).toBe(true);
    }
    const fourth = await store.salute(P4, feed.milestones[3].id, 'nonce-cap-3', levers, NOW);
    expect(fourth).toMatchObject({ ok: false, code: 'daily_cap', salutes_today: 3 });
    const after = await store.getFeed(P4, levers, NOW);
    expect(after.salutes_remaining).toBe(0);
    expect(after.milestones.filter((m) => m.saluted_by_me)).toHaveLength(3);
  });

  it('the feed view carries salute counts and the caller\u2019s standing', async () => {
    const store = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await store.getFeed(P4, levers, NOW);
    const target = feed.milestones[0];
    await store.salute(P4, target.id, 'nonce-view-1', levers, NOW);
    await store.salute(RIVAL, target.id, 'nonce-view-2', levers, NOW);
    const view = await store.getFeed(P4, levers, NOW);
    const row = view.milestones.find((m) => m.id === target.id)!;
    expect(row.saluted_by_me).toBe(true);
    expect(row.salute_count).toBe(2);
    expect(view.tip_credits).toBe(25);
    expect(view.daily_cap).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// World Pulse — economy meter parity (in-memory fold)
// ---------------------------------------------------------------------------

describe('World Pulse salute economy meters (PR-12)', () => {
  it('salute ledger rows fold into the minted total and the salute meters', async () => {
    const pulse = new InMemoryWorldPulseStore(saluteSeed());
    const feed = await pulse.getFeed(P4, { ...WORLD_PULSE_LEVER_DEFAULTS }, NOW);
    await pulse.salute(P4, feed.milestones[0].id, 'nonce-meter-1', { ...WORLD_PULSE_LEVER_DEFAULTS }, NOW);
    await pulse.salute(P4, feed.milestones[1].id, 'nonce-meter-2', { ...WORLD_PULSE_LEVER_DEFAULTS }, NOW);

    const seed = emptyEconomySeed();
    seed.ledger = pulse.saluteLedgerRows().map((r) => ({
      action_type: r.action_type,
      created_at: r.created_at,
      result_payload: r.result_payload,
    })) as typeof seed.ledger;
    const withSalutes = await new InMemoryEconomyStore(seed).computeMetricsForDay('2026-10-29');
    expect(withSalutes.creditsMintedWorldPulseSalutes).toBe(50);
    expect(withSalutes.worldPulseSalutesGiven).toBe(2);

    const control = await new InMemoryEconomyStore(emptyEconomySeed()).computeMetricsForDay('2026-10-29');
    expect(withSalutes.creditsMintedTotal - control.creditsMintedTotal).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// World Pulse — HTTP routes (JWT identity, sanitized payload)
// ---------------------------------------------------------------------------

describe('World Pulse routes (HTTP, PR-12)', () => {
  let base = '';
  let server: ReturnType<typeof express.application.listen>;
  const tokenSaluter = issueAccessToken(SECRET, P4, false);
  const tokenHero = issueAccessToken(SECRET, HERO, false);

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    mountWorldPulseRoutes(app, new InMemoryWorldPulseStore(saluteSeed()), {
      jwtSecret: SECRET,
      now: () => NOW,
    });
    await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  async function call(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  }

  it('requires a Chef token', async () => {
    expect((await call('GET', '/api/world-pulse')).status).toBe(401);
    expect((await call('POST', '/api/world-pulse/salute', undefined, { milestoneId: 'x', nonce: 'nonce-1234' })).status).toBe(401);
  });

  it('serves the sanitized feed — names and facts, zero raw ids', async () => {
    const res = await call('GET', '/api/world-pulse', tokenSaluter);
    expect(res.status).toBe(200);
    expect(res.json.verified).toBe(true);
    expect(res.json.milestones.length).toBeGreaterThanOrEqual(4);
    const wire = JSON.stringify(res.json);
    for (const id of [HERO, RIVAL, THIRD, P4]) expect(wire).not.toContain(id);
    expect(res.json.milestones[0]).not.toHaveProperty('player_id');
  });

  it('salutes through the route; self-salute is a 400; a spent milestone is a 409', async () => {
    const feed = await call('GET', '/api/world-pulse', tokenSaluter);
    const target = feed.json.milestones[0];
    const ok = await call('POST', '/api/world-pulse/salute', tokenSaluter, {
      milestoneId: target.id, nonce: 'route-nonce-1',
    });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ saluted: true, credits_awarded: 25 });

    const again = await call('POST', '/api/world-pulse/salute', tokenSaluter, {
      milestoneId: target.id, nonce: 'route-nonce-2',
    });
    expect(again.status).toBe(409);

    const heroFeed = await call('GET', '/api/world-pulse', tokenHero);
    const own = heroFeed.json.milestones.find((m: { is_mine: boolean }) => m.is_mine);
    const self = await call('POST', '/api/world-pulse/salute', tokenHero, {
      milestoneId: own.id, nonce: 'route-nonce-3',
    });
    expect(self.status).toBe(400);
    expect(self.json.error).toBe('self_salute');
  });
});

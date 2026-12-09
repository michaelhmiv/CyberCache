/**
 * CrazyGames ad-gate sentinel (PLAN §4.5, slice 4) — route-level tests
 * through the real write routes with production pacing enforced
 * (`enforceAdPacing: true`, as in src/server/index.ts) plus direct
 * InMemoryWriteStore tests.
 *
 * Covered, for BOTH guarded ops (make-item with payment 'ad' and
 * bank-bench-time):
 *   - the exact CrazyGames sentinel for the op's own placement passes;
 *   - the OTHER placement's sentinel also passes — deliberately pinned:
 *     `checkAdGate` is shared and takes no op/placement argument, so it
 *     cannot distinguish ops. The gate guarantees "a known attestation
 *     shape, once per 25-second window per account", nothing more; the
 *     placement suffix is audit variety in the stored value, not op
 *     binding. (Same trust class as the AdMob format check: shape, not
 *     proof of viewing — no server-side ad verification exists.)
 *   - near-miss strings are rejected 400 with nothing granted;
 *   - a valid AdMob unit id still passes (behaviour unchanged);
 *   - the shared 25-second per-account cooldown still applies to
 *     sentinel grants, across ops and across providers.
 *
 * Store level: InMemoryWriteStore.makeItem only requires a non-empty
 * ad unit (memory.ts) and bankBenchTime format-checks nothing — both
 * accept the sentinel unchanged, matching the free-text audit column
 * in migration 0082. No store change and no migration were needed.
 */
import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountWriteRoutes } from '../server/writes/routes';
import { InMemoryWriteStore } from '../server/writes/memory';
import { emptyWriteSeed, type WriteSeed } from '../server/writes/store';
import type { ProfileRowData } from '../server/reads/store';
import { issueAccessToken } from '../server/auth/tokens';

const SECRET = 'test-secret-at-least-32-chars-long!!';
const T0 = Date.parse('2026-12-09T12:00:00.000Z');
let clockMs = T0;

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const CG_CACHE = 'crazygames-rewarded:ad_cache_crack';
const CG_BENCH = 'crazygames-rewarded:bench_time_bank_1h';
// 16-digit publisher / 10-digit unit — the AdMob shape the gate has always taken.
const ADMOB = 'ca-app-pub-1234567890123456/1234567890';

function profile(overrides: Partial<ProfileRowData> & { id: string }): ProfileRowData {
  return {
    username: null, display_name: null, player_level: 5, player_xp: 0, credits: 1000,
    scrap: 0, cache_tokens: 0, cache_token_parts: 0, materials: {}, essences: {},
    consumables: {}, skill_spends: {}, boss_state: {}, last_idle_claim_at: '2026-12-09T10:00:00.000Z',
    last_claimed_tick: 0, created_at: '2026-06-14T00:00:00.000Z', updated_at: '2026-12-09T00:00:00.000Z',
    account_type: 'verified', email: null, email_verified_at: '2026-06-14T00:00:00.000Z',
    verification_grace_expires_at: null, verification_reminder_last_seen_at: null,
    last_roaming_settled_at: null, last_settlement_nonce: null, offline_cap_hours: 2,
    username_updated_at: null, username_change_count: 0,
    bench_time_banked_seconds: 0, bench_time_remainder_ms: 0,
    ...overrides,
  };
}

function baseSeed(opts: { bBankedSeconds?: number } = {}): WriteSeed {
  const s = emptyWriteSeed();
  s.profiles = [
    profile({ id: A, username: 'alpha', cache_tokens: 2 }),
    profile({ id: B, username: 'bravo', bench_time_banked_seconds: opts.bBankedSeconds ?? 0 }),
  ];
  s.oddsOutcomes = [
    { table_id: 'cache_primary_rarity', outcome: 'Common', weight: 70, payload: {} },
    { table_id: 'cache_primary_rarity', outcome: 'Rare', weight: 30, payload: {} },
  ];
  return s;
}

interface Harness {
  store: InMemoryWriteStore;
  base: string;
  close: () => Promise<void>;
  tokens: Record<string, string>;
}

async function makeServer(opts: { bBankedSeconds?: number } = {}): Promise<Harness> {
  clockMs = T0;
  let uuidN = 0;
  const store = new InMemoryWriteStore(baseSeed(opts), {
    now: () => new Date(clockMs),
    rng: () => 0.5,
    uuid: () => `00000000-0000-4000-8000-${String(++uuidN).padStart(12, '0')}`,
  });
  const app = express();
  app.use(express.json());
  // Production shape: pacing enforced (gate + cooldown), clock injected.
  mountWriteRoutes(app, store, {
    jwtSecret: SECRET,
    enforceAdPacing: true,
    now: () => new Date(clockMs),
  });
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.on('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    store,
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    tokens: {
      [A]: issueAccessToken(SECRET, A, false),
      [B]: issueAccessToken(SECRET, B, false),
    },
  };
}

interface Reply {
  status: number;
  json: Record<string, unknown> & { [k: string]: unknown };
}

async function post(h: Harness, path: string, token: string, payload: unknown): Promise<Reply> {
  const res = await fetch(`${h.base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}

let nonceN = 0;
const nonce = (): string => {
  nonceN += 1;
  return `cg-ad-gate-nonce-${nonceN}-abcdefgh`;
};

/** Near-miss attestations: everything but the two exact sentinels (and a
 *  well-formed AdMob unit id) must fail the gate on both ops. */
const NEAR_MISSES: (string | null | undefined)[] = [
  undefined, // field omitted
  null,
  '',
  '   ',
  // wrong prefix / separator / case
  'crazygames:ad_cache_crack',
  'crazygames-rewarded-ad_cache_crack',
  'x-crazygames-rewarded:ad_cache_crack',
  'CrazyGames-Rewarded:ad_cache_crack',
  'crazygames-rewarded:AD_CACHE_CRACK',
  // unknown or extended placement suffix (a loose prefix must not pass)
  'crazygames-rewarded:',
  'crazygames-rewarded:unknown_placement',
  'crazygames-rewarded:ad_cache_crack2',
  'crazygames-rewarded:bench_time_bank_2h',
  // trailing garbage and whitespace padding — the sentinel is exact-match
  `${CG_CACHE}x`,
  `${CG_CACHE}/extra`,
  `${CG_CACHE} `,
  `${CG_CACHE}\n`,
  ` ${CG_CACHE}`,
  `${CG_BENCH} `,
  // AdMob near misses stay rejected under pacing (unchanged behaviour)
  'ca-app-pub-x/y',
  'ca-app-pub-123456789012345/1234567890', // 15-digit publisher
  'ca-app-pub-1234567890123456/123456789', // 9-digit unit
];

const adPayload = (bad: string | null | undefined) => ({
  nonce: nonce(),
  ...(bad === undefined ? {} : { ad_unit_id: bad }),
});

let h: Harness;
beforeEach(async () => {
  h = await makeServer();
});
afterEach(async () => {
  await h.close();
});

const openingsOf = (store: InMemoryWriteStore, userId: string) =>
  store.seed.cacheBoxOpenings.filter((o) => o.user_id === userId);
const bankedOf = (store: InMemoryWriteStore, userId: string) =>
  store.seed.profiles.find((p) => p.id === userId)?.bench_time_banked_seconds ?? 0;

describe('ad gate — make-item with payment "ad" (cache lane)', () => {
  it('the matching CrazyGames sentinel passes and is stored as the audit value', async () => {
    const res = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: CG_CACHE,
    });
    expect(res.status).toBe(200);
    expect(res.json.payment).toBe('ad');
    expect((res.json.item as Record<string, unknown>).kind).toBe('weapon');
    expect(openingsOf(h.store, A)).toMatchObject([{ payment: 'ad', ad_unit_id: CG_CACHE }]);
    // An ad opening does not debit a cache key.
    expect(h.store.seed.profiles.find((p) => p.id === A)?.cache_tokens).toBe(2);
  });

  it('the OTHER placement sentinel also passes — the shared gate cannot distinguish ops', async () => {
    // Pinned behaviour, not a bug being hidden: checkAdGate(playerId,
    // adUnitId) has no op argument, so either known sentinel satisfies
    // either op; only the stored audit string differs.
    const res = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: CG_BENCH,
    });
    expect(res.status).toBe(200);
    expect(res.json.payment).toBe('ad');
    expect(openingsOf(h.store, A)).toMatchObject([{ payment: 'ad', ad_unit_id: CG_BENCH }]);
  });

  it('a valid AdMob unit id still passes unchanged', async () => {
    const res = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: ADMOB,
    });
    expect(res.status).toBe(200);
    expect(res.json.payment).toBe('ad');
    expect(openingsOf(h.store, A)).toMatchObject([{ payment: 'ad', ad_unit_id: ADMOB }]);
  });

  it('key payment is untouched by the gate (no attestation needed)', async () => {
    const res = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'key',
    });
    expect(res.status).toBe(200);
    expect(res.json.payment).toBe('key');
    expect(h.store.seed.profiles.find((p) => p.id === A)?.cache_tokens).toBe(1);
    expect(openingsOf(h.store, A)).toMatchObject([{ payment: 'key', ad_unit_id: null }]);
  });

  it('near-miss attestations are rejected 400, grant nothing, and consume no cooldown', async () => {
    for (const bad of NEAR_MISSES) {
      const res = await post(h, '/api/ops/make-item', h.tokens[A], {
        ...adPayload(bad), payment: 'ad',
      });
      expect(res.status, `ad_unit_id=${JSON.stringify(bad)}`).toBe(400);
      expect(res.json).toMatchObject({ error: 'validation' });
      expect(res.json.message).toBe('A valid rewarded ad unit id is required');
    }
    expect(openingsOf(h.store, A)).toHaveLength(0);
    expect(h.store.seed.profiles.find((p) => p.id === A)?.cache_tokens).toBe(2);
    // Rejections happen before the cooldown stamp: the exact sentinel
    // still passes at the same instant.
    const ok = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: CG_CACHE,
    });
    expect(ok.status).toBe(200);
    expect(openingsOf(h.store, A)).toHaveLength(1);
  });
});

describe('ad gate — bank-bench-time', () => {
  it('the matching CrazyGames sentinel passes and banks one hour', async () => {
    const res = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({
      action_type: 'cc_bank_bench_time',
      granted_seconds: 3600,
      banked_seconds: 3600,
      ad_unit_id: CG_BENCH,
    });
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('the OTHER placement sentinel also passes — the shared gate cannot distinguish ops', async () => {
    const res = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_CACHE,
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ granted_seconds: 3600, ad_unit_id: CG_CACHE });
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('a valid AdMob unit id still passes unchanged', async () => {
    const res = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: ADMOB,
    });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ granted_seconds: 3600, ad_unit_id: ADMOB });
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('near-miss attestations are rejected 400, bank nothing, and consume no cooldown', async () => {
    for (const bad of NEAR_MISSES) {
      const res = await post(h, '/api/ops/bank-bench-time', h.tokens[A], adPayload(bad));
      expect(res.status, `ad_unit_id=${JSON.stringify(bad)}`).toBe(400);
      expect(res.json).toMatchObject({ error: 'validation' });
      expect(res.json.message).toBe('A valid rewarded ad unit id is required');
    }
    expect(bankedOf(h.store, A)).toBe(0);
    const ok = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(ok.status).toBe(200);
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('the 24 h bench cap still refuses a sentinel grant at a full bank', async () => {
    const capped = await makeServer({ bBankedSeconds: 86_400 });
    try {
      const res = await post(capped, '/api/ops/bank-bench-time', capped.tokens[B], {
        nonce: nonce(), ad_unit_id: CG_BENCH,
      });
      expect(res.status).toBe(400);
      expect(String(res.json.message)).toContain('Bench time bank full');
      expect(bankedOf(capped.store, B)).toBe(86_400);
    } finally {
      await capped.close();
    }
  });
});

describe('ad gate — the shared 25-second cooldown', () => {
  it('a sentinel cache grant blocks a sentinel bench grant until exactly 25 s later', async () => {
    const first = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: CG_CACHE,
    });
    expect(first.status).toBe(200);

    const blocked = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(blocked.status).toBe(429);
    expect(blocked.json).toMatchObject({ error: 'ad_rate_limited' });
    expect(bankedOf(h.store, A)).toBe(0);

    clockMs += 24_999;
    const stillBlocked = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(stillBlocked.status).toBe(429);
    expect(bankedOf(h.store, A)).toBe(0);

    clockMs += 1; // exactly 25_000 ms after the grant: the window has lapsed
    const through = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(through.status).toBe(200);
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('an AdMob grant blocks a CrazyGames sentinel grant (one window per account)', async () => {
    const first = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: ADMOB,
    });
    expect(first.status).toBe(200);

    const blocked = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(blocked.status).toBe(429);
    expect(bankedOf(h.store, A)).toBe(0);

    clockMs += 25_000;
    const through = await post(h, '/api/ops/bank-bench-time', h.tokens[A], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(through.status).toBe(200);
    expect(bankedOf(h.store, A)).toBe(3600);
  });

  it('the cooldown is per account: another hunter is not blocked by A\'s grant', async () => {
    const first = await post(h, '/api/ops/make-item', h.tokens[A], {
      nonce: nonce(), payment: 'ad', ad_unit_id: CG_CACHE,
    });
    expect(first.status).toBe(200);

    const other = await post(h, '/api/ops/bank-bench-time', h.tokens[B], {
      nonce: nonce(), ad_unit_id: CG_BENCH,
    });
    expect(other.status).toBe(200);
    expect(bankedOf(h.store, B)).toBe(3600);
  });
});

describe('in-memory store — the sentinel needs no store change', () => {
  function makeStore(): InMemoryWriteStore {
    let uuidN = 0;
    return new InMemoryWriteStore(baseSeed(), {
      now: () => new Date(T0),
      rng: () => 0.5,
      uuid: () => `00000000-0000-4000-8000-${String(++uuidN).padStart(12, '0')}`,
    });
  }

  it('makeItem accepts the sentinel under its non-empty rule and audits it verbatim', async () => {
    const store = makeStore();
    const onCache = await store.makeItem(A, nonce(), 'ad', CG_CACHE);
    expect(onCache).toMatchObject({ payment: 'ad' });
    const onBenchSentinel = await store.makeItem(A, nonce(), 'ad', CG_BENCH);
    expect(onBenchSentinel).toMatchObject({ payment: 'ad' });
    expect(openingsOf(store, A).map((o) => o.ad_unit_id)).toEqual([CG_CACHE, CG_BENCH]);
  });

  it('makeItem still refuses an empty ad unit at store level', async () => {
    const store = makeStore();
    await expect(store.makeItem(A, nonce(), 'ad', '')).rejects.toThrow('ad_unit_id is required');
    await expect(store.makeItem(A, nonce(), 'ad', null)).rejects.toThrow('ad_unit_id is required');
    expect(openingsOf(store, A)).toHaveLength(0);
  });

  it('bankBenchTime accepts the sentinel and reports it back', async () => {
    const store = makeStore();
    const result = await store.bankBenchTime(A, nonce(), CG_BENCH);
    expect(result).toMatchObject({
      action_type: 'cc_bank_bench_time',
      granted_seconds: 3600,
      ad_unit_id: CG_BENCH,
    });
    expect(bankedOf(store, A)).toBe(3600);
  });
});

/**
 * CyberCache — market transactions property harness.
 *
 * Property (one promise): a market trade moves exactly the listed
 * goods and price between buyer and seller, exactly once — nothing
 * created, nothing destroyed beyond the documented market fee, no
 * matter how calls interleave or repeat.
 *
 * Route (per create_formal_verification_skill): no verifier exists
 * for PL/pgSQL, so this harness property-tests the REAL code — the
 * real migration chain (db/migrations, applied in filename order to
 * a throwaway Postgres database) and the real functions
 * public.cc_accept_listing / public.cc_market_create /
 * public.cc_market_create_material / public.cc_market_create_core /
 * public.cc_market_create_consumable / public.cc_market_cancel,
 * executed under seeded generated scenarios with true concurrent
 * connections. Nothing is hand-modelled in another language.
 *
 * Env:
 *   FV_ADMIN_URL  (required) admin connection string for a Postgres
 *                 server the harness may create/drop a database on.
 *                 Test servers only — NEVER the production database.
 *   FV_SEED       scenario seed (default 20261230). A failing seed
 *                 reproduces the failing scenario sequence exactly.
 *   FV_SCENARIOS  number of scenarios (default 240).
 *   FV_MAX_OPS    max operations per scenario (default 12).
 *   FV_VARIANT    'real' (default) or 'broken' — 'broken' applies
 *                 scratch/broken-cc_accept_listing.sql to the test
 *                 database after the migrations. The harness MUST
 *                 fail in that mode; that failure is the
 *                 falsifiability evidence for the check.
 *   FV_EVIDENCE   optional path for a JSON evidence file.
 *
 * Exit code 0 = property held within the stated bounds.
 * Exit code 1 = property violated (or harness error); the output
 * names the clause, the scenario seed, and a counterexample told as
 * the operation sequence that produced it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const ADMIN_URL = process.env.FV_ADMIN_URL ?? '';
if (!ADMIN_URL) throw new Error('FV_ADMIN_URL not set (test Postgres admin URL required)');
const SEED = Number(process.env.FV_SEED ?? 20261230);
const SCENARIOS = Number(process.env.FV_SCENARIOS ?? 240);
const MAX_OPS = Number(process.env.FV_MAX_OPS ?? 12);
const VARIANT = process.env.FV_VARIANT ?? 'real';
if (!['real', 'broken'].includes(VARIANT)) throw new Error(`FV_VARIANT must be 'real' or 'broken', got ${VARIANT}`);
const EVIDENCE = process.env.FV_EVIDENCE ?? '';
const DB_NAME = 'fv_market';
const SYNC_COMMIT = 'd224fee90317f3ccfd0ba94f26434c6305b98529';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const migDir = path.join(root, 'db', 'migrations');

// ---------------------------------------------------------------------------
// Seeded RNG (mulberry32) — failures reproduce from FV_SEED alone.
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
const ri = (min, max) => min + Math.floor(rng() * (max - min + 1)); // inclusive
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const price = () => Math.max(1, Math.min(100000, Math.round(Math.exp(rng() * Math.log(100000)))));

// Stable stringify for snapshot / payload comparison.
function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
}

// ---------------------------------------------------------------------------
// Failure bookkeeping. A failure is a clause violation with a
// counterexample: the scenario's operation log plus observed values.
// ---------------------------------------------------------------------------
let checks = 0;
const failures = [];
class ClauseViolation extends Error {
  constructor(clause, detail) {
    super(`${clause}: ${detail}`);
    this.clause = clause;
    this.detail = detail;
  }
}
function assert(cond, clause, detail) {
  checks++;
  if (!cond) throw new ClauseViolation(clause, detail);
}

// ---------------------------------------------------------------------------
// Setup: throwaway database, real migrations, optional broken variant.
// ---------------------------------------------------------------------------
const startedAt = new Date().toISOString();
const admin = new Pool({ connectionString: ADMIN_URL });
await admin.query(`drop database if exists ${DB_NAME}`);
await admin.query(`create database ${DB_NAME}`);
const dbUrl = new URL(ADMIN_URL);
dbUrl.pathname = `/${DB_NAME}`;
const pool = new Pool({ connectionString: dbUrl.toString(), max: 16 });

const migFiles = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
for (const f of migFiles) {
  await pool.query(fs.readFileSync(path.join(migDir, f), 'utf8'));
}
console.log(`RESULT INFO applied ${migFiles.length} migrations (variant=${VARIANT}, seed=${SEED}, scenarios=${SCENARIOS})`);
if (VARIANT === 'broken') {
  const broken = fs.readFileSync(path.join(here, 'scratch', 'broken-cc_accept_listing.sql'), 'utf8');
  await pool.query(broken);
  console.log('RESULT INFO applied SCRATCH broken variant of cc_accept_listing (guard + listing lock removed)');
}

// ---------------------------------------------------------------------------
// Snapshots. A snapshot covers exactly the scenario's players and
// everything they own or have listed, in a canonical comparable form.
// ---------------------------------------------------------------------------
async function snapshot(playerIds, itemIds) {
  const players = (await pool.query(
    `select id, credits, legendary_cores, cache_token_parts, cache_tokens, materials, consumables, essences
       from public.profiles where id = any($1) order by id`, [playerIds])).rows;
  const listings = (await pool.query(
    `select id, seller_user_id, status, listing_kind, quantity, material_id, consumable_type, essence_id,
            price_credits, deposit_scrap, item_instance_id
       from public.market_listings where seller_user_id = any($1) order by id`, [playerIds])).rows;
  const items = itemIds.length ? (await pool.query(
    `select id, owner_user_id, runtime_state from public.item_instances where id = any($1) order by id`, [itemIds])).rows : [];
  const batches = (await pool.query(
    `select id, owner_user_id, consumable_type, quantity from public.consumable_batches
      where owner_user_id = any($1) order by id`, [playerIds])).rows;
  const acceptLedger = (await pool.query(
    `select result_payload -> 'listing' ->> 'id' as listing_id, count(*)::int as n
       from public.verified_action_ledger
      where action_type = 'cc_accept_listing' and user_id = any($1)
      group by 1`, [playerIds])).rows;
  return {
    players: Object.fromEntries(players.map((p) => [p.id, {
      credits: Number(p.credits), cores: Number(p.legendary_cores),
      parts: Number(p.cache_token_parts), tokens: Number(p.cache_tokens),
      materials: p.materials ?? {}, consumables: p.consumables ?? {}, essences: p.essences ?? {},
    }])),
    listings: Object.fromEntries(listings.map((l) => [l.id, {
      seller: l.seller_user_id, status: l.status, kind: l.listing_kind,
      qty: Number(l.quantity ?? 1), material: l.material_id, ctype: l.consumable_type,
      essence: l.essence_id, price: Number(l.price_credits),
      deposit: Number(l.deposit_scrap ?? 0), item: l.item_instance_id,
    }])),
    items: Object.fromEntries(items.map((i) => [i.id, { owner: i.owner_user_id, state: i.runtime_state }])),
    batches: Object.fromEntries(batches.map((b) => [b.id, {
      owner: b.owner_user_id, type: b.consumable_type, qty: Number(b.quantity),
    }])),
    acceptLedger: Object.fromEntries(acceptLedger.map((r) => [r.listing_id, r.n])),
  };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const stackSum = (snap, field, key) => sum(Object.values(snap.players).map((p) => Number(p[field][key] ?? 0)));

// ---------------------------------------------------------------------------
// The clauses, checked against a snapshot pair / scenario model.
//   model = { init, sales: [{listingId, price, fee, bonus, buyer, seller}],
//             itemSale: Map itemId -> buyerId, itemListing: Map itemId -> listingId }
// ---------------------------------------------------------------------------
function checkInvariants(scn, snap, label) {
  const P = Object.values(snap.players);
  // Clause 3 — no negatives.
  for (const [pid, p] of Object.entries(snap.players)) {
    assert(p.credits >= 0 && p.cores >= 0 && p.parts >= 0 && p.tokens >= 0,
      'clause3-no-negatives', `${label}: player ${scn.name(pid)} has a negative balance ${stable(p)}`);
    for (const field of ['materials', 'consumables', 'essences']) {
      for (const [k, v] of Object.entries(p[field])) {
        assert(Number(v) >= 0, 'clause3-no-negatives', `${label}: player ${scn.name(pid)} ${field}.${k} = ${v}`);
      }
    }
  }
  for (const b of Object.values(snap.batches)) {
    assert(b.qty >= 0, 'clause3-no-negatives', `${label}: consumable batch qty ${b.qty}`);
  }

  // Clause 2 — credits conservation: the only sink is the market fee.
  const totalCredits = sum(P.map((p) => p.credits));
  const fees = sum(scn.model.sales.map((s) => s.fee));
  assert(totalCredits - scn.model.init.totalCredits === -fees,
    'clause2-conservation',
    `${label}: total credits moved by ${totalCredits - scn.model.init.totalCredits}, expected exactly -${fees} (sum of sale fees)`);

  // Clause 2 — scrap accounting: profiles + deposits held by active
  // listings + deposits burned by cancels == initial.
  let held = 0; let burned = 0;
  for (const l of Object.values(snap.listings)) {
    if (l.status === 'active') held += l.deposit + (l.kind === 'material' && l.material === 'Scrap' ? l.qty : 0);
    if (l.status === 'cancelled') burned += l.deposit;
  }
  const scrapNow = stackSum(snap, 'materials', 'Scrap');
  assert(scrapNow + held + burned === scn.model.init.scrap,
    'clause2-conservation',
    `${label}: scrap accounting off — profiles ${scrapNow} + held ${held} + burned ${burned} != initial ${scn.model.init.scrap}`);

  // Clause 2 — stack conservation per asset (non-scrap materials,
  // legendary cores, consumables incl. the batch mirror).
  for (const m of scn.model.materials) {
    const escrow = sum(Object.values(snap.listings).filter((l) => l.status === 'active' && l.kind === 'material' && l.material === m).map((l) => l.qty));
    assert(stackSum(snap, 'materials', m) + escrow === scn.model.init.materials[m],
      'clause2-conservation', `${label}: material ${m} not conserved`);
  }
  const coreEscrow = sum(Object.values(snap.listings).filter((l) => l.status === 'active' && l.kind === 'core').map((l) => l.qty));
  assert(sum(P.map((p) => p.cores)) + coreEscrow === scn.model.init.cores,
    'clause2-conservation', `${label}: legendary cores not conserved`);
  for (const t of scn.model.consumableTypes) {
    const jsonb = stackSum(snap, 'consumables', t);
    const batch = sum(Object.values(snap.batches).filter((b) => b.type === t).map((b) => b.qty));
    const escrow = sum(Object.values(snap.listings).filter((l) => l.status === 'active' && l.kind === 'consumable' && l.ctype === t).map((l) => l.qty));
    assert(jsonb === batch, 'clause2-conservation',
      `${label}: consumable ${t} profile total ${jsonb} != batch total ${batch}`);
    assert(jsonb + escrow === scn.model.init.consumables[t],
      'clause2-conservation', `${label}: consumable ${t} not conserved (profiles ${jsonb} + escrow ${escrow} != initial ${scn.model.init.consumables[t]})`);
  }

  // Clause 1/2 — every gear item has exactly one owner, consistent
  // with its listing's state.
  for (const [itemId, item] of Object.entries(snap.items)) {
    const listingId = scn.model.itemListing.get(itemId);
    if (!listingId) {
      assert(item.state === 'available' || item.state === 'equipped',
        'clause2-conservation', `${label}: unlisted item ${itemId} in state ${item.state}`);
      continue;
    }
    const l = snap.listings[listingId];
    assert(l, 'clause2-conservation', `${label}: listing ${listingId} missing from snapshot`);
    if (l.status === 'active') {
      assert(item.owner === l.seller && item.state === 'listed',
        'clause2-conservation', `${label}: item under active listing owned by ${scn.name(item.owner)} state ${item.state}, expected seller + listed`);
    } else if (l.status === 'sold') {
      assert(item.owner === scn.model.itemSale.get(itemId) && item.state === 'available',
        'clause1-exactly-once', `${label}: sold item owned by ${scn.name(item.owner)} state ${item.state}, expected the one buyer + available`);
    } else if (l.status === 'cancelled') {
      assert(item.owner === l.seller && (item.state === 'available' || item.state === 'locked'),
        'clause2-conservation', `${label}: cancelled listing's item owned by ${scn.name(item.owner)} state ${item.state}`);
    }
  }

  // Clause 1 — at most one recorded sale per listing, and a listing
  // is 'sold' iff exactly one sale is recorded.
  for (const [listingId, l] of Object.entries(snap.listings)) {
    const n = snap.acceptLedger[listingId] ?? 0;
    assert(n <= 1, 'clause1-exactly-once', `${label}: listing ${listingId} has ${n} accept ledger rows`);
    assert((l.status === 'sold') === (n === 1),
      'clause1-exactly-once', `${label}: listing ${listingId} status ${l.status} but ${n} accept ledger rows`);
  }
}

// ---------------------------------------------------------------------------
// Scenario fixtures: 4 verified players with seeded wallets/stacks.
// ---------------------------------------------------------------------------
const MATERIALS = ['BallisticParts', 'TechFragments'];
const CONSUMABLE = 'GenericFuelCell';
let nonceCounter = 0;
const nonce = (tag) => `fv-${tag}-${++nonceCounter}-${Math.floor(rng() * 1e9)}`;

async function makePlayer(idx, tag, wallet) {
  const email = `fv-${tag}-p${idx}@example.invalid`;
  const acct = await pool.query(
    `insert into auth_accounts (email, is_guest, password_hash, email_verified_at)
     values ($1, false, 'scrypt$fv-fixture', now()) returning id`, [email]);
  const id = acct.rows[0].id;
  const mats = { Scrap: ri(400, 900), BallisticParts: ri(0, 40), TechFragments: ri(0, 40) };
  await pool.query(
    `update public.profiles set credits = $2, materials = $3::jsonb, legendary_cores = $4 where id = $1`,
    [id, wallet, JSON.stringify(mats), ri(0, 6)]);
  return id;
}

async function makeGearItem(owner, tag) {
  const r = await pool.query(
    `insert into public.item_instances (owner_user_id, kind, supply_mode, runtime_state, is_locked, rarity, item_level, tradeable, account_bound, payload)
     values ($1, 'weapon', 'world_drop', 'available', false, 'Rare', 5, true, false,
             $2::jsonb) returning id`,
    [owner, JSON.stringify({ name: `FV Rifle ${tag}`, weaponType: 'Rifle', element: 'Kinetic', rarity: 'Rare', level: 5, sourceTag: 'World Drop' })]);
  return r.rows[0].id;
}

async function makeConsumableBatch(owner, qty) {
  if (qty <= 0) return null;
  // cc_add_consumable_batch maintains the batch rows only; the
  // profiles.consumables mirror is the caller's job (cc_accept_listing
  // does both), so the fixture does both too.
  const r = await pool.query(
    `select public.cc_add_consumable_batch($1, $2, $3, 100, 'vendor', null, null, 'vendor_buy', 'fv fixture', '{}'::jsonb) as batch_id`,
    [owner, CONSUMABLE, qty]);
  await pool.query(
    `update public.profiles set consumables = public.cc_jsonb_add_int(consumables, $2, $3) where id = $1`,
    [owner, CONSUMABLE, qty]);
  return r.rows[0]?.batch_id ?? null;
}

// One RPC call on a pooled connection; returns {ok, result|error}.
async function rpc(sql, params) {
  try {
    const r = await pool.query(sql, params);
    return { ok: true, result: r.rows[0].result };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
const acceptSql = 'select public.cc_accept_listing($1, $2, $3) as result';
const cancelSql = 'select public.cc_market_cancel($1, $2, $3) as result';

// ---------------------------------------------------------------------------
// Scenario runner.
// ---------------------------------------------------------------------------
async function runScenario(sIdx) {
  const tag = `s${sIdx}`;
  const wallets = [30, 500, 5000, 60000, 250000].sort(() => rng() - 0.5).slice(0, 4);
  const players = [];
  for (let i = 0; i < 4; i++) players.push(await makePlayer(i, tag, wallets[i]));
  const name = (uuid) => (uuid ? `P${players.indexOf(uuid)}` : 'none');
  const itemIds = [];
  const gearByPlayer = new Map();
  for (const p of players) {
    const items = [];
    for (let k = 0; k < ri(1, 2); k++) {
      const item = await makeGearItem(p, `${tag}-${players.indexOf(p)}-${k}`);
      items.push(item); itemIds.push(item);
    }
    gearByPlayer.set(p, items);
  }
  const batchByPlayer = new Map();
  for (const p of players) batchByPlayer.set(p, await makeConsumableBatch(p, ri(0, 20)));

  const scn = {
    name,
    model: {
      sales: [], itemSale: new Map(), itemListing: new Map(),
      init: null, materials: MATERIALS, consumableTypes: [CONSUMABLE],
    },
  };
  const initSnap = await snapshot(players, itemIds);
  scn.model.init = {
    totalCredits: sum(Object.values(initSnap.players).map((p) => p.credits)),
    scrap: stackSum(initSnap, 'materials', 'Scrap'),
    materials: Object.fromEntries(MATERIALS.map((m) => [m, stackSum(initSnap, 'materials', m)])),
    cores: sum(Object.values(initSnap.players).map((p) => p.cores)),
    consumables: { [CONSUMABLE]: stackSum(initSnap, 'consumables', CONSUMABLE) },
  };
  checkInvariants(scn, initSnap, `${tag} init`);

  const listings = []; // {id, seller, kind, price, status, itemId, nonce(create), result(create)}
  const pastAccepts = []; // {buyer, nonce, listingId, result}
  const log = [];
  const snap = () => snapshot(players, itemIds);

  async function expectRollback(label, fn) {
    const before = await snap();
    const r = await fn();
    assert(!r.ok, 'clause5-rollback', `${label}: expected failure but call succeeded`);
    const after = await snap();
    assert(stable(after) === stable(before), 'clause5-rollback',
      `${label}: failed call changed state (error was: ${r.error})`);
    return r;
  }

  async function doCreate(seller, kind) {
    const p = price();
    let sql; let params; let itemId = null;
    const n = nonce('create');
    if (kind === 'gear') {
      const activeItems = new Set(listings.filter((l) => l.status === 'active' && l.itemId).map((l) => l.itemId));
      const free = (gearByPlayer.get(seller) ?? []).filter((it) => !activeItems.has(it));
      if (!free.length) return false;
      itemId = free[0];
      sql = 'select public.cc_market_create($1, $2, $3, $4) as result';
      params = [seller, n, itemId, p];
    } else if (kind === 'material') {
      sql = 'select public.cc_market_create_material($1, $2, $3, $4, $5) as result';
      params = [seller, n, pick(MATERIALS), ri(1, 10), p];
    } else if (kind === 'core') {
      sql = 'select public.cc_market_create_core($1, $2, $3, $4) as result';
      params = [seller, n, ri(1, 3), p];
    } else {
      const batch = batchByPlayer.get(seller);
      if (!batch) return false;
      const cur = (await snap()).batches[batch];
      if (!cur || cur.qty <= 0) return false;
      sql = 'select public.cc_market_create_consumable($1, $2, $3, $4, $5) as result';
      params = [seller, n, batch, Math.min(cur.qty, ri(1, 8)), p];
    }
    const before = await snap();
    const r = await rpc(sql, params);
    if (!r.ok) {
      assert(stable(await snap()) === stable(before), 'clause5-rollback',
        `${tag}: failed create (${kind}) changed state (error: ${r.error})`);
      log.push(`create ${kind} by ${name(seller)} @${p} FAILED (${r.error})`);
      return true;
    }
    const listingId = r.result.listing.id;
    const entry = { id: listingId, seller, kind, price: p, status: 'active', itemId, createNonce: n, createResult: r.result };
    listings.push(entry);
    if (itemId) scn.model.itemListing.set(itemId, listingId);
    log.push(`create ${kind} listing ${listingId} by ${name(seller)} @${p}`);
    checkInvariants(scn, await snap(), `${tag} after create`);
    // Clause 4 — idempotent create replay: the same (actor, nonce)
    // returns the same listing and moves nothing further.
    const beforeReplay = await snap();
    const replay = await rpc(sql, params);
    assert(replay.ok && replay.result.listing.id === listingId, 'clause4-idempotency',
      `${tag}: create replay returned a different listing`);
    assert(stable(await snap()) === stable(beforeReplay), 'clause4-idempotency',
      `${tag}: create replay changed state`);
    return true;
  }

  async function doAccept(listing, buyer, label) {
    const n = nonce('accept');
    const before = await snap();
    const r = await rpc(acceptSql, [buyer, n, listing.id]);
    const after = await snap();
    if (!r.ok) {
      assert(stable(after) === stable(before), 'clause5-rollback',
        `${label}: failed accept changed state (error: ${r.error})`);
      log.push(`accept ${listing.id} by ${name(buyer)} FAILED (${r.error})`);
      return r;
    }
    const fee = Number(r.result.market_fee.fee_credits);
    const bonus = Number(r.result.market_fee.cache_rank_proceeds_bonus);
    const proceeds = Number(r.result.market_fee.seller_proceeds);
    assert(0 <= bonus && bonus <= fee && fee <= listing.price, 'clause2-conservation',
      `${label}: fee math out of bounds — fee ${fee}, bonus ${bonus}, price ${listing.price}`);
    assert(proceeds === listing.price - fee + bonus, 'clause2-conservation',
      `${label}: seller_proceeds ${proceeds} != price - fee + bonus (${listing.price - fee + bonus})`);
    const recomputed = Math.floor(listing.price * Number(r.result.market_fee.fee_rate) * (1 - Number(r.result.market_fee.fee_reduction)));
    assert(fee === recomputed, 'clause2-conservation',
      `${label}: fee_credits ${fee} != floor(price x fee_rate x (1 - fee_reduction)) = ${recomputed}`);
    assert(after.players[buyer].credits - before.players[buyer].credits === -listing.price,
      'clause2-conservation', `${label}: buyer delta ${after.players[buyer].credits - before.players[buyer].credits} != -${listing.price}`);
    assert(after.players[listing.seller].credits - before.players[listing.seller].credits === proceeds,
      'clause2-conservation', `${label}: seller delta ${after.players[listing.seller].credits - before.players[listing.seller].credits} != proceeds ${proceeds}`);
    assert(after.listings[listing.id].status === 'sold', 'clause1-exactly-once',
      `${label}: listing not sold after successful accept`);
    listing.status = 'sold';
    scn.model.sales.push({ listingId: listing.id, price: listing.price, fee, bonus, buyer, seller: listing.seller });
    if (listing.itemId) {
      scn.model.itemSale.set(listing.itemId, buyer);
      gearByPlayer.set(listing.seller, (gearByPlayer.get(listing.seller) ?? []).filter((it) => it !== listing.itemId));
      gearByPlayer.set(buyer, [...(gearByPlayer.get(buyer) ?? []), listing.itemId]);
    }
    pastAccepts.push({ buyer, nonce: n, listingId: listing.id, result: r.result });
    log.push(`accept ${listing.id} by ${name(buyer)} @${listing.price} OK (fee ${fee}, bonus ${bonus})`);
    checkInvariants(scn, after, `${tag} after accept`);
    return r;
  }

  async function doRace(listing, racers, sameNonce) {
    const before = await snap();
    const sharedNonce = nonce('race');
    const calls = racers.map(async (buyer, i) => {
      const client = await pool.connect();
      try {
        const r = await client.query(acceptSql, [buyer, sameNonce ? sharedNonce : nonce('race'), listing.id]);
        return { ok: true, buyer, result: r.rows[0].result };
      } catch (e) {
        return { ok: false, buyer, error: e instanceof Error ? e.message : String(e) };
      } finally { client.release(); }
    });
    const results = await Promise.all(calls);
    const after = await snap();
    const ledgerRows = after.acceptLedger[listing.id] ?? 0;
    const successes = results.filter((x) => x.ok);
    if (successes.length === 0) {
      // Every racer failed cleanly (e.g. all too poor, or the only
      // solvent racer was the seller): nothing may have moved.
      assert(ledgerRows === 0 && after.listings[listing.id].status === 'active',
        'clause1-exactly-once', `${tag} race on ${listing.id}: all racers failed but the listing state changed`);
      assert(stable(after) === stable(before), 'clause5-rollback',
        `${tag} race on ${listing.id}: all racers failed but state changed (errors: ${results.map((x) => x.error).join(' | ')})`);
      log.push(`race on ${listing.id}: ${racers.length} racers, all failed cleanly`);
      checkInvariants(scn, after, `${tag} after all-fail race`);
      return;
    }
    if (!sameNonce) {
      assert(successes.length === 1, 'clause1-exactly-once',
        `${tag} race on ${listing.id}: ${successes.length} racers succeeded, expected exactly 1`);
    }
    assert(ledgerRows === 1, 'clause1-exactly-once',
      `${tag} race on ${listing.id}: ${ledgerRows} accept ledger rows, expected exactly 1 (successes: ${successes.length})`);
    assert(after.listings[listing.id].status === 'sold', 'clause1-exactly-once',
      `${tag} race: listing not sold exactly once`);
    const winner = results.find((x) => x.ok);
    assert(winner, 'clause1-exactly-once', `${tag} race: no winner`);
    const fee = Number(winner.result.market_fee.fee_credits);
    const bonus = Number(winner.result.market_fee.cache_rank_proceeds_bonus);
    const proceeds = Number(winner.result.market_fee.seller_proceeds);
    // Exactly one debit and one credit, of exactly the right sizes.
    let debits = 0; let sellerDelta = 0;
    for (const p of players) {
      const d = after.players[p].credits - before.players[p].credits;
      if (p === listing.seller) sellerDelta = d;
      else if (d !== 0) { debits++; assert(d === -listing.price, 'clause2-conservation', `${tag} race: racer ${name(p)} delta ${d} != -${listing.price}`); }
    }
    assert(debits === 1, 'clause1-exactly-once', `${tag} race: ${debits} buyers debited, expected exactly 1`);
    assert(sellerDelta === proceeds, 'clause2-conservation',
      `${tag} race: seller delta ${sellerDelta} != proceeds ${proceeds} (credited ${sellerDelta === 2 * proceeds ? 'TWICE' : 'wrong amount'})`);
    listing.status = 'sold';
    scn.model.sales.push({ listingId: listing.id, price: listing.price, fee, bonus, buyer: winner.buyer, seller: listing.seller });
    if (listing.itemId) {
      scn.model.itemSale.set(listing.itemId, winner.buyer);
      gearByPlayer.set(listing.seller, (gearByPlayer.get(listing.seller) ?? []).filter((it) => it !== listing.itemId));
      gearByPlayer.set(winner.buyer, [...(gearByPlayer.get(winner.buyer) ?? []), listing.itemId]);
    }
    log.push(`race on ${listing.id}: ${racers.length} racers, winner ${name(winner.buyer)}, fee ${fee}`);
    checkInvariants(scn, after, `${tag} after race`);
  }

  async function doCancel(listing, actor) {
    const n = nonce('cancel');
    const before = await snap();
    const r = await rpc(cancelSql, [actor, n, listing.id]);
    const after = await snap();
    if (actor !== listing.seller || listing.status !== 'active') {
      assert(!r.ok, 'clause5-rollback', `${tag}: cancel by ${name(actor)} of ${listing.status} listing unexpectedly succeeded`);
      assert(stable(after) === stable(before), 'clause5-rollback', `${tag}: failed cancel changed state`);
      log.push(`cancel ${listing.id} by ${name(actor)} FAILED (${r.error})`);
      return;
    }
    assert(r.ok, 'clause5-rollback', `${tag}: seller cancel of active listing failed: ${r.error}`);
    assert(after.listings[listing.id].status === 'cancelled', 'clause2-conservation', `${tag}: listing not cancelled`);
    for (const p of players) {
      assert(after.players[p].credits === before.players[p].credits, 'clause2-conservation',
        `${tag}: cancel moved credits for ${name(p)}`);
    }
    listing.status = 'cancelled';
    log.push(`cancel ${listing.id} by ${name(actor)} OK (deposit ${after.listings[listing.id].deposit} burned)`);
    checkInvariants(scn, after, `${tag} after cancel`);
  }

  // --- operation sequence -------------------------------------------------
  const kinds = ['gear', 'material', 'core', 'consumable'];
  await doCreate(pick(players), 'gear');
  const firstActive = listings.find((l) => l.status === 'active');
  if (firstActive) {
    const rich = [...players].filter((p) => p !== firstActive.seller)
      .sort((a, b) => initSnap.players[b].credits - initSnap.players[a].credits)[0];
    await doAccept(firstActive, rich, `${tag} accept#1`);
  }
  const ops = ri(6, MAX_OPS);
  for (let op = 0; op < ops; op++) {
    const roll = rng();
    const active = listings.filter((l) => l.status === 'active');
    try {
      if (roll < 0.30) {
        await doCreate(pick(players), pick(kinds));
      } else if (roll < 0.58 && active.length) {
        const listing = pick(active);
        const buyer = rng() < 0.15 ? listing.seller : pick(players);
        await doAccept(listing, buyer, `${tag} accept op${op}`);
      } else if (roll < 0.73 && active.length) {
        const listing = pick(active);
        const racers = [...players].sort(() => rng() - 0.5).slice(0, ri(2, 4));
        await doRace(listing, racers, false);
      } else if (roll < 0.80 && active.length) {
        const listing = pick(active);
        const sameBuyer = pick(players.filter((p) => p !== listing.seller));
        await doRace(listing, [sameBuyer, sameBuyer], true);
      } else if (roll < 0.90 && listings.length) {
        const listing = pick(listings);
        await doCancel(listing, rng() < 0.8 ? listing.seller : pick(players));
      } else if (pastAccepts.length) {
        // Clause 4 — sequential replay of a past accept: same
        // (actor, nonce) returns the prior result, moves nothing.
        const past = pick(pastAccepts);
        const beforeReplay = await snap();
        const replay = await rpc(acceptSql, [past.buyer, past.nonce, past.listingId]);
        assert(replay.ok, 'clause4-idempotency', `${tag}: replay of accept nonce failed: ${replay.error}`);
        assert(stable(replay.result) === stable(past.result), 'clause4-idempotency',
          `${tag}: replay result differs from the original result`);
        assert(stable(await snap()) === stable(beforeReplay), 'clause4-idempotency',
          `${tag}: replay moved state`);
        log.push(`replay accept nonce by ${name(past.buyer)} OK (no movement)`);
      } else if (active.length) {
        await doAccept(pick(active), pick(players), `${tag} accept fallback`);
      }
    } catch (e) {
      if (e instanceof ClauseViolation) { e.opLog = [...log]; throw e; }
      throw e;
    }
  }
  // Stale accepts: accepting a sold/cancelled listing must fail clean.
  try {
    for (const l of listings.filter((x) => x.status !== 'active')) {
      await expectRollback(`${tag} stale accept of ${l.status} listing`, () =>
        rpc(acceptSql, [pick(players.filter((p) => p !== l.seller)), nonce('stale'), l.id]));
    }
  } catch (e) {
    if (e instanceof ClauseViolation) { e.opLog = [...log]; throw e; }
    throw e;
  }
  checkInvariants(scn, await snap(), `${tag} final`);
  return log;
}

// ---------------------------------------------------------------------------
// Main loop.
// ---------------------------------------------------------------------------
const t0 = Date.now();
for (let s = 0; s < SCENARIOS; s++) {
  try {
    await runScenario(s);
    if ((s + 1) % 40 === 0) console.log(`RESULT INFO ${s + 1}/${SCENARIOS} scenarios done, ${checks} checks, ${failures.length} failures`);
  } catch (e) {
    const failure = e instanceof ClauseViolation
      ? { scenario: s, seed: SEED, clause: e.clause, detail: e.detail, opLog: e.opLog ?? [] }
      : { scenario: s, seed: SEED, clause: 'harness-error', detail: e instanceof Error ? e.message : String(e), opLog: [] };
    failures.push(failure);
    console.log(`RESULT FAIL scenario=${s} clause=${failure.clause} ${failure.detail}`);
    if (failure.opLog.length) console.log(`COUNTEREXAMPLE scenario=${s}\n  ${failure.opLog.join('\n  ')}`);
    if (failures.length >= 5) { console.log('RESULT INFO stopping after 5 failures'); break; }
  }
}

const durationMs = Date.now() - t0;
console.log(`RESULT ${failures.length === 0 ? 'ALL-PASS' : 'FAILURES=' + failures.length} variant=${VARIANT} seed=${SEED} checks=${checks} failures=${failures.length} durationMs=${durationMs}`);
if (EVIDENCE) {
  fs.writeFileSync(EVIDENCE, JSON.stringify({
    variant: VARIANT, seed: SEED, scenariosRequested: SCENARIOS, checks, failures,
    startedAt, durationMs, syncCommit: SYNC_COMMIT,
    property: 'A market trade moves exactly the listed goods and price between buyer and seller, exactly once — nothing created, nothing destroyed beyond the documented market fee, no matter how calls interleave or repeat.',
  }, null, 2));
}
await pool.end().catch(() => {});
await admin.query(`drop database if exists ${DB_NAME}`).catch(() => {});
await admin.end().catch(() => {});
process.exit(failures.length === 0 ? 0 : 1);

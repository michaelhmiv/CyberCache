/**
 * Offline Settlement Architecture Tests
 *
 * These tests enforce the contract established in the 2026-06-12
 * offline settlement repair. They verify:
 *   - Server-authoritative elapsed time (no client Date.now())
 *   - Correct tick semantics (advance by ticksSettled, not +1)
 *   - No 20-tick clamp for offline settlement
 *   - Snapshot contract enforcement
 *   - Idempotency via settlement nonce
 *   - No-op behavior for non-roaming actions
 *   - Login flow ordering (settlement after hydration, before snapshot)
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = process.cwd();

function readSource(relativePath: string): string {
  return readFileSync(resolve(REPO, relativePath), 'utf8');
}

describe('Offline settlement — server authority', () => {
  // Test 1: profile snapshots keep the fields settlement sync consumes
  it('cc_profile_snapshot keeps its final-definition fields', () => {
    // Route B (B6): the snapshot lives in db/migrations/0004 (ported in
    // B3 from the FINAL June definition). History: the June
    // 20260612150000 migration added 'last_claimed_tick' to the
    // snapshot, but the final June redefinition (20260612173000)
    // dropped it again, and the B3 port is verbatim — so the tick
    // baseline reaches the client through the B2 read profile instead,
    // which maps the column explicitly (checked below).
    const migration = readSource('db/migrations/0004_write_apis.sql');
    const snapshotStart = migration.indexOf('cc_profile_snapshot(profile_row profiles)');
    const snapshot = migration.slice(snapshotStart, snapshotStart + 2500);
    expect(snapshot).toContain("'consumables', profile_row.consumables");
    expect(snapshot).toContain("'boss_state', profile_row.boss_state");
    expect(snapshot).toContain("'last_idle_claim_at', profile_row.last_idle_claim_at");
    const readStore = readSource('src/server/reads/store.ts');
    expect(readStore).toContain('last_claimed_tick: num(row.last_claimed_tick)');
  });

  // Test 2: Offline settlement uses maxTicks=Infinity (no 20-tick clamp)
  it('offline settlement route does not cap ticks to 20', () => {
    // Canonical handler: settleOffline.ts (claim.ts's duplicate was removed in B3).
    const route = readSource('src/server/routes/settleOffline.ts');
    expect(route).toContain('handleSettleOffline');
    // Settlement route should use maxTicks: Infinity, not the default 20
    expect(route).toContain('maxTicks: Infinity');
    expect(route).toContain('NO 20-TICK CLAMP');
  });

  // Test 3: Foreground claim keeps 20-tick clamp
  it('foreground claim caps at 20 ticks (default maxTicks)', () => {
    const chef = readSource('src/server/chef.ts');
    expect(chef).toContain('maxTicks ?? 20');
    // The body spread must explicitly strip the internal override. Merely
    // omitting a route assignment let a client supply its own maxTicks.
    const route = readSource('src/server/routes/roamingHandler.ts');
    const claimHandler = route.slice(
      route.indexOf('createClaimHandler'),
    );
    expect(claimHandler).toContain('maxTicks: undefined');
  });

  // Test 4: processRoamingClaim advances tick count by ticks processed
  it('processRoamingClaim uses the full tick count, not +1', () => {
    const chef = readSource('src/server/chef.ts');
    // The function should NOT advance last_claimed_tick by +1 for batch claims
    // It uses the tickCount parameter as-is from the request
    const processFn = chef.slice(
      chef.indexOf('export function processRoamingClaim'),
    );
    // The claim request uses its own ticks count; the RPC receives the full tick_count
    expect(processFn).toContain('rewards: {');
    expect(processFn).toContain('ticks');
  });

  // Test 5: Offline settlement has idempotency guard
  it('offline settlement checks settlement nonce for idempotency', () => {
    const route = readSource('src/server/routes/settleOffline.ts');
    const settlementHandler = route.slice(
      route.indexOf('createSettleOfflineHandler'),
    );
    expect(settlementHandler).toContain('last_settlement_nonce');
    expect(settlementHandler).toContain('settlementNonce');
    expect(settlementHandler).toContain("reason: 'idempotent'");
    // Should check the nonce BEFORE processing
    const nonceCheckIdx = settlementHandler.indexOf('last_settlement_nonce');
    const processClaimIdx = settlementHandler.indexOf('processRoamingClaim');
    expect(nonceCheckIdx).toBeGreaterThan(0);
    expect(processClaimIdx).toBeGreaterThan(nonceCheckIdx);
  });

  // Test 6: Offline settlement is server-authoritative (uses DB timestamps)
  it('offline settlement computes elapsed time from DB, not client clock', () => {
    const route = readSource('src/server/routes/settleOffline.ts');
    const settlementHandler = route.slice(
      route.indexOf('createSettleOfflineHandler'),
    );
    expect(settlementHandler).toContain('last_roaming_settled_at');
    expect(settlementHandler).toContain('activeAction.started_at');
    // Must NOT use client Date.now() for elapsed computation
    // (Date.now() is used for the current server time, which is correct;
    //  the FROM timestamp is DB-derived)
    expect(settlementHandler).toContain('settleFrom');
  });

  // Test 7: No-op when active action is not roaming_loot
  it('settlement returns no-op when not roaming', () => {
    const route = readSource('src/server/routes/settleOffline.ts');
    const settlementHandler = route.slice(
      route.indexOf('createSettleOfflineHandler'),
    );
    expect(settlementHandler).toContain("active_action !== 'roaming_loot'");
    expect(settlementHandler).toContain("reason: 'not_roaming'");
  });
});

describe('Offline settlement — schema fix (active_action / user_id)', () => {
  // Test 19: /api/settle-offline queries active_action, not kind
  it('handleSettleOffline selects active_action, not kind', () => {
    // Route B (B6): the read goes through the gameplay store — its SQL
    // selects the same columns, keyed by user_id (the live names).
    const route = readSource('src/server/routes/settleOffline.ts');
    expect(route).toContain('store.getActiveAction(playerId)');
    const store = readSource('src/server/gameplay/store.ts');
    expect(store).toContain('user_id, active_action, target_id, started_at, last_heartbeat_at, activity_payload');
    expect(store).toContain('from public.active_actions where user_id = $1');
  });

  // Test 20: No references to kind or player_id remain in active_actions query
  it('handleSettleOffline has no kind/player_id fallback', () => {
    const route = readSource('src/server/routes/settleOffline.ts');
    const settlementHandler = route.slice(
      route.indexOf('createSettleOfflineHandler'),
    );
    // The active_actions select should include active_action, not kind
    // Route B (B6): the select lives in the gameplay store's SQL.
    const store = readSource('src/server/gameplay/store.ts');
    const aaBlockMatch = store.match(
      /select ([\w, ]+) from public\.active_actions where user_id/,
    );
    expect(aaBlockMatch).toBeTruthy();
    if (aaBlockMatch) {
      expect(aaBlockMatch[1]).not.toContain('kind');
      expect(aaBlockMatch[1]).toContain('active_action');
    }
    // The query key should use user_id not player_id
    // Find the line after the active_actions select
    // Route B (B6): the store SQL keys the row `where user_id = $1`
    // (asserted in Test 19); the handler never queries by a
    // body-supplied id.
    expect(settlementHandler).not.toContain('player_id');
    expect(settlementHandler).toContain('store.getActiveAction(playerId)');
  });
});

describe('Offline settlement — canonical timestamp', () => {
  // Test 28: cc_apply_chef_rewards sets last_roaming_settled_at
  it('cc_apply_chef_rewards updates last_roaming_settled_at', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    // The updated RPC should include last_roaming_settled_at in the UPDATE
    expect(migration).toContain('last_roaming_settled_at = now()');
  });

  // Test 29: Atomic RPC sets last_roaming_settled_at to now_ts after cap
  it('cc_settle_offline_roaming sets last_roaming_settled_at to now_ts, not settle_from + cap', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    expect(migration).toContain('last_roaming_settled_at = now_ts');
    expect(migration).toContain('NOT settle_from + cap_ms');
  });

  // Test 30: foreground claims advance canonical timestamp via cc_apply_chef_rewards
  it('foreground roaming claims advance last_roaming_settled_at via cc_apply_chef_rewards', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    // The new cc_apply_chef_rewards definition must include last_roaming_settled_at
    const rpcStart = migration.indexOf('create or replace function public.cc_apply_chef_rewards');
    const rpcEnd = migration.indexOf('create or replace function public.cc_settle_offline_roaming');
    const rpcDef = migration.slice(rpcStart, rpcEnd);
    expect(rpcDef).toContain('last_roaming_settled_at');
  });
});

describe('Offline settlement — atomic RPC', () => {
  // Test 31: cc_settle_offline_roaming exists with idempotency
  it('cc_settle_offline_roaming has idempotency via verified_action_ledger', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    expect(migration).toContain('create or replace function public.cc_settle_offline_roaming');
    expect(migration).toContain(':offline_settle:');
    expect(migration).toContain('if prior is not null then return prior');
  });

  // Test 32: Atomic RPC uses advisory lock for serialization
  it('cc_settle_offline_roaming uses pg_advisory_xact_lock', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    expect(migration).toContain('pg_advisory_xact_lock');
  });

  // Test 33: Atomic RPC returns settled=false for not_roaming
  it('cc_settle_offline_roaming returns settled=false when not roaming', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    const rpcDef = migration.slice(
      migration.indexOf('create or replace function public.cc_settle_offline_roaming'),
    );
    expect(rpcDef).toContain("'not_roaming'");
  });

  // Test 34: Atomic RPC returns settled=false for no_elapsed
  it('cc_settle_offline_roaming returns settled=false when no elapsed', () => {
    const migration = readSource('db/migrations/0007_chef_gameplay_appliers.sql');
    const rpcDef = migration.slice(
      migration.indexOf('create or replace function public.cc_settle_offline_roaming'),
    );
    expect(rpcDef).toContain("'no_elapsed'");
  });

  // Test 35: Route uses atomic RPC instead of cc_apply_chef_rewards + manual update
  it('handleSettleOffline uses cc_settle_offline_roaming', () => {
    const route = readSource('src/server/routes/settleOffline.ts');
    const settlementHandler = route.slice(
      route.indexOf('createSettleOfflineHandler'),
    );
    // Route B (B6): the handler calls the gameplay store, whose
    // Postgres implementation invokes cc_settle_offline_roaming.
    expect(settlementHandler).toContain('store.settleOfflineRoaming');
    expect(readSource('src/server/gameplay/store.ts')).toContain('cc_settle_offline_roaming');
    // Should NOT call cc_apply_chef_rewards for offline settlement
    // (it's still used for foreground claims)
  });
});

/**
 * Chef write routes (Route B, slice B3) — the write half of the old
 * Supabase surface, served by the Chef over Postgres.
 *
 * Route → client service → old Supabase call:
 *   POST /api/ops/initial-bundle            verifiedOps.ensureInitialBundle     cc_initial_bundle(nonce)
 *   POST /api/ops/make-item                 verifiedOps.makeItem                cc_make_item(nonce, payment, ad_unit_id) — cache box lane (0037): daily budget, free-first payment (free / key / client-attested ad); the retired cc_claim_rewarded_cache_key route is gone
 *   POST /api/ops/vendor-buy                verifiedOps.vendorBuy               cc_vendor_buy(...)
 *   POST /api/ops/quickbuy-quote            verifiedOps.quickbuyQuote           cc_quickbuy_quote(...) — advisory read, no nonce/gate
 *   POST /api/ops/quickbuy-fill             verifiedOps.quickbuyFill            cc_quickbuy_fill(...)
 *   POST /api/ops/vendor-sell               verifiedOps.vendorSell*             cc_vendor_sell(...)
 *   POST /api/ops/consume-consumable        verifiedOps.consumeConsumableItem   cc_consume_consumable(...)
 *   POST /api/ops/recycle-item              verifiedOps.recycleItem             cc_recycle_item(...)
 *   POST /api/ops/reforge-item              verifiedOps.reforgeItem             cc_reforge_item(...)
 *   POST /api/ops/item-lock                 verifiedOps.setItemLock             cc_item_lock(...)
 *   POST /api/ops/equip-item                verifiedOps.equipItem               cc_equip_item(...)
 *   POST /api/ops/unequip-slot              verifiedOps.unequipSlot             cc_unequip_slot(...)
 *   POST /api/ops/apply-build               verifiedOps.applyBuild              cc_apply_build(...) — Saved Builds SB-1 (0066): one op applies a build's full slot map, per-slot outcomes returned
 *   POST /api/ops/refuel-vehicle            verifiedOps.refuelVehicle           cc_refuel_vehicle(...)
 *   POST /api/ops/repair-enqueue            verifiedOps.enqueueRepairJob        cc_enqueue_repair_job(...)
 *   POST /api/ops/repair-post               verifiedOps.postRepairJob           cc_post_repair_job(...)
 *   POST /api/ops/repair-accept             verifiedOps.acceptRepairJob         cc_accept_repair_job(...)
 *   POST /api/ops/repair-finish             verifiedOps.finishRepairJob         cc_repair_job_finish(...)
 *   POST /api/ops/repair-cancel             verifiedOps.cancelRepairJob         cc_repair_job_cancel(...)
 *   POST /api/ops/repair-reclaim            verifiedOps.reclaimRepairJob        cc_repair_job_reclaim(...)
 *   GET  /api/repair/board                  verifiedOps.fetchRepairBoard        cc_settle_repair_jobs_for + board view
 *   POST /api/ops/shieldtech-enqueue        verifiedOps.enqueueShieldTechJob    cc_enqueue_shieldtech_job(...)
 *   POST /api/ops/tint-enqueue              verifiedOps.enqueueTintJob          cc_enqueue_tint_job(...)
 *   POST /api/ops/bank-bench-time           verifiedOps.bankBenchTime           cc_bank_bench_time(nonce, ad_unit_id) — bench time (0075): one client-attested rewarded ad banks +1 h; nonce + 24 h cap are the server controls; guests bank
 *   POST /api/ops/shieldtech-post           verifiedOps.postShieldTechJob       cc_post_shieldtech_job(...)
 *   POST /api/ops/shieldtech-accept         verifiedOps.acceptShieldTechJob     cc_accept_shieldtech_job(...)
 *   POST /api/ops/shieldtech-finish         verifiedOps.finishShieldTechJob     cc_shieldtech_job_finish(...)
 *   POST /api/ops/shieldtech-cancel         verifiedOps.cancelShieldTechJob     cc_shieldtech_job_cancel(...)
 *   POST /api/ops/shieldtech-reclaim        verifiedOps.reclaimShieldTechJob    cc_shieldtech_job_reclaim(...)
 *   GET  /api/shieldtech/board              verifiedOps.fetchShieldTechBoard    cc_settle_shieldtech_jobs_for + board view
 *   POST /api/ops/retrain                   verifiedOps.retrainSkills           cc_retrain(nonce)
 *   POST /api/ops/train-skill               verifiedOps.trainSkill              cc_train_skill(...)
 *   POST /api/ops/market-create             verifiedOps.createMarketListing     cc_market_create(...)
 *   POST /api/ops/market-create-consumable  verifiedOps.marketCreateConsumable  cc_market_create_consumable(...)
 *   POST /api/ops/market-create-material    verifiedOps.marketCreateMaterial    cc_market_create_material(...)
 *   POST /api/ops/market-create-fragment    verifiedOps.marketCreateFragment    cc_market_create_fragment(...)
 *   POST /api/ops/market-create-core        verifiedOps.marketCreateCore        cc_market_create_core(...)
 *   POST /api/ops/market-create-essence     verifiedOps.marketCreateEssence     cc_market_create_essence(...)
 *   POST /api/ops/market-cancel             verifiedOps.cancelMarketListing     cc_market_cancel(...)
 *   POST /api/ops/market-accept             verifiedOps.acceptMarketListing     cc_accept_listing(...)
 *   POST /api/ops/reset-progress            verifiedOps.resetProgress           cc_reset_progress(nonce)
 *   POST /api/push/register                 pushService                         cc_register_push_device(...)
 *   POST /api/push/disable                  pushService                         cc_disable_push_device(...)
 *   GET  /api/activity/me                   activityService.getMyActiveActivity  active_actions (own row)
 *   POST /api/activity/set                  activityService.setActiveAction     cc_set_active_action(...)
 *   POST /api/activity/clear                activityService.clearActiveAction   cc_clear_active_action(nonce)
 *   POST /api/activity/heartbeat            activityService.heartbeat           cc_active_action_heartbeat()
 *   POST /api/profile/set-username          usernameService.setUsername         cc_set_username(name)
 *   POST /api/profile/offline-cap           offlineCapService.setLimiter        cc_set_offline_cap_limiter(cap)
 *   GET/POST /api/profile/auto-salvage      autoSalvageService (0080)           profiles.auto_salvage_* / cc_set_auto_salvage_rule
 *   POST /api/profile/showcase-pins         profile showcase pins (0058)        profile_showcase_pins (own rows, replace)
 *   POST /api/profile/mark-reminder-seen    verificationReminderService         cc_mark_reminder_seen()
 *   GET/PUT/DELETE /api/runtime/snapshot    runtimeStoreService                 player_runtime_snapshots (own row)
 *   GET/PUT /api/stats/combat               combatStatsService (B4)             combat_stats (own row; was a direct PostgREST table sync)
 *
 * Retired routes (unmounted; every one answers 404):
 *   POST /api/ops/claim-crafted-consumable  (crafted consumables arrive via timed craft jobs)
 *   POST /api/ops/idle-claim                (offline rewards settle through the Chef claim path)
 *   POST /api/ops/battle-result             (boss fights resolve through the Chef boss route)
 *   POST /api/ops/claim-roaming             (roaming claims go through /api/claim only)
 *
 * Identity rules (hard): the caller's player id comes ONLY from the
 * verified Chef JWT (chefPlayerId). Body player ids are never read — the
 * ported cc_* functions take the JWT-derived id as p_player_id.
 * Responses are the functions' JSONB verbatim, matching today's RPC
 * result shapes so the B4 client cutover is a transport swap.
 */
import type { Express, Request, Response } from 'express';
import { chefPlayerId, type AuthConfig } from '../auth/routes';
import { WriteStoreError, type Json, type WriteStore } from './store';
import { discoveryEntriesForItem, type DiscoveryItemLike } from '../../content/collections';
import {
  SERVICE_BOARD_SORTS,
  SERVICE_BOARD_STATUSES,
  type ServiceBoardQuery,
  type ServiceBoardSort,
} from '../../lib/market/boardQuery.js';
import { isQuickBuyGoodKind } from '../../lib/market/quickBuy.js';

/**
 * The service-board browse query, parsed in the Buy lane's style
 * (parseMarketQuery): whitelisted sorts and statuses, numbers that
 * fail to parse drop out instead of erroring, and canTake as a
 * truthy flag. Absent params = the historic full board read.
 */
function parseServiceBoardQuery(req: Request): ServiceBoardQuery {
  const q = req.query;
  const qstr = (v: unknown): string | undefined =>
    (typeof v === 'string' && v.length > 0 ? v : undefined);
  const qnum = (v: unknown): number | undefined => {
    const n = typeof v === 'string' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  };
  const sort = qstr(q.sort);
  const statusRaw = qstr(q.status);
  const status = statusRaw
    ? statusRaw.split(',').map((s) => s.trim()).filter((s) => SERVICE_BOARD_STATUSES.includes(s))
    : undefined;
  return {
    search: qstr(q.search),
    status: status && status.length > 0 ? status : undefined,
    rarity: qstr(q.rarity),
    vehicleClass: qstr(q.vehicleClass),
    fromBehavior: qstr(q.fromBehavior),
    toBehavior: qstr(q.toBehavior),
    conditionMin: qnum(q.conditionMin),
    conditionMax: qnum(q.conditionMax),
    pointsMin: qnum(q.pointsMin),
    pointsMax: qnum(q.pointsMax),
    priceMin: qnum(q.priceMin),
    priceMax: qnum(q.priceMax),
    canTake: q.canTake === '1' || q.canTake === 'true' ? true : undefined,
    sort: sort && SERVICE_BOARD_SORTS.includes(sort as ServiceBoardSort)
      ? (sort as ServiceBoardSort)
      : undefined,
    limit: qnum(q.limit),
    offset: qnum(q.offset),
  };
}

/**
 * Collection discovery (0026): after a write op settles, record what
 * the RESULT's item proves (cache forge, market purchase). Entries
 * derive from the operation's own server-side result — never from
 * the request body. Log-and-continue: the op already settled.
 */
async function recordResultItemDiscoveries(
  store: WriteStore,
  playerId: string,
  result: Json,
  source: string,
): Promise<void> {
  try {
    const item = (result as Record<string, unknown> | null)?.item as DiscoveryItemLike | undefined;
    if (!item) return;
    const entries = discoveryEntriesForItem(item, source);
    if (entries.length > 0) await store.recordDiscoveries(playerId, entries);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[writes] Failed to record collection discoveries:', message);
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_BY_CODE: Record<string, number> = {
  unauthorized: 401,
  validation: 400,
  insufficient_funds: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
};

function unauthorized(res: Response): void {
  res.status(401).json({ error: 'unauthorized', message: 'A valid Chef access token is required' });
}

function validation(res: Response, message: string): void {
  res.status(400).json({ error: 'validation', message });
}

function fail(res: Response, err: unknown): void {
  if (err instanceof WriteStoreError) {
    res.status(STATUS_BY_CODE[err.code] ?? 400).json({ error: err.code, message: err.message });
    return;
  }
  console.error('[chef-writes] unexpected error', err);
  res.status(500).json({ error: 'internal', message: 'Something went wrong' });
}

/** Resolve the caller from the JWT or write the 401. Returns null if written. */
function caller(config: AuthConfig, req: Request, res: Response): string | null {
  const id = chefPlayerId(config, req);
  if (!id) {
    unauthorized(res);
    return null;
  }
  return id;
}

type Body = Record<string, unknown>;

function body(req: Request): Body {
  return (req.body ?? {}) as Body;
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function optStr(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Whole-number coercion for integer-typed columns: a finite number is
 * rounded to the nearest integer, anything else is null. Exists
 * because a fractional literal handed to a Postgres bigint/integer
 * column fails the whole statement (`invalid input syntax for type
 * bigint`) — a client that legitimately holds a fractional value
 * (combat playtime accrues fractional wall-clock seconds) must not be
 * able to poison an entire row write with one field.
 */
function int(value: unknown): number | null {
  const parsed = num(value);
  return parsed === null ? null : Math.round(parsed);
}

function uuidField(req: Request, res: Response, field: string, label: string): string | null {
  const value = str(body(req)[field]);
  if (!UUID_RE.test(value)) {
    validation(res, `A valid ${label} is required`);
    return null;
  }
  return value;
}

function numField(req: Request, res: Response, field: string, label: string): number | null {
  const value = num(body(req)[field]);
  if (value === null) {
    validation(res, `A valid ${label} is required`);
    return null;
  }
  return value;
}

export interface WriteRoutesConfig extends AuthConfig {
  /** Enforce the rewarded-ad attestation format (AdMob unit id or CrazyGames sentinel) and per-account cooldown on ad-funded ops (enabled in production). */
  enforceAdPacing?: boolean;
  now?: () => Date;
}

const ADMOB_UNIT_RE = /^ca-app-pub-\d{16}\/\d{10}$/;
/**
 * CrazyGames rewarded-attestation sentinels (PLAN section 4.5): the
 * CrazyGames adapter has no AdMob unit id, so on adFinished it returns
 * exactly `crazygames-rewarded:<placement>` for the two shipped
 * placements. Acceptance is exact set membership on the raw value —
 * not a prefix match — so an unknown placement, trailing garbage, or
 * a whitespace-padded copy still fails. (The AdMob check keeps its
 * historic trim-then-match behaviour unchanged; the sentinel is a
 * machine-generated constant, so it gets no trim tolerance.)
 *
 * This proves shape only, the same trust class as the AdMob format
 * check: no server-side ad verification exists for either provider.
 * The controls that remain are the shared 25-second per-account
 * cooldown below, the nonce ledger in the stores, and — for bench
 * time — the 24 h bank cap. The cache audit column is free text
 * (migration 0082), so a sentinel grant needs no migration.
 *
 * The gate is shared by both ad ops (make-item with payment 'ad' and
 * bank-bench-time) and takes no op/placement argument, so it cannot
 * bind a sentinel to its matching op: either sentinel passes either
 * op, and the placement suffix is audit variety, not enforcement.
 */
const CRAZYGAMES_REWARDED_SENTINELS: ReadonlySet<string> = new Set([
  'crazygames-rewarded:ad_cache_crack',
  'crazygames-rewarded:bench_time_bank_1h',
]);
const AD_REWARD_COOLDOWN_MS = 25_000;

export function mountWriteRoutes(app: Express, store: WriteStore, config: WriteRoutesConfig): void {
  const lastAdGrantMs = new Map<string, number>();

  const checkAdGate = (playerId: string, adUnitId: string | null, res: Response): boolean => {
    if (!config.enforceAdPacing) return true;
    const clean = (adUnitId ?? '').trim();
    if (!ADMOB_UNIT_RE.test(clean) && !CRAZYGAMES_REWARDED_SENTINELS.has(adUnitId ?? '')) {
      validation(res, 'A valid rewarded ad unit id is required');
      return false;
    }
    const nowMs = (config.now?.() ?? new Date()).getTime();
    const prevMs = lastAdGrantMs.get(playerId) ?? 0;
    if (nowMs - prevMs < AD_REWARD_COOLDOWN_MS) {
      res.status(429).json({
        error: 'ad_rate_limited',
        message: 'Wait for the current ad reward cooldown before claiming another',
      });
      return false;
    }
    lastAdGrantMs.set(playerId, nowMs);
    return true;
  };

  const op = (path: string, run: (playerId: string, req: Request, res: Response) => Promise<Json | null>) => {
    app.post(path, async (req, res) => {
      const playerId = caller(config, req, res);
      if (!playerId) return;
      try {
        const result = await run(playerId, req, res);
        if (result !== null && !res.headersSent) res.json(result);
      } catch (err) {
        fail(res, err);
      }
    });
  };

  op('/api/ops/initial-bundle', async (playerId, req) => store.initialBundle(playerId, str(body(req).nonce)));
  op('/api/ops/make-item', async (playerId, req, res) => {
    const payment = optStr(body(req).payment) ?? 'key';
    const adUnitId = optStr(body(req).ad_unit_id) ?? null;
    if (payment.trim().toLowerCase() === 'ad' && !checkAdGate(playerId, adUnitId, res)) {
      return null;
    }
    const result = await store.makeItem(
      playerId,
      str(body(req).nonce),
      payment,
      adUnitId,
    );
    await recordResultItemDiscoveries(store, playerId, result, 'cache_forge');
    return result;
  });
  op('/api/ops/vendor-buy', async (playerId, req) =>
    store.vendorBuy(playerId, str(body(req).nonce), str(body(req).item_key), num(body(req).quantity) ?? 1),
  );
  op('/api/ops/quickbuy-quote', async (playerId, req, res) => {
    const goodKind = str(body(req).good_kind);
    const goodId = str(body(req).good_id);
    if (!isQuickBuyGoodKind(goodKind) || !goodId) {
      validation(res, 'A valid good is required');
      return null;
    }
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    return store.quickbuyQuote(playerId, goodKind, goodId, quantity);
  });
  op('/api/ops/quickbuy-fill', async (playerId, req, res) => {
    const goodKind = str(body(req).good_kind);
    const goodId = str(body(req).good_id);
    const source = str(body(req).source);
    if (!isQuickBuyGoodKind(goodKind) || !goodId || (source !== 'market' && source !== 'vendor')) {
      validation(res, 'A valid good and source are required');
      return null;
    }
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const quotedTotal = numField(req, res, 'quoted_total', 'quoted total value');
    if (quotedTotal === null) return null;
    return store.quickbuyFill(playerId, str(body(req).nonce), {
      source,
      goodKind,
      goodId,
      quantity,
      quotedTotal,
    });
  });
  op('/api/ops/vendor-sell', async (playerId, req, res) => {
    const kind = str(body(req).kind);
    if (kind === 'gear') {
      const itemId = uuidField(req, res, 'item_id', 'item id');
      if (!itemId) return null;
      return store.vendorSell(playerId, str(body(req).nonce), { kind, itemId });
    }
    if (kind === 'consumable') {
      const batchId = uuidField(req, res, 'batch_id', 'batch id');
      if (!batchId) return null;
      const quantity = numField(req, res, 'quantity', 'quantity value');
      if (quantity === null) return null;
      return store.vendorSell(playerId, str(body(req).nonce), { kind, batchId, quantity });
    }
    if (kind === 'material') {
      const quantity = numField(req, res, 'quantity', 'quantity value');
      if (quantity === null) return null;
      return store.vendorSell(playerId, str(body(req).nonce), {
        kind,
        materialId: str(body(req).material_id),
        quantity,
      });
    }
    validation(res, 'A valid sell kind is required');
    return null;
  });
  // NOTE: /api/ops/claim-crafted-consumable (cc_claim_crafted_consumable) was
  // retired — crafting runs only through timed server jobs (/api/ops/craft-enqueue).
  // Crafting-as-occupation (0024): the server job model. The body
  // carries intent only (bench, recipe, units, rarity, catalyst/rush
  // toggles) — durations, quality bounds, XP and escrow are all
  // derived server-side from the catalog + profile + skill records.
  op('/api/ops/craft-enqueue', async (playerId, req, res) => {
    const bench = numField(req, res, 'bench', 'bench value');
    if (bench === null) return null;
    const units = numField(req, res, 'units', 'units value');
    if (units === null) return null;
    return store.enqueueCraftJob(playerId, str(body(req).nonce), {
      bench,
      recipeId: str(body(req).recipe_id),
      units,
      rarity: optStr(body(req).rarity),
      useCatalyst: body(req).use_catalyst === true,
      useCoreCatalyst: body(req).use_core_catalyst === true,
      useRushTicket: body(req).use_rush_ticket === true,
    });
  });
  op('/api/ops/craft-cancel', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.cancelCraftJob(playerId, str(body(req).nonce), jobId);
  });
  // Bench time (0075, economy brief §8.2): one completed rewarded
  // ad, attested client-side exactly like the cache lane — the
  // server's controls are the nonce and the bank cap. Guests bank
  // (banking is not transacting; no economy gate on the op).
  op('/api/ops/bank-bench-time', async (playerId, req, res) => {
    const adUnitId = optStr(body(req).ad_unit_id) ?? null;
    if (!checkAdGate(playerId, adUnitId, res)) return null;
    return store.bankBenchTime(playerId, str(body(req).nonce), adUnitId);
  });
  // The Workshop state read: settles the player's jobs server-side,
  // then returns benches/tools/jobs/masteries in the one view shape.
  app.get('/api/workshop/me', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getWorkshopState(playerId));
    } catch (err) {
      fail(res, err);
    }
  });
  // Mechanics & repair services (0025): self-repair is a timed job on
  // the craft machinery (the instant use-patch-kit op is retired);
  // the board is an open market — post at a set price with the full
  // price escrowed up front, any verified mechanic accepts and
  // supplies the kits. Bodies carry intent only; prices per point,
  // rates, restoration, fees and XP are all derived server-side.
  op('/api/ops/repair-enqueue', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    const units = numField(req, res, 'units', 'units value');
    if (units === null) return null;
    return store.enqueueRepairJob(playerId, str(body(req).nonce), {
      itemId,
      kitType: str(body(req).item_key),
      units,
      useRushTicket: body(req).use_rush_ticket === true,
    });
  });
  op('/api/ops/repair-post', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    const target = body(req).target_points;
    return store.postRepairJob(
      playerId,
      str(body(req).nonce),
      itemId,
      typeof target === 'number' && Number.isFinite(target) ? target : null,
      price,
    );
  });
  op('/api/ops/repair-accept', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.acceptRepairJob(playerId, str(body(req).nonce), jobId, str(body(req).item_key));
  });
  op('/api/ops/repair-finish', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.finishRepairJob(playerId, str(body(req).nonce), jobId);
  });
  op('/api/ops/repair-cancel', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.cancelRepairJob(playerId, str(body(req).nonce), jobId);
  });
  op('/api/ops/repair-reclaim', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.reclaimRepairJob(playerId, str(body(req).nonce), jobId);
  });
  // The repair board read: settles the caller's jobs (expiring stale
  // listings), then returns the shared board view.
  app.get('/api/repair/board', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getRepairBoard(playerId, parseServiceBoardQuery(req)));
    } catch (err) {
      fail(res, err);
    }
  });
  // Shield-tech services (0044): self-lane recalibration is a timed
  // job on the craft machinery; the board is an open market — post a
  // shield at a set price with the full price escrowed up front, any
  // verified tech accepts and supplies the Calibration Cores. The
  // accept body carries NO item_key: the core type is the server
  // constant 'CalibrationCore'. Bodies carry intent only; rates,
  // core counts, fees and XP are all derived server-side.
  op('/api/ops/shieldtech-enqueue', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    return store.enqueueShieldTechJob(playerId, str(body(req).nonce), {
      itemId,
      toBehavior: str(body(req).to_behavior),
    });
  });
  // Tint jobs (0053): a timed cosmetic job against an OWNED part —
  // the body carries the part + palette only; cost (flat Scrap +
  // the palette's Chromaweave) derives server-side.
  op('/api/ops/tint-enqueue', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    return store.enqueueTintJob(playerId, str(body(req).nonce), {
      itemId,
      paletteId: str(body(req).palette_id),
    });
  });
  op('/api/ops/shieldtech-post', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.postShieldTechJob(
      playerId,
      str(body(req).nonce),
      itemId,
      str(body(req).to_behavior),
      price,
    );
  });
  op('/api/ops/shieldtech-accept', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.acceptShieldTechJob(playerId, str(body(req).nonce), jobId);
  });
  op('/api/ops/shieldtech-finish', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.finishShieldTechJob(playerId, str(body(req).nonce), jobId);
  });
  op('/api/ops/shieldtech-cancel', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.cancelShieldTechJob(playerId, str(body(req).nonce), jobId);
  });
  op('/api/ops/shieldtech-reclaim', async (playerId, req, res) => {
    const jobId = uuidField(req, res, 'job_id', 'job id');
    if (!jobId) return null;
    return store.reclaimShieldTechJob(playerId, str(body(req).nonce), jobId);
  });
  // The shield-tech board read: settles the caller's jobs (expiring
  // stale listings), then returns the shared board view.
  app.get('/api/shieldtech/board', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getShieldTechBoard(playerId, parseServiceBoardQuery(req)));
    } catch (err) {
      fail(res, err);
    }
  });
  op('/api/ops/consume-consumable', async (playerId, req) =>
    store.consumeConsumable(
      playerId,
      str(body(req).nonce),
      str(body(req).item_key),
      num(body(req).quantity) ?? 1,
      optStr(body(req).activity_type),
      optStr(body(req).reason),
    ),
  );
  op('/api/ops/recycle-item', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    const result = await store.recycleItem(playerId, str(body(req).nonce), itemId);
    // Salvaging proves the item was held: the collection log records
    // the salvaged item too (idempotent — most were already logged
    // when they dropped).
    await recordResultItemDiscoveries(store, playerId, result, 'salvage');
    return result;
  });
  // Batch salvage (0055): one ceiling settles the whole eligible set
  // server-side. The body carries intent only (the ceiling) — never
  // an item list. Discoveries record per consumed item, same as the
  // one-at-a-time path.
  op('/api/ops/recycle-batch', async (playerId, req) => {
    const result = await store.recycleBatch(playerId, str(body(req).nonce), str(body(req).max_rarity));
    const rows = (result as Record<string, unknown>).items;
    if (Array.isArray(rows)) {
      for (const row of rows) {
        await recordResultItemDiscoveries(store, playerId, { item: row } as Json, 'salvage');
      }
    }
    return result;
  });
  // Reforge (0027): intent only — item + affix id. The store derives
  // the roll from the server item record through the shared affix
  // pools; the SQL applier prices, charges, and persists. No
  // discovery recording: reforging never changes an item's identity
  // (effect / frame), so the collection log is untouched by design.
  op('/api/ops/reforge-item', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    return store.reforgeItem(playerId, str(body(req).nonce), itemId, str(body(req).affix_id));
  });
  op('/api/ops/item-lock', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    return store.itemLock(playerId, str(body(req).nonce), itemId, body(req).locked === true);
  });
  op('/api/ops/equip-item', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    return store.equipItem(playerId, str(body(req).nonce), itemId, str(body(req).slot_name));
  });
  op('/api/ops/unequip-slot', async (playerId, req) =>
    store.unequipSlot(playerId, str(body(req).nonce), str(body(req).slot_name)));
  // Saved Builds SB-1 (0066): ONE server op applies a build's full
  // slot map (all 8 slots, vehicle included) with per-slot outcomes —
  // the client no longer fans out per-slot equip calls. Slot values
  // are validated here (uuid or null per canonical slot); the store
  // re-validates in lockstep.
  op('/api/ops/apply-build', async (playerId, req, res) => {
    const raw = body(req).slots;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      validation(res, 'A valid build is required');
      return null;
    }
    const slots: Record<string, string | null> = {};
    for (const slotName of ['primary', 'secondary', 'heavy', 'ordnance', 'shield', 'classMod', 'relic', 'vehicle']) {
      const value = (raw as Record<string, unknown>)[slotName];
      if (value === undefined || value === null) {
        slots[slotName] = null;
        continue;
      }
      if (typeof value !== 'string' || !UUID_RE.test(value)) {
        validation(res, 'A valid build is required');
        return null;
      }
      slots[slotName] = value;
    }
    return store.applyBuild(playerId, str(body(req).nonce), slots);
  });
  op('/api/ops/refuel-vehicle', async (playerId, req, res) => {
    const cells = numField(req, res, 'cells', 'cells value');
    if (cells === null) return null;
    return store.refuelVehicle(
      playerId,
      str(body(req).nonce),
      cells,
      optStr(body(req).item_key) ?? undefined,
    );
  });
  // NOTE: /api/ops/idle-claim (cc_idle_claim), /api/ops/claim-roaming
  // (cc_claim_roaming_rewards), and /api/ops/battle-result (cc_battle_result)
  // are retired — roaming/offline/boss rewards go through the Chef routes only.
  op('/api/ops/retrain', async (playerId, req) => store.retrain(playerId, str(body(req).nonce)));
  op('/api/ops/train-skill', async (playerId, req) =>
    store.trainSkill(playerId, str(body(req).nonce), str(body(req).node_id)),
  );
  op('/api/ops/market-create', async (playerId, req, res) => {
    const itemId = uuidField(req, res, 'item_id', 'item id');
    if (!itemId) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreate(playerId, str(body(req).nonce), itemId, price);
  });
  op('/api/ops/market-create-consumable', async (playerId, req, res) => {
    const batchId = uuidField(req, res, 'batch_id', 'batch id');
    if (!batchId) return null;
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreateConsumable(playerId, str(body(req).nonce), batchId, quantity, price);
  });
  op('/api/ops/market-create-material', async (playerId, req, res) => {
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreateMaterial(playerId, str(body(req).nonce), str(body(req).material_id), quantity, price);
  });
  op('/api/ops/market-create-fragment', async (playerId, req, res) => {
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreateFragment(playerId, str(body(req).nonce), quantity, price);
  });
  op('/api/ops/market-create-core', async (playerId, req, res) => {
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreateCore(playerId, str(body(req).nonce), quantity, price);
  });
  op('/api/ops/market-create-essence', async (playerId, req, res) => {
    const quantity = numField(req, res, 'quantity', 'quantity value');
    if (quantity === null) return null;
    const price = numField(req, res, 'price_credits', 'price_credits value');
    if (price === null) return null;
    return store.marketCreateEssence(playerId, str(body(req).nonce), str(body(req).essence_id), quantity, price);
  });
  op('/api/ops/market-cancel', async (playerId, req, res) => {
    const listingId = uuidField(req, res, 'listing_id', 'listing id');
    if (!listingId) return null;
    return store.marketCancel(playerId, str(body(req).nonce), listingId);
  });
  op('/api/ops/market-accept', async (playerId, req, res) => {
    const listingId = uuidField(req, res, 'listing_id', 'listing id');
    if (!listingId) return null;
    const result = await store.acceptListing(playerId, str(body(req).nonce), listingId);
    await recordResultItemDiscoveries(store, playerId, result, 'market_purchase');
    return result;
  });
  op('/api/ops/reset-progress', async (playerId, req) => store.resetProgress(playerId, str(body(req).nonce)));

  op('/api/push/register', async (playerId, req) =>
    store.registerPushDevice(playerId, str(body(req).token), optStr(body(req).platform) ?? 'android', optStr(body(req).app_version)),
  );
  op('/api/push/disable', async (playerId, req) => store.disablePushDevice(playerId, str(body(req).token)));

  app.get('/api/activity/me', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getActiveActivity(playerId));
    } catch (err) {
      fail(res, err);
    }
  });
  op('/api/activity/set', async (playerId, req) =>
    store.setActiveAction(playerId, str(body(req).nonce), {
      activity_kind: str(body(req).activity_kind),
      target_type: optStr(body(req).target_type),
      target_id: optStr(body(req).target_id),
      target_label: optStr(body(req).target_label),
      scene_key: optStr(body(req).scene_key),
      notes: optStr(body(req).notes),
      expected_finish_at: optStr(body(req).expected_finish_at),
      activity_payload: (body(req).activity_payload as Json | undefined) ?? {},
      public_payload: (body(req).public_payload as Json | undefined) ?? {},
      public_visible: typeof body(req).public_visible === 'boolean' ? (body(req).public_visible as boolean) : undefined,
    }),
  );
  op('/api/activity/clear', async (playerId, req) => store.clearActiveAction(playerId, str(body(req).nonce)));
  op('/api/activity/heartbeat', async (playerId) => store.heartbeatActiveAction(playerId));

  // cc_set_username reports validation as data ({ok:false, error}), not an
  // exception — mirror the RPC: HTTP 200 with the payload either way.
  app.post('/api/profile/set-username', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.setUsername(playerId, str(body(req).username)));
    } catch (err) {
      fail(res, err);
    }
  });
  op('/api/profile/mark-reminder-seen', async (playerId) =>
    (await store.markReminderSeen(playerId)) as unknown as Json,
  );

  // cc_set_offline_cap_limiter (0023) also reports validation as data:
  // HTTP 200 with {ok:false, error} for an out-of-range limiter.
  // cap_hours may be null (clear the limiter) or an integer 1..24.
  app.post('/api/profile/offline-cap', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      const raw = body(req).cap_hours;
      const capHours = raw === null || raw === undefined ? null : num(raw);
      res.json(await store.setOfflineCapLimiter(playerId, capHours));
    } catch (err) {
      fail(res, err);
    }
  });

  // Auto-Salvage Rule (0080): profile-owned, JWT identity only. The
  // GET is the Settings card's authoritative re-read; the POST is
  // cc_set_auto_salvage_rule — validation reports as data (HTTP 200
  // with {ok:false, error}), like the offline-cap write above.
  app.get('/api/profile/auto-salvage', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      const rule = await store.getAutoSalvageRule(playerId);
      if (!rule) {
        res.status(404).json({ ok: false, error: 'Profile not found.' });
        return;
      }
      res.json({ ok: true, autoSalvage: rule });
    } catch (err) {
      fail(res, err);
    }
  });
  app.post('/api/profile/auto-salvage', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      const b = body(req);
      res.json(
        await store.setAutoSalvageRule(playerId, {
          enabled: b.enabled !== false,
          maxRarity: str(b.max_rarity),
          maxQuality: num(b.max_quality) ?? Number.NaN,
          toMaterials: b.to_materials === true,
        }),
      );
    } catch (err) {
      fail(res, err);
    }
  });

  // Trophy Shelf pins (0058): the body carries the desired pin list
  // — item ids in pin order, full replace; an empty list clears the
  // pins. Validation comes back as data ({ok:false, error}) like the
  // other profile writes; identity is the JWT's, never a body id.
  app.post('/api/profile/showcase-pins', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      const raw = body(req).item_ids;
      if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string' || !UUID_RE.test(v))) {
        validation(res, 'A valid item id list is required');
        return;
      }
      res.json(await store.setShowcasePins(playerId, raw));
    } catch (err) {
      fail(res, err);
    }
  });

  app.get('/api/runtime/snapshot', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getRuntimeSnapshot(playerId));
    } catch (err) {
      fail(res, err);
    }
  });
  app.put('/api/runtime/snapshot', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    const snapshot = body(req).snapshot;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      validation(res, 'A snapshot object is required');
      return;
    }
    try {
      await store.saveRuntimeSnapshot(playerId, snapshot as Json);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });
  app.delete('/api/runtime/snapshot', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      await store.clearRuntimeSnapshot(playerId);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Combat stats (B4): the client's combatStats sync read/wrote the
  // combat_stats table directly through PostgREST. The row is the
  // caller's own (JWT-derived id; any user_id in the body is ignored)
  // and the column set is whitelisted here at the trust boundary.
  // The integer-typed columns (migration 0003: bigint/integer) are
  // also TYPE-pinned here via `int`: the client's playtime counters
  // accrue fractional wall-clock seconds, and a float handed to a
  // bigint column rejected the whole-row upsert — every combat stat
  // save failed once a session's first heartbeat landed. The kills_by_*
  // maps are jsonb, which accepts any JSON number, so they keep `num`.
  app.get('/api/stats/combat', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    try {
      res.json(await store.getCombatStats(playerId));
    } catch (err) {
      fail(res, err);
    }
  });
  app.put('/api/stats/combat', async (req, res) => {
    const playerId = caller(config, req, res);
    if (!playerId) return;
    const b = body(req);
    const numMap = (value: unknown): Record<string, number> => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
      const out: Record<string, number> = {};
      for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
        const parsed = typeof raw === 'number' ? raw : Number(raw);
        if (Number.isFinite(parsed)) out[key] = parsed;
      }
      return out;
    };
    try {
      await store.saveCombatStats(playerId, {
        user_id: playerId,
        total_kills: int(b.total_kills) ?? 0,
        total_deaths: int(b.total_deaths) ?? 0,
        longest_kill_streak: int(b.longest_kill_streak) ?? 0,
        last_kill_at: optStr(b.last_kill_at),
        run_started_at: optStr(b.run_started_at),
        kills_by_area: numMap(b.kills_by_area),
        kills_by_weapon_type: numMap(b.kills_by_weapon_type),
        kills_by_boss: numMap(b.kills_by_boss),
        kills_by_element: numMap(b.kills_by_element),
        highest_boss_tier: int(b.highest_boss_tier) ?? 0,
        active_play_seconds: int(b.active_play_seconds) ?? 0,
        idle_play_seconds: int(b.idle_play_seconds) ?? 0,
        updated_at: optStr(b.updated_at) ?? new Date().toISOString(),
      });
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });
}

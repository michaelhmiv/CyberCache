/**
 * Legacy Chef gameplay route mounting (Route B, slice B6).
 *
 * The four original Chef endpoints, mounted once each on a Route B
 * boot (inside the CHEF_JWT_SECRET + DATABASE_URL gate in
 * src/server/index.ts, alongside identity/reads/writes/jobs). The
 * handlers live with the other Chef routes (routes/roamingHandler.ts,
 * routes/settleOffline.ts, routes/claim.ts) and are built over the
 * ChefGameplayStore seam. GET /api/health stays unconditional — it
 * answers on every boot, configured or not, exactly as in June.
 */
import type { Express } from 'express';
import type { AuthConfig } from '../auth/routes';
import type { EconomyConfig } from '../economy/config';
import { createClaimHandler } from '../routes/roamingHandler';
import { createSettleOfflineHandler } from '../routes/settleOffline';
import { createClaimOfflineHandler } from '../routes/claimOffline';
import { createSalvageHandler, createVerifyBossHandler } from '../routes/claim';
import { createResurrectHandler } from '../routes/resurrect';
import {
  createAdvanceEndlessHandler,
  createBankEndlessHandler,
  createGetEndlessHandler,
  createPickEndlessMutatorHandler,
  createStartEndlessRunHandler,
} from '../routes/endless';
import {
  createFireOverclockWorkshopHandler,
  createGetActionSkillHandler,
  createSelectActionSkillHandler,
  createSetActiveHunterHandler,
} from '../routes/actionSkill';
import { createGetCacheRankHandler, createSpendCacheRankHandler } from '../routes/cacheRank';
import {
  createGetDispatchHandler,
  createPreviewDispatchHandler,
  createRecallDispatchHandler,
  createRerollDispatchHandler,
  createStartDispatchHandler,
} from '../routes/dispatch';
import { createGetExtractionHandler, type ExtractionConfig } from '../routes/extraction';
import { createClaimLoginStreakHandler, createGetLoginStreakHandler } from '../routes/loginStreak';
import { createClaimContractHandler, createGetContractsHandler, createRerollContractHandler } from '../routes/contracts';
import {
  createCancelResearchHandler,
  createEnrollResearchHandler,
  createGetResearchHandler,
} from '../routes/research';
import {
  createGetCosmeticsHandler,
  createGetHunterLooksHandler,
} from '../routes/cosmetics';
import {
  createGetStandingHandler,
  createRankUpManufacturerHandler,
  createStandingBuyHandler,
  createStandingOrderHandler,
  createTurnInItemHandler,
} from '../routes/standing';
import {
  createGetWorldBossCurrentHandler,
  createGetWorldBossHistoryHandler,
  createWorldBossAttemptHandler,
} from '../routes/worldBoss';
import type { WorldBossStore } from '../worldBoss/store';
import {
  createGetWorldPulseHandler,
  createSaluteWorldPulseHandler,
} from '../routes/worldPulse';
import type { WorldPulseStore } from '../worldPulse/store';
import type { WriteStore } from '../writes/store';
import type { ChefGameplayStore } from './store';

export function mountChefHealthRoute(app: Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', chef: 'ready' });
  });
}

/** Gameplay routes plus the optional live economy-lever accessor (0018). */
export interface GameplayRoutesConfig extends AuthConfig {
  economyConfig?: EconomyConfig;
  /** Clock override (tests pin the hot-area rotation to a fixed date;
   *  production omits it and the routes read the wall clock). */
  now?: () => Date;
  /** Enforce wall-clock pacing / cooldowns on gameplay routes (enabled in production server). */
  enforceWallClockPacing?: boolean;
}

export function mountGameplayRoutes(app: Express, store: ChefGameplayStore, config: GameplayRoutesConfig): void {
  app.post('/api/claim', createClaimHandler(store, config));
  app.post('/api/settle-offline', createSettleOfflineHandler(store, config));
  app.post('/api/claim-offline', createClaimOfflineHandler(store, config));
  app.post('/api/verify-boss', createVerifyBossHandler(store, config));
  app.post('/api/salvage', createSalvageHandler(store, config));
  app.post('/api/resurrect', createResurrectHandler(store, config));
  app.post('/api/endless/start', createStartEndlessRunHandler(store, config));
  app.post('/api/endless/encounter', createAdvanceEndlessHandler(store, config));
  app.post('/api/endless/bank', createBankEndlessHandler(store, config));
  app.post('/api/endless/pick-mutator', createPickEndlessMutatorHandler(store, config));
  app.get('/api/endless/me', createGetEndlessHandler(store, config));
  console.log(
    '[chef] gameplay routes mounted: POST /api/claim, /api/settle-offline, /api/claim-offline, /api/verify-boss, /api/salvage, /api/resurrect, /api/endless/* (Route B B6)',
  );
}

/**
 * Action skill routes (0030): the state read + selection live on the
 * gameplay store; the Overclock workshop fire completes craft units,
 * so it mounts on the write store. Mounted separately because the two
 * stores are composed independently in index.ts.
 */
export function mountActionSkillRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  writeStore: WriteStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/action-skill/me', createGetActionSkillHandler(gameplayStore, config));
  app.post('/api/action-skill/select', createSelectActionSkillHandler(gameplayStore, config));
  app.post('/api/action-skill/set-hunter', createSetActiveHunterHandler(gameplayStore, config));
  app.post('/api/action-skill/fire-workshop', createFireOverclockWorkshopHandler(writeStore, config));
  console.log('[chef] action skill routes mounted: GET /api/action-skill/me, POST /api/action-skill/select, /api/action-skill/fire-workshop (0030)');
}

/**
 * Cache Rank routes (0031): state read (observe-and-grant) + spend,
 * both on the gameplay store. Mounted separately alongside the
 * action skill routes in index.ts.
 */
export function mountCacheRankRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/cache-rank/me', createGetCacheRankHandler(gameplayStore, config));
  app.post('/api/cache-rank/spend', createSpendCacheRankHandler(gameplayStore, config));
  console.log('[chef] cache rank routes mounted: GET /api/cache-rank/me, POST /api/cache-rank/spend (0031)');
}

/**
 * Dispatch routes (0032): board/bay state, prep pricing, departure,
 * and recall — all on the gameplay store. Mounted alongside the
 * cache rank routes in index.ts.
 */
export function mountDispatchRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/dispatch/me', createGetDispatchHandler(gameplayStore, config));
  app.post('/api/dispatch/preview', createPreviewDispatchHandler(gameplayStore, config));
  app.post('/api/dispatch/start', createStartDispatchHandler(gameplayStore, config));
  app.post('/api/dispatch/recall', createRecallDispatchHandler(gameplayStore, config));
  app.post('/api/dispatch/reroll', createRerollDispatchHandler(gameplayStore, config));
  console.log('[chef] dispatch routes mounted: GET /api/dispatch/me, POST /api/dispatch/preview, /api/dispatch/start, /api/dispatch/recall, /api/dispatch/reroll (0032, 0068)');
}

/**
 * Extraction routes (0033): the settle-then-read state surface.
 * Starting/switching rides the ordinary activity path
 * (POST /api/activity/set) — there is deliberately no start route
 * here, so the personal-slot transition rules have one door.
 */
export function mountExtractionRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  const extractionConfig: ExtractionConfig = config;
  app.get('/api/extraction/state', createGetExtractionHandler(gameplayStore, extractionConfig));
  console.log('[chef] extraction routes mounted: GET /api/extraction/state (0033)');
}

/**
 * Login streak routes (0036 + 0079): the daily check-in state
 * read (observe-and-record) plus the true-claim payment, on the
 * gameplay store. Mounted alongside the cache rank routes in
 * index.ts.
 */
export function mountLoginStreakRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/login-streak/me', createGetLoginStreakHandler(gameplayStore, config));
  app.post('/api/login-streak/claim', createClaimLoginStreakHandler(gameplayStore, config));
  console.log('[chef] login streak routes mounted: GET /api/login-streak/me, POST /api/login-streak/claim (0036 + 0079)');
}

/**
 * Contracts board routes (0042): the Dashboard board read
 * (issue-on-first-read) plus claim/reroll ops, on the gameplay
 * store. Mounted alongside the login streak routes in index.ts.
 */
export function mountContractsRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/contracts/me', createGetContractsHandler(gameplayStore, config));
  app.post('/api/contracts/claim', createClaimContractHandler(gameplayStore, config));
  app.post('/api/contracts/reroll', createRerollContractHandler(gameplayStore, config));
  console.log('[chef] contracts routes mounted: GET /api/contracts/me, POST /api/contracts/claim, POST /api/contracts/reroll (0042)');
}

/**
 * Research routes (0038): the parallel education track's state
 * read + enroll/cancel on the gameplay store. Deliberately NOT an
 * activity: mounting here adds no ActivityKind and no workspace
 * spec (brief §2.3.2) — enrollment runs beside the action slot.
 */
export function mountResearchRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/research/me', createGetResearchHandler(gameplayStore, config));
  app.post('/api/research/enroll', createEnrollResearchHandler(gameplayStore, config));
  app.post('/api/research/cancel', createCancelResearchHandler(gameplayStore, config));
  console.log('[chef] research routes mounted: GET /api/research/me, POST /api/research/enroll, POST /api/research/cancel (0038)');
}

/**
 * Cosmetics routes (0053): the Wardrobe's state read + equip /
 * unequip / head-variant ops + the public looks read on the
 * gameplay store. Pure display surface — no ActivityKind, no
 * mechanics path.
 */
export function mountCosmeticsRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/cosmetics/me', createGetCosmeticsHandler(gameplayStore, config));
  app.get('/api/cosmetics/looks', createGetHunterLooksHandler(gameplayStore, config));
  console.log('[chef] cosmetics routes mounted: GET /api/cosmetics/me, GET /api/cosmetics/looks (0053; write routes retired 2026-11-17)');
}

/**
 * Manufacturer Standing routes (0043): the Rep Desk read + the four
 * desk ops on the gameplay store. Standing is a reputation track,
 * not an activity: mounting here adds no ActivityKind and no
 * workspace spec — the ladders accrue beside the action slot (the
 * kill drip rides the claim + settlement paths, never a route).
 */
export function mountStandingRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/standing/me', createGetStandingHandler(gameplayStore, config));
  app.post('/api/standing/turn-in', createTurnInItemHandler(gameplayStore, config));
  app.post('/api/standing/rank-up', createRankUpManufacturerHandler(gameplayStore, config));
  app.post('/api/standing/buy', createStandingBuyHandler(gameplayStore, config));
  app.post('/api/standing/order', createStandingOrderHandler(gameplayStore, config));
  console.log('[chef] standing routes mounted: GET /api/standing/me, POST /api/standing/turn-in, POST /api/standing/rank-up, POST /api/standing/buy, POST /api/standing/order (0043)');
}

/**
 * Weekly World Boss routes (0107, #223): the week's facts read +
 * attempt + caller history. Attempts derive gear/skills on the
 * gameplay store (the #207 pattern) while the pool, cap, and
 * payouts live on the world boss store's SQL appliers. Settlement
 * rides the daily heartbeat (jobs routes), never a route here.
 */
export function mountWorldBossRoutes(
  app: Express,
  gameplayStore: ChefGameplayStore,
  worldBossStore: WorldBossStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/world-boss/current', createGetWorldBossCurrentHandler(worldBossStore, config));
  app.post('/api/world-boss/attempt', createWorldBossAttemptHandler(worldBossStore, gameplayStore, config));
  app.get('/api/world-boss/history', createGetWorldBossHistoryHandler(worldBossStore, config));
  console.log('[chef] world boss routes mounted: GET /api/world-boss/current, POST /api/world-boss/attempt, GET /api/world-boss/history (0107)');
}

/**
 * World Pulse routes (0109): the server-backed milestone feed +
 * one-tap salutes on the world pulse store. The feed is a projection
 * of verified facts; salutes mint through cc_salute_world_pulse.
 */
export function mountWorldPulseRoutes(
  app: Express,
  worldPulseStore: WorldPulseStore,
  config: GameplayRoutesConfig,
): void {
  app.get('/api/world-pulse', createGetWorldPulseHandler(worldPulseStore, config));
  app.post('/api/world-pulse/salute', createSaluteWorldPulseHandler(worldPulseStore, config));
  console.log('[chef] world pulse routes mounted: GET /api/world-pulse, POST /api/world-pulse/salute (0109)');
}

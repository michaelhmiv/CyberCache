/**
 * CyberCache Server — Express + Chef Worker
 *
 * Single Railway service that:
 *   1. Serves the built React app (static files) — unless SERVE_WEB_CLIENT
 *      is off, as in production: the game is app-only there and the
 *      service answers the API alone (see src/server/webClient.ts).
 *   2. Runs the Chef worker — the authoritative engine for gameplay logic.
 * Item generation lives in src/server/lib/generators and is no longer
 * reachable from the browser bundle.
 */

import express from 'express';
import path from 'node:path';
import zlib from 'node:zlib';
import { mountActionSkillRoutes, mountCacheRankRoutes, mountChefHealthRoute, mountContractsRoutes, mountCosmeticsRoutes, mountDispatchRoutes, mountExtractionRoutes, mountGameplayRoutes, mountLoginStreakRoutes, mountMilestonesRoutes, mountResearchRoutes, mountStandingRoutes, mountWorldBossRoutes } from './gameplay/routes';
import { PgChefGameplayStore } from './gameplay/store';
import { mountAuthRoutes } from './auth/routes';
import { PgAuthStore } from './auth/store';
import { mountReadRoutes } from './reads/routes';
import { PgReadStore } from './reads/store';
import { mountWriteRoutes } from './writes/routes';
import { PgWriteStore } from './writes/store';
import { mountJobRoutes } from './jobs/routes';
import { PgJobStore } from './jobs/store';
import { PgLeaderboardStore } from './leaderboards/store';
import { PgWorldBossStore } from './worldBoss/store';
import { PgEconomyStore } from './economy/store';
import { EconomyConfig } from './economy/config';
import { fcmSenderFromEnv } from './jobs/fcm';
import { isWebClientEnabled, mountWebClient } from './webClient';
import { apiCors } from './cors';

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(__dirname, '../../dist');

// API CORS lives in ./cors (native + Railway origins, plus the
// CHEF_CORS_ORIGINS env allowlist for portal iframes — CrazyGames slice 3).

const app = express();
app.use('/api', apiCors);
app.use('/api', (req, res, next) => {
  const accept = req.headers['accept-encoding'];
  if (typeof accept !== 'string' || !accept.includes('gzip')) {
    next();
    return;
  }
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const serialized = JSON.stringify(body);
    if (typeof serialized !== 'string' || serialized.length < 1024) {
      return origJson(body);
    }
    zlib.gzip(Buffer.from(serialized, 'utf8'), (err, compressed) => {
      if (res.headersSent) return;
      if (err || !compressed) {
        origJson(body);
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      res.send(compressed);
    });
    return res;
  }) as typeof res.json;
  next();
});
app.use(express.json({ limit: '1mb' }));

// Chef API — authoritative gameplay engine. The health route answers on
// every boot; the gameplay routes mount below with the rest of Route B.
mountChefHealthRoute(app);

// Market seeding — server-side NPC listings. Mounted below with the
// Postgres JobStore (Route B boots only, since B6 removed the legacy
// Supabase data path).

// Route B identity (slice B1) — Chef-issued auth on Railway Postgres.
// All Route B surfaces mount only when both the database and the JWT
// secret are configured. Token issuance fails closed: no secret, no
// auth routes; no database, no gameplay routes.
//
// Boot is awaited end to end: every route mounts before the SPA /
// app-only web gate and before app.listen(), so an API request can
// never race the mounts or fall through to the SPA fallback mid-boot.
async function boot(): Promise<void> {
  const chefJwtSecret = process.env.CHEF_JWT_SECRET;
  const databaseUrl = process.env.DATABASE_URL;
  const chefJobSecret = process.env.CHEF_JOB_SECRET;
  if (chefJwtSecret && databaseUrl) {
    try {
      // Lazy import keeps `pg` out of the boot path until Route B is configured.
      const { Pool } = await import('pg');
      const pgPoolMax = Number(process.env.PG_POOL_MAX) || 15;
      const pgIdleTimeoutMs = Number(process.env.PG_IDLE_TIMEOUT_MS) || 30_000;
      const pgConnectionTimeoutMs = Number(process.env.PG_CONNECTION_TIMEOUT_MS) || 5_000;
      const pool = new Pool({
        connectionString: databaseUrl,
        max: pgPoolMax,
        idleTimeoutMillis: pgIdleTimeoutMs,
        connectionTimeoutMillis: pgConnectionTimeoutMs,
      });
      const googleClientIds = (process.env.GOOGLE_OAUTH_CLIENT_IDS ?? '')
        .split(',').map((v) => v.trim()).filter(Boolean);
      const appleClientIds = (process.env.APPLE_OAUTH_CLIENT_IDS ?? '')
        .split(',').map((v) => v.trim()).filter(Boolean);
      // CrazyGames identity (slice 6): the route mounts only when the
      // portal game id is configured — it fails closed otherwise.
      const crazyGamesGameId = (process.env.CHEF_CRAZYGAMES_GAME_ID ?? '').trim() || undefined;
      mountAuthRoutes(app, new PgAuthStore(pool), { jwtSecret: chefJwtSecret, googleClientIds, appleClientIds, crazyGamesGameId });
      console.log('[chef-auth] /api/auth/* mounted (Route B identity)');
      // Route B read APIs (slice B2) — same gate as identity: they are
      // useless without Chef JWTs to authenticate them.
      mountReadRoutes(app, new PgReadStore(pool), { jwtSecret: chefJwtSecret });
      console.log('[chef-reads] read APIs mounted (Route B B2)');
      // Route B write APIs (slice B3) — same gate: every mutation derives
      // its actor from the Chef JWT and lands in the cc_* write functions.
      // Production mounts enforce the bench-time ad gate.
      const writeStore = new PgWriteStore(pool);
      mountWriteRoutes(app, writeStore, { jwtSecret: chefJwtSecret, enforceAdPacing: true });
      console.log('[chef-writes] write APIs mounted (Route B B3)');
      // Economy observability (0018): one store + one lever accessor,
      // shared by the gameplay routes (lever consumers) and the job
      // routes (heartbeat meters + job-secret admin surface).
      const economyStore = new PgEconomyStore(pool);
      const economyConfig = new EconomyConfig(economyStore);
      // Route B cutover (slice B6) — the legacy Chef gameplay routes
      // (/api/claim, /api/settle-offline, /api/verify-boss, /api/salvage)
      // on Chef JWT auth + the Postgres gameplay store. With this mount
      // the Chef has no Supabase dependency left. Production mounts
      // enforce wall-clock pacing on claims and boss/endless attempts.
      const gameplayStore = new PgChefGameplayStore(pool);
      mountGameplayRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
        enforceWallClockPacing: true,
      });
      // Action skill routes (0030): state/selection on the gameplay
      // store, the Overclock workshop fire on the write store.
      mountActionSkillRoutes(app, gameplayStore, writeStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Cache Rank routes (0031): state read (observe-and-grant) +
      // spend on the gameplay store.
      mountCacheRankRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Dispatch routes (0032): timed contracts for spare loadouts
      // and spare vehicles, on the gameplay store.
      mountDispatchRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Extraction routes (0033): settle-then-read state surface for
      // the gathering occupation, on the gameplay store.
      mountExtractionRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Login streak routes (0036): the daily check-in
      // (observe-and-record) on the gameplay store.
      mountLoginStreakRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Guided Milestones routes (0109): server-evaluated progress +
      // atomic one-time reward claim on the gameplay store.
      mountMilestonesRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Contracts board routes (0042): board read
      // (issue-on-first-read) + claim/reroll on the gameplay store.
      mountContractsRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Research routes (0038): the parallel education track —
      // state read + enroll/cancel on the gameplay store.
      mountResearchRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Cosmetics routes (0053): Wardrobe state + equip ops +
      // public hunter looks on the gameplay store.
      mountCosmeticsRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Manufacturer Standing routes (0043): the Rep Desk read +
      // turn-in / rank-up / buy / order on the gameplay store.
      mountStandingRoutes(app, gameplayStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
      });
      // Weekly World Boss routes (0107, #223): facts + attempt +
      // history on the world boss store; settlement rides the
      // heartbeat below.
      const worldBossStore = new PgWorldBossStore(pool);
      mountWorldBossRoutes(app, gameplayStore, worldBossStore, {
        jwtSecret: chefJwtSecret,
        economyConfig,
        enforceWallClockPacing: true,
      });
      // Route B background jobs (slice B5) — pg_cron replacements +
      // Edge Function test-push port. Job routes mount only when
      // CHEF_JOB_SECRET is set (fail closed); the NPC seed route gets
      // the Postgres store here.
      const jobStore = new PgJobStore(pool);
      mountJobRoutes(app, jobStore, {
        jwtSecret: chefJwtSecret,
        jobSecret: chefJobSecret,
        fcmSender: fcmSenderFromEnv(),
        economyStore,
        economyConfig,
        // Weekly leaderboard settlement (0035) rides the heartbeat.
        leaderboardStore: new PgLeaderboardStore(pool),
        // Weekly World Boss settlement (0107) rides the heartbeat.
        worldBossStore,
      });
      console.log(
        chefJobSecret
          ? '[chef-jobs] job routes + push test mounted (Route B B5)'
          : '[chef-jobs] push test mounted; job routes disabled (CHEF_JOB_SECRET not set)',
      );
    } catch (err) {
      console.error('[chef-auth] failed to initialize pg pool', err);
    }
  } else {
    console.log('[chef-auth] disabled (CHEF_JWT_SECRET / DATABASE_URL not both set)');
    console.log('[chef] gameplay routes disabled (Route B not configured)');
  }

  // The web client is env-gated (src/server/webClient.ts): production
  // runs app-only with SERVE_WEB_CLIENT=false so crawlers get no page to
  // execute; every other boot — local, staging, CI, the e2e fixture —
  // serves the SPA exactly as before. Mounted after all /api/* routes.
  mountWebClient(app, DIST_DIR, isWebClientEnabled());

  app.listen(PORT, () => {
    console.log(`[cybercache] server running on port ${PORT}`);
    console.log(`[cybercache] chef worker mounted at /api/claim`);
  });
}

void boot();

/**
 * World Pulse routes (migration 0109) — the server-backed milestone
 * feed + one-tap salutes.
 *
 *   GET  /api/world-pulse         — projected verified milestones +
 *                               the caller's salute standing
 *   POST /api/world-pulse/salute  — salute one milestone
 *
 * Trust model (the #207 pattern): identity comes from the JWT only;
 * the salute body carries INTENT — a milestone id and a nonce,
 * nothing else is read. The recipient is resolved from the server
 * projection inside the store; the tip, the daily cap, and the mint
 * are the SQL applier's (cc_salute_world_pulse). The feed payload is
 * sanitized by construction: hunter display names and content facts,
 * zero raw ids (docs/WORLD_PULSE_FEED.md).
 */
import type { Request, Response } from 'express';
import type { AuthConfig } from '../auth/routes';
import type { EconomyConfig, EconomyConfigValues } from '../economy/config';
import type { WorldPulseStore } from '../worldPulse/store';
import {
  WORLD_PULSE_LEVER_DEFAULTS,
  type WorldPulseLeverValues,
} from '../../content/worldPulse';
import { getAuthenticatedChefPlayer, sendRouteError } from './chefRouteAuth';

type WorldPulseConfig = AuthConfig & {
  economyConfig?: EconomyConfig;
  now?: () => Date;
};

/** The world pulse lever set from the live accessor (defaults when unwired). */
async function worldPulseLevers(config: WorldPulseConfig): Promise<WorldPulseLeverValues> {
  if (!config.economyConfig) return { ...WORLD_PULSE_LEVER_DEFAULTS };
  const values: EconomyConfigValues = await config.economyConfig.snapshot();
  return {
    worldPulseSaluteTipCredits: values.worldPulseSaluteTipCredits,
    worldPulseSaluteDailyCap: values.worldPulseSaluteDailyCap,
  };
}

const SALUTE_ERROR_STATUS: Record<string, number> = {
  self_salute: 400,
  daily_cap: 429,
  already_saluted: 409,
  unknown_milestone: 404,
  recipient_missing: 409,
};

export function createGetWorldPulseHandler(worldPulseStore: WorldPulseStore, config: WorldPulseConfig) {
  return async function handleGetWorldPulse(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const levers = await worldPulseLevers(config);
      const feed = await worldPulseStore.getFeed(playerId, levers, config.now?.() ?? new Date());
      res.json({ verified: true, ...feed });
    } catch (err) {
      sendRouteError(res, 'Failed to load world pulse', err);
    }
  };
}

export function createSaluteWorldPulseHandler(worldPulseStore: WorldPulseStore, config: WorldPulseConfig) {
  return async function handleSaluteWorldPulse(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const body = (req.body ?? {}) as { milestoneId?: unknown; nonce?: unknown };
      const milestoneId = typeof body.milestoneId === 'string' ? body.milestoneId : '';
      const nonce = typeof body.nonce === 'string' ? body.nonce : '';
      if (!milestoneId || milestoneId.length > 80 || nonce.length < 8 || nonce.length > 80) {
        res.status(400).json({ error: 'milestoneId and a nonce (8-80 chars) are required' });
        return;
      }
      const levers = await worldPulseLevers(config);
      const outcome = await worldPulseStore.salute(
        playerId,
        milestoneId,
        nonce,
        levers,
        config.now?.() ?? new Date(),
      );
      if (!outcome.ok) {
        res.status(SALUTE_ERROR_STATUS[outcome.code] ?? 400).json({
          error: outcome.code,
          salutes_today: outcome.salutes_today,
          daily_cap: outcome.daily_cap,
        });
        return;
      }
      res.json({
        verified: true,
        saluted: true,
        credits_awarded: outcome.credits_awarded,
        salutes_today: outcome.salutes_today,
        daily_cap: outcome.daily_cap,
        idempotent_replay: outcome.idempotent_replay,
      });
    } catch (err) {
      sendRouteError(res, 'Failed to salute', err);
    }
  };
}

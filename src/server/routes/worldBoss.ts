/**
 * Weekly World Boss routes (migration 0107, issue #223).
 *
 *   GET  /api/world-boss/current — the week's facts + caller's standing
 *   POST /api/world-boss/attempt — resolve one attempt (server-owned)
 *   GET  /api/world-boss/history — the caller's past weeks
 *
 * Trust model (the #207 pattern, same as verify-boss / endless):
 * identity comes from the JWT only; the body carries INTENT — a
 * nonce and an optional risk setting, nothing else is read. The
 * cycle, chassis, modifiers, and pool come from the server cycle
 * row; gear/skills are derived from server records per attempt;
 * damage comes from the Chef engine (processWorldBossAttempt); the
 * pool burn, daily cap, and tier escalation are the SQL applier's.
 * A body claiming damage, a tier, or a payout is simply never read.
 *
 * The read payloads are INTEL ONLY (Boss Intel Law): the chassis's
 * authored facts, the week's modifier rules, pool/tier state, and
 * the caller's OWN contribution — never a readiness or win-chance
 * figure.
 */
import type { Request, Response } from 'express';
import { processWorldBossAttempt } from '../chef';
import type { AuthConfig } from '../auth/routes';
import type { EconomyConfig, EconomyConfigValues } from '../economy/config';
import type { ChefGameplayStore } from '../gameplay/store';
import { bossSlotsFromEquipped, skillBonusesFromRecords } from '../gameplay/serverLoadout';
import type { WorldBossStore } from '../worldBoss/store';
import {
  WORLD_BOSS_LEVER_DEFAULTS,
  WORLD_BOSS_PERSONAL_MILESTONES,
  type WorldBossLeverValues,
} from '../../content/worldBoss';
import { cacheRankBonuses } from '../../content/cacheRank';
import { mergeResearchBonuses } from '../../content/research';
import { RiskSetting } from '../../types/game';
import { getAuthenticatedChefPlayer, sendRouteError } from './chefRouteAuth';
import { cacheRankLevers } from './cacheRank';

type WorldBossConfig = AuthConfig & {
  economyConfig?: EconomyConfig;
  now?: () => Date;
  enforceWallClockPacing?: boolean;
};

const WORLD_BOSS_ATTEMPT_COOLDOWN_MS = 8_000;

const RISK_VALUES = new Set<string>(Object.values(RiskSetting));

function resolveRisk(raw: unknown): RiskSetting {
  return typeof raw === 'string' && RISK_VALUES.has(raw) ? (raw as RiskSetting) : RiskSetting.Balanced;
}

/** The world boss lever set from the live accessor (defaults when unwired). */
async function worldBossLevers(config: WorldBossConfig): Promise<WorldBossLeverValues> {
  if (!config.economyConfig) return { ...WORLD_BOSS_LEVER_DEFAULTS };
  const values: EconomyConfigValues = await config.economyConfig.snapshot();
  return {
    worldBossRewardScalar: values.worldBossRewardScalar,
    worldBossDailyAttemptCap: values.worldBossDailyAttemptCap,
    worldBossTierScalingFactor: values.worldBossTierScalingFactor,
    worldBossTier1HpFactor: values.worldBossTier1HpFactor,
    worldBossWeeklyKeyCap: values.worldBossWeeklyKeyCap,
    worldBossMinParticipants: values.worldBossMinParticipants,
    worldBossColdStartMedianDamage: values.worldBossColdStartMedianDamage,
  };
}

/** Applier error → HTTP status (the messages are the appliers' own). */
function worldBossErrorStatus(message: string): number {
  if (message.includes('world_boss_daily_cap')) return 429;
  if (message.includes('world_boss_week_settled')) return 409;
  if (message.includes('world_boss_invalid_damage')) return 400;
  return 500;
}

function sendStoreError(res: Response, fallback: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const status = worldBossErrorStatus(message);
  if (status === 500) console.error(`[chef] ${fallback}:`, message);
  res.status(status).json({ error: fallback, detail: message });
}

export function createGetWorldBossCurrentHandler(
  worldBossStore: WorldBossStore,
  config: WorldBossConfig,
) {
  return async function handleGetWorldBossCurrent(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const levers = await worldBossLevers(config);
      const view = await worldBossStore.getCurrent(
        playerId,
        levers,
        config.now?.() ?? new Date(),
      );
      const nextMilestone =
        WORLD_BOSS_PERSONAL_MILESTONES.find((m) => m.milestone > view.personalMilestone) ?? null;
      res.json({
        verified: true,
        cycle: view.cycle,
        chassis: {
          id: view.chassis.id,
          name: view.chassis.name,
          dossier: view.chassis.dossier,
          artKey: view.chassis.artKey,
          element: view.chassis.element,
          resistances: view.chassis.resistances,
          weaknesses: view.chassis.weaknesses,
          mechanic: view.chassis.mechanic,
        },
        modifiers: view.modifiers.map((m) => ({ id: m.id, name: m.name, intel: m.intel })),
        contribution: view.contribution,
        attemptsToday: view.attemptsToday,
        dailyAttemptCap: view.dailyAttemptCap,
        personalMilestone: view.personalMilestone,
        nextMilestone: nextMilestone
          ? {
              milestone: nextMilestone.milestone,
              damageRequired: Math.floor(nextMilestone.damageFraction * view.cycle.tier1Hp),
            }
          : null,
      });
    } catch (err) {
      console.error('[chef] world boss current error:', err instanceof Error ? err.message : err);
      sendRouteError(res, 'World boss current failed', err);
    }
  };
}

export function createWorldBossAttemptHandler(
  worldBossStore: WorldBossStore,
  gameplayStore: ChefGameplayStore,
  config: WorldBossConfig,
) {
  const lastAttemptMs = new Map<string, number>();

  return async function handleWorldBossAttempt(req: Request, res: Response): Promise<void> {
    try {
      const body = (req.body ?? {}) as {
        playerId?: string;
        jwt?: string;
        nonce?: string;
        risk?: unknown;
      };
      const playerId = getAuthenticatedChefPlayer(config, req, body.jwt, body.playerId);
      const now = config.now?.() ?? new Date();

      if (config.enforceWallClockPacing) {
        const nowMs = now.getTime();
        const prevMs = lastAttemptMs.get(playerId) ?? 0;
        if (nowMs - prevMs < WORLD_BOSS_ATTEMPT_COOLDOWN_MS) {
          res.status(429).json({
            error: 'world_boss_rate_limited',
            message: 'Wait a moment between world boss attempts',
          });
          return;
        }
        lastAttemptMs.set(playerId, nowMs);
      }

      const nonce =
        typeof body.nonce === 'string' && body.nonce.trim().length >= 8
          ? body.nonce
          : `world-boss-attempt:${playerId}:${Date.now()}`;
      const risk = resolveRisk(body.risk);

      const profile = await gameplayStore.getBossProfile(playerId);
      if (!profile) {
        res.status(500).json({ error: 'Failed to read player profile', detail: 'Profile not found' });
        return;
      }
      const death = await gameplayStore.getDeathRecord(playerId);
      if (death) {
        res.status(409).json({
          error: 'Hunter is dead',
          detail: 'Resurrect before attempting the world boss.',
        });
        return;
      }

      const levers = await worldBossLevers(config);
      const view = await worldBossStore.getCurrent(playerId, levers, now);
      if (view.cycle.settledAt) {
        res.status(409).json({
          error: 'world_boss_week_settled',
          detail: 'The current week is already settled.',
        });
        return;
      }

      // Gear + skills from server records (trust hardening, #207) —
      // each attempt prices the loadout the player currently holds.
      const equippedItems = await gameplayStore.getEquippedItems(playerId);
      const serverGear = equippedItems.map((entry) => entry.item);
      const serverSlots = bossSlotsFromEquipped(equippedItems);
      const serverSkillBonuses = skillBonusesFromRecords(
        serverGear,
        (profile.skill_spends ?? {}) as Record<string, number>,
        profile,
      );
      // Cache Rank (0031) + Research (0038): server-derived bonuses
      // merge onto the sim's bonus record — never from the body.
      const serverCacheRank = cacheRankBonuses(profile.cache_rank_spends, await cacheRankLevers(config));
      const researchBonuses = await gameplayStore.getResearchBonuses(playerId);
      const simSkillBonuses = {
        ...mergeResearchBonuses(serverSkillBonuses, researchBonuses),
        cacheRankDamageBonus: serverCacheRank.damage,
        cacheRankMaxHpBonus: serverCacheRank.maxHp,
      };

      const outcome = processWorldBossAttempt({
        playerId,
        nonce,
        cycle: view.cycle,
        playerLevel: profile.player_level,
        playerCredits: profile.credits,
        risk,
        pityCount: 0,
        ...serverSlots,
        skillBonuses: simSkillBonuses,
      });

      let applied;
      try {
        applied = await worldBossStore.applyAttempt(
          playerId,
          {
            nonce,
            damage: outcome.damage,
            facts: {
              chassis_id: view.cycle.chassisId,
              tier: view.cycle.currentTier,
              telemetry: outcome.telemetry,
            },
          },
          levers,
          now,
        );
      } catch (err) {
        sendStoreError(res, 'Failed to apply world boss attempt', err);
        return;
      }

      res.json({
        verified: true,
        damage: applied.damage,
        tiersCleared: applied.tiersCleared,
        currentTier: applied.currentTier,
        tierHpMax: applied.tierHpMax,
        tierHpRemaining: applied.tierHpRemaining,
        tiersClearedTotal: applied.tiersClearedTotal,
        contribution: applied.contribution,
        idempotentReplay: applied.idempotentReplay,
        telemetry: outcome.telemetry,
      });
    } catch (err) {
      console.error('[chef] world boss attempt error:', err instanceof Error ? err.message : err);
      sendRouteError(res, 'World boss attempt failed', err);
    }
  };
}

export function createGetWorldBossHistoryHandler(
  worldBossStore: WorldBossStore,
  config: WorldBossConfig,
) {
  return async function handleGetWorldBossHistory(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const rawLimit = Number(req.query.limit);
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(52, Math.trunc(rawLimit))) : 12;
      const history = await worldBossStore.getHistory(playerId, limit);
      res.json({ verified: true, history });
    } catch (err) {
      console.error('[chef] world boss history error:', err instanceof Error ? err.message : err);
      sendRouteError(res, 'World boss history failed', err);
    }
  };
}

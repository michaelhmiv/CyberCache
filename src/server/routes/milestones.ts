/**
 * Guided Milestones routes (migration 0109, owner-ruled 2026-12-09).
 *
 *   GET  /api/milestones/me    — server-evaluated progress + claimed
 *                                flags for all 9 Guided Milestones.
 *   POST /api/milestones/claim — body `{ milestoneId }`: atomically
 *                                verifies completion from stored DB
 *                                state, records the claim, grants
 *                                exact catalog rewards, and returns
 *                                the granted rewards + fresh profile
 *                                + updated milestone view.
 *
 * Trust model (the #207 pattern): identity comes from the JWT only.
 * The client never reports progress or reward amounts; every predicate
 * is evaluated server-side from authoritative tables.
 */
import type { Request, Response } from 'express';
import type { AuthConfig } from '../auth/routes';
import type { ChefGameplayStore, GuidedMilestoneFactRow, Json } from '../gameplay/store';
import {
  buildGuidedMilestonesView,
  isGuidedMilestoneId,
  type GuidedMilestoneId,
  type GuidedMilestoneProgressFact,
} from '../../content/guidedMilestones';
import { getAuthenticatedChefPlayer, sendRouteError } from './chefRouteAuth';

function toProgressFacts(rows: readonly GuidedMilestoneFactRow[]): GuidedMilestoneProgressFact[] {
  const out: GuidedMilestoneProgressFact[] = [];
  for (const row of rows) {
    if (!isGuidedMilestoneId(row.id)) continue;
    out.push({
      id: row.id,
      current: row.current,
      target: row.target,
      completed: row.completed,
      claimed: row.claimed,
      claimedAt: row.claimed_at,
    });
  }
  return out;
}

function parseRawFacts(raw: unknown): GuidedMilestoneProgressFact[] {
  if (!Array.isArray(raw)) return [];
  const out: GuidedMilestoneProgressFact[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id : '';
    if (!isGuidedMilestoneId(id)) continue;
    out.push({
      id: id as GuidedMilestoneId,
      current: typeof rec.current === 'number' ? rec.current : Number(rec.current ?? 0),
      target: typeof rec.target === 'number' ? rec.target : Number(rec.target ?? 1),
      completed: rec.completed === true,
      claimed: rec.claimed === true,
      claimedAt: typeof rec.claimed_at === 'string' ? rec.claimed_at : null,
    });
  }
  return out;
}

function sendMilestoneStoreError(res: Response, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('Unknown milestone')) {
    res.status(400).json({ error: 'unknown_milestone', message: 'Unknown milestone.' });
    return;
  }
  if (message.includes('Profile not found')) {
    res.status(404).json({ error: 'profile_not_found', message: 'Profile not found.' });
    return;
  }
  if (message.includes('Milestone already claimed')) {
    res.status(409).json({
      error: 'milestone_already_claimed',
      message: 'That milestone has already been claimed.',
    });
    return;
  }
  if (message.includes('Milestone condition not met')) {
    res.status(409).json({
      error: 'milestone_not_complete',
      message: 'Complete this milestone before claiming its reward.',
    });
    return;
  }
  console.error('[chef] Guided milestone request failed:', message);
  res.status(500).json({ error: 'milestone_error', message: 'Could not process milestone request.' });
}

export function createGetMilestonesHandler(store: ChefGameplayStore, config: AuthConfig) {
  return async function handleGetMilestones(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const facts = await store.getGuidedMilestoneFacts(playerId);
      if (!facts) {
        res.status(404).json({ error: 'profile_not_found', message: 'Profile not found.' });
        return;
      }
      const view = buildGuidedMilestonesView(toProgressFacts(facts));
      res.json({
        verified: true,
        ...view,
      });
    } catch (err) {
      sendRouteError(res, 'Guided milestones state failed', err);
    }
  };
}

export function createClaimMilestoneHandler(store: ChefGameplayStore, config: AuthConfig) {
  return async function handleClaimMilestone(req: Request, res: Response): Promise<void> {
    try {
      const playerId = getAuthenticatedChefPlayer(config, req);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const rawId = typeof body.milestoneId === 'string' ? body.milestoneId.trim() : '';
      if (!rawId || !isGuidedMilestoneId(rawId)) {
        res.status(400).json({ error: 'unknown_milestone', message: 'Unknown milestone.' });
        return;
      }

      let claimed: Json;
      try {
        claimed = await store.claimGuidedMilestone(playerId, rawId);
      } catch (err) {
        sendMilestoneStoreError(res, err);
        return;
      }

      const record = (claimed && typeof claimed === 'object' ? claimed : {}) as Record<string, unknown>;
      const rawRewards = (record.rewards && typeof record.rewards === 'object'
        ? record.rewards
        : {}) as Record<string, unknown>;
      const view = buildGuidedMilestonesView(parseRawFacts(record.milestones));

      res.json({
        verified: true,
        milestoneId: rawId,
        rewards: {
          credits: Number(rawRewards.credits ?? 0),
          scrap: Number(rawRewards.scrap ?? 0),
          cacheKeys: Number(rawRewards.cache_keys ?? 0),
          cacheRankTokens: Number(rawRewards.cache_rank_tokens ?? 0),
          fuelCells: Number(rawRewards.fuel_cells ?? 0),
        },
        profile: record.profile ?? null,
        ...view,
      });
    } catch (err) {
      sendRouteError(res, 'Guided milestone claim failed', err);
    }
  };
}

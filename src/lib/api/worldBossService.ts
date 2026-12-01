/**
 * Weekly World Boss API client (issue #223, PR-09).
 *
 * The client half of the Chef's world boss surface (PR-08):
 *   GET  /api/world-boss/current — the week's facts + caller's standing
 *   POST /api/world-boss/attempt — resolve one attempt (server-owned)
 *   GET  /api/world-boss/history — the caller's past weeks
 *
 * Mirror of server truth only: every type here is the route's
 * response shape (src/server/routes/worldBoss.ts) and nothing is
 * derived client-side — the cycle, pool, tiers, and payouts are
 * the Chef's records. Identity rides the session token (apiRequest);
 * the attempt body carries INTENT only (nonce + risk), the #207
 * pattern — damage, tiers, and payouts are never sent.
 */
import { apiRequest } from './http';
import type { WorldBossCycleFacts } from '@/content/worldBoss';
import type { RiskSetting } from '@/types/game';

/** The chassis facts the current route publishes (intel only). */
export interface WorldBossChassisView {
  id: string;
  name: string;
  dossier: string;
  artKey: string;
  element: string;
  resistances: string[];
  weaknesses: string[];
  mechanic: { id: string; name: string; description: string; checkType: string };
}

/** One weekly modifier's published facts (intel only). */
export interface WorldBossModifierView {
  id: string;
  name: string;
  intel: string;
}

/** The caller's own standing in the current week. */
export interface WorldBossContributionView {
  totalDamage: number;
  attemptsCount: number;
  highestAttempt: number;
  personalTierClaimed: number;
}

export interface WorldBossCurrent {
  verified: boolean;
  cycle: WorldBossCycleFacts;
  chassis: WorldBossChassisView;
  modifiers: WorldBossModifierView[];
  contribution: WorldBossContributionView | null;
  attemptsToday: number;
  dailyAttemptCap: number;
  personalMilestone: number;
  nextMilestone: { milestone: number; damageRequired: number } | null;
}

export interface WorldBossAttemptResponse {
  verified: boolean;
  damage: number;
  tiersCleared: number;
  currentTier: number;
  tierHpMax: number;
  tierHpRemaining: number;
  tiersClearedTotal: number;
  contribution: { totalDamage: number; attemptsCount: number; highestAttempt: number };
  idempotentReplay: boolean;
  telemetry: { serverRolled: boolean; effectiveDps: number; survivalScore: number; chaos: number };
}

/** One settled (or in-flight) past week from the history route. */
export interface WorldBossHistoryEntry {
  isoWeek: string;
  chassisId: string;
  tiersCleared: number;
  settledAt: string | null;
  contribution: WorldBossContributionView | null;
  payout: { credits: number; xp: number; cacheKeys: number } | null;
}

export function fetchWorldBossCurrent(): Promise<WorldBossCurrent> {
  return apiRequest<WorldBossCurrent>('/world-boss/current');
}

export function postWorldBossAttempt(nonce: string, risk: RiskSetting): Promise<WorldBossAttemptResponse> {
  return apiRequest<WorldBossAttemptResponse>('/world-boss/attempt', {
    method: 'POST',
    body: { nonce, risk },
  });
}

export async function fetchWorldBossHistory(limit = 12): Promise<WorldBossHistoryEntry[]> {
  const response = await apiRequest<{ verified: boolean; history: WorldBossHistoryEntry[] }>(
    `/world-boss/history?limit=${limit}`,
  );
  return response.history ?? [];
}

/**
 * The analytics damage band for one settled attempt (PR-06's
 * trackWorldBossAttempt takes a band string, never a raw figure).
 * Bands are coarse worldwide buckets — the same cut points at
 * every damage scale the weekly pool produces.
 */
export function worldBossDamageBand(damage: number): string {
  const d = Math.max(0, Math.floor(damage));
  if (d < 10_000) return '<10k';
  if (d < 50_000) return '10k-50k';
  if (d < 100_000) return '50k-100k';
  if (d < 500_000) return '100k-500k';
  if (d < 1_000_000) return '500k-1m';
  return '1m+';
}

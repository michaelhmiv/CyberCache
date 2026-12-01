/**
 * World Pulse API client (migration 0109, Engagement PR-12).
 *
 * The client half of the Chef's world pulse surface:
 *   GET  /api/world-pulse         — projected verified milestones +
 *                                   the caller's salute standing
 *   POST /api/world-pulse/salute  — salute one milestone
 *
 * Mirror of server truth only: every type here is the route's
 * response shape (src/server/routes/worldPulse.ts). The feed is
 * sanitized by construction — hunter display names and content
 * facts, zero raw ids. The salute body carries INTENT only
 * (milestone id + nonce); the recipient, tip, and cap are the
 * server's records, never sent.
 */
import { apiRequest } from './http';

export type WorldPulseMilestoneKind = 'world_boss_tier' | 'endless_record' | 'legendary_drop';

export interface WorldPulseMilestoneView {
  id: string;
  kind: WorldPulseMilestoneKind;
  hunter_name: string;
  fact: string;
  detail: string | null;
  occurred_at: string;
  salute_count: number;
  saluted_by_me: boolean;
  is_mine: boolean;
}

export interface WorldPulseFeed {
  verified: boolean;
  milestones: WorldPulseMilestoneView[];
  salutes_today: number;
  salutes_remaining: number;
  daily_cap: number;
  tip_credits: number;
}

export interface WorldPulseSaluteResponse {
  verified: boolean;
  saluted: boolean;
  credits_awarded: number;
  salutes_today: number;
  daily_cap: number;
  idempotent_replay: boolean;
}

export function fetchWorldPulse(): Promise<WorldPulseFeed> {
  return apiRequest<WorldPulseFeed>('/world-pulse');
}

function newSaluteNonce(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `salute-${random}`;
}

export function postWorldPulseSalute(milestoneId: string): Promise<WorldPulseSaluteResponse> {
  return apiRequest<WorldPulseSaluteResponse>('/world-pulse/salute', {
    method: 'POST',
    body: { milestoneId, nonce: newSaluteNonce() },
  });
}

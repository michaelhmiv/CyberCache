/**
 * World Pulse milestones (0109) — the content owner for the
 * server-backed World Pulse: the milestone kinds projected from
 * verified server facts, the salute lever defaults, and the pure
 * projection fold both world pulse stores run (the Pg store fetches
 * raw rows, the in-memory store folds its seed — the leaderboard
 * fold pattern, one scheme).
 *
 * The projection is the future server path docs/WORLD_PULSE_FEED.md
 * specified: real verified milestones (World Boss tier breaches from
 * the attempt ledger, the standing Chamber depth record from ended
 * Endless runs, Legendary item drops) rendered with sanitized hunter
 * names and content facts only. Milestone ids are opaque — kind +
 * FNV-1a of the natural key — so no raw player, run, or item id ever
 * reaches the wire.
 */
import { fnv1a, WORLD_BOSS_CHASSIS_BY_ID } from './worldBoss';

export type WorldPulseMilestoneKind = 'world_boss_tier' | 'endless_record' | 'legendary_drop';

export const WORLD_PULSE_FEED_LIMIT = 8;

/** One projected milestone. `player_id` is server-side only — the
 *  store strips it before anything reaches the wire (the salute
 *  route resolves the recipient through the store, never the body). */
export interface WorldPulseMilestone {
  id: string;
  kind: WorldPulseMilestoneKind;
  player_id: string;
  hunter_name: string;
  /** Short verb phrase rendered after the hunter name. */
  fact: string;
  /** Secondary content fact (chassis, depth, item name). */
  detail: string | null;
  /** ISO timestamp of the verified fact. */
  occurred_at: string;
}

/** Raw verified facts the projection folds. Both stores produce
 *  this shape: Pg from SQL rows, in-memory from its seed. */
export interface WorldPulseFacts {
  profiles: ReadonlyArray<{
    id: string;
    username: string | null;
    display_name: string | null;
  }>;
  /** verified_action_ledger rows for cc_apply_world_boss_attempt. */
  worldBossAttempts: ReadonlyArray<{
    user_id: string;
    result_payload: Record<string, unknown>;
    created_at: string;
  }>;
  endlessRuns: ReadonlyArray<{
    id: string;
    user_id: string;
    status: string;
    depth_reached: number;
    ended_at: string | null;
  }>;
  legendaryItems: ReadonlyArray<{
    id: string;
    owner_user_id: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
}

function milestoneId(kind: WorldPulseMilestoneKind, naturalKey: string): string {
  return `${kind}:${fnv1a(naturalKey).toString(16).padStart(8, '0')}`;
}

function hunterName(
  profilesById: ReadonlyMap<string, WorldPulseFacts['profiles'][number]>,
  playerId: string,
): string | null {
  const profile = profilesById.get(playerId);
  if (!profile) return null;
  return profile.display_name ?? profile.username ?? 'Vault Runner';
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * Project the milestone feed from verified facts. Pure and shared:
 * the Pg store and the in-memory store fold identical inputs to
 * identical feeds. Milestones whose hunter has no profile (or is in
 * `excludePlayerIds` — the NPC market account) never project.
 * Sorted newest first, capped at WORLD_PULSE_FEED_LIMIT.
 */
export function projectWorldPulseMilestones(
  facts: WorldPulseFacts,
  excludePlayerIds: ReadonlySet<string> = new Set(),
): WorldPulseMilestone[] {
  const profilesById = new Map(facts.profiles.map((p) => [p.id, p]));
  const milestones: WorldPulseMilestone[] = [];
  const nameFor = (playerId: string): string | null =>
    excludePlayerIds.has(playerId) ? null : hunterName(profilesById, playerId);

  // World Boss tier breaches: an attempt ledger row that cleared at
  // least one tier breached exactly the tiers it burned through; the
  // milestone names the highest, keyed by (week, tier) — a tier
  // breaches once per cycle, so the key is unique by construction.
  for (const attempt of facts.worldBossAttempts) {
    const tiersCleared = num(attempt.result_payload.tiers_cleared);
    if (tiersCleared <= 0) continue;
    const name = nameFor(attempt.user_id);
    if (!name) continue;
    const currentTier = num(attempt.result_payload.current_tier);
    const breachedTier = Math.max(1, currentTier - 1);
    const week = str(attempt.result_payload.iso_week) ?? 'unknown-week';
    const chassisId = str(attempt.result_payload.chassis_id);
    const chassis = chassisId ? WORLD_BOSS_CHASSIS_BY_ID.get(chassisId) : undefined;
    milestones.push({
      id: milestoneId('world_boss_tier', `wb:${week}:t${breachedTier}`),
      kind: 'world_boss_tier',
      player_id: attempt.user_id,
      hunter_name: name,
      fact: `breached Tier ${breachedTier}`,
      detail: chassis ? chassis.name : null,
      occurred_at: attempt.created_at,
    });
  }

  // Chamber depth record: the standing all-time record is the
  // deepest ended run; the milestone belongs to the most recent run
  // that reached it.
  let record: WorldPulseFacts['endlessRuns'][number] | null = null;
  for (const run of facts.endlessRuns) {
    if (run.status === 'active' || !run.ended_at) continue;
    if (
      !record
      || run.depth_reached > record.depth_reached
      || (run.depth_reached === record.depth_reached && run.ended_at > (record.ended_at ?? ''))
    ) {
      record = run;
    }
  }
  if (record && record.depth_reached > 0) {
    const name = nameFor(record.user_id);
    if (name) {
      milestones.push({
        id: milestoneId('endless_record', `depth:${record.id}`),
        kind: 'endless_record',
        player_id: record.user_id,
        hunter_name: name,
        fact: 'set the Chamber record',
        detail: `Depth ${record.depth_reached}`,
        occurred_at: record.ended_at as string,
      });
    }
  }

  // Legendary drops: real item instances at creation, named by
  // their generated name; the source tag flavors the verb.
  for (const item of facts.legendaryItems) {
    const name = nameFor(item.owner_user_id);
    if (!name) continue;
    const itemName = str(item.payload.name) ?? 'a Legendary';
    const source = str(item.payload.sourceTag);
    milestones.push({
      id: milestoneId('legendary_drop', `leg:${item.id}`),
      kind: 'legendary_drop',
      player_id: item.owner_user_id,
      hunter_name: name,
      fact: source === 'Cache-Forged' ? 'forged a Legendary' : 'pulled a Legendary',
      detail: itemName,
      occurred_at: item.created_at,
    });
  }

  return milestones
    .toSorted((a, b) => (a.occurred_at < b.occurred_at ? 1 : a.occurred_at > b.occurred_at ? -1 : 0))
    .slice(0, WORLD_PULSE_FEED_LIMIT);
}

// ---------------------------------------------------------------------------
// Salute levers (0109) — the tip a salute mints to the milestone's
// hunter, and the per-saluter daily cap. Content-owned defaults; the
// economy lever registry (src/server/economy/config.ts) mirrors them
// and cc_salute_world_pulse reads them through
// cc_economy_config_number with the same clamps.
// ---------------------------------------------------------------------------

export interface WorldPulseLeverValues {
  /** Credits minted to the recipient per salute. Credits only —
   *  salutes never mint cores, keys, or XP. */
  worldPulseSaluteTipCredits: number;
  /** Salutes one hunter may give per UTC day. */
  worldPulseSaluteDailyCap: number;
}

export const WORLD_PULSE_SALUTE_TIP_CREDITS_DEFAULT = 25;
export const WORLD_PULSE_SALUTE_DAILY_CAP_DEFAULT = 3;

export const WORLD_PULSE_LEVER_DEFAULTS: WorldPulseLeverValues = {
  worldPulseSaluteTipCredits: WORLD_PULSE_SALUTE_TIP_CREDITS_DEFAULT,
  worldPulseSaluteDailyCap: WORLD_PULSE_SALUTE_DAILY_CAP_DEFAULT,
};

export function resolveWorldPulseLevers(levers?: Partial<WorldPulseLeverValues>): WorldPulseLeverValues {
  return { ...WORLD_PULSE_LEVER_DEFAULTS, ...(levers ?? {}) };
}

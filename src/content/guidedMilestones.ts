/**
 * Guided Milestones (migration 0109) — single source of truth for the
 * 9 guided progression milestones and their exact catalog rewards.
 *
 * Rewards match `wl/src/data/catalog.ts` (`GUIDED_MILESTONES`) verbatim:
 *   - credits, scrap (unified `materials.Scrap`), cache keys (`cache_tokens`),
 *     Cache Rank tokens (`cache_rank_tokens`), and Generic Fuel Cells
 *     (`GenericFuelCell` consumable batch + `consumables.GenericFuelCell`).
 *
 * Completion is strictly server-evaluated from stored database records
 * (never client-reported progress). Claims are atomic and exactly-once
 * per `(user_id, milestone_id)`.
 */

export const GUIDED_MILESTONE_IDS = [
  'ms_roam_kill',
  'ms_equip_upgrade',
  'ms_first_boss',
  'ms_craft_item',
  'ms_push_endless',
  'ms_send_dispatch',
  'ms_start_research',
  'ms_market_action',
  'ms_cache_rank',
] as const;

export type GuidedMilestoneId = (typeof GUIDED_MILESTONE_IDS)[number];

export interface GuidedMilestoneRewards {
  readonly credits: number;
  readonly scrap: number;
  readonly cacheKeys: number;
  readonly cacheRankTokens: number;
  readonly fuelCells: number;
}

export interface GuidedMilestoneDefinition {
  readonly id: GuidedMilestoneId;
  readonly step: number;
  readonly title: string;
  readonly goalText: string;
  readonly rewards: GuidedMilestoneRewards;
}

export const GUIDED_MILESTONE_DEFS: readonly GuidedMilestoneDefinition[] = [
  {
    id: 'ms_roam_kill',
    step: 1,
    title: 'First Roam Kill',
    goalText: 'Defeat 1 Salvage Drone on the 1s Roam attack tick.',
    rewards: { credits: 150, scrap: 25, cacheKeys: 1, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_equip_upgrade',
    step: 2,
    title: 'Equip an Upgrade in Gear',
    goalText: 'Equip any weapon, shield, or mod in the Gear tab.',
    rewards: { credits: 200, scrap: 30, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_first_boss',
    step: 3,
    title: 'Defeat First Boss (Harrow)',
    goalText: 'Challenge and defeat Harrow, the Dune Tyrant (Boss #1).',
    rewards: { credits: 350, scrap: 45, cacheKeys: 1, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_craft_item',
    step: 4,
    title: 'Craft an Item at the Bench',
    goalText: 'Queue any recipe on the Workshop Craft Bench.',
    rewards: { credits: 250, scrap: 35, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_push_endless',
    step: 5,
    title: 'Push Endless Mode',
    goalText: 'Enter Chaos Chamber Endless and clear Depth 1.',
    rewards: { credits: 300, scrap: 40, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_send_dispatch',
    step: 6,
    title: 'Send a Dispatch Mission',
    goalText: 'Deploy a background Dispatch mission from Quick Launch.',
    rewards: { credits: 250, scrap: 20, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 2 },
  },
  {
    id: 'ms_start_research',
    step: 7,
    title: 'Start a Research Course',
    goalText: 'Enroll in any Faculty course under Hunter → Research.',
    rewards: { credits: 300, scrap: 30, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_market_action',
    step: 8,
    title: 'List or Buy on the Market',
    goalText: 'Buy a listing or post an item on the Relay Market.',
    rewards: { credits: 350, scrap: 40, cacheKeys: 0, cacheRankTokens: 0, fuelCells: 0 },
  },
  {
    id: 'ms_cache_rank',
    step: 9,
    title: 'Unlock Cache Rank',
    goalText: 'Spend a Cache Token on one of the 7 Cache Rank tracks.',
    rewards: { credits: 500, scrap: 60, cacheKeys: 0, cacheRankTokens: 2, fuelCells: 0 },
  },
] as const;

const BY_ID: ReadonlyMap<string, GuidedMilestoneDefinition> = new Map(
  GUIDED_MILESTONE_DEFS.map((d) => [d.id, d]),
);

export function isGuidedMilestoneId(value: string): value is GuidedMilestoneId {
  return BY_ID.has(value);
}

export function getGuidedMilestoneDef(id: string): GuidedMilestoneDefinition | undefined {
  return BY_ID.get(id);
}

export interface GuidedMilestoneStatusRow {
  readonly id: GuidedMilestoneId;
  readonly step: number;
  readonly title: string;
  readonly goalText: string;
  readonly current: number;
  readonly target: number;
  readonly completed: boolean;
  readonly claimed: boolean;
  readonly claimable: boolean;
  readonly claimedAt: string | null;
  readonly rewards: GuidedMilestoneRewards;
}

export interface GuidedMilestonesView {
  readonly milestones: GuidedMilestoneStatusRow[];
  readonly claimedIds: GuidedMilestoneId[];
  readonly completedCount: number;
  readonly claimedCount: number;
  readonly total: number;
}

export interface GuidedMilestoneProgressFact {
  readonly id: GuidedMilestoneId;
  readonly current: number;
  readonly target: number;
  readonly completed: boolean;
  readonly claimed: boolean;
  readonly claimedAt: string | null;
}

export function buildGuidedMilestonesView(
  facts: readonly GuidedMilestoneProgressFact[],
): GuidedMilestonesView {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const milestones: GuidedMilestoneStatusRow[] = GUIDED_MILESTONE_DEFS.map((def) => {
    const f = byId.get(def.id);
    const completed = f?.completed === true;
    const claimed = f?.claimed === true;
    const target = f?.target ?? 1;
    const current = Math.min(target, Math.max(0, Math.trunc(f?.current ?? (completed ? target : 0))));
    return {
      id: def.id,
      step: def.step,
      title: def.title,
      goalText: def.goalText,
      current,
      target,
      completed,
      claimed,
      claimable: completed && !claimed,
      claimedAt: f?.claimedAt ?? null,
      rewards: def.rewards,
    };
  });

  const claimedIds = milestones.filter((m) => m.claimed).map((m) => m.id);
  const completedCount = milestones.filter((m) => m.completed).length;

  return {
    milestones,
    claimedIds,
    completedCount,
    claimedCount: claimedIds.length,
    total: GUIDED_MILESTONE_DEFS.length,
  };
}

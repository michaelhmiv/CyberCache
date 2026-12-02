/**
 * Weekly World Boss — content owner (migration 0107, issue #223).
 *
 * ONE source of truth for the communal weekly boss: the chassis
 * roster, the weekly combat modifiers, the adaptive HP formula, the
 * Overkill escalation curve, and the 60/40 payout table. The SQL
 * twins live in migration 0107 (seeded definition tables
 * world_boss_chassis_definitions / world_boss_modifier_definitions /
 * world_boss_milestone_definitions) and are parity-pinned against
 * this module by src/test/worldBoss.test.ts — neither side may drift.
 *
 * Owner model (Hybrid D/C, ratified 2026-12-01):
 *  - 3–4 dedicated chassis rotating MONTHLY (deterministic from the
 *    week's Monday — a rotation that dies when a job doesn't fire is
 *    not a rotation, the leaderboard-slate rule).
 *  - 2 weekly combat modifiers, seeded deterministically per ISO
 *    week via FNV-1a of the week key.
 *  - Infinite Overkill Escalation Tiers: when Tier N's HP hits 0,
 *    Tier N+1 opens at round(Tier N HP × scaling factor). An active
 *    week never locks out late contributors — attempts keep landing
 *    on the new tier inside the same atomic application.
 *  - Adaptive Tier 1 HP (ratified formula):
 *      tier1Hp = max(priorWeekParticipants, minParticipants)
 *              × max(priorWeekMedianAttemptDamage, coldStartMedian)
 *              × tier1HpFactor (4.5)
 *    The cold-start floor keeps week 1 (and any telemetry-empty
 *    week) sized for the minimum viable crowd instead of collapsing
 *    to a solo kill.
 *  - Payouts split 60% personal / 40% communal BY CONSTRUCTION of
 *    the tables below: the personal milestone ladder tops out at
 *    6,200 cr for a maxed contributor, while the communal leg pays
 *    300 cr per tier cleared to EVERY contributor — at the ~8 tiers
 *    a healthy week clears, a minimal contributor earns 2,400 cr
 *    communal and the pool-wide personal:communal ratio sits near
 *    60:40. Payouts NEVER mint Legendary Cores (cc_recycle_item is
 *    the sole core mint, collections law) and cache keys are capped
 *    per player per week by the worldBossWeeklyKeyCap lever.
 *
 * Attempts are Chef-resolved (src/server/chef.ts
 * processWorldBossAttempt): the route derives loadout/skills from
 * server records (the #207 pattern), the shared boss simulator
 * prices the build against the chassis def built here, and the SQL
 * applier cc_apply_world_boss_attempt burns the shared pool and
 * escalates tiers atomically under the cycle row lock. This module
 * holds no state and performs no I/O.
 */
import { Element } from '../types/game';
import type { BossDef } from '../types/boss';
import { weekKeyOf, weekWindow } from './leaderboards';

export { weekKeyOf, weekWindow };

// ---------------------------------------------------------------------------
// Levers — defaults live here; src/server/economy/config.ts registers
// the same keys with these clamps (parity-pinned by tests, the
// endless/cache-rank pattern). SQL reads them via
// cc_economy_config_number at call sites in migration 0107.
// ---------------------------------------------------------------------------

/** Scalar on every world boss credit/XP payout. */
export const WORLD_BOSS_REWARD_SCALAR_DEFAULT = 1.0;
/** Attempts per player per UTC day (the anti-grind pacing valve). */
export const WORLD_BOSS_DAILY_ATTEMPT_CAP_DEFAULT = 10;
/** Overkill escalation: Tier N+1 HP = round(Tier N HP × this). */
export const WORLD_BOSS_TIER_SCALING_FACTOR_DEFAULT = 1.6;
/** The ratified 4.5 in the adaptive Tier 1 HP formula. */
export const WORLD_BOSS_TIER1_HP_FACTOR_DEFAULT = 4.5;
/** Max communal cache keys per player per week. */
export const WORLD_BOSS_WEEKLY_KEY_CAP_DEFAULT = 3;
/** The ratified 8 in max(participants, 8). */
export const WORLD_BOSS_MIN_PARTICIPANTS_DEFAULT = 8;
/** Median-attempt-damage floor when prior-week telemetry is empty. */
export const WORLD_BOSS_COLD_START_MEDIAN_DAMAGE_DEFAULT = 40_000;

export interface WorldBossLeverValues {
  worldBossRewardScalar: number;
  worldBossDailyAttemptCap: number;
  worldBossTierScalingFactor: number;
  worldBossTier1HpFactor: number;
  worldBossWeeklyKeyCap: number;
  worldBossMinParticipants: number;
  worldBossColdStartMedianDamage: number;
}

export const WORLD_BOSS_LEVER_DEFAULTS: WorldBossLeverValues = {
  worldBossRewardScalar: WORLD_BOSS_REWARD_SCALAR_DEFAULT,
  worldBossDailyAttemptCap: WORLD_BOSS_DAILY_ATTEMPT_CAP_DEFAULT,
  worldBossTierScalingFactor: WORLD_BOSS_TIER_SCALING_FACTOR_DEFAULT,
  worldBossTier1HpFactor: WORLD_BOSS_TIER1_HP_FACTOR_DEFAULT,
  worldBossWeeklyKeyCap: WORLD_BOSS_WEEKLY_KEY_CAP_DEFAULT,
  worldBossMinParticipants: WORLD_BOSS_MIN_PARTICIPANTS_DEFAULT,
  worldBossColdStartMedianDamage: WORLD_BOSS_COLD_START_MEDIAN_DAMAGE_DEFAULT,
};

function resolveLevers(levers?: Partial<WorldBossLeverValues>): WorldBossLeverValues {
  return { ...WORLD_BOSS_LEVER_DEFAULTS, ...(levers ?? {}) };
}

// ---------------------------------------------------------------------------
// Chassis roster — 4 dedicated world boss chassis, monthly rotation.
// Damage profile = dpsBase + mechanic axis; elemental resistances and
// the shield/armor split shape the simulator's break/survival math.
// The art keys name the painted plates PR-09 renders; no art ships
// in this PR.
// ---------------------------------------------------------------------------

export interface WorldBossChassisDef {
  id: string;
  name: string;
  /** ONE dry dossier line — persona, never readiness language. */
  dossier: string;
  artKey: string;
  /** The element the chassis deals in (its own damage identity). */
  element: Element;
  /** Boss damage per second at WORLD_BOSS_LEVEL, before modifiers. */
  dpsBase: number;
  /** Share of the tier HP mirrored into the sim's shield pool. */
  shieldFraction: number;
  /** Share of the tier HP mirrored into the sim's armor pool. */
  armorFraction: number;
  resistances: Element[];
  weaknesses: Element[];
  mechanic: { id: string; name: string; description: string; checkType: 'survival' | 'shieldBreak' | 'armorBreak' | 'dps' | 'mechanic' };
}

export const WORLD_BOSS_LEVEL = 100;

export const WORLD_BOSS_CHASSIS: readonly WorldBossChassisDef[] = [
  {
    id: 'wb_foundry_leviathan',
    name: 'Foundry Leviathan',
    dossier: 'A smelter that learned to walk. Its hull is poured from the wrecks it eats.',
    artKey: 'world-boss-foundry-leviathan',
    element: Element.Kinetic,
    dpsBase: 1150,
    shieldFraction: 0.15,
    armorFraction: 0.65,
    resistances: [Element.Fire],
    weaknesses: [Element.Shock],
    mechanic: {
      id: 'wb_siege_plate',
      name: 'Siege Plate',
      description: 'Layered pour-plate armor sheds glancing hits; break pressure strips it fastest.',
      checkType: 'armorBreak',
    },
  },
  {
    id: 'wb_void_choir',
    name: 'The Void Choir',
    dossier: 'It sings in frequencies that unmake shields first and crews second.',
    artKey: 'world-boss-void-choir',
    element: Element.Void,
    dpsBase: 950,
    shieldFraction: 0.7,
    armorFraction: 0.15,
    resistances: [Element.Void],
    weaknesses: [Element.Kinetic],
    mechanic: {
      id: 'wb_unmaking_hymn',
      name: 'Unmaking Hymn',
      description: 'A resonant shield hymn re-knits its barrier; shield break ends the verse.',
      checkType: 'shieldBreak',
    },
  },
  {
    id: 'wb_thornmother',
    name: 'Thornmother',
    dossier: 'A corrosive rootmind that treats hulls as soil and crews as weather.',
    artKey: 'world-boss-thornmother',
    element: Element.Corrosive,
    dpsBase: 1050,
    shieldFraction: 0.35,
    armorFraction: 0.35,
    resistances: [Element.Corrosive],
    weaknesses: [Element.Fire],
    mechanic: {
      id: 'wb_rootgrasp',
      name: 'Rootgrasp',
      description: 'Tendrils pace the fight to her growth cycle; sustained damage keeps her pruned.',
      checkType: 'dps',
    },
  },
  {
    id: 'wb_storm_regent',
    name: 'Storm Regent',
    dossier: 'A decommissioned weather engine that crowned itself and kept the lightning.',
    artKey: 'world-boss-storm-regent',
    element: Element.Shock,
    dpsBase: 1250,
    shieldFraction: 0.55,
    armorFraction: 0.25,
    resistances: [Element.Shock],
    weaknesses: [Element.Corrosive],
    mechanic: {
      id: 'wb_crown_discharge',
      name: 'Crown Discharge',
      description: 'Stored charge arcs off its shield in bursts; survival through the discharge wins the lull after.',
      checkType: 'survival',
    },
  },
];

export const WORLD_BOSS_CHASSIS_BY_ID: ReadonlyMap<string, WorldBossChassisDef> = new Map(
  WORLD_BOSS_CHASSIS.map((chassis) => [chassis.id, chassis]),
);

// ---------------------------------------------------------------------------
// Weekly combat modifiers — 10 authored, 2 per week. Effects fold
// into the sim def (boss dps, extra resistances, pool splits) and
// into the attempt-damage fold (attemptDamageMult). Intel lines are
// FACTS about the week (Boss Intel Law) — never readiness figures.
// ---------------------------------------------------------------------------

export interface WorldBossModifierDef {
  id: string;
  name: string;
  /** Factual rule line for prep surfaces. */
  intel: string;
  bossDpsMult: number;
  attemptDamageMult: number;
  addResistances: Element[];
  shieldFractionDelta: number;
  armorFractionDelta: number;
}

export const WORLD_BOSS_MODIFIERS: readonly WorldBossModifierDef[] = [
  { id: 'wb_mod_thermal_hardening', name: 'Thermal Hardening', intel: 'The chassis resists Fire this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [Element.Fire], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_shield_overcharge', name: 'Shield Overcharge', intel: 'Shield pool share is up 15 points this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [], shieldFractionDelta: 0.15, armorFractionDelta: 0 },
  { id: 'wb_mod_kinetic_swarm', name: 'Kinetic Swarm', intel: 'The chassis hits 15% harder this week.', bossDpsMult: 1.15, attemptDamageMult: 1, addResistances: [], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_bleed_attrition', name: 'Bleed Attrition', intel: 'Attempts land 10% less damage this week.', bossDpsMult: 1, attemptDamageMult: 0.9, addResistances: [], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_plated_hide', name: 'Plated Hide', intel: 'Armor pool share is up 15 points this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [], shieldFractionDelta: 0, armorFractionDelta: 0.15 },
  { id: 'wb_mod_void_surge', name: 'Void Surge', intel: 'The chassis resists Void this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [Element.Void], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_glass_cannon', name: 'Glass Cannon', intel: 'The chassis hits 25% harder; attempts land 10% more damage.', bossDpsMult: 1.25, attemptDamageMult: 1.1, addResistances: [], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_corrosive_rain', name: 'Corrosive Rain', intel: 'The chassis resists Corrosive this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [Element.Corrosive], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_cryo_core', name: 'Cryo Core', intel: 'The chassis resists Cryo this week.', bossDpsMult: 1, attemptDamageMult: 1, addResistances: [Element.Cryo], shieldFractionDelta: 0, armorFractionDelta: 0 },
  { id: 'wb_mod_overclocked_servos', name: 'Overclocked Servos', intel: 'The chassis hits 10% harder; attempts land 5% more damage.', bossDpsMult: 1.1, attemptDamageMult: 1.05, addResistances: [], shieldFractionDelta: 0, armorFractionDelta: 0 },
];

export const WORLD_BOSS_MODIFIER_BY_ID: ReadonlyMap<string, WorldBossModifierDef> = new Map(
  WORLD_BOSS_MODIFIERS.map((modifier) => [modifier.id, modifier]),
);

/** FNV-1a — the same hash family leaderboards.ts / hotArea.ts use. */
export function fnv1a(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * The week's 2 modifiers, in draw order. Deterministic worldwide
 * from the week key alone: pick1 = fnv(key) % n, pick2 =
 * fnv(key + ':2') % n, bumped by one on collision. The SQL twin
 * (cc_world_boss_modifiers_for in migration 0107) implements the
 * identical rule over the seeded table's sort order — which is this
 * array's order.
 */
export function modifiersForWeek(weekKey: string): WorldBossModifierDef[] {
  const count = WORLD_BOSS_MODIFIERS.length;
  const pick1 = fnv1a(`world-boss-modifiers:${weekKey}`) % count;
  let pick2 = fnv1a(`world-boss-modifiers:${weekKey}:2`) % count;
  if (pick2 === pick1) pick2 = (pick2 + 1) % count;
  return [WORLD_BOSS_MODIFIERS[pick1], WORLD_BOSS_MODIFIERS[pick2]];
}

/**
 * The week's chassis: monthly rotation over the week's Monday
 * (UTC) — monthIndex = year × 12 + (month − 1), roster order.
 * The SQL twin (cc_world_boss_chassis_for in migration 0107)
 * implements the identical rule over the seeded table's sort order.
 */
export function chassisForWeek(weekKey: string): WorldBossChassisDef {
  const monday = new Date(`${weekKey}T00:00:00.000Z`);
  const monthIndex = monday.getUTCFullYear() * 12 + monday.getUTCMonth();
  return WORLD_BOSS_CHASSIS[monthIndex % WORLD_BOSS_CHASSIS.length];
}

// ---------------------------------------------------------------------------
// Adaptive HP + Overkill escalation
// ---------------------------------------------------------------------------

/**
 * The ratified adaptive Tier 1 HP:
 *   max(participants, minParticipants)
 *     × max(medianAttemptDamage, coldStartMedianDamage)
 *     × tier1HpFactor
 * Participants/median describe the PRIOR week (the week whose
 * telemetry sizes this one); both floors keep a cold or quiet week
 * sized for the minimum viable crowd.
 */
export function tier1HpFor(
  priorWeekParticipants: number,
  priorWeekMedianAttemptDamage: number,
  levers?: Partial<WorldBossLeverValues>,
): number {
  const resolved = resolveLevers(levers);
  const participants = Math.max(
    Math.trunc(priorWeekParticipants) || 0,
    resolved.worldBossMinParticipants,
  );
  const median = Math.max(
    Math.floor(priorWeekMedianAttemptDamage) || 0,
    resolved.worldBossColdStartMedianDamage,
  );
  return Math.max(1, Math.round(participants * median * resolved.worldBossTier1HpFactor));
}

/** Tier N+1 HP from Tier N's max: round(current × scaling), never flat. */
export function nextTierHp(currentTierHp: number, levers?: Partial<WorldBossLeverValues>): number {
  const resolved = resolveLevers(levers);
  const current = Math.max(1, Math.trunc(currentTierHp) || 1);
  return Math.max(current + 1, Math.round(current * resolved.worldBossTierScalingFactor));
}

// ---------------------------------------------------------------------------
// Payout table — the 60/40 split, paid once at weekly settlement.
// Personal leg: cumulative-damage milestones (fractions of the
// week's Tier 1 HP, so the ladder scales with the week's size).
// Communal leg: per-tier-clear payments to every contributor.
// ---------------------------------------------------------------------------

export interface WorldBossMilestoneDef {
  milestone: number;
  /** Cumulative total damage, as a fraction of the week's Tier 1 HP. */
  damageFraction: number;
  credits: number;
  xp: number;
  cacheKeys: number;
}

export const WORLD_BOSS_PERSONAL_MILESTONES: readonly WorldBossMilestoneDef[] = [
  { milestone: 1, damageFraction: 0.01, credits: 200, xp: 100, cacheKeys: 0 },
  { milestone: 2, damageFraction: 0.03, credits: 400, xp: 200, cacheKeys: 0 },
  { milestone: 3, damageFraction: 0.06, credits: 800, xp: 400, cacheKeys: 0 },
  { milestone: 4, damageFraction: 0.12, credits: 1600, xp: 800, cacheKeys: 0 },
  { milestone: 5, damageFraction: 0.25, credits: 3200, xp: 1600, cacheKeys: 1 },
];

/** Communal payment per tier cleared, to every contributor (≥1 attempt). */
export const WORLD_BOSS_COMMUNAL_PER_TIER = { credits: 300, xp: 150 } as const;
/** One communal cache key per this many tiers cleared (lever-capped). */
export const WORLD_BOSS_COMMUNAL_TIERS_PER_KEY = 3;

/** Highest personal milestone a cumulative damage total has reached (0 = none). */
export function personalMilestoneFor(totalDamage: number, tier1Hp: number): number {
  let reached = 0;
  for (const def of WORLD_BOSS_PERSONAL_MILESTONES) {
    if (totalDamage >= Math.floor(def.damageFraction * Math.max(1, tier1Hp))) {
      reached = def.milestone;
    }
  }
  return reached;
}

export interface WorldBossContributionInput {
  userId: string;
  totalDamage: number;
  attemptsCount: number;
}

export interface WorldBossPlannedPayout {
  userId: string;
  /** Highest personal milestone reached (0 = none). */
  personalMilestone: number;
  personalCredits: number;
  personalXp: number;
  personalKeys: number;
  communalCredits: number;
  communalXp: number;
  communalKeys: number;
  creditsAwarded: number;
  xpAwarded: number;
  cacheKeysAwarded: number;
}

/**
 * The settlement plan for one week — the ONE payout computation,
 * shared by the in-memory store; the SQL twin
 * (cc_settle_world_boss_week) implements the identical math over
 * the seeded milestone table, and tests pin both to the same
 * fixtures. Credits and XP scale by worldBossRewardScalar; keys
 * never scale. Contributors with zero attempts earn nothing.
 */
export function planWorldBossPayouts(input: {
  tier1Hp: number;
  tiersCleared: number;
  contributions: WorldBossContributionInput[];
  levers?: Partial<WorldBossLeverValues>;
}): WorldBossPlannedPayout[] {
  const levers = resolveLevers(input.levers);
  const scalar = levers.worldBossRewardScalar;
  const communalKeys = Math.min(
    levers.worldBossWeeklyKeyCap,
    Math.floor(Math.max(0, input.tiersCleared) / WORLD_BOSS_COMMUNAL_TIERS_PER_KEY),
  );
  const communalCredits = Math.round(
    WORLD_BOSS_COMMUNAL_PER_TIER.credits * Math.max(0, input.tiersCleared) * scalar,
  );
  const communalXp = Math.round(
    WORLD_BOSS_COMMUNAL_PER_TIER.xp * Math.max(0, input.tiersCleared) * scalar,
  );

  return input.contributions
    .filter((contribution) => contribution.attemptsCount > 0 && contribution.totalDamage > 0)
    .map((contribution) => {
      const milestone = personalMilestoneFor(contribution.totalDamage, input.tier1Hp);
      let personalCredits = 0;
      let personalXp = 0;
      let personalKeys = 0;
      for (const def of WORLD_BOSS_PERSONAL_MILESTONES) {
        if (def.milestone <= milestone) {
          personalCredits += def.credits;
          personalXp += def.xp;
          personalKeys += def.cacheKeys;
        }
      }
      personalCredits = Math.round(personalCredits * scalar);
      personalXp = Math.round(personalXp * scalar);
      return {
        userId: contribution.userId,
        personalMilestone: milestone,
        personalCredits,
        personalXp,
        personalKeys,
        communalCredits,
        communalXp,
        communalKeys,
        creditsAwarded: personalCredits + communalCredits,
        xpAwarded: personalXp + communalXp,
        cacheKeysAwarded: personalKeys + communalKeys,
      };
    });
}

// ---------------------------------------------------------------------------
// Sim def + attempt damage — the Chef prices an attempt by running
// the shared boss simulator against this def. The POOL the applier
// burns is the tier HP (health here); shield/armor mirror fractions
// of it into the sim's break pools so builds still price against
// the chassis's split.
// ---------------------------------------------------------------------------

export interface WorldBossCycleFacts {
  isoWeek: string;
  chassisId: string;
  modifierIds: string[];
  currentTier: number;
  tierHpMax: number;
  tierHpRemaining: number;
  tier1Hp: number;
  tiersCleared: number;
  settledAt: string | null;
}

/** Combined modifier fold for a week's drawn modifiers. */
export function combinedModifierFold(modifiers: WorldBossModifierDef[]): {
  bossDpsMult: number;
  attemptDamageMult: number;
  addResistances: Element[];
  shieldFractionDelta: number;
  armorFractionDelta: number;
} {
  const resistances = new Set<Element>();
  let bossDpsMult = 1;
  let attemptDamageMult = 1;
  let shieldFractionDelta = 0;
  let armorFractionDelta = 0;
  for (const modifier of modifiers) {
    bossDpsMult *= modifier.bossDpsMult;
    attemptDamageMult *= modifier.attemptDamageMult;
    modifier.addResistances.forEach((element) => resistances.add(element));
    shieldFractionDelta += modifier.shieldFractionDelta;
    armorFractionDelta += modifier.armorFractionDelta;
  }
  return {
    bossDpsMult,
    attemptDamageMult,
    addResistances: [...resistances],
    shieldFractionDelta,
    armorFractionDelta,
  };
}

/** The BossDef the simulator prices an attempt against. */
export function worldBossDefFor(cycle: WorldBossCycleFacts): BossDef {
  const chassis = WORLD_BOSS_CHASSIS_BY_ID.get(cycle.chassisId) ?? WORLD_BOSS_CHASSIS[0];
  const modifiers = cycle.modifierIds
    .map((id) => WORLD_BOSS_MODIFIER_BY_ID.get(id))
    .filter((m): m is WorldBossModifierDef => !!m);
  const fold = combinedModifierFold(modifiers);
  const resistances = [...new Set([...chassis.resistances, ...fold.addResistances])];
  const weaknesses = chassis.weaknesses.filter((element) => !resistances.includes(element));
  const shieldFraction = Math.min(0.9, Math.max(0, chassis.shieldFraction + fold.shieldFractionDelta));
  const armorFraction = Math.min(0.9, Math.max(0, chassis.armorFraction + fold.armorFractionDelta));
  return {
    id: chassis.id,
    name: chassis.name,
    dossier: chassis.dossier,
    tier: cycle.currentTier,
    level: WORLD_BOSS_LEVEL,
    health: Math.max(1, cycle.tierHpRemaining),
    shield: Math.round(cycle.tierHpMax * shieldFraction),
    armor: Math.round(cycle.tierHpMax * armorFraction),
    dps: Math.round(chassis.dpsBase * fold.bossDpsMult),
    weaknesses,
    resistances,
    mechanic: chassis.mechanic,
    tags: ['phase'],
    phases: [
      {
        id: `${chassis.id}_tier`,
        name: `Tier ${cycle.currentTier}`,
        description: chassis.mechanic.description,
        type: chassis.mechanic.checkType,
        targetValue: 0,
        recommendedCounters: [],
        failureReason: 'The tier holds.',
        successReason: 'The tier breaks.',
        eventTrigger: 'bossMechanic',
      },
    ],
    recommendedPower: 0,
    entryCost: 0,
    rematchCost: 0,
    dropTable: [],
    dedicatedDrops: [],
  };
}

/** Seconds a hunter stays engaged per attempt (the damage window). */
export const WORLD_BOSS_ATTEMPT_WINDOW_SECONDS = 120;
/** Survival floor: even a hopeless matchup lands this share of the window. */
export const WORLD_BOSS_MIN_SURVIVAL_FACTOR = 0.1;

/**
 * Attempt damage from sim output — deterministic given the sim and
 * the nonce-seeded chaos roll the Chef supplies:
 *   effectiveDPS × window × clamp(survivalScore, 0.1, 1)
 *     × (1 + chaos) × modifier attemptDamageMult
 * survivalScore ≥ 1 (the build outlasts the chassis's damage budget
 * over the kill window) earns the full window; a build that would
 * die partway lands proportionally less, floored so an attempt
 * always registers.
 */
export function attemptDamageFromSim(input: {
  effectiveDPS: number;
  survivalScore: number;
  attemptDamageMult: number;
  chaos: number;
}): number {
  const survivalFactor = Math.min(
    1,
    Math.max(WORLD_BOSS_MIN_SURVIVAL_FACTOR, Number.isFinite(input.survivalScore) ? input.survivalScore : 0),
  );
  const raw =
    Math.max(0, input.effectiveDPS) *
    WORLD_BOSS_ATTEMPT_WINDOW_SECONDS *
    survivalFactor *
    (1 + input.chaos) *
    Math.max(0, input.attemptDamageMult);
  return Math.max(1, Math.round(raw));
}

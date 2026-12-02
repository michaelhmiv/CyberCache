/**
 * Chef Worker — Authoritative Gameplay Engine
 *
 * The Chef is the SINGLE source of truth for all gameplay outcomes.
 * It runs on Railway (your server), not in the player's browser.
 *
 * What the Chef owns:
 *   - Tick claim processing (probabilities, rewards)
 *   - Item generation (weapons, shields, classMods, relics, ordnance)
 *   - Survival damage computation
 *   - Kill cycle resolution
 *   - Boss fight verification
 *
 * What the Chef does NOT own:
 *   - UI rendering (that's the React app)
 *   - Animation display
 *   - Cosmetic previews
 *
 * The Chef imports the same TypeScript generators as the client
 * (src/lib/generators/*) — ONE source of truth, zero code drift.
 */

import { createTickRng } from '../lib/rng/tickRng';
import { generateWeapon } from './lib/generators/weaponGenerator';
import { generateShield } from './lib/generators/shieldGenerator';
import { generateClassMod } from './lib/generators/classModGenerator';
import { generateRelic } from './lib/generators/relicGenerator';
import { generateOrdnance } from './lib/generators/ordnanceGenerator';
import { generateVehicle } from './lib/generators/vehicleGenerator';
import {
  VEHICLE_DROP_SHARE,
  conditionFraction,
  effectiveVehicleYield,
  vehicleAffixTotals,
  vehicleBurnPerTick,
  vehicleDecayPerTick,
  vehicleMaterialBonusChance,
} from '../lib/vehicles/vehicles';
import type { Vehicle } from '../types/items';
import {
  ROAMING_AREAS,
  getRoamingArea,
  rollAreaDropKind,
  rollAreaMaterialFind,
  buildAreaWeaponDropOptions,
} from '../constants/roamingAreas';
import type { GearItem } from '../types/items';
import { REGION_1_BOSSES } from '../constants/bosses';
import { sumActivityModifier } from '../lib/stats/activityModifiers';
import type { ActivityKind } from '../types/activity';
import { ConsumableType, DropSource, Element, MaterialType, Rarity } from '../types/game';
import { RARITIES } from '../constants/rarities';
import { CONSUMABLES } from '../constants/consumables';
import {
  ELITE_ESCALATION_CHANCE,
  ELITE_HP_MULTIPLIER,
  ELITE_RARITY_FLOOR,
  EVENT_CHANCE_BASE,
  EVENT_CHANCE_MAX,
  SIGNATURE_MATERIAL_FIND_CHANCE,
  pickRoamingEvent,
  peekRoamingEvent,
  signatureMaterialForArea,
  type RoamingEventDef,
} from '../content/roamingEvents';
import { CACHE_KEY_CHANCE, GEAR_DROP_CHANCE, MATERIAL_FIND_CHANCE } from '../content/roamingRates';
import { HOT_AREA_DANGER_MULTIPLIER, HOT_AREA_MATERIAL_BONUS, HOT_AREA_YIELD_BONUS } from '../content/hotArea';
import {
  endlessEncounterForDepth,
  endlessMilestoneRarityWeights,
  endlessMutatorFold,
  endlessMutatorsByIds,
  endlessRewardsForDepth,
  isEndlessMilestoneDepth,
  type EndlessEncounterDef,
  type EndlessLeverValues,
} from '../content/endless';
import type { CacheRankBonuses } from '../content/cacheRank';
import {
  ACTION_SKILL_DEFS,
  type ActionSkillFirePlan,
} from '../content/actionSkills';
import {
  WORLD_BOSS_MODIFIER_BY_ID,
  attemptDamageFromSim,
  combinedModifierFold,
  fnv1a,
  worldBossDefFor,
  type WorldBossCycleFacts,
} from '../content/worldBoss';
import { getEligibleLegendaryEffects } from '../constants/legendaryEffects';
import {
  getBossConsumableUsage,
  getBossRiskModifiers,
  simulateBoss,
  type BossSimulationInput,
} from '../lib/simulation/bossSimulator';
import {
  applyLegendaryEffects,
  getInsuranceFraudRefundChance,
  getSalvageRightsScrapMult,
  hasJackpot,
  hasSecondOpinion,
} from '../lib/legendaryEffects';
import { salvageScrap } from './writes/store';
import {
  stampDropReceipt,
  weightRecord,
  type DropEnemyRelation,
  type DropFoundVia,
} from './dropReceipts';
import { resolveRarityWeights } from '../content/lootResolver';
import type { BossAttemptResult } from '../types/boss';
import { resolveAreaMonsters, pickAreaMonster } from '../lib/combat/areaMonsterSelector';
import { pickNextTarget } from '../lib/combat/killCycleHelpers';
import { computePlayerDamageVsMonster } from '../lib/combat/damageContract';
import { computeMonsterDamageVsHunter, type HunterSurvivalStats } from '../lib/combat/damageContract';
import {
  SHIELD_BEHAVIOR_TUNING,
  ampDamageMultiplier,
  shieldBehaviorOf,
  shieldRechargeAmount,
} from '../lib/combat/shieldBehaviors';
import { computeEffectiveDpsFromGear } from '../lib/combat/loadoutSurvival';
import {
  activateFromInventory,
  reconcileRoamingStateWithInventory,
  processTick,
  getSurvivalState,
  buildActiveBuffs,
  isBufferConsumable,
  bufferHealPerUnit,
  type RoamingConsumableState,
  type LoadoutConsumableSlots,
} from '../lib/consumables/roamingConsumableEngine';

// --- Types ---

export interface ClaimRequest {
  playerId: string;
  areaId: string;
  ticks: number;
  tickCount: number; // monotonically increasing nonce
  playerLevel: number;
  /** Idle economy modifiers from equipped gear. */
  idleMods?: {
    offlineEarningsMod: number;
    scrapYieldMod: number;
    rareDropChanceMod: number;
  };
  /**
   * Skill tree bonuses (Scavenger tree affects idle economy). Routes
   * populate this from server records (skillBonusesFromRecords over
   * profiles.skill_spends + the equipped class mod); a request body's
   * copy is overridden by the claim route and never reaches here.
   */
  skillBonuses?: Record<string, number>;
  /**
   * Cache Rank bonuses (Cache Rank slice, 0031): resolved by the
   * claim routes from profiles.cache_rank_spends through
   * src/content/cacheRank.ts — never from the client body. Applied
   * LAST in each multiplier stack (after gear/skill/activity/hot
   * multipliers). Absent = all-zero (direct engine calls in tests).
   */
  cacheRankBonuses?: CacheRankBonuses;
  /**
   * Maximum ticks to process. Foreground live claims use 20;
   * offline settlement uses Infinity (capped by elapsed time only).
   * Default: 20 for backward compatibility.
   */
  maxTicks?: number;
  /**
   * Activity modifiers computed by the client from equipped gear via
   * `sumActivityModifier`. The Chef applies these to roaming rewards.
   * In a future enforcement pass the Chef will re-derive them from
   * player inventory for server-authoritative verification.
   */
  activityMods?: Record<string, number>;
  /**
   * Equipped gear objects. Routes populate this from the server's
   * equipped item_instances records (ChefGameplayStore.getEquippedGear);
   * a request body's copy is overridden by the claim route and never
   * reaches the engine (trust hardening, Phase 0 Slice 6).
   */
  equippedGear?: GearItem[];
  /** Effective DPS from the client's loadout (for kill cycle simulation). */
  effectiveDps?: number;
  /** Current kill cycle state from the client (for server-authoritative simulation). */
  killCycle?: {
    currentTargetId: string | null;
    currentTargetHp: number;
    currentTargetHpMax: number;
    monstersKilledCount: number;
    totalKills: number;
    lastKilledMonsterId: string | null;
  };
  /**
   * Authoritative starting survival HP and shield for the claim.
   * Foreground routes populate this exclusively from server-persisted
   * `profiles.roaming_survival_state` (migration 0106) and canonical
   * gear/level ceilings — never from the client request body.
   */
  survival?: {
    currentHp: number;
    shieldHp: number;
    maxHp: number;
    /**
     * Nova arm state (Phase 2c): false after a burst fired, until the
     * shield is restored above the re-arm threshold. Round-tripped
     * through the claim result; when absent, the engine derives it
     * from the shield's charge vs the threshold.
     */
    shieldNovaArmed?: boolean;
    /**
     * Death-loop trickle guard (owner ruling 2026-11-02): whether the
     * presence trickle (per-tick credit/scrap/XP accrual + the
     * per-tick loot roll) is armed for this life. The engine arms it
     * on any kill and disarms it on death; the result round-trips the
     * end state. Absent = armed when entering alive (a fresh life has
     * no death to answer for); it only ever turns false through an
     * in-sim death, so existing mid-life players never hiccup.
     */
    trickleArmed?: boolean;
    /**
     * @deprecated Ignored by the engine: mitigation is re-derived
     * server-side from the equipped shield in equippedGear (the
     * ticker never sent this field, which is why roaming mitigation
     * was silently 0 while the snapshot displayed it).
     */
    mitigation?: number;
  };
  /** @deprecated Slots removed — engine activates from inventory directly. */
  loadoutConsumables?: LoadoutConsumableSlots;
  /**
   * Banked fractional scrap from the profile (0 <= x < 1). Set by the
   * claim routes from the DB (profiles.scrap_remainder, migration 0009);
   * never trusted from the client body — the routes overwrite it.
   */
  scrapRemainder?: number;
  /** Banked fractional credits from the profile (migration 0010); routes set it, never the client. */
  creditsRemainder?: number;
  /** Banked fractional XP from the profile (migration 0010); routes set it, never the client. */
  xpRemainder?: number;
  /**
   * Banked fractional cache-key remainder from the profile
   * (migration 0082); routes set it, never the client. Roaming pays
   * whole keys directly at CACHE_KEY_CHANCE — the fraction is
   * silent settlement bookkeeping, never a visible currency.
   */
  keysRemainder?: number;
  /**
   * The profile's settled-tick watermark (profiles.last_claimed_tick)
   * at claim time: set by the claim routes from the DB — never the
   * client body, which carries only the tickCount it proposes. The
   * engine clamps the simulated window to the unsettled suffix
   * (lastClaimedTick, tickCount] (claim-overlap guard, 2026-11-06):
   * per-tick RNG is seeded by tick NUMBER, so re-simulating settled
   * ticks would re-pay them. Absent (direct engine calls) the window
   * stands exactly as sent.
   */
  lastClaimedTick?: number;
  /** Consumable inventory count map (server-authoritative, read from DB by claim route). */
  consumableInventory?: Record<string, number>;
  /**
   * Unit quality profile per consumable type (crafting §2.4): built
   * by the claim routes from the player's batch rows via
   * buildConsumableQualityProfile — never from the client body. The
   * roaming engine prices every consumable effect at the quality of
   * the units actually drawn; absent (direct engine calls) every unit
   * reads 100, the pre-slice behavior.
   */
  consumableQualityProfile?: Record<string, number[]>;
  /** Prior roaming consumable state (carried from previous claim). */
  roamingConsumableState?: RoamingConsumableState;
  /** Mastery levels for interval reductions. */
  masteryLevels?: Record<string, number>;
  /**
   * Live economy levers (economy observability slice, 0018): resolved
   * by the claim routes from the EconomyConfig accessor — never from
   * the client body — and applied over the shipped constants below.
   * Absent fields fall back to KEY_CHANCE and a 1.0 scalar, so
   * direct engine calls (tests, determinism pins) are unchanged.
   */
  economy?: {
    /** Per-tick cache key chance before activity mods (0082). */
    cacheKeyChance?: number;
    /** Multiplier on the Legendary weight of area drop tables. */
    roamingLegendaryScalar?: number;
    /** Multiplier on the equipped vehicle's yield bonus (vehicleYieldScalar lever). */
    vehicleYieldScalar?: number;
    /** Base per-tick roaming event chance (eventChanceBase lever). */
    eventChanceBase?: number;
    /** Named-elite escalation chance (eliteEscalationChance lever). */
    eliteEscalationChance?: number;
    /** Material-find chance bonus when the claim's area is the daily hot area. */
    hotAreaMaterialBonus?: number;
    /** Credits/XP yield bonus when the claim's area is the daily hot area. */
    hotAreaYieldBonus?: number;
    /**
     * Weekly-leaderboard drop luck (0035): the player's active buff
     * fraction, resolved by the claim routes from leaderboard_drop_
     * buffs — never from the client body. While > 0, Epic/Legendary
     * rarity weights in the drop roll multiply by (1 + bonus).
     * Absent/0 = the shipped weights, bit-identical.
     */
    dropLuckBonus?: number;
  };
  /**
   * True when the claim's area is today's daily hot area — derived by
   * the routes from the SERVER's UTC date (src/content/hotArea.ts),
   * never from the request body. The engine applies the yield/material
   * bonuses and the danger multiplier; the client derives the same
   * value from the date for display only.
   */
  hotArea?: boolean;
  /**
   * The equipped vehicle, derived by the claim routes from the
   * server's own records (the equipped item_instances row's payload
   * + condition columns, and profiles.vehicle_fuel) — never from the
   * request body. Absent/null = roaming on foot at ×1.0. Boss
   * attempts never carry this: vehicles do not affect boss sims.
   */
  vehicle?: {
    vehicle: Vehicle;
    conditionCurrent: number;
    conditionMax: number;
    /** Fuel units in the tank at claim start (profiles.vehicle_fuel). */
    fuelUnits: number;
  } | null;
  /**
   * Which claim surface is running (AL-1, 0070): the foreground claim
   * route leaves this unset ('roam'); the offline settlement route
   * sets 'offline'. Set by the ROUTES from their own identity — never
   * read from the client body. Used only to stamp drop receipts
   * (foundVia) on generated items; it changes no outcome.
   */
  source?: 'roam' | 'offline';
}

export interface ClaimResult {
  actionType: 'cc_claim_roaming_rewards';
  profile: Record<string, unknown>;
  rewards: {
    ticks: number;
    creditsAwarded: number;
    /** Fractional credits left banked on the profile after this claim (0 <= x < 1). */
    creditsRemainder: number;
    scrapAwarded: number;
    /** Fractional scrap left banked on the profile after this claim (0 <= x < 1). */
    scrapRemainder: number;
    xpAwarded: number;
    /** Fractional XP left banked on the profile after this claim (0 <= x < 1). */
    xpRemainder: number;
    /** Whole cache keys this claim pays (fractional accrual floored + event/jackpot wholes). */
    cacheKeysAwarded: number;
    /** Fractional key remainder left banked on the profile after this claim (0 <= x < 1). */
    cacheKeyRemainder: number;
    materials: Record<string, number>;
    essences: Record<string, number>;
    killsRecorded: number;
  };
  /** Generated drops: gear, plus vehicle instances (kind 'vehicle' when stored). */
  items: Array<GearItem | Vehicle>;
  feedEvents: unknown[];
  /** Server-authoritative kill cycle state for client synchronization. */
  killCycle: {
    currentTargetId: string | null;
    currentTargetHp: number;
    currentTargetHpMax: number;
    monstersKilledCount: number;
    totalKills: number;
    lastKilledMonsterId: string | null;
  };
  /** Server-authoritative survival HP for client synchronization. */
  survival: {
    currentHp: number;
    shieldHp: number;
    isDead: boolean;
    /**
     * The monster whose hit killed the hunter DURING this claim, with
     * the area it happened in — null when this claim did not kill
     * (including when the hunter was already dead on entry). The claim
     * route persists this as the server death record
     * (profiles.death_state, migration 0013) and the client feeds it
     * to the survival slice's die()/death log.
     */
    killedBy: { monsterId: string; monsterName: string; areaId: string } | null;
    /** Epoch ms of the killing tick (feed-event clock), null when killedBy is null. */
    diedAt: number | null;
    /** Nova arm state at claim end (Phase 2c) — the client round-trips it. */
    shieldNovaArmed: boolean;
    /** Trickle arm state at claim end (death-loop guard) — the client round-trips it. */
    trickleArmed: boolean;
    medKitBuffer: number;
    nanoSwarmTicksRemaining: number;
    adrenalineActive: boolean;
    shieldCellResistance: number;
  };
  /**
   * Vehicle outcome for this claim (Phase 2b). The routes persist
   * fuelUnitsRemaining + conditionCurrent through cc_apply_vehicle_
   * usage; the client renders status from it. equipped=false means
   * the whole claim ran on foot.
   */
  vehicle: {
    equipped: boolean;
    vehicleClassId: string | null;
    /** Ticks the yield bonus was active (fueled) during this claim. */
    activeTicks: number;
    ticks: number;
    fuelUnitsStart: number;
    fuelUnitsRemaining: number;
    fuelConsumed: number;
    conditionStart: number;
    conditionCurrent: number;
    conditionMax: number;
    /** Why the bonus was off for the whole claim, when it was. */
    inactiveReason: 'no_vehicle' | 'out_of_fuel' | null;
  };
  /**
   * Roaming events that fired during this claim (overhaul): the routes
   * persist these to the verified action ledger as `roaming.event`
   * rows so realized event EV is measurable, and `eliteKills` as
   * `roaming.elite_kill` rows for mastery credit. Payouts themselves
   * already flow through the ordinary rewards/items channels.
   */
  eventsFired: Array<{ eventId: string; name: string; family: string; tick: number }>;
  /** Escalated named-elite kills during this claim. */
  eliteKills: number;
  /** Consumables consumed during this claim batch (for inventory decrement). */
  consumedConsumables: Record<string, number>;
  /** Updated roaming consumable state (for next claim's input). */
  roamingConsumableState?: RoamingConsumableState;
  /** Active buff display data (for client UI). */
  activeBuffs?: Array<{
    consumableId: string;
    slot: string;
    remainingMs: number;
    remainingBuffer?: number;
    remainingTicks?: number;
    armed?: boolean;
    remainingBurstSeconds?: number;
    ordnanceNextFireSeconds?: number;
  }>;
}

export interface BossAttemptRequest extends Omit<BossSimulationInput, 'boss'> {
  playerId: string;
  bossId: string;
  attemptNonce: number;
  /**
   * Entry fee for this attempt, derived SERVER-SIDE by the verify-boss
   * route from the boss def via the shared bossFees derivation:
   * half the entryCost until the boss's first victory, rematchCost once it
   * has been defeated — never trusted from the request body. The
   * Chef folds it into the attempt's net credits delta; the applier
   * records it and guards affordability. 0 when unset (direct engine
   * calls in tests).
   */
  entryFee?: number;
  /**
   * Live economy levers (economy observability slice, 0018): resolved
   * by the verify-boss route from the EconomyConfig accessor — never
   * from the client body. Absent = BOSS_DEDICATED_DROP_CHANCE.
   */
  economy?: {
    /** Probability the guaranteed victory roll is a dedicated drop. */
    bossDedicatedChance?: number;
    /**
     * Weekly-leaderboard drop luck (0035): the player's active buff
     * fraction, resolved by the verify-boss route from leaderboard_
     * drop_buffs — never from the client body. The dedicated-drop
     * chance multiplies by (1 + bonus). Absent/0 = unchanged.
     */
    dropLuckBonus?: number;
  };
  /**
   * Action skill fire plan (Action Skill slice, 0030): resolved by
   * the verify-boss route from the player's OWN server records
   * (recorded selection + keystone qualification) and the live
   * levers — never from the client body, which carries only a boolean
   * fire intent. The applier re-validates selection, qualification,
   * and charge under the row lock before spending the pool. Absent =
   * no fire this attempt.
   */
  actionSkillFire?: ActionSkillFirePlan | null;
  /**
   * Cache Rank bonuses (Cache Rank slice, 0031): resolved by the
   * verify-boss route from profiles.cache_rank_spends — never from
   * the client body. XP/credits/scrap apply to the victory rewards
   * last; damage/max HP reach the sim through the merged
   * skillBonuses keys (cacheRankDamageBonus / cacheRankMaxHpBonus).
   * Absent = all-zero.
   */
  cacheRankBonuses?: CacheRankBonuses;
}

export interface BossAttemptChefResult {
  actionType: 'cc_apply_boss_attempt';
  profile: Record<string, unknown>;
  result: BossAttemptResult;
  creditsDelta: number;
  xpAwarded: number;
  /** Scrap credited by Second Opinion's auto-scrapped twin roll (0 otherwise). */
  scrapAwarded: number;
  /** Second Opinion detail when it fired: the discarded twin and its scrap value. */
  secondOpinionScrap: {
    name: string;
    rarity: string;
    combatPower: number;
    scrapAwarded: number;
  } | null;
  loot: GearItem[];
  items: GearItem[];
  consumedConsumables: Record<string, number>;
  extraLoot: boolean;
  bonusLootRolls: number;
  /** Entry fee charged for this attempt (server-derived; see BossAttemptRequest). */
  entryFee: number;
  /** True when the guaranteed victory roll landed on a dedicated drop. */
  dedicatedDropAwarded: boolean;
  unlockedBossId?: string;
  telemetry: {
    serverRolled: true;
    adjustedWinChance: number;
    effectiveDps: number;
    timeToKill: number;
  };
}

// --- Constants ---

const TICK_MS = 3000;
// The roaming faucet's base rates live in ONE owner —
// src/content/roamingRates.ts — shared with the client displays so a
// tuning change can never again leave the UI promising a stale rate.
// Chest odds (the 60/32/8 displayed to players) are a separate table
// and do not move.
const GEAR_THRESHOLD = GEAR_DROP_CHANCE;
export const KEY_CHANCE = CACHE_KEY_CHANCE;
const MATERIAL_CHANCE = MATERIAL_FIND_CHANCE;

function clampChance(value: number): number {
  return Math.max(0, Math.min(0.98, value));
}

function bossAttemptId(playerId: string, bossId: string, nonce: number): string {
  return `boss_${playerId}_${bossId}_${nonce}`;
}

// --- Chef Implementation ---

/**
 * Process a single roaming tick claim.
 *
 * This is the authoritative engine. It:
 *   1. Seeds the deterministic RNG from (playerId, areaId, tickCount)
 *   2. For each tick, rolls the cumulative probability:
 *      - gear (22%): generates the actual item using the TypeScript generators
 *      - material/essence (8%): awards materials/essences
 *      - kill (rest): awards base credits/XP/scrap
 *      Cache keys accrue fractionally per tick alongside (0082) —
 *      they are not a roll band.
 *   3. Returns complete results for Supabase persistence
 *
 * The client NEVER generates items. The client sends a claim, the Chef
 * processes it, and the client receives the canonical result.
 */
export function processRoamingClaim(
  request: ClaimRequest,
  // Test seam only: a caller-supplied combat-roll source replaces
  // the tick-seeded ':damage'/':survival' streams for the whole
  // claim. The production routes pass nothing and always get the
  // seeded streams; the shield suites use a constant here to pin
  // hit outcomes (the role Math.random stubs used to play, before
  // the combat rolls were seeded — issue #552).
  opts?: { combatRng?: () => number },
): ClaimResult {
  const { playerId, areaId, ticks: requestedTicks, tickCount, playerLevel, equippedGear } = request;

  // Server-authoritative idle mods: re-derive from equippedGear instead of
  // trusting client-supplied idleMods. This prevents a buggy/malicious
  // client from inflating credits/scrap by reporting higher modifiers
  // than their gear actually provides.
  const serverIdleMods = { offlineEarningsMod: 0, scrapYieldMod: 0, rareDropChanceMod: 0 };
  for (const gear of equippedGear ?? []) {
    const isWeapon = 'weaponType' in gear;
    const topOffline = 'offlineEarningsMod' in gear ? (gear.offlineEarningsMod ?? 0) : 0;
    const topScrap = 'scrapYieldMod' in gear ? (gear.scrapYieldMod ?? 0) : 0;
    const topRare = 'rareDropChanceMod' in gear ? (gear.rareDropChanceMod ?? 0) : 0;
    let affixOffline = 0;
    let affixScrap = 0;
    let affixRare = 0;
    if ('affixes' in gear && Array.isArray(gear.affixes)) {
      for (const affix of gear.affixes as Array<{ stat?: string; value?: number }>) {
        if (affix.stat === 'offlineEarningsMod') affixOffline += affix.value ?? 0;
        if (affix.stat === 'scrapYieldMod') affixScrap += affix.value ?? 0;
        if (affix.stat === 'rareDropChanceMod') affixRare += affix.value ?? 0;
      }
    }
    // bakeWeaponAffixes sums weapon idle affixes into top-level weapon fields
    // while keeping the affix rows; take the baked top-level value when present
    // so weapon idle affixes are never double-counted.
    serverIdleMods.offlineEarningsMod += isWeapon ? (topOffline !== 0 ? topOffline : affixOffline) : (topOffline + affixOffline);
    serverIdleMods.scrapYieldMod += isWeapon ? (topScrap !== 0 ? topScrap : affixScrap) : (topScrap + affixScrap);
    serverIdleMods.rareDropChanceMod += isWeapon ? (topRare !== 0 ? topRare : affixRare) : (topRare + affixRare);
  }

  // The primary weapon for legendary-effect purposes. The client builds
  // equippedGear in loadout slot order (primary, secondary, heavy, then
  // the other slots — see idleTickerSlice's claim submission), so the
  // first weapon in the array is the primary-slot weapon. Salvage Rights
  // and Jackpot key off it ("kills with this weapon").
  const primaryWeapon =
    (equippedGear ?? []).find((g): g is import('../types/items').Weapon => 'weaponType' in g) ?? null;

  // Slot identification from the flat equippedGear array. The item
  // types are structurally distinct: a ClassMod is the only affix
  // carrier with `treeBonus`; a Relic is the affix carrier with no
  // weaponType/damage/hp/treeBonus; a Shield is the only item with
  // `mitigation`. The previous predicates keyed the "relic" lookup on
  // "affixes and no damage/hp fields", which matches the CLASS MOD
  // first in slot order (primary, secondary, heavy, shield, classMod,
  // relic, ordnance) — so roaming silently read the class mod as the
  // relic and the real relic's affixes (bossDamageMod, xpBoostMod,
  // idle mods) never reached this engine. The boss path never had the
  // bug: it receives explicit slots.
  const slotClassMod =
    (equippedGear ?? []).find((g) => 'treeBonus' in g) ?? null;
  const slotRelic =
    (equippedGear ?? []).find(
      (g) =>
        'affixes' in g &&
        !('weaponType' in g) &&
        !('damage' in g) &&
        !('hp' in g) &&
        !('treeBonus' in g) &&
        // A vehicle payload carries affixes too — it is never a relic.
        // (Routes keep vehicles out of equippedGear entirely; this is
        // the engine-level guard for direct callers.)
        !('vehicleClassId' in g),
    ) ?? null;
  const slotShield =
    (equippedGear ?? []).find((g): g is import('../types/items').Shield => 'mitigation' in g) ?? null;
  // Shield mitigation, re-derived server-side from the equipped shield
  // — the same value the mechanics snapshot displays. The claim body
  // carries no mitigation (the ticker never sent one, so roaming
  // mitigation was always 0 while the snapshot advertised it).
  const serverMitigation = slotShield?.mitigation ?? 0;
  // Shield behavior (Phase 2c), re-derived server-side from the same
  // equipped shield — never from the claim body. Legacy shields (no
  // behavior field) resolve to Standard and the claim runs exactly as
  // before. Definitions live in shieldBehaviors.ts, shared with the
  // boss sim.
  const shieldBehavior = shieldBehaviorOf(slotShield);
  const shieldCapacity = slotShield?.hp ?? 0;
  // Passive recharge rate (owner ruling 2026-11-10), re-derived
  // server-side from the same equipped shield — the generated stat
  // the loot cards print (Turtle shields carry their halved rate in
  // the stat itself). Consumed by the per-tick recharge at the foot
  // of the tick loop through shieldRechargeAmount.
  const shieldRechargeRate = slotShield?.rechargeRate ?? 0;

  // Skill bonuses arrive already server-derived: the claim and
  // settlement routes rebuild them from profiles.skill_spends + the
  // equipped class mod (skillBonusesFromRecords) and override any
  // body copy, so this record is the player's earned bonuses — the
  // trust hardening (Phase 0 Slice 6) closed the era where this was
  // whatever the client claimed, economy rates included.
  const skillBonuses = request.skillBonuses ?? {};

  const area = getRoamingArea(areaId);
  // Credits accrue unrounded too (fractional accumulation, migration
  // 0010): the old Math.round(0.75) = 1 per tick overpaid the designed
  // 15/min rate by a third. Whole credits pay out at claim end.
  const creditsPerTick = (area.idleCreditsPerMinute || 15) / 20;
  // Scrap accrues UNROUNDED (fractional accumulation): at the real area
  // rates (3-5/min) the old Math.round(rate / 20) was 0, so roaming paid
  // no scrap and every scrap multiplier multiplied zero. Whole scrap is
  // paid out at claim end; the fraction banks on the profile (0009).
  const scrapPerTick = (area.idleScrapPerMinute || 3) / 20;
  const xpPerTick = area.idleXpPerTick || 1.0;

  // Merge idle economy modifiers from gear + skill tree.
  const gearOfflineMult = 1 + serverIdleMods.offlineEarningsMod;
  const skillOfflineBonus = skillBonuses.offlineEarnings || 0;
  const offlineMult = gearOfflineMult + skillOfflineBonus;

  const gearScrapMult = 1 + serverIdleMods.scrapYieldMod;
  const skillScrapBonus = skillBonuses.scrapYield || 0;
  const scrapMult = gearScrapMult + skillScrapBonus;

  // rareDropChance from gear + skills (structural wiring — threshold adjustment deferred)
  const totalRareDropMod = serverIdleMods.rareDropChanceMod + (skillBonuses.rareDropChance || 0);

  // Activity modifiers from equipped gear (procedural — Borderlands-style).
  // Re-derived server-side from the equippedGear array to prevent
  // client-supplied activityMods from inflating rewards.
  const effectiveActivityMods = sumActivityModifier(equippedGear ?? [], 'roaming_loot' as ActivityKind);
  const activityCreditsMult = 1 + (effectiveActivityMods.creditsPerKill ?? 0);
  const activityScrapMult = 1 + (effectiveActivityMods.scrapYieldMod ?? 0);
  // Plain xpBoostMod affixes on the relic and class mod (the relic
  // generator emits them at category 'idle', so sumActivityModifier —
  // activity-category only — never sees them). The boss path and the
  // mechanics snapshot both count these; roaming used to ignore them,
  // so a "+% XP Gain" relic paid out everywhere except while roaming.
  let gearXpBoostMod = 0;
  for (const slotItem of [slotRelic, slotClassMod]) {
    if (!slotItem || !('affixes' in slotItem) || !Array.isArray(slotItem.affixes)) continue;
    for (const affix of slotItem.affixes as Array<{ stat?: string; value?: number }>) {
      if (affix.stat === 'xpBoostMod') gearXpBoostMod += affix.value ?? 0;
    }
  }
  const activityXpMult = 1 + (effectiveActivityMods.xpBoostMod ?? 0) + gearXpBoostMod + (skillBonuses.xpBoostMod ?? 0);
  const activityRareDropBonus = effectiveActivityMods.rareDropChanceMod ?? 0;
  const activityKeyBonus = effectiveActivityMods.cacheKeyChance ?? 0;
  const activityMaterialBonus = effectiveActivityMods.materialFindChance ?? 0;

  // Salvage Rights (legendary): +50% scrap while the primary weapon
  // carries the effect — a real factor in the same multiplier stack as
  // gear/skill/activity scrap modifiers. (This field used to be set on
  // applyLegendaryEffects' return value, which no caller ever read.)
  const legendaryScrapMult = getSalvageRightsScrapMult(primaryWeapon);

  // Hot area (src/content/hotArea.ts): the routes derived
  // request.hotArea from the server's UTC date. The yield bonus folds
  // into the per-tick credit/XP rates here; the material-find bonus
  // and the danger multiplier apply inside the loop. The event table
  // itself is unchanged — a hot area changes yield, not luck.
  const isHotAreaClaim = request.hotArea === true;
  const hotYieldMult = isHotAreaClaim ? 1 + (request.economy?.hotAreaYieldBonus ?? HOT_AREA_YIELD_BONUS) : 1;
  const hotMaterialMult = isHotAreaClaim ? 1 + (request.economy?.hotAreaMaterialBonus ?? HOT_AREA_MATERIAL_BONUS) : 1;

  // Cache Rank (0031): the resolved bonuses multiply LAST, after the
  // gear/skill/activity/hot stacks — the fixed composition order.
  const cacheRank = request.cacheRankBonuses;
  const effectiveCreditsPerTick = creditsPerTick * offlineMult * activityCreditsMult * hotYieldMult * (1 + (cacheRank?.credits ?? 0));
  const effectiveScrapPerTick = scrapPerTick * scrapMult * activityScrapMult * legendaryScrapMult * (1 + (cacheRank?.scrap ?? 0));
  // XP likewise (0010): rates like 1.2/tick used to round down to 1.
  const effectiveXpPerTick = xpPerTick * activityXpMult * hotYieldMult * (1 + (cacheRank?.xp ?? 0));

  // Clamp ticks to maxTicks (foreground: 20; offline settlement: Infinity)
  const maxTicks = request.maxTicks ?? 20;
  let ticks = Math.max(1, Math.min(requestedTicks, maxTicks));

  // Claim-overlap guard (owner ruling 2026-11-06): the window a claim
  // simulates is (tickCount − ticks, tickCount], and every per-tick
  // RNG stream is seeded by tick NUMBER — so a window that reaches
  // back over already-settled ticks (tickCount − ticks <
  // lastClaimedTick) re-simulates those ticks and RE-PAYS them: keys,
  // XP, loot, kills, storm-doubled key ticks, everything. The shipped
  // client never overlaps (its serial advances by exactly the ticks
  // it claims), but the server cannot rely on client shape: only the
  // unsettled suffix simulates and pays. The routes guarantee the
  // suffix is non-empty — the claim route refuses tickCount <=
  // lastClaimedTick with the standing 409 before the engine runs, and
  // offline settlement constructs tickCount = watermark + ticks — so
  // ticks stays >= 1 here. Honest (non-overlapping) claims are
  // untouched: their window start is already past the watermark.
  if (request.lastClaimedTick != null && request.lastClaimedTick > tickCount - ticks) {
    ticks = tickCount - request.lastClaimedTick;
  }

  // Fractional credits accumulator, seeded from the profile bank (0010).
  let creditsFraction = Math.min(Math.max(request.creditsRemainder ?? 0, 0), 0.999999);
  // Fractional scrap accumulator, seeded from the profile's banked
  // remainder so fractions carry across claims (clamped to [0, 1)).
  let scrapFraction = Math.min(Math.max(request.scrapRemainder ?? 0, 0), 0.999999);
  // Fractional XP accumulator, seeded from the profile bank (0010).
  let xpFraction = Math.min(Math.max(request.xpRemainder ?? 0, 0), 0.999999);
  // Cache keys (0082): whole keys accrue fractionally per tick into
  // keysFraction (seeded from the profile bank, migration 0082) and
  // floor out at claim end like the other claim currencies; discrete
  // whole-key pays (the kill-cycle jackpot) land in keysAwarded.
  let keysFraction = Math.min(Math.max(request.keysRemainder ?? 0, 0), 0.999999);
  let keysAwarded = 0;
  let killsRecorded = 0;
  const materials: Record<string, number> = {};
  const essences: Record<string, number> = {};
  const generatedItems: Array<GearItem | Vehicle> = [];
  const feedEvents: unknown[] = [];

  const now = Date.now();

  // --- Combat state initialization ---
  // Seed from the request's optional killCycle and survival state.
  // The client sends its current state; the Chef simulates forward and
  // returns authoritative state that the client syncs to.
  //
  // Server-authoritative DPS: re-derive from the equippedGear array
  // instead of trusting the client's effectiveDps value. This prevents
  // a malicious/buggy client from inflating killsRecorded by reporting
  // a higher DPS than their gear actually produces.
  const serverDerivedDps = computeEffectiveDpsFromGear({
    weapons: (request.equippedGear ?? []).filter((g): g is import('../types/items').Weapon => 'weaponType' in g),
    ordnance: (request.equippedGear ?? []).find((g) => 'damage' in g && !('weaponType' in g)) ?? null,
    relic: slotRelic,
    classMod: slotClassMod,
    skillDpsMult: 1 + (request.skillBonuses?.dps ?? 0) + (cacheRank?.damage ?? 0),
    skillStatusChance: request.skillBonuses?.statusChance ?? 0,
  });
  const effectiveDps = serverDerivedDps;
  const roster = resolveAreaMonsters(area);

  // Kill cycle state
  let kcTargetId: string | null = request.killCycle?.currentTargetId ?? null;
  let kcTargetHp = request.killCycle?.currentTargetHp ?? 0;
  let kcTargetHpMax = request.killCycle?.currentTargetHpMax ?? 0;
  let kcMonstersKilled = request.killCycle?.monstersKilledCount ?? 0;
  let kcTotalKills = request.killCycle?.totalKills ?? 0;
  let kcLastKilledId: string | null = request.killCycle?.lastKilledMonsterId ?? null;

  // Survival state
  let survHp = request.survival?.currentHp ?? 0;
  let survShield = request.survival?.shieldHp ?? 0;
  const survMaxHp = request.survival?.maxHp ?? 700;
  let survDead = survHp <= 0;
  // Death attribution for THIS claim: set only when the sim's own hit
  // takes the hunter from alive to dead (a hunter who enters the claim
  // already dead has no new killer — the standing death record, if
  // any, remains the truth).
  let survKilledBy: ClaimResult['survival']['killedBy'] = null;
  let survDiedAt: number | null = null;
  // Nova arm state for this claim (Phase 2c): the client's round-trip
  // wins; when absent, a shield charged at or above the re-arm
  // threshold is presumed armed (it either never fired or has since
  // recharged past the threshold — the two are indistinguishable
  // without the flag, and the threshold rule is the standing law).
  let shieldNovaArmed =
    request.survival?.shieldNovaArmed ??
    (shieldCapacity > 0 &&
      survShield >= SHIELD_BEHAVIOR_TUNING.novaRearmThreshold * shieldCapacity);

  // Death-loop trickle guard (owner ruling 2026-11-02): the presence
  // trickle — per-tick credit/scrap/XP accrual and the per-tick loot
  // roll (gear / field-sweep materials) — pays only while
  // the hunter has killed at least one hostile since their last
  // death. Entering a claim already dead starts disarmed; entering
  // alive with no flag starts armed (fresh life). Kills re-arm (see
  // the kill sites); deaths disarm (see the death sites). Without
  // this, a hunter dying on loop in a top area accrued its trickle
  // at full rate — death gated the kill cycle, not the reward roll.
  //
  // The guard reads death ONLY from a modeled survival state. A
  // claim that carries no survival block at all (legacy routes,
  // internal callers) has no hunter body to pronounce dead — survHp
  // defaults to 0 there, which is an absent input, not a corpse —
  // and such claims pay exactly as they did before the guard.
  const survivalModeled = request.survival != null;
  let trickleArmed = survivalModeled
    ? !survDead && (request.survival?.trickleArmed ?? true)
    : true;

  // --- Consumable engine initialization ---
  // Local copy: the Wounded Scavenger event can spend a carried
  // survival consumable mid-claim, and the request object is not ours
  // to mutate.
  const consumableInventory: Record<string, number> = { ...(request.consumableInventory ?? {}) };
  // Initial owned counts for every buffer-type consumable (the Med Kit
  // line), keyed by type — claim-end consumption is derived per type
  // from how much of each type's buffer pool was absorbed.
  const initialBufferCounts: Record<string, number> = {};
  for (const [id, count] of Object.entries(consumableInventory)) {
    if (count > 0 && isBufferConsumable(id)) initialBufferCounts[id] = count;
  }
  const masteryLevels = request.masteryLevels ?? {};
  let roamingState: RoamingConsumableState | undefined = request.roamingConsumableState;
  if (!roamingState) {
    // Activate ALL owned consumables from inventory (no slot gating).
    roamingState = activateFromInventory(consumableInventory, tickCount - ticks, request.consumableQualityProfile, { maxHp: survMaxHp, shieldCapacity });
  } else {
    // Reconcile persisted state (migration 0096) with current inventory so
    // newly acquired/restocked roaming consumables activate immediately and
    // restocked Med Kits top up their buffer instead of being destroyed.
    roamingState = reconcileRoamingStateWithInventory(
      roamingState,
      consumableInventory,
      tickCount - ticks,
      request.consumableQualityProfile,
      { maxHp: survMaxHp, shieldCapacity },
    );
  }
  // Snapshot each buffer slot's starting remainingBuffer after reconciliation
  // so claim-end consumption measures ONLY units absorbed during THIS claim.
  const initialBufferRemaining: Record<string, number> = {};
  for (const slot of roamingState.slots) {
    if (isBufferConsumable(slot.consumableId)) {
      initialBufferRemaining[slot.consumableId] = Math.max(0, slot.remainingBuffer);
    }
  }
  const consumedConsumables: Record<string, number> = {};

  // Vehicle state for this claim (Phase 2b): fuel and condition are
  // claim-start snapshots from the server's records; the per-tick
  // loop below advances them and the result block reports the end
  // state for the routes to persist. No vehicle (or an empty tank)
  // leaves every yield at the on-foot baseline.
  const vehicleInput = request.vehicle ?? null;
  const vehicleStartFuel = vehicleInput ? Math.max(0, vehicleInput.fuelUnits) : 0;
  const vehicleStartCondition = vehicleInput ? vehicleInput.conditionCurrent : 0;
  let vehicleFuel = vehicleStartFuel;
  let vehicleCondition = vehicleStartCondition;
  let vehicleActiveTicks = 0;

  // ── Roaming event state (overhaul, src/content/roamingEvents.ts) ──
  // Event windows and objectives are CLAIM-LOCAL: they live for the
  // rest of this claim's tick loop and are never persisted, so a
  // claim boundary always starts clean. The event roll itself runs
  // on a separate ':event' RNG stream (the vehicle-stream precedent)
  // so claims without events stay bit-identical to pre-overhaul ones.
  const eventsFired: ClaimResult['eventsFired'] = [];
  let eliteKills = 0;
  let evStormTicks = 0;
  let evOverheatTicks = 0;
  let evBreakTicks = 0;
  let evSurgeTicks = 0;
  let evSurgeElement: Element | null = null;
  let evSurgeMatched = false;
  const evStreakBox: { value: { ticksLeft: number; kills: number } | null } = { value: null };
  const evWeakpointBox: { value: { targetId: string; ticksLeft: number } | null } = { value: null };
  let evPendingWeakpoint = false;
  let evNextDropQualityBoost = false;
  let evPendingEliteSpawn = false;
  let evEliteEncounter: { targetId: string; name: string } | null = null;
  let evPendingBounty: { archetype: string; hpMult: number; payout: 'gear' | 'gearQuality' | 'materials' | 'xp'; name: string } | null = null;
  let evBounty: { targetId: string; payout: 'gear' | 'gearQuality' | 'materials' | 'xp'; name: string } | null = null;
  let evWallsShifted = false;

  const RARITY_SEQUENCE: Rarity[] = [Rarity.Common, Rarity.Uncommon, Rarity.Rare, Rarity.Epic, Rarity.Legendary];
  // Rarity weights for the non-weapon generators, with an optional
  // floor (elite drops: nothing below the floor can roll — the honest
  // implementation of "Epic rarity floor") and an optional quality
  // boost (weakpoint/surge/bounty shifts toward Rare/Epic/Legendary).
  const shapedRarityWeights = (opts?: { floor?: Rarity; boost?: boolean; luck?: number }): Partial<Record<Rarity, number>> => {
    const floorIdx = opts?.floor ? RARITY_SEQUENCE.indexOf(opts.floor) : 0;
    const out: Partial<Record<Rarity, number>> = {};
    for (let i = 0; i < RARITY_SEQUENCE.length; i++) {
      const r = RARITY_SEQUENCE[i];
      let w = i < floorIdx ? 0 : RARITIES[r].dropWeight;
      if (opts?.boost) {
        if (r === Rarity.Rare) w *= 1.5;
        if (r === Rarity.Epic || r === Rarity.Legendary) w *= 2;
      }
      // Drop luck (0035): the weekly-leaderboard buff scales the two
      // top rarities by (1 + bonus); floored-out weights stay 0.
      if (opts?.luck && (r === Rarity.Epic || r === Rarity.Legendary)) w *= 1 + opts.luck;
      out[r] = w;
    }
    return out;
  };
  const shapedZoneWeights = (
    base: Partial<Record<Rarity, number>>,
    opts?: { floor?: Rarity; boost?: boolean; luck?: number },
  ): Partial<Record<Rarity, number>> => {
    const floorIdx = opts?.floor ? RARITY_SEQUENCE.indexOf(opts.floor) : 0;
    const out: Partial<Record<Rarity, number>> = { ...base };
    for (let i = 0; i < RARITY_SEQUENCE.length; i++) {
      const r = RARITY_SEQUENCE[i];
      if (out[r] === undefined) continue;
      if (i < floorIdx) out[r] = 0;
      else if (opts?.boost) {
        if (r === Rarity.Rare) out[r] = (out[r] ?? 0) * 1.5;
        if (r === Rarity.Epic || r === Rarity.Legendary) out[r] = (out[r] ?? 0) * 2;
      }
      if (i >= floorIdx && opts?.luck && (r === Rarity.Epic || r === Rarity.Legendary)) {
        out[r] = (out[r] ?? 0) * (1 + opts.luck);
      }
    }
    return out;
  };

  // AL-1 (0070): the shape of the most recent rollGearDrop roll — the
  // drop kind and the rarity weights it drew from, as shaped — kept so
  // the caller can stamp the drop's receipt onto the generated item
  // (see dropReceipts.ts). Recording only: reads no RNG, changes no
  // outcome.
  let lastRollShape: {
    kind: string;
    rarityWeights: Record<string, number>;
    luck: number;
    boost: boolean;
    floor?: string;
    scalar: number;
  } | null = null;

  // Generate one area gear drop (drop-kind roll + shared generators).
  // Used by the primary loot roll and by Data Skimmer's extra roll.
  // Overhaul options: rarityFloor (elite kills — the whole drop,
  // vehicles included, is replaced by a floored gear roll) and
  // qualityBoost (weakpoint contract / matched surge / quality bounty:
  // the next drop rolls hot). With no options the streams consumed are
  // exactly the pre-overhaul ones.
  const rollGearDrop = (
    dropRng: () => number,
    tickNumber: number,
    opts?: { rarityFloor?: Rarity; qualityBoost?: boolean },
  ): GearItem | Vehicle | undefined => {
    const boost = (opts?.qualityBoost ?? false) || evNextDropQualityBoost || (evSurgeTicks > 0 && evSurgeMatched);
    // Drop luck (0035): the request's stamped leaderboard buff. It
    // joins the shape ONLY when active, so an unbuffed claim's
    // weights — and every determinism pin — stay bit-identical.
    const luck = request.economy?.dropLuckBonus ?? 0;
    // AL-1 (0070): record this roll's shape for the caller's receipt
    // stamp. `scalar` is the Legendary scalar actually applied to
    // this kind's weights (weapons only; every other kind rolls at 1).
    lastRollShape = null;
    const recordShape = (kindName: string, rarityWeights: Partial<Record<string, number>>, scalar = 1): void => {
      lastRollShape = {
        kind: kindName,
        rarityWeights: weightRecord(rarityWeights),
        luck,
        boost,
        ...(opts?.rarityFloor ? { floor: opts.rarityFloor as string } : {}),
        scalar,
      };
    };
    if (evNextDropQualityBoost) evNextDropQualityBoost = false;
    if (!opts?.rarityFloor) {
      // Vehicle drops (Phase 2b): a share of gear drops are vehicles
      // instead. The decision rolls on a SEPARATE deterministic stream
      // (seeded ':vehicle') so the main tick stream — and every
      // determinism pin built on it — is bit-identical to pre-vehicle
      // claims when the roll misses.
      const vehicleRng = createTickRng(playerId, `${areaId}:vehicle`, tickNumber);
      if (vehicleRng() < VEHICLE_DROP_SHARE) {
        recordShape('vehicle', { ...area.dropPoolRarityWeights });
        return generateVehicle(
          { level: playerLevel, areaUnlockLevel: area.unlockLevel, rarityWeights: area.dropPoolRarityWeights },
          vehicleRng,
        );
      }
    }
    // Shifting Walls (HelixWorks): weapon and ordnance drop-kind
    // weights swap for the rest of the claim.
    const kindArea = evWallsShifted
      ? {
          ...area,
          gearDropWeights: {
            ...area.gearDropWeights,
            weapon: area.gearDropWeights.ordnance,
            ordnance: area.gearDropWeights.weapon,
          },
        }
      : area;
    const kind = rollAreaDropKind(kindArea, dropRng);
    const shape = opts?.rarityFloor || boost || luck > 0
      ? { floor: opts?.rarityFloor, boost, ...(luck > 0 ? { luck } : {}) }
      : undefined;
    switch (kind) {
      case 'weapon': {
        const options = buildAreaWeaponDropOptions(area, playerLevel, dropRng);
        // Live lever (0018): scale the Legendary entry of the area's
        // drop-pool weights at claim time. The area tables themselves
        // are constants and are never mutated — the scalar lands on a
        // copy, and 1.0 (the default) leaves the weights bit-identical.
        const scalar = request.economy?.roamingLegendaryScalar ?? 1;
        if (scalar !== 1 && options.zoneWeights) {
          options.zoneWeights = {
            ...options.zoneWeights,
            [Rarity.Legendary]:
              (options.zoneWeights[Rarity.Legendary] ?? 0) * scalar,
          };
        }
        if (shape && options.zoneWeights) {
          options.zoneWeights = shapedZoneWeights(options.zoneWeights, shape);
        }
        recordShape('weapon', { ...(options.zoneWeights ?? {}) }, scalar);
        return generateWeapon(options, dropRng);
      }
      case 'shield': {
        const weights = shapedRarityWeights(shape);
        recordShape('shield', weights);
        return generateShield(playerLevel, dropRng, shape ? weights : undefined);
      }
      case 'classMod': {
        const weights = shapedRarityWeights(shape);
        recordShape('classMod', weights);
        return generateClassMod(playerLevel, dropRng, shape ? weights : undefined);
      }
      case 'relic': {
        const weights = shapedRarityWeights(shape);
        recordShape('relic', weights);
        return generateRelic(playerLevel, dropRng, shape ? weights : undefined);
      }
      case 'ordnance': {
        const weights = shapedRarityWeights(shape);
        recordShape('ordnance', weights);
        return generateOrdnance(playerLevel, dropRng, shape ? weights : undefined);
      }
      default:
        return undefined;
    }
  };

  // AL-1 (0070): stamp the drop receipt for the roll rollGearDrop
  // just made onto the generated item. The defaults describe an
  // ambient claim drop (this claim's surface, this area, the target
  // engaged on the tick); kill-caused and event drops override via /
  // context / relation at their call sites. Recording only.
  const stampClaimDropReceipt = (
    item: GearItem | Vehicle,
    opts: {
      via?: DropFoundVia;
      context?: string | number;
      enemy?: { id: string; name: string } | null;
      relation?: DropEnemyRelation;
      gearChance?: number;
    },
  ): void => {
    if (!lastRollShape) return;
    stampDropReceipt(item, {
      foundVia: opts.via ?? (request.source === 'offline' ? 'offline' : 'roam'),
      foundContext: opts.context ?? areaId,
      ...(opts.enemy
        ? {
            foundEnemy: {
              id: opts.enemy.id,
              name: opts.enemy.name,
              relation: opts.relation ?? 'engaged',
            },
          }
        : {}),
      dropOdds: {
        ...(opts.gearChance !== undefined ? { gearChance: opts.gearChance } : {}),
        kind: lastRollShape.kind,
        rarityWeights: lastRollShape.rarityWeights,
        luck: lastRollShape.luck,
        boost: lastRollShape.boost,
        ...(lastRollShape.floor ? { floor: lastRollShape.floor } : {}),
        scalar: lastRollShape.scalar,
      },
    });
  };

  // Rich detail line for a gear drop: rarity, type, power, element, manufacturer.
  const gearFeedDetail = (gear: GearItem | Vehicle): string => {
    if ('vehicleClassId' in gear) {
      return `${gear.rarity} vehicle · ${gear.name}`;
    }
    const typeLabel = 'weaponType' in gear ? gear.weaponType : 'gear';
    const powerLabel = 'combatPower' in gear ? ` · ${gear.combatPower} Power` : '';
    const elemLabel = 'element' in gear ? ` · ${gear.element}` : '';
    const mfgLabel = 'manufacturer' in gear ? ` · ${gear.manufacturer}` : '';
    return `${gear.rarity} ${typeLabel}${powerLabel}${elemLabel}${mfgLabel}`;
  };

  // ── Event-aware target spawning ──────────────────────────────────
  // Every kill-cycle spawn routes through here so bounty targets,
  // Elite Patrol spawns, elite escalation, and weakpoint marking apply
  // uniformly — weapon kills, nova kills, and detonation kills all
  // advance through the same door.
  const spawnNextTarget = (tickIdx: number, tickNumber: number): void => {
    const at = now - (ticks - 1 - tickIdx) * TICK_MS;
    let next: (typeof roster)[number] | null = null;
    let hpMult = 1;
    let forceElite = false;
    if (evPendingBounty) {
      const pending = evPendingBounty;
      evPendingBounty = null;
      next =
        roster.find((m) => m.archetype === pending.archetype) ??
        roster.find((m) => m.archetype !== 'elite') ??
        null;
      if (next) {
        evBounty = { targetId: next.id, payout: pending.payout, name: pending.name };
        hpMult = pending.hpMult;
      }
    }
    if (!next && evPendingEliteSpawn) {
      evPendingEliteSpawn = false;
      next = roster.find((m) => m.archetype === 'elite') ?? null;
      forceElite = next !== null;
    }
    if (!next) next = pickNextTarget(roster, kcLastKilledId);
    if (!next) {
      kcTargetId = null;
      kcTargetHp = 0;
      kcTargetHpMax = 0;
      return;
    }
    // Named-elite escalation: an elite rotating into the cycle has a
    // seeded chance to escalate into the area's named elite (HP ×3,
    // Epic-floor drop on kill); an Elite Patrol event forces it. The
    // escalation roll uses its own stream so ordinary spawns consume
    // exactly the pre-overhaul streams.
    if (next.archetype === 'elite' && evEliteEncounter?.targetId !== next.id) {
      const escRng = createTickRng(playerId, `${areaId}:elite`, tickNumber * 100003 + kcTotalKills);
      if (forceElite || escRng() < (request.economy?.eliteEscalationChance ?? ELITE_ESCALATION_CHANCE)) {
        hpMult *= ELITE_HP_MULTIPLIER;
        evEliteEncounter = { targetId: next.id, name: next.name };
        feedEvents.push({
          at,
          tone: 'event_major',
          label: `${next.name} — named elite`,
          detail: `A named elite stalks ${area.name}: ${next.name} at triple strength. Its drop cannot roll below ${ELITE_RARITY_FLOOR}.`,
          areaId,
          eventId: 'elite_spawn',
          family: 'fight',
        });
      }
    }
    kcTargetId = next.id;
    kcTargetHp = Math.max(1, Math.round(next.hp * hpMult));
    kcTargetHpMax = kcTargetHp;
    if (evPendingWeakpoint) {
      evWeakpointBox.value = { targetId: next.id, ticksLeft: 15 };
      evPendingWeakpoint = false;
    }
  };

  // Kill payouts keyed to the event state: escalated elites pay the
  // floored drop; bounty targets pay their contract; a weakpoint
  // kill arms the next-drop quality boost.
  const onTargetKilled = (
    killed: (typeof roster)[number],
    dropRng: () => number,
    tickIdx: number,
    tickNumber: number,
  ): void => {
    const at = now - (ticks - 1 - tickIdx) * TICK_MS;
    if (evEliteEncounter && killed.id === evEliteEncounter.targetId) {
      evEliteEncounter = null;
      eliteKills += 1;
      const drop = rollGearDrop(dropRng, tickNumber, { rarityFloor: ELITE_RARITY_FLOOR });
      if (drop) {
        // AL-1 (0070): the kill caused this drop — 'killed' is literal here.
        stampClaimDropReceipt(drop, { enemy: killed, relation: 'killed' });
        generatedItems.push(drop);
        feedEvents.push({
          at,
          tone: 'loot',
          label: drop.name,
          detail: `${gearFeedDetail(drop)} · named-elite drop (${ELITE_RARITY_FLOOR} floor)`,
          gear: drop,
          areaId,
        });
      }
      feedEvents.push({
        at,
        tone: 'event_major',
        label: `Elite down — ${killed.name}`,
        detail: `${killed.name} eliminated. A guaranteed ${ELITE_RARITY_FLOOR}-or-better drop.`,
        areaId,
        eventId: 'elite_kill',
        family: 'fight',
      });
    }
    if (evBounty && killed.id === evBounty.targetId) {
      const bounty = evBounty;
      evBounty = null;
      if (bounty.payout === 'gear' || bounty.payout === 'gearQuality') {
        const drop = rollGearDrop(dropRng, tickNumber, {
          qualityBoost: bounty.payout === 'gearQuality',
        });
        if (drop) {
          // AL-1 (0070): the bounty kill caused this drop.
          stampClaimDropReceipt(drop, { enemy: killed, relation: 'killed' });
          generatedItems.push(drop);
          feedEvents.push({
            at,
            tone: 'loot',
            label: drop.name,
            detail: `${gearFeedDetail(drop)} · bounty payout`,
            gear: drop,
            areaId,
          });
        }
      } else if (bounty.payout === 'materials') {
        materials[MaterialType.Scrap] = (materials[MaterialType.Scrap] || 0) + 6;
        materials[MaterialType.BallisticParts] = (materials[MaterialType.BallisticParts] || 0) + 4;
        feedEvents.push({
          at,
          tone: 'material',
          label: '+6 Scrap · +4 BallisticParts',
          detail: 'Turret nest stripped for parts.',
          areaId,
          value: 10,
        });
      } else {
        xpFraction += 30;
      }
      feedEvents.push({
        at,
        tone: 'event',
        label: `Bounty complete — ${bounty.name}`,
        detail: 'The marked target is down; the contract pays out.',
        areaId,
        eventId: 'bounty_complete',
        family: 'fight',
      });
    }
    if (evWeakpointBox.value && killed.id === evWeakpointBox.value.targetId) {
      evWeakpointBox.value = null;
      evNextDropQualityBoost = true;
      feedEvents.push({
        at,
        tone: 'event',
        label: 'Weakpoint contract complete',
        detail: 'Marked target dropped inside the window — the next gear drop rolls hot.',
        areaId,
        eventId: 'weakpoint_complete',
        family: 'objective',
      });
    }
  };

  // Per-tick damage taken (shield + HP actually lost), reset at each
  // tick start below. The passive-recharge suppression rule (owner
  // ruling 2026-11-10) reads it at the foot of the tick: a tick with
  // any damage taken recharges nothing. Every damage path in the
  // tick loop accumulates here — the monster hit and this
  // environmental path are the only two.
  let tickDamageTaken = 0;

  // Environmental event damage (detonation splash, minefield,
  // overheat attrition): shield absorbs first, Med Kit buffers second,
  // HP last — the same routing as a monster hit, minus mitigation and
  // shield behaviors (the environment does not proc your shield tech).
  const applyEventDamage = (amount: number, sourceName: string, sourceId: string, tickIdx: number): void => {
    if (survDead || amount <= 0) return;
    const at = now - (ticks - 1 - tickIdx) * TICK_MS;
    let remaining = amount;
    const absorbed = Math.min(survShield, remaining);
    survShield -= absorbed;
    remaining -= absorbed;
    if (remaining > 0 && roamingState) {
      for (const slot of roamingState.slots) {
        if (remaining <= 0) break;
        if (!isBufferConsumable(slot.consumableId) || slot.remainingBuffer <= 0) continue;
        const soaked = Math.min(slot.remainingBuffer, remaining);
        slot.remainingBuffer -= soaked;
        remaining -= soaked;
      }
    }
    feedEvents.push({
      at,
      tone: 'damage',
      label: absorbed > 0 ? `-${absorbed} shield${remaining > 0 ? ` · -${remaining} HP` : ''}` : `-${remaining} HP`,
      detail: `${sourceName} hit you for ${amount} damage.`,
      areaId,
      value: remaining,
    });
    // Shield + HP actually lost (post-buffer) — feeds the recharge
    // suppression rule for this tick.
    tickDamageTaken += absorbed + remaining;
    if (remaining > 0) {
      survHp = Math.max(0, survHp - remaining);
      if (survHp <= 0) {
        survDead = true;
        if (survivalModeled) trickleArmed = false;
        survKilledBy = { monsterId: sourceId, monsterName: sourceName, areaId };
        survDiedAt = at;
        feedEvents.push({
          at,
          tone: 'death',
          label: 'Hunter Down',
          detail: `Killed by ${sourceName} in ${area.name}.`,
          areaId,
          value: 0,
        });
      }
    }
  };

  // Resolve one fired roaming event. Payouts fold into the claim's
  // ordinary channels (materials/essences maps, fraction banks,
  // generatedItems) — there is no event side-channel for the routes
  // to reconcile. Returns false only for the Wounded Scavenger skip
  // (no survival consumable carried: nothing fires, nothing is paid).
  const resolveRoamingEvent = (
    def: RoamingEventDef,
    eventRng: () => number,
    tickIdx: number,
    tickNumber: number,
    tickEffectiveDps: number,
  ): boolean => {
    const at = now - (ticks - 1 - tickIdx) * TICK_MS;
    const res = def.resolution;
    const pushEventFeed = (detail: string, major = def.major === true): void => {
      feedEvents.push({
        at,
        tone: major ? 'event_major' : 'event',
        label: def.name,
        detail,
        areaId,
        eventId: def.id,
        family: def.family,
        propId: def.propId,
      });
    };
    const pushGearFeed = (gear: GearItem | Vehicle, source: string): void => {
      feedEvents.push({
        at,
        tone: 'loot',
        label: gear.name,
        detail: `${gearFeedDetail(gear)} · ${source}`,
        gear,
        areaId,
      });
    };
    switch (res.kind) {
      case 'cacheFind': {
        pushEventFeed(def.blurb);
        const gear = rollGearDrop(eventRng, tickNumber);
        if (gear) {
          // AL-1 (0070): an event find — the event is the provenance.
          stampClaimDropReceipt(gear, { via: 'event', context: def.id });
          generatedItems.push(gear);
          pushGearFeed(gear, def.name);
        }
        break;
      }
      case 'salvageFind': {
        pushEventFeed(def.blurb);
        for (const entry of res.entries) {
          let qty = entry.min + Math.floor(eventRng() * (entry.max - entry.min + 1));
          if (entry.kind === 'material' && consumableMods.materialEventYieldBonus > 0) {
            qty = Math.max(1, Math.round(qty * (1 + consumableMods.materialEventYieldBonus)));
          }
          if (entry.kind === 'material') materials[entry.type] = (materials[entry.type] || 0) + qty;
          else essences[entry.type] = (essences[entry.type] || 0) + qty;
          feedEvents.push({
            at,
            tone: entry.kind === 'material' ? 'material' : 'essence',
            label: `+${qty} ${entry.type}`,
            detail: `${def.name} salvage.`,
            areaId,
            value: qty,
          });
        }
        if (res.credits) creditsFraction += res.credits[0] + eventRng() * (res.credits[1] - res.credits[0]);
        if (res.restoreShield && shieldCapacity > 0 && survShield < shieldCapacity) {
          survShield = Math.min(shieldCapacity, survShield + res.restoreShield);
          feedEvents.push({
            at,
            tone: 'heal',
            label: `+${res.restoreShield} shield`,
            detail: `${def.name}: coolant charge restored shield.`,
            areaId,
            value: res.restoreShield,
          });
        }
        break;
      }
      case 'gearFind': {
        pushEventFeed(def.blurb);
        const gear = rollGearDrop(eventRng, tickNumber, { qualityBoost: true });
        if (gear) {
          // AL-1 (0070): an event find — the event is the provenance.
          stampClaimDropReceipt(gear, { via: 'event', context: def.id });
          generatedItems.push(gear);
          pushGearFeed(gear, def.name);
        }
        break;
      }
      case 'stormWindow':
        evStormTicks = 10;
        pushEventFeed(`${def.blurb} Enemy pressure +50% and key finds double for 10 ticks.`);
        break;
      case 'aidObjective': {
        const aidId = Object.keys(consumableInventory).find(
          (id) => (consumableInventory[id] ?? 0) > 0 && CONSUMABLES[id as ConsumableType]?.family === 'survival',
        );
        if (!aidId) return false;
        consumableInventory[aidId] = (consumableInventory[aidId] ?? 0) - 1;
        consumedConsumables[aidId] = (consumedConsumables[aidId] ?? 0) + 1;
        pushEventFeed(def.blurb);
        if (eventRng() < 0.35) {
          const gear = rollGearDrop(eventRng, tickNumber);
          if (gear) {
            // AL-1 (0070): an event find — the event is the provenance.
            stampClaimDropReceipt(gear, { via: 'event', context: def.id });
            generatedItems.push(gear);
            pushGearFeed(gear, 'grateful Pell');
          }
        } else {
          creditsFraction += 12 + eventRng() * 8;
        }
        break;
      }
      case 'overheatWindow':
        evOverheatTicks = 10;
        pushEventFeed(`${def.blurb} Credits +50% for 10 ticks — but the heat bites for 3 HP a tick.`);
        break;
      case 'streakObjective':
        evStreakBox.value = { ticksLeft: 20, kills: 0 };
        pushEventFeed(def.blurb);
        break;
      case 'weakpointContract':
        if (kcTargetId) evWeakpointBox.value = { targetId: kcTargetId, ticksLeft: 15 };
        else evPendingWeakpoint = true;
        pushEventFeed(def.blurb);
        break;
      case 'elitePatrol':
        evPendingEliteSpawn = true;
        pushEventFeed(def.blurb, true);
        break;
      case 'bountyTarget': {
        const bountySpec: Record<string, { archetype: string; hpMult: number }> = {
          redline_pursuit_pack: { archetype: 'runner', hpMult: 1 },
          ironwood_sentry_nest: { archetype: 'sniper', hpMult: 2 },
          throwtech_turret_nest: { archetype: 'sniper', hpMult: 2 },
          helix_prototype_escape: { archetype: 'brute', hpMult: 1.5 },
          helixworks_prototype_escape: { archetype: 'brute', hpMult: 1.5 },
          helixworks_specimen_release: { archetype: 'runner', hpMult: 1.5 },
        };
        const spec = bountySpec[def.id] ?? { archetype: 'runner', hpMult: 1.5 };
        evPendingBounty = { archetype: spec.archetype, hpMult: spec.hpMult, payout: res.payout, name: def.name };
        pushEventFeed(def.blurb);
        break;
      }
      case 'detonate': {
        pushEventFeed(def.blurb);
        if (kcTargetId) {
          const target = roster.find((m) => m.id === kcTargetId);
          if (target) {
            const dmg = Math.round(tickEffectiveDps * 3);
            kcTargetHp -= dmg;
            feedEvents.push({
              at,
              tone: 'hit',
              label: `-${dmg} HP`,
              detail: `${def.name}: the munitions cook off into ${target.name} for ${dmg} damage.`,
              areaId,
              value: dmg,
            });
            if (kcTargetHp <= 0) {
              kcMonstersKilled += 1;
              // A kill re-arms the presence trickle (death-loop
              // guard) — a kill scored while dead does not.
              if (!survDead) trickleArmed = true;
              kcTotalKills += 1;
              kcLastKilledId = kcTargetId;
              feedEvents.push({
                at,
                tone: 'kill',
                label: `Killed ${target.name}`,
                detail: `${target.name} caught in the blast in ${area.name}.`,
                areaId,
                value: 0,
              });
              onTargetKilled(target, eventRng, tickIdx, tickNumber);
              spawnNextTarget(tickIdx, tickNumber);
            }
          }
        }
        applyEventDamage(4, def.name, def.id, tickIdx);
        break;
      }
      case 'breakWindow':
        evBreakTicks = 10;
        pushEventFeed(`${def.blurb} Brute targets take double damage for 10 ticks.`);
        break;
      case 'elementSurge': {
        const elements = Object.values(Element);
        evSurgeElement = elements[Math.floor(eventRng() * elements.length)] ?? Element.Kinetic;
        evSurgeTicks = 10;
        evSurgeMatched = !!primaryWeapon && primaryWeapon.element === evSurgeElement;
        pushEventFeed(
          evSurgeMatched
            ? `${def.blurb} Your ${evSurgeElement} weapon resonates — drops roll hot for 10 ticks.`
            : `${def.blurb} ${evSurgeElement} surge: enemy pressure +30% for 10 ticks (your weapon does not match).`,
        );
        break;
      }
      case 'signalTrap': {
        pushEventFeed(def.blurb);
        if (consumableMods.eventFindWeightBonus > 0 || consumableMods.eventChanceBonus > 0) {
          const gear = rollGearDrop(eventRng, tickNumber);
          if (gear) {
            // AL-1 (0070): an event find — the event is the provenance.
            stampClaimDropReceipt(gear, { via: 'event', context: def.id });
            generatedItems.push(gear);
            pushGearFeed(gear, 'signal trap spoils');
          }
        }
        break;
      }
      case 'wallsShift':
        evWallsShifted = true;
        pushEventFeed(`${def.blurb} Weapon and ordnance drop odds swap for the rest of this roam.`);
        break;
      case 'resonanceTrial': {
        pushEventFeed(def.blurb);
        if (primaryWeapon && (area.elementBias ?? []).includes(primaryWeapon.element)) {
          const gear = rollGearDrop(eventRng, tickNumber);
          if (gear) {
            // AL-1 (0070): an event find — the event is the provenance.
            stampClaimDropReceipt(gear, { via: 'event', context: def.id });
            generatedItems.push(gear);
            pushGearFeed(gear, 'resonance attuned');
          }
        } else {
          xpFraction += 20;
        }
        break;
      }
      case 'minefield':
        pushEventFeed(def.blurb);
        applyEventDamage(8, def.name, def.id, tickIdx);
        break;
      default:
        break;
    }
    eventsFired.push({ eventId: def.id, name: def.name, family: def.family, tick: tickNumber });
    return true;
  };

  // Import emptyMods lazily to avoid circular deps in client imports
  let consumableMods = {
    dpsMultiplier: 1, attackSpeedMultiplier: 1, damageReductionPct: 0, bonusLootChance: 0,
    extraLootRollChance: 0, scrapYieldMultiplier: 1, rareDropChanceMod: 0,
    eventChanceBonus: 0, eventFindWeightBonus: 0, eventForeshadow: false,
    materialEventYieldBonus: 0, cacheEventWeightBonus: 0,
    enemyPressureMultiplier: 1, xpMultiplier: 1,
    incomingDpsMultiplier: 1, incomingAccuracyMultiplier: 1, ordnanceBonusDps: 0,
  };

  for (let tickIdx = 0; tickIdx < ticks; tickIdx++) {
    // Deterministic RNG — same tuple, same stream as the client preview
    const rng = createTickRng(playerId, areaId, tickCount - ticks + tickIdx + 1);
    const tickNumber = tickCount - ticks + tickIdx + 1;
    // Tick-start snapshots for the event objectives: the Streak Run
    // reads "kills without taking a hit" off these at end of tick.
    const tickStartKills = kcMonstersKilled;
    const tickStartHp = survHp;
    const tickStartShield = survShield;
    tickDamageTaken = 0;

    // --- Consumable engine tick ---
    if (roamingState) {
      const currentTickIndex = tickCount - ticks + tickIdx;
      const tickResult = processTick(roamingState, {
        tickIndex: currentTickIndex,
        currentHp: survHp,
        maxHp: survMaxHp,
        shieldCapacity,
        inventory: consumableInventory,
        masteryLevels,
        consumableQualityProfile: request.consumableQualityProfile,
      });
      roamingState = tickResult.state;
      consumableMods = tickResult.mods;

      // Track consumed consumables and decrement local inventory so subsequent
      // ticks in a multi-tick / offline batch see the true remaining stock.
      for (const c of tickResult.consumed) {
        consumedConsumables[c.id] = (consumedConsumables[c.id] ?? 0) + c.count;
        consumableInventory[c.id] = Math.max(0, (consumableInventory[c.id] ?? 0) - c.count);
      }

      // Push consumable feed events
      for (const ev of tickResult.feedEvents) {
        feedEvents.push({
          at: now - (ticks - 1 - tickIdx) * TICK_MS,
          tone: ev.tone,
          label: ev.label,
          detail: ev.detail,
          areaId,
        });
      }

      // Apply Shield Cell shield restore
      if (tickResult.shieldRestore > 0) {
        survShield += tickResult.shieldRestore;
      }

      // Apply Nano Swarm regen
      const survState = getSurvivalState(roamingState, { maxHp: survMaxHp, shieldCapacity });
      if (survState.nanoSwarmHealThisTick > 0 && survHp > 0 && !survDead) {
        survHp = Math.min(survMaxHp, survHp + survState.nanoSwarmHealThisTick);
      }
    }

    // --- Vehicle yield for this tick (Phase 2b) ---
    // A fueled tick multiplies the tick's yields by the vehicle's
    // effective factor (condition read at tick start, then wear and
    // burn apply). An unfueled or unequipped tick is exactly the
    // on-foot baseline — roaming never blocks on the vehicle.
    let tickVehicleFactor = 1;
    let tickVehicleScanner = 0;
    let tickVehicleMaterialBonus = 0;
    // Fuel dust (float residue after the last full burn, ~1e-16)
    // does not start a fueled tick — a fueled tick needs real fuel.
    if (vehicleInput && vehicleFuel > 1e-9) {
      // Fixer vehicle terms (migration 0029) ride the same derived
      // skillBonuses record as every other Chef consumer — the routes
      // rebuilt it from the claim owner's records, so the online
      // claim and the offline settlement (both through this function)
      // price vehicles identically.
      const burn = vehicleBurnPerTick(vehicleInput.vehicle, skillBonuses.vehicleFuelBonus ?? 0);
      tickVehicleFactor = effectiveVehicleYield(
        vehicleInput.vehicle,
        conditionFraction(vehicleCondition, vehicleInput.conditionMax),
        request.economy?.vehicleYieldScalar ?? 1,
        skillBonuses.vehicleYieldBonus ?? 0,
      );
      tickVehicleScanner = vehicleAffixTotals(vehicleInput.vehicle).scannerPct;
      tickVehicleMaterialBonus = vehicleMaterialBonusChance(vehicleInput.vehicle);
      vehicleFuel = Math.max(0, vehicleFuel - Math.min(burn, vehicleFuel));
      vehicleCondition = Math.max(
        0,
        vehicleCondition - vehicleDecayPerTick(
          vehicleInput.vehicle,
          area.dangerRating,
          skillBonuses.vehicleDecayReduction ?? 0,
        ),
      );
      vehicleActiveTicks++;
    }
    // Overheat Vent window (event): credits run +50% while it lasts.
    const tickCredits = effectiveCreditsPerTick * tickVehicleFactor * (evOverheatTicks > 0 ? 1.5 : 1);
    const tickScrap = effectiveScrapPerTick * tickVehicleFactor;
    const tickXp = effectiveXpPerTick * tickVehicleFactor;

    // Single cumulative roll (Phase 1a: no if/else-if probability distortion).
    // rareDropChance mod increases the gear threshold linearly.
    // Activity modifiers add on top: rareDropChanceMod + materialFindChance.
    // Consumable mods add: bonusLootChance (Luck Booster) + rareDropChanceMod.
    // Vehicle: the loot-roll chances scale by the yield factor (more
    // ground covered per tick = more finds), plus the scanner affix.
    const gearChance = clampChance(
      GEAR_THRESHOLD * (1 + totalRareDropMod + activityRareDropBonus + consumableMods.rareDropChanceMod)
        * tickVehicleFactor * (1 + tickVehicleScanner)
      + consumableMods.bonusLootChance
    );
    // Cache keys are NOT a roll band (0082): the per-tick key chance
    // accrues fractionally into the claim's key bank below — a band
    // on the cumulative roll would pay whole keys at band frequency,
    // which is orders of magnitude more generous than the ruled
    // rate. The band the fragments used to occupy folds into the
    // material band (material threshold now starts at the gear edge).
    const keyChance = Math.max(
      0,
      (request.economy?.cacheKeyChance ?? KEY_CHANCE) * (1 + activityKeyBonus)
        * tickVehicleFactor * (1 + tickVehicleScanner),
    );
    const materialChance = Math.max(0, MATERIAL_CHANCE * (1 + activityMaterialBonus) * tickVehicleFactor * hotMaterialMult);
    const gearThreshold = gearChance;
    const materialThreshold = Math.min(0.99, gearThreshold + materialChance);

    // Death-loop trickle guard: this tick's presence rewards — the
    // loot roll below and the base accrual after it — pay only while
    // the trickle is armed and the hunter is alive at tick start. A
    // death later in the tick does not retro-stop this tick (the
    // hunter was alive for it); it stops the NEXT tick. The roll
    // still runs in full while disarmed — every RNG draw and
    // generation step happens exactly as for a live tick, so the
    // deterministic streams stay bit-identical; only the AWARDS are
    // discarded, via the snapshot/restore around the roll.
    const trickleLive = trickleArmed && (!survivalModeled || !survDead);
    const trickleSnapshot = {
      generatedItems: generatedItems.length,
      feedEvents: feedEvents.length,
      killsRecorded,
      materials: { ...materials },
      essences: { ...essences },
    };
    const roll = rng();

    if (roll < gearThreshold) {
      // Gear drop — generate the actual item server-side
      const gear = rollGearDrop(rng, tickCount - ticks + tickIdx + 1);

      if (gear) {
        // AL-1 (0070): an ambient tick roll — the enemy is the target
        // engaged on this tick ('engaged', never 'killed': the roll,
        // not the kill, produced the drop), and the odds are the
        // shaped chances computed for this tick above.
        stampClaimDropReceipt(gear, {
          enemy: kcTargetId ? roster.find((m) => m.id === kcTargetId) ?? null : null,
          relation: 'engaged',
          gearChance,
        });
        generatedItems.push(gear);
        feedEvents.push({
          at: now - (ticks - 1 - tickIdx) * TICK_MS,
          tone: 'loot',
          label: gear.name,
          detail: gearFeedDetail(gear),
          gear,
          areaId,
        });

        // Data Skimmer (extraLootRollChance): one bonus loot roll per
        // gear drop, rolled on the same tick RNG stream. This is the
        // roaming consumer for the def's extra-roll effect — before the
        // consumable contract repair the mod was produced every tick
        // and never read.
        if (consumableMods.extraLootRollChance > 0 && rng() < consumableMods.extraLootRollChance) {
          const bonusGear = rollGearDrop(rng, tickCount - ticks + tickIdx + 1);
          if (bonusGear) {
            // AL-1 (0070): the Data Skimmer's extra roll — same tick,
            // same engaged target; no gearChance (the Skimmer's own
            // roll, not the gear threshold, produced this one).
            stampClaimDropReceipt(bonusGear, {
              enemy: kcTargetId ? roster.find((m) => m.id === kcTargetId) ?? null : null,
              relation: 'engaged',
            });
            generatedItems.push(bonusGear);
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'loot',
              label: bonusGear.name,
              detail: `${gearFeedDetail(bonusGear)} · Data Skimmer extra roll`,
              gear: bonusGear,
              areaId,
            });
          }
        }
      }
    } else if (roll < materialThreshold) {
      let find = rollAreaMaterialFind(area, rng);
      if (find && find.kind === 'material') {
        // Tier-2 signature substitution (brief §2.5): a slice of
        // base-material finds in an area come up as the area's
        // signature material instead. Rolled on its own stream so
        // the main tick stream is untouched.
        const signature = signatureMaterialForArea(area.id);
        if (signature) {
          const sigRng = createTickRng(playerId, `${areaId}:signature`, tickNumber);
          if (sigRng() < SIGNATURE_MATERIAL_FIND_CHANCE) {
            find = { type: signature.materialId, kind: 'material' };
          }
        }
      }
      if (find) {
        // Vehicle yield on finds: the factor's fractional part and
        // the cargo bonus each give a chance at a bonus unit.
        let quantity = 1;
        if (tickVehicleFactor > 1 || tickVehicleMaterialBonus > 0) {
          const bonusChance = (tickVehicleFactor - 1) + tickVehicleMaterialBonus;
          if (rng() < bonusChance) quantity += 1;
          if (rng() < bonusChance - 1) quantity += 1;
        }
        // Loot Quantity (Scavenger small nodes, Phase 2d): a bonus
        // unit of the find with probability equal to the skill total.
        // The roll is gated on the bonus being positive so claims by
        // players without the nodes consume the exact same RNG stream
        // as before this wiring.
        const skillLootQuantity = skillBonuses.lootQuantity || 0;
        if (skillLootQuantity > 0 && rng() < skillLootQuantity) {
          quantity += 1;
        }
        if (find.kind === 'material') {
          materials[find.type] = (materials[find.type] || 0) + quantity;
        } else {
          essences[find.type] = (essences[find.type] || 0) + quantity;
        }
        feedEvents.push({
          at: now - (ticks - 1 - tickIdx) * TICK_MS,
          tone: find.kind === 'material' ? 'material' : 'essence',
          label: `+${quantity} ${find.type}`,
          detail: `Field sweep recovered ${find.type}.`,
          areaId,
          value: quantity,
        });
      }
    } else {
      // Kill — base rewards. Show the actual per-tick amounts.
      killsRecorded++;
      feedEvents.push({
        at: now - (ticks - 1 - tickIdx) * TICK_MS,
        tone: 'kill',
        label: `+${parseFloat(tickCredits.toFixed(2))}cr · +${parseFloat(tickScrap.toFixed(2))} scrap · +${parseFloat(tickXp.toFixed(2))} XP`,
        detail: `${area.enemyType} routed in ${area.name}.`,
        areaId,
        value: tickCredits,
      });
    }

    // Discard a dead trickle's roll awards (see the snapshot above):
    // the roll happened, the finds did not.
    if (!trickleLive) {
      generatedItems.length = trickleSnapshot.generatedItems;
      feedEvents.length = trickleSnapshot.feedEvents;
      killsRecorded = trickleSnapshot.killsRecorded;
      for (const key of Object.keys(materials)) delete materials[key];
      Object.assign(materials, trickleSnapshot.materials);
      for (const key of Object.keys(essences)) delete essences[key];
      Object.assign(essences, trickleSnapshot.essences);
    }

    // Base resources award every tick the trickle is live (idle mods
    // + skill bonuses + activity mods + consumable mods + vehicle
    // yield all folded into the tick rates above). While the hunter
    // is dead-and-disarmed, presence alone pays nothing.
    if (trickleLive) {
      creditsFraction += tickCredits;
      scrapFraction += tickScrap * consumableMods.scrapYieldMultiplier;
      xpFraction += tickXp * consumableMods.xpMultiplier;
      // Cache keys (0082): the per-tick key chance accrues into the
      // fractional key bank — the Silt Storm window doubles it, as
      // it doubled fragment finds before. Whole keys floor out at
      // claim end; the remainder banks silently on the profile.
      keysFraction += keyChance * (evStormTicks > 0 ? 2 : 1);
    }

    // --- Kill cycle simulation (player → monster damage) ---
    // Amp behavior (Phase 2c): outgoing damage is multiplied while
    // the shield sits at full capacity, evaluated at the moment the
    // hunter deals damage (before this tick's incoming hit lands).
    const tickAmpMult = ampDamageMultiplier(shieldBehavior, survShield, shieldCapacity);
    // Attack speed (tuning T6): the serum's cadence multiplier
    // scales the weapon-DPS term — the tick model prices damage as
    // a per-second rate, so +15% attack cadence is +15% on that
    // rate. Ordnance's flat burst is added AFTER the cadence term:
    // it is not weapon attacks and does not speed up.
    const tickEffectiveDps =
      (effectiveDps * consumableMods.dpsMultiplier * consumableMods.attackSpeedMultiplier + consumableMods.ordnanceBonusDps) * tickAmpMult;
    if (!survDead && tickEffectiveDps > 0 && roster.length > 0) {
      // Spawn a target if none exists (event-aware: bounties, elite
      // patrols, escalation, and weakpoint marking all apply here)
      if (!kcTargetId) {
        spawnNextTarget(tickIdx, tickNumber);
      }

      // Apply damage to current target
      if (kcTargetId) {
        const monster = roster.find((m) => m.id === kcTargetId);
        if (monster) {
          // The outgoing variance roll draws on its own tick-seeded
          // stream (':damage') — never the contract's Math.random
          // default (issue #552: the same loose-default defect as
          // the survival rolls below).
          const damageRng =
            opts?.combatRng ?? createTickRng(playerId, `${areaId}:damage`, tickNumber);
          let dmg = computePlayerDamageVsMonster({ effectiveDps: tickEffectiveDps }, monster, damageRng);
          // Armor-Break Window (event): brutes take double damage.
          if (evBreakTicks > 0 && monster.archetype === 'brute') dmg *= 2;
          kcTargetHp -= dmg;

          // Feed event: hunter damaged the enemy
          if (dmg > 0) {
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'hit',
              label: `-${dmg} HP`,
              detail: `Hit ${monster.name} for ${dmg} HP.`,
              areaId,
              value: dmg,
            });
          }

          if (kcTargetHp <= 0) {
            // Kill! Advance the cycle
            kcMonstersKilled += 1;
            // A kill re-arms the presence trickle (death-loop guard).
            if (!survDead) trickleArmed = true;
            kcTotalKills += 1;
            kcLastKilledId = kcTargetId;

            // Feed event: hunter killed the enemy
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'kill',
              label: `Killed ${monster.name}`,
              detail: `${monster.name} eliminated in ${area.name}.`,
              areaId,
              value: 0,
            });

            // Jackpot (legendary): every 150th kill with this weapon as
            // primary drops a whole Cache Key (0082 — it paid a
            // fragment before fragments were abolished; the owner's
            // conversion ruling keeps the jackpot's key GUARANTEED
            // and whole). kcTotalKills is the server-advanced
            // kill-cycle counter returned to the client each claim,
            // so the every-150th cadence survives across claims. The
            // key flows through the normal rewards bundle into
            // cc_apply_chef_rewards.
            if (hasJackpot(primaryWeapon) && kcTotalKills % 150 === 0) {
              keysAwarded++;
              feedEvents.push({
                at: now - (ticks - 1 - tickIdx) * TICK_MS,
                tone: 'fragment',
                label: '+1 cache key',
                detail: `Jackpot! Kill #${kcTotalKills} with ${primaryWeapon?.name ?? 'your weapon'} dropped a cache key.`,
                areaId,
                value: 1,
              });
            }

            onTargetKilled(monster, rng, tickIdx, tickNumber);
            spawnNextTarget(tickIdx, tickNumber);
          }
        }
      }
    }

    // --- Survival simulation (monster → player damage) ---
    if (!survDead && roster.length > 0) {
      // The survival rolls draw on their own tick-seeded stream
      // (':survival', the ':vehicle'/':event' pattern) — never the
      // helpers' Math.random defaults. The attacker pick, the hit
      // roll, and the damage variance must replay identically for a
      // given tick, like every other roll in the claim; on the loose
      // defaults the identical claim settled differently run to run
      // (issue #552: the Med Kit (Refined) contract check flaked
      // whenever the loose rolls happened to leave buffer undrained).
      const survivalRng =
        opts?.combatRng ?? createTickRng(playerId, `${areaId}:survival`, tickNumber);
      const attacker = pickAreaMonster(area, survivalRng);
      if (attacker) {
        // Apply consumable mods: incoming DPS multiplier (Cryo), enemy pressure (Loot Beacon)
        const modifiedAttacker = {
          ...attacker,
          attackPower: Math.round(
            attacker.attackPower * consumableMods.incomingDpsMultiplier * consumableMods.enemyPressureMultiplier
            // Event pressure windows + the hot-area danger band: the
            // storm and an unmatched surge press the hunter harder;
            // the hot area's danger is up one band by design.
            * (evStormTicks > 0 ? 1.5 : 1)
            * (evSurgeTicks > 0 && !evSurgeMatched ? 1.3 : 1)
            * (isHotAreaClaim ? HOT_AREA_DANGER_MULTIPLIER : 1)
          ),
          accuracy: (attacker.accuracy ?? 0.85) * consumableMods.incomingAccuracyMultiplier,
        };
        // Nova re-arm (Phase 2c): a spent nova re-arms once the
        // shield has been restored above the threshold — checked
        // here, after this tick's consumable restore has landed.
        if (
          shieldBehavior === 'nova' &&
          !shieldNovaArmed &&
          shieldCapacity > 0 &&
          survShield >= SHIELD_BEHAVIOR_TUNING.novaRearmThreshold * shieldCapacity
        ) {
          shieldNovaArmed = true;
        }
        // Mitigation comes from the equipped shield, re-derived
        // server-side above (serverMitigation) — never from the claim
        // body — plus consumable damage reduction (Shield Cell
        // resistance). This is the value the snapshot's Effective HP
        // math advertises; display and engine now agree.
        const hunter: HunterSurvivalStats = {
          maxHp: survMaxHp,
          shieldHp: survShield,
          mitigation: Math.min(0.8, serverMitigation + consumableMods.damageReductionPct),
          shieldBehavior,
          shieldCapacity,
          shieldNovaArmed,
        };
        const hit = computeMonsterDamageVsHunter(modifiedAttacker, hunter, survivalRng);
        if (!hit.missed) {
          // Feed event: monster damaged the hunter
          if (hit.hpDamage > 0 || hit.shieldAbsorbed > 0) {
            const damageLabel = hit.shieldAbsorbed > 0
              ? `-${hit.shieldAbsorbed} shield${hit.hpDamage > 0 ? ` · -${hit.hpDamage} HP` : ''}`
              : `-${hit.hpDamage} HP`;
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'damage',
              label: damageLabel,
              detail: `${modifiedAttacker.name} hit you for ${hit.hpDamage} HP${hit.shieldAbsorbed > 0 ? ` (${hit.shieldAbsorbed} absorbed by shield)` : ''}.`,
              areaId,
              value: hit.hpDamage,
            });
          }
          survShield = Math.max(0, survShield - hit.shieldAbsorbed);

          // Shield behaviors (Phase 2c): the contract resolved the
          // behavior for this hit; apply its outcomes. Absorb negated
          // the hit outright (shieldAbsorbed/hpDamage are both 0) and
          // restores shield; Nova's arm state carries forward.
          if (typeof hit.novaArmed === 'boolean') {
            shieldNovaArmed = hit.novaArmed;
          }
          if (hit.behaviorAbsorbed) {
            const restored = hit.behaviorShieldRestore ?? 0;
            if (restored > 0) {
              survShield = Math.min(shieldCapacity, survShield + restored);
            }
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'heal',
              label: 'Absorbed the hit',
              detail: `${slotShield?.name ?? 'Your shield'} absorbed ${modifiedAttacker.name}'s hit${restored > 0 ? ` and restored ${restored} shield` : ''}.`,
              areaId,
              value: restored,
            });
          }

          // Med Kit buffer absorbs damage after shield, before HP.
          // Buffer pools stack across the Med Kit line (base + refined);
          // drain each pool in slot order so per-type consumption can be
          // derived from each pool's remainder at claim end.
          let remainingHpDamage = hit.hpDamage;
          if (roamingState && remainingHpDamage > 0) {
            for (const slot of roamingState.slots) {
              if (remainingHpDamage <= 0) break;
              if (!isBufferConsumable(slot.consumableId) || slot.remainingBuffer <= 0) continue;
              const absorbed = Math.min(slot.remainingBuffer, remainingHpDamage);
              slot.remainingBuffer -= absorbed;
              remainingHpDamage -= absorbed;
            }
          }

          survHp = Math.max(0, survHp - remainingHpDamage);
          // Shield absorbed + HP actually lost (post-buffer) — feeds
          // the recharge suppression rule for this tick. A hit the
          // Absorb behavior negated outright contributes 0, exactly
          // as the rule states: no damage taken.
          tickDamageTaken += hit.shieldAbsorbed + remainingHpDamage;
          if (survHp <= 0) {
            survDead = true;
            if (survivalModeled) trickleArmed = false;
            survKilledBy = { monsterId: modifiedAttacker.id, monsterName: modifiedAttacker.name, areaId };
            survDiedAt = now - (ticks - 1 - tickIdx) * TICK_MS;
            // Feed event: hunter died
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'death',
              label: 'Hunter Down',
              detail: `Killed by ${modifiedAttacker.name} in ${area.name}.`,
              areaId,
              value: 0,
            });
          }

          // Nova burst (Phase 2c): the breaking hit erupts back at
          // the kill cycle's current target — even if the hit also
          // downed the hunter, the burst is simultaneous with the
          // break. A nova kill advances the cycle exactly like a
          // weapon kill (counters, rotation, feed), except the
          // weapon-bound Jackpot key never keys off it.
          if (hit.novaDamage && hit.novaDamage > 0) {
            feedEvents.push({
              at: now - (ticks - 1 - tickIdx) * TICK_MS,
              tone: 'hit',
              label: `Nova burst — ${hit.novaDamage} damage`,
              detail: `${slotShield?.name ?? 'Your shield'} erupted as it broke, blasting ${kcTargetId ? (roster.find((m) => m.id === kcTargetId)?.name ?? modifiedAttacker.name) : modifiedAttacker.name} for ${hit.novaDamage} damage.`,
              areaId,
              value: hit.novaDamage,
            });
            if (kcTargetId) {
              const novaTarget = roster.find((m) => m.id === kcTargetId);
              if (novaTarget) {
                kcTargetHp -= hit.novaDamage;
                if (kcTargetHp <= 0) {
                  kcMonstersKilled += 1;
                  // A kill re-arms the presence trickle (death-loop
                  // guard) — unless the same hit downed the hunter:
                  // a simultaneous nova kill is AT the death, not
                  // since it, so the death keeps the trickle disarmed.
                  if (!survDead) trickleArmed = true;
                  kcTotalKills += 1;
                  kcLastKilledId = kcTargetId;
                  feedEvents.push({
                    at: now - (ticks - 1 - tickIdx) * TICK_MS,
                    tone: 'kill',
                    label: `Killed ${novaTarget.name}`,
                    detail: `${novaTarget.name} eliminated by a nova burst in ${area.name}.`,
                    areaId,
                    value: 0,
                  });
                  onTargetKilled(novaTarget, rng, tickIdx, tickNumber);
                  spawnNextTarget(tickIdx, tickNumber);
                }
              }
            }
          }
        }
      }
    }

    // --- Roaming events: objective bookkeeping, windows, the roll ---
    // Streak Run objective: this tick's kills count only if the hunter
    // took no hit (HP or shield) during it.
    const streakNow = evStreakBox.value;
    if (streakNow) {
      const tookHit = survHp < tickStartHp || survShield < tickStartShield;
      if (tookHit) {
        feedEvents.push({
          at: now - (ticks - 1 - tickIdx) * TICK_MS,
          tone: 'event',
          label: 'Streak broken',
          detail: 'A hit landed — the Streak Run contract lapses unpaid.',
          areaId,
          eventId: 'streak_broken',
          family: 'objective',
        });
        evStreakBox.value = null;
      } else {
        streakNow.kills += kcMonstersKilled - tickStartKills;
        if (streakNow.kills >= 5) {
          xpFraction += 25;
          feedEvents.push({
            at: now - (ticks - 1 - tickIdx) * TICK_MS,
            tone: 'event',
            label: 'Streak complete',
            detail: 'Five kills without a scratch — the Streak Run pays +25 XP.',
            areaId,
            eventId: 'streak_complete',
            family: 'objective',
          });
          evStreakBox.value = null;
        } else {
          streakNow.ticksLeft -= 1;
          if (streakNow.ticksLeft <= 0) evStreakBox.value = null;
        }
      }
    }
    const weakpointNow = evWeakpointBox.value;
    if (weakpointNow) {
      weakpointNow.ticksLeft -= 1;
      if (weakpointNow.ticksLeft <= 0) evWeakpointBox.value = null;
    }
    // Overheat attrition bites for windows carried INTO this tick; a
    // window lit by this tick's own resolution starts biting next tick.
    if (evOverheatTicks > 0 && !survDead) {
      applyEventDamage(3, 'Overheat Vent', 'redline_overheat_vent', tickIdx);
    }
    // Window decay: windows set on earlier ticks count down here; a
    // window set by this tick's resolution (below) starts at full.
    if (evStormTicks > 0) evStormTicks -= 1;
    if (evOverheatTicks > 0) evOverheatTicks -= 1;
    if (evBreakTicks > 0) evBreakTicks -= 1;
    if (evSurgeTicks > 0) evSurgeTicks -= 1;

    // The event roll: one roll per tick on the ':event' stream, after
    // the kill cycle and survival have resolved (brief §2.1 placement).
    // Chance = economy base + Loot Beacon (consumable) + the vehicle's
    // scanner affix total, clamped to the [0, EVENT_CHANCE_MAX]
    // envelope. The roll is NOT gated on survival: the shipped ticker
    // never stopped paying for death (death gates the kill cycle, not
    // the reward roll), and offline settlement carries no survival
    // input at all — gating here would silently diverge claim and
    // settlement payouts on identical state. Event DAMAGE still
    // no-ops on a downed hunter (applyEventDamage), and kill-cycle
    // event state (bounties, elites, streaks) simply never resolves
    // without kills.
    {
      const eventChance = Math.min(
        EVENT_CHANCE_MAX,
        Math.max(
          0,
          (request.economy?.eventChanceBase ?? EVENT_CHANCE_BASE)
            + consumableMods.eventChanceBonus
            + tickVehicleScanner,
        ),
      );
      const pickMods = {
        findWeightMult: 1 + consumableMods.eventFindWeightBonus,
        cacheWeightMult: 1 + consumableMods.cacheEventWeightBonus,
      };
      const eventRng = createTickRng(playerId, `${areaId}:event`, tickNumber);
      if (eventRng() < eventChance) {
        const def = pickRoamingEvent(areaId, eventRng, pickMods);
        if (def) resolveRoamingEvent(def, eventRng, tickIdx, tickNumber, tickEffectiveDps);
      } else if (consumableMods.eventForeshadow && tickIdx < ticks - 1) {
        // Data Skimmer foreshadow: peek at next tick's stream and hint
        // the family of whatever is coming — information only, the
        // future tick still rolls its own stream when it arrives.
        const peekRng = createTickRng(playerId, `${areaId}:event`, tickNumber + 1);
        const peeked = peekRoamingEvent(areaId, peekRng, eventChance, pickMods);
        if (peeked) {
          const flavor =
            peeked.family === 'find'
              ? 'something buried'
              : peeked.family === 'hazard'
                ? 'something dangerous'
                : peeked.family === 'fight'
                  ? 'something hostile'
                  : 'something unusual';
          feedEvents.push({
            at: now - (ticks - 1 - tickIdx) * TICK_MS,
            tone: 'event',
            label: 'Signal spike',
            detail: `The skimmer pings ${flavor} ahead…`,
            areaId,
            eventId: 'foreshadow',
            family: peeked.family,
            hint: true,
          });
        }
      }
    }

    // --- Passive shield recharge (owner ruling 2026-11-10) ---
    // The tick's last step, after every damage source for the tick
    // has resolved (monster hit, environmental events, event-roll
    // hazards): if the hunter took no damage this tick, the shield
    // recharges at its generated rate for the tick's 3 seconds,
    // capped at capacity — Borderlands' rule, with the damage-free
    // tick itself as the only delay. Unmodeled survival (the offline
    // settlement carries no survival input) and a downed hunter
    // never recharge. Restores from earlier in the tick (Shield
    // Cell, coolant, Absorb) are untouched and stack beneath this.
    if (survivalModeled && !survDead) {
      const restored = shieldRechargeAmount({
        shieldHp: survShield,
        capacity: shieldCapacity,
        rechargeRate: shieldRechargeRate,
        tookDamage: tickDamageTaken > 0,
        tickSeconds: TICK_MS / 1000,
      });
      if (restored > 0) {
        survShield += restored;
      }
    }
  }

  // Compute buffer consumption from absorption (flat stacking model),
  // per type: each full per-unit heal (flat, or % of pool at this
  // claim's pools) of a type's pool absorbed = 1 unit of
  // that type consumed. (The pre-repair code lumped both Med Kit types
  // into the base type's count at a hard-coded 150/unit, so Refined
  // absorption was charged as base Med Kits — or not at all, since
  // Refined never activated.)
  if (roamingState) {
    for (const slot of roamingState.slots) {
      if (!isBufferConsumable(slot.consumableId)) continue;
      const initialCount = initialBufferCounts[slot.consumableId] ?? 0;
      if (initialCount <= 0) continue;
      const perUnit = bufferHealPerUnit(slot.consumableId, slot.qualityPercent ?? 100, { maxHp: survMaxHp, shieldCapacity });
      if (perUnit <= 0) continue;
      const startBuf = initialBufferRemaining[slot.consumableId] ?? initialCount * perUnit;
      const startFull = Math.floor(Math.max(0, startBuf) / perUnit);
      const endFull = Math.floor(Math.max(0, slot.remainingBuffer) / perUnit);
      const consumed = Math.min(initialCount, Math.max(0, startFull - endFull));
      if (consumed > 0) {
        consumedConsumables[slot.consumableId] =
          (consumedConsumables[slot.consumableId] ?? 0) + consumed;
      }
      (slot as typeof slot & { bufferCountSnapshot?: number }).bufferCountSnapshot = Math.max(0, initialCount - consumed);
    }
  }

  // Settle the fractional banks: pay the whole amounts, bank the rest.
  // (Math.max also normalizes a float-dust -0 bank to 0.)
  const scrapPaid = Math.floor(scrapFraction + 1e-9);
  const scrapBanked = Math.max(0, Math.round((scrapFraction - scrapPaid) * 1e6) / 1e6);
  const creditsPaid = Math.floor(creditsFraction + 1e-9);
  const creditsBanked = Math.max(0, Math.round((creditsFraction - creditsPaid) * 1e6) / 1e6);
  const xpPaid = Math.floor(xpFraction + 1e-9);
  const xpBanked = Math.max(0, Math.round((xpFraction - xpPaid) * 1e6) / 1e6);
  const keysPaid = Math.floor(keysFraction + 1e-9);
  const keysBanked = Math.max(0, Math.round((keysFraction - keysPaid) * 1e6) / 1e6);

  return {
    actionType: 'cc_claim_roaming_rewards',
    profile: {}, // populated by Supabase RPC
    rewards: {
      ticks,
      creditsAwarded: creditsPaid,
      creditsRemainder: creditsBanked,
      scrapAwarded: scrapPaid,
      scrapRemainder: scrapBanked,
      xpAwarded: xpPaid,
      xpRemainder: xpBanked,
      cacheKeysAwarded: keysAwarded + keysPaid,
      cacheKeyRemainder: keysBanked,
      materials,
      essences,
      killsRecorded,
    },
    items: generatedItems,
    feedEvents,
    // Server-authoritative kill cycle state for client synchronization
    killCycle: {
      currentTargetId: kcTargetId,
      currentTargetHp: Math.max(0, kcTargetHp),
      currentTargetHpMax: kcTargetHpMax,
      monstersKilledCount: kcMonstersKilled,
      totalKills: kcTotalKills,
      lastKilledMonsterId: kcLastKilledId,
    },
    // Server-authoritative survival HP for client synchronization
    survival: (() => {
      const ss = roamingState ? getSurvivalState(roamingState, { maxHp: survMaxHp, shieldCapacity }) : null;
      return {
        currentHp: survHp,
        shieldHp: survShield,
        isDead: survDead,
        killedBy: survKilledBy,
        diedAt: survDiedAt,
        shieldNovaArmed,
        trickleArmed,
        medKitBuffer: ss?.medKitBuffer ?? 0,
        nanoSwarmTicksRemaining: ss?.nanoSwarmTicksRemaining ?? 0,
        adrenalineActive: ss?.adrenalineActive ?? false,
        shieldCellResistance: ss?.shieldCellResistance ?? 0,
      };
    })(),
    // Vehicle outcome (Phase 2b): end-of-claim fuel/condition for
    // the routes to persist; inactiveReason explains an off bonus.
    vehicle: {
      equipped: vehicleInput !== null,
      vehicleClassId: vehicleInput?.vehicle.vehicleClassId ?? null,
      activeTicks: vehicleActiveTicks,
      ticks,
      fuelUnitsStart: vehicleStartFuel,
      fuelUnitsRemaining: Math.round(vehicleFuel * 10000) / 10000,
      fuelConsumed: Math.round((vehicleStartFuel - vehicleFuel) * 10000) / 10000,
      conditionStart: vehicleStartCondition,
      conditionCurrent: Math.round(vehicleCondition * 10000) / 10000,
      conditionMax: vehicleInput?.conditionMax ?? 0,
      inactiveReason: !vehicleInput
        ? 'no_vehicle'
        : vehicleActiveTicks === 0
          ? 'out_of_fuel'
          : null,
    },
    // Roaming events fired this claim + escalated elite kills
    // (overhaul): the routes persist these to the verified action
    // ledger for EV measurement and mastery credit.
    eventsFired,
    eliteKills,
    // Consumables consumed during this claim batch
    consumedConsumables,
    // Updated roaming consumable state for next claim
    roamingConsumableState: roamingState,
    // Active buff display data for client UI
    activeBuffs: roamingState ? buildActiveBuffs(roamingState, tickCount) : [],
  };
}

/**
 * Chance that a boss victory's guaranteed loot roll lands on one of
 * the boss's dedicated drops (boss.dedicatedDrops). The boss defs
 * declare the dedicated pools but no rates, so the rate is a Chef
 * constant — documented in MECHANICS.md §10 (Boss Combat).
 * Pacing-baseline tuning (lifecycle evaluation): 0.25 → 0.10, the
 * Borderlands-standard dedicated rate, so named legendaries stay
 * chase items instead of arriving every fourth kill.
 */
export const BOSS_DEDICATED_DROP_CHANCE = 0.1;

export function processBossAttempt(request: BossAttemptRequest): BossAttemptChefResult {
  const boss = REGION_1_BOSSES.find((entry) => entry.id === request.bossId);
  if (!boss) throw new Error(`Unknown boss: ${request.bossId}`);

  const entryFee = Math.max(0, Math.trunc(request.entryFee ?? 0));

  const input: BossSimulationInput = { ...request, boss };
  // Action skill (0030): the route-resolved fire plan's sim effect
  // joins the sim input. The Fixer plan instead pre-scaled
  // request.consumableQuality (already in the spread); the Scavenger
  // plan resolves in the loot block below.
  if (request.actionSkillFire?.simEffect) {
    input.actionSkill = request.actionSkillFire.simEffect;
  }

  // Telemetry DPS, re-derived from the gear objects. Since the trust
  // hardening (Phase 0 Slice 6) those objects are themselves derived
  // by the verify-boss route from the server's equipped-item records,
  // and skillBonuses is rebuilt there from profiles.skill_spends —
  // the request body no longer supplies either. This figure is
  // telemetry only; the sim below consumes the same derived inputs.
  const serverGearEffectiveDps = computeEffectiveDpsFromGear({
    weapons: [request.primary, request.secondary, request.heavy].filter(
      (w): w is import('../types/items').Weapon => !!w && 'weaponType' in w,
    ),
    ordnance: request.ordnance,
    relic: request.relic,
    classMod: request.classMod,
    skillDpsMult: 1 + (request.skillBonuses?.dps ?? 0),
    skillStatusChance: request.skillBonuses?.statusChance ?? 0,
  });

  const sim = simulateBoss(input);
  const rng = createTickRng(request.playerId, boss.id, request.attemptNonce);
  const rm = getBossRiskModifiers(request.risk);
  const chaosRoll = (rng() - 0.5) * 0.1 + rm.chaos;
  const adjustedWinChance = Math.max(0.02, Math.min(0.98, sim.winChance + chaosRoll));
  const victory = rng() < adjustedWinChance;
  const legendary = applyLegendaryEffects(request.primary, request.pityCount || 0);

  const bonusLootRolls = victory
    ? (rng() < sim.bonusLootChance ? 1 : 0) + (rng() < sim.extraLootRollChance ? 1 : 0)
    : 0;

  const deathFee = victory ? 0 : sim.deathFee;
  // Cache Rank Greed (0031): victory credits scale last; the death
  // fee never does.
  const rawCreditsDelta = victory
    ? Math.round(boss.level * 150 * legendary.creditMult * (1 + (request.cacheRankBonuses?.credits ?? 0)))
    : -deathFee;
  // The entry fee is charged on every resolved attempt, win or lose —
  // it is part of the net delta the applier persists. (bad_decision's
  // 1.25x credit bonus is already folded into legendary.creditMult above.)
  const creditsDelta = rawCreditsDelta - entryFee;

  let xpMult = 1;
  // Relic affixes with xpBoostMod
  request.relic?.affixes.forEach((affix) => {
    if (affix.stat === 'xpBoostMod') xpMult += affix.value;
  });
  // Class mod affixes with xpBoostMod
  request.classMod?.affixes.forEach((affix) => {
    if (affix.stat === 'xpBoostMod') xpMult += affix.value;
  });
  // Skill tree xpBoostMod (previously ignored in boss path)
  xpMult += request.skillBonuses?.xpBoostMod ?? 0;
  // Pacing-baseline tuning: boss XP is boss.level × 50 (was × 20) so the
  // boss ladder stays a meaningful XP source under the stretched curve.
  // Cache Rank Fast Learner (0031) multiplies last.
  const xpAwarded = victory ? Math.round(boss.level * 50 * xpMult * (1 + (request.cacheRankBonuses?.xp ?? 0))) : 0;

  const consumedConsumables = getBossConsumableUsage(
    request.consumables,
    victory,
    Math.min(sim.survivalScore, sim.baseSurvivalScore),
  );
  // Insurance Fraud (legendary weapon): 50% consumable refund on DEFEAT only.
  const refundChance = !victory ? getInsuranceFraudRefundChance(request.primary) : 0;
  if (refundChance > 0) {
    Object.keys(consumedConsumables).forEach((type) => {
      if (rng() < refundChance) delete consumedConsumables[type];
    });
  }
  // Insurance Fraud (Scavenger major skill, Phase 2d): on victory,
  // each used consumable type has the recovery chance to be refunded
  // instead of charged — the skill twin of the legendary refund
  // above. skillBonuses is the server-rebuilt record (verify-boss
  // route), never the request body's copy.
  const recoveryChance = victory ? (request.skillBonuses?.consumableRecovery ?? 0) : 0;
  if (recoveryChance > 0) {
    Object.keys(consumedConsumables).forEach((type) => {
      if (rng() < recoveryChance) delete consumedConsumables[type];
    });
  }

  const loot: GearItem[] = [];
  let scrapAwarded = 0;
  let secondOpinionScrap: BossAttemptChefResult['secondOpinionScrap'] = null;
  let unlockedBossId: string | undefined;
  let dedicatedDropAwarded = false;
  // AL-1 (0070): the dedicated-drop chance in force for this attempt —
  // the claim-resolved value (economy lever + research bonus) and the
  // drop-luck buff. The roll below multiplies the two; the attempt
  // record and the loot receipts stamp the factors separately.
  const dedicatedChance = request.economy?.bossDedicatedChance ?? BOSS_DEDICATED_DROP_CHANCE;
  const dropLuckBonus = request.economy?.dropLuckBonus ?? 0;
  let dedicatedItem: GearItem | null = null;
  const surgeLootIds: string[] = [];
  if (victory) {
    const currentIndex = REGION_1_BOSSES.findIndex((entry) => entry.id === boss.id);
    unlockedBossId = REGION_1_BOSSES[currentIndex + 1]?.id;
    const guaranteedRolls = 1;
    const baseBonusRolls = rng() < 0.3 ? 1 : 0;
    const totalRolls = guaranteedRolls + baseBonusRolls + bonusLootRolls;
    // Dedicated drops: the guaranteed roll can land on the boss's own
    // declared legendary pool (boss.dedicatedDrops ⊆ boss.dropTable,
    // enforced by the content validator). The pool is filtered to
    // effects actually eligible for BossDrop at this boss's tier.
    const eligibleEffects = getEligibleLegendaryEffects(DropSource.BossDrop, boss.tier);
    const dedicatedPool = boss.dedicatedDrops.filter((id) => eligibleEffects.some((eff) => eff.id === id));
    for (let i = 0; i < totalRolls; i++) {
      if (
        i === 0 &&
        dedicatedPool.length > 0 &&
        // Drop luck (0035): the leaderboard buff multiplies the
        // dedicated-drop chance, the boss path's drop-chance lever.
        rng() < dedicatedChance * (1 + dropLuckBonus)
      ) {
        const pick = dedicatedPool[Math.floor(rng() * dedicatedPool.length)];
        dedicatedItem = generateWeapon(
          {
            source: DropSource.BossDrop,
            // Dedicated drops generate at the PLAYER's level once the
            // player outlevels the boss (pacing-baseline tuning):
            // boss levels stop at 45 while roaming legendaries scale
            // to 100, so a boss-level dedicated drop lost the power
            // race for any high-level farmer. Generic rolls below
            // keep boss.level.
            level: Math.max(boss.level, Math.max(1, Math.trunc(request.playerLevel) || boss.level)),
            bossTier: boss.tier,
            forcedRarity: Rarity.Legendary,
            forcedLegendaryEffectId: pick,
          },
          rng,
        );
        loot.push(dedicatedItem);
        dedicatedDropAwarded = true;
      } else {
        loot.push(generateWeapon({ source: DropSource.BossDrop, level: boss.level, bossTier: boss.tier }, rng));
      }
    }

    // Second Opinion (legendary): the guaranteed loot roll happens
    // twice. The boss attempt is atomic — there is no interactive
    // mid-attempt choice anywhere in the game — so the Chef keeps the
    // higher-combatPower weapon (the pick the description promises,
    // automated) and auto-scraps the other at the standard salvage
    // rate (salvageScrap, the TS mirror of cc_salvage_scrap). The
    // scrapped twin is never stored as an item; its scrap is credited
    // through cc_apply_chef_boss_attempt's scrap delta. Bonus rolls
    // (base/consumable) are not part of the pair.
    if (hasSecondOpinion(request.primary) && loot.length > 0) {
      const twin = generateWeapon({ source: DropSource.BossDrop, level: boss.level, bossTier: boss.tier }, rng);
      const first = loot[0] as import('../types/items').Weapon;
      const kept = twin.combatPower > first.combatPower ? twin : first;
      const scrapped = kept === twin ? first : twin;
      // Cache Rank Salvage Hound (0031): the twin's scrap scales last.
      scrapAwarded = Math.round(
        salvageScrap(scrapped.rarity, scrapped.level) * (1 + (request.cacheRankBonuses?.scrap ?? 0)),
      );
      secondOpinionScrap = {
        name: scrapped.name,
        rarity: scrapped.rarity,
        combatPower: scrapped.combatPower,
        scrapAwarded,
      };
      loot[0] = kept;
    }

    // Cache Surge (Scavenger action skill, 0030): extra rolls on
    // victory through the SAME generator the normal rolls use, with
    // the surge rarity weights (content-owned, hard-clamped). The
    // surge never touches the dedicated roll above and mints nothing
    // outside the drop pipeline — these are ordinary boss-drop rolls
    // with bent odds, stored and metered exactly like normal loot.
    const surgePlan = request.actionSkillFire;
    if (surgePlan?.tree === 'Scavenger' && (surgePlan.surgeRolls ?? 0) > 0) {
      for (let i = 0; i < (surgePlan.surgeRolls ?? 0); i++) {
        const surgeItem = generateWeapon(
          {
            source: DropSource.BossDrop,
            level: boss.level,
            bossTier: boss.tier,
            zoneWeights: surgePlan.surgeWeights,
          },
          rng,
        );
        loot.push(surgeItem);
        surgeLootIds.push(surgeItem.id);
      }
    }

    // AL-1 (0070): stamp every loot item with its boss receipt — the
    // boss is the proven killer, the dedicated facts ride each item,
    // and the rarity weights are the ones its roll drew from (generic
    // rolls: the BossDrop base table; surge rolls: the surge weights;
    // the dedicated item's rarity was forced, so it carries no
    // weights — dedicatedHit tells its story). Runs after Second
    // Opinion settles the final array, so a dedicated item the twin
    // scrapped simply never gets stamped — it was never stored.
    const surgeIdSet = new Set(surgeLootIds);
    const genericBossWeights = weightRecord(resolveRarityWeights({ source: DropSource.BossDrop }));
    for (const item of loot) {
      const isDedicated = dedicatedItem !== null && item === dedicatedItem;
      stampDropReceipt(item, {
        foundVia: 'boss',
        foundContext: boss.id,
        foundEnemy: { id: boss.id, name: boss.name, relation: 'killed' },
        dropOdds: {
          dedicatedChance,
          dedicatedHit: isDedicated,
          dropLuckBonus,
          ...(isDedicated
            ? {}
            : {
                rarityWeights: surgeIdSet.has(item.id)
                  ? weightRecord(surgePlan?.surgeWeights ?? {})
                  : genericBossWeights,
              }),
        },
      });
    }
  }

  const projectedPhase = sim.projectedFailurePhase;
  let phaseFailed: string | undefined;
  let bossHpRemaining: number | undefined;
  if (!victory) {
    if (projectedPhase) phaseFailed = projectedPhase.phaseName;
    else if (sim.survivalScore < sim.breakScore && sim.survivalScore < sim.dpsScore) phaseFailed = 'survival';
    else if (sim.breakScore < sim.dpsScore) phaseFailed = 'break';
    else phaseFailed = 'dps';
    bossHpRemaining = Math.round((1 - rng() * 0.6) * 100);
  }

  const resultReasons = victory
    ? [
        projectedPhase?.currentAnswers[0]
          ? `Victory: ${projectedPhase.phaseName} cleared with ${projectedPhase.currentAnswers[0]}.`
          : `Victory: ${boss.name} defeated with current prep.`,
        ...sim.reasons,
      ]
    : [
        projectedPhase
          ? `Defeat: Failed ${projectedPhase.phaseName}. ${projectedPhase.explanation}`
          : `Defeat: ${boss.name} outlasted your current prep.`,
        ...sim.reasons,
      ];

  const result: BossAttemptResult = {
    id: bossAttemptId(request.playerId, boss.id, request.attemptNonce),
    bossId: boss.id,
    timestamp: Date.now(),
    victory,
    winChance: sim.winChance,
    phaseFailed,
    bossHpRemaining,
    consumablesUsed: consumedConsumables,
    consumablesLost: consumedConsumables,
    entryFee,
    // AL-1 (0070): the dedicated-drop facts — the appliers store this
    // attempt object verbatim (ledger result + lastBossAttempt), so
    // stamping here is the whole G2 change; no schema moves.
    dedicatedChance,
    dedicatedDropAwarded,
    dropLuckBonus,
    creditsGained: victory ? Math.max(0, creditsDelta) : 0,
    creditsLost: victory ? Math.max(0, -creditsDelta) : deathFee + entryFee,
    loot: loot.map((item) => item.id),
    reasons: Array.from(new Set(resultReasons)),
    recommendations: sim.recommendations,
    ...(request.actionSkillFire
      ? {
          actionSkill: {
            tree: request.actionSkillFire.tree,
            name: ACTION_SKILL_DEFS[request.actionSkillFire.tree].name,
            fired: true,
            ...(surgeLootIds.length > 0
              ? {
                  surgeRolls: request.actionSkillFire.surgeRolls ?? 0,
                  surgeLoot: surgeLootIds,
                }
              : {}),
            ...(request.actionSkillFire.qualityMultiplier !== undefined
              ? { qualityMultiplier: request.actionSkillFire.qualityMultiplier }
              : {}),
          },
        }
      : {}),
    // Counter Stance (PR-10): the sim's echo — present only when a
    // stance was actually priced (cadence boss + stance chosen).
    ...(sim.counterStance ? { counterStance: sim.counterStance } : {}),
  };

  return {
    actionType: 'cc_apply_boss_attempt',
    profile: {},
    result,
    creditsDelta,
    xpAwarded,
    scrapAwarded,
    secondOpinionScrap,
    loot,
    items: loot,
    consumedConsumables,
    extraLoot: bonusLootRolls > 0,
    bonusLootRolls,
    entryFee,
    dedicatedDropAwarded,
    unlockedBossId,
    telemetry: {
      serverRolled: true,
      adjustedWinChance,
      effectiveDps: serverGearEffectiveDps,
      timeToKill: sim.timeToKill,
    },
  };
}

// --- Endless mode (the Chaos Chamber, 0028) ---

export interface EndlessEncounterRequest extends Omit<BossSimulationInput, 'boss'> {
  playerId: string;
  /** The server-owned run row id (from cc_start_endless_run). */
  runId: string;
  /** The run's anchor level (profile level at run start). */
  startLevel: number;
  /**
   * The depth being resolved. The ROUTE derives this from the run
   * row (depthReached + 1) — it is never read from the request body.
   */
  depth: number;
  /**
   * Live economy levers resolved by the route from the EconomyConfig
   * accessor — never from the client body. Absent = content defaults
   * (direct engine calls in tests).
   */
  economy?: Partial<EndlessLeverValues>;
  /**
   * Action skill fire plan (0030): route-resolved from server
   * records + levers, exactly like the boss attempt's — see
   * BossAttemptRequest.actionSkillFire. Absent = no fire.
   */
  actionSkillFire?: ActionSkillFirePlan | null;
  /**
   * Weekly-leaderboard drop luck (0035): the player's active buff
   * fraction, resolved by the endless route from leaderboard_drop_
   * buffs — never from the client body. While > 0, the Epic and
   * Legendary MILESTONE rarity weights multiply by (1 + bonus),
   * the same treatment roaming and boss drops get. Cache Surge
   * weights are deliberately untouched (a separate player-spent
   * benefit). Absent/0 = the shipped weights, bit-identical.
   */
  dropLuckBonus?: number;
  /**
   * Cache Rank bonuses (Cache Rank slice, 0031): resolved by the
   * endless route from profiles.cache_rank_spends — never from the
   * client body. Applied to the escrow deltas last; damage/max HP
   * reach the sim through the merged skillBonuses keys. Absent =
   * all-zero.
   */
  cacheRankBonuses?: CacheRankBonuses;
  /**
   * Milestone mutators signed on this run (0108): the run row's
   * active_mutators ids, resolved by the endless route from server
   * state — never from the client body. Their terms fold into this
   * encounter (combat through the sim's own channels, yield onto
   * the escrow rewards) via endlessMutatorFold. Absent/empty = the
   * shipped Chamber, bit-identical.
   */
  activeMutatorIds?: string[];
}

export interface EndlessEncounterChefResult {
  actionType: 'cc_apply_endless_encounter';
  /** Public facts about the resolved encounter (no player-readiness data). */
  encounter: Omit<EndlessEncounterDef, 'def'> & {
    weaknesses: string[];
    resistances: string[];
    mechanicName: string;
  };
  result: {
    id: string;
    depth: number;
    bossId: string;
    victory: boolean;
    winChance: number;
    phaseFailed?: string;
    bossHpRemaining?: number;
    reasons: string[];
    recommendations: string[];
    /** Action skill fired in this encounter (0030; player's own data). */
    actionSkill?: {
      tree: string;
      name: string;
      fired: boolean;
      surgeRolls?: number;
      surgeLoot?: string[];
      qualityMultiplier?: number;
    };
    /** Milestone mutators in force for this encounter (0108; player's own data). */
    activeMutators?: { id: string; name: string }[];
  };
  /** Escrow deltas for THIS encounter (paid at run end, not now). */
  rewards: { xp: number; credits: number; scrap: number };
  milestone: boolean;
  /** Milestone gear drop (stored immediately by the route, boss-loot pattern). */
  items: GearItem[];
  /** Cache Surge drops (0030): extra rolls on a victorious fired encounter, stored like milestone items. */
  surgeItems: GearItem[];
  /** True when this victory reached the depth cap — the run banks in full. */
  capReached: boolean;
  telemetry: {
    serverRolled: true;
    adjustedWinChance: number;
    effectiveDps: number;
    timeToKill: number;
  };
}

/**
 * Resolve ONE endless encounter. The run itself (depth, escrow, state)
 * is owned by the SQL appliers; this engine only resolves the fight
 * and the escrow deltas, exactly like processBossAttempt resolves an
 * attempt while cc_apply_chef_boss_attempt persists it.
 *
 * Differences from a boss attempt (all deliberate, see
 * src/content/endless.ts):
 *  - the prepared belt was burned at run start, so no consumables
 *    are consumed here — the belt still PRICES into the sim;
 *  - currency rewards go to escrow (the applier pays at run end);
 *  - milestone depths drop ONE gear item through the shipped
 *    generators with depth-shaped rarity weights;
 *  - no pity, no unlocks, no boss death fee — losing ends the run
 *    and the applier settles escrow at the death fraction.
 */
export function processEndlessEncounter(request: EndlessEncounterRequest): EndlessEncounterChefResult {
  const levers = request.economy;
  // Milestone mutators (0108): the run's signed contracts fold here —
  // combat terms through the sim's own channels (merged skillBonuses
  // keys, the pierce seam, the encounter def's own stats) and yield
  // terms onto the escrow rewards below. No contracts = every fold
  // is the identity and the encounter resolves exactly as shipped.
  const mutatorDefs = endlessMutatorsByIds(request.activeMutatorIds ?? []);
  const mutatorFold = endlessMutatorFold(mutatorDefs);
  let encounter = endlessEncounterForDepth(request.depth, request.startLevel, levers);
  if (mutatorFold.enemyDpsMult !== 1 || mutatorFold.enemyPoolMult !== 1) {
    const scaledDef = {
      ...encounter.def,
      health: Math.round(encounter.def.health * mutatorFold.enemyPoolMult),
      shield: Math.round(encounter.def.shield * mutatorFold.enemyPoolMult),
      armor: Math.round(encounter.def.armor * mutatorFold.enemyPoolMult),
      dps: Math.round(encounter.def.dps * mutatorFold.enemyDpsMult),
    };
    encounter = {
      ...encounter,
      health: scaledDef.health,
      shield: scaledDef.shield,
      armor: scaledDef.armor,
      dps: scaledDef.dps,
      def: scaledDef,
    };
  }
  const boss = encounter.def;

  const skillBonuses: Record<string, number> = { ...(request.skillBonuses ?? {}) };
  if (mutatorDefs.length > 0) {
    skillBonuses.dps = (skillBonuses.dps ?? 0) + mutatorFold.skillBonuses.dps;
    skillBonuses.shieldBreak = (skillBonuses.shieldBreak ?? 0) + mutatorFold.skillBonuses.shieldBreak;
    skillBonuses.armorBreak = (skillBonuses.armorBreak ?? 0) + mutatorFold.skillBonuses.armorBreak;
    skillBonuses.survival = (skillBonuses.survival ?? 0) + mutatorFold.skillBonuses.survival;
    skillBonuses.critDpsBonus = (skillBonuses.critDpsBonus ?? 0) + mutatorFold.skillBonuses.critDpsBonus;
  }

  const input: BossSimulationInput = { ...request, boss, skillBonuses };
  // Action skill (0030): sim-native signatures join the sim input;
  // the Fixer plan pre-scaled request.consumableQuality in the route;
  // the Scavenger plan resolves after the victory roll below.
  if (request.actionSkillFire?.simEffect) {
    input.actionSkill = request.actionSkillFire.simEffect;
  }
  if (mutatorFold.shieldPierceShare > 0) {
    input.chamberShieldPierceShare = mutatorFold.shieldPierceShare;
  }

  const serverGearEffectiveDps = computeEffectiveDpsFromGear({
    weapons: [request.primary, request.secondary, request.heavy].filter(
      (w): w is import('../types/items').Weapon => !!w && 'weaponType' in w,
    ),
    ordnance: request.ordnance,
    relic: request.relic,
    classMod: request.classMod,
    skillDpsMult: 1 + (skillBonuses.dps ?? 0),
    skillStatusChance: request.skillBonuses?.statusChance ?? 0,
  });

  const sim = simulateBoss(input);
  // One RNG stream per (player, run, depth) — replays re-derive the
  // same fight, and the applier's ledger makes them free.
  const rng = createTickRng(request.playerId, `endless:${request.runId}`, request.depth);
  const rm = getBossRiskModifiers(request.risk);
  const chaosRoll = (rng() - 0.5) * 0.1 + rm.chaos;
  const adjustedWinChance = Math.max(0.02, Math.min(0.98, sim.winChance + chaosRoll));
  const victory = rng() < adjustedWinChance;
  const legendary = applyLegendaryEffects(request.primary, 0);

  const baseRewards = victory ? endlessRewardsForDepth(request.depth, encounter.level, levers) : { xp: 0, credits: 0, scrap: 0 };
  let xpMult = 1;
  request.relic?.affixes.forEach((affix) => {
    if (affix.stat === 'xpBoostMod') xpMult += affix.value;
  });
  request.classMod?.affixes.forEach((affix) => {
    if (affix.stat === 'xpBoostMod') xpMult += affix.value;
  });
  xpMult += request.skillBonuses?.xpBoostMod ?? 0;
  // Milestone mutators (0108): the contracts' yield terms multiply
  // the escrow deltas — escrowMult on every currency, xpMult on XP
  // alone — ahead of Cache Rank, which still scales last.
  xpMult *= mutatorFold.xpMult;
  // Cache Rank (0031): escrow deltas scale last, per currency.
  const endlessCacheRank = request.cacheRankBonuses;
  const rewards = {
    xp: Math.round(baseRewards.xp * xpMult * mutatorFold.escrowMult * (1 + (endlessCacheRank?.xp ?? 0))),
    credits: Math.round(baseRewards.credits * legendary.creditMult * mutatorFold.escrowMult * (1 + (endlessCacheRank?.credits ?? 0))),
    scrap: Math.round(baseRewards.scrap * mutatorFold.escrowMult * (1 + (endlessCacheRank?.scrap ?? 0))),
  };

  const milestone = victory && isEndlessMilestoneDepth(request.depth);
  const items: GearItem[] = [];
  if (milestone) {
    const area = ROAMING_AREAS.find((entry) => entry.id === encounter.areaId) ?? ROAMING_AREAS[0];
    const weights = endlessMilestoneRarityWeights(request.depth, levers, request.dropLuckBonus ?? 0);
    const kind = rollAreaDropKind(area, rng);
    let drop: GearItem | null = null;
    switch (kind) {
      case 'weapon':
        drop = generateWeapon(
          { source: DropSource.BossDrop, level: encounter.level, bossTier: boss.tier, zoneWeights: weights },
          rng,
        );
        break;
      case 'shield':
        drop = generateShield(encounter.level, rng, weights);
        break;
      case 'classMod':
        drop = generateClassMod(encounter.level, rng, weights);
        break;
      case 'relic':
        drop = generateRelic(encounter.level, rng, weights);
        break;
      case 'ordnance':
        drop = generateOrdnance(encounter.level, rng, weights);
        break;
      default:
        break;
    }
    // Provenance: the non-weapon generators stamp WorldDrop (their
    // roaming home); a milestone drop's source is the Chamber's
    // boss-tier encounter, so the tag is restamped here — the
    // legendaries-by-source meters count milestone legendaries as
    // boss-sourced, which is what they are.
    if (drop) {
      const milestoneItem = { ...drop, sourceTag: DropSource.BossDrop };
      // AL-1 (0070): the milestone receipt — the encounter was killed
      // (milestones pay only on victory), the context is the depth,
      // and the odds are the depth-shaped weights the roll used.
      stampDropReceipt(milestoneItem, {
        foundVia: 'endless',
        foundContext: request.depth,
        foundEnemy: { id: encounter.id, name: encounter.name, relation: 'killed' },
        dropOdds: { kind, rarityWeights: weightRecord(weights) },
      });
      items.push(milestoneItem);
    }
  }

  // Cache Surge (Scavenger action skill, 0030): extra rolls on a
  // victorious fired encounter through the shipped generator with
  // the surge rarity weights — ordinary Chamber drops with bent
  // odds, stored and metered like milestone drops. Nothing is minted
  // outside the drop pipeline.
  const surgeItems: GearItem[] = [];
  const surgePlan = request.actionSkillFire;
  if (victory && surgePlan?.tree === 'Scavenger' && (surgePlan.surgeRolls ?? 0) > 0) {
    for (let i = 0; i < (surgePlan.surgeRolls ?? 0); i++) {
      const surgeDrop = generateWeapon(
        {
          source: DropSource.BossDrop,
          level: encounter.level,
          bossTier: boss.tier,
          zoneWeights: surgePlan.surgeWeights,
        },
        rng,
      );
      const surgeItem = { ...surgeDrop, sourceTag: DropSource.BossDrop };
      // AL-1 (0070): surge drops carry the same endless receipt, with
      // the surge weights they actually rolled against.
      stampDropReceipt(surgeItem, {
        foundVia: 'endless',
        foundContext: request.depth,
        foundEnemy: { id: encounter.id, name: encounter.name, relation: 'killed' },
        dropOdds: { kind: 'weapon', rarityWeights: weightRecord(surgePlan.surgeWeights ?? {}) },
      });
      surgeItems.push(surgeItem);
    }
  }

  const projectedPhase = sim.projectedFailurePhase;
  let phaseFailed: string | undefined;
  let bossHpRemaining: number | undefined;
  if (!victory) {
    if (projectedPhase) phaseFailed = projectedPhase.phaseName;
    else if (sim.survivalScore < sim.breakScore && sim.survivalScore < sim.dpsScore) phaseFailed = 'survival';
    else if (sim.breakScore < sim.dpsScore) phaseFailed = 'break';
    else phaseFailed = 'dps';
    bossHpRemaining = Math.round((1 - rng() * 0.6) * 100);
  }

  const resultReasons = victory
    ? [
        projectedPhase?.currentAnswers[0]
          ? `Depth ${request.depth} cleared: ${projectedPhase.phaseName} cleared with ${projectedPhase.currentAnswers[0]}.`
          : `Depth ${request.depth} cleared: ${encounter.name} defeated.`,
        ...sim.reasons,
      ]
    : [
        projectedPhase
          ? `The run ends at depth ${request.depth}: Failed ${projectedPhase.phaseName}. ${projectedPhase.explanation}`
          : `The run ends at depth ${request.depth}: ${encounter.name} outlasted the hunter.`,
        ...sim.reasons,
      ];

  const maxDepth = levers?.endlessMaxDepth ?? 250;

  return {
    actionType: 'cc_apply_endless_encounter',
    encounter: {
      depth: encounter.depth,
      kind: encounter.kind,
      id: encounter.id,
      name: encounter.name,
      areaId: encounter.areaId,
      level: encounter.level,
      health: encounter.health,
      shield: encounter.shield,
      armor: encounter.armor,
      dps: encounter.dps,
      weaknesses: [...boss.weaknesses],
      resistances: [...boss.resistances],
      mechanicName: boss.mechanic.name,
    },
    result: {
      id: `endless_${request.playerId}_${request.runId}_${request.depth}`,
      depth: request.depth,
      bossId: encounter.id,
      victory,
      winChance: sim.winChance,
      phaseFailed,
      bossHpRemaining,
      reasons: Array.from(new Set(resultReasons)),
      recommendations: sim.recommendations,
      ...(request.actionSkillFire
        ? {
            actionSkill: {
              tree: request.actionSkillFire.tree,
              name: ACTION_SKILL_DEFS[request.actionSkillFire.tree].name,
              fired: true,
              ...(surgeItems.length > 0
                ? {
                    surgeRolls: request.actionSkillFire.surgeRolls ?? 0,
                    surgeLoot: surgeItems.map((item) => item.name),
                  }
                : {}),
              ...(request.actionSkillFire.qualityMultiplier !== undefined
                ? { qualityMultiplier: request.actionSkillFire.qualityMultiplier }
                : {}),
            },
          }
        : {}),
      ...(mutatorDefs.length > 0
        ? { activeMutators: mutatorDefs.map((def) => ({ id: def.id, name: def.name })) }
        : {}),
    },
    rewards,
    milestone,
    items,
    surgeItems,
    capReached: victory && request.depth >= maxDepth,
    telemetry: {
      serverRolled: true,
      adjustedWinChance,
      effectiveDps: serverGearEffectiveDps,
      timeToKill: sim.timeToKill,
    },
  };
}

// ---------------------------------------------------------------------------
// Weekly World Boss (0107, #223) — the communal damage race.
// ---------------------------------------------------------------------------

export interface WorldBossAttemptRequest extends Omit<BossSimulationInput, 'boss' | 'consumables'> {
  playerId: string;
  /** The attempt nonce (the applier's idempotency key). */
  nonce: string;
  /** The current cycle facts, read from the server cycle row by the route. */
  cycle: WorldBossCycleFacts;
}

export interface WorldBossAttemptChefResult {
  actionType: 'cc_apply_world_boss_attempt';
  /** Damage the applier burns into the shared pool. */
  damage: number;
  telemetry: {
    serverRolled: true;
    effectiveDps: number;
    survivalScore: number;
    chaos: number;
  };
}

/**
 * Price one world boss attempt: the shared boss simulator runs the
 * player's server-derived build against the chassis def for the
 * cycle's CURRENT tier (content: src/content/worldBoss.ts), and the
 * attempt's damage is the deterministic fold attemptDamageFromSim —
 * effective DPS over the engagement window, prorated by how long
 * the build survives the chassis's damage budget, with the
 * nonce-seeded chaos wobble every boss resolution carries. There
 * is no win/lose roll: the boss is a shared pool, and the applier
 * (cc_apply_world_boss_attempt) owns the burn + tier escalation.
 *
 * Attempts price NO consumables in v1 (the request carries none):
 * an uncountered raw build race — prepared-consumable pricing is
 * PR-09 scope, so nothing here grants a buff nothing paid for.
 */
export function processWorldBossAttempt(request: WorldBossAttemptRequest): WorldBossAttemptChefResult {
  const boss = worldBossDefFor(request.cycle);
  const input: BossSimulationInput = { ...request, boss, consumables: {} };
  const sim = simulateBoss(input);

  const modifiers = request.cycle.modifierIds
    .map((id) => WORLD_BOSS_MODIFIER_BY_ID.get(id))
    .filter((m): m is NonNullable<typeof m> => !!m);
  const fold = combinedModifierFold(modifiers);

  // One RNG stream per (player, week, nonce) — a replay re-derives
  // the identical damage, and the applier's ledger makes it free.
  const rng = createTickRng(request.playerId, `world-boss:${request.cycle.isoWeek}`, fnv1a(request.nonce));
  const rm = getBossRiskModifiers(request.risk);
  const chaos = (rng() - 0.5) * 0.1 + rm.chaos;

  const damage = attemptDamageFromSim({
    effectiveDPS: sim.effectiveDPS,
    survivalScore: sim.survivalScore,
    attemptDamageMult: fold.attemptDamageMult,
    chaos,
  });

  return {
    actionType: 'cc_apply_world_boss_attempt',
    damage,
    telemetry: {
      serverRolled: true,
      effectiveDps: sim.effectiveDPS,
      survivalScore: sim.survivalScore,
      chaos,
    },
  };
}

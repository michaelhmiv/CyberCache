import type {
  ActivityLogTag,
  ActivityMode,
  AreaDuelPreview,
  ArenaDuelResult,
  CommendationKind,
  ComputedStats,
  DamageBreakdown,
  DispatchMission,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  HunterState,
  IdleEfficiencyBreakdown,
  ManufacturerId,
  MarketListing,
  MasteryOrbitStatus,
  PinnedGoal,
  Rarity,
  RiskSetting,
  RollOddsReceipt,
  RundownStatKey,
  SavedInvPreset,
  SectorMutatorId,
  SharedBackendSnapshot,
  ShieldBehavior,
  SocialState,
  TintId,
  WeaponType,
} from '../types';
import type { ActionResult, IGameService } from './service';
import {
  createLiveBackendAdapter,
  type ILiveSharedBackendAdapter,
  type LiveBackendConfig,
} from './mockBackendAdapter';
import {
  APP_VERSION,
  BOSS_DROP_RATES,
  BOSS_ONLY_LEGENDARY_EFFECTS,
  BOSSES,
  CACHE_DROP_RATES,
  CACHE_FORGE_LEGENDARY_EFFECTS,
  CACHE_RANK_BUNDLES,
  CACHE_RANK_COSTS,
  CACHE_RANK_TRACKS,
  CONSUMABLE_CATALOG,
  COSMETIC_SKINS,
  CRAFT_RECIPES,
  ENDLESS_DROP_RATES,
  EXTRACT_SITES,
  GEAR_SLOTS,
  GUIDED_MILESTONES,
  HUNTER_IDS,
  HUNTER_SKILL_TREES,
  LEGENDARY_SHIELD_BEHAVIORS,
  LEVEL_XP_TO_NEXT,
  MANUFACTURERS,
  MASTERY_ORBITS,
  MAX_OFFLINE_CAP_HOURS,
  MAX_OFFLINE_CAP_MIN,
  MAX_OFFLINE_CAP_SEC,
  ONBOARDING_STEPS,
  RARITY_ORDER,
  REP_RANK_THRESHOLDS,
  REP_RANK_TRIBUTES,
  REP_SHELF_ITEMS,
  RESEARCH_COURSES,
  RISK_SETTINGS,
  ROAM_AREAS,
  ROAM_DROP_RATES,
  SHIELD_BEHAVIORS,
  TINT_PALETTES,
  VENDOR_ROTATING_STOCK,
  VENDOR_STAPLES,
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_MODIFIERS,
  WORLD_BOSS_PERSONAL_MILESTONES,
  WORLD_BOSS_RULES,
  calcSkillPointsSpent,
  calcWorldBossTier1Hp,
  calcWorldBossTierHp,
  getHunterSkillPointPool,
  getSeededWorldBossWeek,
  isSkillNodeUnlocked,
} from '../data/catalog';
import { audio } from '../audio';
import {
  applyWeaponPartsToStats,
  buildBranchingEncounter,
  createSeededRng,
  ENEMY_VARIANTS,
  getAreaSubZones,
  hashStringSeed,
  MANUFACTURER_GIMMICKS,
  rollEnemyVariant,
  rollModularWeaponParts,
  rollSectorMutators,
  SECTOR_MUTATORS,
  SHIFTING_SUBZONES,
} from '../data/procedural';
import {
  buildProceduralWeaponName,
  getDualElementCombo,
  GLITCH_BEHAVIORS,
  hydrateLegacyAffixRolls,
  rollGlitchBehavior,
  rollTieredAffixes,
  rollWeaponQuirk,
} from '../data/weaponVariations';
import {
  createInitialBounties,
  DISTRESS_SIGNALS,
  getRichProfile,
  getSectorPopulation,
} from '../data/social';

import { getMilestoneProgress, getRolloverUtcDay, isOnboardingStepReady, type StageFxEvent } from '../data/stateHelpers';
export { getLocalRolloverLabel, getMilestoneProgress, getRolloverUtcDay, isOnboardingStepReady, type StageFxEvent } from '../data/stateHelpers';

const ELEMENTS: ElementType[] = ['kinetic', 'fire', 'shock', 'corrosive', 'cryo', 'void'];
const MAKERS: ManufacturerId[] = ['redline', 'ironwood', 'blastforge', 'prismatek', 'throwtech', 'helixworks'];

const SLOT_NOUNS: Record<GearSlot, string[]> = {
  primary: ['Rivet Shotgun', 'Scrap Scattergun', 'Pneumatic Breacher', 'Flak Repeater'],
  secondary: ['Rapid Sidearm', 'Burst SMG', 'Rail Pistol', 'Arc Beam'],
  heavy: ['Blast Cannon', 'Slag Mortar', 'Bore Launcher', 'Siege Flak'],
  ordnance: ['Thermite Charge', 'Arc Cluster', 'Acid Canister', 'Cryo Mine'],
  shield: ['Alloy Barrier', 'Capacitor Frame', 'Bulkhead Ward', 'Aegis Shell'],
  classMod: ['Hunter Rig', 'Field Harness', 'Tactical Relay', 'Scrapper Core'],
  relic: ['Vault Sigil', 'Amber Gyro', 'Foundry Totem', 'Salvage Matrix'],
};

let uidCounter = 1;
function uid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}`;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function generateGearItem(opts: {
  level: number;
  slot?: GearSlot;
  rarity?: Rarity;
  manufacturer?: ManufacturerId;
  weaponType?: WeaponType;
  nameOverride?: string;
  source?: 'cache' | 'boss' | 'roam';
  effectOverride?: string;
  seed?: number;
  forceGlitch?: boolean;
  forceQuirk?: boolean;
}): GearItem {
  const seed = (opts.seed ?? Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  const rng = createSeededRng(seed);
  const sPick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length) % arr.length];

  const slot = opts.slot ?? sPick(GEAR_SLOTS);
  const rarity = opts.rarity ?? rollRarity(0);
  const maker = opts.manufacturer ?? sPick(MAKERS);
  const element: ElementType =
    maker === 'prismatek'
      ? sPick(['shock', 'cryo'])
      : maker === 'blastforge'
        ? 'fire'
        : maker === 'throwtech'
          ? 'corrosive'
          : maker === 'helixworks'
            ? 'void'
            : sPick(ELEMENTS);

  const isWeapon = slot === 'primary' || slot === 'secondary' || slot === 'heavy';
  const weaponType: WeaponType | undefined = isWeapon
    ? opts.weaponType ??
      (slot === 'primary'
        ? sPick(['Shotgun', 'SMG', 'Sniper', 'Beam'])
        : slot === 'secondary'
          ? sPick(['Pistol', 'SMG', 'Beam'])
          : 'Launcher')
    : undefined;

  const rIdx = RARITY_ORDER.indexOf(rarity);
  const mult = 1 + rIdx * 0.34;
  const lvl = Math.max(1, Math.min(100, Math.round(opts.level)));
  const rollFactor = 0.85 + rng() * 0.3;
  const rollQuality = Math.min(100, Math.max(25, Math.round(((rollFactor - 0.85) / 0.3) * 70 + 28)));
  const power = Math.round((24 + lvl * 9.5) * mult * rollFactor);

  // Dual-Elemental (all 30 ordered pairs) & Glitch-Forged Behavior roll:
  // Prismatek Rare+ has elevated chance; Epic (28%) & Legendary (48%) can also roll Glitch-Forged
  let secondaryElement: ElementType | undefined;
  let glitchForged = false;
  let glitchBehavior: GearItem['glitchBehavior'];
  if (isWeapon) {
    const glitchChance =
      opts.forceGlitch
        ? 1.0
        : maker === 'prismatek' && rIdx >= 2
          ? 0.35 + (rIdx - 2) * 0.18
          : rIdx === 3
            ? 0.28
            : rIdx === 4
              ? 0.48
              : 0;
    if (glitchChance > 0 && rng() < glitchChance) {
      glitchForged = true;
      const otherEls = ELEMENTS.filter((e) => e !== element);
      secondaryElement = sPick(otherEls);
      glitchBehavior = rollGlitchBehavior(rng);
    }
  }

  const stats: GearItem['stats'] = { power };
  const weaponParts = isWeapon ? rollModularWeaponParts(seed, maker) : undefined;
  if (isWeapon || slot === 'ordnance') {
    stats.damage = Math.round(power * (slot === 'heavy' ? 1.35 : slot === 'primary' ? 1.15 : 0.95));
    stats.fireRate = Number((slot === 'primary' ? 1.8 : slot === 'secondary' ? 3.2 : 1.1).toFixed(1));
    stats.critChance = Math.round(6 + rIdx * 3 + (maker === 'redline' ? 6 : 0));
    stats.statusChance = Math.round(8 + rIdx * 4 + (maker === 'prismatek' ? 14 : maker === 'helixworks' ? 8 : 0));
    if (isWeapon && weaponType && weaponParts) {
      applyWeaponPartsToStats(stats, weaponType, weaponParts, glitchForged, glitchBehavior, element, secondaryElement);
    }
  } else if (slot === 'shield') {
    stats.shieldCap = Math.round(power * 2.4);
    stats.rechargeRate = Math.round(power * 0.35);
    stats.armor = Math.round(power * 0.45);
    stats.mitigationPct = Math.min(45, 8 + rIdx * 5);
  } else {
    stats.skillPower = Math.round(8 + rIdx * 5 + lvl * 0.4);
    stats.lootLuck = Math.round(4 + rIdx * 4);
    stats.armor = Math.round(power * 0.3);
  }

  // Expanded tiered affix pool (T1-T5, slot-aware for Relics & Encounter Speed)
  const affixCount = Math.min(4, rIdx + 1);
  const affixRolls = rollTieredAffixes(rng, rarity, affixCount, rollQuality, slot);
  const affixes = affixRolls.map((a) => a.label);

  // Independent Weapon Quirk / Anointment (45 endgame perks)
  const quirk = isWeapon ? rollWeaponQuirk(rng, rarity, Boolean(opts.forceQuirk || opts.forceGlitch || (opts.source === 'boss' && rIdx >= 2))) : undefined;

  let classModHunter: HunterId | undefined;
  let classModBoosts: Record<string, number> | undefined;
  if (slot === 'classMod') {
    classModHunter = sPick(HUNTER_IDS);
    const tree = HUNTER_SKILL_TREES[classModHunter];
    classModBoosts = { [tree[0].id]: 1 + Math.floor(rIdx / 2) };
    if (rIdx >= 2 && tree[2]) classModBoosts[tree[2].id] = 1;
  }

  const parts = weaponParts ? weaponParts.map((p) => p.name) : undefined;

  const bossAffixBonus = affixRolls.find((a) => a.statKey === 'bossDamage')?.value ?? 0;
  const waveAffixBonus = affixRolls.find((a) => a.statKey === 'waveDamage')?.value ?? 0;
  const mods: GearItem['mods'] = {
    bossPct: rIdx >= 2 || bossAffixBonus > 0 ? (rIdx >= 2 ? 4 + rIdx * 3 : 0) + bossAffixBonus : undefined,
    wavePct: rIdx >= 2 || waveAffixBonus > 0 ? (rIdx >= 2 ? 3 + rIdx * 2 : 0) + waveAffixBonus : undefined,
    shieldPct: slot === 'shield' ? 6 + rIdx * 4 : undefined,
    armorPct: slot === 'shield' || slot === 'classMod' ? 5 + rIdx * 2 : undefined,
    offlinePct: slot === 'relic' ? 6 + rIdx * 4 : undefined,
    dropPct: stats.lootLuck ? stats.lootLuck : undefined,
    scrapPct: maker === 'throwtech' ? 10 + rIdx * 3 : undefined,
  };

  const name =
    opts.nameOverride ??
    buildProceduralWeaponName({
      rng,
      rarity,
      slot,
      weaponType,
      element,
      secondaryElement,
      glitchForged,
      glitchBehavior,
      affixRolls,
      fallbackNouns: SLOT_NOUNS[slot],
    });
  const valueCr = Math.round(power * (3.2 + rIdx * 2.4) * (glitchForged ? 1.25 : 1) * (quirk ? 1.12 : 1));
  const salvageScrap = Math.max(4, Math.round((6 + lvl * 0.7) * (1 + rIdx * 0.85)));

  // Legendary effects: 8 cache-forge eligible vs 17 boss-drop only (25 total)
  const legendaryEffect =
    rarity === 'legendary'
      ? opts.effectOverride ??
        (opts.source === 'boss'
          ? sPick(BOSS_ONLY_LEGENDARY_EFFECTS).desc
          : sPick(CACHE_FORGE_LEGENDARY_EFFECTS).desc)
      : undefined;

  // Legendary shields never roll Standard
  const shieldBehavior: ShieldBehavior | undefined =
    slot === 'shield'
      ? rarity === 'legendary'
        ? sPick(LEGENDARY_SHIELD_BEHAVIORS)
        : sPick(SHIELD_BEHAVIORS)
      : undefined;

  return {
    id: uid('itm'),
    seed,
    name,
    slot,
    weaponType,
    rarity,
    level: lvl,
    element,
    secondaryElement,
    glitchForged: glitchForged || undefined,
    glitchBehavior,
    manufacturer: maker,
    stats,
    affixes,
    affixRolls,
    quirk,
    legendaryEffect,
    shieldBehavior,
    rollQuality,
    parts,
    weaponParts,
    classModHunter,
    classModBoosts,
    mods,
    locked: rarity === 'legendary',
    createdAt: Date.now(),
    valueCr,
    salvageScrap,
  };
}

interface RarityRollResult {
  rarity: Rarity;
  chancePct: number;
  basePct: string;
  dedicated?: boolean;
}

/**
 * Roaming / general world drop rarity roll with multiplicative luck & area danger scaling.
 * Base odds: Legendary 0.20% (cap 0.75%), Epic 3.0% (cap 10.0%), Rare 16.0% (cap 32.0%).
 */
function rollRarityDetailed(luckPct: number, minRarity: Rarity = 'common', areaLevel = 1): RarityRollResult {
  const clampedLuck = Math.max(0, Math.min(300, luckPct));
  const luckMult = 1 + clampedLuck * 0.006;
  const dangerMult = 1 + Math.max(0, areaLevel - 1) * 0.005;
  const mult = luckMult * dangerMult;

  const legPct = Math.min(ROAM_DROP_RATES.legendaryMaxPct, ROAM_DROP_RATES.legendaryBasePct * mult);
  const epicPct = Math.min(ROAM_DROP_RATES.epicMaxPct, ROAM_DROP_RATES.epicBasePct * mult);
  const rarePct = Math.min(ROAM_DROP_RATES.rareMaxPct, ROAM_DROP_RATES.rareBasePct * mult);
  const uncommonPct = ROAM_DROP_RATES.uncommonBasePct;

  const r = Math.random() * 100;
  let picked: Rarity = 'common';
  let chancePct = Math.max(1, 100 - legPct - epicPct - rarePct - uncommonPct);
  let basePct = `${ROAM_DROP_RATES.commonBasePct.toFixed(1)}%`;

  if (r < legPct) {
    picked = 'legendary';
    chancePct = legPct;
    basePct = `${ROAM_DROP_RATES.legendaryBasePct.toFixed(2)}%`;
  } else if (r < legPct + epicPct) {
    picked = 'epic';
    chancePct = epicPct;
    basePct = `${ROAM_DROP_RATES.epicBasePct.toFixed(1)}%`;
  } else if (r < legPct + epicPct + rarePct) {
    picked = 'rare';
    chancePct = rarePct;
    basePct = `${ROAM_DROP_RATES.rareBasePct.toFixed(1)}%`;
  } else if (r < legPct + epicPct + rarePct + uncommonPct) {
    picked = 'uncommon';
    chancePct = uncommonPct;
    basePct = `${ROAM_DROP_RATES.uncommonBasePct.toFixed(1)}%`;
  }

  if (RARITY_ORDER.indexOf(picked) < RARITY_ORDER.indexOf(minRarity)) {
    picked = minRarity;
    if (picked === 'epic') {
      chancePct = 100 - legPct;
      basePct = `${(100 - ROAM_DROP_RATES.legendaryBasePct).toFixed(2)}%`;
    } else if (picked === 'rare') {
      chancePct = 100 - legPct - epicPct;
      basePct = `${(100 - ROAM_DROP_RATES.legendaryBasePct - ROAM_DROP_RATES.epicBasePct).toFixed(1)}%`;
    } else if (picked === 'uncommon') {
      chancePct = 100 - legPct - epicPct - rarePct;
      basePct = `${(100 - ROAM_DROP_RATES.legendaryBasePct - ROAM_DROP_RATES.epicBasePct - ROAM_DROP_RATES.rareBasePct).toFixed(1)}%`;
    }
  }
  return { rarity: picked, chancePct, basePct };
}

function rollRarity(luckPct: number, minRarity: Rarity = 'common', areaLevel = 1): Rarity {
  return rollRarityDetailed(luckPct, minRarity, areaLevel).rarity;
}

/** Cache rarity roll: Rare 73.0% / Epic 25.0% / Legendary 2.0% */
function rollCacheRarity(): { rarity: Rarity; odds: string; basePct: string } {
  const r = Math.random() * 100;
  if (r < CACHE_DROP_RATES.legendaryPct) {
    const s = `${CACHE_DROP_RATES.legendaryPct.toFixed(1)}%`;
    return { rarity: 'legendary', odds: s, basePct: s };
  }
  if (r < CACHE_DROP_RATES.legendaryPct + CACHE_DROP_RATES.epicPct) {
    const s = `${CACHE_DROP_RATES.epicPct.toFixed(1)}%`;
    return { rarity: 'epic', odds: s, basePct: s };
  }
  const s = `${CACHE_DROP_RATES.rarePct.toFixed(1)}%`;
  return { rarity: 'rare', odds: s, basePct: s };
}

/**
 * Foundry Boss rarity roll (100% Rare+):
 * Primary chase is the Boss's dedicated signature Legendary (4.0% base, up to 8.5% with luck/tier),
 * plus a genuinely rare 0.75% base (cap 1.5%) World Legendary roll.
 */
function rollBossRarity(luckPct: number, bossOrder: number): RarityRollResult {
  const clampedLuck = Math.max(0, Math.min(200, luckPct));
  const luckMult = 1 + clampedLuck * 0.004;
  const tierMult = 1 + Math.max(0, bossOrder - 1) * 0.02;

  const dedicatedLegPct = Math.min(
    BOSS_DROP_RATES.dedicatedLegendaryMaxPct,
    BOSS_DROP_RATES.dedicatedLegendaryPct * luckMult * tierMult,
  );
  const worldLegPct = Math.min(
    BOSS_DROP_RATES.worldLegendaryMaxPct,
    BOSS_DROP_RATES.worldLegendaryPct * luckMult,
  );
  const epicPct = Math.min(BOSS_DROP_RATES.epicMaxPct, BOSS_DROP_RATES.epicBasePct * luckMult);
  const rarePct = Math.max(1, 100 - dedicatedLegPct - worldLegPct - epicPct);

  const r = Math.random() * 100;
  if (r < dedicatedLegPct) {
    return {
      rarity: 'legendary',
      chancePct: dedicatedLegPct,
      basePct: `${BOSS_DROP_RATES.dedicatedLegendaryPct.toFixed(1)}% Dedicated`,
      dedicated: true,
    };
  }
  if (r < dedicatedLegPct + worldLegPct) {
    return {
      rarity: 'legendary',
      chancePct: worldLegPct,
      basePct: `${BOSS_DROP_RATES.worldLegendaryPct.toFixed(2)}% World`,
      dedicated: false,
    };
  }
  if (r < dedicatedLegPct + worldLegPct + epicPct) {
    return {
      rarity: 'epic',
      chancePct: epicPct,
      basePct: `${BOSS_DROP_RATES.epicBasePct.toFixed(1)}%`,
    };
  }
  return {
    rarity: 'rare',
    chancePct: rarePct,
    basePct: `${BOSS_DROP_RATES.rareBasePct.toFixed(1)}%`,
  };
}

/** Endless Chaos rarity roll: normal waves stay ultra-rare; 5th-depth bosses guarantee Epic+ with 2.5%+ Leg. */
function rollEndlessRarity(luckPct: number, depth: number): RarityRollResult {
  const clampedLuck = Math.max(0, Math.min(200, luckPct));
  const luckMult = 1 + clampedLuck * 0.004;
  const isBossWave = depth % 5 === 0;

  if (isBossWave) {
    const legPct = Math.min(
      ENDLESS_DROP_RATES.bossWaveMaxLegendaryPct,
      (ENDLESS_DROP_RATES.bossWaveBaseLegendaryPct + Math.floor(depth / 5) * ENDLESS_DROP_RATES.bossWavePer5DepthLegendaryPct) *
        luckMult,
    );
    if (Math.random() * 100 < legPct) {
      return {
        rarity: 'legendary',
        chancePct: legPct,
        basePct: `${ENDLESS_DROP_RATES.bossWaveBaseLegendaryPct.toFixed(1)}% Boss Wave`,
      };
    }
    return {
      rarity: 'epic',
      chancePct: 100 - legPct,
      basePct: `${(100 - ENDLESS_DROP_RATES.bossWaveBaseLegendaryPct).toFixed(1)}%`,
    };
  }

  const legPct = Math.min(
    ENDLESS_DROP_RATES.waveMaxLegendaryPct,
    (ENDLESS_DROP_RATES.waveBaseLegendaryPct + depth * ENDLESS_DROP_RATES.wavePerDepthLegendaryPct) * luckMult,
  );
  const epicPct = Math.min(
    ENDLESS_DROP_RATES.waveMaxEpicPct,
    (ENDLESS_DROP_RATES.waveBaseEpicPct + depth * ENDLESS_DROP_RATES.wavePerDepthEpicPct) * luckMult,
  );
  const r = Math.random() * 100;
  if (r < legPct) {
    return {
      rarity: 'legendary',
      chancePct: legPct,
      basePct: `${ENDLESS_DROP_RATES.waveBaseLegendaryPct.toFixed(2)}%`,
    };
  }
  if (r < legPct + epicPct) {
    return {
      rarity: 'epic',
      chancePct: epicPct,
      basePct: `${ENDLESS_DROP_RATES.waveBaseEpicPct.toFixed(1)}%`,
    };
  }
  const minRar: Rarity = depth >= 4 ? 'rare' : 'uncommon';
  return {
    rarity: minRar,
    chancePct: 100 - legPct - epicPct,
    basePct: `${(100 - ENDLESS_DROP_RATES.waveBaseLegendaryPct - ENDLESS_DROP_RATES.waveBaseEpicPct).toFixed(1)}%`,
  };
}

function generateDispatchPool(): DispatchMission[] {
  return [
    { id: 'dsp_1', kind: 'foot', title: 'Crane Yard Recon', tier: 1, durationSec: 7200, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '480 Cr · 35 Scrap · Uncommon+' },
    { id: 'dsp_2', kind: 'foot', title: 'Dustwaste Scout', tier: 1, durationSec: 7200, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '540 Cr · Fuel Cell · Rare Chance' },
    { id: 'dsp_3', kind: 'foot', title: 'Bulkhead Sweep', tier: 2, durationSec: 28800, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '1,250 Cr · 85 Scrap · Rare+' },
    { id: 'dsp_4', kind: 'foot', title: 'Rift Perimeter Walk', tier: 2, durationSec: 28800, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '1,400 Cr · Essences · Epic Chance' },
    { id: 'dsp_5', kind: 'courier', title: 'Slag Convoy Courier', tier: 2, durationSec: 28800, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '1,950 Cr · 120 Scrap · Rare+' },
    { id: 'dsp_6', kind: 'courier', title: 'Vault Bore Express', tier: 3, durationSec: 86400, elapsedSec: 0, status: 'available', assignedGearIds: [], rewardPreview: '4,200 Cr · 1 Cache Key · Epic+' },
  ];
}

function createInitialState(): GameState {
  const starterShotgun = generateGearItem({
    level: 3,
    slot: 'primary',
    weaponType: 'Shotgun',
    rarity: 'common',
    manufacturer: 'ironwood',
    nameOverride: 'Ironwood Pneumatic Rivet Shotgun',
    forceQuirk: true,
  });
  const starterShield = generateGearItem({
    level: 3,
    slot: 'shield',
    rarity: 'uncommon',
    manufacturer: 'prismatek',
    nameOverride: 'Prismatek Scrapyard Barrier',
  });
  const starterSecondary = generateGearItem({
    level: 2,
    slot: 'secondary',
    weaponType: 'Pistol',
    rarity: 'uncommon',
    manufacturer: 'redline',
    nameOverride: 'Redline Spark Sidearm',
  });
  const starterRelic = generateGearItem({
    level: 2,
    slot: 'relic',
    rarity: 'rare',
    manufacturer: 'throwtech',
    nameOverride: 'ThrowTech Amber Gyro-Relic',
  });
  starterRelic.affixRolls = [
    { id: 'afx_overkill', statKey: 'overkillSpillover', value: 35, tier: 3, rollPct: 72, label: '+35% Overkill Spillover' },
    { id: 'afx_execute', statKey: 'executeThreshold', value: 10, tier: 3, rollPct: 75, label: '+10% Execute HP' },
    ...(starterRelic.affixRolls ?? []).filter((a) => a.statKey !== 'overkillSpillover' && a.statKey !== 'executeThreshold').slice(0, 1),
  ];
  starterRelic.affixes = starterRelic.affixRolls.map((a) => a.label);
  const spareHeavy = generateGearItem({
    level: 3,
    slot: 'heavy',
    weaponType: 'Launcher',
    rarity: 'epic',
    manufacturer: 'blastforge',
    nameOverride: 'BlastForge Kiln-Bore Mortar',
  });
  const spareMod = generateGearItem({
    level: 2,
    slot: 'classMod',
    rarity: 'uncommon',
    manufacturer: 'helixworks',
    nameOverride: 'HelixWorks Optics Harness',
  });
  spareMod.classModHunter = 'vesper';
  spareMod.classModBoosts = { gs_dmg_1: 2, gs_crit_1: 1 };

  const hunters: Record<HunterId, HunterState> = {
    vesper: {
      id: 'vesper',
      name: 'Vesper Cole',
      archetype: 'Gunslinger',
      treeName: 'Gunslinger',
      actionSkillName: 'Quickdraw Salvo',
      actionSkillDesc: 'Cache-touched outlaw barrage (+65% DPS burst).',
      actionSkillSelected: true,
      basePerk: 'Cache-touched Gunslinger · Weapon & Crit Mastery',
      spritePath: 'assets/sprites/hunter_gunslinger.png',
      loadout: {
        primary: starterShotgun.id,
        secondary: starterSecondary.id,
        shield: starterShield.id,
        relic: starterRelic.id,
      },
      presets: [
        { id: 'p1', name: 'Dustwaste Roam', slots: { primary: starterShotgun.id, secondary: starterSecondary.id, shield: starterShield.id, relic: starterRelic.id } },
        { id: 'p2', name: 'Boss Melt', slots: { primary: starterShotgun.id, heavy: spareHeavy.id, shield: starterShield.id } },
      ],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_gunslinger',
      equippedTintId: 'arctic',
    },
    silas: {
      id: 'silas',
      name: 'Silas Boone',
      archetype: 'Demolition',
      treeName: 'Demolition',
      actionSkillName: 'Blast Charge',
      actionSkillDesc: 'Living ordnance shaped charge dealing 280% Power splash.',
      actionSkillSelected: true,
      basePerk: 'Living Ordnance · Heavy & Armor Break',
      spritePath: 'assets/sprites/hunter_demo.png',
      loadout: { heavy: spareHeavy.id, shield: starterShield.id },
      presets: [{ id: 'p1', name: 'Demolition Rig', slots: { heavy: spareHeavy.id, shield: starterShield.id } }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_demo',
      equippedTintId: 'arctic',
    },
    josie: {
      id: 'josie',
      name: 'Josie Lode',
      archetype: 'Scavenger',
      treeName: 'Scavenger',
      actionSkillName: 'Scrap Magnet',
      actionSkillDesc: 'Salvage machine pulse pulling bonus credits, scrap & +40% Loot Luck.',
      actionSkillSelected: true,
      basePerk: 'Salvage Machine · Economy & Offline',
      spritePath: 'assets/sprites/hunter_scavenger.png',
      loadout: { secondary: starterSecondary.id, classMod: spareMod.id },
      presets: [{ id: 'p1', name: 'Loot Sweep', slots: { secondary: starterSecondary.id, classMod: spareMod.id } }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_scavenger',
      equippedTintId: 'void',
    },
    doc: {
      id: 'doc',
      name: 'Doc Sutter',
      archetype: 'Fixer',
      treeName: 'Fixer',
      actionSkillName: 'Overclock',
      actionSkillDesc: 'Instantly completes the in-progress unit on every active workshop bench.',
      actionSkillSelected: true,
      basePerk: 'Walking Workshop · Crafting, Repair & Trade',
      spritePath: 'assets/sprites/hunter_fixer.png',
      loadout: { primary: starterShotgun.id, shield: starterShield.id, classMod: spareMod.id },
      presets: [{ id: 'p1', name: 'Fixer Bench', slots: { primary: starterShotgun.id, shield: starterShield.id } }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_fixer',
      equippedTintId: 'arctic',
    },
  };

  const marketListings: MarketListing[] = [
    {
      id: 'mkt_1',
      seller: '@RustViper',
      category: 'gear',
      itemName: 'Sovereign Rivet Breacher',
      rarity: 'legendary',
      element: 'fire',
      manufacturer: 'ironwood',
      qty: 1,
      unitPriceCr: 6400,
      createdAt: Date.now() - 1200_000,
      listingKind: 'auction',
      auctionEndsAt: Date.now() + 240_000,
      currentBidCr: 4800,
      highestBidder: '@IronMaw',
      bidCount: 4,
      gearData: generateGearItem({ level: 6, slot: 'primary', weaponType: 'Shotgun', rarity: 'legendary', manufacturer: 'ironwood', nameOverride: 'Sovereign Rivet Breacher', source: 'cache', forceGlitch: true }),
    },
    {
      id: 'mkt_2',
      seller: '@AlloyBench',
      category: 'gear',
      itemName: 'Prismatek Nova Bulkhead',
      rarity: 'epic',
      element: 'shock',
      manufacturer: 'prismatek',
      qty: 1,
      unitPriceCr: 2850,
      haggleAllowed: true,
      createdAt: Date.now() - 2400_000,
      gearData: generateGearItem({ level: 5, slot: 'shield', rarity: 'epic', manufacturer: 'prismatek', nameOverride: 'Prismatek Nova Bulkhead' }),
    },
    {
      id: 'mkt_3',
      seller: '@ScrapSiren',
      category: 'gear',
      itemName: 'HelixWorks Void Sniper',
      rarity: 'rare',
      element: 'void',
      manufacturer: 'helixworks',
      qty: 1,
      unitPriceCr: 1150,
      haggleAllowed: true,
      createdAt: Date.now() - 3600_000,
      gearData: generateGearItem({ level: 4, slot: 'primary', weaponType: 'Sniper', rarity: 'rare', manufacturer: 'helixworks', nameOverride: 'HelixWorks Void Sniper' }),
    },
    {
      id: 'mkt_4',
      seller: '@SlagHammer',
      category: 'cores',
      itemName: 'Legendary Core (x2)',
      rarity: 'legendary',
      qty: 2,
      unitPriceCr: 2600,
      haggleAllowed: true,
      createdAt: Date.now() - 4200_000,
    },
    {
      id: 'mkt_5',
      seller: '@BrassForge',
      category: 'consumables',
      itemName: 'Rivet Overdrive Cell (x3)',
      rarity: 'uncommon',
      qty: 3,
      unitPriceCr: 195,
      stackId: 'stk_overdrive',
      createdAt: Date.now() - 5000_000,
    },
    {
      id: 'mkt_6',
      seller: '@DeepDelver',
      category: 'essences',
      itemName: 'Amber Spark Essence (x4)',
      rarity: 'rare',
      element: 'fire',
      qty: 4,
      unitPriceCr: 310,
      stackId: 'stk_essence',
      createdAt: Date.now() - 5400_000,
    },
    {
      id: 'mkt_7',
      seller: '@KilnArtisan',
      category: 'skins',
      itemName: 'Crafted Forgeplate Livery',
      rarity: 'epic',
      qty: 1,
      unitPriceCr: 1950,
      haggleAllowed: true,
      skinId: 'skin_crafted_forgeplate',
      createdAt: Date.now() - 6200_000,
    },
    {
      id: 'mkt_8',
      seller: '@ThrowStrip',
      category: 'materials',
      itemName: 'Hull Patch Kit (x3)',
      rarity: 'uncommon',
      qty: 3,
      unitPriceCr: 220,
      stackId: 'stk_patchkit',
      createdAt: Date.now() - 7200_000,
    },
    {
      id: 'mkt_9',
      seller: '@VaultArchivist',
      category: 'gear',
      itemName: 'Kiln-Forged Void Repeater',
      rarity: 'legendary',
      element: 'void',
      manufacturer: 'helixworks',
      qty: 1,
      unitPriceCr: 7200,
      listingKind: 'auction',
      auctionEndsAt: Date.now() + 95_000,
      currentBidCr: 5200,
      highestBidder: '@PrismAce',
      bidCount: 6,
      createdAt: Date.now() - 900_000,
      gearData: generateGearItem({ level: 7, slot: 'primary', weaponType: 'SMG', rarity: 'legendary', manufacturer: 'helixworks', nameOverride: 'Kiln-Forged Void Repeater', source: 'boss', forceGlitch: true }),
    },
    {
      id: 'mkt_10',
      seller: '@AmberBroker',
      category: 'consumables',
      itemName: 'Foundry Runner Supply Crate',
      rarity: 'epic',
      qty: 1,
      unitPriceCr: 1280,
      listingKind: 'bundle',
      bundleContents: ['3x Field Med Kit', '3x Shield Cell', '2x Fuel Cell', '2x Amber Spark Essence'],
      createdAt: Date.now() - 1500_000,
    },
    {
      id: 'mkt_11',
      seller: '@BrassForge',
      category: 'materials',
      itemName: 'Garage Refit Bundle',
      rarity: 'rare',
      qty: 1,
      unitPriceCr: 980,
      listingKind: 'bundle',
      bundleContents: ['3x Hull Patch Kit', '3x Fuel Cell', '1x Calibration Core'],
      createdAt: Date.now() - 2100_000,
    },
    {
      id: 'mkt_12',
      seller: '@IronGrinder',
      category: 'scrap',
      itemName: 'Scrap Lot (x250)',
      rarity: 'common',
      qty: 250,
      unitPriceCr: 4,
      haggleAllowed: true,
      createdAt: Date.now() - 1200_000,
    },
    {
      id: 'mkt_13',
      seller: '@RustHauler',
      category: 'scrap',
      itemName: 'Salvage Scrap Crate (x100)',
      rarity: 'common',
      qty: 100,
      unitPriceCr: 5,
      haggleAllowed: true,
      createdAt: Date.now() - 1800_000,
    },
  ];

  const today = getRolloverUtcDay();

  return {
    schemaVersion: 3,
    account: {
      handle: 'Guest_412',
      isGuest: true,
      authProvider: 'guest',
      started: true,
      starterHunterPicked: false,
      level: 1,
      xp: 0,
      xpToNext: LEVEL_XP_TO_NEXT[0],
      totalXp: 0,
      cacheRank: 1,
      cacheRankXp: 0,
      cacheRankXpToNext: 1500,
      cacheTokens: 1,
      cacheRankPerks: {
        credits: 0,
        xp: 0,
        scrap: 0,
        damage: 0,
        maxHp: 1,
        cacheQuality: 0,
        marketProceeds: 0,
      },
      lastSavedAt: Date.now(),
    },
    wallet: {
      credits: 5000,
      scrap: 500,
      cacheKeys: 3,
      legendaryCores: 0,
      vehicleFuel: 100,
      vehicleFuelMax: 1000,
    },
    activeHunterId: 'vesper',
    hunters,
    inventory: [starterShotgun, starterSecondary, starterShield, starterRelic, spareHeavy, spareMod],
    savedInvPresets: [
      { id: 'invp_leg', name: 'Legendaries', search: '', filterRarity: 'legendary', filterSlot: 'all', filterElement: 'all' },
      { id: 'invp_sh', name: 'Shields', search: '', filterRarity: 'all', filterSlot: 'shield', filterElement: 'all' },
    ],
    stacks: [
      { id: 'AmmoPack', name: 'Ammo Pack', category: 'consumable', qty: 3, quality: 100, effect: '+10s uninterrupted fire (10m Roam Window)', beltRole: 'pre', durationSec: 600, coverageWindowSec: 600, sourceHint: 'Craft Bench or Marla Quill (150 Cr)', craftRecipeId: 'recipe_ammo_pack', valueCr: 150 },
      { id: 'OrdnanceCharge', name: 'Ordnance Charge', category: 'consumable', qty: 4, quality: 100, effect: '+1 grenade use (shield/armor break)', beltRole: 'pre', durationSec: 30, sourceHint: 'Craft Bench or Marla Quill (400 Cr)', craftRecipeId: 'recipe_ordnance', valueCr: 400 },
      { id: 'ShieldCell', name: 'Shield Cell', category: 'consumable', qty: 3, quality: 100, effect: '+100 Shield HP + recharge (Auto <25%)', beltRole: 'mid', sourceHint: 'Marla Quill (300 Cr) or Craft Bench', craftRecipeId: 'recipe_shieldcell', valueCr: 300 },
      { id: 'MedKit', name: 'Med Kit', category: 'consumable', qty: 5, quality: 100, effect: '+150 HP survival check (Auto <50%)', beltRole: 'emergency', sourceHint: 'Craft Bench or Marla Quill (250 Cr)', craftRecipeId: 'recipe_medkit', valueCr: 250 },
      { id: 'GenericFuelCell', name: 'Generic Fuel Cell', category: 'material', qty: 4, quality: 100, effect: '+100 Vehicle Fuel (profile tank)', sourceHint: 'Marla Quill (40 Cr) or Dispatch', craftRecipeId: 'recipe_fuel_cell', valueCr: 40 },
      { id: 'PatchKit', name: 'Patch Kit', category: 'material', qty: 3, quality: 100, effect: 'Restores 30 vehicle condition (timed repair job)', sourceHint: 'Craft Bench or Marla Quill (150 Cr)', craftRecipeId: 'recipe_patch_kit', valueCr: 150 },
      { id: 'CalibrationCore', name: 'Calibration Core', category: 'material', qty: 2, quality: 100, effect: '2,500 Shield Tech points at 100% quality', sourceHint: 'Extraction or Craft Bench', craftRecipeId: 'recipe_calibration_core', valueCr: 380 },
      { id: 'BallisticParts', name: 'Ballistic Parts', category: 'material', qty: 8, quality: 100, effect: 'Base weapon & ammo crafting material', sourceHint: 'Dustwaste / Redline / Ironwood & Salvage', craftRecipeId: 'refine_tempered_parts', valueCr: 110 },
      { id: 'ReactiveComponents', name: 'Reactive Components', category: 'material', qty: 6, quality: 100, effect: 'Base ordnance & survival crafting material', sourceHint: 'BlastForge Yards / ThrowTech Dumpnet', craftRecipeId: 'refine_stabilized_cells', valueCr: 130 },
      { id: 'TechFragments', name: 'Tech Fragments', category: 'material', qty: 5, quality: 100, effect: 'Base shield & utility crafting material', sourceHint: 'Prismatek Reactor / HelixWorks Labyrinth', craftRecipeId: 'refine_woven_circuits', valueCr: 150 },
      { id: 'VoidDust', name: 'Void Dust', category: 'material', qty: 3, quality: 100, effect: 'High-tier void crafting material', sourceHint: 'HelixWorks Labyrinth & Extraction', craftRecipeId: 'refine_condensed_void', valueCr: 180 },
      { id: 'Chromaweave', name: 'Chromaweave', category: 'material', qty: 1, quality: 100, effect: 'Tint palette crafting material (1 per paid palette)', sourceHint: 'Extraction Passes & Workshop Synthesis', craftRecipeId: 'refine_chromaweave', valueCr: 280 },
    ],
    belt: {
      pre: 'OrdnanceCharge',
      mid: 'ShieldCell',
      emergency: 'MedKit',
    },
    activeBuffs: [],
    vehicles: [
      {
        id: 'veh_scrap_bike',
        name: 'Scrap Bike',
        tier: 'uncommon',
        fuel: 85,
        maxFuel: 100,
        condition: 90,
        yieldMult: 1.18,
        speedBonus: 14,
      },
      {
        id: 'veh_hauler',
        name: 'Ironwood Hauler Rig',
        tier: 'rare',
        fuel: 22,
        maxFuel: 120,
        condition: 26,
        yieldMult: 1.32,
        speedBonus: 8,
      },
    ],
    equippedVehicleId: 'veh_scrap_bike',
    run: {
      activeMode: 'roam',
      viewMode: 'roam',
      running: true,
      tickProgress: 0.8,
      serverSyncProgressSec: 0,
      pendingSyncBatch: { ticks: 0, damage: 0, kills: 0, cr: 0, scrap: 0, xp: 0 },
      lastBatchSync: null,
      lastTickSyncedAt: Date.now(),
      hp: 960,
      maxHp: 960,
      shield: 190,
      maxShield: 190,
      shieldBroken: false,
      novaArmed: true,
      shieldRechargeDelayTicks: 0,
      killedSinceLastDeath: true,
      enemyName: 'Salvage Drone Mk-I',
      enemyHp: 1650,
      enemyMaxHp: 1650,
      enemyElement: 'kinetic',
      enemyVariant: 'standard',
      enemyPackSize: 1,
      enemyPackAlive: 1,
      enemyPackHps: [1650],
      recentTickKills: [],
      overdriveStacks: 0,
      magTickCycle: 0,
      kills: 0,
      actionSkillCharge: 65,
      actionSkillActiveSec: 0,
      roamAreaId: 'dustwaste_frontier',
      sectorSeed: 41201,
      activeMutators: ['scrap_surge'],
      mutatorRotateSec: 180,
      activeSubZoneId: 'sz_sunken_foundry',
      subZoneProgress: 25,
      discoveredSubZones: ['sz_sunken_foundry'],
      activeEncounter: null,
      sectorBuffs: [],
      encounterCooldownTicks: 12,
      roamCoverage: { stackId: 'AmmoPack', name: 'Ammo Pack', remainingSec: 600, windowSec: 600 },
      riskSetting: 'Balanced',
      preppedBossId: 'dune_tyrant',
      bossFightActive: false,
      unlockedBossIdx: 0,
      bossFirstClearedIds: [],
      bossFailures: {},
      bossAttemptsToday: { day: today, counts: {} },
      endlessDepth: 1,
      endlessEntryToday: { day: today, count: 0 },
      endlessEscrowCr: 0,
      endlessEscrowScrap: 0,
      endlessEscrowXp: 0,
      endlessEscrowItems: [],
      endlessModifier: 'Volatile Drones (+25% Loot)',
      extractSiteId: 'dustwaste_frontier',
      extractMethod: 'surface',
      extractPassSec: 0,
      extractPassTotalSec: 600,
      extractSavedProgress: 0,
      deathOverlaySec: 0,
      majorLootReveal: null,
      displacementNotice: null,
      tickGainToast: null,
      overclockActiveSec: 0,
      worldPulseIndex: 0,
      lastInterruptedMode: null,
      tickStreak: 0,
      actionSkillAutoFire: false,
      autoEquipUpgrades: false,
      autoRefillConsumables: false,
      autoRepeatBossEndless: false,
      lockedMutatorId: null,
      pinnedGoal: { kind: 'level', label: 'Next Level' },
      dropLuckBuffSec: 2 * 86400 + 14 * 3600,
      dropLuckBuffPct: 10,
      lowFuelNotified: false,
      lowConditionNotified: false,
    },
    craft: {
      benchTimeBankSec: 42,
      fixerOverclockPct: 35,
      jobs: [
        {
          id: 'job_init_1',
          recipeId: 'recipe_medkit',
          name: 'Med Kit',
          kind: 'craft',
          unitsTotal: 2,
          unitsDone: 0,
          secPerUnit: 90,
          elapsedSec: 2,
          quality: 100,
          status: 'paused',
        },
      ],
      recentCompletions: ['Pneumatic Rivet Shotgun (84% Q)'],
      favoriteRecipeIds: ['recipe_ammo_pack', 'recipe_medkit', 'recipe_fuel_cell'],
      lastCrafted: { recipeId: 'recipe_medkit', units: 2 },
      showLegacyRecipes: false,
    },
    dispatch: generateDispatchPool(),
    dispatchRedealToday: { day: today, count: 0 },
    research: {
      activeCourseId: 'ballistics_theory',
      elapsedSec: 120,
      completedIds: [],
      justCompletedCourseId: null,
    },
    areaMastery: {
      dustwaste_frontier: { xp: 40, rank: 1 },
      redline_circuit: { xp: 0, rank: 0 },
      ironwood_bastion: { xp: 0, rank: 0 },
      blastforge_yards: { xp: 0, rank: 0 },
      prismatek_reactor: { xp: 0, rank: 0 },
      throwtech_dumpnet: { xp: 0, rank: 0 },
      helixworks_labyrinth: { xp: 0, rank: 0 },
    },
    market: {
      listings: marketListings,
      history: [
        { id: 'tr_1', ts: Date.now() - 3600_000, side: 'sell', itemName: 'Bolted Flak Repeater', priceCr: 620, counterparty: '@ScrapVane' },
      ],
      repairBoard: [
        { id: 'rep_1', board: 'repair', poster: '@IronMaw', targetName: 'Dune Welder Buggy', rarity: 'rare', kitsNeeded: 1, rewardCr: 480, createdAt: Date.now() - 900_000, expiresAt: Date.now() + 7 * 86400_000, status: 'open' },
        { id: 'rep_2', board: 'repair', poster: '@KilnZero', targetName: 'Foundry Crawler', rarity: 'epic', kitsNeeded: 2, rewardCr: 1120, createdAt: Date.now() - 1800_000, expiresAt: Date.now() + 7 * 86400_000, status: 'open' },
      ],
      shieldBoard: [
        { id: 'shd_1', board: 'shield', poster: '@ArcSable', targetName: 'Prismatek Bulwark', fromBehavior: 'Standard', toBehavior: 'Nova', rarity: 'epic', kitsNeeded: 1, rewardCr: 740, createdAt: Date.now() - 700_000, expiresAt: Date.now() + 7 * 86400_000, status: 'open' },
        { id: 'shd_2', board: 'shield', poster: '@VoltBreaker', targetName: 'HelixWorks Capacitor', fromBehavior: 'Turtle', toBehavior: 'Amp', rarity: 'legendary', kitsNeeded: 1, rewardCr: 1350, createdAt: Date.now() - 1600_000, expiresAt: Date.now() + 7 * 86400_000, status: 'open' },
      ],
      vendorDailyId: 'daily_ironwood_epic',
      vendorRotatingIds: VENDOR_ROTATING_STOCK.map((v) => v.id),
      repStanding: {
        redline: 140,
        ironwood: 280,
        blastforge: 90,
        prismatek: 160,
        throwtech: 75,
        helixworks: 110,
      },
      repRanks: {
        redline: 0,
        ironwood: 0,
        blastforge: 0,
        prismatek: 0,
        throwtech: 0,
        helixworks: 0,
      },
      weeklyCrateReady: false,
      weeklySignatureReady: false,
      adCacheReadyAt: 0,
      watchlist: ['Shotgun', 'Fire'],
      lastCanceledListing: null,
      vendorBuyCaps: { stk_ammopack: 10, stk_medkit: 10, stk_shieldcap: 10, stk_fuel: 10, stk_patchkit: 5 },
      slotSessionSpins: 0,
      slotSessionNetCr: 0,
    },
    claimables: {
      dailyStreakDay: 3,
      dailyClaimedToday: false,
      dailyFreshGrant: false,
      lastLoginUtcDay: '',
      contracts: [
        { id: 'cnt_1', kind: 'daily', title: 'Scrap 5 Salvage Drones', progress: 5, target: 5, rewardText: '650 Cr · 40 Scrap', rewardCr: 650, rewardScrap: 40, claimed: false },
        { id: 'cnt_2', kind: 'daily', title: 'Complete 2 Craft Units', progress: 1, target: 2, rewardText: '400 Cr · 25 Scrap', rewardCr: 400, rewardScrap: 25, claimed: false },
        { id: 'cnt_3', kind: 'daily', title: 'Defeat Any Foundry Boss', progress: 0, target: 1, rewardText: '1,200 Cr · 60 Scrap', rewardCr: 1200, rewardScrap: 60, claimed: false },
        { id: 'cnt_w1', kind: 'weekly', title: 'Scrap 40 Wasteland Drones', progress: 18, target: 40, rewardText: '2,400 Cr · 150 Scrap', rewardCr: 2400, rewardScrap: 150, claimed: false },
        { id: 'cnt_w2', kind: 'weekly', title: 'Clear 3 Foundry Bosses', progress: 1, target: 3, rewardText: '3,200 Cr · 180 Scrap', rewardCr: 3200, rewardScrap: 180, claimed: false },
        { id: 'cnt_w3', kind: 'weekly', title: 'Complete 12 Bench Units', progress: 3, target: 12, rewardText: '2,100 Cr · 120 Scrap', rewardCr: 2100, rewardScrap: 120, claimed: false },
        { id: 'cnt_w4', kind: 'weekly', title: 'Push Endless Depth 10', progress: 3, target: 10, rewardText: '2,800 Cr · 160 Scrap', rewardCr: 2800, rewardScrap: 160, claimed: false },
        { id: 'cnt_w5', kind: 'weekly', title: 'Finish 2 Extraction Passes', progress: 0, target: 2, rewardText: '3,000 Cr · 200 Scrap', rewardCr: 3000, rewardScrap: 200, claimed: false },
      ],
      dailySetBonusClaimed: false,
      weeklySetBonusClaimed: false,
      dailyRerollFreeUsed: false,
      weeklyRerollFreeUsed: false,
      offlineRecap: null,
      weeklyEarningsReadyCr: 1250,
    },
    collections: [0, 1, 2, 4, 7, 12, 19],
    ownedSkins: ['std_gunslinger', 'std_demo', 'std_scavenger', 'std_fixer'],
    ownedTints: ['arctic', 'void'],
    recentDrops: [starterShotgun, starterRelic],
    activityLog: [
      { id: 'log_1', ts: Date.now() - 60000, tag: 'System', text: 'Linked to Scrapyard Flats relay. 1s attack ticks & 15s batched sync online.' },
      { id: 'log_2', ts: Date.now() - 30000, tag: 'Loot', text: 'Equipped Ironwood Pneumatic Rivet Shotgun.', rarity: 'rare', odds: '100% starter' },
    ],
    lifetime: {
      totalKills: 18,
      bossesCleared: 1,
      legendariesFound: 0,
      itemsCrafted: 3,
      creditsEarned: 5000,
      bestEndlessDepth: 3,
      tradesCompleted: 1,
      servicesDone: 1,
      killsByWeaponType: { Shotgun: 14, Pistol: 4 },
      killsByElement: { kinetic: 11, fire: 4, shock: 3 },
    },
    settings: {
      soundEnabled: true,
      musicEnabled: true,
      masterVolume: 75,
      muted: false,
      autoSalvageBelow: 'none',
      compactInventory: true,
      reducedMotion: false,
      pushDispatchReady: true,
      pushCraftReady: true,
      pushWeeklyReset: false,
      pushLowFuelCondition: true,
      notificationsEnabled: false,
      uiDensity: 'compact',
      tourCompleted: false,
      lastSeenVersion: APP_VERSION,
    },
    social: {
      callsign: 'Scrapyard Specialist',
      allegiance: 'ironwood',
      warPoints: 340,
      warStipendClaimed: false,
      followedHandles: ['@RustViper', '@BrassForge'],
      rivalHandles: ['@IronMaw'],
      commendationsGiven: {},
      duelRecord: { wins: 0, losses: 0 },
      notifications: [
        {
          id: 'ntf_1',
          ts: Date.now() - 420_000,
          kind: 'commendation',
          title: 'Commendation Received',
          text: '@RustViper commended you for Clean Build!',
          handle: '@RustViper',
          read: false,
        },
        {
          id: 'ntf_2',
          ts: Date.now() - 960_000,
          kind: 'sale',
          title: 'Market Sale Settled',
          text: '@ScrapVane bought Bolted Flak Repeater for 620 Cr.',
          handle: '@ScrapVane',
          read: false,
        },
        {
          id: 'ntf_3',
          ts: Date.now() - 1800_000,
          kind: 'outbid',
          title: 'Auction Watch Alert',
          text: '@IronMaw bid 4,800 Cr on Sovereign Rivet Breacher (60s snipe guard active).',
          handle: '@IronMaw',
          read: true,
        },
      ],
      buyOrders: [
        {
          id: 'wtb_1',
          buyer: '@PrismAce',
          itemName: 'Amber Spark Essence',
          category: 'essences',
          rarity: 'rare',
          qty: 2,
          unitPriceCr: 345,
          escrowCr: 690,
          createdAt: Date.now() - 1800_000,
        },
        {
          id: 'wtb_2',
          buyer: '@BrassForge',
          itemName: 'Hull Patch Kit',
          category: 'materials',
          rarity: 'uncommon',
          qty: 2,
          unitPriceCr: 255,
          escrowCr: 510,
          createdAt: Date.now() - 2600_000,
        },
        {
          id: 'wtb_3',
          buyer: '@RustViper',
          itemName: 'Rivet Overdrive Cell',
          category: 'consumables',
          rarity: 'uncommon',
          qty: 2,
          unitPriceCr: 225,
          escrowCr: 450,
          createdAt: Date.now() - 3400_000,
        },
      ],
      haggleOffers: [],
      bounties: createInitialBounties(),
      crew: {
        name: 'Rust Flats Irregulars',
        members: [
          { handle: '@RustViper', role: 'Lead Scout', hunterId: 'vesper', status: 'Roaming Rust Flats', online: true },
          { handle: '@BrassForge', role: 'Bench Tech', hunterId: 'doc', status: 'Crafting Frames', online: true },
          { handle: '@AshRunner', role: 'Loot Runner', hunterId: 'josie', status: 'Endless D-18', online: false },
        ],
        log: [
          { id: 'clog_1', ts: Date.now() - 600_000, handle: '@RustViper', text: 'Dropped a Glitch-Forged Shotgun in Slag Pit! +5% Crew Synergy active.' },
          { id: 'clog_2', ts: Date.now() - 1500_000, handle: '@BrassForge', text: 'Loaded a tuned loaner Shotgun & Nova Shield into Crew Stash.' },
        ],
        stash: [
          {
            id: 'cstash_1',
            owner: '@BrassForge',
            borrowedBy: null,
            item: generateGearItem({
              level: 5,
              slot: 'primary',
              weaponType: 'Shotgun',
              rarity: 'epic',
              manufacturer: 'ironwood',
              nameOverride: 'Crew Loaner Rivet Sweeper',
              forceGlitch: true,
            }),
          },
          {
            id: 'cstash_2',
            owner: '@RustViper',
            borrowedBy: null,
            item: generateGearItem({
              level: 5,
              slot: 'shield',
              rarity: 'epic',
              manufacturer: 'prismatek',
              nameOverride: 'Crew Loaner Nova Ward',
            }),
          },
        ],
      },
      distressRespondedIds: [],
      publicLogEnabled: true,
      deathForensics: [
        {
          id: 'df_sample_1',
          ts: Date.now() - 5400_000,
          enemyName: 'Kiln Crusher (Boss #4)',
          location: 'Boss Arena',
          enemyElement: 'fire',
          incomingDmgPerTick: 142,
          playerMaxHp: 210,
          playerMaxShield: 165,
          mitigationPct: 14,
          cause: 'Sustained Fire splash broke shield in 2 ticks before Emergency Med Kit cycled.',
          advice: 'Equip a Cryo primary (×1.3 Weak) and assign Shield Cell to Mid (<25% SH) belt slot.',
        },
      ],
      glitchMuseum: [
        generateGearItem({
          level: 4,
          slot: 'primary',
          weaponType: 'Shotgun',
          rarity: 'epic',
          manufacturer: 'prismatek',
          nameOverride: 'Glitch-Forged Arc-Flame Breacher',
          forceGlitch: true,
        }),
      ],
    },
    milestones: {
      claimedIds: [],
      dismissed: false,
      collapsed: false,
      equippedCount: 0,
      craftQueuedCount: 0,
      endlessRunsStarted: 0,
      dispatchStartedCount: 0,
      cachesCracked: 0,
      marketActionCount: 0,
      cacheTokensSpent: 0,
    },
    onboarding: {
      active: true,
      step: 0,
      completed: false,
      skipped: false,
      claimedSteps: [],
      firstUpgradeDropped: false,
      firstFiveMinBanner: false,
      firstFiveMinDismissed: false,
    },
    worldBoss: createInitialWorldBossState(),
  };
}

function createInitialWorldBossState(): import('../types').WeeklyWorldBossState {
  const week = getSeededWorldBossWeek();
  const participants = 18;
  const priorMedianDamage = 42_000;
  const tier1Hp = calcWorldBossTier1Hp(participants, priorMedianDamage);
  const tierHpMax = calcWorldBossTierHp(tier1Hp, 1);
  // Start slightly chipped by the community so the communal bar feels alive
  const initialCommunalChip = Math.round(tierHpMax * 0.24);
  return {
    weekKey: week.weekKey,
    chassisId: week.chassis.id,
    modifierIds: week.modifiers.map((m) => m.id),
    participants,
    priorMedianDamage,
    tier1Hp,
    currentTier: 1,
    tierHpMax,
    tierHpRemaining: Math.max(1, tierHpMax - initialCommunalChip),
    totalCommunalDamage: initialCommunalChip,
    personalDamage: 0,
    attemptsDay: getRolloverUtcDay(),
    attemptsUsedToday: 0,
    claimedPersonalMilestones: [],
    tiersClearedPaid: 0,
    weeklyKeysEarned: 0,
    recentAttackLog: [],
  };
}

function migrateLegacyHunterId(id: string): HunterId {
  if (id === 'vesper' || id === 'silas' || id === 'josie' || id === 'doc') return id;
  if (id === 'demo') return 'silas';
  if (id === 'scavenger') return 'josie';
  if (id === 'fixer') return 'doc';
  return 'vesper';
}

function migrateElement(el: string | undefined): ElementType {
  if (el === 'thermal') return 'fire';
  if (el === 'arc') return 'shock';
  if (el === 'kinetic' || el === 'fire' || el === 'shock' || el === 'corrosive' || el === 'cryo' || el === 'void') return el;
  return 'kinetic';
}

function migrateMaker(m: string | undefined): ManufacturerId {
  if (m === 'ironjaw') return 'ironwood';
  if (m === 'veltrix') return 'prismatek';
  if (m === 'kragworks') return 'blastforge';
  if (m === 'aegis9') return 'prismatek';
  if (m === 'mireco') return 'throwtech';
  if (m === 'sableline') return 'redline';
  if (m === 'redline' || m === 'ironwood' || m === 'blastforge' || m === 'prismatek' || m === 'throwtech' || m === 'helixworks') return m;
  return 'ironwood';
}

export class MockGameService implements IGameService {
  private state: GameState;
  private listeners = new Set<() => void>();
  private fxListeners = new Set<(ev: StageFxEvent) => void>();
  private liveBackend: ILiveSharedBackendAdapter;

  constructor(saved?: Partial<GameState> | null, backendConfig?: Partial<LiveBackendConfig>) {
    this.liveBackend = createLiveBackendAdapter(backendConfig);
    const base = createInitialState();
    if (saved && typeof saved === 'object') {
      const migratedHunters = { ...base.hunters };
      if (saved.hunters && typeof saved.hunters === 'object') {
        const rawHunters = saved.hunters as Record<string, Partial<HunterState>>;
        for (const [rawKey, val] of Object.entries(rawHunters)) {
          const cid = migrateLegacyHunterId(rawKey);
          migratedHunters[cid] = {
            ...base.hunters[cid],
            ...val,
            id: cid,
            name: base.hunters[cid].name,
            archetype: base.hunters[cid].archetype,
            treeName: base.hunters[cid].treeName,
            spritePath: base.hunters[cid].spritePath,
            actionSkillSelected: val?.actionSkillSelected ?? true,
            equippedTintId: val?.equippedTintId ?? 'arctic',
            pinnedTrophies: Array.isArray(val?.pinnedTrophies) ? val.pinnedTrophies : [],
          };
        }
      }

      const rawSocial = (saved.social ?? {}) as Partial<SocialState>;
      this.state = {
        ...base,
        ...saved,
        schemaVersion: 6,
        activeHunterId: migrateLegacyHunterId(String(saved.activeHunterId ?? 'vesper')),
        account: {
          ...base.account,
          ...(saved.account ?? {}),
          started: true,
          cacheRankPerks: { ...base.account.cacheRankPerks, ...(saved.account?.cacheRankPerks ?? {}) },
        },
        wallet: { ...base.wallet, ...(saved.wallet ?? {}) },
        run: { ...base.run, ...(saved.run ?? {}) },
        craft: {
          ...base.craft,
          ...(saved.craft ?? {}),
          favoriteRecipeIds: saved.craft?.favoriteRecipeIds ?? base.craft.favoriteRecipeIds,
        },
        research: { ...base.research, ...(saved.research ?? {}) },
        market: {
          ...base.market,
          ...(saved.market ?? {}),
          listings: (() => {
            const existing = Array.isArray(saved.market?.listings) ? saved.market.listings : base.market.listings;
            if (existing.some((l) => !l.isMine && l.category === 'scrap')) return existing;
            const scrapSeeds = base.market.listings.filter((l) => l.category === 'scrap');
            return [...existing, ...scrapSeeds];
          })(),
          watchlist: saved.market?.watchlist ?? base.market.watchlist,
          vendorBuyCaps: { ...base.market.vendorBuyCaps, ...(saved.market?.vendorBuyCaps ?? {}) },
        },
        claimables: { ...base.claimables, ...(saved.claimables ?? {}) },
        lifetime: {
          ...base.lifetime,
          ...(saved.lifetime ?? {}),
          killsByWeaponType: { ...base.lifetime.killsByWeaponType, ...(saved.lifetime?.killsByWeaponType ?? {}) },
          killsByElement: { ...base.lifetime.killsByElement, ...(saved.lifetime?.killsByElement ?? {}) },
        },
        settings: { ...base.settings, ...(saved.settings ?? {}) },
        social: {
          ...base.social,
          ...rawSocial,
          duelRecord: { ...base.social.duelRecord, ...(rawSocial.duelRecord ?? {}) },
          followedHandles: Array.isArray(rawSocial.followedHandles) ? rawSocial.followedHandles : base.social.followedHandles,
          rivalHandles: Array.isArray(rawSocial.rivalHandles) ? rawSocial.rivalHandles : base.social.rivalHandles,
          commendationsGiven: rawSocial.commendationsGiven ?? base.social.commendationsGiven,
          notifications: Array.isArray(rawSocial.notifications) ? rawSocial.notifications : base.social.notifications,
          buyOrders: Array.isArray(rawSocial.buyOrders) ? rawSocial.buyOrders : base.social.buyOrders,
          haggleOffers: Array.isArray(rawSocial.haggleOffers) ? rawSocial.haggleOffers : base.social.haggleOffers,
          bounties: Array.isArray(rawSocial.bounties) ? rawSocial.bounties : base.social.bounties,
          crew: rawSocial.crew ? { ...base.social.crew, ...rawSocial.crew } : base.social.crew,
          distressRespondedIds: Array.isArray(rawSocial.distressRespondedIds) ? rawSocial.distressRespondedIds : [],
          deathForensics: Array.isArray(rawSocial.deathForensics) ? rawSocial.deathForensics : base.social.deathForensics,
          glitchMuseum: Array.isArray(rawSocial.glitchMuseum) ? rawSocial.glitchMuseum : base.social.glitchMuseum,
        },
        milestones: {
          ...base.milestones,
          ...(saved.milestones ?? {}),
          claimedIds: Array.isArray(saved.milestones?.claimedIds)
            ? Array.from(new Set(saved.milestones.claimedIds))
            : base.milestones.claimedIds,
        },
        onboarding: (() => {
          const claimedSteps = Array.isArray(saved.onboarding?.claimedSteps)
            ? Array.from(new Set(saved.onboarding.claimedSteps))
            : base.onboarding.claimedSteps;
          const allDone =
            Boolean(saved.onboarding?.completed) ||
            claimedSteps.length >= ONBOARDING_STEPS.length;
          const skipped = Boolean(saved.onboarding?.skipped);
          const firstFiveDismissed = Boolean(saved.onboarding?.firstFiveMinDismissed);
          return {
            ...base.onboarding,
            ...(saved.onboarding ?? {}),
            claimedSteps,
            completed: allDone,
            skipped,
            active: allDone || skipped ? false : (saved.onboarding?.active ?? base.onboarding.active),
            firstUpgradeDropped:
              Boolean(saved.onboarding?.firstUpgradeDropped) ||
              (saved.lifetime?.totalKills ?? 0) >= 2,
            firstFiveMinDismissed: firstFiveDismissed,
            firstFiveMinBanner: firstFiveDismissed ? false : Boolean(saved.onboarding?.firstFiveMinBanner),
          };
        })(),
        savedInvPresets: Array.isArray(saved.savedInvPresets) ? saved.savedInvPresets : base.savedInvPresets,
        hunters: migratedHunters,
      };
      this.state.inventory = this.state.inventory.map((it) => {
        const isWeapon = it.slot === 'primary' || it.slot === 'secondary' || it.slot === 'heavy';
        const maker = migrateMaker(it.manufacturer);
        const seed = it.seed ?? hashStringSeed(it.id);
        const weaponParts = isWeapon
          ? (Array.isArray(it.weaponParts) && it.weaponParts.length === 6 ? it.weaponParts : rollModularWeaponParts(seed, maker))
          : it.weaponParts;
        const rng = createSeededRng(seed ^ 0x517cc1b7);
        const glitchBehavior = it.glitchForged ? (it.glitchBehavior ?? rollGlitchBehavior(rng)) : it.glitchBehavior;
        const rollQuality = it.rollQuality ?? 78;
        const affixRolls =
          Array.isArray(it.affixRolls) && it.affixRolls.length > 0
            ? it.affixRolls
            : hydrateLegacyAffixRolls(it.affixes ?? [], rollQuality, seed);
        return {
          ...it,
          seed,
          element: migrateElement(it.element),
          secondaryElement: it.secondaryElement ? migrateElement(it.secondaryElement) : undefined,
          glitchBehavior,
          manufacturer: maker,
          rollQuality,
          affixRolls,
          weaponParts,
          parts: weaponParts ? weaponParts.map((p) => p.name) : it.parts,
          classModHunter: it.classModHunter ? migrateLegacyHunterId(it.classModHunter) : undefined,
        };
      });
      if (!Array.isArray(this.state.run.activeMutators) || this.state.run.activeMutators.length === 0) {
        this.state.run.activeMutators = base.run.activeMutators;
      }
      if (!Array.isArray(this.state.run.discoveredSubZones) || this.state.run.discoveredSubZones.length === 0) {
        this.state.run.discoveredSubZones = base.run.discoveredSubZones;
      }
      if (!Array.isArray(this.state.run.sectorBuffs)) {
        this.state.run.sectorBuffs = [];
      }
      if (!this.state.run.activeSubZoneId) {
        this.state.run.activeSubZoneId = getAreaSubZones(this.state.run.roamAreaId)[0].id;
      }
      if (!this.state.run.enemyVariant) {
        this.state.run.enemyVariant = 'standard';
      }
      if (!this.state.stacks.some((s) => s.id === 'stk_ammopack')) {
        this.state.stacks.unshift(base.stacks[0]);
      }
      if (this.state.run.roamAreaId === 'slag_basin') {
        this.state.run.roamAreaId = 'dustwaste_frontier';
      }
      if ((this.state.run.activeEncounter as { chainId?: string } | null)?.chainId === 'pell') {
        this.state.run.activeEncounter = null;
      }
      this.state.claimables.contracts = this.state.claimables.contracts.filter((c) => c.id !== 'cnt_pell');
      if (typeof this.state.run.serverSyncProgressSec !== 'number') {
        this.state.run.serverSyncProgressSec = 0;
      }
      if (!this.state.run.pendingSyncBatch) {
        this.state.run.pendingSyncBatch = { ticks: 0, damage: 0, kills: 0, cr: 0, scrap: 0, xp: 0 };
      }
      if (this.state.run.tickProgress > 1) {
        this.state.run.tickProgress = 0.8;
      }
      this.state.account.xpToNext =
        this.state.account.level >= 100
          ? 0
          : (LEVEL_XP_TO_NEXT[Math.min(98, Math.max(0, this.state.account.level - 1))] ?? 0);

      // Defensively clamp any persisted offlineRecap to the strict 24-hour ceiling
      if (this.state.claimables.offlineRecap) {
        this.state.claimables.offlineRecap.awayMinutes = Math.min(
          MAX_OFFLINE_CAP_MIN,
          Math.max(0, this.state.claimables.offlineRecap.awayMinutes),
        );
      }

      // Advance roaming coverage window & compute offline recap (strictly capped at 24h / 86400s max)
      const rawAwayMs = Math.max(0, Date.now() - (this.state.account.lastSavedAt || Date.now()));
      const rawAwayMin = Math.floor(rawAwayMs / 60_000);
      const strictAwaySec = Math.min(MAX_OFFLINE_CAP_SEC, Math.floor(rawAwayMs / 1000));
      const strictAwayMin = Math.min(MAX_OFFLINE_CAP_MIN, Math.floor(strictAwaySec / 60));
      const maxAwayMin = Math.min(MAX_OFFLINE_CAP_MIN, this.getOfflineCapHours() * 60);
      if (strictAwayMin >= 1 && this.state.run.running && this.state.run.activeMode === 'roam') {
        this.advanceCoverageWindow(Math.min(strictAwayMin, maxAwayMin) * 60);
      }
      if (strictAwayMin >= 5 && this.state.run.running) {
        const capped = Math.min(strictAwayMin, maxAwayMin, MAX_OFFLINE_CAP_MIN);
        const activityKind =
          this.state.run.activeMode === 'craft'
            ? 'crafting'
            : this.state.run.activeMode === 'extract'
              ? 'extraction'
              : 'roaming';
        const duelFail = activityKind === 'roaming' && !this.state.run.killedSinceLastDeath;
        const curArea = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
        const baseXpPerMin = Math.max(8, Math.round((14 + curArea.level * 4.5) * curArea.xpMult));
        const modeXpMult = activityKind === 'crafting' ? 0.775 : activityKind === 'extraction' ? 0.75 : 1.0;
        this.state.claimables.offlineRecap = {
          awayMinutes: capped,
          rawAwayMinutes: rawAwayMin,
          wasCapped: rawAwayMin > capped,
          activityKind,
          credits: duelFail ? 0 : Math.round(capped * (activityKind === 'crafting' ? 10 : 22)),
          scrap: duelFail ? 0 : Math.round(capped * (activityKind === 'extraction' ? 6 : 3.5)),
          xp: duelFail ? 0 : Math.round(capped * baseXpPerMin * modeXpMult),
          itemsFound: duelFail ? 0 : Math.max(1, Math.floor(capped / 12)),
        };
      }
    } else {
      this.state = base;
    }

    // Defensive hydration for audio volume/mute settings
    if (!Number.isFinite(this.state.settings.masterVolume)) {
      this.state.settings.masterVolume = 75;
    }
    if (typeof this.state.settings.muted !== 'boolean') {
      this.state.settings.muted = false;
    }

    // Defensive hydration & weekly/daily rotation for Weekly World Boss
    const freshWb = createInitialWorldBossState();
    const curWb = this.state.worldBoss;
    if (!curWb || typeof curWb !== 'object' || curWb.weekKey !== freshWb.weekKey) {
      this.state.worldBoss = freshWb;
    } else {
      const today = getRolloverUtcDay();
      this.state.worldBoss = {
        ...freshWb,
        ...curWb,
        claimedPersonalMilestones: Array.isArray(curWb.claimedPersonalMilestones) ? curWb.claimedPersonalMilestones : [],
        recentAttackLog: Array.isArray(curWb.recentAttackLog) ? curWb.recentAttackLog : [],
        attemptsDay: curWb.attemptsDay === today ? curWb.attemptsDay : today,
        attemptsUsedToday: curWb.attemptsDay === today ? (Number.isFinite(curWb.attemptsUsedToday) ? curWb.attemptsUsedToday : 0) : 0,
      };
    }

    this.autoRecordDailyLogin();
    audio.syncSettings(
      this.state.settings.soundEnabled,
      this.state.settings.musicEnabled,
      this.state.settings.masterVolume,
      this.state.settings.muted,
    );
  }

  private autoRecordDailyLogin(): void {
    const today = getRolloverUtcDay();
    if (this.state.claimables.lastLoginUtcDay !== today) {
      if (this.state.claimables.lastLoginUtcDay) {
        this.state.claimables.dailyStreakDay = (this.state.claimables.dailyStreakDay % 7) + 1;
      }
      this.state.claimables.lastLoginUtcDay = today;
      const day = this.state.claimables.dailyStreakDay;
      const cr = day * 400;
      this.state.wallet.credits += cr;
      if (day === 3 || day === 7) this.state.wallet.cacheKeys += 1;
      this.state.claimables.dailyClaimedToday = true;
      this.state.claimables.dailyFreshGrant = false;
      this.addLog('System', `Daily Login Day ${day} auto-recorded (+${cr} Cr${day === 3 || day === 7 ? ' + 1 Key' : ''}).`);
    }
  }

  public getState(): GameState {
    return this.state;
  }

  /**
   * Notify all UI subscribers after an external adapter (LiveGameService)
   * hydrates canonical server state into this backing store.
   */
  public notifyExternalHydration(): void {
    this.emit();
  }

  /**
   * Reset the backing store to a clean initial state (used by LiveGameService
   * on sign-out or account deletion before re-hydrating from Chef).
   */
  public resetForFreshSession(started = false): void {
    const fresh = createInitialState();
    fresh.account.started = started;
    this.state = fresh;
    this.emit();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public onStageFx(listener: (ev: StageFxEvent) => void): () => void {
    this.fxListeners.add(listener);
    return () => this.fxListeners.delete(listener);
  }

  private emit(): void {
    this.state.account.lastSavedAt = Date.now();
    this.listeners.forEach((fn) => fn());
  }

  public emitExternalFx(ev: StageFxEvent): void {
    this.emitFx(ev);
  }

  private emitFx(ev: StageFxEvent): void {
    this.fxListeners.forEach((fn) => fn(ev));
  }

  private addLog(
    tag: ActivityLogTag,
    text: string,
    rarity?: Rarity,
    odds?: string,
    extra?: { isPublic?: boolean; handle?: string; itemSnapshot?: GearItem; rollReceipt?: RollOddsReceipt },
  ): void {
    this.state.activityLog.unshift({
      id: uid('log'),
      ts: Date.now(),
      tag,
      text,
      rarity,
      odds,
      isPublic: extra?.isPublic ?? this.state.social?.publicLogEnabled ?? true,
      handle: extra?.handle,
      itemSnapshot: extra?.itemSnapshot,
      rollReceipt: extra?.rollReceipt,
    });
    if (this.state.activityLog.length > 80) this.state.activityLog.length = 80;
  }

  private pushNotification(
    kind: SocialState['notifications'][number]['kind'],
    title: string,
    text: string,
    handle?: string,
  ): void {
    this.state.social.notifications.unshift({
      id: uid('ntf'),
      ts: Date.now(),
      kind,
      title,
      text,
      handle,
      read: false,
    });
    if (this.state.social.notifications.length > 30) this.state.social.notifications.length = 30;
  }

  public getClassModBoosts(hunterId?: HunterId): Record<string, number> {
    const h = this.state.hunters[hunterId ?? this.state.activeHunterId];
    const modId = h.loadout.classMod;
    if (!modId) return {};
    const item = this.state.inventory.find((i) => i.id === modId);
    if (!item || !item.classModBoosts) return {};
    if (item.classModHunter && item.classModHunter !== h.id) return {};
    return item.classModBoosts;
  }

  public getOfflineCapHours(): number {
    const h = this.state.hunters[this.state.activeHunterId];
    const tree = HUNTER_SKILL_TREES[h.id];
    const boosts = this.getClassModBoosts(h.id);
    let skillHours = 0;
    tree.forEach((n) => {
      if (n.effects.offlineHours) {
        const effRk = (h.skillRanks[n.id] ?? 0) + (boosts[n.id] ?? 0);
        skillHours += effRk * n.effects.offlineHours;
      }
    });
    const baseAndSkills = Math.min(14, 2 + Math.floor(skillHours));
    const resBonus =
      (this.state.research.completedIds.includes('street_economics') ? 2 : 0) +
      (this.state.research.completedIds.includes('supply_chains') ? 4 : 0) +
      (this.state.research.completedIds.includes('syndicate_ledger') ? 4 : 0);
    const relicItem = this.state.inventory.find((i) => i.id === h.loadout.relic);
    const relicBonus = relicItem?.mods?.offlinePct ? Math.round(relicItem.mods.offlinePct / 2) : 0;
    return Math.min(MAX_OFFLINE_CAP_HOURS, Math.max(2, baseAndSkills + resBonus + relicBonus));
  }

  public getMasteryOrbits(): MasteryOrbitStatus[] {
    const bestWeaponPwr = this.state.inventory.reduce((mx, i) => Math.max(mx, i.stats.power), 0);
    const metrics: Record<string, number> = {
      combat: this.state.lifetime.totalKills + this.state.lifetime.bossesCleared * 10,
      weapons: bestWeaponPwr,
      inventory: this.state.collections.length,
      locations: this.state.lifetime.bestEndlessDepth,
      economy: this.state.lifetime.creditsEarned,
      services: this.state.lifetime.itemsCrafted + this.state.lifetime.servicesDone,
    };

    return MASTERY_ORBITS.map((o) => {
      const cur = metrics[o.id] ?? 0;
      let rank = 0;
      for (const th of o.thresholds) {
        if (cur >= th) rank += 1;
      }
      const nextTarget = o.thresholds[Math.min(o.thresholds.length - 1, rank)] ?? o.thresholds[o.thresholds.length - 1];
      return { id: o.id, name: o.name, desc: o.desc, rank, current: cur, nextTarget, bonusText: o.perRankBonus };
    });
  }

  public getEffectiveDps(item: GearItem, vsPreppedBoss = false): number {
    const baseDmg = item.stats.damage ?? Math.round(item.stats.power * 0.85);
    let fr = item.stats.fireRate ?? 1.5;
    let critCh = item.stats.critChance ?? 6;
    let critMult = 1 + (critCh / 100) * 0.65;
    if (item.manufacturer === 'ironwood') critMult += 0.12;
    const slotWeight = item.slot === 'secondary' ? 0.3 : 1.0;
    let gimmickMult = 1.0;
    if (item.manufacturer === 'blastforge') gimmickMult = 1.18;
    else if (item.manufacturer === 'helixworks') gimmickMult = 1.135; // 30% * 45%
    else if (item.manufacturer === 'throwtech') gimmickMult = 1.116; // +35% every 3rd tick
    else if (item.manufacturer === 'redline') gimmickMult = 1.15; // avg overdrive

    // Glitch-Forged behavior + Dual-Elemental Matrix synergy
    if (item.glitchForged && item.glitchBehavior) {
      const gb = GLITCH_BEHAVIORS[item.glitchBehavior];
      if (gb.dpsPct) gimmickMult *= 1 + gb.dpsPct / 100;
    }
    const dualCombo = getDualElementCombo(item.element, item.secondaryElement);
    if (dualCombo) {
      gimmickMult *= 1 + dualCombo.dpsPct / 100;
    }

    // Tiered Affix Rolls contribution
    let affixDmgPct = 0;
    let affixBossPct = 0;
    for (const ar of item.affixRolls ?? []) {
      if (ar.statKey === 'weaponDamage' || ar.statKey === 'elementalDamage' || ar.statKey === 'splashDamage') affixDmgPct += ar.value;
      else if (ar.statKey === 'fireRate') fr *= 1 + ar.value / 100;
      else if (ar.statKey === 'critChance') critCh += ar.value;
      else if (ar.statKey === 'critDamage') critMult += (critCh / 100) * (ar.value / 100);
      else if (ar.statKey === 'bossDamage') affixBossPct += ar.value;
      else if (ar.statKey === 'armorPen') affixDmgPct += ar.value * 0.5;
    }

    // Weapon Quirk / Anointment contribution (uptime-weighted for conditional triggers)
    if (item.quirk) {
      const q = item.quirk;
      const uptime = q.condition ? 0.55 : 1.0;
      if (q.dpsPct) affixDmgPct += q.dpsPct * uptime;
      if (q.fireRatePct) fr *= 1 + (q.fireRatePct * uptime) / 100;
      if (q.critChance) critCh += q.critChance * uptime;
      if (q.critMultPct) critMult += (critCh / 100) * ((q.critMultPct * uptime) / 100);
      if (q.bossPct) affixBossPct += q.bossPct * uptime;
    }

    let dps = baseDmg * fr * critMult * gimmickMult * (1 + affixDmgPct / 100) * 0.45 * slotWeight;
    if (vsPreppedBoss) {
      const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
      if (item.element === boss.weakness || item.secondaryElement === boss.weakness) dps *= 1.3;
      else if (item.element === boss.resistance && item.secondaryElement !== boss.weakness) dps *= 0.7;
      const totalBossPct = (item.mods?.bossPct ?? 0) + affixBossPct;
      if (totalBossPct > 0) dps *= 1 + totalBossPct / 100;
    }
    return Math.round(dps);
  }

  public getComputedStats(hunterId?: HunterId): ComputedStats {
    const h = this.state.hunters[hunterId ?? this.state.activeHunterId];
    const sources: Array<{ label: string; value: string; statKey?: RundownStatKey }> = [];

    const lvl = this.state.account.level;
    const thickSkinRanks = this.state.account.cacheRankPerks.maxHp ?? 0;
    const thickSkinBonus = thickSkinRanks * 0.03;

    const baseDamage = 26 + lvl * 5;
    const baseHullHp = Math.round((700 + 60 * lvl) * (1 + thickSkinBonus));
    const baseMaxShield = 0;
    const baseCritChance = 8;
    const baseCritMult = 1.5;
    const baseArmor = 12;
    const baseMitigationPct = Math.min(80, Math.round((baseArmor / (baseArmor + 120 + lvl * 8)) * 55));
    const baseDps = Math.round(baseDamage * (1 + (baseCritChance / 100) * (baseCritMult - 1)));
    const baseDmgPerTick = Math.round(baseDps * 1.45);

    let power = 18 + lvl * 6;
    let damage = baseDamage;
    let maxShield = baseMaxShield;
    let critChance = baseCritChance;
    let critMult = baseCritMult;
    let armor = baseArmor;
    let shieldMitigationPct = 0;
    let lootLuck = 5;
    let equippedCount = 0;

    sources.push({
      label: `Hull Formula (Lv.${lvl}${thickSkinRanks > 0 ? ` · Thick Skin Rk.${thickSkinRanks}` : ''})`,
      value: `${baseHullHp} Hull HP`,
      statKey: 'maxHp',
    });

    // Equipped gear (secondary weapon counts at 30%)
    let gearPower = 0;
    let gearDamage = 0;
    let primaryRawDamage = 0;
    let secondaryRawDamage = 0;
    let gearShield = 0;
    let gearCrit = 0;
    let gearCritMult = 0;
    let gearBossPct = 0;
    let affixDmgPctTotal = 0;
    let affixShieldPctTotal = 0;
    let overkillSpilloverPct = 0;
    let executeThresholdPct = 0;
    let ambushChancePct = 0;
    let hasChainLightning = false;
    let shieldItem: GearItem | undefined;
    const primaryItem = this.state.inventory.find((x) => x.id === h.loadout.primary);

    for (const slot of GEAR_SLOTS) {
      const id = h.loadout[slot];
      if (!id) continue;
      const item = this.state.inventory.find((x) => x.id === id);
      if (!item) continue;
      equippedCount += 1;
      const slotWeight = slot === 'secondary' ? 0.3 : 1.0;

      const pwr = Math.round(item.stats.power * slotWeight);
      gearPower += pwr;
      power += pwr;

      const d = Math.round((item.stats.damage ?? Math.round(item.stats.power * 0.25)) * slotWeight);
      if (slot === 'primary') primaryRawDamage = d;
      if (slot === 'secondary') secondaryRawDamage = d;
      gearDamage += d;
      damage += d;

      if (item.stats.shieldCap) {
        gearShield += item.stats.shieldCap;
        maxShield += item.stats.shieldCap;
      }
      if (item.stats.critChance) {
        const cc = Math.round(item.stats.critChance * slotWeight);
        gearCrit += cc;
        critChance += cc;
      }
      if (item.weaponParts) {
        const partCritMult = item.weaponParts.reduce((s, p) => s + (p.mods.critMultPct ?? 0), 0);
        if (partCritMult > 0) {
          gearCritMult += (partCritMult / 100) * slotWeight;
          critMult += (partCritMult / 100) * slotWeight;
        }
      }
      if (item.manufacturer === 'redline') {
        gearCritMult += 0.14 * slotWeight;
        critMult += 0.14 * slotWeight;
      }

      if (item.legendaryEffect?.includes('Pneumatic Overkill')) {
        overkillSpilloverPct += 100;
        sources.push({ label: `Legendary: Pneumatic Overkill (${item.name})`, value: '+100% Overkill Spillover', statKey: 'killSpeed' });
      }
      if (item.legendaryEffect?.includes('Chain Lightning')) {
        hasChainLightning = true;
      }

      // Structured T1-T5 affix rolls (with legacy string fallback)
      if (item.affixRolls && item.affixRolls.length > 0) {
        for (const ar of item.affixRolls) {
          if (ar.statKey === 'critDamage') {
            gearCritMult += (ar.value / 100) * slotWeight;
            critMult += (ar.value / 100) * slotWeight;
          } else if (ar.statKey === 'critChance') {
            const cc = Math.round(ar.value * slotWeight);
            gearCrit += cc;
            critChance += cc;
          } else if (ar.statKey === 'weaponDamage' || ar.statKey === 'fireRate' || ar.statKey === 'elementalDamage' || ar.statKey === 'splashDamage') {
            affixDmgPctTotal += Math.round(ar.value * 0.65 * slotWeight);
          } else if (ar.statKey === 'armorPen') {
            affixDmgPctTotal += Math.round(ar.value * 0.4 * slotWeight);
          } else if (ar.statKey === 'shieldCap') {
            affixShieldPctTotal += ar.value;
          } else if (ar.statKey === 'mitigation') {
            shieldMitigationPct += ar.value;
          } else if (ar.statKey === 'lootLuck') {
            lootLuck += ar.value;
          } else if (ar.statKey === 'overkillSpillover') {
            overkillSpilloverPct += ar.value;
            sources.push({ label: `Affix: ${item.name}`, value: `+${ar.value}% Overkill Spillover`, statKey: 'killSpeed' });
          } else if (ar.statKey === 'executeThreshold') {
            executeThresholdPct += ar.value;
            sources.push({ label: `Affix: ${item.name}`, value: `+${ar.value}% Execute HP`, statKey: 'killSpeed' });
          } else if (ar.statKey === 'ambushChance') {
            ambushChancePct += ar.value;
            sources.push({ label: `Affix: ${item.name}`, value: `+${ar.value}% Ambush Chance`, statKey: 'killSpeed' });
          }
        }
      } else {
        item.affixes.forEach((afx) => {
          if (afx.includes('Crit Damage')) {
            gearCritMult += 0.12 * slotWeight;
            critMult += 0.12 * slotWeight;
          }
        });
      }

      // Weapon Quirk / Anointment live stat hooks
      if (item.quirk) {
        const q = item.quirk;
        const cond = q.condition;
        const condMet =
          !cond ||
          (cond === 'action_skill' && this.state.run.actionSkillActiveSec > 0) ||
          (cond === 'below_50_shield' && this.state.run.maxShield > 0 && this.state.run.shield < this.state.run.maxShield * 0.5) ||
          (cond === 'full_shield' && this.state.run.maxShield > 0 && this.state.run.shield >= this.state.run.maxShield) ||
          (cond === 'below_50_hp' && this.state.run.hp < this.state.run.maxHp * 0.5) ||
          (cond === 'boss_mode' && this.state.run.activeMode === 'boss') ||
          (cond === 'endless_mode' && this.state.run.activeMode === 'endless');

        if (condMet) {
          if (q.dpsPct) affixDmgPctTotal += Math.round(q.dpsPct * slotWeight);
          if (q.fireRatePct && !q.dpsPct) affixDmgPctTotal += Math.round(q.fireRatePct * 0.6 * slotWeight);
          if (q.critChance) {
            const cc = Math.round(q.critChance * slotWeight);
            gearCrit += cc;
            critChance += cc;
          }
          if (q.critMultPct) {
            gearCritMult += (q.critMultPct / 100) * slotWeight;
            critMult += (q.critMultPct / 100) * slotWeight;
          }
          if (q.bossPct) gearBossPct += Math.round(q.bossPct * slotWeight);
          if (q.mitigationPct) shieldMitigationPct += Math.round(q.mitigationPct * slotWeight);
          if (q.shieldPct) affixShieldPctTotal += Math.round(q.shieldPct * slotWeight);
          if (q.lootLuck) lootLuck += Math.round(q.lootLuck * slotWeight);
          sources.push({
            label: `Quirk: ${q.name}`,
            value: q.shortLabel,
            statKey: q.mitigationPct ? 'mitigation' : q.critChance ? 'critChance' : q.critMultPct ? 'critMult' : 'dps',
          });
        }
      }

      armor += item.stats.armor ?? 0;
      shieldMitigationPct += item.stats.mitigationPct ?? 0;
      lootLuck += item.stats.lootLuck ?? 0;
      gearBossPct += item.mods?.bossPct ?? 0;
      if (slot === 'shield') shieldItem = item;
    }

    if (affixDmgPctTotal > 0) {
      const capPct = Math.min(120, affixDmgPctTotal);
      damage = Math.round(damage * (1 + capPct / 100));
      sources.push({ label: 'Tiered Affixes & Quirks', value: `+${capPct}% Weapon Output`, statKey: 'dps' });
    }
    if (affixShieldPctTotal > 0 && maxShield > 0) {
      maxShield = Math.round(maxShield * (1 + Math.min(80, affixShieldPctTotal) / 100));
    }

    const damageAfterGear = damage;

    // Active Primary Weapon Manufacturer Gimmick + Glitch-Forged / Dual-Elemental Matrix
    let activeGimmick: ComputedStats['activeGimmick'];
    if (primaryItem) {
      const g = MANUFACTURER_GIMMICKS[primaryItem.manufacturer];
      let liveDetail = g.desc;
      if (primaryItem.manufacturer === 'redline') {
        const stacks = Math.min(5, this.state.run.overdriveStacks ?? 0);
        const pct = stacks * 6;
        if (pct > 0) damage = Math.round(damage * (1 + pct / 100));
        liveDetail = `Overdrive ${stacks}/5 (+${pct}% ROF/DPS)`;
        sources.push({ label: `Gimmick: Redline ${g.name}`, value: `+${pct}% ROF (${stacks}/5 ticks)`, statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'ironwood') {
        critMult += 0.22;
        liveDetail = '+22% Crit Mult & 15% Armor Shred on crit';
        sources.push({ label: `Gimmick: Ironwood ${g.name}`, value: '+22% Crit Mult + Armor Shred', statKey: 'critMult' });
      } else if (primaryItem.manufacturer === 'blastforge') {
        const splashPct = this.state.run.activeMode === 'endless' || this.state.run.activeMutators.includes('drone_swarm') ? 28 : 18;
        damage = Math.round(damage * (1 + splashPct / 100));
        liveDetail = `+${splashPct}% Explosive Splash on hit`;
        sources.push({ label: `Gimmick: BlastForge ${g.name}`, value: `+${splashPct}% Splash DMG`, statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'prismatek') {
        const dual = primaryItem.secondaryElement ? `Dual ${primaryItem.element}/${primaryItem.secondaryElement}` : '+14% Status Arc';
        liveDetail = `Elemental Arc (${dual})`;
        sources.push({ label: `Gimmick: Prismatek ${g.name}`, value: dual, statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'throwtech') {
        const cyc = (this.state.run.magTickCycle ?? 0) + 1;
        liveDetail = `Reload Detonation (${cyc}/3 mag · +35% burst)`;
        sources.push({ label: `Gimmick: ThrowTech ${g.name}`, value: `Cycle ${cyc}/3 (+35% on 3rd tick)`, statKey: 'dmgPerTick' });
      } else if (primaryItem.manufacturer === 'helixworks') {
        liveDetail = '30% Ricochet chance (+45% bonus hit)';
        sources.push({ label: `Gimmick: HelixWorks ${g.name}`, value: '30% Ricochet (+45% DMG)', statKey: 'dps' });
      }

      if (primaryItem.glitchForged && primaryItem.glitchBehavior) {
        const gb = GLITCH_BEHAVIORS[primaryItem.glitchBehavior];
        if (gb.dpsPct) damage = Math.round(damage * (1 + gb.dpsPct / 100));
        sources.push({ label: `Glitch-Forged: ${gb.name}`, value: `+${gb.dpsPct ?? 12}% DPS (${gb.shortTag})`, statKey: 'dps' });
      }
      const dualCombo = getDualElementCombo(primaryItem.element, primaryItem.secondaryElement);
      if (dualCombo) {
        damage = Math.round(damage * (1 + dualCombo.dpsPct / 100));
        sources.push({ label: `Dual-Element: ${dualCombo.name}`, value: dualCombo.bonusDesc, statKey: 'dps' });
      }

      activeGimmick = {
        manufacturer: primaryItem.manufacturer,
        name: g.name,
        shortTag: g.shortTag,
        liveDetail,
      };
    }

    sources.push({ label: `Equipped Gear (${equippedCount}/7 · Secondary 30%)`, value: `+${gearPower} PWR, +${gearDamage} DMG`, statKey: 'dps' });
    if (gearCrit > 0) sources.push({ label: 'Gear Crit Chance', value: `+${gearCrit}%`, statKey: 'critChance' });
    if (gearCritMult > 0) sources.push({ label: 'Gear & Parts Crit Mult', value: `+${Math.round(gearCritMult * 100)}%`, statKey: 'critMult' });
    if (gearShield > 0) sources.push({ label: 'Equipped Shield Frame', value: `+${gearShield} Shield`, statKey: 'maxShield' });

    // Shield Behavior modifiers
    let shieldTurtleBonus = 0;
    if (shieldItem?.shieldBehavior === 'Turtle') {
      const nextSh = Math.round(maxShield * 1.5);
      shieldTurtleBonus = nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: 'Shield: Turtle Frame', value: 'x1.5 Cap / x0.5 Recharge', statKey: 'maxShield' });
    }
    let ampBuffDmg = 0;
    if (shieldItem?.shieldBehavior === 'Amp' && this.state.run.shield >= maxShield && maxShield > 0) {
      const prevD = damage;
      damage = Math.round(damage * 1.25);
      ampBuffDmg = damage - prevD;
      sources.push({ label: 'Shield: Amp Full Charge', value: '+25% DMG at 100% Shield', statKey: 'dps' });
    }

    // Cache Rank Field Reserve
    const fieldResRanks = this.state.account.cacheRankPerks.field_reserve ?? 0;
    let cacheRankShieldBonus = 0;
    if (fieldResRanks > 0 && maxShield > 0) {
      const nextSh = Math.round(maxShield * (1 + fieldResRanks * 0.04));
      cacheRankShieldBonus = nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: `Cache Rank: Field Reserve (Rk.${fieldResRanks})`, value: `+${fieldResRanks * 4}% Shield`, statKey: 'maxShield' });
    }

    // Hunter base perk & skill ranks + Class Mod boosts
    let skillTreeDmgBonus = 0;
    let skillTreeCritBonus = 0;
    let skillTreeShieldBonus = 0;
    if (h.id === 'vesper') {
      critChance += 15;
      skillTreeCritBonus += 15;
      critMult += 0.1;
      sources.push({ label: `${h.name} Perk`, value: '+15% Crit, +10% Crit Mult', statKey: 'critChance' });
    } else if (h.id === 'silas') {
      const prevD = damage;
      damage = Math.round(damage * 1.15);
      skillTreeDmgBonus += damage - prevD;
      sources.push({ label: `${h.name} Perk`, value: '+15% Heavy & Splash DMG', statKey: 'dps' });
    } else if (h.id === 'josie') {
      lootLuck += 18;
      sources.push({ label: `${h.name} Perk`, value: '+18% Loot & Scrap', statKey: 'dps' });
    } else if (h.id === 'doc') {
      const nextSh = Math.round(maxShield * 1.12);
      skillTreeShieldBonus += nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: `${h.name} Perk`, value: '+12% Max Shield', statKey: 'maxShield' });
    }

    const boosts = this.getClassModBoosts(h.id);
    const tree = HUNTER_SKILL_TREES[h.id];
    let totalEffectiveRanks = 0;
    let skillDpsPct = 0;
    let skillCrit = 0;
    let skillCritMultPct = 0;
    let skillHpFlat = 0;
    let skillHpPct = 0;
    let skillShieldFlat = 0;
    let skillShieldPct = 0;
    let skillMitPct = 0;
    let skillArmorFlat = 0;
    let skillBossPct = 0;
    let skillLuck = 0;
    let skillAllPct = 0;
    let skillOverkillPct = 0;
    let skillExecutePct = 0;
    let skillAmbushPct = 0;

    for (const node of tree) {
      const effRk = (h.skillRanks[node.id] ?? 0) + (boosts[node.id] ?? 0);
      if (effRk <= 0) continue;
      totalEffectiveRanks += effRk;
      const fx = node.effects;
      if (fx.dpsPct) skillDpsPct += fx.dpsPct * effRk;
      if (fx.critChance) skillCrit += fx.critChance * effRk;
      if (fx.critMultPct) skillCritMultPct += fx.critMultPct * effRk;
      if (fx.maxHp) skillHpFlat += fx.maxHp * effRk;
      if (fx.hpPct) skillHpPct += fx.hpPct * effRk;
      if (fx.maxShield) skillShieldFlat += fx.maxShield * effRk;
      if (fx.shieldPct) skillShieldPct += fx.shieldPct * effRk;
      if (fx.mitigationPct) skillMitPct += fx.mitigationPct * effRk;
      if (fx.armor) skillArmorFlat += fx.armor * effRk;
      if (fx.bossDmgPct) skillBossPct += fx.bossDmgPct * effRk;
      if (fx.lootLuck) skillLuck += fx.lootLuck * effRk;
      if (fx.allStatsPct) skillAllPct += fx.allStatsPct * effRk;
      if (fx.overkillPct) skillOverkillPct += fx.overkillPct * effRk;
      if (fx.executePct) skillExecutePct += fx.executePct * effRk;
      if (fx.ambushChancePct) skillAmbushPct += fx.ambushChancePct * effRk;
    }

    if (skillOverkillPct > 0) {
      overkillSpilloverPct += skillOverkillPct;
      sources.push({ label: `Skill Tree (${h.treeName})`, value: `+${Math.round(skillOverkillPct)}% Overkill Spillover`, statKey: 'killSpeed' });
    }
    if (skillExecutePct > 0) {
      executeThresholdPct += skillExecutePct;
      sources.push({ label: `Skill Tree (${h.treeName})`, value: `+${Number(skillExecutePct.toFixed(1))}% Execute HP`, statKey: 'killSpeed' });
    }
    if (skillAmbushPct > 0) {
      ambushChancePct += skillAmbushPct;
      sources.push({ label: `Skill Tree (${h.treeName})`, value: `+${Number(skillAmbushPct.toFixed(1))}% Ambush Chance`, statKey: 'killSpeed' });
    }

    let skillHpBonus = 0;
    if (totalEffectiveRanks > 0) {
      const totalDmgMult = 1 + (skillDpsPct + skillAllPct) / 100;
      const prevD = damage;
      damage = Math.round(damage * totalDmgMult);
      skillTreeDmgBonus += damage - prevD;

      if (skillCrit > 0) {
        critChance += skillCrit;
        skillTreeCritBonus += skillCrit;
      }
      if (skillCritMultPct > 0) {
        critMult += skillCritMultPct / 100;
      }
      if (skillShieldFlat > 0 || skillShieldPct > 0 || skillAllPct > 0) {
        const nextSh = Math.round((maxShield + skillShieldFlat) * (1 + (skillShieldPct + skillAllPct) / 100));
        skillTreeShieldBonus += nextSh - maxShield;
        maxShield = nextSh;
      }
      if (skillArmorFlat > 0) armor += skillArmorFlat;
      if (skillMitPct > 0) shieldMitigationPct += skillMitPct;
      if (skillBossPct > 0) gearBossPct += skillBossPct;
      if (skillLuck > 0) lootLuck += skillLuck;

      skillHpBonus = Math.round(skillHpFlat + baseHullHp * ((skillHpPct + skillAllPct) / 100));
      const summaryParts: string[] = [];
      if (skillDpsPct + skillAllPct > 0) summaryParts.push(`+${Math.round(skillDpsPct + skillAllPct)}% DPS`);
      if (skillHpBonus > 0) summaryParts.push(`+${skillHpBonus} HP`);
      if (skillCrit > 0) summaryParts.push(`+${skillCrit.toFixed(1)}% Crit`);
      if (skillMitPct > 0) summaryParts.push(`+${skillMitPct.toFixed(1)}% Mit`);
      sources.push({
        label: `Skill Tree (${totalEffectiveRanks} ranks)`,
        value: summaryParts.slice(0, 3).join(', ') || `+${totalEffectiveRanks} ranks`,
        statKey: 'dps',
      });
    }
    const totalRanks = totalEffectiveRanks;

    // Mastery Orbits
    const orbits = this.getMasteryOrbits();
    const combatRank = orbits.find((o) => o.id === 'combat')?.rank ?? 0;
    const weaponsRank = orbits.find((o) => o.id === 'weapons')?.rank ?? 0;
    const invRank = orbits.find((o) => o.id === 'inventory')?.rank ?? 0;
    let cacheRankDmgBonus = 0;
    let cacheRankCritBonus = 0;
    if (combatRank > 0) {
      const prevD = damage;
      damage = Math.round(damage * (1 + combatRank * 0.04));
      cacheRankDmgBonus += damage - prevD;
      sources.push({ label: `Mastery: Combat (Rk.${combatRank})`, value: `+${combatRank * 4}% DPS`, statKey: 'dps' });
    }
    if (weaponsRank > 0) {
      critChance += weaponsRank * 3;
      cacheRankCritBonus += weaponsRank * 3;
      sources.push({ label: `Mastery: Weapons (Rk.${weaponsRank})`, value: `+${weaponsRank * 3}% Crit`, statKey: 'critChance' });
    }
    if (invRank > 0) {
      lootLuck += invRank * 5;
      sources.push({ label: `Mastery: Inventory (Rk.${invRank})`, value: `+${invRank * 5}% Luck`, statKey: 'dps' });
    }

    // Research & Cache Rank (Chef canonical IDs)
    if (this.state.research.completedIds.includes('ballistics_theory')) {
      const prevD = damage;
      damage = Math.round(damage * 1.01);
      cacheRankDmgBonus += damage - prevD;
      sources.push({ label: 'Research: Ballistics Theory', value: '+1% Weapon DMG', statKey: 'dps' });
    }
    if (this.state.research.completedIds.includes('shield_dynamics')) {
      const nextSh = Math.round(maxShield * 1.02);
      cacheRankShieldBonus += nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: 'Research: Shield Dynamics', value: '+2% Shield', statKey: 'maxShield' });
    }
    const dmgRanks = this.state.account.cacheRankPerks.damage ?? 0;
    if (dmgRanks > 0) {
      const prevD = damage;
      damage = Math.round(damage * (1 + dmgRanks * 0.005));
      cacheRankDmgBonus += damage - prevD;
      sources.push({ label: `Cache Rank: Heavy Hand (Rk.${dmgRanks})`, value: `+${(dmgRanks * 0.5).toFixed(1)}% DMG`, statKey: 'dps' });
    }

    // Sector Mutators, Sub-Zone & Encounter Sector Buffs
    let mutatorMultTotal = 1.0;
    let activeBuffDmgBonus = ampBuffDmg;
    let activeBuffCritBonus = 0;
    for (const mutId of this.state.run.activeMutators ?? []) {
      const m = SECTOR_MUTATORS[mutId];
      if (!m) continue;
      if (m.playerDpsMult !== 1) {
        const prevD = damage;
        damage = Math.round(damage * m.playerDpsMult);
        activeBuffDmgBonus += damage - prevD;
        mutatorMultTotal *= m.playerDpsMult;
        sources.push({ label: `Sector Mutator: ${m.name}`, value: `+${Math.round((m.playerDpsMult - 1) * 100)}% DPS`, statKey: 'dps' });
      }
      lootLuck += m.dropLuckBonus;
    }
    const activeSubZone = SHIFTING_SUBZONES.find((z) => z.id === this.state.run.activeSubZoneId);
    if (activeSubZone) {
      lootLuck += activeSubZone.dropLuckBonus;
    }
    for (const sb of this.state.run.sectorBuffs ?? []) {
      if (sb.dpsMult && sb.dpsMult !== 1) {
        const prevD = damage;
        damage = Math.round(damage * sb.dpsMult);
        activeBuffDmgBonus += damage - prevD;
        mutatorMultTotal *= sb.dpsMult;
        sources.push({ label: `Sector Buff: ${sb.name}`, value: `+${Math.round((sb.dpsMult - 1) * 100)}% DPS`, statKey: 'dps' });
      }
      if (sb.dropLuckBonus) lootLuck += sb.dropLuckBonus;
    }

    // Active buffs, Coverage Window & Action Skill
    const hasOverdrive = this.state.activeBuffs.some((b) => b.id === 'stk_overdrive');
    if (hasOverdrive) {
      const prevD = damage;
      damage = Math.round(damage * 1.22);
      activeBuffDmgBonus += damage - prevD;
      critChance += 10;
      activeBuffCritBonus += 10;
      critMult += 0.15;
      sources.push({ label: 'Buff: Rivet Overdrive', value: '+22% DPS, +10% Crit', statKey: 'dps' });
    }
    if (this.state.run.roamCoverage && this.state.run.activeMode === 'roam') {
      const prevD = damage;
      damage = Math.round(damage * 1.18);
      activeBuffDmgBonus += damage - prevD;
      sources.push({ label: `Coverage: ${this.state.run.roamCoverage.name}`, value: '+18% Weapon DMG', statKey: 'dmgPerTick' });
    }
    if (this.state.run.actionSkillActiveSec > 0) {
      const prevD = damage;
      damage = Math.round(damage * 1.55);
      activeBuffDmgBonus += damage - prevD;
      lootLuck += h.id === 'josie' ? 40 : 0;
      sources.push({ label: `Action Skill: ${h.actionSkillName}`, value: '+55% Burst', statKey: 'dps' });
    }

    // Vehicle yield & Ambush speed bonus
    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    const vehActive = Boolean(veh && veh.fuel > 0 && veh.condition > 0);
    const yieldMult = vehActive && veh ? veh.yieldMult : 1.0;
    const vehAmbushBonus = vehActive && veh ? veh.speedBonus : 0;
    if (vehAmbushBonus > 0 && veh) {
      ambushChancePct += vehAmbushBonus;
      sources.push({
        label: `Vehicle: ${veh.name}`,
        value: `+${vehAmbushBonus}% Ambush Chance`,
        statKey: 'killSpeed',
      });
    }
    sources.push({
      label: veh ? `Vehicle: ${veh.name}` : 'Vehicle: On Foot',
      value: `${yieldMult.toFixed(2)}x Yield${vehAmbushBonus > 0 ? ` · +${vehAmbushBonus}% Ambush` : ''}`,
      statKey: 'dps',
    });

    const cappedCrit = Math.min(85, Math.round(critChance));
    const roundedCritMult = Number(critMult.toFixed(2));
    const critAvgMult = 1 + (cappedCrit / 100) * (roundedCritMult - 1);
    const risk = RISK_SETTINGS.find((r) => r.id === this.state.run.riskSetting) ?? RISK_SETTINGS[1];
    const dps = Math.round(damage * critAvgMult * risk.dpsMult);
    const dmgPerTick = Math.max(1, Math.round(dps * 0.48));

    // Primary vs Secondary 30% Contribution Split
    const scaleFactor = damageAfterGear > 0 ? dps / damageAfterGear : 1;
    const primaryDps = Math.round(primaryRawDamage * scaleFactor);
    const secondaryDps = Math.round(secondaryRawDamage * scaleFactor);

    // Boss effective DPS (supports Dual-Elemental / Glitch-Forged weakness matching!)
    const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
    const wepEl = primaryItem?.element ?? 'kinetic';
    const secEl = primaryItem?.secondaryElement;
    let bossMult = 1.0;
    let bossElMult = 1.0;
    if (wepEl === boss.weakness || secEl === boss.weakness) {
      bossMult = 1.3;
      bossElMult = 1.3;
      sources.push({ label: `Boss Weakness (${boss.name})`, value: 'x1.30 Match', statKey: 'dps' });
    } else if (wepEl === boss.resistance) {
      bossMult = 0.7;
      bossElMult = 0.7;
      sources.push({ label: `Boss Resistance (${boss.name})`, value: 'x0.70 Resisted', statKey: 'dps' });
    }
    if (gearBossPct > 0) {
      bossMult *= 1 + gearBossPct / 100;
      sources.push({ label: 'Gear Boss Mods', value: `+${gearBossPct}% vs Boss`, statKey: 'dps' });
    }
    const bossDps = Math.round(dps * bossMult);
    const bossDmgPerTick = Math.max(1, Math.round(bossDps * 0.48));

    const armorMit = Math.round((armor / (armor + 120 + lvl * 8)) * 55);
    const gearMitFromArmor = Math.max(0, armorMit - baseMitigationPct);
    const mitigationPct = Math.min(80, armorMit + shieldMitigationPct); // Capped at 80%
    sources.push({ label: `Armor (${armor}) + Shield Platings`, value: `${mitigationPct}% Mitigation (cap 80%)`, statKey: 'mitigation' });

    // Max HP = round((700 + 60 * level) * (1 + Thick Skin bonus)) + shield HP (+ skill HP)
    const rawLevelHullHp = 700 + 60 * lvl;
    const thickSkinHpDelta = baseHullHp - rawLevelHullHp;
    const hullHp = baseHullHp + skillHpBonus;
    const maxHp = hullHp + maxShield;
    const ehp = Math.round(maxHp / Math.max(0.2, 1 - mitigationPct / 100));

    // Exact Dmg/Tick equation breakdown
    const isBossView = this.state.run.viewMode === 'boss' || this.state.run.activeMode === 'boss';
    const activeElMult = isBossView
      ? bossElMult
      : wepEl === this.state.run.enemyElement || secEl === this.state.run.enemyElement
        ? 1.3
        : 1.0;
    const weaponBase = Math.max(1, baseDamage + gearDamage);
    const skillModMult = Number(
      Math.max(0.5, damage / Math.max(1, weaponBase * Math.max(0.5, mutatorMultTotal))).toFixed(2),
    );
    const dmgEquation: ComputedStats['dmgEquation'] = {
      weaponBase,
      skillModMult,
      critAvgMult: Number(critAvgMult.toFixed(2)),
      elementMult: activeElMult,
      mutatorMult: Number((mutatorMultTotal * risk.dpsMult).toFixed(2)),
      tickScale: 0.48,
      total: isBossView ? bossDmgPerTick : Math.round(dmgPerTick * activeElMult),
      targetName: isBossView ? boss.name : this.state.run.enemyName,
    };

    // Structured 5-bucket Waterfall Breakdown (Base + Gear + Skill Tree + Cache Rank + Active Buffs)
    const toDps = (raw: number) => Math.round(raw * critAvgMult * risk.dpsMult);
    const waterfall: ComputedStats['waterfall'] = {
      dps: [
        { bucket: 'Base', detail: `Lv.${lvl} Hunter Chassis`, value: toDps(baseDamage), display: `${toDps(baseDamage)}` },
        { bucket: 'Gear', detail: `${equippedCount}/7 Slots (Sec 30% = +${secondaryDps})`, value: toDps(gearDamage), display: `+${toDps(gearDamage)}` },
        { bucket: 'Skill Tree', detail: `${h.name} Perk + ${totalRanks} Ranks`, value: toDps(skillTreeDmgBonus), display: `+${toDps(skillTreeDmgBonus)}` },
        { bucket: 'Cache Rank', detail: `Heavy Hand Rk.${dmgRanks} + Mastery + Research`, value: toDps(cacheRankDmgBonus), display: `+${toDps(cacheRankDmgBonus)}` },
        { bucket: 'Active Buffs', detail: `Consumables, Coverage, Mutators, Skill`, value: toDps(activeBuffDmgBonus), display: `+${toDps(activeBuffDmgBonus)}` },
      ],
      dmgPerTick: [
        { bucket: 'Base', detail: `Lv.${lvl} Base × 0.48 tick`, value: Math.round(toDps(baseDamage) * 0.48), display: `${Math.round(toDps(baseDamage) * 0.48)}` },
        { bucket: 'Gear', detail: `Primary + Secondary (30%) + Parts`, value: Math.round(toDps(gearDamage) * 0.48), display: `+${Math.round(toDps(gearDamage) * 0.48)}` },
        { bucket: 'Skill Tree', detail: `${totalRanks} Effective Ranks`, value: Math.round(toDps(skillTreeDmgBonus) * 0.48), display: `+${Math.round(toDps(skillTreeDmgBonus) * 0.48)}` },
        { bucket: 'Cache Rank', detail: `Cache Rank + Mastery + Research`, value: Math.round(toDps(cacheRankDmgBonus) * 0.48), display: `+${Math.round(toDps(cacheRankDmgBonus) * 0.48)}` },
        { bucket: 'Active Buffs', detail: `Buffs, Coverage & Sector Mutators`, value: Math.round(toDps(activeBuffDmgBonus) * 0.48), display: `+${Math.round(toDps(activeBuffDmgBonus) * 0.48)}` },
      ],
      critChance: [
        { bucket: 'Base', detail: 'Baseline Optic Focus', value: baseCritChance, display: `${baseCritChance}%` },
        { bucket: 'Gear', detail: 'Weapons, Parts & Optics', value: gearCrit, display: `+${gearCrit}%` },
        { bucket: 'Skill Tree', detail: `${h.name} Perk & Nodes`, value: skillTreeCritBonus, display: `+${skillTreeCritBonus}%` },
        { bucket: 'Cache Rank', detail: `Mastery`, value: Math.round(cacheRankCritBonus), display: `+${cacheRankCritBonus.toFixed(1)}%` },
        { bucket: 'Active Buffs', detail: hasOverdrive ? 'Rivet Overdrive (+10%)' : 'None active', value: activeBuffCritBonus, display: `+${activeBuffCritBonus}%` },
      ],
      maxHp: [
        { bucket: 'Base', detail: `700 + 60 × Lv.${lvl}`, value: rawLevelHullHp, display: `${rawLevelHullHp}` },
        { bucket: 'Gear', detail: `Equipped Shield Pool (+${gearShield + shieldTurtleBonus})`, value: gearShield + shieldTurtleBonus, display: `+${gearShield + shieldTurtleBonus}` },
        { bucket: 'Skill Tree', detail: `${totalRanks} Ranks (+18 HP/rk) + Perk`, value: skillHpBonus + skillTreeShieldBonus, display: `+${skillHpBonus + skillTreeShieldBonus}` },
        { bucket: 'Cache Rank', detail: `Thick Skin Rk.${thickSkinRanks} + Field Res`, value: thickSkinHpDelta + cacheRankShieldBonus, display: `+${thickSkinHpDelta + cacheRankShieldBonus}` },
        { bucket: 'Active Buffs', detail: `Risk Setting: ${risk.label} (×${risk.survMult.toFixed(2)} surv)`, value: 0, display: `×${risk.survMult.toFixed(2)}` },
      ],
      maxShield: [
        { bucket: 'Base', detail: 'Unshielded Chassis', value: 0, display: '0' },
        { bucket: 'Gear', detail: shieldItem ? `${shieldItem.name}${shieldItem.shieldBehavior ? ` (${shieldItem.shieldBehavior})` : ''}` : 'No Shield equipped', value: gearShield + shieldTurtleBonus, display: `+${gearShield + shieldTurtleBonus}` },
        { bucket: 'Skill Tree', detail: h.id === 'doc' ? 'Fixer +12% Max Shield' : 'Hunter Perk', value: skillTreeShieldBonus, display: `+${skillTreeShieldBonus}` },
        { bucket: 'Cache Rank', detail: `Field Reserve Rk.${fieldResRanks} + Research`, value: cacheRankShieldBonus, display: `+${cacheRankShieldBonus}` },
        { bucket: 'Active Buffs', detail: `Active Shield: ${Math.round(this.state.run.shield)}/${maxShield}`, value: 0, display: '—' },
      ],
      mitigation: [
        { bucket: 'Base', detail: `Base Armor (${baseArmor})`, value: baseMitigationPct, display: `${baseMitigationPct}%` },
        { bucket: 'Gear', detail: `Armor (${armor - baseArmor}) + Shield Plating (+${shieldMitigationPct}%)`, value: gearMitFromArmor + shieldMitigationPct, display: `+${gearMitFromArmor + shieldMitigationPct}%` },
        { bucket: 'Skill Tree', detail: 'Defensive Nodes & Bulkhead', value: 0, display: '+0%' },
        { bucket: 'Cache Rank', detail: 'Research Defense Plating', value: 0, display: '+0%' },
        { bucket: 'Active Buffs', detail: `Hard Cap: 80% (${Math.max(0, 80 - mitigationPct)}% headroom)`, value: 0, display: `${mitigationPct}/80%` },
      ],
    };

    let shieldBreakLabel = 'Standard';
    let shieldBreakDetail = 'Standard barrier · 1-tick recharge delay on break';
    if (maxShield <= 0) {
      shieldBreakLabel = 'None';
      shieldBreakDetail = 'No Shield equipped in Loadout.';
    } else if (this.state.run.shieldBroken || this.state.run.shield <= 0) {
      shieldBreakLabel = 'Broken';
      shieldBreakDetail = `Barrier depleted · Recharge in ${Math.max(0, this.state.run.shieldRechargeDelayTicks)} tick(s)`;
    } else if (shieldItem?.shieldBehavior) {
      shieldBreakLabel = shieldItem.shieldBehavior;
      if (shieldItem.shieldBehavior === 'Nova') {
        shieldBreakDetail = `Nova (${this.state.run.novaArmed ? 'Armed' : 'Re-arms >50%'}): 150% Shield cap blast on break`;
      } else if (shieldItem.shieldBehavior === 'Absorb') {
        shieldBreakDetail = 'Absorb: 15% chance on hit to restore 5% Shield';
      } else if (shieldItem.shieldBehavior === 'Amp') {
        shieldBreakDetail = 'Amp: +25% damage while Shield is at 100%';
      } else if (shieldItem.shieldBehavior === 'Turtle') {
        shieldBreakDetail = 'Turtle: 1.5x capacity / 0.5x recharge rate';
      } else {
        shieldBreakDetail = 'Standard shield frame';
      }
    }
    sources.push({ label: 'Shield Break Frame', value: shieldBreakDetail, statKey: 'shieldBreak' });

    // Encounter Speed & Kill Frequency metrics
    const cappedOverkill = Math.min(100, Math.round(overkillSpilloverPct));
    const cappedExecute = Math.min(25, Number(executeThresholdPct.toFixed(1)));
    const cappedAmbush = Math.min(65, Math.round(ambushChancePct));
    const hasDroneSwarm = (this.state.run.activeMutators ?? []).includes('drone_swarm');
    const packSpawnChancePct = hasDroneSwarm ? 55 : 28;
    const pType = primaryItem?.weaponType;
    const isAoeWeapon = pType === 'Launcher' || pType === 'Shotgun' || hasChainLightning;
    const aoeWeaponLabel =
      pType === 'Launcher'
        ? 'Launcher Splash (100%)'
        : hasChainLightning
          ? 'Chain Lightning (90%)'
          : pType === 'Shotgun'
            ? 'Shotgun Spread (85%)'
            : 'Single-Target';
    sources.push({
      label: `Pack Clearing (${aoeWeaponLabel})`,
      value: `${packSpawnChancePct}% Pack Spawn`,
      statKey: 'killSpeed',
    });

    // Projected Kills/Tick in current Roam area
    const roamArea = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const areaEnemyHp = Math.max(1, this.getAreaEnemySpec(roamArea.level).hp);
    const effectiveEnemyHp = Math.max(1, areaEnemyHp * (1 - cappedExecute / 100));
    const roamElMult = wepEl === roamArea.weakness || secEl === roamArea.weakness ? 1.3 : 1.0;
    const effRoamDmg = Math.max(1, dmgPerTick * roamElMult);
    const rawRatio = effRoamDmg / effectiveEnemyHp;
    let baseKillsPerTick: number;
    if (rawRatio < 1) {
      baseKillsPerTick = rawRatio;
    } else {
      const excessRatio = rawRatio - 1;
      baseKillsPerTick = 1 + excessRatio * (cappedOverkill / 100);
    }
    const avgPackMembers = 1 + (packSpawnChancePct / 100) * 1.35;
    const aoeMult = isAoeWeapon ? 1 + (avgPackMembers - 1) * (pType === 'Launcher' ? 0.95 : 0.8) : 1 + (avgPackMembers - 1) * (cappedOverkill / 100) * 0.45;
    const ambushMult = 1 + (cappedAmbush / 100) * 0.85;
    const projectedKillsPerTick = Number(Math.min(6, baseKillsPerTick * aoeMult * ambushMult).toFixed(2));
    const recentKills = this.state.run.recentTickKills ?? [];
    const recentSum = recentKills.reduce((a, b) => a + b, 0);
    const liveKillsPerTick =
      recentKills.length >= 3 || recentSum > 0
        ? Number((recentSum / Math.max(1, recentKills.length)).toFixed(2))
        : projectedKillsPerTick;

    return {
      dps,
      baseDps,
      bossDps,
      primaryDps,
      secondaryDps,
      dmgPerTick,
      baseDmgPerTick,
      bossDmgPerTick,
      power,
      maxHp,
      baseMaxHp: baseHullHp,
      hullHp,
      maxShield,
      baseMaxShield,
      ehp,
      critChance: cappedCrit,
      baseCritChance,
      critMult: roundedCritMult,
      baseCritMult,
      mitigationPct,
      baseMitigationPct,
      shieldBreakLabel,
      shieldBreakDetail,
      armor,
      lootLuck,
      yieldMult,
      equippedCount,
      offlineCapHours: this.getOfflineCapHours(),
      overkillSpilloverPct: cappedOverkill,
      executeThresholdPct: cappedExecute,
      ambushChancePct: cappedAmbush,
      packSpawnChancePct,
      isAoeWeapon,
      aoeWeaponLabel,
      projectedKillsPerTick,
      liveKillsPerTick,
      dmgEquation,
      waterfall,
      activeGimmick,
      sources,
    };
  }

  private getAreaEnemySpec(level: number): { hp: number; rawDmg: number } {
    return {
      hp: Math.round(1080 + level * 520 + Math.pow(level, 2.04) * 50),
      rawDmg: Math.max(2, Math.round((42 + level * 26 + Math.pow(level, 1.52) * 3.4) / 3)),
    };
  }

  public getAreaDuel(areaId: string): AreaDuelPreview {
    const area = ROAM_AREAS.find((a) => a.id === areaId) ?? ROAM_AREAS[0];
    const stats = this.getComputedStats();
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((i) => i.id === h.loadout.primary);
    const wepEl = primary?.element ?? 'kinetic';
    const weaknessMult = wepEl === area.weakness || primary?.secondaryElement === area.weakness ? 1.3 : 1.0;

    const spec = this.getAreaEnemySpec(area.level);
    const enemyHp = spec.hp;
    const enemyDmgPerTick = Math.max(2, Math.round(spec.rawDmg * (1 - stats.mitigationPct / 100)));
    const yourDmgPerTick = Math.max(1, Math.round(stats.dmgPerTick * weaknessMult));
    const yourPool = stats.maxHp + stats.maxShield;

    return { areaId: area.id, enemyHp, enemyDmgPerTick, yourDmgPerTick, yourPool };
  }

  public getCraftingXpPerUnit(secPerUnit: number): { xpPerUnit: number; strongestAreaName: string; roamXpPerHr: number } {
    let best = ROAM_AREAS[0];
    for (const area of ROAM_AREAS) {
      if (area.level <= this.state.account.level) best = area;
    }
    const duel = this.getAreaDuel(best.id);
    const estTicksToKill = Math.max(1, Math.ceil(duel.enemyHp / Math.max(1, duel.yourDmgPerTick)));
    const xpPerKill = Math.round((26 + best.level * 9) * best.xpMult);
    const xpPerTick = Math.max(1, Math.round(((8 + best.level * 2) / 3) * best.xpMult)) + xpPerKill / estTicksToKill;
    const roamXpPerHr = Math.round(xpPerTick * 3600);
    const roamXpPerSec = roamXpPerHr / 3600;
    const xpPerUnit = Math.max(1, Math.round(roamXpPerSec * 0.775 * secPerUnit));
    return { xpPerUnit, strongestAreaName: best.name, roamXpPerHr };
  }

  public getBossEntryFee(bossId: string): number {
    const boss = BOSSES.find((b) => b.id === bossId) ?? BOSSES[0];
    const firstCleared = this.state.run.bossFirstClearedIds.includes(boss.id);
    if (!firstCleared) return Math.round(boss.entryFeeCr * 0.5);
    const today = getRolloverUtcDay();
    const count = this.state.run.bossAttemptsToday.day === today ? (this.state.run.bossAttemptsToday.counts[boss.id] ?? 0) : 0;
    const mult = Math.min(8, Math.pow(2, count));
    return Math.round(boss.rematchFeeCr * mult);
  }

  public getEndlessEntryFee(): number {
    const today = getRolloverUtcDay();
    const count = this.state.run.endlessEntryToday.day === today ? this.state.run.endlessEntryToday.count : 0;
    const mult = Math.min(8, Math.pow(2, count));
    return Math.round(10 * this.state.account.level * mult);
  }

  public getResurrectFee(): number {
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    return Math.min(50_000, Math.max(100, area.level * 100));
  }

  public getDamageBreakdown(): DamageBreakdown {
    const stats = this.getComputedStats();
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((i) => i.id === h.loadout.primary);
    const el = primary?.element ?? 'kinetic';
    const critShare = Math.min(45, Math.max(8, Math.round((stats.critChance / 100) * (stats.critMult - 1) * 100)));
    const legItems = Object.values(h.loadout).filter((id) => {
      const it = this.state.inventory.find((x) => x.id === id);
      return it?.rarity === 'legendary';
    }).length;
    const totalSkills = Object.values(h.skillRanks).reduce((a, b) => a + b, 0);
    const legSkillShare = Math.min(35, 6 + legItems * 6 + Math.floor(totalSkills * 0.6));
    const remaining = Math.max(20, 100 - critShare - legSkillShare);
    const elemShare = el === 'kinetic' ? Math.round(remaining * 0.15) : Math.round(remaining * 0.62);
    const kinShare = Math.max(5, 100 - critShare - legSkillShare - elemShare);
    return {
      totalDps: stats.dps,
      kineticPct: kinShare,
      elementalPct: elemShare,
      critPct: critShare,
      legendarySkillPct: legSkillShare,
      primaryElement: el,
    };
  }

  public getIdleEfficiency(): IdleEfficiencyBreakdown {
    const stats = this.getComputedStats();
    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    const hasFuelCond = Boolean(veh && this.state.wallet.vehicleFuel > 0 && veh.condition > 0);
    const hasCov = Boolean(this.state.run.roamCoverage);
    const hasBelt = Boolean(this.state.belt.pre && this.state.belt.mid && this.state.belt.emergency);
    const safeZone = this.state.run.killedSinceLastDeath;
    const streakOn = this.state.run.tickStreak >= 3;
    const factors = [
      { label: 'Active Vehicle Fuel & Hull', ok: hasFuelCond, pts: 25 },
      { label: 'Safe Zone & Kill Streak Active', ok: safeZone, pts: 25 },
      { label: 'Roam Coverage Pack Active', ok: hasCov, pts: 20 },
      { label: '3/3 Belt Consumables Slotted', ok: hasBelt, pts: 15 },
      { label: `Tick Streak Bonus (+${Math.min(5, Math.floor(this.state.run.tickStreak / 5))}%)`, ok: streakOn, pts: 15 },
    ];
    let score = factors.reduce((acc, f) => acc + (f.ok ? f.pts : 0), 0);
    if (stats.equippedCount < 5) score = Math.max(0, score - 10);
    return { score: Math.min(100, Math.max(0, score)), factors };
  }

  public getCraftQueueEtaSec(): number {
    const isWide = this.state.craft.benchTimeBankSec > 0;
    const foundryPace = 1 + (this.state.account.cacheRankPerks.foundry_pace ?? 0) * 0.04;
    const speedBonus = (this.state.activeHunterId === 'doc' ? 1.25 : 1.0) * foundryPace;
    const bankBoost = isWide ? 1.5 : 1.0;
    const ocBoost = this.state.run.overclockActiveSec > 0 ? 2.0 : 1.0;
    const rate = Math.max(1, speedBonus * bankBoost * ocBoost);
    const activeJobs = this.state.craft.jobs.filter((j) => j.status !== 'ready');
    const totalRaw = activeJobs.reduce((sum, j) => {
      const unitsLeft = Math.max(0, j.unitsTotal - j.unitsDone);
      const rem = Math.max(0, unitsLeft * j.secPerUnit - j.elapsedSec);
      return sum + rem;
    }, 0);
    return Math.ceil(totalRaw / (isWide ? Math.min(3, Math.max(1, activeJobs.length)) * rate : rate));
  }

  public getRecipeQualityRange(baseQuality: number): { min: number; max: number } {
    const fixerBonus = this.state.activeHunterId === 'doc' ? 12 : 0;
    const orbits = this.getMasteryOrbits();
    const svcRank = orbits.find((o) => o.id === 'services')?.rank ?? 0;
    const min = Math.min(100, Math.max(50, baseQuality + fixerBonus - 4 + svcRank));
    const max = Math.min(100, baseQuality + fixerBonus + 6 + svcRank * 2);
    return { min, max };
  }

  public previewPresetDiff(presetId: string): { dpsDelta: number; hpDelta: number; shieldDelta: number; powerDelta: number } {
    const h = this.state.hunters[this.state.activeHunterId];
    const preset = h.presets.find((p) => p.id === presetId);
    if (!preset) return { dpsDelta: 0, hpDelta: 0, shieldDelta: 0, powerDelta: 0 };
    const before = this.getComputedStats();
    const origLoadout = h.loadout;
    h.loadout = { ...preset.slots };
    const after = this.getComputedStats();
    h.loadout = origLoadout;
    return {
      dpsDelta: after.dps - before.dps,
      hpDelta: after.maxHp - before.maxHp,
      shieldDelta: after.maxShield - before.maxShield,
      powerDelta: after.power - before.power,
    };
  }

  public previewEquipDelta(itemId: string): { dpsDelta: number; ehpDelta: number; shieldDelta: number; hpDelta: number } {
    const h = this.state.hunters[this.state.activeHunterId];
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { dpsDelta: 0, ehpDelta: 0, shieldDelta: 0, hpDelta: 0 };
    const before = this.getComputedStats();
    const origLoadout = h.loadout;
    h.loadout = { ...origLoadout, [item.slot]: item.id };
    const after = this.getComputedStats();
    h.loadout = origLoadout;
    return {
      dpsDelta: after.dps - before.dps,
      ehpDelta: after.ehp - before.ehp,
      shieldDelta: after.maxShield - before.maxShield,
      hpDelta: after.maxHp - before.maxHp,
    };
  }

  public previewSkillPlanStats(plannedRanks: Record<string, number>): {
    dpsDelta: number;
    hpDelta: number;
    shieldDelta: number;
    ehpDelta: number;
    critDelta: number;
    projectedDps: number;
    projectedEhp: number;
  } {
    const h = this.state.hunters[this.state.activeHunterId];
    const before = this.getComputedStats();
    const origRanks = h.skillRanks;
    h.skillRanks = { ...plannedRanks };
    const after = this.getComputedStats();
    h.skillRanks = origRanks;
    return {
      dpsDelta: after.dps - before.dps,
      hpDelta: after.maxHp - before.maxHp,
      shieldDelta: after.maxShield - before.maxShield,
      ehpDelta: after.ehp - before.ehp,
      critDelta: after.critChance - before.critChance,
      projectedDps: after.dps,
      projectedEhp: after.ehp,
    };
  }

  public comparePresets(presetAId: string, presetBId: string): { statsA: ComputedStats; statsB: ComputedStats } | null {
    const h = this.state.hunters[this.state.activeHunterId];
    const pA = h.presets.find((p) => p.id === presetAId);
    const pB = h.presets.find((p) => p.id === presetBId);
    if (!pA || !pB) return null;
    const origLoadout = h.loadout;
    h.loadout = { ...pA.slots };
    const statsA = this.getComputedStats();
    h.loadout = { ...pB.slots };
    const statsB = this.getComputedStats();
    h.loadout = origLoadout;
    return { statsA, statsB };
  }

  public startSession(hunterId?: HunterId, deferredPick = false): ActionResult {
    if (hunterId && this.state.hunters[hunterId]) {
      this.state.activeHunterId = hunterId;
    }
    this.state.account.started = true;
    this.state.account.starterHunterPicked = !deferredPick;
    const stats = this.getComputedStats();
    this.state.run.maxHp = stats.maxHp;
    this.state.run.hp = stats.maxHp;
    this.state.run.maxShield = stats.maxShield;
    this.state.run.shield = stats.maxShield;
    this.emit();
    return { ok: true };
  }

  public confirmStarterHunter(hunterId: HunterId): ActionResult {
    if (!this.state.hunters[hunterId]) return { ok: false };
    this.state.activeHunterId = hunterId;
    this.state.account.starterHunterPicked = true;
    this.emit();
    return { ok: true, message: `Selected ${this.state.hunters[hunterId].name} as Primary Hunter` };
  }

  public dismissStarterBanner(): ActionResult {
    this.state.account.starterHunterPicked = true;
    this.emit();
    return { ok: true };
  }

  public linkAccount(
    handle: string,
    provider: 'google' | 'apple' | 'register' | 'crazygames',
    _credentials?: { idToken?: string; email?: string; password?: string; cgToken?: string },
  ): ActionResult {
    if (provider === 'crazygames') {
      // Mock mode has no portal and no Chef: the exchange cannot happen.
      return { ok: false, message: 'CrazyGames sign-in is only available in the CrazyGames build.' };
    }
    const clean = handle.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16);
    if (clean.length < 3) return { ok: false, message: 'Username must be 3+ characters.' };
    this.state.account.handle = clean;
    this.state.account.isGuest = false;
    this.state.account.authProvider = provider === 'register' ? 'email' : provider;
    this.addLog('System', `Account linked via ${provider.toUpperCase()} as ${clean}. Full economy & Extraction unlocked.`);
    this.emit();
    return { ok: true, message: `Signed in via ${provider.toUpperCase()}` };
  }

  public setUsername(handle: string): ActionResult {
    const clean = handle.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, 16);
    if (clean.length < 3) return { ok: false, message: 'Username must be 3-16 chars (letters/numbers/_).' };
    this.state.account.handle = clean;
    this.addLog('System', `Updated Hunter handle to @${clean}.`);
    this.emit();
    return { ok: true, message: `Handle updated: @${clean}` };
  }

  public signOutToGuest(): ActionResult {
    if (this.state.account.isGuest) {
      const fresh = createInitialState();
      fresh.account.started = true;
      this.state = fresh;
      this.autoRecordDailyLogin();
      this.emit();
      return { ok: true, message: 'Guest session reset' };
    }
    this.state.account.isGuest = true;
    this.state.account.authProvider = 'guest';
    this.state.account.handle = 'Guest_412';
    this.addLog('System', 'Signed out to Guest mode.');
    this.emit();
    return { ok: true, message: 'Signed out to Guest mode' };
  }

  public deleteAccountData(): ActionResult {
    const fresh = createInitialState();
    fresh.account.started = true;
    this.state = fresh;
    this.autoRecordDailyLogin();
    this.emit();
    return { ok: true, message: 'Account data wiped and reset.' };
  }

  public updateSettings(patch: Partial<GameState['settings']>): ActionResult {
    this.state.settings = { ...this.state.settings, ...patch };
    audio.syncSettings(
      this.state.settings.soundEnabled,
      this.state.settings.musicEnabled,
      this.state.settings.masterVolume,
      this.state.settings.muted,
    );
    this.emit();
    return { ok: true };
  }

  public setViewMode(mode: ActivityMode): void {
    this.state.run.viewMode = mode;
    this.emit();
  }

  public startMode(mode: ActivityMode): ActionResult {
    if (mode === 'extract' && this.state.account.isGuest) {
      return { ok: false, requiresAuth: true, message: 'Extraction requires a linked account.' };
    }

    const today = getRolloverUtcDay();
    if (mode === 'boss') {
      const fee = this.getBossEntryFee(this.state.run.preppedBossId);
      if (this.state.wallet.credits < fee) {
        return { ok: false, message: `Boss entry fee requires ${fee} Cr.` };
      }
      this.state.wallet.credits -= fee;
      if (this.state.run.bossAttemptsToday.day !== today) {
        this.state.run.bossAttemptsToday = { day: today, counts: {} };
      }
      this.state.run.bossAttemptsToday.counts[this.state.run.preppedBossId] =
        (this.state.run.bossAttemptsToday.counts[this.state.run.preppedBossId] ?? 0) + 1;
    } else if (mode === 'endless') {
      const fee = this.getEndlessEntryFee();
      if (this.state.wallet.credits < fee) {
        return { ok: false, message: `Endless entry fee requires ${fee} Cr.` };
      }
      this.state.wallet.credits -= fee;
      if (this.state.run.endlessEntryToday.day !== today) {
        this.state.run.endlessEntryToday = { day: today, count: 0 };
      }
      this.state.run.endlessEntryToday.count += 1;
    }

    const prev = this.state.run.activeMode;
    if (prev && prev !== mode && this.state.run.running) {
      this.flushServerSyncBatch();
      if (prev === 'craft') {
        this.state.craft.jobs.forEach((j) => {
          if (j.status === 'running' || j.status === 'queued') j.status = 'paused';
        });
      }
      if (prev === 'extract' && this.state.run.extractPassSec > 0) {
        this.state.run.extractSavedProgress = this.state.run.extractPassSec;
      }
      if (prev === 'boss') {
        this.state.run.bossFightActive = false;
      }
      this.state.run.displacementNotice = `${prev.toUpperCase()} paused — ${mode.toUpperCase()} started`;
    }

    this.state.run.activeMode = mode;
    this.state.run.viewMode = mode;
    this.state.run.running = true;
    this.state.run.lastInterruptedMode = null;
    this.state.run.tickProgress = 0;

    const stats = this.getComputedStats();
    this.state.run.maxHp = stats.maxHp;
    this.state.run.maxShield = stats.maxShield;
    this.state.run.hp = Math.min(stats.maxHp, Math.max(this.state.run.hp, Math.round(stats.maxHp * 0.6)));
    this.state.run.shield = stats.maxShield;
    this.state.run.shieldBroken = false;
    this.state.run.novaArmed = true;

    if (mode === 'roam') {
      this.state.run.bossFightActive = false;
      this.spawnRoamEnemy();
    } else if (mode === 'boss') {
      const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
      this.state.run.bossFightActive = true;
      this.state.run.enemyName = boss.name;
      this.state.run.enemyMaxHp = boss.hp;
      this.state.run.enemyHp = boss.hp;
      this.state.run.enemyElement = boss.weakness;
      if (this.state.run.actionSkillActiveSec <= 0) {
        this.state.run.actionSkillCharge = Math.min(100, this.state.run.actionSkillCharge + 34);
      }
    } else if (mode === 'endless') {
      this.state.run.bossFightActive = false;
      this.state.run.endlessDepth = Math.max(1, this.state.run.endlessDepth);
      this.state.milestones.endlessRunsStarted += 1;
      this.spawnEndlessEnemy();
    } else if (mode === 'extract') {
      this.state.run.bossFightActive = false;
      const site = EXTRACT_SITES.find((s) => s.id === this.state.run.extractSiteId) ?? EXTRACT_SITES[0];
      this.state.run.extractPassTotalSec = site.passSec;
      if (this.state.run.extractSavedProgress > 0) {
        this.state.run.extractPassSec = this.state.run.extractSavedProgress;
        this.state.run.extractSavedProgress = 0;
      } else {
        this.state.run.extractPassSec = 0;
      }
    } else if (mode === 'craft') {
      this.state.run.bossFightActive = false;
      this.syncCraftRunningJobs();
    }

    this.addLog('System', `Started ${mode.toUpperCase()} occupation.`);
    this.emit();
    return { ok: true, message: `${mode.toUpperCase()} active` };
  }

  private syncCraftRunningJobs(): void {
    const isBenchActive = this.state.run.running && this.state.run.activeMode === 'craft';
    if (!isBenchActive) {
      this.state.craft.jobs.forEach((j) => {
        if (j.status === 'running' || j.status === 'queued') j.status = 'paused';
      });
      return;
    }
    const { maxRunning } = this.getBenchQueueLimits();
    let runningCount = 0;
    for (const j of this.state.craft.jobs) {
      if (j.status === 'running') {
        if (runningCount < maxRunning) {
          runningCount += 1;
        } else {
          j.status = 'queued';
        }
      }
    }
    for (const j of this.state.craft.jobs) {
      if (j.status === 'paused' || j.status === 'queued') {
        if (runningCount < maxRunning) {
          j.status = 'running';
          runningCount += 1;
        } else {
          j.status = 'queued';
        }
      }
    }
  }

  public stopActiveMode(): ActionResult {
    const prev = this.state.run.activeMode;
    this.flushServerSyncBatch();
    this.state.run.running = false;
    this.state.run.bossFightActive = false;
    this.state.run.tickStreak = 0;
    if (prev) this.state.run.lastInterruptedMode = prev;
    if (prev === 'craft') {
      this.syncCraftRunningJobs();
    }
    if (prev === 'extract' && this.state.run.extractPassSec > 0) {
      this.state.run.extractSavedProgress = this.state.run.extractPassSec;
    }
    this.addLog('System', `Stopped ${prev ?? 'active'} run.`);
    this.emit();
    return { ok: true, message: 'Occupation paused' };
  }

  public resumeLastAction(): ActionResult {
    const mode = this.state.run.lastInterruptedMode ?? 'roam';
    this.state.run.lastInterruptedMode = null;
    return this.startMode(mode);
  }

  public dismissInterruptedAction(): void {
    this.state.run.lastInterruptedMode = null;
    this.emit();
  }

  public setPinnedGoal(goal: PinnedGoal | null): void {
    this.state.run.pinnedGoal = goal;
    this.emit();
  }

  public toggleAutoActionSkill(): ActionResult {
    this.state.run.actionSkillAutoFire = !this.state.run.actionSkillAutoFire;
    this.emit();
    return { ok: true, message: `Action Skill Auto-Fire ${this.state.run.actionSkillAutoFire ? 'ON' : 'OFF'}` };
  }

  public toggleAutoEquipUpgrades(): ActionResult {
    this.state.run.autoEquipUpgrades = !this.state.run.autoEquipUpgrades;
    this.emit();
    return { ok: true, message: `Auto-Equip Same-Type Upgrades ${this.state.run.autoEquipUpgrades ? 'ON' : 'OFF'}` };
  }

  public toggleAutoRefillConsumables(): ActionResult {
    this.state.run.autoRefillConsumables = !this.state.run.autoRefillConsumables;
    this.emit();
    return { ok: true, message: `Auto-Refill Belt Staples ${this.state.run.autoRefillConsumables ? 'ON' : 'OFF'}` };
  }

  public leaveBossFight(): ActionResult {
    this.state.run.bossFightActive = false;
    if (this.state.run.activeMode === 'boss') {
      this.state.run.running = false;
      this.state.run.lastInterruptedMode = 'roam';
    }
    this.addLog('Boss', 'Retreated from Boss Fight to Boss Prep.');
    this.emit();
    return { ok: true, message: 'Returned to Boss Prep' };
  }

  public resurrectNow(): ActionResult {
    const fee = this.getResurrectFee();
    if (this.state.wallet.credits < fee) {
      return { ok: false, message: `Need ${fee} Cr for instant beacon recovery.` };
    }
    this.state.wallet.credits -= fee;
    const stats = this.getComputedStats();
    this.state.run.deathOverlaySec = 0;
    this.state.run.hp = stats.maxHp;
    this.state.run.shield = stats.maxShield;
    this.state.run.shieldBroken = false;
    this.state.run.novaArmed = true;
    audio.playClick();
    this.addLog('System', `Instant beacon recovery (-${fee} Cr).`);
    this.emit();
    return { ok: true, message: `Recovered at Beacon (-${fee} Cr)` };
  }

  public toggleActionSkillSelected(): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    h.actionSkillSelected = !h.actionSkillSelected;
    this.emit();
    return { ok: true, message: h.actionSkillSelected ? `${h.actionSkillName} selected` : 'Action Skill cleared' };
  }

  public triggerActionSkill(): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (!h.actionSkillSelected) {
      return { ok: false, message: 'Select your Action Skill in Hunter -> Skills first.' };
    }
    if (this.state.run.actionSkillCharge < 100) {
      return { ok: false, message: 'Action Skill charging...' };
    }
    this.state.run.actionSkillCharge = 0;
    this.state.run.actionSkillActiveSec = 9;
    audio.playActionSkill();
    this.emitFx({ kind: 'skill' });

    if (this.state.run.running && (this.state.run.activeMode === 'roam' || this.state.run.activeMode === 'boss' || this.state.run.activeMode === 'endless')) {
      const burst = Math.round(this.getComputedStats().dps * 2.1);
      this.state.run.enemyHp = Math.max(0, this.state.run.enemyHp - burst);
      this.emitFx({ kind: 'hit', damage: burst, crit: true });
    }
    this.addLog('Kills', `${h.name} activated ${h.actionSkillName}!`);
    this.emit();
    return { ok: true, message: `${h.actionSkillName} triggered!` };
  }

  public selectRoamArea(areaId: string): ActionResult {
    const area = ROAM_AREAS.find((a) => a.id === areaId);
    if (!area) return { ok: false };
    this.state.run.roamAreaId = area.id;
    this.state.run.sectorSeed = (this.state.run.sectorSeed + 7919) >>> 0;
    this.state.run.activeMutators = rollSectorMutators(this.state.run.sectorSeed, area.level);
    this.state.run.mutatorRotateSec = 180;
    const subZones = getAreaSubZones(area.id);
    const firstSz = subZones[0];
    this.state.run.activeSubZoneId = firstSz.id;
    this.state.run.subZoneProgress = 0;
    if (!this.state.run.discoveredSubZones.includes(firstSz.id)) {
      this.state.run.discoveredSubZones.push(firstSz.id);
    }
    this.state.run.overdriveStacks = 0;
    if (this.state.run.activeMode === 'roam') {
      this.spawnRoamEnemy();
    }
    this.emit();
    return { ok: true, message: `Area: ${area.name} · ${firstSz.name}` };
  }

  public rerollSectorMutators(): ActionResult {
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    this.state.run.sectorSeed = (this.state.run.sectorSeed + 104729) >>> 0;
    const ctrlRank = 0;
    let rolled = rollSectorMutators(this.state.run.sectorSeed, area.level);
    if (ctrlRank >= 1) {
      const favorable: SectorMutatorId[] = ['scrap_surge', 'low_gravity', 'thermal_vent'];
      if (!rolled.some((m) => favorable.includes(m))) {
        rolled[0] = favorable[this.state.run.sectorSeed % favorable.length];
      }
    }
    if (ctrlRank >= 2 && this.state.run.lockedMutatorId) {
      const locked = this.state.run.lockedMutatorId;
      rolled = [locked, ...rolled.filter((m) => m !== locked)].slice(0, Math.max(1, rolled.length));
    }
    this.state.run.activeMutators = rolled;
    this.state.run.mutatorRotateSec = 180;
    const names = this.state.run.activeMutators.map((id) => SECTOR_MUTATORS[id].name).join(' + ');
    this.addLog('System', `Sector shifted${ctrlRank >= 1 ? ' [Override]' : ''}: ${names}`);
    this.emit();
    return { ok: true, message: `Sector Mutator: ${names}` };
  }

  public cycleSubZone(): ActionResult {
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const subZones = getAreaSubZones(area.id);
    const curIdx = subZones.findIndex((z) => z.id === this.state.run.activeSubZoneId);
    const next = subZones[(curIdx + 1) % subZones.length];
    this.state.run.activeSubZoneId = next.id;
    this.state.run.subZoneProgress = 0;
    if (!this.state.run.discoveredSubZones.includes(next.id)) {
      this.state.run.discoveredSubZones.push(next.id);
    }
    if (this.state.run.activeMode === 'roam') {
      this.spawnRoamEnemy();
    }
    this.addLog('System', `Shifted to sub-zone: ${next.name} (${next.bonusLabel}).`);
    this.emit();
    return { ok: true, message: `Sub-Zone: ${next.name} (${next.bonusLabel})` };
  }

  public dismissEncounter(): ActionResult {
    this.state.run.activeEncounter = null;
    this.state.run.encounterCooldownTicks = 18;
    this.emit();
    return { ok: true };
  }

  public resolveEncounterChoice(choiceId: string): ActionResult {
    const enc = this.state.run.activeEncounter;
    if (!enc) return { ok: false, message: 'No active encounter.' };
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const sz = SHIFTING_SUBZONES.find((z) => z.id === this.state.run.activeSubZoneId);
    const szName = sz?.name ?? area.name;
    const lvl = Math.max(this.state.account.level, area.level);

    // Chain 1: Derelict Vault Pod
    if (enc.chainId === 'vault_pod') {
      if (enc.step === 1) {
        if (choiceId === 'push') {
          this.state.run.activeEncounter = buildBranchingEncounter('vault_pod', 2, szName);
          this.emit();
          return { ok: true, message: 'Traced conduit to Sub-Vault Chamber!' };
        }
        this.state.run.activeEncounter = null;
        this.state.run.encounterCooldownTicks = 27;
        if (choiceId === 'crack') {
          const drop = generateGearItem({ level: lvl, rarity: rollRarity(25, 'uncommon'), source: 'roam' });
          this.grantLootItem(drop, true, 'Vault Pod');
          this.spawnEliteEnemy('Pod Sentinel', 'armored');
          this.emit();
          return { ok: true, message: `Forced Pod: ${drop.name} + Armored Sentinel!` };
        }
        const sc = 30 + lvl * 4;
        this.state.wallet.scrap += sc;
        this.addStackQty('stk_essence', 1);
        this.addLog('Salvage', `Stripped Vault Pod: +${sc} Scrap, +1 Amber Spark Essence.`);
        this.emit();
        return { ok: true, message: `+${sc} Scrap & +1 Essence` };
      }
      this.state.run.activeEncounter = null;
      this.state.run.encounterCooldownTicks = 36;
      if (choiceId === 'claim_armory') {
        const drop = generateGearItem({ level: lvl, slot: 'primary', rarity: rollRarity(45, 'epic'), source: 'cache' });
        this.grantLootItem(drop, true, 'Sub-Vault Armory');
        this.emit();
        return { ok: true, message: `Raided Armory: ${drop.name}!` };
      }
      this.state.run.sectorBuffs.push({
        id: `sb_${Date.now().toString(36)}`,
        name: 'Vault Siphon',
        effect: '+22% DPS',
        remainingSec: 180,
        dpsMult: 1.22,
      });
      this.addLog('System', 'Siphoned Sub-Vault Core: +22% DPS for 3m.');
      this.emit();
      return { ok: true, message: '+22% DPS Sector Buff (3m)' };
    }

    // Chain 2: Rogue Signal Spire
    if (enc.chainId === 'relay_beacon') {
      this.state.run.activeEncounter = null;
      this.state.run.encounterCooldownTicks = 27;
      if (choiceId === 'hijack') {
        this.state.run.sectorBuffs.push({
          id: `sb_${Date.now().toString(36)}`,
          name: 'Hijacked Relay',
          effect: '+25% XP & Scrap',
          remainingSec: 180,
          xpMult: 1.25,
          scrapMult: 1.25,
        });
        this.addLog('System', 'Hijacked Signal Spire: +25% XP & Scrap for 3m.');
        this.emit();
        return { ok: true, message: '+25% XP & Scrap (3m)' };
      }
      if (choiceId === 'push') {
        this.spawnEliteEnemy('Signal Warden', 'swift');
        const drop = generateGearItem({ level: lvl, rarity: rollRarity(35, 'rare'), source: 'roam' });
        this.grantLootItem(drop, true, 'Signal Guard');
        this.emit();
        return { ok: true, message: `Summoned Swift Guard & found ${drop.name}!` };
      }
      const cr = 220 + lvl * 30;
      const sc = 28 + lvl * 3;
      this.state.wallet.credits += cr;
      this.state.wallet.scrap += sc;
      this.emit();
      return { ok: true, message: `Scrapped Relay: +${cr} Cr, +${sc} Scrap` };
    }

    // Chain 3: Glitch-Forged Anvil
    this.state.run.activeEncounter = null;
    this.state.run.encounterCooldownTicks = 36;
    if (choiceId === 'stabilize') {
      const drop = generateGearItem({
        level: lvl,
        slot: 'primary',
        rarity: rollRarity(40, 'epic'),
        manufacturer: 'prismatek',
        forceGlitch: true,
        source: 'cache',
      });
      this.grantLootItem(drop, true, 'Glitch-Forged Anvil');
      this.emit();
      return { ok: true, message: `Forged ${drop.name}!` };
    }
    this.addStackQty('stk_essence', 3);
    this.state.run.sectorBuffs.push({
      id: `sb_${Date.now().toString(36)}`,
      name: 'Flux Harvest',
      effect: '+20% Drop Luck',
      remainingSec: 180,
      dropLuckBonus: 20,
    });
    this.emit();
    return { ok: true, message: '+3 Essences & +20% Drop Luck (3m)' };
  }

  private spawnEliteEnemy(name: string, variant: 'armored' | 'overcharged' | 'toxic' | 'swift'): void {
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const vDef = ENEMY_VARIANTS[variant];
    const hp = Math.round(this.getAreaEnemySpec(area.level).hp * vDef.hpMult * 1.25);
    this.state.run.enemyName = `${vDef.label} ${name}`;
    this.state.run.enemyVariant = variant;
    this.state.run.enemyMaxHp = hp;
    this.state.run.enemyHp = hp;
    this.state.run.enemyElement = area.weakness;
  }

  public selectBoss(bossId: string): ActionResult {
    const idx = BOSSES.findIndex((b) => b.id === bossId);
    if (idx === -1) return { ok: false };
    if (idx > this.state.run.unlockedBossIdx) {
      return { ok: false, message: `Defeat ${BOSSES[idx - 1].name} first to unlock sequentially.` };
    }
    this.state.run.preppedBossId = BOSSES[idx].id;
    this.state.run.bossFightActive = false;
    this.emit();
    return { ok: true, message: `Prepped: ${BOSSES[idx].name}` };
  }

  public setRiskSetting(risk: RiskSetting): ActionResult {
    this.state.run.riskSetting = risk;
    this.emit();
    return { ok: true, message: `Risk posture: ${risk.toUpperCase()}` };
  }

  public setExtractConfig(siteId: string, method: 'surface' | 'deep'): ActionResult {
    const site = EXTRACT_SITES.find((s) => s.id === siteId);
    if (!site) return { ok: false };
    if (method === 'deep') {
      const rank = this.state.areaMastery[siteId]?.rank ?? 0;
      if (rank < 5) {
        return { ok: false, message: `Deep Delve requires ${site.name} Mastery Rank 5+ (currently Rk.${rank}).` };
      }
    }
    this.state.run.extractSiteId = site.id;
    this.state.run.extractMethod = method;
    this.state.run.extractPassTotalSec = site.passSec;
    this.emit();
    return { ok: true };
  }

  public resumeExtract(): ActionResult {
    return this.startMode('extract');
  }

  public abandonExtract(): ActionResult {
    this.state.run.extractSavedProgress = 0;
    this.state.run.extractPassSec = 0;
    if (this.state.run.activeMode === 'extract') {
      this.state.run.running = false;
    }
    this.emit();
    return { ok: true, message: 'Saved delve abandoned.' };
  }

  public bankEndlessAndLeave(): ActionResult {
    // Bank & Leave while alive secures 100% of Escrow; death pays 50%
    const cr = Math.round(this.state.run.endlessEscrowCr);
    const scrap = Math.round(this.state.run.endlessEscrowScrap);
    const xp = Math.round(this.state.run.endlessEscrowXp);
    const items = this.state.run.endlessEscrowItems;
    this.state.wallet.credits += cr;
    this.state.wallet.scrap += scrap;
    if (xp > 0) this.grantXp(xp);
    items.forEach((it) => this.grantLootItem(it, false));
    this.state.run.endlessEscrowCr = 0;
    this.state.run.endlessEscrowScrap = 0;
    this.state.run.endlessEscrowXp = 0;
    this.state.run.endlessEscrowItems = [];
    this.state.run.endlessDepth = 1;
    this.state.run.running = false;
    this.state.run.lastInterruptedMode = 'roam';
    this.addLog('Endless', `Banked & Left Endless (100% Escrow): +${cr} Cr, +${scrap} Scrap, ${items.length} items.`);
    if (this.state.run.autoRepeatBossEndless) {
      const fee = this.getEndlessEntryFee();
      const stats = this.getComputedStats();
      if (this.state.wallet.credits >= fee && this.state.run.hp >= stats.maxHp * 0.35) {
        const re = this.startMode('endless');
        if (re.ok) {
          this.addLog('Endless', `Auto-Repeat Endless re-entered (-${fee} Cr).`);
          return { ok: true, message: `Banked +${cr} Cr & Auto-Re-entered Endless!` };
        }
      }
    }
    this.emit();
    return { ok: true, message: `Banked 100%: +${cr} Cr & ${items.length} items!` };
  }

  public dismissMajorLoot(): void {
    this.state.run.majorLootReveal = null;
    this.emit();
  }

  public dismissDisplacement(): void {
    this.state.run.displacementNotice = null;
    this.emit();
  }

  public dismissResearchCompletion(): void {
    this.state.research.justCompletedCourseId = null;
    this.emit();
  }

  private advanceCoverageWindow(dtSeconds: number): void {
    if (dtSeconds <= 0) return;
    const findNextPack = () =>
      this.state.stacks.find((s) => s.category === 'consumable' && (s.coverageWindowSec ?? 0) > 0 && s.qty > 0);

    if (!this.state.run.roamCoverage) {
      const next = findNextPack();
      if (next && next.coverageWindowSec) {
        this.state.run.roamCoverage = {
          stackId: next.id,
          name: next.name,
          remainingSec: next.coverageWindowSec,
          windowSec: next.coverageWindowSec,
        };
      } else {
        return;
      }
    }

    let leftDt = dtSeconds;
    while (this.state.run.roamCoverage && leftDt > 0) {
      const cov = this.state.run.roamCoverage;
      if (leftDt < cov.remainingSec) {
        cov.remainingSec -= leftDt;
        leftDt = 0;
      } else {
        leftDt -= cov.remainingSec;
        const stk = this.state.stacks.find((s) => s.id === cov.stackId);
        if (stk && stk.qty > 0) {
          stk.qty -= 1;
          this.addLog('System', `Coverage window ended: 1x ${cov.name} charged.`);
        }
        const next = findNextPack();
        if (next && next.coverageWindowSec) {
          this.state.run.roamCoverage = {
            stackId: next.id,
            name: next.name,
            remainingSec: next.coverageWindowSec,
            windowSec: next.coverageWindowSec,
          };
        } else {
          this.state.run.roamCoverage = null;
          leftDt = 0;
        }
      }
    }
  }

  public advanceTime(dtSeconds: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;

    if (this.state.run.actionSkillActiveSec > 0) {
      this.state.run.actionSkillActiveSec = Math.max(0, this.state.run.actionSkillActiveSec - dtSeconds);
    }
    if (this.state.run.overclockActiveSec > 0) {
      this.state.run.overclockActiveSec = Math.max(0, this.state.run.overclockActiveSec - dtSeconds);
    }
    if (this.state.run.dropLuckBuffSec > 0) {
      this.state.run.dropLuckBuffSec = Math.max(0, this.state.run.dropLuckBuffSec - dtSeconds);
      if (this.state.run.dropLuckBuffSec === 0) this.state.run.dropLuckBuffPct = 0;
    }
    if (this.state.run.deathOverlaySec > 0) {
      this.state.run.deathOverlaySec = Math.max(0, this.state.run.deathOverlaySec - dtSeconds);
      if (this.state.run.deathOverlaySec === 0) {
        const stats = this.getComputedStats();
        this.state.run.hp = stats.maxHp;
        this.state.run.shield = stats.maxShield;
        this.state.run.shieldBroken = false;
        this.state.run.novaArmed = true;
        this.state.run.shieldRechargeDelayTicks = 0;
      }
    }
    for (let i = this.state.activeBuffs.length - 1; i >= 0; i--) {
      this.state.activeBuffs[i].remainingSec -= dtSeconds;
      if (this.state.activeBuffs[i].remainingSec <= 0) {
        this.state.activeBuffs.splice(i, 1);
      }
    }
    for (let i = (this.state.run.sectorBuffs?.length ?? 0) - 1; i >= 0; i--) {
      this.state.run.sectorBuffs[i].remainingSec -= dtSeconds;
      if (this.state.run.sectorBuffs[i].remainingSec <= 0) {
        this.state.run.sectorBuffs.splice(i, 1);
      }
    }
    if (this.state.run.running && this.state.run.activeMode === 'roam') {
      this.state.run.mutatorRotateSec = Math.max(0, (this.state.run.mutatorRotateSec ?? 180) - dtSeconds);
      if (this.state.run.mutatorRotateSec <= 0) {
        const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
        this.state.run.sectorSeed = (this.state.run.sectorSeed + 104729) >>> 0;
        this.state.run.activeMutators = rollSectorMutators(this.state.run.sectorSeed, area.level);
        this.state.run.mutatorRotateSec = 180;
        const names = this.state.run.activeMutators.map((id) => SECTOR_MUTATORS[id].name).join(' + ');
        this.addLog('System', `Sector weather rotated: ${names}`);
      }
    }
    if (this.state.run.tickGainToast && Date.now() - this.state.run.tickGainToast.ts > 900) {
      this.state.run.tickGainToast = null;
    }

    if (this.state.run.running && this.state.run.activeMode === 'roam' && this.state.run.deathOverlaySec <= 0) {
      this.advanceCoverageWindow(dtSeconds);
    }

    // Parallel systems: Dispatch & Research (10 mastery XP/hr for research)
    const cooldownSpeedMult = 1;
    this.state.dispatch.forEach((m) => {
      if (m.status === 'active') {
        m.elapsedSec += dtSeconds * cooldownSpeedMult;
        if (m.elapsedSec >= m.durationSec) {
          m.elapsedSec = m.durationSec;
          m.status = 'ready';
          this.addLog('Dispatch', `Dispatch ready: ${m.title}`);
        }
      }
    });

    if (this.state.research.activeCourseId) {
      const course = RESEARCH_COURSES.find((c) => c.id === this.state.research.activeCourseId);
      if (course) {
        this.state.research.elapsedSec += dtSeconds * cooldownSpeedMult;
        if (this.state.research.elapsedSec >= course.durationSec) {
          this.state.research.completedIds.push(course.id);
          this.state.research.justCompletedCourseId = course.id;
          this.state.research.activeCourseId = null;
          this.state.research.elapsedSec = 0;
          this.addLog('System', `Research completed: ${course.name} (${course.bonusText} · +10 Mastery XP/hr)`);
        }
      }
    }

    // Active occupation 1-second attack tick (base 1.0s, accelerated by Overclocked Relay meta-perk)
    const tickInterval = 1.0; // Visual animation cadence (1s); Chef server tick is 3s authoritative (OD-3)
    if (this.state.run.running && this.state.run.deathOverlaySec <= 0) {
      this.state.run.tickProgress += dtSeconds;
      while (this.state.run.tickProgress >= tickInterval) {
        this.state.run.tickProgress -= tickInterval;
        this.resolveServerTick();
      }
    }

    // Micro-batched server sync every 15 seconds (non-blocking background flush)
    if (this.state.run.running) {
      this.state.run.serverSyncProgressSec = (this.state.run.serverSyncProgressSec ?? 0) + dtSeconds;
      if (this.state.run.serverSyncProgressSec >= 15) {
        this.state.run.serverSyncProgressSec %= 15;
        this.flushServerSyncBatch();
      }
    }
  }

  private flushServerSyncBatch(): void {
    const pending = this.state.run.pendingSyncBatch;
    if (!pending || pending.ticks <= 0) {
      this.state.run.lastTickSyncedAt = Date.now();
      return;
    }
    const snapshot = { ...pending };
    this.state.run.pendingSyncBatch = { ticks: 0, damage: 0, kills: 0, cr: 0, scrap: 0, xp: 0 };
    void this.liveBackend
      .syncTickBatch(this.state, snapshot)
      .then((res) => {
        if (res.ok) {
          this.state.run.lastTickSyncedAt = res.syncedAt;
          this.state.run.lastBatchSync = {
            ...snapshot,
            syncedAt: res.syncedAt,
            source: res.source,
          };
        }
      })
      .catch(() => {
        // Non-blocking fallback: local state remains authoritative until next 15s sync
      });
  }

  private checkLowVehicleAlerts(): void {
    if (!this.state.settings.pushLowFuelCondition) return;
    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    if (!veh) return;
    if (veh.fuel < 10 && !this.state.run.lowFuelNotified) {
      this.state.run.lowFuelNotified = true;
      this.emitFx({ kind: 'lowAlert', message: `Low Fuel: ${veh.name} (${veh.fuel}u < 10u)` });
      this.addLog('System', `Low Fuel Alert: ${veh.name} at ${veh.fuel}u.`);
    } else if (veh.fuel >= 15) {
      this.state.run.lowFuelNotified = false;
    }
    if (veh.condition < 55 && !this.state.run.lowConditionNotified) {
      this.state.run.lowConditionNotified = true;
      this.emitFx({ kind: 'lowAlert', message: `Worn Hull: ${veh.name} (${veh.condition}% < 55%)` });
      this.addLog('System', `Low Condition Alert: ${veh.name} Worn (${veh.condition}%).`);
    } else if (veh.condition >= 65) {
      this.state.run.lowConditionNotified = false;
    }
  }

  private tryAutoRefillBelt(): void {
    if (!this.state.run.autoRefillConsumables) return;
    // Top up belt slots + Med Kits & Fuel Cells from Vendor when stock hits 0 (up to Vendor Buy Cap, default 5)
    const targetIds = new Set<string>(['MedKit', 'GenericFuelCell']);
    for (const role of ['pre', 'mid', 'emergency'] as const) {
      const sid = this.state.belt[role];
      if (sid) targetIds.add(sid);
    }
    for (const sid of targetIds) {
      const stk = this.state.stacks.find((s) => s.id === sid);
      const staple = VENDOR_STAPLES.find((v) => v.stackId === sid);
      if (stk && stk.qty <= 0 && staple) {
        const cap = Math.max(1, this.state.market.vendorBuyCaps[sid] ?? 5);
        const buyQty = Math.min(cap, Math.floor(this.state.wallet.credits / Math.max(1, staple.priceCr)));
        if (buyQty > 0) {
          const cost = staple.priceCr * buyQty;
          this.state.wallet.credits -= cost;
          stk.qty += buyQty;
          this.addLog('Market', `Auto-Buy Vendor Cap topped up ${buyQty}x ${staple.name} (-${cost} Cr).`);
        }
      }
    }
  }

  private resolveServerTick(): void {
    const mode = this.state.run.activeMode;
    if (!mode) return;
    if (!this.state.run.pendingSyncBatch) {
      this.state.run.pendingSyncBatch = { ticks: 0, damage: 0, kills: 0, cr: 0, scrap: 0, xp: 0 };
    }
    this.state.run.pendingSyncBatch.ticks += 1;
    this.state.run.tickStreak = (this.state.run.tickStreak ?? 0) + 1;
    const stats = this.getComputedStats();
    this.state.run.maxHp = stats.maxHp;
    this.state.run.maxShield = stats.maxShield;

    const chargeGain = 5;
    this.state.run.actionSkillCharge = Math.min(100, this.state.run.actionSkillCharge + chargeGain);
    const h = this.state.hunters[this.state.activeHunterId];
    if (
      this.state.run.actionSkillAutoFire &&
      h.actionSkillSelected &&
      this.state.run.actionSkillCharge >= 100 &&
      (mode === 'roam' || mode === 'boss' || mode === 'endless')
    ) {
      this.triggerActionSkill();
    }

    if (mode === 'roam' || mode === 'boss' || mode === 'endless') {
      this.resolveCombatTick(mode, stats);
    } else if (mode === 'extract') {
      this.resolveExtractTick(stats);
    } else if (mode === 'craft') {
      this.resolveCraftTick();
    }
    this.tryAutoRefillBelt();
    this.checkLowVehicleAlerts();
    this.emit();
  }

  private resolveCombatTick(mode: 'roam' | 'boss' | 'endless', stats: ComputedStats): void {
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((x) => x.id === h.loadout.primary);
    const shieldItem = this.state.inventory.find((x) => x.id === h.loadout.shield);
    const wepEl = primary?.element ?? 'kinetic';
    const secEl = primary?.secondaryElement;

    // Element matchup: x1.3 weakness, x0.7 resistance, x1.0 neutral (Dual-Elemental checks both!)
    let elementMult = 1.0;
    if (mode === 'boss') {
      const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
      if (wepEl === boss.weakness || secEl === boss.weakness) elementMult = 1.3;
      else if (wepEl === boss.resistance) elementMult = 0.7;
    } else if (wepEl === this.state.run.enemyElement || secEl === this.state.run.enemyElement) {
      elementMult = 1.3;
    }

    // Boss pity (+3% per prior failure, cap +30%)
    let bossPityMult = 1.0;
    if (mode === 'boss') {
      const fails = this.state.run.bossFailures[this.state.run.preppedBossId] ?? 0;
      bossPityMult = 1 + Math.min(0.3, fails * 0.03);
    }

    const isCrit = Math.random() * 100 < stats.critChance;
    const baseTick = mode === 'boss' ? stats.bossDmgPerTick : stats.dmgPerTick;
    const dmg = Math.max(
      1,
      Math.round(baseTick * (mode === 'boss' ? bossPityMult : elementMult) * (isCrit ? stats.critMult / 1.15 : 0.92)),
    );

    // Live Manufacturer Gimmick procs
    let gimmickBonusDmg = 0;
    let gimmickLabel: string | null = null;
    if (primary) {
      if (primary.manufacturer === 'redline') {
        this.state.run.overdriveStacks = Math.min(5, (this.state.run.overdriveStacks ?? 0) + 1);
      } else {
        this.state.run.overdriveStacks = 0;
      }
      if (primary.manufacturer === 'ironwood' && isCrit) {
        gimmickBonusDmg = Math.round(dmg * 0.15);
        gimmickLabel = 'SHRED';
      } else if (primary.manufacturer === 'throwtech') {
        const cyc = this.state.run.magTickCycle ?? 0;
        if (cyc >= 2) {
          gimmickBonusDmg = Math.round(dmg * 0.35);
          gimmickLabel = 'MAG BURST';
          this.state.run.magTickCycle = 0;
        } else {
          this.state.run.magTickCycle = cyc + 1;
        }
      } else if (primary.manufacturer === 'helixworks' && Math.random() < 0.3) {
        gimmickBonusDmg = Math.round(dmg * 0.45);
        gimmickLabel = 'RICOCHET';
      } else if (primary.manufacturer === 'prismatek' && Math.random() * 100 < (primary.stats.statusChance ?? 15)) {
        gimmickBonusDmg = Math.round(dmg * 0.2);
        gimmickLabel = 'ARC';
      }

      // Live Glitch-Forged behavior procs (Ricochet / Overcharge)
      const tickNum = (this.state.run.tickStreak ?? 0) + 1;
      if (primary.glitchForged && primary.glitchBehavior === 'ricochet' && Math.random() < 0.35) {
        gimmickBonusDmg += Math.round(dmg * 0.5);
        gimmickLabel = gimmickLabel ? `${gimmickLabel}+RICO` : 'GLITCH RICO';
      } else if (primary.glitchForged && primary.glitchBehavior === 'overcharge' && tickNum % 3 === 0) {
        gimmickBonusDmg += Math.round(dmg * 0.45);
        gimmickLabel = gimmickLabel ? `${gimmickLabel}+OVR` : 'OVERCHARGE';
      }

      // Live Weapon Quirk periodic burst procs (e.g., Every 4th shot arcs Shock)
      if (primary.quirk?.procBurstPct && primary.quirk.procEveryNTicks && tickNum % primary.quirk.procEveryNTicks === 0) {
        gimmickBonusDmg += Math.round(dmg * (primary.quirk.procBurstPct / 100));
        gimmickLabel = gimmickLabel ? `${gimmickLabel}+QRK` : primary.quirk.name.toUpperCase();
      }
    }

    const totalDmg = dmg + gimmickBonusDmg;
    this.state.run.pendingSyncBatch.damage += totalDmg;
    audio.playWeaponFire(primary?.manufacturer ?? 'ironwood', primary?.weaponType ?? 'Shotgun', wepEl);
    audio.playElementalHit(wepEl, isCrit);
    if (mode === 'boss') {
      this.liveBackend.reportWorldBossDamage(totalDmg, this.state.account.handle);
    }
    const wepRarity = primary?.rarity ?? 'common';
    this.emitFx({ kind: 'shot', element: wepEl, rarity: wepRarity });
    this.emitFx({ kind: 'hit', damage: dmg, crit: isCrit, element: wepEl, rarity: wepRarity });
    if (isCrit && Math.random() < 0.28) {
      this.emitFx({ kind: 'bark', barkTrigger: 'crit' });
    }
    if (gimmickBonusDmg > 0 && gimmickLabel) {
      this.emitFx({ kind: 'gimmick', damage: gimmickBonusDmg, message: `${gimmickLabel} +${gimmickBonusDmg}`, element: secEl ?? wepEl });
    }

    // Ensure pack HP array is synced (handles legacy saves & boss fights cleanly)
    if (mode === 'boss') {
      this.state.run.enemyPackSize = 1;
      this.state.run.enemyPackAlive = 1;
      this.state.run.enemyPackHps = [this.state.run.enemyHp];
    } else if (!this.state.run.enemyPackHps || this.state.run.enemyPackHps.length === 0) {
      this.state.run.enemyPackSize = 1;
      this.state.run.enemyPackAlive = 1;
      this.state.run.enemyPackHps = [this.state.run.enemyHp];
    } else {
      this.state.run.enemyPackHps[0] = this.state.run.enemyHp;
    }

    const startPackSize = this.state.run.enemyPackSize ?? 1;
    const pType = primary?.weaponType;
    const aoeSecondaryMult = !stats.isAoeWeapon
      ? 0
      : pType === 'Launcher'
        ? 1.0
        : stats.aoeWeaponLabel.includes('Chain')
          ? 0.9
          : 0.85;
    const effExecPct = mode === 'boss' ? Math.min(10, stats.executeThresholdPct * 0.5) : stats.executeThresholdPct;

    let killsThisTick = 0;
    let executedThisTick = false;
    let totalOverkillDmg = 0;
    let ambushProcs = 0;
    let aoeHitThisTick = false;

    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const risk = RISK_SETTINGS.find((r) => r.id === this.state.run.riskSetting) ?? RISK_SETTINGS[1];
    const variantDef = ENEMY_VARIANTS[this.state.run.enemyVariant ?? 'standard'] ?? ENEMY_VARIANTS.standard;
    const mutEnemyMult =
      mode === 'roam'
        ? (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.enemyDmgMult ?? 1), 1)
        : 1;
    const baseEnemyDmg =
      mode === 'boss'
        ? Math.max(2, Math.round((35 + (BOSSES.find((b) => b.id === this.state.run.preppedBossId)?.level ?? 5) * 4.5) / 3))
        : mode === 'endless'
          ? Math.max(2, Math.round((24 * Math.pow(1.03, Math.max(0, this.state.run.endlessDepth - 1)) * variantDef.dmgMult) / 3))
          : Math.round(this.getAreaEnemySpec(area.level).rawDmg * variantDef.dmgMult * mutEnemyMult);
    const mitigated = Math.max(2, Math.round((baseEnemyDmg * (1 - stats.mitigationPct / 100)) / risk.survMult));

    // Helper: apply a damage volley (initial hit, overkill spillover, or ambush) to the current enemy/pack
    const resolveVolley = (volleyDmg: number, allowAoe: boolean): number => {
      const hps = this.state.run.enemyPackHps ?? [this.state.run.enemyHp];
      const maxHp = Math.max(1, this.state.run.enemyMaxHp);
      let spillCarry = 0;

      if (allowAoe && aoeSecondaryMult > 0 && hps.length > 1) {
        aoeHitThisTick = true;
        for (let i = 0; i < hps.length; i++) {
          const applied = i === 0 ? volleyDmg : Math.round(volleyDmg * aoeSecondaryMult);
          const before = hps[i];
          const after = before - applied;
          if (after <= 0) {
            hps[i] = 0;
            if (i === 0 && after < 0 && stats.overkillSpilloverPct > 0) {
              spillCarry += Math.round(-after * (stats.overkillSpilloverPct / 100));
            }
          } else {
            hps[i] = after;
            if (effExecPct > 0 && (after / maxHp) * 100 <= effExecPct) {
              hps[i] = 0;
              executedThisTick = true;
              this.emitFx({ kind: 'execute', message: 'EXECUTE!' });
            }
          }
        }
      } else {
        // Single-target (or spillover beam): hit front target, spill through pack if Overkill is active
        let remDmg = volleyDmg;
        for (let i = 0; i < hps.length && remDmg > 0; i++) {
          if (hps[i] <= 0) continue;
          const before = hps[i];
          const after = before - remDmg;
          if (after <= 0) {
            hps[i] = 0;
            const excess = Math.max(0, -after);
            remDmg = stats.overkillSpilloverPct > 0 ? Math.round(excess * (stats.overkillSpilloverPct / 100)) : 0;
          } else {
            hps[i] = after;
            remDmg = 0;
            if (effExecPct > 0 && (after / maxHp) * 100 <= effExecPct) {
              hps[i] = 0;
              executedThisTick = true;
              this.emitFx({ kind: 'execute', message: 'EXECUTE!' });
            }
          }
        }
        spillCarry = remDmg;
      }

      // Count dead pack members and keep survivors in front
      const deadCount = hps.filter((v) => v <= 0).length;
      const aliveHps = hps.filter((v) => v > 0);
      this.state.run.enemyPackHps = aliveHps;
      this.state.run.enemyPackAlive = aliveHps.length;
      this.state.run.enemyHp = aliveHps.length > 0 ? aliveHps[0] : 0;

      if (deadCount > 0) {
        if (mode === 'boss') {
          killsThisTick += 1;
          this.handleEnemyKill(mode, stats, true);
          return 0;
        }
        for (let k = 0; k < deadCount; k++) {
          const isFinalPackKill = aliveHps.length === 0 && k === deadCount - 1;
          killsThisTick += 1;
          this.handleEnemyKill(mode, stats, isFinalPackKill);
        }
      }
      return aliveHps.length === 0 ? spillCarry : 0;
    };

    // Absorb shield: 15% chance to absorb & restore 5% shield
    let absorbedByBehavior = false;
    if (shieldItem?.shieldBehavior === 'Absorb' && this.state.run.shield > 0 && Math.random() < 0.15) {
      absorbedByBehavior = true;
      const restore = Math.max(1, Math.round(stats.maxShield * 0.05));
      this.state.run.shield = Math.min(stats.maxShield, this.state.run.shield + restore);
    }

    let novaBonusDmg = 0;
    if (!absorbedByBehavior) {
      if (this.state.run.shield > 0) {
        const absorbed = Math.min(this.state.run.shield, mitigated);
        this.state.run.shield -= absorbed;
        const leftover = mitigated - absorbed;
        if (leftover > 0) this.state.run.hp = Math.max(0, this.state.run.hp - leftover);
        if (this.state.run.shield <= 0 && stats.maxShield > 0) {
          this.state.run.shieldBroken = true;
          audio.playShieldBreak();
          this.emitFx({ kind: 'shieldBreak', element: shieldItem?.element ?? 'shock' });
          this.state.run.shieldRechargeDelayTicks = shieldItem?.shieldBehavior === 'Turtle' ? 6 : 3;
          if (shieldItem?.shieldBehavior === 'Nova' && this.state.run.novaArmed) {
            this.state.run.novaArmed = false;
            novaBonusDmg = Math.round(stats.maxShield * 1.5);
            this.emitFx({ kind: 'hit', damage: novaBonusDmg, crit: true, element: 'shock' });
            this.addLog('Kills', `Nova Shield Break hit for ${novaBonusDmg} (re-arms >50% Shield)!`);
          }
        }
      } else {
        this.state.run.hp = Math.max(0, this.state.run.hp - mitigated);
        if (this.state.run.shieldRechargeDelayTicks > 0) {
          this.state.run.shieldRechargeDelayTicks -= 1;
        } else if (stats.maxShield > 0) {
          const wasBroken = this.state.run.shieldBroken || this.state.run.shield <= 0;
          const rechargeRate = shieldItem?.shieldBehavior === 'Turtle' ? 0.018 : 0.035;
          const regen = Math.max(2, Math.round(stats.maxShield * rechargeRate));
          this.state.run.shield = Math.min(stats.maxShield, this.state.run.shield + regen);
          if (this.state.run.shield > 0) {
            this.state.run.shieldBroken = false;
            if (wasBroken) {
              this.emitFx({ kind: 'shieldRecharge', element: shieldItem?.element ?? 'shock' });
            }
          }
          if (this.state.run.shield > stats.maxShield * 0.5) this.state.run.novaArmed = true;
        }
      }
    }

    if (this.state.run.hp > 0 && this.state.run.hp < stats.maxHp * 0.35 && Math.random() < 0.35) {
      this.emitFx({ kind: 'bark', barkTrigger: 'lowHp' });
    }

    // Belt auto-fire: Med Kit <50% HP, Shield Cell <25% Shield
    if (this.state.run.hp > 0 && this.state.run.hp < stats.maxHp * 0.5 && this.state.belt.emergency) {
      const stk = this.state.stacks.find((s) => s.id === this.state.belt.emergency);
      if (stk && stk.qty > 0) this.useBeltSlot('emergency');
    }
    if (stats.maxShield > 0 && this.state.run.shield < stats.maxShield * 0.25 && this.state.belt.mid) {
      const stk = this.state.stacks.find((s) => s.id === this.state.belt.mid);
      if (stk && stk.qty > 0) this.useBeltSlot('mid');
    }

    if (this.state.run.hp <= 0) {
      this.handlePlayerDeath(mode);
      return;
    }

    // Tick Streak Bonus + Sector Mutators + Sub-Zone + Sector Buffs
    const streakMult = 1 + Math.min(0.05, Math.floor((this.state.run.tickStreak ?? 0) / 15) * 0.01);
    const sz = SHIFTING_SUBZONES.find((z) => z.id === this.state.run.activeSubZoneId);
    const mutCr = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.creditsMult ?? 1), 1);
    const mutSc = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.scrapMult ?? 1), 1) * (sz?.scrapMult ?? 1);
    const mutXp = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.xpMult ?? 1), 1) * (sz?.xpMult ?? 1);
    const sbSc = (this.state.run.sectorBuffs ?? []).reduce((m, b) => m * (b.scrapMult ?? 1), 1);
    const sbXp = (this.state.run.sectorBuffs ?? []).reduce((m, b) => m * (b.xpMult ?? 1), 1);

    if (mode === 'roam' && this.state.run.killedSinceLastDeath) {
      const hotMult = area.hotDay ? 1.25 : 1.0;
      const tickCr = Math.max(1, Math.round(((8 + area.level * 2.5) / 3) * stats.yieldMult * hotMult * streakMult * mutCr));
      const tickScrap = Math.max(1, Math.round(((2 + area.level * 0.45) / 3) * stats.yieldMult * streakMult * mutSc * sbSc));
      const tickXp = Math.max(1, Math.round(((8 + area.level * 2) / 3) * area.xpMult * mutXp * sbXp));
      this.state.wallet.credits += tickCr;
      this.state.wallet.scrap += tickScrap;
      this.state.lifetime.creditsEarned += tickCr;
      this.grantXp(tickXp);
      this.state.run.pendingSyncBatch.cr += tickCr;
      this.state.run.pendingSyncBatch.scrap += tickScrap;
      this.state.run.pendingSyncBatch.xp += tickXp;
      this.state.run.tickGainToast = { cr: tickCr, scrap: tickScrap, xp: tickXp, ts: Date.now() };
      this.emitFx({ kind: 'tickGain', cr: tickCr, scrap: tickScrap, xp: tickXp });
    }

    if (mode === 'roam' && !this.state.run.activeEncounter) {
      this.state.run.encounterCooldownTicks = Math.max(0, (this.state.run.encounterCooldownTicks ?? 15) - 1);
      if (this.state.run.encounterCooldownTicks === 0 && Math.random() < 0.08) {
        const pickedChain: 'vault_pod' | 'relay_beacon' | 'glitch_forge' =
          Math.random() < 0.2 ? 'glitch_forge' : pick(['vault_pod', 'relay_beacon']);
        this.state.run.activeEncounter = buildBranchingEncounter(pickedChain, 1, sz?.name ?? area.name);
        this.state.run.encounterCooldownTicks = 30;
        this.addLog('System', `Encounter triggered: ${this.state.run.activeEncounter.title}`);
      }
    }

    const enemyNameSnapshot = this.state.run.enemyName;

    // 1. Primary volley (includes Nova Shield Break if triggered)
    let spillDmg = resolveVolley(totalDmg + novaBonusDmg, true);

    // 2. Overkill Spillover chain into subsequent spawns on the same 1-second attack tick (Roam / Endless)
    let spillLoops = 0;
    while (mode !== 'boss' && spillDmg > 0 && killsThisTick < 5 && spillLoops < 3 && this.state.run.running) {
      spillLoops += 1;
      totalOverkillDmg += spillDmg;
      this.emitFx({ kind: 'overkill', damage: spillDmg, message: `OVERKILL +${spillDmg}` });
      spillDmg = resolveVolley(spillDmg, false);
    }

    // 3. Bonus Encounter Chance (Ambush / Haste) on kill in Roam / Endless
    while (
      mode !== 'boss' &&
      killsThisTick > 0 &&
      ambushProcs < 2 &&
      killsThisTick < 6 &&
      this.state.run.running &&
      stats.ambushChancePct > 0 &&
      Math.random() * 100 < stats.ambushChancePct
    ) {
      ambushProcs += 1;
      this.emitFx({ kind: 'ambush', message: 'AMBUSH!' });
      const ambushSpill = resolveVolley(totalDmg, true);
      if (ambushSpill > 0 && killsThisTick < 6 && this.state.run.running) {
        totalOverkillDmg += ambushSpill;
        this.emitFx({ kind: 'overkill', damage: ambushSpill, message: `OVERKILL +${ambushSpill}` });
        resolveVolley(ambushSpill, false);
      }
    }

    this.state.run.pendingSyncBatch.kills += killsThisTick;

    if (killsThisTick === 0) {
      if ((this.state.run.tickStreak ?? 0) % 3 === 0) {
        this.state.craft.benchTimeBankSec = Math.min(86400, this.state.craft.benchTimeBankSec + 1);
      }
    } else if (killsThisTick >= 2) {
      this.emitFx({ kind: 'multikill', count: killsThisTick, message: `×${killsThisTick} KILL!` });
      const tags: string[] = [];
      if (startPackSize > 1) tags.push(`PACK ×${startPackSize}`);
      if (executedThisTick) tags.push('EXECUTE');
      if (totalOverkillDmg > 0) tags.push(`OVERKILL +${totalOverkillDmg}`);
      if (ambushProcs > 0) tags.push(`AMBUSH ×${ambushProcs}`);
      this.addLog('Kills', `×${killsThisTick} KILL on 1s tick${tags.length ? ` (${tags.join(' · ')})` : ''}!`);
    }

    // Update rolling Kills/Tick tracker (last 10 ticks)
    if (mode === 'roam' || mode === 'endless') {
      if (!this.state.run.recentTickKills) this.state.run.recentTickKills = [];
      this.state.run.recentTickKills.unshift(killsThisTick);
      if (this.state.run.recentTickKills.length > 10) this.state.run.recentTickKills.length = 10;
    }

    // Record 1-Second Attack Tick Combat Log entry
    if (!this.state.run.recentTickLogs) this.state.run.recentTickLogs = [];
    this.state.run.recentTickLogs.unshift({
      id: uid('tick'),
      tickNum: (this.state.run.tickStreak ?? 0) + 1,
      ts: Date.now(),
      enemyName: enemyNameSnapshot,
      totalDmg,
      baseDmg: baseTick,
      isCrit,
      critMult: stats.critMult,
      element: wepEl,
      elementMult: mode === 'boss' ? bossPityMult * elementMult : elementMult,
      mutatorMult: stats.dmgEquation.mutatorMult,
      gimmickLabel: gimmickLabel ?? undefined,
      gimmickDmg: gimmickBonusDmg > 0 ? gimmickBonusDmg : undefined,
      incomingDmg: mitigated,
      mitigatedPct: stats.mitigationPct,
      killed: killsThisTick > 0,
      killsThisTick,
      executed: executedThisTick || undefined,
      overkillDmg: totalOverkillDmg > 0 ? totalOverkillDmg : undefined,
      ambushProcs: ambushProcs > 0 ? ambushProcs : undefined,
      packSize: startPackSize > 1 ? startPackSize : undefined,
      aoeHit: aoeHitThisTick || undefined,
    });
    if (this.state.run.recentTickLogs.length > 10) {
      this.state.run.recentTickLogs.length = 10;
    }
  }

  private handlePlayerDeath(mode: 'roam' | 'boss' | 'endless'): void {
    const stats = this.getComputedStats();
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
    const location = mode === 'boss' ? `Boss #${boss.order} (${boss.name})` : mode === 'endless' ? `Endless Depth D-${this.state.run.endlessDepth}` : area.name;
    const estIncoming = mode === 'boss' ? Math.max(2, Math.round((boss.level * 22 + 48) / 3)) : Math.round(this.getAreaDuel(area.id).enemyDmgPerTick * (mode === 'endless' ? 1 + this.state.run.endlessDepth * 0.06 : 1));
    const advice =
      mode === 'boss'
        ? `Match ${boss.weakness.toUpperCase()} weapon (×1.3 Weak) and stock Shield Cell + Med Kit on belt.`
        : stats.mitigationPct < 18
          ? 'Upgrade Shield/Class Mod mitigation or step down 1 Roam zone until outmatched clears.'
          : 'Assign Field Med Kit to Emergency (<50% HP) and trigger Action Skill on elite waves.';
    this.state.social.deathForensics.unshift({
      id: uid('df'),
      ts: Date.now(),
      enemyName: this.state.run.enemyName,
      location,
      enemyElement: this.state.run.enemyElement,
      incomingDmgPerTick: estIncoming,
      playerMaxHp: stats.maxHp,
      playerMaxShield: stats.maxShield,
      mitigationPct: stats.mitigationPct,
      cause: `${this.state.run.enemyName} (${this.state.run.enemyElement.toUpperCase()}) overwhelmed ${stats.maxHp + stats.maxShield} EHP at ~${estIncoming} dmg/tick.`,
      advice,
    });
    if (this.state.social.deathForensics.length > 15) this.state.social.deathForensics.length = 15;

    this.state.run.deathOverlaySec = 300; // Free after 5 min (300s)
    this.state.run.killedSinceLastDeath = false;
    this.state.run.tickStreak = 0;
    this.state.run.overdriveStacks = 0;
    this.emitFx({ kind: 'death' });
    if (mode === 'boss') {
      const bId = this.state.run.preppedBossId;
      this.state.run.bossFailures[bId] = (this.state.run.bossFailures[bId] ?? 0) + 1;
      this.state.run.bossFightActive = false;
      this.state.run.running = false;
      this.state.run.lastInterruptedMode = 'roam';
      this.addLog('Boss', 'Downed in Boss Fight! Pity +3% bolstered. Free beacon in 5m.');
    } else if (mode === 'endless') {
      // Death pays 50% of escrow
      const safeCr = Math.round(this.state.run.endlessEscrowCr * 0.5);
      const safeScrap = Math.round(this.state.run.endlessEscrowScrap * 0.5);
      const safeXp = Math.round(this.state.run.endlessEscrowXp * 0.5);
      this.state.wallet.credits += safeCr;
      this.state.wallet.scrap += safeScrap;
      if (safeXp > 0) this.grantXp(safeXp);
      this.state.run.endlessEscrowCr = 0;
      this.state.run.endlessEscrowScrap = 0;
      this.state.run.endlessEscrowXp = 0;
      this.state.run.endlessEscrowItems = [];
      this.state.run.endlessDepth = 1;
      this.state.run.running = false;
      this.state.run.lastInterruptedMode = 'roam';
      this.addLog('Endless', `Downed in Endless! Paid 50% escrow (+${safeCr} Cr, +${safeScrap} Scrap).`);
    } else {
      this.addLog('Kills', 'Hunter downed! Earnings paused until next kill.');
    }
  }

  private handleEnemyKill(mode: 'roam' | 'boss' | 'endless', stats: ComputedStats, spawnNext = true): void {
    const couldEarn = this.state.run.killedSinceLastDeath;
    this.state.run.killedSinceLastDeath = true;
    this.state.run.kills += 1;
    this.state.lifetime.totalKills += 1;
    this.emitFx({ kind: 'kill' });

    // Track build identity kills by weapon type and element + personal weapon kill tally
    const h = this.state.hunters[this.state.activeHunterId];
    const prim = this.state.inventory.find((x) => x.id === h.loadout.primary);
    if (prim) {
      prim.kills = (prim.kills ?? 0) + 1;
    }
    const wType = prim?.weaponType ?? 'Shotgun';
    const wEl = prim?.element ?? 'kinetic';
    this.state.lifetime.killsByWeaponType[wType] = (this.state.lifetime.killsByWeaponType[wType] ?? 0) + 1;
    this.state.lifetime.killsByElement[wEl] = (this.state.lifetime.killsByElement[wEl] ?? 0) + 1;
    if (mode === 'boss') {
      this.emitFx({ kind: 'bark', barkTrigger: 'bossKill' });
    }

    const c1 = this.state.claimables.contracts.find((c) => c.id === 'cnt_1');
    if (c1 && !c1.claimed) c1.progress = Math.min(c1.target, c1.progress + 1);
    const cw1 = this.state.claimables.contracts.find((c) => c.id === 'cnt_w1');
    if (cw1 && !cw1.claimed) cw1.progress = Math.min(cw1.target, cw1.progress + 1);

    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    if (veh && veh.fuel > 0) {
      veh.fuel = Math.max(0, veh.fuel - 1);
      if (Math.random() < 0.35) veh.condition = Math.max(0, veh.condition - 1);
    }

    const streakMult = 1 + Math.min(0.05, Math.floor((this.state.run.tickStreak ?? 0) / 15) * 0.01);
    const variantDef = ENEMY_VARIANTS[this.state.run.enemyVariant ?? 'standard'] ?? ENEMY_VARIANTS.standard;

    if (mode === 'roam') {
      const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
      const sz = SHIFTING_SUBZONES.find((z) => z.id === this.state.run.activeSubZoneId);
      const mutCr = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.creditsMult ?? 1), 1);
      const mutSc = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.scrapMult ?? 1), 1) * (sz?.scrapMult ?? 1);
      const mutXp = (this.state.run.activeMutators ?? []).reduce((m, id) => m * (SECTOR_MUTATORS[id]?.xpMult ?? 1), 1) * (sz?.xpMult ?? 1);
      const sbSc = (this.state.run.sectorBuffs ?? []).reduce((m, b) => m * (b.scrapMult ?? 1), 1);
      const sbXp = (this.state.run.sectorBuffs ?? []).reduce((m, b) => m * (b.xpMult ?? 1), 1);

      if (!couldEarn) {
        this.addLog('Earnings', 'Kill secured! Roaming earnings resumed.');
      } else {
        const hotMult = area.hotDay ? 1.25 : 1.0;
        const cr = Math.round((26 + area.level * 9) * stats.yieldMult * hotMult * streakMult * mutCr);
        const scrap = Math.round((5 + area.level * 1.4) * stats.yieldMult * streakMult * mutSc * sbSc);
        const xp = Math.round((26 + area.level * 9) * area.xpMult * mutXp * sbXp * variantDef.xpMult);
        this.state.wallet.credits += cr;
        this.state.wallet.scrap += scrap;
        this.state.lifetime.creditsEarned += cr;
        this.grantXp(xp);
        this.state.run.tickGainToast = { cr, scrap, xp, ts: Date.now() };
        this.emitFx({ kind: 'tickGain', cr, scrap, xp });
        this.addAreaMasteryXp(area.id, 10);

        // Advance Shifting Sub-Zone discovery progress
        this.state.run.subZoneProgress = (this.state.run.subZoneProgress ?? 0) + 25;
        if (this.state.run.subZoneProgress >= 100) {
          this.state.run.subZoneProgress = 0;
          const areaSubZones = getAreaSubZones(area.id);
          const curIdx = areaSubZones.findIndex((z) => z.id === this.state.run.activeSubZoneId);
          const nextSz = areaSubZones[(curIdx + 1) % areaSubZones.length];
          this.state.run.activeSubZoneId = nextSz.id;
          const isNew = !this.state.run.discoveredSubZones.includes(nextSz.id);
          if (isNew) {
            this.state.run.discoveredSubZones.push(nextSz.id);
          }
          this.addLog('System', `${isNew ? 'Discovered' : 'Entered'} Sub-Zone: ${nextSz.name} (${nextSz.bonusLabel}).`);
        }

        const totalLuck = stats.lootLuck + (this.state.run.dropLuckBuffPct ?? 0) + variantDef.lootBonusPct;
        const dropChance = 0.42 + totalLuck * 0.004;
        if (!this.state.onboarding.firstUpgradeDropped && this.state.lifetime.totalKills >= 2) {
          const activeHunter = this.state.hunters[this.state.activeHunterId];
          const eqPrimary = this.state.inventory.find((i) => i.id === activeHunter.loadout.primary);
          const drop = generateGearItem({
            level: Math.max(4, this.state.account.level),
            slot: 'primary',
            weaponType: 'Shotgun',
            rarity: 'uncommon',
            manufacturer: area.manufacturerBias,
            source: 'roam',
          });
          const minPower = (eqPrimary?.stats.power ?? 45) + 18;
          const minDamage = (eqPrimary?.stats.damage ?? 48) + 16;
          if (drop.stats.power < minPower) drop.stats.power = minPower;
          if ((drop.stats.damage ?? 0) < minDamage) drop.stats.damage = minDamage;
          drop.valueCr = Math.max(drop.valueCr, Math.round(drop.stats.power * 5.6));
          const deltaPwr = drop.stats.power - (eqPrimary?.stats.power ?? 0);
          this.state.onboarding.firstUpgradeDropped = true;
          this.grantLootItem(drop, true, 'Guaranteed Starter Upgrade · Uncommon');
          this.emitFx({
            kind: 'upgradeToast',
            itemId: drop.id,
            itemName: drop.name,
            deltaPwr,
            rarity: drop.rarity,
          });
        } else if (Math.random() < dropChance) {
          const roll = rollRarityDetailed(totalLuck, 'common', area.level);
          const drop = generateGearItem({
            level: Math.max(this.state.account.level, area.level),
            rarity: roll.rarity,
            manufacturer: Math.random() < 0.55 ? area.manufacturerBias : undefined,
            source: 'roam',
          });
          this.grantLootItem(drop, true, `Roam (${roll.chancePct.toFixed(2)}%)`, roll.basePct);
        }

        // 25% chance to scavenge an Upgrade Material on Roam kills
        if (Math.random() < 0.25) {
          const matPool =
            area.level >= 26
              ? ['stk_ref_1', 'stk_ref_3', 'stk_ref_4', 'stk_ref_9']
              : ['stk_ref_1', 'stk_ref_3', 'stk_ref_4'];
          const matId = pick(matPool);
          this.addStackQty(matId, 1);
        }
      }
      if (spawnNext) this.spawnRoamEnemy();
    } else if (mode === 'boss') {
      const bossIdx = BOSSES.findIndex((b) => b.id === this.state.run.preppedBossId);
      const boss = BOSSES[Math.max(0, bossIdx)];
      const rewardCr = boss.level * 150;
      const rewardXp = boss.level * 50;
      const rewardScrap = Math.round(35 + boss.level * 2);
      this.state.wallet.credits += rewardCr;
      this.state.wallet.scrap += rewardScrap;
      // Boss clears guarantee 2 Upgrade Materials
      this.addStackQty(pick(['stk_ref_1', 'stk_ref_3']), 1);
      this.addStackQty(pick(['stk_ref_4', 'stk_ref_9']), 1);
      this.state.lifetime.bossesCleared += 1;
      this.state.lifetime.creditsEarned += rewardCr;
      this.grantXp(rewardXp);
      // Victory pins you at 30% HP
      this.state.run.hp = Math.max(1, Math.round(stats.maxHp * 0.3));
      this.state.run.bossFailures[boss.id] = 0;
      if (!this.state.run.bossFirstClearedIds.includes(boss.id)) {
        this.state.run.bossFirstClearedIds.push(boss.id);
        if (boss.id === 'dune_tyrant') {
          this.state.onboarding.firstFiveMinBanner = true;
          this.state.onboarding.firstFiveMinDismissed = false;
        }
      }
      if (bossIdx === this.state.run.unlockedBossIdx && this.state.run.unlockedBossIdx < BOSSES.length - 1) {
        this.state.run.unlockedBossIdx += 1;
      }

      this.state.run.tickGainToast = { cr: rewardCr, scrap: rewardScrap, xp: rewardXp, ts: Date.now() };
      this.emitFx({ kind: 'tickGain', cr: rewardCr, scrap: rewardScrap, xp: rewardXp });
      const c3 = this.state.claimables.contracts.find((c) => c.id === 'cnt_3');
      if (c3 && !c3.claimed) c3.progress = Math.min(c3.target, c3.progress + 1);
      const cw2 = this.state.claimables.contracts.find((c) => c.id === 'cnt_w2');
      if (cw2 && !cw2.claimed) cw2.progress = Math.min(cw2.target, cw2.progress + 1);

      const bossLuck = stats.lootLuck + (this.state.run.dropLuckBuffPct ?? 0);
      const bossRoll = rollBossRarity(bossLuck, boss.order);
      const isDedicatedLeg = bossRoll.rarity === 'legendary' && bossRoll.dedicated === true;
      const drop = generateGearItem({
        level: Math.max(this.state.account.level, boss.level),
        rarity: bossRoll.rarity,
        nameOverride: isDedicatedLeg ? boss.signatureDrop : undefined,
        effectOverride: isDedicatedLeg ? boss.signatureEffect : undefined,
        source: 'boss',
      });
      const bossOddsLabel = isDedicatedLeg
        ? `Boss Signature (${bossRoll.chancePct.toFixed(2)}%)`
        : bossRoll.rarity === 'legendary'
          ? `Boss World Leg (${bossRoll.chancePct.toFixed(2)}%)`
          : `Boss Table (${bossRoll.chancePct.toFixed(1)}%)`;
      this.grantLootItem(drop, true, bossOddsLabel, bossRoll.basePct);
      this.liveBackend.reportBossAttempt({
        handle: this.state.account.handle,
        bossName: boss.name,
        bossOrder: boss.order,
        outcome: 'cleared',
      });
      this.addLog('Boss', `Defeated ${boss.name}! +${rewardCr} Cr, +${rewardXp} XP (pinned at 30% HP)`, drop.rarity);
      this.state.run.bossFightActive = false;
      this.state.run.running = false;
      this.state.run.lastInterruptedMode = 'roam';

      // Auto-Repeat Boss if enabled and HP/credits allow (uses Emergency belt Med Kit if available)
      if (this.state.run.autoRepeatBossEndless) {
        if (this.state.belt.emergency) {
          const stk = this.state.stacks.find((s) => s.id === this.state.belt.emergency);
          if (stk && stk.qty > 0) this.useBeltSlot('emergency');
        }
        const nextFee = this.getBossEntryFee(boss.id);
        if (this.state.wallet.credits >= nextFee && this.state.run.hp >= stats.maxHp * 0.25) {
          const re = this.startMode('boss');
          if (re.ok) {
            this.addLog('Boss', `Auto-Repeat Boss re-entered ${boss.name} (-${nextFee} Cr).`);
          }
        }
      }
    } else if (mode === 'endless') {
      const depth = this.state.run.endlessDepth;
      const lvl = this.state.account.level;
      const depthMult = 1 + (depth - 1) * 0.04;
      const cr = Math.round(lvl * 22 * depthMult);
      const scrap = Math.max(1, Math.round(lvl * 0.5 * depthMult));
      const xp = Math.round(lvl * 6 * depthMult * variantDef.xpMult);
      this.state.run.endlessEscrowCr += cr;
      this.state.run.endlessEscrowScrap += scrap;
      this.state.run.endlessEscrowXp += xp;
      this.state.run.actionSkillCharge = Math.min(100, this.state.run.actionSkillCharge + 20);
      this.state.run.tickGainToast = { cr, scrap, xp, ts: Date.now() };
      this.emitFx({ kind: 'tickGain', cr, scrap, xp });

      if (depth > this.state.lifetime.bestEndlessDepth) {
        this.state.lifetime.bestEndlessDepth = depth;
      }
      const cw4 = this.state.claimables.contracts.find((c) => c.id === 'cnt_w4');
      if (cw4 && !cw4.claimed) cw4.progress = Math.min(cw4.target, Math.max(cw4.progress, depth));

      if (Math.random() < 0.65) {
        const endlessRoll = rollEndlessRarity(
          stats.lootLuck + (this.state.run.dropLuckBuffPct ?? 0) + variantDef.lootBonusPct,
          depth,
        );
        const drop = generateGearItem({
          level: lvl + Math.floor(depth / 3),
          rarity: endlessRoll.rarity,
          source: depth % 5 === 0 ? 'boss' : 'roam',
        });
        this.state.run.endlessEscrowItems.push(drop);
        this.emitFx({ kind: 'loot', rarity: drop.rarity });
      }

      if (depth >= 250) {
        this.addLog('Endless', 'Depth 250 Hard Cap reached! Banking 100% Escrow automatically.');
        this.bankEndlessAndLeave();
        return;
      }
      if (spawnNext) {
        this.state.run.endlessDepth += 1;
        this.spawnEndlessEnemy();
      }
    }
  }

  private addAreaMasteryXp(areaId: string, xp: number): void {
    const cur = this.state.areaMastery[areaId] ?? { xp: 0, rank: 0 };
    cur.xp += xp;
    const req = (cur.rank + 1) * 100;
    if (cur.xp >= req) {
      cur.xp -= req;
      cur.rank += 1;
    }
    this.state.areaMastery[areaId] = cur;
  }

  private resolveExtractTick(stats: ComputedStats): void {
    const site = EXTRACT_SITES.find((s) => s.id === this.state.run.extractSiteId) ?? EXTRACT_SITES[0];
    this.state.run.extractPassSec += 1;
    this.emitFx({ kind: 'extract' });
    if (this.state.run.extractPassSec >= site.passSec) {
      this.state.run.extractPassSec = 0;
      const rawFactor = stats.power / Math.max(1, site.gearFactorReq);
      const gearFactor = Math.max(0.4, rawFactor); // Gear factor floor 0.4
      const deepEligible = this.state.run.extractMethod === 'deep' && rawFactor >= 0.8;
      const drawMult = deepEligible ? 1.5 : 1.0; // 192 draws/hr -> 32 draws/10-min pass; Deep 1.5x -> 288/hr
      const draws = Math.round(32 * drawMult * Math.min(1.5, gearFactor));
      const essenceQty = Math.max(1, Math.round(draws / 10));
      const scrap = Math.round(draws * 1.5 * stats.yieldMult);
      this.addStackQty('stk_essence', essenceQty);
      this.addStackQty(site.level >= 35 ? 'stk_ref_9' : 'stk_ref_1', Math.max(1, Math.floor(essenceQty / 2)));
      this.state.wallet.scrap += scrap;

      // XP 0.75x roaming; 20 mastery XP per pass
      const roamInfo = this.getCraftingXpPerUnit(site.passSec);
      const extractXp = Math.round((roamInfo.roamXpPerHr / 6) * 0.75);
      this.grantXp(extractXp);
      this.addAreaMasteryXp(site.id, 20);
      const cw5 = this.state.claimables.contracts.find((c) => c.id === 'cnt_w5');
      if (cw5 && !cw5.claimed) cw5.progress = Math.min(cw5.target, cw5.progress + 1);

      this.state.run.tickGainToast = { cr: 0, scrap, xp: extractXp, ts: Date.now() };
      this.emitFx({ kind: 'tickGain', cr: 0, scrap, xp: extractXp });
      this.addLog('Extraction', `Pass complete at ${site.name} (${draws} draws · Factor ×${gearFactor.toFixed(2)}): +${essenceQty} Essence, +${scrap} Scrap, +20 Mastery XP.`);
    }
  }

  private resolveCraftTick(): void {
    const isWide = this.state.craft.benchTimeBankSec > 0;
    const { maxRunning } = this.getBenchQueueLimits();

    // Activate up to maxRunning jobs
    const runningJobs = this.state.craft.jobs.filter((j) => j.status === 'running');
    while (runningJobs.length < maxRunning) {
      const next = this.state.craft.jobs.find((j) => j.status === 'queued' || j.status === 'paused');
      if (!next) break;
      next.status = 'running';
      runningJobs.push(next);
    }
    if (runningJobs.length === 0) return;

    const foundryPace = 1 + (this.state.account.cacheRankPerks.foundry_pace ?? 0) * 0.04;
    const activeH = this.state.hunters[this.state.activeHunterId];
    const boosts = this.getClassModBoosts(activeH.id);
    const skillBenchPct = HUNTER_SKILL_TREES[activeH.id].reduce((sum, n) => {
      if (!n.effects.benchSpeedPct) return sum;
      return sum + ((activeH.skillRanks[n.id] ?? 0) + (boosts[n.id] ?? 0)) * n.effects.benchSpeedPct;
    }, 0);
    const speedBonus = (this.state.activeHunterId === 'doc' ? 1.25 : 1.0) * foundryPace * (1 + skillBenchPct / 100);
    const bankBoost = isWide ? 1.5 : 1.0;
    const ocBoost = this.state.run.overclockActiveSec > 0 ? 2.0 : 1.0;
    if (this.state.craft.benchTimeBankSec > 0 && (this.state.run.tickStreak ?? 0) % 3 !== 0) {
      this.state.craft.benchTimeBankSec = Math.max(0, this.state.craft.benchTimeBankSec - 1);
    }

    audio.playCraftHammer();
    this.emitFx({ kind: 'craft' });

    let unitXpAwarded = 0;
    for (const job of runningJobs) {
      job.elapsedSec += 1 * speedBonus * bankBoost * ocBoost;
      while (job.elapsedSec >= job.secPerUnit && job.unitsDone < job.unitsTotal) {
        job.elapsedSec -= job.secPerUnit;
        job.unitsDone += 1;
        const { xpPerUnit } = this.getCraftingXpPerUnit(job.secPerUnit);
        this.grantXp(xpPerUnit);
        unitXpAwarded += xpPerUnit;
        this.state.craft.fixerOverclockPct = Math.min(100, this.state.craft.fixerOverclockPct + 12);
        if (this.state.activeHunterId === 'doc') {
          this.state.run.actionSkillCharge = Math.min(100, this.state.run.actionSkillCharge + 3);
        }
        const c2 = this.state.claimables.contracts.find((c) => c.id === 'cnt_2');
        if (c2 && !c2.claimed) c2.progress = Math.min(c2.target, c2.progress + 1);
        const cw3 = this.state.claimables.contracts.find((c) => c.id === 'cnt_w3');
        if (cw3 && !cw3.claimed) cw3.progress = Math.min(cw3.target, cw3.progress + 1);
      }

      if (job.unitsDone >= job.unitsTotal) {
        job.status = 'ready';
        this.state.craft.recentCompletions.unshift(`${job.name} x${job.unitsTotal}`);
        if (this.state.craft.recentCompletions.length > 8) this.state.craft.recentCompletions.length = 8;
        this.addLog('Craft', `Workshop job ready: ${job.name} x${job.unitsTotal} (0.775x Roam XP/u)`);
        audio.playCraftComplete();
        this.emitFx({ kind: 'benchReady', message: `${job.name} x${job.unitsTotal} Ready on Bench!` });
      }
    }
    if (unitXpAwarded > 0) {
      this.state.run.tickGainToast = { cr: 0, scrap: 0, xp: unitXpAwarded, ts: Date.now() };
      this.emitFx({ kind: 'tickGain', cr: 0, scrap: 0, xp: unitXpAwarded });
    }
  }

  private spawnRoamEnemy(): void {
    const area = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const seed = ((this.state.run.sectorSeed ?? 1) + this.state.run.kills * 2654435761) >>> 0;
    const variant = rollEnemyVariant(seed, this.state.run.activeMutators ?? []);
    const vDef = ENEMY_VARIANTS[variant];
    const baseName = pick(area.enemyPool);
    this.state.run.enemyVariant = variant;
    this.state.run.enemyName = vDef.label ? `${vDef.label} ${baseName}` : baseName;
    const baseHp = Math.round(this.getAreaEnemySpec(area.level).hp * vDef.hpMult);

    const hasSwarm = (this.state.run.activeMutators ?? []).includes('drone_swarm');
    const packChance = hasSwarm ? 0.55 : 0.28;
    const packSize = Math.random() < packChance ? (Math.random() < 0.35 ? 3 : 2) : 1;
    const memberHp = packSize > 1 ? Math.max(1, Math.round(baseHp * 0.85)) : baseHp;

    this.state.run.enemyPackSize = packSize;
    this.state.run.enemyPackAlive = packSize;
    this.state.run.enemyPackHps = Array(packSize).fill(memberHp);
    this.state.run.enemyMaxHp = memberHp;
    this.state.run.enemyHp = memberHp;
    this.state.run.enemyElement = area.weakness;
    if (packSize > 1) {
      this.emitFx({ kind: 'pack', count: packSize, message: `PACK ×${packSize}` });
    }
  }

  private spawnEndlessEnemy(): void {
    const d = this.state.run.endlessDepth;
    const isBossWave = d % 5 === 0;
    const seed = ((this.state.run.sectorSeed ?? 1) + d * 1597334677) >>> 0;
    const variant = isBossWave ? 'overcharged' : rollEnemyVariant(seed, ['drone_swarm']);
    const vDef = ENEMY_VARIANTS[variant];
    this.state.run.enemyVariant = variant;
    this.state.run.enemyName = isBossWave
      ? `Chaos Warden D-${d} [BOSS]`
      : `${vDef.label ? `${vDef.label} ` : ''}Chaos Drone D-${d}`;
    const baseHp = Math.round((isBossWave ? 620 : 240) * Math.pow(1.04, Math.max(0, d - 1)) * vDef.hpMult);
    const packSize = !isBossWave && Math.random() < 0.25 ? 2 : 1;
    const memberHp = packSize > 1 ? Math.max(1, Math.round(baseHp * 0.85)) : baseHp;

    this.state.run.enemyPackSize = packSize;
    this.state.run.enemyPackAlive = packSize;
    this.state.run.enemyPackHps = Array(packSize).fill(memberHp);
    this.state.run.enemyMaxHp = memberHp;
    this.state.run.enemyHp = memberHp;
    this.state.run.enemyElement = pick(ELEMENTS);
    if (packSize > 1) {
      this.emitFx({ kind: 'pack', count: packSize, message: `PACK ×${packSize}` });
    }
  }

  private grantXp(amount: number): void {
    this.state.account.totalXp += amount;
    this.state.account.cacheRankXp += Math.round(amount * 0.5);
    while (this.state.account.cacheRankXp >= this.state.account.cacheRankXpToNext) {
      this.state.account.cacheRankXp -= this.state.account.cacheRankXpToNext;
      this.state.account.cacheRank += 1;
      this.state.account.cacheRankXpToNext = Math.round(this.state.account.cacheRankXpToNext * 1.16 + 450);
    }

    if (this.state.account.level >= 100) return;
    this.state.account.xp += amount;
    while (this.state.account.xp >= this.state.account.xpToNext && this.state.account.level < 100) {
      this.state.account.xp -= this.state.account.xpToNext;
      this.state.account.level += 1;
      const lv = this.state.account.level;
      this.state.account.xpToNext = LEVEL_XP_TO_NEXT[Math.min(98, lv - 1)] ?? 0;
      const bundle = CACHE_RANK_BUNDLES[lv] ?? 0;
      this.state.account.cacheTokens += 1 + bundle;
      audio.playLevelUp();
      this.emitFx({ kind: 'levelUp', message: `Level ${lv} Reached! +1 Skill Pt` });
      this.addLog(
        'System',
        `Level ${lv} reached! +1 Skill Point/Hunter, +${1 + bundle} Cache Token(s)${bundle > 0 ? ` (Lv.${lv} Bundle!)` : ''}.`,
      );
    }
    if (this.state.account.level >= 100) {
      this.state.account.level = 100;
      this.state.account.xp = 0;
      this.state.account.xpToNext = 0;
    }
  }

  private grantLootItem(item: GearItem, triggerFx: boolean, odds?: string, baseChanceOverride?: string): void {
    const thresh = this.state.settings.autoSalvageBelow;
    if (
      thresh !== 'none' &&
      !item.locked &&
      RARITY_ORDER.indexOf(item.rarity) <= RARITY_ORDER.indexOf(thresh)
    ) {
      const salvageRank = this.state.account.cacheRankPerks.scrap ?? 0;
      const scrapGain = Math.round(item.salvageScrap * (1 + salvageRank * 0.01));
      this.state.wallet.scrap += scrapGain;
      this.addLog('Salvage', `Auto-salvaged ${item.name} (+${scrapGain} Scrap).`, item.rarity, odds);
      return;
    }

    this.state.inventory.unshift(item);
    this.state.recentDrops.unshift(item);
    if (this.state.recentDrops.length > 14) this.state.recentDrops.length = 14;

    // Auto-Equip Same-Type Higher-PWR Weapon while roaming
    if (
      this.state.run.autoEquipUpgrades &&
      this.state.run.activeMode === 'roam' &&
      (item.slot === 'primary' || item.slot === 'secondary' || item.slot === 'heavy')
    ) {
      const h = this.state.hunters[this.state.activeHunterId];
      const curId = h.loadout[item.slot];
      const curItem = this.state.inventory.find((x) => x.id === curId);
      if (curItem && curItem.weaponType === item.weaponType && item.stats.power > curItem.stats.power) {
        h.loadout[item.slot] = item.id;
        this.state.milestones.equippedCount += 1;
        this.addLog('Loot', `Auto-Equipped upgrade: ${item.name} (+${item.stats.power - curItem.stats.power} PWR).`, item.rarity);
      }
    }

    if (item.rarity === 'legendary') {
      this.state.lifetime.legendariesFound += 1;
      this.state.run.majorLootReveal = item;
      const proofIdx = Math.floor(Math.random() * 81);
      if (!this.state.collections.includes(proofIdx)) this.state.collections.push(proofIdx);
      this.liveBackend.reportRareDrop({
        handle: this.state.account.handle,
        itemName: item.name,
        rarity: item.rarity,
        zone: this.state.run.activeMode ? this.state.run.activeMode.toUpperCase() : 'CACHE',
        odds: odds ?? `${ROAM_DROP_RATES.legendaryBasePct.toFixed(2)}%`,
      });
      if (triggerFx) audio.playLootChime(true);
    } else if (triggerFx) {
      audio.playLootChime(false);
    }

    if (item.glitchForged && !this.state.social.glitchMuseum.some((g) => g.id === item.id || g.name === item.name)) {
      this.state.social.glitchMuseum.unshift(item);
      if (this.state.social.glitchMuseum.length > 36) this.state.social.glitchMuseum.length = 36;
    }

    if (triggerFx) this.emitFx({ kind: 'loot', rarity: item.rarity });
    const stats = this.getComputedStats();
    const pop = getSectorPopulation(this.state.run.roamAreaId);
    const basePct =
      baseChanceOverride ??
      (item.rarity === 'legendary'
        ? `${ROAM_DROP_RATES.legendaryBasePct.toFixed(2)}%`
        : item.rarity === 'epic'
          ? `${ROAM_DROP_RATES.epicBasePct.toFixed(1)}%`
          : item.rarity === 'rare'
            ? `${ROAM_DROP_RATES.rareBasePct.toFixed(1)}%`
            : item.rarity === 'uncommon'
              ? `${ROAM_DROP_RATES.uncommonBasePct.toFixed(1)}%`
              : `${ROAM_DROP_RATES.commonBasePct.toFixed(1)}%`);
    const receipt: RollOddsReceipt = {
      baseChance: basePct,
      luckBonus: `+${stats.lootLuck}% Luck (+5% Crew)`,
      hotBonus: pop.crowdBonusPct > 0 ? `+${pop.crowdBonusPct}% Crowd` : '0%',
      finalOdds: odds ?? `${item.rollQuality}% Finish`,
      seed: item.seed,
      source: this.state.run.activeMode ? this.state.run.activeMode.toUpperCase() : 'CACHE',
    };
    this.addLog('Loot', `Found ${item.name} (${item.stats.power} PWR)`, item.rarity, odds ?? `${item.rollQuality}% Q`, {
      itemSnapshot: item,
      rollReceipt: receipt,
    });
  }

  private addStackQty(stackId: string, delta: number): void {
    const existing = this.state.stacks.find((s) => s.id === stackId);
    if (existing) {
      existing.qty = Math.max(0, existing.qty + delta);
      return;
    }
    const con = CONSUMABLE_CATALOG.find((c) => c.id === stackId);
    if (con) {
      this.state.stacks.push({
        id: stackId,
        name: con.name,
        category: 'consumable',
        qty: Math.max(0, delta),
        quality: 95,
        effect: con.effect,
        beltRole: con.beltRole,
        coverageWindowSec: con.coverageWindowSec,
        durationSec: con.durationSec,
        valueCr: con.valueCr,
      });
      return;
    }
    const staple = VENDOR_STAPLES.find((v) => v.stackId === stackId);
    this.state.stacks.push({
      id: stackId,
      name: staple?.name ?? stackId.replace('stk_', ''),
      category: stackId === 'stk_essence' ? 'essence' : 'material',
      qty: Math.max(0, delta),
      quality: staple?.quality ?? 100,
      effect: staple?.effect ?? 'Refined crafting component',
      valueCr: staple?.priceCr ?? 150,
    });
  }

  // Belt & Consumables
  public assignBeltSlot(role: 'pre' | 'mid' | 'emergency', stackId: string | null): ActionResult {
    this.state.belt[role] = stackId;
    this.emit();
    return { ok: true, message: stackId ? `Updated ${role} belt slot` : `Cleared ${role} belt slot` };
  }

  public useBeltSlot(role: 'pre' | 'mid' | 'emergency'): ActionResult {
    const stackId = this.state.belt[role];
    if (!stackId) return { ok: false, message: 'No consumable assigned.' };
    return this.useStackItem(stackId);
  }

  public useStackItem(stackId: string): ActionResult {
    const stk = this.state.stacks.find((s) => s.id === stackId);
    if (!stk || stk.qty <= 0) return { ok: false, message: `Out of ${stk?.name ?? 'item'}.` };
    if (stk.category !== 'consumable') return { ok: false, message: `${stk.name} is used in Garage or Workshop.` };

    stk.qty -= 1;
    const stats = this.getComputedStats();
    if (stackId === 'stk_medkit' || stackId === 'stk_con_19' || stackId === 'stk_con_35') {
      this.state.run.hp = Math.min(stats.maxHp, this.state.run.hp + Math.round(stats.maxHp * 0.45));
    } else if (stackId === 'stk_shieldcap' || stackId === 'stk_con_20' || stackId === 'stk_con_36') {
      const wasBroken = this.state.run.shieldBroken || this.state.run.shield <= 0;
      this.state.run.shield = Math.min(stats.maxShield, this.state.run.shield + Math.round(stats.maxShield * 0.5));
      if (this.state.run.shield > 0) {
        this.state.run.shieldBroken = false;
        if (wasBroken) {
          this.emitFx({ kind: 'shieldRecharge', element: 'shock' });
        }
      }
    } else {
      const existing = this.state.activeBuffs.find((b) => b.id === stackId);
      if (existing) existing.remainingSec = stk.durationSec ?? 30;
      else this.state.activeBuffs.push({ id: stackId, name: stk.name, effect: stk.effect, remainingSec: stk.durationSec ?? 30 });
    }
    audio.playClick();
    this.emit();
    return { ok: true, message: `Used ${stk.name}` };
  }

  // Claimables & Contracts
  public claimDailyStreak(): ActionResult {
    if (this.state.claimables.dailyClaimedToday) return { ok: false, message: 'Already claimed today.' };
    const day = this.state.claimables.dailyStreakDay;
    const cr = day * 400;
    this.state.wallet.credits += cr;
    if (day === 3 || day === 7) this.state.wallet.cacheKeys += 1;
    this.state.claimables.dailyClaimedToday = true;
    this.state.claimables.dailyFreshGrant = false;
    this.addLog('System', `Claimed Day ${day} Streak: +${cr} Cr${day === 3 || day === 7 ? ' + 1 Cache Key' : ''}.`);
    this.emit();
    return { ok: true, message: `Day ${day} Streak claimed!` };
  }

  public claimContract(contractId: string): ActionResult {
    if (this.state.account.isGuest) {
      return { ok: false, requiresAuth: true, message: 'Link account to claim Contract orders.' };
    }
    const c = this.state.claimables.contracts.find((x) => x.id === contractId);
    if (!c || c.claimed || c.progress < c.target) return { ok: false, message: 'Contract not ready.' };
    c.claimed = true;
    this.state.wallet.credits += c.rewardCr;
    this.state.wallet.scrap += c.rewardScrap;
    this.addLog('System', `Claimed contract: ${c.title} (+${c.rewardCr} Cr)`);
    this.emit();
    return { ok: true, message: `Contract claimed: ${c.rewardText}` };
  }

  public claimContractSetBonus(kind: 'daily' | 'weekly'): ActionResult {
    if (this.state.account.isGuest) {
      return { ok: false, requiresAuth: true, message: 'Link account to claim Contract Set Bonus.' };
    }
    const set = this.state.claimables.contracts.filter((c) => c.kind === kind);
    if (set.length === 0 || !set.every((c) => c.claimed)) {
      return { ok: false, message: `Complete & claim all ${kind} contracts first.` };
    }
    if (kind === 'daily') {
      if (this.state.claimables.dailySetBonusClaimed) return { ok: false, message: 'Daily bonus already claimed.' };
      this.state.claimables.dailySetBonusClaimed = true;
      this.state.wallet.credits += 30;
      this.addLog('System', 'Claimed Daily 3-Contract Set Bonus (+30 Cr).');
      this.emit();
      return { ok: true, message: 'Daily Set Bonus claimed (+30 Cr)!' };
    }
    if (this.state.claimables.weeklySetBonusClaimed) return { ok: false, message: 'Weekly bonus already claimed.' };
    this.state.claimables.weeklySetBonusClaimed = true;
    const weeklyContractCr = set[0]?.rewardCr ?? 2400;
    this.state.wallet.cacheKeys += 1;
    this.state.wallet.credits += weeklyContractCr;
    this.addLog('System', `Claimed Weekly 5-Contract Set Bonus (+1 Cache Key, +${weeklyContractCr} Cr).`);
    this.emit();
    return { ok: true, message: `Weekly Set Bonus: +1 Key & +${weeklyContractCr} Cr!` };
  }

  public rerollContractSet(kind: 'daily' | 'weekly', _instanceId?: string): ActionResult {
    const freeUsed = kind === 'daily' ? this.state.claimables.dailyRerollFreeUsed : this.state.claimables.weeklyRerollFreeUsed;
    const cost = freeUsed ? (kind === 'daily' ? 100 : 400) : 0;
    if (this.state.wallet.scrap < cost) return { ok: false, message: `Need ${cost} Scrap to reroll.` };
    this.state.wallet.scrap -= cost;
    if (kind === 'daily') this.state.claimables.dailyRerollFreeUsed = true;
    else this.state.claimables.weeklyRerollFreeUsed = true;

    this.state.claimables.contracts = this.state.claimables.contracts.map((c) => {
      if (c.kind !== kind || c.claimed) return c;
      return { ...c, progress: 0 };
    });
    this.addLog('System', `Rerolled ${kind} contracts (${cost === 0 ? 'Free 1st reroll' : `-${cost} Scrap`}).`);
    this.emit();
    return { ok: true, message: cost === 0 ? `Rerolled ${kind} set (Free)` : `Rerolled ${kind} set (-${cost} Scrap)` };
  }

  public claimOfflineRecap(): ActionResult {
    const r = this.state.claimables.offlineRecap;
    if (!r) return { ok: false };
    this.state.wallet.credits += r.credits;
    this.state.wallet.scrap += r.scrap;
    this.grantXp(r.xp);
    for (let i = 0; i < r.itemsFound; i++) {
      this.grantLootItem(generateGearItem({ level: this.state.account.level }), false, 'Away settle');
    }
    this.addLog('Away', `Collected ${r.awayMinutes}m Away haul: +${r.credits} Cr, +${r.scrap} Scrap, +${r.xp} XP.`);
    this.state.claimables.offlineRecap = null;
    this.emit();
    return { ok: true, message: 'Offline haul collected!' };
  }

  public claimWeeklyEarnings(): ActionResult {
    const cr = this.state.claimables.weeklyEarningsReadyCr;
    if (cr <= 0) return { ok: false };
    this.state.wallet.credits += cr;
    this.state.claimables.weeklyEarningsReadyCr = 0;
    this.addLog('Earnings', `Claimed Weekly Race earnings: +${cr} Cr`);
    this.emit();
    return { ok: true, message: `+${cr} Cr claimed!` };
  }

  // Gear, Loadout, Garage, Inventory
  public equipItem(itemId: string): ActionResult {
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Item not found.' };
    const prevDps = this.getComputedStats().dps;
    const h = this.state.hunters[this.state.activeHunterId];
    h.loadout[item.slot] = item.id;
    this.state.milestones.equippedCount += 1;
    const nextDps = this.getComputedStats().dps;
    const dpsDelta = Math.round(nextDps - prevDps);
    audio.playClick();
    this.emitFx({
      kind: 'equip',
      rarity: item.rarity,
      element: item.element,
      dpsDelta,
      message: item.name,
    });
    this.emit();
    const deltaStr = dpsDelta !== 0 ? ` (${dpsDelta > 0 ? '+' : ''}${dpsDelta} DPS)` : '';
    return { ok: true, message: `Equipped ${item.name}${deltaStr}` };
  }

  public unequipSlot(slot: GearSlot): ActionResult {
    delete this.state.hunters[this.state.activeHunterId].loadout[slot];
    this.emit();
    return { ok: true, message: `Unequipped ${slot}` };
  }

  public toggleLockItem(itemId: string): ActionResult {
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { ok: false };
    item.locked = !item.locked;
    if (item.locked) item.junk = false;
    this.emit();
    return { ok: true, message: item.locked ? 'Item locked' : 'Item unlocked' };
  }

  public toggleJunkItem(itemId: string): ActionResult {
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { ok: false };
    if (item.locked) return { ok: false, message: 'Unlock item before marking Junk.' };
    const equippedIds = new Set<string>();
    Object.values(this.state.hunters).forEach((h) => Object.values(h.loadout).forEach((id) => id && equippedIds.add(id)));
    if (equippedIds.has(item.id)) return { ok: false, message: 'Unequip item before marking Junk.' };
    item.junk = !item.junk;
    this.emit();
    return { ok: true, message: item.junk ? 'Tagged as Junk' : 'Junk tag cleared' };
  }

  public salvageAllJunk(): ActionResult<{ count: number; scrap: number }> {
    const equippedIds = new Set<string>();
    Object.values(this.state.hunters).forEach((h) => Object.values(h.loadout).forEach((id) => id && equippedIds.add(id)));
    let count = 0;
    let scrap = 0;
    let cores = 0;
    const salvageRank = this.state.account.cacheRankPerks.scrap ?? 0;
    const reclaimerRank = 0;
    this.state.inventory = this.state.inventory.filter((it) => {
      if (it.junk && !it.locked && !equippedIds.has(it.id)) {
        count += 1;
        scrap += Math.round(it.salvageScrap * (1 + salvageRank * 0.05 + reclaimerRank * 0.1));
        cores += this.computeLegendaryCoreMint(it);
        return false;
      }
      return true;
    });
    if (count === 0) return { ok: false, message: 'No items tagged as Junk.' };
    this.state.wallet.scrap += scrap;
    this.state.wallet.legendaryCores += cores;
    this.addLog('Salvage', `Salvaged ${count} Junk items (+${scrap} Scrap).`);
    this.emit();
    return { ok: true, message: `Salvaged ${count} Junk (+${scrap} Scrap)`, data: { count, scrap } };
  }

  public sellAllJunk(): ActionResult<{ count: number; credits: number }> {
    const equippedIds = new Set<string>();
    Object.values(this.state.hunters).forEach((h) => Object.values(h.loadout).forEach((id) => id && equippedIds.add(id)));
    let count = 0;
    let credits = 0;
    this.state.inventory = this.state.inventory.filter((it) => {
      if (it.junk && !it.locked && !equippedIds.has(it.id)) {
        count += 1;
        credits += Math.max(10, Math.round(it.valueCr * 0.4));
        return false;
      }
      return true;
    });
    if (count === 0) return { ok: false, message: 'No items tagged as Junk.' };
    this.state.wallet.credits += credits;
    this.addLog('Market', `Sold ${count} Junk items to Marla Quill (+${credits} Cr).`);
    this.emit();
    return { ok: true, message: `Sold ${count} Junk (+${credits} Cr)`, data: { count, credits } };
  }

  public saveInvPreset(preset: Omit<SavedInvPreset, 'id'>): ActionResult {
    if (this.state.savedInvPresets.length >= 6) {
      this.state.savedInvPresets.shift();
    }
    this.state.savedInvPresets.push({ ...preset, id: uid('invp') });
    this.emit();
    return { ok: true, message: `Saved filter preset "${preset.name}"` };
  }

  public deleteInvPreset(presetId: string): ActionResult {
    this.state.savedInvPresets = this.state.savedInvPresets.filter((p) => p.id !== presetId);
    this.emit();
    return { ok: true, message: 'Filter preset removed' };
  }

  private computeLegendaryCoreMint(item: GearItem): number {
    if (item.rarity !== 'legendary') return 0;
    let cores = 1;
    if (item.level >= 25) cores += 1;
    if (item.level >= 50) cores += 1;
    if (item.legendaryEffect) cores += 1;
    return Math.min(4, cores);
  }

  public salvageItem(itemId: string): ActionResult {
    const idx = this.state.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return { ok: false, message: 'Item not found.' };
    const item = this.state.inventory[idx];
    if (item.locked) return { ok: false, message: 'Unlock item before salvaging.' };
    Object.values(this.state.hunters).forEach((h) => {
      if (h.loadout[item.slot] === item.id) delete h.loadout[item.slot];
    });
    this.state.inventory.splice(idx, 1);
    this.state.recentDrops = this.state.recentDrops.filter((d) => d.id !== item.id);
    if (this.state.run.majorLootReveal?.id === item.id) this.state.run.majorLootReveal = null;

    const salvageRank = this.state.account.cacheRankPerks.salvage_yield ?? 0;
    const scrap = Math.round(item.salvageScrap * (1 + salvageRank * 0.05));
    const coresMinted = this.computeLegendaryCoreMint(item);
    this.state.wallet.scrap += scrap;
    this.state.wallet.legendaryCores += coresMinted;
    this.addLog('Salvage', `Salvaged ${item.name}: +${scrap} Scrap${coresMinted > 0 ? `, +${coresMinted} Core(s)` : ''}.`, item.rarity);
    this.emit();
    return { ok: true, message: `Salvaged for +${scrap} Scrap${coresMinted > 0 ? ` + ${coresMinted} Core` : ''}` };
  }

  public bulkSalvage(maxRarity: Rarity): ActionResult<{ count: number; scrap: number }> {
    const maxIdx = RARITY_ORDER.indexOf(maxRarity);
    const equippedIds = new Set<string>();
    Object.values(this.state.hunters).forEach((h) => {
      Object.values(h.loadout).forEach((id) => id && equippedIds.add(id));
    });

    const salvageRank = this.state.account.cacheRankPerks.scrap ?? 0;
    const reclaimerRank = 0;
    const mult = 1 + salvageRank * 0.05 + reclaimerRank * 0.1;

    let count = 0;
    let scrap = 0;
    let cores = 0;
    this.state.inventory = this.state.inventory.filter((it) => {
      if (it.locked || equippedIds.has(it.id)) return true;
      if (RARITY_ORDER.indexOf(it.rarity) <= maxIdx) {
        count += 1;
        scrap += Math.round(it.salvageScrap * mult);
        cores += this.computeLegendaryCoreMint(it);
        return false;
      }
      return true;
    });

    this.state.wallet.scrap += scrap;
    this.state.wallet.legendaryCores += cores;
    if (count > 0) this.addLog('Salvage', `Bulk salvaged ${count} items (+${scrap} Scrap).`);
    this.emit();
    return { ok: true, message: `Salvaged ${count} items (+${scrap} Scrap)`, data: { count, scrap } };
  }

  public reforgeItem(itemId: string, _affixId?: string): ActionResult<GearItem> {
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { ok: false };
    // Reforge: 3x salvage value in scrap (+2 legendary cores on Legendaries)
    const scrapCost = item.salvageScrap * 3;
    const coreCost = item.rarity === 'legendary' ? 2 : 0;
    if (this.state.wallet.scrap < scrapCost) {
      return { ok: false, message: `Reforge requires ${scrapCost} Scrap (3x salvage).` };
    }
    if (this.state.wallet.legendaryCores < coreCost) {
      return { ok: false, message: `Legendary Reforge requires 2 Legendary Cores + ${scrapCost} Scrap.` };
    }
    this.state.wallet.scrap -= scrapCost;
    this.state.wallet.legendaryCores -= coreCost;
    item.stats.power = Math.round(item.stats.power * (1.03 + Math.random() * 0.08));
    if (item.stats.damage) item.stats.damage = Math.round(item.stats.damage * 1.06);
    item.rollQuality = Math.min(100, item.rollQuality + 6);
    const reforgeRng = createSeededRng((Date.now() ^ hashStringSeed(item.id)) >>> 0);
    const nextAffixes = rollTieredAffixes(reforgeRng, item.rarity, Math.max(1, item.affixes.length), item.rollQuality);
    item.affixRolls = nextAffixes;
    item.affixes = nextAffixes.map((a) => a.label);
    const isWeapon = item.slot === 'primary' || item.slot === 'secondary' || item.slot === 'heavy';
    if (isWeapon && !item.quirk && RARITY_ORDER.indexOf(item.rarity) >= 2) {
      item.quirk = rollWeaponQuirk(reforgeRng, item.rarity, true);
    }
    audio.playCraftHammer();
    this.addLog('Craft', `Reforged ${item.name} (-${scrapCost} Scrap${coreCost > 0 ? ', -2 Cores' : ''}).`, item.rarity);
    this.emit();
    return { ok: true, message: `Reforged ${item.name}!`, data: item };
  }

  /** OD-10: Shield recalibration is strictly a timed bench job (no instant op). */
  public recalibrateShield(itemId: string, targetBehavior?: ShieldBehavior): ActionResult<GearItem> {
    const item = this.state.inventory.find((i) => i.id === itemId && i.slot === 'shield');
    if (!item) return { ok: false, message: 'Shield not found.' };
    const pool = item.rarity === 'legendary' ? LEGENDARY_SHIELD_BEHAVIORS : SHIELD_BEHAVIORS;
    const next = targetBehavior && pool.includes(targetBehavior)
      ? targetBehavior
      : pool[(pool.indexOf(item.shieldBehavior ?? 'Standard') + 1) % pool.length];
    const res = this.queueShieldRecalBench(itemId, next);
    return { ...res, data: item };
  }

  public savePreset(presetId: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const p = h.presets.find((x) => x.id === presetId);
    if (!p) return { ok: false };
    p.slots = { ...h.loadout };
    h.activePresetId = p.id;
    this.emit();
    return { ok: true, message: `Saved preset "${p.name}"` };
  }

  public loadPreset(presetId: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const p = h.presets.find((x) => x.id === presetId);
    if (!p) return { ok: false };
    h.loadout = { ...p.slots };
    h.activePresetId = p.id;
    this.emit();
    return { ok: true, message: `Loaded preset "${p.name}"` };
  }

  public createPreset(name: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (h.presets.length >= 5) return { ok: false, message: 'Max 5 saved build presets per hunter.' };
    const clean = name.trim().slice(0, 20) || `Preset ${h.presets.length + 1}`;
    const p = { id: uid('pre'), name: clean, slots: { ...h.loadout } };
    h.presets.push(p);
    h.activePresetId = p.id;
    this.emit();
    return { ok: true, message: `Created preset "${clean}"` };
  }

  public renamePreset(presetId: string, name: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const p = h.presets.find((x) => x.id === presetId);
    if (!p) return { ok: false };
    const clean = name.trim().slice(0, 20);
    if (!clean) return { ok: false, message: 'Enter a preset name.' };
    p.name = clean;
    this.emit();
    return { ok: true, message: `Renamed preset to "${clean}"` };
  }

  public deletePreset(presetId: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (h.presets.length <= 1) return { ok: false, message: 'Keep at least 1 preset.' };
    h.presets = h.presets.filter((x) => x.id !== presetId);
    if (h.activePresetId === presetId) h.activePresetId = h.presets[0].id;
    this.emit();
    return { ok: true, message: 'Preset deleted' };
  }

  public equipVehicle(vehicleId: string | null): ActionResult {
    this.state.equippedVehicleId = vehicleId;
    this.emit();
    return { ok: true, message: vehicleId ? 'Vehicle deployed' : 'Traveling on foot' };
  }

  /** OD-10: Single profile-level vehicle fuel tank (+100 units per Generic Fuel Cell). */
  public refuelVehicle(vehicleId: string): ActionResult {
    const v = this.state.vehicles.find((x) => x.id === vehicleId);
    const fuel = this.state.stacks.find((s) => (s.id === 'GenericFuelCell' || s.id === 'FuelCell') && s.qty >= 1);
    if (!v) return { ok: false };
    if (!fuel) return { ok: false, message: 'No Fuel Cells — buy Generic Fuel Cell at Vendor (40 Cr).' };
    fuel.qty -= 1;
    const gain = fuel.id === 'FuelCell' ? Math.round(100 * (fuel.quality / 100)) : 100;
    this.state.wallet.vehicleFuel = Math.min(this.state.wallet.vehicleFuelMax, this.state.wallet.vehicleFuel + gain);
    this.state.vehicles.forEach((veh) => {
      veh.fuel = Math.min(veh.maxFuel, this.state.wallet.vehicleFuel);
    });
    this.emit();
    return { ok: true, message: `Loaded +${gain}u into profile tank (${this.state.wallet.vehicleFuel}/${this.state.wallet.vehicleFuelMax}u)` };
  }

  /** OD-10: Self-repair is strictly a timed bench job (instant patch-kit repair retired). */
  public repairVehicleSelf(vehicleId: string): ActionResult {
    return this.queueVehicleRepairBench(vehicleId);
  }

  public queueVehicleRepairBench(vehicleId: string): ActionResult {
    const selfJobs = this.state.craft.jobs.filter((j) => j.kind !== 'craft' && j.status !== 'ready');
    if (selfJobs.length >= 3) return { ok: false, message: 'Max 3 concurrent service jobs.' };
    const v = this.state.vehicles.find((x) => x.id === vehicleId);
    if (!v) return { ok: false };
    const kit = this.state.stacks.find((s) => s.id === 'PatchKit' && s.qty >= 1);
    if (!kit) return { ok: false, message: 'Need 1 Patch Kit to queue timed bench repair.' };
    kit.qty -= 1;
    this.state.craft.jobs.push({
      id: uid('job'),
      recipeId: 'repair_veh',
      name: `Repair ${v.name}`,
      kind: 'repair',
      unitsTotal: 1,
      unitsDone: 0,
      secPerUnit: 9,
      elapsedSec: 0,
      quality: 100,
      targetId: v.id,
      kitsApplied: 1,
      restoreLabel: '+100% Condition',
      status: this.state.run.activeMode === 'craft' && this.state.run.running ? 'queued' : 'paused',
    });
    if (this.state.run.activeMode === 'craft' && this.state.run.running) {
      this.syncCraftRunningJobs();
    }
    this.emit();
    return { ok: true, message: `Queued repair for ${v.name}` };
  }

  public queueShieldRecalBench(itemId: string, targetBehavior: ShieldBehavior): ActionResult {
    const selfJobs = this.state.craft.jobs.filter((j) => j.kind !== 'craft' && j.status !== 'ready');
    if (selfJobs.length >= 3) return { ok: false, message: 'Max 3 concurrent service jobs.' };
    const item = this.state.inventory.find((i) => i.id === itemId && i.slot === 'shield');
    if (!item) return { ok: false, message: 'Shield not found.' };
    if (item.rarity === 'legendary' && targetBehavior === 'Standard') {
      return { ok: false, message: 'Legendary shields cannot roll Standard.' };
    }
    const core = this.state.stacks.find((s) => s.id === 'stk_calcore');
    if (!core || core.qty < 1) return { ok: false, message: 'Need 1 Calibration Core.' };
    core.qty -= 1;
    this.state.craft.jobs.push({
      id: uid('job'),
      recipeId: 'recal_shield',
      name: `Recalibrate ${item.name}`,
      kind: 'shieldTech',
      unitsTotal: 1,
      unitsDone: 0,
      secPerUnit: 12,
      elapsedSec: 0,
      quality: 100,
      targetId: item.id,
      fromBehavior: item.shieldBehavior ?? 'Standard',
      targetBehavior,
      kitsApplied: 1,
      restoreLabel: `${item.shieldBehavior ?? 'Standard'} -> ${targetBehavior}`,
      status: this.state.run.activeMode === 'craft' && this.state.run.running ? 'queued' : 'paused',
    });
    if (this.state.run.activeMode === 'craft' && this.state.run.running) {
      this.syncCraftRunningJobs();
    }
    this.emit();
    return { ok: true, message: `Queued Shield Tech recalibration -> ${targetBehavior}` };
  }

  // Craft Workshop (1 running + 5 queued; wide: 3 running / 15 queued; expanded by Foundry Queue meta-perk)
  public queueCraftRecipe(recipeId: string, units: number): ActionResult {
    const isWide = this.state.craft.benchTimeBankSec > 0;
    const { maxRunning, maxTotal } = this.getBenchQueueLimits();
    const activeCount = this.state.craft.jobs.filter((j) => j.status !== 'ready').length;
    if (activeCount >= maxTotal) {
      return { ok: false, message: `Bench queue full (${maxRunning} running / ${maxTotal - maxRunning} queued).` };
    }
    const r = CRAFT_RECIPES.find((x) => x.id === recipeId);
    if (!r) return { ok: false };
    if (this.state.account.level < r.unlockLevel) {
      return { ok: false, message: `Requires Account Lv.${r.unlockLevel}.` };
    }
    const qty = Math.max(1, Math.min(10, units));
    const totalScrap = r.scrapCost * qty;
    const totalCr = r.crCost * qty;
    const totalEss = (r.essenceCost ?? 0) * qty;
    const totalMat = r.materialReq ? r.materialReq.qty * qty : 0;

    if (this.state.wallet.scrap < totalScrap || this.state.wallet.credits < totalCr) {
      return { ok: false, message: `Need ${totalScrap} Scrap & ${totalCr} Cr.` };
    }
    if (totalEss > 0) {
      const ess = this.state.stacks.find((s) => s.id === 'stk_essence');
      if (!ess || ess.qty < totalEss) return { ok: false, message: `Need ${totalEss} Amber Spark Essence.` };
    }
    if (r.materialReq && totalMat > 0) {
      const mat = this.state.stacks.find((s) => s.id === r.materialReq!.stackId);
      if (!mat || mat.qty < totalMat) {
        return { ok: false, message: `Need ${totalMat}x ${r.materialReq.name} (refine or loot in Roam/Boss).` };
      }
      mat.qty -= totalMat;
    }
    if (totalEss > 0) {
      const ess = this.state.stacks.find((s) => s.id === 'stk_essence');
      if (ess) ess.qty -= totalEss;
    }
    this.state.wallet.scrap -= totalScrap;
    this.state.wallet.credits -= totalCr;
    this.state.craft.jobs.push({
      id: uid('job'),
      recipeId: r.id,
      name: r.name,
      kind: 'craft',
      unitsTotal: qty,
      unitsDone: 0,
      secPerUnit: r.secPerUnit,
      elapsedSec: 0,
      quality: 100,
      status: 'queued',
    });
    this.state.craft.lastCrafted = { recipeId: r.id, units: qty };
    this.state.milestones.craftQueuedCount += 1;

    const alreadyCrafting = this.state.run.running && this.state.run.activeMode === 'craft';
    if (!alreadyCrafting) {
      this.startMode('craft');
      return { ok: true, message: `Forging ${r.name} x${qty} on Bench${isWide ? ' (Wide)' : ''}` };
    }
    this.syncCraftRunningJobs();
    this.emit();
    return { ok: true, message: `Queued ${r.name} x${qty}${isWide ? ' (Wide Bench)' : ''}` };
  }

  public repeatLastCraft(): ActionResult {
    const last = this.state.craft.lastCrafted;
    if (!last) return { ok: false, message: 'No previous craft recorded.' };
    return this.queueCraftRecipe(last.recipeId, last.units);
  }

  public moveCraftJob(jobId: string, dir: -1 | 1): ActionResult {
    const idx = this.state.craft.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return { ok: false };
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= this.state.craft.jobs.length) return { ok: false };
    const arr = this.state.craft.jobs;
    if (arr[idx].status === 'ready' || arr[nextIdx].status === 'ready') return { ok: false };
    [arr[idx], arr[nextIdx]] = [arr[nextIdx], arr[idx]];
    this.syncCraftRunningJobs();
    this.emit();
    return { ok: true };
  }

  public toggleFavoriteRecipe(recipeId: string): ActionResult {
    const favs = this.state.craft.favoriteRecipeIds ?? [];
    if (favs.includes(recipeId)) {
      this.state.craft.favoriteRecipeIds = favs.filter((x) => x !== recipeId);
      this.emit();
      return { ok: true, message: 'Recipe unpinned' };
    }
    if (favs.length >= 5) {
      return { ok: false, message: 'Max 5 pinned recipes — unpin one first.' };
    }
    this.state.craft.favoriteRecipeIds = [recipeId, ...favs];
    this.emit();
    return { ok: true, message: 'Recipe pinned to Workshop top' };
  }

  public toggleLegacyRecipes(): ActionResult {
    this.state.craft.showLegacyRecipes = !this.state.craft.showLegacyRecipes;
    this.emit();
    return { ok: true };
  }

  public cancelCraftJob(jobId: string): ActionResult {
    const idx = this.state.craft.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return { ok: false };
    const job = this.state.craft.jobs[idx];
    let refundNote = '';
    if (job.kind === 'repair' && job.unitsDone === 0) {
      this.addStackQty('stk_patchkit', job.kitsApplied ?? 1);
      refundNote = ' — unapplied kits refunded.';
    } else if (job.kind === 'shieldTech' && job.unitsDone === 0) {
      this.addStackQty('stk_calcore', job.kitsApplied ?? 1);
      refundNote = ' — unapplied cores refunded.';
    } else if (job.kind === 'craft') {
      const rem = Math.max(0, job.unitsTotal - job.unitsDone);
      const r = CRAFT_RECIPES.find((x) => x.id === job.recipeId);
      if (r && rem > 0) {
        this.state.wallet.scrap += r.scrapCost * rem;
        this.state.wallet.credits += r.crCost * rem;
        if (r.essenceCost) this.addStackQty('stk_essence', r.essenceCost * rem);
        if (r.materialReq) this.addStackQty(r.materialReq.stackId, r.materialReq.qty * rem);
        refundNote = ` — refunded ${rem} uncrafted unit(s).`;
      }
    }
    this.state.craft.jobs.splice(idx, 1);
    this.syncCraftRunningJobs();
    this.emit();
    return {
      ok: true,
      message: `${job.name} canceled${refundNote}`,
    };
  }

  public workServiceJob(jobId: string): ActionResult {
    const idx = this.state.craft.jobs.findIndex((j) => j.id === jobId);
    if (idx === -1) return { ok: false };
    const job = this.state.craft.jobs[idx];
    this.state.craft.jobs.forEach((j) => {
      if (j.status === 'running') j.status = 'queued';
    });
    this.state.craft.jobs.splice(idx, 1);
    job.status = 'running';
    this.state.craft.jobs.unshift(job);
    return this.startMode('craft');
  }

  public workBenchInstead(): ActionResult {
    const craftIdx = this.state.craft.jobs.findIndex((j) => j.kind === 'craft' && j.status !== 'ready');
    if (craftIdx !== -1) {
      const [cj] = this.state.craft.jobs.splice(craftIdx, 1);
      this.state.craft.jobs.forEach((j) => {
        if (j.status === 'running') j.status = 'queued';
      });
      cj.status = 'running';
      this.state.craft.jobs.unshift(cj);
    }
    return this.startMode('craft');
  }

  /** OD-10: Fixer Overclock instantly completes the in-progress unit on every active bench; refuses if none running. */
  public triggerFixerOverclock(): ActionResult {
    if (this.state.craft.fixerOverclockPct < 100 && this.state.activeHunterId !== 'doc') {
      return { ok: false, message: 'Charge Overclock to 100% or field Doc Sutter (Fixer).' };
    }
    const running = this.state.craft.jobs.filter((j) => j.status === 'running');
    if (running.length === 0) {
      return { ok: false, message: 'No active workshop unit running to Overclock.' };
    }
    this.state.craft.fixerOverclockPct = 0;
    let completedUnits = 0;
    running.forEach((j) => {
      j.unitsDone = Math.min(j.unitsTotal, j.unitsDone + 1);
      j.elapsedSec = 0;
      completedUnits += 1;
      if (j.unitsDone >= j.unitsTotal) {
        j.status = 'ready';
      }
    });
    this.syncCraftRunningJobs();
    audio.playActionSkill();
    this.emitFx({ kind: 'craft' });
    this.emit();
    return { ok: true, message: `Fixer Overclock completed ${completedUnits} active bench unit(s) instantly!` };
  }

  public bankAdBenchTime(_adUnitId?: string): ActionResult {
    if (this.state.craft.benchTimeBankSec >= 86400) {
      return { ok: false, message: 'Bench Bank at 24h cap.' };
    }
    this.state.craft.benchTimeBankSec = Math.min(86400, this.state.craft.benchTimeBankSec + 3600);
    this.addLog('Craft', 'Banked +1h Bench Time (Wide 3-running / 15-queued mode active).');
    this.emit();
    return { ok: true, message: '+1h Banked! Wide Bench (3/15) unlocked.' };
  }

  public claimReadyCraftJobs(): ActionResult {
    const ready = this.state.craft.jobs.filter((j) => j.status === 'ready');
    if (ready.length === 0) return { ok: false, message: 'No ready jobs.' };
    ready.forEach((j) => {
      if (j.kind === 'repair' && j.targetId) {
        const v = this.state.vehicles.find((x) => x.id === j.targetId);
        if (v) v.condition = 100;
        this.state.lifetime.servicesDone += 1;
      } else if (j.kind === 'shieldTech' && j.targetId && j.targetBehavior) {
        const sh = this.state.inventory.find((x) => x.id === j.targetId);
        if (sh) sh.shieldBehavior = j.targetBehavior;
        this.state.lifetime.servicesDone += 1;
      } else {
        const r = CRAFT_RECIPES.find((x) => x.id === j.recipeId);
        if (r?.resultKind === 'gear') {
          for (let i = 0; i < j.unitsTotal; i++) {
            this.grantLootItem(
              generateGearItem({
                level: this.state.account.level,
                slot: r.resultSlot,
                rarity: Math.random() < 0.28 ? 'epic' : 'rare',
                nameOverride: r.name,
                source: 'cache',
              }),
              false,
            );
          }
        } else if (r?.resultKind === 'skin' && r.resultSkinId) {
          if (!this.state.ownedSkins.includes(r.resultSkinId)) this.state.ownedSkins.push(r.resultSkinId);
        } else if (r?.resultKind === 'tint') {
          this.addStackQty('Chromaweave', j.unitsTotal);
        } else if (r?.resultStackId) {
          const mult = r.category === 'Batch' ? 5 : 1;
          this.addStackQty(r.resultStackId, j.unitsTotal * mult);
        }
      }
      this.state.lifetime.itemsCrafted += j.unitsTotal;
    });
    this.state.craft.jobs = this.state.craft.jobs.filter((j) => j.status !== 'ready');
    audio.playLootChime(false);
    this.emit();
    return { ok: true, message: `Claimed ${ready.length} workshop job(s)!` };
  }

  // Market, Marla Quill Vendor, Boards, Rep
  public buyMarketListing(listingId: string): ActionResult {
    if (this.state.account.isGuest) {
      return { ok: false, requiresAuth: true, message: 'Sign in to buy from Player Market.' };
    }
    const idx = this.state.market.listings.findIndex((l) => l.id === listingId);
    if (idx === -1) return { ok: false, message: 'Listing no longer available.' };
    const l = this.state.market.listings[idx];
    const total = l.unitPriceCr * l.qty;
    if (this.state.wallet.credits < total) return { ok: false, message: 'Insufficient Credits.' };

    this.state.wallet.credits -= total;
    if (l.gearData) this.grantLootItem(l.gearData, false);
    else if (l.category === 'scrap') this.state.wallet.scrap += l.qty;
    else if (l.category === 'cores') this.state.wallet.legendaryCores += l.qty;
    else if (l.category === 'skins' && l.skinId) {
      if (!this.state.ownedSkins.includes(l.skinId)) this.state.ownedSkins.push(l.skinId);
    } else if (l.stackId) this.addStackQty(l.stackId, l.qty);

    this.state.market.listings.splice(idx, 1);
    this.state.lifetime.tradesCompleted += 1;
    this.state.milestones.marketActionCount += 1;
    this.liveBackend.publishMarketEvent({
      kind: 'buy',
      handle: this.state.account.handle,
      itemName: l.itemName,
      rarity: l.rarity,
      priceCr: total,
    });
    this.state.market.history.unshift({ id: uid('tr'), ts: Date.now(), side: 'buy', itemName: l.itemName, priceCr: total, counterparty: l.seller });
    this.addLog('Market', `Bought ${l.itemName} for ${total} Cr (5% fee destroyed).`);
    this.emit();
    return { ok: true, message: `Purchased ${l.itemName}` };
  }

  public listItemOnMarket(itemId: string, priceCr: number): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to list items on Market.' };
    const idx = this.state.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return { ok: false, message: 'Item not found.' };
    const item = this.state.inventory[idx];
    if (item.locked) return { ok: false, message: 'Unlock item first.' };
    const price = Math.max(50, Math.round(priceCr));
    const fee = Math.max(5, Math.round(price * 0.05));
    const depositScrap = 25;
    if (this.state.wallet.credits < fee) return { ok: false, message: `Need ${fee} Cr for 5% listing fee.` };
    if (this.state.wallet.scrap < depositScrap) return { ok: false, message: 'Need 25 Scrap listing deposit.' };

    this.state.wallet.credits -= fee;
    this.state.wallet.scrap -= depositScrap;
    this.state.inventory.splice(idx, 1);
    this.state.milestones.marketActionCount += 1;
    this.liveBackend.publishMarketEvent({
      kind: 'list',
      handle: this.state.account.handle,
      itemName: item.name,
      rarity: item.rarity,
      priceCr: price,
    });
    this.state.market.listings.unshift({
      id: uid('mkt'),
      seller: `@${this.state.account.handle}`,
      category: 'gear',
      itemName: item.name,
      rarity: item.rarity,
      element: item.element,
      manufacturer: item.manufacturer,
      qty: 1,
      unitPriceCr: price,
      gearData: item,
      isMine: true,
      depositScrap,
      createdAt: Date.now(),
    });
    this.addLog('Market', `Listed ${item.name} (-${fee} Cr fee, 25 Scrap deposit).`);
    this.emit();
    return { ok: true, message: `Listed ${item.name} (-${fee} Cr, 25 Scrap dep)` };
  }

  public listStackOnMarket(stackId: string, qty: number, priceCr: number): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to list stacks.' };
    const stk = this.state.stacks.find((s) => s.id === stackId);
    const q = Math.max(1, Math.min(stk?.qty ?? 0, Math.floor(qty)));
    if (!stk || q <= 0) return { ok: false, message: 'Not enough quantity.' };
    const unitPrice = Math.max(20, Math.round(priceCr));
    const fee = Math.max(5, Math.round(unitPrice * q * 0.05));
    if (this.state.wallet.credits < fee) return { ok: false, message: `Need ${fee} Cr for 5% fee.` };
    if (this.state.wallet.scrap < 25) return { ok: false, message: 'Need 25 Scrap listing deposit.' };
    this.state.wallet.credits -= fee;
    this.state.wallet.scrap -= 25;
    stk.qty -= q;
    const cat = stk.category === 'consumable' ? 'consumables' : stk.category === 'essence' ? 'essences' : 'materials';
    this.state.market.listings.unshift({
      id: uid('mkt'),
      seller: `@${this.state.account.handle}`,
      category: cat,
      itemName: `${stk.name} (x${q})`,
      rarity: stk.category === 'essence' ? 'rare' : 'uncommon',
      qty: q,
      unitPriceCr: unitPrice,
      stackId: stk.id,
      isMine: true,
      depositScrap: 25,
      createdAt: Date.now(),
    });
    this.emit();
    return { ok: true, message: `Listed ${stk.name} x${q}` };
  }

  public listScrapOnMarket(qty: number, priceCr: number): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to list Scrap on Market.' };
    const owned = Math.floor(this.state.wallet.scrap);
    const q = Math.max(1, Math.min(owned, Math.floor(qty)));
    if (owned < 1 || q <= 0) return { ok: false, message: 'No Scrap available to list.' };
    const unitPrice = Math.max(1, Math.round(priceCr));
    const totalPrice = unitPrice * q;
    const fee = Math.max(5, Math.round(totalPrice * 0.05));
    if (this.state.wallet.credits < fee) return { ok: false, message: `Need ${fee} Cr for 5% listing fee.` };
    this.state.wallet.credits -= fee;
    this.state.wallet.scrap -= q;
    this.state.milestones.marketActionCount += 1;
    this.liveBackend.publishMarketEvent({
      kind: 'list',
      handle: this.state.account.handle,
      itemName: `Scrap (x${q})`,
      rarity: 'common',
      priceCr: totalPrice,
    });
    this.state.market.listings.unshift({
      id: uid('mkt'),
      seller: `@${this.state.account.handle}`,
      category: 'scrap',
      itemName: `Scrap (x${q})`,
      rarity: 'common',
      qty: q,
      unitPriceCr: unitPrice,
      isMine: true,
      depositScrap: 0,
      createdAt: Date.now(),
    });
    this.addLog('Market', `Listed Scrap (x${q}) @ ${unitPrice} Cr/u (-${fee} Cr fee).`);
    this.emit();
    return { ok: true, message: `Listed Scrap x${q} (-${fee} Cr fee)` };
  }

  public listCoreOnMarket(qty: number, priceCr: number): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to list Cores.' };
    const q = Math.max(1, Math.min(this.state.wallet.legendaryCores, Math.floor(qty)));
    if (q <= 0) return { ok: false, message: 'No Legendary Cores available.' };
    const unitPrice = Math.max(200, Math.round(priceCr));
    const fee = Math.max(10, Math.round(unitPrice * q * 0.05));
    if (this.state.wallet.credits < fee) return { ok: false, message: `Need ${fee} Cr for 5% fee.` };
    if (this.state.wallet.scrap < 25) return { ok: false, message: 'Need 25 Scrap listing deposit.' };
    this.state.wallet.credits -= fee;
    this.state.wallet.scrap -= 25;
    this.state.wallet.legendaryCores -= q;
    this.state.market.listings.unshift({
      id: uid('mkt'),
      seller: `@${this.state.account.handle}`,
      category: 'cores',
      itemName: `Legendary Core (x${q})`,
      rarity: 'legendary',
      qty: q,
      unitPriceCr: unitPrice,
      isMine: true,
      depositScrap: 25,
      createdAt: Date.now(),
    });
    this.emit();
    return { ok: true, message: `Listed Legendary Core x${q}` };
  }

  public listSkinOnMarket(skinId: string, priceCr: number): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to list Skins.' };
    const skin = COSMETIC_SKINS.find((s) => s.id === skinId && !s.isStandard);
    if (!skin || !this.state.ownedSkins.includes(skinId)) return { ok: false, message: 'Owned tradeable skin not found.' };
    const price = Math.max(250, Math.round(priceCr));
    const fee = Math.max(10, Math.round(price * 0.05));
    if (this.state.wallet.credits < fee) return { ok: false, message: `Need ${fee} Cr for 5% fee.` };
    if (this.state.wallet.scrap < 25) return { ok: false, message: 'Need 25 Scrap listing deposit.' };
    this.state.wallet.credits -= fee;
    this.state.wallet.scrap -= 25;
    this.state.ownedSkins = this.state.ownedSkins.filter((id) => id !== skinId);
    Object.values(this.state.hunters).forEach((h) => {
      if (h.equippedSkinId === skinId) h.equippedSkinId = `std_${h.id}`;
    });
    this.state.market.listings.unshift({
      id: uid('mkt'),
      seller: `@${this.state.account.handle}`,
      category: 'skins',
      itemName: skin.name,
      rarity: 'epic',
      qty: 1,
      unitPriceCr: price,
      skinId: skin.id,
      isMine: true,
      depositScrap: 25,
      createdAt: Date.now(),
    });
    this.emit();
    return { ok: true, message: `Listed skin ${skin.name}` };
  }

  public cancelMyListing(listingId: string): ActionResult {
    const idx = this.state.market.listings.findIndex((l) => l.id === listingId && l.isMine);
    if (idx === -1) return { ok: false };
    const l = this.state.market.listings[idx];
    if (l.gearData) {
      this.state.inventory.unshift(l.gearData);
      this.state.market.lastCanceledListing = { kind: 'gear', itemName: l.itemName, priceCr: l.unitPriceCr, qty: 1, itemId: l.gearData.id };
    } else if (l.category === 'scrap') {
      this.state.wallet.scrap += l.qty;
      this.state.market.lastCanceledListing = { kind: 'scrap', itemName: l.itemName, priceCr: l.unitPriceCr, qty: l.qty };
    } else if (l.category === 'cores') {
      this.state.wallet.legendaryCores += l.qty;
      this.state.market.lastCanceledListing = { kind: 'core', itemName: l.itemName, priceCr: l.unitPriceCr, qty: l.qty };
    } else if (l.category === 'skins' && l.skinId) {
      this.state.ownedSkins.push(l.skinId);
      this.state.market.lastCanceledListing = { kind: 'skin', itemName: l.itemName, priceCr: l.unitPriceCr, qty: 1, skinId: l.skinId };
    } else if (l.stackId) {
      this.addStackQty(l.stackId, l.qty);
      this.state.market.lastCanceledListing = { kind: 'stack', itemName: l.itemName, priceCr: l.unitPriceCr, qty: l.qty, stackId: l.stackId };
    }
    this.state.market.listings.splice(idx, 1);
    this.emit();
    return { ok: true, message: l.category === 'scrap' ? `Canceled Scrap listing (+${l.qty} Scrap returned)` : 'Listing canceled (25 Scrap deposit burned)' };
  }

  public relistLastCanceled(): ActionResult {
    const last = this.state.market.lastCanceledListing;
    if (!last) return { ok: false, message: 'No recent canceled listing to relist.' };
    if (last.kind === 'gear' && last.itemId) return this.listItemOnMarket(last.itemId, last.priceCr);
    if (last.kind === 'stack' && last.stackId) return this.listStackOnMarket(last.stackId, last.qty, last.priceCr);
    if (last.kind === 'scrap') return this.listScrapOnMarket(last.qty, last.priceCr);
    if (last.kind === 'core') return this.listCoreOnMarket(last.qty, last.priceCr);
    if (last.kind === 'skin' && last.skinId) return this.listSkinOnMarket(last.skinId, last.priceCr);
    return { ok: false, message: 'Item no longer available to relist.' };
  }

  public toggleWatchlist(term: string): ActionResult {
    const clean = term.trim();
    if (!clean) return { ok: false };
    const list = this.state.market.watchlist ?? [];
    if (list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      this.state.market.watchlist = list.filter((x) => x.toLowerCase() !== clean.toLowerCase());
      this.emit();
      return { ok: true, message: `Removed "${clean}" from Watchlist` };
    }
    this.state.market.watchlist = [clean, ...list].slice(0, 10);
    this.emit();
    return { ok: true, message: `Added "${clean}" to Watchlist` };
  }

  public setVendorBuyCap(stackId: string, cap: number): ActionResult {
    this.state.market.vendorBuyCaps[stackId] = Math.max(1, Math.min(50, Math.floor(cap)));
    this.emit();
    return { ok: true };
  }

  public buyVendorToCap(stackId: string): ActionResult {
    const st = VENDOR_STAPLES.find((v) => v.stackId === stackId);
    if (!st) return { ok: false };
    const cap = this.state.market.vendorBuyCaps[stackId] ?? 10;
    const owned = this.state.stacks.find((s) => s.id === stackId)?.qty ?? 0;
    const needed = cap - owned;
    if (needed <= 0) return { ok: false, message: `${st.name} already at cap (${owned}/${cap}).` };
    const cost = st.priceCr * needed;
    if (this.state.wallet.credits < cost) return { ok: false, message: `Need ${cost.toLocaleString()} Cr to top up ${needed}x.` };
    this.state.wallet.credits -= cost;
    this.addStackQty(stackId, needed);
    audio.playClick();
    this.emit();
    return { ok: true, message: `Topped up ${st.name} +${needed} (to ${cap})` };
  }

  public buyVendorStaple(stackId: string, qty: number): ActionResult {
    const st = VENDOR_STAPLES.find((v) => v.stackId === stackId);
    if (!st) return { ok: false };
    const q = Math.max(1, Math.min(25, Math.floor(qty)));
    const cost = st.priceCr * q;
    if (this.state.wallet.credits < cost) return { ok: false, message: 'Not enough Credits.' };
    this.state.wallet.credits -= cost;
    this.addStackQty(stackId, q);
    audio.playClick();
    this.emit();
    return { ok: true, message: `Bought ${st.name} x${q} from Marla Quill` };
  }

  public buyVendorDaily(): ActionResult {
    // Item of the Day (-25% off 2,400 Cr = 1,800 Cr)
    const cost = 1800;
    if (this.state.wallet.credits < cost) return { ok: false, message: 'Need 1,800 Cr.' };
    this.state.wallet.credits -= cost;
    const item = generateGearItem({
      level: this.state.account.level + 1,
      slot: 'primary',
      weaponType: 'Shotgun',
      rarity: 'epic',
      manufacturer: 'ironwood',
      nameOverride: 'Foundry Daily Rivet Sweeper',
    });
    this.grantLootItem(item, true);
    this.emit();
    return { ok: true, message: `Bought Item of the Day (-25%): ${item.name}` };
  }

  public buyVendorRotating(rotatingId: string): ActionResult {
    const rot = VENDOR_ROTATING_STOCK.find((r) => r.id === rotatingId);
    if (!rot) return { ok: false };
    if (this.state.wallet.credits < rot.priceCr) return { ok: false, message: `Need ${rot.priceCr} Cr.` };
    this.state.wallet.credits -= rot.priceCr;
    this.addStackQty(rot.stackId, rot.qty);
    this.emit();
    return { ok: true, message: `Bought ${rot.name}` };
  }

  public vendorBuybackItem(itemId: string): ActionResult {
    const idx = this.state.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return { ok: false };
    const item = this.state.inventory[idx];
    if (item.locked) return { ok: false, message: 'Unlock item first.' };
    const payout = Math.max(10, Math.round(item.valueCr * 0.4));
    this.state.inventory.splice(idx, 1);
    this.state.wallet.credits += payout;
    this.emit();
    return { ok: true, message: `Sold to Marla Quill for +${payout} Cr (40%)` };
  }

  public vendorSellStack(stackId: string, qty: number): ActionResult {
    const stk = this.state.stacks.find((s) => s.id === stackId);
    if (!stk || stk.qty <= 0) return { ok: false, message: 'Empty stack.' };
    const q = Math.max(1, Math.min(stk.qty, Math.floor(qty)));
    const payout = Math.max(5, Math.round(stk.valueCr * 0.4)) * q;
    stk.qty -= q;
    this.state.wallet.credits += payout;
    this.emit();
    return { ok: true, message: `Sold ${stk.name} x${q} (+${payout} Cr)` };
  }

  public vendorSellAllStacks(): ActionResult<{ count: number; credits: number }> {
    let count = 0;
    let credits = 0;
    this.state.stacks.forEach((s) => {
      if (s.qty > 0) {
        count += s.qty;
        credits += Math.max(5, Math.round(s.valueCr * 0.4)) * s.qty;
        s.qty = 0;
      }
    });
    if (count === 0) return { ok: false, message: 'No stack items to sell.' };
    this.state.wallet.credits += credits;
    this.emit();
    return { ok: true, message: `Sold ${count} items (+${credits} Cr)`, data: { count, credits } };
  }

  public postServiceTicket(board: 'repair' | 'shield', targetId: string, rewardCr: number, toBehavior?: ShieldBehavior): ActionResult {
    if (this.state.account.isGuest) return { ok: false, requiresAuth: true, message: 'Sign in to post board tickets.' };
    const reward = Math.max(200, Math.round(rewardCr));
    const fee = Math.round(reward * 0.05); // 5% fee
    if (this.state.wallet.credits < reward + fee) return { ok: false, message: `Need ${reward + fee} Cr (bounty + 5% fee).` };
    this.state.wallet.credits -= reward + fee;
    const veh = board === 'repair' ? this.state.vehicles.find((v) => v.id === targetId) : undefined;
    const sh = board === 'shield' ? this.state.inventory.find((i) => i.id === targetId) : undefined;
    const targetName = veh?.name ?? sh?.name ?? (board === 'repair' ? 'Vehicle' : 'Shield');
    const list = board === 'repair' ? this.state.market.repairBoard : this.state.market.shieldBoard;
    const now = Date.now();
    list.unshift({
      id: uid(board),
      board,
      poster: `@${this.state.account.handle}`,
      targetName,
      targetId,
      fromBehavior: sh?.shieldBehavior,
      toBehavior: toBehavior ?? 'Nova',
      rarity: veh?.tier ?? sh?.rarity ?? 'rare',
      kitsNeeded: 1,
      rewardCr: reward,
      isMine: true,
      createdAt: now,
      expiresAt: now + 7 * 86400_000, // 7-day expiry
      status: 'open',
    });
    this.addLog('Services', `Posted ${board} ticket (${reward} Cr + ${fee} Cr 5% fee, 7d expiry).`);
    this.emit();
    return { ok: true, message: `Posted ${board} ticket (${reward} Cr)` };
  }

  public cancelServiceTicket(ticketId: string): ActionResult {
    for (const list of [this.state.market.repairBoard, this.state.market.shieldBoard]) {
      const idx = list.findIndex((t) => t.id === ticketId && t.isMine && t.status === 'open');
      if (idx !== -1) {
        const [t] = list.splice(idx, 1);
        this.state.wallet.credits += t.rewardCr;
        this.emit();
        return { ok: true, message: `Ticket canceled (+${t.rewardCr} Cr refunded)` };
      }
    }
    return { ok: false, message: 'Cannot cancel ticket.' };
  }

  public reclaimExpiredTicket(ticketId: string): ActionResult {
    // 48h reclaim rule on own open tickets
    for (const list of [this.state.market.repairBoard, this.state.market.shieldBoard]) {
      const idx = list.findIndex((t) => t.id === ticketId && t.isMine && t.status === 'open');
      if (idx !== -1) {
        const [t] = list.splice(idx, 1);
        this.state.wallet.credits += t.rewardCr;
        this.emit();
        return { ok: true, message: `Reclaimed ticket (+${t.rewardCr} Cr)` };
      }
    }
    return { ok: false, message: 'Ticket not eligible for reclaim.' };
  }

  public acceptAndDeliverTicket(ticketId: string): ActionResult {
    const all = [...this.state.market.repairBoard, ...this.state.market.shieldBoard];
    const t = all.find((x) => x.id === ticketId && x.status === 'open');
    if (!t) return { ok: false, message: 'Ticket unavailable.' };
    const reqStack = t.board === 'repair' ? 'stk_patchkit' : 'stk_calcore';
    const stk = this.state.stacks.find((s) => s.id === reqStack);
    if (!stk || stk.qty < t.kitsNeeded) {
      return { ok: false, message: `Need ${t.kitsNeeded}x ${t.board === 'repair' ? 'Hull Patch Kit' : 'Calibration Core'}.` };
    }
    stk.qty -= t.kitsNeeded;
    t.status = 'completed';
    this.state.wallet.credits += t.rewardCr;
    this.state.lifetime.servicesDone += 1;
    audio.playCraftHammer();
    this.addLog('Services', `Delivered ${t.board} ticket for ${t.poster} (+${t.rewardCr} Cr).`);
    this.emit();
    return { ok: true, message: `Delivered! +${t.rewardCr} Cr` };
  }

  public turnInRepGear(maker: ManufacturerId, itemId: string): ActionResult {
    const idx = this.state.inventory.findIndex((i) => i.id === itemId);
    if (idx === -1) return { ok: false };
    const item = this.state.inventory[idx];
    if (item.locked) return { ok: false, message: 'Unlock item first.' };
    this.state.inventory.splice(idx, 1);
    const curRank = this.state.market.repRanks[maker] ?? 0;
    const rank2Bonus = curRank >= 2 ? 1.1 : 1.0;
    const baseGain = 65 + RARITY_ORDER.indexOf(item.rarity) * 90;
    const matchBonus = item.manufacturer === maker ? 1.5 : 1.0;
    const repGain = Math.round(baseGain * matchBonus * rank2Bonus);
    this.state.market.repStanding[maker] = (this.state.market.repStanding[maker] ?? 0) + repGain;
    this.emit();
    return { ok: true, message: `+${repGain} ${MANUFACTURERS[maker].name} Standing` };
  }

  /** OD-10: Rank-up tribute is CHARGED (deducted from wallet), not paid. */
  public rankUpManufacturer(maker: ManufacturerId): ActionResult {
    const standing = this.state.market.repStanding[maker] ?? 0;
    const curRank = this.state.market.repRanks[maker] ?? 0;
    if (curRank >= 5) return { ok: false, message: 'Max Rep Rank (5) reached.' };
    const needed = REP_RANK_THRESHOLDS[curRank] ?? 25000;
    if (standing < needed) return { ok: false, message: `Need ${needed.toLocaleString()} standing for Rank ${curRank + 1}.` };
    const trib = REP_RANK_TRIBUTES[curRank];
    if (this.state.wallet.credits < trib.tributeCr) {
      return { ok: false, message: `Need ${trib.tributeCr.toLocaleString()} Cr tribute for Rank ${curRank + 1}.` };
    }
    this.state.wallet.credits -= trib.tributeCr;
    this.state.market.repStanding[maker] -= needed;
    this.state.market.repRanks[maker] = curRank + 1;
    if (curRank + 1 >= 4) this.state.market.weeklyCrateReady = true;
    if (curRank + 1 >= 5) this.state.market.weeklySignatureReady = true;
    this.addLog('Market', `Promoted to ${MANUFACTURERS[maker].name} Rank ${curRank + 1} (-${trib.tributeCr.toLocaleString()} Cr Tribute).`);
    this.emit();
    return { ok: true, message: `${MANUFACTURERS[maker].name} Rank ${curRank + 1} (-${trib.tributeCr.toLocaleString()} Cr)` };
  }

  public buyRepShelfItem(shelfId: string): ActionResult {
    const sh = REP_SHELF_ITEMS.find((x) => x.id === shelfId);
    if (!sh) return { ok: false };
    const rk = this.state.market.repRanks[sh.maker] ?? 0;
    if (rk < sh.minRank) return { ok: false, message: `Requires ${MANUFACTURERS[sh.maker].name} Rank ${sh.minRank}.` };
    if (this.state.wallet.credits < sh.priceCr) return { ok: false, message: `Need ${sh.priceCr} Cr.` };
    this.state.wallet.credits -= sh.priceCr;
    if (sh.kind === 'stack' && sh.stackId) this.addStackQty(sh.stackId, sh.qty ?? 1);
    else if (sh.kind === 'gear') {
      this.grantLootItem(
        generateGearItem({ level: this.state.account.level + 1, slot: sh.slot, rarity: sh.rarity, manufacturer: sh.maker, nameOverride: sh.name }),
        true,
      );
    }
    this.emit();
    return { ok: true, message: `Purchased ${sh.name}` };
  }

  public openRank4Crate(maker: ManufacturerId): ActionResult {
    const rk = this.state.market.repRanks[maker] ?? 0;
    if (rk < 4) return { ok: false, message: `Requires ${MANUFACTURERS[maker].name} Rank 4.` };
    const cost = MANUFACTURERS[maker].rank4CrateCr;
    if (this.state.wallet.credits < cost) return { ok: false, message: `Need ${cost.toLocaleString()} Cr.` };
    this.state.wallet.credits -= cost;
    this.grantLootItem(generateGearItem({ level: this.state.account.level + 1, rarity: rollRarity(20, 'rare'), manufacturer: maker }), true, 'Rank-4 Crate');
    this.emit();
    return { ok: true, message: `Opened ${MANUFACTURERS[maker].name} Rank-4 Crate!` };
  }

  public claimWeeklyRepCrate(): ActionResult {
    if (!this.state.market.weeklyCrateReady) return { ok: false, message: 'Already claimed this week.' };
    this.state.market.weeklyCrateReady = false;
    this.state.wallet.scrap += 120;
    this.addStackQty('PatchKit', 2);
    this.grantLootItem(generateGearItem({ level: this.state.account.level, rarity: 'epic' }), true);
    this.emit();
    return { ok: true, message: 'Weekly Parts Crate opened!' };
  }

  public claimWeeklySignatureOrder(): ActionResult {
    // Rank-5 Signature Order: 150,000 cr weekly (Rare 75% / Epic 25%)
    const hasRank5 = Object.values(this.state.market.repRanks).some((r) => r >= 5);
    if (!hasRank5) return { ok: false, message: 'Requires Manufacturer Rank 5.' };
    if (!this.state.market.weeklySignatureReady) return { ok: false, message: 'Already claimed this week.' };
    const cost = 150_000;
    if (this.state.wallet.credits < cost) return { ok: false, message: 'Signature Order requires 150,000 Cr.' };
    this.state.wallet.credits -= cost;
    this.state.market.weeklySignatureReady = false;
    const isEpic = Math.random() < 0.25;
    this.grantLootItem(generateGearItem({ level: this.state.account.level + 2, rarity: isEpic ? 'epic' : 'rare' }), true, isEpic ? '25% Epic' : '75% Rare');
    this.emit();
    return { ok: true, message: 'Weekly Rank-5 Signature Order fulfilled!' };
  }

  // Hunter, Skills, Research, Cache Rank, Wardrobe, Modals
  public switchHunter(hunterId: HunterId): ActionResult {
    if (!this.state.hunters[hunterId]) return { ok: false };
    this.state.activeHunterId = hunterId;
    const stats = this.getComputedStats();
    this.state.run.maxHp = stats.maxHp;
    this.state.run.hp = Math.min(this.state.run.hp, stats.maxHp);
    this.state.run.maxShield = stats.maxShield;
    audio.playClick();
    this.emit();
    return { ok: true, message: `Fielded ${this.state.hunters[hunterId].name}` };
  }

  public spendSkillPoint(nodeId: string, count = 1): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const pool = getHunterSkillPointPool(this.state.account.level).total;
    const tree = HUNTER_SKILL_TREES[h.id];
    const spent = calcSkillPointsSpent(h.id, h.skillRanks);
    const node = tree.find((n) => n.id === nodeId);
    if (!node) return { ok: false };
    const unlock = isSkillNodeUnlocked(h.id, h.skillRanks, node);
    if (!unlock.unlocked) return { ok: false, message: unlock.reason ?? `Requires ${node.requiresPts} pts spent.` };
    const cur = h.skillRanks[nodeId] ?? 0;
    if (cur >= node.maxRank) return { ok: false, message: 'Node maxed.' };
    const maxAffordable = Math.floor((pool - spent) / node.pointCost);
    const addRanks = Math.min(Math.max(1, Math.floor(count)), node.maxRank - cur, maxAffordable);
    if (addRanks <= 0) return { ok: false, message: `Need ${node.pointCost} unspent skill point(s).` };
    h.skillRanks[nodeId] = cur + addRanks;
    const totalCost = addRanks * node.pointCost;
    if (node.isKeystone) audio.playMilestoneFanfare();
    else audio.playClick();
    this.emit();
    return {
      ok: true,
      message: `${node.name} Rank ${cur + addRanks}/${node.maxRank} (-${totalCost} pt${totalCost > 1 ? 's' : ''})`,
    };
  }

  public applyPlannedSkills(plannedRanks: Record<string, number>): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const pool = getHunterSkillPointPool(this.state.account.level).total;
    const tree = HUNTER_SKILL_TREES[h.id];
    let totalCost = 0;
    for (const [nid, rk] of Object.entries(plannedRanks)) {
      const def = tree.find((n) => n.id === nid);
      if (!def || rk < 0 || rk > def.maxRank) return { ok: false, message: 'Invalid planned node rank.' };
      if (rk < (h.skillRanks[nid] ?? 0)) return { ok: false, message: 'Planner cannot reduce committed ranks without Respec.' };
      totalCost += rk * def.pointCost;
    }
    if (totalCost > pool) return { ok: false, message: `Planned points (${totalCost}) exceed pool (${pool}).` };
    h.skillRanks = { ...plannedRanks };
    audio.playActionSkill();
    this.emit();
    return { ok: true, message: `Committed Skill Plan (${totalCost}/${pool} pts)` };
  }

  public respecHunterSkills(): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const spent = calcSkillPointsSpent(h.id, h.skillRanks);
    if (spent === 0) return { ok: false, message: 'Nothing to respec.' };
    const cost = spent * 100;
    if (this.state.wallet.credits < cost) return { ok: false, message: `Need ${cost} Cr to respec.` };
    this.state.wallet.credits -= cost;
    h.skillRanks = {};
    this.emit();
    return { ok: true, message: `Respecced ${spent} pts (-${cost} Cr)` };
  }

  public enrollResearch(courseId: string): ActionResult {
    const c = RESEARCH_COURSES.find((x) => x.id === courseId);
    if (!c) return { ok: false };
    if (this.state.research.completedIds.includes(c.id)) return { ok: false, message: 'Already completed.' };
    // Check prerequisite tier within same faculty
    if (c.tier > 1) {
      const prereq = RESEARCH_COURSES.find((x) => x.faculty === c.faculty && x.tier === c.tier - 1);
      if (prereq && !this.state.research.completedIds.includes(prereq.id)) {
        return { ok: false, message: `Complete ${prereq.name} first.` };
      }
    }
    if (this.state.wallet.credits < c.costCr) return { ok: false, message: `Need ${c.costCr.toLocaleString()} Cr.` };
    this.state.wallet.credits -= c.costCr;
    this.state.research.activeCourseId = c.id;
    this.state.research.elapsedSec = 0;
    this.emit();
    return { ok: true, message: `Enrolled: ${c.name}` };
  }

  public cancelResearch(): ActionResult {
    if (!this.state.research.activeCourseId) {
      return { ok: false, message: 'No active research course to cancel.' };
    }
    this.state.research.activeCourseId = null;
    this.state.research.elapsedSec = 0;
    this.emit();
    return { ok: true, message: 'Research cancelled (progress and fee forfeited)' };
  }

  public spendCacheRankToken(perkKey: string): ActionResult {
    const track = CACHE_RANK_TRACKS.find((t) => t.key === perkKey);
    if (!track) return { ok: false, message: `Unknown Cache Rank track: ${perkKey}` };
    const curRank = this.state.account.cacheRankPerks[perkKey] ?? 0;
    if (curRank >= CACHE_RANK_COSTS.length) return { ok: false, message: 'Track maxed (Rank 10).' };
    const cost = CACHE_RANK_COSTS[curRank];
    if (this.state.account.cacheTokens < cost) {
      return { ok: false, message: `Need ${cost} Cache Token(s) for Rank ${curRank + 1}.` };
    }
    this.state.account.cacheTokens -= cost;
    this.state.account.cacheRankPerks[perkKey] = curRank + 1;
    this.state.milestones.cacheTokensSpent += cost;
    this.emit();
    return { ok: true, message: `${track.name} Rank ${curRank + 1} (-${cost} token)` };
  }

  public togglePinnedProof(proofIdxOrWeaponId: number | string): ActionResult {
    const proofIdx = typeof proofIdxOrWeaponId === 'number' ? proofIdxOrWeaponId : Number(proofIdxOrWeaponId);
    if (!Number.isFinite(proofIdx)) return { ok: false, message: 'Invalid proof index.' };
    if (!this.state.collections.includes(proofIdx)) {
      return { ok: false, message: 'Unlock this proof first to pin it to your Trophy Shelf.' };
    }
    const h = this.state.hunters[this.state.activeHunterId];
    const cur = h.pinnedTrophies ?? [];
    if (cur.includes(proofIdx)) {
      h.pinnedTrophies = cur.filter((x) => x !== proofIdx);
      this.emit();
      return { ok: true, message: 'Unpinned from Trophy Shelf' };
    }
    if (cur.length >= 3) {
      h.pinnedTrophies = [...cur.slice(1), proofIdx];
    } else {
      h.pinnedTrophies = [...cur, proofIdx];
    }
    this.emit();
    return { ok: true, message: 'Pinned Proof to Trophy Shelf' };
  }

  public getSkinUnlockProgress(skinId: string): {
    unlocked: boolean;
    readyToClaim: boolean;
    current: number;
    target: number;
    label: string;
  } {
    const skin = COSMETIC_SKINS.find((s) => s.id === skinId);
    if (!skin) return { unlocked: false, readyToClaim: false, current: 0, target: 1, label: '' };
    if (skin.isStandard || this.state.ownedSkins.includes(skin.id)) {
      return { unlocked: true, readyToClaim: false, current: 1, target: 1, label: 'Unlocked' };
    }
    const cond = skin.unlockCondition;
    if (!cond) {
      return { unlocked: false, readyToClaim: false, current: 0, target: 1, label: skin.craftable ? 'Craftable' : `${skin.costCr} Cr` };
    }
    let current = 0;
    if (cond.kind === 'boss_clears') {
      current = Math.max(this.state.lifetime.bossesCleared, this.state.run.bossFirstClearedIds.length);
    } else if (cond.kind === 'endless_depth') {
      current = Math.max(this.state.lifetime.bestEndlessDepth, this.state.run.endlessDepth);
    } else if (cond.kind === 'collections') {
      current = this.state.collections.length;
    } else if (cond.kind === 'world_boss_tiers') {
      current = Math.max(0, (this.state.worldBoss?.currentTier ?? 1) - 1);
    }
    return {
      unlocked: false,
      readyToClaim: current >= cond.target,
      current: Math.min(cond.target, current),
      target: cond.target,
      label: cond.label,
    };
  }

  public buyOrToggleSkin(skinId: string): ActionResult {
    const skin = COSMETIC_SKINS.find((s) => s.id === skinId);
    if (!skin) return { ok: false };
    const targetHunterId = skin.hunterId === 'all' ? this.state.activeHunterId : skin.hunterId;
    const h = this.state.hunters[targetHunterId];
    if (!skin.isStandard && !this.state.ownedSkins.includes(skin.id)) {
      if (skin.unlockCondition) {
        const prog = this.getSkinUnlockProgress(skin.id);
        if (!prog.readyToClaim) {
          return { ok: false, message: `Locked: ${prog.label} (${prog.current}/${prog.target})` };
        }
        this.state.ownedSkins.push(skin.id);
        audio.playMilestoneFanfare();
        this.addLog('System', `Unlocked whole-outfit skin: ${skin.name} (${prog.label}).`);
      } else if (skin.craftable) {
        return { ok: false, message: 'Craft this skin at Home -> Craft.' };
      } else {
        if (this.state.wallet.credits < skin.costCr) return { ok: false, message: `Need ${skin.costCr} Cr.` };
        this.state.wallet.credits -= skin.costCr;
        this.state.ownedSkins.push(skin.id);
      }
    }
    h.equippedSkinId = h.equippedSkinId === skin.id ? `std_${h.id}` : skin.id;
    audio.playClick();
    this.emit();
    return { ok: true, message: `Equipped ${skin.name}` };
  }

  public attackWorldBoss(): ActionResult<{
    dmg: number;
    isCrit: boolean;
    element: ElementType;
    tiersCleared: number;
    milestonesHit: number[];
    crEarned: number;
    xpEarned: number;
    keysEarned: number;
  }> {
    const today = getRolloverUtcDay();
    const wb = this.state.worldBoss;
    if (wb.attemptsDay !== today) {
      wb.attemptsDay = today;
      wb.attemptsUsedToday = 0;
    }
    if (wb.attemptsUsedToday >= WORLD_BOSS_RULES.dailyAttemptLimit) {
      return { ok: false, message: `Daily limit reached (${WORLD_BOSS_RULES.dailyAttemptLimit}/${WORLD_BOSS_RULES.dailyAttemptLimit}). Resets 08:00 UTC.` };
    }

    const chassis = WORLD_BOSS_CHASSIS.find((c) => c.id === wb.chassisId) ?? WORLD_BOSS_CHASSIS[0];
    const mods = wb.modifierIds
      .map((id) => WORLD_BOSS_MODIFIERS.find((m) => m.id === id))
      .filter((m): m is (typeof WORLD_BOSS_MODIFIERS)[number] => Boolean(m));

    const stats = this.getComputedStats();
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((i) => i.id === h.loadout.primary);
    const wepEl: ElementType = primary?.element ?? 'kinetic';

    // Elemental matchup against active weekly chassis
    let elMult = 1.0;
    let elNote = 'Neutral';
    if (wepEl === chassis.weakness) {
      elMult = 1.3;
      elNote = 'Weak ×1.30';
    } else if (wepEl === chassis.resistance) {
      elMult = 0.7;
      elNote = 'Res ×0.70';
    }

    const modDpsMult = mods.reduce((m, d) => m * d.dpsMult, 1);
    const modCritBonus = mods.reduce((s, d) => s + d.critBonus, 0);
    const critChance = Math.min(95, stats.critChance + modCritBonus);
    const isCrit = Math.random() * 100 < critChance;

    // 60s raid burst window scaled cleanly to Tier 1 HP so every attempt moves the personal & communal bars
    const baseBurst = Math.max(42_000, Math.round(stats.bossDps * 420));
    const variance = 0.9 + Math.random() * 0.22;
    const rawDmg = baseBurst * elMult * modDpsMult * (isCrit ? stats.critMult : 1) * variance;
    const dmg = Math.max(12_000, Math.round(rawDmg));

    // Zero consumables consumed — pure raid strike simulation
    wb.attemptsUsedToday += 1;
    wb.personalDamage += dmg;

    // Simulate concurrent communal hunters dealing chip damage alongside your strike
    const communalAssist = Math.round(wb.tier1Hp * (0.045 + Math.random() * 0.045));
    const totalApplied = dmg + communalAssist;
    wb.totalCommunalDamage += totalApplied;

    let remainingCarry = totalApplied;
    let tiersCleared = 0;
    const tierAtHit = wb.currentTier;
    while (remainingCarry >= wb.tierHpRemaining) {
      remainingCarry -= wb.tierHpRemaining;
      wb.currentTier += 1;
      tiersCleared += 1;
      wb.tierHpMax = calcWorldBossTierHp(wb.tier1Hp, wb.currentTier);
      wb.tierHpRemaining = wb.tierHpMax;
    }
    wb.tierHpRemaining = Math.max(1, wb.tierHpRemaining - remainingCarry);

    // 60% personal / 40% communal payout (NEVER pays Legendary Cores)
    let crEarned = 0;
    let xpEarned = 0;
    let keysEarned = 0;
    const milestonesHit: number[] = [];

    // 1. Personal milestones at 1/3/6/12/25% of Tier 1 HP (25% pays 1 Cache Key)
    const personalPct = (wb.personalDamage / Math.max(1, wb.tier1Hp)) * 100;
    for (const ms of WORLD_BOSS_PERSONAL_MILESTONES) {
      if (personalPct >= ms.pct && !wb.claimedPersonalMilestones.includes(ms.idx)) {
        wb.claimedPersonalMilestones.push(ms.idx);
        milestonesHit.push(ms.pct);
        crEarned += ms.rewardCr;
        xpEarned += ms.rewardXp;
        if (ms.rewardKeys > 0 && wb.weeklyKeysEarned < WORLD_BOSS_RULES.weeklyKeyCap) {
          const grant = Math.min(ms.rewardKeys, WORLD_BOSS_RULES.weeklyKeyCap - wb.weeklyKeysEarned);
          wb.weeklyKeysEarned += grant;
          keysEarned += grant;
        }
      }
    }

    // 2. Communal tier clear payout: 300 Cr + 150 XP per tier + 1 Key per 3 tiers (weekly cap 3)
    const totalClearedSoFar = Math.max(0, wb.currentTier - 1);
    if (totalClearedSoFar > wb.tiersClearedPaid) {
      const newlyPaid = totalClearedSoFar - wb.tiersClearedPaid;
      for (let t = wb.tiersClearedPaid + 1; t <= totalClearedSoFar; t++) {
        crEarned += WORLD_BOSS_RULES.communalCrPerTier;
        xpEarned += WORLD_BOSS_RULES.communalXpPerTier;
        if (t % WORLD_BOSS_RULES.communalKeyEveryNTiers === 0 && wb.weeklyKeysEarned < WORLD_BOSS_RULES.weeklyKeyCap) {
          wb.weeklyKeysEarned += 1;
          keysEarned += 1;
        }
      }
      wb.tiersClearedPaid += newlyPaid;
    }

    if (crEarned > 0) {
      this.state.wallet.credits += crEarned;
      this.state.lifetime.creditsEarned += crEarned;
    }
    if (xpEarned > 0) {
      this.grantXp(xpEarned);
    }
    if (keysEarned > 0) {
      this.state.wallet.cacheKeys += keysEarned;
    }

    const noteParts = [elNote];
    if (isCrit) noteParts.push(`CRIT ×${stats.critMult.toFixed(1)}`);
    if (tiersCleared > 0) noteParts.push(`TIER ${tierAtHit} CLEARED!`);
    if (milestonesHit.length > 0) noteParts.push(`Personal ${milestonesHit.map((p) => `${p}%`).join('/')} Hit`);

    wb.recentAttackLog.unshift({
      id: uid('wba'),
      ts: Date.now(),
      dmg,
      isCrit,
      element: wepEl,
      tierAtHit,
      tierCleared: tiersCleared > 0,
      note: noteParts.join(' · '),
    });
    if (wb.recentAttackLog.length > 8) wb.recentAttackLog.length = 8;

    this.liveBackend.reportWorldBossDamage(dmg, this.state.account.handle);
    audio.playWeaponFire(primary?.manufacturer ?? 'ironwood', primary?.weaponType ?? 'Shotgun', wepEl);
    audio.playElementalHit(wepEl, isCrit);
    if (tiersCleared > 0 || milestonesHit.length > 0) {
      audio.playMilestoneFanfare();
    }

    const rewardSummary =
      crEarned > 0 || keysEarned > 0
        ? ` · +${crEarned} Cr, +${xpEarned} XP${keysEarned > 0 ? `, +${keysEarned} Key` : ''}`
        : '';
    this.addLog(
      'Boss',
      `World Boss Strike (${chassis.name} T${tierAtHit}): ${dmg.toLocaleString()} DMG (${elNote})${rewardSummary}.`,
    );
    this.emit();

    return {
      ok: true,
      message: `${isCrit ? 'CRIT ' : ''}${dmg.toLocaleString()} DMG vs ${chassis.name}${rewardSummary}`,
      data: {
        dmg,
        isCrit,
        element: wepEl,
        tiersCleared,
        milestonesHit,
        crEarned,
        xpEarned,
        keysEarned,
      },
    };
  }

  public setHunterTint(tintId: TintId): ActionResult {
    const pal = TINT_PALETTES.find((t) => t.id === tintId);
    if (!pal) return { ok: false };
    if (!this.state.ownedTints.includes(tintId)) {
      if (!pal.free) {
        const chroma = this.state.stacks.find((s) => s.id === 'Chromaweave');
        if (!chroma || chroma.qty < 1) {
          return { ok: false, message: `Need 1 Chromaweave material to unlock ${pal.name} tint.` };
        }
        chroma.qty -= 1;
      }
      this.state.ownedTints.push(tintId);
    }
    this.state.hunters[this.state.activeHunterId].equippedTintId = tintId;
    audio.playClick();
    this.emit();
    return { ok: true, message: `Tint set: ${pal.name}` };
  }

  public crackCache(useAd: boolean, _adUnitId?: string): ActionResult<GearItem[]> {
    if (useAd) {
      if (Date.now() < this.state.market.adCacheReadyAt) {
        const left = Math.ceil((this.state.market.adCacheReadyAt - Date.now()) / 1000);
        return { ok: false, message: `Ad Cache recharging (${left}s)` };
      }
      this.state.market.adCacheReadyAt = Date.now() + 30_000;
    } else {
      if (this.state.wallet.cacheKeys < 1) return { ok: false, message: 'No Cache Keys remaining.' };
      this.state.wallet.cacheKeys -= 1;
    }
    const rolls = [rollCacheRarity(), rollCacheRarity(), rollCacheRarity()];
    const items: GearItem[] = rolls.map((r, i) =>
      generateGearItem({
        level: this.state.account.level + (i === 2 ? 1 : 0),
        rarity: r.rarity,
        source: 'cache',
      }),
    );
    items.forEach((it, idx) => this.grantLootItem(it, false, `Cache (${rolls[idx].odds})`, rolls[idx].basePct));
    this.state.milestones.cachesCracked += 1;
    this.addLog('Caches', `Cracked CyberCache via ${useAd ? 'Rewarded Ad' : '1 Cache Key'}: ${items.map((x) => x.rarity).join(', ')}.`);
    audio.playLootChime(items.some((i) => i.rarity === 'legendary'));
    this.emit();
    return { ok: true, message: 'Cache Cracked!', data: items };
  }

  public crackCacheBatch(count: number): ActionResult<GearItem[]> {
    const qty = Math.max(1, Math.min(5, Math.floor(count)));
    if (this.state.wallet.cacheKeys < qty) {
      return { ok: false, message: `Need ${qty} Cache Keys (owned: ${this.state.wallet.cacheKeys}).` };
    }
    this.state.wallet.cacheKeys -= qty;
    const allItems: GearItem[] = [];
    for (let c = 0; c < qty; c++) {
      const rolls = [rollCacheRarity(), rollCacheRarity(), rollCacheRarity()];
      rolls.forEach((r, i) => {
        const it = generateGearItem({
          level: this.state.account.level + (i === 2 ? 1 : 0),
          rarity: r.rarity,
          source: 'cache',
        });
        allItems.push(it);
        this.grantLootItem(it, false, `5x Cache (${r.odds})`, r.basePct);
      });
    }
    this.state.milestones.cachesCracked += qty;
    this.addLog('Caches', `Opened ${qty}x CyberCaches (${allItems.length} drops)!`);
    audio.playLootChime(allItems.some((i) => i.rarity === 'legendary'));
    this.emit();
    return { ok: true, message: `Opened ${qty}x Caches (${allItems.length} items)!`, data: allItems };
  }

  public startDispatchMission(missionId: string, vehicleId?: string, gearIds: string[] = []): ActionResult {
    const activeCount = this.state.dispatch.filter((d) => d.status === 'active').length;
    if (activeCount >= 2) return { ok: false, message: 'Max 2 active Dispatch slots (1 shared queue).' };
    const m = this.state.dispatch.find((x) => x.id === missionId && x.status === 'available');
    if (!m) return { ok: false, message: 'Mission unavailable.' };
    if (m.kind === 'courier' && !vehicleId) return { ok: false, message: 'Courier offer requires a spare vehicle.' };
    m.status = 'active';
    m.elapsedSec = 0;
    m.assignedVehicleId = vehicleId;
    m.assignedGearIds = gearIds.slice(0, 3);
    this.state.milestones.dispatchStartedCount += 1;
    if (vehicleId) {
      const v = this.state.vehicles.find((x) => x.id === vehicleId);
      if (v) v.assignedToDispatch = true;
    }
    this.addLog('Dispatch', `Sent ${m.kind.toUpperCase()} dispatch: ${m.title}.`);
    this.emit();
    return { ok: true, message: `Dispatched: ${m.title}` };
  }

  public cancelDispatchMission(missionId: string): ActionResult {
    const m = this.state.dispatch.find((x) => x.id === missionId && x.status === 'active');
    if (!m) return { ok: false };
    if (m.assignedVehicleId) {
      const v = this.state.vehicles.find((x) => x.id === m.assignedVehicleId);
      if (v) v.assignedToDispatch = false;
    }
    m.status = 'available';
    m.elapsedSec = 0;
    m.assignedVehicleId = undefined;
    m.assignedGearIds = [];
    this.emit();
    return { ok: true, message: `Recalled ${m.title}` };
  }

  public claimDispatchMission(missionId: string): ActionResult {
    const m = this.state.dispatch.find((x) => x.id === missionId && x.status === 'ready');
    if (!m) return { ok: false };
    const gearBonus = 1 + m.assignedGearIds.length * 0.15 + (m.assignedVehicleId ? 0.25 : 0);
    const cr = Math.round(m.tier * 520 * gearBonus);
    const scrap = Math.round(m.tier * 35 * gearBonus);
    this.state.wallet.credits += cr;
    this.state.wallet.scrap += scrap;
    if (m.tier >= 3) this.state.wallet.cacheKeys += 1;
    this.grantLootItem(generateGearItem({ level: this.state.account.level, rarity: m.tier >= 2 ? 'rare' : 'uncommon' }), false, 'Dispatch reward');
    if (m.assignedVehicleId) {
      const v = this.state.vehicles.find((x) => x.id === m.assignedVehicleId);
      if (v) {
        const wear = Math.round((m.durationSec / 3600) * 3);
        v.condition = Math.max(0, v.condition - wear);
        v.assignedToDispatch = false;
      }
    }
    m.status = 'available';
    m.elapsedSec = 0;
    m.assignedVehicleId = undefined;
    m.assignedGearIds = [];
    audio.playLootChime(false);
    this.addLog('Dispatch', `Claimed ${m.title}: +${cr} Cr, +${scrap} Scrap.`);
    this.emit();
    return { ok: true, message: `Dispatch claimed: +${cr} Cr, +${scrap} Scrap` };
  }

  public redealDispatchOffers(): ActionResult {
    const today = getRolloverUtcDay();
    if (this.state.dispatchRedealToday.day !== today) {
      this.state.dispatchRedealToday = { day: today, count: 0 };
    }
    const ladder = [0, 250, 500, 1000, 2000, 4000];
    if (this.state.dispatchRedealToday.count >= ladder.length) {
      return { ok: false, message: 'Daily re-deal limit reached (6/day).' };
    }
    const cost = ladder[this.state.dispatchRedealToday.count];
    if (this.state.wallet.credits < cost) return { ok: false, message: `Re-deal requires ${cost} Cr.` };
    this.state.wallet.credits -= cost;
    this.state.dispatchRedealToday.count += 1;
    const active = this.state.dispatch.filter((d) => d.status !== 'available');
    const fresh = generateDispatchPool();
    this.state.dispatch = fresh.map((f, i) => active[i] ?? f);
    this.addLog('Dispatch', `Re-dealt 6 Dispatch offers (${cost === 0 ? 'Free' : `-${cost} Cr`} · ${this.state.dispatchRedealToday.count}/6 today).`);
    this.emit();
    return { ok: true, message: cost === 0 ? 'Re-dealt offers (Free)' : `Re-dealt offers (-${cost} Cr)` };
  }

  public exportBuildSnapshot(): string {
    const h = this.state.hunters[this.state.activeHunterId];
    const stats = this.getComputedStats();
    const loadoutSummary: Record<string, string> = {};
    GEAR_SLOTS.forEach((slot) => {
      const it = this.state.inventory.find((i) => i.id === h.loadout[slot]);
      if (it) loadoutSummary[slot] = `${it.name} (${it.rarity} Lv.${it.level} ${it.element} ${it.stats.power} PWR)`;
    });
    return JSON.stringify(
      {
        game: 'CyberCache',
        version: APP_VERSION,
        handle: `@${this.state.account.handle}`,
        level: this.state.account.level,
        hunter: `${h.name} (${h.archetype})`,
        power: stats.power,
        dps: stats.dps,
        maxHp: stats.maxHp,
        maxShield: stats.maxShield,
        loadout: loadoutSummary,
        skillRanks: h.skillRanks,
        pinnedTrophies: h.pinnedTrophies ?? [],
      },
      null,
      2,
    );
  }

  // ===== Social Sphere, Profiles, Duels, Crew, Notifications =====

  public toggleFollowHandle(rawHandle: string): ActionResult {
    const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
    const idx = this.state.social.followedHandles.indexOf(handle);
    if (idx >= 0) {
      this.state.social.followedHandles.splice(idx, 1);
      this.emit();
      return { ok: true, message: `Unfollowed ${handle}` };
    }
    this.state.social.followedHandles.push(handle);
    this.addLog('System', `Followed ${handle}.`, undefined, undefined, { handle });
    this.emit();
    return { ok: true, message: `Following ${handle}` };
  }

  public toggleRivalHandle(rawHandle: string): ActionResult {
    const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
    const idx = this.state.social.rivalHandles.indexOf(handle);
    if (idx >= 0) {
      this.state.social.rivalHandles.splice(idx, 1);
      this.emit();
      return { ok: true, message: `Removed ${handle} from Rivals` };
    }
    this.state.social.rivalHandles.push(handle);
    this.addLog('System', `Marked ${handle} as Rival.`, undefined, undefined, { handle });
    this.emit();
    return { ok: true, message: `${handle} marked as Rival!` };
  }

  public commendHandle(rawHandle: string, kind: CommendationKind): ActionResult {
    const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
    const list = this.state.social.commendationsGiven[handle] ?? [];
    if (list.includes(kind)) {
      return { ok: false, message: `Already commended ${handle} for this.` };
    }
    list.push(kind);
    this.state.social.commendationsGiven[handle] = list;
    const label = kind === 'clean_build' ? 'Clean Build' : kind === 'fair_trader' ? 'Fair Trader' : 'Clutch Carry';
    this.state.wallet.credits += 35;
    this.addLog('System', `Commended ${handle} (${label}) · +35 Cr goodwill.`, undefined, undefined, { handle });
    this.pushNotification('commendation', 'Commendation Sent', `You commended ${handle} for ${label} (+35 Cr).`, handle);
    this.emit();
    return { ok: true, message: `Commended ${handle}: ${label} (+35 Cr)` };
  }

  public setCallsign(callsign: string): ActionResult {
    const clean = callsign.trim().slice(0, 26);
    if (!clean) return { ok: false, message: 'Callsign cannot be empty.' };
    this.state.social.callsign = clean;
    this.emit();
    return { ok: true, message: `Callsign set: ${clean}` };
  }

  public runArenaDuel(opponentHandle: string): ActionResult<ArenaDuelResult> {
    const stats = this.getComputedStats();
    const opp = getRichProfile(
      opponentHandle,
      this.state,
      stats.dps,
      stats.maxHp,
      stats.maxShield,
      stats.power,
      stats.critChance,
      stats.mitigationPct,
    );
    if (opp.isSelf) return { ok: false, message: 'Cannot duel yourself.' };

    // Normalize opponent stats to competitive bracket around player so duels are tense and fair
    const scale = Math.max(0.65, Math.min(1.25, (stats.power / Math.max(1, opp.power)) * 0.96));
    let pHp = stats.maxHp + stats.maxShield;
    let oHp = Math.round((opp.maxHp + opp.maxShield) * scale);
    const pDps = Math.max(25, stats.dps);
    const oDps = Math.max(22, Math.round(opp.dps * scale));
    const log: string[] = [];
    let round = 0;

    while (pHp > 0 && oHp > 0 && round < 10) {
      round += 1;
      const pCrit = Math.random() * 100 < stats.critChance;
      const oCrit = Math.random() * 100 < opp.critChance;
      const pHit = Math.round(pDps * 2.4 * (pCrit ? stats.critMult : 1) * (0.9 + Math.random() * 0.2) * (1 - opp.mitigationPct / 200));
      const oHit = Math.round(oDps * 2.4 * (oCrit ? 1.55 : 1) * (0.9 + Math.random() * 0.2) * (1 - stats.mitigationPct / 180));
      oHp = Math.max(0, oHp - pHit);
      log.push(`R${round} (${round * 3}s): You deal ${pHit}${pCrit ? ' CRIT!' : ''} -> ${opp.handle} (${oHp} EHP)`);
      if (oHp <= 0) break;
      pHp = Math.max(0, pHp - oHit);
      log.push(`R${round} (${round * 3}s): ${opp.handle} counters ${oHit}${oCrit ? ' CRIT!' : ''} -> You (${pHp} EHP)`);
    }

    const won = oHp <= 0 || pHp >= oHp;
    const pot = won ? 320 + Math.min(480, Math.round(this.state.account.level * 20)) : 75;
    this.state.wallet.credits += pot;
    this.state.lifetime.creditsEarned += pot;
    if (won) this.state.social.duelRecord.wins += 1;
    else this.state.social.duelRecord.losses += 1;
    if (this.state.social.allegiance) this.state.social.warPoints += won ? 45 : 15;

    const result: ArenaDuelResult = {
      opponentHandle: opp.handle,
      won,
      rounds: round,
      creditPot: pot,
      playerHpLeft: Math.max(0, pHp),
      opponentHpLeft: Math.max(0, oHp),
      log,
    };

    this.addLog(
      'Kills',
      `Arena Duel vs ${opp.handle}: ${won ? 'VICTORY' : 'DEFEAT'} in ${round * 3}s (+${pot} Cr pot, zero item loss).`,
      won ? 'epic' : undefined,
      undefined,
      { handle: opp.handle },
    );
    this.pushNotification('duel', won ? 'Arena Duel Won!' : 'Arena Duel Completed', `${won ? 'Defeated' : 'Fell to'} ${opp.handle} in ${round * 3}s (+${pot} Cr).`, opp.handle);
    audio.playLootChime(won);
    this.emit();
    return { ok: true, message: won ? `Duel Won vs ${opp.handle}! +${pot} Cr` : `Duel Lost vs ${opp.handle} (+${pot} Cr stipend)`, data: result };
  }

  public respondDistressSignal(signalId: string): ActionResult {
    const sig = DISTRESS_SIGNALS.find((s) => s.id === signalId);
    if (!sig) return { ok: false, message: 'Signal expired.' };
    if (this.state.social.distressRespondedIds.includes(signalId)) {
      return { ok: false, message: 'Already responded to this signal.' };
    }
    this.state.social.distressRespondedIds.push(signalId);
    this.state.wallet.credits += sig.rewardCr;
    this.state.wallet.scrap += sig.rewardScrap;
    this.state.market.repStanding[sig.rewardRepMaker] = (this.state.market.repStanding[sig.rewardRepMaker] ?? 0) + 45;
    this.addLog('Dispatch', `Answered ${sig.handle}'s Distress Signal in ${sig.zone}: +${sig.rewardCr} Cr, +${sig.rewardScrap} Scrap, +45 Rep.`, 'rare', undefined, { handle: sig.handle });
    this.pushNotification('distress', 'Distress Assisted', `${sig.handle} thanked you in ${sig.zone} (+${sig.rewardCr} Cr).`, sig.handle);
    audio.playLootChime(false);
    this.emit();
    return { ok: true, message: `Assisted ${sig.handle}! +${sig.rewardCr} Cr, +${sig.rewardScrap} Scrap` };
  }

  public markAllNotificationsRead(): void {
    this.state.social.notifications.forEach((n) => {
      n.read = true;
    });
    this.emit();
  }

  public sendCrewPing(pingText: string): ActionResult {
    const clean = pingText.trim().slice(0, 64);
    if (!clean) return { ok: false };
    const selfHandle = `@${this.state.account.handle}`;
    this.state.social.crew.log.unshift({
      id: uid('clog'),
      ts: Date.now(),
      handle: selfHandle,
      text: clean,
    });
    if (this.state.social.crew.log.length > 25) this.state.social.crew.log.length = 25;
    // Simulated crewmate echo
    const replies: Record<string, string> = {
      'GG!': 'Right back at you — +5% Crew Synergy rolling!',
      'Nice Drop!': 'RNG smiling on the squad today!',
      'Need Repair': 'Post it on the Repair Board, I got Hull Patch Kits ready.',
      'Boss Up!': 'Loaded Pre-Fight Overdrive — tear that Goliath down!',
    };
    if (replies[clean]) {
      const responder = this.state.social.crew.members[0]?.handle ?? '@RustViper';
      this.state.social.crew.log.unshift({
        id: uid('clog'),
        ts: Date.now() + 100,
        handle: responder,
        text: replies[clean],
      });
    }
    this.emit();
    return { ok: true, message: `Crew ping sent: ${clean}` };
  }

  public borrowCrewStashItem(stashId: string): ActionResult {
    const entry = this.state.social.crew.stash.find((s) => s.id === stashId);
    if (!entry) return { ok: false, message: 'Loaner item not found.' };
    if (entry.borrowedBy) return { ok: false, message: `Already borrowed by ${entry.borrowedBy}.` };
    const selfHandle = `@${this.state.account.handle}`;
    entry.borrowedBy = selfHandle;
    const copy: GearItem = { ...entry.item, id: `loan_${entry.id}`, locked: true };
    if (!this.state.inventory.some((i) => i.id === copy.id)) {
      this.state.inventory.unshift(copy);
    }
    this.state.social.crew.log.unshift({
      id: uid('clog'),
      ts: Date.now(),
      handle: selfHandle,
      text: `Borrowed ${entry.item.name} from ${entry.owner}'s Crew Stash.`,
    });
    this.addLog('Loot', `Borrowed Crew Stash loaner: ${entry.item.name} (from ${entry.owner}).`, entry.item.rarity, undefined, { handle: entry.owner });
    this.emit();
    return { ok: true, message: `Borrowed ${entry.item.name} into Bag!` };
  }

  public returnCrewStashItem(stashId: string): ActionResult {
    const entry = this.state.social.crew.stash.find((s) => s.id === stashId);
    if (!entry || !entry.borrowedBy) return { ok: false, message: 'Item is not currently borrowed.' };
    const loanId = `loan_${entry.id}`;
    // Unequip from all hunters if equipped
    for (const hid of HUNTER_IDS) {
      const h = this.state.hunters[hid];
      for (const slot of GEAR_SLOTS) {
        if (h.loadout[slot] === loanId) delete h.loadout[slot];
      }
    }
    this.state.inventory = this.state.inventory.filter((i) => i.id !== loanId);
    entry.borrowedBy = null;
    this.state.social.crew.log.unshift({
      id: uid('clog'),
      ts: Date.now(),
      handle: `@${this.state.account.handle}`,
      text: `Returned ${entry.item.name} to Crew Stash.`,
    });
    this.emit();
    return { ok: true, message: `Returned ${entry.item.name} to Crew Stash.` };
  }

  public togglePublicLog(): ActionResult {
    this.state.social.publicLogEnabled = !this.state.social.publicLogEnabled;
    this.emit();
    return { ok: true, message: this.state.social.publicLogEnabled ? 'Activity Log set to PUBLIC broadcast' : 'Activity Log set to PRIVATE' };
  }

  public exportActivityLog(format: 'json' | 'csv'): string {
    if (format === 'json') {
      return JSON.stringify(
        {
          handle: `@${this.state.account.handle}`,
          exportedAt: new Date().toISOString(),
          entries: this.state.activityLog,
          marketHistory: this.state.market.history,
          deathForensics: this.state.social.deathForensics,
        },
        null,
        2,
      );
    }
    const header = 'timestamp,tag,visibility,rarity,odds,text';
    const rows = this.state.activityLog.map((l) => {
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
      return [
        new Date(l.ts).toISOString(),
        l.tag,
        l.isPublic === false ? 'private' : 'public',
        l.rarity ?? '',
        l.odds ?? '',
        l.text,
      ]
        .map(esc)
        .join(',');
    });
    return [header, ...rows].join('\n');
  }

  // ===== PvP Market (Auctions, Buy Orders, Haggle, Tips), Syndicate Wars & Bounties =====

  public placeAuctionBid(listingId: string, bidCr: number): ActionResult {
    const lst = this.state.market.listings.find((l) => l.id === listingId && l.listingKind === 'auction');
    if (!lst) return { ok: false, message: 'Auction not found.' };
    const minBid = Math.max(lst.currentBidCr ?? lst.unitPriceCr, 100) + 150;
    if (bidCr < minBid) return { ok: false, message: `Minimum bid is ${minBid.toLocaleString()} Cr.` };
    if (this.state.wallet.credits < bidCr) return { ok: false, message: 'Not enough Credits for bid escrow.' };

    const prevBidder = lst.highestBidder;
    this.state.wallet.credits -= bidCr;
    lst.currentBidCr = bidCr;
    lst.highestBidder = `@${this.state.account.handle}`;
    lst.bidCount = (lst.bidCount ?? 0) + 1;

    // 60s Snipe Protection
    const now = Date.now();
    let snipeMsg = '';
    if (lst.auctionEndsAt && lst.auctionEndsAt - now < 60_000) {
      lst.auctionEndsAt = now + 60_000;
      snipeMsg = ' · 60s Snipe Guard extended timer!';
    }
    this.addLog('Market', `Bid ${bidCr} Cr on ${lst.itemName} (Auction by ${lst.seller})${snipeMsg}`, lst.rarity, undefined, { handle: lst.seller });
    if (prevBidder && prevBidder !== `@${this.state.account.handle}`) {
      this.pushNotification('outbid', 'Leading Auction Bid', `You outbid ${prevBidder} on ${lst.itemName} at ${bidCr} Cr.${snipeMsg}`, prevBidder);
    }
    this.emit();
    return { ok: true, message: `Bid placed: ${bidCr.toLocaleString()} Cr!${snipeMsg}` };
  }

  public postBuyOrder(
    itemName: string,
    category: MarketListing['category'],
    rarity: Rarity,
    qty: number,
    unitPriceCr: number,
  ): ActionResult {
    const clean = itemName.trim();
    const q = Math.max(1, Math.min(20, Math.floor(qty)));
    const p = Math.max(50, Math.floor(unitPriceCr));
    const escrow = q * p;
    if (!clean) return { ok: false, message: 'Enter an item name for Buy Order.' };
    if (this.state.wallet.credits < escrow) return { ok: false, message: `Need ${escrow.toLocaleString()} Cr for Buy Order escrow.` };
    this.state.wallet.credits -= escrow;
    this.state.social.buyOrders.unshift({
      id: uid('wtb'),
      buyer: `@${this.state.account.handle}`,
      itemName: clean,
      category,
      rarity,
      qty: q,
      unitPriceCr: p,
      escrowCr: escrow,
      isMine: true,
      createdAt: Date.now(),
    });
    this.addLog('Market', `Posted WTB Buy Order: ${q}x ${clean} @ ${p} Cr/u (${escrow} Cr escrowed).`, rarity);
    this.emit();
    return { ok: true, message: `Buy Order posted (${escrow.toLocaleString()} Cr escrowed)` };
  }

  public cancelBuyOrder(orderId: string): ActionResult {
    const idx = this.state.social.buyOrders.findIndex((o) => o.id === orderId && o.isMine);
    if (idx < 0) return { ok: false, message: 'Buy Order not found.' };
    const [ord] = this.state.social.buyOrders.splice(idx, 1);
    this.state.wallet.credits += ord.escrowCr;
    this.addLog('Market', `Canceled WTB ${ord.itemName} — refunded ${ord.escrowCr} Cr escrow.`);
    this.emit();
    return { ok: true, message: `Refunded ${ord.escrowCr.toLocaleString()} Cr escrow` };
  }

  public fulfillBuyOrder(orderId: string): ActionResult {
    const idx = this.state.social.buyOrders.findIndex((o) => o.id === orderId && !o.isMine);
    if (idx < 0) return { ok: false, message: 'Buy Order unavailable.' };
    const ord = this.state.social.buyOrders[idx];
    const isScrapOrder = ord.itemName.trim().toLowerCase() === 'scrap';
    if (isScrapOrder) {
      if (this.state.wallet.scrap < ord.qty) {
        return { ok: false, message: `Need ${ord.qty} Scrap to fulfill.` };
      }
      this.state.wallet.scrap -= ord.qty;
    } else {
      const stk = this.state.stacks.find((s) => s.name.toLowerCase() === ord.itemName.toLowerCase());
      if (!stk || stk.qty < ord.qty) {
        return { ok: false, message: `Need ${ord.qty}x ${ord.itemName} in bag to fulfill.` };
      }
      stk.qty -= ord.qty;
    }
    const fee = Math.max(5, Math.round(ord.escrowCr * 0.05));
    const net = ord.escrowCr - fee;
    this.state.wallet.credits += net;
    this.state.lifetime.creditsEarned += net;
    this.state.lifetime.tradesCompleted += 1;
    this.state.social.buyOrders.splice(idx, 1);
    this.state.market.history.unshift({
      id: uid('tr'),
      ts: Date.now(),
      side: 'sell',
      itemName: `${ord.itemName} (x${ord.qty})`,
      priceCr: ord.escrowCr,
      feeCr: fee,
      counterparty: ord.buyer,
    });
    this.addLog('Market', `Fulfilled ${ord.buyer}'s WTB for ${ord.qty}x ${ord.itemName}: +${net} Cr (5% fee).`, ord.rarity, undefined, { handle: ord.buyer });
    this.pushNotification('sale', 'WTB Order Fulfilled', `Sold ${ord.qty}x ${ord.itemName} to ${ord.buyer} (+${net} Cr).`, ord.buyer);
    audio.playLootChime(false);
    this.emit();
    return { ok: true, message: `Fulfilled WTB! +${net.toLocaleString()} Cr` };
  }

  public submitHaggleOffer(
    listingId: string,
    offerCr: number,
  ): ActionResult<{ status: 'accepted' | 'countered' | 'declined'; counterCr?: number }> {
    const lst = this.state.market.listings.find((l) => l.id === listingId && !l.isMine);
    if (!lst) return { ok: false, message: 'Listing not found.' };
    const ask = lst.unitPriceCr * lst.qty;
    const offer = Math.max(50, Math.floor(offerCr));
    if (this.state.wallet.credits < offer) return { ok: false, message: 'Not enough Credits to back your offer.' };

    const ratio = offer / Math.max(1, ask);
    let status: 'accepted' | 'countered' | 'declined';
    let counterCr: number | undefined;

    if (ratio >= 0.88) {
      status = 'accepted';
      // Complete sale immediately at offered price
      this.state.wallet.credits -= offer;
      this.state.lifetime.tradesCompleted += 1;
      if (lst.gearData) {
        this.state.inventory.unshift({ ...lst.gearData, id: uid('itm'), locked: lst.rarity === 'legendary' });
      } else if (lst.category === 'scrap') {
        this.state.wallet.scrap += lst.qty;
      } else if (lst.stackId) {
        this.addStackQty(lst.stackId, lst.qty);
      } else if (lst.category === 'cores') {
        this.state.wallet.legendaryCores += lst.qty;
      } else if (lst.skinId && !this.state.ownedSkins.includes(lst.skinId)) {
        this.state.ownedSkins.push(lst.skinId);
      }
      this.state.market.listings = this.state.market.listings.filter((x) => x.id !== lst.id);
      this.state.market.history.unshift({
        id: uid('tr'),
        ts: Date.now(),
        side: 'buy',
        itemName: lst.itemName,
        priceCr: offer,
        counterparty: lst.seller,
      });
      this.addLog('Market', `Haggle ACCEPTED by ${lst.seller}: bought ${lst.itemName} for ${offer} Cr (saved ${ask - offer} Cr).`, lst.rarity, undefined, { handle: lst.seller });
    } else if (ratio >= 0.72) {
      status = 'countered';
      counterCr = Math.round((ask + offer) / 2);
      this.state.social.haggleOffers.unshift({
        id: uid('hag'),
        listingId: lst.id,
        itemName: lst.itemName,
        seller: lst.seller,
        offerCr: offer,
        counterCr,
        status: 'countered',
        ts: Date.now(),
      });
      this.pushNotification('sale', 'Counter-Offer Received', `${lst.seller} countered ${counterCr} Cr on ${lst.itemName}.`, lst.seller);
    } else {
      status = 'declined';
    }

    this.emit();
    return {
      ok: true,
      message:
        status === 'accepted'
          ? `${lst.seller} accepted ${offer.toLocaleString()} Cr!`
          : status === 'countered'
            ? `${lst.seller} countered at ${counterCr?.toLocaleString()} Cr!`
            : `${lst.seller} declined (offer too low vs ${ask.toLocaleString()} Cr).`,
      data: { status, counterCr },
    };
  }

  public acceptHaggleCounter(offerId: string): ActionResult {
    const idx = this.state.social.haggleOffers.findIndex((h) => h.id === offerId && h.status === 'countered');
    if (idx < 0) return { ok: false, message: 'Counter-offer expired.' };
    const offer = this.state.social.haggleOffers[idx];
    const price = offer.counterCr ?? offer.offerCr;
    const lst = this.state.market.listings.find((l) => l.id === offer.listingId);
    if (!lst) {
      this.state.social.haggleOffers.splice(idx, 1);
      this.emit();
      return { ok: false, message: 'Listing already sold.' };
    }
    if (this.state.wallet.credits < price) return { ok: false, message: `Need ${price.toLocaleString()} Cr.` };
    this.state.wallet.credits -= price;
    this.state.lifetime.tradesCompleted += 1;
    if (lst.gearData) this.state.inventory.unshift({ ...lst.gearData, id: uid('itm') });
    else if (lst.category === 'scrap') this.state.wallet.scrap += lst.qty;
    else if (lst.stackId) this.addStackQty(lst.stackId, lst.qty);
    else if (lst.category === 'cores') this.state.wallet.legendaryCores += lst.qty;
    this.state.market.listings = this.state.market.listings.filter((l) => l.id !== lst.id);
    this.state.social.haggleOffers.splice(idx, 1);
    this.state.market.history.unshift({
      id: uid('tr'),
      ts: Date.now(),
      side: 'buy',
      itemName: lst.itemName,
      priceCr: price,
      counterparty: lst.seller,
    });
    this.addLog('Market', `Accepted ${lst.seller}'s counter-offer: ${lst.itemName} for ${price} Cr.`, lst.rarity, undefined, { handle: lst.seller });
    this.emit();
    return { ok: true, message: `Purchased ${lst.itemName} for ${price.toLocaleString()} Cr!` };
  }

  public postServiceTicketWithTip(
    board: 'repair' | 'shield',
    targetId: string,
    rewardCr: number,
    tipCr: number,
    toBehavior?: ShieldBehavior,
  ): ActionResult {
    const cleanTip = Math.max(0, Math.floor(tipCr));
    if (cleanTip > 0 && this.state.wallet.credits < rewardCr + cleanTip) {
      return { ok: false, message: 'Not enough Credits for reward + tip escrow.' };
    }
    const res = this.postServiceTicket(board, targetId, rewardCr, toBehavior);
    if (!res.ok) return res;
    if (cleanTip > 0) {
      this.state.wallet.credits -= cleanTip;
      const list = board === 'repair' ? this.state.market.repairBoard : this.state.market.shieldBoard;
      if (list[0]) list[0].tipCr = cleanTip;
      this.addLog('Services', `Escrowed +${cleanTip} Cr speed/quality tip on service ticket.`);
      this.emit();
      return { ok: true, message: `${res.message} (+${cleanTip} Cr tip escrowed)` };
    }
    return res;
  }

  public pledgeSyndicate(maker: ManufacturerId): ActionResult {
    this.state.social.allegiance = maker;
    this.state.social.warPoints += 50;
    this.addLog('System', `Pledged to ${MANUFACTURERS[maker].name} for Weekly Syndicate Wars (+10% Rep Standing).`);
    this.emit();
    return { ok: true, message: `Pledged to ${MANUFACTURERS[maker].name}!` };
  }

  public claimSyndicateStipend(): ActionResult {
    if (!this.state.social.allegiance) return { ok: false, message: 'Pledge to a Manufacturer first.' };
    if (this.state.social.warStipendClaimed) return { ok: false, message: 'Weekly War Stipend already claimed.' };
    if (this.state.social.warPoints < 200) return { ok: false, message: 'Earn 200+ War Points via combat, duels, or turn-ins.' };
    this.state.social.warStipendClaimed = true;
    const payout = 1500;
    this.state.wallet.credits += payout;
    this.state.market.repStanding[this.state.social.allegiance] =
      (this.state.market.repStanding[this.state.social.allegiance] ?? 0) + 250;
    this.addLog('Earnings', `Claimed Weekly Syndicate War Stipend (${MANUFACTURERS[this.state.social.allegiance].name}): +${payout} Cr, +250 Standing.`);
    audio.playLootChime(true);
    this.emit();
    return { ok: true, message: `Claimed +${payout.toLocaleString()} Cr & +250 Standing!` };
  }

  public postRivalBounty(
    targetHandle: string,
    metric: 'endless' | 'power' | 'boss',
    targetValue: number,
    rewardCr: number,
  ): ActionResult {
    const handle = targetHandle.startsWith('@') ? targetHandle : `@${targetHandle}`;
    const rew = Math.max(300, Math.floor(rewardCr));
    if (this.state.wallet.credits < rew) return { ok: false, message: `Need ${rew.toLocaleString()} Cr for bounty escrow.` };
    this.state.wallet.credits -= rew;
    const obj =
      metric === 'endless'
        ? `Beat ${handle} Endless Depth (Reach D-${targetValue}+)`
        : metric === 'boss'
          ? `Clear ${targetValue}+ Foundry Bosses vs ${handle}`
          : `Reach ${targetValue}+ Combat Power vs ${handle}`;
    this.state.social.bounties.unshift({
      id: uid('bnt'),
      targetHandle: handle,
      poster: `@${this.state.account.handle}`,
      objective: obj,
      metric,
      targetValue,
      rewardCr: rew,
      status: 'open',
      isMine: true,
      createdAt: Date.now(),
    });
    this.addLog('System', `Posted Rival Bounty on ${handle}: ${obj} (${rew} Cr).`, undefined, undefined, { handle });
    this.emit();
    return { ok: true, message: `Bounty posted on ${handle} (-${rew.toLocaleString()} Cr)` };
  }

  public claimRivalBounty(bountyId: string): ActionResult {
    const b = this.state.social.bounties.find((x) => x.id === bountyId && x.status === 'open');
    if (!b) return { ok: false, message: 'Bounty unavailable.' };
    const stats = this.getComputedStats();
    const cur =
      b.metric === 'endless'
        ? this.state.lifetime.bestEndlessDepth
        : b.metric === 'boss'
          ? this.state.lifetime.bossesCleared
          : stats.power;
    if (cur < b.targetValue) {
      return { ok: false, message: `Progress ${cur}/${b.targetValue} — keep pushing to claim!` };
    }
    b.status = 'claimed';
    this.state.wallet.credits += b.rewardCr;
    this.state.lifetime.creditsEarned += b.rewardCr;
    this.addLog('Earnings', `Claimed Rival Bounty on ${b.targetHandle}: +${b.rewardCr} Cr!`, 'epic', undefined, { handle: b.targetHandle });
    this.pushNotification('bounty', 'Bounty Claimed!', `Collected ${b.rewardCr} Cr bounty on ${b.targetHandle}.`, b.targetHandle);
    audio.playLootChime(true);
    this.emit();
    return { ok: true, message: `Bounty claimed! +${b.rewardCr.toLocaleString()} Cr` };
  }

  // Guided Milestones, Hands-On Onboarding, Automation & Meta-Perks
  public claimMilestone(milestoneId: string): ActionResult {
    const def = GUIDED_MILESTONES.find((m) => m.id === milestoneId);
    if (!def) return { ok: false, message: 'Milestone not found.' };
    if (this.state.milestones.claimedIds.includes(milestoneId)) {
      return { ok: false, message: 'Milestone already claimed.' };
    }
    const prog = getMilestoneProgress(this.state, milestoneId);
    if (!prog.ready) {
      return { ok: false, message: `Not complete yet (${prog.label}).` };
    }
    this.state.milestones.claimedIds.push(milestoneId);
    this.state.wallet.credits += def.rewardCr;
    this.state.wallet.scrap += def.rewardScrap;
    this.state.lifetime.creditsEarned += def.rewardCr;
    if (def.rewardKeys) this.state.wallet.cacheKeys += def.rewardKeys;
    if (def.rewardTokens) this.state.account.cacheTokens += def.rewardTokens;
    if (def.rewardFuel) this.addStackQty('stk_fuel', def.rewardFuel);
    this.addLog('Earnings', `Milestone #${def.step} Complete: ${def.title} (${def.rewardLabel})!`, 'epic');
    audio.playMilestoneFanfare();
    this.emit();
    return { ok: true, message: `Milestone Claimed: ${def.rewardLabel}!` };
  }

  public toggleMilestonesCollapsed(): void {
    this.state.milestones.collapsed = !this.state.milestones.collapsed;
    this.emit();
  }

  public dismissMilestones(): void {
    this.state.milestones.dismissed = true;
    this.emit();
  }

  public reopenMilestones(): void {
    this.state.milestones.dismissed = false;
    this.state.milestones.collapsed = false;
    this.emit();
  }

  public claimOnboardingStep(): ActionResult {
    const ob = this.state.onboarding;
    if (!ob.active || ob.completed) return { ok: false, message: 'Onboarding already complete.' };
    const stepDef = ONBOARDING_STEPS[ob.step];
    if (!stepDef) {
      ob.active = false;
      ob.completed = true;
      this.emit();
      return { ok: true };
    }
    if (!isOnboardingStepReady(this.state, ob.step)) {
      return { ok: false, message: `Complete "${stepDef.title}" first, or tap Skip.` };
    }
    if (!ob.claimedSteps.includes(ob.step)) {
      ob.claimedSteps.push(ob.step);
      this.state.wallet.credits += stepDef.rewardCr;
      this.state.wallet.scrap += stepDef.rewardScrap;
      this.state.lifetime.creditsEarned += stepDef.rewardCr;
      if (stepDef.rewardKeys) this.state.wallet.cacheKeys += stepDef.rewardKeys;
      if (stepDef.rewardTokens) this.state.account.cacheTokens += stepDef.rewardTokens;
      if (stepDef.grantMedKits) this.addStackQty('stk_medkit', stepDef.grantMedKits);
      if (stepDef.grantStarterGear) {
        const starterDrop = generateGearItem({
          level: Math.max(4, this.state.account.level + 1),
          slot: 'primary',
          weaponType: 'Shotgun',
          rarity: 'epic',
          manufacturer: 'ironwood',
          nameOverride: 'Foundry Starter Rivet Breacher',
          forceQuirk: true,
        });
        this.grantLootItem(starterDrop, true, 'Starter Gift');
      }
      this.addLog('Earnings', `Starter Guide ${stepDef.tag}: ${stepDef.rewardText}`, 'rare');
    }
    audio.playMilestoneFanfare();
    if (ob.step >= ONBOARDING_STEPS.length - 1) {
      ob.active = false;
      ob.completed = true;
      this.emit();
      return { ok: true, message: `Starter Guide Complete! ${stepDef.rewardText} — Milestones unlocked!` };
    }
    ob.step += 1;
    this.emit();
    return { ok: true, message: `Claimed ${stepDef.rewardText}! Next: ${ONBOARDING_STEPS[ob.step].title}` };
  }

  public skipOnboarding(): ActionResult {
    this.state.onboarding.active = false;
    this.state.onboarding.skipped = true;
    this.emit();
    return { ok: true, message: 'Starter Guide skipped — Guided Milestones active.' };
  }

  public restartOnboarding(): ActionResult {
    this.state.onboarding.active = true;
    this.state.onboarding.skipped = false;
    this.state.onboarding.completed = false;
    this.state.onboarding.step = 0;
    this.emit();
    return { ok: true, message: 'Starter Guide restarted.' };
  }

  public dismissFirstFiveMinBanner(): void {
    this.state.onboarding.firstFiveMinBanner = false;
    this.state.onboarding.firstFiveMinDismissed = true;
    this.emit();
  }

  public toggleAutoRepeatBossEndless(): ActionResult {
    this.state.run.autoRepeatBossEndless = !this.state.run.autoRepeatBossEndless;
    this.emit();
    return { ok: true, message: `Auto-Repeat Boss / Endless ${this.state.run.autoRepeatBossEndless ? 'ON' : 'OFF'}` };
  }

  public toggleLockMutator(_mutatorId: SectorMutatorId): ActionResult {
    return { ok: false, message: 'Sector mutator locking is not part of Chef canonical Cache Rank.' };
  }

  /** OD-3: Chef's authoritative server tick cadence is 3 seconds. */
  public getServerTickIntervalSec(): number {
    return 3;
  }

  public getBenchQueueLimits(): { maxRunning: number; maxTotal: number } {
    const isWide = this.state.craft.benchTimeBankSec > 0;
    const maxRunning = isWide ? 3 : 1;
    const maxTotal = isWide ? 18 : 6;
    return { maxRunning, maxTotal };
  }

  // Backend-Ready Shared Adapter (Market, World Boss, Standings)
  public getSharedSnapshot(): SharedBackendSnapshot {
    return this.liveBackend.getSnapshot(this.state);
  }

  public async syncSharedBackend(
    scope: 'market' | 'worldBoss' | 'standings',
  ): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }> {
    const res =
      scope === 'market'
        ? await this.liveBackend.syncMarket(this.state)
        : scope === 'worldBoss'
          ? await this.liveBackend.syncWorldBoss(this.state)
          : await this.liveBackend.syncStandings(this.state);
    this.emit();
    return res;
  }
}

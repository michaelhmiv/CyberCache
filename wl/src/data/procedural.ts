// Deterministic procedural generation engine for CyberCache: Wasteland Loot.
// Handles modular 5-part weapons, manufacturer gimmicks, sector mutators,
// shifting sub-zones, enemy variants, branching encounters, and pixel-style SVG weapon sprites.

import type {
  ActiveEncounterState,
  ElementType,
  EnemyVariantId,
  GearItem,
  GlitchBehaviorId,
  ItemStats,
  ManufacturerId,
  SectorMutatorId,
  WeaponPartRoll,
  WeaponPartSlot,
  WeaponType,
} from '../types';
import {
  EXPANDED_WEAPON_PART_CATALOG,
  getDualElementCombo,
  GLITCH_BEHAVIORS,
} from './weaponVariations';
import { renderWeaponThumbHtml } from '../ui/weaponRenderer';

/** Fast deterministic 32-bit PRNG (Mulberry32) for backend-reproducible rolls. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededPick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

// ============================================================================
// 1. MANUFACTURER GIMMICKS & 6-PART MODULAR WEAPON SYSTEM (12 PARTS / SLOT)
// ============================================================================

export interface ManufacturerGimmickDef {
  manufacturer: ManufacturerId;
  name: string;
  shortTag: string;
  desc: string;
  accentHex: string;
  bodyHex: string;
  trimHex: string;
}

export const MANUFACTURER_GIMMICKS: Record<ManufacturerId, ManufacturerGimmickDef> = {
  redline: {
    manufacturer: 'redline',
    name: 'High-ROF Overdrive',
    shortTag: 'Overdrive',
    desc: 'Sustained combat ticks ramp fire rate +6%/tick (up to +30% DPS).',
    accentHex: '#ff5544',
    bodyHex: '#3b201c',
    trimHex: '#c94c38',
  },
  ironwood: {
    manufacturer: 'ironwood',
    name: 'Heavy-Caliber Crits',
    shortTag: 'Heavy Crit',
    desc: '+22% Crit Multiplier & crits shred 15% enemy armor.',
    accentHex: '#ffa01f',
    bodyHex: '#362717',
    trimHex: '#b87628',
  },
  blastforge: {
    manufacturer: 'blastforge',
    name: 'Explosive Splash',
    shortTag: 'Splash +18%',
    desc: 'Deals +18% explosive splash damage on hit (+28% vs Endless/Swarms).',
    accentHex: '#ff7733',
    bodyHex: '#3a2214',
    trimHex: '#d96226',
  },
  prismatek: {
    manufacturer: 'prismatek',
    name: 'Elemental Arc',
    shortTag: 'Elem Arc',
    desc: '+14% Status Chance & elevated Dual-Elemental / Glitch-Forged chance.',
    accentHex: '#3fd6e8',
    bodyHex: '#1b2b33',
    trimHex: '#46a8ba',
  },
  throwtech: {
    manufacturer: 'throwtech',
    name: 'Reload Detonation',
    shortTag: 'Mag Burst',
    desc: 'Every 3rd tick (end of mag cycle) detonates for +35% bonus burst.',
    accentHex: '#7ee342',
    bodyHex: '#23301c',
    trimHex: '#63a839',
  },
  helixworks: {
    manufacturer: 'helixworks',
    name: 'Ricochet Rounds',
    shortTag: 'Ricochet',
    desc: '30% chance on hit to ricochet rounds for +45% extra damage.',
    accentHex: '#b975ff',
    bodyHex: '#291f36',
    trimHex: '#8d59c9',
  },
};

export const WEAPON_PART_SLOTS: WeaponPartSlot[] = ['barrel', 'receiver', 'grip', 'sight', 'magazine', 'muzzle'];

export const WEAPON_PART_SLOT_LABELS: Record<WeaponPartSlot, string> = {
  barrel: 'Barrel',
  receiver: 'Receiver',
  grip: 'Grip',
  sight: 'Sight',
  magazine: 'Mag',
  muzzle: 'Muzzle/Cap',
};

const WEAPON_BASE_PROFILE: Record<WeaponType, { pellets: number; mag: number; reload: number; recoil: number; fireRate: number }> = {
  Shotgun: { pellets: 6, mag: 8, reload: 2.1, recoil: 58, fireRate: 1.6 },
  Pistol: { pellets: 1, mag: 14, reload: 1.4, recoil: 26, fireRate: 3.1 },
  SMG: { pellets: 1, mag: 32, reload: 1.7, recoil: 34, fireRate: 5.4 },
  Sniper: { pellets: 1, mag: 6, reload: 2.4, recoil: 64, fireRate: 1.1 },
  Launcher: { pellets: 1, mag: 4, reload: 3.1, recoil: 76, fireRate: 0.8 },
  Beam: { pellets: 1, mag: 40, reload: 1.9, recoil: 18, fireRate: 4.2 },
};

export function rollModularWeaponParts(
  seed: number,
  primaryMaker: ManufacturerId,
): WeaponPartRoll[] {
  const rng = createSeededRng(seed ^ 0x9e3779b9);
  return WEAPON_PART_SLOTS.map((slot) => {
    const pool = EXPANDED_WEAPON_PART_CATALOG[slot];
    // 45% chance a part matches the weapon's primary manufacturer (2 variants per maker),
    // 55% chance it rolls cross-manufacturer from all 12 distinct parts in the slot.
    const sameMakerPool = pool.filter((p) => p.manufacturer === primaryMaker);
    const tpl = rng() < 0.45 && sameMakerPool.length > 0 ? seededPick(rng, sameMakerPool) : seededPick(rng, pool);
    return {
      slot,
      manufacturer: tpl.manufacturer,
      name: tpl.name,
      visualStyle: tpl.visualStyle,
      statSummary: tpl.statSummary,
      mods: { ...tpl.mods },
    };
  });
}

export function applyWeaponPartsToStats(
  stats: ItemStats,
  weaponType: WeaponType,
  parts: WeaponPartRoll[],
  glitchForged: boolean,
  glitchBehavior?: GlitchBehaviorId,
  primaryElement?: ElementType,
  secondaryElement?: ElementType,
): { critMultBonusPct: number } {
  const base = WEAPON_BASE_PROFILE[weaponType] ?? WEAPON_BASE_PROFILE.Shotgun;
  let dmgPct = 0;
  let frPct = 0;
  let pelletBonus = 0;
  let recoilPct = 0;
  let reloadPct = 0;
  let critAdd = 0;
  let critMultPct = 0;
  let statusAdd = 0;
  let magPct = 0;

  for (const p of parts) {
    dmgPct += p.mods.damagePct ?? 0;
    frPct += p.mods.fireRatePct ?? 0;
    pelletBonus += p.mods.pelletBonus ?? 0;
    recoilPct += p.mods.recoilPct ?? 0;
    reloadPct += p.mods.reloadPct ?? 0;
    critAdd += p.mods.critChance ?? 0;
    critMultPct += p.mods.critMultPct ?? 0;
    statusAdd += p.mods.statusChance ?? 0;
    magPct += p.mods.magSizePct ?? 0;
  }

  if (glitchForged) {
    dmgPct += 10;
    statusAdd += 12;
    if (glitchBehavior) {
      const gb = GLITCH_BEHAVIORS[glitchBehavior];
      pelletBonus += gb.pelletBonus ?? 0;
      frPct += gb.fireRatePct ?? 0;
      reloadPct += gb.reloadPct ?? 0;
    }
  }

  if (primaryElement && secondaryElement) {
    const combo = getDualElementCombo(primaryElement, secondaryElement);
    if (combo) {
      statusAdd += combo.statusBonus;
    }
  }

  if (stats.damage) {
    stats.damage = Math.max(5, Math.round(stats.damage * (1 + dmgPct / 100)));
  }
  stats.fireRate = Number(Math.max(0.5, base.fireRate * (1 + frPct / 100)).toFixed(2));
  stats.pelletCount = Math.max(1, base.pellets + pelletBonus);
  stats.magSize = Math.max(2, Math.round(base.mag * (1 + magPct / 100)));
  stats.reloadSec = Number(Math.max(0.65, base.reload / Math.max(0.5, 1 + reloadPct / 100)).toFixed(2));
  stats.recoil = Math.max(6, Math.min(95, Math.round(base.recoil * (1 + recoilPct / 100))));
  stats.critChance = Math.min(70, (stats.critChance ?? 6) + critAdd);
  stats.statusChance = Math.min(95, (stats.statusChance ?? 8) + statusAdd);

  return { critMultBonusPct: critMultPct };
}

// ============================================================================
// 2. UNIFIED HIGH-DETAIL PIXEL-ART WEAPON RENDERER (DELEGATES TO STAGE RENDERER)
// ============================================================================

/**
 * Renders the unified high-detail pixel-art weapon thumbnail matching the live stage
 * renderer (crisp dark outlines, metallic bevels, elemental conduit glow, manufacturer finish).
 */
export function renderModularWeaponSvg(item: GearItem, width = 44, height = 28): string {
  return renderWeaponThumbHtml(item, width, height);
}

// ============================================================================
// 3. PROCEDURAL SECTOR MUTATORS, SHIFTING SUB-ZONES & ENEMY VARIANTS
// ============================================================================

export interface SectorMutatorDef {
  id: SectorMutatorId;
  name: string;
  shortTag: string;
  desc: string;
  color: string;
  weatherKind: 'acid' | 'float' | 'sparks' | 'lightning' | 'dust' | 'embers';
  dropLuckBonus: number;
  xpMult: number;
  scrapMult: number;
  creditsMult: number;
  hazardElement?: ElementType;
  enemyDmgMult: number;
  playerDpsMult: number;
}

export const SECTOR_MUTATORS: Record<SectorMutatorId, SectorMutatorDef> = {
  corrosive_squall: {
    id: 'corrosive_squall',
    name: 'Corrosive Squall',
    shortTag: 'Acid Rain',
    desc: '+15% Drop Luck, +20% Scrap · Acid rain (+10% enemy DMG)',
    color: '#7ee342',
    weatherKind: 'acid',
    dropLuckBonus: 15,
    xpMult: 1.05,
    scrapMult: 1.2,
    creditsMult: 1.0,
    hazardElement: 'corrosive',
    enemyDmgMult: 1.1,
    playerDpsMult: 1.0,
  },
  low_gravity: {
    id: 'low_gravity',
    name: 'Low-Gravity',
    shortTag: 'Low-G',
    desc: '+12% Player DPS, +15% XP · Floating salvage debris',
    color: '#9ce6ff',
    weatherKind: 'float',
    dropLuckBonus: 5,
    xpMult: 1.15,
    scrapMult: 1.0,
    creditsMult: 1.05,
    enemyDmgMult: 0.95,
    playerDpsMult: 1.12,
  },
  drone_swarm: {
    id: 'drone_swarm',
    name: 'Drone Swarm',
    shortTag: 'Swarm',
    desc: '+25% XP, +20% Credits · Dense hostile patrols (+12% enemy DMG)',
    color: '#ffa01f',
    weatherKind: 'sparks',
    dropLuckBonus: 10,
    xpMult: 1.25,
    scrapMult: 1.1,
    creditsMult: 1.2,
    enemyDmgMult: 1.12,
    playerDpsMult: 1.0,
  },
  ion_storm: {
    id: 'ion_storm',
    name: 'Ion Storm',
    shortTag: 'Ion Storm',
    desc: '+20% Drop Luck, +15% Credits · Shock surges (+8% enemy DMG)',
    color: '#4fd8ff',
    weatherKind: 'lightning',
    dropLuckBonus: 20,
    xpMult: 1.1,
    scrapMult: 1.0,
    creditsMult: 1.15,
    hazardElement: 'shock',
    enemyDmgMult: 1.08,
    playerDpsMult: 1.05,
  },
  scrap_surge: {
    id: 'scrap_surge',
    name: 'Scrap Surge',
    shortTag: 'Scrap +35%',
    desc: '+35% Scrap Yield, +10% Drop Luck · Rich ferrous dust winds',
    color: '#ffd21f',
    weatherKind: 'dust',
    dropLuckBonus: 10,
    xpMult: 1.0,
    scrapMult: 1.35,
    creditsMult: 1.1,
    enemyDmgMult: 1.0,
    playerDpsMult: 1.0,
  },
  thermal_vent: {
    id: 'thermal_vent',
    name: 'Thermal Vent',
    shortTag: 'Thermal',
    desc: '+18% Player DPS, +15% XP · Kiln heat (+15% enemy DMG)',
    color: '#ff7733',
    weatherKind: 'embers',
    dropLuckBonus: 8,
    xpMult: 1.15,
    scrapMult: 1.1,
    creditsMult: 1.0,
    hazardElement: 'fire',
    enemyDmgMult: 1.15,
    playerDpsMult: 1.18,
  },
};

export const SECTOR_MUTATOR_IDS: SectorMutatorId[] = [
  'corrosive_squall',
  'low_gravity',
  'drone_swarm',
  'ion_storm',
  'scrap_surge',
  'thermal_vent',
];

export function rollSectorMutators(seed: number, areaLevel: number): SectorMutatorId[] {
  const rng = createSeededRng(seed);
  const first = seededPick(rng, SECTOR_MUTATOR_IDS);
  // Higher level areas (Lv.16+) can roll 2 simultaneous mutators
  if (areaLevel >= 16 || rng() < 0.35) {
    const rest = SECTOR_MUTATOR_IDS.filter((m) => m !== first);
    const second = seededPick(rng, rest);
    return [first, second];
  }
  return [first];
}

export interface SubZoneDef {
  id: string;
  areaId: string;
  name: string;
  silhouette: 'foundry' | 'rail' | 'spire' | 'crane' | 'reactor' | 'bunker' | 'citadel';
  bonusLabel: string;
  xpMult: number;
  scrapMult: number;
  dropLuckBonus: number;
}

export const SHIFTING_SUBZONES: SubZoneDef[] = [
  // Dustwaste Frontier
  { id: 'sz_sunken_foundry', areaId: 'dustwaste_frontier', name: 'Sunken Foundry', silhouette: 'foundry', bonusLabel: '+15% Scrap', xpMult: 1.0, scrapMult: 1.15, dropLuckBonus: 4 },
  { id: 'sz_alkali_flats', areaId: 'dustwaste_frontier', name: 'Alkali Flats', silhouette: 'rail', bonusLabel: '+12% XP', xpMult: 1.12, scrapMult: 1.05, dropLuckBonus: 4 },
  { id: 'sz_buried_convoy', areaId: 'dustwaste_frontier', name: 'Buried Convoy', silhouette: 'bunker', bonusLabel: '+10% Drop Luck', xpMult: 1.05, scrapMult: 1.05, dropLuckBonus: 10 },
  // Redline Circuit
  { id: 'sz_signal_spire', areaId: 'redline_circuit', name: 'Signal Spire', silhouette: 'spire', bonusLabel: '+12% Drop Luck', xpMult: 1.05, scrapMult: 1.0, dropLuckBonus: 12 },
  { id: 'sz_collapsed_rail', areaId: 'redline_circuit', name: 'Collapsed Rail', silhouette: 'rail', bonusLabel: '+18% Scrap', xpMult: 1.0, scrapMult: 1.18, dropLuckBonus: 5 },
  { id: 'sz_scrappers_trough', areaId: 'redline_circuit', name: 'Overdrive Straight', silhouette: 'crane', bonusLabel: '+15% XP', xpMult: 1.15, scrapMult: 1.08, dropLuckBonus: 6 },
  // Ironwood Bastion
  { id: 'sz_gantry_overpass', areaId: 'ironwood_bastion', name: 'Gantry Overpass', silhouette: 'crane', bonusLabel: '+16% XP', xpMult: 1.16, scrapMult: 1.05, dropLuckBonus: 6 },
  { id: 'sz_winch_catwalk', areaId: 'ironwood_bastion', name: 'Winch Catwalk', silhouette: 'spire', bonusLabel: '+14% Drop Luck', xpMult: 1.06, scrapMult: 1.05, dropLuckBonus: 14 },
  { id: 'sz_skyline_derail', areaId: 'ironwood_bastion', name: 'Skyline Derail', silhouette: 'rail', bonusLabel: '+20% Scrap', xpMult: 1.05, scrapMult: 1.2, dropLuckBonus: 5 },
  // BlastForge Yards
  { id: 'sz_slag_pier', areaId: 'blastforge_yards', name: 'Slag Pier 4', silhouette: 'foundry', bonusLabel: '+22% Scrap', xpMult: 1.06, scrapMult: 1.22, dropLuckBonus: 6 },
  { id: 'sz_smelter_vat', areaId: 'blastforge_yards', name: 'Smelter Vat', silhouette: 'reactor', bonusLabel: '+18% XP', xpMult: 1.18, scrapMult: 1.08, dropLuckBonus: 8 },
  { id: 'sz_cinder_drydock', areaId: 'blastforge_yards', name: 'Cinder Drydock', silhouette: 'crane', bonusLabel: '+15% Drop Luck', xpMult: 1.08, scrapMult: 1.1, dropLuckBonus: 15 },
  // Prismatek Reactor
  { id: 'sz_arc_substation', areaId: 'prismatek_reactor', name: 'Arc Substation', silhouette: 'reactor', bonusLabel: '+18% Drop Luck', xpMult: 1.08, scrapMult: 1.05, dropLuckBonus: 18 },
  { id: 'sz_surge_conduit', areaId: 'prismatek_reactor', name: 'Surge Conduit', silhouette: 'spire', bonusLabel: '+20% XP', xpMult: 1.2, scrapMult: 1.08, dropLuckBonus: 8 },
  { id: 'sz_cryo_sump', areaId: 'prismatek_reactor', name: 'Cryo Sump', silhouette: 'bunker', bonusLabel: '+22% Scrap', xpMult: 1.08, scrapMult: 1.22, dropLuckBonus: 10 },
  // ThrowTech Dumpnet
  { id: 'sz_vault_airlock', areaId: 'throwtech_dumpnet', name: 'Drone Array', silhouette: 'bunker', bonusLabel: '+20% Drop Luck', xpMult: 1.1, scrapMult: 1.1, dropLuckBonus: 20 },
  { id: 'sz_riot_trench', areaId: 'throwtech_dumpnet', name: 'Scrap Trench', silhouette: 'rail', bonusLabel: '+22% XP', xpMult: 1.22, scrapMult: 1.1, dropLuckBonus: 8 },
  { id: 'sz_aegis_relay', areaId: 'throwtech_dumpnet', name: 'Relay Yard', silhouette: 'spire', bonusLabel: '+25% Scrap', xpMult: 1.1, scrapMult: 1.25, dropLuckBonus: 10 },
  // HelixWorks Labyrinth
  { id: 'sz_obsidian_throne', areaId: 'helixworks_labyrinth', name: 'Void Gallery', silhouette: 'citadel', bonusLabel: '+24% Drop Luck', xpMult: 1.15, scrapMult: 1.12, dropLuckBonus: 24 },
  { id: 'sz_core_kiln', areaId: 'helixworks_labyrinth', name: 'Modular Core', silhouette: 'foundry', bonusLabel: '+26% XP', xpMult: 1.26, scrapMult: 1.15, dropLuckBonus: 12 },
  { id: 'sz_omega_vaultway', areaId: 'helixworks_labyrinth', name: 'Omega Vaultway', silhouette: 'reactor', bonusLabel: '+28% Scrap', xpMult: 1.15, scrapMult: 1.28, dropLuckBonus: 15 },
];

export function getAreaSubZones(areaId: string): SubZoneDef[] {
  const list = SHIFTING_SUBZONES.filter((z) => z.areaId === areaId);
  return list.length > 0 ? list : SHIFTING_SUBZONES.slice(0, 3);
}

export interface EnemyVariantDef {
  id: EnemyVariantId;
  label: string;
  color: string;
  hpMult: number;
  dmgMult: number;
  lootBonusPct: number;
  xpMult: number;
}

export const ENEMY_VARIANTS: Record<EnemyVariantId, EnemyVariantDef> = {
  standard: { id: 'standard', label: '', color: '#c2b096', hpMult: 1.0, dmgMult: 1.0, lootBonusPct: 0, xpMult: 1.0 },
  armored: { id: 'armored', label: 'Armored', color: '#ffa01f', hpMult: 1.35, dmgMult: 1.0, lootBonusPct: 20, xpMult: 1.2 },
  overcharged: { id: 'overcharged', label: 'Overcharged', color: '#4fd8ff', hpMult: 1.1, dmgMult: 1.25, lootBonusPct: 22, xpMult: 1.25 },
  toxic: { id: 'toxic', label: 'Toxic', color: '#7ee342', hpMult: 1.18, dmgMult: 1.15, lootBonusPct: 25, xpMult: 1.2 },
  swift: { id: 'swift', label: 'Swift', color: '#f07df2', hpMult: 0.85, dmgMult: 1.2, lootBonusPct: 16, xpMult: 1.18 },
};

export function rollEnemyVariant(seed: number, mutators: SectorMutatorId[]): EnemyVariantId {
  const rng = createSeededRng(seed);
  const r = rng();
  const eliteBias = mutators.includes('drone_swarm') || mutators.includes('ion_storm') ? 0.48 : 0.36;
  if (r > eliteBias) return 'standard';
  if (mutators.includes('corrosive_squall') && rng() < 0.45) return 'toxic';
  if (mutators.includes('ion_storm') && rng() < 0.45) return 'overcharged';
  return seededPick(rng, ['armored', 'overcharged', 'toxic', 'swift'] as const);
}

// ============================================================================
// 4. BRANCHING ENCOUNTER CHAINS
// ============================================================================

export function buildBranchingEncounter(
  chainId: 'vault_pod' | 'relay_beacon' | 'glitch_forge',
  step: number,
  subZoneName: string,
): ActiveEncounterState {
  if (chainId === 'vault_pod') {
    if (step === 1) {
      return {
        id: `enc_pod_1_${Date.now().toString(36)}`,
        chainId: 'vault_pod',
        step: 1,
        title: `Derelict Vault Pod · ${subZoneName}`,
        body: 'A half-buried supply pod hums with residual charge beneath the scrap.',
        tag: 'Chain 1/2',
        choices: [
          { id: 'crack', label: 'Force Seal', hint: 'Roll gear + risk elite', tone: 'primary' },
          { id: 'salvage', label: 'Strip Alloy', hint: '+Scrap & Essences', tone: 'default' },
          { id: 'push', label: 'Trace Conduit', hint: 'Leads to Sub-Vault', tone: 'cyan' },
        ],
      };
    }
    return {
      id: `enc_pod_2_${Date.now().toString(36)}`,
      chainId: 'vault_pod',
      step: 2,
      title: `Sub-Vault Chamber · ${subZoneName}`,
      body: 'The conduit opens onto a pressurized armory locker guarded by an Overcharged unit.',
      tag: 'Chain 2/2',
      choices: [
        { id: 'claim_armory', label: 'Raid Armory', hint: 'Epic+ Modular Weapon', tone: 'primary' },
        { id: 'overcharge_rig', label: 'Siphon Core', hint: '+22% DPS Sector Buff (3m)', tone: 'cyan' },
      ],
    };
  }

  if (chainId === 'relay_beacon') {
    return {
      id: `enc_rel_1_${Date.now().toString(36)}`,
      chainId: 'relay_beacon',
      step: 1,
      title: `Rogue Signal Spire · ${subZoneName}`,
      body: 'An automated salvage relay is broadcasting encrypted haul coordinates.',
      tag: 'Encounter',
      choices: [
        { id: 'hijack', label: 'Hijack Feed', hint: '+25% XP & Scrap (3m)', tone: 'cyan' },
        { id: 'salvage', label: 'Scrap Relay', hint: '+Scrap & Credits', tone: 'default' },
        { id: 'push', label: 'Summon Guard', hint: 'Elite spawn + Rare+ drop', tone: 'danger' },
      ],
    };
  }

  return {
    id: `enc_glt_1_${Date.now().toString(36)}`,
    chainId: 'glitch_forge',
    step: 1,
    title: `Glitch-Forged Anvil · ${subZoneName}`,
    body: 'A malfunctioning Prismatek fabricator sparks with dual-elemental flux.',
    tag: 'Rare Event',
    choices: [
      { id: 'stabilize', label: 'Forge Weapon', hint: 'Glitch-Forged Dual-Elem drop', tone: 'primary' },
      { id: 'harvest', label: 'Harvest Flux', hint: '+3 Essences + 20% Luck (3m)', tone: 'cyan' },
    ],
  };
}

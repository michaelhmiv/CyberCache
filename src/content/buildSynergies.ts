/**
 * Build synergies — manufacturer gear-set breakpoints and Overclock
 * Combos (Engagement PR-11). THE one source of truth for synergy math:
 * the mechanics snapshot, the DPS chain (through the shared bonus
 * record), the boss simulator, and every Chef engine consume the
 * resolution this module produces. Nothing recomputes synergy math in
 * a screen, a route, or an engine.
 *
 * ARCHITECTURE GUARDRAIL (docs/ARCHITECTURE.md §1): these breakpoints
 * are ITEMIZATION bonuses derived from the manufacturers of the gear
 * currently equipped. They are strictly separate from Manufacturer
 * Standing, which stays reputation / access / cosmetics only and never
 * grants stats. A synergy reads equipped items; Standing reads
 * lifetime allegiance. The two systems share a manufacturer name and
 * nothing else.
 *
 * Modifier vocabulary: the RAW skill-effect keys the rest of the game
 * already speaks (weaponDamage, attackSpeed, critChance, critDamage,
 * shieldDamageMod, armorDamageMod, statusChance, statusDamage,
 * survival). `applySynergyModifiers` is the single merge: it adds the
 * raw keys onto a bonus record AND folds the derived composites
 * (dps / shieldBreak / armorBreak) at exactly the weights
 * `computeSkillBonuses` uses, so a synergy moves the simulator, the
 * roaming chain, and the snapshot by the same amount everywhere.
 *
 * Counting rule: an equipped item counts toward a manufacturer when it
 * CARRIES that manufacturer tag. Weapons always carry one. Shields,
 * class mods, relics, and ordnance have always rolled one at
 * generation (the activity modules print it); PR-11 persists that
 * roll, so items generated after this change carry the tag and legacy
 * items without one simply do not count — no retroactive tagging, no
 * new RNG draws, seeded generation stays deterministic.
 */
import { SKILL_NODES } from '../constants/skillTrees';
import { Manufacturer } from '../types/game';
import type { ClassMod, Ordnance, Relic, Shield, Weapon } from '../types/items';

/** The raw modifier keys a synergy or combo may grant. */
export type SynergyModifierKey =
  | 'weaponDamage'
  | 'attackSpeed'
  | 'critChance'
  | 'critDamage'
  | 'shieldDamageMod'
  | 'armorDamageMod'
  | 'statusChance'
  | 'statusDamage'
  | 'survival';

export type SynergyModifiers = Partial<Record<SynergyModifierKey, number>>;

export interface ManufacturerBreakpointDef {
  pieces: 2 | 4;
  /** Player-facing breakpoint name, e.g. "Full Spectrum". */
  name: string;
  /** One-line mechanical hook (No-Paragraphs Law: a line, never prose). */
  hook: string;
  modifiers: SynergyModifiers;
}

export interface ManufacturerSynergyDef {
  manufacturer: Manufacturer;
  breakpoints: readonly [ManufacturerBreakpointDef, ManufacturerBreakpointDef];
}

export interface OverclockComboDef {
  id: string;
  name: string;
  hook: string;
  /** The legendary effect id (src/constants/legendaryEffects.ts) that must ride an EQUIPPED weapon. */
  legendaryEffectId: string;
  /** The skill node that must be active at effective points. */
  skillNodeId: string;
  /** Effective points required in the node (its own cap). */
  requiredPoints: number;
  modifiers: SynergyModifiers;
}

/**
 * The six manufacturer gear sets. Each maker's two breakpoints carry a
 * distinct mechanical hook in the maker's Borderlands idiom: Redline
 * is speed, Ironwood is staying power, BlastForge is status payload,
 * Prismatek is the crit engine, ThrowTech is shield-breaking ordnance
 * tempo, HelixWorks is barrier/armor science.
 */
export const MANUFACTURER_SYNERGIES: readonly ManufacturerSynergyDef[] = [
  {
    manufacturer: Manufacturer.Redline,
    breakpoints: [
      { pieces: 2, name: 'Redline Rhythm', hook: '+6% attack speed, +4% weapon damage', modifiers: { attackSpeed: 0.06, weaponDamage: 0.04 } },
      { pieces: 4, name: 'Crit Streak Ramp', hook: '+8% crit chance, +6% attack speed', modifiers: { critChance: 0.08, attackSpeed: 0.06 } },
    ],
  },
  {
    manufacturer: Manufacturer.Ironwood,
    breakpoints: [
      { pieces: 2, name: 'Heartwood Plating', hook: '+10% survival', modifiers: { survival: 0.1 } },
      { pieces: 4, name: 'Old-Growth Frame', hook: '+6% weapon damage, +10% survival', modifiers: { weaponDamage: 0.06, survival: 0.1 } },
    ],
  },
  {
    manufacturer: Manufacturer.BlastForge,
    breakpoints: [
      { pieces: 2, name: 'Forged Payload', hook: '+6% status chance, +15% status damage', modifiers: { statusChance: 0.06, statusDamage: 0.15 } },
      { pieces: 4, name: 'Full Detonation', hook: '+8% weapon damage, +15% status damage', modifiers: { weaponDamage: 0.08, statusDamage: 0.15 } },
    ],
  },
  {
    manufacturer: Manufacturer.Prismatek,
    breakpoints: [
      { pieces: 2, name: 'Prism Alignment', hook: '+5% crit chance', modifiers: { critChance: 0.05 } },
      { pieces: 4, name: 'Full Spectrum', hook: '+40% crit damage, +5% crit chance', modifiers: { critDamage: 0.4, critChance: 0.05 } },
    ],
  },
  {
    manufacturer: Manufacturer.ThrowTech,
    breakpoints: [
      { pieces: 2, name: 'Loose Grip', hook: '+8% status chance', modifiers: { statusChance: 0.08 } },
      { pieces: 4, name: 'Shieldbreaker Tempo', hook: '+25% shield damage, +6% status chance', modifiers: { shieldDamageMod: 0.25, statusChance: 0.06 } },
    ],
  },
  {
    manufacturer: Manufacturer.HelixWorks,
    breakpoints: [
      { pieces: 2, name: 'Helix Plating', hook: '+20% shield damage', modifiers: { shieldDamageMod: 0.2 } },
      { pieces: 4, name: 'Double Helix', hook: '+25% armor damage, +15% shield damage', modifiers: { armorDamageMod: 0.25, shieldDamageMod: 0.15 } },
    ],
  },
] as const;

function nodeCap(skillNodeId: string): number {
  return SKILL_NODES.find((n) => n.id === skillNodeId)?.maxPoints ?? 1;
}

function combo(
  id: string,
  name: string,
  hook: string,
  legendaryEffectId: string,
  skillNodeId: string,
  modifiers: SynergyModifiers,
): OverclockComboDef {
  return { id, name, hook, legendaryEffectId, skillNodeId, requiredPoints: nodeCap(skillNodeId), modifiers };
}

/**
 * Overclock Combos: a named legendary effect on an equipped weapon,
 * overclocked by a specific skill node held at EFFECTIVE points — so a
 * class mod that boosts the node can complete the combo, exactly like
 * it completes the node itself (`cc_skill_effective_points`).
 */
export const OVERCLOCK_COMBOS: readonly OverclockComboDef[] = [
  combo('full_ledger', 'Full Ledger', '+6% crit chance, +25% crit damage', 'the_accountant', 'gs_major_3', { critChance: 0.06, critDamage: 0.25 }),
  combo('glass_cannon_doctrine', 'Glass Cannon Doctrine', '+10% weapon damage, −10% survival', 'glass_sun', 'demo_keystone', { weaponDamage: 0.1, survival: -0.1 }),
  combo('ricochet_revival', 'Ricochet Revival', '+8% attack speed', 'ricochet_gospel', 'gs_major_2', { attackSpeed: 0.08 }),
  combo('thunder_audit', 'Thunder Audit', '+8% status chance, +20% status damage', 'thunder_receipt', 'gs_major_4', { statusChance: 0.08, statusDamage: 0.2 }),
  combo('debt_spiral', 'Debt Spiral', '+6% weapon damage, +5% status chance', 'debt_collector', 'scav_keystone', { weaponDamage: 0.06, statusChance: 0.05 }),
  combo('salvage_doctrine', 'Salvage Doctrine', '+5% crit chance, +4% weapon damage', 'salvage_rights', 'scav_major_4', { critChance: 0.05, weaponDamage: 0.04 }),
  combo('warranty_fraud', 'Warranty Fraud', '+12% survival', 'insurance_fraud_weapon', 'fix_major_1', { survival: 0.12 }),
  combo('second_shift', 'Second Shift', '+6% attack speed, +8% survival', 'second_opinion', 'fix_keystone', { attackSpeed: 0.06, survival: 0.08 }),
  combo('molten_mandate', 'Molten Mandate', '+30% status damage', 'molten_core', 'demo_major_3', { statusDamage: 0.3 }),
  combo('cluster_doctrine', 'Cluster Doctrine', '+7% status chance, +5% weapon damage', 'chain_lightning', 'demo_major_4', { statusChance: 0.07, weaponDamage: 0.05 }),
] as const;

/** An equipped item reduced to what synergy counting reads. */
export interface SynergyGearInput {
  weapons?: readonly (Weapon | null | undefined)[];
  shield?: Shield | null;
  classMod?: ClassMod | null;
  relic?: Relic | null;
  ordnance?: Ordnance | null;
}

export interface ActiveSynergy {
  manufacturer: Manufacturer;
  pieces: 2 | 4;
  name: string;
  hook: string;
  modifiers: SynergyModifiers;
}

export interface ActiveCombo {
  id: string;
  name: string;
  hook: string;
  legendaryEffectId: string;
  skillNodeId: string;
  modifiers: SynergyModifiers;
}

export interface BuildSynergyResolution {
  /** Equipped items carrying each manufacturer tag (0–7). */
  counts: Partial<Record<Manufacturer, number>>;
  activeSynergies: ActiveSynergy[];
  activeCombos: ActiveCombo[];
  /** Summed raw modifiers across every active breakpoint and combo. */
  modifiers: Record<string, number>;
}

function manufacturerTagOf(item: unknown): Manufacturer | null {
  if (!item || typeof item !== 'object') return null;
  const tag = (item as { manufacturer?: unknown }).manufacturer;
  if (typeof tag !== 'string') return null;
  return (Object.values(Manufacturer) as string[]).includes(tag) ? (tag as Manufacturer) : null;
}

function addModifiers(into: Record<string, number>, modifiers: SynergyModifiers): void {
  for (const [key, value] of Object.entries(modifiers)) {
    if (typeof value === 'number' && value !== 0) into[key] = (into[key] ?? 0) + value;
  }
}

/**
 * Resolve a build's synergies from its equipped gear and the hunter's
 * EFFECTIVE skill points. Pure and total: the same inputs produce the
 * same resolution on the client snapshot and on the Chef.
 */
export function resolveBuildSynergies(
  gear: SynergyGearInput,
  effectiveSkillPoints: Record<string, number> | null | undefined,
): BuildSynergyResolution {
  const items: unknown[] = [
    ...(gear.weapons ?? []),
    gear.shield,
    gear.classMod,
    gear.relic,
    gear.ordnance,
  ];
  const counts: Partial<Record<Manufacturer, number>> = {};
  const equippedEffectIds = new Set<string>();
  for (const item of items) {
    const tag = manufacturerTagOf(item);
    if (tag) counts[tag] = (counts[tag] ?? 0) + 1;
    const effectId = (item as { legendaryEffectId?: unknown } | null)?.legendaryEffectId;
    if (typeof effectId === 'string' && effectId) equippedEffectIds.add(effectId);
  }

  const activeSynergies: ActiveSynergy[] = [];
  const modifiers: Record<string, number> = {};
  for (const def of MANUFACTURER_SYNERGIES) {
    const count = counts[def.manufacturer] ?? 0;
    for (const bp of def.breakpoints) {
      if (count >= bp.pieces) {
        activeSynergies.push({
          manufacturer: def.manufacturer,
          pieces: bp.pieces,
          name: bp.name,
          hook: bp.hook,
          modifiers: bp.modifiers,
        });
        addModifiers(modifiers, bp.modifiers);
      }
    }
  }

  const points = effectiveSkillPoints ?? {};
  const activeCombos: ActiveCombo[] = [];
  for (const def of OVERCLOCK_COMBOS) {
    if (!equippedEffectIds.has(def.legendaryEffectId)) continue;
    if ((points[def.skillNodeId] ?? 0) < def.requiredPoints) continue;
    activeCombos.push({
      id: def.id,
      name: def.name,
      hook: def.hook,
      legendaryEffectId: def.legendaryEffectId,
      skillNodeId: def.skillNodeId,
      modifiers: def.modifiers,
    });
    addModifiers(modifiers, def.modifiers);
  }

  return { counts, activeSynergies, activeCombos, modifiers };
}

/**
 * The DPS composite of a raw synergy modifier record, at the weights
 * `computeSkillBonuses` folds skill effects into `dps` with
 * (critChance ×0.5, critDamage ×0.5, attackSpeed ×0.3, weaponDamage ×1).
 * Every consumer folds synergy DPS through this one function.
 */
export function synergyCompositeDps(modifiers: Record<string, number>): number {
  return (
    (modifiers.weaponDamage ?? 0) +
    (modifiers.critChance ?? 0) * 0.5 +
    (modifiers.critDamage ?? 0) * 0.5 +
    (modifiers.attackSpeed ?? 0) * 0.3
  );
}

/**
 * THE merge. Adds raw synergy modifiers onto a skill-bonus record and
 * folds the derived composites (`dps`, `shieldBreak`, `armorBreak`)
 * the engines actually price, at the same weights computeSkillBonuses
 * uses. Mutates and returns the target. Callers pass a record they own
 * (routes and engines copy before merging); the snapshot folds through
 * `synergyCompositeDps` + the raw keys directly.
 */
export function applySynergyModifiers(
  target: Record<string, number>,
  modifiers: Record<string, number>,
): Record<string, number> {
  addModifiers(target, modifiers as SynergyModifiers);
  target.dps = (target.dps ?? 0) + synergyCompositeDps(modifiers);
  target.shieldBreak = (target.shieldBreak ?? 0) + (modifiers.shieldDamageMod ?? 0);
  target.armorBreak = (target.armorBreak ?? 0) + (modifiers.armorDamageMod ?? 0);
  return target;
}

/** Display helpers shared by the strip, the sheet, and the profile. */
export function synergyBreakpointKey(manufacturer: Manufacturer, pieces: 2 | 4): string {
  return `${manufacturer}:${pieces}`;
}

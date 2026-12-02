/**
 * serverLoadout — build engine inputs from the server's OWN records.
 *
 * Trust hardening (Phase 0 Slice 6): the roaming claim and verify-boss
 * routes used to pass the request body's `equippedGear` /
 * per-slot gear objects and `skillBonuses` straight into the engines.
 * The engines re-derived modifiers from whatever gear they were
 * handed (internal consistency) but never checked the player OWNED
 * that gear or had earned those skill bonuses — a forged body with
 * god-tier gear fabricated claim payouts and boss victories.
 *
 * The routes now derive both inputs here, from the gameplay store's
 * records (item_instances rows with runtime_state 'equipped' +
 * profiles.skill_spends), exactly the derivation offline settlement
 * has used since Slice 3. Body copies are ignored for all economy
 * math. This module is the one owner of that derivation: slot
 * identification mirrors the engines' structural predicates so the
 * derived loadout is the loadout the engines think it is.
 */
import { type ClassModBoosts } from '../../lib/skills/skillBonuses';
import {
  activeHunterId,
  computeHunterSkillBonuses,
  effectivePointsForHunter,
  type HunterId,
} from '../../lib/hunters/hunters';
import {
  applySynergyModifiers,
  resolveBuildSynergies,
  type BuildSynergyResolution,
  type SynergyGearInput,
} from '../../content/buildSynergies';
import type { ClassMod, GearItem, Ordnance, Relic, Shield, Weapon } from '../../types/items';
import type { EquippedItemEntry } from './store';

/**
 * The manufacturer the standing use-drip pays (0043): the PRIMARY
 * weapon's manufacturer, derived exactly the way the Chef derives
 * the primary weapon — the first weapon-typed entry of the
 * slot-ordered equipped array. Only the weapon slot drips; shields,
 * class mods, relics, and ordnance never do. Null when no weapon is
 * equipped or the weapon carries no manufacturer stamp.
 */
export function equippedWeaponManufacturer(equippedGear: GearItem[]): string | null {
  const weapon = (equippedGear ?? []).find(
    (g): g is Weapon => 'weaponType' in g,
  );
  const manufacturer = weapon?.manufacturer;
  return typeof manufacturer === 'string' && manufacturer.length > 0 ? manufacturer : null;
}

/** Class mod boosts (treeBonus + nodeBoosts) from a flat gear array. */
export function classModBoostsFromGear(equippedGear: GearItem[]): ClassModBoosts {  const equippedClassMod = equippedGear.find(
    (g): g is ClassMod => 'treeBonus' in g,
  );
  return equippedClassMod
    ? { treeBonus: equippedClassMod.treeBonus, nodeBoosts: { ...equippedClassMod.nodeBoosts } }
    : { nodeBoosts: {} };
}

/**
 * The skillBonuses record the engines consume, rebuilt from the
 * server's records: profiles.skill_spends + the equipped class mod's
 * boosts, through the one hunter derivation the client store's
 * getBonuses() also delegates to — so a derived record equals what an
 * honest client would have reported.
 *
 * Reshape slice (a): the derivation reads the ACTIVE hunter's spend
 * subset + that hunter's base perk. Callers that hold the profile row
 * pass its hunter context (active_hunter_id / action_skill_selection)
 * as `hunter`; callers without one get the conversion default (the
 * selection's hunter, else Vesper Cole) — the same default migration
 * 0097 seeds profiles.active_hunter_id with.
 */
export function skillBonusesFromRecords(
  equippedGear: GearItem[],
  skillSpends: Record<string, number>,
  hunter?: HunterId | { active_hunter_id?: string | null; action_skill_selection?: string | null } | null,
): Record<string, number> {
  const hunterId =
    typeof hunter === 'string' ? hunter : activeHunterId(hunter ?? undefined);
  const bonuses = computeHunterSkillBonuses(skillSpends, classModBoostsFromGear(equippedGear), hunterId);
  // Build synergies (PR-11): folded into the SAME derived record, so
  // every engine that prices from this derivation — roaming, boss,
  // endless, offline settlement, extraction, and the World Boss route
  // (PR-08, which builds its sim record here) — prices manufacturer
  // breakpoints and Overclock Combos identically, from the one
  // resolution in src/content/buildSynergies.ts. This is itemization
  // from equipped gear, NOT Manufacturer Standing (reputation only).
  return applySynergyModifiers(bonuses, synergyModifiersFromRecords(equippedGear, skillSpends, hunterId));
}

/** Slot-shape classification of a flat equipped array for the synergy resolver. */
export function synergyGearFromEquipped(equippedGear: GearItem[]): SynergyGearInput {
  const weapons = equippedGear.filter((g): g is Weapon => 'weaponType' in g);
  const shield = equippedGear.find((g): g is Shield => 'mitigation' in g);
  const classMod = equippedGear.find((g): g is ClassMod => 'treeBonus' in g);
  const ordnance = equippedGear.find(
    (g): g is Ordnance => 'damage' in g && !('weaponType' in g),
  );
  const relic = equippedGear.find(
    (g): g is Relic =>
      'affixes' in g && !('weaponType' in g) && !('damage' in g) && !('hp' in g) && !('treeBonus' in g),
  );
  return { weapons, shield, classMod, relic, ordnance };
}

/**
 * The synergy half of the derivation on its own (PR-11): resolves
 * breakpoints + combos from server records — equipped gear for the
 * manufacturer tags and effect ids, EFFECTIVE skill points (spends +
 * class-mod boosts, hunter-scoped) for the combo nodes, exactly the
 * points the skill derivation above prices.
 */
export function synergyResolutionFromRecords(
  equippedGear: GearItem[],
  skillSpends: Record<string, number>,
  hunter?: HunterId | { active_hunter_id?: string | null; action_skill_selection?: string | null } | null,
): BuildSynergyResolution {
  const hunterId =
    typeof hunter === 'string' ? hunter : activeHunterId(hunter ?? undefined);
  const effective = effectivePointsForHunter(skillSpends, classModBoostsFromGear(equippedGear), hunterId);
  return resolveBuildSynergies(synergyGearFromEquipped(equippedGear), effective);
}

export function synergyModifiersFromRecords(
  equippedGear: GearItem[],
  skillSpends: Record<string, number>,
  hunter?: HunterId | { active_hunter_id?: string | null; action_skill_selection?: string | null } | null,
): Record<string, number> {
  return synergyResolutionFromRecords(equippedGear, skillSpends, hunter).modifiers;
}

/** Per-slot gear fields the boss sim consumes (BossSimulationInput minus boss/intent fields). */
export interface BossLoadoutSlots {
  primary: Weapon | null;
  secondary: Weapon | null;
  heavy: Weapon | null;
  ordnance: Ordnance | null;
  shield: Shield | null;
  classMod: ClassMod | null;
  relic: Relic | null;
}

/**
 * A stored weapon payload the engines can actually price. Mirrors
 * the client adapter's rule (serverItemAdapter): a weapon payload
 * missing its required numeric fields is corrupt/incomplete and is
 * rejected rather than patched with defaults, or the sim would
 * price NaN DPS for the slot instead. The one legitimate sparse
 * shape — the bootstrap Starter Pistol seed row (migration 0004) —
 * never reaches this guard: the stores repair it into the real
 * generated weapon before any derivation reads it
 * (src/server/lib/starterWeapon). What still arrives sparse is
 * corrupt data, and it prices as an empty slot.
 */
const REQUIRED_WEAPON_FIELDS = [
  'baseDamage',
  'attackSpeed',
  'critChance',
  'critDamage',
  'combatPower',
  'bossPower',
  'farmPower',
] as const;

export function isUsableWeaponPayload(item: GearItem): boolean {
  if (!('weaponType' in item)) return false;
  const record = item as unknown as Record<string, unknown>;
  return REQUIRED_WEAPON_FIELDS.every((field) => typeof record[field] === 'number');
}

/**
 * Map slot-tagged equipped entries onto the boss sim's per-slot
 * fields. Slot identity comes from the item_instances rows
 * (equipped_slot), NOT from array position: a weapon equipped only in
 * the secondary slot stays the secondary. If duplicate rows ever
 * claim one slot, the first (slot-order) row wins — matching the
 * single-equip invariant the loadout store maintains.
 */
export function bossSlotsFromEquipped(entries: EquippedItemEntry[]): BossLoadoutSlots {
  const bySlot = new Map<string, GearItem>();
  for (const entry of entries) {
    if (!bySlot.has(entry.slot)) bySlot.set(entry.slot, entry.item);
  }
  const weapon = (slot: string): Weapon | null => {
    const item = bySlot.get(slot);
    return item && isUsableWeaponPayload(item) ? (item as Weapon) : null;
  };
  const shield = bySlot.get('shield');
  const classMod = bySlot.get('classMod');
  const relic = bySlot.get('relic');
  const ordnance = bySlot.get('ordnance');
  return {
    primary: weapon('primary'),
    secondary: weapon('secondary'),
    heavy: weapon('heavy'),
    ordnance: ordnance && 'damage' in ordnance && !('weaponType' in ordnance) ? (ordnance as Ordnance) : null,
    shield: shield && 'mitigation' in shield ? (shield as Shield) : null,
    classMod: classMod && 'treeBonus' in classMod ? (classMod as ClassMod) : null,
    relic:
      relic && 'affixes' in relic && !('weaponType' in relic) && !('damage' in relic) && !('hp' in relic) && !('treeBonus' in relic)
        ? (relic as Relic)
        : null,
  };
}

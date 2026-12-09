/**
 * loadoutSurvival — pure effective DPS computation from gear + skill
 * multiplier. Used by the Chef server to re-derive DPS from equippedGear
 * instead of trusting client-supplied values.
 */
import { computeWeaponDps } from '@/lib/stats/dpsChain';
import type { GearItem, Weapon } from '@/types/items';

/**
 * Input type for pure DPS computation — no Zustand dependency.
 * Used by both the client (loadoutEffectiveDps) and the server
 * (claim route re-derivation) to ensure the server doesn't trust
 * client-supplied DPS values.
 */
export type EffectiveDpsInput = {
  weapons: Weapon[];
  ordnance: GearItem | null;
  relic: GearItem | null;
  classMod: GearItem | null;
  skillDpsMult: number;
  /**
   * Skill-tree status chance (Procedural Loads), forwarded to the
   * DPS chain per weapon. Optional: 0/omitted = pre-wiring behavior.
   */
  skillStatusChance?: number;
};

/**
 * Pure function that computes effective DPS from gear + skill multiplier.
 * No Zustand dependency — both client and server use this.
 *
 * This mirrors the logic that was previously inside loadoutEffectiveDps(),
 * extracted so the server can re-derive DPS from the equippedGear array
 * instead of trusting the client's effectiveDps value.
 */
export function computeEffectiveDpsFromGear(input: EffectiveDpsInput): number {
  const { weapons, ordnance, relic, classMod, skillDpsMult } = input;

  // 1. Weapon DPS (primary/secondary/heavy)
  let weaponDps = 0;
  let shieldBreakDps = 0;
  let armorBreakDps = 0;
  for (const weapon of weapons) {
    // Standard DPS through the chain; the skill status chance rides
    // the chain's own status step (identical to computeStandardDps
    // when skillStatusChance is 0).
    const std = computeWeaponDps({ weapon, bonusStatusChance: input.skillStatusChance ?? 0 });
    weaponDps += std * (1 + (weapon.waveDamageMod || 0));
    shieldBreakDps += std * Math.max(0, weapon.shieldDamageMod || 0);
    armorBreakDps += std * Math.max(0, weapon.armorDamageMod || 0);
  }

  // 2. Ordnance DPS (flat damage, scaled for idle cadence)
  let ordnanceDps = 0;
  if (ordnance && 'damage' in ordnance) {
    ordnanceDps = (ordnance as { damage: number }).damage * 0.3;
    shieldBreakDps += ((ordnance as { shieldDamage?: number }).shieldDamage ?? 0) * 0.3;
    armorBreakDps += ((ordnance as { armorDamage?: number }).armorDamage ?? 0) * 0.3;
  }

  // 3. Relic affixes — sum any damage-affecting stats
  // (activity waveDamageMod is summed once across allGear in Step 5 below.)
  let relicBonus = 0;
  if (relic && 'affixes' in relic && Array.isArray(relic.affixes)) {
    for (const affix of relic.affixes as Array<{ stat?: string; category?: string; subStats?: Record<string, number> }>) {
      if (affix.stat === 'bossDamageMod') {
        relicBonus += weaponDps * (affix as { value: number }).value;
      }
    }
  }

  // 4. ClassMod affixes — weaponDamage, critChance
  // (activity waveDamageMod is summed once across allGear in Step 5 below.)
  let classModBonus = 0;
  if (classMod && 'affixes' in classMod && Array.isArray(classMod.affixes)) {
    for (const affix of classMod.affixes as Array<{ stat?: string; value?: number; category?: string; subStats?: Record<string, number> }>) {
      if (affix.stat === 'weaponDamage') {
        classModBonus += weaponDps * (affix.value ?? 0);
      }
      if (affix.stat === 'critChance') {
        classModBonus += weaponDps * (affix.value ?? 0) * 0.5;
      }
    }
  }

  // 5. Activity modules on weapons (roaming waveDamageMod)
  let activityWaveBonus = 0;
  const allGear: GearItem[] = [...weapons, relic, classMod].filter((g): g is GearItem => Boolean(g));
  for (const item of allGear) {
    if (!('affixes' in item) || !Array.isArray(item.affixes)) continue;
    for (const affix of item.affixes as Array<{ category?: string; subStats?: Record<string, number> }>) {
      if (affix.category === 'activity' && affix.subStats?.waveDamageMod) {
        activityWaveBonus += affix.subStats.waveDamageMod;
      }
    }
  }
  weaponDps *= (1 + activityWaveBonus);

  // 6. Pool everything
  const total = weaponDps + ordnanceDps + shieldBreakDps + armorBreakDps + relicBonus + classModBonus;
  return total * skillDpsMult;
}

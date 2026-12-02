import { Element, Rarity, Manufacturer, DropSource } from '@/types/game';
import { type Shield, type Affix } from '@/types/items';
import { RARITIES } from '@/constants/rarities';
import { ELEMENTS } from '@/constants/elements';
import { createRNG, seededRandom, seededInt, pickWeighted, hashString } from '@/lib/utils/rng';
import { generateItemId } from '@/lib/utils/id';
import {
  generateActivityModule,
  pickActivityKind,
} from './activityModuleGenerator';
import { BASE_ACTIVITY_MODULE_CHANCE } from '@/content/activityModuleDefs';
import {
  applyShieldBehaviorGenerationStats,
  pickShieldBehavior,
} from '@/lib/combat/shieldBehaviors';
import { SHIELD_AFFIX_POOL, bakeShieldAffixes } from '@/lib/gear/affixPools';

const SHIELD_MANUFACTURERS: Manufacturer[] = [
  Manufacturer.Ironwood,
  Manufacturer.HelixWorks,
  Manufacturer.Prismatek,
  Manufacturer.ThrowTech,
  Manufacturer.Redline,
];

export function generateShield(level: number = 1, externalRng?: () => number, rarityWeights?: Partial<Record<Rarity, number>>): Shield {
  const seedBase = `shield_${level}_${Date.now()}_${Math.random()}`;
  const pixelSeed = hashString(seedBase);
  const rng = externalRng ?? createRNG(pixelSeed);

  const rarityKeys = Object.values(Rarity);
  const weights = rarityKeys.map((r) => rarityWeights?.[r] ?? RARITIES[r].dropWeight);
  const rarity = pickWeighted(rarityKeys, weights, rng);
  const rarityDef = RARITIES[rarity];

  const elemKeys = Object.values(Element);
  const element = pickWeighted(elemKeys, [1, 1, 1, 1, 1, 1], rng);

  // Pick a manufacturer: feeds the activity module AND persists on
  // the item as its gear-set breakpoint tag (PR-11).
  const shieldMfg = SHIELD_MANUFACTURERS[seededInt(0, SHIELD_MANUFACTURERS.length - 1, rng)];

  const baseHp = 150 + level * 30;
  const rarityHpMult = rarity === 'Common' ? 1 : rarity === 'Uncommon' ? 1.2 : rarity === 'Rare' ? 1.5 : rarity === 'Epic' ? 1.8 : 2.2;
  let hp = Math.round(baseHp * rarityHpMult * seededRandom(0.9, 1.1, rng));
  let rechargeRate = parseFloat((10 + level * 1.5).toFixed(1));
  let mitigation = parseFloat((0.05 + rarityDef.rollQualityBias * 0.002).toFixed(3));

  const affixCount = seededInt(rarityDef.affixCount.min, rarityDef.affixCount.max, rng);
  const affixes: Affix[] = [];
  // The pool is shared with reforge (src/lib/gear/affixPools.ts).
  for (let i = 0; i < affixCount; i++) {
    const def = SHIELD_AFFIX_POOL[seededInt(0, SHIELD_AFFIX_POOL.length - 1, rng)];
    const rollVal = seededInt(def.min, def.max, rng);
    affixes.push({
      id: `${def.stat}_${i}`,
      category: 'combat',
      stat: def.stat,
      value: rollVal / 100,
      displayText: def.text.replace('{v}', String(rollVal)),
    });
  }

  // Bake affixes into stats (the switch is shared with reforge).
  const baked = { hp, rechargeRate, mitigation };
  bakeShieldAffixes(baked, affixes);
  hp = baked.hp;
  rechargeRate = baked.rechargeRate;
  mitigation = baked.mitigation;

  // Roll activity module (procedural)
  const activityChance = BASE_ACTIVITY_MODULE_CHANCE
    + (rarity === Rarity.Uncommon ? 0.05 : rarity === Rarity.Rare ? 0.15 : rarity === Rarity.Epic ? 0.25 : rarity === Rarity.Legendary ? 0.35 : 0);
  if (seededRandom(0, 1, rng) < activityChance) {
    const activityKind = pickActivityKind('shield', rng);
    if (activityKind) {
      const module = generateActivityModule({
        itemLevel: level,
        itemRarity: rarity,
        manufacturer: shieldMfg,
        slot: 'shield',
        activityKind,
        rng,
      });
      if (module) {
        affixes.push(module);
      }
    }
  }

  const elementName = ELEMENTS[element].name;
  const name = `${elementName} ${shieldMfg} Shield Mk.${seededInt(1, 5, rng)}`;

  // Behavior archetype (Phase 2c) — derived from a hash of the item's
  // own seed-rolled fields, deliberately NOT from the rng stream: a
  // claim's tick stream is shared with the loot rolls that follow a
  // shield drop, and its determinism pins are load-bearing (the
  // vehicle slice set the precedent — new rolls never touch the main
  // stream). Every hash input is a function of the stream, so the
  // same seed still yields the same shield, behavior included. The
  // pick + the Turtle stat transform live in shieldBehaviors.ts, the
  // one owner shared with the engines and the UI.
  const behaviorRoll =
    hashString(
      `behavior|${rarity}|${element}|${name}|${hp}|${rechargeRate}|${mitigation}|${affixes
        .map((a) => `${a.stat}:${a.value}`)
        .join(',')}`,
    ) / 4294967296;
  const behavior = pickShieldBehavior(rarity, behaviorRoll);
  const behaviorStats = applyShieldBehaviorGenerationStats(behavior, { hp, rechargeRate });
  hp = behaviorStats.hp;
  rechargeRate = behaviorStats.rechargeRate;

  return {
    id: generateItemId(),
    name,
    level,
    rarity,
    hp,
    rechargeRate,
    mitigation,
    element,
    affixes,
    sourceTag: DropSource.WorldDrop,
    isLocked: false,
    pixelSeed,
    behavior,
    // PR-11: persist the manufacturer rolled above (it already fed
    // the activity module) so the shield counts toward gear-set
    // breakpoints. No new RNG draw — determinism is unchanged.
    manufacturer: shieldMfg,
  };
}

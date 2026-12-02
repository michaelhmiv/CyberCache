/**
 * revealTradeDelta — pure helper for ChestScreen's inline Compare delta strip.
 *
 * Delegates 100% of stat, DPS, break, HP, and non-numeric comparison math to
 * the canonical "The Trade" engine (`assembleStatSummaryInput` +
 * `buildSwapComparison` -> `buildCharacterMechanicsSnapshot` / `dpsChain`).
 * Zero local DPS or stat formulas.
 *
 * FREEZE RULE: called ONLY on settled reveal card(s) (1 card for single open,
 * up to 5 for Open ×5), memoized per card — never in inventory/market lists.
 */
import { qualifiedActionSkillTrees } from '@/content/actionSkills';
import { classModBoostsOf } from '@/lib/skills/skillBonuses';
import {
  assembleStatSummaryInput,
  type StatSummaryAssemblyState,
  type StatSummarySlot,
} from '@/lib/stats/assembleStatSummaryInput';
import {
  buildSwapComparison,
  type SwapComparison,
  type TradeMetricLine,
  type TradeNoteLine,
} from '@/lib/stats/buildSwapComparison';
import type { ClassMod, GearItem } from '@/types/items';

const WEAPON_SLOTS: readonly StatSummarySlot[] = ['primary', 'secondary', 'heavy'];

function isWeaponItem(item: GearItem): boolean {
  return 'weaponType' in item;
}
function isClassModItem(item: GearItem): item is ClassMod {
  return 'treeBonus' in item;
}
function isShieldItem(item: GearItem): boolean {
  return 'hp' in item && !isWeaponItem(item);
}
function isOrdnanceItem(item: GearItem): boolean {
  return 'damage' in item && 'effect' in item && !isWeaponItem(item);
}

/**
 * Resolve the comparison slot and currently equipped item for any GearItem.
 * Matches GearTradeTape's convention:
 *  - Weapons trade against primary (or the first occupied weapon slot).
 *  - Shields, Class Mods, Ordnance, and Relics trade against their own slot.
 *  - Returns null when the candidate is already equipped (no trade against self).
 */
export function resolveRevealTradeSlot(
  state: StatSummaryAssemblyState,
  candidate: GearItem,
): { slot: StatSummarySlot; currentItem: GearItem | undefined } | null {
  if (isWeaponItem(candidate)) {
    const equippedIdx = state.weapons.findIndex((w) => w?.id === candidate.id);
    if (equippedIdx >= 0) return null;
    const targetIdx = state.weapons[0] ? 0 : Math.max(0, state.weapons.findIndex((w) => !!w));
    return { slot: WEAPON_SLOTS[targetIdx], currentItem: state.weapons[targetIdx] };
  }
  if (isShieldItem(candidate)) {
    return state.shield?.id === candidate.id ? null : { slot: 'shield', currentItem: state.shield };
  }
  if (isClassModItem(candidate)) {
    return state.classMod?.id === candidate.id ? null : { slot: 'classMod', currentItem: state.classMod };
  }
  if (isOrdnanceItem(candidate)) {
    return state.ordnance?.id === candidate.id ? null : { slot: 'ordnance', currentItem: state.ordnance };
  }
  return state.relic?.id === candidate.id ? null : { slot: 'relic', currentItem: state.relic };
}

export interface RevealTradeSummary {
  slot: StatSummarySlot;
  currentItem: GearItem | undefined;
  comparison: SwapComparison;
  /** Compact headline metric deltas (gains + losses, max 4) for the inline strip. */
  headlineDeltas: TradeMetricLine[];
  /** Concise non-numeric highlights (Legendary / Action skill / Affix) when metrics are empty. */
  fallbackNotes: TradeNoteLine[];
}

export function buildRevealTradeSummary(
  state: StatSummaryAssemblyState,
  candidate: GearItem,
): RevealTradeSummary | null {
  const resolved = resolveRevealTradeSlot(state, candidate);
  if (!resolved) return null;

  const { slot, currentItem } = resolved;
  const currentInput = assembleStatSummaryInput(state);
  const candidateInput = assembleStatSummaryInput(state, { slot, item: candidate });
  const candidateBoosts =
    slot === 'classMod' ? classModBoostsOf(candidate as ClassMod) : state.classModBoosts;

  const comparison = buildSwapComparison(currentInput, candidateInput, {
    currentItem,
    candidateItem: candidate,
    spent: state.spent,
    currentQualified: qualifiedActionSkillTrees(state.spent, state.classModBoosts),
    candidateQualified: qualifiedActionSkillTrees(state.spent, candidateBoosts),
  });

  const gainMetrics = comparison.gains.filter((l): l is TradeMetricLine => l.kind === 'metric');
  const lossMetrics = comparison.losses.filter((l): l is TradeMetricLine => l.kind === 'metric');
  const headlineDeltas: TradeMetricLine[] = [];

  // Interleave top gains and losses so a mixed trade shows both sides cleanly.
  const maxLines = 4;
  for (let i = 0; headlineDeltas.length < maxLines && (i < gainMetrics.length || i < lossMetrics.length); i += 1) {
    if (i < gainMetrics.length && headlineDeltas.length < maxLines) headlineDeltas.push(gainMetrics[i]);
    if (i < lossMetrics.length && headlineDeltas.length < maxLines) headlineDeltas.push(lossMetrics[i]);
  }

  const fallbackNotes =
    headlineDeltas.length === 0
      ? [...comparison.gains, ...comparison.losses]
          .filter((l): l is TradeNoteLine => l.kind === 'note')
          .slice(0, 2)
      : [];

  return {
    slot,
    currentItem,
    comparison,
    headlineDeltas,
    fallbackNotes,
  };
}

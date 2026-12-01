import { collectionEntry, discoveryEntriesForItem } from '@/content/collections';
import {
  isStandingManufacturer,
  rarityMeetsMinimum,
  STANDING_LEVER_DEFAULTS,
  standingTurnInAward,
  type StandingStateView,
} from '@/content/manufacturerStanding';
import { legendaryEffectName } from '@/constants/legendaryEffects';
import { MANUFACTURER_SYNERGIES } from '@/content/buildSynergies';
import { Element } from '@/types/game';
import type { GearItem, Ordnance, Shield, Weapon } from '@/types/items';

export type RevealSynergyKind = 'collection' | 'standing' | 'build_pairing';

export interface RevealSynergyChip {
  kind: RevealSynergyKind;
  label: string;
  detail: string;
  tone: 'amber' | 'cyan' | 'purple';
}

export interface RevealSynergyContext {
  /** Pre-open known discovery keys (`${family}:${entry_key}`), or null when unloaded. */
  knownDiscoveryKeys: ReadonlySet<string> | null;
  /** Server-derived standing state view, or null when unloaded. */
  standingView: StandingStateView | null;
  /** Currently equipped items across all loadout slots. */
  equippedItems: readonly GearItem[];
}

export function discoveryKey(family: string, entryKey: string): string {
  return `${family}:${entryKey}`;
}

function isWeapon(item: GearItem): item is Weapon {
  return 'weaponType' in item;
}

function isShield(item: GearItem): item is Shield {
  return 'hp' in item && !('weaponType' in item);
}

function isOrdnance(item: GearItem): item is Ordnance {
  return 'damage' in item && 'effect' in item && !('weaponType' in item);
}

function buildCollectionChip(
  item: GearItem,
  knownDiscoveryKeys: ReadonlySet<string> | null,
): RevealSynergyChip | null {
  if (!knownDiscoveryKeys) return null;
  const entries = discoveryEntriesForItem(item, 'cache_forged');
  const unseen = entries.filter(
    (entry) => !knownDiscoveryKeys.has(discoveryKey(entry.family, entry.entry_key)),
  );
  if (unseen.length === 0) return null;
  const primary = unseen[0];
  const def = collectionEntry(primary.family, primary.entry_key);
  const name = def?.name ?? primary.entry_key;
  return {
    kind: 'collection',
    label: 'New Collection Entry',
    detail: unseen.length > 1 ? `${name} (+${unseen.length - 1})` : name,
    tone: 'amber',
  };
}

function buildStandingChip(
  item: GearItem,
  standingView: StandingStateView | null,
): RevealSynergyChip | null {
  if (!standingView) return null;
  const manufacturer = 'manufacturer' in item ? item.manufacturer : null;
  if (!isStandingManufacturer(manufacturer)) return null;
  const mfg = standingView.manufacturers.find((m) => m.manufacturer === manufacturer);
  if (!mfg || !mfg.nextRank) return null;

  const { nextRank } = mfg;
  if (nextRank.tributeMinRarity && rarityMeetsMinimum(item.rarity, nextRank.tributeMinRarity)) {
    return {
      kind: 'standing',
      label: `${mfg.name} Rank ${nextRank.rank} Tribute`,
      detail: nextRank.thresholdMet
        ? `Ready for Rank ${nextRank.rank} tribute`
        : `${nextRank.tributeMinRarity}+ tribute match`,
      tone: 'cyan',
    };
  }

  if (!nextRank.thresholdMet) {
    const award = standingTurnInAward(
      {
        rarity: item.rarity,
        itemLevel: item.level,
        legendaryEffectId: isWeapon(item) ? item.legendaryEffectId : null,
      },
      STANDING_LEVER_DEFAULTS.standingScrapDivisor,
    );
    return {
      kind: 'standing',
      label: `+${award} ${mfg.name} Standing`,
      detail: `${nextRank.standingNeeded.toLocaleString()} to Rank ${nextRank.rank}`,
      tone: 'cyan',
    };
  }

  return null;
}

function legendarySynergyMatch(item: GearItem, equipped: Weapon): string | null {
  const effectId = equipped.legendaryEffectId;
  if (!effectId) return null;

  if (effectId === 'glass_sun') {
    if (isWeapon(item) && item.element === Element.Fire) return 'Fire damage synergy';
    if (isShield(item)) return 'Offsets Glass Sun shield penalty';
  }
  if (effectId === 'thunder_receipt') {
    if (isOrdnance(item)) return 'Shock breaks refund Ordnance charges';
    if (isWeapon(item) && item.element === Element.Shock) return 'Shock shield-break synergy';
  }
  if (effectId === 'armor_eater') {
    if (isWeapon(item) && item.element === Element.Corrosive) return 'Corrosive armor-break synergy';
  }

  if (isWeapon(item)) {
    if (item.element !== Element.Kinetic && item.element === equipped.element) {
      return `${item.element} element synergy`;
    }
    if (item.manufacturer === equipped.manufacturer) {
      return `${item.manufacturer} loadout pairing`;
    }
  }

  return null;
}

function buildPairingChip(
  item: GearItem,
  equippedItems: readonly GearItem[],
): RevealSynergyChip | null {
  const others = equippedItems.filter((eq) => eq.id !== item.id);
  if (others.length === 0) return null;

  // 1. Prioritize equipped legendary effect synergy.
  for (const eq of others) {
    if (isWeapon(eq) && eq.legendaryEffectId) {
      const reason = legendarySynergyMatch(item, eq);
      if (reason) {
        return {
          kind: 'build_pairing',
          label: `Pairs with ${legendaryEffectName(eq.legendaryEffectId)}`,
          detail: reason,
          tone: 'purple',
        };
      }
    }
  }

  // 2. Fallback: manufacturer or non-Kinetic element build match.
  if (isWeapon(item)) {
    const sameMfg = others.find((eq) => isWeapon(eq) && eq.manufacturer === item.manufacturer);
    if (sameMfg) {
      return {
        kind: 'build_pairing',
        label: `${item.manufacturer} Build Match`,
        detail: `Pairs with ${sameMfg.name}`,
        tone: 'purple',
      };
    }
    if (item.element !== Element.Kinetic) {
      const sameElement = others.find((eq) => isWeapon(eq) && eq.element === item.element);
      if (sameElement) {
        return {
          kind: 'build_pairing',
          label: `${item.element} Element Match`,
          detail: `Pairs with ${sameElement.name}`,
          tone: 'purple',
        };
      }
    }
  }

  return null;
}

export interface RevealBreakpointChip {
  manufacturer: string;
  pieces: 2 | 4;
  /** e.g. "Completes Prismatek 4-pc" */
  label: string;
  /** e.g. "Full Spectrum — +40% crit damage, +5% crit chance" */
  detail: string;
}

/**
 * PR-11: the manufacturer gear-set breakpoint chip — SEPARATE from
 * the pinned 3-chip contract above. When the revealed item carries a
 * manufacturer tag and adding it to the currently equipped set would
 * reach a breakpoint that is not already active, the chip names the
 * crossing. Directional by design (the reveal cannot know which slot
 * the player will swap); the exact swap truth is The Trade's tape.
 * Counts come from the one content module — never recomputed here.
 */
export function buildRevealBreakpointChip(
  item: GearItem,
  equippedItems: readonly GearItem[],
): RevealBreakpointChip | null {
  const tag = 'manufacturer' in item ? item.manufacturer : null;
  if (!tag) return null;
  const def = MANUFACTURER_SYNERGIES.find((s) => s.manufacturer === tag);
  if (!def) return null;
  const equippedCount = equippedItems.filter(
    (eq) => eq.id !== item.id && 'manufacturer' in eq && eq.manufacturer === tag,
  ).length;
  for (const bp of def.breakpoints) {
    if (equippedCount < bp.pieces && equippedCount + 1 >= bp.pieces) {
      return {
        manufacturer: tag,
        pieces: bp.pieces,
        label: `Completes ${tag} ${bp.pieces}-pc`,
        detail: `${bp.name} — ${bp.hook}`,
      };
    }
  }
  return null;
}

/**
 * Pure, store-free micro-reward synergy chips for a settled cache reveal card.
 * Returns at most 3 chips ordered: collection -> standing -> build_pairing.
 */
export function buildRevealSynergyChips(
  item: GearItem,
  ctx: RevealSynergyContext,
): RevealSynergyChip[] {
  const chips: RevealSynergyChip[] = [];

  const collectionChip = buildCollectionChip(item, ctx.knownDiscoveryKeys);
  if (collectionChip) chips.push(collectionChip);

  const standingChip = buildStandingChip(item, ctx.standingView);
  if (standingChip) chips.push(standingChip);

  const pairingChip = buildPairingChip(item, ctx.equippedItems);
  if (pairingChip) chips.push(pairingChip);

  return chips.slice(0, 3);
}

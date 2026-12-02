/**
 * Shop This Build archetypes (Engagement PR-12): the distinct
 * (manufacturer, item kind) pairs among a hunter's showcased
 * NON-BOUND gear — the Market bridge's filter targets. Locked
 * (bound) pieces are the hunter's own and never route to the
 * Market. Pure fold over the public profile payload, kept beside
 * the sheet that renders it (react-refresh: component files export
 * components only).
 */
import type { PlayerPublicProfile } from '@/lib/api/publicProfileService';
import { gearCategoryFromPayload, type MarketCategory } from '@/lib/market/identityKey';

/** One shoppable gear archetype from a hunter's showcase. */
export interface ShopSimilarArchetype {
  manufacturer: string;
  category: MarketCategory;
}

export function shopSimilarArchetypes(profile: PlayerPublicProfile | null): ShopSimilarArchetype[] {
  const seen = new Set<string>();
  const out: ShopSimilarArchetype[] = [];
  for (const item of profile?.showcase?.top_weapons ?? []) {
    if (item.is_locked) continue;
    const manufacturer = typeof item.payload?.manufacturer === 'string' ? item.payload.manufacturer : null;
    if (!manufacturer) continue;
    const category = gearCategoryFromPayload(item.payload, item.kind);
    const key = `${manufacturer}:${category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ manufacturer, category });
  }
  return out;
}

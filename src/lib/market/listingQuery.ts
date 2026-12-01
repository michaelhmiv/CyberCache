/**
 * listingQuery — the ONE market browse query contract (market depth
 * slice, migration 0019).
 *
 * The Buy tab used to fetch every active listing and filter in the
 * client; at ~1,000 players that stops being a market and becomes a
 * denial-of-service on the buyer's phone. Browsing is now a server
 * query: this module defines the query shape, the normalized browse
 * row both read stores produce, and the pure filter/sort/paginate
 * fold the in-memory store runs. PgReadStore runs the SQL twin over
 * the denormalized columns migration 0019 stamps onto market_listings
 * at creation (category / weapon_type / element / rarity / item_level
 * / identity_key / seller_type), so a filter never has to open an
 * item payload. One exception (PR-12): manufacturer is not a stamped
 * column, so the Pg twin reads it from the joined item payload —
 * the one place it is stamped. The two paths are exercised against the same seeded
 * market in tests.
 */
import type { MarketCategory } from './identityKey';

export type MarketSort = 'price_asc' | 'price_desc' | 'rarity' | 'level' | 'newest' | 'name';

export const MARKET_SORTS: readonly MarketSort[] = [
  'price_asc', 'price_desc', 'rarity', 'level', 'newest', 'name',
];

export interface MarketListingQuery {
  /** Case-insensitive substring on the display name. */
  search?: string;
  category?: MarketCategory;
  weaponType?: string;
  element?: string;
  rarity?: string;
  /** Gear manufacturer (PR-12 Shop Similar bridge): matched against
   *  the item payload's manufacturer stamp — display names do not
   *  reliably carry it, so it is its own filter, never a search. */
  manufacturer?: string;
  levelMin?: number;
  levelMax?: number;
  /** Total listing price (what the buyer pays), not unit price. */
  priceMin?: number;
  priceMax?: number;
  sellerType?: 'player' | 'npc';
  /** Exact seller — the My Listings tab. */
  sellerId?: string;
  /** Exclude one seller — the Buy tab never shows the buyer's own listings. */
  excludeSellerId?: string;
  sort?: MarketSort;
  limit?: number;
  offset?: number;
}

export const DEFAULT_LISTING_LIMIT = 25;
export const MAX_LISTING_LIMIT = 100;

export function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LISTING_LIMIT;
  return Math.min(MAX_LISTING_LIMIT, Math.max(1, Math.floor(limit)));
}

export function clampOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset)) return 0;
  return Math.max(0, Math.floor(offset));
}

/**
 * A listing reduced to its browse facts — everything filtering,
 * sorting, and row display need, without opening the item payload.
 * Both read stores produce this shape; `item` (the gear payload row)
 * rides along for gear listings only.
 */
export interface MarketBrowseRow {
  id: string;
  sellerId: string;
  sellerType: 'player' | 'npc';
  kind: 'gear' | 'consumable' | 'material' | 'vehicle' | 'fragment' | 'core' | 'essence' | 'cosmetic' | 'skin';
  category: MarketCategory;
  displayName: string;
  weaponType: string | null;
  /** Gear manufacturer from the item payload; null for non-gear. */
  manufacturer: string | null;
  element: string | null;
  rarity: string | null;
  itemLevel: number | null;
  /** Total price the buyer pays for the whole listing. */
  price: number;
  quantity: number;
  /** price ÷ quantity — the number price stats compare. */
  unitPrice: number;
  qualityPercent: number | null;
  consumableType: string | null;
  materialId: string | null;
  /** Essence listings (0050): the essence type id. Null otherwise. */
  essenceId: string | null;
  /** Cosmetic listings (0053): the part design + worn tint. Null otherwise. */
  partId: string | null;
  tintPaletteId: string | null;
  /** Whole-skin listings (reshape slice (d)): the skin def the
   *  buyer can wear on its hunter. Null otherwise. */
  skinId: string | null;
  identityKey: string | null;
  /** ms epoch. */
  listedAt: number;
}

export const RARITY_RANK: Record<string, number> = {
  Common: 1, Uncommon: 2, Rare: 3, Epic: 4, Legendary: 5,
};

function matches(row: MarketBrowseRow, q: MarketListingQuery): boolean {
  // Pure player market (owner ruling, 2026-11-04, superseding the
  // 2026-11-03 Common-stock compromise of #317 and restoring the
  // 2026-11-02 rule in full): the Buy/Sell lanes carry PLAYER
  // listings only — an NPC listing of any kind and any rarity
  // (Common included) never browses and never counts, no matter
  // what filters (sellerType and sellerId included) the client
  // asks for. sellerType describes the SELLER: it is 'npc' only
  // for listings sold by the NPC market service account. The seed
  // that created such listings is removed, migration 0081 retired
  // the live rows, and this fold (plus its Pg SQL twin) is the
  // guarantee for any row that somehow still exists. The NPC
  // vendor's own storefront lives on the Vendor tab, a separate
  // lane that never passes through this query. (The listing-CREATE
  // refusal for vendor weapons is a separate rule and is unchanged.)
  if (row.sellerType === 'npc') return false;
  if (q.search && !row.displayName.toLowerCase().includes(q.search.toLowerCase())) return false;
  if (q.category && row.category !== q.category) return false;
  if (q.weaponType && row.weaponType !== q.weaponType) return false;
  if (q.manufacturer && row.manufacturer !== q.manufacturer) return false;
  if (q.element && row.element !== q.element) return false;
  if (q.rarity && row.rarity !== q.rarity) return false;
  if (q.levelMin !== undefined && (row.itemLevel === null || row.itemLevel < q.levelMin)) return false;
  if (q.levelMax !== undefined && (row.itemLevel === null || row.itemLevel > q.levelMax)) return false;
  if (q.priceMin !== undefined && row.price < q.priceMin) return false;
  if (q.priceMax !== undefined && row.price > q.priceMax) return false;
  if (q.sellerType && row.sellerType !== q.sellerType) return false;
  if (q.sellerId && row.sellerId !== q.sellerId) return false;
  if (q.excludeSellerId && row.sellerId === q.excludeSellerId) return false;
  return true;
}

function comparator(sort: MarketSort): (a: MarketBrowseRow, b: MarketBrowseRow) => number {
  const byNewest = (a: MarketBrowseRow, b: MarketBrowseRow) => b.listedAt - a.listedAt;
  switch (sort) {
    case 'price_asc':
      return (a, b) => a.price - b.price || byNewest(a, b);
    case 'price_desc':
      return (a, b) => b.price - a.price || byNewest(a, b);
    case 'rarity':
      return (a, b) =>
        (RARITY_RANK[b.rarity ?? ''] ?? 0) - (RARITY_RANK[a.rarity ?? ''] ?? 0)
        || a.price - b.price || byNewest(a, b);
    case 'level':
      return (a, b) =>
        (b.itemLevel ?? -1) - (a.itemLevel ?? -1) || a.price - b.price || byNewest(a, b);
    case 'name':
      return (a, b) => a.displayName.localeCompare(b.displayName) || byNewest(a, b);
    case 'newest':
    default:
      return byNewest;
  }
}

/** Filter + sort + paginate. Returns the page plus the FULL match count. */
export function applyListingQuery(
  rows: readonly MarketBrowseRow[],
  query: MarketListingQuery,
): { rows: MarketBrowseRow[]; total: number } {
  const filtered = rows.filter((row) => matches(row, query));
  const sorted = filtered.toSorted(comparator(query.sort ?? 'newest'));
  const limit = clampLimit(query.limit);
  const offset = clampOffset(query.offset);
  return { rows: sorted.slice(offset, offset + limit), total: filtered.length };
}

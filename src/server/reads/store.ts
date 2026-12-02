/**
 * Read persistence (Route B, slice B2).
 *
 * ReadStore is the seam between the Chef's read routes and storage:
 * InMemoryReadStore for tests, PgReadStore (db/migrations/0003_read_apis.sql)
 * for Railway Postgres.
 *
 * Shape contract: every method returns exactly what the Supabase surface
 * returns today for the matching client service in src/lib/api/
 * (profileService, progressionService, masteryService, leaderboardService,
 * publicProfileService, statsService, usernameService reads, marketListings
 * reads, runtimeStateService item reads), so the B4 client cutover can swap
 * transports without changing call sites.
 *
 * Authorization contract (replaces RLS): methods that read a player's own
 * data take the player id resolved from the verified Chef JWT and scope
 * every query to it. Methods that read another player's data return only
 * the fields the current public surface exposes (player_public_stats /
 * cc_get_public_profile / leaderboard projections) — never the profile row.
 */
import type { PgQuery } from '../auth/store';
import { isUsableWeaponPayload, synergyResolutionFromRecords } from '../gameplay/serverLoadout';
import type { GearItem } from '../../types/items';
import { utcDayStartIso } from '../../lib/bossFees';
import {
  CORE_DISPLAY_NAME,
  CORE_IDENTITY_KEY,
  FRAGMENT_DISPLAY_NAME,
  FRAGMENT_IDENTITY_KEY,
  consumableDisplayName,
  consumableIdentityKey,
  cosmeticIdentityKey,
  skinIdentityKey,
  essenceDisplayName,
  essenceIdentityKey,
  gearCategoryFromPayload,
  gearIdentityFromPayload,
  materialIdentityKey,
  vehicleIdentityKey,
  type MarketCategory,
} from '../../lib/market/identityKey';
import {
  applyListingQuery,
  clampLimit,
  clampOffset,
  type MarketBrowseRow,
  type MarketListingQuery,
} from '../../lib/market/listingQuery';
import {
  computePriceStats,
  PRICE_STATS_SUPPLY_DAYS,
  type PriceStats,
  type SaleRecord,
} from '../../lib/market/priceStats';
import {
  racesForWeek,
  weekKeyOf,
  weekKeyOffset,
  weekWindow,
} from '../../content/leaderboards';
import {
  cacheLaneView,
  type CacheLaneView,
} from '../../content/cacheLane';
import {
  computeRaceStandings,
  WEEKLY_FOLD_ACTION_TYPES,
  type WeeklyFoldInput,
} from '../leaderboards/fold';
import { NPC_MARKET_USER_ID } from '../lib/npcMarket';
import { repairSparseStarterRowsPg, repairStarterItemInPlace } from '../lib/starterWeapon';
import {
  buildActivityRecords, decodeActivityCursor, encodeActivityCursor,
  normalizeActivityLimit, queryActivityRecords,
  type ActivityCraftJobRow, type ActivityDispatchRow, type ActivityEndlessRow,
  type ActivityLedgerRow, type ActivityListingRow, type ActivityLogPage,
  type ActivityLogQuery, type ActivityRawInput,
} from './activityLog';

/** Payload-carried user ids are only ever looked up when uuid-shaped. */
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Row shapes — mirrors of the client service interfaces (kept server-local
// so the server bundle never imports the Supabase client).
// ---------------------------------------------------------------------------

export interface ProfileRowData {
  id: string;
  username: string | null;
  display_name: string | null;
  player_level: number;
  player_xp: number;
  credits: number;
  scrap: number;
  cache_tokens: number;
  cache_token_parts: number;
  /** Banked fractional cache-key remainder (migration 0082); rows predating it read undefined. */
  cache_key_remainder?: number;
  materials: Record<string, number>;
  essences: Record<string, number>;
  consumables: Record<string, number>;
  skill_spends: Record<string, number>;
  /** Reshape slice (a) (0097): the fielded Cache Hunter + per-hunter
   *  loadout assignments, carried by cc_profile_snapshot. Rows from
   *  older snapshots read undefined. */
  active_hunter_id?: string | null;
  hunter_loadouts?: Record<string, unknown>;
  boss_state: Record<string, unknown>;
  last_idle_claim_at: string;
  last_claimed_tick: number;
  created_at: string;
  updated_at: string;
  account_type: string;
  email: string | null;
  email_verified_at: string | null;
  verification_grace_expires_at: string | null;
  verification_reminder_last_seen_at: string | null;
  // Columns the Supabase `select *` also returns (not declared by the
  // client's ProfileRow type but present in the payload today).
  last_roaming_settled_at: string | null;
  last_settlement_nonce: string | null;
  offline_cap_hours: number;
  /** Vehicle tank fuel units (migration 0021). Optional: pre-0021 seed rows omit it. */
  vehicle_fuel?: number;
  /** Owned workshop benches (migration 0024). Optional: pre-0024 seed rows omit it (= 1). */
  workshop_benches?: number;
  /** Workshop tool assets (migration 0024): { owned, fitted, charges }. Optional: pre-0024 rows omit it. */
  workshop_tools?: Record<string, unknown>;
  /** Legendary core balance (migration 0026). Optional: pre-0026 seed rows omit it. */
  legendary_cores?: number;
  /** Auto-Salvage Rule (migration 0080). Optional: pre-0080 seed rows omit them (= enabled, Common, 20, scrap). */
  auto_salvage_enabled?: boolean;
  auto_salvage_max_rarity?: string;
  auto_salvage_max_quality?: number;
  auto_salvage_to_materials?: boolean;
  /** Banked bench time, whole seconds (migration 0075). Optional: pre-0075 seed rows omit it (= 0). */
  bench_time_banked_seconds?: number;
  /** The bench-time settlers' sub-second drain remainder, ms (migration 0075). Optional (= 0). */
  bench_time_remainder_ms?: number;
  /** Action skill charge pool 0..100 (migration 0030). Optional: pre-0030 seed rows omit it (= 0). */
  action_skill_charge?: number;
  /** Recorded action skill selection (migration 0030). Optional: pre-0030 rows omit it (= null). */
  action_skill_selection?: string | null;
  /** Cache Rank token balance (migration 0031). Optional: pre-0031 seed rows omit it (= 0). */
  cache_rank_tokens?: number;
  /** Cache Rank grant watermark (migration 0031). Optional: pre-0031 rows omit it (= 0). */
  cache_rank_grant_level?: number;
  /** Cache Rank per-track spend ranks (migration 0031). Optional: pre-0031 rows omit it (= {}). */
  cache_rank_spends?: Record<string, number>;
  /**
   * Computed by PgReadStore.getProfile (not a column): victories per
   * boss on the current UTC day from the verified action ledger — the
   * prep panel's rematch-escalation display state. Absent on seeded
   * in-memory rows unless a test provides it.
   */
  boss_victories_today?: Record<string, number>;
  /**
   * Computed by PgReadStore.getProfile (not a column): the player's
   * effective vendor buyback rate — the exact composition
   * cc_vendor_sell settles at (lever + Appraiser's Eye skill term +
   * Street Economics research term, capped at 0.9). The Vendor
   * screen quotes from this server-provided rate, never a client
   * constant (audit G-F3). Absent on seeded in-memory rows unless a
   * test provides it.
   */
  vendor_buyback_rate?: number;
  username_updated_at: string | null;
  username_change_count: number;
}

/** One collection_discoveries row (migration 0026). */
export interface CollectionDiscoveryData {
  family: string;
  entry_key: string;
  source: string;
  discovered_at: string;
}

/**
 * The caller's collection log state (migration 0026): the legendary
 * core balance plus every discovery row. The catalog itself is
 * content (src/content/collections.ts); this read carries only the
 * player's proven facts, so a public projection (the later profile
 * showcase) can read the same shape.
 */
export interface CollectionsData {
  legendary_cores: number;
  discoveries: CollectionDiscoveryData[];
}

// ---------------------------------------------------------------------------
// Profile lifetime stats + trophy showcase (0034 read; gaps closed
// by 0051).
//
// Every figure folds from server records only — the verified action
// ledger, collection_discoveries, endless_runs, dispatch_missions,
// craft_jobs, service_jobs, consumable_events, extraction_state,
// market_listings, player_kill_stats (0034), player_kill_element_
// stats + player_lifetime_counters (0051), and the player's own
// item_instances. Nothing is computed from client state and nothing
// is estimated: a stat the records cannot prove is simply absent
// from this payload.
//
// The three #234 gaps closed in 0051, with their provenance:
//  - Lifetime deaths: a durable counter (cc_record_death increments
//    it on the recorded path), backfilled exactly — a resurrection
//    succeeds only against a standing death and writes one ledger
//    row per success, so past deaths = resurrect rows + a standing
//    death, complete since 0013 created the death record.
//  - Lifetime credits earned/spent: a durable counter fed by a
//    trigger on profiles.credits (every applied delta, any writer).
//    Pre-0051 credit history was never recorded per-flow, so the
//    counter starts at 0051 and the payload carries credits_since —
//    the figure is never presented as all-time history it is not.
//  - Kills by element: accrued by cc_record_kill_stats alongside
//    the weapon type from 0051 on; earlier kills carry no element
//    attribution (the same rule 0034 set for weapon types).
// The one remaining gap: legendary items found by source beyond
// the discovery-proven subset has no complete server record.
// ---------------------------------------------------------------------------

/** One verified_action_ledger row (own rows; the fold reads result_payload only). */
export interface LedgerEntryData {
  user_id: string;
  action_type: string;
  result_payload: Record<string, unknown>;
  /** Row timestamp — read only by the weekly leaderboard fold (0035). */
  created_at?: string;
  /** Idempotency key — read only by the Activity Log projection (the 0080 auto-salvage nonce marker). */
  idempotency_key?: string;
}

export interface EndlessRunRecordData {
  status: string;
  depth_reached: number;
  /** Run end timestamp — read only by the weekly leaderboard fold (0035). */
  ended_at?: string | null;
}

export interface DispatchMissionRecordData {
  contract_family: string;
  status: string;
  payout_credits: number;
  payout_fraction: number | null;
}

export interface CraftJobRecordData {
  kind: string;
  units_completed: number;
  /** Unit outputs; repair-kind jobs carry pointsRestored per unit (0025). */
  outputs: Array<Record<string, unknown>>;
}

export interface ServiceJobRecordData {
  status: string;
  points_restored: number;
  paid_credits: number;
}

export interface ConsumableEventRecordData {
  consumable_type: string;
  quantity_delta: number;
  event_type: string;
}

/** Raw record set for the lifetime fold — one shape for both stores. */
export interface ProfileLifetimeInput {
  profile: {
    legendary_cores: number;
    cache_rank_tokens: number;
    cache_rank_spends: Record<string, number>;
    /** PR-11: hunter context for the showcase's combo resolution. Optional — folds seeded without it resolve no combos. */
    skill_spends?: Record<string, number>;
    active_hunter_id?: string | null;
    action_skill_selection?: string | null;
  };
  discoveries: CollectionDiscoveryData[];
  /** The player's OWN ledger rows (folds never read another player's rows for counts). */
  ledger: LedgerEntryData[];
  /**
   * Market fees the player paid AS SELLER, summed from the buyers'
   * cc_accept_listing ledger results naming them as seller — the fee
   * is fixed in the sale's result payload (0017/0019) and exists
   * nowhere else. Each store computes this from its own records.
   */
  sellerFeesPaid: number;
  /** The player's own sold listings (status = 'sold'). */
  soldListings: Array<{ price_credits: number }>;
  endlessRuns: EndlessRunRecordData[];
  dispatchMissions: DispatchMissionRecordData[];
  craftJobs: CraftJobRecordData[];
  /** Repair-board jobs where the player is the PROVIDER (0025). */
  serviceJobs: ServiceJobRecordData[];
  consumableEvents: ConsumableEventRecordData[];
  extraction: { finalized_passes: number; total_xp_awarded: number } | null;
  /** player_kill_stats (0034): weapon type → lifetime roaming kills. */
  killStats: Record<string, number>;
  /** player_kill_element_stats (0051): element → roaming kills; accrues only from 0051. */
  killElementStats: Record<string, number>;
  /** player_lifetime_counters (0051): the durable server-recorded counters. */
  lifetime: {
    /** Lifetime deaths (backfilled to the 0013 record; see the header provenance). */
    deaths: number;
    credits_earned: number;
    credits_spent: number;
    /** When credit counting began for this player (counter row creation); null when no row exists. */
    credits_since: string | null;
  };
  /** The player's own runtime items (showcase ranking input). */
  items: RuntimeItemData[];
  /**
   * Hand-pinned showcase item ids in pin order (0058,
   * profile_showcase_pins). Optional: folds seeded before pins
   * existed read as an unpinned shelf — the pure auto-rank.
   */
  showcasePins?: string[];
}

export interface ProfileLifetimeData {
  kills: {
    /** Roaming kills: kills_recorded summed over claim + offline-settle ledger results. */
    roaming: number;
    by_area: Record<string, number>;
    /** From player_kill_stats (0034) — accrues only from claims settled after 0034. */
    by_weapon_type: Record<string, number>;
    /** From player_kill_element_stats (0051) — accrues only from claims settled after 0051. */
    by_element: Record<string, number>;
    /** Elite kills (roaming.elite_kill telemetry sums, 0023). */
    elites: number;
    named_elites_downed: number;
  };
  /** Lifetime deaths (0051 counter; backfilled to the 0013 death record). */
  deaths: number;
  credits: {
    /** Every credit gained since counting began (0051 trigger on profiles.credits). */
    earned: number;
    /** Every credit spent since counting began. earned − spent = the balance change since. */
    spent: number;
    /** When counting began for this player; null = no credit movement tracked yet. */
    since: string | null;
  };
  bosses: {
    attempts: number;
    victories: number;
    by_boss: Record<string, number>;
    /** Distinct bosses downed (collection_discoveries, boss family). */
    downed: number;
  };
  endless: {
    runs: number;
    best_depth: number;
    deaths: number;
    banked: number;
    abandoned: number;
  };
  legendaries: {
    salvaged: number;
    cores_minted: number;
    /** Minted − current balance: recycling is the only core mint (0026), so the difference is exactly what was spent. */
    cores_spent: number;
    cores_balance: number;
    /** Legendary-effect + legendary-frame discoveries grouped by their recorded source. */
    discoveries_by_source: Record<string, number>;
  };
  caches: {
    opened: number;
    rewarded_keys: number;
  };
  crafting: {
    total_units: number;
    units_by_kind: Record<string, number>;
  };
  consumables: {
    used_total: number;
    top_used: Array<{ type: string; count: number }>;
  };
  repair: {
    board_points_restored: number;
    board_jobs_completed: number;
    board_credits_earned: number;
    self_points_restored: number;
    self_jobs: number;
  };
  dispatch: {
    completed: number;
    foot: number;
    courier: number;
    credits_earned: number;
  };
  extraction: {
    passes: number;
    xp_awarded: number;
  };
  market: {
    sales: number;
    sales_volume: number;
    fees_paid: number;
    purchases: number;
    purchases_volume: number;
  };
  salvage: {
    items: number;
    scrap_earned: number;
  };
  reforges: number;
  resurrections: number;
  collections: {
    discovered: number;
    by_family: Record<string, number>;
  };
  showcase: {
    /**
     * The shelf rows: hand-pinned weapons first in pin order
     * (0058), the server rank (rarity → level → newest) filling the
     * rest — full runtime-item rows for the compositor.
     */
    top_weapons: RuntimeItemData[];
    /** The subset of top_weapons the player pinned, in pin order. */
    pinned_item_ids: string[];
    best_endless_depth: number;
    cache_rank_tokens: number;
    cache_rank_total_ranks: number;
    collections_discovered: number;
    /** PR-11: Overclock Combo names completed by the equipped build (see PlayerShowcaseData). */
    discovered_combos: string[];
  };
}

// ---------------------------------------------------------------------------
// Weekly leaderboards (0035 read).
//
// The race boards are the weekly fold (src/server/leaderboards/fold.ts)
// over the same server records the lifetime fold reads, windowed to
// the current and previous ISO weeks. Entries are FACTS (rank, value,
// when the value was reached); reward outcomes for the previous week
// come from leaderboard_rewards — written only by settlement — so a
// reward shown here was actually paid. The caller's own standings are
// resolved from the JWT identity only.
// ---------------------------------------------------------------------------

export interface WeeklyRaceEntryData {
  rank: number;
  player_id: string;
  username: string | null;
  value: number;
  reached_at: string;
}

export interface WeeklyRaceRewardData {
  rank: number;
  cache_keys: number;
  buff_bonus: number;
  buff_hours: number;
  buff_expires_at: string | null;
}

export interface WeeklyRaceBoardData {
  id: string;
  label: string;
  unit: string;
  blurb: string;
  min_qualifying_value: number;
  /** Top entries (WEEKLY_BOARD_TOP_N), best first. */
  entries: WeeklyRaceEntryData[];
  participant_count: number;
  /** The caller's standing, even outside the top entries; null when unranked. */
  me: { rank: number; value: number } | null;
  /** Previous week only: the caller's settled reward, or null. */
  my_reward: WeeklyRaceRewardData | null;
}

export interface WeeklyLeaderboardsData {
  week: { key: string; start: string; ends_at: string };
  races: WeeklyRaceBoardData[];
  previous_week: {
    key: string;
    start: string;
    ends_at: string;
    settled: boolean;
    settled_at: string | null;
    races: WeeklyRaceBoardData[];
  };
  /** The caller's strongest active drop-luck buff, if any. */
  my_drop_buff: { bonus: number; expires_at: string } | null;
}

/** One leaderboard_rewards row (0035), as the read stores carry it. */
export interface WeeklyRewardRecordData {
  week_key: string;
  race_id: string;
  player_id: string;
  rank: number;
  cache_keys: number;
  buff_bonus: number;
  buff_hours: number;
  buff_expires_at: string | null;
}

export interface ProgressionSnapshotData {
  id: number;
  player_id: string;
  snapshot_at: string;
  source: string;
  snapshot_version: number;
  level: number | null;
  xp: number | null;
  credits: number | null;
  scrap: number | null;
  total_kills: number | null;
  total_deaths: number | null;
  net_worth: number | null;
  total_items: number | null;
  weapons_owned: number | null;
  legendary_items: number | null;
  highest_item_level: number | null;
  total_mastery_xp: number | null;
  highest_mastery_level: number | null;
  highest_boss_tier: number | null;
  active_action: string | null;
  metadata: Record<string, unknown>;
}

export interface SnapshotQuery {
  sources?: string[];
  since?: string;
  until?: string;
  limit?: number;
}

export interface MasterySummaryRowData {
  mastery_id: string;
  category: string;
  label: string;
  mastery_xp: number;
  mastery_level: number;
  rank: number;
}

export interface MasteryLeaderboardRowData {
  rank: number;
  user_id: string;
  display_name: string;
  mastery_id: string;
  mastery_xp: number;
  mastery_level: number;
}

export type LeaderboardMetric =
  | 'level' | 'xp' | 'net_worth' | 'total_kills' | 'kdr'
  | 'highest_boss_tier' | 'total_mastery_xp' | 'highest_mastery_level'
  | 'legendary_items' | 'total_items';

export type LeaderboardPeriod = 'all_time' | 'weekly' | 'daily';

export const LEADERBOARD_METRICS: readonly LeaderboardMetric[] = [
  'level', 'xp', 'net_worth', 'total_kills', 'kdr',
  'highest_boss_tier', 'total_mastery_xp', 'highest_mastery_level',
  'legendary_items', 'total_items',
];

export const LEADERBOARD_PERIODS: readonly LeaderboardPeriod[] = ['all_time', 'weekly', 'daily'];

export interface LeaderboardEntryData {
  rank: number;
  player_id: string;
  username: string | null;
  value: number;
  previous_value: number | null;
  trend: number;
}

/** One hunter directly above the caller on a board (PR-12 Your
 *  Bracket): rank, public identity, their score, and the exact
 *  numeric gap the caller has to close. */
export interface RivalAheadData {
  rank: number;
  player_id: string;
  display_name: string;
  score: number;
  gap: number;
}

export interface MyLeaderboardRankData {
  rank: number;
  value: number;
  previous_value: number | null;
  trend: number;
  total_players: number;
  /** The 2 hunters directly above the caller on this board
   *  (empty at rank 1; fewer when the caller is rank 2). */
  rivals_ahead: RivalAheadData[];
}

/**
 * The Your Bracket slice of a folded board: the two entries
 * directly above `playerId`, with exact gaps. Shared by both read
 * stores — the in-memory store slices its folded board, the Pg
 * store slices the cc_get_leaderboard page that ends at the
 * caller. Tied scores yield gap 0 (the rival is ahead on board
 * order only). Display names resolve display_name ?? username ??
 * 'Vault Runner' (the mastery-board pattern).
 */
export function rivalsAheadOf(
  board: readonly LeaderboardEntryData[],
  playerId: string,
  displayNames: ReadonlyMap<string, string | null>,
): RivalAheadData[] {
  const idx = board.findIndex((e) => e.player_id === playerId);
  if (idx <= 0) return [];
  const mine = board[idx];
  return board.slice(Math.max(0, idx - 2), idx).map((e) => ({
    rank: e.rank,
    player_id: e.player_id,
    display_name: displayNames.get(e.player_id) ?? e.username ?? 'Vault Runner',
    score: e.value,
    gap: e.value - mine.value,
  }));
}

/**
 * The public shelf (0058): exactly the showcase block of the
 * lifetime fold — the same rows the player's own Trophy Shelf
 * renders, pins included. Every fact here is already public by
 * design: these are the brag facts the game shows on Standings,
 * folded from the same server records. Nothing from the private
 * lifetime record (credits earned/spent, market volume, salvage
 * history) rides this projection.
 */
export interface PlayerShowcaseData {
  top_weapons: RuntimeItemData[];
  pinned_item_ids: string[];
  best_endless_depth: number;
  cache_rank_tokens: number;
  cache_rank_total_ranks: number;
  collections_discovered: number;
  /**
   * PR-11: names of the Overclock Combos the player's CURRENTLY
   * EQUIPPED build completes, resolved server-side from the same
   * records the engines price (equipped items + effective skill
   * points). Names only — no points, no gear details beyond what the
   * shelf already shows.
   */
  discovered_combos: string[];
}

export interface PublicProfileData {
  player_id: string;
  username: string | null;
  display_name: string | null;
  level: number;
  xp: number;
  net_worth: number;
  total_kills: number;
  total_deaths: number;
  kill_death_ratio: number | null;
  highest_boss_tier: number;
  total_mastery_xp: number;
  highest_mastery_level: number;
  legendary_items: number;
  total_items: number;
  weapons_owned: number;
  highest_item_level: number;
  joined_at: string;
  last_active_at: string;
  /** The player's Trophy Shelf, composed exactly as their own Profile shows it. */
  showcase: PlayerShowcaseData;
}

export interface PublicStatsData {
  user_id: string;
  username: string | null;
  display_name: string | null;
  player_level: number;
  player_xp: number;
  credits: number;
  scrap: number;
  cache_tokens: number;
  cache_token_parts: number;
  total_kills: number;
  total_deaths: number;
  kill_death_ratio: number | null;
  highest_boss_tier: number;
  longest_kill_streak: number;
  active_play_seconds: number;
  idle_play_seconds: number;
  kills_by_area: Record<string, number>;
  kills_by_weapon_type: Record<string, number>;
  kills_by_element: Record<string, number>;
  net_worth: number;
  total_items: number;
  weapons_owned: number;
  legendary_items: number;
  highest_item_level: number;
  total_mastery_xp: number;
  highest_mastery_level: number;
  last_active_at: string;
  joined_at: string;
}

export interface ProfileSummaryData {
  user_id: string;
  username: string | null;
  display_name: string | null;
  account_type: string;
  has_username: boolean;
  username_updated_at: string | null;
  can_rename_at: string | null;
}

export interface MarketItemData {
  id: string;
  item_level: number | null;
  rarity: string | null;
  is_locked: boolean;
  runtime_state: string;
  equipped_slot: string | null;
  payload: Record<string, unknown>;
  /** Item kind (0021: runtime items carry it so vehicles route to the garage). */
  kind?: string | null;
  /** Vehicle wear (0021); null for non-vehicle kinds. */
  condition_current?: number | null;
  condition_max?: number | null;
}

export interface MarketListingData {
  id: string;
  price_credits: number;
  listed_at: string;
  seller_user_id: string;
  /** The seller's hunter name (profiles.display_name ?? username);
   *  null when the profile carries neither (the NPC seed account) —
   *  the client labels those from seller_type, never the raw id. */
  seller_name: string | null;
  /** Market depth (0019): browse facts ride on the listing itself. */
  seller_type: 'player' | 'npc';
  listing_kind: 'gear' | 'consumable' | 'material' | 'vehicle' | 'fragment' | 'core' | 'essence' | 'cosmetic' | 'skin';
  quantity: number;
  quality_percent: number | null;
  consumable_type: string | null;
  material_id: string | null;
  essence_id: string | null;
  /** Cosmetic listings (0053): part design + worn tint, else null. */
  part_id: string | null;
  tint_palette_id: string | null;
  identity_key: string | null;
  category: MarketCategory | null;
  display_name: string | null;
  weapon_type: string | null;
  element: string | null;
  rarity: string | null;
  item_level: number | null;
  /** The gear payload row; null for consumable/material listings. */
  item_instances: MarketItemData | null;
}

export interface RuntimeItemData extends MarketItemData {
  created_at: string;
}

// ---------------------------------------------------------------------------
// Market depth (0019) — listing normalization shared by both read
// stores. Migration 0019 stamps browse facts (category, identity_key,
// …) onto market_listings at creation and backfills old rows, but the
// fold below still derives any missing fact from the item payload, so
// a row written by an older path browses identically. The derivation
// rules are src/lib/market/identityKey.ts — the one scheme.
// ---------------------------------------------------------------------------

/** Listing fields as either store holds them (0019 columns optional on legacy rows). */
export interface RawListingFields {
  id: string;
  seller_user_id: string;
  /** Joined from the seller's profile by the Pg store (or the seed
   *  profiles by the in-memory store); absent on legacy callers. */
  seller_name?: string | null;
  price_credits: number;
  listed_at: string;
  sold_at?: string | null;
  listing_kind?: string | null;
  quantity?: number | null;
  quality_percent?: number | null;
  consumable_type?: string | null;
  material_id?: string | null;
  essence_id?: string | null;
  identity_key?: string | null;
  category?: string | null;
  display_name?: string | null;
  weapon_type?: string | null;
  element?: string | null;
  rarity?: string | null;
  item_level?: number | null;
  seller_type?: string | null;
  /** Cosmetic listings (0053): the part design + worn tint. */
  part_id?: string | null;
  tint_palette_id?: string | null;
}

export interface RawItemFields {
  kind?: string | null;
  item_level?: number | null;
  rarity?: string | null;
  supply_mode?: string | null;
  payload?: Record<string, unknown> | null;
}

export function browseRowFor(listing: RawListingFields, item: RawItemFields | null): MarketBrowseRow {
  const kind = listing.listing_kind === 'consumable' || listing.listing_kind === 'material' || listing.listing_kind === 'vehicle'
    || listing.listing_kind === 'fragment' || listing.listing_kind === 'core' || listing.listing_kind === 'essence'
    || listing.listing_kind === 'cosmetic' || listing.listing_kind === 'skin'
    ? listing.listing_kind
    : 'gear';
  const payload = item?.payload ?? {};
  const quantity = Math.max(1, Math.floor(listing.quantity ?? 1));
  let category: MarketCategory;
  let displayName: string;
  let weaponType: string | null = null;
  // Gear manufacturer (PR-12): read from the item payload — the one
  // place it is stamped; null for every non-gear kind.
  let manufacturer: string | null = null;
  let element: string | null = null;
  let rarity: string | null = null;
  let itemLevel: number | null = null;
  let identityKey: string | null;
  if (kind === 'consumable') {
    category = 'consumable';
    displayName = listing.consumable_type ? consumableDisplayName(listing.consumable_type) : (listing.display_name ?? 'Consumable');
    identityKey = listing.identity_key
      ?? (listing.consumable_type ? consumableIdentityKey(listing.consumable_type, listing.quality_percent) : null);
  } else if (kind === 'material') {
    category = 'material';
    displayName = listing.display_name ?? listing.material_id ?? 'Material';
    identityKey = listing.identity_key
      ?? (listing.material_id ? materialIdentityKey(listing.material_id) : null);
  } else if (kind === 'fragment') {
    // Sellable resources (0050): single-commodity stacks.
    category = 'fragment';
    displayName = listing.display_name ?? FRAGMENT_DISPLAY_NAME;
    identityKey = listing.identity_key ?? FRAGMENT_IDENTITY_KEY;
  } else if (kind === 'core') {
    category = 'core';
    displayName = listing.display_name ?? CORE_DISPLAY_NAME;
    identityKey = listing.identity_key ?? CORE_IDENTITY_KEY;
  } else if (kind === 'essence') {
    category = 'essence';
    displayName = listing.display_name
      ?? (listing.essence_id ? essenceDisplayName(listing.essence_id) : 'Essence');
    identityKey = listing.identity_key
      ?? (listing.essence_id ? essenceIdentityKey(listing.essence_id) : null);
  } else if (kind === 'cosmetic') {
    // Skin parts (0053): the part design is the commodity; finish
    // rides quality_percent, the tint rides its own column.
    category = 'cosmetic';
    displayName = listing.display_name ?? (typeof payload.name === 'string' ? payload.name : 'Skin Part');
    identityKey = listing.identity_key
      ?? (typeof payload.partId === 'string' ? cosmeticIdentityKey(payload.partId) : null);
  } else if (kind === 'skin') {
    // Whole skins (reshape slice (d)): their OWN listing family —
    // the skin def is the commodity; the buyer wears it on the
    // def's hunter. Finish rides quality_percent like a part's.
    category = 'skin';
    displayName = listing.display_name ?? (typeof payload.name === 'string' ? payload.name : 'Skin');
    identityKey = listing.identity_key
      ?? (typeof payload.skinId === 'string' ? skinIdentityKey(payload.skinId) : null);
  } else if (kind === 'vehicle') {
    // Vehicles (0021): browse like gear, bucketed by class + rarity.
    category = 'vehicle';
    rarity = listing.rarity ?? item?.rarity ?? (typeof payload.rarity === 'string' ? payload.rarity : null);
    itemLevel = listing.item_level ?? item?.item_level ?? (typeof payload.level === 'number' ? payload.level : null);
    displayName = listing.display_name ?? (typeof payload.name === 'string' ? payload.name : 'Vehicle');
    identityKey = listing.identity_key
      ?? vehicleIdentityKey(typeof payload.vehicleClassId === 'string' ? payload.vehicleClassId : '', rarity);
  } else {
    category = (listing.category as MarketCategory | null) ?? gearCategoryFromPayload(payload, item?.kind);
    weaponType = listing.weapon_type ?? (typeof payload.weaponType === 'string' ? payload.weaponType : null);
    manufacturer = typeof payload.manufacturer === 'string' ? payload.manufacturer : null;
    element = listing.element ?? (typeof payload.element === 'string' ? payload.element : null);
    rarity = listing.rarity ?? item?.rarity ?? (typeof payload.rarity === 'string' ? payload.rarity : null);
    itemLevel = listing.item_level ?? item?.item_level ?? (typeof payload.level === 'number' ? payload.level : null);
    displayName = listing.display_name ?? (typeof payload.name === 'string' ? payload.name : 'Unknown Item');
    identityKey = listing.identity_key
      ?? gearIdentityFromPayload(payload, { kind: item?.kind, rarity, level: itemLevel });
  }
  return {
    id: listing.id,
    sellerId: listing.seller_user_id,
    // sellerType describes the SELLER (pure player market ruling,
    // 2026-11-04): 'npc' only when the listing's seller is the NPC
    // market service account (by stamp or by account id). An item's
    // supply_mode is provenance, not seller identity — a player
    // re-listing vendor-origin gear is a player listing.
    sellerType: listing.seller_type === 'npc' || listing.seller_user_id === NPC_MARKET_USER_ID ? 'npc' : 'player',
    kind,
    category,
    displayName,
    weaponType,
    manufacturer,
    element,
    rarity,
    itemLevel,
    price: Number(listing.price_credits),
    quantity,
    unitPrice: Number(listing.price_credits) / quantity,
    qualityPercent: listing.quality_percent ?? null,
    consumableType: listing.consumable_type ?? null,
    materialId: listing.material_id ?? null,
    essenceId: listing.essence_id ?? null,
    partId: listing.part_id ?? (typeof payload.partId === 'string' ? payload.partId : null),
    skinId: typeof payload.skinId === 'string' ? payload.skinId : null,
    tintPaletteId: listing.tint_palette_id ?? (typeof payload.tintPaletteId === 'string' ? payload.tintPaletteId : null),
    identityKey,
    listedAt: Date.parse(listing.listed_at),
  };
}

/** The wire row for one listing: normalized browse facts + the gear item embed. */
export function marketListingData(
  listing: RawListingFields,
  item: MarketItemData | null,
  rawItem: RawItemFields | null,
): MarketListingData {
  const browse = browseRowFor(listing, rawItem);
  return {
    id: listing.id,
    price_credits: Number(listing.price_credits),
    listed_at: listing.listed_at,
    seller_user_id: listing.seller_user_id,
    seller_name: listing.seller_name ?? null,
    seller_type: browse.sellerType,
    listing_kind: browse.kind,
    quantity: browse.quantity,
    quality_percent: browse.qualityPercent,
    consumable_type: browse.consumableType,
    material_id: browse.materialId,
    essence_id: browse.essenceId,
    part_id: browse.partId,
    tint_palette_id: browse.tintPaletteId,
    identity_key: browse.identityKey,
    category: browse.category,
    display_name: browse.displayName,
    weapon_type: browse.weaponType,
    element: browse.element,
    rarity: browse.rarity,
    item_level: browse.itemLevel,
    item_instances: item,
  };
}

export type ReadErrorCode = 'validation';

export class ReadStoreError extends Error {
  constructor(public readonly code: ReadErrorCode, message: string) {
    super(message);
  }
}

export interface ReadStore {
  /** Caller's own full profile row (profiles_select_own). */
  getProfile(playerId: string): Promise<ProfileRowData | null>;
  /** Caller's own progression snapshots (RLS: player_id = caller). */
  getMyProgressionSnapshots(playerId: string, query: SnapshotQuery): Promise<ProgressionSnapshotData[]>;
  /** Caller's own mastery summary (cc_my_mastery_summary). */
  getMyMasterySummary(playerId: string): Promise<MasterySummaryRowData[]>;
  /** Public per-mastery leaderboard (cc_mastery_leaderboard). */
  getMasteryLeaderboard(masteryId: string, limit: number): Promise<MasteryLeaderboardRowData[]>;
  /** Public global leaderboard (cc_get_leaderboard). */
  getLeaderboard(metric: LeaderboardMetric, period: LeaderboardPeriod, limit: number): Promise<LeaderboardEntryData[]>;
  /** Caller's own rank on a leaderboard (cc_get_my_leaderboard_rank). */
  getMyLeaderboardRank(playerId: string, metric: LeaderboardMetric, period: LeaderboardPeriod): Promise<MyLeaderboardRankData | null>;
  /** Public profile subset for any player (cc_get_public_profile). */
  getPublicProfile(playerId: string): Promise<PublicProfileData | null>;
  /** Caller's own public-stats row (cc_my_stats_summary). */
  getMyStats(playerId: string): Promise<PublicStatsData | null>;
  /** Any player's public-stats row (cc_public_stats). */
  getPublicStats(playerId: string): Promise<PublicStatsData | null>;
  /** Username availability (cc_is_username_available). */
  isUsernameAvailable(username: string): Promise<boolean>;
  /** Caller's own profile summary (cc_my_profile_summary). */
  getMyProfileSummary(playerId: string): Promise<ProfileSummaryData | null>;
  /** Active market listings, server-filtered/sorted/paginated (0019 browse query). */
  getActiveMarketListings(query?: MarketListingQuery): Promise<{ listings: MarketListingData[]; total: number }>;
  /** Completed-sales stats per identity key (0019 price intelligence). */
  getMarketPriceStats(keys: string[]): Promise<Record<string, PriceStats>>;
  /** Caller's own runtime items (runtimeStateService item read). */
  getMyRuntimeItems(playerId: string): Promise<RuntimeItemData[]>;
  /** Caller's collection log + legendary core balance (0026); null when no profile. */
  getCollections(playerId: string): Promise<CollectionsData | null>;
  /** Caller's lifetime stats + trophy showcase, folded from server records (0034); null when no profile. */
  getProfileStats(playerId: string): Promise<ProfileLifetimeData | null>;
  /** Weekly race boards: current week's live standings + last week's finals and the caller's reward outcome (0035); null when no profile. */
  getWeeklyLeaderboards(playerId: string, now: Date): Promise<WeeklyLeaderboardsData | null>;
  /** Caller's cache box lane state for the current UTC day (0037): opened today / remaining / free available; null when no profile. */
  getCacheLane(playerId: string, now: Date): Promise<CacheLaneView | null>;
  /** Caller's unified activity record (AL-2): cursor-paginated, kind-filtered, searchable projection over the ledger + domain rows; null when no profile. */
  getActivityLog(playerId: string, query: ActivityLogQuery): Promise<ActivityLogPage | null>;
}

// ---------------------------------------------------------------------------
// Shared pure logic — used by the in-memory store. The Pg store runs the
// ported SQL twins in db/migrations/0003_read_apis.sql; the two are kept
// honest by exercising both against the same scenarios in tests.
// ---------------------------------------------------------------------------

export const RESERVED_USERNAMES: readonly string[] = [
  'admin', 'administrator', 'mod', 'moderator', 'system', 'support',
  'help', 'null', 'guest', 'anonymous', 'cybercache', 'nousresearch',
];

/** Mirrors cc_validate_username + the taken check in cc_is_username_available. */
export function usernameAvailable(username: string, takenLowerTrimmed: ReadonlySet<string>): boolean {
  if (typeof username !== 'string') return false;
  const cleaned = username.trim().toLowerCase();
  if (cleaned.length < 3 || cleaned.length > 24) return false;
  if (/[^a-z0-9_-]/.test(cleaned)) return false;
  if (RESERVED_USERNAMES.includes(cleaned)) return false;
  return !takenLowerTrimmed.has(cleaned);
}

const METRIC_FIELD: Record<LeaderboardMetric, keyof ProgressionSnapshotData> = {
  level: 'level',
  xp: 'xp',
  net_worth: 'net_worth',
  total_kills: 'total_kills',
  kdr: 'total_kills', // special-cased below (needs total_deaths too)
  highest_boss_tier: 'highest_boss_tier',
  total_mastery_xp: 'total_mastery_xp',
  highest_mastery_level: 'highest_mastery_level',
  legendary_items: 'legendary_items',
  total_items: 'total_items',
};

function metricValue(snap: ProgressionSnapshotData, metric: LeaderboardMetric): number | null {
  if (metric === 'kdr') {
    if (snap.total_kills === null || snap.total_deaths === null || snap.total_deaths === 0) return null;
    return snap.total_kills / snap.total_deaths;
  }
  const raw = snap[METRIC_FIELD[metric]];
  return typeof raw === 'number' ? raw : null;
}

function periodStart(period: LeaderboardPeriod, now: Date): number {
  if (period === 'weekly') return now.getTime() - 7 * 24 * 60 * 60 * 1000;
  if (period === 'daily') return now.getTime() - 24 * 60 * 60 * 1000;
  return Number.NEGATIVE_INFINITY; // all_time: the SQL uses 1970-01-01
}

/** Mirrors cc_get_leaderboard: latest snapshot inside the period window per
 * player, previous value from the latest snapshot before the window.
 * 0098: a player whose latest snapshot carries no lifetime kill
 * (total_kills null or 0) is skipped before ranking — the SQL predicate
 * is coalesce(l.total_kills, 0) >= 1 on that same latest snapshot. */
export function computeLeaderboard(
  snapshots: readonly ProgressionSnapshotData[],
  usernames: ReadonlyMap<string, string | null>,
  metric: LeaderboardMetric,
  period: LeaderboardPeriod,
  limit: number,
  now: Date,
): LeaderboardEntryData[] {
  const minTime = periodStart(period, now);
  const latest = new Map<string, ProgressionSnapshotData>();
  const prior = new Map<string, ProgressionSnapshotData>();
  for (const snap of snapshots) {
    const at = new Date(snap.snapshot_at).getTime();
    const target = at >= minTime ? latest : prior;
    const existing = target.get(snap.player_id);
    if (!existing || new Date(existing.snapshot_at).getTime() <= at) target.set(snap.player_id, snap);
  }
  const rows: LeaderboardEntryData[] = [];
  for (const [playerId, snap] of latest) {
    if (!usernames.has(playerId)) continue; // SQL inner-joins profiles
    if ((snap.total_kills ?? 0) < 1) continue; // 0098 honesty filter (see above)
    const current = metricValue(snap, metric);
    if (current === null) continue;
    const prevSnap = prior.get(playerId);
    const previous = prevSnap ? metricValue(prevSnap, metric) : null;
    rows.push({
      rank: 0,
      player_id: playerId,
      username: usernames.get(playerId) ?? null,
      value: current,
      previous_value: previous,
      trend: previous === null || previous === 0 ? 0 : (current - previous) / previous,
    });
  }
  rows.sort((a, b) => b.value - a.value);
  rows.forEach((row, i) => { row.rank = i + 1; });
  return rows.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Lifetime fold (0034) — the one computation both read stores run.
// Pg fetches the raw rows; the in-memory store reads its seed; both
// fold here so the two can never disagree about what a record means.
// ---------------------------------------------------------------------------

function foldRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function foldNum(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function addTo(map: Record<string, number>, key: string, amount: number): void {
  if (!key || amount === 0) return;
  map[key] = (map[key] ?? 0) + amount;
}

const SHOWCASE_RARITY_RANK: Record<string, number> = {
  Legendary: 5, Epic: 4, Rare: 3, Uncommon: 2, Common: 1,
};

/**
 * CONS-02 (audit fix A): the discovery gate for boss victories. Before
 * migration 0040 a boss resolution applied in two commits — the
 * attempt (with its rewards and victory ledger row) first, the loot
 * store second — so a failure between them persisted a "victory" whose
 * resolution never fully landed: the 2026-11-01 production walk showed
 * "Boss victories 2 of 2 attempts" beside "Bosses downed 0 / 13" for
 * two attempts that had 500'd in the loot step. The boss discovery
 * record is the fold's proof of a fully-applied victory — the route
 * writes it in the same post-apply step as the rest of the resolution —
 * so a victory row counts only when its boss has a discovery. When both
 * timestamps are known, the discovery must also not postdate the row
 * by more than the in-request slack: a discovery written much later
 * belongs to a LATER real downing of the same boss, not to this row
 * (a phantom followed by a real down must stay uncounted). Rows or
 * discoveries without usable timestamps fall back to the existence
 * check. Migration 0040 makes new phantoms impossible at the source;
 * this gate keeps pre-0040 rows honest.
 */
const BOSS_DISCOVERY_SLACK_MS = 120_000;

function bossVictoryCounts(
  bossId: string,
  rowCreatedAt: string | undefined,
  downedAtByBoss: ReadonlyMap<string, string>,
): boolean {
  const discoveredAt = downedAtByBoss.get(bossId);
  if (!discoveredAt) return false;
  const rowMs = rowCreatedAt ? Date.parse(rowCreatedAt) : NaN;
  const discoveredMs = Date.parse(discoveredAt);
  if (Number.isFinite(rowMs) && Number.isFinite(discoveredMs)) {
    return discoveredMs <= rowMs + BOSS_DISCOVERY_SLACK_MS;
  }
  return true;
}

/**
 * The ONE collection counting rule (CONS-04): collection aggregates
 * count the gear the inventory surfaces can actually show. Vehicles
 * are excluded (they are reported separately, never as collection
 * items). For weapons the showable test is isUsableWeaponPayload —
 * under the pre-gear-truth seed that excluded the sparse bootstrap
 * starter (no combat numbers; migration 0040's baseDamage marker in
 * the player_public_stats view). The gear-truth repair materializes
 * the starter into the real generated pistol BEFORE any fold reads
 * it (every reads entry point repairs first), so it now counts and
 * ranks as the Common level-1 weapon it is — the rule's principle
 * (count what can be shown) is unchanged; the starter can finally
 * be shown. The usable check remains the guard against genuinely
 * corrupt weapon payloads.
 */
export function isCollectionCountableItem(item: RuntimeItemData): boolean {
  if (item.kind === 'vehicle') return false;
  if (item.kind === 'weapon') return isUsableWeaponPayload(item.payload as unknown as GearItem);
  return true;
}

/** Server ranking for the trophy shelf: rarity tier, then item level, then newest first. */
export function rankShowcaseWeapons(items: readonly RuntimeItemData[], limit = 3): RuntimeItemData[] {
  const levelOf = (item: RuntimeItemData): number =>
    item.item_level ?? foldNum(foldRecord(item.payload).level) ?? 0;
  return items
    // CONS-04: only showable weapons rank. The bootstrap starter,
    // repaired to a real Common L1 pistol before folds read it,
    // ranks by that honest tier — it headlines a shelf only when
    // nothing rarer stands beside it.
    .filter((item) => item.kind === 'weapon' && isUsableWeaponPayload(item.payload as unknown as GearItem))
    .sort((a, b) => {
      const rarityDelta = (SHOWCASE_RARITY_RANK[b.rarity ?? ''] ?? 0) - (SHOWCASE_RARITY_RANK[a.rarity ?? ''] ?? 0);
      if (rarityDelta !== 0) return rarityDelta;
      const levelDelta = levelOf(b) - levelOf(a);
      if (levelDelta !== 0) return levelDelta;
      return b.created_at.localeCompare(a.created_at);
    })
    .slice(0, limit);
}

/** The shelf size: three weapons headline, pinned or ranked (0034/0058). */
export const SHOWCASE_LIMIT = 3;

/**
 * The shelf composition (0058): the player's hand-pinned weapons
 * lead, in pin order; the auto-rank fills the remaining slots.
 * Pins resolve against the player's CURRENT items under the same
 * showable rule the rank applies — a pin naming an item that was
 * sold, salvaged, or never existed resolves to nothing, and a pin
 * can never surface an item the caller does not own, because this
 * list is built only from the owner's own item rows. At most
 * SHOWCASE_LIMIT pins are honored, however the storage was seeded.
 * Returns the shelf rows plus the ids that actually pinned (the
 * client marks exactly those rows — a stored pin that no longer
 * resolves does not print as pinned).
 */
export function composeShowcaseWeapons(
  items: readonly RuntimeItemData[],
  pinnedItemIds: readonly string[],
  limit = SHOWCASE_LIMIT,
): { top_weapons: RuntimeItemData[]; pinned_item_ids: string[] } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const pinned: RuntimeItemData[] = [];
  const honored: string[] = [];
  for (const id of pinnedItemIds) {
    if (pinned.length >= limit) break;
    const item = byId.get(id);
    if (!item) continue;
    if (item.kind !== 'weapon' || !isUsableWeaponPayload(item.payload as unknown as GearItem)) continue;
    if (honored.includes(id)) continue;
    pinned.push(item);
    honored.push(id);
  }
  const fill = rankShowcaseWeapons(items, limit)
    .filter((item) => !honored.includes(item.id))
    .slice(0, limit - pinned.length);
  return { top_weapons: [...pinned, ...fill], pinned_item_ids: honored };
}

export function computeProfileLifetime(input: ProfileLifetimeInput): ProfileLifetimeData {
  const killsByArea: Record<string, number> = {};
  let roamingKills = 0;
  let eliteKills = 0;
  let bossAttempts = 0;
  let bossVictories = 0;
  const bossByBoss: Record<string, number> = {};
  let cachesOpened = 0;
  let rewardedKeys = 0;
  let salvageItems = 0;
  let salvageScrap = 0;
  let legendariesSalvaged = 0;
  let coresMinted = 0;
  let purchases = 0;
  let purchasesVolume = 0;
  let reforges = 0;
  let resurrections = 0;

  // Earliest boss discovery per boss — the victory gate's source of
  // truth (CONS-02), computed before the ledger loop that consults it.
  const downedAtByBoss = new Map<string, string>();
  for (const discovery of input.discoveries) {
    if (discovery.family !== 'boss') continue;
    const prior = downedAtByBoss.get(discovery.entry_key);
    if (!prior || discovery.discovered_at < prior) {
      downedAtByBoss.set(discovery.entry_key, discovery.discovered_at);
    }
  }

  for (const entry of input.ledger) {
    const payload = foldRecord(entry.result_payload);
    switch (entry.action_type) {
      case 'cc_apply_chef_rewards':
      case 'cc_settle_offline_roaming': {
        const kills = foldNum(foldRecord(payload.rewards).kills_recorded);
        roamingKills += kills;
        addTo(killsByArea, typeof payload.area_id === 'string' ? payload.area_id : '', kills);
        break;
      }
      case 'roaming.elite_kill':
        eliteKills += foldNum(payload.elite_kills);
        break;
      case 'cc_apply_boss_attempt': {
        bossAttempts += 1;
        const bossId = typeof payload.boss_id === 'string' ? payload.boss_id : '';
        if (
          foldRecord(payload.attempt).victory === true
          && bossVictoryCounts(bossId, entry.created_at, downedAtByBoss)
        ) {
          bossVictories += 1;
          addTo(bossByBoss, bossId, 1);
        }
        break;
      }
      case 'cc_make_item':
        cachesOpened += 1;
        break;
      case 'cc_claim_rewarded_cache_key':
        rewardedKeys += 1;
        break;
      case 'cc_recycle_item': {
        salvageItems += 1;
        salvageScrap += foldNum(payload.scrap_award);
        coresMinted += foldNum(payload.cores_award);
        if (foldRecord(payload.item).rarity === 'Legendary') legendariesSalvaged += 1;
        break;
      }
      case 'cc_accept_listing': {
        purchases += 1;
        purchasesVolume += foldNum(foldRecord(payload.listing).price_credits);
        break;
      }
      case 'cc_reforge_item':
        reforges += 1;
        break;
      case 'cc_resurrect':
        resurrections += 1;
        break;
      default:
        break;
    }
  }

  const collectionsByFamily: Record<string, number> = {};
  const legendaryBySource: Record<string, number> = {};
  let namedElitesDowned = 0;
  let bossesDowned = 0;
  for (const discovery of input.discoveries) {
    addTo(collectionsByFamily, discovery.family, 1);
    if (discovery.family === 'named_elite') namedElitesDowned += 1;
    if (discovery.family === 'boss') bossesDowned += 1;
    if (discovery.family === 'legendary_effect' || discovery.family === 'weapon_frame') {
      addTo(legendaryBySource, discovery.source, 1);
    }
  }

  // Endless: best depth derives from ENDED run rows only (0028 law —
  // an active run has proven nothing yet).
  let endlessRuns = 0;
  let bestDepth = 0;
  let endlessDeaths = 0;
  let endlessBanked = 0;
  let endlessAbandoned = 0;
  for (const run of input.endlessRuns) {
    if (run.status === 'active') continue;
    endlessRuns += 1;
    bestDepth = Math.max(bestDepth, run.depth_reached);
    if (run.status === 'died') endlessDeaths += 1;
    if (run.status === 'banked') endlessBanked += 1;
    if (run.status === 'abandoned') endlessAbandoned += 1;
  }

  let dispatchCompleted = 0;
  let dispatchFoot = 0;
  let dispatchCourier = 0;
  let dispatchCredits = 0;
  for (const mission of input.dispatchMissions) {
    if (mission.status !== 'settled') continue;
    dispatchCompleted += 1;
    if (mission.contract_family === 'foot') dispatchFoot += 1;
    if (mission.contract_family === 'courier') dispatchCourier += 1;
    // The settler credits floor(payout × fraction) (0032) — recompute
    // the paid amount from the row's own snapshotted terms.
    dispatchCredits += Math.floor(mission.payout_credits * (mission.payout_fraction ?? 1));
  }

  let craftTotalUnits = 0;
  const craftByKind: Record<string, number> = {};
  let selfRepairJobs = 0;
  let selfRepairPoints = 0;
  for (const job of input.craftJobs) {
    craftTotalUnits += job.units_completed;
    addTo(craftByKind, job.kind, job.units_completed);
    if (job.kind === 'repair') {
      selfRepairJobs += 1;
      for (const output of job.outputs) {
        selfRepairPoints += foldNum(foldRecord(output).pointsRestored);
      }
    }
  }

  let boardPoints = 0;
  let boardJobsCompleted = 0;
  let boardCredits = 0;
  for (const job of input.serviceJobs) {
    if (job.status !== 'completed') continue;
    boardJobsCompleted += 1;
    boardPoints += job.points_restored;
    boardCredits += job.paid_credits;
  }

  const usedByType: Record<string, number> = {};
  let usedTotal = 0;
  for (const event of input.consumableEvents) {
    if (event.event_type !== 'used' || event.quantity_delta >= 0) continue;
    const used = -event.quantity_delta;
    usedTotal += used;
    addTo(usedByType, event.consumable_type, used);
  }
  const topUsed = Object.entries(usedByType)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))
    .slice(0, 5);

  const coresBalance = input.profile.legendary_cores;
  const cacheRankTotalRanks = Object.values(input.profile.cache_rank_spends)
    .reduce((sum, ranks) => sum + foldNum(ranks), 0);

  return {
    kills: {
      roaming: roamingKills,
      by_area: killsByArea,
      by_weapon_type: { ...input.killStats },
      by_element: { ...input.killElementStats },
      elites: eliteKills,
      named_elites_downed: namedElitesDowned,
    },
    deaths: input.lifetime.deaths,
    credits: {
      earned: input.lifetime.credits_earned,
      spent: input.lifetime.credits_spent,
      since: input.lifetime.credits_since,
    },
    bosses: {
      attempts: bossAttempts,
      victories: bossVictories,
      by_boss: bossByBoss,
      downed: bossesDowned,
    },
    endless: {
      runs: endlessRuns,
      best_depth: bestDepth,
      deaths: endlessDeaths,
      banked: endlessBanked,
      abandoned: endlessAbandoned,
    },
    legendaries: {
      salvaged: legendariesSalvaged,
      cores_minted: coresMinted,
      cores_spent: Math.max(0, coresMinted - coresBalance),
      cores_balance: coresBalance,
      discoveries_by_source: legendaryBySource,
    },
    caches: { opened: cachesOpened, rewarded_keys: rewardedKeys },
    crafting: { total_units: craftTotalUnits, units_by_kind: craftByKind },
    consumables: { used_total: usedTotal, top_used: topUsed },
    repair: {
      board_points_restored: boardPoints,
      board_jobs_completed: boardJobsCompleted,
      board_credits_earned: boardCredits,
      self_points_restored: selfRepairPoints,
      self_jobs: selfRepairJobs,
    },
    dispatch: {
      completed: dispatchCompleted,
      foot: dispatchFoot,
      courier: dispatchCourier,
      credits_earned: dispatchCredits,
    },
    extraction: {
      passes: input.extraction?.finalized_passes ?? 0,
      xp_awarded: input.extraction?.total_xp_awarded ?? 0,
    },
    market: {
      sales: input.soldListings.length,
      sales_volume: input.soldListings.reduce((sum, l) => sum + l.price_credits, 0),
      fees_paid: input.sellerFeesPaid,
      purchases,
      purchases_volume: purchasesVolume,
    },
    salvage: { items: salvageItems, scrap_earned: salvageScrap },
    reforges,
    resurrections,
    collections: {
      discovered: input.discoveries.length,
      by_family: collectionsByFamily,
    },
    showcase: {
      ...composeShowcaseWeapons(input.items, input.showcasePins ?? []),
      best_endless_depth: bestDepth,
      cache_rank_tokens: input.profile.cache_rank_tokens,
      cache_rank_total_ranks: cacheRankTotalRanks,
      collections_discovered: input.discoveries.length,
      // PR-11: the equipped build's completed Overclock Combos,
      // resolved from the fold's own item rows (equipped only) + the
      // profile's skill context — the same resolution the Chef
      // prices, projected to names for the public shelf.
      discovered_combos: synergyResolutionFromRecords(
        input.items
          .filter((item) => item.equipped_slot != null)
          .map((item) => item.payload as unknown as GearItem),
        input.profile.skill_spends ?? {},
        {
          active_hunter_id: input.profile.active_hunter_id ?? null,
          action_skill_selection: input.profile.action_skill_selection ?? null,
        },
      ).activeCombos.map((combo) => combo.name),
    },
  };
}

// ---------------------------------------------------------------------------
// Weekly boards (0035) — the shaping both read stores run. The fold
// input covers [previous week start, current week end); each week's
// boards fold their own window out of it, so one fetch serves both.
// ---------------------------------------------------------------------------

export const WEEKLY_BOARD_TOP_N = 10;

export interface WeeklyBoardsRaw {
  input: WeeklyFoldInput;
  /** week_key → settled_at (ISO), for weeks settlement has closed. */
  settlements: ReadonlyMap<string, string>;
  /** Reward rows (the read stores fetch the caller's; shaping filters by week + race + caller). */
  rewards: readonly WeeklyRewardRecordData[];
  /** The caller's drop-luck buff rows, active or not (shaping filters by expiry). */
  dropBuffs: ReadonlyArray<{ bonus: number; expires_at: string }>;
}

export function buildWeeklyLeaderboards(
  raw: WeeklyBoardsRaw,
  playerId: string,
  now: Date,
): WeeklyLeaderboardsData {
  const currentKey = weekKeyOf(now);
  const previousKey = weekKeyOffset(now, -1);
  const boardFor = (weekKey: string, withRewards: boolean): WeeklyRaceBoardData[] => {
    const { start, end } = weekWindow(weekKey);
    return racesForWeek(weekKey).map((race) => {
      const standings = computeRaceStandings(raw.input, race.id, start, end);
      const mine = standings.find((s) => s.player_id === playerId);
      const reward = withRewards
        ? raw.rewards.find(
          (r) => r.week_key === weekKey && r.race_id === race.id && r.player_id === playerId,
        )
        : undefined;
      return {
        id: race.id,
        label: race.label,
        unit: race.unit,
        blurb: race.blurb,
        min_qualifying_value: race.minQualifyingValue,
        entries: standings.slice(0, WEEKLY_BOARD_TOP_N),
        participant_count: standings.length,
        me: mine ? { rank: mine.rank, value: mine.value } : null,
        my_reward: reward
          ? {
            rank: reward.rank,
            cache_keys: reward.cache_keys,
            buff_bonus: reward.buff_bonus,
            buff_hours: reward.buff_hours,
            buff_expires_at: reward.buff_expires_at,
          }
          : null,
      };
    });
  };
  const nowMs = now.getTime();
  let myDropBuff: { bonus: number; expires_at: string } | null = null;
  for (const buff of raw.dropBuffs) {
    if (Date.parse(buff.expires_at) <= nowMs) continue;
    if (!myDropBuff || buff.bonus > myDropBuff.bonus
      || (buff.bonus === myDropBuff.bonus && buff.expires_at > myDropBuff.expires_at)) {
      myDropBuff = { bonus: buff.bonus, expires_at: buff.expires_at };
    }
  }
  const currentWindow = weekWindow(currentKey);
  const previousWindow = weekWindow(previousKey);
  return {
    week: { key: currentKey, start: currentWindow.start, ends_at: currentWindow.end },
    races: boardFor(currentKey, false),
    previous_week: {
      key: previousKey,
      start: previousWindow.start,
      ends_at: previousWindow.end,
      settled: raw.settlements.has(previousKey),
      settled_at: raw.settlements.get(previousKey) ?? null,
      races: boardFor(previousKey, true),
    },
    my_drop_buff: myDropBuff,
  };
}

// ---------------------------------------------------------------------------
// In-memory implementation (tests; single-process dev)
// ---------------------------------------------------------------------------

export interface MemMasteryDefinition {
  id: string;
  category: string;
  label: string;
  is_ranked: boolean;
  is_active: boolean;
}

export interface MemPlayerMastery {
  user_id: string;
  mastery_id: string;
  mastery_xp: number;
  mastery_level: number;
}

export interface MemCombatStats {
  user_id: string;
  total_kills: number;
  total_deaths: number;
  longest_kill_streak: number;
  highest_boss_tier: number;
  active_play_seconds: number;
  idle_play_seconds: number;
  kills_by_area: Record<string, number>;
  kills_by_weapon_type: Record<string, number>;
  kills_by_element: Record<string, number>;
}

export interface MemItem {
  id: string;
  owner_user_id: string;
  kind: string;
  item_level: number | null;
  rarity: string | null;
  is_locked: boolean;
  runtime_state: string;
  equipped_slot: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  /** Vehicle wear (0021); absent for non-vehicle seeds. */
  condition_current?: number | null;
  condition_max?: number | null;
}

export interface MemListing {
  id: string;
  seller_user_id: string;
  /** Null for consumable/material listings (0019). */
  item_instance_id: string | null;
  price_credits: number;
  status: string;
  listed_at: string;
  sold_at?: string | null;
  // Market depth (0019) — optional; browseRowFor derives the rest.
  // Sellable resources (0050) add fragment/core/essence + essence_id.
  listing_kind?: 'gear' | 'consumable' | 'material' | 'vehicle' | 'fragment' | 'core' | 'essence' | 'cosmetic' | 'skin';
  quantity?: number;
  quality_percent?: number | null;
  consumable_type?: string | null;
  material_id?: string | null;
  essence_id?: string | null;
  identity_key?: string | null;
  category?: string | null;
  display_name?: string | null;
  weapon_type?: string | null;
  element?: string | null;
  rarity?: string | null;
  item_level?: number | null;
  seller_type?: 'player' | 'npc';
  part_id?: string | null;
  tint_palette_id?: string | null;
}

/** Seedable in-memory dataset for the read surface. */
export interface ReadSeed {
  profiles: ProfileRowData[];
  snapshots: ProgressionSnapshotData[];
  masteryDefinitions: MemMasteryDefinition[];
  playerMasteries: MemPlayerMastery[];
  combatStats: MemCombatStats[];
  netWorth: Record<string, number>;
  items: MemItem[];
  listings: MemListing[];
  /** Collection discovery rows (0026). Optional: older seeds omit it. */
  discoveries?: (CollectionDiscoveryData & { user_id: string })[];
  /** Verified-action ledger rows, ALL users (the seller-fee fold scans buyers' rows). Optional (0034). */
  ledger?: LedgerEntryData[];
  /** Endless run rows (0028). Optional (0034). */
  endlessRuns?: (EndlessRunRecordData & { user_id: string })[];
  /** Dispatch mission rows (0032). Optional (0034). */
  dispatchMissions?: (DispatchMissionRecordData & { user_id: string })[];
  /** Craft job rows (0024/0025). Optional (0034). */
  craftJobs?: (CraftJobRecordData & { user_id: string })[];
  /** Repair-board service jobs (0025). Optional (0034). */
  serviceJobs?: (ServiceJobRecordData & { provider_user_id: string })[];
  /** Consumable event rows (0004). Optional (0034). */
  consumableEvents?: (ConsumableEventRecordData & { user_id: string })[];
  /** Extraction state rows (0033). Optional (0034). */
  extractionStates?: Array<{ user_id: string; finalized_passes: number; total_xp_awarded: number }>;
  /** player_kill_stats rows (0034). Optional. */
  killStats?: Array<{ user_id: string; weapon_type: string; kills: number }>;
  /** Element kill rows (0051). Optional: older seeds omit it. */
  killElementStats?: Array<{ user_id: string; element: string; kills: number }>;
  /** Lifetime counter rows (0051). Optional: older seeds omit it. */
  lifetimeCounters?: Array<{
    user_id: string; deaths: number; credits_earned: number; credits_spent: number;
    tracking_started_at: string;
  }>;
  /** Weekly leaderboard settlement rows (0035). Optional. */
  leaderboardSettlements?: Array<{ week_key: string; settled_at: string }>;
  /** Weekly leaderboard reward rows (0035). Optional. */
  leaderboardRewards?: WeeklyRewardRecordData[];
  /** Weekly leaderboard drop-luck buff rows (0035). Optional. */
  dropBuffs?: Array<{ player_id: string; bonus: number; expires_at: string }>;
  /** Cache box opening rows (0037). Optional: older seeds omit it. */
  cacheBoxOpenings?: Array<{ user_id: string; open_day: string; payment: string }>;
  /** Trophy Shelf pin rows (0058). Optional: older seeds omit it. */
  showcasePins?: Array<{ user_id: string; item_id: string; pin_order: number }>;
  /** Activity Log rows (AL-2) with the fields the fold shapes omit (row ids, timestamps). Optional. */
  activityLedger?: Array<ActivityLedgerRow & { user_id: string }>;
  activityCraftJobs?: Array<ActivityCraftJobRow & { user_id: string }>;
  activityDispatchMissions?: Array<ActivityDispatchRow & { user_id: string }>;
  activityEndlessRuns?: Array<ActivityEndlessRow & { user_id: string }>;
}

export function emptyReadSeed(): ReadSeed {
  return {
    profiles: [], snapshots: [], masteryDefinitions: [], playerMasteries: [],
    combatStats: [], netWorth: {}, items: [], listings: [],
  };
}

/**
 * Assemble one player's AL-2 projection input from the seed — the
 * in-memory twin of PgReadStore.getActivityLog's fetches. Rich seed
 * arrays (activityLedger / activityCraftJobs / …) carry the fields
 * the fold-shaped seed types omit (row ids, completion timestamps);
 * the plain `ledger` seed still answers, with synthesized row ids
 * and epoch timestamps where a row carries none.
 */
function activityInputFromSeed(seed: ReadSeed, playerId: string): ActivityRawInput {
  const rich = seed.activityLedger ?? null;
  const ownLedger: ActivityLedgerRow[] = rich
    ? rich.filter((r) => r.user_id === playerId).map((r) => ({
      id: r.id, action_type: r.action_type, result_payload: foldRecord(r.result_payload), created_at: r.created_at,
      nonce: r.nonce ?? null,
    }))
    : (seed.ledger ?? []).filter((r) => r.user_id === playerId).map((r, i) => ({
      id: `mem-ledger-${i}`, action_type: r.action_type, result_payload: foldRecord(r.result_payload),
      created_at: r.created_at ?? '1970-01-01T00:00:00.000Z',
      nonce: r.idempotency_key ?? null,
    }));
  const acceptRows: Array<{ user_id: string; result_payload: Record<string, unknown> }> = rich
    ? rich.filter((r) => r.action_type === 'cc_accept_listing' || r.action_type === 'cc_quickbuy_fill')
    : (seed.ledger ?? []).filter((r) => r.action_type === 'cc_accept_listing' || r.action_type === 'cc_quickbuy_fill');
  const purchasedItemIds = new Set<string>();
  const saleFacts = new Map<string, { feeCredits: number | null; buyerId: string | null; proceedsCredits: number | null }>();
  for (const entry of acceptRows) {
    const payload = foldRecord(entry.result_payload);
    const listing = foldRecord(payload.listing);
    if (entry.user_id === playerId) {
      const itemId = foldRecord(payload.item).id ?? listing.item_instance_id;
      if (typeof itemId === 'string') purchasedItemIds.add(itemId);
    }
    if (typeof listing.id === 'string' && listing.seller_user_id === playerId) {
      // A listing can fill in several legs (partial takes); each
      // leg's accept row carries its own market_fee block, so the
      // listing-level fee and proceeds are the SUM across legs —
      // the totals the sale actually charged and credited.
      const feeBlock = foldRecord(payload.market_fee);
      const fee = typeof feeBlock.fee_credits === 'number' ? feeBlock.fee_credits : null;
      const proceeds = typeof feeBlock.seller_proceeds === 'number' ? feeBlock.seller_proceeds : null;
      const prior = saleFacts.get(listing.id);
      saleFacts.set(listing.id, {
        feeCredits: fee === null ? (prior?.feeCredits ?? null) : (prior?.feeCredits ?? 0) + fee,
        buyerId: entry.user_id,
        proceedsCredits: proceeds === null ? (prior?.proceedsCredits ?? null) : (prior?.proceedsCredits ?? 0) + proceeds,
      });
    }
  }
  const cacheItemIds = new Set<string>();
  for (const row of ownLedger) {
    if (row.action_type !== 'cc_make_item') continue;
    const itemId = foldRecord(row.result_payload.item).id;
    if (typeof itemId === 'string') cacheItemIds.add(itemId);
  }
  const names = new Map<string, string>();
  for (const p of seed.profiles) {
    const name = p.display_name ?? p.username;
    if (name) names.set(p.id, name);
  }
  return {
    ledger: ownLedger,
    items: seed.items.filter((i) => i.owner_user_id === playerId).map((i) => ({
      id: i.id, kind: i.kind, rarity: i.rarity, item_level: i.item_level,
      runtime_state: i.runtime_state, payload: i.payload, created_at: i.created_at,
    })),
    soldListings: (seed.listings ?? [])
      .filter((l) => l.seller_user_id === playerId && l.status === 'sold' && typeof l.sold_at === 'string')
      .map((l) => ({
        id: l.id, item_instance_id: l.item_instance_id, price_credits: l.price_credits,
        sold_at: l.sold_at as string, listing_kind: l.listing_kind ?? null,
        display_name: l.display_name ?? null, rarity: l.rarity ?? null, item_level: l.item_level ?? null,
      })),
    craftJobs: (seed.activityCraftJobs ?? []).filter((j) => j.user_id === playerId).map((j) => ({
      id: j.id, kind: j.kind, recipe_id: j.recipe_id, bench: j.bench, units_total: j.units_total,
      units_completed: j.units_completed, outputs: j.outputs, xp_awarded: j.xp_awarded, completed_at: j.completed_at,
    })),
    dispatchMissions: (seed.activityDispatchMissions ?? []).filter((m) => m.user_id === playerId).map((m) => ({
      id: m.id, contract_family: m.contract_family, payout_credits: m.payout_credits,
      payout_fraction: m.payout_fraction, departed_at: m.departed_at, settled_at: m.settled_at,
    })),
    endlessRuns: (seed.activityEndlessRuns ?? []).filter((r) => r.user_id === playerId).map((r) => ({
      id: r.id, status: r.status, depth_reached: r.depth_reached, started_at: r.started_at, ended_at: r.ended_at,
    })),
    purchasedItemIds,
    cacheItemIds,
    names,
    saleFacts,
  };
}
export class InMemoryReadStore implements ReadStore {
  constructor(private readonly seed: ReadSeed = emptyReadSeed(), private readonly now: () => Date = () => new Date()) {
    // Econ 5 (0069): fold any seed's legacy scrap balance into the
    // unified materials stock; the row's `scrap` field from here on
    // is a read projection of materials['Scrap'], never a balance.
    for (const p of this.seed.profiles) {
      const legacyScrap = typeof p.scrap === 'number' ? p.scrap : 0;
      if (legacyScrap !== 0) {
        p.materials = { ...(p.materials ?? {}), Scrap: ((p.materials?.['Scrap'] ?? 0) + legacyScrap) };
        p.scrap = 0;
      }
    }
  }

  async getProfile(playerId: string): Promise<ProfileRowData | null> {
    const row = this.seed.profiles.find((p) => p.id === playerId) ?? null;
    return row ? { ...row, scrap: row.materials?.['Scrap'] ?? 0 } : null;
  }

  async getCollections(playerId: string): Promise<CollectionsData | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    const discoveries = (this.seed.discoveries ?? [])
      .filter((d) => d.user_id === playerId)
      .map(({ family, entry_key, source, discovered_at }) => ({ family, entry_key, source, discovered_at }))
      .sort((a, b) => a.discovered_at.localeCompare(b.discovered_at));
    return { legendary_cores: profile.legendary_cores ?? 0, discoveries };
  }

  async getCacheLane(playerId: string, now: Date): Promise<CacheLaneView | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    // Cache lane rebuilt (0082): the view is the key stock + the
    // rule. No day, no count, no cap — `now` is accepted for
    // signature compatibility with the read-store interface only.
    void now;
    return cacheLaneView({ keys: profile.cache_tokens });
  }

  async getActivityLog(playerId: string, query: ActivityLogQuery): Promise<ActivityLogPage | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    const result = queryActivityRecords(buildActivityRecords(activityInputFromSeed(this.seed, playerId)), query);
    return { records: result.records, nextCursor: result.nextCursor, limit: result.limit };
  }
  async getProfileStats(playerId: string): Promise<ProfileLifetimeData | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    const ledger = this.seed.ledger ?? [];
    // Seller fees: scan every user's accept rows for sales naming this
    // player as seller — the same cross-row fact the Pg store reads.
    let sellerFeesPaid = 0;
    for (const entry of ledger) {
      if (entry.action_type !== 'cc_accept_listing') continue;
      const payload = foldRecord(entry.result_payload);
      if (foldRecord(payload.listing).seller_user_id === playerId) {
        sellerFeesPaid += foldNum(foldRecord(payload.market_fee).fee_credits);
      }
    }
    const killStats: Record<string, number> = {};
    for (const row of this.seed.killStats ?? []) {
      if (row.user_id === playerId) killStats[row.weapon_type] = row.kills;
    }
    const killElementStats: Record<string, number> = {};
    for (const row of this.seed.killElementStats ?? []) {
      if (row.user_id === playerId) killElementStats[row.element] = row.kills;
    }
    const lifetimeRow = (this.seed.lifetimeCounters ?? []).find((r) => r.user_id === playerId);
    const extraction = (this.seed.extractionStates ?? []).find((s) => s.user_id === playerId);
    return computeProfileLifetime({
      profile: {
        legendary_cores: profile.legendary_cores ?? 0,
        cache_rank_tokens: profile.cache_rank_tokens ?? 0,
        cache_rank_spends: profile.cache_rank_spends ?? {},
        skill_spends: profile.skill_spends ?? {},
        active_hunter_id: profile.active_hunter_id ?? null,
        action_skill_selection: profile.action_skill_selection ?? null,
      },
      discoveries: (this.seed.discoveries ?? [])
        .filter((d) => d.user_id === playerId)
        .map(({ family, entry_key, source, discovered_at }) => ({ family, entry_key, source, discovered_at })),
      ledger: ledger.filter((e) => e.user_id === playerId),
      sellerFeesPaid,
      soldListings: this.seed.listings
        .filter((l) => l.seller_user_id === playerId && l.status === 'sold')
        .map((l) => ({ price_credits: l.price_credits })),
      endlessRuns: (this.seed.endlessRuns ?? []).filter((r) => r.user_id === playerId),
      dispatchMissions: (this.seed.dispatchMissions ?? []).filter((m) => m.user_id === playerId),
      craftJobs: (this.seed.craftJobs ?? []).filter((j) => j.user_id === playerId),
      serviceJobs: (this.seed.serviceJobs ?? []).filter((j) => j.provider_user_id === playerId),
      consumableEvents: (this.seed.consumableEvents ?? []).filter((e) => e.user_id === playerId),
      extraction: extraction
        ? { finalized_passes: extraction.finalized_passes, total_xp_awarded: extraction.total_xp_awarded }
        : null,
      killStats,
      killElementStats,
      lifetime: {
        deaths: lifetimeRow?.deaths ?? 0,
        credits_earned: lifetimeRow?.credits_earned ?? 0,
        credits_spent: lifetimeRow?.credits_spent ?? 0,
        credits_since: lifetimeRow?.tracking_started_at ?? null,
      },
      items: await this.getMyRuntimeItems(playerId),
      showcasePins: (this.seed.showcasePins ?? [])
        .filter((pin) => pin.user_id === playerId)
        .sort((a, b) => a.pin_order - b.pin_order)
        .map((pin) => pin.item_id),
    });
  }

  async getWeeklyLeaderboards(playerId: string, now: Date): Promise<WeeklyLeaderboardsData | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    return buildWeeklyLeaderboards({
      input: {
        profiles: this.seed.profiles.map((p) => ({
          id: p.id, username: p.username, created_at: p.created_at,
        })),
        // Seed ledger rows without a timestamp cannot be windowed;
        // they sit at the epoch and fall outside every real week.
        ledger: (this.seed.ledger ?? []).map((e) => ({
          user_id: e.user_id,
          action_type: e.action_type,
          result_payload: e.result_payload,
          created_at: e.created_at ?? '1970-01-01T00:00:00.000Z',
        })),
        endlessRuns: (this.seed.endlessRuns ?? []).map((r) => ({
          user_id: r.user_id,
          status: r.status,
          depth_reached: r.depth_reached,
          ended_at: r.ended_at ?? null,
        })),
        excludedPlayerIds: [NPC_MARKET_USER_ID],
      },
      settlements: new Map((this.seed.leaderboardSettlements ?? []).map((s) => [s.week_key, s.settled_at])),
      rewards: this.seed.leaderboardRewards ?? [],
      dropBuffs: (this.seed.dropBuffs ?? []).filter((b) => b.player_id === playerId),
    }, playerId, now);
  }

  async getMyProgressionSnapshots(playerId: string, query: SnapshotQuery): Promise<ProgressionSnapshotData[]> {
    let rows = this.seed.snapshots.filter((s) => s.player_id === playerId);
    if (query.sources && query.sources.length > 0) rows = rows.filter((s) => query.sources!.includes(s.source));
    if (query.since) rows = rows.filter((s) => s.snapshot_at >= query.since!);
    if (query.until) rows = rows.filter((s) => s.snapshot_at <= query.until!);
    rows = rows.toSorted((a, b) => a.snapshot_at.localeCompare(b.snapshot_at));
    if (query.limit) rows = rows.slice(0, query.limit);
    return rows;
  }

  async getMyMasterySummary(playerId: string): Promise<MasterySummaryRowData[]> {
    const defs = new Map(this.seed.masteryDefinitions.map((d) => [d.id, d]));
    const rows = this.seed.playerMasteries
      .filter((m) => m.user_id === playerId && defs.has(m.mastery_id))
      .map((m) => ({
        mastery_id: m.mastery_id,
        category: defs.get(m.mastery_id)!.category,
        label: defs.get(m.mastery_id)!.label,
        mastery_xp: m.mastery_xp,
        mastery_level: m.mastery_level,
        rank: 1 + this.seed.playerMasteries.filter(
          (o) => o.mastery_id === m.mastery_id && o.mastery_xp > m.mastery_xp,
        ).length,
      }));
    rows.sort((a, b) => a.category.localeCompare(b.category) || b.mastery_xp - a.mastery_xp);
    return rows;
  }

  async getMasteryLeaderboard(masteryId: string, limit: number): Promise<MasteryLeaderboardRowData[]> {
    const def = this.seed.masteryDefinitions.find((d) => d.id === masteryId);
    if (!def || !def.is_ranked || !def.is_active) return [];
    const clamped = Math.max(1, Math.min(100, limit || 25));
    const profiles = new Map(this.seed.profiles.map((p) => [p.id, p]));
    const rows = this.seed.playerMasteries
      .filter((m) => m.mastery_id === masteryId && profiles.has(m.user_id))
      .sort((a, b) => b.mastery_xp - a.mastery_xp);
    return rows.slice(0, clamped).map((m) => ({
      // SQL rank(): 1 + number of rows with strictly greater xp (ties share).
      rank: 1 + rows.filter((o) => o.mastery_xp > m.mastery_xp).length,
      user_id: m.user_id,
      display_name: profiles.get(m.user_id)!.display_name ?? profiles.get(m.user_id)!.username ?? 'Vault Runner',
      mastery_id: m.mastery_id,
      mastery_xp: m.mastery_xp,
      mastery_level: m.mastery_level,
    }));
  }

  async getLeaderboard(metric: LeaderboardMetric, period: LeaderboardPeriod, limit: number): Promise<LeaderboardEntryData[]> {
    const usernames = new Map(this.seed.profiles.map((p) => [p.id, p.username]));
    return computeLeaderboard(this.seed.snapshots, usernames, metric, period, limit, this.now());
  }

  async getMyLeaderboardRank(playerId: string, metric: LeaderboardMetric, period: LeaderboardPeriod): Promise<MyLeaderboardRankData | null> {
    const board = await this.getLeaderboard(metric, period, 100000);
    const mine = board.find((e) => e.player_id === playerId);
    if (!mine) return null;
    const displayNames = new Map(this.seed.profiles.map((p) => [p.id, p.display_name ?? p.username]));
    return {
      rank: mine.rank, value: mine.value, previous_value: mine.previous_value,
      trend: mine.trend, total_players: board.length,
      rivals_ahead: rivalsAheadOf(board, playerId, displayNames),
    };
  }

  private statsFor(playerId: string): PublicStatsData | null {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    // Starter repair before ANY fold (gear-truth): the counts and
    // the showcase must read the same repaired rows the runtime
    // items read serves — order-independent, mirroring the Pg
    // store's repair-first profile reads.
    this.repairStarterRows(playerId);
    const combat = this.seed.combatStats.find((c) => c.user_id === playerId);
    const items = this.seed.items.filter((i) => i.owner_user_id === playerId);
    const masteries = this.seed.playerMasteries.filter((m) => m.user_id === playerId);
    const kills = combat?.total_kills ?? 0;
    const deaths = combat?.total_deaths ?? 0;
    // Gear-truth: kills by weapon type / element read from the
    // SERVER kill record (player_kill_stats — the same rows the
    // lifetime fold prints as "Kills by Weapon"), not the
    // client-mirrored combat row: the mirror's recordKill calls
    // never carried a weapon type, so its by-type map stayed empty
    // forever and Profile's Top Weapon Types read "No data yet"
    // beside a full server breakdown. The mirror map remains the
    // fallback for a player with no server record yet.
    const killTypeRecord: Record<string, number> = {};
    for (const row of this.seed.killStats ?? []) {
      if (row.user_id === playerId) killTypeRecord[row.weapon_type] = row.kills;
    }
    const killElementRecord: Record<string, number> = {};
    for (const row of this.seed.killElementStats ?? []) {
      if (row.user_id === playerId) killElementRecord[row.element] = row.kills;
    }
    // CONS-04: the view's counting rule (isCollectionCountableItem) —
    // this twin of player_public_stats must agree with migration
    // 0040's restated view on every aggregate.
    const countable = items.filter(isCollectionCountableItem);
    const levels = countable.map((i) => i.item_level).filter((v): v is number => v !== null);
    return {
      user_id: profile.id,
      username: profile.username,
      display_name: profile.display_name,
      player_level: profile.player_level,
      player_xp: profile.player_xp,
      credits: profile.credits,
      scrap: profile.materials?.['Scrap'] ?? 0,
      cache_tokens: profile.cache_tokens,
      cache_token_parts: profile.cache_token_parts,
      total_kills: kills,
      total_deaths: deaths,
      kill_death_ratio: deaths === 0 ? null : kills / deaths,
      highest_boss_tier: combat?.highest_boss_tier ?? 0,
      longest_kill_streak: combat?.longest_kill_streak ?? 0,
      active_play_seconds: combat?.active_play_seconds ?? 0,
      idle_play_seconds: combat?.idle_play_seconds ?? 0,
      kills_by_area: combat?.kills_by_area ?? {},
      kills_by_weapon_type: Object.keys(killTypeRecord).length ? killTypeRecord : (combat?.kills_by_weapon_type ?? {}),
      kills_by_element: Object.keys(killElementRecord).length ? killElementRecord : (combat?.kills_by_element ?? {}),
      net_worth: this.seed.netWorth[playerId] ?? 0,
      total_items: countable.length,
      weapons_owned: countable.filter((i) => i.kind === 'weapon').length,
      legendary_items: countable.filter((i) => i.rarity === 'Legendary').length,
      highest_item_level: levels.length ? Math.max(...levels) : 0,
      total_mastery_xp: masteries.reduce((sum, m) => sum + m.mastery_xp, 0),
      highest_mastery_level: masteries.length ? Math.max(...masteries.map((m) => m.mastery_level)) : 0,
      last_active_at: profile.updated_at,
      joined_at: profile.created_at,
    };
  }

  async getPublicProfile(playerId: string): Promise<PublicProfileData | null> {
    const s = this.statsFor(playerId);
    if (!s) return null;
    // The public shelf is the lifetime fold's showcase block — the
    // one composition path (pins + rank), projected on its own.
    const stats = await this.getProfileStats(playerId);
    const showcase: PlayerShowcaseData = stats
      ? stats.showcase
      : {
          top_weapons: [],
          pinned_item_ids: [],
          best_endless_depth: 0,
          cache_rank_tokens: 0,
          cache_rank_total_ranks: 0,
          collections_discovered: 0,
          discovered_combos: [],
        };
    return {
      player_id: s.user_id,
      username: s.username,
      display_name: s.display_name,
      level: s.player_level,
      xp: s.player_xp,
      net_worth: s.net_worth,
      total_kills: s.total_kills,
      total_deaths: s.total_deaths,
      kill_death_ratio: s.kill_death_ratio,
      highest_boss_tier: s.highest_boss_tier,
      total_mastery_xp: s.total_mastery_xp,
      highest_mastery_level: s.highest_mastery_level,
      legendary_items: s.legendary_items,
      total_items: s.total_items,
      weapons_owned: s.weapons_owned,
      highest_item_level: s.highest_item_level,
      joined_at: s.joined_at,
      last_active_at: s.last_active_at,
      showcase,
    };
  }

  async getMyStats(playerId: string): Promise<PublicStatsData | null> {
    return this.statsFor(playerId);
  }

  async getPublicStats(playerId: string): Promise<PublicStatsData | null> {
    return this.statsFor(playerId);
  }

  async isUsernameAvailable(username: string): Promise<boolean> {
    const taken = new Set(
      this.seed.profiles.map((p) => p.username?.trim().toLowerCase()).filter(Boolean) as string[],
    );
    return usernameAvailable(username, taken);
  }

  async getMyProfileSummary(playerId: string): Promise<ProfileSummaryData | null> {
    const profile = this.seed.profiles.find((p) => p.id === playerId);
    if (!profile) return null;
    return {
      user_id: profile.id,
      username: profile.username,
      display_name: profile.display_name,
      account_type: profile.account_type,
      has_username: profile.username !== null,
      username_updated_at: profile.username_updated_at,
      can_rename_at: profile.username_updated_at
        ? new Date(new Date(profile.username_updated_at).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
        : null,
    };
  }

  async getActiveMarketListings(query: MarketListingQuery = {}): Promise<{ listings: MarketListingData[]; total: number }> {
    const items = new Map(this.seed.items.map((i) => [i.id, i]));
    const active = this.seed.listings.filter((l) => l.status === 'active');
    const itemFor = (l: MemListing) => (l.item_instance_id ? items.get(l.item_instance_id) ?? null : null);
    const browsed = applyListingQuery(active.map((l) => browseRowFor(l, itemFor(l))), query);
    const byId = new Map(active.map((l) => [l.id, l]));
    const sellerNames = new Map(
      this.seed.profiles.map((p) => [p.id, p.display_name ?? p.username ?? null]),
    );
    return {
      total: browsed.total,
      listings: browsed.rows.map((row) => {
        const listing = byId.get(row.id) as MemListing;
        const item = itemFor(listing);
        return marketListingData({ ...listing, seller_name: sellerNames.get(listing.seller_user_id) ?? null }, item ? {
          id: item.id, item_level: item.item_level, rarity: item.rarity,
          is_locked: item.is_locked, runtime_state: item.runtime_state,
          equipped_slot: item.equipped_slot, payload: item.payload,
          kind: item.kind,
          condition_current: item.condition_current ?? null,
          condition_max: item.condition_max ?? null,
        } : null, item);
      }),
    };
  }

  async getMarketPriceStats(keys: string[]): Promise<Record<string, PriceStats>> {
    const items = new Map(this.seed.items.map((i) => [i.id, i]));
    const now = this.now().getTime();
    const since = now - PRICE_STATS_SUPPLY_DAYS * 24 * 60 * 60 * 1000;
    const records: SaleRecord[] = [];
    for (const l of this.seed.listings) {
      if (l.status !== 'sold' || !l.sold_at) continue;
      const soldAt = Date.parse(l.sold_at);
      if (!Number.isFinite(soldAt) || soldAt < since) continue;
      const item = l.item_instance_id ? items.get(l.item_instance_id) ?? null : null;
      const row = browseRowFor(l, item);
      // Pure player market (2026-11-04): NPC sales never fold into
      // price history — the Pg twin excludes them in SQL.
      if (row.sellerType === 'npc') continue;
      if (row.identityKey) records.push({ identityKey: row.identityKey, unitPrice: row.unitPrice, soldAt });
    }
    return computePriceStats(records, keys, now);
  }

  /** Starter repair (gear-truth slice): the bootstrap seed row's
   *  sparse payload becomes the real generated Starter Pistol in
   *  place — see src/server/lib/starterWeapon. Deterministic per
   *  row id, so every store repairs to the identical weapon. */
  private repairStarterRows(playerId: string): void {
    for (const item of this.seed.items) {
      if (item.owner_user_id === playerId) {
        repairStarterItemInPlace(item as unknown as { id: string; payload: unknown });
      }
    }
  }

  async getMyRuntimeItems(playerId: string): Promise<RuntimeItemData[]> {
    this.repairStarterRows(playerId);
    const excluded = new Set(['salvaged', 'consumed', 'listed']);
    return this.seed.items
      .filter((i) => i.owner_user_id === playerId && !excluded.has(i.runtime_state))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((i) => ({
        id: i.id, item_level: i.item_level, rarity: i.rarity, is_locked: i.is_locked,
        runtime_state: i.runtime_state, equipped_slot: i.equipped_slot,
        payload: i.payload, created_at: i.created_at,
        kind: i.kind, condition_current: i.condition_current ?? null, condition_max: i.condition_max ?? null,
      }));
  }
}

// ---------------------------------------------------------------------------
// Postgres implementation (Railway) — see db/migrations/0003_read_apis.sql
//
// pg returns int8/numeric as strings and timestamptz as Dates; PostgREST
// emits all of those as JSON numbers / ISO strings. The mappers below
// coerce to the PostgREST shapes the client already consumes.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

function num(value: unknown): number {
  return value === null || value === undefined ? 0 : Number(value);
}

function numOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function isoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

/** Exported for the B3 write store (cc_mark_reminder_seen returns a row). */
export function mapProfile(row: Row): ProfileRowData {
  return {
    ...(row as unknown as ProfileRowData),
    player_xp: num(row.player_xp),
    credits: num(row.credits),
    // Econ 5 (0069): the profile's scrap is the materials stock; the
    // retired profiles.scrap column (0 after conversion) never reads.
    scrap: num((row.materials as Record<string, number> | undefined)?.['Scrap']),
    last_claimed_tick: num(row.last_claimed_tick),
    offline_cap_hours: num(row.offline_cap_hours),
    last_idle_claim_at: iso(row.last_idle_claim_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    email_verified_at: isoOrNull(row.email_verified_at),
    verification_grace_expires_at: isoOrNull(row.verification_grace_expires_at),
    verification_reminder_last_seen_at: isoOrNull(row.verification_reminder_last_seen_at),
    last_roaming_settled_at: isoOrNull(row.last_roaming_settled_at),
    username_updated_at: isoOrNull(row.username_updated_at),
  };
}

function mapSnapshot(row: Row): ProgressionSnapshotData {
  return {
    id: num(row.id),
    player_id: row.player_id as string,
    snapshot_at: iso(row.snapshot_at),
    source: row.source as string,
    snapshot_version: num(row.snapshot_version),
    level: numOrNull(row.level),
    xp: numOrNull(row.xp),
    credits: numOrNull(row.credits),
    scrap: numOrNull(row.scrap),
    total_kills: numOrNull(row.total_kills),
    total_deaths: numOrNull(row.total_deaths),
    net_worth: numOrNull(row.net_worth),
    total_items: numOrNull(row.total_items),
    weapons_owned: numOrNull(row.weapons_owned),
    legendary_items: numOrNull(row.legendary_items),
    highest_item_level: numOrNull(row.highest_item_level),
    total_mastery_xp: numOrNull(row.total_mastery_xp),
    highest_mastery_level: numOrNull(row.highest_mastery_level),
    highest_boss_tier: numOrNull(row.highest_boss_tier),
    active_action: (row.active_action as string | null) ?? null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
  };
}

function mapStats(row: Row): PublicStatsData {
  return {
    user_id: row.user_id as string,
    username: (row.username as string | null) ?? null,
    display_name: (row.display_name as string | null) ?? null,
    player_level: num(row.player_level),
    player_xp: num(row.player_xp),
    credits: num(row.credits),
    scrap: num(row.scrap),
    cache_tokens: num(row.cache_tokens),
    cache_token_parts: num(row.cache_token_parts),
    total_kills: num(row.total_kills),
    total_deaths: num(row.total_deaths),
    kill_death_ratio: numOrNull(row.kill_death_ratio),
    highest_boss_tier: num(row.highest_boss_tier),
    longest_kill_streak: num(row.longest_kill_streak),
    active_play_seconds: num(row.active_play_seconds),
    idle_play_seconds: num(row.idle_play_seconds),
    kills_by_area: (row.kills_by_area as Record<string, number>) ?? {},
    kills_by_weapon_type: (row.kills_by_weapon_type as Record<string, number>) ?? {},
    kills_by_element: (row.kills_by_element as Record<string, number>) ?? {},
    net_worth: num(row.net_worth),
    total_items: num(row.total_items),
    weapons_owned: num(row.weapons_owned),
    legendary_items: num(row.legendary_items),
    highest_item_level: num(row.highest_item_level),
    total_mastery_xp: num(row.total_mastery_xp),
    highest_mastery_level: num(row.highest_mastery_level),
    last_active_at: iso(row.last_active_at),
    joined_at: iso(row.joined_at),
  };
}

/** The cc_get_public_profile row: the flat projection only — the
 * showcase is composed by the fold and attached by getPublicProfile. */
type PublicProfileBase = Omit<PublicProfileData, 'showcase'>;

function mapPublicProfile(row: Row): PublicProfileBase {
  return {
    player_id: row.player_id as string,
    username: (row.username as string | null) ?? null,
    display_name: (row.display_name as string | null) ?? null,
    level: num(row.level),
    xp: num(row.xp),
    net_worth: num(row.net_worth),
    total_kills: num(row.total_kills),
    total_deaths: num(row.total_deaths),
    kill_death_ratio: numOrNull(row.kill_death_ratio),
    highest_boss_tier: num(row.highest_boss_tier),
    total_mastery_xp: num(row.total_mastery_xp),
    highest_mastery_level: num(row.highest_mastery_level),
    legendary_items: num(row.legendary_items),
    total_items: num(row.total_items),
    weapons_owned: num(row.weapons_owned),
    highest_item_level: num(row.highest_item_level),
    joined_at: iso(row.joined_at),
    last_active_at: iso(row.last_active_at),
  };
}

function mapItem(row: Row): MarketItemData {
  return {
    id: row.id as string,
    item_level: numOrNull(row.item_level),
    rarity: (row.rarity as string | null) ?? null,
    is_locked: Boolean(row.is_locked),
    runtime_state: row.runtime_state as string,
    equipped_slot: (row.equipped_slot as string | null) ?? null,
    payload: (row.payload as Record<string, unknown>) ?? {},
    kind: (row.kind as string | null) ?? null,
    condition_current: numOrNull(row.condition_current),
    condition_max: numOrNull(row.condition_max),
  };
}

export class PgReadStore implements ReadStore {
  constructor(private readonly db: PgQuery) {}

  async getProfile(playerId: string): Promise<ProfileRowData | null> {
    const { rows } = await this.db.query('select * from public.profiles where id = $1', [playerId]);
    if (!rows.length) return null;
    const profile = mapProfile(rows[0]);
    // Rematch-escalation display state (pacing-baseline tuning): today's
    // victories per boss, counted from the verified action ledger so the
    // prep panel shows the escalated fee before an attempt. Display
    // only — the verify-boss route re-derives the charge itself.
    const { rows: victoryRows } = await this.db.query(
      `select result_payload->>'boss_id' as boss_id, count(*)::int as victories
         from public.verified_action_ledger
        where user_id = $1 and action_type = 'cc_apply_boss_attempt'
          and coalesce((result_payload->'attempt'->>'victory')::boolean, false)
          and created_at >= $2::timestamptz
        group by 1`,
      [playerId, utcDayStartIso()],
    );
    const bossVictoriesToday: Record<string, number> = {};
    for (const row of victoryRows as Row[]) {
      if (typeof row.boss_id === 'string') bossVictoriesToday[row.boss_id] = num(row.victories);
    }
    // Effective vendor buyback rate (audit G-F3): composed with the
    // same functions and formula cc_vendor_sell settles at (0038) —
    // lever clamped at 0, Appraiser's Eye at +1%/effective point from
    // the seller's own spends and equipped class mod, the research
    // term, and the shared 0.9 ceiling — so the Vendor screen's quote
    // is the server's rate, not a client constant. Display only: the
    // sell op re-derives the rate inside its own transaction.
    const { rows: rateRows } = await this.db.query(
      `select least(0.9, greatest(0, public.cc_economy_config_number('vendorBuybackRate', 0.4))
         + greatest(0, 0.01 * public.cc_skill_effective_points($2::jsonb, mod.payload, 'fix_vendor_1', 'Fixer', 5))
         + public.cc_research_bonus_number($1, 'vendorBuybackBonus')) as rate
        from (select (select payload from public.item_instances
                       where owner_user_id = $1 and runtime_state = 'equipped'
                         and payload ? 'treeBonus' limit 1) as payload) mod`,
      [playerId, JSON.stringify(profile.skill_spends ?? {})],
    );
    const vendorBuybackRate = rateRows.length ? num((rateRows[0] as Row).rate) : undefined;
    return { ...profile, boss_victories_today: bossVictoriesToday, vendor_buyback_rate: vendorBuybackRate };
  }

  async getCollections(playerId: string): Promise<CollectionsData | null> {
    const { rows } = await this.db.query(
      'select legendary_cores from public.profiles where id = $1',
      [playerId],
    );
    if (!rows.length) return null;
    const { rows: discoveryRows } = await this.db.query(
      `select family, entry_key, source, discovered_at
         from public.collection_discoveries
        where user_id = $1
        order by discovered_at asc, family asc, entry_key asc`,
      [playerId],
    );
    return {
      legendary_cores: num((rows[0] as Row).legendary_cores),
      discoveries: (discoveryRows as Row[]).map((row) => ({
        family: String(row.family),
        entry_key: String(row.entry_key),
        source: String(row.source),
        discovered_at: iso(row.discovered_at),
      })),
    };
  }

  async getCacheLane(playerId: string, now: Date): Promise<CacheLaneView | null> {
    const { rows } = await this.db.query(
      'select cache_tokens from public.profiles where id = $1',
      [playerId],
    );
    if (!rows.length) return null;
    void now;
    return cacheLaneView({ keys: num((rows[0] as Row).cache_tokens) });
  }

  async getActivityLog(playerId: string, query: ActivityLogQuery): Promise<ActivityLogPage | null> {
    const { rows: profileRows } = await this.db.query(
      'select id from public.profiles where id = $1',
      [playerId],
    );
    if (!profileRows.length) return null;

    const limit = normalizeActivityLimit(query.limit);
    const cursor = query.cursor ? decodeActivityCursor(query.cursor) : null;
    const cursorAt = cursor?.at ?? null;

    // Set-shaped facts (ids only, never whole rows): items this
    // player gained by buying, and items their cache draws created.
    // Neither is ever a drop record — the market/cache records tell
    // those stories — so the projection excludes them by id.
    const { rows: boughtRows } = await this.db.query(
      `select distinct coalesce(result_payload->'item'->>'id', result_payload->'listing'->>'item_instance_id') as item_id
         from public.verified_action_ledger
        where user_id = $1 and action_type = any($2::text[])`,
      [playerId, ['cc_accept_listing', 'cc_quickbuy_fill']],
    );
    const purchasedItemIds = new Set<string>();
    for (const row of boughtRows as Row[]) {
      if (typeof row.item_id === 'string') purchasedItemIds.add(row.item_id);
    }
    const { rows: openingRows } = await this.db.query(
      'select item_id::text as item_id from public.cache_box_openings where player_id = $1',
      [playerId],
    );
    const cacheItemIds = new Set<string>();
    for (const row of openingRows as Row[]) {
      if (typeof row.item_id === 'string') cacheItemIds.add(row.item_id);
    }

    const WINDOW_CAP = 3000;
    let window = Math.max(limit * 3, 60);
    for (;;) {
      const params: unknown[] = cursorAt ? [playerId, window, cursorAt] : [playerId, window];
      const bound = (column: string) => (cursorAt ? `and ${column} <= $3::timestamptz` : '');
      const { rows: ledgerRaw } = await this.db.query(
        `select id::text as id, action_type, result_payload, created_at, idempotency_key
           from public.verified_action_ledger
          where user_id = $1 ${bound('created_at')}
          order by created_at desc, id desc limit $2`,
        params,
      );
      const { rows: itemRaw } = await this.db.query(
        `select id::text as id, kind, rarity, item_level, runtime_state, payload, created_at
           from public.item_instances
          where owner_user_id = $1 ${bound('created_at')}
          order by created_at desc, id desc limit $2`,
        params,
      );
      const { rows: listingRaw } = await this.db.query(
        `select id::text as id, item_instance_id::text as item_instance_id, price_credits, sold_at,
                listing_kind, display_name, rarity, item_level
           from public.market_listings
          where seller_user_id = $1 and status = 'sold' and sold_at is not null ${bound('sold_at')}
          order by sold_at desc, id desc limit $2`,
        params,
      );
      const { rows: craftRaw } = await this.db.query(
        `select id::text as id, kind, recipe_id, bench, units_total, units_completed, outputs, xp_awarded, completed_at
           from public.craft_jobs
          where owner_user_id = $1 and status = 'completed' and completed_at is not null ${bound('completed_at')}
          order by completed_at desc, id desc limit $2`,
        params,
      );
      const { rows: dispatchRaw } = await this.db.query(
        `select id::text as id, contract_family, payout_credits, payout_fraction, departed_at, settled_at
           from public.dispatch_missions
          where user_id = $1 and status = 'settled' and settled_at is not null ${bound('settled_at')}
          order by settled_at desc, id desc limit $2`,
        params,
      );
      const { rows: endlessRaw } = await this.db.query(
        `select id::text as id, status, depth_reached, started_at, ended_at
           from public.endless_runs
          where user_id = $1 and ended_at is not null ${bound('ended_at')}
          order by ended_at desc, id desc limit $2`,
        params,
      );
      const exhausted = ledgerRaw.length < window && itemRaw.length < window
        && listingRaw.length < window && craftRaw.length < window
        && dispatchRaw.length < window && endlessRaw.length < window;

      const ledger: ActivityLedgerRow[] = (ledgerRaw as Row[]).map((row) => ({
        id: String(row.id),
        action_type: String(row.action_type),
        result_payload: foldRecord(row.result_payload),
        created_at: iso(row.created_at),
        nonce: typeof row.idempotency_key === 'string' ? row.idempotency_key : null,
      }));
      const soldListings: ActivityListingRow[] = (listingRaw as Row[]).map((row) => ({
        id: String(row.id),
        item_instance_id: typeof row.item_instance_id === 'string' ? row.item_instance_id : null,
        price_credits: num(row.price_credits),
        sold_at: iso(row.sold_at),
        listing_kind: typeof row.listing_kind === 'string' ? row.listing_kind : null,
        display_name: typeof row.display_name === 'string' ? row.display_name : null,
        rarity: typeof row.rarity === 'string' ? row.rarity : null,
        item_level: row.item_level === null || row.item_level === undefined ? null : num(row.item_level),
      }));

      // The fee + buyer for each sold listing live only in the
      // buyer's accept row (the lifetime fold's seller-fee pattern).
      const saleFacts = new Map<string, { feeCredits: number | null; buyerId: string | null; proceedsCredits: number | null }>();
      if (soldListings.length) {
        const { rows: factRows } = await this.db.query(
          `select result_payload->'listing'->>'id' as listing_id,
                  (result_payload->'market_fee'->>'fee_credits')::bigint as fee_credits,
                  (result_payload->'market_fee'->>'seller_proceeds')::bigint as seller_proceeds,
                  user_id::text as buyer_id
             from public.verified_action_ledger
            where action_type = any($1::text[])
              and result_payload->'listing'->>'id' = any($2::text[])`,
          [['cc_accept_listing', 'cc_quickbuy_fill'], soldListings.map((l) => l.id)],
        );
        for (const row of factRows as Row[]) {
          if (typeof row.listing_id !== 'string') continue;
          // Partial fills write one accept row per leg; the
          // listing-level fee/proceeds are the sums across legs.
          const fee = row.fee_credits === null || row.fee_credits === undefined ? null : num(row.fee_credits);
          const proceeds = row.seller_proceeds === null || row.seller_proceeds === undefined ? null : num(row.seller_proceeds);
          const prior = saleFacts.get(row.listing_id);
          saleFacts.set(row.listing_id, {
            feeCredits: fee === null ? (prior?.feeCredits ?? null) : (prior?.feeCredits ?? 0) + fee,
            buyerId: typeof row.buyer_id === 'string' ? row.buyer_id : prior?.buyerId ?? null,
            proceedsCredits: proceeds === null ? (prior?.proceedsCredits ?? null) : (prior?.proceedsCredits ?? 0) + proceeds,
          });
        }
      }

      // Counterparty hunter names for the window (sellers on the
      // player's buys, buyers on their sales) — display facts only.
      const nameIds = new Set<string>();
      for (const entry of ledger) {
        if (entry.action_type !== 'cc_accept_listing' && entry.action_type !== 'cc_quickbuy_fill') continue;
        const sellerId = foldRecord(entry.result_payload.listing).seller_user_id;
        if (typeof sellerId === 'string' && UUID_SHAPE.test(sellerId)) nameIds.add(sellerId);
      }
      for (const facts of saleFacts.values()) {
        if (facts.buyerId && UUID_SHAPE.test(facts.buyerId)) nameIds.add(facts.buyerId);
      }
      const names = new Map<string, string>();
      if (nameIds.size) {
        const { rows: nameRows } = await this.db.query(
          'select id::text as id, display_name, username from public.profiles where id = any($1::uuid[])',
          [[...nameIds]],
        );
        for (const row of nameRows as Row[]) {
          const name = typeof row.display_name === 'string' && row.display_name
            ? row.display_name
            : (typeof row.username === 'string' && row.username ? row.username : null);
          if (name) names.set(String(row.id), name);
        }
      }

      const input: ActivityRawInput = {
        ledger,
        items: (itemRaw as Row[]).map((row) => ({
          id: String(row.id),
          kind: typeof row.kind === 'string' ? row.kind : null,
          rarity: typeof row.rarity === 'string' ? row.rarity : null,
          item_level: row.item_level === null || row.item_level === undefined ? null : num(row.item_level),
          runtime_state: String(row.runtime_state),
          payload: foldRecord(row.payload),
          created_at: iso(row.created_at),
        })),
        soldListings,
        craftJobs: (craftRaw as Row[]).map((row) => ({
          id: String(row.id),
          kind: String(row.kind),
          recipe_id: String(row.recipe_id),
          bench: row.bench === null || row.bench === undefined ? null : num(row.bench),
          units_total: num(row.units_total),
          units_completed: num(row.units_completed),
          outputs: Array.isArray(row.outputs) ? (row.outputs as Array<Record<string, unknown>>) : [],
          xp_awarded: num(row.xp_awarded),
          completed_at: iso(row.completed_at),
        })),
        dispatchMissions: (dispatchRaw as Row[]).map((row) => ({
          id: String(row.id),
          contract_family: String(row.contract_family),
          payout_credits: num(row.payout_credits),
          payout_fraction: row.payout_fraction === null || row.payout_fraction === undefined
            ? null
            : Number(row.payout_fraction),
          departed_at: row.departed_at === null || row.departed_at === undefined ? null : iso(row.departed_at),
          settled_at: iso(row.settled_at),
        })),
        endlessRuns: (endlessRaw as Row[]).map((row) => ({
          id: String(row.id),
          status: String(row.status),
          depth_reached: num(row.depth_reached),
          started_at: row.started_at === null || row.started_at === undefined ? null : iso(row.started_at),
          ended_at: iso(row.ended_at),
        })),
        purchasedItemIds,
        cacheItemIds,
        names,
        saleFacts,
      };

      const result = queryActivityRecords(buildActivityRecords(input), query);
      const filled = result.records.length >= limit;
      if (filled || exhausted || window >= WINDOW_CAP) {
        const last = result.records[result.records.length - 1];
        return {
          records: result.records,
          nextCursor: last && (result.hasMoreInSet || !exhausted)
            ? encodeActivityCursor({ at: last.at, id: last.id })
            : null,
          limit,
        };
      }
      window = Math.min(WINDOW_CAP, window * 3);
    }
  }
  async getProfileStats(playerId: string): Promise<ProfileLifetimeData | null> {
    const { rows: profileRows } = await this.db.query(
      'select legendary_cores, cache_rank_tokens, cache_rank_spends, skill_spends, active_hunter_id, action_skill_selection from public.profiles where id = $1',
      [playerId],
    );
    if (!profileRows.length) return null;
    const profileRow = profileRows[0] as Row;

    const collections = await this.getCollections(playerId);
    const discoveries = collections?.discoveries ?? [];

    // The player's own ledger rows for exactly the action types the
    // fold reads — result payloads only; request payloads never fold.
    const { rows: ledgerRows } = await this.db.query(
      `select action_type, result_payload, created_at
         from public.verified_action_ledger
        where user_id = $1
          and action_type = any($2::text[])`,
      [playerId, [
        'cc_apply_chef_rewards', 'cc_settle_offline_roaming', 'roaming.elite_kill',
        'cc_apply_boss_attempt', 'cc_make_item', 'cc_claim_rewarded_cache_key',
        'cc_recycle_item', 'cc_accept_listing', 'cc_reforge_item', 'cc_resurrect',
      ]],
    );
    // Fees this player paid AS SELLER live in the buyers' sale results
    // (0017/0019 stamp market_fee + the listing's seller into every
    // cc_accept_listing result) — sum exactly those.
    const { rows: feeRows } = await this.db.query(
      `select coalesce(sum((result_payload->'market_fee'->>'fee_credits')::bigint), 0) as fees
         from public.verified_action_ledger
        where action_type = 'cc_accept_listing'
          and result_payload->'listing'->>'seller_user_id' = $1`,
      [playerId],
    );
    const { rows: soldRows } = await this.db.query(
      `select price_credits from public.market_listings
        where seller_user_id = $1 and status = 'sold'`,
      [playerId],
    );
    const { rows: endlessRows } = await this.db.query(
      'select status, depth_reached from public.endless_runs where user_id = $1',
      [playerId],
    );
    const { rows: dispatchRows } = await this.db.query(
      `select contract_family, status, payout_credits, payout_fraction
         from public.dispatch_missions where user_id = $1`,
      [playerId],
    );
    const { rows: craftRows } = await this.db.query(
      `select kind, units_completed, outputs from public.craft_jobs where owner_user_id = $1`,
      [playerId],
    );
    const { rows: serviceRows } = await this.db.query(
      `select status, points_restored, paid_credits from public.service_jobs
        where provider_user_id = $1 and profession_id = 'repair'`,
      [playerId],
    );
    const { rows: consumableRows } = await this.db.query(
      `select consumable_type, quantity_delta from public.consumable_events
        where user_id = $1 and event_type = 'used'`,
      [playerId],
    );
    const { rows: extractionRows } = await this.db.query(
      'select finalized_passes, total_xp_awarded from public.extraction_state where user_id = $1',
      [playerId],
    );
    const { rows: killRows } = await this.db.query(
      'select weapon_type, kills from public.player_kill_stats where user_id = $1',
      [playerId],
    );
    const killStats: Record<string, number> = {};
    for (const row of killRows as Row[]) killStats[String(row.weapon_type)] = num(row.kills);
    const { rows: elementRows } = await this.db.query(
      'select element, kills from public.player_kill_element_stats where user_id = $1',
      [playerId],
    );
    const killElementStats: Record<string, number> = {};
    for (const row of elementRows as Row[]) killElementStats[String(row.element)] = num(row.kills);
    const { rows: lifetimeRows } = await this.db.query(
      `select deaths, credits_earned, credits_spent, tracking_started_at
         from public.player_lifetime_counters where user_id = $1`,
      [playerId],
    );
    const lifetimeRow = (lifetimeRows as Row[])[0];

    return computeProfileLifetime({
      profile: {
        legendary_cores: num(profileRow.legendary_cores),
        cache_rank_tokens: num(profileRow.cache_rank_tokens),
        cache_rank_spends: (profileRow.cache_rank_spends as Record<string, number>) ?? {},
        skill_spends: (profileRow.skill_spends as Record<string, number>) ?? {},
        active_hunter_id: (profileRow.active_hunter_id as string | null) ?? null,
        action_skill_selection: (profileRow.action_skill_selection as string | null) ?? null,
      },
      discoveries,
      ledger: (ledgerRows as Row[]).map((row) => ({
        user_id: playerId,
        action_type: String(row.action_type),
        result_payload: foldRecord(row.result_payload),
        // CONS-02: the victory gate compares row time to discovery time.
        created_at: row.created_at instanceof Date
          ? row.created_at.toISOString()
          : (typeof row.created_at === 'string' ? row.created_at : undefined),
      })),
      sellerFeesPaid: num((feeRows[0] as Row | undefined)?.fees),
      soldListings: (soldRows as Row[]).map((row) => ({ price_credits: num(row.price_credits) })),
      endlessRuns: (endlessRows as Row[]).map((row) => ({
        status: String(row.status),
        depth_reached: num(row.depth_reached),
      })),
      dispatchMissions: (dispatchRows as Row[]).map((row) => ({
        contract_family: String(row.contract_family),
        status: String(row.status),
        payout_credits: num(row.payout_credits),
        payout_fraction: row.payout_fraction === null || row.payout_fraction === undefined
          ? null
          : Number(row.payout_fraction),
      })),
      craftJobs: (craftRows as Row[]).map((row) => ({
        kind: String(row.kind),
        units_completed: num(row.units_completed),
        outputs: Array.isArray(row.outputs) ? (row.outputs as Array<Record<string, unknown>>) : [],
      })),
      serviceJobs: (serviceRows as Row[]).map((row) => ({
        status: String(row.status),
        points_restored: Number(row.points_restored ?? 0),
        paid_credits: num(row.paid_credits),
      })),
      consumableEvents: (consumableRows as Row[]).map((row) => ({
        consumable_type: String(row.consumable_type),
        quantity_delta: num(row.quantity_delta),
        event_type: 'used',
      })),
      extraction: extractionRows.length
        ? {
            finalized_passes: num((extractionRows[0] as Row).finalized_passes),
            total_xp_awarded: num((extractionRows[0] as Row).total_xp_awarded),
          }
        : null,
      killStats,
      killElementStats,
      lifetime: {
        deaths: lifetimeRow ? num(lifetimeRow.deaths) : 0,
        credits_earned: lifetimeRow ? num(lifetimeRow.credits_earned) : 0,
        credits_spent: lifetimeRow ? num(lifetimeRow.credits_spent) : 0,
        credits_since: lifetimeRow
          ? (lifetimeRow.tracking_started_at instanceof Date
            ? lifetimeRow.tracking_started_at.toISOString()
            : (typeof lifetimeRow.tracking_started_at === 'string' ? lifetimeRow.tracking_started_at : null))
          : null,
      },
      items: await this.getMyRuntimeItems(playerId),
      showcasePins: await this.getShowcasePinIds(playerId),
    });
  }

  /** The player's stored Trophy Shelf pins in pin order (0058). */
  private async getShowcasePinIds(playerId: string): Promise<string[]> {
    const { rows } = await this.db.query(
      'select item_id from public.profile_showcase_pins where user_id = $1 order by pin_order asc',
      [playerId],
    );
    return (rows as Row[]).map((row) => String(row.item_id));
  }

  async getMyProgressionSnapshots(playerId: string, query: SnapshotQuery): Promise<ProgressionSnapshotData[]> {
    const params: unknown[] = [playerId];
    let sql = 'select * from public.player_progression_snapshots where player_id = $1';
    if (query.sources && query.sources.length > 0) {
      params.push(query.sources);
      sql += ` and source = any($${params.length}::text[])`;
    }
    if (query.since) {
      params.push(query.since);
      sql += ` and snapshot_at >= $${params.length}`;
    }
    if (query.until) {
      params.push(query.until);
      sql += ` and snapshot_at <= $${params.length}`;
    }
    sql += ' order by snapshot_at asc';
    if (query.limit) {
      params.push(query.limit);
      sql += ` limit $${params.length}`;
    }
    const { rows } = await this.db.query(sql, params);
    return rows.map(mapSnapshot);
  }

  async getMyMasterySummary(playerId: string): Promise<MasterySummaryRowData[]> {
    const { rows } = await this.db.query('select public.cc_my_mastery_summary($1) as data', [playerId]);
    const data = (rows[0]?.data ?? []) as MasterySummaryRowData[];
    return data.map((r) => ({ ...r, mastery_xp: num(r.mastery_xp), rank: num(r.rank) }));
  }

  async getMasteryLeaderboard(masteryId: string, limit: number): Promise<MasteryLeaderboardRowData[]> {
    const { rows } = await this.db.query('select public.cc_mastery_leaderboard($1, $2) as data', [masteryId, limit]);
    const data = (rows[0]?.data ?? []) as MasteryLeaderboardRowData[];
    return data.map((r) => ({ ...r, mastery_xp: num(r.mastery_xp), rank: num(r.rank) }));
  }

  async getLeaderboard(metric: LeaderboardMetric, period: LeaderboardPeriod, limit: number): Promise<LeaderboardEntryData[]> {
    const { rows } = await this.db.query(
      'select rank, player_id, username, value, previous_value, trend from public.cc_get_leaderboard($1, $2, $3)',
      [metric, period, limit],
    );
    return rows.map((r) => ({
      rank: num(r.rank),
      player_id: r.player_id as string,
      username: (r.username as string | null) ?? null,
      value: num(r.value),
      previous_value: numOrNull(r.previous_value),
      trend: num(r.trend),
    }));
  }

  async getMyLeaderboardRank(playerId: string, metric: LeaderboardMetric, period: LeaderboardPeriod): Promise<MyLeaderboardRankData | null> {
    const { rows } = await this.db.query(
      'select rank, value, previous_value, trend, total_players from public.cc_get_my_leaderboard_rank($1, $2, $3)',
      [playerId, metric, period],
    );
    if (!rows.length) return null;
    const r = rows[0];
    const rank = num(r.rank);
    // Your Bracket (PR-12): the board page that ends at the caller,
    // sliced by the shared helper — the same fold the in-memory
    // store runs, over the RPC's own ordering.
    let rivals: RivalAheadData[] = [];
    if (rank > 1) {
      const board = await this.getLeaderboard(metric, period, rank);
      const rivalIds = board.filter((e) => e.player_id !== playerId).slice(-2).map((e) => e.player_id);
      const displayNames = new Map<string, string | null>();
      if (rivalIds.length) {
        const { rows: profileRows } = await this.db.query(
          'select id, display_name, username from public.profiles where id = any($1)',
          [rivalIds],
        );
        for (const p of profileRows) {
          displayNames.set(p.id as string, (p.display_name as string | null) ?? (p.username as string | null));
        }
      }
      rivals = rivalsAheadOf(board, playerId, displayNames);
    }
    return {
      rank, value: num(r.value), previous_value: numOrNull(r.previous_value),
      trend: num(r.trend), total_players: num(r.total_players),
      rivals_ahead: rivals,
    };
  }

  async getPublicProfile(playerId: string): Promise<PublicProfileData | null> {
    // Starter repair first (gear-truth) — see getMyStats above.
    await repairSparseStarterRowsPg(
      async (sql, params) => (await this.db.query(sql, params)).rows,
      playerId,
    );
    const { rows } = await this.db.query('select * from public.cc_get_public_profile($1)', [playerId]);
    if (!rows.length) return null;
    const base = mapPublicProfile(rows[0]);
    // The public shelf is the lifetime fold's showcase block — the
    // one composition path (pins + rank), projected on its own, so
    // another player's shelf renders exactly as their Profile does.
    const stats = await this.getProfileStats(playerId);
    const showcase: PlayerShowcaseData = stats
      ? stats.showcase
      : {
          top_weapons: [],
          pinned_item_ids: [],
          best_endless_depth: 0,
          cache_rank_tokens: 0,
          cache_rank_total_ranks: 0,
          collections_discovered: 0,
          discovered_combos: [],
        };
    return { ...base, showcase };
  }

  async getMyStats(playerId: string): Promise<PublicStatsData | null> {
    // Starter repair first (gear-truth): the summary's collection
    // aggregates read stored payloads through the CONS-04 marker —
    // repairing first makes this read agree with the runtime items
    // read regardless of which surface the player visited first.
    await repairSparseStarterRowsPg(
      async (sql, params) => (await this.db.query(sql, params)).rows,
      playerId,
    );
    const { rows } = await this.db.query('select * from public.cc_my_stats_summary($1)', [playerId]);
    // Composite-returning function: a missing player yields one all-NULL
    // row (PostgREST collapses that to a null payload for the client).
    if (!rows.length || rows[0].user_id == null) return null;
    const stats = mapStats(rows[0]);
    // Gear-truth: kills by weapon type / element come from the
    // server kill record (player_kill_stats — the same rows the
    // lifetime fold prints), overriding the client-mirrored combat
    // row's maps, which never carried a weapon type. The twin's
    // statsFor applies the identical rule.
    const { rows: typeRows } = await this.db.query(
      'select weapon_type, kills from public.player_kill_stats where user_id = $1',
      [playerId],
    );
    if (typeRows.length) {
      const byType: Record<string, number> = {};
      for (const row of typeRows) byType[String(row.weapon_type)] = num(row.kills);
      stats.kills_by_weapon_type = byType;
    }
    const { rows: elementRows } = await this.db.query(
      'select element, kills from public.player_kill_element_stats where user_id = $1',
      [playerId],
    );
    if (elementRows.length) {
      const byElement: Record<string, number> = {};
      for (const row of elementRows) byElement[String(row.element)] = num(row.kills);
      stats.kills_by_element = byElement;
    }
    return stats;
  }

  async getPublicStats(playerId: string): Promise<PublicStatsData | null> {
    const { rows } = await this.db.query('select * from public.cc_public_stats($1)', [playerId]);
    return rows.length && rows[0].user_id != null ? mapStats(rows[0]) : null;
  }

  async isUsernameAvailable(username: string): Promise<boolean> {
    const { rows } = await this.db.query('select public.cc_is_username_available($1) as available', [username]);
    return Boolean(rows[0]?.available);
  }

  async getMyProfileSummary(playerId: string): Promise<ProfileSummaryData | null> {
    const { rows } = await this.db.query('select public.cc_my_profile_summary($1) as data', [playerId]);
    const data = rows[0]?.data as ProfileSummaryData | null | undefined;
    return data ?? null;
  }

  async getActiveMarketListings(query: MarketListingQuery = {}): Promise<{ listings: MarketListingData[]; total: number }> {
    // SQL twin of applyListingQuery (src/lib/market/listingQuery.ts)
    // over the columns migration 0019 stamps at creation — a browse
    // never opens an item payload to filter, except manufacturer
    // (PR-12), which lives only in the payload.
    const where: string[] = [`ml.status = 'active'`];
    // Pure player market (owner ruling, 2026-11-04, superseding the
    // 2026-11-03 Common-stock compromise): NPC listings NEVER browse
    // and never count — any kind, any rarity. The twin of the
    // exclusion in applyListingQuery's matches(). A listing is an
    // NPC listing when its seller is the NPC market service account,
    // read the way browseRowFor derives it (stamped seller_type or
    // the account id itself), so legacy seeded rows are caught
    // whatever state their stamps are in. An item's supply_mode is
    // provenance, not seller identity, and plays no part here.
    // Both the count and the page query share this clause (and the
    // item join), so totals always agree with the rows.
    where.push(`not (
      coalesce(ml.seller_type, 'player') = 'npc'
      or ml.seller_user_id = '${NPC_MARKET_USER_ID}'::uuid
    )`);
    const params: unknown[] = [];
    const push = (clause: (i: number) => string, value: unknown) => {
      params.push(value);
      where.push(clause(params.length));
    };
    if (query.search) push((i) => `position(lower($${i}) in lower(coalesce(ml.display_name, ''))) > 0`, query.search);
    if (query.category) push((i) => `ml.category = $${i}`, query.category);
    if (query.weaponType) push((i) => `ml.weapon_type = $${i}`, query.weaponType);
    // Manufacturer (PR-12): not a stamped column — the payload is
    // the stamp, and both queries already join item_instances.
    if (query.manufacturer) push((i) => `ii.payload ->> 'manufacturer' = $${i}`, query.manufacturer);
    if (query.element) push((i) => `ml.element = $${i}`, query.element);
    if (query.rarity) push((i) => `ml.rarity = $${i}`, query.rarity);
    if (query.levelMin !== undefined) push((i) => `ml.item_level >= $${i}`, query.levelMin);
    if (query.levelMax !== undefined) push((i) => `ml.item_level <= $${i}`, query.levelMax);
    if (query.priceMin !== undefined) push((i) => `ml.price_credits >= $${i}`, query.priceMin);
    if (query.priceMax !== undefined) push((i) => `ml.price_credits <= $${i}`, query.priceMax);
    if (query.sellerType) push((i) => `ml.seller_type = $${i}`, query.sellerType);
    if (query.sellerId) push((i) => `ml.seller_user_id = $${i}`, query.sellerId);
    if (query.excludeSellerId) push((i) => `ml.seller_user_id <> $${i}`, query.excludeSellerId);
    const whereSql = where.join(' and ');
    const orderBy = {
      price_asc: 'ml.price_credits asc, ml.listed_at desc',
      price_desc: 'ml.price_credits desc, ml.listed_at desc',
      rarity: `case ml.rarity when 'Legendary' then 5 when 'Epic' then 4 when 'Rare' then 3 when 'Uncommon' then 2 when 'Common' then 1 else 0 end desc, ml.price_credits asc, ml.listed_at desc`,
      level: 'ml.item_level desc nulls last, ml.price_credits asc, ml.listed_at desc',
      name: 'ml.display_name asc, ml.listed_at desc',
      newest: 'ml.listed_at desc',
    }[query.sort ?? 'newest'];
    const limit = clampLimit(query.limit);
    const offset = clampOffset(query.offset);
    const { rows: countRows } = await this.db.query(
      `select count(*)::int as total from public.market_listings ml
       left join public.item_instances ii on ii.id = ml.item_instance_id
       where ${whereSql}`,
      params,
    );
    const { rows } = await this.db.query(
      `select ml.id, ml.price_credits, ml.listed_at, ml.seller_user_id, ml.listing_kind,
              ml.quantity, ml.quality_percent, ml.consumable_type, ml.material_id,
              ml.essence_id, ml.part_id, ml.tint_palette_id,
              ml.identity_key, ml.category, ml.display_name, ml.weapon_type, ml.element,
              ml.rarity, ml.item_level, ml.seller_type,
              sp.display_name as seller_display_name, sp.username as seller_username,
              ii.id as item_id, ii.item_level as item_item_level, ii.rarity as item_rarity,
              ii.is_locked as item_is_locked, ii.runtime_state as item_runtime_state,
              ii.equipped_slot as item_equipped_slot, ii.payload as item_payload,
              ii.kind as item_kind, ii.supply_mode as item_supply_mode,
              ii.condition_current as item_condition_current, ii.condition_max as item_condition_max
       from public.market_listings ml
       left join public.item_instances ii on ii.id = ml.item_instance_id
       left join public.profiles sp on sp.id = ml.seller_user_id
       where ${whereSql}
       order by ${orderBy}
       limit ${limit} offset ${offset}`,
      params,
    );
    return {
      total: num(countRows[0]?.total),
      listings: rows.map((r) => {
        const rawItem: RawItemFields | null = r.item_id ? {
          kind: (r.item_kind as string | null) ?? null,
          item_level: numOrNull(r.item_item_level),
          rarity: (r.item_rarity as string | null) ?? null,
          supply_mode: (r.item_supply_mode as string | null) ?? null,
          payload: (r.item_payload as Record<string, unknown>) ?? {},
        } : null;
        return marketListingData({
          id: r.id as string,
          seller_user_id: r.seller_user_id as string,
          seller_name: (r.seller_display_name as string | null) ?? (r.seller_username as string | null) ?? null,
          price_credits: num(r.price_credits),
          listed_at: iso(r.listed_at),
          listing_kind: (r.listing_kind as string | null) ?? null,
          quantity: num(r.quantity),
          quality_percent: numOrNull(r.quality_percent),
          consumable_type: (r.consumable_type as string | null) ?? null,
          material_id: (r.material_id as string | null) ?? null,
          essence_id: (r.essence_id as string | null) ?? null,
          part_id: (r.part_id as string | null) ?? null,
          tint_palette_id: (r.tint_palette_id as string | null) ?? null,
          identity_key: (r.identity_key as string | null) ?? null,
          category: (r.category as string | null) ?? null,
          display_name: (r.display_name as string | null) ?? null,
          weapon_type: (r.weapon_type as string | null) ?? null,
          element: (r.element as string | null) ?? null,
          rarity: (r.rarity as string | null) ?? null,
          item_level: numOrNull(r.item_level),
          seller_type: (r.seller_type as string | null) ?? null,
        }, r.item_id ? mapItem({
          id: r.item_id, item_level: r.item_item_level, rarity: r.item_rarity,
          is_locked: r.item_is_locked, runtime_state: r.item_runtime_state,
          equipped_slot: r.item_equipped_slot, payload: r.item_payload,
          kind: r.item_kind,
          condition_current: r.item_condition_current, condition_max: r.item_condition_max,
        }) : null, rawItem);
      }),
    };
  }

  async getMarketPriceStats(keys: string[]): Promise<Record<string, PriceStats>> {
    if (!keys.length) return {};
    // Completed sales for the requested keys; the identity key is the
    // stamped column, with the 0019 SQL helpers as the fallback for
    // any row that predates stamping. Stats math is the shared
    // src/lib/market/priceStats.ts fold over unit prices.
    const { rows } = await this.db.query(
      `select identity_key, unit_price, sold_at from (
         select case
                  when ml.listing_kind = 'consumable' then coalesce(ml.identity_key, public.cc_market_consumable_identity(ml.consumable_type, ml.quality_percent))
                  when ml.listing_kind = 'material' then coalesce(ml.identity_key, 'mat:' || ml.material_id)
                  when ml.listing_kind = 'fragment' then coalesce(ml.identity_key, 'frag:cache')
                  when ml.listing_kind = 'core' then coalesce(ml.identity_key, 'core:legendary')
                  when ml.listing_kind = 'essence' then coalesce(ml.identity_key, 'ess:' || ml.essence_id)
                  when ml.listing_kind = 'vehicle' then coalesce(ml.identity_key, 'vehicle:' || coalesce(ii.payload ->> 'vehicleClassId', '') || ':' || coalesce(ii.rarity, ii.payload ->> 'rarity', 'Common'))
                  else coalesce(ml.identity_key, public.cc_market_gear_identity(ii.payload, ii.kind, coalesce(ii.rarity, ii.payload ->> 'rarity'), coalesce(ii.item_level, (ii.payload ->> 'level')::integer, 1)))
                end as identity_key,
                (ml.price_credits::numeric / greatest(ml.quantity, 1)) as unit_price,
                ml.sold_at
           from public.market_listings ml
           left join public.item_instances ii on ii.id = ml.item_instance_id
          where ml.status = 'sold'
            and ml.sold_at >= now() - ($2::int || ' days')::interval
            -- Pure player market (2026-11-04): price history folds
            -- PLAYER sales only. A completed NPC "sale" (a player
            -- buying seeded stock) is a vendor transaction, not a
            -- market signal, and must never move a median.
            and coalesce(ml.seller_type, 'player') <> 'npc'
            and ml.seller_user_id <> '${NPC_MARKET_USER_ID}'::uuid
       ) s
       where identity_key = any($1::text[])`,
      [keys, PRICE_STATS_SUPPLY_DAYS],
    );
    const records: SaleRecord[] = rows.map((r) => ({
      identityKey: r.identity_key as string,
      unitPrice: num(r.unit_price),
      soldAt: new Date(iso(r.sold_at)).getTime(),
    }));
    return computePriceStats(records, keys, Date.now());
  }

  async getMyRuntimeItems(playerId: string): Promise<RuntimeItemData[]> {
    // Starter repair (gear-truth slice): persist the canonical
    // Starter Pistol payload onto the sparse bootstrap seed row
    // before serving items — see src/server/lib/starterWeapon.
    await repairSparseStarterRowsPg(
      async (sql, params) => (await this.db.query(sql, params)).rows,
      playerId,
    );
    const { rows } = await this.db.query(
      `select id, item_level, rarity, is_locked, runtime_state, equipped_slot, payload, created_at, kind, condition_current, condition_max
       from public.item_instances
       where owner_user_id = $1
         and runtime_state <> 'salvaged'
         and runtime_state <> 'consumed'
         and runtime_state <> 'listed'
       order by created_at desc`,
      [playerId],
    );
    return rows.map((r) => ({ ...mapItem(r), created_at: iso(r.created_at) }));
  }

  async getWeeklyLeaderboards(playerId: string, now: Date): Promise<WeeklyLeaderboardsData | null> {
    const { rows: callerRows } = await this.db.query(
      'select id from public.profiles where id = $1',
      [playerId],
    );
    if (!callerRows.length) return null;

    const currentKey = weekKeyOf(now);
    const previousKey = weekKeyOffset(now, -1);
    const rangeStart = weekWindow(previousKey).start;
    const rangeEnd = weekWindow(currentKey).end;

    const { rows: profileRows } = await this.db.query(
      'select id, username, created_at from public.profiles order by created_at asc, id asc',
    );
    // The fold's action types only, across both weeks — result
    // payloads + timestamps; request payloads never fold.
    const { rows: ledgerRows } = await this.db.query(
      `select user_id, action_type, result_payload, created_at
         from public.verified_action_ledger
        where action_type = any($1::text[])
          and created_at >= $2::timestamptz and created_at < $3::timestamptz
        order by created_at asc`,
      [[...WEEKLY_FOLD_ACTION_TYPES], rangeStart, rangeEnd],
    );
    const { rows: runRows } = await this.db.query(
      `select user_id, status, depth_reached, ended_at
         from public.endless_runs
        where ended_at is not null
          and ended_at >= $1::timestamptz and ended_at < $2::timestamptz`,
      [rangeStart, rangeEnd],
    );
    const { rows: settlementRows } = await this.db.query(
      'select week_key, settled_at from public.leaderboard_settlements where week_key = $1',
      [previousKey],
    );
    const { rows: rewardRows } = await this.db.query(
      `select week_key, race_id, player_id, rank, cache_keys, buff_bonus, buff_hours, buff_expires_at
         from public.leaderboard_rewards
        where player_id = $1 and week_key = $2`,
      [playerId, previousKey],
    );
    const { rows: buffRows } = await this.db.query(
      `select bonus, expires_at from public.leaderboard_drop_buffs
        where player_id = $1 and expires_at > $2::timestamptz
        order by expires_at desc`,
      [playerId, now.toISOString()],
    );

    return buildWeeklyLeaderboards({
      input: {
        profiles: (profileRows as Row[]).map((row) => ({
          id: String(row.id),
          username: (row.username as string | null) ?? null,
          created_at: iso(row.created_at),
        })),
        ledger: (ledgerRows as Row[]).map((row) => ({
          user_id: String(row.user_id),
          action_type: String(row.action_type),
          result_payload: foldRecord(row.result_payload),
          created_at: iso(row.created_at),
        })),
        endlessRuns: (runRows as Row[]).map((row) => ({
          user_id: String(row.user_id),
          status: String(row.status),
          depth_reached: num(row.depth_reached),
          ended_at: row.ended_at === null || row.ended_at === undefined ? null : iso(row.ended_at),
        })),
        excludedPlayerIds: [NPC_MARKET_USER_ID],
      },
      settlements: new Map((settlementRows as Row[]).map((row) => [
        String(row.week_key), iso(row.settled_at),
      ])),
      rewards: (rewardRows as Row[]).map((row) => ({
        week_key: String(row.week_key),
        race_id: String(row.race_id),
        player_id: String(row.player_id),
        rank: num(row.rank),
        cache_keys: num(row.cache_keys),
        buff_bonus: Number(row.buff_bonus ?? 0),
        buff_hours: num(row.buff_hours),
        buff_expires_at: row.buff_expires_at === null || row.buff_expires_at === undefined
          ? null
          : iso(row.buff_expires_at),
      })),
      dropBuffs: (buffRows as Row[]).map((row) => ({
        bonus: Number(row.bonus ?? 0),
        expires_at: iso(row.expires_at),
      })),
    }, playerId, now);
  }
}

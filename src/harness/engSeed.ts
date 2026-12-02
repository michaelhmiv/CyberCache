/**
 * Engagement-preview harness seed (preview/engagement-full, dev
 * only) — ONE deterministic state for the composite stills: the
 * delivered build of 'Vesper-9', a level-24 Gunslinger whose
 * equipped gear carries the PR-11 manufacturer tags (Ironwood
 * 2-pc live; Prismatek at 3 pieces, one swap from Full Spectrum),
 * the Full Ledger Overclock Combo completed by The Accountant +
 * Weakspot Analysis, and the API bodies the new surfaces read —
 * built, where the game offers one, by its own view-derivation
 * functions from fixed facts, so panels render exactly what a
 * real Chef response would produce.
 */
import { DropSource, Element, Manufacturer, Rarity, WeaponType } from '@/types/game';
import type { ClassMod, GearItem, Ordnance, Relic, Shield, Weapon } from '@/types/items';
import type { Listing } from '@/types/market';
import { IDLE_ACTIVITY } from '@/types/activity';
import {
  useActivityStore,
  useBossStore,
  useIdleStore,
  useInventoryStore,
  useLoadoutStore,
  useMarketStore,
  usePlayerStore,
  useSkillStore,
  useSurvivalStore,
} from '@/store';
import { setSession } from '@/lib/api/session';
import { CACHE_LANE_RULE } from '@/content/cacheLane';
import { researchStateView, RESEARCH_LEVER_DEFAULTS } from '@/content/research';
import { cacheRankStateView } from '@/content/cacheRank';
import { buildStandingStateView } from '@/content/manufacturerStanding';
import { endlessIntel } from '@/content/endless';

// ── Gear (the delivered build's deterministic set) ──────────────
const weaponBase = {
  statusDamage: 0.5,
  bossDamageMod: 0,
  waveDamageMod: 0,
  shieldDamageMod: 0,
  armorDamageMod: 0,
  offlineEarningsMod: 0,
  rareDropChanceMod: 0,
  scrapYieldMod: 0,
  parts: [] as Weapon['parts'],
  affixes: [] as Weapon['affixes'],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 1,
  economyScore: 0,
};

/** The Accountant — equipped secondary. Its legendary effect +
 *  the seeded Weakspot Analysis spend complete the Full Ledger
 *  Overclock Combo (PR-11) on the profile and in the snapshot. */
export const LEGENDARY: Weapon = {
  ...weaponBase,
  id: 'harness-legendary-1',
  name: 'The Accountant',
  level: 24,
  rarity: Rarity.Legendary,
  weaponType: WeaponType.Sniper,
  manufacturer: Manufacturer.Ironwood,
  element: Element.Shock,
  rollQuality: 87,
  baseDamage: 412,
  attackSpeed: 0.85,
  critChance: 0.32,
  critDamage: 2.6,
  statusChance: 0.18,
  statusDamage: 0.6,
  bossDamageMod: 0.22,
  waveDamageMod: 0.05,
  shieldDamageMod: 0.35,
  armorDamageMod: 0.15,
  offlineEarningsMod: 0.1,
  rareDropChanceMod: 0.06,
  scrapYieldMod: 0.04,
  parts: [
    { slot: 'Barrel', modifier: { baseDamage: 1.12, critChance: 0.04 } },
    { slot: 'Grip', modifier: { attackSpeed: 1.05, critDamage: 0.15 } },
    { slot: 'Sight', modifier: { critChance: 0.05, bossDamageMod: 0.08 } },
  ],
  affixes: [
    { id: 'aff-crit', category: 'combat', stat: 'critChance', value: 0.05, displayText: '+5% Crit Chance' },
    { id: 'aff-boss', category: 'boss', stat: 'bossDamageMod', value: 0.12, displayText: '+12% Boss Damage' },
  ],
  legendaryEffectId: 'the_accountant',
  sourceTag: DropSource.BossDrop,
  pixelSeed: 4217,
  combatPower: 1480,
  bossPower: 1620,
  farmPower: 940,
};

/** Equipped primary — Ironwood, so Ironwood sits at 2 pieces
 *  (2-pc live) and the Prismatek candidate below is a true
 *  breakpoint swap in The Trade. */
export const EQUIPPED: Weapon = {
  ...weaponBase,
  id: 'harness-equipped-1',
  name: 'Heartwood Sidearm',
  level: 22,
  rarity: Rarity.Rare,
  weaponType: WeaponType.Pistol,
  manufacturer: Manufacturer.Ironwood,
  element: Element.Kinetic,
  rollQuality: 54,
  baseDamage: 150,
  attackSpeed: 2.2,
  critChance: 0.2,
  critDamage: 1.9,
  statusChance: 0.1,
  statusDamage: 0.4,
  shieldDamageMod: 0.2,
  armorDamageMod: 0.1,
  pixelSeed: 77,
  combatPower: 860,
  bossPower: 800,
  farmPower: 700,
};

/** The Trade candidate — a Prismatek rifle in the bag. Swapping
 *  it for the Ironwood primary takes Prismatek 3 → 4 (Activates
 *  Prismatek 4-pc — Full Spectrum) and Ironwood 2 → 1 (Breaks
 *  Ironwood 2-pc) in one compare tape. */
export const CANDIDATE: Weapon = {
  ...weaponBase,
  id: 'harness-candidate-1',
  name: 'Spectrum Authority',
  level: 23,
  rarity: Rarity.Epic,
  weaponType: WeaponType.Beam,
  manufacturer: Manufacturer.Prismatek,
  element: Element.Shock,
  rollQuality: 71,
  baseDamage: 268,
  attackSpeed: 1.6,
  critChance: 0.24,
  critDamage: 2.2,
  statusChance: 0.12,
  statusDamage: 0.45,
  shieldDamageMod: 0.1,
  armorDamageMod: 0.05,
  pixelSeed: 1907,
  combatPower: 1040,
  bossPower: 990,
  farmPower: 810,
};

/** The cache reveal's granted piece — a fourth Prismatek item,
 *  so the settled reveal card carries the PR-11 breakpoint chip
 *  ("Completes Prismatek 4-pc"). */
export const REVEAL_ITEM: Weapon = {
  ...weaponBase,
  id: 'harness-reveal-1',
  name: 'Spectrum Confetti',
  level: 22,
  rarity: Rarity.Epic,
  weaponType: WeaponType.SMG,
  manufacturer: Manufacturer.Prismatek,
  element: Element.Corrosive,
  rollQuality: 68,
  baseDamage: 96,
  attackSpeed: 3.4,
  critChance: 0.21,
  critDamage: 2.1,
  statusChance: 0.16,
  statusDamage: 0.5,
  sourceTag: DropSource.CacheForged,
  pixelSeed: 733,
  combatPower: 920,
  bossPower: 860,
  farmPower: 780,
};

const fillerShotgun: Weapon = {
  ...weaponBase,
  id: 'harness-filler-1',
  name: 'Dustwaste Argument',
  level: 21,
  rarity: Rarity.Epic,
  weaponType: WeaponType.Shotgun,
  manufacturer: Manufacturer.BlastForge,
  element: Element.Fire,
  rollQuality: 63,
  baseDamage: 288,
  attackSpeed: 1.1,
  critChance: 0.08,
  critDamage: 1.8,
  statusChance: 0.22,
  pixelSeed: 913,
  combatPower: 990,
  bossPower: 870,
  farmPower: 760,
};

const fillerPistol: Weapon = {
  ...weaponBase,
  id: 'harness-filler-2',
  name: 'Ledger Balancer',
  level: 19,
  rarity: Rarity.Rare,
  weaponType: WeaponType.Pistol,
  manufacturer: Manufacturer.Redline,
  element: Element.Kinetic,
  rollQuality: 48,
  baseDamage: 74,
  attackSpeed: 2.9,
  critChance: 0.18,
  critDamage: 1.9,
  statusChance: 0.08,
  pixelSeed: 355,
  combatPower: 640,
  bossPower: 590,
  farmPower: 520,
};

const fillerShield: Shield = {
  id: 'harness-filler-3',
  name: 'Bulwark Plate',
  level: 20,
  rarity: Rarity.Epic,
  hp: 1450,
  rechargeRate: 42,
  mitigation: 0.14,
  element: Element.Kinetic,
  affixes: [],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 204,
};

/** Prismatek pieces 1–3 of the equipped set (shield, class mod,
 *  relic) — with the two Ironwood weapons the strip reads
 *  Ironwood 2-pc live and Prismatek one piece from 4-pc. */
const PRISM_SHIELD: Shield = {
  id: 'harness-prism-shield',
  name: 'Prism Aegis',
  level: 22,
  rarity: Rarity.Epic,
  manufacturer: Manufacturer.Prismatek,
  hp: 1320,
  rechargeRate: 48,
  mitigation: 0.13,
  element: Element.Shock,
  affixes: [],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 517,
};

const PRISM_MOD: ClassMod = {
  id: 'harness-prism-mod',
  name: 'Full Spectrum Array',
  level: 22,
  rarity: Rarity.Epic,
  manufacturer: Manufacturer.Prismatek,
  treeBonus: 'Gunslinger',
  nodeBoosts: {},
  affixes: [],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 618,
} as ClassMod;

const PRISM_RELIC: Relic = {
  id: 'harness-prism-relic',
  name: 'Refraction Shard',
  level: 21,
  rarity: Rarity.Rare,
  manufacturer: Manufacturer.Prismatek,
  affixes: [],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 719,
} as Relic;

const TT_ORDNANCE: Ordnance = {
  id: 'harness-tt-ordnance',
  name: 'Loose Payload',
  level: 20,
  rarity: Rarity.Rare,
  manufacturer: Manufacturer.ThrowTech,
  damage: 340,
  shieldDamage: 120,
  armorDamage: 80,
  element: Element.Fire,
  effect: 'Detonates on a loose grip timer.',
  affixes: [],
  sourceTag: DropSource.WorldDrop,
  isLocked: false,
  pixelSeed: 820,
};

export const SET_PIECES: GearItem[] = [PRISM_SHIELD, PRISM_MOD, PRISM_RELIC, TT_ORDNANCE];
export const FILLER: GearItem[] = [fillerShotgun, fillerPistol, fillerShield];
export const ALL_ITEMS: GearItem[] = [LEGENDARY, EQUIPPED, CANDIDATE, ...SET_PIECES, ...FILLER];

// ── Market pages (wire shape, as the browse endpoint serves) ────
interface MarketRow {
  id: string;
  price_credits: number;
  listed_at: string;
  seller_user_id: string;
  seller_name: string;
  seller_type: string;
  listing_kind: string;
  quantity: number;
  quality_percent: null;
  consumable_type: null;
  material_id: null;
  essence_id: null;
  part_id: null;
  tint_palette_id: null;
  identity_key: null;
  category: string;
  display_name: string;
  weapon_type: string | null;
  element: string | null;
  rarity: string | null;
  item_level: number | null;
  item_instances: { id: string; payload: GearItem; is_locked: boolean };
}

const gearRow = (id: string, item: GearItem, price: number, seller: string, sellerId: string, hoursAgo: number): MarketRow => ({
  id,
  price_credits: price,
  listed_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
  seller_user_id: sellerId,
  seller_name: seller,
  seller_type: 'player',
  listing_kind: 'gear',
  quantity: 1,
  quality_percent: null,
  consumable_type: null,
  material_id: null,
  essence_id: null,
  part_id: null,
  tint_palette_id: null,
  identity_key: null,
  category: 'weaponType' in item ? 'weapon' : 'shield',
  display_name: item.name,
  weapon_type: 'weaponType' in item ? (item.weaponType as string) : null,
  element: 'element' in item ? (item.element as string) : null,
  rarity: item.rarity as string,
  item_level: item.level,
  item_instances: { id: item.id, payload: item, is_locked: false },
});

const COMPARABLES: Weapon[] = [
  { ...LEGENDARY, id: 'harness-comp-1', name: 'Ricochet Gospel', level: 22, rollQuality: 71, pixelSeed: 881 },
  { ...LEGENDARY, id: 'harness-comp-2', name: 'Ricochet Gospel', level: 26, rollQuality: 79, pixelSeed: 882 },
  { ...LEGENDARY, id: 'harness-comp-3', name: 'Ricochet Gospel', level: 21, rollQuality: 66, pixelSeed: 883 },
  { ...LEGENDARY, id: 'harness-comp-4', name: 'Ricochet Gospel', level: 27, rollQuality: 92, pixelSeed: 884 },
];

/** Browse page: the 48,500 cr target listing leads (≥5,000 cr, so
 *  the PR's high-value buy confirm applies to it). */
export const MARKET_PAGE = {
  listings: [
    gearRow('lst-target', LEGENDARY, 48_500, 'Vessa Marlowe', 'seller-lst-target', 3),
    ...COMPARABLES.map((item, i) => gearRow(`lst-comp-${i + 1}`, item, [52_300, 58_900, 64_750, 79_000][i], ['Doss Ketter', 'Ines Vahl', 'Marlowe Ade', 'Tobin Reyes'][i], `seller-lst-comp-${i + 1}`, 9 + i * 7)),
    gearRow('lst-filler-1', fillerShotgun, 21_400, 'Doss Ketter', 'seller-lst-filler-1', 5),
    gearRow('lst-filler-2', fillerPistol, 6_850, 'Ines Vahl', 'seller-lst-filler-2', 14),
    gearRow('lst-filler-3', fillerShield, 17_250, 'Marlowe Ade', 'seller-lst-filler-3', 26),
  ],
  total: 8,
};

/** The caller's own listings (sellerId queries): one live listing
 *  whose Cancel button both versions render. */
export const OWN_PAGE = {
  listings: [gearRow('lst-own-1', fillerPistol, 6_850, 'Vesper-9', 'p1', 11)],
  total: 1,
};

export const STORE_LISTINGS: Listing[] = MARKET_PAGE.listings.map((row) => ({
  id: row.id,
  sellerId: row.seller_user_id,
  sellerName: row.seller_name,
  sellerType: 'player',
  kind: 'gear',
  itemId: row.item_instances.id,
  itemSnapshot: row.item_instances.payload,
  vehicleSnapshot: null,
  category: row.category as Listing['category'],
  displayName: row.display_name,
  quantity: 1,
  qualityPercent: null,
  consumableType: null,
  materialId: null,
  essenceId: null,
  partId: null,
  tintPaletteId: null,
  skinId: null,
  identityKey: null,
  weaponType: row.weapon_type,
  element: row.element,
  rarity: row.rarity,
  itemLevel: row.item_level,
  price: row.price_credits,
  unitPrice: row.price_credits,
  listedAt: Date.parse(row.listed_at),
  feePaid: 0,
}));

// ── Activity log page ───────────────────────────────────────────
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

export const ACTIVITY_PAGE = {
  records: [
    {
      id: 'rec-boss-1', kind: 'boss', at: hoursAgo(2), away: false,
      label: 'Vaultkeeper Omega — victory',
      boss: {
        bossId: 'vaultkeeper_omega', bossName: 'Vaultkeeper Omega', victory: true,
        winChance: 0.42, dedicatedChance: 0.08, dedicatedDropAwarded: false,
        dropLuckBonus: 0, creditsGained: 5200, creditsLost: 0, loot: [],
      },
    },
    {
      id: 'rec-drop-1', kind: 'drop', at: hoursAgo(3), away: false,
      label: 'Dustwaste Argument dropped',
      item: { id: 'harness-filler-1', name: 'Dustwaste Argument', kind: 'weapon', rarity: 'Epic', level: 21 },
      receipt: null, areaId: null, areaName: 'Rust Flats',
    },
    {
      id: 'rec-kills-1', kind: 'kills', at: hoursAgo(5), away: false,
      label: 'Cleared a stretch of the Rust Flats',
      kills: { count: 34 }, areaId: null, areaName: 'Rust Flats',
    },
    {
      id: 'rec-boss-2', kind: 'boss', at: hoursAgo(9), away: false,
      label: 'The Hollow Saint — defeat',
      boss: {
        bossId: 'hollow_saint', bossName: 'The Hollow Saint', victory: false,
        winChance: 0.27, dedicatedChance: 0.05, dedicatedDropAwarded: false,
        dropLuckBonus: 0, creditsGained: 0, creditsLost: 1450, loot: [],
      },
    },
    {
      id: 'rec-market-1', kind: 'market', at: hoursAgo(14), away: false,
      label: 'Sold Ledger Balancer',
      market: {
        direction: 'sold', priceCredits: 6850, feeCredits: 343, proceedsCredits: 6507,
        counterpartyId: 'seller-x', counterpartyName: 'Ines Vahl', listingId: 'lst-old-1',
      },
    },
    {
      id: 'rec-craft-1', kind: 'craft', at: hoursAgo(20), away: false,
      label: 'Bench finished Ammo Pack ×25',
      craft: {
        recipeId: 'recipe_ammo_pack', recipeName: 'Ammo Pack', jobKind: 'consumable',
        bench: 1, unitsCompleted: 25, unitsTotal: 25, xpAwarded: 180,
        outputs: [{ name: 'Ammo Pack', count: 25 }],
      },
    },
  ],
  nextCursor: null,
  limit: 50,
};

// ── Chef-shaped API bodies (game's own derivations) ─────────────
export function buildApiBodies() {
  const now = Date.now();
  const research = researchStateView(
    {
      workshopBenches: 1,
      credits: 128_400,
      completed: [],
      activeEnrollment: {
        courseId: 'production_systems',
        enrolledAt: new Date(now - 2 * 3_600_000).toISOString(),
        completesAt: new Date(now + 4 * 3_600_000).toISOString(),
        costCredits: 15_000,
        durationMs: 6 * 3_600_000,
      },
      nowMs: now,
    },
    RESEARCH_LEVER_DEFAULTS,
  );
  const cacheRank = cacheRankStateView({
    level: 24,
    playerXp: 41_200,
    tokens: 3,
    grantLevel: 23,
    spends: { maxHp: 1, credits: 1 },
  });
  const standing = buildStandingStateView({
    accountType: 'verified',
    canUsePlayerEconomy: true,
    credits: 128_400,
    playerLevel: 24,
    rows: [
      { manufacturer: Manufacturer.Ironwood, standing: 640, rank: 2 },
      { manufacturer: Manufacturer.Redline, standing: 130, rank: 1 },
      { manufacturer: Manufacturer.BlastForge, standing: 0, rank: 0 },
    ] as never,
    weeklyPurchases: [],
  });
  const dispatch = {
    slots: 2,
    slotsUsed: 1,
    playerLevel: 24,
    vehicleFuel: 10,
    credits: 128_400,
    boardIndex: 0,
    boardDay: '2026-11-21',
    rerollsUsed: 0,
    rerollsRemaining: 2,
    rerollPrice: 500,
    departedOfferIds: [],
    offers: [],
    missions: [
      {
        id: 'msn-harness-1',
        contract_family: 'foot',
        offer_id: 'off-harness-1',
        destination_area_id: 'rust_flats',
        duration_hours: 6,
        status: 'active',
        loadout_item_ids: [EQUIPPED.id],
        payout_credits: 4200,
        payout_scrap: 300,
        payout_material_id: null,
        payout_material_units: 0,
        vehicle_item_id: null,
        vehicle_class_id: null,
        fuel_charged_units: 0,
        fuel_refunded_units: 0,
        wear_projected: null,
        wear_applied: null,
        breakdown_fraction: null,
        payout_fraction: null,
        departed_at: new Date(now - 3_600_000).toISOString(),
        ends_at: new Date(now + 5 * 3_600_000).toISOString(),
        settled_at: null,
      },
    ],
    candidates: [],
  };
  return { research, cacheRank, standing, dispatch };
}

/** The Chaos Chamber /me body: an active run at depth 6, with the
 *  intel built by the game's own endlessIntel() — the EndlessPanel
 *  publishes the run view (ChamberRundown's data) from this. The
 *  run carries PR-10's mutator state: one signed contract
 *  (Deadeye Protocol) and a fresh milestone draft of three
 *  waiting on a pick. */
export const ENDLESS_ME = {
  verified: true,
  intel: endlessIntel(24, 1),
  bestDepth: 9,
  runsStartedToday: 1,
  recentRuns: [],
  activeRun: {
    id: 'run-harness',
    status: 'active',
    started_at: new Date(Date.now() - 42 * 60_000).toISOString(),
    ended_at: null,
    start_level: 24,
    risk: 'standard',
    prepared_consumables: { AmmoPack: 10 },
    depth_reached: 6,
    escrow_credits: 18_400,
    escrow_xp: 9_200,
    escrow_scrap: 3_100,
    entry_fee: 240,
    milestone_drops: [],
    paid_credits: 0,
    paid_xp: 0,
    paid_scrap: 0,
    payout_fraction: null,
    pending_mutator_offer: ['redline-overdrive', 'escrow-fever', 'thick-plating'],
    active_mutators: ['deadeye-protocol'],
  },
};

// ── Engagement API bodies (PR-08/09/12 wire shapes) ─────────────
/** The live World Boss week (PR-09 panel): Tier 3 in progress at
 *  400k of 1M, the caller 45k in with milestone 4 in reach. The
 *  chassis/modifier facts mirror the PR-09 test fixture, which
 *  mirrors the server's published views. */
export const WB_CURRENT = {
  verified: true,
  cycle: {
    isoWeek: '2026-11-30',
    chassisId: 'wb_foundry_leviathan',
    modifierIds: ['wb_mod_kinetic_swarm', 'wb_mod_plated_hide'],
    currentTier: 3,
    tierHpMax: 1_000_000,
    tierHpRemaining: 400_000,
    tier1Hp: 500_000,
    tiersCleared: 2,
    settledAt: null,
  },
  chassis: {
    id: 'wb_foundry_leviathan',
    name: 'Foundry Leviathan',
    dossier: 'A smelter that learned to walk. Its hull is poured from the wrecks it eats.',
    artKey: 'world-boss-foundry-leviathan',
    element: 'Kinetic',
    resistances: ['Fire'],
    weaknesses: ['Shock'],
    mechanic: { id: 'wb_siege_plate', name: 'Siege Plate', description: 'Layered pour-plate armor sheds glancing hits; break pressure strips it fastest.', checkType: 'armorBreak' },
  },
  modifiers: [
    { id: 'wb_mod_kinetic_swarm', name: 'Kinetic Swarm', intel: 'The chassis hits 15% harder this week.' },
    { id: 'wb_mod_plated_hide', name: 'Plated Hide', intel: 'Armor pool share is up 15 points this week.' },
  ],
  contribution: { totalDamage: 45_000, attemptsCount: 3, highestAttempt: 20_000, personalTierClaimed: 0 },
  attemptsToday: 3,
  dailyAttemptCap: 10,
  personalMilestone: 3,
  nextMilestone: { milestone: 4, damageRequired: 60_000 },
};

/** One settled week with a payout (the panel's history rows). */
export const WB_HISTORY_BODY = {
  verified: true,
  history: [
    {
      isoWeek: '2026-11-23',
      chassisId: 'wb_void_choir',
      tiersCleared: 5,
      settledAt: '2026-11-23T00:00:00.000Z',
      contribution: { totalDamage: 30_000, attemptsCount: 4, highestAttempt: 12_000, personalTierClaimed: 0 },
      payout: { credits: 4700, xp: 2350, cacheKeys: 1 },
    },
  ],
};

/** Standings (PR-12): Vesper-9 (p1) sits at rank 3 on 41,200 —
 *  the two hunters above are the Your Bracket rivals. */
export const LEADERBOARD_BOARD = [
  { rank: 1, player_id: 'p3', username: 'first_hunter', value: 47_500, previous_value: 47_500, trend: 0 },
  { rank: 2, player_id: 'p2', username: 'second_hunter', value: 43_900, previous_value: 41_000, trend: 1 },
  { rank: 3, player_id: 'p1', username: 'Vesper-9', value: 41_200, previous_value: 39_800, trend: 1 },
  { rank: 4, player_id: 'p4', username: 'fourth_hunter', value: 38_400, previous_value: 39_100, trend: -1 },
  { rank: 5, player_id: 'p5', username: 'fifth_hunter', value: 31_050, previous_value: 28_900, trend: 2 },
  { rank: 6, player_id: 'p6', username: 'sixth_hunter', value: 24_700, previous_value: 24_700, trend: 0 },
];

export const LEADERBOARD_ME = {
  rank: 3,
  value: 41_200,
  previous_value: 39_800,
  trend: 1,
  total_players: 128,
  rivals_ahead: [
    { rank: 2, player_id: 'p2', display_name: 'second_hunter', score: 43_900, gap: 2_700 },
    { rank: 1, player_id: 'p3', display_name: 'first_hunter', score: 47_500, gap: 6_300 },
  ],
};

export const WEEKLY_BODY = {
  week: { key: '2026-11-30', start: '2026-11-30T00:00:00.000Z', ends_at: '2026-12-07T00:00:00.000Z' },
  races: [],
  previous_week: {
    key: '2026-11-23', start: '2026-11-23T00:00:00.000Z', ends_at: '2026-11-30T00:00:00.000Z',
    settled: true, settled_at: '2026-11-30T00:05:00.000Z',
    races: [],
  },
  my_drop_buff: null,
};

/** World Pulse feed (PR-12): three verified server milestones,
 *  none of them the caller's, two salutes left today. */
export const PULSE_FEED = {
  verified: true,
  milestones: [
    {
      id: 'wp-wb-1', kind: 'world_boss_tier', hunter_name: 'second_hunter',
      fact: 'breached Tier 3', detail: 'Foundry Leviathan',
      occurred_at: hoursAgo(1), salute_count: 4, saluted_by_me: false, is_mine: false,
    },
    {
      id: 'wp-endless-1', kind: 'endless_record', hunter_name: 'first_hunter',
      fact: 'set the Chamber depth record', detail: 'Depth 31',
      occurred_at: hoursAgo(5), salute_count: 7, saluted_by_me: false, is_mine: false,
    },
    {
      id: 'wp-drop-1', kind: 'legendary_drop', hunter_name: 'fourth_hunter',
      fact: 'pulled a Legendary', detail: 'Glass Sun',
      occurred_at: hoursAgo(11), salute_count: 2, saluted_by_me: false, is_mine: false,
    },
  ],
  salutes_today: 1,
  salutes_remaining: 2,
  daily_cap: 3,
  tip_credits: 25,
};

/** The rank-2 rival's public profile (PR-12 sheet + Shop Similar
 *  doors + PR-11's discovered combos on the shelf). */
export const RIVAL_PROFILE = {
  player_id: 'p2',
  username: 'second_hunter',
  display_name: null,
  level: 26,
  xp: 43_900,
  net_worth: 212_400,
  total_kills: 5_214,
  total_deaths: 312,
  kill_death_ratio: 16.71,
  highest_boss_tier: 4,
  total_mastery_xp: 8_450,
  highest_mastery_level: 12,
  legendary_items: 3,
  total_items: 86,
  weapons_owned: 34,
  highest_item_level: 27,
  joined_at: '2026-06-20T00:00:00.000Z',
  last_active_at: hoursAgo(1),
  showcase: {
    top_weapons: [
      {
        id: LEGENDARY.id, item_level: 24, rarity: 'Legendary', is_locked: false,
        runtime_state: 'active', equipped_slot: 'secondary',
        payload: { ...LEGENDARY } as unknown as Record<string, unknown>, kind: 'weapon',
      },
    ],
    pinned_item_ids: [],
    best_endless_depth: 31,
    cache_rank_tokens: 3,
    cache_rank_total_ranks: 12,
    collections_discovered: 41,
    discovered_combos: ['Full Ledger'],
  },
};

/** The make-item op's answer: the server grants the Prismatek
 *  SMG (payload is the display item, the test-suite shape). */
export const MAKE_ITEM_BODY = {
  item: { id: REVEAL_ITEM.id, is_locked: false, payload: { ...REVEAL_ITEM } },
  cache_lane: { keys: 3, rule: '' },
  profile: { cache_tokens: 3 },
};

export const CACHE_LANE_BODY = { keys: 4, rule: CACHE_LANE_RULE };

// ── Store seeds ─────────────────────────────────────────────────
function seedSession() {
  void setSession({
    accessToken: 'harness-access-token',
    refreshToken: 'harness-refresh-token',
    refreshExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    account: { id: 'p1', email: 'vesper@example.com', isGuest: false, emailVerified: true },
  } as never);
}

function seedCommon() {
  seedSession();
  usePlayerStore.setState({
    id: 'p1',
    name: 'Vesper-9',
    level: 24,
    xp: 41_200,
    credits: 128_400,
    scrap: 56_200,
    cacheKeys: 5,
    legendaryCores: 2,
    materials: { Scrap: 42, Gunmetal: 12 },
    essences: {},
    consumables: { AmmoPack: 82, MedKit: 6 },
    profileLoaded: true,
  } as never);
  useInventoryStore.setState({ items: ALL_ITEMS } as never);
  useLoadoutStore.setState({
    slots: {
      primary: EQUIPPED.id, secondary: LEGENDARY.id, heavy: null, ordnance: TT_ORDNANCE.id,
      shield: PRISM_SHIELD.id, classMod: PRISM_MOD.id, relic: PRISM_RELIC.id, vehicle: null,
    },
    consumables: { PreFight: 'AmmoPack', MidFight: null, Emergency: null },
  } as never);
  useSurvivalStore.setState({
    currentHp: 940, maxHp: 2100, shieldHp: 300, isDead: false,
  } as never);
  // Weakspot Analysis (gs_major_3, cap 1) at full spend: with The
  // Accountant equipped it completes the Full Ledger combo. The
  // two crit-damage nodes are its prerequisites on the tree.
  useSkillStore.setState({
    spent: { gs_critdmg_1: 1, gs_critdmg_2: 1, gs_major_3: 1 },
    activeHunterId: 'vesper',
  } as never);
  useBossStore.setState({ currentBossId: null } as never);
}

function seedRoaming() {
  const areaId = useIdleStore.getState().selectedRoamingAreaId;
  useActivityStore.setState({
    current: { ...IDLE_ACTIVITY, kind: 'roaming_loot', targetType: 'roaming_area', targetId: areaId },
    hydrated: true,
    pending: false,
    error: null,
  } as never);
}

export function seedFor(screen: string) {
  switch (screen) {
    case 'home':
    case 'now-pulse':
    case 'world-boss':
      seedCommon();
      seedRoaming();
      break;
    case 'endless':
      seedCommon();
      useActivityStore.setState({
        current: { ...IDLE_ACTIVITY, kind: 'endless_run', targetId: 'run-harness' },
        hydrated: true, pending: false, error: null,
      } as never);
      break;
    case 'market':
      seedCommon();
      useMarketStore.setState({ listings: STORE_LISTINGS, history: [] } as never);
      break;
    default:
      seedCommon();
      break;
  }
}

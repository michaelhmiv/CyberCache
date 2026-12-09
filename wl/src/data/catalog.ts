import type {
  ActivityLogTag,
  ElementType,
  FinishTier,
  GearSlot,
  HunterId,
  ManufacturerId,
  Rarity,
  RiskSetting,
  ShieldBehavior,
  TabId,
  TintId,
  WeaponType,
} from '../types';

export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export const RARITY_LABELS: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

export const REVEAL_TIMING_MS: Record<Rarity, number> = {
  common: 900,
  uncommon: 1000,
  rare: 1100,
  epic: 1400,
  legendary: 2600,
};

/** Single source of truth for transparent roll odds across Caches, Roaming, Bosses, and Endless (Chef canonical, OD-7). */
export const CACHE_DROP_RATES = {
  rarePct: 60.0,
  epicPct: 32.0,
  legendaryPct: 8.0,
} as const;

export const ROAM_DROP_RATES = {
  /** Chef area dropPoolRarityWeights Legendary values: 0.1 / 0.15 / 0.2 (MECHANICS.md §4.1). */
  legendaryWeightMin: 0.1,
  legendaryWeightMid: 0.15,
  legendaryWeightMax: 0.2,
  legendaryBasePct: 0.1,
  legendaryMaxPct: 0.2,
  epicBasePct: 3.0,
  epicMaxPct: 10.0,
  rareBasePct: 16.0,
  rareMaxPct: 32.0,
  uncommonBasePct: 34.0,
  commonBasePct: 46.9,
} as const;

export const BOSS_DROP_RATES = {
  /** Chef BOSS_DEDICATED_DROP_CHANCE = 10% on the guaranteed boss loot roll (MECHANICS.md §10). */
  dedicatedLegendaryPct: 10.0,
  dedicatedLegendaryMaxPct: 10.0,
  worldLegendaryPct: 0.75,
  worldLegendaryMaxPct: 1.5,
  epicBasePct: 24.0,
  epicMaxPct: 38.0,
  rareBasePct: 66.0,
} as const;

export const ENDLESS_DROP_RATES = {
  waveBaseLegendaryPct: 0.25,
  wavePerDepthLegendaryPct: 0.025,
  waveMaxLegendaryPct: 1.75,
  waveBaseEpicPct: 3.5,
  wavePerDepthEpicPct: 0.25,
  waveMaxEpicPct: 18.0,
  bossWaveBaseLegendaryPct: 2.5,
  bossWavePer5DepthLegendaryPct: 0.15,
  bossWaveMaxLegendaryPct: 6.5,
} as const;

export const WEAPON_TYPES: WeaponType[] = ['Pistol', 'SMG', 'Shotgun', 'Sniper', 'Launcher', 'Beam'];

export const ELEMENT_LABELS: Record<ElementType, string> = {
  kinetic: 'Kinetic',
  fire: 'Fire',
  shock: 'Shock',
  corrosive: 'Corrosive',
  cryo: 'Cryo',
  void: 'Void',
};

export const SLOT_LABELS: Record<GearSlot, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  heavy: 'Heavy',
  ordnance: 'Ordnance',
  shield: 'Shield',
  classMod: 'Class Mod',
  relic: 'Relic',
};

export const GEAR_SLOTS: GearSlot[] = [
  'primary',
  'secondary',
  'heavy',
  'ordnance',
  'shield',
  'classMod',
  'relic',
];

export const SHIELD_BEHAVIORS: ShieldBehavior[] = [
  'Standard',
  'Nova',
  'Absorb',
  'Amp',
  'Turtle',
];

export const LEGENDARY_SHIELD_BEHAVIORS: ShieldBehavior[] = ['Nova', 'Absorb', 'Amp', 'Turtle'];

export const SHIELD_BEHAVIOR_DESCS: Record<ShieldBehavior, string> = {
  Standard: 'Balanced capacitor shell with steady baseline recharge.',
  Nova: '150% Shield capacity shockwave on break; re-arms above 50% Shield.',
  Absorb: '15% chance per hit to absorb damage and restore 5% Shield.',
  Amp: '+25% shot damage while Shield is at 100%.',
  Turtle: '1.5x Shield capacity with 0.5x recharge rate.',
};

export const RISK_SETTINGS: Array<{ id: RiskSetting; label: string; dpsMult: number; survMult: number; desc: string }> = [
  { id: 'Conservative', label: 'Conservative', dpsMult: 0.95, survMult: 1.2, desc: 'Surv x1.20 / DPS x0.95' },
  { id: 'Balanced', label: 'Balanced', dpsMult: 1.0, survMult: 1.0, desc: 'Surv x1.00 / DPS x1.00' },
  { id: 'Greedy', label: 'Greedy', dpsMult: 1.05, survMult: 0.9, desc: 'DPS x1.05 / Surv x0.90' },
  { id: 'AllIn', label: 'All In', dpsMult: 1.15, survMult: 0.8, desc: 'DPS x1.15 / Surv x0.80' },
];

export const HUNTER_IDS: HunterId[] = ['vesper', 'silas', 'josie', 'doc'];

export interface CanonicalHunterDef {
  id: HunterId;
  manifestId: string;
  name: string;
  archetype: string;
  treeName: string;
  signatureColor: string;
  lore: string;
}

/** Chef canonical Cast B roster (OD-1, DESIGN.md 2026-11-15, lib/hunters/hunters.ts). */
export const CANONICAL_HUNTERS: Record<HunterId, CanonicalHunterDef> = {
  vesper: {
    id: 'vesper',
    manifestId: 'hunter-vesper-cole',
    name: 'Vesper Cole',
    archetype: 'Gunslinger',
    treeName: 'Gunslinger',
    signatureColor: '#a855f7',
    lore: 'The human anchor, cache-touched: outlaw brim over a translucent, glowing cache-energy arm and coat edge, one lit eye.',
  },
  silas: {
    id: 'silas',
    manifestId: 'hunter-silas-boone',
    name: 'Silas Boone',
    archetype: 'Demolition',
    treeName: 'Demolition',
    signatureColor: '#e85d26',
    lore: 'Living ordnance: a brute torso fused with a bomb casing, shell pauldrons, and a fuse-and-gauge chest.',
  },
  josie: {
    id: 'josie',
    manifestId: 'hunter-josie-lode',
    name: 'Josie Lode',
    archetype: 'Scavenger',
    treeName: 'Scavenger',
    signatureColor: '#2dd4bf',
    lore: 'A non-humanoid salvage machine: open storage-bin body, lamp eye on a stalk, and six mismatched grabber limbs.',
  },
  doc: {
    id: 'doc',
    manifestId: 'hunter-doc-sutter',
    name: 'Doc Sutter',
    archetype: 'Fixer',
    treeName: 'Fixer',
    signatureColor: '#6b93b8',
    lore: 'A walking workshop: scrap-golem chassis with a lit furnace-forge chest and welding-mask faceplate with loupe optic.',
  },
};

export interface ManufacturerDef {
  id: ManufacturerId;
  name: string;
  tagline: string;
  specialty: string;
  signaturePerk: string;
  bestWeapons: WeaponType[];
  bestHunter: string;
  rank4CrateCr: number;
}

export const MANUFACTURERS: Record<ManufacturerId, ManufacturerDef> = {
  redline: {
    id: 'redline',
    name: 'Redline',
    tagline: 'Overpressure Rapid Iron',
    specialty: 'Pistols, SMGs & Crit Optics',
    signaturePerk: '+15% Fire Rate, -5% Base Damage',
    bestWeapons: ['SMG', 'Pistol'],
    bestHunter: 'Vesper Cole (Gunslinger)',
    rank4CrateCr: 5000,
  },
  ironwood: {
    id: 'ironwood',
    name: 'Ironwood',
    tagline: 'Heavy Pneumatic Frame',
    specialty: 'Shotguns, Snipers & Bastion Hulls',
    signaturePerk: '+10% Damage, -10% Speed',
    bestWeapons: ['Shotgun', 'Sniper'],
    bestHunter: 'Vesper Cole (Gunslinger) / Silas Boone (Demo)',
    rank4CrateCr: 5000,
  },
  blastforge: {
    id: 'blastforge',
    name: 'BlastForge',
    tagline: 'High-Yield Ordnance Works',
    specialty: 'Launchers & Reactive Shields',
    signaturePerk: '+Status Chance & Explosive Splash',
    bestWeapons: ['Launcher', 'Shotgun'],
    bestHunter: 'Silas Boone (Demolition)',
    rank4CrateCr: 5000,
  },
  prismatek: {
    id: 'prismatek',
    name: 'Prismatek',
    tagline: 'Coherent Beam & Shield Tech',
    specialty: 'Beams, Elemental & Adaptive Shields',
    signaturePerk: '+Element Match Bonus & Balanced Frame',
    bestWeapons: ['Beam', 'SMG'],
    bestHunter: 'Doc Sutter (Fixer)',
    rank4CrateCr: 6000,
  },
  throwtech: {
    id: 'throwtech',
    name: 'ThrowTech',
    tagline: 'Modular Salvage & Ordnance',
    specialty: 'Grenades, Drones & Utility Tech',
    signaturePerk: '+Grenade Damage & Stagger',
    bestWeapons: ['Pistol', 'SMG', 'Shotgun'],
    bestHunter: 'Josie Lode (Scavenger)',
    rank4CrateCr: 5000,
  },
  helixworks: {
    id: 'helixworks',
    name: 'HelixWorks',
    tagline: 'Void-Tuned Precision Labs',
    specialty: 'Snipers, Modular Gear & Roll Quality',
    signaturePerk: '+10 Roll Quality & Modular Flex',
    bestWeapons: ['Sniper', 'Beam'],
    bestHunter: 'Vesper Cole (Gunslinger) / Doc Sutter (Fixer)',
    rank4CrateCr: 5500,
  },
};

export interface LegendaryEffectDef {
  id: string;
  name: string;
  desc: string;
  bestWith: string;
  cacheForgeEligible: boolean;
}

/** 25 Chef Canonical Legendary Effects (OD-5): 8 Cache-Forge Eligible + 17 Boss-Drop Only (MECHANICS.md §1). */
export const CACHE_FORGE_LEGENDARY_EFFECTS: LegendaryEffectDef[] = [
  { id: 'stable_loop', name: 'Stable Loop', desc: 'Stable Loop: Action Skill charges 25% faster when primary (+10% sim DPS).', bestWith: 'Sustained boss & endless builds.', cacheForgeEligible: true },
  { id: 'phase_shifter', name: 'Phase Shifter', desc: 'Phase Shifter: First hit per phase ignores 40% of shield/armor (+15% shield/armor break).', bestWith: 'Boss encounters with heavy shield/armor layers.', cacheForgeEligible: true },
  { id: 'hot_swapper', name: 'Hot Swapper', desc: 'Hot Swapper: Secondary weapon contributes 60% instead of 30%.', bestWith: 'High-PWR Secondary Pistol/SMG loadouts.', cacheForgeEligible: true },
  { id: 'chain_lightning', name: 'Chain Lightning', desc: 'Chain Lightning: Shock procs chain to 2 extra targets (+20% Shock DMG, +15% shield break).', bestWith: 'Shock weapons vs shielded bosses.', cacheForgeEligible: true },
  { id: 'molten_core', name: 'Molten Core', desc: 'Molten Core: Fire DoT stacks 5x (+25% Fire DMG, +15% armor break).', bestWith: 'Fire weapons vs armored bosses.', cacheForgeEligible: true },
  { id: 'cryo_stasis', name: 'Cryo Stasis', desc: 'Cryo Stasis: Cryo procs trigger 20% mini-stagger (+10% Cryo DMG).', bestWith: 'Cryo weapons & control loadouts.', cacheForgeEligible: true },
  { id: 'void_bargain', name: 'Void Bargain', desc: 'Void Bargain: +40% Void damage, 5% self-shield damage per hit (0.85x survival).', bestWith: 'High-shield builds avoiding Amp uptime.', cacheForgeEligible: true },
  { id: 'jackpot', name: 'Jackpot', desc: 'Jackpot: Every 150th enemy killed by this weapon drops a whole Cache Key.', bestWith: 'Josie Lode roaming & long kill-cycle sessions.', cacheForgeEligible: true },
];

export const BOSS_ONLY_LEGENDARY_EFFECTS: LegendaryEffectDef[] = [
  { id: 'debt_collector', name: 'Debt Collector', desc: 'Debt Collector: Pity system grants +3% per prior loss, cap +30%.', bestWith: 'Boss ladder progression attempts.', cacheForgeEligible: false },
  { id: 'warranty_void', name: 'Warranty Void', desc: 'Warranty Void: Each failed boss attempt grants +2% base damage, cap +20%.', bestWith: 'Pushing higher-tier bosses.', cacheForgeEligible: false },
  { id: 'ricochet_gospel', name: 'Ricochet Gospel', desc: 'Ricochet Gospel: Crits bounce, adding critChance * 0.4 to damage multiplier.', bestWith: 'High-Crit Vesper Cole Gunslinger builds.', cacheForgeEligible: false },
  { id: 'bad_decision', name: 'Bad Decision', desc: 'Bad Decision: +25% credit reward on boss victory.', bestWith: 'Credit farming on cleared bosses.', cacheForgeEligible: false },
  { id: 'glass_sun', name: 'Glass Sun', desc: 'Glass Sun: Fire weapons deal +50% damage; -30% survival.', bestWith: 'High-risk Fire boss burst loadouts.', cacheForgeEligible: false },
  { id: 'the_accountant', name: 'The Accountant', desc: 'The Accountant: Scales DPS by kill count (+3% per 100 kills, cap +15%).', bestWith: 'Long-session roaming & boss weapons.', cacheForgeEligible: false },
  { id: 'armor_eater', name: 'Armor Eater', desc: 'Armor Eater: Corrosive weapons gain +20% armor break.', bestWith: 'Corrosive weapons vs armored bosses.', cacheForgeEligible: false },
  { id: 'thunder_receipt', name: 'Thunder Receipt', desc: 'Thunder Receipt: Shock weapons gain +25% shield break.', bestWith: 'Shock weapons vs shielded bosses.', cacheForgeEligible: false },
  { id: 'second_opinion', name: 'Second Opinion', desc: 'Second Opinion: Boss victory rolls the guaranteed weapon twice, keeping the stronger and auto-scrapping the twin.', bestWith: 'Boss loot farming.', cacheForgeEligible: false },
  { id: 'salvage_rights', name: 'Salvage Rights', desc: 'Salvage Rights: Kills with this weapon as primary yield +50% scrap.', bestWith: 'Josie Lode scrap-farming loops.', cacheForgeEligible: false },
  { id: 'overclocked', name: 'Runaway', desc: 'Runaway: Ramping fire cadence (+15% effective damage multiplier).', bestWith: 'Sustained DPS boss fights.', cacheForgeEligible: false },
  { id: 'borrowed_time', name: 'Borrowed Time', desc: 'Borrowed Time: Emergency survival buffer (1.25x survival multiplier).', bestWith: 'Survival-constrained boss & endless pushes.', cacheForgeEligible: false },
  { id: 'kickback', name: 'Kickback', desc: 'Kickback: Every 7th hit deals 300% burst (+28.6% average DPS).', bestWith: 'Rapid-fire Pistols & SMGs.', cacheForgeEligible: false },
  { id: 'vampiric_ledger', name: 'Vampiric Ledger', desc: 'Vampiric Ledger: +5% bonus credits on boss victory.', bestWith: 'Repeatable boss credit runs.', cacheForgeEligible: false },
  { id: 'echo_chamber', name: 'Echo Chamber', desc: 'Echo Chamber: 30% chance status re-applies (1.3x damage multiplier).', bestWith: 'High-status elemental weapons.', cacheForgeEligible: false },
  { id: 'insurance_fraud_weapon', name: 'Insurance Fraud', desc: 'Insurance Fraud: 50% chance to refund consumed consumables on boss defeat.', bestWith: 'Progression attempts with full consumable prep.', cacheForgeEligible: false },
  { id: 'market_crash', name: 'Market Crash', desc: 'Market Crash: Recycling this weapon awards 4x standard scrap.', bestWith: 'High-yield salvage returns.', cacheForgeEligible: false },
];

export const ALL_LEGENDARY_EFFECTS: LegendaryEffectDef[] = [...CACHE_FORGE_LEGENDARY_EFFECTS, ...BOSS_ONLY_LEGENDARY_EFFECTS];

// Strict 24-hour absolute ceiling for all offline / away progression
export const MAX_OFFLINE_CAP_HOURS = 24;
export const MAX_OFFLINE_CAP_MIN = MAX_OFFLINE_CAP_HOURS * 60; // 1440m
export const MAX_OFFLINE_CAP_SEC = MAX_OFFLINE_CAP_HOURS * 3600; // 86400s

/**
 * Chef canonical XP curve (OD-4, MECHANICS.md §9, migration 0016):
 * - Below Lv.25: floor(100 * L^1.72)
 * - Lv.25+: floor(25377 * (L/25)^0.5 * 1.048^max(0, L - 45))
 * Total XP from Lv.1 to Lv.100 = 12,480,235.
 */
export function xpToNextLevel(level: number): number {
  const L = Math.max(1, Math.floor(level));
  if (L >= 100) return 0;
  if (L < 25) return Math.floor(100 * Math.pow(L, 1.72));
  return Math.floor(25377 * Math.pow(L / 25, 0.5) * Math.pow(1.048, Math.max(0, L - 45)));
}

export const LEVEL_XP_TO_NEXT: number[] = Array.from({ length: 99 }, (_, idx) => xpToNextLevel(idx + 1));
export const LEVEL_100_TOTAL_XP = LEVEL_XP_TO_NEXT.reduce((a, b) => a + b, 0); // 12,480,235

/**
 * Chef canonical skill point budget per Hunter (OD-2):
 * Strictly `level - 1` (0 at Lv.1, 99 at Lv.100). No bonus skill points from Cache Rank.
 */
export function getHunterSkillPointPool(level: number): {
  total: number;
  fromLevel: number;
} {
  const fromLevel = Math.max(0, Math.min(99, Math.floor(level) - 1));
  return { total: fromLevel, fromLevel };
}

export const CACHE_RANK_COSTS = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]; // 10 ranks/track (30/track, 210 total vs 174 earnable)
export const CACHE_RANK_BUNDLES: Record<number, number> = { 10: 5, 25: 10, 50: 15, 75: 20, 100: 25 };

export interface CacheRankTrackDef {
  key: string;
  name: string;
  desc: string;
  perRankText: string;
}

/** Chef canonical 7 Cache Rank tracks (OD-8, content/cacheRank.ts). No Meta-Perks. */
export const CACHE_RANK_TRACKS: CacheRankTrackDef[] = [
  { key: 'credits', name: 'Greed', desc: 'Increases credit earn rates across roaming, bosses, and endless (multiplied last).', perRankText: '+1% Credits / rank' },
  { key: 'xp', name: 'Fast Learner', desc: 'Increases XP earned from combat, crafting, and repair completions.', perRankText: '+1% XP / rank' },
  { key: 'scrap', name: 'Salvage Hound', desc: 'Increases scrap earned from roaming, boss salvage, and endless.', perRankText: '+1% Scrap / rank' },
  { key: 'damage', name: 'Heavy Hand', desc: 'Increases derived weapon damage across roaming and boss combat.', perRankText: '+0.5% Damage / rank' },
  { key: 'maxHp', name: 'Thick Skin', desc: 'Increases canonical base Max HP multiplier (shield HP unscaled).', perRankText: '+1% Max HP / rank' },
  { key: 'cacheQuality', name: 'Cache Optimizer', desc: 'Raises non-minimum rarity weights on CyberCache openings.', perRankText: '+0.02 Cache Quality / rank' },
  { key: 'marketProceeds', name: 'Silver Tongue', desc: 'Grants post-fee bonus credits on completed player market sales.', perRankText: '+0.5% Market Proceeds / rank' },
];

export interface GuidedMilestoneDef {
  id: string;
  step: number;
  title: string;
  goalText: string;
  goLabel: string;
  goAction:
    | 'roam'
    | 'gear_inv'
    | 'boss'
    | 'craft'
    | 'endless'
    | 'dispatch'
    | 'research'
    | 'market'
    | 'cache_rank';
  rewardCr: number;
  rewardScrap: number;
  rewardKeys?: number;
  rewardTokens?: number;
  rewardFuel?: number;
  rewardLabel: string;
}

export const GUIDED_MILESTONES: GuidedMilestoneDef[] = [
  {
    id: 'ms_roam_kill',
    step: 1,
    title: 'First Roam Kill',
    goalText: 'Defeat 1 Salvage Drone on the 1s Roam attack tick.',
    goLabel: 'Go Roam',
    goAction: 'roam',
    rewardCr: 150,
    rewardScrap: 25,
    rewardKeys: 1,
    rewardLabel: '+150 Cr · +25 Scrap · +1 Key',
  },
  {
    id: 'ms_equip_upgrade',
    step: 2,
    title: 'Equip an Upgrade in Gear',
    goalText: 'Equip any weapon, shield, or mod in the Gear tab.',
    goLabel: 'Open Gear',
    goAction: 'gear_inv',
    rewardCr: 200,
    rewardScrap: 30,
    rewardLabel: '+200 Cr · +30 Scrap',
  },
  {
    id: 'ms_first_boss',
    step: 3,
    title: 'Defeat First Boss (Harrow)',
    goalText: 'Challenge and defeat Harrow, the Dune Tyrant (Boss #1).',
    goLabel: 'Boss Arena',
    goAction: 'boss',
    rewardCr: 350,
    rewardScrap: 45,
    rewardKeys: 1,
    rewardLabel: '+350 Cr · +45 Scrap · +1 Key',
  },
  {
    id: 'ms_craft_item',
    step: 4,
    title: 'Craft an Item at the Bench',
    goalText: 'Queue any recipe on the Workshop Craft Bench.',
    goLabel: 'Craft Bench',
    goAction: 'craft',
    rewardCr: 250,
    rewardScrap: 35,
    rewardLabel: '+250 Cr · +35 Scrap',
  },
  {
    id: 'ms_push_endless',
    step: 5,
    title: 'Push Endless Mode',
    goalText: 'Enter Chaos Chamber Endless and clear Depth 1.',
    goLabel: 'Go Endless',
    goAction: 'endless',
    rewardCr: 300,
    rewardScrap: 40,
    rewardLabel: '+300 Cr · +40 Scrap',
  },
  {
    id: 'ms_send_dispatch',
    step: 6,
    title: 'Send a Dispatch Mission',
    goalText: 'Deploy a background Dispatch mission from Quick Launch.',
    goLabel: 'Dispatch',
    goAction: 'dispatch',
    rewardCr: 250,
    rewardScrap: 20,
    rewardFuel: 2,
    rewardLabel: '+250 Cr · +2 Fuel Cells',
  },
  {
    id: 'ms_start_research',
    step: 7,
    title: 'Start a Research Course',
    goalText: 'Enroll in any Faculty course under Hunter → Research.',
    goLabel: 'Research',
    goAction: 'research',
    rewardCr: 300,
    rewardScrap: 30,
    rewardLabel: '+300 Cr · +30 Scrap',
  },
  {
    id: 'ms_market_action',
    step: 8,
    title: 'List or Buy on the Market',
    goalText: 'Buy a listing or post an item on the Relay Market.',
    goLabel: 'Open Market',
    goAction: 'market',
    rewardCr: 350,
    rewardScrap: 40,
    rewardLabel: '+350 Cr · +40 Scrap',
  },
  {
    id: 'ms_cache_rank',
    step: 9,
    title: 'Unlock Cache Rank',
    goalText: 'Spend a Cache Token on one of the 7 Cache Rank tracks.',
    goLabel: 'Cache Rank',
    goAction: 'cache_rank',
    rewardCr: 500,
    rewardScrap: 60,
    rewardTokens: 2,
    rewardLabel: '+500 Cr · +2 Cache Tokens',
  },
];

export interface OnboardingStepDef {
  step: number;
  tag: string;
  title: string;
  desc: string;
  goLabel: string;
  goAction: 'roam' | 'gear_inv' | 'crack_cache' | 'craft' | 'boss';
  rewardText: string;
  rewardCr: number;
  rewardScrap: number;
  rewardKeys?: number;
  rewardTokens?: number;
  grantStarterGear?: boolean;
  grantMedKits?: number;
}

export const ONBOARDING_STEPS: OnboardingStepDef[] = [
  {
    step: 0,
    tag: '1/5 · ROAM',
    title: 'Score Your First Scrapyard Kill',
    desc: 'Combat attacks fire every 1s automatically (with 15s batched server sync). Watch your hunter clear a drone, then claim a Rare upgrade!',
    goLabel: 'Watch Roam',
    goAction: 'roam',
    rewardText: '+150 Cr · Starter Rare Upgrade',
    rewardCr: 150,
    rewardScrap: 20,
    grantStarterGear: true,
  },
  {
    step: 1,
    tag: '2/5 · GEAR',
    title: 'Equip Your New Gear Upgrade',
    desc: 'Head to Gear and tap Equip on any higher-PWR item to boost your DPS and EHP immediately.',
    goLabel: 'Open Gear',
    goAction: 'gear_inv',
    rewardText: '+1 Cache Key · +200 Cr',
    rewardCr: 200,
    rewardScrap: 20,
    rewardKeys: 1,
  },
  {
    step: 2,
    tag: '3/5 · CACHE',
    title: 'Crack Open a CyberCache Box',
    desc: 'Use your Cache Key to roll guaranteed Rare, Epic, or Legendary wasteland loot.',
    goLabel: 'Crack Cache',
    goAction: 'crack_cache',
    rewardText: '+40 Scrap · +200 Cr',
    rewardCr: 200,
    rewardScrap: 40,
  },
  {
    step: 3,
    tag: '4/5 · CRAFT',
    title: 'Forge Supplies at the Bench',
    desc: 'Switch to Craft mode and queue a Med Kit, Ammo Pack, or Weapon Frame on the workshop bench.',
    goLabel: 'Craft Bench',
    goAction: 'craft',
    rewardText: '+250 Cr · +2 Med Kits',
    rewardCr: 250,
    rewardScrap: 25,
    grantMedKits: 2,
  },
  {
    step: 4,
    tag: '5/5 · BOSS',
    title: 'Challenge Boss #1: Harrow',
    desc: 'Enter the Boss Arena and defeat Harrow, the Dune Tyrant to unlock sequential Foundry Bosses.',
    goLabel: 'Fight Boss',
    goAction: 'boss',
    rewardText: '+400 Cr · +1 Key · +1 Token',
    rewardCr: 400,
    rewardScrap: 40,
    rewardKeys: 1,
    rewardTokens: 1,
  },
];

export interface RoamAreaDef {
  id: string;
  name: string;
  level: number;
  danger: 'Low' | 'Moderate' | 'High' | 'Severe' | 'Extreme';
  xpMult: number;
  baseCreditsPerHr: number;
  baseScrapPerHr: number;
  baseGearPerHr: number;
  baseMaterialsPerHr: number;
  manufacturerBias: ManufacturerId;
  enemyPool: string[];
  weakness: ElementType;
  /** Chef dropPoolRarityWeights Legendary weight (0.1 / 0.15 / 0.2, MECHANICS.md §4.1). */
  legendaryWeight: number;
  hotDay?: boolean;
}

/** Chef canonical 7 roaming areas (OD-6, MECHANICS.md §4.1). */
export const ROAM_AREAS: RoamAreaDef[] = [
  {
    id: 'dustwaste_frontier',
    name: 'Dustwaste Frontier',
    level: 1,
    danger: 'Low',
    xpMult: 1.0,
    baseCreditsPerHr: 540,
    baseScrapPerHr: 95,
    baseGearPerHr: 16,
    baseMaterialsPerHr: 10,
    manufacturerBias: 'ironwood',
    enemyPool: ['Salvage Drone Mk-I', 'Dust Stalker', 'Scrap Hauler'],
    weakness: 'kinetic',
    legendaryWeight: 0.1,
    hotDay: true,
  },
  {
    id: 'redline_circuit',
    name: 'Redline Circuit',
    level: 5,
    danger: 'Low',
    xpMult: 1.2,
    baseCreditsPerHr: 840,
    baseScrapPerHr: 140,
    baseGearPerHr: 20,
    baseMaterialsPerHr: 14,
    manufacturerBias: 'redline',
    enemyPool: ['Optic Watcher', 'Circuit Striker', 'Rail Sentinel'],
    weakness: 'shock',
    legendaryWeight: 0.1,
  },
  {
    id: 'ironwood_bastion',
    name: 'Ironwood Bastion',
    level: 10,
    danger: 'Moderate',
    xpMult: 1.45,
    baseCreditsPerHr: 1280,
    baseScrapPerHr: 210,
    baseGearPerHr: 24,
    baseMaterialsPerHr: 18,
    manufacturerBias: 'ironwood',
    enemyPool: ['Bastion Guard', 'Rivet Enforcer', 'Ironwood Marksman'],
    weakness: 'corrosive',
    legendaryWeight: 0.15,
  },
  {
    id: 'blastforge_yards',
    name: 'BlastForge Yards',
    level: 15,
    danger: 'High',
    xpMult: 1.75,
    baseCreditsPerHr: 1850,
    baseScrapPerHr: 295,
    baseGearPerHr: 28,
    baseMaterialsPerHr: 22,
    manufacturerBias: 'blastforge',
    enemyPool: ['Kiln Enforcer', 'Slag Bomber', 'Cinder Drone'],
    weakness: 'cryo',
    legendaryWeight: 0.2,
  },
  {
    id: 'prismatek_reactor',
    name: 'Prismatek Reactor',
    level: 18,
    danger: 'High',
    xpMult: 2.1,
    baseCreditsPerHr: 2640,
    baseScrapPerHr: 420,
    baseGearPerHr: 32,
    baseMaterialsPerHr: 26,
    manufacturerBias: 'prismatek',
    enemyPool: ['Arc Coil Unit', 'Volt Stalker', 'Surge Turret'],
    weakness: 'corrosive',
    legendaryWeight: 0.2,
  },
  {
    id: 'throwtech_dumpnet',
    name: 'ThrowTech Dumpnet',
    level: 22,
    danger: 'Severe',
    xpMult: 2.6,
    baseCreditsPerHr: 3650,
    baseScrapPerHr: 590,
    baseGearPerHr: 37,
    baseMaterialsPerHr: 31,
    manufacturerBias: 'throwtech',
    enemyPool: ['Deployable Turret', 'Drone Handler', 'Acid Skimmer'],
    weakness: 'fire',
    legendaryWeight: 0.2,
  },
  {
    id: 'helixworks_labyrinth',
    name: 'HelixWorks Labyrinth',
    level: 25,
    danger: 'Extreme',
    xpMult: 3.4,
    baseCreditsPerHr: 4920,
    baseScrapPerHr: 780,
    baseGearPerHr: 42,
    baseMaterialsPerHr: 36,
    manufacturerBias: 'helixworks',
    enemyPool: ['Void Sentinel', 'Modular Construct', 'Labyrinth Warden'],
    weakness: 'void',
    legendaryWeight: 0.2,
  },
];

export interface BossDef {
  id: string;
  order: number;
  name: string;
  title: string;
  level: number;
  hp: number;
  entryFeeCr: number;
  rematchFeeCr: number;
  weakness: ElementType;
  resistance: ElementType;
  mechanics: string[];
  signatureDrop: string;
  signatureEffect: string;
  rewardCr: number;
  rewardXp: number;
}

// 13 sequential Chef bosses (OD-6, exact IDs/names/levels/fees from constants/bosses.ts)
export const BOSSES: BossDef[] = [
  { id: 'dune_tyrant', order: 1, name: 'Harrow, the Dune Tyrant', title: 'Dustwaste Warlord', level: 5, hp: 1150, entryFeeCr: 0, rematchFeeCr: 100, weakness: 'corrosive', resistance: 'fire', mechanics: ['Dune charge every 3 ticks', 'Rusted plate (-30% Fire)'], signatureDrop: 'Debt Collector Sidearm', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[0].desc, rewardCr: 5 * 150, rewardXp: 5 * 50 },
  { id: 'siltstalker', order: 2, name: 'The Siltstalker', title: 'Dune Ambush Predator', level: 10, hp: 2200, entryFeeCr: 200, rematchFeeCr: 300, weakness: 'fire', resistance: 'cryo', mechanics: ['Enrage Protocol at 50% HP', 'High cadence burst'], signatureDrop: 'Bad Decision Shotgun', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[3].desc, rewardCr: 10 * 150, rewardXp: 10 * 50 },
  { id: 'heap_guard', order: 3, name: 'Gromm, the Heap Guard', title: 'Scrapyard Enforcer', level: 15, hp: 3800, entryFeeCr: 400, rematchFeeCr: 500, weakness: 'shock', resistance: 'fire', mechanics: ['Rapid Shield Regen', 'Aegis Slam'], signatureDrop: 'Ricochet Gospel Rifle', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[2].desc, rewardCr: 15 * 150, rewardXp: 15 * 50 },
  { id: 'ashgut', order: 4, name: 'Ashgut', title: 'Scorched Kiln Horror', level: 22, hp: 6200, entryFeeCr: 600, rematchFeeCr: 700, weakness: 'corrosive', resistance: 'fire', mechanics: ['Burning Ground attrition', 'Eruption'], signatureDrop: 'Salvage Rights Launcher', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[9].desc, rewardCr: 22 * 150, rewardXp: 22 * 50 },
  { id: 'mirage_duster', order: 5, name: 'The Mirage Duster', title: 'Phase-Shift Phantom', level: 28, hp: 9400, entryFeeCr: 1000, rematchFeeCr: 1200, weakness: 'shock', resistance: 'kinetic', mechanics: ['Phase Out (stagger/scanner pin)', 'Mirage Flurry'], signatureDrop: 'Borrowed Time Pistol', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[11].desc, rewardCr: 28 * 150, rewardXp: 28 * 50 },
  { id: 'rust_prophet', order: 6, name: 'The Rust Prophet', title: 'Scrapyard Preacher', level: 35, hp: 13800, entryFeeCr: 1500, rematchFeeCr: 1800, weakness: 'corrosive', resistance: 'shock', mechanics: ['Heavy Repair armor loop', "Prophet's Hammer"], signatureDrop: 'Vampiric Ledger SMG', signatureEffect: BOSS_ONLY_LEGENDARY_EFFECTS[13].desc, rewardCr: 35 * 150, rewardXp: 35 * 50 },
  { id: 'scrap_bishop', order: 7, name: 'Scrap Bishop', title: 'Labyrinth Prelate', level: 45, hp: 19200, entryFeeCr: 2500, rematchFeeCr: 3000, weakness: 'corrosive', resistance: 'fire', mechanics: ['Three-Phase Siege (Shield -> Armor -> Enrage)', 'Siege Barrage'], signatureDrop: 'Chain Lightning Beam', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[3].desc, rewardCr: 45 * 150, rewardXp: 45 * 50 },
  { id: 'spinneret_widow', order: 8, name: 'Widow-9, the Spinneret', title: 'ThrowTech Web-Yard', level: 50, hp: 26000, entryFeeCr: 3500, rematchFeeCr: 4200, weakness: 'fire', resistance: 'shock', mechanics: ['Spinneret Overclock (scales with TTK)', 'Web Nova'], signatureDrop: 'Hot Swapper SMG', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[2].desc, rewardCr: 50 * 150, rewardXp: 50 * 50 },
  { id: 'mnemosyne_mirror', order: 9, name: 'The Mnemosyne Mirror', title: 'Prismatek Refraction Hall', level: 55, hp: 34500, entryFeeCr: 5000, rematchFeeCr: 6000, weakness: 'kinetic', resistance: 'cryo', mechanics: ['Adaptive Plating (shifts resistance)', 'Refraction Burst'], signatureDrop: 'Phase Shifter Beam', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[1].desc, rewardCr: 55 * 150, rewardXp: 55 * 50 },
  { id: 'static_choir', order: 10, name: 'The Static Choir', title: 'Redline Broadcast Straight', level: 60, hp: 44000, entryFeeCr: 7000, rematchFeeCr: 8400, weakness: 'cryo', resistance: 'fire', mechanics: ['Harmonic Shroud (stagger trait check)', 'Feedback Wail'], signatureDrop: 'Cryo Stasis Beam', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[5].desc, rewardCr: 60 * 150, rewardXp: 60 * 50 },
  { id: 'verdant_maw', order: 11, name: 'The Verdant Maw', title: 'Ironwood Heartwood Grove', level: 65, hp: 56000, entryFeeCr: 9500, rematchFeeCr: 11500, weakness: 'fire', resistance: 'cryo', mechanics: ['Living Armor (corrosive counter)', 'The Maw Opens'], signatureDrop: 'Molten Core Sniper', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[4].desc, rewardCr: 65 * 150, rewardXp: 65 * 50 },
  { id: 'sister_null', order: 12, name: 'Sister Null, the Void Anchor', title: 'HelixWorks Void Lab', level: 70, hp: 71000, entryFeeCr: 13000, rematchFeeCr: 15500, weakness: 'void', resistance: 'kinetic', mechanics: ['Rift Anchor (status trait check)', 'Event Horizon'], signatureDrop: 'Void Bargain Pistol', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[6].desc, rewardCr: 70 * 150, rewardXp: 70 * 50 },
  { id: 'vaultkeeper_omega', order: 13, name: 'Vaultkeeper Omega', title: 'The First Cache Vault', level: 75, hp: 92000, entryFeeCr: 18000, rematchFeeCr: 21000, weakness: 'void', resistance: 'fire', mechanics: ['Final Overclock (scales with TTK)', 'Tri-elemental vault strike'], signatureDrop: 'Jackpot Vault SMG', signatureEffect: CACHE_FORGE_LEGENDARY_EFFECTS[7].desc, rewardCr: 75 * 150, rewardXp: 75 * 50 },
];

export interface ExtractSiteDef {
  id: string;
  name: string;
  level: number;
  passSec: number; // 10-min passes = 600s
  gearFactorReq: number;
  essenceYield: string;
  deepWarning: string;
}

/** Chef canonical extraction runs directly in the 7 roaming areas (OD-6, MECHANICS.md §17). */
export const EXTRACT_SITES: ExtractSiteDef[] = ROAM_AREAS.map((area, idx) => ({
  id: area.id,
  name: area.name,
  level: area.level,
  passSec: 600,
  gearFactorReq: 100 + idx * 140,
  essenceYield: `${MANUFACTURERS[area.manufacturerBias].name} Materials & Essences`,
  deepWarning: 'Deep Delve (Area Mastery 5+, verified accounts) pays 1.5x (288 draws/hr) if Gear Factor >= 0.80.',
}));

export interface RecipeMaterialReq {
  stackId: string;
  name: string;
  qty: number;
}

/** Chef canonical material keys (OD-10, chef/server/writes/memory.ts:279). */
export const CHEF_MATERIAL_KEYS = [
  'Scrap',
  'BallisticParts',
  'ReactiveComponents',
  'TechFragments',
  'VoidDust',
  'Siltglass',
  'NitrocellGel',
  'HeartwoodResin',
  'ForgeheartIngots',
  'PrismShards',
  'MagnetiteCores',
  'MycoSteelFiber',
  'RefinedAlloy',
  'TemperedParts',
  'StabilizedCells',
  'WovenCircuits',
  'CondensedVoid',
  'CompositePlating',
  'CircuitLattice',
  'Voidweave',
  'Chromaweave',
] as const;

export type ChefMaterialKey = (typeof CHEF_MATERIAL_KEYS)[number];

export interface UpgradeMaterialDef {
  id: string;
  name: string;
  shortName: string;
  accent: string;
  recipeId: string;
  sourceHint: string;
  valueCr: number;
}

/** Primary display materials aligned to Chef's canonical materials registry (OD-10). */
export const UPGRADE_MATERIALS: UpgradeMaterialDef[] = [
  { id: 'BallisticParts', name: 'Ballistic Parts', shortName: 'Ballistic', accent: '#d8ccb8', recipeId: 'recipe_refine_tempered_parts', sourceHint: 'Dustwaste / Redline / Ironwood & Salvage', valueCr: 110 },
  { id: 'ReactiveComponents', name: 'Reactive Components', shortName: 'Reactive', accent: '#ffa01f', recipeId: 'recipe_refine_stabilized_cells', sourceHint: 'BlastForge Yards / ThrowTech Dumpnet & Salvage', valueCr: 130 },
  { id: 'TechFragments', name: 'Tech Fragments', shortName: 'Tech Frag', accent: '#3fd6e8', recipeId: 'recipe_refine_woven_circuits', sourceHint: 'Prismatek Reactor / HelixWorks Labyrinth & Salvage', valueCr: 150 },
  { id: 'VoidDust', name: 'Void Dust', shortName: 'Void Dust', accent: '#c084fc', recipeId: 'recipe_refine_condensed_void', sourceHint: 'HelixWorks Labyrinth & Extraction Passes', valueCr: 180 },
  { id: 'Chromaweave', name: 'Chromaweave', shortName: 'Chroma', accent: '#ffd21f', recipeId: 'recipe_tint_chromaweave', sourceHint: 'Extraction Passes & Workshop Synthesis', valueCr: 280 },
];

export interface RecipeDef {
  id: string;
  name: string;
  category: 'Consumables' | 'Vehicle' | 'Refining' | 'Frames' | 'Relics' | 'Batch' | 'Standing' | 'Cosmetics' | 'Tint';
  scrapCost: number;
  crCost: number;
  essenceCost?: number;
  materialReq?: RecipeMaterialReq;
  secPerUnit: number;
  baseQuality: number;
  unlockLevel: number;
  resultKind: 'gear' | 'stack' | 'skin' | 'tint';
  resultSlot?: GearSlot;
  resultStackId?: string;
  resultSkinId?: string;
  materialSources: string[];
  desc: string;
}

// 90 recipes total (OD-10):
// 31 Consumables, 5 Vehicle, 9 Refining, 5 Gear Frames, 4 Craft Relics, 3 Batch, 6 Standing, 26 Retired Cosmetic Parts, 1 Tint = 90!
// Canonical recipe IDs, Scrap costs, and real crafting durations (seconds) from src/constants/craftingRecipes.ts & src/content/crafting.ts.
const CONSUMABLE_SPECS: Array<[string, string, string, number, number, string, RecipeMaterialReq?]> = [
  ['recipe_ammo_pack', 'Ammo Pack', 'AmmoPack', 25, 600, '+10s uninterrupted fire (10m Roam Window)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 6 }],
  ['recipe_medkit', 'Med Kit', 'MedKit', 40, 720, '+150 HP survival check (Auto <50% HP)', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 8 }],
  ['recipe_shieldcell', 'Shield Cell', 'ShieldCell', 100, 900, '+100 Shield HP + recharge (Auto <25% Shield)', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 12 }],
  ['recipe_overcharge', 'Overcharge Stim', 'OverchargeStim', 125, 1800, '+12% DPS burst (Mid-Fight)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 15 }],
  ['recipe_ap_ammo', 'Armor-Piercing Ammo', 'ArmorPiercingAmmo', 75, 900, '+10s fire, +25% armor break', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['recipe_fire_ammo', 'Incendiary Ammo', 'IncendiaryAmmo', 75, 1080, '+10s fire, +8% DPS (burn DoT)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_shock_ammo', 'Shock Ammo', 'ShockAmmo', 75, 1080, '+10s fire, +30% shield break', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_corrosive_ammo', 'Corrosive Ammo', 'CorrosiveAmmo', 75, 1080, '+10s fire, +25% armor break', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_cryo_ammo', 'Cryo Ammo', 'CryoAmmo', 75, 1080, '+10s fire, +15% survival (slow)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_void_ammo', 'Void Ammo', 'VoidAmmo', 100, 1500, '+10s fire, +20% DPS, -5% self shield', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['recipe_ordnance', 'Ordnance Charge', 'OrdnanceCharge', 60, 720, '+1 grenade use (shield/armor break)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['recipe_targetpainter', 'Target Painter', 'TargetPainter', 100, 1200, '+15% DPS (+20% crit) Pre-Fight', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['recipe_medkit_refined', 'Refined Med Kit', 'MedKitRefined', 125, 1500, '+300 HP survival check (Emergency)', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 15 }],
  ['recipe_luck', 'Luck Booster', 'LuckBooster', 75, 900, '+25% extra loot on boss win', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 8 }],
  ['recipe_scanner', 'Boss Scanner', 'BossScanner', 100, 1200, 'Boss intel & mechanic support (Pre-Fight)', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 12 }],
  ['recipe_insurance', 'Insurance Token', 'InsuranceToken', 200, 2100, '-50% boss death fee (Passive)', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 15 }],
  ['recipe_dataskimmer', 'Data Skimmer', 'DataSkimmer', 125, 2400, '25% chance to duplicate one loot drop on win', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 15 }],
  ['recipe_jammer', 'Jammer', 'Jammer', 100, 1500, 'Cancels boss enrage/phase mechanic', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 10 }],
  ['recipe_nanoswarm', 'Nano Swarm', 'NanoSwarm', 200, 2400, 'Repairs 250 shield over 10s (Emergency)', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 20 }],
  ['recipe_adrenaline', 'Adrenaline Shot', 'AdrenalineShot', 300, 3600, '1.25x survival multiplier (Emergency)', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 25 }],
  ['recipe_high_capacity_ammo_pack', 'High-Capacity Ammo Pack', 'HighCapacityAmmoPack', 90, 1080, '20m roaming ammo coverage window', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 12 }],
  ['recipe_emp_charge', 'EMP Charge', 'EMPCharge', 90, 1320, 'High-output Shock ordnance burst', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_corrosive_charge', 'Corrosive Charge', 'CorrosiveCharge', 90, 1320, 'Armor-stripping Corrosive ordnance', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_phaseshift', 'Phase Shift Grenade', 'PhaseShiftGrenade', 250, 2100, '+50% armor break (ignores armor 5s)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 15 }],
  ['recipe_magnetized', 'Magnetized Payload', 'MagnetizedPayload', 75, 1320, '+2 free ordnance uses (Pre-Fight)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['recipe_signal_scrambler', 'Signal Scrambler', 'SignalScrambler', 75, 1200, 'Disrupts enemy targeting telemetry', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 10 }],
  ['recipe_loot_beacon', 'Loot Beacon', 'LootBeacon', 100, 1800, 'Boosts roaming loot signal density', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 14 }],
  ['recipe_salvage_contract', 'Salvage Contract', 'SalvageContract', 60, 960, 'Boosts roaming scrap yield', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 8 }],
  ['recipe_workshop_rush_ticket', 'Workshop Rush Ticket', 'WorkshopRushTicket', 90, 1440, 'Accelerates active workshop bench job', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 12 }],
  ['recipe_elemental_coating', 'Elemental Coating', 'ElementalCoating', 75, 1200, 'Vendor-excluded elemental boost', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 8 }],
  ['recipe_overclock_serum', 'Overclock Serum', 'OverclockSerum', 30, 1200, 'Vendor-excluded high-output combat serum', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 2 }],
];

const VEHICLE_RECIPE_SPECS: Array<[string, string, string, number, number, number, string, RecipeMaterialReq?]> = [
  ['recipe_fuel_cell', 'Fuel Cell', 'FuelCell', 15, 0, 900, 'Loads 100 x quality units into profile vehicle fuel tank', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 4 }],
  ['recipe_patch_kit', 'Patch Kit', 'PatchKit', 15, 0, 720, 'Restores 30 vehicle condition (timed repair bench job)', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 4 }],
  ['recipe_field_patch_kit', 'Field Patch Kit', 'FieldPatchKit', 30, 0, 1500, 'Restores 45 vehicle condition (timed repair bench job)', { stackId: 'RefinedAlloy', name: 'Refined Alloy', qty: 2 }],
  ['recipe_master_patch_kit', 'Master Patch Kit', 'MasterPatchKit', 50, 0, 2700, 'Restores 80 vehicle condition (timed repair bench job)', { stackId: 'CompositePlating', name: 'Composite Plating', qty: 1 }],
  ['recipe_calibration_core', 'Calibration Core', 'CalibrationCore', 40, 0, 2400, '2,500 Shield Tech points at 100% quality (timed bench job)', { stackId: 'WovenCircuits', name: 'Woven Circuits', qty: 2 }],
];

const REFINING_SPECS: Array<[string, string, string, number, number, number, string, RecipeMaterialReq?]> = [
  ['refine_refined_alloy', 'Refined Alloy', 'RefinedAlloy', 10, 0, 1200, 'Refined alloy from base Scrap (10 Scrap → ~8 Alloy)'],
  ['refine_tempered_parts', 'Tempered Parts', 'TemperedParts', 0, 0, 1200, 'Refined Ballistic Parts for frames', { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 10 }],
  ['refine_stabilized_cells', 'Stabilized Cells', 'StabilizedCells', 0, 0, 1200, 'Refined Reactive Components for ordnance & shields', { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 10 }],
  ['refine_woven_circuits', 'Woven Circuits', 'WovenCircuits', 0, 0, 1200, 'Refined Tech Fragments for precision rigs', { stackId: 'TechFragments', name: 'Tech Fragments', qty: 10 }],
  ['refine_condensed_void', 'Condensed Void', 'CondensedVoid', 0, 0, 1500, 'Refined Void Dust for endgame frames', { stackId: 'VoidDust', name: 'Void Dust', qty: 10 }],
  ['refine_composite_plating', 'Composite Plating', 'CompositePlating', 0, 0, 2700, 'Composite hull plating for heavy frames', { stackId: 'RefinedAlloy', name: 'Refined Alloy', qty: 4 }],
  ['refine_circuit_lattice', 'Circuit Lattice', 'CircuitLattice', 0, 0, 2700, 'Composite circuit matrix for high-tier gear', { stackId: 'WovenCircuits', name: 'Woven Circuits', qty: 4 }],
  ['refine_voidweave', 'Voidweave', 'Voidweave', 0, 0, 2700, 'Composite void-aligned weave', { stackId: 'CondensedVoid', name: 'Condensed Void', qty: 2 }],
  ['refine_chromaweave', 'Chromaweave', 'Chromaweave', 0, 0, 1800, 'Refined Chromaweave thread for Wardrobe tint palettes', { stackId: 'MycoSteelFiber', name: 'Myco-Steel Fiber', qty: 2 }],
];

/** Chef Gear Frame durations: Common/Uncommon 90m (5400s), Rare 150m (9000s), Epic 240m (14400s) (OD-10, content/crafting.ts). */
const FRAME_SPECS: Array<[string, string, GearSlot, number, number, number, RecipeMaterialReq]> = [
  ['frame_weapon', 'Weapon Frame (90m)', 'primary', 35, 220, 5400, { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 2 }],
  ['frame_shield', 'Shield Frame (90m)', 'shield', 44, 320, 5400, { stackId: 'VoidDust', name: 'Void Dust', qty: 2 }],
  ['frame_class_mod', 'Class Mod Frame (150m Rare)', 'classMod', 42, 300, 9000, { stackId: 'TechFragments', name: 'Tech Fragments', qty: 2 }],
  ['frame_relic', 'Relic Frame (150m Rare)', 'relic', 55, 440, 9000, { stackId: 'VoidDust', name: 'Void Dust', qty: 2 }],
  ['frame_ordnance', 'Ordnance Frame (240m Epic)', 'ordnance', 38, 260, 14400, { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 3 }],
];

/** Chef 4 Craft Relics (max 1 unit/job, content/crafting.ts). */
const RELIC_SPECS: Array<[string, string, number, number, number, string]> = [
  ['tool_precision_calipers', 'Precision Calipers', 48, 380, 3600, 'Craft Relic: x1.08 craft quality (max 1 unit/job)'],
  ['tool_servo_bench_rig', 'Servo Bench Rig', 54, 450, 3600, 'Craft Relic: x0.85 craft durations (max 1 unit/job)'],
  ['tool_reclaimer_head', 'Reclaimer Head', 58, 520, 3600, 'Craft Relic: +5 refine yield / 10% bonus unit (max 1 unit/job)'],
  ['relic_prime_laboratory', 'Prime Laboratory', 64, 640, 14400, 'Craft Relic: x1.10 craft quality / +5 min (max 1 unit/job)'],
];

const BATCH_SPECS: Array<[string, string, string, number, number, number, string]> = [
  ['recipe_shield_cell_batch', 'Shield Cell ×3 (Batch)', 'ShieldCell', 250, 360, 1980, 'Bulk-forges 3 Shield Cells (Production Systems)'],
  ['recipe_patch_kit_batch', 'Patch Kit ×3 (Batch)', 'PatchKit', 25, 410, 1584, 'Bulk-forges 3 Patch Kits (Production Systems)'],
  ['recipe_ordnance_batch', 'Ordnance Charge ×3 (Batch)', 'OrdnanceCharge', 150, 630, 1584, 'Bulk-forges 3 Ordnance Charges (Production Systems)'],
];

const STANDING_SPECS: Array<[string, string, ManufacturerId, number, number, RecipeMaterialReq]> = [
  ['recipe_redline_standing', 'Redline Tonic', 'redline', 40, 320, { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 1 }],
  ['recipe_ironwood_standing', 'Heartwood Sight Oil', 'ironwood', 40, 320, { stackId: 'BallisticParts', name: 'Ballistic Parts', qty: 1 }],
  ['recipe_blastforge_standing', 'Forgeheart Charge', 'blastforge', 40, 320, { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 1 }],
  ['recipe_prismatek_standing', 'Prism Coating', 'prismatek', 45, 360, { stackId: 'TechFragments', name: 'Tech Fragments', qty: 1 }],
  ['recipe_throwtech_standing', 'ThrowTech Decoy Kit', 'throwtech', 40, 320, { stackId: 'ReactiveComponents', name: 'Reactive Components', qty: 1 }],
  ['recipe_helixworks_standing', 'Helix Calibration Kit', 'helixworks', 45, 360, { stackId: 'VoidDust', name: 'Void Dust', qty: 2 }],
];

const RETIRED_COSMETIC_NAMES = [
  'Retired Rivet Pauldron', 'Retired Duster Collar', 'Retired Weld Visor', 'Retired Kiln Gauntlet',
  'Retired Slag Boots', 'Retired Crane Harness', 'Retired Optic Monocle', 'Retired Bore Headlamp',
  'Retired Foundry Apron', 'Retired Copper Buckle', 'Retired Alloy Greaves', 'Retired Vent Mask',
  'Retired Spark Cloak', 'Retired Piston Bracer', 'Retired Coil Backpack', 'Retired Trench Satchel',
  'Retired Gasket Hood', 'Retired Cinder Scarf', 'Retired Magnet Belt', 'Retired Chassis Plate',
  'Retired Rift Goggles', 'Retired Signal Antenna', 'Retired Ironjaw Crest', 'Retired Vault Lapel',
  'Retired Soot Poncho', 'Retired Brass Holster',
];

export const CRAFT_RECIPES: RecipeDef[] = [
  // 31 Consumables (real Chef durations & costs per OD-10)
  ...CONSUMABLE_SPECS.map(([id, name, stackId, scrapCost, secPerUnit, desc, materialReq]) => ({
    id,
    name,
    category: 'Consumables' as const,
    scrapCost,
    crCost: 0,
    materialReq,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 1,
    resultKind: 'stack' as const,
    resultStackId: stackId,
    materialSources: ['Any scrap source', 'Marla Quill Vendor'],
    desc,
  })),
  // 5 Vehicle
  ...VEHICLE_RECIPE_SPECS.map(([id, name, stackId, scrapCost, crCost, secPerUnit, desc, materialReq]) => ({
    id,
    name,
    category: 'Vehicle' as const,
    scrapCost,
    crCost,
    materialReq,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 1,
    resultKind: 'stack' as const,
    resultStackId: stackId,
    materialSources: ['Scrap yard salvage', 'Refining Bench'],
    desc,
  })),
  // 9 Refining
  ...REFINING_SPECS.map(([id, name, stackId, scrapCost, crCost, secPerUnit, desc, materialReq]) => ({
    id,
    name,
    category: 'Refining' as const,
    scrapCost,
    crCost,
    materialReq,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 1,
    resultKind: 'stack' as const,
    resultStackId: stackId,
    materialSources: ['Extraction Passes', 'Roaming Salvage'],
    desc,
  })),
  // 5 Gear Frames (90m / 150m / 240m per OD-10)
  ...FRAME_SPECS.map(([id, name, slot, scrapCost, crCost, secPerUnit, materialReq], idx) => ({
    id,
    name,
    category: 'Frames' as const,
    scrapCost,
    crCost,
    materialReq,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 1 + idx * 2,
    resultKind: 'gear' as const,
    resultSlot: slot,
    materialSources: ['Roam salvage', `Material: ${materialReq.name}`],
    desc: `Forges a standardized ${slot} gear piece (capped at Epic; Epic requires Gear Mastery 10).`,
  })),
  // 4 Craft Relics (max 1 unit/job)
  ...RELIC_SPECS.map(([id, name, scrapCost, crCost, secPerUnit, desc], idx) => ({
    id,
    name,
    category: 'Relics' as const,
    scrapCost,
    crCost,
    essenceCost: 1 + idx,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 3 + idx * 4,
    resultKind: 'gear' as const,
    resultSlot: 'relic' as const,
    materialSources: ['Extraction Essences', 'Foundry Scrap'],
    desc,
  })),
  // 3 Batch
  ...BATCH_SPECS.map(([id, name, stackId, scrapCost, crCost, secPerUnit, desc], idx) => ({
    id,
    name,
    category: 'Batch' as const,
    scrapCost,
    crCost,
    secPerUnit,
    baseQuality: 100,
    unlockLevel: 2 + idx * 2,
    resultKind: 'stack' as const,
    resultStackId: stackId,
    materialSources: ['Bulk Scrap', 'Credits'],
    desc,
  })),
  // 6 Standing
  ...STANDING_SPECS.map(([id, name, maker, scrapCost, crCost, materialReq], idx) => ({
    id,
    name,
    category: 'Standing' as const,
    scrapCost,
    crCost,
    materialReq,
    secPerUnit: 1500,
    baseQuality: 100,
    unlockLevel: 2 + idx,
    resultKind: 'gear' as const,
    resultSlot: 'classMod' as const,
    materialSources: [`${MANUFACTURERS[maker].name} Rep Desk`, `Material: ${materialReq.name}`],
    desc: `Manufacturer standing order for ${MANUFACTURERS[maker].name}.`,
  })),
  // 26 Retired Cosmetic Parts (delisted in Chef — no new crafts)
  ...RETIRED_COSMETIC_NAMES.map((name, idx) => ({
    id: `recipe_retired_cos_${idx + 1}`,
    name,
    category: 'Cosmetics' as const,
    scrapCost: 35,
    crCost: 350,
    essenceCost: 1,
    secPerUnit: 180,
    baseQuality: 100,
    unlockLevel: 3,
    resultKind: 'skin' as const,
    resultSkinId: 'skin_crafted_forgeplate',
    materialSources: ['Legacy Archive Blueprints (Retired)'],
    desc: 'Retired cosmetic part blueprint (zero combat stats; delisted in Chef).',
  })),
  // 1 Tint
  {
    id: 'tint_craft',
    name: 'Tint a Part',
    category: 'Tint',
    scrapCost: 25,
    crCost: 0,
    secPerUnit: 300,
    baseQuality: 100,
    unlockLevel: 1,
    resultKind: 'tint',
    resultStackId: 'Chromaweave',
    materialSources: ['Extraction Passes', 'Workshop Refining'],
    desc: 'Applies a Wardrobe tint palette (Chromaweave priced per palette; 5m).',
  },
];

// 44 Consumable types in catalog
export const CONSUMABLE_CATALOG: Array<{ id: string; name: string; effect: string; beltRole: 'pre' | 'mid' | 'emergency'; coverageWindowSec?: number; durationSec?: number; valueCr: number }> = [
  ...CONSUMABLE_SPECS.map(([, name, id, , cr, effect], i) => ({
    id,
    name,
    effect,
    beltRole: (i === 1 || i === 12 || i === 18 || i === 19 ? 'emergency' : i === 2 ? 'mid' : 'pre') as 'pre' | 'mid' | 'emergency',
    coverageWindowSec: i === 0 ? 600 : i === 20 ? 1200 : undefined,
    durationSec: i === 0 ? 600 : i === 20 ? 1200 : 300,
    valueCr: cr * 2,
  })),
  // 13 additional vehicle/utility/drop consumables -> 31 + 13 = 44 total consumable types
  { id: 'GenericFuelCell', name: 'Generic Fuel Cell', effect: '+100 Vehicle Fuel (profile tank)', beltRole: 'pre', valueCr: 40 },
  { id: 'FuelCell', name: 'Fuel Cell', effect: '+100 x quality Vehicle Fuel (crafted)', beltRole: 'pre', valueCr: 90 },
  { id: 'PatchKit', name: 'Patch Kit', effect: 'Restores 30 vehicle condition (timed repair job)', beltRole: 'pre', valueCr: 150 },
  { id: 'PatchKitRefined', name: 'Refined Patch Kit', effect: 'Restores 45 vehicle condition (timed repair job)', beltRole: 'pre', valueCr: 210 },
  { id: 'PatchKitHeavy', name: 'Heavy Patch Kit', effect: 'Restores 80 vehicle condition (timed repair job)', beltRole: 'pre', valueCr: 290 },
  { id: 'CalibrationCore', name: 'Calibration Core', effect: '2,500 Shield Tech points at 100% quality', beltRole: 'pre', valueCr: 380 },
  { id: 'RedlineTracerPack', name: 'Redline Tracer Pack', effect: '+14% Crit Chance (10m)', beltRole: 'pre', durationSec: 600, valueCr: 230 },
  { id: 'IronwoodHeavyPrimer', name: 'Ironwood Heavy Primer', effect: '+20% Shotgun DMG (10m)', beltRole: 'pre', durationSec: 600, valueCr: 235 },
  { id: 'BlastForgeFuseBox', name: 'BlastForge Fuse Box', effect: '+22% Launcher Splash (10m)', beltRole: 'pre', durationSec: 600, valueCr: 250 },
  { id: 'PrismatekLensPolish', name: 'Prismatek Lens Polish', effect: '+20% Beam Focus (10m)', beltRole: 'pre', durationSec: 600, valueCr: 255 },
  { id: 'ThrowTechAcidSpray', name: 'ThrowTech Acid Spray', effect: '+20% Corrosive DoT (10m)', beltRole: 'pre', durationSec: 600, valueCr: 225 },
  { id: 'HelixWorksVoidLens', name: 'HelixWorks Void Lens', effect: '+24% Void Strike (10m)', beltRole: 'pre', durationSec: 600, valueCr: 290 },
  { id: 'EndlessStaminaRation', name: 'Endless Stamina Ration', effect: '+10% Endless Escrow (10m)', beltRole: 'pre', durationSec: 600, valueCr: 310 },
];

export type SkillNodeKind = 'minor' | 'major' | 'keystone';
export type SkillBranchId = 'left' | 'center' | 'right';
export type SkillTier = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface SkillNodeEffects {
  dpsPct?: number;
  critChance?: number;
  critMultPct?: number;
  maxHp?: number;
  hpPct?: number;
  maxShield?: number;
  shieldPct?: number;
  mitigationPct?: number;
  armor?: number;
  bossDmgPct?: number;
  lootLuck?: number;
  scrapPct?: number;
  creditPct?: number;
  benchSpeedPct?: number;
  offlineHours?: number;
  actionChargePct?: number;
  allStatsPct?: number;
  overkillPct?: number;
  executePct?: number;
  ambushChancePct?: number;
}

export interface SkillNodeDef {
  id: string;
  tier: SkillTier;
  branch: SkillBranchId;
  kind: SkillNodeKind;
  icon: string;
  synergyTags: string[];
  parentIds: string[];
  requiresPts: number;
  pointCost: 1 | 3 | 5;
  isMajor?: boolean;
  isKeystone?: boolean;
  name: string;
  maxRank: number;
  desc: string;
  statPerRank: string;
  effects: SkillNodeEffects;
}

export interface SkillBranchMeta {
  name: string;
  subtitle: string;
  accent: string;
  icon: string;
}

export const SKILL_TIER_LABELS: Record<SkillTier, { label: string; reqPts: number; badge: string }> = {
  1: { label: 'Tier I · Foundation', reqPts: 0, badge: '0pt' },
  2: { label: 'Tier II · Core Rig', reqPts: 5, badge: '5pt' },
  3: { label: 'Tier III · Escalation', reqPts: 12, badge: '12pt' },
  4: { label: 'Tier IV · Specialization', reqPts: 20, badge: '20pt' },
  5: { label: 'Tier V · Majors', reqPts: 30, badge: '30pt' },
  6: { label: 'Tier VI · Mastery', reqPts: 42, badge: '42pt' },
  7: { label: 'Tier VII · Keystone', reqPts: 55, badge: '55pt' },
};

export const HUNTER_BRANCH_META: Record<HunterId, Record<SkillBranchId, SkillBranchMeta>> = {
  vesper: {
    left: { name: 'Quickdraw', subtitle: 'Weapon & Speed', accent: '#ff7043', icon: 'weapon' },
    center: { name: 'Precision', subtitle: 'Crit & Weakspot', accent: '#ffd21f', icon: 'crosshair' },
    right: { name: 'Elemental', subtitle: 'Status & Shield', accent: '#3fd6e8', icon: 'bolt' },
  },
  silas: {
    left: { name: 'Ordnance', subtitle: 'Explosive & Break', accent: '#ff7043', icon: 'ordnance' },
    center: { name: 'Breacher', subtitle: 'Armor & Stagger', accent: '#3fd6e8', icon: 'shield' },
    right: { name: 'Payload', subtitle: 'Heavy Burst', accent: '#ffd21f', icon: 'flame' },
  },
  josie: {
    left: { name: 'Prospector', subtitle: 'Loot & Caches', accent: '#5fd95f', icon: 'crate' },
    center: { name: 'Nomad', subtitle: 'Offline & Efficiency', accent: '#3fd6e8', icon: 'clock' },
    right: { name: 'Salvager', subtitle: 'Scrap & Market', accent: '#ffd21f', icon: 'scrap' },
  },
  doc: {
    left: { name: 'Artificer', subtitle: 'Craft & Quality', accent: '#ffa01f', icon: 'wrench' },
    center: { name: 'Mechanic', subtitle: 'Repair & Fleet', accent: '#3fd6e8', icon: 'shield' },
    right: { name: 'Broker', subtitle: 'Trade & Buyback', accent: '#c084fc', icon: 'credits' },
  },
};

type RawNodeSpec = {
  id: string;
  tier: SkillTier;
  branch: SkillBranchId;
  kind: SkillNodeKind;
  icon: string;
  tags: string[];
  parents?: string[];
  req: number;
  cost: 1 | 3 | 5;
  max: number;
  name: string;
  desc: string;
  stat: string;
  effects: SkillNodeEffects;
};

function buildTree(specs: RawNodeSpec[]): SkillNodeDef[] {
  return specs.map((s) => ({
    id: s.id,
    tier: s.tier,
    branch: s.branch,
    kind: s.kind,
    icon: s.icon,
    synergyTags: s.tags,
    parentIds: s.parents ?? [],
    requiresPts: s.req,
    pointCost: s.cost,
    isMajor: s.kind === 'major',
    isKeystone: s.kind === 'keystone',
    name: s.name,
    maxRank: s.max,
    desc: s.desc,
    statPerRank: s.stat,
    effects: s.effects,
  }));
}

/**
 * Chef canonical 88-node skill trees (OD-2, constants/skillTrees.ts):
 * 4 trees x 22 nodes = 88 nodes total; 406 total points (vesper 100, silas 102, josie 102, doc 102).
 * Costs strictly 1 (small) / 3 (major) / 5 (keystone).
 * Budget = level - 1 per hunter (99 at Lv.100).
 */
export const HUNTER_SKILL_TREES: Record<HunterId, SkillNodeDef[]> = {
  vesper: buildTree([
    // Tier 1 (3 small)
    { id: 'gs_dmg_1', tier: 1, branch: 'left', kind: 'minor', icon: 'weapon', tags: ['DPS'], req: 0, cost: 1, max: 5, name: 'Calibrated Iron', desc: '+5% Weapon Damage.', stat: '+5% Weapon DMG', effects: { dpsPct: 3 } },
    { id: 'gs_crit_1', tier: 1, branch: 'center', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], req: 0, cost: 1, max: 5, name: 'Steady Hand', desc: '+3% Crit Chance.', stat: '+3% Crit Chance', effects: { critChance: 1.5 } },
    { id: 'gs_speed_1', tier: 1, branch: 'right', kind: 'minor', icon: 'bolt', tags: ['SPEED'], req: 0, cost: 1, max: 5, name: 'Quick Cycle', desc: '+8% Attack Speed.', stat: '+8% Attack Speed', effects: { dpsPct: 2.5 } },
    // Tier 2 (3 small)
    { id: 'gs_critdmg_1', tier: 2, branch: 'left', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['gs_dmg_1'], req: 5, cost: 1, max: 5, name: 'Terminal Ballistics', desc: '+10% Crit Damage.', stat: '+10% Crit DMG', effects: { critMultPct: 4 } },
    { id: 'gs_boss_1', tier: 2, branch: 'center', kind: 'minor', icon: 'skull', tags: ['BOSS'], parents: ['gs_crit_1'], req: 5, cost: 1, max: 5, name: 'Target Priority', desc: '+10% Boss Damage.', stat: '+10% Boss DMG', effects: { bossDmgPct: 3 } },
    { id: 'gs_status_1', tier: 2, branch: 'right', kind: 'minor', icon: 'flame', tags: ['STATUS'], parents: ['gs_speed_1'], req: 5, cost: 1, max: 5, name: 'Procedural Loads', desc: '+5% Status Chance.', stat: '+5% Status Chance', effects: { dpsPct: 2 } },
    // Tier 3 (3 small)
    { id: 'gs_shield_1', tier: 3, branch: 'left', kind: 'minor', icon: 'bolt', tags: ['SHIELD'], parents: ['gs_critdmg_1'], req: 12, cost: 1, max: 5, name: 'Shield Breach', desc: '+5% Shield Damage.', stat: '+5% Shield DMG', effects: { dpsPct: 2.5 } },
    { id: 'gs_dmg_2', tier: 3, branch: 'center', kind: 'minor', icon: 'weapon', tags: ['DPS'], parents: ['gs_boss_1'], req: 12, cost: 1, max: 5, name: 'Heavy Slugs', desc: '+5% Weapon Damage.', stat: '+5% Weapon DMG', effects: { dpsPct: 3.5 } },
    { id: 'gs_crit_2', tier: 3, branch: 'right', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['gs_status_1'], req: 12, cost: 1, max: 5, name: 'Weakspot Training', desc: '+3% Crit Chance.', stat: '+3% Crit Chance', effects: { critChance: 1.5 } },
    // Tier 4 (3 small)
    { id: 'gs_speed_2', tier: 4, branch: 'left', kind: 'minor', icon: 'bolt', tags: ['SPEED'], parents: ['gs_shield_1'], req: 20, cost: 1, max: 5, name: 'Rapid Servos', desc: '+8% Attack Speed.', stat: '+8% Attack Speed', effects: { dpsPct: 3 } },
    { id: 'gs_critdmg_2', tier: 4, branch: 'center', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['gs_dmg_2'], req: 20, cost: 1, max: 5, name: 'Overpenetration', desc: '+10% Crit Damage.', stat: '+10% Crit DMG', effects: { critMultPct: 5 } },
    { id: 'gs_boss_2', tier: 4, branch: 'right', kind: 'minor', icon: 'skull', tags: ['BOSS'], parents: ['gs_crit_2'], req: 20, cost: 1, max: 5, name: 'High-Value Execution', desc: '+10% Boss Damage.', stat: '+10% Boss DMG', effects: { bossDmgPct: 3.5 } },
    // Tier 5 (4 Majors — cost 3)
    { id: 'gs_major_1', tier: 5, branch: 'left', kind: 'major', icon: 'crosshair', tags: ['MAJOR', 'BOSS'], parents: ['gs_speed_2'], req: 30, cost: 3, max: 1, name: 'Focus Fire', desc: 'Major: +15% Boss Damage when using Sniper or Pistol.', stat: '+15% Boss DMG (Sniper/Pistol)', effects: { bossDmgPct: 15 } },
    { id: 'gs_major_2', tier: 5, branch: 'left', kind: 'major', icon: 'bolt', tags: ['MAJOR', 'SPEED'], parents: ['gs_speed_2'], req: 30, cost: 3, max: 1, name: 'Speedloader', desc: 'Major: +20% Attack Speed for the first 10 seconds of a boss fight.', stat: '+20% Attack Speed (first 10s)', effects: { dpsPct: 10 } },
    { id: 'gs_major_3', tier: 5, branch: 'center', kind: 'major', icon: 'star', tags: ['MAJOR', 'CRIT'], parents: ['gs_critdmg_2'], req: 30, cost: 3, max: 1, name: 'Weakspot Analysis', desc: 'Major: +25% Crit Damage against bosses below 50% HP.', stat: '+25% Crit DMG (<50% Boss HP)', effects: { critMultPct: 25, executePct: 5 } },
    { id: 'gs_major_4', tier: 5, branch: 'right', kind: 'major', icon: 'flame', tags: ['MAJOR', 'ELEMENT'], parents: ['gs_boss_2'], req: 30, cost: 3, max: 1, name: 'Elemental Overclock', desc: 'Major: A weapon matching the boss\'s weakness grants +10% damage.', stat: '+10% Weakness Match DMG', effects: { dpsPct: 10 } },
    // Tier 6 (4 small + 1 growth Major — Long Hunt branch)
    { id: 'gs_status_2', tier: 6, branch: 'left', kind: 'minor', icon: 'flame', tags: ['STATUS'], parents: ['gs_major_1', 'gs_major_2'], req: 42, cost: 1, max: 5, name: 'Tracer Loads', desc: '+5% Status Chance.', stat: '+5% Status Chance', effects: { dpsPct: 2.5 } },
    { id: 'gs_shield_2', tier: 6, branch: 'center', kind: 'minor', icon: 'bolt', tags: ['SHIELD'], parents: ['gs_major_3'], req: 42, cost: 1, max: 5, name: 'Breaching Loads', desc: '+5% Shield Damage.', stat: '+5% Shield DMG', effects: { dpsPct: 3 } },
    { id: 'gs_speed_3', tier: 6, branch: 'right', kind: 'minor', icon: 'bolt', tags: ['SPEED'], parents: ['gs_major_4'], req: 42, cost: 1, max: 5, name: 'Fast Hands', desc: '+8% Attack Speed.', stat: '+8% Attack Speed', effects: { dpsPct: 4 } },
    { id: 'gs_speed_4', tier: 6, branch: 'center', kind: 'minor', icon: 'bolt', tags: ['SPEED'], parents: ['gs_major_3'], req: 42, cost: 1, max: 5, name: 'Hair Trigger', desc: '+8% Attack Speed.', stat: '+8% Attack Speed', effects: { critChance: 2 } },
    { id: 'gs_major_5', tier: 6, branch: 'right', kind: 'major', icon: 'star', tags: ['MAJOR', 'STATUS'], parents: ['gs_major_4'], req: 42, cost: 3, max: 1, name: 'The Long Hunt', desc: 'Major: +15% Shield Damage and +10% Status Chance — the roaming hunter\'s edge.', stat: '+15% Shield DMG · +10% Status', effects: { bossDmgPct: 4, dpsPct: 6 } },
    // Tier 7 (1 Keystone — cost 5)
    { id: 'gs_keystone', tier: 7, branch: 'center', kind: 'keystone', icon: 'crown', tags: ['KEYSTONE', 'CRIT'], parents: ['gs_status_2', 'gs_shield_2', 'gs_speed_3', 'gs_speed_4', 'gs_major_5'], req: 55, cost: 5, max: 1, name: 'Death by a Thousand Cuts', desc: 'Keystone: Crits grant +25% DPS check; >50% crit chance grants +10% boss damage.', stat: '+25% Crit DPS Check · +10% Boss DMG (>50% Crit)', effects: { dpsPct: 20, critMultPct: 25, bossDmgPct: 10 } },
  ]),

  silas: buildTree([
    // Tier 1 (3 small)
    { id: 'demo_ord_1', tier: 1, branch: 'left', kind: 'minor', icon: 'ordnance', tags: ['ORDNANCE'], req: 0, cost: 1, max: 5, name: 'Payload Expansion', desc: '+10% Ordnance Damage.', stat: '+10% Ordnance DMG', effects: { dpsPct: 3 } },
    { id: 'demo_exp_1', tier: 1, branch: 'center', kind: 'minor', icon: 'flame', tags: ['EXPLOSIVE'], req: 0, cost: 1, max: 5, name: 'Volatile Mix', desc: '+8% Explosive Damage.', stat: '+8% Explosive DMG', effects: { dpsPct: 3.5 } },
    { id: 'demo_armor_1', tier: 1, branch: 'right', kind: 'minor', icon: 'shield', tags: ['ARMOR'], req: 0, cost: 1, max: 5, name: 'Penetrator Rounds', desc: '+10% Armor Damage.', stat: '+10% Armor Break', effects: { bossDmgPct: 2.5 } },
    // Tier 2 (3 small)
    { id: 'demo_stag_1', tier: 2, branch: 'left', kind: 'minor', icon: 'bolt', tags: ['STAGGER'], parents: ['demo_ord_1'], req: 5, cost: 1, max: 5, name: 'Concussion', desc: '+5% Stagger Chance.', stat: '+5% Stagger Chance', effects: { mitigationPct: 1 } },
    { id: 'demo_heavy_1', tier: 2, branch: 'center', kind: 'minor', icon: 'ordnance', tags: ['HEAVY'], parents: ['demo_exp_1'], req: 5, cost: 1, max: 5, name: 'Overcharge', desc: '+15% Heavy Weapon Burst.', stat: '+15% Heavy Burst', effects: { dpsPct: 3 } },
    { id: 'demo_shield_1', tier: 2, branch: 'right', kind: 'minor', icon: 'bolt', tags: ['SHIELD'], parents: ['demo_armor_1'], req: 5, cost: 1, max: 5, name: 'Ion Surge', desc: '+10% Shield Break Contribution from Ordnance.', stat: '+10% Ordnance Shield Break', effects: { dpsPct: 2.5 } },
    // Tier 3 (3 small)
    { id: 'demo_ord_2', tier: 3, branch: 'left', kind: 'minor', icon: 'ordnance', tags: ['ORDNANCE'], parents: ['demo_stag_1'], req: 12, cost: 1, max: 5, name: 'Fragmentation', desc: '+10% Ordnance Damage.', stat: '+10% Ordnance DMG', effects: { dpsPct: 3.5 } },
    { id: 'demo_armor_2', tier: 3, branch: 'center', kind: 'minor', icon: 'shield', tags: ['ARMOR'], parents: ['demo_heavy_1'], req: 12, cost: 1, max: 5, name: 'Crack Core', desc: '+10% Armor Damage.', stat: '+10% Armor Break', effects: { bossDmgPct: 3 } },
    { id: 'demo_exp_2', tier: 3, branch: 'right', kind: 'minor', icon: 'flame', tags: ['EXPLOSIVE'], parents: ['demo_shield_1'], req: 12, cost: 1, max: 5, name: 'Blast Radius', desc: '+8% Explosive Damage.', stat: '+8% Explosive DMG', effects: { dpsPct: 4 } },
    // Tier 4 (3 small)
    { id: 'demo_stag_2', tier: 4, branch: 'left', kind: 'minor', icon: 'bolt', tags: ['STAGGER'], parents: ['demo_ord_2'], req: 20, cost: 1, max: 5, name: 'Impact Force', desc: '+5% Stagger Chance.', stat: '+5% Stagger Chance', effects: { mitigationPct: 1.5 } },
    { id: 'demo_heavy_2', tier: 4, branch: 'center', kind: 'minor', icon: 'ordnance', tags: ['HEAVY'], parents: ['demo_armor_2'], req: 20, cost: 1, max: 5, name: 'Siege Mode', desc: '+15% Heavy Weapon Burst.', stat: '+15% Heavy Burst', effects: { dpsPct: 3.5, overkillPct: 5 } },
    { id: 'demo_shield_2', tier: 4, branch: 'right', kind: 'minor', icon: 'bolt', tags: ['SHIELD'], parents: ['demo_exp_2'], req: 20, cost: 1, max: 5, name: 'Ion Cascade', desc: '+10% Shield Break Contribution from Ordnance.', stat: '+10% Ordnance Shield Break', effects: { dpsPct: 3 } },
    // Tier 5 (4 Majors — cost 3)
    { id: 'demo_major_1', tier: 5, branch: 'left', kind: 'major', icon: 'bolt', tags: ['MAJOR', 'SHIELD'], parents: ['demo_stag_2'], req: 30, cost: 3, max: 1, name: 'Breaching Charge', desc: 'Major: Ordnance strips an additional 20% shield before the DPS phase.', stat: '+20% Ordnance Shield Strip', effects: { dpsPct: 10 } },
    { id: 'demo_major_2', tier: 5, branch: 'center', kind: 'major', icon: 'shield', tags: ['MAJOR', 'STAGGER'], parents: ['demo_heavy_2'], req: 30, cost: 3, max: 1, name: 'Concussive Payload', desc: 'Major: Stagger lasts 30% longer and reduces boss damage output by 15%.', stat: '+30% Stagger · -15% Boss DMG', effects: { mitigationPct: 8, hpPct: 10 } },
    { id: 'demo_major_3', tier: 5, branch: 'center', kind: 'major', icon: 'flame', tags: ['MAJOR', 'BOSS'], parents: ['demo_heavy_2'], req: 30, cost: 3, max: 1, name: 'Scorched Earth', desc: 'Major: Launcher heavy grants +20% armor break and +10% boss DPS.', stat: '+20% Armor Break · +10% Boss DPS', effects: { bossDmgPct: 12, dpsPct: 8 } },
    { id: 'demo_major_4', tier: 5, branch: 'right', kind: 'major', icon: 'ordnance', tags: ['MAJOR', 'ORDNANCE'], parents: ['demo_shield_2'], req: 30, cost: 3, max: 1, name: 'Cluster Bombs', desc: 'Major: 25% chance ordnance re-triggers at 50% damage.', stat: '25% Ordnance Re-Trigger (50% DMG)', effects: { dpsPct: 12, overkillPct: 15 } },
    // Tier 6 (5 small — field-ordnance supply growth branch)
    { id: 'demo_cons_1', tier: 6, branch: 'left', kind: 'minor', icon: 'ordnance', tags: ['CRAFT'], parents: ['demo_major_1'], req: 42, cost: 1, max: 5, name: 'Field Kitchen', desc: 'Craft jobs run faster (-2% unit time steps across supply nodes).', stat: '+4% Consumable Eff.', effects: { dpsPct: 4 } },
    { id: 'demo_cons_2', tier: 6, branch: 'center', kind: 'minor', icon: 'shield', tags: ['CRAFT'], parents: ['demo_major_2', 'demo_major_3'], req: 42, cost: 1, max: 5, name: 'Powder Stores', desc: 'Craft jobs run faster (-2% unit time steps across supply nodes).', stat: '+4% Consumable Eff.', effects: { bossDmgPct: 4 } },
    { id: 'demo_cons_3', tier: 6, branch: 'right', kind: 'minor', icon: 'flame', tags: ['CRAFT'], parents: ['demo_major_4'], req: 42, cost: 1, max: 5, name: 'Grease and Wicks', desc: 'Craft jobs run faster (-2% unit time steps across supply nodes).', stat: '+4% Consumable Eff.', effects: { dpsPct: 4.5 } },
    { id: 'demo_cons_4', tier: 6, branch: 'center', kind: 'minor', icon: 'ordnance', tags: ['CRAFT'], parents: ['demo_major_3'], req: 42, cost: 1, max: 5, name: 'Spares Cache', desc: 'Craft jobs run faster (-2% unit time steps across supply nodes).', stat: '+4% Consumable Eff.', effects: { dpsPct: 4 } },
    { id: 'demo_cons_5', tier: 6, branch: 'left', kind: 'minor', icon: 'shield', tags: ['CRAFT'], parents: ['demo_major_1'], req: 42, cost: 1, max: 5, name: 'Forward Stockpile', desc: 'Craft jobs run faster (-2% unit time steps across supply nodes).', stat: '+4% Consumable Eff.', effects: { mitigationPct: 2, maxHp: 30 } },
    // Tier 7 (1 Keystone — cost 5)
    { id: 'demo_keystone', tier: 7, branch: 'center', kind: 'keystone', icon: 'crown', tags: ['KEYSTONE', 'BURST'], parents: ['demo_cons_1', 'demo_cons_2', 'demo_cons_3', 'demo_cons_4', 'demo_cons_5'], req: 55, cost: 5, max: 1, name: 'Unstable Power', desc: 'Keystone: Explosive hits strip armor; broken armor triggers +50% heavy burst.', stat: 'Explosive Armor Break · +50% Heavy Burst', effects: { dpsPct: 25, bossDmgPct: 18, overkillPct: 25 } },
  ]),

  josie: buildTree([
    // Tier 1 (3 small)
    { id: 'scav_idle_1', tier: 1, branch: 'center', kind: 'minor', icon: 'clock', tags: ['OFFLINE'], req: 0, cost: 1, max: 5, name: 'Uplink Tap', desc: '+15% Offline Earnings.', stat: '+15% Offline Earnings', effects: { offlineHours: 0.5, creditPct: 2 } },
    { id: 'scav_drop_1', tier: 1, branch: 'left', kind: 'minor', icon: 'crate', tags: ['LUCK'], req: 0, cost: 1, max: 5, name: 'Data Miner', desc: '+10% Rare Drop Chance.', stat: '+10% Rare Drop Chance', effects: { lootLuck: 3 } },
    { id: 'scav_scrap_1', tier: 1, branch: 'right', kind: 'minor', icon: 'scrap', tags: ['SCRAP'], req: 0, cost: 1, max: 5, name: 'Decompiler', desc: '+20% Scrap Yield.', stat: '+20% Scrap Yield', effects: { scrapPct: 5 } },
    // Tier 2 (3 small)
    { id: 'scav_qty_1', tier: 2, branch: 'left', kind: 'minor', icon: 'magnet', tags: ['LOOT'], parents: ['scav_drop_1'], req: 5, cost: 1, max: 5, name: 'Bulk Transfer', desc: '+10% Loot Quantity.', stat: '+10% Loot Quantity', effects: { lootLuck: 3 } },
    { id: 'scav_cons_1', tier: 2, branch: 'center', kind: 'minor', icon: 'shield', tags: ['CONSUMABLE'], parents: ['scav_idle_1'], req: 5, cost: 1, max: 5, name: 'Efficient Routines', desc: 'Workshop craft jobs run faster (-2% unit time per point).', stat: '+10% Consumable Eff.', effects: { maxHp: 25 } },
    { id: 'scav_fee_1', tier: 2, branch: 'right', kind: 'minor', icon: 'credits', tags: ['MARKET'], parents: ['scav_scrap_1'], req: 5, cost: 1, max: 5, name: 'Darknet Broker', desc: '+5% Marketplace Listing Fee Reduction.', stat: '-5% Market Fee', effects: { creditPct: 3 } },
    // Tier 3 (3 small)
    { id: 'scav_cache_1', tier: 3, branch: 'left', kind: 'minor', icon: 'crate', tags: ['CACHE'], parents: ['scav_qty_1'], req: 12, cost: 1, max: 5, name: 'Encrypted Payloads', desc: '+5% Cache Quality Modifier.', stat: '+5% Cache Quality', effects: { lootLuck: 3.5 } },
    { id: 'scav_idle_2', tier: 3, branch: 'center', kind: 'minor', icon: 'clock', tags: ['OFFLINE'], parents: ['scav_cons_1'], req: 12, cost: 1, max: 5, name: 'Background Processes', desc: '+15% Offline Earnings.', stat: '+15% Offline Earnings', effects: { offlineHours: 0.5, creditPct: 3 } },
    { id: 'scav_scrap_2', tier: 3, branch: 'right', kind: 'minor', icon: 'scrap', tags: ['SCRAP'], parents: ['scav_fee_1'], req: 12, cost: 1, max: 5, name: 'Compression', desc: '+20% Scrap Yield.', stat: '+20% Scrap Yield', effects: { scrapPct: 5 } },
    // Tier 4 (3 small)
    { id: 'scav_drop_2', tier: 4, branch: 'left', kind: 'minor', icon: 'crate', tags: ['LUCK'], parents: ['scav_cache_1'], req: 20, cost: 1, max: 5, name: 'Scrap Filter', desc: '+10% Rare Drop Chance.', stat: '+10% Rare Drop Chance', effects: { lootLuck: 4 } },
    { id: 'scav_cons_2', tier: 4, branch: 'center', kind: 'minor', icon: 'shield', tags: ['CONSUMABLE'], parents: ['scav_idle_2'], req: 20, cost: 1, max: 5, name: 'Conservation', desc: 'Workshop craft jobs run faster (-2% unit time per point).', stat: '+10% Consumable Eff.', effects: { maxHp: 35, maxShield: 25 } },
    { id: 'scav_qty_2', tier: 4, branch: 'right', kind: 'minor', icon: 'magnet', tags: ['LOOT'], parents: ['scav_scrap_2'], req: 20, cost: 1, max: 5, name: 'Parallel Download', desc: '+10% Loot Quantity.', stat: '+10% Loot Quantity', effects: { creditPct: 4 } },
    // Tier 5 (4 Majors — cost 3)
    { id: 'scav_major_1', tier: 5, branch: 'right', kind: 'major', icon: 'scrap', tags: ['MAJOR', 'SCRAP'], parents: ['scav_qty_2'], req: 30, cost: 3, max: 1, name: "Hoarder's Instinct", desc: 'Major: Salvaging gear grants +25% bonus scrap.', stat: '+25% Salvage Scrap', effects: { scrapPct: 25 } },
    { id: 'scav_major_2', tier: 5, branch: 'center', kind: 'major', icon: 'shield', tags: ['MAJOR', 'CONSUMABLE'], parents: ['scav_cons_2'], req: 30, cost: 3, max: 1, name: 'Fine Print', desc: 'Major: Consumables used in a victorious boss fight have a 50% chance to be refunded.', stat: '50% Boss Consumable Recovery', effects: { hpPct: 10, creditPct: 8 } },
    { id: 'scav_major_3', tier: 5, branch: 'right', kind: 'major', icon: 'credits', tags: ['MAJOR', 'MARKET'], parents: ['scav_qty_2'], req: 30, cost: 3, max: 1, name: 'Market Manipulator', desc: 'Major: Listing fees reduced an additional 15% for items you personally found.', stat: '+15% Found-Item Fee Reduction', effects: { creditPct: 12 } },
    { id: 'scav_major_4', tier: 5, branch: 'left', kind: 'major', icon: 'star', tags: ['MAJOR', 'LUCK'], parents: ['scav_drop_2'], req: 30, cost: 3, max: 1, name: 'Lucky Find', desc: 'Major: +15% Rare Drop Chance.', stat: '+15% Rare Drop Chance', effects: { lootLuck: 15 } },
    // Tier 6 (5 small — opportunist combat growth branch)
    { id: 'scav_wpn_1', tier: 6, branch: 'left', kind: 'minor', icon: 'weapon', tags: ['DPS'], parents: ['scav_major_4'], req: 42, cost: 1, max: 5, name: 'Borrowed Caliber', desc: '+5% Weapon Damage.', stat: '+5% Weapon DMG', effects: { lootLuck: 4 } },
    { id: 'scav_wpn_2', tier: 6, branch: 'center', kind: 'minor', icon: 'weapon', tags: ['DPS'], parents: ['scav_major_2'], req: 42, cost: 1, max: 5, name: 'Found Ammunition', desc: '+5% Weapon Damage.', stat: '+5% Weapon DMG', effects: { offlineHours: 0.5, creditPct: 4 } },
    { id: 'scav_crit_1', tier: 6, branch: 'right', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['scav_major_1', 'scav_major_3'], req: 42, cost: 1, max: 5, name: 'Opportunist', desc: '+3% Crit Chance.', stat: '+3% Crit Chance', effects: { scrapPct: 6 } },
    { id: 'scav_crit_2', tier: 6, branch: 'left', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['scav_major_4'], req: 42, cost: 1, max: 5, name: 'Cheap Shot', desc: '+3% Crit Chance.', stat: '+3% Crit Chance', effects: { lootLuck: 4.5 } },
    { id: 'scav_critdmg_1', tier: 6, branch: 'right', kind: 'minor', icon: 'crosshair', tags: ['CRIT'], parents: ['scav_major_3'], req: 42, cost: 1, max: 5, name: 'Soft Spot', desc: '+10% Crit Damage.', stat: '+10% Crit DMG', effects: { creditPct: 4 } },
    // Tier 7 (1 Keystone — cost 5)
    { id: 'scav_keystone', tier: 7, branch: 'center', kind: 'keystone', icon: 'crown', tags: ['KEYSTONE', 'SCRAP'], parents: ['scav_wpn_1', 'scav_wpn_2', 'scav_crit_1', 'scav_crit_2', 'scav_critdmg_1'], req: 55, cost: 5, max: 1, name: 'King of Scrap', desc: 'Keystone: Low-rarity +100% scrap, 25% bonus material chance, +4h offline cap.', stat: '+100% Low-Rarity Scrap · +25% Mats · +4h Offline', effects: { scrapPct: 30, lootLuck: 20, offlineHours: 4 } },
  ]),

  doc: buildTree([
    // Tier 1 (3 small)
    { id: 'fix_craft_time_1', tier: 1, branch: 'left', kind: 'minor', icon: 'wrench', tags: ['CRAFT'], req: 0, cost: 1, max: 5, name: 'Assembly Rhythm', desc: 'craftSpeedBonus: -2.5% craft unit time per rank.', stat: '-2.5% Craft Time', effects: { benchSpeedPct: 2.5 } },
    { id: 'fix_repair_speed_1', tier: 1, branch: 'center', kind: 'minor', icon: 'shield', tags: ['REPAIR'], req: 0, cost: 1, max: 5, name: 'Torque Discipline', desc: 'repairSpeedBonus: -3% repair time per rank.', stat: '-3% Repair Time', effects: { maxShield: 25 } },
    { id: 'fix_vendor_1', tier: 1, branch: 'right', kind: 'minor', icon: 'credits', tags: ['TRADE'], req: 0, cost: 1, max: 5, name: "Appraiser's Eye", desc: 'vendorBuybackBonus: +1% vendor buyback rate per rank.', stat: '+1% Vendor Buyback', effects: { creditPct: 2 } },
    // Tier 2 (3 small)
    { id: 'fix_quality_1', tier: 2, branch: 'left', kind: 'minor', icon: 'wrench', tags: ['QUALITY'], parents: ['fix_craft_time_1'], req: 5, cost: 1, max: 5, name: 'Calibrated Eye', desc: 'craftQualityBonus: +1 craft quality shift per rank.', stat: '+1 Craft Quality', effects: { benchSpeedPct: 2 } },
    { id: 'fix_repair_eff_1', tier: 2, branch: 'center', kind: 'minor', icon: 'shield', tags: ['REPAIR'], parents: ['fix_repair_speed_1'], req: 5, cost: 1, max: 5, name: 'Kit Stretching', desc: 'repairEfficiencyBonus: +2.5% kit restoration per rank.', stat: '+2.5% Repair Eff.', effects: { shieldPct: 2.5 } },
    { id: 'fix_vehicle_yield_1', tier: 2, branch: 'right', kind: 'minor', icon: 'crate', tags: ['VEHICLE'], parents: ['fix_vendor_1'], req: 5, cost: 1, max: 5, name: 'Rig Tuning', desc: 'vehicleYieldBonus: +2% vehicle yield per rank.', stat: '+2% Vehicle Yield', effects: { scrapPct: 3 } },
    // Tier 3 (3 small)
    { id: 'fix_vehicle_fuel_1', tier: 3, branch: 'left', kind: 'minor', icon: 'bolt', tags: ['FUEL'], parents: ['fix_quality_1'], req: 12, cost: 1, max: 5, name: 'Lean Burn', desc: 'vehicleFuelBonus: -3% fuel burn per rank.', stat: '-3% Fuel Burn', effects: { creditPct: 2 } },
    { id: 'fix_craft_time_2', tier: 3, branch: 'center', kind: 'minor', icon: 'wrench', tags: ['CRAFT'], parents: ['fix_repair_eff_1'], req: 12, cost: 1, max: 5, name: 'Parallel Hands', desc: 'craftSpeedBonus: -2.5% craft unit time per rank.', stat: '-2.5% Craft Time', effects: { benchSpeedPct: 3 } },
    { id: 'fix_quality_2', tier: 3, branch: 'right', kind: 'minor', icon: 'star', tags: ['QUALITY'], parents: ['fix_vehicle_yield_1'], req: 12, cost: 1, max: 5, name: 'Tolerance Stacking', desc: 'craftQualityBonus: +1 craft quality shift per rank.', stat: '+1 Craft Quality', effects: { dpsPct: 2 } },
    // Tier 4 (3 small)
    { id: 'fix_repair_speed_2', tier: 4, branch: 'left', kind: 'minor', icon: 'shield', tags: ['REPAIR'], parents: ['fix_vehicle_fuel_1'], req: 20, cost: 1, max: 5, name: 'Bay Choreography', desc: 'repairSpeedBonus: -3% repair time per rank.', stat: '-3% Repair Time', effects: { maxShield: 35 } },
    { id: 'fix_repair_eff_2', tier: 4, branch: 'center', kind: 'minor', icon: 'shield', tags: ['REPAIR'], parents: ['fix_craft_time_2'], req: 20, cost: 1, max: 5, name: 'Salvage Solder', desc: 'repairEfficiencyBonus: +2.5% kit restoration per rank.', stat: '+2.5% Repair Eff.', effects: { shieldPct: 3, mitigationPct: 1 } },
    { id: 'fix_vehicle_yield_2', tier: 4, branch: 'right', kind: 'minor', icon: 'crate', tags: ['VEHICLE'], parents: ['fix_quality_2'], req: 20, cost: 1, max: 5, name: 'Aero Fairings', desc: 'vehicleYieldBonus: +2% vehicle yield per rank.', stat: '+2% Vehicle Yield', effects: { creditPct: 3 } },
    // Tier 5 (4 Majors — cost 3)
    { id: 'fix_major_1', tier: 5, branch: 'left', kind: 'major', icon: 'wrench', tags: ['MAJOR', 'CRAFT'], parents: ['fix_repair_speed_2'], req: 30, cost: 3, max: 1, name: 'Master Artificer', desc: 'Major: +5% crafted-gear temper chance.', stat: '+5% Crafted-Gear Temper', effects: { benchSpeedPct: 10, dpsPct: 6 } },
    { id: 'fix_major_2', tier: 5, branch: 'center', kind: 'major', icon: 'shield', tags: ['MAJOR', 'VEHICLE'], parents: ['fix_repair_eff_2'], req: 30, cost: 3, max: 1, name: 'Fleet Engineer', desc: 'Major: Vehicles lose 25% less condition while fueled.', stat: '-25% Vehicle Condition Loss', effects: { shieldPct: 12, mitigationPct: 4 } },
    { id: 'fix_major_4', tier: 5, branch: 'center', kind: 'major', icon: 'clock', tags: ['MAJOR', 'REPAIR'], parents: ['fix_repair_eff_2'], req: 30, cost: 3, max: 1, name: 'Second Shift', desc: 'Major: +1 concurrent self-repair job.', stat: '+1 Concurrent Self-Repair Job', effects: { benchSpeedPct: 8, offlineHours: 2 } },
    { id: 'fix_major_3', tier: 5, branch: 'right', kind: 'major', icon: 'credits', tags: ['MAJOR', 'TRADE'], parents: ['fix_vehicle_yield_2'], req: 30, cost: 3, max: 1, name: 'House Brand', desc: 'Major: +15% market fee reduction on Workshop-crafted items.', stat: '+15% Crafted-Item Fee Reduction', effects: { creditPct: 10, scrapPct: 10 } },
    // Tier 6 (5 small — combat ordnance growth branch)
    { id: 'fix_ord_1', tier: 6, branch: 'left', kind: 'minor', icon: 'ordnance', tags: ['ORDNANCE'], parents: ['fix_major_1'], req: 42, cost: 1, max: 5, name: 'Proof Loads', desc: '+10% Ordnance Damage.', stat: '+10% Ordnance DMG', effects: { benchSpeedPct: 4 } },
    { id: 'fix_ord_2', tier: 6, branch: 'left', kind: 'minor', icon: 'ordnance', tags: ['ORDNANCE'], parents: ['fix_major_1'], req: 42, cost: 1, max: 5, name: 'Bench-Tested', desc: '+10% Ordnance Damage.', stat: '+10% Ordnance DMG', effects: { dpsPct: 3 } },
    { id: 'fix_exp_1', tier: 6, branch: 'center', kind: 'minor', icon: 'flame', tags: ['EXPLOSIVE'], parents: ['fix_major_2', 'fix_major_4'], req: 42, cost: 1, max: 5, name: 'Measured Charge', desc: '+8% Explosive Damage.', stat: '+8% Explosive DMG', effects: { scrapPct: 4, lootLuck: 3 } },
    { id: 'fix_armor_1', tier: 6, branch: 'center', kind: 'minor', icon: 'shield', tags: ['ARMOR'], parents: ['fix_major_2'], req: 42, cost: 1, max: 5, name: 'Stress Points', desc: '+10% Armor Damage.', stat: '+10% Armor DMG', effects: { shieldPct: 3 } },
    { id: 'fix_stag_1', tier: 6, branch: 'right', kind: 'minor', icon: 'bolt', tags: ['STAGGER'], parents: ['fix_major_3'], req: 42, cost: 1, max: 5, name: 'Loose Bolts', desc: '+5% Stagger Chance.', stat: '+5% Stagger Chance', effects: { creditPct: 4 } },
    // Tier 7 (1 Keystone — cost 5)
    { id: 'fix_keystone', tier: 7, branch: 'center', kind: 'keystone', icon: 'crown', tags: ['KEYSTONE', 'WORKSHOP'], parents: ['fix_ord_1', 'fix_ord_2', 'fix_exp_1', 'fix_armor_1', 'fix_stag_1'], req: 55, cost: 5, max: 1, name: "Sutter's Hands", desc: 'Keystone: Core-catalyst gear crafts +1 draw/unit, bench queues hold +1 job, Rush Ticket cap 55%.', stat: '+1 Catalyst Draw · +1 Queue Slot · 55% Rush Cap', effects: { benchSpeedPct: 25, allStatsPct: 8 } },
  ]),
};

export function calcSkillPointsSpent(hunterId: HunterId, skillRanks: Record<string, number>): number {
  const tree = HUNTER_SKILL_TREES[hunterId];
  return Object.entries(skillRanks).reduce((acc, [nid, rk]) => {
    const def = tree.find((n) => n.id === nid);
    return acc + Math.max(0, rk) * (def?.pointCost ?? 1);
  }, 0);
}

export function getMaxTreePoints(hunterId: HunterId): number {
  return HUNTER_SKILL_TREES[hunterId].reduce((acc, n) => acc + n.maxRank * n.pointCost, 0);
}

export function isSkillNodeUnlocked(
  hunterId: HunterId,
  skillRanks: Record<string, number>,
  node: SkillNodeDef,
): { unlocked: boolean; reason?: string } {
  const spent = calcSkillPointsSpent(hunterId, skillRanks);
  if (spent < node.requiresPts) {
    return { unlocked: false, reason: `Requires ${node.requiresPts} pts spent (${spent}/${node.requiresPts})` };
  }
  if (node.parentIds.length > 0) {
    const hasParent = node.parentIds.some((pid) => (skillRanks[pid] ?? 0) > 0);
    if (!hasParent) {
      const tree = HUNTER_SKILL_TREES[hunterId];
      const names = node.parentIds
        .map((pid) => tree.find((n) => n.id === pid)?.name ?? pid)
        .join(' or ');
      return { unlocked: false, reason: `Requires 1+ rank in ${names}` };
    }
  }
  return { unlocked: true };
}

export interface MasteryOrbitDef {
  id: 'combat' | 'weapons' | 'inventory' | 'locations' | 'economy' | 'services';
  name: string;
  desc: string;
  metricLabel: string;
  thresholds: number[];
  perRankBonus: string;
}

export const MASTERY_ORBITS: MasteryOrbitDef[] = [
  { id: 'combat', name: 'Combat', desc: 'Tracks total drones & bosses scrapped.', metricLabel: 'Kills', thresholds: [10, 35, 80, 180, 400, 900], perRankBonus: '+4% Combat DPS' },
  { id: 'weapons', name: 'Weapons', desc: 'Tracks peak weapon power & legendaries.', metricLabel: 'Peak PWR', thresholds: [60, 120, 220, 400, 700, 1200], perRankBonus: '+3% Crit Chance' },
  { id: 'inventory', name: 'Inventory', desc: 'Tracks Collection Proofs & gear cataloged.', metricLabel: 'Proofs', thresholds: [5, 12, 24, 40, 60, 81], perRankBonus: '+5% Loot Luck' },
  { id: 'locations', name: 'Locations', desc: 'Tracks Endless Depth & zone mastery.', metricLabel: 'Best Depth', thresholds: [2, 5, 10, 18, 30, 50], perRankBonus: '+4% XP & Escrow' },
  { id: 'economy', name: 'Economy', desc: 'Tracks lifetime credits earned & trades.', metricLabel: 'Cr Earned', thresholds: [3000, 10000, 25000, 60000, 150000, 400000], perRankBonus: '+4% Credit Yield' },
  { id: 'services', name: 'Services', desc: 'Tracks bench crafts, repairs & tickets.', metricLabel: 'Jobs Done', thresholds: [2, 6, 14, 28, 50, 90], perRankBonus: '+5% Bench Speed' },
];

export interface ResearchCourseDef {
  id: string;
  name: string;
  faculty: 'Fabrication' | 'Field Mechanics' | 'Logistics & Markets' | 'Xenotech';
  tier: 1 | 2 | 3;
  durationSec: number; // 6h (21600), 48h (172800), 168h (604800)
  costCr: number; // 2,500 / 15,000 / 60,000
  bonusText: string;
  syllabus: string;
}

// Chef canonical 12 courses (src/content/research.ts: 4 faculties x 3 tiers), 6h / 48h / 168h, fees 2,500 / 15,000 / 60,000 cr, 10 mastery XP/hr
export const RESEARCH_COURSES: ResearchCourseDef[] = [
  // Faculty 1 — Fabrication (the Workshop)
  { id: 'shop_fundamentals', name: 'Shop Fundamentals', faculty: 'Fabrication', tier: 1, durationSec: 21600, costCr: 2500, bonusText: '+2 Craft Quality Shift', syllabus: 'Craft quality shift +2 on every completed craft unit (inside the shared -10...+20 clamp).' },
  { id: 'production_systems', name: 'Production Systems', faculty: 'Fabrication', tier: 2, durationSec: 172800, costCr: 15000, bonusText: 'Unlocks ×3 Batch Recipes', syllabus: 'Unlocks the three batch recipes — Shield Cell ×3, Patch Kit ×3, Ordnance Charge ×3 — at 2.5× inputs and 2.2× unit time per 3 units.' },
  { id: 'master_fabricator', name: 'Master Fabricator Certification', faculty: 'Fabrication', tier: 3, durationSec: 604800, costCr: 60000, bonusText: '+3% Gear Temper · +1 Craft Draw', syllabus: 'Crafted gear temper chance +0.03 (inside the 0.30 cap) and +1 generation draw on every crafted gear frame.' },

  // Faculty 2 — Field Mechanics (the bay + the road)
  { id: 'wrench_basics', name: 'Wrench Basics', faculty: 'Field Mechanics', tier: 1, durationSec: 21600, costCr: 2500, bonusText: '×1.05 Repair Work Rate', syllabus: 'Repair work rate ×1.05 on board jobs you accept and your own self-repair.' },
  { id: 'powertrain_systems', name: 'Powertrain Systems', faculty: 'Field Mechanics', tier: 2, durationSec: 172800, costCr: 15000, bonusText: '-10% Vehicle Condition Decay', syllabus: 'Your vehicles’ condition decay -10% (stacks multiplicatively with the Fixer Fleet Engineer term).' },
  { id: 'master_mechanic', name: 'Master Mechanic Certification', faculty: 'Field Mechanics', tier: 3, durationSec: 604800, costCr: 60000, bonusText: '+1 XP / Condition Pt Repaired', syllabus: 'Repair work you perform pays +1 player XP per condition point restored.' },

  // Faculty 3 — Logistics & Markets (the economy)
  { id: 'street_economics', name: 'Street Economics', faculty: 'Logistics & Markets', tier: 1, durationSec: 21600, costCr: 2500, bonusText: '+2% Vendor Buyback · +2h Offline Cap', syllabus: 'NPC vendor buyback rate +0.02 on everything you sell (under the 0.90 ceiling), and +2 hours on your offline earnings cap.' },
  { id: 'supply_chains', name: 'Supply Chains', faculty: 'Logistics & Markets', tier: 2, durationSec: 172800, costCr: 15000, bonusText: '+4h Offline Cap', syllabus: 'Offline earnings cap +4 hours (the 24-hour absolute ceiling still binds).' },
  { id: 'syndicate_ledger', name: 'Syndicate Ledger', faculty: 'Logistics & Markets', tier: 3, durationSec: 604800, costCr: 60000, bonusText: '-5% Market Fee · +4h Offline Cap', syllabus: 'Market fee reduction +0.05 on all your sales (additive with Darknet Broker), and +4 hours on your offline earnings cap.' },

  // Faculty 4 — Xenotech (theory)
  { id: 'ballistics_theory', name: 'Ballistics Theory', faculty: 'Xenotech', tier: 1, durationSec: 21600, costCr: 2500, bonusText: '+1% Weapon Damage', syllabus: 'Weapon damage +1% everywhere damage is priced.' },
  { id: 'shield_dynamics', name: 'Shield Dynamics', faculty: 'Xenotech', tier: 2, durationSec: 172800, costCr: 15000, bonusText: '+2% Shield Capacity', syllabus: 'Shield capacity +2% in the survival composite.' },
  { id: 'void_theory', name: 'Void Theory Certification', faculty: 'Xenotech', tier: 3, durationSec: 604800, costCr: 60000, bonusText: '+1% Boss Dedicated Drop Chance', syllabus: 'Boss dedicated-drop chance +0.01 on every victory roll (on top of the tuned 0.10).' },
];

export type SkinSilhouetteId =
  | 'none'
  | 'shoulder_mantle'
  | 'visor_crest'
  | 'exhaust_stacks'
  | 'blast_shield'
  | 'halo_rig';

export interface SkinUnlockCondition {
  kind: 'boss_clears' | 'endless_depth' | 'collections' | 'world_boss_tiers';
  target: number;
  label: string;
}

export interface CosmeticSkinDef {
  id: string;
  hunterId: HunterId | 'all';
  name: string;
  paletteTag: string;
  costCr: number;
  primaryHex: string;
  accentHex: string;
  isStandard?: boolean;
  craftable?: boolean;
  silhouette?: SkinSilhouetteId;
  unlockCondition?: SkinUnlockCondition;
  desc: string;
}

export const COSMETIC_SKINS: CosmeticSkinDef[] = [
  // 4 Standard Issue skins
  { id: 'std_gunslinger', hunterId: 'vesper', name: 'Standard Issue', paletteTag: 'Dust Khaki', costCr: 0, primaryHex: '#8d6b47', accentHex: '#ffa01f', isStandard: true, silhouette: 'none', desc: 'Factory-issued insulated duster and pneumatic rig.' },
  { id: 'std_demo', hunterId: 'silas', name: 'Standard Issue', paletteTag: 'Foundry Iron', costCr: 0, primaryHex: '#635347', accentHex: '#ff7733', isStandard: true, silhouette: 'none', desc: 'Heavy slag-rated apron and blast collar.' },
  { id: 'std_scavenger', hunterId: 'josie', name: 'Standard Issue', paletteTag: 'Rust Olive', costCr: 0, primaryHex: '#5b6b4d', accentHex: '#5fd95f', isStandard: true, silhouette: 'none', desc: 'Magnet-lined trench cloak and optic visor.' },
  { id: 'std_fixer', hunterId: 'doc', name: 'Standard Issue', paletteTag: 'Grease Slate', costCr: 0, primaryHex: '#5e5952', accentHex: '#3fd6e8', isStandard: true, silhouette: 'none', desc: 'Insulated workshop harness and weld goggles.' },
  { id: 'skin_crafted_forgeplate', hunterId: 'all', name: 'Crafted Forgeplate Livery', paletteTag: 'Kiln Copper', costCr: 0, primaryHex: '#c95e2c', accentHex: '#3fd6e8', craftable: true, silhouette: 'shoulder_mantle', desc: 'Crafted whole skin usable on any Cache Hunter.' },

  // Gunslinger milestone-unlockable whole-outfit skins
  {
    id: 'skin_gs_dune_marshal',
    hunterId: 'vesper',
    name: 'Dune Marshal Rig',
    paletteTag: 'Crimson Gold',
    costCr: 0,
    primaryHex: '#b83b32',
    accentHex: '#ffd21f',
    silhouette: 'shoulder_mantle',
    unlockCondition: { kind: 'boss_clears', target: 1, label: 'Clear 1 Foundry Boss' },
    desc: 'Armored crimson marshal mantle with gilded shoulder guard.',
  },
  {
    id: 'skin_gs_chaos_drifter',
    hunterId: 'vesper',
    name: 'Chaos Drifter Coat',
    paletteTag: 'Cobalt Arc',
    costCr: 0,
    primaryHex: '#2c5da8',
    accentHex: '#3fd6e8',
    silhouette: 'visor_crest',
    unlockCondition: { kind: 'endless_depth', target: 5, label: 'Reach Endless Depth 5' },
    desc: 'Storm-treated cobalt duster with targeting crest visor.',
  },
  {
    id: 'skin_gs_vault_sovereign',
    hunterId: 'vesper',
    name: 'Vault Sovereign Trench',
    paletteTag: 'Obsidian Gold',
    costCr: 0,
    primaryHex: '#3d334c',
    accentHex: '#ffd21f',
    silhouette: 'halo_rig',
    unlockCondition: { kind: 'collections', target: 8, label: 'Unlock 8 Collection Proofs' },
    desc: 'Vault-grade ceremonial coat crowned with a brass telemetry halo.',
  },

  // Demolition milestone-unlockable whole-outfit skins
  {
    id: 'skin_dm_kiln_juggernaut',
    hunterId: 'silas',
    name: 'Kiln Juggernaut Plate',
    paletteTag: 'Molten Slag',
    costCr: 0,
    primaryHex: '#c4461d',
    accentHex: '#ffb020',
    silhouette: 'exhaust_stacks',
    unlockCondition: { kind: 'boss_clears', target: 1, label: 'Clear 1 Foundry Boss' },
    desc: 'Smelter-forged heavy hull with twin dorsal exhaust stacks.',
  },
  {
    id: 'skin_dm_breach_titan',
    hunterId: 'silas',
    name: 'Breach Titan Exosuit',
    paletteTag: 'Hazard Acid',
    costCr: 0,
    primaryHex: '#8d9b28',
    accentHex: '#7ee342',
    silhouette: 'blast_shield',
    unlockCondition: { kind: 'endless_depth', target: 5, label: 'Reach Endless Depth 5' },
    desc: 'Reinforced hazard exo-rig fitted with a reactive shoulder shield.',
  },
  {
    id: 'skin_dm_citadel_warden',
    hunterId: 'silas',
    name: 'Citadel Warden Hull',
    paletteTag: 'Royal Crimson',
    costCr: 0,
    primaryHex: '#942840',
    accentHex: '#ffd21f',
    silhouette: 'halo_rig',
    unlockCondition: { kind: 'collections', target: 8, label: 'Unlock 8 Collection Proofs' },
    desc: 'Ash Citadel bulkhead armor with gilded core stabilizers.',
  },

  // Scavenger milestone-unlockable whole-outfit skins
  {
    id: 'skin_sc_scrap_phantom',
    hunterId: 'josie',
    name: 'Scrap Phantom Shroud',
    paletteTag: 'Venom Slate',
    costCr: 0,
    primaryHex: '#2f5e4e',
    accentHex: '#7ee342',
    silhouette: 'shoulder_mantle',
    unlockCondition: { kind: 'boss_clears', target: 1, label: 'Clear 1 Foundry Boss' },
    desc: 'Stealth-woven salvage cowl with glowing corrosive optic trim.',
  },
  {
    id: 'skin_sc_rift_stalker',
    hunterId: 'josie',
    name: 'Rift Stalker Harness',
    paletteTag: 'Void Violet',
    costCr: 0,
    primaryHex: '#6c3ba8',
    accentHex: '#b975ff',
    silhouette: 'visor_crest',
    unlockCondition: { kind: 'endless_depth', target: 5, label: 'Reach Endless Depth 5' },
    desc: 'Rift-attuned recon harness with twin sensor antennae.',
  },
  {
    id: 'skin_sc_gilded_hoarder',
    hunterId: 'josie',
    name: 'Gilded Hoarder Rig',
    paletteTag: 'Brass Mint',
    costCr: 0,
    primaryHex: '#b8862d',
    accentHex: '#5fd95f',
    silhouette: 'exhaust_stacks',
    unlockCondition: { kind: 'collections', target: 8, label: 'Unlock 8 Collection Proofs' },
    desc: 'Polished brass collector pack with twin salvage condensers.',
  },

  // Fixer milestone-unlockable whole-outfit skins
  {
    id: 'skin_fx_arc_savant',
    hunterId: 'doc',
    name: 'Arc Savant Overalls',
    paletteTag: 'Indigo Arc',
    costCr: 0,
    primaryHex: '#334e9c',
    accentHex: '#3fd6e8',
    silhouette: 'visor_crest',
    unlockCondition: { kind: 'boss_clears', target: 1, label: 'Clear 1 Foundry Boss' },
    desc: 'High-voltage insulated rig with arc-weld crest goggles.',
  },
  {
    id: 'skin_fx_cryo_engineer',
    hunterId: 'doc',
    name: 'Cryo-Vent Machinist',
    paletteTag: 'Frost Teal',
    costCr: 0,
    primaryHex: '#2b7d8f',
    accentHex: '#9ce6ff',
    silhouette: 'exhaust_stacks',
    unlockCondition: { kind: 'endless_depth', target: 5, label: 'Reach Endless Depth 5' },
    desc: 'Sub-zero workshop chassis with pressurized cryo vent stacks.',
  },
  {
    id: 'skin_fx_omega_artificer',
    hunterId: 'doc',
    name: 'Omega Artificer Chassis',
    paletteTag: 'Solar Copper',
    costCr: 0,
    primaryHex: '#a8562a',
    accentHex: '#ffd21f',
    silhouette: 'halo_rig',
    unlockCondition: { kind: 'collections', target: 8, label: 'Unlock 8 Collection Proofs' },
    desc: 'Master-grade artificer frame with a floating calibration ring.',
  },
];

// ===== Weekly World Boss Catalog =====

export interface WorldBossChassisDef {
  id: import('../types').WorldBossChassisId;
  name: string;
  title: string;
  weakness: ElementType;
  resistance: ElementType;
  accentHex: string;
  signatureMechanic: string;
  lore: string;
}

export const WORLD_BOSS_CHASSIS: WorldBossChassisDef[] = [
  {
    id: 'wb_foundry_leviathan',
    name: 'Foundry Leviathan',
    title: 'Slag-Furnace Dreadnought',
    weakness: 'shock',
    resistance: 'fire',
    accentHex: '#ff6b2b',
    signatureMechanic: 'Siege Plate: Layered pour-plate armor sheds glancing hits; break pressure strips it fastest.',
    lore: 'A smelter that learned to walk. Its hull is poured from the wrecks it eats.',
  },
  {
    id: 'wb_void_choir',
    name: 'The Void Choir',
    title: 'Harmonic Singularity Array',
    weakness: 'kinetic',
    resistance: 'void',
    accentHex: '#b975ff',
    signatureMechanic: 'Unmaking Hymn: A resonant shield hymn re-knits its barrier; shield break ends the verse.',
    lore: 'It sings in frequencies that unmake shields first and crews second.',
  },
  {
    id: 'wb_thornmother',
    name: 'Thornmother',
    title: 'Barbed Scrap-Vine Matriarch',
    weakness: 'fire',
    resistance: 'corrosive',
    accentHex: '#7ee342',
    signatureMechanic: 'Rootgrasp: Tendrils pace the fight to her growth cycle; sustained damage keeps her pruned.',
    lore: 'A corrosive rootmind that treats hulls as soil and crews as weather.',
  },
  {
    id: 'wb_storm_regent',
    name: 'Storm Regent',
    title: 'High-Voltage Sovereign Rig',
    weakness: 'corrosive',
    resistance: 'shock',
    accentHex: '#3fd6e8',
    signatureMechanic: 'Crown Discharge: Stored charge arcs off its shield in bursts; survival through the discharge wins the lull after.',
    lore: 'A decommissioned weather engine that crowned itself and kept the lightning.',
  },
];

export interface WorldBossModifierDef {
  id: string;
  name: string;
  desc: string;
  dpsMult: number;
  critBonus: number;
  tone: 'amber' | 'cyan' | 'red' | 'green';
}

export const WORLD_BOSS_MODIFIERS: WorldBossModifierDef[] = [
  { id: 'wb_mod_thermal_hardening', name: 'Thermal Hardening', desc: 'The chassis resists Fire this week.', dpsMult: 1, critBonus: 0, tone: 'red' },
  { id: 'wb_mod_shield_overcharge', name: 'Shield Overcharge', desc: 'Shield pool share is up 15 points this week.', dpsMult: 1, critBonus: 0, tone: 'cyan' },
  { id: 'wb_mod_kinetic_swarm', name: 'Kinetic Swarm', desc: 'The chassis hits 15% harder this week.', dpsMult: 1, critBonus: 0, tone: 'red' },
  { id: 'wb_mod_bleed_attrition', name: 'Bleed Attrition', desc: 'Attempts land 10% less damage this week.', dpsMult: 0.9, critBonus: 0, tone: 'red' },
  { id: 'wb_mod_plated_hide', name: 'Plated Hide', desc: 'Armor pool share is up 15 points this week.', dpsMult: 1, critBonus: 0, tone: 'amber' },
  { id: 'wb_mod_void_surge', name: 'Void Surge', desc: 'The chassis resists Void this week.', dpsMult: 1, critBonus: 0, tone: 'red' },
  { id: 'wb_mod_glass_cannon', name: 'Glass Cannon', desc: 'The chassis hits 25% harder; attempts land 10% more damage.', dpsMult: 1.1, critBonus: 0, tone: 'amber' },
  { id: 'wb_mod_corrosive_rain', name: 'Corrosive Rain', desc: 'The chassis resists Corrosive this week.', dpsMult: 1, critBonus: 0, tone: 'red' },
  { id: 'wb_mod_cryo_core', name: 'Cryo Core', desc: 'The chassis resists Cryo this week.', dpsMult: 1, critBonus: 0, tone: 'cyan' },
  { id: 'wb_mod_overclocked_servos', name: 'Overclocked Servos', desc: 'The chassis hits 10% harder; attempts land 5% more damage.', dpsMult: 1.05, critBonus: 0, tone: 'green' },
];

export const WORLD_BOSS_PERSONAL_MILESTONES: Array<{
  idx: number;
  pct: number;
  rewardCr: number;
  rewardXp: number;
  rewardKeys: number;
}> = [
  { idx: 0, pct: 1, rewardCr: 200, rewardXp: 100, rewardKeys: 0 },
  { idx: 1, pct: 3, rewardCr: 400, rewardXp: 200, rewardKeys: 0 },
  { idx: 2, pct: 6, rewardCr: 800, rewardXp: 400, rewardKeys: 0 },
  { idx: 3, pct: 12, rewardCr: 1600, rewardXp: 800, rewardKeys: 0 },
  { idx: 4, pct: 25, rewardCr: 3200, rewardXp: 1600, rewardKeys: 1 },
];

export const WORLD_BOSS_RULES = {
  dailyAttemptLimit: 10,
  personalSharePct: 60,
  communalSharePct: 40,
  communalCrPerTier: 300,
  communalXpPerTier: 150,
  communalKeyEveryNTiers: 3,
  weeklyKeyCap: 3,
  overkillTierScale: 1.6,
} as const;

export function calcWorldBossTier1Hp(participants: number, priorMedianDamage: number): number {
  return Math.round(Math.max(participants, 8) * Math.max(priorMedianDamage, 40_000) * 4.5);
}

export function calcWorldBossTierHp(tier1Hp: number, tier: number): number {
  let hp = Math.max(1, Math.round(tier1Hp));
  for (let t = 1; t < Math.max(1, tier); t++) {
    hp = Math.round(hp * WORLD_BOSS_RULES.overkillTierScale);
  }
  return hp;
}

export function getSeededWorldBossWeek(now = new Date()): {
  weekKey: string;
  chassis: WorldBossChassisDef;
  modifiers: [WorldBossModifierDef, WorldBossModifierDef];
} {
  // Deterministic ISO-week index for 4-chassis rotation and 2 seeded modifiers
  const utc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const weekNum = Math.floor(utc / (7 * 86_400_000));
  const year = now.getUTCFullYear();
  const weekOfYear = (weekNum % 52) + 1;
  const weekKey = `${year}-W${String(weekOfYear).padStart(2, '0')}`;

  const chassis = WORLD_BOSS_CHASSIS[((weekNum % WORLD_BOSS_CHASSIS.length) + WORLD_BOSS_CHASSIS.length) % WORLD_BOSS_CHASSIS.length];
  const modCount = WORLD_BOSS_MODIFIERS.length;
  const m1Idx = (((weekNum * 7 + 3) % modCount) + modCount) % modCount;
  let m2Idx = (((weekNum * 13 + 5) % modCount) + modCount) % modCount;
  if (m2Idx === m1Idx) m2Idx = (m1Idx + 1) % modCount;

  return {
    weekKey,
    chassis,
    modifiers: [WORLD_BOSS_MODIFIERS[m1Idx], WORLD_BOSS_MODIFIERS[m2Idx]],
  };
}

export interface TintPaletteDef {
  id: TintId;
  name: string;
  hex: string;
  free: boolean;
}

// 7 tint palettes: Arctic & Void free; 5 others cost 1 Chromaweave each
export const TINT_PALETTES: TintPaletteDef[] = [
  { id: 'arctic', name: 'Arctic', hex: '#9ce6ff', free: true },
  { id: 'void', name: 'Void', hex: '#b975ff', free: true },
  { id: 'amber', name: 'Amber Forge', hex: '#ffa01f', free: false },
  { id: 'crimson', name: 'Crimson Dust', hex: '#ff5566', free: false },
  { id: 'cobalt', name: 'Cobalt Arc', hex: '#4fd8ff', free: false },
  { id: 'emerald', name: 'Corrosive Mint', hex: '#5fd95f', free: false },
  { id: 'chrome', name: 'Polished Alloy', hex: '#d8ccb8', free: false },
];

export function getFinishTier(rollQuality: number): FinishTier {
  if (rollQuality < 55) return 'Worn';
  if (rollQuality <= 84) return 'Standard';
  return 'Pristine';
}

// Marla Quill Vendor: 9 Chef canonical staples at flat prices (OD-10, wiki-condensed.txt:43)
export const VENDOR_STAPLES = [
  { stackId: 'MedKit', name: 'Med Kit', priceCr: 250, quality: 100, effect: '+150 HP survival check (Auto <50% HP)' },
  { stackId: 'ShieldCell', name: 'Shield Cell', priceCr: 300, quality: 100, effect: '+100 Shield HP + recharge (Auto <25% Shield)' },
  { stackId: 'AmmoPack', name: 'Ammo Pack', priceCr: 150, quality: 100, effect: '+10s uninterrupted fire (10m Roam Window)' },
  { stackId: 'OrdnanceCharge', name: 'Ordnance Charge', priceCr: 400, quality: 100, effect: '+1 grenade use (shield/armor break)' },
  { stackId: 'BossScanner', name: 'Boss Scanner', priceCr: 600, quality: 100, effect: 'Boss intel & mechanic support (Pre-Fight)' },
  { stackId: 'InsuranceToken', name: 'Insurance Token', priceCr: 800, quality: 100, effect: '-50% boss death fee (Passive)' },
  { stackId: 'LuckBooster', name: 'Luck Booster', priceCr: 350, quality: 100, effect: '+25% extra loot on boss win (Pre-Fight)' },
  { stackId: 'PatchKit', name: 'Patch Kit', priceCr: 150, quality: 100, effect: 'Restores 30 vehicle condition (timed repair job)' },
  { stackId: 'GenericFuelCell', name: 'Generic Fuel Cell', priceCr: 40, quality: 100, effect: '+100 Vehicle Fuel (profile tank)' },
];

// Daily rotation: 2 consumables + 1 mat/essence (UTC-date seeded in Chef, exact twin of src/lib/vendor/catalog.ts)
export interface ChefVendorCatalogEntry {
  id: string;
  name: string;
  kind: 'consumable' | 'material' | 'essence';
  priceCr: number;
  rarity: Rarity;
  desc: string;
}

export const CHEF_VENDOR_ROTATION_CONSUMABLES: ChefVendorCatalogEntry[] = [
  { id: 'MedKitRefined', name: 'Med Kit (Refined)', kind: 'consumable', priceCr: 600, rarity: 'rare', desc: 'Enhanced HP survival restore (Auto <50% HP)' },
  { id: 'NanoSwarm', name: 'Nano Swarm', kind: 'consumable', priceCr: 800, rarity: 'epic', desc: 'Sustained nano-repair & combat utility' },
  { id: 'AdrenalineShot', name: 'Adrenaline Shot', kind: 'consumable', priceCr: 1200, rarity: 'epic', desc: '1.25x survival multiplier (Emergency)' },
  { id: 'HighCapacityAmmoPack', name: 'High-Capacity Ammo Pack', kind: 'consumable', priceCr: 375, rarity: 'uncommon', desc: 'Extended uninterrupted fire window' },
  { id: 'ArmorPiercingAmmo', name: 'Armor-Piercing Ammo', kind: 'consumable', priceCr: 400, rarity: 'rare', desc: '+Armor shred during combat' },
  { id: 'IncendiaryAmmo', name: 'Incendiary Ammo', kind: 'consumable', priceCr: 450, rarity: 'rare', desc: 'Bonus Fire damage rounds' },
  { id: 'ShockAmmo', name: 'Shock Ammo', kind: 'consumable', priceCr: 450, rarity: 'rare', desc: 'Bonus Shock damage vs shields' },
  { id: 'CorrosiveAmmo', name: 'Corrosive Ammo', kind: 'consumable', priceCr: 450, rarity: 'rare', desc: 'Bonus Corrosive damage vs armor' },
  { id: 'CryoAmmo', name: 'Cryo Ammo', kind: 'consumable', priceCr: 450, rarity: 'rare', desc: 'Bonus Cryo damage rounds' },
  { id: 'VoidAmmo', name: 'Void Ammo', kind: 'consumable', priceCr: 700, rarity: 'epic', desc: 'Bonus Void damage rounds' },
  { id: 'EMPCharge', name: 'EMP Charge', kind: 'consumable', priceCr: 650, rarity: 'rare', desc: 'Heavy shield-break ordnance charge' },
  { id: 'CorrosiveCharge', name: 'Corrosive Charge', kind: 'consumable', priceCr: 650, rarity: 'rare', desc: 'Heavy armor-break ordnance charge' },
  { id: 'PhaseShiftGrenade', name: 'Phase Shift Grenade', kind: 'consumable', priceCr: 1000, rarity: 'epic', desc: 'High-impact phase ordnance charge' },
  { id: 'MagnetizedPayload', name: 'Magnetized Payload', kind: 'consumable', priceCr: 650, rarity: 'rare', desc: 'High-accuracy magnetized ordnance' },
  { id: 'OverchargeStim', name: 'Overcharge Stim', kind: 'consumable', priceCr: 800, rarity: 'epic', desc: '+DPS burst stim (Pre-Fight)' },
  { id: 'TargetPainter', name: 'Target Painter', kind: 'consumable', priceCr: 600, rarity: 'rare', desc: '+15% DPS (+20% crit) Pre-Fight' },
  { id: 'Jammer', name: 'Jammer', kind: 'consumable', priceCr: 750, rarity: 'rare', desc: 'Disrupts enemy attack cadence' },
  { id: 'SignalScrambler', name: 'Signal Scrambler', kind: 'consumable', priceCr: 500, rarity: 'uncommon', desc: 'Reduces incoming boss pressure' },
  { id: 'LootBeacon', name: 'Loot Beacon', kind: 'consumable', priceCr: 900, rarity: 'epic', desc: 'Boosts loot drop yield' },
  { id: 'DataSkimmer', name: 'Data Skimmer', kind: 'consumable', priceCr: 900, rarity: 'epic', desc: 'Boosts XP & credit yield' },
  { id: 'SalvageContract', name: 'Salvage Contract', kind: 'consumable', priceCr: 700, rarity: 'rare', desc: 'Boosts scrap yield' },
  { id: 'WorkshopRushTicket', name: 'Workshop Rush Ticket', kind: 'consumable', priceCr: 1000, rarity: 'epic', desc: 'Speeds up workshop crafting jobs' },
];

export const CHEF_VENDOR_MATERIALS: ChefVendorCatalogEntry[] = [
  { id: 'BallisticParts', name: 'Ballistic Parts', kind: 'material', priceCr: 15, rarity: 'uncommon', desc: 'Base weapon crafting material' },
  { id: 'ReactiveComponents', name: 'Reactive Components', kind: 'material', priceCr: 20, rarity: 'uncommon', desc: 'Base ordnance & stim material' },
  { id: 'TechFragments', name: 'Tech Fragments', kind: 'material', priceCr: 35, rarity: 'rare', desc: 'Shield & tech crafting material' },
  { id: 'VoidDust', name: 'Void Dust', kind: 'material', priceCr: 75, rarity: 'epic', desc: 'High-tier void crafting material' },
  { id: 'IgnitionFluid', name: 'Ignition Fluid', kind: 'essence', priceCr: 30, rarity: 'rare', desc: 'Fire elemental essence' },
  { id: 'ConduitWire', name: 'Conduit Wire', kind: 'essence', priceCr: 30, rarity: 'rare', desc: 'Shock elemental essence' },
  { id: 'AcidCompound', name: 'Acid Compound', kind: 'essence', priceCr: 30, rarity: 'rare', desc: 'Corrosive elemental essence' },
  { id: 'CryoGel', name: 'Cryo Gel', kind: 'essence', priceCr: 30, rarity: 'rare', desc: 'Cryo elemental essence' },
  { id: 'VoidEssence', name: 'Void Essence', kind: 'essence', priceCr: 90, rarity: 'epic', desc: 'Void elemental essence' },
];

function chefVendorHash(str: string): number {
  let h = 1779033703;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

function chefVendorHashOrder(dateKey: string, domain: string, keys: readonly string[]): string[] {
  return [...keys].sort((a, b) => {
    const ha = chefVendorHash(`${domain}:${dateKey}:${a}`);
    const hb = chefVendorHash(`${domain}:${dateKey}:${b}`);
    return ha - hb || (a < b ? -1 : a > b ? 1 : 0);
  });
}

export interface ChefVendorDailyStock {
  dateKey: string;
  itemOfTheDay: {
    itemKey: string;
    name: string;
    basePriceCr: number;
    discountedPriceCr: number;
    rarity: Rarity;
    desc: string;
  };
  rotating: Array<{
    id: string;
    itemKey: string;
    name: string;
    kind: 'consumable' | 'material' | 'essence';
    rarity: Rarity;
    basePriceCr: number;
    priceCr: number;
    isItemOfTheDay: boolean;
    desc: string;
  }>;
}

/** Deterministic UTC-date-seeded Marla Quill stock matching Chef's src/lib/vendor/catalog.ts & SQL cc_vendor_rotation. */
export function getChefVendorDailyStock(date: Date = new Date()): ChefVendorDailyStock {
  const dateKey = date.toISOString().slice(0, 10);
  const rotConsumables = chefVendorHashOrder(
    dateKey,
    'vendor-rotation',
    CHEF_VENDOR_ROTATION_CONSUMABLES.map((c) => c.id),
  ).slice(0, 2);
  const rotMaterials = chefVendorHashOrder(
    dateKey,
    'vendor-rotation',
    CHEF_VENDOR_MATERIALS.map((m) => m.id),
  ).slice(0, 1);

  const stapleOrder = [
    'MedKit',
    'ShieldCell',
    'AmmoPack',
    'OrdnanceCharge',
    'BossScanner',
    'InsuranceToken',
    'LuckBooster',
    'GenericFuelCell',
    'PatchKit',
  ];
  const featuredPool = [...stapleOrder, ...rotConsumables];
  const iotdKey = chefVendorHashOrder(dateKey, 'vendor-iotd', featuredPool)[0] ?? 'MedKit';

  const lookupEntry = (key: string): ChefVendorCatalogEntry => {
    const rot = CHEF_VENDOR_ROTATION_CONSUMABLES.find((c) => c.id === key);
    if (rot) return rot;
    const mat = CHEF_VENDOR_MATERIALS.find((m) => m.id === key);
    if (mat) return mat;
    const st = VENDOR_STAPLES.find((s) => s.stackId === key);
    return {
      id: key,
      name: st?.name ?? key,
      kind: 'consumable',
      priceCr: st?.priceCr ?? 250,
      rarity: 'uncommon',
      desc: st?.effect ?? 'Marla Quill vendor staple (100% quality)',
    };
  };

  const iotdEntry = lookupEntry(iotdKey);
  const rotatingKeys = [...rotConsumables, ...rotMaterials];
  const rotating = rotatingKeys.map((key) => {
    const entry = lookupEntry(key);
    const isIotd = key === iotdKey;
    return {
      id: key,
      itemKey: key,
      name: entry.name,
      kind: entry.kind,
      rarity: entry.rarity,
      basePriceCr: entry.priceCr,
      priceCr: isIotd ? Math.floor(entry.priceCr * 0.75) : entry.priceCr,
      isItemOfTheDay: isIotd,
      desc: entry.desc,
    };
  });

  return {
    dateKey,
    itemOfTheDay: {
      itemKey: iotdEntry.id,
      name: iotdEntry.name,
      basePriceCr: iotdEntry.priceCr,
      discountedPriceCr: Math.floor(iotdEntry.priceCr * 0.75),
      rarity: iotdEntry.rarity,
      desc: iotdEntry.desc,
    },
    rotating,
  };
}

// Legacy static fallback array kept for MockGameService compatibility
export const VENDOR_ROTATING_STOCK = [
  { id: 'rot_1', kind: 'stack' as const, stackId: 'TargetPainter', name: 'Target Painter (x2)', qty: 2, rarity: 'rare' as Rarity, priceCr: 320, desc: '+15% DPS (+20% crit) Pre-Fight' },
  { id: 'rot_2', kind: 'stack' as const, stackId: 'AdrenalineShot', name: 'Adrenaline Shot', qty: 1, rarity: 'epic' as Rarity, priceCr: 480, desc: '1.25x survival multiplier (Emergency)' },
  { id: 'rot_3', kind: 'stack' as const, stackId: 'BallisticParts', name: 'Ballistic Parts (x3)', qty: 3, rarity: 'uncommon' as Rarity, priceCr: 270, desc: 'Base weapon crafting material' },
];

// Rep Desk: thresholds 500 / 2,000 / 5,000 / 11,000 / 25,000; tributes CHARGED 5k / 15k / 40k / 100k / 250k cr (OD-10)
export const REP_RANK_THRESHOLDS = [500, 2000, 5000, 11000, 25000];

export const REP_RANK_TRIBUTES: Array<{ rank: number; tributeCr: number; bonus: string }> = [
  { rank: 1, tributeCr: 5000, bonus: '5,000 Cr Tribute · Unlocks Rank-1 Rep Shelf' },
  { rank: 2, tributeCr: 15000, bonus: '15,000 Cr Tribute · Unlocks Exclusive Manufacturer Recipe' },
  { rank: 3, tributeCr: 40000, bonus: '40,000 Cr + Rare Item · Unlocks Rig Colors Cosmetic' },
  { rank: 4, tributeCr: 100000, bonus: '100,000 Cr + Epic Item · Unlocks Weekly Parts Crate' },
  { rank: 5, tributeCr: 250000, bonus: '250,000 Cr + Epic Item · Unlocks Weekly Signature Order' },
];

// Canonical Chef Rank-1 Rep Shelf offers (exact match to src/content/manufacturerStanding.ts STANDING_SHELF_TYPES)
export type RepShelfOffer =
  | { id: string; maker: ManufacturerId; minRank: number; name: string; priceCr: number; kind: 'stack'; stackId: string; qty: number; desc: string }
  | { id: string; maker: ManufacturerId; minRank: number; name: string; priceCr: number; kind: 'gear'; slot: GearSlot; rarity: Rarity; desc: string };

export const REP_SHELF_ITEMS: RepShelfOffer[] = [
  { id: 'shelf:Redline', maker: 'redline' as ManufacturerId, minRank: 1, name: 'Overcharge Stim', priceCr: 800, kind: 'stack' as const, stackId: 'OverchargeStim', qty: 1, desc: 'Redline Rep Shelf · 100% quality, always in stock.' },
  { id: 'shelf:Ironwood', maker: 'ironwood' as ManufacturerId, minRank: 1, name: 'Boss Scanner', priceCr: 600, kind: 'stack' as const, stackId: 'BossScanner', qty: 1, desc: 'Ironwood Rep Shelf · 100% quality, always in stock.' },
  { id: 'shelf:BlastForge', maker: 'blastforge' as ManufacturerId, minRank: 1, name: 'Ordnance Charge', priceCr: 400, kind: 'stack' as const, stackId: 'OrdnanceCharge', qty: 1, desc: 'BlastForge Rep Shelf · 100% quality, always in stock.' },
  { id: 'shelf:Prismatek', maker: 'prismatek' as ManufacturerId, minRank: 1, name: 'Void Ammo', priceCr: 700, kind: 'stack' as const, stackId: 'VoidAmmo', qty: 1, desc: 'Prismatek Rep Shelf · 100% quality, always in stock.' },
  { id: 'shelf:ThrowTech', maker: 'throwtech' as ManufacturerId, minRank: 1, name: 'Magnetized Payload', priceCr: 650, kind: 'stack' as const, stackId: 'MagnetizedPayload', qty: 1, desc: 'ThrowTech Rep Shelf · 100% quality, always in stock.' },
  { id: 'shelf:HelixWorks', maker: 'helixworks' as ManufacturerId, minRank: 1, name: 'Luck Booster', priceCr: 350, kind: 'stack' as const, stackId: 'LuckBooster', qty: 1, desc: 'HelixWorks Rep Shelf · 100% quality, always in stock.' },
];

export const ACTIVITY_LOG_TAGS: ActivityLogTag[] = [
  'Loot',
  'Kills',
  'Boss',
  'Caches',
  'Craft',
  'Market',
  'Earnings',
  'Away',
  'Salvage',
  'Dispatch',
  'Extraction',
  'Services',
  'Endless',
  'System',
];

export const FIELD_MANUAL_STEPS: Array<{ title: string; body: string; tab: TabId; cta: string }> = [
  { title: '1. 3s Authoritative Tick & Visual Pacing', body: 'Chef settles roaming combat on an authoritative 3-second server tick (batched up to 20 ticks), while the stage animates smoothly at 1s visual pacing. Dispatch and Research progress in parallel.', tab: 'home', cta: 'Go to Home Stage' },
  { title: '2. Four Hunters, One Account', body: 'Switch freely between Vesper Cole (Gunslinger), Silas Boone (Demolition), Josie Lode (Scavenger), and Doc Sutter (Fixer). Inventory & Level are shared (12,480,235 XP to Lv.100); each Hunter keeps their own 22-node tree (88 nodes total, costs 1/3/5, budget = level - 1) and 5 build presets.', tab: 'hunter', cta: 'Open Hunter Roster' },
  { title: '3. Pneumatic Combat & Elements', body: 'Match your weapon Element (Kinetic, Fire, Shock, Corrosive, Cryo, Void) to enemy weaknesses (x1.3 weak / x0.7 resist / x1.0 neutral, first match only). Secondary weapon counts at 30%.', tab: 'gear', cta: 'Check Loadout & Elements' },
  { title: '4. Bosses, Endless & Extraction', body: '13 sequential Bosses are the primary Legendary chase (10% dedicated drop chance on the guaranteed boss roll). Endless Depth 250 cap pays 50% on death; Extraction runs 10-min passes in the 7 roaming areas (192 draws/hr, 0.75x XP).', tab: 'home', cta: 'Open Home Modes' },
  { title: '5. Workshop & Service Boards', body: '90 crafting recipes at Home -> Craft (0.775x roaming XP/unit; Gear Frames 90/150/240m). Bench expands from 1+5 to 3+15 wide mode when Banked Time > 0 (+1h per ad, 24h cap). Fixer Overclock instantly completes the in-progress unit on every active bench.', tab: 'home', cta: 'Open Craft Bench' },
  { title: '6. Market, Marla Quill & Safety', body: 'Player Market uses a 5% destroyed fee + 25 Scrap refundable deposit. Marla Quill Vendor is open to guests with 9 flat staples, daily rotation, and -25% Item of the Day.', tab: 'market', cta: 'Open Market' },
  { title: '7. Long-Term Legendary Hunt', body: 'CyberCaches roll 60% Rare / 32% Epic / 8% Legendary from the 8 Cache-Forge eligible effects; Bosses hold the 17 dedicated boss-only effects (10% dedicated drop); Roaming areas carry 0.1–0.2 Legendary drop weights.', tab: 'hunter', cta: 'Open Cache Rank & Proofs' },
];

export const GLOSSARY_ENTRIES = [
  { term: 'Escrow', def: 'Loot & credits earned during Endless (level*6 XP, x22 cr, x0.5 scrap, +4%/depth). Bank & Leave for 100%; death/abandon pays 50%.' },
  { term: 'Legendary Odds', def: 'CyberCache: 60% Rare / 32% Epic / 8% Legendary. Boss Dedicated Drop: 10% on the guaranteed boss roll. Roaming Area Legendary Weights: 0.1 (Dustwaste/Redline), 0.15 (Ironwood), 0.2 (BlastForge/Prismatek/ThrowTech/HelixWorks).' },
  { term: 'Two-Tap Confirm', def: 'Safety confirmation required on >=5,000 Cr buys, salvaging, cancellations, respecs, and turn-ins.' },
  { term: 'Legendary Core', def: 'Minted ONLY by salvaging Legendary gear (1 base, +1 at Lv25+, +1 at Lv50+, +1 if effect, max 4). Used for Reforging.' },
  { term: 'Bench-Time Bank', def: 'Stored workshop seconds (+1h per rewarded ad, 24h cap) that unlock 3-running / 15-queued wide bench mode.' },
  { term: 'Coverage Window', def: 'Roaming consumables like Ammo Pack run in 10-minute windows, charging on completion and auto-cycling while stock lasts.' },
  { term: 'Calibration Core', def: 'Component used on the Shield Tech Board to reroll shield behavior (Standard, Nova, Absorb, Amp, Turtle) via timed bench job.' },
];

export const WORLD_PULSE_EVENTS = [
  { id: 'wp_1', title: 'Dustwaste Heatwave', zone: 'Dustwaste Frontier', effect: 'Daily UTC Hot Area · +25% Credit & XP yield on active Roam ticks', tone: 'amber' as const },
  { id: 'wp_2', title: 'Foundry Pressure Surge', zone: 'Workshop Bench', effect: 'Fixer Overclock instant unit completion & wide bench time active', tone: 'cyan' as const },
  { id: 'wp_3', title: 'Relay Exchange Boom', zone: 'Market & Rep Desk', effect: 'Marla Quill Daily Rotation refreshed · Rep Turn-ins active', tone: 'green' as const },
];

export interface WeeklyRaceDef {
  id: string;
  name: string;
  metric: string;
  leader: string;
  leaderVal: string;
  yourRank: number;
  yourVal: string;
  rankings: Array<{ rank: number; handle: string; value: string; reward: string }>;
}

export const WEEKLY_RACES: Array<WeeklyRaceDef & { rankDelta: number }> = [
  { id: 'race_kills', name: 'Scrapyard Cull', metric: 'Drones Scrapped', leader: '@RustViper', leaderVal: '4,820', yourRank: 14, rankDelta: 2, yourVal: '312', rankings: [{ rank: 1, handle: '@RustViper', value: '4,820', reward: '3 Keys + 25% Buff/48h' }, { rank: 2, handle: '@AshRunner', value: '4,410', reward: '2 Keys + 20% Buff/36h' }] },
  { id: 'race_endless', name: 'Chaos Depth Push', metric: 'Max Depth', leader: '@IronMaw', leaderVal: 'Depth 42', yourRank: 9, rankDelta: 1, yourVal: 'Depth 9', rankings: [{ rank: 1, handle: '@IronMaw', value: 'Depth 42', reward: '3 Keys + 25% Buff/48h' }, { rank: 2, handle: '@PrismAce', value: 'Depth 38', reward: '2 Keys + 20% Buff/36h' }] },
  { id: 'race_boss', name: 'Goliath Bounties', metric: 'Bosses Cleared', leader: '@KilnBreaker', leaderVal: '61', yourRank: 19, rankDelta: -1, yourVal: '6', rankings: [{ rank: 1, handle: '@KilnBreaker', value: '61', reward: '3 Keys + 25% Buff/48h' }, { rank: 2, handle: '@ThrowStrip', value: '54', reward: '2 Keys + 20% Buff/36h' }] },
  { id: 'race_craft', name: 'Foundry Output', metric: 'Items Forged', leader: '@BrassForge', leaderVal: '215', yourRank: 11, rankDelta: 3, yourVal: '28', rankings: [{ rank: 1, handle: '@BrassForge', value: '215', reward: '3 Keys + 25% Buff/48h' }, { rank: 2, handle: '@AlloyBench', value: '190', reward: '2 Keys + 20% Buff/36h' }] },
  { id: 'race_salvage', name: 'Scrap Baron', metric: 'Scrap Reclaimed', leader: '@MagnetTrail', leaderVal: '84.2K', yourRank: 22, rankDelta: 0, yourVal: '4.1K', rankings: [{ rank: 1, handle: '@MagnetTrail', value: '84.2K', reward: '3 Keys + 25% Buff/48h' }] },
  { id: 'race_extract', name: 'Deep Delver', metric: 'Vault Passes', leader: '@SubSurface', leaderVal: '128', yourRank: 16, rankDelta: 2, yourVal: '11', rankings: [{ rank: 1, handle: '@SubSurface', value: '128', reward: '3 Keys + 25% Buff/48h' }] },
  { id: 'race_market', name: 'Trade Mogul', metric: 'Market Volume', leader: '@AmberBroker', leaderVal: '640K Cr', yourRank: 28, rankDelta: -2, yourVal: '12.4K Cr', rankings: [{ rank: 1, handle: '@AmberBroker', value: '640K Cr', reward: '3 Keys + 25% Buff/48h' }] },
  { id: 'race_proofs', name: 'Proof Collector', metric: 'Proofs Unlocked', leader: '@VaultArchivist', leaderVal: '79/81', yourRank: 12, rankDelta: 1, yourVal: '7/81', rankings: [{ rank: 1, handle: '@VaultArchivist', value: '79/81', reward: '3 Keys + 25% Buff/48h' }] },
];

export interface ProofDef {
  index: number;
  name: string;
  category: 'Weapons' | 'Bosses' | 'Zones' | 'Foundry' | 'Relics';
  desc: string;
  sourceHint: string;
  family?: 'legendary_effect' | 'boss' | 'weapon_frame' | 'named_elite';
  entryKey?: string;
}

const CANONICAL_NAMED_ELITES: ReadonlyArray<{ areaId: string; areaName: string; eliteName: string }> = [
  { areaId: 'dustwaste_frontier', areaName: 'Dustwaste Frontier', eliteName: 'Silt Marshal' },
  { areaId: 'redline_circuit', areaName: 'Redline Circuit', eliteName: 'Pursuit Prime' },
  { areaId: 'ironwood_bastion', areaName: 'Ironwood Bastion', eliteName: 'Thornwarden' },
  { areaId: 'blastforge_yards', areaName: 'BlastForge Yards', eliteName: 'Slag Herald' },
  { areaId: 'prismatek_reactor', areaName: 'Prismatek Reactor', eliteName: 'Phase Revenant' },
  { areaId: 'throwtech_dumpnet', areaName: 'ThrowTech Dumpnet', eliteName: 'Heap Warden' },
  { areaId: 'helixworks_labyrinth', areaName: 'HelixWorks Labyrinth', eliteName: 'Specimen Zero' },
];

const CANONICAL_WEAPON_TYPE_KEYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'Pistol', label: 'Pistol' },
  { key: 'SMG', label: 'SMG' },
  { key: 'AssaultRifle', label: 'Assault Rifle' },
  { key: 'Shotgun', label: 'Shotgun' },
  { key: 'Sniper', label: 'Sniper' },
  { key: 'Launcher', label: 'Launcher' },
];

const CANONICAL_MFG_KEYS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'Redline', label: 'Redline' },
  { key: 'Ironwood', label: 'Ironwood' },
  { key: 'BlastForge', label: 'BlastForge' },
  { key: 'Prismatek', label: 'Prismatek' },
  { key: 'ThrowTech', label: 'ThrowTech' },
  { key: 'HelixWorks', label: 'HelixWorks' },
];

export const PROOF_CATALOG: ProofDef[] = (() => {
  const entries: ProofDef[] = [];
  let idx = 0;
  // 0..24: 25 Legendary Effects
  for (const eff of ALL_LEGENDARY_EFFECTS) {
    entries.push({
      index: idx++,
      name: eff.name,
      category: 'Relics',
      desc: eff.desc,
      sourceHint: eff.cacheForgeEligible ? 'Cache-Forged or Boss Drops' : 'Boss Drop Exclusive',
      family: 'legendary_effect',
      entryKey: eff.id,
    });
  }
  // 25..37: 13 Foundry Bosses
  for (const b of BOSSES) {
    entries.push({
      index: idx++,
      name: b.name,
      category: 'Bosses',
      desc: `${b.title} · Tier ${b.order} (Lv.${b.level})`,
      sourceHint: `Defeat ${b.name} in the Boss Arena`,
      family: 'boss',
      entryKey: b.id,
    });
  }
  // 38..73: 36 Legendary Weapon Frames (6 weapon types × 6 manufacturers)
  for (const wt of CANONICAL_WEAPON_TYPE_KEYS) {
    for (const mfg of CANONICAL_MFG_KEYS) {
      entries.push({
        index: idx++,
        name: `${mfg.label} ${wt.label}`,
        category: 'Weapons',
        desc: `Legendary ${wt.label} forged by ${mfg.label}.`,
        sourceHint: `Acquire any Legendary ${mfg.label} ${wt.label}`,
        family: 'weapon_frame',
        entryKey: `${wt.key}:${mfg.key}`,
      });
    }
  }
  // 74..80: 7 Named Elites
  for (const ne of CANONICAL_NAMED_ELITES) {
    entries.push({
      index: idx++,
      name: ne.eliteName,
      category: 'Zones',
      desc: `Named elite of ${ne.areaName}.`,
      sourceHint: `Down an elite escalation while roaming ${ne.areaName}`,
      family: 'named_elite',
      entryKey: ne.areaId,
    });
  }
  return entries;
})();

export const APP_VERSION = 'v1.6.0';

export const CHANGELOG_ENTRIES: Array<{ version: string; date: string; highlights: string[] }> = [
  {
    version: 'v1.6.0',
    date: 'Current Build',
    highlights: [
      'Canonical Chef Data Alignment (Slice 0): Vesper Cole / Silas Boone / Josie Lode / Doc Sutter, 88-node skill trees (1/3/5 costs, level - 1 budget), 12,480,235 XP curve, 25 canonical legendary effects, 7 areas, 13 bosses, 7 Cache Rank tracks.',
      'Combat & Endless: Damage Breakdown popover, Elemental Matchup Cheat-Sheet, Boss Intel Law (raw stats/mechanics only), Action Skill Auto-Fire, Escrow Risk Meter & 5th-depth milestones.',
      'Gear & Crafting: Junk tagging + Bulk Sell/Salvage, Saved Filter Presets, Preset Loadout Diff Preview, Batch ETA, Recipe Pinning & Legacy Archive toggle.',
      'Market & Progression: 7-day Price Sparklines, Deal Badges, Watchlist, One-Tap Relist, Vendor Buy-to-Cap, Skill Build Planner + Templates, Research 4x3 Tree, Open 5x Caches & 60s First-Run Tour.',
    ],
  },
  {
    version: 'v1.5.0',
    date: 'Prior Release',
    highlights: [
      '88-node per-Hunter Skill Trees, 13 sequential Foundry Bosses, Chaos Chamber Endless (D-250 cap), and 90 Workshop Craft Recipes.',
      'Marla Quill Vendor, Player Market with 5% fee + 25 Scrap deposit, Repair & Shield Tech Service Boards, and 81 Collection Proofs.',
    ],
  },
];

export type SkillTemplateId = 'glass_cannon' | 'idle_tank' | 'boss_melter';

export interface SkillTemplateDef {
  id: SkillTemplateId;
  label: string;
  desc: string;
  nodeIds: string[];
}

export const SKILL_BUILD_TEMPLATES: Record<HunterId, SkillTemplateDef[]> = {
  vesper: [
    { id: 'glass_cannon', label: 'Quickdraw Speed', desc: 'Weapon DMG, Speedloader & Death by a Thousand Cuts', nodeIds: ['gs_dmg_1', 'gs_critdmg_1', 'gs_shield_1', 'gs_speed_2', 'gs_major_2', 'gs_status_2', 'gs_keystone'] },
    { id: 'idle_tank', label: 'Elemental Overclock', desc: 'Status, Shield Break & Elemental Overclock', nodeIds: ['gs_speed_1', 'gs_status_1', 'gs_crit_2', 'gs_boss_2', 'gs_major_4', 'gs_speed_3', 'gs_keystone'] },
    { id: 'boss_melter', label: 'Deadeye Boss', desc: 'Crit, Focus Fire, Weakspot Analysis & Keystone', nodeIds: ['gs_crit_1', 'gs_boss_1', 'gs_dmg_2', 'gs_critdmg_2', 'gs_major_3', 'gs_speed_4', 'gs_keystone'] },
  ],
  silas: [
    { id: 'glass_cannon', label: 'Cluster Ordnance', desc: 'Ordnance DMG, Cluster Bombs & Unstable Power', nodeIds: ['demo_armor_1', 'demo_shield_1', 'demo_exp_2', 'demo_shield_2', 'demo_major_4', 'demo_cons_3', 'demo_keystone'] },
    { id: 'idle_tank', label: 'Concussive Breacher', desc: 'Stagger, Breaching Charge & Concussive Payload', nodeIds: ['demo_ord_1', 'demo_stag_1', 'demo_ord_2', 'demo_stag_2', 'demo_major_1', 'demo_cons_5', 'demo_keystone'] },
    { id: 'boss_melter', label: 'Scorched Earth', desc: 'Explosive, Armor Break, Scorched Earth & Unstable Power', nodeIds: ['demo_exp_1', 'demo_heavy_1', 'demo_armor_2', 'demo_heavy_2', 'demo_major_3', 'demo_cons_2', 'demo_keystone'] },
  ],
  josie: [
    { id: 'glass_cannon', label: 'Lucky Prospector', desc: 'Rare Drop, Encrypted Payloads, Lucky Find & King of Scrap', nodeIds: ['scav_drop_1', 'scav_qty_1', 'scav_cache_1', 'scav_drop_2', 'scav_major_4', 'scav_wpn_1', 'scav_keystone'] },
    { id: 'idle_tank', label: 'Nomad Watch', desc: 'Offline Earnings, Fine Print & King of Scrap', nodeIds: ['scav_idle_1', 'scav_cons_1', 'scav_idle_2', 'scav_cons_2', 'scav_major_2', 'scav_wpn_2', 'scav_keystone'] },
    { id: 'boss_melter', label: 'Scrap Baron', desc: "Scrap Yield, Hoarder's Instinct & Market Manipulator", nodeIds: ['scav_scrap_1', 'scav_fee_1', 'scav_scrap_2', 'scav_qty_2', 'scav_major_1', 'scav_crit_1', 'scav_keystone'] },
  ],
  doc: [
    { id: 'glass_cannon', label: 'Master Artificer', desc: "Craft Speed, Craft Quality, Master Artificer & Sutter's Hands", nodeIds: ['fix_craft_time_1', 'fix_quality_1', 'fix_vehicle_fuel_1', 'fix_repair_speed_2', 'fix_major_1', 'fix_ord_1', 'fix_keystone'] },
    { id: 'idle_tank', label: 'Fleet Engineer', desc: "Repair Speed, Fleet Engineer, Second Shift & Sutter's Hands", nodeIds: ['fix_repair_speed_1', 'fix_repair_eff_1', 'fix_craft_time_2', 'fix_repair_eff_2', 'fix_major_2', 'fix_exp_1', 'fix_keystone'] },
    { id: 'boss_melter', label: 'House Brand', desc: "Vendor Buyback, House Brand & Sutter's Hands", nodeIds: ['fix_vendor_1', 'fix_vehicle_yield_1', 'fix_quality_2', 'fix_vehicle_yield_2', 'fix_major_3', 'fix_stag_1', 'fix_keystone'] },
  ],
};

export interface RivalProfileDef {
  handle: string;
  hunterName: string;
  archetype: string;
  level: number;
  power: number;
  weapon: string;
  shield: string;
  proofCount: number;
  trophies: number[];
}

export const RIVAL_PROFILES: Record<string, RivalProfileDef> = {
  '@RustViper': { handle: '@RustViper', hunterName: 'Vesper Cole', archetype: 'Gunslinger', level: 72, power: 1840, weapon: 'Ricochet Gospel Repeater', shield: 'Prismatek Nova Bulkhead', proofCount: 68, trophies: [0, 12, 24] },
  '@AshRunner': { handle: '@AshRunner', hunterName: 'Josie Lode', archetype: 'Scavenger', level: 68, power: 1690, weapon: 'Salvage Rights Scattergun', shield: 'Aegis Absorb Shell', proofCount: 62, trophies: [4, 19, 31] },
  '@IronMaw': { handle: '@IronMaw', hunterName: 'Silas Boone', archetype: 'Demolition', level: 78, power: 2120, weapon: 'Glass Sun Siege Launcher', shield: 'Ironwood Turtle Ward', proofCount: 71, trophies: [1, 15, 44] },
  '@PrismAce': { handle: '@PrismAce', hunterName: 'Doc Sutter', archetype: 'Fixer', level: 74, power: 1960, weapon: 'Thunder Receipt Arc Beam', shield: 'Amp Capacitor Frame', proofCount: 66, trophies: [7, 22, 50] },
  '@KilnBreaker': { handle: '@KilnBreaker', hunterName: 'Silas Boone', archetype: 'Demolition', level: 81, power: 2290, weapon: 'Vaultkeeper Core Mortar', shield: 'Nova Alloy Barrier', proofCount: 74, trophies: [2, 28, 61] },
  '@BrassForge': { handle: '@BrassForge', hunterName: 'Doc Sutter', archetype: 'Fixer', level: 65, power: 1610, weapon: 'Foundry-Grade Repeater', shield: 'Standard Bulkhead', proofCount: 59, trophies: [3, 18, 40] },
  '@VaultArchivist': { handle: '@VaultArchivist', hunterName: 'Josie Lode', archetype: 'Scavenger', level: 88, power: 2540, weapon: 'Market Crash Void Sniper', shield: 'Prismatek Nova Frame', proofCount: 79, trophies: [10, 45, 78] },
};


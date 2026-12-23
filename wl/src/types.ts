// Strongly-typed domain models for CyberCache: Wasteland Loot
// Designed so MockGameService can be swapped cleanly for a REST/WebSocket backend client.

export type TabId = 'home' | 'gear' | 'market' | 'hunter';
export type ActivityMode = 'roam' | 'boss' | 'endless' | 'extract' | 'craft';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type ElementType = 'kinetic' | 'fire' | 'shock' | 'corrosive' | 'cryo' | 'void';
export type ManufacturerId = 'redline' | 'ironwood' | 'blastforge' | 'prismatek' | 'throwtech' | 'helixworks';
export type WeaponType = 'Pistol' | 'SMG' | 'Shotgun' | 'Sniper' | 'Launcher' | 'Beam';

export type GearSlot =
  | 'primary'
  | 'secondary'
  | 'heavy'
  | 'ordnance'
  | 'shield'
  | 'classMod'
  | 'relic';

export type HunterId = 'vesper' | 'silas' | 'josie' | 'doc';
export type ShieldBehavior = 'Standard' | 'Nova' | 'Absorb' | 'Amp' | 'Turtle';
export type RiskSetting = 'Conservative' | 'Balanced' | 'Greedy' | 'AllIn';
export type FinishTier = 'Worn' | 'Standard' | 'Pristine';
export type TintId = 'arctic' | 'void' | 'amber' | 'crimson' | 'cobalt' | 'emerald' | 'chrome';

export type ActivityLogTag =
  | 'Loot'
  | 'Kills'
  | 'Boss'
  | 'Caches'
  | 'Craft'
  | 'Market'
  | 'Earnings'
  | 'Away'
  | 'Salvage'
  | 'Dispatch'
  | 'Extraction'
  | 'Services'
  | 'Endless'
  | 'System';

export type WeaponPartSlot = 'barrel' | 'receiver' | 'grip' | 'sight' | 'magazine' | 'muzzle';

export type AffixTier = 1 | 2 | 3 | 4 | 5;

export interface AffixRoll {
  id: string;
  label: string;
  statKey: string;
  value: number;
  tier: AffixTier;
  rollPct: number; // 1-100% roll quality
  reforgeable?: boolean;
}

export type GlitchBehaviorId = 'split_shot' | 'ammo_regen' | 'ricochet' | 'overcharge';

export type QuirkTrigger =
  | 'action_skill'
  | 'on_kill'
  | 'low_shield'
  | 'full_shield'
  | 'periodic'
  | 'crit'
  | 'boss'
  | 'passive'
  | 'elemental'
  | 'reload';

export interface WeaponQuirkRoll {
  id: string;
  name: string;
  shortLabel: string;
  desc: string;
  trigger: QuirkTrigger;
  dpsPct?: number;
  fireRatePct?: number;
  critChance?: number;
  critMultPct?: number;
  bossPct?: number;
  mitigationPct?: number;
  shieldPct?: number;
  hpPct?: number;
  lootLuck?: number;
  statusChance?: number;
  procBurstPct?: number;
  procEveryNTicks?: number;
  procElement?: ElementType;
  condition?: 'action_skill' | 'below_50_shield' | 'full_shield' | 'below_50_hp' | 'boss_mode' | 'endless_mode';
}

export type SectorMutatorId =
  | 'corrosive_squall'
  | 'low_gravity'
  | 'drone_swarm'
  | 'ion_storm'
  | 'scrap_surge'
  | 'thermal_vent';

export type EnemyVariantId = 'standard' | 'armored' | 'overcharged' | 'toxic' | 'swift';

export interface WeaponPartRoll {
  slot: WeaponPartSlot;
  manufacturer: ManufacturerId;
  name: string;
  visualStyle: string;
  statSummary: string;
  mods: {
    damagePct?: number;
    fireRatePct?: number;
    pelletBonus?: number;
    recoilPct?: number;
    reloadPct?: number;
    critChance?: number;
    critMultPct?: number;
    statusChance?: number;
    magSizePct?: number;
  };
}

export interface ItemStats {
  power: number;
  damage?: number;
  fireRate?: number;
  critChance?: number;
  pelletCount?: number;
  magSize?: number;
  reloadSec?: number;
  recoil?: number;
  shieldCap?: number;
  rechargeRate?: number;
  armor?: number;
  skillPower?: number;
  lootLuck?: number;
  statusChance?: number;
  mitigationPct?: number;
}

export interface GearItem {
  id: string;
  seed?: number;
  name: string;
  slot: GearSlot;
  weaponType?: WeaponType;
  rarity: Rarity;
  level: number;
  element: ElementType;
  secondaryElement?: ElementType;
  glitchForged?: boolean;
  glitchBehavior?: GlitchBehaviorId;
  manufacturer: ManufacturerId;
  stats: ItemStats;
  affixes: string[];
  affixRolls?: AffixRoll[];
  quirk?: WeaponQuirkRoll;
  legendaryEffect?: string;
  shieldBehavior?: ShieldBehavior;
  rollQuality: number; // 1-100% (Finish tier: Worn <55, Standard 55-84, Pristine 85+)
  parts?: string[];
  weaponParts?: WeaponPartRoll[];
  classModHunter?: HunterId;
  classModBoosts?: Record<string, number>;
  mods?: {
    bossPct?: number;
    wavePct?: number;
    shieldPct?: number;
    armorPct?: number;
    offlinePct?: number;
    dropPct?: number;
    scrapPct?: number;
  };
  locked: boolean;
  /** True when server item_instances.runtime_state === 'in_service' (committed to Dispatch / Service). */
  inService?: boolean;
  junk?: boolean;
  kills?: number;
  createdAt: number;
  valueCr: number;
  salvageScrap: number;
}

export interface StackItem {
  id: string;
  name: string;
  category: 'consumable' | 'material' | 'essence';
  qty: number;
  quality: number; // 0-100%
  effect: string;
  beltRole?: 'pre' | 'mid' | 'emergency';
  durationSec?: number;
  coverageWindowSec?: number;
  sourceHint?: string;
  craftRecipeId?: string;
  valueCr: number;
}

export interface Vehicle {
  id: string;
  name: string;
  tier: Rarity;
  fuel: number;
  maxFuel: number;
  condition: number; // 0-100
  yieldMult: number;
  speedBonus: number;
  assignedToDispatch?: boolean;
}

export interface LoadoutPreset {
  id: string;
  name: string;
  slots: Partial<Record<GearSlot, string>>;
}

export interface SavedInvPreset {
  id: string;
  name: string;
  search: string;
  filterRarity: Rarity | 'all';
  filterSlot: string;
  filterElement: ElementType | 'all';
  junkOnly?: boolean;
}

export interface PinnedGoal {
  kind: 'level' | 'research' | 'craft';
  targetId?: string;
  label: string;
}

export interface DamageBreakdown {
  totalDps: number;
  kineticPct: number;
  elementalPct: number;
  critPct: number;
  legendarySkillPct: number;
  primaryElement: ElementType;
}

export interface IdleEfficiencyBreakdown {
  score: number; // 0-100
  factors: Array<{ label: string; ok: boolean; pts: number }>;
}

export interface HunterState {
  id: HunterId;
  name: string;
  archetype: string;
  treeName: string;
  actionSkillName: string;
  actionSkillDesc: string;
  actionSkillSelected: boolean;
  basePerk: string;
  spritePath: string;
  loadout: Partial<Record<GearSlot, string>>;
  presets: LoadoutPreset[];
  activePresetId: string;
  skillRanks: Record<string, number>; // nodeId -> rank
  masteryRanks: Record<string, number>;
  equippedSkinId: string | null;
  equippedTintId: TintId;
  pinnedTrophies?: number[]; // up to 3 proof indices (legacy/mock)
  pinnedWeaponIds?: string[]; // up to 3 owned weapon UUIDs (Chef /api/profile/showcase-pins)
}

export interface CraftJob {
  id: string;
  recipeId: string;
  name: string;
  kind: 'craft' | 'repair' | 'shieldTech';
  unitsTotal: number;
  unitsDone: number;
  secPerUnit: number;
  elapsedSec: number;
  quality: number;
  targetId?: string; // vehicleId or itemId for service jobs
  fromBehavior?: ShieldBehavior;
  targetBehavior?: ShieldBehavior;
  kitsApplied?: number;
  restoreLabel?: string;
  status: 'running' | 'queued' | 'paused' | 'ready';
}

export interface MarketListing {
  id: string;
  seller: string;
  category: 'gear' | 'consumables' | 'materials' | 'scrap' | 'essences' | 'cores' | 'skins';
  itemName: string;
  rarity: Rarity;
  element?: ElementType;
  manufacturer?: ManufacturerId;
  qty: number;
  unitPriceCr: number;
  gearData?: GearItem;
  stackId?: string;
  skinId?: string;
  isMine?: boolean;
  depositScrap?: number;
  createdAt?: number;
  listingKind?: 'fixed' | 'auction' | 'bundle';
  identityKey?: string;
  auctionEndsAt?: number;
  currentBidCr?: number;
  highestBidder?: string;
  bidCount?: number;
  bundleContents?: string[];
  haggleAllowed?: boolean;
}

export interface MarketBuyOrder {
  id: string;
  buyer: string;
  itemName: string;
  category: MarketListing['category'];
  rarity: Rarity;
  qty: number;
  unitPriceCr: number;
  escrowCr: number;
  isMine?: boolean;
  createdAt: number;
}

export interface HaggleOffer {
  id: string;
  listingId: string;
  itemName: string;
  seller: string;
  offerCr: number;
  counterCr?: number;
  status: 'pending' | 'accepted' | 'countered' | 'declined';
  ts: number;
}

export interface TradeHistoryEntry {
  id: string;
  ts: number;
  side: 'buy' | 'sell';
  itemName: string;
  priceCr: number;
  counterparty: string;
  feeCr?: number;
}

export interface ServiceTicket {
  id: string;
  board: 'repair' | 'shield';
  poster: string;
  targetName: string;
  targetId?: string;
  fromBehavior?: ShieldBehavior;
  toBehavior?: ShieldBehavior;
  rarity: Rarity;
  kitsNeeded: number;
  rewardCr: number;
  tipCr?: number;
  isMine?: boolean;
  isProvider?: boolean;
  reclaimable?: boolean;
  progress?: number;
  createdAt?: number;
  expiresAt?: number;
  status: 'open' | 'accepted' | 'completed';
}

export interface DispatchMission {
  id: string;
  title: string;
  kind: 'foot' | 'courier';
  tier: number;
  durationSec: number;
  elapsedSec: number;
  status: 'available' | 'active' | 'ready';
  assignedVehicleId?: string;
  assignedGearIds: string[];
  rewardPreview: string;
}

export interface ResearchState {
  activeCourseId: string | null;
  elapsedSec: number;
  completedIds: string[];
  justCompletedCourseId: string | null;
}

export interface ContractOrder {
  id: string;
  kind: 'daily' | 'weekly' | 'event';
  title: string;
  progress: number;
  target: number;
  rewardText: string;
  rewardCr: number;
  rewardScrap: number;
  claimed: boolean;
}

export interface RollOddsReceipt {
  baseChance: string;
  luckBonus: string;
  hotBonus: string;
  finalOdds: string;
  seed?: number;
  source: string;
}

export interface ActivityLogEntry {
  id: string;
  ts: number;
  tag: ActivityLogTag;
  text: string;
  rarity?: Rarity;
  odds?: string;
  isPublic?: boolean;
  handle?: string;
  itemSnapshot?: GearItem;
  rollReceipt?: RollOddsReceipt;
}

export type CommendationKind = 'clean_build' | 'fair_trader' | 'clutch_carry';

export interface SocialNotification {
  id: string;
  ts: number;
  kind: 'outbid' | 'sale' | 'commendation' | 'bounty' | 'crew' | 'distress' | 'duel';
  title: string;
  text: string;
  handle?: string;
  read: boolean;
}

export interface RivalBounty {
  id: string;
  targetHandle: string;
  poster: string;
  objective: string;
  metric: 'endless' | 'power' | 'boss';
  targetValue: number;
  rewardCr: number;
  status: 'open' | 'claimed';
  isMine?: boolean;
  createdAt: number;
}

export interface CrewMember {
  handle: string;
  role: string;
  hunterId: HunterId;
  status: string;
  online: boolean;
}

export interface CrewStashItem {
  id: string;
  owner: string;
  item: GearItem;
  borrowedBy: string | null;
}

export interface DeathForensicRecord {
  id: string;
  ts: number;
  enemyName: string;
  location: string;
  enemyElement: ElementType;
  incomingDmgPerTick: number;
  playerMaxHp: number;
  playerMaxShield: number;
  mitigationPct: number;
  cause: string;
  advice: string;
}

export interface ArenaDuelResult {
  opponentHandle: string;
  won: boolean;
  rounds: number;
  creditPot: number;
  playerHpLeft: number;
  opponentHpLeft: number;
  log: string[];
}

export interface SocialState {
  callsign: string;
  allegiance: ManufacturerId | null;
  warPoints: number;
  warStipendClaimed: boolean;
  followedHandles: string[];
  rivalHandles: string[];
  commendationsGiven: Record<string, CommendationKind[]>;
  duelRecord: { wins: number; losses: number };
  notifications: SocialNotification[];
  buyOrders: MarketBuyOrder[];
  haggleOffers: HaggleOffer[];
  bounties: RivalBounty[];
  crew: {
    name: string;
    members: CrewMember[];
    log: Array<{ id: string; ts: number; handle: string; text: string }>;
    stash: CrewStashItem[];
  };
  distressRespondedIds: string[];
  publicLogEnabled: boolean;
  deathForensics: DeathForensicRecord[];
  glitchMuseum: GearItem[];
}

export interface ActiveBuff {
  id: string;
  name: string;
  effect: string;
  remainingSec: number;
}

export interface RoamCoverageWindow {
  stackId: string;
  name: string;
  remainingSec: number;
  windowSec: number;
}

export interface EncounterChoice {
  id: string;
  label: string;
  hint: string;
  tone?: 'primary' | 'cyan' | 'danger' | 'default';
}

export interface ActiveEncounterState {
  id: string;
  chainId: 'vault_pod' | 'relay_beacon' | 'glitch_forge';
  step: number;
  title: string;
  body: string;
  tag: string;
  choices: EncounterChoice[];
}

export interface SectorBuffState {
  id: string;
  name: string;
  effect: string;
  remainingSec: number;
  dpsMult?: number;
  dropLuckBonus?: number;
  scrapMult?: number;
  xpMult?: number;
}

export interface SyncTickBatch {
  ticks: number;
  damage: number;
  kills: number;
  cr: number;
  scrap: number;
  xp: number;
}

export interface BatchSyncReceipt extends SyncTickBatch {
  syncedAt: number;
  source: 'local-mock' | 'remote-http';
}

export interface RunSession {
  activeMode: ActivityMode | null; // what is actually ticking on server
  viewMode: ActivityMode; // what user is viewing/prepping on Home
  running: boolean;
  tickProgress: number; // 0..1 second attack tick
  serverSyncProgressSec: number; // wall-clock progress toward the next claim
  syncStalled?: boolean;
  pendingSyncBatch: SyncTickBatch;
  lastBatchSync?: BatchSyncReceipt | null;
  lastTickSyncedAt: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  shieldBroken: boolean;
  novaArmed: boolean;
  shieldRechargeDelayTicks: number;
  killedSinceLastDeath: boolean;
  enemyMode?: ActivityMode;
  enemyName: string;
  enemyHp: number;
  enemyMaxHp: number;
  enemyElement: ElementType;
  enemyVariant: EnemyVariantId;
  enemyPackSize?: number;
  enemyPackAlive?: number;
  enemyPackHps?: number[];
  recentTickKills?: number[];
  overdriveStacks: number; // Redline sustained fire rate stacks (0..5)
  magTickCycle: number; // ThrowTech reload detonation cycle (0..2)
  kills: number;
  actionSkillCharge: number; // 0..100
  actionSkillActiveSec: number;
  actionSkillArmed?: boolean;
  roamAreaId: string;
  sectorSeed: number;
  activeMutators: SectorMutatorId[];
  mutatorRotateSec: number;
  activeSubZoneId: string;
  subZoneProgress: number; // 0..100 discovery progress
  discoveredSubZones: string[];
  activeEncounter: ActiveEncounterState | null;
  sectorBuffs: SectorBuffState[];
  encounterCooldownTicks: number;
  roamCoverage: RoamCoverageWindow | null;
  riskSetting: RiskSetting;
  preppedBossId: string;
  bossFightActive: boolean;
  unlockedBossIdx: number;
  bossFirstClearedIds: string[];
  bossFailures: Record<string, number>;
  bossAttemptsToday: { day: string; counts: Record<string, number> };
  endlessDepth: number;
  endlessEntryToday: { day: string; count: number };
  endlessEscrowCr: number;
  endlessEscrowScrap: number;
  endlessEscrowXp: number;
  endlessEscrowItems: GearItem[];
  endlessModifier: string;
  extractSiteId: string;
  extractMethod: 'surface' | 'deep';
  extractPassSec: number;
  extractPassTotalSec: number;
  extractSavedProgress: number;
  deathOverlaySec: number;
  majorLootReveal: GearItem | null;
  displacementNotice: string | null;
  tickGainToast: { cr: number; scrap: number; xp: number; ts: number } | null;
  overclockActiveSec: number;
  worldPulseIndex: number;
  lastInterruptedMode?: ActivityMode | null;
  tickStreak: number;
  actionSkillAutoFire: boolean;
  autoEquipUpgrades: boolean;
  autoRefillConsumables: boolean;
  autoRepeatBossEndless: boolean;
  lockedMutatorId?: SectorMutatorId | null;
  pinnedGoal?: PinnedGoal | null;
  dropLuckBuffSec: number;
  dropLuckBuffPct: number;
  lowFuelNotified?: boolean;
  lowConditionNotified?: boolean;
  recentTickLogs?: CombatTickLogEntry[];
}

export interface CombatTickLogEntry {
  id: string;
  tickNum: number;
  effectiveDps?: number;
  ts: number;
  enemyName: string;
  totalDmg: number;
  baseDmg: number;
  isCrit: boolean;
  critMult: number;
  element: ElementType;
  elementMult: number;
  mutatorMult: number;
  gimmickLabel?: string;
  gimmickDmg?: number;
  incomingDmg: number;
  mitigatedPct: number;
  killed: boolean;
  killsThisTick?: number;
  executed?: boolean;
  overkillDmg?: number;
  ambushProcs?: number;
  packSize?: number;
  aoeHit?: boolean;
}

export interface GameState {
  schemaVersion: number;
  account: {
    id?: string;
    email?: string | null;
    handle: string;
    isGuest: boolean;
    authProvider: 'guest' | 'google' | 'apple' | 'email' | 'crazygames';
    /** Portal display identity (CrazyGames slice 6): the provider username/avatar shown at the Account door, two-layer beside the Chef handle. */
    portalDisplayName?: string | null;
    portalAvatarUrl?: string | null;
    started: boolean;
    starterHunterPicked: boolean;
    level: number;
    xp: number;
    xpToNext: number;
    totalXp: number;
    cacheRank: number;
    cacheRankXp: number;
    cacheRankXpToNext: number;
    cacheTokens: number;
    cacheRankPerks: Record<string, number>;
    maxHpPerRank?: number;
    lastSavedAt: number;
  };
  wallet: {
    credits: number;
    scrap: number;
    cacheKeys: number;
    legendaryCores: number;
    /** Single profile-level vehicle fuel tank (OD-10, 100 units per Generic Fuel Cell). */
    vehicleFuel: number;
    vehicleFuelMax: number;
  };
  activeHunterId: HunterId;
  hunters: Record<HunterId, HunterState>;
  inventory: GearItem[];
  savedInvPresets: SavedInvPreset[];
  stacks: StackItem[];
  belt: {
    pre: string | null; // stackId
    mid: string | null;
    emergency: string | null;
  };
  activeBuffs: ActiveBuff[];
  vehicles: Vehicle[];
  equippedVehicleId: string | null;
  run: RunSession;
  craft: {
    benchTimeBankSec: number;
    benchBankCapSec?: number;
    benchRunningLimit?: number;
    benchQueueLimit?: number;
    recipeScrapCosts?: Record<string, number>;
    fixerOverclockPct: number;
    jobs: CraftJob[];
    recentCompletions: string[];
    favoriteRecipeIds: string[];
    lastCrafted: { recipeId: string; units: number } | null;
    showLegacyRecipes: boolean;
  };
  dispatch: DispatchMission[];
  dispatchRedealToday: { day: string; count: number; rerollsRemaining?: number; rerollPrice?: number | null; slots?: number };
  research: ResearchState;
  areaMastery: Record<string, { xp: number; rank: number }>;
  market: {
    listings: MarketListing[];
    history: TradeHistoryEntry[];
    repairBoard: ServiceTicket[];
    shieldBoard: ServiceTicket[];
    vendorDailyId: string;
    vendorRotatingIds: string[];
    repStanding: Record<ManufacturerId, number>;
    repRanks: Record<ManufacturerId, number>;
    weeklyCrateReady: boolean;
    weeklySignatureReady: boolean;
    adCacheReadyAt: number;
    watchlist: string[];
    lastCanceledListing: {
      kind: 'gear' | 'stack' | 'scrap' | 'core' | 'skin';
      itemName: string;
      priceCr: number;
      qty: number;
      itemId?: string;
      stackId?: string;
      skinId?: string;
    } | null;
    vendorBuyCaps: Record<string, number>;
    vendorBuybackRate?: number;
    priceStats?: Record<string, { median: number; sampleSize: number }>;
    slotSessionSpins: number;
    slotSessionNetCr: number;
  };
  claimables: {
    dailyStreakDay: number; // 1..7
    dailyClaimedToday: boolean;
    dailyFreshGrant: boolean;
    lastLoginUtcDay: string;
    loginStreakCurrent?: number;
    loginStreakLongest?: number;
    loginStreakTier?: number;
    loginStreakLadder?: Array<{
      cycleDay: number;
      tier: number;
      credits: number;
      cacheKeys: number;
      state: 'earned' | 'today' | 'earned-today' | 'upcoming';
    }>;
    contracts: ContractOrder[];
    dailySetBonusClaimed: boolean;
    weeklySetBonusClaimed: boolean;
    dailySetBonusCredits?: number;
    weeklySetBonusCredits?: number;
    weeklySetBonusKeys?: number;
    dailyRerollFreeUsed: boolean;
    weeklyRerollFreeUsed: boolean;
    dailyRerollCostScrap?: number;
    weeklyRerollCostScrap?: number;
    offlineRecap: {
      awayMinutes: number;
      rawAwayMinutes?: number;
      wasCapped?: boolean;
      activityKind: 'roaming' | 'crafting' | 'extraction';
      credits: number;
      scrap: number;
      xp: number;
      itemsFound: number;
    } | null;
    weeklyEarningsReadyCr: number;
  };
  collections: number[]; // unlocked proof indices 0..80
  showcaseTopWeapons?: GearItem[];
  liveLeaderboards?: Record<
    string,
    Array<{
      rank: number;
      playerId: string;
      handle: string;
      value: number;
      previousValue: number | null;
      trend: number;
    }>
  >;
  livePlayerIdByHandle?: Record<string, string>;
  liveHunterLooks?: Record<string, { activeHunterId: string | null; headVariant: string | null }>;
  ownedSkins: string[];
  ownedTints: TintId[];
  recentDrops: GearItem[];
  activityLog: ActivityLogEntry[];
  lifetime: {
    totalKills: number;
    bossesCleared: number;
    legendariesFound: number;
    itemsCrafted: number;
    creditsEarned: number;
    bestEndlessDepth: number;
    tradesCompleted: number;
    servicesDone: number;
    killsByWeaponType: Record<string, number>;
    killsByElement: Record<string, number>;
  };
  settings: {
    soundEnabled: boolean;
    musicEnabled: boolean;
    masterVolume: number; // 0..100
    muted: boolean;
    autoSalvageBelow: Rarity | 'none';
    offlineCapHours?: number | null;
    compactInventory: boolean;
    reducedMotion: boolean;
    pushDispatchReady: boolean;
    pushCraftReady: boolean;
    pushWeeklyReset: boolean;
    pushLowFuelCondition: boolean;
    notificationsEnabled: boolean;
    uiDensity: 'compact' | 'comfortable';
    tourCompleted: boolean;
    lastSeenVersion: string;
  };
  social: SocialState;
  milestones: MilestoneProgressState;
  onboarding: OnboardingState;
  worldBoss: WeeklyWorldBossState;
}

export type WorldBossChassisId = 'wb_foundry_leviathan' | 'wb_void_choir' | 'wb_thornmother' | 'wb_storm_regent';

export interface WorldBossAttackLogEntry {
  id: string;
  ts: number;
  dmg: number;
  isCrit: boolean;
  element: ElementType;
  tierAtHit: number;
  tierCleared?: boolean;
  note: string;
}

export interface WorldBossHistorySummary {
  weekKey: string;
  chassisId: string;
  totalDamage: number;
  attemptsCount: number;
  tiersClearedTotal: number;
  settledAt: string | null;
  payout?: {
    personalMilestone: number;
    creditsAwarded: number;
    xpAwarded: number;
    cacheKeysAwarded: number;
  } | null;
}

export interface WeeklyWorldBossState {
  weekKey: string;
  chassisId: WorldBossChassisId;
  modifierIds: string[];
  modifierDetails?: Array<{ id: string; name: string; intel: string }>;
  chassisDossier?: string;
  chassisMechanic?: { name: string; description: string };
  participants: number;
  priorMedianDamage: number;
  tier1Hp: number;
  currentTier: number;
  tierHpMax: number;
  tierHpRemaining: number;
  totalCommunalDamage: number;
  personalDamage: number;
  attemptsDay: string;
  attemptsUsedToday: number;
  dailyAttemptCap?: number;
  claimedPersonalMilestones: number[]; // indices 0..4 (1/3/6/12/25% of Tier 1 HP)
  tiersClearedPaid: number;
  weeklyKeysEarned: number; // hard cap 3/week
  recentAttackLog: WorldBossAttackLogEntry[];
  history?: WorldBossHistorySummary[];
}

export interface GuidedMilestoneServerStatus {
  current: number;
  target: number;
  completed: boolean;
  claimed: boolean;
  claimable: boolean;
  claimedAt: string | null;
}

export interface MilestoneProgressState {
  claimedIds: string[];
  dismissed: boolean;
  collapsed: boolean;
  equippedCount: number;
  craftQueuedCount: number;
  endlessRunsStarted: number;
  dispatchStartedCount: number;
  cachesCracked: number;
  marketActionCount: number;
  cacheTokensSpent: number;
  /** Server-authoritative per-milestone status from GET /api/milestones/me. */
  serverStatus?: Record<string, GuidedMilestoneServerStatus>;
  /** True once GET /api/milestones/me has hydrated in live mode. */
  serverHydrated?: boolean;
}

export interface OnboardingState {
  active: boolean;
  step: number;
  completed: boolean;
  skipped: boolean;
  claimedSteps: number[];
  firstUpgradeDropped?: boolean;
  firstFiveMinBanner?: boolean;
  firstFiveMinDismissed?: boolean;
}

export interface MarketTickerEntry {
  id: string;
  handle: string;
  text: string;
  rarity?: Rarity;
  delta?: string;
}

export interface WorldBossLiveState {
  bossId: string;
  chassisId?: WorldBossChassisId;
  bossName: string;
  tier?: number;
  modifiers?: string[];
  hpRemaining: number;
  hpMax: number;
  activeHunters: number;
  endsInLabel: string;
  yourContributionDmg: number;
}

export interface SharedBackendSnapshot {
  mode: 'local-mock' | 'remote-http';
  regionLabel: string;
  lastSyncedAt: number;
  market: {
    ticker: MarketTickerEntry[];
    listingsCount: number;
    masterCrafters: Array<{
      rank: number;
      handle: string;
      jobsDone: number;
      avgQuality: number;
      speedBadge: string;
      qualityBadge: string;
      tipsEarnedCr: number;
    }>;
    serviceHistory: Array<{
      id: string;
      board: 'repair' | 'shield';
      crafter: string;
      client: string;
      target: string;
      tipCr: number;
      ago: string;
    }>;
    syndicatePoints: Record<ManufacturerId, number>;
  };
  worldBoss: WorldBossLiveState & {
    recentAttempts: Array<{
      id: string;
      handle: string;
      bossName: string;
      bossOrder: number;
      outcome: 'cleared' | 'in_progress' | 'downed';
      timeLabel: string;
    }>;
  };
  standings: {
    races: Array<{
      id: string;
      name: string;
      metric: string;
      leader: string;
      leaderVal: string;
      yourRank: number;
      rankDelta: number;
      yourVal: string;
      rankings: Array<{ rank: number; handle: string; value: string; reward: string }>;
    }>;
    globalDrops: Array<{
      id: string;
      handle: string;
      itemName: string;
      rarity: Rarity;
      zone: string;
      odds: string;
      ago: string;
    }>;
  };
}

export type RundownStatKey =
  | 'dps'
  | 'dmgPerTick'
  | 'critChance'
  | 'critMult'
  | 'maxHp'
  | 'maxShield'
  | 'mitigation'
  | 'shieldBreak'
  | 'killSpeed';

export type StatWaterfallBucket = 'Last tick' | 'Base' | 'Gear' | 'Skill Tree' | 'Cache Rank' | 'Active Buffs';

export interface StatWaterfallRow {
  bucket: StatWaterfallBucket;
  detail: string;
  value: number;
  display: string;
}

export interface DmgTickEquation {
  weaponBase: number;
  skillModMult: number;
  critAvgMult: number;
  elementMult: number;
  mutatorMult: number;
  tickScale: number;
  total: number;
  targetName: string;
}

export interface ComputedStats {
  confirmedTick?: number;
  dps: number;
  baseDps: number;
  bossDps: number;
  primaryDps: number;
  secondaryDps: number;
  dmgPerTick: number;
  baseDmgPerTick: number;
  bossDmgPerTick: number;
  power: number;
  maxHp: number;
  baseMaxHp: number;
  hullHp: number;
  maxShield: number;
  baseMaxShield: number;
  ehp: number;
  critChance: number;
  baseCritChance: number;
  critMult: number;
  baseCritMult: number;
  mitigationPct: number;
  baseMitigationPct: number;
  shieldBreakLabel: string;
  shieldBreakDetail: string;
  armor: number;
  lootLuck: number;
  yieldMult: number;
  equippedCount: number;
  offlineCapHours: number;
  overkillSpilloverPct: number;
  executeThresholdPct: number;
  ambushChancePct: number;
  packSpawnChancePct: number;
  isAoeWeapon: boolean;
  aoeWeaponLabel: string;
  projectedKillsPerTick: number;
  liveKillsPerTick: number;
  dmgEquation: DmgTickEquation;
  waterfall: Record<'dps' | 'dmgPerTick' | 'critChance' | 'maxHp' | 'maxShield' | 'mitigation', StatWaterfallRow[]>;
  activeGimmick?: {
    manufacturer: ManufacturerId;
    name: string;
    shortTag: string;
    liveDetail: string;
  };
  sources: Array<{ label: string; value: string; statKey?: RundownStatKey }>;
}

/** Raw area combat stats only — no readiness verdict (OD-9 Boss Intel Law). */
export interface AreaDuelPreview {
  areaId: string;
  enemyHp: number;
  enemyDmgPerTick: number;
  yourDmgPerTick: number;
  yourPool: number;
}

export interface MasteryOrbitStatus {
  id: string;
  name: string;
  desc: string;
  rank: number;
  current: number;
  nextTarget: number;
  bonusText: string;
}

export interface GameHandle {
  state: {
    screen: 'title' | 'playing' | 'gameover';
    score: number;
    lives: number;
    player: {
      hunter: string;
      level: number;
      hp: number;
      credits: number;
      mode: ActivityMode | null;
      tab: TabId;
    };
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  openTab(tab: TabId): void;
  getFullState(): GameState;
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        clear(): Promise<void>;
        keys(): Promise<string[]>;
        onAutoSave(
          callback: (reason: string) => Record<string, unknown> | unknown | void,
          options?: { intervalMs?: number; key?: string },
        ): () => void;
      };
      gamepad?: unknown;
      multiplayer?: unknown;
    };
  }
}

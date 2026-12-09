// Clean backend-swappable service contract for CyberCache.
// Slice 0 async service seam: every mutation returns `ActionResult | Promise<ActionResult>`
// so synchronous MockGameService and asynchronous LiveGameService share one contract.
// Reads remain synchronous against the local hydrated state store.

import type {
  ActivityMode,
  AreaDuelPreview,
  ArenaDuelResult,
  CommendationKind,
  ComputedStats,
  DamageBreakdown,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  IdleEfficiencyBreakdown,
  ManufacturerId,
  MarketListing,
  MasteryOrbitStatus,
  PinnedGoal,
  Rarity,
  RiskSetting,
  SavedInvPreset,
  ShieldBehavior,
  TintId,
} from '../types';
import type { StageFxEvent } from '../data/stateHelpers';

export interface ActionResult<T = void> {
  ok: boolean;
  message?: string;
  requiresAuth?: boolean;
  data?: T;
}

export type AsyncActionResult<T = void> = ActionResult<T> | Promise<ActionResult<T>>;

export interface IGameService {
  // Synchronous reads & subscriptions against hydrated local store
  getState(): GameState;
  subscribe(listener: () => void): () => void;
  onStageFx(listener: (ev: StageFxEvent) => void): () => void;
  getComputedStats(hunterId?: HunterId): ComputedStats;
  getClassModBoosts(hunterId?: HunterId): Record<string, number>;
  getAreaDuel(areaId: string): AreaDuelPreview;
  getCraftingXpPerUnit(secPerUnit: number): { xpPerUnit: number; strongestAreaName: string; roamXpPerHr: number };
  getMasteryOrbits(): MasteryOrbitStatus[];
  getEffectiveDps(item: GearItem, vsPreppedBoss?: boolean): number;
  getBossEntryFee(bossId: string): number;
  getEndlessEntryFee(): number;
  getResurrectFee(): number;
  getOfflineCapHours(): number;
  getDamageBreakdown(): DamageBreakdown;
  getIdleEfficiency(): IdleEfficiencyBreakdown;
  getCraftQueueEtaSec(): number;
  getRecipeQualityRange(baseQuality: number): { min: number; max: number };
  previewPresetDiff(presetId: string): { dpsDelta: number; hpDelta: number; shieldDelta: number; powerDelta: number };
  previewEquipDelta(itemId: string): { dpsDelta: number; ehpDelta: number; shieldDelta: number; hpDelta: number };
  previewSkillPlanStats(plannedRanks: Record<string, number>): {
    dpsDelta: number;
    hpDelta: number;
    shieldDelta: number;
    ehpDelta: number;
    critDelta: number;
    projectedDps: number;
    projectedEhp: number;
  };
  comparePresets(presetAId: string, presetBId: string): { statsA: ComputedStats; statsB: ComputedStats } | null;

  // Boot / Account
  restoreSession?(): Promise<boolean>;
  startSession(hunterId?: HunterId, deferredPick?: boolean): AsyncActionResult;
  confirmStarterHunter(hunterId: HunterId): AsyncActionResult;
  dismissStarterBanner(): AsyncActionResult;
  linkAccount(
    handle: string,
    provider: 'google' | 'apple' | 'register' | 'crazygames',
    credentials?: { idToken?: string; email?: string; password?: string; cgToken?: string },
  ): AsyncActionResult;
  setUsername(handle: string): AsyncActionResult;
  signOutToGuest(): AsyncActionResult;
  deleteAccountData(): AsyncActionResult;
  updateSettings(patch: Partial<GameState['settings']>): AsyncActionResult;

  // Core visual tick driver (1s visual cadence; Chef server claims batch at 3s authoritative tick)
  advanceTime(dtSeconds: number): void;

  // Home modes & combat controls
  setViewMode(mode: ActivityMode): void;
  startMode(mode: ActivityMode): AsyncActionResult;
  stopActiveMode(): AsyncActionResult;
  resumeLastAction(): AsyncActionResult;
  dismissInterruptedAction(): void;
  setPinnedGoal(goal: PinnedGoal | null): void;
  toggleAutoActionSkill(): AsyncActionResult;
  toggleAutoEquipUpgrades(): AsyncActionResult;
  toggleAutoRefillConsumables(): AsyncActionResult;
  leaveBossFight(): AsyncActionResult;
  resurrectNow(): AsyncActionResult;
  triggerActionSkill(): AsyncActionResult;
  toggleActionSkillSelected(): AsyncActionResult;
  selectRoamArea(areaId: string): AsyncActionResult;
  resolveEncounterChoice(choiceId: string): AsyncActionResult;
  dismissEncounter(): AsyncActionResult;
  rerollSectorMutators(): AsyncActionResult;
  cycleSubZone(): AsyncActionResult;
  selectBoss(bossId: string): AsyncActionResult;
  setRiskSetting(risk: RiskSetting): AsyncActionResult;
  setExtractConfig(siteId: string, method: 'surface' | 'deep'): AsyncActionResult;
  resumeExtract(): AsyncActionResult;
  abandonExtract(): AsyncActionResult;
  bankEndlessAndLeave(): AsyncActionResult;
  dismissMajorLoot(): void;
  dismissDisplacement(): void;
  dismissResearchCompletion(): void;

  // Belt & Consumables
  assignBeltSlot(role: 'pre' | 'mid' | 'emergency', stackId: string | null): AsyncActionResult;
  useBeltSlot(role: 'pre' | 'mid' | 'emergency'): AsyncActionResult;
  useStackItem(stackId: string): AsyncActionResult;

  // Claimables & Contracts
  claimDailyStreak(): AsyncActionResult;
  claimContract(contractId: string): AsyncActionResult;
  claimContractSetBonus(kind: 'daily' | 'weekly'): AsyncActionResult;
  rerollContractSet(kind: 'daily' | 'weekly', instanceId?: string): AsyncActionResult;
  claimOfflineRecap(): AsyncActionResult;
  claimWeeklyEarnings(): AsyncActionResult;

  // Gear, Loadout, Garage, Inventory
  equipItem(itemId: string, slotOverride?: GearSlot): AsyncActionResult;
  unequipSlot(slot: GearSlot): AsyncActionResult;
  toggleLockItem(itemId: string): AsyncActionResult;
  toggleJunkItem(itemId: string): AsyncActionResult;
  salvageItem(itemId: string): AsyncActionResult;
  salvageAllJunk(): AsyncActionResult<{ count: number; scrap: number }>;
  sellAllJunk(): AsyncActionResult<{ count: number; credits: number }>;
  bulkSalvage(maxRarity: Rarity): AsyncActionResult<{ count: number; scrap: number }>;
  saveInvPreset(preset: Omit<SavedInvPreset, 'id'>): AsyncActionResult;
  deleteInvPreset(presetId: string): AsyncActionResult;
  reforgeItem(itemId: string, affixId?: string): AsyncActionResult<GearItem>;
  recalibrateShield(itemId: string, targetBehavior?: ShieldBehavior): AsyncActionResult<GearItem>;
  savePreset(presetId: string): AsyncActionResult;
  loadPreset(presetId: string): AsyncActionResult;
  createPreset(name: string): AsyncActionResult;
  renamePreset(presetId: string, name: string): AsyncActionResult;
  deletePreset(presetId: string): AsyncActionResult;
  equipVehicle(vehicleId: string | null): AsyncActionResult;
  refuelVehicle(vehicleId: string): AsyncActionResult;
  repairVehicleSelf(vehicleId: string): AsyncActionResult;
  queueVehicleRepairBench(vehicleId: string): AsyncActionResult;
  queueShieldRecalBench(itemId: string, targetBehavior: ShieldBehavior): AsyncActionResult;

  // Craft Workshop
  queueCraftRecipe(recipeId: string, units: number): AsyncActionResult;
  repeatLastCraft(): AsyncActionResult;
  moveCraftJob(jobId: string, dir: -1 | 1): AsyncActionResult;
  toggleFavoriteRecipe(recipeId: string): AsyncActionResult;
  toggleLegacyRecipes(): AsyncActionResult;
  cancelCraftJob(jobId: string): AsyncActionResult;
  workServiceJob(jobId: string): AsyncActionResult;
  workBenchInstead(): AsyncActionResult;
  triggerFixerOverclock(): AsyncActionResult;
  bankAdBenchTime(adUnitId?: string): AsyncActionResult;
  claimReadyCraftJobs(): AsyncActionResult;

  // Market, Vendor, Boards, Rep
  buyMarketListing(listingId: string): AsyncActionResult;
  listItemOnMarket(itemId: string, priceCr: number): AsyncActionResult;
  listStackOnMarket(stackId: string, qty: number, priceCr: number): AsyncActionResult;
  listScrapOnMarket(qty: number, priceCr: number): AsyncActionResult;
  listCoreOnMarket(qty: number, priceCr: number): AsyncActionResult;
  listSkinOnMarket(skinId: string, priceCr: number): AsyncActionResult;
  cancelMyListing(listingId: string): AsyncActionResult;
  relistLastCanceled(): AsyncActionResult;
  toggleWatchlist(term: string): AsyncActionResult;
  setVendorBuyCap(stackId: string, cap: number): AsyncActionResult;
  buyVendorToCap(stackId: string): AsyncActionResult;
  buyVendorStaple(stackId: string, qty: number): AsyncActionResult;
  buyVendorDaily(): AsyncActionResult;
  buyVendorRotating(rotatingId: string): AsyncActionResult;
  vendorBuybackItem(itemId: string): AsyncActionResult;
  vendorSellStack(stackId: string, qty: number): AsyncActionResult;
  vendorSellAllStacks(): AsyncActionResult<{ count: number; credits: number }>;
  postServiceTicket(board: 'repair' | 'shield', targetId: string, rewardCr: number, toBehavior?: ShieldBehavior): AsyncActionResult;
  cancelServiceTicket(ticketId: string): AsyncActionResult;
  reclaimExpiredTicket(ticketId: string): AsyncActionResult;
  acceptAndDeliverTicket(ticketId: string): AsyncActionResult;
  turnInRepGear(maker: ManufacturerId, itemId: string): AsyncActionResult;
  rankUpManufacturer(maker: ManufacturerId): AsyncActionResult;
  buyRepShelfItem(shelfId: string): AsyncActionResult;
  openRank4Crate(maker: ManufacturerId): AsyncActionResult;
  claimWeeklyRepCrate(): AsyncActionResult;
  claimWeeklySignatureOrder(maker?: ManufacturerId): AsyncActionResult;

  // Hunter, Skills, Research, Cache Rank, Wardrobe, Modals
  switchHunter(hunterId: HunterId): AsyncActionResult;
  spendSkillPoint(nodeId: string, count?: number): AsyncActionResult;
  applyPlannedSkills(plannedRanks: Record<string, number>): AsyncActionResult;
  respecHunterSkills(): AsyncActionResult;
  enrollResearch(courseId: string): AsyncActionResult;
  cancelResearch(): AsyncActionResult;
  spendCacheRankToken(perkKey: string): AsyncActionResult;
  togglePinnedProof(proofIdxOrWeaponId: number | string): AsyncActionResult;
  buyOrToggleSkin(skinId: string): AsyncActionResult;
  setHunterTint(tintId: TintId): AsyncActionResult;
  crackCache(useAd: boolean, adUnitId?: string): AsyncActionResult<GearItem[]>;
  crackCacheBatch(count: number): AsyncActionResult<GearItem[]>;
  startDispatchMission(missionId: string, vehicleId?: string, gearIds?: string[]): AsyncActionResult;
  cancelDispatchMission(missionId: string): AsyncActionResult;
  claimDispatchMission(missionId: string): AsyncActionResult;
  redealDispatchOffers(): AsyncActionResult;
  exportBuildSnapshot(): string;

  // Social Sphere, Profiles, Duels, Crew, Notifications
  toggleFollowHandle(handle: string): AsyncActionResult;
  toggleRivalHandle(handle: string): AsyncActionResult;
  commendHandle(handle: string, kind: CommendationKind): AsyncActionResult;
  setCallsign(callsign: string): AsyncActionResult;
  runArenaDuel(opponentHandle: string): AsyncActionResult<ArenaDuelResult>;
  respondDistressSignal(signalId: string): AsyncActionResult;
  markAllNotificationsRead(): void;
  sendCrewPing(pingText: string): AsyncActionResult;
  borrowCrewStashItem(stashId: string): AsyncActionResult;
  returnCrewStashItem(stashId: string): AsyncActionResult;
  togglePublicLog(): AsyncActionResult;
  exportActivityLog(format: 'json' | 'csv'): string;

  // PvP Market (Auctions, Buy Orders, Haggle, Bundles, Tips), Syndicate Wars & Bounties
  placeAuctionBid(listingId: string, bidCr: number): AsyncActionResult;
  postBuyOrder(itemName: string, category: MarketListing['category'], rarity: Rarity, qty: number, unitPriceCr: number): AsyncActionResult;
  cancelBuyOrder(orderId: string): AsyncActionResult;
  fulfillBuyOrder(orderId: string): AsyncActionResult;
  submitHaggleOffer(listingId: string, offerCr: number): AsyncActionResult<{ status: 'accepted' | 'countered' | 'declined'; counterCr?: number }>;
  acceptHaggleCounter(offerId: string): AsyncActionResult;
  postServiceTicketWithTip(board: 'repair' | 'shield', targetId: string, rewardCr: number, tipCr: number, toBehavior?: ShieldBehavior): AsyncActionResult;
  pledgeSyndicate(maker: ManufacturerId): AsyncActionResult;
  claimSyndicateStipend(): AsyncActionResult;
  postRivalBounty(targetHandle: string, metric: 'endless' | 'power' | 'boss', targetValue: number, rewardCr: number): AsyncActionResult;
  claimRivalBounty(bountyId: string): AsyncActionResult;

  // Guided Milestones, Hands-On Onboarding, Automation
  claimMilestone(milestoneId: string): AsyncActionResult;
  toggleMilestonesCollapsed(): void;
  dismissMilestones(): void;
  reopenMilestones(): void;
  claimOnboardingStep(): AsyncActionResult;
  skipOnboarding(): AsyncActionResult;
  restartOnboarding(): AsyncActionResult;
  dismissFirstFiveMinBanner(): void;
  toggleAutoRepeatBossEndless(): AsyncActionResult;
  toggleLockMutator(mutatorId: import('../types').SectorMutatorId): AsyncActionResult;
  getServerTickIntervalSec(): number;
  getBenchQueueLimits(): { maxRunning: number; maxTotal: number };

  // Backend-Ready Shared Adapter (Market, World Boss, Standings)
  getSharedSnapshot(): import('../types').SharedBackendSnapshot;
  syncSharedBackend(scope: 'market' | 'worldBoss' | 'standings'): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }>;

  // Weekly World Boss & Unlockable Skins
  attackWorldBoss(): AsyncActionResult<{
    dmg: number;
    isCrit: boolean;
    element: import('../types').ElementType;
    tiersCleared: number;
    milestonesHit: number[];
    crEarned: number;
    xpEarned: number;
    keysEarned: number;
  }>;
  getSkinUnlockProgress(skinId: string): { unlocked: boolean; readyToClaim: boolean; current: number; target: number; label: string };
  fetchPublicProfile?(playerId: string): Promise<PublicProfileSnapshot | null>;
  fetchLeaderboard?(metric: string, period?: 'all_time' | 'weekly' | 'daily'): Promise<boolean>;
}

export interface PublicProfileSnapshot {
  playerId: string;
  username: string | null;
  displayName: string | null;
  level: number;
  xp: number;
  netWorth: number;
  totalKills: number;
  totalDeaths: number;
  kdr: number | null;
  highestBossTier: number;
  totalMasteryXp: number;
  highestMasteryLevel: number;
  legendaryItems: number;
  totalItems: number;
  weaponsOwned: number;
  highestItemLevel: number;
  joinedAt: string;
  lastActiveAt: string;
  showcase: {
    topWeapons: GearItem[];
    pinnedItemIds: string[];
    bestEndlessDepth: number;
    cacheRankTokens: number;
    cacheRankTotalRanks: number;
    collectionsDiscovered: number;
  };
}

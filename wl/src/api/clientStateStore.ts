// Client-only state container and pure display selectors for LiveGameService.
//
// Owns ZERO gameplay simulation, ZERO currency/item minting, and ZERO mock
// fallback data. Every economy/progression field starts empty/zeroed and is
// populated exclusively from Chef server responses via liveAdapter.ts.

import { audio } from '../audio';
import {
  APP_VERSION,
  BOSSES,
  COSMETIC_SKINS,
  GEAR_SLOTS,
  HUNTER_SKILL_TREES,
  MASTERY_ORBITS,
  MAX_OFFLINE_CAP_HOURS,
  RISK_SETTINGS,
  ROAM_AREAS,
  VENDOR_ROTATING_STOCK,
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_MODIFIERS,
  calcWorldBossTier1Hp,
  calcWorldBossTierHp,
  getSeededWorldBossWeek,
  xpToNextLevel,
} from '../data/catalog';
import {
  MANUFACTURER_GIMMICKS,
  SECTOR_MUTATORS,
  SHIFTING_SUBZONES,
} from '../data/procedural';
import { GLITCH_BEHAVIORS, getDualElementCombo } from '../data/weaponVariations';
import type { StageFxEvent } from '../data/stateHelpers';
import type {
  ActivityLogTag,
  ActivityMode,
  AreaDuelPreview,
  ComputedStats,
  DamageBreakdown,
  GameState,
  GearItem,
  HunterId,
  HunterState,
  IdleEfficiencyBreakdown,
  MasteryOrbitStatus,
  PinnedGoal,
  Rarity,
  RundownStatKey,
  SavedInvPreset,
  TintId,
  WeeklyWorldBossState,
  WorldBossChassisId,
} from '../types';
import type { ActionResult } from './service';

const STREAK_ROLLOVER_UTC_HOUR = 8;

/** Current streak-day key (YYYY-MM-DD) under the 08:00 UTC rollover boundary. */
export function getStreakUtcDay(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() - STREAK_ROLLOVER_UTC_HOUR * 3600_000);
  return shifted.toISOString().slice(0, 10);
}

/** Local-time label for the 08:00 UTC daily streak rollover (e.g. "3:00 AM" / "08:00"). */
export function getLocalStreakRolloverLabel(): string {
  try {
    const now = new Date();
    const utcRollover = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), STREAK_ROLLOVER_UTC_HOUR, 0, 0));
    return utcRollover.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '08:00 UTC';
  }
}

function createEmptyWorldBossState(): WeeklyWorldBossState {
  const week = getSeededWorldBossWeek();
  const tier1Hp = calcWorldBossTier1Hp(1, 42_000);
  const tierHpMax = calcWorldBossTierHp(tier1Hp, 1);
  return {
    weekKey: week.weekKey,
    chassisId: week.chassis.id,
    modifierIds: week.modifiers.map((m) => m.id),
    currentTier: 1,
    tier1Hp,
    tierHpMax,
    tierHpRemaining: tierHpMax,
    totalCommunalDamage: 0,
    participants: 0,
    priorMedianDamage: 0,
    attemptsDay: getStreakUtcDay(),
    attemptsUsedToday: 0,
    personalDamage: 0,
    claimedPersonalMilestones: [],
    tiersClearedPaid: 0,
    weeklyKeysEarned: 0,
    recentAttackLog: [],
  };
}

function createEmptyHunters(): Record<HunterId, HunterState> {
  return {
    vesper: {
      id: 'vesper',
      name: 'Vesper Cole',
      archetype: 'Gunslinger',
      treeName: 'Gunslinger',
      actionSkillName: 'Quickdraw Salvo',
      actionSkillDesc: 'Cache-touched outlaw barrage (+65% DPS burst).',
      actionSkillSelected: true,
      basePerk: 'Cache-touched Gunslinger · Weapon & Crit Mastery',
      spritePath: 'assets/sprites/hunter_gunslinger.png',
      loadout: {},
      presets: [{ id: 'p1', name: 'Loadout 1', slots: {} }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_gunslinger',
      equippedTintId: 'arctic',
      pinnedTrophies: [],
      pinnedWeaponIds: [],
    },
    silas: {
      id: 'silas',
      name: 'Silas Boone',
      archetype: 'Demolition',
      treeName: 'Demolition',
      actionSkillName: 'Blast Charge',
      actionSkillDesc: 'Living ordnance shaped charge dealing 280% Power splash.',
      actionSkillSelected: true,
      basePerk: 'Living Ordnance · Heavy & Armor Break',
      spritePath: 'assets/sprites/hunter_demo.png',
      loadout: {},
      presets: [{ id: 'p1', name: 'Loadout 1', slots: {} }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_demo',
      equippedTintId: 'arctic',
      pinnedTrophies: [],
      pinnedWeaponIds: [],
    },
    josie: {
      id: 'josie',
      name: 'Josie Lode',
      archetype: 'Scavenger',
      treeName: 'Scavenger',
      actionSkillName: 'Scrap Magnet',
      actionSkillDesc: 'Salvage machine pulse pulling bonus credits, scrap & +40% Loot Luck.',
      actionSkillSelected: true,
      basePerk: 'Salvage Machine · Economy & Offline',
      spritePath: 'assets/sprites/hunter_scavenger.png',
      loadout: {},
      presets: [{ id: 'p1', name: 'Loadout 1', slots: {} }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_scavenger',
      equippedTintId: 'void',
      pinnedTrophies: [],
      pinnedWeaponIds: [],
    },
    doc: {
      id: 'doc',
      name: 'Doc Sutter',
      archetype: 'Fixer',
      treeName: 'Fixer',
      actionSkillName: 'Overclock',
      actionSkillDesc: 'Instantly completes the in-progress unit on every active workshop bench.',
      actionSkillSelected: true,
      basePerk: 'Walking Workshop · Crafting, Repair & Trade',
      spritePath: 'assets/sprites/hunter_fixer.png',
      loadout: {},
      presets: [{ id: 'p1', name: 'Loadout 1', slots: {} }],
      activePresetId: 'p1',
      skillRanks: {},
      masteryRanks: {},
      equippedSkinId: 'std_fixer',
      equippedTintId: 'arctic',
      pinnedTrophies: [],
      pinnedWeaponIds: [],
    },
  };
}

/**
 * Clean, zero-mock-seed GameState for LiveGameService.
 * All balances, items, contracts, collections, standings, and stats start empty
 * and are hydrated exclusively from Chef.
 */
export function createEmptyLiveState(): GameState {
  const today = getStreakUtcDay();
  return {
    schemaVersion: 1,
    account: {
      started: false,
      isGuest: true,
      handle: 'GuestHunter',
      authProvider: 'guest',
      starterHunterPicked: false,
      level: 1,
      xp: 0,
      xpToNext: xpToNextLevel(1),
      totalXp: 0,
      cacheRank: 0,
      cacheRankXp: 0,
      cacheRankXpToNext: 100,
      cacheTokens: 0,
      cacheRankPerks: {},
      lastSavedAt: Date.now(),
    },
    wallet: {
      credits: 0,
      scrap: 0,
      cacheKeys: 0,
      legendaryCores: 0,
      vehicleFuel: 0,
      vehicleFuelMax: 1000,
    },
    activeHunterId: 'vesper',
    hunters: createEmptyHunters(),
    inventory: [],
    savedInvPresets: [
      { id: 'invp_leg', name: 'Legendaries', search: '', filterRarity: 'legendary', filterSlot: 'all', filterElement: 'all' },
      { id: 'invp_sh', name: 'Shields', search: '', filterRarity: 'all', filterSlot: 'shield', filterElement: 'all' },
    ],
    stacks: [],
    belt: { pre: null, mid: null, emergency: null },
    activeBuffs: [],
    vehicles: [],
    equippedVehicleId: null,
    run: {
      activeMode: 'roam',
      viewMode: 'roam',
      running: false,
      tickProgress: 0,
      serverSyncProgressSec: 0,
      pendingSyncBatch: { ticks: 0, damage: 0, kills: 0, cr: 0, scrap: 0, xp: 0 },
      lastBatchSync: null,
      lastTickSyncedAt: Date.now(),
      hp: 760,
      maxHp: 760,
      shield: 0,
      maxShield: 0,
      shieldBroken: false,
      novaArmed: false,
      shieldRechargeDelayTicks: 0,
      killedSinceLastDeath: true,
      enemyName: 'Salvage Drone',
      enemyHp: 1000,
      enemyMaxHp: 1000,
      enemyElement: 'kinetic',
      enemyVariant: 'standard',
      enemyPackSize: 1,
      enemyPackAlive: 1,
      enemyPackHps: [1000],
      recentTickKills: [],
      overdriveStacks: 0,
      magTickCycle: 0,
      kills: 0,
      actionSkillCharge: 0,
      actionSkillActiveSec: 0,
      roamAreaId: 'dustwaste_frontier',
      sectorSeed: 0,
      activeMutators: [],
      mutatorRotateSec: 0,
      activeSubZoneId: '',
      subZoneProgress: 0,
      discoveredSubZones: [],
      activeEncounter: null,
      sectorBuffs: [],
      encounterCooldownTicks: 0,
      roamCoverage: null,
      riskSetting: 'Balanced',
      preppedBossId: 'dune_tyrant',
      bossFightActive: false,
      unlockedBossIdx: 0,
      bossFirstClearedIds: [],
      bossFailures: {},
      bossAttemptsToday: { day: today, counts: {} },
      endlessDepth: 1,
      endlessEntryToday: { day: today, count: 0 },
      endlessEscrowCr: 0,
      endlessEscrowScrap: 0,
      endlessEscrowXp: 0,
      endlessEscrowItems: [],
      endlessModifier: '',
      extractSiteId: 'dustwaste_frontier',
      extractMethod: 'surface',
      extractPassSec: 0,
      extractPassTotalSec: 600,
      extractSavedProgress: 0,
      deathOverlaySec: 0,
      majorLootReveal: null,
      displacementNotice: null,
      tickGainToast: null,
      overclockActiveSec: 0,
      worldPulseIndex: 0,
      lastInterruptedMode: null,
      tickStreak: 0,
      actionSkillAutoFire: false,
      autoEquipUpgrades: false,
      autoRefillConsumables: false,
      autoRepeatBossEndless: false,
      lockedMutatorId: null,
      pinnedGoal: { kind: 'level', label: 'Next Level' },
      dropLuckBuffSec: 0,
      dropLuckBuffPct: 0,
      lowFuelNotified: false,
      lowConditionNotified: false,
    },
    craft: {
      benchTimeBankSec: 0,
      fixerOverclockPct: 0,
      jobs: [],
      recentCompletions: [],
      favoriteRecipeIds: ['recipe_ammo_pack', 'recipe_medkit', 'recipe_fuel_cell'],
      lastCrafted: null,
      showLegacyRecipes: false,
    },
    dispatch: [],
    dispatchRedealToday: { day: today, count: 0 },
    research: {
      activeCourseId: null,
      elapsedSec: 0,
      completedIds: [],
      justCompletedCourseId: null,
    },
    areaMastery: {
      dustwaste_frontier: { xp: 0, rank: 0 },
      redline_circuit: { xp: 0, rank: 0 },
      ironwood_bastion: { xp: 0, rank: 0 },
      blastforge_yards: { xp: 0, rank: 0 },
      prismatek_reactor: { xp: 0, rank: 0 },
      throwtech_dumpnet: { xp: 0, rank: 0 },
      helixworks_labyrinth: { xp: 0, rank: 0 },
    },
    market: {
      listings: [],
      history: [],
      repairBoard: [],
      shieldBoard: [],
      vendorDailyId: '',
      vendorRotatingIds: VENDOR_ROTATING_STOCK.map((v) => v.id),
      repStanding: {
        redline: 0,
        ironwood: 0,
        blastforge: 0,
        prismatek: 0,
        throwtech: 0,
        helixworks: 0,
      },
      repRanks: {
        redline: 0,
        ironwood: 0,
        blastforge: 0,
        prismatek: 0,
        throwtech: 0,
        helixworks: 0,
      },
      weeklyCrateReady: false,
      weeklySignatureReady: false,
      adCacheReadyAt: 0,
      watchlist: [],
      lastCanceledListing: null,
      vendorBuyCaps: { AmmoPack: 10, MedKit: 10, ShieldCell: 10, GenericFuelCell: 10, PatchKit: 5 },
      slotSessionSpins: 0,
      slotSessionNetCr: 0,
    },
    claimables: {
      dailyStreakDay: 1,
      dailyClaimedToday: false,
      dailyFreshGrant: false,
      lastLoginUtcDay: '',
      loginStreakCurrent: 0,
      loginStreakLongest: 0,
      loginStreakTier: 1,
      loginStreakLadder: [],
      contracts: [],
      dailySetBonusClaimed: false,
      weeklySetBonusClaimed: false,
      dailyRerollFreeUsed: false,
      weeklyRerollFreeUsed: false,
      offlineRecap: null,
      weeklyEarningsReadyCr: 0,
    },
    collections: [],
    showcaseTopWeapons: [],
    liveLeaderboards: {},
    livePlayerIdByHandle: {},
    liveHunterLooks: {},
    ownedSkins: ['std_gunslinger', 'std_demo', 'std_scavenger', 'std_fixer'],
    ownedTints: ['arctic', 'void'],
    recentDrops: [],
    activityLog: [],
    lifetime: {
      totalKills: 0,
      bossesCleared: 0,
      legendariesFound: 0,
      itemsCrafted: 0,
      creditsEarned: 0,
      bestEndlessDepth: 0,
      tradesCompleted: 0,
      servicesDone: 0,
      killsByWeaponType: {},
      killsByElement: {},
    },
    settings: {
      soundEnabled: true,
      musicEnabled: true,
      masterVolume: 75,
      muted: false,
      autoSalvageBelow: 'none',
      compactInventory: true,
      reducedMotion: false,
      pushDispatchReady: false,
      pushCraftReady: false,
      pushWeeklyReset: false,
      pushLowFuelCondition: false,
      notificationsEnabled: false,
      uiDensity: 'compact',
      tourCompleted: false,
      lastSeenVersion: APP_VERSION,
    },
    social: {
      callsign: '',
      allegiance: null,
      warPoints: 0,
      warStipendClaimed: false,
      followedHandles: [],
      rivalHandles: [],
      commendationsGiven: {},
      duelRecord: { wins: 0, losses: 0 },
      notifications: [],
      buyOrders: [],
      haggleOffers: [],
      bounties: [],
      crew: {
        name: '',
        members: [],
        log: [],
        stash: [],
      },
      distressRespondedIds: [],
      publicLogEnabled: false,
      deathForensics: [],
      glitchMuseum: [],
    },
    milestones: {
      claimedIds: [],
      dismissed: false,
      collapsed: false,
      equippedCount: 0,
      craftQueuedCount: 0,
      endlessRunsStarted: 0,
      dispatchStartedCount: 0,
      cachesCracked: 0,
      marketActionCount: 0,
      cacheTokensSpent: 0,
    },
    onboarding: {
      active: false,
      step: 0,
      completed: true,
      skipped: true,
      claimedSteps: [],
      firstUpgradeDropped: false,
      firstFiveMinBanner: false,
      firstFiveMinDismissed: true,
    },
    worldBoss: createEmptyWorldBossState(),
  };
}

export class ClientStateStore {
  private state: GameState;
  private listeners = new Set<() => void>();
  private fxListeners = new Set<(ev: StageFxEvent) => void>();

  constructor() {
    this.state = createEmptyLiveState();
  }

  public getState(): GameState {
    return this.state;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public onStageFx(listener: (ev: StageFxEvent) => void): () => void {
    this.fxListeners.add(listener);
    return () => this.fxListeners.delete(listener);
  }

  public notifyExternalHydration(): void {
    this.emit();
  }

  public emitExternalFx(ev: StageFxEvent): void {
    this.fxListeners.forEach((fn) => fn(ev));
  }

  public resetForFreshSession(started = false): void {
    const fresh = createEmptyLiveState();
    fresh.account.started = started;
    this.state = fresh;
    this.emit();
  }

  private emit(): void {
    this.state.account.lastSavedAt = Date.now();
    this.listeners.forEach((fn) => fn());
  }

  public addLog(tag: ActivityLogTag, text: string, rarity?: Rarity, odds?: string): void {
    this.state.activityLog.unshift({
      id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      tag,
      text,
      rarity,
      odds,
      isPublic: false,
    });
    if (this.state.activityLog.length > 80) this.state.activityLog.length = 80;
  }

  // ===== Pure Selectors & Previews =====

  public getClassModBoosts(hunterId?: HunterId): Record<string, number> {
    const h = this.state.hunters[hunterId ?? this.state.activeHunterId];
    const modId = h.loadout.classMod;
    if (!modId) return {};
    const item = this.state.inventory.find((i) => i.id === modId);
    if (!item || !item.classModBoosts) return {};
    if (item.classModHunter && item.classModHunter !== h.id) return {};
    return item.classModBoosts;
  }

  public getOfflineCapHours(): number {
    const h = this.state.hunters[this.state.activeHunterId];
    const tree = HUNTER_SKILL_TREES[h.id];
    const boosts = this.getClassModBoosts(h.id);
    let skillHours = 0;
    tree.forEach((n) => {
      if (n.effects.offlineHours) {
        const effRk = (h.skillRanks[n.id] ?? 0) + (boosts[n.id] ?? 0);
        skillHours += effRk * n.effects.offlineHours;
      }
    });
    const baseAndSkills = Math.min(14, 2 + Math.floor(skillHours));
    const resBonus =
      (this.state.research.completedIds.includes('street_economics') ? 2 : 0) +
      (this.state.research.completedIds.includes('supply_chains') ? 4 : 0) +
      (this.state.research.completedIds.includes('syndicate_ledger') ? 4 : 0);
    const relicItem = this.state.inventory.find((i) => i.id === h.loadout.relic);
    const relicBonus = relicItem?.mods?.offlinePct ? Math.round(relicItem.mods.offlinePct / 2) : 0;
    return Math.min(MAX_OFFLINE_CAP_HOURS, Math.max(2, baseAndSkills + resBonus + relicBonus));
  }

  public getMasteryOrbits(): MasteryOrbitStatus[] {
    const bestWeaponPwr = this.state.inventory.reduce((mx, i) => Math.max(mx, i.stats.power), 0);
    const metrics: Record<string, number> = {
      combat: this.state.lifetime.totalKills + this.state.lifetime.bossesCleared * 10,
      weapons: bestWeaponPwr,
      inventory: this.state.collections.length,
      locations: this.state.lifetime.bestEndlessDepth,
      economy: this.state.lifetime.creditsEarned,
      services: this.state.lifetime.itemsCrafted + this.state.lifetime.servicesDone,
    };
    return MASTERY_ORBITS.map((o) => {
      const cur = metrics[o.id] ?? 0;
      let rank = 0;
      for (const th of o.thresholds) {
        if (cur >= th) rank += 1;
      }
      const nextTarget = o.thresholds[Math.min(o.thresholds.length - 1, rank)] ?? o.thresholds[o.thresholds.length - 1];
      return { id: o.id, name: o.name, desc: o.desc, rank, current: cur, nextTarget, bonusText: o.perRankBonus };
    });
  }

  public getEffectiveDps(item: GearItem, vsPreppedBoss = false): number {
    const baseDmg = item.stats.damage ?? Math.round(item.stats.power * 0.85);
    let fr = item.stats.fireRate ?? 1.5;
    let critCh = item.stats.critChance ?? 6;
    let critMult = 1 + (critCh / 100) * 0.65;
    if (item.manufacturer === 'ironwood') critMult += 0.12;
    const slotWeight = item.slot === 'secondary' ? 0.3 : 1.0;
    let gimmickMult = 1.0;
    if (item.manufacturer === 'blastforge') gimmickMult = 1.18;
    else if (item.manufacturer === 'helixworks') gimmickMult = 1.135;
    else if (item.manufacturer === 'throwtech') gimmickMult = 1.116;
    else if (item.manufacturer === 'redline') gimmickMult = 1.15;

    if (item.glitchForged && item.glitchBehavior) {
      const gb = GLITCH_BEHAVIORS[item.glitchBehavior];
      if (gb.dpsPct) gimmickMult *= 1 + gb.dpsPct / 100;
    }
    const dualCombo = getDualElementCombo(item.element, item.secondaryElement);
    if (dualCombo) {
      gimmickMult *= 1 + dualCombo.dpsPct / 100;
    }

    let affixDmgPct = 0;
    let affixBossPct = 0;
    for (const ar of item.affixRolls ?? []) {
      if (ar.statKey === 'weaponDamage' || ar.statKey === 'elementalDamage' || ar.statKey === 'splashDamage') affixDmgPct += ar.value;
      else if (ar.statKey === 'fireRate') fr *= 1 + ar.value / 100;
      else if (ar.statKey === 'critChance') critCh += ar.value;
      else if (ar.statKey === 'critDamage') critMult += (critCh / 100) * (ar.value / 100);
      else if (ar.statKey === 'bossDamage') affixBossPct += ar.value;
      else if (ar.statKey === 'armorPen') affixDmgPct += ar.value * 0.5;
    }

    if (item.quirk) {
      const q = item.quirk;
      const uptime = q.condition ? 0.55 : 1.0;
      if (q.dpsPct) affixDmgPct += q.dpsPct * uptime;
      if (q.fireRatePct) fr *= 1 + (q.fireRatePct * uptime) / 100;
      if (q.critChance) critCh += q.critChance * uptime;
      if (q.critMultPct) critMult += (critCh / 100) * ((q.critMultPct * uptime) / 100);
      if (q.bossPct) affixBossPct += q.bossPct * uptime;
    }

    let dps = baseDmg * fr * critMult * gimmickMult * (1 + affixDmgPct / 100) * 0.45 * slotWeight;
    if (vsPreppedBoss) {
      const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
      if (item.element === boss.weakness || item.secondaryElement === boss.weakness) dps *= 1.3;
      else if (item.element === boss.resistance && item.secondaryElement !== boss.weakness) dps *= 0.7;
      const totalBossPct = (item.mods?.bossPct ?? 0) + affixBossPct;
      if (totalBossPct > 0) dps *= 1 + totalBossPct / 100;
    }
    return Math.round(dps);
  }

  private getAreaEnemySpec(level: number): { hp: number; rawDmg: number } {
    return {
      hp: Math.round(1080 + level * 520 + Math.pow(level, 2.04) * 50),
      rawDmg: Math.max(2, Math.round((42 + level * 26 + Math.pow(level, 1.52) * 3.4) / 3)),
    };
  }

  public getComputedStats(hunterId?: HunterId): ComputedStats {
    const h = this.state.hunters[hunterId ?? this.state.activeHunterId];
    const sources: Array<{ label: string; value: string; statKey?: RundownStatKey }> = [];

    const lvl = this.state.account.level;
    const thickSkinRanks = this.state.account.cacheRankPerks.maxHp ?? 0;
    const thickSkinBonus = thickSkinRanks * 0.01;

    const baseDamage = 26 + lvl * 5;
    const baseHullHp = Math.round((700 + 60 * lvl) * (1 + thickSkinBonus));
    const baseMaxShield = 0;
    const baseCritChance = 8;
    const baseCritMult = 1.5;
    const baseArmor = 12;
    const baseMitigationPct = Math.min(80, Math.round((baseArmor / (baseArmor + 120 + lvl * 8)) * 55));
    const baseDps = Math.round(baseDamage * (1 + (baseCritChance / 100) * (baseCritMult - 1)));
    const baseDmgPerTick = Math.round(baseDps * 1.45);

    let power = 18 + lvl * 6;
    let damage = baseDamage;
    let maxShield = baseMaxShield;
    let critChance = baseCritChance;
    let critMult = baseCritMult;
    let armor = baseArmor;
    let shieldMitigationPct = 0;
    let lootLuck = 5;
    let equippedCount = 0;

    sources.push({
      label: `Hull Formula (Lv.${lvl}${thickSkinRanks > 0 ? ` · Thick Skin Rk.${thickSkinRanks}` : ''})`,
      value: `${baseHullHp} Hull HP`,
      statKey: 'maxHp',
    });

    let gearPower = 0;
    let gearDamage = 0;
    let primaryRawDamage = 0;
    let secondaryRawDamage = 0;
    let gearShield = 0;
    let gearCrit = 0;
    let gearCritMult = 0;
    let gearBossPct = 0;
    let affixDmgPctTotal = 0;
    let affixShieldPctTotal = 0;
    let overkillSpilloverPct = 0;
    let executeThresholdPct = 0;
    let ambushChancePct = 0;
    let hasChainLightning = false;
    let shieldItem: GearItem | undefined;
    const primaryItem = this.state.inventory.find((x) => x.id === h.loadout.primary);

    for (const slot of GEAR_SLOTS) {
      const id = h.loadout[slot];
      if (!id) continue;
      const item = this.state.inventory.find((x) => x.id === id);
      if (!item) continue;
      equippedCount += 1;
      const slotWeight = slot === 'secondary' ? 0.3 : 1.0;

      const pwr = Math.round(item.stats.power * slotWeight);
      gearPower += pwr;
      power += pwr;

      const d = Math.round((item.stats.damage ?? Math.round(item.stats.power * 0.25)) * slotWeight);
      if (slot === 'primary') primaryRawDamage = d;
      if (slot === 'secondary') secondaryRawDamage = d;
      gearDamage += d;
      damage += d;

      if (item.stats.shieldCap) {
        gearShield += item.stats.shieldCap;
        maxShield += item.stats.shieldCap;
      }
      if (item.stats.critChance) {
        const cc = Math.round(item.stats.critChance * slotWeight);
        gearCrit += cc;
        critChance += cc;
      }
      if (item.weaponParts) {
        const partCritMult = item.weaponParts.reduce((s, p) => s + (p.mods.critMultPct ?? 0), 0);
        if (partCritMult > 0) {
          gearCritMult += (partCritMult / 100) * slotWeight;
          critMult += (partCritMult / 100) * slotWeight;
        }
      }
      if (item.manufacturer === 'redline') {
        gearCritMult += 0.14 * slotWeight;
        critMult += 0.14 * slotWeight;
      }
      if (item.legendaryEffect?.includes('Chain Lightning')) {
        hasChainLightning = true;
      }

      if (item.affixRolls && item.affixRolls.length > 0) {
        for (const ar of item.affixRolls) {
          if (ar.statKey === 'critDamage') {
            gearCritMult += (ar.value / 100) * slotWeight;
            critMult += (ar.value / 100) * slotWeight;
          } else if (ar.statKey === 'critChance') {
            const cc = Math.round(ar.value * slotWeight);
            gearCrit += cc;
            critChance += cc;
          } else if (ar.statKey === 'weaponDamage' || ar.statKey === 'fireRate' || ar.statKey === 'elementalDamage' || ar.statKey === 'splashDamage') {
            affixDmgPctTotal += Math.round(ar.value * 0.65 * slotWeight);
          } else if (ar.statKey === 'armorPen') {
            affixDmgPctTotal += Math.round(ar.value * 0.4 * slotWeight);
          } else if (ar.statKey === 'shieldCap') {
            affixShieldPctTotal += ar.value;
          } else if (ar.statKey === 'mitigation') {
            shieldMitigationPct += ar.value;
          } else if (ar.statKey === 'lootLuck') {
            lootLuck += ar.value;
          } else if (ar.statKey === 'overkillSpillover') {
            overkillSpilloverPct += ar.value;
          } else if (ar.statKey === 'executeThreshold') {
            executeThresholdPct += ar.value;
          } else if (ar.statKey === 'ambushChance') {
            ambushChancePct += ar.value;
          }
        }
      } else {
        item.affixes.forEach((afx) => {
          if (afx.includes('Crit Damage')) {
            gearCritMult += 0.12 * slotWeight;
            critMult += 0.12 * slotWeight;
          }
        });
      }

      armor += item.stats.armor ?? 0;
      shieldMitigationPct += item.stats.mitigationPct ?? 0;
      lootLuck += item.stats.lootLuck ?? 0;
      gearBossPct += item.mods?.bossPct ?? 0;
      if (slot === 'shield') shieldItem = item;
    }

    if (affixDmgPctTotal > 0) {
      const capPct = Math.min(120, affixDmgPctTotal);
      damage = Math.round(damage * (1 + capPct / 100));
      sources.push({ label: 'Tiered Affixes', value: `+${capPct}% Weapon Output`, statKey: 'dps' });
    }
    if (affixShieldPctTotal > 0 && maxShield > 0) {
      maxShield = Math.round(maxShield * (1 + Math.min(80, affixShieldPctTotal) / 100));
    }

    const damageAfterGear = damage;

    let activeGimmick: ComputedStats['activeGimmick'];
    if (primaryItem) {
      const g = MANUFACTURER_GIMMICKS[primaryItem.manufacturer];
      let liveDetail = g.desc;
      if (primaryItem.manufacturer === 'redline') {
        const stacks = Math.min(5, this.state.run.overdriveStacks ?? 0);
        const pct = stacks * 6;
        if (pct > 0) damage = Math.round(damage * (1 + pct / 100));
        liveDetail = `Overdrive ${stacks}/5 (+${pct}% ROF/DPS)`;
        sources.push({ label: `Gimmick: Redline ${g.name}`, value: `+${pct}% ROF (${stacks}/5 ticks)`, statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'ironwood') {
        critMult += 0.22;
        liveDetail = '+22% Crit Mult & 15% Armor Shred on crit';
        sources.push({ label: `Gimmick: Ironwood ${g.name}`, value: '+22% Crit Mult + Armor Shred', statKey: 'critMult' });
      } else if (primaryItem.manufacturer === 'blastforge') {
        const splashPct = this.state.run.activeMode === 'endless' ? 28 : 18;
        damage = Math.round(damage * (1 + splashPct / 100));
        liveDetail = `+${splashPct}% Explosive Splash on hit`;
        sources.push({ label: `Gimmick: BlastForge ${g.name}`, value: `+${splashPct}% Splash DMG`, statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'prismatek') {
        liveDetail = 'Elemental Arc (+14% Status Arc)';
        sources.push({ label: `Gimmick: Prismatek ${g.name}`, value: '+14% Status Arc', statKey: 'dps' });
      } else if (primaryItem.manufacturer === 'throwtech') {
        const cyc = (this.state.run.magTickCycle ?? 0) + 1;
        liveDetail = `Reload Detonation (${cyc}/3 mag · +35% burst)`;
        sources.push({ label: `Gimmick: ThrowTech ${g.name}`, value: `Cycle ${cyc}/3 (+35% on 3rd tick)`, statKey: 'dmgPerTick' });
      } else if (primaryItem.manufacturer === 'helixworks') {
        liveDetail = '30% Ricochet chance (+45% bonus hit)';
        sources.push({ label: `Gimmick: HelixWorks ${g.name}`, value: '30% Ricochet (+45% DMG)', statKey: 'dps' });
      }

      activeGimmick = {
        manufacturer: primaryItem.manufacturer,
        name: g.name,
        shortTag: g.shortTag,
        liveDetail,
      };
    }

    sources.push({ label: `Equipped Gear (${equippedCount}/7 · Secondary 30%)`, value: `+${gearPower} PWR, +${gearDamage} DMG`, statKey: 'dps' });
    if (gearCrit > 0) sources.push({ label: 'Gear Crit Chance', value: `+${gearCrit}%`, statKey: 'critChance' });
    if (gearCritMult > 0) sources.push({ label: 'Gear Crit Mult', value: `+${Math.round(gearCritMult * 100)}%`, statKey: 'critMult' });
    if (gearShield > 0) sources.push({ label: 'Equipped Shield Frame', value: `+${gearShield} Shield`, statKey: 'maxShield' });

    let shieldTurtleBonus = 0;
    if (shieldItem?.shieldBehavior === 'Turtle') {
      const nextSh = Math.round(maxShield * 1.5);
      shieldTurtleBonus = nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: 'Shield: Turtle Frame', value: 'x1.5 Cap / x0.5 Recharge', statKey: 'maxShield' });
    }
    let ampBuffDmg = 0;
    if (shieldItem?.shieldBehavior === 'Amp' && this.state.run.shield >= maxShield && maxShield > 0) {
      const prevD = damage;
      damage = Math.round(damage * 1.25);
      ampBuffDmg = damage - prevD;
      sources.push({ label: 'Shield: Amp Full Charge', value: '+25% DMG at 100% Shield', statKey: 'dps' });
    }

    let skillTreeDmgBonus = 0;
    let skillTreeCritBonus = 0;
    let skillTreeShieldBonus = 0;
    if (h.id === 'vesper') {
      critChance += 15;
      skillTreeCritBonus += 15;
      critMult += 0.1;
      sources.push({ label: `${h.name} Perk`, value: '+15% Crit, +10% Crit Mult', statKey: 'critChance' });
    } else if (h.id === 'silas') {
      const prevD = damage;
      damage = Math.round(damage * 1.15);
      skillTreeDmgBonus += damage - prevD;
      sources.push({ label: `${h.name} Perk`, value: '+15% Heavy & Splash DMG', statKey: 'dps' });
    } else if (h.id === 'josie') {
      lootLuck += 18;
      sources.push({ label: `${h.name} Perk`, value: '+18% Loot & Scrap', statKey: 'dps' });
    } else if (h.id === 'doc') {
      const nextSh = Math.round(maxShield * 1.12);
      skillTreeShieldBonus += nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: `${h.name} Perk`, value: '+12% Max Shield', statKey: 'maxShield' });
    }

    const boosts = this.getClassModBoosts(h.id);
    const tree = HUNTER_SKILL_TREES[h.id];
    let totalEffectiveRanks = 0;
    let skillDpsPct = 0;
    let skillCrit = 0;
    let skillCritMultPct = 0;
    let skillHpFlat = 0;
    let skillHpPct = 0;
    let skillShieldFlat = 0;
    let skillShieldPct = 0;
    let skillMitPct = 0;
    let skillArmorFlat = 0;
    let skillBossPct = 0;
    let skillLuck = 0;
    let skillAllPct = 0;
    let skillOverkillPct = 0;
    let skillExecutePct = 0;
    let skillAmbushPct = 0;

    for (const node of tree) {
      const effRk = (h.skillRanks[node.id] ?? 0) + (boosts[node.id] ?? 0);
      if (effRk <= 0) continue;
      totalEffectiveRanks += effRk;
      const fx = node.effects;
      if (fx.dpsPct) skillDpsPct += fx.dpsPct * effRk;
      if (fx.critChance) skillCrit += fx.critChance * effRk;
      if (fx.critMultPct) skillCritMultPct += fx.critMultPct * effRk;
      if (fx.maxHp) skillHpFlat += fx.maxHp * effRk;
      if (fx.hpPct) skillHpPct += fx.hpPct * effRk;
      if (fx.maxShield) skillShieldFlat += fx.maxShield * effRk;
      if (fx.shieldPct) skillShieldPct += fx.shieldPct * effRk;
      if (fx.mitigationPct) skillMitPct += fx.mitigationPct * effRk;
      if (fx.armor) skillArmorFlat += fx.armor * effRk;
      if (fx.bossDmgPct) skillBossPct += fx.bossDmgPct * effRk;
      if (fx.lootLuck) skillLuck += fx.lootLuck * effRk;
      if (fx.allStatsPct) skillAllPct += fx.allStatsPct * effRk;
      if (fx.overkillPct) skillOverkillPct += fx.overkillPct * effRk;
      if (fx.executePct) skillExecutePct += fx.executePct * effRk;
      if (fx.ambushChancePct) skillAmbushPct += fx.ambushChancePct * effRk;
    }

    if (skillOverkillPct > 0) overkillSpilloverPct += skillOverkillPct;
    if (skillExecutePct > 0) executeThresholdPct += skillExecutePct;
    if (skillAmbushPct > 0) ambushChancePct += skillAmbushPct;

    let skillHpBonus = 0;
    if (totalEffectiveRanks > 0) {
      const totalDmgMult = 1 + (skillDpsPct + skillAllPct) / 100;
      const prevD = damage;
      damage = Math.round(damage * totalDmgMult);
      skillTreeDmgBonus += damage - prevD;

      if (skillCrit > 0) {
        critChance += skillCrit;
        skillTreeCritBonus += skillCrit;
      }
      if (skillCritMultPct > 0) critMult += skillCritMultPct / 100;
      if (skillShieldFlat > 0 || skillShieldPct > 0 || skillAllPct > 0) {
        const nextSh = Math.round((maxShield + skillShieldFlat) * (1 + (skillShieldPct + skillAllPct) / 100));
        skillTreeShieldBonus += nextSh - maxShield;
        maxShield = nextSh;
      }
      if (skillArmorFlat > 0) armor += skillArmorFlat;
      if (skillMitPct > 0) shieldMitigationPct += skillMitPct;
      if (skillBossPct > 0) gearBossPct += skillBossPct;
      if (skillLuck > 0) lootLuck += skillLuck;

      skillHpBonus = Math.round(skillHpFlat + baseHullHp * ((skillHpPct + skillAllPct) / 100));
      const summaryParts: string[] = [];
      if (skillDpsPct + skillAllPct > 0) summaryParts.push(`+${Math.round(skillDpsPct + skillAllPct)}% DPS`);
      if (skillHpBonus > 0) summaryParts.push(`+${skillHpBonus} HP`);
      if (skillCrit > 0) summaryParts.push(`+${skillCrit.toFixed(1)}% Crit`);
      if (skillMitPct > 0) summaryParts.push(`+${skillMitPct.toFixed(1)}% Mit`);
      sources.push({
        label: `Skill Tree (${totalEffectiveRanks} ranks)`,
        value: summaryParts.slice(0, 3).join(', ') || `+${totalEffectiveRanks} ranks`,
        statKey: 'dps',
      });
    }
    const totalRanks = totalEffectiveRanks;

    let cacheRankDmgBonus = 0;
    const cacheRankCritBonus = 0;
    let cacheRankShieldBonus = 0;
    if (this.state.research.completedIds.includes('ballistics_theory')) {
      const prevD = damage;
      damage = Math.round(damage * 1.01);
      cacheRankDmgBonus += damage - prevD;
      sources.push({ label: 'Research: Ballistics Theory', value: '+1% Weapon DMG', statKey: 'dps' });
    }
    if (this.state.research.completedIds.includes('shield_dynamics')) {
      const nextSh = Math.round(maxShield * 1.02);
      cacheRankShieldBonus += nextSh - maxShield;
      maxShield = nextSh;
      sources.push({ label: 'Research: Shield Dynamics', value: '+2% Shield', statKey: 'maxShield' });
    }
    const dmgRanks = this.state.account.cacheRankPerks.damage ?? 0;
    if (dmgRanks > 0) {
      const prevD = damage;
      damage = Math.round(damage * (1 + dmgRanks * 0.005));
      cacheRankDmgBonus += damage - prevD;
      sources.push({ label: `Cache Rank: Heavy Hand (Rk.${dmgRanks})`, value: `+${(dmgRanks * 0.5).toFixed(1)}% DMG`, statKey: 'dps' });
    }

    let mutatorMultTotal = 1.0;
    let activeBuffDmgBonus = ampBuffDmg;
    let activeBuffCritBonus = 0;
    for (const mutId of this.state.run.activeMutators ?? []) {
      const m = SECTOR_MUTATORS[mutId];
      if (!m) continue;
      if (m.playerDpsMult !== 1) {
        const prevD = damage;
        damage = Math.round(damage * m.playerDpsMult);
        activeBuffDmgBonus += damage - prevD;
        mutatorMultTotal *= m.playerDpsMult;
      }
      lootLuck += m.dropLuckBonus;
    }
    const activeSubZone = SHIFTING_SUBZONES.find((z) => z.id === this.state.run.activeSubZoneId);
    if (activeSubZone) lootLuck += activeSubZone.dropLuckBonus;

    const hasOverdrive = this.state.activeBuffs.some((b) => b.id === 'stk_overdrive');
    if (hasOverdrive) {
      const prevD = damage;
      damage = Math.round(damage * 1.22);
      activeBuffDmgBonus += damage - prevD;
      critChance += 10;
      activeBuffCritBonus += 10;
      critMult += 0.15;
      sources.push({ label: 'Buff: Rivet Overdrive', value: '+22% DPS, +10% Crit', statKey: 'dps' });
    }
    if (this.state.run.roamCoverage && this.state.run.activeMode === 'roam') {
      const prevD = damage;
      damage = Math.round(damage * 1.18);
      activeBuffDmgBonus += damage - prevD;
      sources.push({ label: `Coverage: ${this.state.run.roamCoverage.name}`, value: '+18% Weapon DMG', statKey: 'dmgPerTick' });
    }
    if (this.state.run.actionSkillActiveSec > 0) {
      const prevD = damage;
      damage = Math.round(damage * 1.55);
      activeBuffDmgBonus += damage - prevD;
      lootLuck += h.id === 'josie' ? 40 : 0;
      sources.push({ label: `Action Skill: ${h.actionSkillName}`, value: '+55% Burst', statKey: 'dps' });
    }

    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    const vehActive = Boolean(veh && this.state.wallet.vehicleFuel > 0 && veh.condition > 0);
    const yieldMult = vehActive && veh ? veh.yieldMult : 1.0;
    const vehAmbushBonus = vehActive && veh ? veh.speedBonus : 0;
    if (vehAmbushBonus > 0 && veh) ambushChancePct += vehAmbushBonus;
    sources.push({
      label: veh ? `Vehicle: ${veh.name}` : 'Vehicle: On Foot',
      value: `${yieldMult.toFixed(2)}x Yield`,
      statKey: 'dps',
    });

    const cappedCrit = Math.min(85, Math.round(critChance));
    const roundedCritMult = Number(critMult.toFixed(2));
    const critAvgMult = 1 + (cappedCrit / 100) * (roundedCritMult - 1);
    const risk = RISK_SETTINGS.find((r) => r.id === this.state.run.riskSetting) ?? RISK_SETTINGS[1];
    const dps = Math.round(damage * critAvgMult * risk.dpsMult);
    const dmgPerTick = Math.max(1, Math.round(dps * 0.48));

    const scaleFactor = damageAfterGear > 0 ? dps / damageAfterGear : 1;
    const primaryDps = Math.round(primaryRawDamage * scaleFactor);
    const secondaryDps = Math.round(secondaryRawDamage * scaleFactor);

    const boss = BOSSES.find((b) => b.id === this.state.run.preppedBossId) ?? BOSSES[0];
    const wepEl = primaryItem?.element ?? 'kinetic';
    const secEl = primaryItem?.secondaryElement;
    let bossMult = 1.0;
    let bossElMult = 1.0;
    if (wepEl === boss.weakness || secEl === boss.weakness) {
      bossMult = 1.3;
      bossElMult = 1.3;
    } else if (wepEl === boss.resistance) {
      bossMult = 0.7;
      bossElMult = 0.7;
    }
    if (gearBossPct > 0) bossMult *= 1 + gearBossPct / 100;
    const bossDps = Math.round(dps * bossMult);
    const bossDmgPerTick = Math.max(1, Math.round(bossDps * 0.48));

    const armorMit = Math.round((armor / (armor + 120 + lvl * 8)) * 55);
    const gearMitFromArmor = Math.max(0, armorMit - baseMitigationPct);
    const mitigationPct = Math.min(80, armorMit + shieldMitigationPct);
    sources.push({ label: `Armor (${armor}) + Shield Platings`, value: `${mitigationPct}% Mitigation (cap 80%)`, statKey: 'mitigation' });

    const rawLevelHullHp = 700 + 60 * lvl;
    const thickSkinHpDelta = baseHullHp - rawLevelHullHp;
    const hullHp = baseHullHp + skillHpBonus;
    const maxHp = hullHp + maxShield;
    const ehp = Math.round(maxHp / Math.max(0.2, 1 - mitigationPct / 100));

    const isBossView = this.state.run.viewMode === 'boss' || this.state.run.activeMode === 'boss';
    const activeElMult = isBossView
      ? bossElMult
      : wepEl === this.state.run.enemyElement || secEl === this.state.run.enemyElement
        ? 1.3
        : 1.0;
    const weaponBase = Math.max(1, baseDamage + gearDamage);
    const skillModMult = Number(Math.max(0.5, damage / Math.max(1, weaponBase * Math.max(0.5, mutatorMultTotal))).toFixed(2));
    const dmgEquation: ComputedStats['dmgEquation'] = {
      weaponBase,
      skillModMult,
      critAvgMult: Number(critAvgMult.toFixed(2)),
      elementMult: activeElMult,
      mutatorMult: Number((mutatorMultTotal * risk.dpsMult).toFixed(2)),
      tickScale: 0.48,
      total: isBossView ? bossDmgPerTick : Math.round(dmgPerTick * activeElMult),
      targetName: isBossView ? boss.name : this.state.run.enemyName,
    };

    const toDps = (raw: number) => Math.round(raw * critAvgMult * risk.dpsMult);
    const waterfall: ComputedStats['waterfall'] = {
      dps: [
        { bucket: 'Base', detail: `Lv.${lvl} Hunter Chassis`, value: toDps(baseDamage), display: `${toDps(baseDamage)}` },
        { bucket: 'Gear', detail: `${equippedCount}/7 Slots (Sec 30% = +${secondaryDps})`, value: toDps(gearDamage), display: `+${toDps(gearDamage)}` },
        { bucket: 'Skill Tree', detail: `${h.name} Perk + ${totalRanks} Ranks`, value: toDps(skillTreeDmgBonus), display: `+${toDps(skillTreeDmgBonus)}` },
        { bucket: 'Cache Rank', detail: `Heavy Hand Rk.${dmgRanks} + Research`, value: toDps(cacheRankDmgBonus), display: `+${toDps(cacheRankDmgBonus)}` },
        { bucket: 'Active Buffs', detail: 'Consumables, Coverage & Action Skill', value: toDps(activeBuffDmgBonus), display: `+${toDps(activeBuffDmgBonus)}` },
      ],
      dmgPerTick: [
        { bucket: 'Base', detail: `Lv.${lvl} Base × 0.48 tick`, value: Math.round(toDps(baseDamage) * 0.48), display: `${Math.round(toDps(baseDamage) * 0.48)}` },
        { bucket: 'Gear', detail: 'Primary + Secondary (30%)', value: Math.round(toDps(gearDamage) * 0.48), display: `+${Math.round(toDps(gearDamage) * 0.48)}` },
        { bucket: 'Skill Tree', detail: `${totalRanks} Effective Ranks`, value: Math.round(toDps(skillTreeDmgBonus) * 0.48), display: `+${Math.round(toDps(skillTreeDmgBonus) * 0.48)}` },
        { bucket: 'Cache Rank', detail: 'Cache Rank + Research', value: Math.round(toDps(cacheRankDmgBonus) * 0.48), display: `+${Math.round(toDps(cacheRankDmgBonus) * 0.48)}` },
        { bucket: 'Active Buffs', detail: 'Buffs & Coverage', value: Math.round(toDps(activeBuffDmgBonus) * 0.48), display: `+${Math.round(toDps(activeBuffDmgBonus) * 0.48)}` },
      ],
      critChance: [
        { bucket: 'Base', detail: 'Baseline Optic Focus', value: baseCritChance, display: `${baseCritChance}%` },
        { bucket: 'Gear', detail: 'Weapons & Optics', value: gearCrit, display: `+${gearCrit}%` },
        { bucket: 'Skill Tree', detail: `${h.name} Perk & Nodes`, value: skillTreeCritBonus, display: `+${skillTreeCritBonus}%` },
        { bucket: 'Cache Rank', detail: 'Mastery', value: Math.round(cacheRankCritBonus), display: `+${cacheRankCritBonus.toFixed(1)}%` },
        { bucket: 'Active Buffs', detail: hasOverdrive ? 'Rivet Overdrive (+10%)' : 'None active', value: activeBuffCritBonus, display: `+${activeBuffCritBonus}%` },
      ],
      maxHp: [
        { bucket: 'Base', detail: `700 + 60 × Lv.${lvl}`, value: rawLevelHullHp, display: `${rawLevelHullHp}` },
        { bucket: 'Gear', detail: `Equipped Shield Pool (+${gearShield + shieldTurtleBonus})`, value: gearShield + shieldTurtleBonus, display: `+${gearShield + shieldTurtleBonus}` },
        { bucket: 'Skill Tree', detail: `${totalRanks} Ranks + Perk`, value: skillHpBonus + skillTreeShieldBonus, display: `+${skillHpBonus + skillTreeShieldBonus}` },
        { bucket: 'Cache Rank', detail: `Thick Skin Rk.${thickSkinRanks}`, value: thickSkinHpDelta + cacheRankShieldBonus, display: `+${thickSkinHpDelta + cacheRankShieldBonus}` },
        { bucket: 'Active Buffs', detail: `Risk Setting: ${risk.label} (×${risk.survMult.toFixed(2)} surv)`, value: 0, display: `×${risk.survMult.toFixed(2)}` },
      ],
      maxShield: [
        { bucket: 'Base', detail: 'Unshielded Chassis', value: 0, display: '0' },
        { bucket: 'Gear', detail: shieldItem ? `${shieldItem.name}${shieldItem.shieldBehavior ? ` (${shieldItem.shieldBehavior})` : ''}` : 'No Shield equipped', value: gearShield + shieldTurtleBonus, display: `+${gearShield + shieldTurtleBonus}` },
        { bucket: 'Skill Tree', detail: h.id === 'doc' ? 'Fixer +12% Max Shield' : 'Hunter Perk', value: skillTreeShieldBonus, display: `+${skillTreeShieldBonus}` },
        { bucket: 'Cache Rank', detail: 'Research Shield Dynamics', value: cacheRankShieldBonus, display: `+${cacheRankShieldBonus}` },
        { bucket: 'Active Buffs', detail: `Active Shield: ${Math.round(this.state.run.shield)}/${maxShield}`, value: 0, display: '—' },
      ],
      mitigation: [
        { bucket: 'Base', detail: `Base Armor (${baseArmor})`, value: baseMitigationPct, display: `${baseMitigationPct}%` },
        { bucket: 'Gear', detail: `Armor (${armor - baseArmor}) + Shield Plating (+${shieldMitigationPct}%)`, value: gearMitFromArmor + shieldMitigationPct, display: `+${gearMitFromArmor + shieldMitigationPct}%` },
        { bucket: 'Skill Tree', detail: 'Defensive Nodes & Bulkhead', value: 0, display: '+0%' },
        { bucket: 'Cache Rank', detail: 'Research Defense Plating', value: 0, display: '+0%' },
        { bucket: 'Active Buffs', detail: `Hard Cap: 80% (${Math.max(0, 80 - mitigationPct)}% headroom)`, value: 0, display: `${mitigationPct}/80%` },
      ],
    };

    let shieldBreakLabel = 'Standard';
    let shieldBreakDetail = 'Standard barrier · 1-tick recharge delay on break';
    if (maxShield <= 0) {
      shieldBreakLabel = 'None';
      shieldBreakDetail = 'No Shield equipped in Loadout.';
    } else if (this.state.run.shieldBroken || this.state.run.shield <= 0) {
      shieldBreakLabel = 'Broken';
      shieldBreakDetail = `Barrier depleted · Recharge in ${Math.max(0, this.state.run.shieldRechargeDelayTicks)} tick(s)`;
    } else if (shieldItem?.shieldBehavior) {
      shieldBreakLabel = shieldItem.shieldBehavior;
      if (shieldItem.shieldBehavior === 'Nova') {
        shieldBreakDetail = `Nova (${this.state.run.novaArmed ? 'Armed' : 'Re-arms >50%'}): 150% Shield cap blast on break`;
      } else if (shieldItem.shieldBehavior === 'Absorb') {
        shieldBreakDetail = 'Absorb: 15% chance on hit to restore 5% Shield';
      } else if (shieldItem.shieldBehavior === 'Amp') {
        shieldBreakDetail = 'Amp: +25% damage while Shield is at 100%';
      } else if (shieldItem.shieldBehavior === 'Turtle') {
        shieldBreakDetail = 'Turtle: 1.5x capacity / 0.5x recharge rate';
      } else {
        shieldBreakDetail = 'Standard shield frame';
      }
    }
    sources.push({ label: 'Shield Break Frame', value: shieldBreakDetail, statKey: 'shieldBreak' });

    const cappedOverkill = Math.min(100, Math.round(overkillSpilloverPct));
    const cappedExecute = Math.min(25, Number(executeThresholdPct.toFixed(1)));
    const cappedAmbush = Math.min(65, Math.round(ambushChancePct));
    const packSpawnChancePct = 28;
    const pType = primaryItem?.weaponType;
    const isAoeWeapon = pType === 'Launcher' || pType === 'Shotgun' || hasChainLightning;
    const aoeWeaponLabel =
      pType === 'Launcher'
        ? 'Launcher Splash (100%)'
        : hasChainLightning
          ? 'Chain Lightning (90%)'
          : pType === 'Shotgun'
            ? 'Shotgun Spread (85%)'
            : 'Single-Target';

    const roamArea = ROAM_AREAS.find((a) => a.id === this.state.run.roamAreaId) ?? ROAM_AREAS[0];
    const areaEnemyHp = Math.max(1, this.getAreaEnemySpec(roamArea.level).hp);
    const effectiveEnemyHp = Math.max(1, areaEnemyHp * (1 - cappedExecute / 100));
    const roamElMult = wepEl === roamArea.weakness || secEl === roamArea.weakness ? 1.3 : 1.0;
    const effRoamDmg = Math.max(1, dmgPerTick * roamElMult);
    const rawRatio = effRoamDmg / effectiveEnemyHp;
    const baseKillsPerTick = rawRatio < 1 ? rawRatio : 1 + (rawRatio - 1) * (cappedOverkill / 100);
    const avgPackMembers = 1 + (packSpawnChancePct / 100) * 1.35;
    const aoeMult = isAoeWeapon
      ? 1 + (avgPackMembers - 1) * (pType === 'Launcher' ? 0.95 : 0.8)
      : 1 + (avgPackMembers - 1) * (cappedOverkill / 100) * 0.45;
    const ambushMult = 1 + (cappedAmbush / 100) * 0.85;
    const projectedKillsPerTick = Number(Math.min(6, baseKillsPerTick * aoeMult * ambushMult).toFixed(2));
    const recentKills = this.state.run.recentTickKills ?? [];
    const recentSum = recentKills.reduce((a, b) => a + b, 0);
    const liveKillsPerTick =
      recentKills.length >= 3 || recentSum > 0
        ? Number((recentSum / Math.max(1, recentKills.length)).toFixed(2))
        : projectedKillsPerTick;

    return {
      dps,
      baseDps,
      bossDps,
      primaryDps,
      secondaryDps,
      dmgPerTick,
      baseDmgPerTick,
      bossDmgPerTick,
      power,
      maxHp,
      baseMaxHp: baseHullHp,
      hullHp,
      maxShield,
      baseMaxShield,
      ehp,
      critChance: cappedCrit,
      baseCritChance,
      critMult: roundedCritMult,
      baseCritMult,
      mitigationPct,
      baseMitigationPct,
      shieldBreakLabel,
      shieldBreakDetail,
      armor,
      lootLuck,
      yieldMult,
      equippedCount,
      offlineCapHours: this.getOfflineCapHours(),
      overkillSpilloverPct: cappedOverkill,
      executeThresholdPct: cappedExecute,
      ambushChancePct: cappedAmbush,
      packSpawnChancePct,
      isAoeWeapon,
      aoeWeaponLabel,
      projectedKillsPerTick,
      liveKillsPerTick,
      dmgEquation,
      waterfall,
      activeGimmick,
      sources,
    };
  }

  public getAreaDuel(areaId: string): AreaDuelPreview {
    const area = ROAM_AREAS.find((a) => a.id === areaId) ?? ROAM_AREAS[0];
    const stats = this.getComputedStats();
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((i) => i.id === h.loadout.primary);
    const wepEl = primary?.element ?? 'kinetic';
    const weaknessMult = wepEl === area.weakness || primary?.secondaryElement === area.weakness ? 1.3 : 1.0;
    const spec = this.getAreaEnemySpec(area.level);
    const enemyHp = spec.hp;
    const enemyDmgPerTick = Math.max(2, Math.round(spec.rawDmg * (1 - stats.mitigationPct / 100)));
    const yourDmgPerTick = Math.max(1, Math.round(stats.dmgPerTick * weaknessMult));
    const yourPool = stats.maxHp + stats.maxShield;
    return { areaId: area.id, enemyHp, enemyDmgPerTick, yourDmgPerTick, yourPool };
  }

  public getCraftingXpPerUnit(secPerUnit: number): { xpPerUnit: number; strongestAreaName: string; roamXpPerHr: number } {
    let best = ROAM_AREAS[0];
    for (const area of ROAM_AREAS) {
      if (area.level <= this.state.account.level) best = area;
    }
    const duel = this.getAreaDuel(best.id);
    const estTicksToKill = Math.max(1, Math.ceil(duel.enemyHp / Math.max(1, duel.yourDmgPerTick)));
    const xpPerKill = Math.round((26 + best.level * 9) * best.xpMult);
    const xpPerTick = Math.max(1, Math.round(((8 + best.level * 2) / 3) * best.xpMult)) + xpPerKill / estTicksToKill;
    const roamXpPerHr = Math.round(xpPerTick * 3600);
    const roamXpPerSec = roamXpPerHr / 3600;
    const xpPerUnit = Math.max(1, Math.round(roamXpPerSec * 0.775 * secPerUnit));
    return { xpPerUnit, strongestAreaName: best.name, roamXpPerHr };
  }

  public getDamageBreakdown(): DamageBreakdown {
    const stats = this.getComputedStats();
    const h = this.state.hunters[this.state.activeHunterId];
    const primary = this.state.inventory.find((i) => i.id === h.loadout.primary);
    const el = primary?.element ?? 'kinetic';
    const critShare = Math.min(45, Math.max(8, Math.round((stats.critChance / 100) * (stats.critMult - 1) * 100)));
    const legItems = Object.values(h.loadout).filter((id) => {
      const it = this.state.inventory.find((x) => x.id === id);
      return it?.rarity === 'legendary';
    }).length;
    const totalSkills = Object.values(h.skillRanks).reduce((a, b) => a + b, 0);
    const legSkillShare = Math.min(35, 6 + legItems * 6 + Math.floor(totalSkills * 0.6));
    const remaining = Math.max(20, 100 - critShare - legSkillShare);
    const elemShare = el === 'kinetic' ? Math.round(remaining * 0.15) : Math.round(remaining * 0.62);
    const kinShare = Math.max(5, 100 - critShare - legSkillShare - elemShare);
    return {
      totalDps: stats.dps,
      kineticPct: kinShare,
      elementalPct: elemShare,
      critPct: critShare,
      legendarySkillPct: legSkillShare,
      primaryElement: el,
    };
  }

  public getIdleEfficiency(): IdleEfficiencyBreakdown {
    const stats = this.getComputedStats();
    const veh = this.state.vehicles.find((v) => v.id === this.state.equippedVehicleId);
    const hasFuelCond = Boolean(veh && this.state.wallet.vehicleFuel > 0 && veh.condition > 0);
    const hasCov = Boolean(this.state.run.roamCoverage);
    const hasBelt = Boolean(this.state.belt.pre && this.state.belt.mid && this.state.belt.emergency);
    const safeZone = this.state.run.killedSinceLastDeath;
    const streakOn = this.state.run.tickStreak >= 3;
    const factors = [
      { label: 'Active Vehicle Fuel & Hull', ok: hasFuelCond, pts: 25 },
      { label: 'Safe Zone & Kill Streak Active', ok: safeZone, pts: 25 },
      { label: 'Roam Coverage Pack Active', ok: hasCov, pts: 20 },
      { label: '3/3 Belt Consumables Slotted', ok: hasBelt, pts: 15 },
      { label: `Tick Streak Bonus (+${Math.min(5, Math.floor(this.state.run.tickStreak / 5))}%)`, ok: streakOn, pts: 15 },
    ];
    let score = factors.reduce((acc, f) => acc + (f.ok ? f.pts : 0), 0);
    if (stats.equippedCount < 5) score = Math.max(0, score - 10);
    return { score: Math.min(100, Math.max(0, score)), factors };
  }

  public getRecipeQualityRange(baseQuality: number): { min: number; max: number } {
    const fixerBonus = this.state.activeHunterId === 'doc' ? 12 : 0;
    const orbits = this.getMasteryOrbits();
    const svcRank = orbits.find((o) => o.id === 'services')?.rank ?? 0;
    const min = Math.min(100, Math.max(50, baseQuality + fixerBonus - 4 + svcRank));
    const max = Math.min(100, baseQuality + fixerBonus + 6 + svcRank * 2);
    return { min, max };
  }

  public previewPresetDiff(presetId: string): { dpsDelta: number; hpDelta: number; shieldDelta: number; powerDelta: number } {
    const h = this.state.hunters[this.state.activeHunterId];
    const preset = h.presets.find((p) => p.id === presetId);
    if (!preset) return { dpsDelta: 0, hpDelta: 0, shieldDelta: 0, powerDelta: 0 };
    const before = this.getComputedStats();
    const origLoadout = h.loadout;
    h.loadout = { ...preset.slots };
    const after = this.getComputedStats();
    h.loadout = origLoadout;
    return {
      dpsDelta: after.dps - before.dps,
      hpDelta: after.maxHp - before.maxHp,
      shieldDelta: after.maxShield - before.maxShield,
      powerDelta: after.power - before.power,
    };
  }

  public previewEquipDelta(itemId: string): { dpsDelta: number; ehpDelta: number; shieldDelta: number; hpDelta: number } {
    const h = this.state.hunters[this.state.activeHunterId];
    const item = this.state.inventory.find((i) => i.id === itemId);
    if (!item) return { dpsDelta: 0, ehpDelta: 0, shieldDelta: 0, hpDelta: 0 };
    const before = this.getComputedStats();
    const origLoadout = h.loadout;
    h.loadout = { ...origLoadout, [item.slot]: item.id };
    const after = this.getComputedStats();
    h.loadout = origLoadout;
    return {
      dpsDelta: after.dps - before.dps,
      ehpDelta: after.ehp - before.ehp,
      shieldDelta: after.maxShield - before.maxShield,
      hpDelta: after.maxHp - before.maxHp,
    };
  }

  public previewSkillPlanStats(plannedRanks: Record<string, number>): {
    dpsDelta: number;
    hpDelta: number;
    shieldDelta: number;
    ehpDelta: number;
    critDelta: number;
    projectedDps: number;
    projectedEhp: number;
  } {
    const h = this.state.hunters[this.state.activeHunterId];
    const before = this.getComputedStats();
    const origRanks = h.skillRanks;
    h.skillRanks = { ...plannedRanks };
    const after = this.getComputedStats();
    h.skillRanks = origRanks;
    return {
      dpsDelta: after.dps - before.dps,
      hpDelta: after.maxHp - before.maxHp,
      shieldDelta: after.maxShield - before.maxShield,
      ehpDelta: after.ehp - before.ehp,
      critDelta: after.critChance - before.critChance,
      projectedDps: after.dps,
      projectedEhp: after.ehp,
    };
  }

  public comparePresets(presetAId: string, presetBId: string): { statsA: ComputedStats; statsB: ComputedStats } | null {
    const h = this.state.hunters[this.state.activeHunterId];
    const pA = h.presets.find((p) => p.id === presetAId);
    const pB = h.presets.find((p) => p.id === presetBId);
    if (!pA || !pB) return null;
    const origLoadout = h.loadout;
    h.loadout = { ...pA.slots };
    const statsA = this.getComputedStats();
    h.loadout = { ...pB.slots };
    const statsB = this.getComputedStats();
    h.loadout = origLoadout;
    return { statsA, statsB };
  }

  public exportBuildSnapshot(): string {
    const h = this.state.hunters[this.state.activeHunterId];
    const stats = this.getComputedStats();
    const loadoutSummary: Record<string, string> = {};
    GEAR_SLOTS.forEach((slot) => {
      const it = this.state.inventory.find((i) => i.id === h.loadout[slot]);
      if (it) loadoutSummary[slot] = `${it.name} (${it.rarity} Lv.${it.level} ${it.element} ${it.stats.power} PWR)`;
    });
    return JSON.stringify(
      {
        game: 'CyberCache',
        version: APP_VERSION,
        handle: `@${this.state.account.handle}`,
        level: this.state.account.level,
        hunter: `${h.name} (${h.archetype})`,
        power: stats.power,
        dps: stats.dps,
        maxHp: stats.maxHp,
        maxShield: stats.maxShield,
        loadout: loadoutSummary,
        skillRanks: h.skillRanks,
        pinnedWeaponIds: h.pinnedWeaponIds ?? [],
      },
      null,
      2,
    );
  }

  public exportActivityLog(format: 'json' | 'csv'): string {
    if (format === 'json') {
      return JSON.stringify(
        this.state.activityLog.map((e) => ({
          ts: new Date(e.ts).toISOString(),
          tag: e.tag,
          text: e.text,
          rarity: e.rarity ?? null,
          odds: e.odds ?? null,
        })),
        null,
        2,
      );
    }
    const header = 'timestamp,tag,rarity,odds,text';
    const rows = this.state.activityLog.map((e) => {
      const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
      return [new Date(e.ts).toISOString(), e.tag, e.rarity ?? '', e.odds ?? '', esc(e.text)].join(',');
    });
    return [header, ...rows].join('\n');
  }

  /**
   * OD-11: Milestone skin unlocks remain device-local, reading real server-hydrated
   * lifetime stats, collections, and world boss tier. Zero currency minting or spend.
   */
  public getSkinUnlockProgress(skinId: string): {
    unlocked: boolean;
    readyToClaim: boolean;
    current: number;
    target: number;
    label: string;
  } {
    const skin = COSMETIC_SKINS.find((s) => s.id === skinId);
    if (!skin) return { unlocked: false, readyToClaim: false, current: 0, target: 1, label: '' };
    if (skin.isStandard || this.state.ownedSkins.includes(skin.id)) {
      return { unlocked: true, readyToClaim: false, current: 1, target: 1, label: 'Unlocked' };
    }
    const cond = skin.unlockCondition;
    if (!cond) {
      return { unlocked: false, readyToClaim: false, current: 0, target: 1, label: skin.craftable ? 'Craftable' : 'Unavailable' };
    }
    let current = 0;
    if (cond.kind === 'boss_clears') {
      current = Math.max(this.state.lifetime.bossesCleared, this.state.run.bossFirstClearedIds.length);
    } else if (cond.kind === 'endless_depth') {
      current = Math.max(this.state.lifetime.bestEndlessDepth, this.state.run.endlessDepth);
    } else if (cond.kind === 'collections') {
      current = this.state.collections.length;
    } else if (cond.kind === 'world_boss_tiers') {
      current = Math.max(0, (this.state.worldBoss?.currentTier ?? 1) - 1);
    }
    return {
      unlocked: false,
      readyToClaim: current >= cond.target,
      current: Math.min(cond.target, current),
      target: cond.target,
      label: cond.label,
    };
  }

  // ===== Client-Only Local UI State Mutators =====

  public updateLocalSettings(patch: Partial<GameState['settings']>): ActionResult {
    this.state.settings = { ...this.state.settings, ...patch };
    audio.soundEnabled = this.state.settings.soundEnabled;
    audio.musicEnabled = this.state.settings.musicEnabled;
    audio.muted = this.state.settings.muted;
    audio.masterVolume = this.state.settings.masterVolume / 100;
    this.emit();
    return { ok: true };
  }

  public setViewMode(mode: ActivityMode): void {
    this.state.run.viewMode = mode;
    this.emit();
  }

  public dismissStarterBanner(): ActionResult {
    this.state.account.starterHunterPicked = true;
    this.emit();
    return { ok: true };
  }

  public dismissInterruptedAction(): void {
    this.state.run.lastInterruptedMode = null;
    this.emit();
  }

  public setPinnedGoal(goal: PinnedGoal | null): void {
    this.state.run.pinnedGoal = goal;
    this.emit();
  }

  public toggleAutoActionSkill(): ActionResult {
    this.state.run.actionSkillAutoFire = !this.state.run.actionSkillAutoFire;
    this.emit();
    return { ok: true };
  }

  public toggleAutoEquipUpgrades(): ActionResult {
    this.state.run.autoEquipUpgrades = !this.state.run.autoEquipUpgrades;
    this.emit();
    return { ok: true };
  }

  public toggleAutoRefillConsumables(): ActionResult {
    this.state.run.autoRefillConsumables = !this.state.run.autoRefillConsumables;
    this.emit();
    return { ok: true };
  }

  public dismissMajorLoot(): void {
    this.state.run.majorLootReveal = null;
    this.emit();
  }

  public dismissDisplacement(): void {
    this.state.run.displacementNotice = null;
    this.emit();
  }

  public dismissResearchCompletion(): void {
    this.state.research.justCompletedCourseId = null;
    this.emit();
  }

  public assignBeltSlot(role: 'pre' | 'mid' | 'emergency', stackId: string | null): ActionResult {
    this.state.belt[role] = stackId;
    this.emit();
    return { ok: true };
  }

  public saveInvPreset(preset: Omit<SavedInvPreset, 'id'>): ActionResult {
    const clean = preset.name.trim().slice(0, 20);
    if (!clean) return { ok: false, message: 'Enter a preset name.' };
    if (this.state.savedInvPresets.length >= 6) return { ok: false, message: 'Max 6 filter presets.' };
    this.state.savedInvPresets.push({ ...preset, name: clean, id: `invp_${Date.now().toString(36)}` });
    this.emit();
    return { ok: true, message: `Saved filter "${clean}"` };
  }

  public deleteInvPreset(presetId: string): ActionResult {
    this.state.savedInvPresets = this.state.savedInvPresets.filter((p) => p.id !== presetId);
    this.emit();
    return { ok: true };
  }

  public savePreset(presetId: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const preset = h.presets.find((p) => p.id === presetId);
    if (!preset) return { ok: false, message: 'Preset not found.' };
    preset.slots = { ...h.loadout };
    h.activePresetId = preset.id;
    this.emit();
    return { ok: true, message: `Saved loadout to "${preset.name}"` };
  }

  public createPreset(name: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (h.presets.length >= 5) return { ok: false, message: 'Max 5 presets per hunter.' };
    const clean = name.trim().slice(0, 22) || `Preset ${h.presets.length + 1}`;
    const id = `p_${Date.now().toString(36)}`;
    h.presets.push({ id, name: clean, slots: { ...h.loadout } });
    h.activePresetId = id;
    this.emit();
    return { ok: true, message: `Created preset "${clean}"` };
  }

  public renamePreset(presetId: string, name: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    const preset = h.presets.find((p) => p.id === presetId);
    if (!preset) return { ok: false, message: 'Preset not found.' };
    const clean = name.trim().slice(0, 22);
    if (!clean) return { ok: false, message: 'Enter a valid name.' };
    preset.name = clean;
    this.emit();
    return { ok: true, message: `Renamed preset to "${clean}"` };
  }

  public deletePreset(presetId: string): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (h.presets.length <= 1) return { ok: false, message: 'Keep at least 1 preset.' };
    h.presets = h.presets.filter((p) => p.id !== presetId);
    if (h.activePresetId === presetId) h.activePresetId = h.presets[0].id;
    this.emit();
    return { ok: true, message: 'Preset deleted.' };
  }

  public toggleFavoriteRecipe(recipeId: string): ActionResult {
    const favs = this.state.craft.favoriteRecipeIds;
    const idx = favs.indexOf(recipeId);
    if (idx >= 0) favs.splice(idx, 1);
    else favs.push(recipeId);
    this.emit();
    return { ok: true };
  }

  public toggleLegacyRecipes(): ActionResult {
    this.state.craft.showLegacyRecipes = !this.state.craft.showLegacyRecipes;
    this.emit();
    return { ok: true };
  }

  public toggleWatchlist(term: string): ActionResult {
    const clean = term.trim().slice(0, 24);
    if (!clean) return { ok: false, message: 'Enter a search term to watch.' };
    const list = this.state.market.watchlist;
    const idx = list.findIndex((t) => t.toLowerCase() === clean.toLowerCase());
    if (idx >= 0) {
      list.splice(idx, 1);
      this.emit();
      return { ok: true, message: `Removed "${clean}" from Watchlist.` };
    }
    if (list.length >= 6) return { ok: false, message: 'Watchlist max 6 terms.' };
    list.push(clean);
    this.emit();
    return { ok: true, message: `Watching "${clean}" on Market.` };
  }

  public setVendorBuyCap(stackId: string, cap: number): ActionResult {
    const clamped = Math.max(0, Math.min(999, Math.round(cap)));
    this.state.market.vendorBuyCaps[stackId] = clamped;
    this.emit();
    return { ok: true };
  }

  /** OD-11: Device-local whole skins (standard + 12 milestone skins). Never mints or spends currency. */
  public buyOrToggleSkin(skinId: string): ActionResult {
    const skin = COSMETIC_SKINS.find((s) => s.id === skinId);
    if (!skin) return { ok: false, message: 'Skin not found.' };
    const targetHunterId = skin.hunterId === 'all' ? this.state.activeHunterId : skin.hunterId;
    const h = this.state.hunters[targetHunterId];
    if (!skin.isStandard && !this.state.ownedSkins.includes(skin.id)) {
      if (skin.unlockCondition) {
        const prog = this.getSkinUnlockProgress(skin.id);
        if (!prog.readyToClaim) {
          return { ok: false, message: `Locked: ${prog.label} (${prog.current}/${prog.target})` };
        }
        this.state.ownedSkins.push(skin.id);
        audio.playMilestoneFanfare();
        this.addLog('System', `Unlocked whole-outfit skin: ${skin.name} (${prog.label}).`);
      } else {
        return { ok: false, message: 'This skin is not available in live mode.' };
      }
    }
    h.equippedSkinId = h.equippedSkinId === skin.id ? `std_${h.id}` : skin.id;
    audio.playClick();
    this.emit();
    return { ok: true, message: `Equipped ${skin.name}` };
  }

  public setHunterTint(tintId: TintId): ActionResult {
    const h = this.state.hunters[this.state.activeHunterId];
    if (!this.state.ownedTints.includes(tintId)) {
      this.state.ownedTints.push(tintId);
    }
    h.equippedTintId = tintId;
    audio.playClick();
    this.emit();
    return { ok: true, message: `Applied ${tintId} palette.` };
  }

  public markAllNotificationsRead(): void {
    this.state.social.notifications.forEach((n) => {
      n.read = true;
    });
    this.emit();
  }

  public toggleMilestonesCollapsed(): void {
    this.state.milestones.collapsed = !this.state.milestones.collapsed;
    this.emit();
  }

  public dismissMilestones(): void {
    this.state.milestones.dismissed = true;
    this.emit();
  }

  public reopenMilestones(): void {
    this.state.milestones.dismissed = false;
    this.state.milestones.collapsed = false;
    this.emit();
  }

  public skipOnboarding(): ActionResult {
    this.state.onboarding.active = false;
    this.state.onboarding.skipped = true;
    this.emit();
    return { ok: true };
  }

  public restartOnboarding(): ActionResult {
    this.state.onboarding.active = true;
    this.state.onboarding.skipped = false;
    this.state.onboarding.completed = false;
    this.state.onboarding.step = 0;
    this.emit();
    return { ok: true };
  }

  public dismissFirstFiveMinBanner(): void {
    this.state.onboarding.firstFiveMinDismissed = true;
    this.emit();
  }

  public toggleAutoRepeatBossEndless(): ActionResult {
    this.state.run.autoRepeatBossEndless = !this.state.run.autoRepeatBossEndless;
    this.emit();
    return { ok: true };
  }
}

export function buildEmptyLiveWorldBossLiveState(): {
  bossId: string;
  chassisId: WorldBossChassisId;
  bossName: string;
  tier: number;
  modifiers: string[];
  hpRemaining: number;
  hpMax: number;
  activeHunters: number;
  endsInLabel: string;
  yourContributionDmg: number;
} {
  const wb = createEmptyWorldBossState();
  const chassis = WORLD_BOSS_CHASSIS.find((c) => c.id === wb.chassisId) ?? WORLD_BOSS_CHASSIS[0];
  const mods = wb.modifierIds
    .map((id) => WORLD_BOSS_MODIFIERS.find((m) => m.id === id)?.name)
    .filter((x): x is string => Boolean(x));
  return {
    bossId: wb.chassisId,
    chassisId: wb.chassisId,
    bossName: `${chassis.name} [T${wb.currentTier} WORLD BOSS]`,
    tier: wb.currentTier,
    modifiers: mods,
    hpRemaining: wb.tierHpRemaining,
    hpMax: wb.tierHpMax,
    activeHunters: wb.participants,
    endsInLabel: '—',
    yourContributionDmg: wb.personalDamage,
  };
}

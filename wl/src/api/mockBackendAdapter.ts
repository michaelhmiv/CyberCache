// Local mock shared-backend adapter used ONLY by MockGameService (standalone/mock mode).
// Retired from the live path in Slice 8 — liveAdapter.ts never imports or delegates to this module.

import type {
  GameState,
  ManufacturerId,
  MarketTickerEntry,
  Rarity,
  SharedBackendSnapshot,
  SyncTickBatch,
  WorldBossLiveState,
} from '../types';
import { WEEKLY_RACES, WORLD_BOSS_CHASSIS, WORLD_BOSS_MODIFIERS } from '../data/catalog';
import {
  GLOBAL_DROP_TICKER,
  LIVE_BOSS_ATTEMPTS,
  MASTER_CRAFTER_BOARD,
  PUBLIC_SERVICE_HISTORY,
  SYNDICATE_WAR_BASE,
  type GlobalDropTickerEntry,
  type LiveBossAttemptEntry,
} from '../data/social';

export interface LiveBackendConfig {
  mode: 'local-mock' | 'remote-http';
  baseUrl?: string;
  wsUrl?: string;
  authToken?: string;
  regionLabel?: string;
}

export interface ILiveSharedBackendAdapter {
  getConfig(): LiveBackendConfig;
  getSnapshot(state: GameState): SharedBackendSnapshot;
  syncMarket(state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }>;
  syncWorldBoss(state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }>;
  syncStandings(state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }>;
  syncTickBatch(
    state: GameState,
    batch: SyncTickBatch,
  ): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http'; ticksCommitted: number }>;
  publishMarketEvent(event: {
    kind: 'list' | 'buy' | 'bid' | 'wtb';
    handle: string;
    itemName: string;
    rarity: Rarity;
    priceCr: number;
  }): void;
  reportBossAttempt(entry: Omit<LiveBossAttemptEntry, 'id' | 'timeLabel'>): void;
  reportRareDrop(entry: Omit<GlobalDropTickerEntry, 'id' | 'ago'>): void;
  reportWorldBossDamage(damage: number, handle: string): void;
}

const DEFAULT_MARKET_TICKER: MarketTickerEntry[] = [
  { id: 'mt_1', handle: '@RustViper', text: 'listed Ricochet Gospel Repeater', rarity: 'legendary' },
  { id: 'mt_2', handle: '@PrismAce', text: 'listed Tech Fragments x10', delta: '▲+11%' },
  { id: 'mt_3', handle: '@AmberBroker', text: 'Runner Crate', delta: 'ARB +24%' },
];

export class LocalMockBackendAdapter implements ILiveSharedBackendAdapter {
  private config: LiveBackendConfig;
  private marketTicker: MarketTickerEntry[] = [...DEFAULT_MARKET_TICKER];
  private bossAttempts: LiveBossAttemptEntry[] = [...LIVE_BOSS_ATTEMPTS];
  private globalDrops: GlobalDropTickerEntry[] = [...GLOBAL_DROP_TICKER];
  private lastSyncedAt = Date.now();
  private worldBoss: WorldBossLiveState = {
    bossId: 'wb_foundry_leviathan',
    chassisId: 'wb_foundry_leviathan',
    bossName: 'Foundry Leviathan [WORLD BOSS]',
    tier: 1,
    modifiers: [],
    hpRemaining: 4_820_000,
    hpMax: 10_000_000,
    activeHunters: 24,
    endsInLabel: '3d 14h',
    yourContributionDmg: 0,
  };

  constructor(config?: Partial<LiveBackendConfig>) {
    this.config = {
      mode: 'local-mock',
      regionLabel: 'Dustwaste-01 (Local Mock)',
      ...config,
    };
  }

  public getConfig(): LiveBackendConfig {
    return this.config;
  }

  public getSnapshot(state: GameState): SharedBackendSnapshot {
    const syndicatePoints: Record<ManufacturerId, number> = { ...SYNDICATE_WAR_BASE };
    if (state.social.allegiance) {
      syndicatePoints[state.social.allegiance] =
        (syndicatePoints[state.social.allegiance] ?? 0) + (state.social.warPoints ?? 0);
    }

    const wbState = state.worldBoss;
    const chassis = wbState
      ? WORLD_BOSS_CHASSIS.find((c) => c.id === wbState.chassisId) ?? WORLD_BOSS_CHASSIS[0]
      : WORLD_BOSS_CHASSIS[0];
    const modNames = wbState
      ? wbState.modifierIds
          .map((id) => WORLD_BOSS_MODIFIERS.find((m) => m.id === id)?.name)
          .filter((x): x is string => Boolean(x))
      : [];
    const liveWb: WorldBossLiveState = wbState
      ? {
          bossId: wbState.chassisId,
          chassisId: wbState.chassisId,
          bossName: `${chassis.name} [T${wbState.currentTier} WORLD BOSS]`,
          tier: wbState.currentTier,
          modifiers: modNames,
          hpRemaining: wbState.tierHpRemaining,
          hpMax: wbState.tierHpMax,
          activeHunters: wbState.participants,
          endsInLabel: '3d 14h',
          yourContributionDmg: wbState.personalDamage,
        }
      : this.worldBoss;

    return {
      mode: this.config.mode,
      regionLabel: this.config.regionLabel ?? 'Local Mock',
      lastSyncedAt: this.lastSyncedAt,
      market: {
        ticker: this.marketTicker.slice(0, 6),
        listingsCount: state.market.listings.length,
        masterCrafters: MASTER_CRAFTER_BOARD,
        serviceHistory: PUBLIC_SERVICE_HISTORY,
        syndicatePoints,
      },
      worldBoss: {
        ...liveWb,
        recentAttempts: this.bossAttempts.slice(0, 6),
      },
      standings: {
        races: WEEKLY_RACES,
        globalDrops: this.globalDrops.slice(0, 8),
      },
    };
  }

  public async syncMarket(_state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }> {
    this.lastSyncedAt = Date.now();
    return { ok: true, syncedAt: this.lastSyncedAt, source: 'local-mock' };
  }

  public async syncWorldBoss(_state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }> {
    this.lastSyncedAt = Date.now();
    this.worldBoss.hpRemaining = Math.max(120_000, this.worldBoss.hpRemaining - Math.round(12000 + Math.random() * 18000));
    return { ok: true, syncedAt: this.lastSyncedAt, source: 'local-mock' };
  }

  public async syncStandings(_state: GameState): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }> {
    this.lastSyncedAt = Date.now();
    return { ok: true, syncedAt: this.lastSyncedAt, source: 'local-mock' };
  }

  public async syncTickBatch(
    _state: GameState,
    batch: SyncTickBatch,
  ): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http'; ticksCommitted: number }> {
    this.lastSyncedAt = Date.now();
    return {
      ok: true,
      syncedAt: this.lastSyncedAt,
      source: 'local-mock',
      ticksCommitted: batch.ticks,
    };
  }

  public publishMarketEvent(event: {
    kind: 'list' | 'buy' | 'bid' | 'wtb';
    handle: string;
    itemName: string;
    rarity: Rarity;
    priceCr: number;
  }): void {
    const verb =
      event.kind === 'list' ? 'listed' : event.kind === 'buy' ? 'bought' : event.kind === 'bid' ? 'bid on' : 'WTB';
    this.marketTicker.unshift({
      id: `mt_${Date.now().toString(36)}`,
      handle: event.handle.startsWith('@') ? event.handle : `@${event.handle}`,
      text: `${verb} ${event.itemName} @${event.priceCr.toLocaleString()} Cr`,
      rarity: event.rarity,
    });
    if (this.marketTicker.length > 8) this.marketTicker.length = 8;
  }

  public reportBossAttempt(entry: Omit<LiveBossAttemptEntry, 'id' | 'timeLabel'>): void {
    this.bossAttempts.unshift({
      id: `ba_${Date.now().toString(36)}`,
      ...entry,
      handle: entry.handle.startsWith('@') ? entry.handle : `@${entry.handle}`,
      timeLabel: 'Just now',
    });
    if (this.bossAttempts.length > 8) this.bossAttempts.length = 8;
  }

  public reportRareDrop(entry: Omit<GlobalDropTickerEntry, 'id' | 'ago'>): void {
    this.globalDrops.unshift({
      id: `gd_${Date.now().toString(36)}`,
      ...entry,
      handle: entry.handle.startsWith('@') ? entry.handle : `@${entry.handle}`,
      ago: 'Just now',
    });
    if (this.globalDrops.length > 10) this.globalDrops.length = 10;
  }

  public reportWorldBossDamage(damage: number, _handle: string): void {
    if (damage <= 0) return;
    this.worldBoss.yourContributionDmg += Math.round(damage);
    this.worldBoss.hpRemaining = Math.max(0, this.worldBoss.hpRemaining - Math.round(damage));
  }
}

export function createLiveBackendAdapter(config?: Partial<LiveBackendConfig>): ILiveSharedBackendAdapter {
  return new LocalMockBackendAdapter(config);
}

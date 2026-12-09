// Chef Live Adapter Skeleton & Shared Backend Adapter (Slice 0 Deliverable 3)
//
// Ports Chef's HTTP/session layer shape from `chef/client/src/lib/api/`
// (config.ts, session.ts, http.ts) plus TitleCase <-> lowercase boundary mappers
// and a constructible `LiveGameService implements IGameService` skeleton.
//
// No live endpoints are exercised in Slice 0; unimplemented methods throw a
// clear `NotWiredYetError` naming the slice (Slices 1-8) that will wire them.

import type {
  ElementType,
  GameState,
  ManufacturerId,
  MarketTickerEntry,
  Rarity,
  RiskSetting,
  SharedBackendSnapshot,
  SyncTickBatch,
  WorldBossLiveState,
} from '../types';
import type { IGameService } from './service';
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

// ============================================================================
// 1. Chef API Config & Timeout Constants (mirrored from chef/client/src/lib/api/config.ts)
// ============================================================================

export const CYBERCACHE_PRODUCTION_API_BASE = 'https://chef-production.up.railway.app';
export const API_REQUEST_TIMEOUT_MS = 15_000;
export const CHEF_SESSION_STORAGE_KEY = 'cybercache.chef.session.v1';

export interface ChefBaseResolutionInput {
  viteChefUrl?: string;
  isNativePlatform?: boolean;
  windowOrigin?: string;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

export function resolveChefBase(input: ChefBaseResolutionInput = {}): string {
  const viteChefUrl = input.viteChefUrl;
  if (viteChefUrl) return normalizeBaseUrl(viteChefUrl);
  if (input.isNativePlatform) return CYBERCACHE_PRODUCTION_API_BASE;
  const origin =
    input.windowOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  if (origin) return normalizeBaseUrl(origin);
  return '';
}

export function chefUrl(path: string, baseUrl = resolveChefBase()): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizeBaseUrl(baseUrl)}/api${normalizedPath}`;
}

// ============================================================================
// 2. Boundary Casing Mappers (Prototype lowercase <-> Chef TitleCase, OD-10)
// ============================================================================

export type ChefRarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary';
export type ChefRiskSetting = 'Conservative' | 'Balanced' | 'Greedy' | 'AllIn';
export type ChefElement = 'Kinetic' | 'Fire' | 'Shock' | 'Corrosive' | 'Cryo' | 'Void';
export type ChefManufacturer =
  | 'Redline'
  | 'Ironwood'
  | 'BlastForge'
  | 'Prismatek'
  | 'ThrowTech'
  | 'HelixWorks';

const RARITY_TO_CHEF: Record<Rarity, ChefRarity> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

const RARITY_FROM_CHEF: Record<ChefRarity, Rarity> = {
  Common: 'common',
  Uncommon: 'uncommon',
  Rare: 'rare',
  Epic: 'epic',
  Legendary: 'legendary',
};

const RISK_TO_CHEF: Record<RiskSetting, ChefRiskSetting> = {
  Conservative: 'Conservative',
  Balanced: 'Balanced',
  Greedy: 'Greedy',
  AllIn: 'AllIn',
};

const RISK_FROM_CHEF: Record<ChefRiskSetting, RiskSetting> = {
  Conservative: 'Conservative',
  Balanced: 'Balanced',
  Greedy: 'Greedy',
  AllIn: 'AllIn',
};

const ELEMENT_TO_CHEF: Record<ElementType, ChefElement> = {
  kinetic: 'Kinetic',
  fire: 'Fire',
  shock: 'Shock',
  corrosive: 'Corrosive',
  cryo: 'Cryo',
  void: 'Void',
};

const ELEMENT_FROM_CHEF: Record<ChefElement, ElementType> = {
  Kinetic: 'kinetic',
  Fire: 'fire',
  Shock: 'shock',
  Corrosive: 'corrosive',
  Cryo: 'cryo',
  Void: 'void',
};

const MAKER_TO_CHEF: Record<ManufacturerId, ChefManufacturer> = {
  redline: 'Redline',
  ironwood: 'Ironwood',
  blastforge: 'BlastForge',
  prismatek: 'Prismatek',
  throwtech: 'ThrowTech',
  helixworks: 'HelixWorks',
};

const MAKER_FROM_CHEF: Record<ChefManufacturer, ManufacturerId> = {
  Redline: 'redline',
  Ironwood: 'ironwood',
  BlastForge: 'blastforge',
  Prismatek: 'prismatek',
  ThrowTech: 'throwtech',
  HelixWorks: 'helixworks',
};

export function toChefRarity(rarity: Rarity): ChefRarity {
  return RARITY_TO_CHEF[rarity];
}

export function fromChefRarity(rarity: string): Rarity {
  return RARITY_FROM_CHEF[rarity as ChefRarity] ?? (rarity.toLowerCase() as Rarity);
}

export function toChefRisk(risk: RiskSetting): ChefRiskSetting {
  return RISK_TO_CHEF[risk];
}

export function fromChefRisk(risk: string): RiskSetting {
  if (risk in RISK_FROM_CHEF) return RISK_FROM_CHEF[risk as ChefRiskSetting];
  const lower = risk.toLowerCase();
  if (lower === 'conservative') return 'Conservative';
  if (lower === 'greedy') return 'Greedy';
  if (lower === 'allin') return 'AllIn';
  return 'Balanced';
}

export function toChefElement(el: ElementType): ChefElement {
  return ELEMENT_TO_CHEF[el];
}

export function fromChefElement(el: string): ElementType {
  return ELEMENT_FROM_CHEF[el as ChefElement] ?? (el.toLowerCase() as ElementType);
}

export function toChefManufacturer(maker: ManufacturerId): ChefManufacturer {
  return MAKER_TO_CHEF[maker];
}

export function fromChefManufacturer(maker: string): ManufacturerId {
  return MAKER_FROM_CHEF[maker as ChefManufacturer] ?? (maker.toLowerCase() as ManufacturerId);
}

// ============================================================================
// 3. Chef Session Store & Single-Flight Refresh (mirrored from session.ts)
// ============================================================================

export interface ChefAccount {
  id: string;
  email: string | null;
  isGuest: boolean;
  emailVerified: boolean;
}

export interface ChefSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: string;
  account: ChefAccount;
}

export interface SessionStorageAdapter {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem(key: string): Promise<void> | void;
}

const defaultStorage: SessionStorageAdapter = {
  getItem: (key) => (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null),
  setItem: (key, value) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  },
  removeItem: (key) => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  },
};

type SessionListener = (session: ChefSession | null) => void;

export class ChefSessionStore {
  private current: ChefSession | null = null;
  private hydrated = false;
  private hydratePromise: Promise<ChefSession | null> | null = null;
  private refreshPromise: Promise<ChefSession | null> | null = null;
  private listeners = new Set<SessionListener>();
  private readonly baseUrl: string;
  private readonly storage: SessionStorageAdapter;

  constructor(opts: { baseUrl?: string; storage?: SessionStorageAdapter } = {}) {
    this.baseUrl = opts.baseUrl ?? resolveChefBase();
    this.storage = opts.storage ?? defaultStorage;
  }

  public onSessionChange(listener: SessionListener): { unsubscribe: () => void } {
    this.listeners.add(listener);
    return { unsubscribe: () => this.listeners.delete(listener) };
  }

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn(this.current);
      } catch (err) {
        console.warn('[liveAdapter/session] listener failed:', err);
      }
    });
  }

  private parseStoredSession(raw: string | null): ChefSession | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<ChefSession>;
      if (
        typeof parsed.accessToken !== 'string' ||
        typeof parsed.refreshToken !== 'string' ||
        !parsed.account ||
        typeof parsed.account.id !== 'string'
      ) {
        return null;
      }
      return parsed as ChefSession;
    } catch {
      return null;
    }
  }

  public loadStoredSession(): Promise<ChefSession | null> {
    if (this.hydrated) return Promise.resolve(this.current);
    if (!this.hydratePromise) {
      this.hydratePromise = (async () => {
        try {
          const raw = await this.storage.getItem(CHEF_SESSION_STORAGE_KEY);
          this.current = this.parseStoredSession(raw);
        } catch (err) {
          console.warn('[liveAdapter/session] stored session read failed:', err);
          this.current = null;
        }
        this.hydrated = true;
        return this.current;
      })();
    }
    return this.hydratePromise;
  }

  public getSessionSync(): ChefSession | null {
    return this.current;
  }

  public getAccessTokenSync(): string | null {
    return this.current?.accessToken ?? null;
  }

  public async setSession(session: ChefSession | null): Promise<void> {
    this.current = session;
    this.hydrated = true;
    try {
      if (session) {
        await this.storage.setItem(CHEF_SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        await this.storage.removeItem(CHEF_SESSION_STORAGE_KEY);
      }
    } catch (err) {
      console.warn('[liveAdapter/session] session persistence failed:', err);
    }
    this.notify();
  }

  /**
   * Single-flight token rotation via POST /api/auth/refresh.
   * On HTTP rejection (401/invalid/reused token), clears the session.
   * On network/timeout failure, preserves the stored session so caller can retry.
   */
  public refreshSession(): Promise<ChefSession | null> {
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        const stored = this.current ?? (await this.loadStoredSession());
        if (!stored) return null;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);
        try {
          const response = await fetch(chefUrl('/auth/refresh', this.baseUrl), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: stored.refreshToken }),
            signal: controller.signal,
          });
          if (!response.ok) {
            await this.setSession(null);
            return null;
          }
          const next = (await response.json()) as ChefSession;
          await this.setSession(next);
          return next;
        } catch (err) {
          console.warn('[liveAdapter/session] refresh request failed:', err);
          return null;
        } finally {
          clearTimeout(timer);
        }
      })().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }
}

// ============================================================================
// 4. Chef HTTP Transport (mirrored from chef/client/src/lib/api/http.ts)
// ============================================================================

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNotFoundError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

const NETWORK_ERROR_MESSAGE = 'Could not reach the server. Check your connection and try again.';
const TIMEOUT_ERROR_MESSAGE = 'The server took too long to respond. Try again.';

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export class ChefHttpClient {
  public readonly baseUrl: string;
  public readonly session: ChefSessionStore;

  constructor(opts: { baseUrl?: string; session?: ChefSessionStore } = {}) {
    this.baseUrl = opts.baseUrl ?? resolveChefBase();
    this.session = opts.session ?? new ChefSessionStore({ baseUrl: this.baseUrl });
  }

  private async rawRequest<T>(
    path: string,
    options: ApiRequestOptions,
    accessToken: string | null,
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs ?? API_REQUEST_TIMEOUT_MS);

    try {
      let response: Response;
      try {
        response = await fetch(chefUrl(path, this.baseUrl), {
          method: options.method ?? 'GET',
          headers: {
            ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
          signal: controller.signal,
        });
      } catch {
        if (timedOut) throw new ApiError(0, 'timeout', TIMEOUT_ERROR_MESSAGE);
        throw new ApiError(0, 'network', NETWORK_ERROR_MESSAGE);
      }

      if (response.status === 204) return undefined as T;

      let text: string;
      try {
        text = await response.text();
      } catch {
        if (timedOut) throw new ApiError(0, 'timeout', TIMEOUT_ERROR_MESSAGE);
        throw new ApiError(0, 'network', NETWORK_ERROR_MESSAGE);
      }

      const parsed: unknown = text ? safeJson(text) : null;
      if (!response.ok) {
        const envelope = (parsed ?? {}) as { error?: string; message?: string };
        throw new ApiError(
          response.status,
          envelope.error ?? 'http_error',
          envelope.message ?? `Request failed (${response.status}).`,
        );
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const auth = options.auth ?? true;
    const token = auth ? this.session.getAccessTokenSync() : null;
    try {
      return await this.rawRequest<T>(path, options, token);
    } catch (error) {
      if (auth && error instanceof ApiError && error.status === 401) {
        const refreshed = await this.session.refreshSession();
        if (refreshed) {
          return this.rawRequest<T>(path, options, refreshed.accessToken);
        }
      }
      throw error;
    }
  }
}

// ============================================================================
// 5. NotWiredYetError & LiveGameService Skeleton (Slices 1-8 seam)
// ============================================================================

export class NotWiredYetError extends Error {
  public readonly method: string;
  public readonly targetSlice: string;

  constructor(method: string, targetSlice: string) {
    super(`NotWiredYet: ${method}() is not wired in Slice 0; scheduled for ${targetSlice}.`);
    this.name = 'NotWiredYetError';
    this.method = method;
    this.targetSlice = targetSlice;
  }
}

const SLICE_MAP: Record<string, string> = {
  // Slice 1: Auth, Session Lifecycle & Boot Hydration
  getState: 'Slice 1 (Auth & Boot Hydration)',
  subscribe: 'Slice 1 (Auth & Boot Hydration)',
  onStageFx: 'Slice 1 (Auth & Boot Hydration)',
  startSession: 'Slice 1 (Auth & Boot Hydration)',
  linkAccount: 'Slice 1 (Auth & Boot Hydration)',
  setUsername: 'Slice 1 (Auth & Boot Hydration)',
  signOutToGuest: 'Slice 1 (Auth & Boot Hydration)',
  deleteAccountData: 'Slice 1 (Auth & Boot Hydration)',
  updateSettings: 'Slice 1 (Auth & Boot Hydration)',
  // Slice 2: Gear, Loadout, Salvage, Reforge, Presets, Vehicles & Caches
  equipItem: 'Slice 2 (Gear, Vehicles & Caches)',
  unequipSlot: 'Slice 2 (Gear, Vehicles & Caches)',
  toggleLockItem: 'Slice 2 (Gear, Vehicles & Caches)',
  toggleJunkItem: 'Slice 2 (Gear, Vehicles & Caches)',
  salvageItem: 'Slice 2 (Gear, Vehicles & Caches)',
  salvageAllJunk: 'Slice 2 (Gear, Vehicles & Caches)',
  sellAllJunk: 'Slice 2 (Gear, Vehicles & Caches)',
  bulkSalvage: 'Slice 2 (Gear, Vehicles & Caches)',
  reforgeItem: 'Slice 2 (Gear, Vehicles & Caches)',
  savePreset: 'Slice 2 (Gear, Vehicles & Caches)',
  loadPreset: 'Slice 2 (Gear, Vehicles & Caches)',
  createPreset: 'Slice 2 (Gear, Vehicles & Caches)',
  renamePreset: 'Slice 2 (Gear, Vehicles & Caches)',
  deletePreset: 'Slice 2 (Gear, Vehicles & Caches)',
  equipVehicle: 'Slice 2 (Gear, Vehicles & Caches)',
  refuelVehicle: 'Slice 2 (Gear, Vehicles & Caches)',
  crackCache: 'Slice 2 (Gear, Vehicles & Caches)',
  crackCacheBatch: 'Slice 2 (Gear, Vehicles & Caches)',
  // Slice 3: Roaming Loop, 3s Tick Claims, Death/Resurrect & Offline Hold-and-Claim
  advanceTime: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  startMode: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  stopActiveMode: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  resumeLastAction: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  selectRoamArea: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  resurrectNow: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  claimOfflineRecap: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  useBeltSlot: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  useStackItem: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  // Slice 4: Hunters, Skill Trees, Action Skills, Cache Rank & Research
  confirmStarterHunter: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  switchHunter: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  spendSkillPoint: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  applyPlannedSkills: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  respecHunterSkills: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  toggleActionSkillSelected: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  spendCacheRankToken: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  enrollResearch: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  // Slice 5: Bosses, Endless Mode & Weekly World Boss
  selectBoss: 'Slice 5 (Bosses, Endless & World Boss)',
  setRiskSetting: 'Slice 5 (Bosses, Endless & World Boss)',
  leaveBossFight: 'Slice 5 (Bosses, Endless & World Boss)',
  triggerActionSkill: 'Slice 5 (Bosses, Endless & World Boss)',
  bankEndlessAndLeave: 'Slice 5 (Bosses, Endless & World Boss)',
  attackWorldBoss: 'Slice 5 (Bosses, Endless & World Boss)',
  // Slice 6: Crafting Workshop, Extraction & Dispatch
  queueCraftRecipe: 'Slice 6 (Workshop, Extraction & Dispatch)',
  repeatLastCraft: 'Slice 6 (Workshop, Extraction & Dispatch)',
  cancelCraftJob: 'Slice 6 (Workshop, Extraction & Dispatch)',
  workServiceJob: 'Slice 6 (Workshop, Extraction & Dispatch)',
  workBenchInstead: 'Slice 6 (Workshop, Extraction & Dispatch)',
  triggerFixerOverclock: 'Slice 6 (Workshop, Extraction & Dispatch)',
  bankAdBenchTime: 'Slice 6 (Workshop, Extraction & Dispatch)',
  claimReadyCraftJobs: 'Slice 6 (Workshop, Extraction & Dispatch)',
  repairVehicleSelf: 'Slice 6 (Workshop, Extraction & Dispatch)',
  queueVehicleRepairBench: 'Slice 6 (Workshop, Extraction & Dispatch)',
  recalibrateShield: 'Slice 6 (Workshop, Extraction & Dispatch)',
  queueShieldRecalBench: 'Slice 6 (Workshop, Extraction & Dispatch)',
  setExtractConfig: 'Slice 6 (Workshop, Extraction & Dispatch)',
  resumeExtract: 'Slice 6 (Workshop, Extraction & Dispatch)',
  abandonExtract: 'Slice 6 (Workshop, Extraction & Dispatch)',
  startDispatchMission: 'Slice 6 (Workshop, Extraction & Dispatch)',
  cancelDispatchMission: 'Slice 6 (Workshop, Extraction & Dispatch)',
  claimDispatchMission: 'Slice 6 (Workshop, Extraction & Dispatch)',
  redealDispatchOffers: 'Slice 6 (Workshop, Extraction & Dispatch)',
  // Slice 7: Player Market, Marla Quill Vendor, Service Boards & Manufacturer Standing
  buyMarketListing: 'Slice 7 (Market, Vendor, Boards & Standing)',
  listItemOnMarket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  listStackOnMarket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  listScrapOnMarket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  listCoreOnMarket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  listSkinOnMarket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  cancelMyListing: 'Slice 7 (Market, Vendor, Boards & Standing)',
  relistLastCanceled: 'Slice 7 (Market, Vendor, Boards & Standing)',
  buyVendorStaple: 'Slice 7 (Market, Vendor, Boards & Standing)',
  buyVendorToCap: 'Slice 7 (Market, Vendor, Boards & Standing)',
  buyVendorDaily: 'Slice 7 (Market, Vendor, Boards & Standing)',
  buyVendorRotating: 'Slice 7 (Market, Vendor, Boards & Standing)',
  vendorBuybackItem: 'Slice 7 (Market, Vendor, Boards & Standing)',
  vendorSellStack: 'Slice 7 (Market, Vendor, Boards & Standing)',
  vendorSellAllStacks: 'Slice 7 (Market, Vendor, Boards & Standing)',
  postServiceTicket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  cancelServiceTicket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  reclaimExpiredTicket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  acceptAndDeliverTicket: 'Slice 7 (Market, Vendor, Boards & Standing)',
  turnInRepGear: 'Slice 7 (Market, Vendor, Boards & Standing)',
  rankUpManufacturer: 'Slice 7 (Market, Vendor, Boards & Standing)',
  buyRepShelfItem: 'Slice 7 (Market, Vendor, Boards & Standing)',
  openRank4Crate: 'Slice 7 (Market, Vendor, Boards & Standing)',
  claimWeeklySignatureOrder: 'Slice 7 (Market, Vendor, Boards & Standing)',
  // Slice 8: Login Streak, Contracts, Collections, Standings, Profile Stats & Mock Retirement
  claimDailyStreak: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  claimContract: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  claimContractSetBonus: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  rerollContractSet: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  claimWeeklyEarnings: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  togglePinnedProof: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
  syncSharedBackend: 'Slice 8 (Streaks, Contracts, Collections & Standings)',
};

export interface LiveGameServiceConfig {
  baseUrl?: string;
  storage?: SessionStorageAdapter;
}

/**
 * Constructible live Chef `IGameService` skeleton.
 * Exposes `http` (ChefHttpClient) and `session` (ChefSessionStore) for Slice 1+ wiring.
 * Every unimplemented IGameService method throws `NotWiredYetError` naming its target slice.
 */
export function createLiveGameService(config: LiveGameServiceConfig = {}): IGameService & {
  readonly http: ChefHttpClient;
  readonly session: ChefSessionStore;
} {
  const session = new ChefSessionStore({ baseUrl: config.baseUrl, storage: config.storage });
  const http = new ChefHttpClient({ baseUrl: config.baseUrl, session });

  const base = { http, session };
  return new Proxy(base, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      const methodName = String(prop);
      const slice = SLICE_MAP[methodName] ?? 'Slice 8 (Mock Retirement / Deferred Systems)';
      return () => {
        throw new NotWiredYetError(methodName, slice);
      };
    },
  }) as unknown as IGameService & {
    readonly http: ChefHttpClient;
    readonly session: ChefSessionStore;
  };
}

// ============================================================================
// 6. Legacy LocalMockBackendAdapter (used by MockGameService until Slice 7/8)
// ============================================================================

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
    bossId: 'foundry_leviathan',
    chassisId: 'foundry_leviathan',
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

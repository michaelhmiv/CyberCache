// Chef Live Adapter — Slices 1–8 (100% Live Chef, Mock Retired)
//
// Slice 1–7 (Wired): Auth/Hydration, Gear/Vehicles/Caches, Roaming/3s Claims/Death/Offline,
//   Hunters/Skills/Action Skills/Cache Rank/Research, Bosses/Endless/World Boss,
//   Crafting Workshop/Extraction/Dispatch, Player Market/Vendor/Service Boards/Standing.
// Slice 8 (Wired):
//   - claimDailyStreak (GET /api/login-streak/me, POST /api/login-streak/claim)
//   - claimContract (POST /api/contracts/claim), claimContractSetBonus (auto-paid),
//     rerollContractSet (POST /api/contracts/reroll per-contract instanceId)
//   - syncSharedBackend('standings') (GET /api/leaderboard/weekly, GET /api/leaderboard,
//     GET /api/mastery/summary, GET /api/cosmetics/looks), fetchLeaderboard, claimWeeklyEarnings
//   - togglePinnedProof (POST /api/profile/showcase-pins with weapon UUIDs)
//   - GET /api/collections/me, GET /api/profile/stats, GET /api/players/:id/public-profile,
//     GET /api/cosmetics/me, GET /api/cosmetics/looks, POST /api/push/register|disable
//   - Mock retirement: zero MockGameService or LocalMockBackendAdapter imports/delegation.
//     Cut/deferred §2 methods fail plainly with player-safe messages.

import { CONSUMABLES } from '../../../src/constants/consumables';
import { firstClearEntryFee, escalatedBossFee } from '../../../src/lib/bossFees';
import type { RoamingCombatTick, RoamingKillCycle } from '../../../src/types/roamingCombat';
import { RoamingPlayback, bossEndHp, recordCombatTicks, showRoamingTarget } from './combatDisplay';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { SocialLogin } from '@capgo/capacitor-social-login';
import type { AppleProviderResponse, GoogleLoginResponseOnline } from '@capgo/capacitor-social-login';
import type {
  ActivityLogEntry,
  ActivityLogTag,
  ActivityMode,
  AffixRoll,
  AffixTier,
  ArenaDuelResult,
  CommendationKind,
  CraftJob,
  DispatchMission,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  LoadoutPreset,
  ManufacturerId,
  MarketListing,
  PinnedGoal,
  Rarity,
  RiskSetting,
  RivalBounty,
  SavedInvPreset,
  SectorMutatorId,
  ServiceTicket,
  SharedBackendSnapshot,
  ShieldBehavior,
  TintId,
  Vehicle,
  WeaponType,
  WorldBossChassisId,
  WorldBossHistorySummary,
  WorldBossLiveState,
} from '../types';
import type { StageFxEvent } from '../data/stateHelpers';
import type { ActionResult, IGameService, PublicProfileSnapshot } from './service';
import {
  ClientStateStore,
  buildEmptyLiveWorldBossLiveState,
  getStreakUtcDay,
} from './clientStateStore';
import {
  ALL_LEGENDARY_EFFECTS,
  APP_VERSION,
  BOSSES,
  CACHE_RANK_TRACKS,
  CHEF_VENDOR_MATERIALS,
  CONSUMABLE_CATALOG,
  UPGRADE_MATERIALS,
  CRAFT_RECIPES,
  EXTRACT_SITES,
  HUNTER_IDS,
  HUNTER_SKILL_TREES,
  PROOF_CATALOG,
  RARITY_ORDER,
  REP_SHELF_ITEMS,
  RESEARCH_COURSES,
  ROAM_AREAS,
  VENDOR_STAPLES,
  getChefVendorDailyStock,
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_MODIFIERS,
  WORLD_BOSS_RULES,
  xpToNextLevel,
} from '../data/catalog';

// Build-time defines injected by scripts/build-wl.mjs (safe in Node/test contexts too).
declare const __WL_CHEF_URL__: string | undefined;
declare const __WL_BACKEND_MODE__: string | undefined;
declare const __WL_GOOGLE_WEB_CLIENT_ID__: string | undefined;

function readBuildChefUrl(): string {
  return typeof __WL_CHEF_URL__ === 'string' ? __WL_CHEF_URL__.trim() : '';
}

export function readBuildBackendMode(): 'live' | 'mock' {
  const raw = typeof __WL_BACKEND_MODE__ === 'string' ? __WL_BACKEND_MODE__.trim().toLowerCase() : 'live';
  return raw === 'mock' ? 'mock' : 'live';
}

function readBuildGoogleWebClientId(): string {
  return typeof __WL_GOOGLE_WEB_CLIENT_ID__ === 'string' ? __WL_GOOGLE_WEB_CLIENT_ID__.trim() : '';
}

// ============================================================================
// 1. Chef API Config & Timeout Constants (single source of truth)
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

/**
 * Resolves Chef API base URL from build-time VITE_CHEF_URL, defaulting to
 * production CYBERCACHE_PRODUCTION_API_BASE. Never hardcode a second copy.
 */
export function resolveChefBase(input: ChefBaseResolutionInput = {}): string {
  const explicit = input.viteChefUrl !== undefined ? input.viteChefUrl.trim() : readBuildChefUrl();
  if (explicit) return normalizeBaseUrl(explicit);
  return CYBERCACHE_PRODUCTION_API_BASE;
}

export function chefUrl(path: string, baseUrl = resolveChefBase()): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizeBaseUrl(baseUrl)}/api${normalizedPath}`;
}

function makeNonce(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${rand}`;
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
// 3. Chef Session Store & Single-Flight Refresh (WIREUP §4.1)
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

function isCapacitorNative(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const memoryFallback = new Map<string, string>();

const defaultStorage: SessionStorageAdapter = {
  getItem: async (key) => {
    if (isCapacitorNative()) {
      try {
        const { value } = await Preferences.get({ key });
        return value;
      } catch {
        // fall through to localStorage
      }
    }
    try {
      if (typeof localStorage !== 'undefined') return localStorage.getItem(key);
    } catch {
      // sandboxed storage
    }
    return memoryFallback.get(key) ?? null;
  },
  setItem: async (key, value) => {
    if (isCapacitorNative()) {
      try {
        await Preferences.set({ key, value });
        return;
      } catch {
        // fall through
      }
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
        return;
      }
    } catch {
      // sandboxed storage
    }
    memoryFallback.set(key, value);
  },
  removeItem: async (key) => {
    if (isCapacitorNative()) {
      try {
        await Preferences.remove({ key });
        return;
      } catch {
        // fall through
      }
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
        return;
      }
    } catch {
      // sandboxed storage
    }
    memoryFallback.delete(key);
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
  public lastRefreshFailureCode: string | null = null;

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
    if (session) this.lastRefreshFailureCode = null;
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
   * - On 401/400 (invalid_refresh, refresh_reuse — reuse revokes all sessions),
   *   clears the stored session and records the failure code.
   * - On 5xx or network/timeout failure, preserves the stored session so the
   *   caller can retry later without losing the player's account.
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
            if (response.status === 401 || response.status === 400) {
              let code = 'invalid_refresh';
              try {
                const body = (await response.json()) as { error?: string };
                if (typeof body?.error === 'string') code = body.error;
              } catch {
                // ignore parse failure
              }
              this.lastRefreshFailureCode = code;
              await this.setSession(null);
            }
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
// 4. Chef HTTP Transport & Plain-Language Error Mapping
// ============================================================================

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, body?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.body = body;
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

/**
 * Maps any Chef/SDK/network error to a safe, plain-language message for the UI.
 * Raw server/SDK error text never reaches the player.
 */
export function mapErrorToPlayerMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (error instanceof ApiError) {
    if (error.code === 'timeout') return TIMEOUT_ERROR_MESSAGE;
    if (error.code === 'network') return NETWORK_ERROR_MESSAGE;
    if (error.code === 'ad_rate_limited') {
      return 'Ad cooldown active — wait 25 seconds before claiming another ad cache.';
    }
    if (error.code === 'claim_rate_limited') {
      return 'Syncing too fast — pacing claims to the server clock.';
    }
    if (error.code === 'rate_limited' || error.status === 429) {
      return 'Too many requests right now. Wait a moment and try again.';
    }
    if (error.code === 'not_roaming') {
      return 'Start roaming first before claiming rewards.';
    }
    if (error.code === 'area_mismatch') {
      return 'Your active roaming area changed — syncing now.';
    }
    if (error.code === 'No death recorded' || error.body?.reason === 'no_death_recorded') {
      return 'Your hunter is already recovered.';
    }
    if (error.code === 'Free recovery is not ready yet' || error.body?.reason === 'free_not_ready') {
      return 'Free beacon recovery is not ready yet.';
    }
    if (error.code === 'Insufficient credits' || error.code === 'insufficient_credits' || error.body?.reason === 'insufficient_credits') {
      return 'Not enough Credits for that action.';
    }
    if (error.code === 'research_already_enrolled') {
      return 'Another research course is already in progress. Cancel it first to switch.';
    }
    if (error.code === 'course_already_completed') {
      return 'You have already completed this research course.';
    }
    if (error.code === 'prerequisite_not_met') {
      return 'Complete the prerequisite course in this faculty first.';
    }
    if (error.code === 'unknown_course') {
      return 'Unknown research course.';
    }
    if (error.code === 'milestone_already_claimed') {
      return 'That milestone has already been claimed.';
    }
    if (error.code === 'milestone_not_complete') {
      return 'Complete this milestone before claiming its reward.';
    }
    if (error.code === 'unknown_milestone') {
      return 'Unknown milestone.';
    }
    if (error.code === 'email_taken') return 'That email is already linked to another account.';
    if (error.code === 'identity_link_conflict') {
      return 'That sign-in method is already linked to another account.';
    }
    if (error.code === 'invalid_credentials') return 'Email or password did not match. Try again.';
    if (error.code === 'refresh_reuse') {
      return 'Your session was signed out for security. Please sign in again.';
    }
    if (error.code === 'invalid_refresh' || error.status === 401) {
      return 'Your session expired. Please sign in again.';
    }
    if (error.status === 403) return 'Sign in with a linked account to use this feature.';
    if (error.code === 'not_guest') return 'This account is already linked.';
    if (error.code === 'invalid_google_token') return 'Google sign-in could not be verified. Try again.';
    if (error.code === 'invalid_apple_token') return 'Apple sign-in could not be verified. Try again.';

    const detail = typeof error.body?.detail === 'string' ? error.body.detail : '';
    const raw = `${error.message ?? ''} ${detail}`.toLowerCase();
    if (raw.includes('insufficient skill points')) return 'Not enough unspent skill points for this node.';
    if (raw.includes('missing prerequisites')) return 'Unlock the prerequisite skill node first.';
    if (raw.includes('already maxed')) return 'That skill node is already at max rank.';
    if (raw.includes('nothing to respec')) return 'No skill points spent on this hunter to respec.';
    if (raw.includes('insufficient credits')) return 'Not enough Credits for that action.';
    if (raw.includes('not qualified')) return 'Unlock this hunter’s keystone skill first to select their Action Skill.';
    if (raw.includes('not enough cache rank tokens')) return 'Not enough Cache Rank tokens for the next rank.';
    if (raw.includes('cache rank bonus maxed')) return 'This Cache Rank track is already at max rank.';
    if (raw.includes('unknown cache rank bonus')) return 'Unknown Cache Rank track.';
    if (raw.includes('unknown hunter')) return 'Unknown Cache Hunter.';
    if (raw.includes('not enough tokens')) return 'You need at least 1 Cache Key to crack this cache.';
    if (raw.includes('rewarded ad unit') || raw.includes('ad_unit_id')) {
      return 'Rewarded ad caches are only available in the CyberCache mobile app.';
    }
    if (raw.includes('locked item')) return 'Unlock this item before modifying or salvaging it.';
    if (raw.includes('item state invalid')) {
      return 'This item cannot be modified right now (unequip or unlock it first).';
    }
    if (raw.includes('insufficient scrap for the listing deposit')) {
      return 'You need 25 Scrap for the listing deposit.';
    }
    if (raw.includes('insufficient scrap')) return 'Not enough Scrap for that action.';
    if (raw.includes('insufficient credits')) return 'Not enough Credits for that action.';
    if (raw.includes('insufficient material')) return 'Not enough of that material in stock.';
    if (raw.includes('insufficient essence')) return 'Not enough of that essence in stock.';
    if (raw.includes('insufficient legendary cores') || raw.includes('insufficient cores')) {
      return 'Not enough Legendary Cores for that action.';
    }
    if (raw.includes('insufficient consumable') || raw.includes('insufficient batch')) {
      return 'You do not have enough of that consumable in stock.';
    }
    if (raw.includes('cannot buy own listing') || raw.includes('cannot accept own')) {
      return 'You cannot buy or accept your own listing.';
    }
    if (raw.includes('listing not active') || raw.includes('listing not found')) {
      return 'That listing is no longer available.';
    }
    if (raw.includes('job not open') || raw.includes('job is not open')) {
      return 'That service ticket is no longer open.';
    }
    if (raw.includes('not reclaimable') || raw.includes('abandon window')) {
      return 'This ticket cannot be reclaimed until 48 hours pass with no progress.';
    }
    if (raw.includes('legendary') && raw.includes('standard')) {
      return 'Legendary shields cannot be recalibrated to Standard behavior.';
    }
    if (raw.includes('already at maximum rank')) return 'Already at maximum Manufacturer Standing rank (Rank 5).';
    if (raw.includes('requires a tribute item')) return 'A matching manufacturer tribute item of the required rarity is needed to rank up.';
    if (raw.includes('already claimed this week') || raw.includes('already placed this week')) {
      return 'Already claimed for this manufacturer this week.';
    }
    if (raw.includes('requires rank')) return 'Reach a higher Manufacturer Standing rank to unlock this.';
    if (raw.includes('unequip')) return 'Unequip the item first before doing that.';
    if (raw.includes('vehicles cannot')) return 'Vehicles cannot be turned in for Manufacturer Standing.';
    if (raw.includes('not on sale') || raw.includes('unknown vendor') || raw.includes('not stocked')) {
      return 'That item is not in Marla Quill’s stock today.';
    }
    if (raw.includes('does not match loadout slot')) return 'That item does not fit in this loadout slot.';
    if (raw.includes('bound to another hunter')) return 'That Class Mod is bound to a different Hunter.';
    if (raw.includes('affix not found') || raw.includes('affix cannot be reforged')) {
      return 'That affix cannot be reforged. Pick another affix and try again.';
    }
    if (raw.includes('item cannot be reforged')) return 'This item cannot be reforged.';
    if (raw.includes('invalid salvage ceiling')) return 'Legendaries must be salvaged individually.';
    if (raw.includes('item not found') || error.code === 'not_found' || error.status === 404) {
      return 'That item could not be found — your gear list may be out of date.';
    }
    return fallback;
  }
  return fallback;
}

function isGuestForbiddenError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

function actionErrorResult<T = void>(error: unknown, fallback: string): ActionResult<T> {
  return {
    ok: false,
    message: mapErrorToPlayerMessage(error, fallback),
    ...(isGuestForbiddenError(error) ? { requiresAuth: true } : {}),
  };
}

function mapValidationDataError(rawError: string | undefined, fallback: string): string {
  if (!rawError) return fallback;
  const lower = rawError.toLowerCase();
  if (lower.includes('taken') || lower.includes('already in use') || lower.includes('already exists')) {
    return 'That username is already taken. Try another one.';
  }
  if (lower.includes('character') || lower.includes('length') || lower.includes('3') || lower.includes('16') || lower.includes('letter')) {
    return 'Username must be 3–16 characters (letters, numbers, underscore).';
  }
  if (lower.includes('reserved') || lower.includes('prohibited') || lower.includes('not allowed')) {
    return 'That username is not available. Choose another.';
  }
  if (lower.includes('cap') || lower.includes('hour') || lower.includes('24')) {
    return 'Offline cap must be between 1 and 24 hours.';
  }
  if (lower.includes('rarity') || lower.includes('quality') || lower.includes('salvage')) {
    return 'Could not save auto-salvage settings. Check your selection and try again.';
  }
  return fallback;
}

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
        const envelope = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed
          : {}) as Record<string, unknown>;
        throw new ApiError(
          response.status,
          typeof envelope.error === 'string' ? envelope.error : 'http_error',
          typeof envelope.message === 'string' ? envelope.message : `Request failed (${response.status}).`,
          envelope,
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
        if (this.session.lastRefreshFailureCode === 'refresh_reuse') {
          throw new ApiError(401, 'refresh_reuse', 'Session revoked.');
        }
      }
      throw error;
    }
  }
}

// ============================================================================
// 5. Native OAuth Helpers (Google on Android/iOS, Apple on iOS)
// ============================================================================

let nativeAuthInitialized = false;

function generateRandomHex(bytes = 32): string {
  const array = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(array);
  } else {
    for (let i = 0; i < array.length; i++) array[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function ensureNativeAuthInitialized(): Promise<void> {
  if (nativeAuthInitialized) return;
  const webClientId = readBuildGoogleWebClientId();
  if (!webClientId) {
    throw new Error('Google sign-in is not configured in this build.');
  }
  const platform = Capacitor.getPlatform();
  await SocialLogin.initialize({
    google: { webClientId, mode: 'online' },
    ...(platform === 'ios' ? { apple: { redirectUrl: '' } } : {}),
  });
  nativeAuthInitialized = true;
}

async function acquireNativeOAuthIdToken(provider: 'google' | 'apple'): Promise<string> {
  if (!isCapacitorNative()) {
    throw new Error(
      provider === 'google'
        ? 'Google sign-in is only available in the CyberCache mobile app.'
        : 'Sign in with Apple is only available in the CyberCache app on iOS.',
    );
  }
  if (provider === 'apple' && Capacitor.getPlatform() !== 'ios') {
    throw new Error('Sign in with Apple is only available in the CyberCache app on iOS.');
  }
  await ensureNativeAuthInitialized();
  const nonceDigest = await sha256Hex(generateRandomHex(32));

  if (provider === 'google') {
    const res = await SocialLogin.login({
      provider: 'google',
      options: { nonce: nonceDigest },
    });
    if (res.result.responseType !== 'online') {
      throw new Error('Google sign-in did not complete. Try again.');
    }
    const idToken = (res.result as GoogleLoginResponseOnline).idToken;
    if (!idToken) throw new Error('Google sign-in did not complete. Try again.');
    return idToken;
  }

  const res = await SocialLogin.login({
    provider: 'apple',
    options: { nonce: nonceDigest, scopes: ['name', 'email'] },
  });
  const idToken = (res.result as AppleProviderResponse).idToken;
  if (!idToken) throw new Error('Apple sign-in did not complete. Try again.');
  return idToken;
}

// ============================================================================
// 6. Chef Response Shapes & Server -> GameState Hydration Helpers
// ============================================================================

interface ChefOfflineHold {
  credits?: number;
  scrap?: number;
  xp?: number;
  cache_keys?: number;
  kills?: number;
  ticks?: number;
  materials?: Record<string, number>;
  essences?: Record<string, number>;
  item_count?: number;
  elapsed_ms?: number;
  area_id?: string | null;
  cap_reached?: boolean;
  cap_hours?: number;
}

interface ChefDeathRecord {
  monsterId: string;
  monsterName: string;
  areaId: string;
  diedAtMs: number;
  freeReadyAtMs: number;
}

interface ChefClaimResponse {
  profile?: ChefProfileRow | null;
  rewards?: {
    ticks?: number;
    creditsAwarded?: number;
    scrapAwarded?: number;
    xpAwarded?: number;
    cacheKeysAwarded?: number;
    materials?: Record<string, number>;
    essences?: Record<string, number>;
    killsRecorded?: number;
  };
  items?: Array<Record<string, unknown>>;
  feedEvents?: Array<Record<string, unknown>>;
  killCycle?: RoamingKillCycle;
  combatTicks?: RoamingCombatTick[];
  survival?: {
    maxHp?: number;
    maxShield?: number;
    currentHp?: number;
    shieldHp?: number;
    isDead?: boolean;
    killedBy?: { monsterId: string; monsterName: string; areaId: string } | null;
    diedAt?: number | null;
    shieldNovaArmed?: boolean;
    trickleArmed?: boolean;
  };
  death?: {
    monsterId?: string;
    monsterName?: string;
    areaId?: string;
    at?: number;
    diedAtMs?: number;
    freeReadyAtMs?: number;
  } | null;
  vehicle?: {
    equipped?: boolean;
    fuelUnitsRemaining?: number;
    conditionCurrent?: number;
    conditionMax?: number;
  } | null;
  roamingConsumableState?: Record<string, unknown> | null;
  activeBuffs?: Array<{
    consumableId?: string;
    slot?: string;
    remainingMs?: number;
    remainingTicks?: number;
  }>;
  consumedConsumables?: Record<string, number>;
}

interface ChefSettleOfflineResponse {
  settled?: boolean;
  reason?: string;
  held?: boolean;
  hold?: ChefOfflineHold | null;
  areaId?: string;
  areaName?: string;
  elapsedMs?: number;
  cappedMs?: number;
  capReached?: boolean;
  capHours?: number;
  ticksSettled?: number;
  startTick?: number;
  endTick?: number;
  profile?: ChefProfileRow | null;
  rewards?: {
    ticks?: number;
    creditsAwarded?: number;
    scrapAwarded?: number;
    xpAwarded?: number;
    cacheKeysAwarded?: number;
    killsRecorded?: number;
  };
  items?: Array<Record<string, unknown>>;
  crafting?: {
    advancedMs?: number;
    xpAwarded?: number;
    jobsCompleted?: number;
    capHours?: number;
  };
  extraction?: {
    advancedMs?: number;
    xpAwarded?: number;
    passesCompleted?: number;
    capHours?: number;
  };
}

interface ChefClaimOfflineResponse {
  claimed?: boolean;
  reason?: string;
  areaId?: string;
  areaName?: string;
  elapsedMs?: number;
  ticksSettled?: number;
  endTick?: number;
  profile?: ChefProfileRow | null;
  rewards?: {
    ticks?: number;
    creditsAwarded?: number;
    scrapAwarded?: number;
    xpAwarded?: number;
    cacheKeysAwarded?: number;
    killsRecorded?: number;
  };
  items?: Array<Record<string, unknown>>;
  feedEvents?: Array<Record<string, unknown>>;
}

interface ChefResurrectResponse {
  resurrected?: boolean;
  verified?: boolean;
  method?: 'free' | 'paid';
  creditsCharged?: number;
  death?: Record<string, unknown> | null;
  profile?: ChefProfileRow | null;
}

interface ChefActivityLogRecord {
  id?: string;
  kind?: string;
  at?: string;
  away?: boolean;
  label?: string;
  item?: {
    id?: string;
    name?: string | null;
    rarity?: string | null;
  } | null;
  receipt?: {
    dropOdds?: { effectiveChance?: number } | null;
  } | null;
}

interface ChefActivityLogPage {
  records?: ChefActivityLogRecord[];
  nextCursor?: string | null;
  limit?: number;
}

interface ChefProfileRow {
  boss_victories_today?: Record<string, number>;
  id: string;
  username?: string | null;
  display_name?: string | null;
  player_level?: number | null;
  player_xp?: number | null;
  credits?: number | null;
  scrap?: number | null;
  cache_tokens?: number | null;
  legendary_cores?: number | null;
  vehicle_fuel?: number | null;
  offline_cap_hours?: number | null;
  last_claimed_tick?: number | null;
  active_hunter_id?: string | null;
  account_type?: string | null;
  /** Provider surfacing from cc_my_profile_summary (migration 0110). */
  auth_provider?: string | null;
  provider_display_name?: string | null;
  provider_avatar_url?: string | null;
  email?: string | null;
  boss_state?: Record<string, unknown> | null;
  materials?: Record<string, number> | null;
  essences?: Record<string, number> | null;
  consumables?: Record<string, number> | null;
  consumable_batches?: ChefConsumableBatch[] | null;
  vendor_buyback_rate?: number | null;
  death_state?: Record<string, unknown> | null;
  roaming_survival_state?: Record<string, unknown> | null;
  roaming_consumable_state?: Record<string, unknown> | null;
  offline_hold?: ChefOfflineHold | null;
  skill_spends?: Record<string, number> | null;
  action_skill_charge?: number | null;
  action_skill_selection?: string | null;
  cache_rank_tokens?: number | null;
  cache_rank_grant_level?: number | null;
  cache_rank_spends?: Record<string, number> | null;
  hunter_loadouts?: Record<string, unknown> | null;
}

interface ChefActionSkillView {
  charge?: number;
  chargeMax?: number;
  charged?: boolean;
  selection?: string | null;
  selected?: string | null;
  qualified?: string[];
  noKeystoneNote?: string | null;
}

interface ChefActionSkillResponse {
  verified?: boolean;
  actionSkill?: ChefActionSkillView | null;
  activeHunterId?: string;
  selection?: string | null;
  profile?: ChefProfileRow | null;
}

interface ChefCacheRankTrackView {
  id: string;
  ranks?: number;
  perRank?: number;
  maxRanks?: number;
  nextCost?: number | null;
}

interface ChefCacheRankView {
  tokens?: number;
  tokensEarned?: number;
  level?: number;
  xpIntoLevel?: number;
  xpForLevel?: number;
  tracks?: ChefCacheRankTrackView[];
}

interface ChefCacheRankResponse {
  verified?: boolean;
  cacheRank?: ChefCacheRankView | null;
  spent?: {
    bonusId?: string;
    rankAfter?: number | null;
    cost?: number | null;
  } | null;
  profile?: ChefProfileRow | null;
}

interface ChefResearchCourseView {
  id: string;
  status?: 'completed' | 'enrolled' | 'available' | 'locked';
}

interface ChefResearchActiveView {
  courseId: string;
  courseName?: string;
  faculty?: string;
  enrolledAt: string;
  completesAt: string;
  remainingMs?: number;
  progressFraction?: number;
  costCredits?: number;
  durationMs?: number;
}

interface ChefResearchView {
  courses?: ChefResearchCourseView[];
  activeEnrollment?: ChefResearchActiveView | null;
  credits?: number;
  completedCount?: number;
  totalCourses?: number;
}

interface ChefResearchResponse {
  verified?: boolean;
  research?: ChefResearchView | null;
  profile?: ChefProfileRow | null;
}

interface ChefVerifyBossResponse {
  verified?: boolean;
  victory?: boolean;
  pityIncremented?: boolean;
  entryFee?: number;
  creditsDelta?: number;
  creditsReward?: number;
  feeKind?: 'entry' | 'rematch' | null;
  xpAwarded?: number;
  scrapAwarded?: number;
  unlockedBossId?: string | null;
  bossVictoriesToday?: number;
  consumedConsumables?: Record<string, number>;
  items?: Array<Record<string, unknown>>;
  result?: {
    victory?: boolean;
    durationSec?: number;
    playerHpRemaining?: number;
    bossHpRemaining?: number;
  };
  profile?: ChefProfileRow | null;
  actionSkill?: ChefActionSkillView | null;
  idempotentReplay?: boolean;
}

interface ChefEndlessRunRow {
  id: string;
  status?: string;
  start_level?: number;
  depth_reached?: number;
  risk?: string;
  prepared_consumables?: Record<string, number>;
  escrow_credits?: number;
  escrow_xp?: number;
  escrow_scrap?: number;
  started_at?: string;
  ended_at?: string | null;
}

interface ChefEndlessPayout {
  credits?: number;
  xp?: number;
  scrap?: number;
  fraction?: number;
}

interface ChefEndlessMeResponse {
  verified?: boolean;
  intel?: {
    entryFee?: { fee?: number; runsStartedToday?: number; multiplier?: number };
    maxDepth?: number;
    deathPayoutFraction?: number;
  };
  bestDepth?: number;
  runsStartedToday?: number;
  activeRun?: ChefEndlessRunRow | null;
  actionSkill?: ChefActionSkillView | null;
}

interface ChefEndlessStartResponse {
  verified?: boolean;
  run?: ChefEndlessRunRow | null;
  entryFee?: number;
  runsStartedToday?: number;
  abandonedSettlement?: unknown;
  profile?: ChefProfileRow | null;
  idempotentReplay?: boolean;
}

interface ChefEndlessEncounterResponse {
  verified?: boolean;
  victory?: boolean;
  depth?: number;
  encounter?: {
    depth?: number;
    name?: string;
    isMilestone?: boolean;
    health?: number;
  };
  result?: { bossHpRemaining?: number };
  rewards?: {
    credits?: number;
    xp?: number;
    scrap?: number;
  };
  milestone?: boolean;
  capReached?: boolean;
  escrow?: {
    credits?: number;
    xp?: number;
    scrap?: number;
  };
  runStatus?: string;
  payout?: ChefEndlessPayout | null;
  items?: Array<Record<string, unknown>>;
  profile?: ChefProfileRow | null;
  run?: ChefEndlessRunRow | null;
  actionSkill?: ChefActionSkillView | null;
  idempotentReplay?: boolean;
}

interface ChefEndlessBankResponse {
  verified?: boolean;
  ended?: boolean;
  runId?: string;
  depthReached?: number;
  payout?: ChefEndlessPayout | null;
  profile?: ChefProfileRow | null;
  run?: ChefEndlessRunRow | null;
  actionSkill?: ChefActionSkillView | null;
  idempotentReplay?: boolean;
}

interface ChefWorldBossCycle {
  isoWeek?: string;
  weekKey?: string;
  chassisId: string;
  modifierIds?: string[];
  tier1Hp: number;
  currentTier: number;
  tierHpMax: number;
  tierHpRemaining: number;
  tiersCleared?: number;
  tiersClearedTotal?: number;
  priorWeekParticipants?: number;
  priorWeekMedianDamage?: number;
  settledAt?: string | null;
}

interface ChefWorldBossContribution {
  totalDamage?: number;
  attemptsCount?: number;
}

interface ChefWorldBossCurrentResponse {
  verified?: boolean;
  cycle?: ChefWorldBossCycle | null;
  chassis?: {
    id: string;
    name: string;
    dossier?: string;
    artKey?: string;
    element?: string;
    resistances?: string[];
    weaknesses?: string[];
    mechanic?: { id?: string; name: string; description: string; checkType?: string };
  } | null;
  modifiers?: Array<{ id: string; name: string; intel: string }>;
  contribution?: ChefWorldBossContribution | null;
  attemptsToday?: number;
  dailyAttemptCap?: number;
  personalMilestone?: number;
  nextMilestone?: { milestone: number; damageRequired: number } | null;
}

interface ChefWorldBossAttemptResponse {
  verified?: boolean;
  damage?: number;
  tiersCleared?: number;
  currentTier?: number;
  tierHpMax?: number;
  tierHpRemaining?: number;
  tiersClearedTotal?: number;
  contribution?: ChefWorldBossContribution | null;
  idempotentReplay?: boolean;
  telemetry?: Record<string, unknown>;
}

interface ChefWorldBossHistoryRow {
  isoWeek?: string;
  weekKey?: string;
  chassisId: string;
  totalDamage?: number;
  attemptsCount?: number;
  tiersCleared?: number;
  tiersClearedTotal?: number;
  settledAt?: string | null;
  payout?: {
    personalMilestone?: number;
    creditsAwarded?: number;
    xpAwarded?: number;
    cacheKeysAwarded?: number;
  } | null;
}

interface ChefWorldBossHistoryResponse {
  verified?: boolean;
  history?: ChefWorldBossHistoryRow[];
}

type ChefSkillTreeName = 'Gunslinger' | 'Demolition' | 'Scavenger' | 'Fixer';

const HUNTER_TO_CHEF_TREE: Record<HunterId, ChefSkillTreeName> = {
  vesper: 'Gunslinger',
  silas: 'Demolition',
  josie: 'Scavenger',
  doc: 'Fixer',
};

const NODE_ID_TO_HUNTER: Map<string, HunterId> = (() => {
  const map = new Map<string, HunterId>();
  for (const hid of HUNTER_IDS) {
    for (const node of HUNTER_SKILL_TREES[hid]) {
      map.set(node.id, hid);
    }
  }
  return map;
})();

interface ChefItemRow {
  id: string;
  item_level?: number | string | null;
  rarity?: string | null;
  is_locked?: boolean | null;
  runtime_state?: string | null;
  equipped_slot?: string | null;
  estimated_value?: number | string | null;
  payload?: Record<string, unknown> | null;
  kind?: string | null;
  condition_current?: number | string | null;
  condition_max?: number | string | null;
}

interface ChefOpResponse {
  action_type?: string;
  profile?: ChefProfileRow | null;
  item?: ChefItemRow | null;
  items?: ChefItemRow[] | null;
  loadout?: Record<string, string | null> | null;
  scrap_award?: number;
  cores_award?: number;
  scrapped_count?: number;
  scrap_charged?: number;
  cores_charged?: number;
  old_affix?: { id?: string; displayText?: string; label?: string } | null;
  new_affix?: { id?: string; displayText?: string; label?: string } | null;
  applied?: boolean;
  equipped_count?: number;
  attention_count?: number;
  outcomes?: Array<{ slot?: string; item_id?: string | null; outcome?: string }> | null;
  cells_loaded?: number;
  fuel_units_added?: number;
  vehicle_fuel?: number;
  node_id?: string;
  node_points?: number;
  total_spent?: number;
  total_price?: number;
}

interface ChefActivityRow {
  active_action?: string | null;
  target_id?: string | null;
}

interface ChefWorkshopJobView {
  id: string;
  bench?: number;
  kind?: 'consumable' | 'refine' | 'gear' | 'repair' | 'shieldtech' | 'cosmetic' | string;
  recipeId?: string;
  name?: string;
  state?: 'running' | 'queued' | 'paused' | 'completed' | 'cancelled' | string;
  extraLane?: boolean;
  unitsTotal?: number;
  unitsCompleted?: number;
  unitDurationMs?: number;
  accruedMs?: number;
  remainingMs?: number;
  xpAwarded?: number;
  gearRarity?: string | null;
  repairItemId?: string | null;
  repairKitType?: string | null;
  repairPointsRestored?: number;
  shieldtechItemId?: string | null;
  shieldtechFromBehavior?: string | null;
  shieldtechToBehavior?: string | null;
  shieldtechPointsApplied?: number;
}

interface ChefWorkshopStateResponse {
  benches?: number;
  jobs?: ChefWorkshopJobView[];
  masteries?: Record<string, { level?: number; xp?: number }>;
  activeActionKind?: string | null;
  recentCompletions?: Array<{ name?: string; recipeId?: string; quality?: number; itemName?: string }>;
  recipeScrapCosts?: Record<string, number>;
  craftTimeScalar?: number;
  benchTime?: {
    bankedSeconds?: number;
    capSeconds?: number;
    grantSeconds?: number;
    wideActive?: boolean;
    runningLimit?: number;
    queueLimit?: number;
    capacity?: number;
  };
}

interface ChefFireWorkshopResponse {
  verified?: boolean;
  fired?: boolean;
  completions?: Array<Record<string, unknown>>;
  jobsCompleted?: number;
  xpAwarded?: number;
  profile?: ChefProfileRow | null;
}

interface ChefExtractionStateResponse {
  verified?: boolean;
  extraction?: {
    active?: boolean;
    hasState?: boolean;
    areaId?: string | null;
    method?: 'surface' | 'deep' | string;
    passAreaId?: string | null;
    passMethod?: 'surface' | 'deep' | string;
    accruedMs?: number;
    passMs?: number;
    pendingPasses?: number;
    finalizedPasses?: number;
    totalXpAwarded?: number;
    mastery?: { level?: number; xp?: number };
    preview?: {
      gearFactor?: number;
      methodEffective?: 'surface' | 'deep';
      drawsPerHour?: number;
    } | null;
    settled?: {
      advancedMs?: number;
      xpAwarded?: number;
      materials?: Record<string, number>;
      essences?: Record<string, number>;
      passes?: number;
    };
  };
}

interface ChefDispatchOfferView {
  id: string;
  family?: 'foot' | 'courier' | string;
  areaId?: string;
  areaName?: string;
  dangerRating?: string;
  durationHours?: number;
  tier?: number;
  payout?: {
    credits?: number;
    scrap?: number;
    materialId?: string;
    materialUnits?: number;
  } | null;
}

interface ChefDispatchMissionRow {
  id: string;
  offer_id?: string;
  family?: 'foot' | 'courier' | string;
  area_id?: string;
  duration_hours?: number;
  status?: 'active' | 'completed' | 'recalled' | string;
  started_at?: string;
  ends_at?: string;
  loadout_item_ids?: string[];
  vehicle_item_id?: string | null;
  payout_credits?: number;
  payout_scrap?: number;
  payout_material_id?: string | null;
  payout_material_units?: number;
}

interface ChefDispatchStateView {
  slots?: number;
  slotsUsed?: number;
  playerLevel?: number;
  vehicleFuel?: number;
  credits?: number;
  boardIndex?: number;
  boardDay?: string;
  rerollsUsed?: number;
  rerollsRemaining?: number;
  rerollPrice?: number | null;
  departedOfferIds?: string[];
  offers?: ChefDispatchOfferView[];
  missions?: ChefDispatchMissionRow[];
}

interface ChefDispatchResponse {
  verified?: boolean;
  dispatch?: ChefDispatchStateView | null;
  departed?: Record<string, unknown> | null;
  settlement?: {
    credits?: number;
    scrap?: number;
    material_id?: string | null;
    material_units?: number;
    credits_paid?: number;
    scrap_paid?: number;
    material_units_paid?: number;
    payout?: {
      credits?: number;
      scrap?: number;
      material_id?: string | null;
      material_units?: number;
    };
    profile?: ChefProfileRow | null;
    fraction?: number;
  } | null;
  rerolled?: {
    credits_charged?: number;
    board_index?: number;
    rerolls_used?: number;
  } | null;
}

interface ChefAutoSalvageResponse {
  ok: boolean;
  error?: string;
  autoSalvage?: {
    enabled?: boolean;
    maxRarity?: string;
    maxQuality?: number;
    toMaterials?: boolean;
  };
}

interface ChefConsumableBatch {
  id: string;
  consumable_type: string;
  quality_percent?: number;
  quantity: number;
  origin?: string;
}

interface ChefMarketListingRow {
  id: string;
  price_credits: number;
  listed_at: string;
  seller_user_id: string;
  seller_name?: string | null;
  seller_type?: 'player' | 'npc';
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
  item_instances?: ChefItemRow | null;
}

interface ChefMarketListingsResponse {
  listings?: ChefMarketListingRow[];
  total?: number;
}

interface ChefPriceStatsEntry {
  sampleSize?: number;
  medianPrice?: number | null;
  medianUnitPrice?: number | null;
  minPrice?: number | null;
  maxPrice?: number | null;
}

interface ChefMarketPriceStatsResponse {
  stats?: Record<string, ChefPriceStatsEntry>;
}

interface ChefRepairJobView {
  id: string;
  ownerUserId: string;
  ownerName?: string | null;
  providerUserId?: string | null;
  providerName?: string | null;
  status: string;
  outcome?: string | null;
  vehicle?: {
    itemId: string;
    classId?: string | null;
    className?: string | null;
    rarity?: string | null;
    conditionCurrent?: number;
    conditionMax?: number;
  } | null;
  targetPoints: number;
  pointsRestored: number;
  progress?: number;
  priceCredits: number;
  createdAtMs?: number;
  expiresAtMs?: number | null;
  reclaimable?: boolean;
  requirements?: {
    estimatedSupplies?: number;
    supplyUnitLabel?: string;
  } | null;
}

interface ChefRepairBoardView {
  open?: ChefRepairJobView[];
  openTotal?: number;
  mine?: ChefRepairJobView[];
  work?: ChefRepairJobView[];
}

interface ChefShieldTechJobView {
  id: string;
  ownerUserId: string;
  ownerName?: string | null;
  providerUserId?: string | null;
  providerName?: string | null;
  status: string;
  outcome?: string | null;
  shield?: {
    itemId: string;
    rarity?: string | null;
    capacity?: number | null;
    behavior?: string;
    behaviorName?: string;
  } | null;
  fromBehavior?: string | null;
  fromBehaviorName?: string | null;
  toBehavior?: string | null;
  toBehaviorName?: string | null;
  targetPoints: number;
  pointsCalibrated: number;
  progress?: number;
  priceCredits: number;
  estimatedCoresForReader?: number | null;
  createdAtMs?: number;
  expiresAtMs?: number | null;
  reclaimable?: boolean;
  requirements?: {
    estimatedSupplies?: number;
  } | null;
}

interface ChefShieldTechBoardView {
  open?: ChefShieldTechJobView[];
  openTotal?: number;
  mine?: ChefShieldTechJobView[];
  work?: ChefShieldTechJobView[];
}

interface ChefStandingManufacturerView {
  manufacturer: string;
  name?: string;
  standing: number;
  rank: number;
  earnedRank?: number;
  nextRank?: {
    rank: number;
    threshold: number;
    tributeCredits: number;
    tributeMinRarity?: string | null;
  } | null;
  shelf?: { offerKey: string; consumableType: string; priceCredits: number; available: boolean };
  crate?: { offerKey: string; priceCredits: number; boughtThisWeek: boolean; available: boolean };
  order?: { priceCredits: number; enabled: boolean; orderedThisWeek: boolean; available: boolean };
}

interface ChefStandingStateView {
  canUsePlayerEconomy?: boolean;
  isGuest?: boolean;
  playerLevel?: number;
  credits?: number;
  manufacturers?: ChefStandingManufacturerView[];
  totalStanding?: number;
  totalRanks?: number;
}

interface ChefStandingResponse {
  verified?: boolean;
  standing?: ChefStandingStateView | null;
  profile?: ChefProfileRow | null;
  item?: ChefItemRow | null;
  turnedIn?: {
    itemId?: string;
    manufacturer?: string | null;
    standingAwarded?: number;
    newBalance?: number;
    rank?: number;
  };
  rankedUp?: {
    manufacturer?: string;
    newRank?: number;
    tributeCredits?: number;
  };
  bought?: {
    offerKey?: string;
    manufacturer?: string | null;
    kind?: string | null;
    quantity?: number;
    consumableType?: string | null;
    totalPrice?: number;
  };
  ordered?: {
    manufacturer?: string;
    totalPrice?: number;
    item?: ChefItemRow | null;
  };
}

interface ChefSnapshotPayload {
  wlPrefs?: Partial<GameState['settings']>;
  wlPresets?: Partial<Record<HunterId, LoadoutPreset[]>>;
  wlJunkIds?: string[];
  wlConsumableBatches?: ChefConsumableBatch[];
  [key: string]: unknown;
}

const CHEF_SERVER_TICK_SEC = 3;
const CHEF_SERVER_TICK_MS = CHEF_SERVER_TICK_SEC * 1000;
const CHEF_MAX_CLAIM_TICKS = 20;
const RESURRECTION_FREE_TIMER_MS = 5 * 60 * 1000;

/** Canonical Chef area unlock levels (mirrors src/constants/roamingAreas.ts for resurrectionCostForArea). */
const CHEF_AREA_UNLOCK_LEVEL: Record<string, number> = {
  dustwaste_frontier: 1,
  redline_circuit: 4,
  ironwood_bastion: 8,
  blastforge_yards: 12,
  prismatek_reactor: 16,
  throwtech_dumpnet: 20,
  helixworks_labyrinth: 25,
};

function resurrectionCostForChefArea(areaId: string | null | undefined): number {
  const unlockLevel = (areaId && CHEF_AREA_UNLOCK_LEVEL[areaId]) || 1;
  return Math.min(50_000, unlockLevel * 100);
}

function parseChefDeathState(raw: unknown): ChefDeathRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const diedAtMs =
    typeof obj.diedAtMs === 'number' && Number.isFinite(obj.diedAtMs)
      ? obj.diedAtMs
      : typeof obj.at === 'number' && Number.isFinite(obj.at)
        ? obj.at
        : null;
  if (diedAtMs === null || diedAtMs <= 0) return null;
  const freeReadyAtMs =
    typeof obj.freeReadyAtMs === 'number' && Number.isFinite(obj.freeReadyAtMs)
      ? obj.freeReadyAtMs
      : diedAtMs + RESURRECTION_FREE_TIMER_MS;
  return {
    monsterId: typeof obj.monsterId === 'string' && obj.monsterId ? obj.monsterId : 'unknown',
    monsterName: typeof obj.monsterName === 'string' && obj.monsterName ? obj.monsterName : 'Hostile',
    areaId: typeof obj.areaId === 'string' && obj.areaId ? obj.areaId : 'dustwaste_frontier',
    diedAtMs,
    freeReadyAtMs,
  };
}

function mapChefActivityKindToTag(kind: string | undefined, away?: boolean): ActivityLogTag {
  switch (kind) {
    case 'drop':
      return 'Loot';
    case 'kills':
      return 'Kills';
    case 'boss':
      return 'Boss';
    case 'cache':
      return 'Caches';
    case 'craft':
      return 'Craft';
    case 'market':
      return 'Market';
    case 'earnings':
      return 'Earnings';
    case 'settlement':
      return 'Away';
    case 'salvage':
      return 'Salvage';
    case 'dispatch':
      return 'Dispatch';
    case 'extraction':
      return 'Extraction';
    case 'service':
      return 'Services';
    case 'endless':
      return 'Endless';
    default:
      return away ? 'Away' : 'System';
  }
}

function mapChefFeedToneToTag(tone: string | undefined): ActivityLogTag {
  switch (tone) {
    case 'loot':
    case 'drop':
    case 'legendary':
      return 'Loot';
    case 'kill':
    case 'combat':
    case 'elite':
      return 'Kills';
    case 'auto_salvage':
    case 'salvage':
      return 'Salvage';
    case 'credits':
    case 'xp':
    case 'scrap':
    case 'material':
    case 'essence':
    case 'key':
    case 'earnings':
      return 'Earnings';
    case 'away':
    case 'offline':
      return 'Away';
    default:
      return 'System';
  }
}

function mapChefActivityRecord(rec: ChefActivityLogRecord, idx: number): ActivityLogEntry | null {
  const text = typeof rec.label === 'string' ? rec.label.trim() : '';
  if (!text) return null;
  const ts = typeof rec.at === 'string' ? Date.parse(rec.at) || Date.now() : Date.now();
  const rarity = rec.item?.rarity ? fromChefRarity(rec.item.rarity) : undefined;
  const oddsVal = rec.receipt?.dropOdds?.effectiveChance;
  const odds =
    typeof oddsVal === 'number' && Number.isFinite(oddsVal) && oddsVal > 0
      ? `${(oddsVal * 100).toFixed(oddsVal < 0.01 ? 2 : 1)}%`
      : undefined;
  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `srv_log_${ts}_${idx}`,
    ts,
    tag: mapChefActivityKindToTag(rec.kind, rec.away),
    text,
    ...(rarity ? { rarity } : {}),
    ...(odds ? { odds } : {}),
  };
}

function mapChefFeedEvent(ev: Record<string, unknown>, idx: number): ActivityLogEntry | null {
  const label = typeof ev.label === 'string' ? ev.label.trim() : '';
  const detail = typeof ev.detail === 'string' ? ev.detail.trim() : '';
  const text = label || detail;
  if (!text) return null;
  const ts = typeof ev.at === 'number' && Number.isFinite(ev.at) ? ev.at : Date.now();
  const rarity = typeof ev.rarity === 'string' && ev.rarity ? fromChefRarity(ev.rarity) : undefined;
  return {
    id: `feed_${ts}_${idx}_${text.slice(0, 12)}`,
    ts,
    tag: mapChefFeedToneToTag(typeof ev.tone === 'string' ? ev.tone : undefined),
    text,
    ...(rarity ? { rarity } : {}),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CANONICAL_LOADOUT_SLOTS = [
  'primary',
  'secondary',
  'heavy',
  'ordnance',
  'shield',
  'classMod',
  'relic',
  'vehicle',
] as const;

const CHEF_SALVAGE_MULT: Record<Rarity, number> = {
  common: 1,
  uncommon: 1.8,
  rare: 3.2,
  epic: 6,
  legendary: 12,
};

function normalizeShieldBehavior(raw: unknown): ShieldBehavior | undefined {
  if (typeof raw !== 'string') return undefined;
  switch (raw.trim().toLowerCase()) {
    case 'standard':
      return 'Standard';
    case 'nova':
      return 'Nova';
    case 'absorb':
      return 'Absorb';
    case 'amp':
      return 'Amp';
    case 'turtle':
      return 'Turtle';
    default:
      return undefined;
  }
}

function resolveLegendaryEffectText(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.legendaryEffect === 'string' && payload.legendaryEffect.trim()) {
    return payload.legendaryEffect.trim();
  }
  if (typeof payload.legendaryEffectId === 'string' && payload.legendaryEffectId.trim()) {
    const id = payload.legendaryEffectId.trim();
    const def = ALL_LEGENDARY_EFFECTS.find((e) => e.id === id);
    if (def) return `${def.name}: ${def.desc}`;
    return id
      .split('_')
      .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p))
      .join(' ');
  }
  return undefined;
}

function mapChefAffixToRoll(raw: unknown, idx: number, rollQuality: number): AffixRoll | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const tier = Math.max(1, Math.min(5, Math.ceil(rollQuality / 20))) as AffixTier;
    return {
      id: `affix_${idx}`,
      label: trimmed,
      statKey: 'stat',
      value: 0,
      tier,
      rollPct: rollQuality,
      reforgeable: true,
    };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const label = String(obj.displayText ?? obj.label ?? '').trim();
  if (!label) return null;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `affix_${idx}`;
  const category = typeof obj.category === 'string' ? obj.category : 'combat';
  const statKey = typeof obj.stat === 'string' ? obj.stat : 'stat';
  const value = typeof obj.value === 'number' && Number.isFinite(obj.value) ? obj.value : 0;
  const tier = Math.max(1, Math.min(5, Math.ceil(rollQuality / 20))) as AffixTier;
  return {
    id,
    label,
    statKey,
    value,
    tier,
    rollPct: rollQuality,
    reforgeable: category !== 'activity' && category !== 'crafting',
  };
}

const VALID_GEAR_SLOTS = new Set<GearSlot>([
  'primary',
  'secondary',
  'heavy',
  'ordnance',
  'shield',
  'classMod',
  'relic',
]);

function isVehicleRow(row: ChefItemRow): boolean {
  return row.kind === 'vehicle' || Boolean(row.payload && 'vehicleClassId' in row.payload);
}

function mapServerRowToVehicle(row: ChefItemRow, fuel: number, maxFuel: number): Vehicle | null {
  const payload = row.payload;
  if (!payload || typeof payload !== 'object') return null;
  const condMax = Number(row.condition_max);
  const condCur = Number(row.condition_current);
  const pct =
    Number.isFinite(condMax) && condMax > 0 && Number.isFinite(condCur)
      ? Math.max(0, Math.min(100, Math.round((condCur / condMax) * 100)))
      : 100;
  const baseYield = Number(payload.baseYield ?? payload.yieldMult ?? 1.15);
  return {
    id: row.id,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name : 'Scrap Bike',
    tier: fromChefRarity(String(payload.rarity ?? row.rarity ?? 'Common')),
    fuel,
    maxFuel,
    condition: pct,
    yieldMult: Number.isFinite(baseYield) && baseYield > 0 ? baseYield : 1.15,
    speedBonus: Number(payload.speedBonus ?? 0) || 0,
    assignedToDispatch: row.runtime_state === 'in_service',
  };
}

function inferGearSlot(row: ChefItemRow, payload: Record<string, unknown>): GearSlot {
  if (typeof row.equipped_slot === 'string' && VALID_GEAR_SLOTS.has(row.equipped_slot as GearSlot)) {
    return row.equipped_slot as GearSlot;
  }
  if (typeof payload.slot === 'string' && VALID_GEAR_SLOTS.has(payload.slot as GearSlot)) {
    return payload.slot as GearSlot;
  }
  if ('weaponType' in payload) {
    const wt = String(payload.weaponType ?? '');
    if (wt === 'Launcher' || wt === 'Beam' || wt === 'Sniper') return 'heavy';
    return 'primary';
  }
  if ('hp' in payload || 'shieldBehavior' in payload || 'capacity' in payload) return 'shield';
  if ('treeBonus' in payload || 'classModHunter' in payload) return 'classMod';
  if ('damage' in payload && !('weaponType' in payload)) return 'ordnance';
  return 'relic';
}

function mapServerRowToGear(row: ChefItemRow, junkSet?: ReadonlySet<string>): GearItem | null {
  if (isVehicleRow(row)) return null;
  const payload = row.payload;
  if (!payload || typeof payload !== 'object') return null;

  const slot = inferGearSlot(row, payload);
  const rarity = fromChefRarity(String(payload.rarity ?? row.rarity ?? 'Common'));
  const level = Math.max(1, Number(payload.level ?? row.item_level ?? 1) || 1);
  const element = fromChefElement(String(payload.element ?? 'Kinetic'));
  const manufacturer = fromChefManufacturer(String(payload.manufacturer ?? 'Redline'));
  const rollQuality = Math.max(1, Math.min(100, Math.round(Number(payload.rollQuality ?? 50) || 50)));
  const power = Math.max(
    1,
    Math.round(
      Number(payload.combatPower ?? payload.power ?? payload.baseDamage ?? payload.hp ?? level * 12) || level * 12,
    ),
  );

  const rawAffixes = Array.isArray(payload.affixes) ? payload.affixes : [];
  const affixRolls = rawAffixes
    .map((a, idx) => mapChefAffixToRoll(a, idx, rollQuality))
    .filter((a): a is AffixRoll => a !== null);
  const affixes = affixRolls.map((a) => a.label);

  const critRaw = typeof payload.critChance === 'number' ? payload.critChance : undefined;
  const critChance = critRaw !== undefined ? (critRaw <= 1 ? Math.round(critRaw * 100) : Math.round(critRaw)) : undefined;
  const statusRaw = typeof payload.statusChance === 'number' ? payload.statusChance : undefined;
  const statusChance =
    statusRaw !== undefined ? (statusRaw <= 1 ? Math.round(statusRaw * 100) : Math.round(statusRaw)) : undefined;
  const mitRaw = typeof payload.mitigation === 'number' ? payload.mitigation : undefined;
  const mitigationPct =
    mitRaw !== undefined ? (mitRaw <= 1 ? Math.round(mitRaw * 100) : Math.round(mitRaw)) : undefined;

  const computedSalvage = Math.max(1, Math.round((10 + level * 5) * (CHEF_SALVAGE_MULT[rarity] ?? 1)));
  const estVal = Number(row.estimated_value ?? payload.estimatedValue ?? payload.valueCr);
  const locked = Boolean(row.is_locked);

  return {
    id: row.id,
    seed: typeof payload.pixelSeed === 'number' ? payload.pixelSeed : undefined,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name : `${rarity.toUpperCase()} ${slot}`,
    slot,
    weaponType: typeof payload.weaponType === 'string' ? (payload.weaponType as WeaponType) : undefined,
    rarity,
    level,
    element,
    manufacturer,
    stats: {
      power,
      damage: typeof payload.baseDamage === 'number' ? Math.round(payload.baseDamage) : undefined,
      fireRate: typeof payload.attackSpeed === 'number' ? Number(payload.attackSpeed.toFixed(2)) : undefined,
      critChance,
      statusChance,
      shieldCap: typeof payload.hp === 'number' ? Math.round(payload.hp) : undefined,
      rechargeRate: typeof payload.rechargeRate === 'number' ? Math.round(payload.rechargeRate) : undefined,
      mitigationPct,
    },
    affixes,
    affixRolls,
    legendaryEffect: resolveLegendaryEffectText(payload),
    shieldBehavior: normalizeShieldBehavior(payload.behavior ?? payload.shieldBehavior),
    rollQuality,
    locked,
    inService: row.runtime_state === 'in_service',
    junk: !locked && row.runtime_state !== 'in_service' && Boolean(junkSet?.has(row.id)),
    createdAt: Date.now(),
    valueCr: Number.isFinite(estVal) && estVal > 0 ? Math.round(estVal) : level * 25,
    salvageScrap:
      typeof payload.salvageScrap === 'number' && payload.salvageScrap > 0
        ? Math.round(payload.salvageScrap)
        : computedSalvage,
  };
}

function mapChefActivityToMode(action: string | null | undefined): ActivityMode | null {
  switch (action) {
    case 'roaming_loot':
      return 'roam';
    case 'crafting':
    case 'workshop_service':
      return 'craft';
    case 'extraction':
      return 'extract';
    case 'endless_run':
      return 'endless';
    default:
      return null;
  }
}

function isHunterId(value: unknown): value is HunterId {
  return typeof value === 'string' && (HUNTER_IDS as readonly string[]).includes(value);
}

// ============================================================================
// 7. Hybrid LiveGameService (Slice 1 wired; Slices 2-8 delegate to mock)
// ============================================================================

export class NotWiredYetError extends Error {
  public readonly method: string;
  public readonly targetSlice: string;

  constructor(method: string, targetSlice: string) {
    super(`NotWiredYet: ${method}() is scheduled for ${targetSlice}.`);
    this.name = 'NotWiredYetError';
    this.method = method;
    this.targetSlice = targetSlice;
  }
}

/**
 * Documents which slice owns each IGameService method (Slices 1–8 all live on Chef).
 */
export const SLICE_MAP: Record<string, string> = {
  // Slice 1: Auth, Session Lifecycle & Boot Hydration (WIRED)
  restoreSession: 'Slice 1 (Wired)',
  startSession: 'Slice 1 (Wired)',
  linkAccount: 'Slice 1 (Wired)',
  setUsername: 'Slice 1 (Wired)',
  signOutToGuest: 'Slice 1 (Wired)',
  deleteAccountData: 'Slice 1 (Wired)',
  updateSettings: 'Slice 1 (Wired)',
  // Slice 2: Gear, Loadout, Salvage, Reforge, Presets, Vehicles & Caches (WIRED)
  equipItem: 'Slice 2 (Wired)',
  unequipSlot: 'Slice 2 (Wired)',
  toggleLockItem: 'Slice 2 (Wired)',
  toggleJunkItem: 'Slice 2 (Wired)',
  salvageItem: 'Slice 2 (Wired)',
  salvageAllJunk: 'Slice 2 (Wired)',
  bulkSalvage: 'Slice 2 (Wired)',
  reforgeItem: 'Slice 2 (Wired)',
  savePreset: 'Slice 2 (Wired)',
  loadPreset: 'Slice 2 (Wired)',
  createPreset: 'Slice 2 (Wired)',
  renamePreset: 'Slice 2 (Wired)',
  deletePreset: 'Slice 2 (Wired)',
  equipVehicle: 'Slice 2 (Wired)',
  refuelVehicle: 'Slice 2 (Wired)',
  crackCache: 'Slice 2 (Wired)',
  crackCacheBatch: 'Slice 2 (Wired)',
  // Slice 7 vendor sell-all-junk (WIRED)
  sellAllJunk: 'Slice 7 (Wired)',
  // Slice 3: Roaming Loop, 3s Tick Claims, Death/Resurrect & Offline Hold-and-Claim (WIRED)
  advanceTime: 'Slice 3 (Wired)',
  getServerTickIntervalSec: 'Slice 3 (Wired)',
  getResurrectFee: 'Slice 3 (Wired)',
  startMode: 'Slice 6 (Wired — roam, boss, endless, craft, extract)',
  stopActiveMode: 'Slice 6 (Wired — all modes)',
  resumeLastAction: 'Slice 6 (Wired — roam, endless, craft, extract)',
  selectRoamArea: 'Slice 3 (Wired)',
  resurrectNow: 'Slice 3 (Wired)',
  claimOfflineRecap: 'Slice 3 (Wired)',
  useBeltSlot: 'Slice 3 (Wired)',
  useStackItem: 'Slice 3 (Wired)',
  // Slice 4: Hunters, Skill Trees, Action Skills, Cache Rank & Research (WIRED)
  confirmStarterHunter: 'Slice 4 (Wired)',
  switchHunter: 'Slice 4 (Wired)',
  spendSkillPoint: 'Slice 4 (Wired)',
  applyPlannedSkills: 'Slice 4 (Wired)',
  respecHunterSkills: 'Slice 4 (Wired)',
  toggleActionSkillSelected: 'Slice 4 (Wired)',
  spendCacheRankToken: 'Slice 4 (Wired)',
  enrollResearch: 'Slice 4 (Wired)',
  cancelResearch: 'Slice 4 (Wired)',
  // Slice 5: Bosses, Endless Mode & Weekly World Boss (WIRED)
  getBossEntryFee: 'Slice 5 (Wired)',
  getEndlessEntryFee: 'Slice 5 (Wired)',
  selectBoss: 'Slice 5 (Wired)',
  setRiskSetting: 'Slice 5 (Wired)',
  leaveBossFight: 'Slice 5 (Wired)',
  triggerActionSkill: 'Slice 5 (Wired)',
  bankEndlessAndLeave: 'Slice 5 (Wired)',
  attackWorldBoss: 'Slice 5 (Wired)',
  // Slice 6: Crafting Workshop, Extraction & Dispatch (WIRED)
  queueCraftRecipe: 'Slice 6 (Wired)',
  repeatLastCraft: 'Slice 6 (Wired)',
  cancelCraftJob: 'Slice 6 (Wired)',
  workServiceJob: 'Slice 6 (Wired)',
  workBenchInstead: 'Slice 6 (Wired)',
  triggerFixerOverclock: 'Slice 6 (Wired)',
  bankAdBenchTime: 'Slice 6 (Wired)',
  claimReadyCraftJobs: 'Slice 6 (Wired)',
  repairVehicleSelf: 'Slice 6 (Wired)',
  queueVehicleRepairBench: 'Slice 6 (Wired)',
  recalibrateShield: 'Slice 6 (Wired)',
  queueShieldRecalBench: 'Slice 6 (Wired)',
  setExtractConfig: 'Slice 6 (Wired)',
  resumeExtract: 'Slice 6 (Wired)',
  abandonExtract: 'Slice 6 (Wired)',
  startDispatchMission: 'Slice 6 (Wired)',
  cancelDispatchMission: 'Slice 6 (Wired)',
  claimDispatchMission: 'Slice 6 (Wired)',
  redealDispatchOffers: 'Slice 6 (Wired)',
  getCraftQueueEtaSec: 'Slice 6 (Wired)',
  getBenchQueueLimits: 'Slice 6 (Wired)',
  // Slice 7: Player Market, Marla Quill Vendor, Service Boards & Manufacturer Standing (WIRED)
  buyMarketListing: 'Slice 7 (Wired)',
  listItemOnMarket: 'Slice 7 (Wired)',
  listStackOnMarket: 'Slice 7 (Wired)',
  listScrapOnMarket: 'Slice 7 (Wired)',
  listCoreOnMarket: 'Slice 7 (Wired)',
  listSkinOnMarket: 'Slice 7 (Wired)',
  cancelMyListing: 'Slice 7 (Wired)',
  relistLastCanceled: 'Slice 7 (Wired)',
  buyVendorStaple: 'Slice 7 (Wired)',
  buyVendorToCap: 'Slice 7 (Wired)',
  buyVendorDaily: 'Slice 7 (Wired)',
  buyVendorRotating: 'Slice 7 (Wired)',
  vendorBuybackItem: 'Slice 7 (Wired)',
  vendorSellStack: 'Slice 7 (Wired)',
  vendorSellAllStacks: 'Slice 7 (Wired)',
  postServiceTicket: 'Slice 7 (Wired)',
  postServiceTicketWithTip: 'Slice 7 (Wired)',
  cancelServiceTicket: 'Slice 7 (Wired)',
  reclaimExpiredTicket: 'Slice 7 (Wired)',
  acceptAndDeliverTicket: 'Slice 7 (Wired)',
  turnInRepGear: 'Slice 7 (Wired)',
  rankUpManufacturer: 'Slice 7 (Wired)',
  buyRepShelfItem: 'Slice 7 (Wired)',
  openRank4Crate: 'Slice 7 (Wired)',
  claimWeeklySignatureOrder: 'Slice 7 (Wired)',
  // Slice 8: Login Streak, Contracts, Collections, Standings, Profile Stats & Mock Retirement (WIRED)
  claimDailyStreak: 'Slice 8 (Wired)',
  claimContract: 'Slice 8 (Wired)',
  claimContractSetBonus: 'Slice 8 (Wired — auto-paid on final contract claim)',
  rerollContractSet: 'Slice 8 (Wired)',
  claimWeeklyEarnings: 'Slice 8 (Wired — settled automatically by server heartbeat)',
  togglePinnedProof: 'Slice 8 (Wired — owned weapon UUIDs via /api/profile/showcase-pins)',
  fetchPublicProfile: 'Slice 8 (Wired — GET /api/players/:id/public-profile)',
  fetchLeaderboard: 'Slice 8 (Wired — GET /api/leaderboard)',
  syncSharedBackend: 'Slice 8 (Wired — market, worldBoss, standings)',
};

export interface LiveGameServiceConfig {
  baseUrl?: string;
  storage?: SessionStorageAdapter;
}

export type LiveGameServiceHandle = IGameService & {
  readonly http: ChefHttpClient;
  readonly session: ChefSessionStore;
  hydrateFromChef(): Promise<void>;
};

/**
 * Creates the 100% live Chef-backed LiveGameService (mock retired in Slice 8).
 */
export function createLiveGameService(config: LiveGameServiceConfig = {}): LiveGameServiceHandle {
  const baseUrl = config.baseUrl ?? resolveChefBase();
  const session = new ChefSessionStore({ baseUrl, storage: config.storage });
  const http = new ChefHttpClient({ baseUrl, session });
  const store = new ClientStateStore();
  // In live mode, the session is not started until restoreSession() finds a
  // stored Chef session or the player starts via startSession() (Play as Guest).
  store.getState().account.started = false;

  let initialBundleSettledForAccount: string | null = null;
  let snapshotSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSnapshotObject: ChefSnapshotPayload = {};
  const junkItemIds = new Set<string>();

  // Slice 3 roaming/offline/death server-authority state
  let lastClaimedTick = 0;
  let pendingServerTicks = 0;
  let lastTickWallMs = 0;
  let claimInFlight = false;
  let claimBackoffUntilMs = 0;
  let consecutiveClaimFailures = 0;
  const roamingPlayback = new RoamingPlayback();
  let lastKillCycle: RoamingKillCycle | null = null;
  let hasSurvival = false;
  let roamGeneration = 0;
  let lastRoamingConsumableState: Record<string, unknown> | null = null;
  let serverDeathRecord: ChefDeathRecord | null = null;
  let autoFreeResurrectAttemptedForDiedAt: number | null = null;
  let offlineHoldIsRoam = false;
  let lastActivityLogRefreshMs = 0;
  let roamingActivityConfirmed = false;

  // Slice 4 server-authority state (research wall-clock timer + lazy-settle guard)
  let activeResearchEnrollment: {
    courseId: string;
    enrolledAtMs: number;
    completesAtMs: number;
    durationMs: number;
  } | null = null;
  let researchSettleInFlight = false;

  function resetSlice4State(): void {
    activeResearchEnrollment = null;
    researchSettleInFlight = false;
  }

  // Slice 5 server-authority state (bosses, endless, world boss, action skill arming)
  const ENDLESS_ENCOUNTER_INTERVAL_MS = 8_500;
  let actionSkillArmed = false;
  let bossAttemptInFlight = false;
  let bossPlayback: {
    mode: 'boss' | 'endless';
    victory: boolean;
    elapsedSec: number;
    durationSec: number;
    startHp: number;
    endHp: number;
  } | null = null;
  let bossVictoriesDayKey = new Date().toISOString().slice(0, 10);
  let bossVictoriesTodayByBoss: Record<string, number> = {};
  let endlessDayKey = new Date().toISOString().slice(0, 10);
  let endlessRunsStartedToday = 0;
  let endlessActiveRunId: string | null = null;
  let endlessEncounterInFlight = false;
  let endlessLastEncounterMs = 0;
  let endlessBackoffUntilMs = 0;
  let worldBossAttemptInFlight = false;

  function resetSlice5State(): void {
    actionSkillArmed = false;
    bossAttemptInFlight = false;
    bossPlayback = null;
    bossVictoriesDayKey = new Date().toISOString().slice(0, 10);
    bossVictoriesTodayByBoss = {};
    endlessDayKey = new Date().toISOString().slice(0, 10);
    endlessRunsStartedToday = 0;
    endlessActiveRunId = null;
    endlessEncounterInFlight = false;
    endlessLastEncounterMs = 0;
    endlessBackoffUntilMs = 0;
    worldBossAttemptInFlight = false;
  }

  // Slice 6 server-authority state (workshop, extraction, dispatch)
  const ACTIVITY_HEARTBEAT_INTERVAL_MS = 30_000;
  const WORKSHOP_POLL_INTERVAL_MS = 15_000;
  const EXTRACTION_POLL_INTERVAL_MS = 30_000;
  let lastActivityHeartbeatMs = 0;
  let activityHeartbeatInFlight = false;
  let workshopPollInFlight = false;
  let lastWorkshopPollMs = 0;
  let extractionPollInFlight = false;
  let lastExtractionPollMs = 0;
  let dispatchPollInFlight = false;
  let lastDispatchPollMs = 0;
  const dispatchMissionClocks = new Map<string, { startedAtMs: number; endsAtMs: number }>();
  let serverExtractionActive = false;
  let serverExtractionAccruedMs = 0;
  let serverExtractionPassMs = 600_000;
  let serverExtractionSyncAtMs = 0;

  function resetSlice6State(): void {
    lastActivityHeartbeatMs = 0;
    activityHeartbeatInFlight = false;
    workshopPollInFlight = false;
    lastWorkshopPollMs = 0;
    extractionPollInFlight = false;
    lastExtractionPollMs = 0;
    dispatchPollInFlight = false;
    lastDispatchPollMs = 0;
    dispatchMissionClocks.clear();
    serverExtractionActive = false;
    serverExtractionAccruedMs = 0;
    serverExtractionPassMs = 600_000;
    serverExtractionSyncAtMs = 0;
  }

  // Slice 7 server-authority state (market, vendor, service boards, standing)
  let consumableBatches: ChefConsumableBatch[] = [];
  let lastStandingView: ChefStandingStateView | null = null;
  let lastMarketSyncedAtMs = 0;
  const serviceTicketMetaById = new Map<
    string,
    {
      board: 'repair' | 'shield';
      status: string;
      isMine: boolean;
      isProvider: boolean;
      reclaimable: boolean;
      progress: number;
      pointsRestored: number;
      targetPoints: number;
    }
  >();
  let lastCanceledMarketMeta: {
    kind: 'gear' | 'stack' | 'scrap' | 'core' | 'skin';
    itemName: string;
    priceCr: number;
    qty: number;
    itemId?: string;
    stackId?: string;
    skinId?: string;
  } | null = null;
  const listingTotalPriceById = new Map<string, number>();
  const listingMetaById = new Map<
    string,
    {
      kind: 'gear' | 'stack' | 'scrap' | 'core' | 'skin';
      itemName: string;
      qty: number;
      unitPriceCr: number;
      itemId?: string;
      stackId?: string;
      skinId?: string;
    }
  >();

  function resetSlice7State(): void {
    consumableBatches = [];
    lastStandingView = null;
    lastMarketSyncedAtMs = 0;
    serviceTicketMetaById.clear();
    lastCanceledMarketMeta = null;
    listingTotalPriceById.clear();
    listingMetaById.clear();
  }

  function mapChefBehaviorToUi(raw: string | null | undefined): ShieldBehavior {
    const lower = (raw ?? 'standard').toLowerCase();
    if (lower === 'nova') return 'Nova';
    if (lower === 'absorb') return 'Absorb';
    if (lower === 'amp') return 'Amp';
    if (lower === 'turtle') return 'Turtle';
    return 'Standard';
  }

  function mapChefListingCategory(row: ChefMarketListingRow): MarketListing['category'] {
    const kind = (row.listing_kind ?? row.category ?? '').toLowerCase();
    if (kind === 'consumable') return 'consumables';
    if (kind === 'essence') return 'essences';
    if (kind === 'core') return 'cores';
    if (kind === 'cosmetic' || kind === 'skin') return 'skins';
    if (kind === 'material') {
      return row.material_id === 'Scrap' ? 'scrap' : 'materials';
    }
    return 'gear';
  }

  function applyMarketListingsView(
    rows: ChefMarketListingRow[],
    priceStatsMap?: Record<string, ChefPriceStatsEntry>,
  ): void {
    const state = store.getState();
    const myId = session.getSessionSync()?.account.id ?? state.account.id;
    listingTotalPriceById.clear();
    listingMetaById.clear();

    const mapped: MarketListing[] = rows.map((row) => {
      const qty = Math.max(1, Math.trunc(toFiniteNum(row.quantity) ?? 1));
      const totalPrice = Math.max(1, Math.trunc(toFiniteNum(row.price_credits) ?? 1));
      const unitPriceCr = Math.max(1, Math.round(totalPrice / qty));
      const category = mapChefListingCategory(row);
      const gearData = row.item_instances ? mapServerRowToGear(row.item_instances, junkItemIds) ?? undefined : undefined;
      const isMine = Boolean(myId && row.seller_user_id === myId);
      const seller =
        row.seller_name && row.seller_name.trim().length > 0
          ? row.seller_name.trim()
          : row.seller_type === 'npc'
            ? 'Relay Vendor'
            : `Hunter_${row.seller_user_id.slice(0, 6)}`;
      const itemName =
        row.display_name && row.display_name.trim().length > 0
          ? row.display_name.trim()
          : gearData?.name ?? row.consumable_type ?? row.material_id ?? row.essence_id ?? 'Market Lot';
      const rarity: Rarity = row.rarity ? fromChefRarity(row.rarity) : gearData?.rarity ?? 'common';
      const element = row.element ? fromChefElement(row.element) : gearData?.element;
      const stackId = row.consumable_type ?? row.material_id ?? row.essence_id ?? undefined;

      listingTotalPriceById.set(row.id, totalPrice);
      const metaKind: 'gear' | 'stack' | 'scrap' | 'core' | 'skin' =
        category === 'scrap'
          ? 'scrap'
          : category === 'cores'
            ? 'core'
            : category === 'skins'
              ? 'skin'
              : category === 'gear'
                ? 'gear'
                : 'stack';
      listingMetaById.set(row.id, {
        kind: metaKind,
        itemName,
        qty,
        unitPriceCr,
        itemId: row.item_instances?.id,
        stackId,
      });

      return {
        id: row.id,
        seller,
        category,
        itemName,
        rarity,
        element,
        manufacturer: gearData?.manufacturer,
        qty,
        unitPriceCr,
        gearData,
        stackId,
        isMine,
        depositScrap: 25,
        createdAt: Date.parse(row.listed_at) || Date.now(),
        listingKind: 'fixed',
        identityKey: row.identity_key ?? undefined,
      };
    });

    state.market.listings = mapped;
    if (priceStatsMap) {
      const normalized: Record<string, { median: number; sampleSize: number }> = {
        ...(state.market.priceStats ?? {}),
      };
      for (const [k, v] of Object.entries(priceStatsMap)) {
        const med = toFiniteNum(v.medianUnitPrice ?? v.medianPrice);
        const n = toFiniteNum(v.sampleSize) ?? 0;
        if (med !== null && med > 0) {
          normalized[k] = { median: Math.round(med), sampleSize: Math.max(0, Math.trunc(n)) };
        }
      }
      state.market.priceStats = normalized;
    }
  }

  function applyRepairBoardView(board: ChefRepairBoardView | null | undefined): void {
    if (!board) return;
    const state = store.getState();
    const myId = session.getSessionSync()?.account.id ?? state.account.id;
    const combined = [...(board.mine ?? []), ...(board.work ?? []), ...(board.open ?? [])];
    const seen = new Set<string>();
    const tickets: ServiceTicket[] = [];
    for (const j of combined) {
      if (!j || !j.id || seen.has(j.id)) continue;
      seen.add(j.id);
      const isMine = Boolean(myId && j.ownerUserId === myId);
      const isProvider = Boolean(myId && j.providerUserId === myId);
      const status: ServiceTicket['status'] =
        j.status === 'completed' ? 'completed' : j.status === 'active' ? 'accepted' : 'open';
      const remainingPts = Math.max(0, (j.targetPoints ?? 0) - (j.pointsRestored ?? 0));
      const kitsNeeded =
        toFiniteNum(j.requirements?.estimatedSupplies) ?? Math.max(1, Math.ceil(remainingPts / 30));
      const poster =
        j.ownerName && j.ownerName.trim().length > 0
          ? j.ownerName.trim()
          : `Hunter_${j.ownerUserId.slice(0, 6)}`;
      serviceTicketMetaById.set(j.id, {
        board: 'repair',
        status: j.status,
        isMine,
        isProvider,
        reclaimable: Boolean(j.reclaimable),
        progress: toFiniteNum(j.progress) ?? 0,
        pointsRestored: j.pointsRestored ?? 0,
        targetPoints: j.targetPoints ?? 0,
      });
      tickets.push({
        id: j.id,
        board: 'repair',
        poster,
        targetName: j.vehicle?.className ?? 'Vehicle',
        targetId: j.vehicle?.itemId,
        rarity: j.vehicle?.rarity ? fromChefRarity(j.vehicle.rarity) : 'common',
        kitsNeeded: Math.max(1, Math.trunc(kitsNeeded)),
        rewardCr: Math.max(0, Math.trunc(j.priceCredits ?? 0)),
        isMine,
        isProvider,
        reclaimable: Boolean(j.reclaimable),
        progress: toFiniteNum(j.progress) ?? 0,
        createdAt: j.createdAtMs ?? Date.now(),
        expiresAt: j.expiresAtMs ?? undefined,
        status,
      });
    }
    state.market.repairBoard = tickets;
  }

  function applyShieldTechBoardView(board: ChefShieldTechBoardView | null | undefined): void {
    if (!board) return;
    const state = store.getState();
    const myId = session.getSessionSync()?.account.id ?? state.account.id;
    const combined = [...(board.mine ?? []), ...(board.work ?? []), ...(board.open ?? [])];
    const seen = new Set<string>();
    const tickets: ServiceTicket[] = [];
    for (const j of combined) {
      if (!j || !j.id || seen.has(j.id)) continue;
      seen.add(j.id);
      const isMine = Boolean(myId && j.ownerUserId === myId);
      const isProvider = Boolean(myId && j.providerUserId === myId);
      const status: ServiceTicket['status'] =
        j.status === 'completed' ? 'completed' : j.status === 'active' ? 'accepted' : 'open';
      const kitsNeeded =
        toFiniteNum(j.estimatedCoresForReader) ?? toFiniteNum(j.requirements?.estimatedSupplies) ?? 1;
      const poster =
        j.ownerName && j.ownerName.trim().length > 0
          ? j.ownerName.trim()
          : `Hunter_${j.ownerUserId.slice(0, 6)}`;
      serviceTicketMetaById.set(j.id, {
        board: 'shield',
        status: j.status,
        isMine,
        isProvider,
        reclaimable: Boolean(j.reclaimable),
        progress: toFiniteNum(j.progress) ?? 0,
        pointsRestored: j.pointsCalibrated ?? 0,
        targetPoints: j.targetPoints ?? 0,
      });
      tickets.push({
        id: j.id,
        board: 'shield',
        poster,
        targetName: j.shield?.behaviorName ? `${j.shield.behaviorName} Shield` : 'Shield',
        targetId: j.shield?.itemId,
        fromBehavior: mapChefBehaviorToUi(j.fromBehavior ?? j.shield?.behavior),
        toBehavior: mapChefBehaviorToUi(j.toBehavior),
        rarity: j.shield?.rarity ? fromChefRarity(j.shield.rarity) : 'common',
        kitsNeeded: Math.max(1, Math.trunc(kitsNeeded)),
        rewardCr: Math.max(0, Math.trunc(j.priceCredits ?? 0)),
        isMine,
        isProvider,
        reclaimable: Boolean(j.reclaimable),
        progress: toFiniteNum(j.progress) ?? 0,
        createdAt: j.createdAtMs ?? Date.now(),
        expiresAt: j.expiresAtMs ?? undefined,
        status,
      });
    }
    state.market.shieldBoard = tickets;
  }

  function applyStandingView(view: ChefStandingStateView | null | undefined): void {
    if (!view) return;
    lastStandingView = view;
    const state = store.getState();
    let anySigAvailable = false;
    for (const m of view.manufacturers ?? []) {
      const id = fromChefManufacturer(m.manufacturer);
      state.market.repStanding[id] = Math.max(0, Math.trunc(toFiniteNum(m.standing) ?? 0));
      state.market.repRanks[id] = Math.max(0, Math.min(5, Math.trunc(toFiniteNum(m.rank) ?? 0)));
      if (m.order?.available) anySigAvailable = true;
    }
    state.market.weeklySignatureReady = anySigAvailable;
  }

  async function refreshMarketAndBoardsFromServer(): Promise<boolean> {
    if (!session.getAccessTokenSync()) return false;
    try {
      const [listingsRes, repairBoardRes, shieldBoardRes, standingRes] = await Promise.all([
        http.request<ChefMarketListingsResponse>('/market/listings?limit=100'),
        http.request<ChefRepairBoardView>('/repair/board').catch(() => null),
        http.request<ChefShieldTechBoardView>('/shieldtech/board').catch(() => null),
        http.request<ChefStandingResponse>('/standing/me').catch(() => null),
      ]);
      const rows = Array.isArray(listingsRes?.listings) ? listingsRes.listings : [];
      const identityKeys = [
        ...new Set(
          rows
            .map((r) => r.identity_key)
            .filter((k): k is string => typeof k === 'string' && k.trim().length > 0),
        ),
      ].slice(0, 100);
      let priceStatsMap: Record<string, ChefPriceStatsEntry> | undefined;
      if (identityKeys.length > 0) {
        const psRes = await http
          .request<ChefMarketPriceStatsResponse>(
            `/market/price-stats?keys=${encodeURIComponent(identityKeys.join(','))}`,
          )
          .catch(() => null);
        if (psRes?.stats) priceStatsMap = psRes.stats;
      }
      applyMarketListingsView(rows, priceStatsMap);
      if (repairBoardRes) applyRepairBoardView(repairBoardRes);
      if (shieldBoardRes) applyShieldTechBoardView(shieldBoardRes);
      if (standingRes?.standing) applyStandingView(standingRes.standing);
      lastMarketSyncedAtMs = Date.now();
      store.notifyExternalHydration();
      return true;
    } catch {
      // Never swallow a market outage into an empty listing list.
      return false;
    }
  }

  function findConsumableBatchFor(consumableType: string, minQty: number): ChefConsumableBatch | null {
    const candidates = consumableBatches
      .filter((b) => b.consumable_type === consumableType && b.quantity >= minQty)
      .sort((a, b) => (b.quality_percent ?? 100) - (a.quality_percent ?? 100) || b.quantity - a.quantity);
    return candidates[0] ?? null;
  }

  function mapWorkshopJobToClient(j: ChefWorkshopJobView): CraftJob {
    const kind: CraftJob['kind'] =
      j.kind === 'repair' ? 'repair' : j.kind === 'shieldtech' ? 'shieldTech' : 'craft';
    const status: CraftJob['status'] =
      j.state === 'running'
        ? 'running'
        : j.state === 'queued'
          ? 'queued'
          : j.state === 'completed'
            ? 'ready'
            : 'paused';
    const unitDurSec = Math.max(1, Math.round((toFiniteNum(j.unitDurationMs) ?? 60_000) / 1000));
    const accruedSec = Math.max(0, (toFiniteNum(j.accruedMs) ?? 0) / 1000);
    const unitsTotal = Math.max(1, Math.trunc(toFiniteNum(j.unitsTotal) ?? 1));
    const unitsDone = Math.max(0, Math.min(unitsTotal, Math.trunc(toFiniteNum(j.unitsCompleted) ?? 0)));
    return {
      id: j.id,
      recipeId: j.recipeId ?? '',
      name: j.name ?? j.recipeId ?? 'Craft Job',
      kind,
      unitsTotal,
      unitsDone,
      secPerUnit: unitDurSec,
      elapsedSec: Math.min(unitDurSec, accruedSec),
      quality: 100,
      targetId: (j.repairItemId ?? j.shieldtechItemId ?? undefined) || undefined,
      fromBehavior: normalizeShieldBehavior(j.shieldtechFromBehavior),
      targetBehavior: normalizeShieldBehavior(j.shieldtechToBehavior),
      kitsApplied: kind !== 'craft' ? unitsTotal : undefined,
      restoreLabel:
        kind === 'repair'
          ? j.repairKitType ?? 'Patch Kit'
          : kind === 'shieldTech' && j.shieldtechToBehavior
            ? `→ ${j.shieldtechToBehavior}`
            : undefined,
      status,
    };
  }

  function applyWorkshopView(view: ChefWorkshopStateResponse | null | undefined): void {
    if (!view || typeof view !== 'object') return;
    const state = store.getState();
    const rawJobs = Array.isArray(view.jobs) ? view.jobs : [];
    // Active / non-terminal jobs appear in the bench queue (completed jobs auto-settled into inventory/stacks)
    state.craft.jobs = rawJobs
      .filter((j) => j.state !== 'completed' && j.state !== 'cancelled')
      .map(mapWorkshopJobToClient);

    if (view.benchTime && typeof view.benchTime === 'object') {
      const banked = toFiniteNum(view.benchTime.bankedSeconds);
      if (banked !== null) state.craft.benchTimeBankSec = Math.max(0, Math.floor(banked));
      const cap = toFiniteNum(view.benchTime.capSeconds);
      if (cap !== null) state.craft.benchBankCapSec = Math.max(3600, Math.floor(cap));
      const runLim = toFiniteNum(view.benchTime.runningLimit);
      if (runLim !== null) state.craft.benchRunningLimit = Math.max(1, Math.trunc(runLim));
      const qLim = toFiniteNum(view.benchTime.queueLimit);
      if (qLim !== null) state.craft.benchQueueLimit = Math.max(1, Math.trunc(qLim));
    }
    if (view.recipeScrapCosts && typeof view.recipeScrapCosts === 'object') {
      state.craft.recipeScrapCosts = { ...view.recipeScrapCosts };
    }
    if (Array.isArray(view.recentCompletions)) {
      state.craft.recentCompletions = view.recentCompletions
        .slice(-8)
        .reverse()
        .map((c) => {
          const label = c.itemName ?? c.name ?? c.recipeId ?? 'Crafted';
          return typeof c.quality === 'number' ? `${label} (${Math.round(c.quality)}%)` : label;
        });
    }
    // Sync activeActionKind if workshop read reflects crafting / workshop_service
    if (view.activeActionKind === 'crafting' || view.activeActionKind === 'workshop_service') {
      state.run.activeMode = 'craft';
      state.run.running = true;
    } else if (state.run.activeMode === 'craft' && view.activeActionKind !== null && view.activeActionKind !== undefined) {
      const mapped = mapChefActivityToMode(view.activeActionKind);
      state.run.activeMode = mapped;
      state.run.running = Boolean(mapped);
    }
    lastWorkshopPollMs = Date.now();
  }

  async function refreshWorkshopFromServer(alsoRefreshProfile = false): Promise<ChefWorkshopStateResponse | null> {
    if (workshopPollInFlight) return null;
    workshopPollInFlight = true;
    try {
      const res = await http.request<ChefWorkshopStateResponse>('/workshop/me');
      applyWorkshopView(res);
      if (alsoRefreshProfile) {
        await refreshProfileAndItems();
      }
      store.notifyExternalHydration();
      return res;
    } catch {
      return null;
    } finally {
      workshopPollInFlight = false;
    }
  }

  function applyExtractionView(res: ChefExtractionStateResponse | null | undefined): void {
    const ext = res?.extraction;
    if (!ext || typeof ext !== 'object') return;
    const state = store.getState();
    const passMs = Math.max(60_000, toFiniteNum(ext.passMs) ?? 600_000);
    const accruedMs = Math.max(0, toFiniteNum(ext.accruedMs) ?? 0);
    serverExtractionActive = Boolean(ext.active);
    serverExtractionAccruedMs = accruedMs;
    serverExtractionPassMs = passMs;
    serverExtractionSyncAtMs = Date.now();

    if (typeof ext.areaId === 'string' && ext.areaId) {
      state.run.extractSiteId = ext.areaId;
    }
    if (ext.method === 'surface' || ext.method === 'deep') {
      state.run.extractMethod = ext.method;
    }
    state.run.extractPassTotalSec = Math.round(passMs / 1000);
    const accruedSec = Math.min(state.run.extractPassTotalSec, accruedMs / 1000);
    if (ext.active) {
      state.run.extractPassSec = accruedSec;
      state.run.extractSavedProgress = accruedSec;
      state.run.activeMode = 'extract';
      state.run.running = true;
    } else {
      state.run.extractPassSec = 0;
      state.run.extractSavedProgress = accruedSec;
    }
    if (ext.mastery && typeof ext.mastery.level === 'number' && state.run.extractSiteId) {
      const prev = state.areaMastery[state.run.extractSiteId] ?? { xp: 0, rank: 0 };
      state.areaMastery[state.run.extractSiteId] = {
        rank: Math.max(0, Math.trunc(ext.mastery.level)),
        xp: Math.max(0, Math.trunc(ext.mastery.xp ?? prev.xp)),
      };
    }
    lastExtractionPollMs = Date.now();
  }

  async function refreshExtractionFromServer(alsoRefreshProfile = false): Promise<ChefExtractionStateResponse | null> {
    if (extractionPollInFlight) return null;
    extractionPollInFlight = true;
    try {
      const res = await http.request<ChefExtractionStateResponse>('/extraction/state');
      applyExtractionView(res);
      if (alsoRefreshProfile || (res?.extraction?.settled?.passes ?? 0) > 0) {
        const profile = await http.request<ChefProfileRow>('/profile/me').catch(() => null);
        if (profile) applyProfileSnapshot(profile);
      }
      store.notifyExternalHydration();
      return res;
    } catch {
      return null;
    } finally {
      extractionPollInFlight = false;
    }
  }

  function formatDispatchPayoutPreview(p: {
    credits?: number;
    scrap?: number;
    materialId?: string | null;
    materialUnits?: number;
  } | null | undefined): string {
    if (!p) return 'Server-priced payout';
    const parts: string[] = [];
    if (typeof p.credits === 'number' && p.credits > 0) parts.push(`${Math.round(p.credits).toLocaleString()} Cr`);
    if (typeof p.scrap === 'number' && p.scrap > 0) parts.push(`${Math.round(p.scrap).toLocaleString()} Scrap`);
    if (p.materialId && typeof p.materialUnits === 'number' && p.materialUnits > 0) {
      parts.push(`${Math.round(p.materialUnits)} ${p.materialId}`);
    }
    return parts.length > 0 ? parts.join(' + ') : 'Server-priced payout';
  }

  function applyDispatchView(view: ChefDispatchStateView | null | undefined): void {
    if (!view || typeof view !== 'object') return;
    const state = store.getState();
    const now = Date.now();
    dispatchMissionClocks.clear();

    const activeList: DispatchMission[] = [];
    const missions = Array.isArray(view.missions) ? view.missions : [];
    for (const m of missions) {
      if (m.status !== 'active') continue;
      const area = ROAM_AREAS.find((a) => a.id === m.area_id);
      const durationSec = Math.max(60, Math.round((toFiniteNum(m.duration_hours) ?? 4) * 3600));
      const startedAtMs = m.started_at ? Date.parse(m.started_at) : now;
      const endsAtMs = m.ends_at ? Date.parse(m.ends_at) : startedAtMs + durationSec * 1000;
      const elapsedSec = Math.max(0, Math.min(durationSec, (now - (Number.isFinite(startedAtMs) ? startedAtMs : now)) / 1000));
      dispatchMissionClocks.set(m.id, {
        startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : now,
        endsAtMs: Number.isFinite(endsAtMs) ? endsAtMs : now + durationSec * 1000,
      });
      activeList.push({
        id: m.id,
        title: `${area?.name ?? m.area_id ?? 'Contract'} (${m.family === 'courier' ? 'Courier' : 'Foot'})`,
        kind: m.family === 'courier' ? 'courier' : 'foot',
        tier: Math.max(1, Math.round((toFiniteNum(m.duration_hours) ?? 4) / 4)),
        durationSec,
        elapsedSec,
        status: now >= (Number.isFinite(endsAtMs) ? endsAtMs : now + 1000) ? 'ready' : 'active',
        assignedVehicleId: m.vehicle_item_id ?? undefined,
        assignedGearIds: Array.isArray(m.loadout_item_ids) ? [...m.loadout_item_ids] : [],
        rewardPreview: formatDispatchPayoutPreview({
          credits: m.payout_credits,
          scrap: m.payout_scrap,
          materialId: m.payout_material_id,
          materialUnits: m.payout_material_units,
        }),
      });
    }

    const offers = Array.isArray(view.offers) ? view.offers : [];
    const offerList: DispatchMission[] = offers.map((o) => {
      const durationSec = Math.max(60, Math.round((toFiniteNum(o.durationHours) ?? 4) * 3600));
      return {
        id: o.id,
        title: `${o.areaName ?? o.areaId ?? 'Contract'}`,
        kind: o.family === 'courier' ? 'courier' : 'foot',
        tier: Math.max(1, Math.trunc(toFiniteNum(o.tier) ?? Math.round(durationSec / 14400))),
        durationSec,
        elapsedSec: 0,
        status: 'available',
        assignedGearIds: [],
        rewardPreview: formatDispatchPayoutPreview(o.payout),
      };
    });

    state.dispatch = [...activeList, ...offerList];

    const rerollsUsed = Math.max(0, Math.trunc(toFiniteNum(view.rerollsUsed) ?? 0));
    const rerollsRemaining = Math.max(0, Math.trunc(toFiniteNum(view.rerollsRemaining) ?? Math.max(0, 5 - rerollsUsed)));
    const slots = Math.max(1, Math.trunc(toFiniteNum(view.slots) ?? 2));
    state.dispatchRedealToday = {
      day: typeof view.boardDay === 'string' && view.boardDay ? view.boardDay : utcDayKeyNow(),
      count: rerollsUsed,
      rerollsRemaining,
      rerollPrice: view.rerollPrice ?? null,
      slots,
    };

    const credits = toFiniteNum(view.credits);
    if (credits !== null) state.wallet.credits = Math.max(0, Math.floor(credits));
    const fuel = toFiniteNum(view.vehicleFuel);
    if (fuel !== null) {
      state.wallet.vehicleFuel = Math.max(0, Math.floor(fuel));
      for (const v of state.vehicles) v.fuel = state.wallet.vehicleFuel;
    }
    lastDispatchPollMs = now;
  }

  async function refreshDispatchFromServer(alsoRefreshItems = false): Promise<ChefDispatchResponse | null> {
    if (dispatchPollInFlight) return null;
    dispatchPollInFlight = true;
    try {
      const res = await http.request<ChefDispatchResponse>('/dispatch/me');
      if (res?.dispatch) applyDispatchView(res.dispatch);
      if (alsoRefreshItems) {
        await refreshProfileAndItems();
      }
      store.notifyExternalHydration();
      return res;
    } catch {
      return null;
    } finally {
      dispatchPollInFlight = false;
    }
  }

  function syncDispatchTimersFromServerClock(): void {
    if (dispatchMissionClocks.size === 0) return;
    const state = store.getState();
    const now = Date.now();
    let anyDue = false;
    for (const m of state.dispatch) {
      if (m.status !== 'active') continue;
      const clk = dispatchMissionClocks.get(m.id);
      if (!clk) continue;
      m.elapsedSec = Math.max(0, Math.min(m.durationSec, (now - clk.startedAtMs) / 1000));
      if (now >= clk.endsAtMs) {
        m.status = 'ready';
        anyDue = true;
      }
    }
    if (anyDue && !dispatchPollInFlight && now - lastDispatchPollMs >= 5_000) {
      void refreshDispatchFromServer(true);
    }
  }

  function sendActivityHeartbeatIfDue(): void {
    const now = Date.now();
    if (activityHeartbeatInFlight || now - lastActivityHeartbeatMs < ACTIVITY_HEARTBEAT_INTERVAL_MS) return;
    if (!session.getAccessTokenSync()) return;
    activityHeartbeatInFlight = true;
    lastActivityHeartbeatMs = now;
    void http
      .request('/activity/heartbeat', { method: 'POST', body: {} })
      .catch(() => {})
      .finally(() => {
        activityHeartbeatInFlight = false;
      });
  }

  function utcDayKeyNow(): string {
    return new Date().toISOString().slice(0, 10);
  }

  function normalizeWorldBossChassisId(raw: string | null | undefined): WorldBossChassisId {
    if (!raw) return 'wb_foundry_leviathan';
    const trimmed = raw.trim();
    if (
      trimmed === 'wb_foundry_leviathan' ||
      trimmed === 'wb_void_choir' ||
      trimmed === 'wb_thornmother' ||
      trimmed === 'wb_storm_regent'
    ) {
      return trimmed;
    }
    const prefixed = `wb_${trimmed}` as WorldBossChassisId;
    if (
      prefixed === 'wb_foundry_leviathan' ||
      prefixed === 'wb_void_choir' ||
      prefixed === 'wb_thornmother' ||
      prefixed === 'wb_storm_regent'
    ) {
      return prefixed;
    }
    return 'wb_foundry_leviathan';
  }

  function collectPreparedBeltConsumables(): Record<string, number> {
    const state = store.getState();
    const prepared: Record<string, number> = {};
    const beltStackIds = [state.belt.pre, state.belt.mid, state.belt.emergency];
    for (const stackId of beltStackIds) {
      if (!stackId) continue;
      const stk = state.stacks.find((s) => s.id === stackId && s.category === 'consumable');
      if (!stk || stk.qty <= 0) continue;
      const nextCount = (prepared[stk.id] ?? 0) + 1;
      if (nextCount <= stk.qty) {
        prepared[stk.id] = nextCount;
      }
    }
    return prepared;
  }

  function consumeFireActionSkillIntent(): boolean {
    const state = store.getState();
    const h = state.hunters[state.activeHunterId];
    const ready = Boolean(h?.actionSkillSelected) && state.run.actionSkillCharge >= 100;
    const shouldFire = ready && (actionSkillArmed || state.run.actionSkillAutoFire);
    if (actionSkillArmed) {
      actionSkillArmed = false;
      state.run.actionSkillArmed = false;
    }
    return shouldFire;
  }

  function applyBossStateFromProfile(bossState: Record<string, unknown> | null | undefined): void {
    if (!bossState || typeof bossState !== 'object') return;
    const state = store.getState();
    const unlockedIds = Array.isArray(bossState.unlockedBossIds)
      ? bossState.unlockedBossIds.filter((id): id is string => typeof id === 'string')
      : [];
    const defeatedIds = Array.isArray(bossState.defeatedBossIds)
      ? bossState.defeatedBossIds.filter((id): id is string => typeof id === 'string')
      : [];
    if (defeatedIds.length > 0 || Array.isArray(bossState.defeatedBossIds)) {
      state.run.bossFirstClearedIds = [...defeatedIds];
    }
    let maxUnlockedIdx = 0;
    for (const id of [...unlockedIds, ...defeatedIds]) {
      const idx = BOSSES.findIndex((b) => b.id === id);
      if (idx > maxUnlockedIdx) maxUnlockedIdx = idx;
    }
    state.run.unlockedBossIdx = maxUnlockedIdx;
    if (bossState.pityCounters && typeof bossState.pityCounters === 'object') {
      const nextFailures: Record<string, number> = {};
      for (const [bossId, raw] of Object.entries(bossState.pityCounters as Record<string, unknown>)) {
        const n = toFiniteNum(raw);
        if (n !== null && n >= 0) nextFailures[bossId] = Math.trunc(n);
      }
      state.run.bossFailures = nextFailures;
    }
  }

  function applyEndlessRunRow(run: ChefEndlessRunRow | null | undefined): void {
    const state = store.getState();
    if (!run || (run.status && run.status !== 'active')) {
      endlessActiveRunId = null;
      return;
    }
    endlessActiveRunId = run.id;
    const depth = toFiniteNum(run.depth_reached);
    if (depth !== null) {
      state.run.endlessDepth = Math.max(0, Math.trunc(depth));
      if (state.run.endlessDepth > state.lifetime.bestEndlessDepth) {
        state.lifetime.bestEndlessDepth = state.run.endlessDepth;
      }
    }
    const cr = toFiniteNum(run.escrow_credits);
    if (cr !== null) state.run.endlessEscrowCr = Math.max(0, Math.trunc(cr));
    const scrap = toFiniteNum(run.escrow_scrap);
    if (scrap !== null) state.run.endlessEscrowScrap = Math.max(0, Math.trunc(scrap));
    const xp = toFiniteNum(run.escrow_xp);
    if (xp !== null) state.run.endlessEscrowXp = Math.max(0, Math.trunc(xp));
    if (typeof run.risk === 'string' && run.risk) {
      state.run.riskSetting = fromChefRisk(run.risk);
    }
  }

  function applyEndlessMeView(res: ChefEndlessMeResponse | null | undefined): void {
    if (!res) return;
    const state = store.getState();
    const today = utcDayKeyNow();
    endlessDayKey = today;
    const runsToday = toFiniteNum(res.runsStartedToday) ?? toFiniteNum(res.intel?.entryFee?.runsStartedToday);
    if (runsToday !== null) {
      endlessRunsStartedToday = Math.max(0, Math.trunc(runsToday));
      state.run.endlessEntryToday = { day: today, count: endlessRunsStartedToday };
    }
    const best = toFiniteNum(res.bestDepth);
    if (best !== null && best > state.lifetime.bestEndlessDepth) {
      state.lifetime.bestEndlessDepth = Math.max(0, Math.trunc(best));
    }
    if (res.activeRun) {
      applyEndlessRunRow(res.activeRun);
    } else {
      endlessActiveRunId = null;
    }
    if (res.actionSkill) {
      applyActionSkillView(res.actionSkill);
    }
  }

  function applyWorldBossCurrent(
    res: ChefWorldBossCurrentResponse | null | undefined,
    history?: ChefWorldBossHistoryRow[] | null,
  ): void {
    if (!res?.cycle) return;
    const state = store.getState();
    const cycle = res.cycle;
    const chassisId = normalizeWorldBossChassisId(res.chassis?.id ?? cycle.chassisId);
    const modDetails = Array.isArray(res.modifiers)
      ? res.modifiers.map((m) => ({ id: m.id, name: m.name, intel: m.intel }))
      : undefined;
    const modIds = modDetails
      ? modDetails.map((m) => m.id)
      : Array.isArray(cycle.modifierIds)
        ? [...cycle.modifierIds]
        : state.worldBoss.modifierIds;
    const milestoneCount = Math.max(0, Math.trunc(toFiniteNum(res.personalMilestone) ?? 0));
    const claimedPersonalMilestones: number[] = [];
    for (let i = 0; i < milestoneCount; i += 1) {
      claimedPersonalMilestones.push(i);
    }
    const dailyCap = Math.max(1, Math.trunc(toFiniteNum(res.dailyAttemptCap) ?? WORLD_BOSS_RULES.dailyAttemptLimit));
    const attemptsToday = Math.max(0, Math.trunc(toFiniteNum(res.attemptsToday) ?? 0));
    const personalDmg = Math.max(0, Math.trunc(toFiniteNum(res.contribution?.totalDamage) ?? 0));
    const tier1Hp = Math.max(1, Math.trunc(toFiniteNum(cycle.tier1Hp) ?? state.worldBoss.tier1Hp));
    const currentTier = Math.max(1, Math.trunc(toFiniteNum(cycle.currentTier) ?? 1));
    const tierHpMax = Math.max(1, Math.trunc(toFiniteNum(cycle.tierHpMax) ?? tier1Hp));
    const tierHpRemaining = Math.max(0, Math.trunc(toFiniteNum(cycle.tierHpRemaining) ?? tierHpMax));
    const mappedHistory: WorldBossHistorySummary[] | undefined = Array.isArray(history)
      ? history.map((row) => ({
          weekKey: row.isoWeek ?? row.weekKey ?? '',
          chassisId: row.chassisId,
          totalDamage: Math.max(0, Math.trunc(toFiniteNum(row.totalDamage) ?? 0)),
          attemptsCount: Math.max(0, Math.trunc(toFiniteNum(row.attemptsCount) ?? 0)),
          tiersClearedTotal: Math.max(0, Math.trunc(toFiniteNum(row.tiersCleared ?? row.tiersClearedTotal) ?? 0)),
          settledAt: row.settledAt ?? null,
          payout: row.payout
            ? {
                personalMilestone: Math.max(0, Math.trunc(toFiniteNum(row.payout.personalMilestone) ?? 0)),
                creditsAwarded: Math.max(0, Math.trunc(toFiniteNum(row.payout.creditsAwarded) ?? 0)),
                xpAwarded: Math.max(0, Math.trunc(toFiniteNum(row.payout.xpAwarded) ?? 0)),
                cacheKeysAwarded: Math.max(0, Math.trunc(toFiniteNum(row.payout.cacheKeysAwarded) ?? 0)),
              }
            : null,
        }))
      : state.worldBoss.history;

    state.worldBoss = {
      ...state.worldBoss,
      weekKey: cycle.isoWeek ?? cycle.weekKey ?? state.worldBoss.weekKey,
      chassisId,
      modifierIds: modIds,
      modifierDetails: modDetails ?? state.worldBoss.modifierDetails,
      chassisDossier: res.chassis?.dossier ?? state.worldBoss.chassisDossier,
      chassisMechanic: res.chassis?.mechanic
        ? { name: res.chassis.mechanic.name, description: res.chassis.mechanic.description }
        : state.worldBoss.chassisMechanic,
      participants: Math.max(0, Math.trunc(toFiniteNum(cycle.priorWeekParticipants) ?? state.worldBoss.participants)),
      priorMedianDamage: Math.max(0, Math.trunc(toFiniteNum(cycle.priorWeekMedianDamage) ?? state.worldBoss.priorMedianDamage)),
      tier1Hp,
      currentTier,
      tierHpMax,
      tierHpRemaining,
      personalDamage: personalDmg,
      attemptsDay: utcDayKeyNow(),
      attemptsUsedToday: attemptsToday,
      dailyAttemptCap: dailyCap,
      claimedPersonalMilestones,
      tiersClearedPaid: Math.max(
        0,
        Math.trunc(toFiniteNum(cycle.tiersCleared ?? cycle.tiersClearedTotal) ?? Math.max(0, currentTier - 1)),
      ),
      history: mappedHistory,
    };
  }

  async function refreshWorldBossFromServer(): Promise<boolean> {
    try {
      const [currentRes, historyRes] = await Promise.all([
        http.request<ChefWorldBossCurrentResponse>('/world-boss/current'),
        http.request<ChefWorldBossHistoryResponse>('/world-boss/history?limit=6').catch(() => null),
      ]);
      if (currentRes?.cycle) {
        applyWorldBossCurrent(currentRes, historyRes?.history ?? null);
        store.notifyExternalHydration();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function advanceEndlessEncounter(): Promise<void> {
    if (endlessEncounterInFlight || !endlessActiveRunId || !session.getAccessTokenSync()) return;
    const state = store.getState();
    if (state.run.activeMode !== 'endless' || !state.run.running) return;
    endlessEncounterInFlight = true;
    endlessLastEncounterMs = Date.now();
    const fireIntent = consumeFireActionSkillIntent();
    try {
      const res = await http.request<ChefEndlessEncounterResponse>('/endless/encounter', {
        method: 'POST',
        body: {
          nonce: makeNonce('endless-enc'),
          ...(fireIntent ? { fireActionSkill: true } : {}),
        },
      });
      if (res?.profile) applyProfileSnapshot(res.profile);
      if (res?.actionSkill) applyActionSkillView(res.actionSkill);
      if (res?.run) applyEndlessRunRow(res.run);
      if (res?.escrow) {
        const cr = toFiniteNum(res.escrow.credits);
        if (cr !== null) state.run.endlessEscrowCr = Math.max(0, Math.trunc(cr));
        const sc = toFiniteNum(res.escrow.scrap);
        if (sc !== null) state.run.endlessEscrowScrap = Math.max(0, Math.trunc(sc));
        const xp = toFiniteNum(res.escrow.xp);
        if (xp !== null) state.run.endlessEscrowXp = Math.max(0, Math.trunc(xp));
      }
      const reachedDepth = toFiniteNum(res?.depth) ?? toFiniteNum(res?.encounter?.depth) ?? toFiniteNum(res?.run?.depth_reached);
      if (reachedDepth !== null) {
        state.run.endlessDepth = Math.max(state.run.endlessDepth, Math.trunc(reachedDepth));
        if (state.run.endlessDepth > state.lifetime.bestEndlessDepth) {
          state.lifetime.bestEndlessDepth = state.run.endlessDepth;
        }
      }
      if (Array.isArray(res?.items) && res.items.length > 0) {
        const prevIds = new Set(state.inventory.map((it) => it.id));
        const freshItems = await http.request<ChefItemRow[]>('/runtime/items').catch(() => null);
        if (Array.isArray(freshItems)) {
          applyItemsList(freshItems, res.items);
          const newlyAdded = store.getState().inventory.filter((it) => !prevIds.has(it.id));
          if (newlyAdded.length > 0) {
            state.run.endlessEscrowItems = [...newlyAdded, ...state.run.endlessEscrowItems].slice(0, 12);
          }
        }
      }
      if (state.run.activeMode !== 'endless' || !state.run.running) return;
      const nextStatus = res?.runStatus ?? res?.run?.status ?? 'active';
      const max = toFiniteNum(res.encounter?.health);
      if (max && res.encounter?.name) {
        const victory = res.victory === true;
        const endHp = bossEndHp(max, victory, res.result?.bossHpRemaining);
        state.run.enemyMode = 'endless';
        state.run.enemyName = res.encounter.name;
        state.run.enemyMaxHp = max;
        state.run.enemyHp = nextStatus === 'active' ? max : endHp;
        bossPlayback = nextStatus === 'active'
          ? { mode: 'endless', victory, elapsedSec: 0, durationSec: 3, startHp: max, endHp }
          : null;
      }
      if (nextStatus !== 'active') {
        endlessActiveRunId = null;
        state.run.running = false;
        state.run.activeMode = null;
        state.run.endlessEscrowCr = 0;
        state.run.endlessEscrowScrap = 0;
        state.run.endlessEscrowXp = 0;
        state.run.endlessEscrowItems = [];
        void refreshActivityLogFromServer(true);
      }
      store.notifyExternalHydration();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          endlessBackoffUntilMs = Date.now() + ENDLESS_ENCOUNTER_INTERVAL_MS;
        } else if (err.status === 409) {
          // Run ended or lost the action slot on the server — pause locally and sync /endless/me
          state.run.running = false;
          if (state.run.activeMode === 'endless') state.run.activeMode = null;
          void http
            .request<ChefEndlessMeResponse>('/endless/me')
            .then((me) => {
              applyEndlessMeView(me);
              store.notifyExternalHydration();
            })
            .catch(() => {});
        }
      }
    } finally {
      endlessEncounterInFlight = false;
    }
  }

  function applySkillSpends(spends: Record<string, number> | null | undefined): void {
    if (!spends || typeof spends !== 'object') return;
    const state = store.getState();
    const byHunter: Record<HunterId, Record<string, number>> = {
      vesper: {},
      silas: {},
      josie: {},
      doc: {},
    };
    for (const [nodeId, rawPts] of Object.entries(spends)) {
      const pts = toFiniteNum(rawPts);
      if (pts === null || pts <= 0) continue;
      const hid = NODE_ID_TO_HUNTER.get(nodeId);
      if (hid) byHunter[hid][nodeId] = Math.trunc(pts);
    }
    for (const hid of HUNTER_IDS) {
      if (state.hunters[hid]) {
        state.hunters[hid].skillRanks = byHunter[hid];
      }
    }
  }

  function applyActionSkillView(view: ChefActionSkillView | null | undefined): void {
    if (!view || typeof view !== 'object') return;
    const state = store.getState();
    const charge = toFiniteNum(view.charge);
    if (charge !== null) {
      state.run.actionSkillCharge = Math.max(0, Math.min(100, Math.floor(charge)));
    }
    const activeTree = view.selected ?? view.selection ?? null;
    for (const hid of HUNTER_IDS) {
      const h = state.hunters[hid];
      if (!h) continue;
      h.actionSkillSelected = activeTree === HUNTER_TO_CHEF_TREE[hid];
    }
    // Skill gating at the action instant: Fixer Overclock is ready ONLY when Chef says Fixer is selected & charged.
    state.craft.fixerOverclockPct = activeTree === 'Fixer' ? state.run.actionSkillCharge : 0;
    state.run.overclockActiveSec = 0;
  }

  function applyCacheRankView(view: ChefCacheRankView | null | undefined): void {
    if (!view || typeof view !== 'object') return;
    const state = store.getState();
    const tokens = toFiniteNum(view.tokens);
    if (tokens !== null) state.account.cacheTokens = Math.max(0, Math.trunc(tokens));
    const lvl = toFiniteNum(view.level);
    if (lvl !== null) state.account.cacheRank = Math.max(1, Math.trunc(lvl));
    const xpInto = toFiniteNum(view.xpIntoLevel);
    if (xpInto !== null) state.account.cacheRankXp = Math.max(0, Math.trunc(xpInto));
    const xpFor = toFiniteNum(view.xpForLevel);
    if (xpFor !== null && xpFor > 0) state.account.cacheRankXpToNext = Math.trunc(xpFor);
    if (Array.isArray(view.tracks)) {
      const perks: Record<string, number> = {};
      for (const tr of view.tracks) {
        if (typeof tr.id === 'string' && tr.id) {
          if (tr.id === 'maxHp') state.account.maxHpPerRank = toFiniteNum(tr.perRank) ?? undefined;
          perks[tr.id] = Math.max(0, Math.trunc(toFiniteNum(tr.ranks) ?? 0));
        }
      }
      state.account.cacheRankPerks = perks;
    }
  }

  function applyResearchView(view: ChefResearchView | null | undefined): void {
    if (!view || typeof view !== 'object') return;
    const state = store.getState();
    const prevActiveId = state.research.activeCourseId;
    if (Array.isArray(view.courses)) {
      const completed = view.courses
        .filter((c) => c.status === 'completed' && typeof c.id === 'string')
        .map((c) => c.id);
      state.research.completedIds = completed;
      if (prevActiveId && completed.includes(prevActiveId) && !view.activeEnrollment) {
        state.research.justCompletedCourseId = prevActiveId;
      }
    }
    if (view.activeEnrollment && typeof view.activeEnrollment.courseId === 'string') {
      const e = view.activeEnrollment;
      const enrolledAtMs = Date.parse(e.enrolledAt);
      const completesAtMs = Date.parse(e.completesAt);
      const courseDef = RESEARCH_COURSES.find((c) => c.id === e.courseId);
      const fallbackDurationMs = (courseDef?.durationSec ?? 21600) * 1000;
      const durationMs =
        toFiniteNum(e.durationMs) ??
        (Number.isFinite(enrolledAtMs) && Number.isFinite(completesAtMs) && completesAtMs > enrolledAtMs
          ? completesAtMs - enrolledAtMs
          : fallbackDurationMs);
      const safeCompletes = Number.isFinite(completesAtMs)
        ? completesAtMs
        : Date.now() + Math.max(0, toFiniteNum(e.remainingMs) ?? durationMs);
      const safeEnrolled = Number.isFinite(enrolledAtMs) ? enrolledAtMs : safeCompletes - durationMs;
      activeResearchEnrollment = {
        courseId: e.courseId,
        enrolledAtMs: safeEnrolled,
        completesAtMs: safeCompletes,
        durationMs,
      };
      state.research.activeCourseId = e.courseId;
      state.research.elapsedSec = Math.max(
        0,
        Math.min(durationMs / 1000, (Date.now() - safeEnrolled) / 1000),
      );
    } else {
      activeResearchEnrollment = null;
      state.research.activeCourseId = null;
      state.research.elapsedSec = 0;
    }
    const srvCredits = toFiniteNum(view.credits);
    if (srvCredits !== null) {
      state.wallet.credits = Math.max(0, srvCredits);
    }
  }

  function syncResearchTimerFromServerClock(): void {
    const state = store.getState();
    if (!activeResearchEnrollment) {
      state.research.activeCourseId = null;
      state.research.elapsedSec = 0;
      return;
    }
    const { courseId, enrolledAtMs, completesAtMs, durationMs } = activeResearchEnrollment;
    const now = Date.now();
    state.research.activeCourseId = courseId;
    state.research.elapsedSec = Math.max(0, Math.min(durationMs / 1000, (now - enrolledAtMs) / 1000));
    if (now >= completesAtMs && !researchSettleInFlight && session.getAccessTokenSync()) {
      researchSettleInFlight = true;
      void http
        .request<ChefResearchResponse>('/research/me')
        .then((res) => {
          if (res?.research) {
            applyResearchView(res.research);
            store.notifyExternalHydration();
          }
        })
        .catch(() => {})
        .finally(() => {
          researchSettleInFlight = false;
        });
    }
  }

  function resetSlice3State(): void {
    lastClaimedTick = 0;
    pendingServerTicks = 0;
    lastTickWallMs = 0;
    claimInFlight = false;
    claimBackoffUntilMs = 0;
    consecutiveClaimFailures = 0;
    hasSurvival = false;
    resetRoamingDisplay();
    lastRoamingConsumableState = null;
    serverDeathRecord = null;
    autoFreeResurrectAttemptedForDiedAt = null;
    offlineHoldIsRoam = false;
    lastActivityLogRefreshMs = 0;
    roamingActivityConfirmed = false;
  }

  function applyDeathRecord(record: ChefDeathRecord | null): void {
    const state = store.getState();
    serverDeathRecord = record;
    if (!record) {
      state.run.deathOverlaySec = 0;
      autoFreeResurrectAttemptedForDiedAt = null;
      return;
    }
    const remainingSec = Math.max(0.01, (record.freeReadyAtMs - Date.now()) / 1000);
    state.run.deathOverlaySec = remainingSec;
    state.run.hp = 0;
    state.run.shield = 0;
    state.run.shieldBroken = state.run.maxShield > 0;
    state.run.killedSinceLastDeath = false;
    const forensics = state.social.deathForensics ?? [];
    if (!forensics.some((f) => f.ts === record.diedAtMs)) {
      const areaName = ROAM_AREAS.find((a) => a.id === record.areaId)?.name ?? record.areaId;
      const stats = store.getComputedStats();
      forensics.unshift({
        id: `df_${record.diedAtMs}`,
        ts: record.diedAtMs,
        enemyName: record.monsterName,
        location: areaName,
        enemyElement: 'kinetic',
        incomingDmgPerTick: 0,
        playerMaxHp: stats.maxHp,
        playerMaxShield: stats.maxShield,
        mitigationPct: stats.mitigationPct,
        cause: `Downed by ${record.monsterName} in ${areaName}`,
        advice: `Upgrade your shield, stock Med Kits, or drop to a safer area.`,
      });
      if (forensics.length > 20) forensics.length = 20;
      state.social.deathForensics = forensics;
    }
  }

  function applyOfflineHold(
    hold: ChefOfflineHold | null | undefined,
    extra?: { capReached?: boolean; elapsedMs?: number; itemCount?: number },
  ): void {
    if (!hold) return;
    const credits = Math.max(0, toFiniteNum(hold.credits) ?? 0);
    const scrap = Math.max(0, toFiniteNum(hold.scrap) ?? 0);
    const xp = Math.max(0, toFiniteNum(hold.xp) ?? 0);
    const ticks = Math.max(0, toFiniteNum(hold.ticks) ?? 0);
    const itemCount = Math.max(0, extra?.itemCount ?? toFiniteNum(hold.item_count) ?? 0);
    const elapsedMs = Math.max(0, extra?.elapsedMs ?? toFiniteNum(hold.elapsed_ms) ?? ticks * CHEF_SERVER_TICK_MS);
    const hasHold = ticks > 0 || credits > 0 || scrap > 0 || xp > 0 || itemCount > 0;
    const state = store.getState();
    if (!hasHold) {
      if (offlineHoldIsRoam) {
        state.claimables.offlineRecap = null;
        offlineHoldIsRoam = false;
      }
      return;
    }
    const awayMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
    state.claimables.offlineRecap = {
      awayMinutes,
      wasCapped: Boolean(extra?.capReached ?? hold.cap_reached ?? false),
      activityKind: 'roaming',
      credits,
      scrap,
      xp,
      itemsFound: itemCount,
    };
    offlineHoldIsRoam = true;
  }

  function prependFeedEvents(events: Array<Record<string, unknown>> | null | undefined): void {
    if (!Array.isArray(events) || events.length === 0) return;
    const state = store.getState();
    const existingIds = new Set(state.activityLog.map((e) => e.id));
    const additions: ActivityLogEntry[] = [];
    for (let i = events.length - 1; i >= 0; i--) {
      const mapped = mapChefFeedEvent(events[i], i);
      if (mapped && !existingIds.has(mapped.id)) {
        existingIds.add(mapped.id);
        additions.push(mapped);
      }
    }
    if (additions.length > 0) {
      state.activityLog = [...additions, ...state.activityLog].slice(0, 100);
    }
  }

  async function refreshActivityLogFromServer(force = false): Promise<void> {
    if (!session.getAccessTokenSync()) return;
    const now = Date.now();
    if (!force && now - lastActivityLogRefreshMs < 15_000) return;
    lastActivityLogRefreshMs = now;
    try {
      const page = await http.request<ChefActivityLogPage>('/activity-log/me?limit=40');
      const records = Array.isArray(page?.records) ? page.records : [];
      const mapped = records
        .map((rec, idx) => mapChefActivityRecord(rec, idx))
        .filter((e): e is ActivityLogEntry => e !== null);
      if (mapped.length > 0) {
        store.getState().activityLog = mapped.slice(0, 100);
        store.notifyExternalHydration();
      }
    } catch {
      // Non-fatal: keep existing feed entries
    }
  }

  async function refreshProfileAndItems(): Promise<void> {
    const [profile, items] = await Promise.all([
      http.request<ChefProfileRow>('/profile/me').catch(() => null),
      http.request<ChefItemRow[]>('/runtime/items').catch(() => null),
    ]);
    if (profile) applyProfileSnapshot(profile);
    if (Array.isArray(items)) applyItemsList(items);
    if (profile) restoreVitals(profile);
    else recomputeVitals(store.getState());
    store.notifyExternalHydration();
  }

  function resetRoamingDisplay(resume = false): void {
    const { run } = store.getState();
    roamGeneration++;
    roamingPlayback.clear();
    if (!resume) {
      lastKillCycle = null;
      run.recentTickKills = [];
      run.recentTickLogs = [];
    }
    run.syncStalled = false;
    run.serverSyncProgressSec = 0;
    run.tickProgress = 0;
    consecutiveClaimFailures = 0;
    claimBackoffUntilMs = 0;
    showRoamingTarget(run, lastKillCycle);
  }

  function pickDisplayPrefs(settings: GameState['settings']): Partial<GameState['settings']> {
    return {
      soundEnabled: settings.soundEnabled,
      musicEnabled: settings.musicEnabled,
      masterVolume: settings.masterVolume,
      muted: settings.muted,
      compactInventory: settings.compactInventory,
      reducedMotion: settings.reducedMotion,
      pushDispatchReady: settings.pushDispatchReady,
      pushCraftReady: settings.pushCraftReady,
      pushWeeklyReset: settings.pushWeeklyReset,
      pushLowFuelCondition: settings.pushLowFuelCondition,
      notificationsEnabled: settings.notificationsEnabled,
      uiDensity: settings.uiDensity,
      tourCompleted: settings.tourCompleted,
    };
  }

  function pickSavedPresets(state: GameState): Partial<Record<HunterId, LoadoutPreset[]>> {
    const out: Partial<Record<HunterId, LoadoutPreset[]>> = {};
    for (const hid of HUNTER_IDS) {
      const hunter = state.hunters[hid];
      if (hunter && Array.isArray(hunter.presets)) {
        out[hid] = hunter.presets.slice(0, 5).map((p) => ({
          id: p.id,
          name: p.name,
          slots: { ...p.slots },
        }));
      }
    }
    return out;
  }

  function scheduleSnapshotSave(): void {
    if (!session.getAccessTokenSync()) return;
    if (snapshotSaveTimer !== null) clearTimeout(snapshotSaveTimer);
    snapshotSaveTimer = setTimeout(() => {
      snapshotSaveTimer = null;
      if (!session.getAccessTokenSync()) return;
      const st = store.getState();
      const nextSnapshot: ChefSnapshotPayload = {
        ...lastSnapshotObject,
        wlPrefs: pickDisplayPrefs(st.settings),
        wlPresets: pickSavedPresets(st),
        wlJunkIds: [...junkItemIds],
        ...(consumableBatches.length > 0 ? { wlConsumableBatches: consumableBatches } : {}),
      };
      lastSnapshotObject = nextSnapshot;
      void http
        .request('/runtime/snapshot', {
          method: 'PUT',
          body: { snapshot: nextSnapshot },
        })
        .catch((err) => {
          console.warn('[liveAdapter] runtime snapshot save failed:', err);
        });
    }, 300);
  }

  function recomputeVitals(state: GameState, survival?: ChefClaimResponse['survival']): void {
    const stats = store.getComputedStats();
    const { run } = state;
    run.maxHp = Math.max(1, toFiniteNum(survival?.maxHp) ?? stats.maxHp);
    run.maxShield = Math.max(0, toFiniteNum(survival?.maxShield) ?? stats.maxShield);
    const hp = toFiniteNum(survival?.currentHp) ?? (hasSurvival ? run.hp : run.maxHp);
    const shield = toFiniteNum(survival?.shieldHp) ?? (hasSurvival ? run.shield : run.maxShield);
    run.hp = serverDeathRecord ? 0 : Math.max(0, Math.min(run.maxHp, hp));
    run.shield = serverDeathRecord ? 0 : Math.max(0, Math.min(run.maxShield, shield));
    run.shieldBroken = run.maxShield > 0 && run.shield === 0;
    if (survival) hasSurvival = true;
    run.novaArmed = survival?.shieldNovaArmed ?? (hasSurvival ? run.novaArmed : run.shield > 0);
    run.killedSinceLastDeath = !serverDeathRecord && (survival?.trickleArmed ?? (!hasSurvival || run.killedSinceLastDeath));
  }

  function restoreVitals(profile: ChefProfileRow): void {
    const stored = profile.roaming_survival_state;
    if (stored && (toFiniteNum(stored.tickCount) ?? -1) >= lastClaimedTick) {
      recomputeVitals(store.getState(), stored);
    } else {
      hasSurvival = false;
      recomputeVitals(store.getState());
    }
  }

  function toFiniteNum(val: unknown): number | null {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const n = Number(val);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  // Each supplied map is a complete balance for that category. An omitted
  // map in a partial response leaves that category untouched.
  function syncStacks(category: GameState['stacks'][number]['category'], balances?: Record<string, number> | null): void {
    if (!balances) return;
    const state = store.getState();
    state.stacks = state.stacks.filter((stack) => stack.category !== category);
    for (const [id, raw] of Object.entries(balances)) {
      const qty = Math.max(0, Math.trunc(toFiniteNum(raw) ?? 0));
      if (!qty || id === 'Scrap') continue;
      const consumable = category === 'consumable' ? CONSUMABLES[id] : undefined;
      const belt = consumable && CONSUMABLE_CATALOG.find((entry) => entry.id === id);
      const material = category === 'material' ? UPGRADE_MATERIALS.find((entry) => entry.id === id) : undefined;
      const recipe = CRAFT_RECIPES.find((entry) => entry.resultStackId === id);
      state.stacks.push({
        ...belt,
        id, category, qty,
        name: consumable?.name ?? material?.name ?? recipe?.name ?? id.replace(/([a-z])([A-Z])/g, '$1 $2'),
        effect: consumable?.shortDescription ?? recipe?.desc ?? (category === 'essence' ? 'Elemental essence' : 'Crafting material'),
        valueCr: consumable?.basePrice ?? material?.valueCr ?? 0,
        quality: consumable ? findConsumableBatchFor(id, 1)?.quality_percent ?? 100 : 100,
        craftRecipeId: recipe?.id,
        sourceHint: material?.sourceHint,
      });
    }
  }

  function applyProfileSnapshot(profile: ChefProfileRow | null | undefined): void {
    if (!profile) return;
    const state = store.getState();
    const level = toFiniteNum(profile.player_level);
    if (level !== null) {
      state.account.level = Math.max(1, level);
      state.account.xpToNext = xpToNextLevel(state.account.level);
    }
    const xp = toFiniteNum(profile.player_xp);
    if (xp !== null) {
      state.account.xp = Math.max(0, xp);
    }
    const credits = toFiniteNum(profile.credits);
    if (credits !== null) {
      state.wallet.credits = Math.max(0, credits);
    }
    const rawScrap = toFiniteNum(profile.scrap) ?? toFiniteNum(profile.materials?.Scrap);
    if (rawScrap !== null) {
      state.wallet.scrap = Math.max(0, rawScrap);
    }
    const cacheTokens = toFiniteNum(profile.cache_tokens);
    if (cacheTokens !== null) {
      state.wallet.cacheKeys = Math.max(0, cacheTokens);
    }
    const cores = toFiniteNum(profile.legendary_cores);
    if (cores !== null) {
      state.wallet.legendaryCores = Math.max(0, cores);
    }
    const rawFuel = toFiniteNum(profile.vehicle_fuel);
    if (rawFuel !== null) {
      const fuel = Math.max(0, rawFuel);
      state.wallet.vehicleFuel = fuel;
      state.wallet.vehicleFuelMax = Math.max(100, fuel);
      for (const veh of state.vehicles) {
        veh.fuel = fuel;
        veh.maxFuel = state.wallet.vehicleFuelMax;
      }
    }
    if (Array.isArray(profile.consumable_batches)) {
      consumableBatches = profile.consumable_batches
        .filter((b): b is ChefConsumableBatch => Boolean(b && typeof b.id === 'string' && typeof b.consumable_type === 'string' && (b.quantity ?? 0) > 0))
        .map((b) => ({ ...b }));
      scheduleSnapshotSave();
    }
    const buybackRate = toFiniteNum(profile.vendor_buyback_rate);
    if (buybackRate !== null && buybackRate > 0 && buybackRate <= 0.95) {
      state.market.vendorBuybackRate = buybackRate;
    }
    syncStacks('consumable', profile.consumables);
    syncStacks('material', profile.materials);
    syncStacks('essence', profile.essences);
    const watermark = toFiniteNum(profile.last_claimed_tick);
    if (watermark !== null && watermark >= 0) {
      lastClaimedTick = Math.max(lastClaimedTick, Math.floor(watermark));
    }
    if (profile.death_state !== undefined) {
      applyDeathRecord(parseChefDeathState(profile.death_state));
    }
    if (profile.offline_hold !== undefined && profile.offline_hold !== null) {
      applyOfflineHold(profile.offline_hold);
    }
    if (isHunterId(profile.active_hunter_id)) {
      state.activeHunterId = profile.active_hunter_id;
      state.account.starterHunterPicked = true;
    }
    if (profile.skill_spends && typeof profile.skill_spends === 'object') {
      applySkillSpends(profile.skill_spends);
    }
    const asCharge = toFiniteNum(profile.action_skill_charge);
    if (asCharge !== null) {
      state.run.actionSkillCharge = Math.max(0, Math.min(100, Math.floor(asCharge)));
    }
    const crTokens = toFiniteNum(profile.cache_rank_tokens);
    if (crTokens !== null) {
      state.account.cacheTokens = Math.max(0, Math.trunc(crTokens));
    }
    if (profile.cache_rank_spends && typeof profile.cache_rank_spends === 'object') {
      const perks: Record<string, number> = {};
      for (const [k, v] of Object.entries(profile.cache_rank_spends)) {
        const n = toFiniteNum(v);
        if (n !== null && n >= 0) perks[k] = Math.trunc(n);
      }
      state.account.cacheRankPerks = perks;
    }
    if (profile.boss_victories_today) {
      bossVictoriesDayKey = utcDayKeyNow();
      bossVictoriesTodayByBoss = { ...profile.boss_victories_today };
      state.run.bossAttemptsToday = { day: bossVictoriesDayKey, counts: { ...bossVictoriesTodayByBoss } };
    }
    if (profile.boss_state && typeof profile.boss_state === 'object') {
      applyBossStateFromProfile(profile.boss_state);
    }
    recomputeVitals(state);
    scheduleMilestonesRefresh();
  }

  let lastMilestonesRefreshAt = 0;
  let milestonesRefreshInFlight = false;
  function scheduleMilestonesRefresh(): void {
    const state = store.getState();
    if (!state.milestones.serverHydrated) return;
    if (state.milestones.claimedIds.length >= 9) return;
    if (!http.session.getAccessTokenSync()) return;
    const now = Date.now();
    if (milestonesRefreshInFlight || now - lastMilestonesRefreshAt < 3000) return;
    lastMilestonesRefreshAt = now;
    milestonesRefreshInFlight = true;
    void http
      .request<ChefMilestonesResponse>('/milestones/me')
      .then((res) => {
        if (res) {
          applyMilestonesView(res);
          store.notifyExternalHydration();
        }
      })
      .catch(() => {
        // non-fatal background refresh
      })
      .finally(() => {
        milestonesRefreshInFlight = false;
      });
  }

  function removeGear(id: string): void {
    const state = store.getState();
    state.inventory = state.inventory.filter((g) => g.id !== id);
    state.recentDrops = state.recentDrops.filter((g) => g.id !== id);
    junkItemIds.delete(id);
    const loadout = state.hunters[state.activeHunterId].loadout;
    for (const slot of VALID_GEAR_SLOTS) {
      if (loadout[slot] === id) delete loadout[slot];
    }
  }

  function applyItemRow(row: ChefItemRow | null | undefined): GearItem | null {
    if (!row || !row.id) return null;
    const state = store.getState();
    const removed =
      row.runtime_state === 'consumed' ||
      row.runtime_state === 'salvaged' ||
      row.runtime_state === 'listed';

    if (isVehicleRow(row)) {
      if (removed) {
        state.vehicles = state.vehicles.filter((v) => v.id !== row.id);
        if (state.equippedVehicleId === row.id) state.equippedVehicleId = null;
        return null;
      }
      const veh = mapServerRowToVehicle(row, state.wallet.vehicleFuel, state.wallet.vehicleFuelMax);
      if (veh) {
        const idx = state.vehicles.findIndex((v) => v.id === veh.id);
        if (idx >= 0) state.vehicles[idx] = veh;
        else state.vehicles.push(veh);
        if (row.equipped_slot === 'vehicle') {
          state.equippedVehicleId = veh.id;
        } else if (state.equippedVehicleId === veh.id && row.equipped_slot !== 'vehicle') {
          state.equippedVehicleId = null;
        }
      }
      return null;
    }

    if (removed) {
      removeGear(row.id);
      return null;
    }

    if (row.is_locked) junkItemIds.delete(row.id);
    const gear = mapServerRowToGear(row, junkItemIds);
    if (!gear) return null;
    const idx = state.inventory.findIndex((g) => g.id === gear.id);
    if (idx >= 0) state.inventory[idx] = gear;
    else state.inventory.unshift(gear);
    const drop = state.recentDrops.findIndex((item) => item.id === gear.id);
    if (drop >= 0) state.recentDrops[drop] = gear;
    return gear;
  }

  function applyLoadoutSnapshot(loadout: Record<string, string | null> | null | undefined): void {
    if (!loadout || typeof loadout !== 'object') return;
    const state = store.getState();
    const nextSlots: Partial<Record<GearSlot, string>> = {};
    for (const slot of VALID_GEAR_SLOTS) {
      const id = loadout[slot];
      if (typeof id === 'string' && id) nextSlots[slot] = id;
    }
    state.hunters[state.activeHunterId].loadout = nextSlots;
    if ('vehicle' in loadout) {
      state.equippedVehicleId = typeof loadout.vehicle === 'string' && loadout.vehicle ? loadout.vehicle : null;
    }
  }

  function syncOpResult(res: ChefOpResponse | null | undefined): GearItem | null {
    if (!res) return null;
    applyProfileSnapshot(res.profile);
    let primaryGear: GearItem | null = null;
    if (Array.isArray(res.items)) {
      for (const row of res.items) {
        const mapped = applyItemRow(row);
        if (mapped && res.item && row.id === res.item.id) primaryGear = mapped;
      }
    }
    if (res.item) {
      const mapped = applyItemRow(res.item);
      if (mapped) primaryGear = mapped;
    }
    applyLoadoutSnapshot(res.loadout);
    recomputeVitals(store.getState());
    store.notifyExternalHydration();
    return primaryGear;
  }

  function applyItemsList(rows: ChefItemRow[], drops: Record<string, unknown>[] = []): void {
    const state = store.getState();
    const serverVehicles: Vehicle[] = [];
    const serverGear: GearItem[] = [];
    let equippedVehicleId: string | null = null;
    const equippedSlots: Partial<Record<GearSlot, string>> = {};

    for (const row of rows) {
      if (row.runtime_state === 'consumed' || row.runtime_state === 'salvaged' || row.runtime_state === 'listed') {
        continue;
      }
      if (isVehicleRow(row)) {
        const veh = mapServerRowToVehicle(row, state.wallet.vehicleFuel, state.wallet.vehicleFuelMax);
        if (veh) {
          serverVehicles.push(veh);
          if (row.equipped_slot === 'vehicle') equippedVehicleId = veh.id;
        }
      } else {
        const gear = mapServerRowToGear(row, junkItemIds);
        if (gear) {
          serverGear.push(gear);
          if (typeof row.equipped_slot === 'string' && VALID_GEAR_SLOTS.has(row.equipped_slot as GearSlot)) {
            equippedSlots[row.equipped_slot as GearSlot] = gear.id;
          }
        }
      }
    }

    state.vehicles = serverVehicles;
    state.equippedVehicleId = equippedVehicleId;
    state.inventory = serverGear;
    // Feed actions must use the current owned item (including lock state).
    // Reconcile only the IDs the server actually returned as kept drops.
    const byId = new Map(serverGear.map((item) => [item.id, item]));
    const ids = new Set([...drops.map((item) => String(item.id)), ...state.recentDrops.map((item) => item.id)]);
    state.recentDrops = [...ids].flatMap((id) => byId.get(id) ?? []).slice(0, 14);
    state.hunters[state.activeHunterId].loadout = equippedSlots;
  }

  async function refreshItemsFromServer(drops?: Record<string, unknown>[]): Promise<void> {
    const items = await http.request<ChefItemRow[]>('/runtime/items');
    if (!Array.isArray(items)) return;
    applyItemsList(items, drops);
    recomputeVitals(store.getState());
    store.notifyExternalHydration();
  }

  async function ensureInitialBundle(accountId: string, profileBefore?: ChefProfileRow | null): Promise<void> {
    if (initialBundleSettledForAccount === accountId) return;
    const claimedFlag = profileBefore?.boss_state?.initial_bundle_claimed;
    if (claimedFlag === true || claimedFlag === 'true') {
      initialBundleSettledForAccount = accountId;
      return;
    }
    try {
      await http.request('/ops/initial-bundle', {
        method: 'POST',
        body: { nonce: makeNonce('initial-bundle') },
      });
      initialBundleSettledForAccount = accountId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('Initial bundle already claimed')) {
        initialBundleSettledForAccount = accountId;
        return;
      }
      throw err;
    }
  }

  // ---- Slice 8: Login Streak, Contracts, Collections, Profile Stats, Cosmetics, Mastery, Leaderboards & Push ----

  interface ChefLoginStreakView {
    currentStreak?: number;
    longestStreak?: number;
    tier?: number;
    cycleDay?: number;
    todayState?: 'earned' | 'pending';
    todayClaimable?: boolean;
    todayReward?: { cycleDay: number; tier: number; credits: number; cacheKeys: number } | null;
    nextReward?: { cycleDay: number; tier: number; credits: number; cacheKeys: number } | null;
    ladder?: Array<{
      cycleDay: number;
      tier: number;
      credits: number;
      cacheKeys: number;
      state: 'earned' | 'today' | 'earned-today' | 'upcoming';
    }>;
    missRule?: string;
  }

  interface ChefLoginStreakResponse {
    verified?: boolean;
    loginStreak?: ChefLoginStreakView;
    granted?: {
      alreadyClaimed?: boolean;
      claimable?: boolean;
      streakLength?: number | null;
      cycleDay?: number | null;
      tier?: number | null;
      creditsAwarded?: number;
      cacheKeysAwarded?: number;
    };
    profile?: ChefProfileRow | null;
  }

  interface ChefMilestoneRow {
    id: string;
    step: number;
    title: string;
    goalText: string;
    current: number;
    target: number;
    completed: boolean;
    claimed: boolean;
    claimable: boolean;
    claimedAt: string | null;
    rewards?: {
      credits?: number;
      scrap?: number;
      cacheKeys?: number;
      cacheRankTokens?: number;
      fuelCells?: number;
    };
  }

  interface ChefMilestonesResponse {
    verified?: boolean;
    milestones?: ChefMilestoneRow[];
    claimedIds?: string[];
    completedCount?: number;
    claimedCount?: number;
    total?: number;
  }

  interface ChefMilestoneClaimResponse extends ChefMilestonesResponse {
    milestoneId?: string;
    rewards?: {
      credits?: number;
      scrap?: number;
      cacheKeys?: number;
      cacheRankTokens?: number;
      fuelCells?: number;
    };
    profile?: ChefProfileRow | null;
  }

  interface ChefContractInstanceView {
    id: string;
    slot?: number;
    templateId?: string;
    title?: string;
    family?: string;
    target?: number;
    progress?: number;
    complete?: boolean;
    status?: 'active' | 'claimed' | 'expired';
    reward?: { credits?: number };
    progressLine?: string;
    claimByLabel?: string;
  }

  interface ChefContractSetView {
    periodKind?: 'daily' | 'weekly';
    periodKey?: string;
    band?: string;
    contracts?: ChefContractInstanceView[];
    claimedCount?: number;
    setSize?: number;
    setBonus?: { credits?: number; cacheKeys?: number; earned?: boolean };
    setBonusLine?: string;
    freeRerollAvailable?: boolean;
    rerollCostScrap?: number;
  }

  interface ChefContractsBoardView {
    canClaim?: boolean;
    daily?: ChefContractSetView;
    weekly?: ChefContractSetView;
  }

  interface ChefContractsResponse {
    verified?: boolean;
    contracts?: ChefContractsBoardView | null;
    claimed?: {
      instanceId?: string;
      creditsAwarded?: number;
      setBonus?: { credits?: number; cacheKeys?: number; creditsAwarded?: number; cacheKeysAwarded?: number } | null;
    };
    rerolled?: {
      instanceId?: string;
      replacedInstanceId?: string;
      scrapCharged?: number;
      freeReroll?: boolean;
    };
    profile?: ChefProfileRow | null;
  }

  interface ChefCollectionsResponse {
    legendary_cores?: number;
    discoveries?: Array<{
      family: string;
      entry_key: string;
      source?: string;
      discovered_at?: string;
    }>;
  }

  interface ChefProfileStatsResponse {
    kills?: {
      roaming?: number;
      by_area?: Record<string, number>;
      by_weapon_type?: Record<string, number>;
      by_element?: Record<string, number>;
      elites?: number;
      named_elites_downed?: number;
    };
    deaths?: number;
    credits?: { earned?: number; spent?: number; since?: string | null };
    bosses?: { attempts?: number; victories?: number; by_boss?: Record<string, number>; downed?: number };
    endless?: { runs?: number; best_depth?: number; deaths?: number; banked?: number; abandoned?: number };
    legendaries?: {
      salvaged?: number;
      cores_minted?: number;
      cores_spent?: number;
      cores_balance?: number;
      discoveries_by_source?: Record<string, number>;
    };
    caches?: { opened?: number; rewarded_keys?: number };
    crafting?: { total_units?: number; units_by_kind?: Record<string, number> };
    repair?: { board_points_restored?: number; board_jobs_completed?: number; board_credits_earned?: number };
    dispatch?: { completed?: number; foot?: number; courier?: number; credits_earned?: number };
    extraction?: { passes?: number; xp_awarded?: number };
    market?: { sales?: number; sales_volume?: number; fees_paid?: number; purchases?: number; purchases_volume?: number };
    collections?: { discovered?: number; by_family?: Record<string, number> };
    showcase?: {
      top_weapons?: ChefItemRow[];
      pinned_item_ids?: string[];
      best_endless_depth?: number;
      cache_rank_tokens?: number;
      cache_rank_total_ranks?: number;
      collections_discovered?: number;
    };
  }

  interface ChefWeeklyRaceBoard {
    id: string;
    label: string;
    unit: string;
    blurb: string;
    min_qualifying_value?: number;
    entries: Array<{
      rank: number;
      player_id: string;
      username: string | null;
      value: number;
      reached_at?: string;
    }>;
    participant_count?: number;
    me?: { rank: number; value: number } | null;
    my_reward?: {
      rank: number;
      cache_keys: number;
      buff_bonus: number;
      buff_hours: number;
      buff_expires_at: string | null;
    } | null;
  }

  interface ChefWeeklyLeaderboardsResponse {
    week?: { key: string; start: string; ends_at: string };
    races?: ChefWeeklyRaceBoard[];
    previous_week?: {
      key: string;
      settled?: boolean;
      settled_at?: string | null;
      races?: ChefWeeklyRaceBoard[];
    };
    my_drop_buff?: { bonus: number; expires_at: string } | null;
  }

  interface ChefLeaderboardEntry {
    rank: number;
    player_id: string;
    username: string | null;
    value: number;
    previous_value: number | null;
    trend: number;
  }

  interface ChefMasterySummaryRow {
    mastery_id: string;
    category: string;
    label: string;
    mastery_xp: number;
    mastery_level: number;
    rank: number;
  }

  interface ChefPublicProfileRow {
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
    showcase?: {
      top_weapons?: ChefItemRow[];
      pinned_item_ids?: string[];
      best_endless_depth?: number;
      cache_rank_tokens?: number;
      cache_rank_total_ranks?: number;
      collections_discovered?: number;
    };
  }

  interface ChefCosmeticsMeResponse {
    verified?: boolean;
    cosmetics?: Record<string, unknown> | null;
  }

  interface ChefHunterLooksResponse {
    verified?: boolean;
    looks?: Record<string, Record<string, unknown>>;
  }

  let liveWeeklyRaces: SharedBackendSnapshot['standings']['races'] = [];
  let lastStandingsSyncedAtMs = 0;
  let lastPreviousWeekSettledRewards: Array<{ raceLabel: string; rank: number; cacheKeys: number; buffBonus: number; buffHours: number }> = [];
  let registeredPushToken: string | null = null;
  const PROOF_INDEX_BY_KEY = new Map<string, number>(
    PROOF_CATALOG.filter((p) => p.family && p.entryKey).map((p) => [`${p.family}:${p.entryKey}`, p.index]),
  );

  function applyLoginStreakView(view: ChefLoginStreakView | null | undefined): void {
    if (!view) return;
    const state = store.getState();
    const cycleDay = Math.max(1, Math.min(7, Math.trunc(toFiniteNum(view.cycleDay) ?? 1)));
    const claimable = view.todayClaimable === true;
    state.claimables.dailyStreakDay = cycleDay;
    state.claimables.dailyClaimedToday = !claimable;
    state.claimables.dailyFreshGrant = claimable;
    state.claimables.lastLoginUtcDay = getStreakUtcDay();
    state.claimables.loginStreakCurrent = Math.max(0, Math.trunc(toFiniteNum(view.currentStreak) ?? 0));
    state.claimables.loginStreakLongest = Math.max(0, Math.trunc(toFiniteNum(view.longestStreak) ?? 0));
    state.claimables.loginStreakTier = Math.max(1, Math.trunc(toFiniteNum(view.tier) ?? 1));
    if (Array.isArray(view.ladder)) {
      state.claimables.loginStreakLadder = view.ladder.map((cell) => ({
        cycleDay: Math.max(1, Math.trunc(toFiniteNum(cell.cycleDay) ?? 1)),
        tier: Math.max(1, Math.trunc(toFiniteNum(cell.tier) ?? 1)),
        credits: Math.max(0, Math.trunc(toFiniteNum(cell.credits) ?? 0)),
        cacheKeys: Math.max(0, Math.trunc(toFiniteNum(cell.cacheKeys) ?? 0)),
        state: cell.state,
      }));
    }
  }

  function applyContractsBoard(board: ChefContractsBoardView | null | undefined): void {
    if (!board) return;
    const state = store.getState();
    const mapSet = (set: ChefContractSetView | undefined, kind: 'daily' | 'weekly') =>
      (set?.contracts ?? []).map((c) => {
        const cr = Math.max(0, Math.trunc(toFiniteNum(c.reward?.credits) ?? 0));
        return {
          id: c.id,
          kind,
          title: c.title ?? c.progressLine ?? 'Contract',
          progress: Math.max(0, Math.trunc(toFiniteNum(c.progress) ?? 0)),
          target: Math.max(1, Math.trunc(toFiniteNum(c.target) ?? 1)),
          rewardText: `${cr.toLocaleString()} Cr`,
          rewardCr: cr,
          rewardScrap: 0,
          claimed: c.status === 'claimed',
        };
      });

    state.claimables.contracts = [...mapSet(board.daily, 'daily'), ...mapSet(board.weekly, 'weekly')];
    state.claimables.dailySetBonusClaimed = board.daily?.setBonus?.earned === true;
    state.claimables.weeklySetBonusClaimed = board.weekly?.setBonus?.earned === true;
    state.claimables.dailySetBonusCredits = Math.max(0, Math.trunc(toFiniteNum(board.daily?.setBonus?.credits) ?? 0));
    state.claimables.weeklySetBonusCredits = Math.max(0, Math.trunc(toFiniteNum(board.weekly?.setBonus?.credits) ?? 0));
    state.claimables.weeklySetBonusKeys = Math.max(0, Math.trunc(toFiniteNum(board.weekly?.setBonus?.cacheKeys) ?? 0));
    state.claimables.dailyRerollFreeUsed = board.daily ? board.daily.freeRerollAvailable === false : false;
    state.claimables.weeklyRerollFreeUsed = board.weekly ? board.weekly.freeRerollAvailable === false : false;
    state.claimables.dailyRerollCostScrap = Math.max(0, Math.trunc(toFiniteNum(board.daily?.rerollCostScrap) ?? 100));
    state.claimables.weeklyRerollCostScrap = Math.max(0, Math.trunc(toFiniteNum(board.weekly?.rerollCostScrap) ?? 400));
  }

  function applyCollectionsData(data: ChefCollectionsResponse | null | undefined): void {
    if (!data) return;
    const state = store.getState();
    const cores = toFiniteNum(data.legendary_cores);
    if (cores !== null) {
      state.wallet.legendaryCores = Math.max(0, Math.trunc(cores));
    }
    if (Array.isArray(data.discoveries)) {
      const idxSet = new Set<number>();
      for (const d of data.discoveries) {
        const idx = PROOF_INDEX_BY_KEY.get(`${d.family}:${d.entry_key}`);
        if (idx !== undefined) idxSet.add(idx);
      }
      state.collections = [...idxSet].sort((a, b) => a - b);
    }
  }

  function applyMilestonesView(res: ChefMilestonesResponse | null | undefined): void {
    if (!res) return;
    const state = store.getState();
    const nextStatus: NonNullable<GameState['milestones']['serverStatus']> = {};
    if (Array.isArray(res.milestones)) {
      for (const row of res.milestones) {
        if (!row?.id) continue;
        nextStatus[row.id] = {
          current: Math.max(0, Math.trunc(toFiniteNum(row.current) ?? 0)),
          target: Math.max(1, Math.trunc(toFiniteNum(row.target) ?? 1)),
          completed: row.completed === true,
          claimed: row.claimed === true,
          claimable: row.claimable === true,
          claimedAt: typeof row.claimedAt === 'string' ? row.claimedAt : null,
        };
      }
      state.milestones.serverStatus = nextStatus;
      state.milestones.serverHydrated = true;
    }
    if (Array.isArray(res.claimedIds)) {
      state.milestones.claimedIds = res.claimedIds.filter((id): id is string => typeof id === 'string');
    } else if (Array.isArray(res.milestones)) {
      state.milestones.claimedIds = res.milestones.filter((m) => m.claimed === true).map((m) => m.id);
    }
  }

  function applyProfileStats(stats: ChefProfileStatsResponse | null | undefined): void {
    if (!stats) return;
    const state = store.getState();
    if (stats.kills) {
      const roaming = toFiniteNum(stats.kills.roaming);
      if (roaming !== null) state.lifetime.totalKills = Math.max(0, Math.trunc(roaming));
      if (stats.kills.by_weapon_type && typeof stats.kills.by_weapon_type === 'object') {
        state.lifetime.killsByWeaponType = { ...stats.kills.by_weapon_type };
      }
      if (stats.kills.by_element && typeof stats.kills.by_element === 'object') {
        const mappedEl: Record<string, number> = {};
        for (const [k, v] of Object.entries(stats.kills.by_element)) {
          mappedEl[k.toLowerCase()] = Math.max(0, Math.trunc(Number(v) || 0));
        }
        state.lifetime.killsByElement = mappedEl;
      }
    }
    if (stats.bosses) {
      const vic = toFiniteNum(stats.bosses.victories);
      if (vic !== null) state.lifetime.bossesCleared = Math.max(0, Math.trunc(vic));
    }
    if (stats.credits) {
      const earned = toFiniteNum(stats.credits.earned);
      if (earned !== null) state.lifetime.creditsEarned = Math.max(0, Math.trunc(earned));
    }
    if (stats.endless) {
      const depth = toFiniteNum(stats.endless.best_depth);
      if (depth !== null) state.lifetime.bestEndlessDepth = Math.max(0, Math.trunc(depth));
      const runs = toFiniteNum(stats.endless.runs);
      if (runs !== null) state.milestones.endlessRunsStarted = Math.max(0, Math.trunc(runs));
    }
    if (stats.crafting) {
      const units = toFiniteNum(stats.crafting.total_units);
      if (units !== null) state.lifetime.itemsCrafted = Math.max(0, Math.trunc(units));
    }
    if (stats.market) {
      const sales = Math.max(0, Math.trunc(toFiniteNum(stats.market.sales) ?? 0));
      const purchases = Math.max(0, Math.trunc(toFiniteNum(stats.market.purchases) ?? 0));
      state.lifetime.tradesCompleted = sales + purchases;
      state.milestones.marketActionCount = sales + purchases;
    }
    if (stats.repair) {
      const jobs = toFiniteNum(stats.repair.board_jobs_completed);
      if (jobs !== null) state.lifetime.servicesDone = Math.max(0, Math.trunc(jobs));
    }
    if (stats.legendaries?.discoveries_by_source) {
      const totalLeg = Object.values(stats.legendaries.discoveries_by_source).reduce(
        (sum, v) => sum + (Number(v) || 0),
        0,
      );
      state.lifetime.legendariesFound = Math.max(0, Math.trunc(totalLeg));
    }
    if (stats.caches) {
      const opened = toFiniteNum(stats.caches.opened);
      if (opened !== null) state.milestones.cachesCracked = Math.max(0, Math.trunc(opened));
    }
    if (stats.dispatch) {
      const completed = Math.max(0, Math.trunc(toFiniteNum(stats.dispatch.completed) ?? 0));
      const activeCount = state.dispatch.filter((d) => d.status === 'active').length;
      state.milestones.dispatchStartedCount = Math.max(state.milestones.dispatchStartedCount, completed + activeCount);
    }
    // Sync remaining milestone checklist progress signals from real server state
    const h = state.hunters[state.activeHunterId];
    const eqCount = Object.values(h.loadout).filter(Boolean).length;
    state.milestones.equippedCount = Math.max(state.milestones.equippedCount, eqCount);
    state.milestones.craftQueuedCount = Math.max(
      state.milestones.craftQueuedCount,
      state.lifetime.itemsCrafted + state.craft.jobs.length,
    );
    if (stats.showcase) {
      const totalRanks = toFiniteNum(stats.showcase.cache_rank_total_ranks);
      if (totalRanks !== null) state.milestones.cacheTokensSpent = Math.max(0, Math.trunc(totalRanks));
      if (Array.isArray(stats.showcase.top_weapons)) {
        state.showcaseTopWeapons = stats.showcase.top_weapons
          .map((row) => mapServerRowToGear(row, junkItemIds))
          .filter((g): g is GearItem => g !== null);
      }
      if (Array.isArray(stats.showcase.pinned_item_ids)) {
        const pinned = stats.showcase.pinned_item_ids.filter((id): id is string => typeof id === 'string');
        for (const hid of HUNTER_IDS) {
          state.hunters[hid].pinnedWeaponIds = [...pinned];
        }
      }
    }
  }

  function applyMasterySummary(rows: ChefMasterySummaryRow[] | null | undefined): void {
    if (!Array.isArray(rows)) return;
    const state = store.getState();
    const rankMap: Record<string, number> = {};
    for (const row of rows) {
      if (!row?.mastery_id) continue;
      rankMap[row.mastery_id] = Math.max(0, Math.trunc(toFiniteNum(row.mastery_level) ?? 0));
      if (row.mastery_id.startsWith('area.')) {
        const areaId = row.mastery_id.slice('area.'.length);
        if (state.areaMastery[areaId]) {
          state.areaMastery[areaId] = {
            xp: Math.max(0, Math.trunc(toFiniteNum(row.mastery_xp) ?? 0)),
            rank: Math.max(0, Math.trunc(toFiniteNum(row.mastery_level) ?? 0)),
          };
        }
      }
    }
    for (const hid of HUNTER_IDS) {
      state.hunters[hid].masteryRanks = { ...rankMap };
    }
  }

  async function fetchHunterLooks(playerIds: string[]): Promise<void> {
    const unique = [...new Set(playerIds.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, 50);
    if (unique.length === 0) return;
    try {
      const res = await http.request<ChefHunterLooksResponse>(
        `/cosmetics/looks?ids=${encodeURIComponent(unique.join(','))}`,
      );
      if (res?.looks && typeof res.looks === 'object') {
        const state = store.getState();
        const nextLooks = { ...(state.liveHunterLooks ?? {}) };
        for (const [pid, look] of Object.entries(res.looks)) {
          nextLooks[pid] = {
            activeHunterId: typeof look?.activeHunterId === 'string' ? look.activeHunterId : null,
            headVariant: typeof look?.headVariant === 'string' ? look.headVariant : null,
          };
        }
        state.liveHunterLooks = nextLooks;
      }
    } catch {
      // Looks are purely decorative; never fail standings read.
    }
  }

  function applyWeeklyLeaderboards(data: ChefWeeklyLeaderboardsResponse | null | undefined): string[] {
    if (!data) return [];
    const state = store.getState();
    const collectedIds: string[] = [];
    const handleMap = { ...(state.livePlayerIdByHandle ?? {}) };

    if (Array.isArray(data.races)) {
      liveWeeklyRaces = data.races.map((race) => {
        const rankings = (race.entries ?? []).map((e) => {
          const handle = e.username && e.username.trim() ? `@${e.username.trim()}` : `@Hunter_${e.player_id.slice(0, 6)}`;
          collectedIds.push(e.player_id);
          handleMap[handle] = e.player_id;
          const reward =
            e.rank === 1
              ? '3 Keys'
              : e.rank === 2
                ? '2 Keys'
                : e.rank === 3
                  ? '1 Key'
                  : e.rank <= 10
                    ? '+Drop Luck Buff'
                    : '—';
          return {
            rank: e.rank,
            handle,
            value: `${Math.max(0, Math.trunc(toFiniteNum(e.value) ?? 0)).toLocaleString()} ${race.unit}`,
            reward,
          };
        });
        const top = rankings[0];
        return {
          id: race.id,
          name: race.label,
          metric: race.unit,
          leader: top?.handle ?? '—',
          leaderVal: top?.value ?? '0',
          yourRank: race.me?.rank ?? 0,
          rankDelta: 0,
          yourVal: race.me ? `${Math.max(0, Math.trunc(toFiniteNum(race.me.value) ?? 0)).toLocaleString()} ${race.unit}` : '0',
          rankings,
        };
      });
    }

    state.livePlayerIdByHandle = handleMap;

    // Sync active server drop-luck buff from weekly leaderboard rewards
    if (data.my_drop_buff && data.my_drop_buff.expires_at) {
      const remSec = Math.max(0, Math.floor((Date.parse(data.my_drop_buff.expires_at) - Date.now()) / 1000));
      state.run.dropLuckBuffSec = remSec;
      state.run.dropLuckBuffPct = remSec > 0 ? Math.round((Number(data.my_drop_buff.bonus) || 0) * 100) : 0;
    } else {
      state.run.dropLuckBuffSec = 0;
      state.run.dropLuckBuffPct = 0;
    }

    // Track previous week's auto-settled rewards (Chef heartbeat settles them automatically)
    const rewards: typeof lastPreviousWeekSettledRewards = [];
    for (const prevRace of data.previous_week?.races ?? []) {
      if (prevRace.my_reward) {
        rewards.push({
          raceLabel: prevRace.label,
          rank: prevRace.my_reward.rank,
          cacheKeys: prevRace.my_reward.cache_keys ?? 0,
          buffBonus: prevRace.my_reward.buff_bonus ?? 0,
          buffHours: prevRace.my_reward.buff_hours ?? 0,
        });
      }
    }
    lastPreviousWeekSettledRewards = rewards;
    state.claimables.weeklyEarningsReadyCr = 0;
    lastStandingsSyncedAtMs = Date.now();
    return collectedIds;
  }

  async function refreshLeaderboardMetric(
    metric: string,
    period: 'all_time' | 'weekly' | 'daily' = 'all_time',
  ): Promise<boolean> {
    try {
      const rows = await http.request<ChefLeaderboardEntry[]>(
        `/leaderboard?metric=${encodeURIComponent(metric)}&period=${encodeURIComponent(period)}&limit=25`,
      );
      if (!Array.isArray(rows)) return false;
      const state = store.getState();
      const handleMap = { ...(state.livePlayerIdByHandle ?? {}) };
      const playerIds: string[] = [];
      const mapped = rows.map((r) => {
        const handle = r.username && r.username.trim() ? `@${r.username.trim()}` : `@Hunter_${r.player_id.slice(0, 6)}`;
        handleMap[handle] = r.player_id;
        playerIds.push(r.player_id);
        return {
          rank: r.rank,
          playerId: r.player_id,
          handle,
          value: Number(r.value) || 0,
          previousValue: r.previous_value ?? null,
          trend: Number(r.trend) || 0,
        };
      });
      state.liveLeaderboards = { ...(state.liveLeaderboards ?? {}), [metric]: mapped };
      state.livePlayerIdByHandle = handleMap;
      await fetchHunterLooks(playerIds);
      store.notifyExternalHydration();
      return true;
    } catch {
      return false;
    }
  }

  async function refreshStandingsFromServer(): Promise<boolean> {
    try {
      const [weeklyRes, levelRes, killsRes, masteryRes] = await Promise.all([
        http.request<ChefWeeklyLeaderboardsResponse>('/leaderboard/weekly').catch(() => null),
        http.request<ChefLeaderboardEntry[]>('/leaderboard?metric=level&period=all_time&limit=25').catch(() => null),
        http.request<ChefLeaderboardEntry[]>('/leaderboard?metric=total_kills&period=all_time&limit=25').catch(() => null),
        http.request<ChefMasterySummaryRow[]>('/mastery/summary').catch(() => null),
      ]);
      const lookIds: string[] = [];
      if (weeklyRes) lookIds.push(...applyWeeklyLeaderboards(weeklyRes));
      if (masteryRes) applyMasterySummary(masteryRes);

      const state = store.getState();
      const handleMap = { ...(state.livePlayerIdByHandle ?? {}) };
      const nextBoards = { ...(state.liveLeaderboards ?? {}) };
      for (const [metricKey, rows] of [
        ['level', levelRes],
        ['total_kills', killsRes],
      ] as const) {
        if (!Array.isArray(rows)) continue;
        nextBoards[metricKey] = rows.map((r) => {
          const handle = r.username && r.username.trim() ? `@${r.username.trim()}` : `@Hunter_${r.player_id.slice(0, 6)}`;
          handleMap[handle] = r.player_id;
          lookIds.push(r.player_id);
          return {
            rank: r.rank,
            playerId: r.player_id,
            handle,
            value: Number(r.value) || 0,
            previousValue: r.previous_value ?? null,
            trend: Number(r.trend) || 0,
          };
        });
      }
      state.liveLeaderboards = nextBoards;
      state.livePlayerIdByHandle = handleMap;
      if (lookIds.length > 0) await fetchHunterLooks(lookIds);
      lastStandingsSyncedAtMs = Date.now();
      store.notifyExternalHydration();
      return Boolean(weeklyRes || levelRes || killsRes || masteryRes);
    } catch {
      return false;
    }
  }

  async function syncPushRegistration(enabled: boolean): Promise<void> {
    if (!session.getAccessTokenSync()) return;
    if (!enabled) {
      if (registeredPushToken) {
        const token = registeredPushToken;
        registeredPushToken = null;
        await http.request('/push/disable', { method: 'POST', body: { token } }).catch(() => {});
      }
      return;
    }
    // On native Capacitor, obtain the device push token if PushNotifications is available.
    if (Capacitor.isNativePlatform()) {
      try {
        const { PushNotifications } = await import('@capacitor/push-notifications');
        const perm = await PushNotifications.requestPermissions();
        if (perm.receive === 'granted') {
          await PushNotifications.register();
          const token = await new Promise<string | null>((resolve) => {
            const timer = setTimeout(() => resolve(null), 5000);
            PushNotifications.addListener('registration', (t) => {
              clearTimeout(timer);
              resolve(t.value);
            });
            PushNotifications.addListener('registrationError', () => {
              clearTimeout(timer);
              resolve(null);
            });
          });
          if (token) {
            registeredPushToken = token;
            await http.request('/push/register', {
              method: 'POST',
              body: {
                token,
                platform: Capacitor.getPlatform(),
                app_version: APP_VERSION,
              },
            });
          }
        }
      } catch {
        // Push plugin unavailable or user denied; preference remains saved in snapshot.
      }
    } else if (registeredPushToken) {
      await http
        .request('/push/register', {
          method: 'POST',
          body: {
            token: registeredPushToken,
            platform: 'web',
            app_version: APP_VERSION,
          },
        })
        .catch(() => {});
    }
  }

  async function hydrateFromChef(): Promise<void> {
    const activeSession = session.getSessionSync() ?? (await session.loadStoredSession());
    if (!activeSession) return;

    // 1. Read profile first to check initial_bundle_claimed; if unclaimed, grant initial bundle.
    let profile = await http.request<ChefProfileRow>('/profile/me');
    const claimedFlag = profile?.boss_state?.initial_bundle_claimed;
    if (claimedFlag !== true && claimedFlag !== 'true') {
      await ensureInitialBundle(activeSession.account.id, profile);
      profile = await http.request<ChefProfileRow>('/profile/me');
    } else {
      initialBundleSettledForAccount = activeSession.account.id;
    }

    // 2. Parallel canonical reads: runtime items, active activity, display snapshot, auto-salvage, activity log,
    //    action skill, cache rank, research, endless, world boss, workshop, extraction, dispatch,
    //    login streak, contracts, collections, profile stats, cosmetics, mastery summary, weekly leaderboards.
    const [
      items,
      activity,
      snapshot,
      autoSalvageRes,
      activityLogPage,
      actionSkillRes,
      cacheRankRes,
      researchRes,
      endlessRes,
      worldBossRes,
      workshopRes,
      extractionRes,
      dispatchRes,
      loginStreakRes,
      contractsRes,
      milestonesRes,
      collectionsRes,
      profileStatsRes,
      cosmeticsRes,
      masteryRes,
      weeklyBoardsRes,
    ] = await Promise.all([
      http.request<ChefItemRow[]>('/runtime/items').catch(() => [] as ChefItemRow[]),
      http.request<ChefActivityRow | null>('/activity/me').catch(() => null),
      http.request<ChefSnapshotPayload | null>('/runtime/snapshot').catch(() => null),
      http.request<ChefAutoSalvageResponse>('/profile/auto-salvage').catch(() => null),
      http.request<ChefActivityLogPage>('/activity-log/me?limit=40').catch(() => null),
      http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null),
      http.request<ChefCacheRankResponse>('/cache-rank/me').catch(() => null),
      http.request<ChefResearchResponse>('/research/me').catch(() => null),
      http.request<ChefEndlessMeResponse>('/endless/me').catch(() => null),
      http.request<ChefWorldBossCurrentResponse>('/world-boss/current').catch(() => null),
      http.request<ChefWorkshopStateResponse>('/workshop/me').catch(() => null),
      http.request<ChefExtractionStateResponse>('/extraction/state').catch(() => null),
      http.request<ChefDispatchResponse>('/dispatch/me').catch(() => null),
      http.request<ChefLoginStreakResponse>('/login-streak/me').catch(() => null),
      http.request<ChefContractsResponse>('/contracts/me').catch(() => null),
      http.request<ChefMilestonesResponse>('/milestones/me').catch(() => null),
      http.request<ChefCollectionsResponse>('/collections/me').catch(() => null),
      http.request<ChefProfileStatsResponse>('/profile/stats').catch(() => null),
      http.request<ChefCosmeticsMeResponse>('/cosmetics/me').catch(() => null),
      http.request<ChefMasterySummaryRow[]>('/mastery/summary').catch(() => null),
      http.request<ChefWeeklyLeaderboardsResponse>('/leaderboard/weekly').catch(() => null),
    ]);

    const state = store.getState();

    // 3. Hydrate Account (canonical from session + /api/profile/me)
    const acct = activeSession.account;
    state.account.id = acct.id;
    state.account.email = acct.email ?? profile.email ?? null;
    state.account.isGuest = acct.isGuest;
    state.account.authProvider = acct.isGuest
      ? 'guest'
      : profile.auth_provider === 'crazygames'
        ? 'crazygames'
        : profile.auth_provider === 'google'
          ? 'google'
          : profile.auth_provider === 'apple'
            ? 'apple'
            : profile.account_type === 'apple'
              ? 'apple'
              : profile.account_type === 'google'
                ? 'google'
                : 'email';
    state.account.portalDisplayName = profile.provider_display_name ?? null;
    state.account.portalAvatarUrl = profile.provider_avatar_url ?? null;
    state.account.handle =
      profile.username && profile.username.trim().length > 0
        ? profile.username.trim()
        : `Guest_${acct.id.slice(0, 6)}`;
    state.account.level = Math.max(1, Number(profile.player_level ?? 1) || 1);
    state.account.xp = Math.max(0, Number(profile.player_xp ?? 0) || 0);
    state.account.xpToNext = xpToNextLevel(state.account.level);
    state.account.started = true;
    if (isHunterId(profile.active_hunter_id)) {
      state.activeHunterId = profile.active_hunter_id;
      state.account.starterHunterPicked = true;
    }

    // 4. Hydrate Wallet, Materials, Essences, Consumables, Watermark & Death State (canonical from /api/profile/me)
    applyProfileSnapshot(profile);
    if (profile.roaming_consumable_state && typeof profile.roaming_consumable_state === 'object') {
      lastRoamingConsumableState = profile.roaming_consumable_state;
    }

    // 4b. Restore client-only junk tags & presets from display snapshot before mapping items
    junkItemIds.clear();
    if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
      if (Array.isArray(snapshot.wlJunkIds)) {
        for (const id of snapshot.wlJunkIds) {
          if (typeof id === 'string' && id) junkItemIds.add(id);
        }
      }
      if (consumableBatches.length === 0 && Array.isArray(snapshot.wlConsumableBatches)) {
        consumableBatches = snapshot.wlConsumableBatches
          .filter((b): b is ChefConsumableBatch => Boolean(b && typeof b.id === 'string' && typeof b.consumable_type === 'string' && (b.quantity ?? 0) > 0))
          .map((b) => ({ ...b }));
      }
      if (snapshot.wlPresets && typeof snapshot.wlPresets === 'object') {
        for (const hid of HUNTER_IDS) {
          const list = snapshot.wlPresets[hid];
          if (Array.isArray(list) && list.length > 0 && state.hunters[hid]) {
            state.hunters[hid].presets = list.slice(0, 5).map((p, idx) => ({
              id: typeof p.id === 'string' && p.id ? p.id : `pre_${idx + 1}`,
              name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 20) : `Preset ${idx + 1}`,
              slots: p.slots && typeof p.slots === 'object' ? { ...p.slots } : {},
            }));
          }
        }
      }
    }

    // 5. Hydrate Vehicles & Gear Inventory (canonical from /api/runtime/items)
    applyItemsList(Array.isArray(items) ? items : []);

    // 5b. Hydrate Slice 4, 5, 6 & 7 views: Action Skill, Cache Rank, Research, Endless, World Boss, Workshop, Extraction, Dispatch, Market, Boards, Standing
    if (actionSkillRes?.actionSkill) applyActionSkillView(actionSkillRes.actionSkill);
    if (cacheRankRes?.cacheRank) applyCacheRankView(cacheRankRes.cacheRank);
    if (researchRes?.research) applyResearchView(researchRes.research);
    if (endlessRes) applyEndlessMeView(endlessRes);
    if (worldBossRes?.cycle) applyWorldBossCurrent(worldBossRes);
    if (workshopRes) applyWorkshopView(workshopRes);
    if (extractionRes) applyExtractionView(extractionRes);
    if (dispatchRes?.dispatch) applyDispatchView(dispatchRes.dispatch);
    // Hydrate real Chef market listings, price stats, service boards, and manufacturer standing
    // so guests and verified players always see real server data (never mock listings).
    await refreshMarketAndBoardsFromServer().catch(() => false);

    // 6. Hydrate Active Activity (from /api/activity/me)
    if (activity && activity.active_action) {
      const mode = mapChefActivityToMode(activity.active_action);
      state.run.activeMode = mode;
      state.run.running = Boolean(mode);
      if (mode) state.run.viewMode = mode;
      if (activity.active_action === 'roaming_loot' && typeof activity.target_id === 'string' && activity.target_id) {
        state.run.roamAreaId = activity.target_id;
        roamingActivityConfirmed = true;
        lastTickWallMs = Date.now();
        pendingServerTicks = 0;
        resetRoamingDisplay();
      } else {
        roamingActivityConfirmed = false;
      }
    } else {
      state.run.activeMode = null;
      state.run.running = false;
      roamingActivityConfirmed = false;
    }

    // 6b. Hydrate Activity Log (from GET /api/activity-log/me)
    if (activityLogPage && Array.isArray(activityLogPage.records)) {
      const mappedLogs = activityLogPage.records
        .map((rec, idx) => mapChefActivityRecord(rec, idx))
        .filter((e): e is ActivityLogEntry => e !== null);
      state.activityLog = mappedLogs.slice(0, 100);
      lastActivityLogRefreshMs = Date.now();
    }

    // 7. Hydrate Display-Only Preferences (from /api/runtime/snapshot + /api/profile/auto-salvage)
    // Runtime snapshot is strictly display/UI prefs — never economy authority.
    if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)) {
      lastSnapshotObject = snapshot;
      const wlPrefs = snapshot.wlPrefs;
      if (wlPrefs && typeof wlPrefs === 'object') {
        const safePatch: Partial<GameState['settings']> = {};
        if (typeof wlPrefs.soundEnabled === 'boolean') safePatch.soundEnabled = wlPrefs.soundEnabled;
        if (typeof wlPrefs.musicEnabled === 'boolean') safePatch.musicEnabled = wlPrefs.musicEnabled;
        if (typeof wlPrefs.masterVolume === 'number') safePatch.masterVolume = wlPrefs.masterVolume;
        if (typeof wlPrefs.muted === 'boolean') safePatch.muted = wlPrefs.muted;
        if (typeof wlPrefs.compactInventory === 'boolean') safePatch.compactInventory = wlPrefs.compactInventory;
        if (typeof wlPrefs.reducedMotion === 'boolean') safePatch.reducedMotion = wlPrefs.reducedMotion;
        if (typeof wlPrefs.pushDispatchReady === 'boolean') safePatch.pushDispatchReady = wlPrefs.pushDispatchReady;
        if (typeof wlPrefs.pushCraftReady === 'boolean') safePatch.pushCraftReady = wlPrefs.pushCraftReady;
        if (typeof wlPrefs.pushWeeklyReset === 'boolean') safePatch.pushWeeklyReset = wlPrefs.pushWeeklyReset;
        if (typeof wlPrefs.pushLowFuelCondition === 'boolean') safePatch.pushLowFuelCondition = wlPrefs.pushLowFuelCondition;
        if (typeof wlPrefs.notificationsEnabled === 'boolean') safePatch.notificationsEnabled = wlPrefs.notificationsEnabled;
        if (wlPrefs.uiDensity === 'compact' || wlPrefs.uiDensity === 'comfortable') safePatch.uiDensity = wlPrefs.uiDensity;
        if (typeof wlPrefs.tourCompleted === 'boolean') safePatch.tourCompleted = wlPrefs.tourCompleted;
        state.settings = { ...state.settings, ...safePatch };
      }
    }

    if (typeof profile.offline_cap_hours === 'number' || profile.offline_cap_hours === null) {
      state.settings.offlineCapHours = profile.offline_cap_hours;
    }

    if (autoSalvageRes?.ok && autoSalvageRes.autoSalvage) {
      const rule = autoSalvageRes.autoSalvage;
      state.settings.autoSalvageBelow =
        rule.enabled === false ? 'none' : fromChefRarity(rule.maxRarity ?? 'Common');
    }

    // 8. Hydrate Slice 8 domain reads (login streak, contracts, milestones, collections, profile stats, cosmetics, mastery, weekly standings)
    if (loginStreakRes?.loginStreak) applyLoginStreakView(loginStreakRes.loginStreak);
    if (contractsRes?.contracts) applyContractsBoard(contractsRes.contracts);
    if (milestonesRes) applyMilestonesView(milestonesRes);
    if (collectionsRes) applyCollectionsData(collectionsRes);
    if (profileStatsRes) applyProfileStats(profileStatsRes);
    if (masteryRes) applyMasterySummary(masteryRes);
    if (weeklyBoardsRes) {
      const lookIds = applyWeeklyLeaderboards(weeklyBoardsRes);
      if (lookIds.length > 0) void fetchHunterLooks(lookIds);
    }
    // cosmeticsRes (/api/cosmetics/me) is read-only server state; 12 milestone whole skins stay device-local (OD-11).
    void cosmeticsRes;

    restoreVitals(profile);

    // 8. Offline Hold-and-Claim settlement on boot (POST /api/settle-offline)
    // Computes away time server-side; roaming rewards are HELD unpaid until claimOfflineRecap() calls POST /api/claim-offline.
    try {
      const settle = await http.request<ChefSettleOfflineResponse>('/settle-offline', {
        method: 'POST',
        body: {
          playerId: acct.id,
          settlementNonce: makeNonce('settle-offline'),
        },
      });
      if (settle?.profile) {
        applyProfileSnapshot(settle.profile);
      }
      const endTick = toFiniteNum(settle?.endTick);
      if (endTick !== null && endTick > lastClaimedTick) {
        lastClaimedTick = Math.floor(endTick);
      }
      if (settle?.settled && settle.held) {
        // Offline handoff clears the persisted foreground survival state.
        hasSurvival = false;
        recomputeVitals(state);
        const holdObj: ChefOfflineHold = settle.hold ?? {
          credits: settle.rewards?.creditsAwarded ?? 0,
          scrap: settle.rewards?.scrapAwarded ?? 0,
          xp: settle.rewards?.xpAwarded ?? 0,
          cache_keys: settle.rewards?.cacheKeysAwarded ?? 0,
          kills: settle.rewards?.killsRecorded ?? 0,
          ticks: settle.ticksSettled ?? settle.rewards?.ticks ?? 0,
          elapsed_ms: settle.elapsedMs ?? 0,
          area_id: settle.areaId ?? null,
          cap_reached: settle.capReached ?? false,
          cap_hours: settle.capHours ?? 0,
          item_count: Array.isArray(settle.items) ? settle.items.length : 0,
        };
        applyOfflineHold(holdObj, {
          capReached: settle.capReached,
          elapsedMs: settle.elapsedMs,
          itemCount: Array.isArray(settle.items) ? settle.items.length : undefined,
        });
        lastTickWallMs = Date.now();
        pendingServerTicks = 0;
      } else if (settle?.settled && settle.crafting && (settle.crafting.advancedMs ?? 0) > 0) {
        state.claimables.offlineRecap = {
          awayMinutes: Math.max(1, Math.round((settle.crafting.advancedMs ?? 0) / 60_000)),
          activityKind: 'crafting',
          credits: 0,
          scrap: 0,
          xp: Math.max(0, settle.crafting.xpAwarded ?? 0),
          itemsFound: Math.max(0, settle.crafting.jobsCompleted ?? 0),
        };
        offlineHoldIsRoam = false;
      } else if (settle?.settled && settle.extraction && (settle.extraction.advancedMs ?? 0) > 0) {
        state.claimables.offlineRecap = {
          awayMinutes: Math.max(1, Math.round((settle.extraction.advancedMs ?? 0) / 60_000)),
          activityKind: 'extraction',
          credits: 0,
          scrap: 0,
          xp: Math.max(0, settle.extraction.xpAwarded ?? 0),
          itemsFound: Math.max(0, settle.extraction.passesCompleted ?? 0),
        };
        offlineHoldIsRoam = false;
      }
    } catch (err) {
      console.warn('[liveAdapter] boot settle-offline failed:', err);
    }

    store.notifyExternalHydration();
  }

  function applyRoamingClaimResponse(res: ChefClaimResponse, sentTicks: number, sentTickCount: number): void {
    const state = store.getState();
    lastClaimedTick = Math.max(lastClaimedTick, sentTickCount);
    pendingServerTicks = Math.max(0, pendingServerTicks - sentTicks);
    consecutiveClaimFailures = 0;
    state.run.syncStalled = false;

    if (res.profile) {
      applyProfileSnapshot(res.profile);
    }
    if (res.roamingConsumableState && typeof res.roamingConsumableState === 'object') {
      lastRoamingConsumableState = res.roamingConsumableState;
    }

    const ticks = res.combatTicks ?? [];
    if (res.killCycle) {
      const previousKills = lastKillCycle?.monstersKilledCount ?? 0;
      lastKillCycle = res.killCycle;
      showRoamingTarget(state.run, lastKillCycle);
      recordCombatTicks(state, ticks, Date.now(), CHEF_SERVER_TICK_MS);
      // Older servers only return the settled target. A reward roll alone
      // never proves that target died.
      if (!res.survival?.isDead) {
        roamingPlayback.start(state.run, ticks);
        if (!ticks.length && lastKillCycle.monstersKilledCount > previousKills && state.run.viewMode === 'roam') {
          store.emitExternalFx({ kind: 'kill' });
        }
      } else {
        roamingPlayback.clear();
      }
    }

    if (res.survival) {
      const wasBroken = state.run.shieldBroken;
      recomputeVitals(state, res.survival);
      if (state.run.viewMode === 'roam' && wasBroken !== state.run.shieldBroken && state.run.maxShield > 0) {
        store.emitExternalFx({ kind: state.run.shieldBroken ? 'shieldBreak' : 'shieldRecharge' });
      }
      if (res.survival.isDead) {
        const parsedDeath = parseChefDeathState(res.death) ?? (
          res.survival.killedBy && res.survival.diedAt != null
            ? {
                monsterId: res.survival.killedBy.monsterId,
                monsterName: res.survival.killedBy.monsterName,
                areaId: res.survival.killedBy.areaId,
                diedAtMs: res.survival.diedAt,
                freeReadyAtMs: res.survival.diedAt + RESURRECTION_FREE_TIMER_MS,
              }
            : null
        );
        if (parsedDeath) applyDeathRecord(parsedDeath);
        store.emitExternalFx({ kind: 'death' });
      }
    } else if (res.death) {
      const parsedDeath = parseChefDeathState(res.death);
      if (parsedDeath) applyDeathRecord(parsedDeath);
    }

    // Sync vehicle fuel & condition outcome
    if (res.vehicle && res.vehicle.equipped && state.equippedVehicleId) {
      const fuelRem = toFiniteNum(res.vehicle.fuelUnitsRemaining);
      if (fuelRem !== null) {
        const fuel = Math.max(0, fuelRem);
        state.wallet.vehicleFuel = fuel;
        state.wallet.vehicleFuelMax = Math.max(state.wallet.vehicleFuelMax, fuel, 100);
        for (const v of state.vehicles) {
          v.fuel = fuel;
          v.maxFuel = state.wallet.vehicleFuelMax;
        }
      }
      const condCur = toFiniteNum(res.vehicle.conditionCurrent);
      const condMax = toFiniteNum(res.vehicle.conditionMax);
      if (condCur !== null && condMax !== null && condMax > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((condCur / condMax) * 100)));
        const veh = state.vehicles.find((v) => v.id === state.equippedVehicleId);
        if (veh) veh.condition = pct;
      }
    }

    // Sync server-authoritative active roaming buffs
    if (Array.isArray(res.activeBuffs)) {
      state.activeBuffs = res.activeBuffs
        .filter((b) => typeof b.consumableId === 'string' && b.consumableId)
        .map((b) => {
          const stk = state.stacks.find((s) => s.id === b.consumableId);
          return {
            id: b.consumableId!,
            name: stk?.name ?? b.consumableId!,
            effect: stk?.effect ?? 'Active roaming consumable',
            remainingSec: Math.max(
              1,
              Math.round((toFiniteNum(b.remainingMs) ?? (toFiniteNum(b.remainingTicks) ?? 1) * CHEF_SERVER_TICK_MS) / 1000),
            ),
          };
        });
    }

    // Sync rewards toast & batch receipt
    const rw = res.rewards;
    const cr = Math.max(0, Math.round(toFiniteNum(rw?.creditsAwarded) ?? 0));
    const sc = Math.max(0, Math.round(toFiniteNum(rw?.scrapAwarded) ?? 0));
    const xp = Math.max(0, Math.round(toFiniteNum(rw?.xpAwarded) ?? 0));
    const kills = Math.max(0, Math.round(toFiniteNum(rw?.killsRecorded) ?? 0));
    // The profile ledger counts reward kills separately from target damage.
    if (kills > 0) {
      state.run.kills += kills;
      state.lifetime.totalKills += kills;
    }
    if (cr > 0 || sc > 0 || xp > 0) {
      state.run.tickGainToast = { cr, scrap: sc, xp, ts: Date.now() };
      state.lifetime.creditsEarned += cr;
    }
    state.run.lastBatchSync = {
      ticks: rw?.ticks ?? sentTicks,
      damage: ticks.flatMap((tick) => tick.hits).reduce((sum, hit) => sum + hit.damage, 0),
      kills,
      cr,
      scrap: sc,
      xp,
      syncedAt: Date.now(),
      source: 'remote-http',
    };
    state.run.lastTickSyncedAt = Date.now();
    state.run.serverSyncProgressSec = 0;

    // Sync dropped items (refreshing /api/runtime/items so DB UUIDs & rows are authoritative)
    if (Array.isArray(res.items) && res.items.length > 0) {
      for (const rawItem of res.items) {
        const rarity = typeof rawItem.rarity === 'string' ? fromChefRarity(rawItem.rarity) : 'common';
        store.emitExternalFx({ kind: 'loot', rarity });
      }
      void refreshItemsFromServer(res.items).catch(() => {});
    }

    // Feed real server events into activityLog
    if (Array.isArray(res.feedEvents) && res.feedEvents.length > 0) {
      prependFeedEvents(res.feedEvents);
    }

    store.notifyExternalHydration();
    void refreshActivityLogFromServer(false);
  }

  async function flushRoamingClaim(): Promise<void> {
    if (claimInFlight) return;
    const activeSession = session.getSessionSync();
    const state = store.getState();
    if (!activeSession || !roamingActivityConfirmed || state.run.activeMode !== 'roam' || !state.run.running || serverDeathRecord) {
      return;
    }
    const ticks = Math.min(CHEF_MAX_CLAIM_TICKS, Math.max(1, pendingServerTicks));
    const tickCount = lastClaimedTick + ticks;
    const generation = roamGeneration;
    const payload = {
      playerId: activeSession.account.id,
      areaId: state.run.roamAreaId,
      ticks,
      tickCount,
      playerLevel: state.account.level,
      ...(lastKillCycle ? { killCycle: lastKillCycle } : {}),
      ...(lastRoamingConsumableState ? { roamingConsumableState: lastRoamingConsumableState } : {}),
    };

    claimInFlight = true;
    try {
      const attemptSend = async (): Promise<ChefClaimResponse> =>
        http.request<ChefClaimResponse>('/claim', {
          method: 'POST',
          body: payload,
        });

      let res: ChefClaimResponse;
      try {
        res = await attemptSend();
      } catch (firstErr) {
        // Handle 409/429 immediately without blind retry; retry once on transient network/5xx
        if (firstErr instanceof ApiError && (firstErr.status === 409 || firstErr.status === 429 || firstErr.status === 400 || firstErr.status === 401 || firstErr.status === 403)) {
          throw firstErr;
        }
        // Safe single retry with identical tickCount (server 409 watermark guard prevents double-pay)
        res = await attemptSend();
      }
      if (state !== store.getState()) return;
      if (generation !== roamGeneration || state.run.activeMode !== 'roam' || !state.run.running) {
        // A settled prior action still advances the account, never the new target or its clock.
        lastClaimedTick = Math.max(lastClaimedTick, tickCount);
        await refreshProfileAndItems();
        return;
      }
      applyRoamingClaimResponse(res, ticks, tickCount);
    } catch (err) {
      if (generation !== roamGeneration || state !== store.getState()) return;
      if (err instanceof ApiError) {
        // 409 watermark recovery (ARCHITECTURE.md §1 & WIREUP.md §4.2)
        if (err.status === 409 && err.code === 'tick_count already claimed') {
          const serverWatermark = toFiniteNum(err.body?.lastClaimedTick);
          if (serverWatermark !== null) {
            if (serverWatermark >= tickCount) {
              // We missed the outcome. Never carry an older, already-hit target forward.
              resetRoamingDisplay();
            }
            if (serverWatermark === tickCount) {
              // Prior attempt landed and only its response was lost — adopt watermark & re-sync
              lastClaimedTick = serverWatermark;
              pendingServerTicks = Math.max(0, pendingServerTicks - ticks);
              consecutiveClaimFailures = 0;
              await refreshProfileAndItems();
            } else if (serverWatermark > tickCount) {
              // Offline settle or another session advanced watermark ahead of us — rebase
              lastClaimedTick = serverWatermark;
              pendingServerTicks = 0;
              consecutiveClaimFailures += 1;
              await refreshProfileAndItems();
            } else {
              lastClaimedTick = Math.max(lastClaimedTick, serverWatermark);
              consecutiveClaimFailures += 1;
            }
          }
          return;
        }
        if (err.status === 409 && (err.code === 'not_roaming' || err.code === 'area_mismatch')) {
          roamingActivityConfirmed = false;
          try {
            const act = await http.request<ChefActivityRow | null>('/activity/me');
            if (generation !== roamGeneration || state !== store.getState()) return;
            if (act?.active_action === 'roaming_loot' && act.target_id) {
              state.run.roamAreaId = act.target_id;
              roamingActivityConfirmed = true;
              resetRoamingDisplay();
              pendingServerTicks = 0;
              lastTickWallMs = Date.now();
            } else {
              state.run.running = false;
              state.run.activeMode = mapChefActivityToMode(act?.active_action);
            }
            store.notifyExternalHydration();
          } catch {
            state.run.running = false;
            store.notifyExternalHydration();
          }
          return;
        }
        if (err.status === 429 || err.code === 'claim_rate_limited') {
          consecutiveClaimFailures += 1;
          claimBackoffUntilMs = Date.now() + CHEF_SERVER_TICK_MS * 2;
          return;
        }
      }
      consecutiveClaimFailures += 1;
      claimBackoffUntilMs = Date.now() + Math.min(15_000, CHEF_SERVER_TICK_MS * Math.max(1, consecutiveClaimFailures));
    } finally {
      claimInFlight = false;
      if (generation === roamGeneration && consecutiveClaimFailures >= 2 && !state.run.syncStalled) {
        state.run.syncStalled = true;
        store.notifyExternalHydration();
      }
    }
  }

  // ---- Slice 1 Wired Methods ----

  const liveService: LiveGameServiceHandle = {
    http,
    session,
    hydrateFromChef,

    async restoreSession(): Promise<boolean> {
      let stored = await session.loadStoredSession();
      if (!stored) return false;
      if (Date.parse(stored.refreshExpiresAt) <= Date.now()) {
        stored = await session.refreshSession();
        if (!stored) return false;
      }
      try {
        await hydrateFromChef();
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await session.setSession(null);
          return false;
        }
        console.warn('[liveAdapter] boot hydration failed:', err);
        return false;
      }
    },

    async startSession(hunterId?: HunterId, deferredPick = false): Promise<ActionResult> {
      try {
        let active = await session.loadStoredSession();
        if (!active) {
          const guestBody = await http.request<ChefSession>('/auth/guest', {
            method: 'POST',
            auth: false,
          });
          await session.setSession(guestBody);
          active = guestBody;
        }
        if (hunterId && store.getState().hunters[hunterId]) {
          store.getState().activeHunterId = hunterId;
        }
        store.getState().account.starterHunterPicked = !deferredPick;
        await hydrateFromChef();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not start a session right now. Please try again.'),
        };
      }
    },

    async linkAccount(
      handle: string,
      provider: 'google' | 'apple' | 'register' | 'crazygames',
      credentials?: { idToken?: string; email?: string; password?: string; cgToken?: string },
    ): Promise<ActionResult> {
      try {
        await session.loadStoredSession();
        const hasSession = Boolean(session.getAccessTokenSync());
        let authBody: ChefSession;

        if (provider === 'register') {
          const email = credentials?.email?.trim() ?? '';
          const password = credentials?.password ?? '';
          if (!email || !password) {
            return { ok: false, message: 'Enter an email and password to create your account.' };
          }
          // With a live guest session, Bearer rides along and upgrades in place.
          authBody = await http.request<ChefSession>('/auth/register', {
            method: 'POST',
            auth: hasSession,
            body: { email, password },
          });
        } else if (provider === 'crazygames') {
          const cgToken = credentials?.cgToken?.trim();
          if (!cgToken) {
            return { ok: false, message: 'CrazyGames sign-in did not complete. Try again.' };
          }
          try {
            authBody = await http.request<ChefSession>('/auth/crazygames', {
              method: 'POST',
              auth: hasSession,
              body: { token: cgToken },
            });
          } catch (err) {
            // PLAN 4.7 shared-device case: the stored session belongs to a
            // different non-guest account than the portal user at this
            // device (the server's A-12 conflict). The portal identity is
            // authoritative in this flavour, so retry once WITHOUT the
            // stored session — the server issues the token account's
            // session and setSession below replaces the stored one.
            if (hasSession && err instanceof ApiError && err.status === 409) {
              authBody = await http.request<ChefSession>('/auth/crazygames', {
                method: 'POST',
                auth: false,
                body: { token: cgToken },
              });
            } else {
              throw err;
            }
          }
        } else {
          let idToken = credentials?.idToken?.trim();
          if (!idToken) {
            try {
              idToken = await acquireNativeOAuthIdToken(provider);
            } catch (nativeErr) {
              const safeMsg =
                nativeErr instanceof Error &&
                (nativeErr.message.includes('only available') || nativeErr.message.includes('not configured'))
                  ? nativeErr.message
                  : provider === 'google'
                    ? 'Google sign-in did not complete. Try again.'
                    : 'Apple sign-in did not complete. Try again.';
              return { ok: false, message: safeMsg };
            }
          }
          const endpoint = provider === 'google' ? '/auth/google' : '/auth/apple';
          authBody = await http.request<ChefSession>(endpoint, {
            method: 'POST',
            auth: hasSession,
            body: { idToken },
          });
        }

        await session.setSession(authBody);

        if (provider === 'register' && handle.trim().length >= 3) {
          try {
            await http.request('/profile/set-username', {
              method: 'POST',
              body: { username: handle.trim() },
            });
          } catch {
            // Non-fatal: player can rename later via setUsername
          }
        }

        await hydrateFromChef();
        const label =
          provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : provider === 'crazygames' ? 'CrazyGames' : 'Email';
        return { ok: true, message: `Account linked via ${label}.` };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not link your account right now. Try again.'),
        };
      }
    },

    async setUsername(handle: string): Promise<ActionResult> {
      const trimmed = handle.trim();
      if (trimmed.length < 3 || trimmed.length > 16) {
        return { ok: false, message: 'Username must be 3–16 characters (letters, numbers, underscore).' };
      }
      try {
        const res = await http.request<{ ok: boolean; error?: string; username?: string }>(
          '/profile/set-username',
          {
            method: 'POST',
            body: { username: trimmed },
          },
        );
        if (!res?.ok) {
          return {
            ok: false,
            message: mapValidationDataError(res?.error, 'Could not update username. Try another.'),
          };
        }
        const confirmed = (res.username && res.username.trim()) || trimmed;
        store.getState().account.handle = confirmed;
        store.notifyExternalHydration();
        return { ok: true, message: `Handle updated: @${confirmed}` };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not update username. Try again.'),
        };
      }
    },

    async signOutToGuest(): Promise<ActionResult> {
      const refreshToken = session.getSessionSync()?.refreshToken;
      if (refreshToken) {
        try {
          await http.request('/auth/logout', {
            method: 'POST',
            auth: false,
            body: { refreshToken },
          });
        } catch (err) {
          console.warn('[liveAdapter] logout revoke failed; clearing local session anyway:', err);
        }
      }
      await session.setSession(null);
      initialBundleSettledForAccount = null;
      lastSnapshotObject = {};
      junkItemIds.clear();
      resetSlice3State();
      resetSlice4State();
      resetSlice5State();
      resetSlice6State();
      resetSlice7State();
      store.resetForFreshSession(true);

      try {
        const guestBody = await http.request<ChefSession>('/auth/guest', {
          method: 'POST',
          auth: false,
        });
        await session.setSession(guestBody);
        await hydrateFromChef();
        return { ok: true, message: 'Signed out to a fresh Guest session.' };
      } catch (err) {
        store.resetForFreshSession(false);
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Signed out, but could not start a new guest session.'),
        };
      }
    },

    async deleteAccountData(): Promise<ActionResult> {
      try {
        // Must NOT clear local session if the server request fails (Apple Guideline 5.1.1(v)).
        await http.request<{ ok: boolean }>('/account/delete', { method: 'POST' });
        await session.setSession(null);
        initialBundleSettledForAccount = null;
        lastSnapshotObject = {};
        junkItemIds.clear();
        resetSlice3State();
        resetSlice4State();
      resetSlice5State();
      resetSlice6State();
      resetSlice7State();
        store.resetForFreshSession(false);
        return { ok: true, message: 'Account data permanently deleted.' };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not delete account data. Try again.'),
        };
      }
    },

    async updateSettings(patch: Partial<GameState['settings']>): Promise<ActionResult> {
      store.updateLocalSettings(patch);

      if (!session.getAccessTokenSync()) {
        return { ok: true };
      }

      try {
        if (patch.autoSalvageBelow !== undefined) {
          const enabled = patch.autoSalvageBelow !== 'none';
          const maxRarity = enabled ? toChefRarity(patch.autoSalvageBelow as Rarity) : 'Common';
          const res = await http.request<ChefAutoSalvageResponse>('/profile/auto-salvage', {
            method: 'POST',
            body: {
              enabled,
              max_rarity: maxRarity,
              max_quality: 100,
              to_materials: false,
            },
          });
          if (!res?.ok) {
            return {
              ok: false,
              message: mapValidationDataError(res?.error, 'Could not save auto-salvage settings.'),
            };
          }
        }

        if (patch.offlineCapHours !== undefined) {
          const res = await http.request<{ ok: boolean; error?: string; offlineCapHours?: number | null }>(
            '/profile/offline-cap',
            {
              method: 'POST',
              body: { cap_hours: patch.offlineCapHours },
            },
          );
          if (!res?.ok) {
            return {
              ok: false,
              message: mapValidationDataError(res?.error, 'Could not save offline cap setting.'),
            };
          }
        }

        if (patch.notificationsEnabled !== undefined) {
          await syncPushRegistration(patch.notificationsEnabled);
        }

        // Persist display-only preferences to runtime snapshot (debounced, fire-and-forget).
        scheduleSnapshotSave();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not save settings. Try again.'),
        };
      }
    },

    // ---- Slice 2 Wired Methods: Gear, Loadout, Salvage, Reforge, Presets, Vehicles & Caches ----

    async equipItem(itemId: string, slotOverride?: GearSlot): Promise<ActionResult> {
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      if (!item) {
        await refreshItemsFromServer().catch(() => {});
        return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
      }
      const slotName = slotOverride ?? item.slot;
      try {
        const res = await http.request<ChefOpResponse>('/ops/equip-item', {
          method: 'POST',
          body: {
            nonce: makeNonce('equip'),
            item_id: itemId,
            slot_name: slotName,
          },
        });
        syncOpResult(res);
        return { ok: true, message: `Equipped ${item.name}` };
      } catch (err) {
        if (isNotFoundError(err)) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
        }
        return actionErrorResult(err, 'Could not equip that item. Try again.');
      }
    },

    async unequipSlot(slot: GearSlot): Promise<ActionResult> {
      try {
        const res = await http.request<ChefOpResponse>('/ops/unequip-slot', {
          method: 'POST',
          body: {
            nonce: makeNonce('unequip'),
            slot_name: slot,
          },
        });
        syncOpResult(res);
        return { ok: true, message: `Unequipped ${slot}` };
      } catch (err) {
        return actionErrorResult(err, 'Could not unequip that slot. Try again.');
      }
    },

    async toggleLockItem(itemId: string): Promise<ActionResult> {
      const state = store.getState();
      const gear = state.inventory.find((i) => i.id === itemId);
      if (!gear) {
        await refreshItemsFromServer().catch(() => {});
        return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
      }
      const nextLocked = !gear.locked;
      try {
        const res = await http.request<ChefOpResponse>('/ops/item-lock', {
          method: 'POST',
          body: {
            nonce: makeNonce('lock'),
            item_id: itemId,
            locked: nextLocked,
          },
        });
        syncOpResult(res);
        if (nextLocked) {
          junkItemIds.delete(itemId);
          scheduleSnapshotSave();
        }
        return { ok: true, message: nextLocked ? `Locked ${gear.name}` : `Unlocked ${gear.name}` };
      } catch (err) {
        if (isNotFoundError(err)) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
        }
        return actionErrorResult(err, 'Could not update item lock. Try again.');
      }
    },

    toggleJunkItem(itemId: string): ActionResult {
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      if (!item) return { ok: false, message: 'Item not found.' };
      if (item.locked) return { ok: false, message: 'Unlock this item before tagging it as Junk.' };
      const nextJunk = !item.junk;
      item.junk = nextJunk;
      if (nextJunk) junkItemIds.add(itemId);
      else junkItemIds.delete(itemId);
      scheduleSnapshotSave();
      store.notifyExternalHydration();
      return { ok: true, message: nextJunk ? `Tagged ${item.name} as Junk` : `Cleared Junk tag` };
    },

    async salvageItem(itemId: string): Promise<ActionResult> {
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      if (item?.locked) {
        return { ok: false, message: 'Unlock this item before salvaging it.' };
      }
      try {
        const res = await http.request<ChefOpResponse>('/ops/recycle-item', {
          method: 'POST',
          body: {
            nonce: makeNonce('recycle'),
            item_id: itemId,
          },
        });
        syncOpResult(res);
        const scrapAward = Math.max(0, Number(res.scrap_award ?? 0) || 0);
        const coresAward = Math.max(0, Number(res.cores_award ?? 0) || 0);
        const coreText = coresAward > 0 ? `, +${coresAward} Core${coresAward > 1 ? 's' : ''}` : '';
        return { ok: true, message: `Salvaged for +${scrapAward} Scrap${coreText}` };
      } catch (err) {
        if (isNotFoundError(err)) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
        }
        return actionErrorResult(err, 'Could not salvage that item. Try again.');
      }
    },

    async bulkSalvage(maxRarity: Rarity): Promise<ActionResult<{ count: number; scrap: number }>> {
      if (maxRarity === 'legendary') {
        return { ok: false, message: 'Legendaries must be salvaged individually.' };
      }
      try {
        const res = await http.request<ChefOpResponse>('/ops/recycle-batch', {
          method: 'POST',
          body: {
            nonce: makeNonce('recycle-batch'),
            max_rarity: toChefRarity(maxRarity),
          },
        });
        syncOpResult(res);
        const count = Math.max(0, Number(res.scrapped_count ?? 0) || 0);
        const scrap = Math.max(0, Number(res.scrap_award ?? 0) || 0);
        if (count === 0) {
          return { ok: false, message: `No unlocked, unequipped ${maxRarity} or lower items to salvage.` };
        }
        return {
          ok: true,
          message: `Salvaged ${count} item${count > 1 ? 's' : ''} (+${scrap} Scrap)`,
          data: { count, scrap },
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not complete bulk salvage. Try again.');
      }
    },

    async salvageAllJunk(): Promise<ActionResult<{ count: number; scrap: number }>> {
      const state = store.getState();
      const equippedIds = new Set(
        Object.values(state.hunters[state.activeHunterId].loadout).filter((id): id is string => Boolean(id)),
      );
      const targets = state.inventory.filter((i) => i.junk && !i.locked && !i.inService && !equippedIds.has(i.id));
      if (targets.length === 0) {
        return { ok: false, message: 'No unlocked junk items to salvage.' };
      }
      let count = 0;
      let scrap = 0;
      let lastErr: unknown = null;
      for (const item of targets) {
        try {
          const res = await http.request<ChefOpResponse>('/ops/recycle-item', {
            method: 'POST',
            body: {
              nonce: makeNonce('recycle-junk'),
              item_id: item.id,
            },
          });
          syncOpResult(res);
          junkItemIds.delete(item.id);
          count += 1;
          scrap += Math.max(0, Number(res.scrap_award ?? 0) || 0);
        } catch (err) {
          lastErr = err;
          if (isNotFoundError(err)) {
            junkItemIds.delete(item.id);
            continue;
          }
          break;
        }
      }
      scheduleSnapshotSave();
      if (count === 0 && lastErr) {
        return actionErrorResult(lastErr, 'Could not salvage junk items. Try again.');
      }
      return {
        ok: true,
        message: `Salvaged ${count} junk item${count > 1 ? 's' : ''} (+${scrap} Scrap)`,
        data: { count, scrap },
      };
    },

    async reforgeItem(itemId: string, affixId?: string): Promise<ActionResult<GearItem>> {
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      if (!item) {
        await refreshItemsFromServer().catch(() => {});
        return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
      }
      if (item.locked) {
        return { ok: false, message: 'Unlock this item before reforging it.' };
      }
      const equippedIds = new Set(
        Object.values(state.hunters[state.activeHunterId].loadout).filter((id): id is string => Boolean(id)),
      );
      if (equippedIds.has(item.id)) {
        return { ok: false, message: 'Unequip this item before reforging an affix.' };
      }
      const targetAffix =
        (affixId ? item.affixRolls?.find((a) => a.id === affixId) : undefined) ??
        item.affixRolls?.find((a) => a.reforgeable !== false);
      if (!targetAffix) {
        return { ok: false, message: 'This item has no reforgeable affixes.' };
      }
      try {
        const res = await http.request<ChefOpResponse>('/ops/reforge-item', {
          method: 'POST',
          body: {
            nonce: makeNonce('reforge'),
            item_id: itemId,
            affix_id: targetAffix.id,
          },
        });
        const updated = syncOpResult(res) ?? store.getState().inventory.find((i) => i.id === itemId);
        const newLabel = res.new_affix?.displayText ?? res.new_affix?.label;
        const scrapCharged = Math.max(0, Number(res.scrap_charged ?? 0) || 0);
        const coresCharged = Math.max(0, Number(res.cores_charged ?? 0) || 0);
        const costText = `-${scrapCharged} Scrap${coresCharged > 0 ? `, -${coresCharged} Core${coresCharged > 1 ? 's' : ''}` : ''}`;
        return {
          ok: true,
          message: newLabel ? `Reforged → ${newLabel} (${costText})` : `Reforged ${item.name} (${costText})`,
          data: updated,
        };
      } catch (err) {
        if (isNotFoundError(err)) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'That item is no longer in your inventory — your gear list has been refreshed.' };
        }
        return actionErrorResult(err, 'Could not reforge that affix. Try again.');
      }
    },

    savePreset(presetId: string): ActionResult {
      const res = store.savePreset(presetId);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },

    createPreset(name: string): ActionResult {
      const res = store.createPreset(name);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },

    renamePreset(presetId: string, name: string): ActionResult {
      const res = store.renamePreset(presetId, name);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },

    deletePreset(presetId: string): ActionResult {
      const res = store.deletePreset(presetId);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },

    async loadPreset(presetId: string): Promise<ActionResult> {
      const state = store.getState();
      const hunter = state.hunters[state.activeHunterId];
      const preset = hunter.presets.find((p) => p.id === presetId);
      if (!preset) return { ok: false, message: 'Preset not found.' };

      const slots: Record<string, string | null> = {};
      for (const slotName of CANONICAL_LOADOUT_SLOTS) {
        if (slotName === 'vehicle') {
          const vId = state.equippedVehicleId;
          slots.vehicle = vId && UUID_RE.test(vId) ? vId : null;
        } else {
          const id = preset.slots[slotName];
          slots[slotName] = typeof id === 'string' && UUID_RE.test(id) ? id : null;
        }
      }

      try {
        const res = await http.request<ChefOpResponse>('/ops/apply-build', {
          method: 'POST',
          body: {
            nonce: makeNonce('apply-build'),
            slots,
          },
        });
        syncOpResult(res);
        if (res.applied) {
          hunter.activePresetId = preset.id;
          store.notifyExternalHydration();
          return { ok: true, message: `Loaded preset "${preset.name}"` };
        }
        const attn = Math.max(0, Number(res.attention_count ?? 0) || 0);
        return {
          ok: true,
          message:
            attn > 0
              ? `Partially loaded "${preset.name}" (${attn} slot${attn > 1 ? 's' : ''} unavailable).`
              : `Loaded preset "${preset.name}"`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not apply saved build. Try again.');
      }
    },

    async equipVehicle(vehicleId: string | null): Promise<ActionResult> {
      try {
        const res = vehicleId
          ? await http.request<ChefOpResponse>('/ops/equip-item', {
              method: 'POST',
              body: {
                nonce: makeNonce('equip-veh'),
                item_id: vehicleId,
                slot_name: 'vehicle',
              },
            })
          : await http.request<ChefOpResponse>('/ops/unequip-slot', {
              method: 'POST',
              body: {
                nonce: makeNonce('unequip-veh'),
                slot_name: 'vehicle',
              },
            });
        syncOpResult(res);
        return { ok: true, message: vehicleId ? 'Vehicle deployed' : 'Traveling on foot' };
      } catch (err) {
        if (isNotFoundError(err)) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'That vehicle is no longer in your garage — your list has been refreshed.' };
        }
        return actionErrorResult(err, 'Could not update active vehicle. Try again.');
      }
    },

    async refuelVehicle(_vehicleId: string): Promise<ActionResult> {
      const state = store.getState();
      const genericCell = state.stacks.find((s) => s.id === 'GenericFuelCell' && s.qty >= 1);
      const craftedCell = state.stacks.find((s) => s.id === 'FuelCell' && s.qty >= 1);
      const itemKey = genericCell ? 'GenericFuelCell' : craftedCell ? 'FuelCell' : 'GenericFuelCell';
      try {
        const res = await http.request<ChefOpResponse>('/ops/refuel-vehicle', {
          method: 'POST',
          body: {
            nonce: makeNonce('refuel'),
            cells: 1,
            item_key: itemKey,
          },
        });
        syncOpResult(res);
        const added = Math.max(0, Number(res.fuel_units_added ?? 100) || 100);
        const tank = Math.max(0, Number(res.vehicle_fuel ?? store.getState().wallet.vehicleFuel) || 0);
        return { ok: true, message: `Loaded +${added}u into vehicle tank (${tank}u)` };
      } catch (err) {
        return actionErrorResult(err, 'Could not refuel vehicle. Buy Generic Fuel Cells at the Vendor first.');
      }
    },

    async crackCache(useAd: boolean, adUnitId?: string): Promise<ActionResult<GearItem[]>> {
      const payment: 'ad' | 'key' = useAd ? 'ad' : 'key';
      try {
        const res = await http.request<ChefOpResponse>('/ops/make-item', {
          method: 'POST',
          body: {
            nonce: makeNonce('make'),
            payment,
            ad_unit_id: useAd ? (adUnitId ?? null) : null,
          },
        });
        const granted = syncOpResult(res);
        if (useAd) {
          store.getState().market.adCacheReadyAt = Date.now() + 25_000;
          store.notifyExternalHydration();
        }
        if (!granted) {
          await refreshItemsFromServer().catch(() => {});
          return { ok: false, message: 'Cache opened, but the item could not be read. Gear refreshed.' };
        }
        return {
          ok: true,
          message: `Cracked CyberCache: ${granted.name}`,
          data: [granted],
        };
      } catch (err) {
        return actionErrorResult<GearItem[]>(
          err,
          useAd ? 'Could not claim ad cache right now. Try again.' : 'Could not crack CyberCache. Try again.',
        );
      }
    },

    async crackCacheBatch(count: number): Promise<ActionResult<GearItem[]>> {
      const total = Math.max(1, Math.min(10, Math.floor(count)));
      const granted: GearItem[] = [];
      let lastErr: unknown = null;
      for (let i = 0; i < total; i++) {
        try {
          const res = await http.request<ChefOpResponse>('/ops/make-item', {
            method: 'POST',
            body: {
              nonce: makeNonce('make-batch'),
              payment: 'key',
              ad_unit_id: null,
            },
          });
          const item = syncOpResult(res);
          if (item) granted.push(item);
        } catch (err) {
          lastErr = err;
          break;
        }
      }
      if (granted.length === 0) {
        return actionErrorResult<GearItem[]>(lastErr, 'Could not crack CyberCache batch. Check your Cache Keys.');
      }
      return {
        ok: true,
        message: `Cracked ${granted.length} CyberCache${granted.length > 1 ? 's' : ''}`,
        data: granted,
      };
    },

    // ---- Slice 3 Wired Methods: Roaming Loop, 3s Tick Claims, Death/Resurrect & Offline Hold-and-Claim ----

    getServerTickIntervalSec(): number {
      return CHEF_SERVER_TICK_SEC;
    },

    getResurrectFee(): number {
      if (serverDeathRecord && Date.now() >= serverDeathRecord.freeReadyAtMs) {
        return 0;
      }
      const areaId = serverDeathRecord?.areaId ?? store.getState().run.roamAreaId;
      return resurrectionCostForChefArea(areaId);
    },

    getBossEntryFee(bossId: string): number {
      const state = store.getState();
      const boss = BOSSES.find((b) => b.id === bossId) ?? BOSSES[0];
      const defeated = state.run.bossFirstClearedIds.includes(boss.id);
      if (!defeated) {
        return firstClearEntryFee(boss.entryFeeCr);
      }
      const today = utcDayKeyNow();
      if (bossVictoriesDayKey !== today) {
        bossVictoriesDayKey = today;
        bossVictoriesTodayByBoss = {};
        state.run.bossAttemptsToday = { day: today, counts: {} };
      }
      const victoriesToday = bossVictoriesTodayByBoss[boss.id] ?? 0;
      return escalatedBossFee(boss.rematchFeeCr, victoriesToday);
    },

    getEndlessEntryFee(): number {
      const state = store.getState();
      const today = utcDayKeyNow();
      if (endlessDayKey !== today) {
        endlessDayKey = today;
        endlessRunsStartedToday = 0;
      }
      const mult = Math.min(8, Math.pow(2, endlessRunsStartedToday));
      return Math.round(10 * Math.max(1, state.account.level) * mult);
    },

    selectBoss(bossId: string): ActionResult {
      const idx = BOSSES.findIndex((b) => b.id === bossId);
      if (idx < 0) return { ok: false, message: 'Unknown boss.' };
      const state = store.getState();
      const boss = BOSSES[idx];
      if (idx > state.run.unlockedBossIdx && !state.run.bossFirstClearedIds.includes(boss.id)) {
        return { ok: false, message: `${boss.name} is locked. Defeat the previous boss to unlock it.` };
      }
      state.run.preppedBossId = boss.id;
      state.run.viewMode = 'boss';
      store.notifyExternalHydration();
      return { ok: true, message: `Prepped: ${boss.name}` };
    },

    setRiskSetting(risk: RiskSetting): ActionResult {
      const state = store.getState();
      state.run.riskSetting = risk;
      store.notifyExternalHydration();
      return { ok: true, message: `Risk stance: ${risk}` };
    },

    async startMode(mode: ActivityMode): Promise<ActionResult> {
      if (mode === 'craft') {
        const state = store.getState();
        try {
          await http.request('/activity/set', {
            method: 'POST',
            body: {
              nonce: makeNonce('act-set'),
              activity_kind: 'crafting',
              target_type: 'workshop',
              target_id: 'bench_1',
              target_label: 'Workshop Bench',
            },
          });
          roamingActivityConfirmed = false;
          state.run.activeMode = 'craft';
          state.run.viewMode = 'craft';
          state.run.running = true;
          state.run.bossFightActive = false;
          lastActivityHeartbeatMs = Date.now();
          await refreshWorkshopFromServer(false);
          store.notifyExternalHydration();
          return { ok: true, message: 'Workshop Bench active' };
        } catch (err) {
          return actionErrorResult(err, 'Could not start Workshop Bench right now.');
        }
      }

      if (mode === 'extract') {
        const state = store.getState();
        const site = EXTRACT_SITES.find((s) => s.id === state.run.extractSiteId) ?? EXTRACT_SITES[0];
        const method: 'surface' | 'deep' = state.run.extractMethod === 'deep' ? 'deep' : 'surface';
        if (!site) return { ok: false, message: 'Select a valid extraction area first.' };
        try {
          await http.request('/activity/set', {
            method: 'POST',
            body: {
              nonce: makeNonce('act-set'),
              activity_kind: 'extraction',
              target_type: 'area',
              target_id: site.id,
              target_label: site.name,
              activity_payload: { method },
            },
          });
          roamingActivityConfirmed = false;
          state.run.extractSiteId = site.id;
          state.run.extractMethod = method;
          state.run.activeMode = 'extract';
          state.run.viewMode = 'extract';
          state.run.running = true;
          state.run.bossFightActive = false;
          lastActivityHeartbeatMs = Date.now();
          await refreshExtractionFromServer(false);
          store.notifyExternalHydration();
          return { ok: true, message: `Extracting in ${site.name} (${method === 'deep' ? 'Deep Delve' : 'Surface'})` };
        } catch (err) {
          return actionErrorResult(err, 'Could not start extraction right now.');
        }
      }

      if (mode === 'boss') {
        if (bossAttemptInFlight) {
          return { ok: false, message: 'Boss attempt already in flight.' };
        }
        const activeSession = session.getSessionSync();
        if (!activeSession) return { ok: false, message: 'Sign in first to challenge a boss.' };
        const state = store.getState();
        const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];
        const preparedConsumables = collectPreparedBeltConsumables();
        const fireIntent = consumeFireActionSkillIntent();
        bossAttemptInFlight = true;
        try {
          const res = await http.request<ChefVerifyBossResponse>('/verify-boss', {
            method: 'POST',
            body: {
              playerId: activeSession.account.id,
              bossId: boss.id,
              attemptNonce: Date.now(),
              risk: toChefRisk(state.run.riskSetting),
              consumables: preparedConsumables,
              ...(fireIntent ? { fireActionSkill: true } : {}),
            },
          });

          // Apply server-authoritative profile, action skill, and daily victory count
          if (res?.profile) applyProfileSnapshot(res.profile);
          if (res?.actionSkill) applyActionSkillView(res.actionSkill);
          const today = utcDayKeyNow();
          if (bossVictoriesDayKey !== today) {
            bossVictoriesDayKey = today;
            bossVictoriesTodayByBoss = {};
          }
          const victoriesToday = toFiniteNum(res?.bossVictoriesToday);
          if (victoriesToday !== null) {
            bossVictoriesTodayByBoss[boss.id] = Math.max(0, Math.trunc(victoriesToday));
            state.run.bossAttemptsToday = {
              day: today,
              counts: { ...bossVictoriesTodayByBoss },
            };
          }

          // Sync server-generated loot items if any dropped
          let bestDrop: GearItem | null = null;
          if (Array.isArray(res?.items) && res.items.length > 0) {
            const prevIds = new Set(state.inventory.map((it) => it.id));
            const freshItems = await http.request<ChefItemRow[]>('/runtime/items').catch(() => null);
            if (Array.isArray(freshItems)) {
              applyItemsList(freshItems, res.items);
              const added = store.getState().inventory.filter((it) => !prevIds.has(it.id));
              bestDrop =
                added.find((it) => it.rarity === 'legendary') ??
                added.find((it) => it.rarity === 'epic') ??
                added[0] ??
                null;
              if (bestDrop && (bestDrop.rarity === 'legendary' || bestDrop.rarity === 'epic')) {
                state.run.majorLootReveal = bestDrop;
              }
            }
          }

          const victory = res?.victory === true || res?.result?.victory === true;
          const xpAwarded = Math.max(0, Math.trunc(toFiniteNum(res?.xpAwarded) ?? 0));
          const creditsReward = Math.max(0, Math.trunc(toFiniteNum(res?.creditsReward) ?? 0));
          const entryFee = Math.max(0, Math.trunc(toFiniteNum(res?.entryFee) ?? 0));
          const scrapAwarded = Math.max(0, Math.trunc(toFiniteNum(res?.scrapAwarded) ?? 0));

          if (victory) {
            state.lifetime.bossesCleared += 1;
          }

          // Cosmetic playback ONLY — the server result already stands
          roamingActivityConfirmed = false;
          state.run.viewMode = 'boss';
          state.run.activeMode = 'boss';
          state.run.running = true;
          state.run.bossFightActive = true;
          state.run.enemyMode = 'boss';
          state.run.enemyName = boss.name;
          state.run.enemyMaxHp = boss.hp;
          state.run.enemyHp = boss.hp;
          bossPlayback = {
            mode: 'boss',
            victory,
            elapsedSec: 0,
            durationSec: 3.0,
            startHp: boss.hp,
            endHp: bossEndHp(boss.hp, victory, res.result?.bossHpRemaining),
          };
          state.run.tickGainToast = victory
            ? { cr: creditsReward, scrap: scrapAwarded, xp: xpAwarded, ts: Date.now() }
            : null;

          store.notifyExternalHydration();
          void refreshActivityLogFromServer(true);

          const unlockedName = res?.unlockedBossId
            ? BOSSES.find((b) => b.id === res.unlockedBossId)?.name ?? res.unlockedBossId
            : null;
          if (victory) {
            const parts: string[] = [`Defeated ${boss.name}!`];
            if (creditsReward > 0) parts.push(`+${creditsReward.toLocaleString()} Cr`);
            if (xpAwarded > 0) parts.push(`+${xpAwarded.toLocaleString()} XP`);
            if (bestDrop) parts.push(`Loot: ${bestDrop.name}`);
            if (unlockedName) parts.push(`Unlocked ${unlockedName}`);
            return { ok: true, message: parts.join(' · ') };
          }
          const defeatMsg =
            entryFee > 0
              ? `Defeated by ${boss.name} (-${entryFee.toLocaleString()} Cr fee · Pity +3%)`
              : `Defeated by ${boss.name} (Pity +3%)`;
          return { ok: true, message: defeatMsg };
        } catch (err) {
          if (err instanceof ApiError && err.status === 429) {
            return { ok: false, message: 'Boss cooldown active — wait 15 seconds between attempts.' };
          }
          return actionErrorResult(err, 'Could not challenge boss right now. Try again.');
        } finally {
          bossAttemptInFlight = false;
        }
      }

      if (mode === 'endless') {
        const state = store.getState();
        try {
          // Check server state first so a paused active run can be resumed cleanly.
          const me = await http.request<ChefEndlessMeResponse>('/endless/me').catch(() => null);
          if (me) applyEndlessMeView(me);

          if (endlessActiveRunId) {
            // Try re-acquiring the personal action slot for the paused run
            try {
              await http.request('/activity/set', {
                method: 'POST',
                body: {
                  nonce: makeNonce('act-set'),
                  activity_kind: 'endless_run',
                  target_type: 'endless',
                  target_id: endlessActiveRunId,
                  target_label: 'Chaos Chamber',
                },
              });
              roamingActivityConfirmed = false;
              bossPlayback = null;
              state.run.enemyMaxHp = 0;
              state.run.activeMode = 'endless';
              state.run.viewMode = 'endless';
              state.run.running = true;
              state.run.bossFightActive = false;
              endlessLastEncounterMs = 0;
              endlessBackoffUntilMs = 0;
              store.notifyExternalHydration();
              return { ok: true, message: `Resumed Chaos Chamber at D-${state.run.endlessDepth}` };
            } catch {
              // Fall through to start a fresh run
            }
          }

          const preparedConsumables = collectPreparedBeltConsumables();
          const startRes = await http.request<ChefEndlessStartResponse>('/endless/start', {
            method: 'POST',
            body: {
              nonce: makeNonce('endless-start'),
              risk: toChefRisk(state.run.riskSetting),
              consumables: preparedConsumables,
            },
          });
          if (startRes?.profile) applyProfileSnapshot(startRes.profile);
          if (startRes?.run) applyEndlessRunRow(startRes.run);
          const runsToday = toFiniteNum(startRes?.runsStartedToday);
          if (runsToday !== null) {
            const today = utcDayKeyNow();
            endlessDayKey = today;
            endlessRunsStartedToday = Math.max(0, Math.trunc(runsToday));
            state.run.endlessEntryToday = { day: today, count: endlessRunsStartedToday };
          }

          roamingActivityConfirmed = false;
          bossPlayback = null;
          state.run.enemyMaxHp = 0;
          state.run.activeMode = 'endless';
          state.run.viewMode = 'endless';
          state.run.running = true;
          state.run.bossFightActive = false;
          state.run.endlessEscrowItems = [];
          endlessLastEncounterMs = 0;
          endlessBackoffUntilMs = 0;
          store.notifyExternalHydration();

          // Trigger the first encounter immediately (server allows encounter right after start)
          void advanceEndlessEncounter();

          const feePaid = Math.max(0, Math.trunc(toFiniteNum(startRes?.entryFee) ?? 0));
          return {
            ok: true,
            message: feePaid > 0 ? `Entered Chaos Chamber (-${feePaid.toLocaleString()} Cr)` : 'Entered Chaos Chamber',
          };
        } catch (err) {
          if (err instanceof ApiError && err.status === 429) {
            return { ok: false, message: 'Wait a moment before starting another Chaos Chamber run.' };
          }
          return actionErrorResult(err, 'Could not start Chaos Chamber run right now.');
        }
      }

      const state = store.getState();
      const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
      if (!area) return { ok: false, message: 'Select a valid roaming area first.' };
      try {
        await http.request('/activity/set', {
          method: 'POST',
          body: {
            nonce: makeNonce('act-set'),
            activity_kind: 'roaming_loot',
            target_type: 'area',
            target_id: area.id,
            target_label: area.name,
          },
        });
        state.run.roamAreaId = area.id;
        state.run.activeMode = 'roam';
        state.run.viewMode = 'roam';
        state.run.running = true;
        state.run.bossFightActive = false;
        state.run.tickProgress = 0;
        state.run.serverSyncProgressSec = 0;
        roamingActivityConfirmed = true;
        pendingServerTicks = 0;
        lastTickWallMs = Date.now();
        resetRoamingDisplay(true);
        store.notifyExternalHydration();
        return { ok: true, message: `Roaming ${area.name}` };
      } catch (err) {
        return actionErrorResult(err, 'Could not start roaming right now. Try again.');
      }
    },

    async stopActiveMode(): Promise<ActionResult> {
      const state = store.getState();
      const prev = state.run.activeMode;
      // Boss playback is local-only (server result already stands)
      if (prev === 'boss') {
        if (bossPlayback) state.run.enemyHp = bossPlayback.endHp;
        bossPlayback = null;
        state.run.bossFightActive = false;
        state.run.running = false;
        state.run.activeMode = null;
        store.notifyExternalHydration();
        return { ok: true, message: 'Skipped boss playback' };
      }
      try {
        await http.request('/activity/clear', {
          method: 'POST',
          body: { nonce: makeNonce('act-clear') },
        });
        roamingActivityConfirmed = false;
        pendingServerTicks = 0;
        serverExtractionActive = false;
        state.run.running = false;
        state.run.activeMode = null;
        state.run.bossFightActive = false;
        state.run.tickStreak = 0;
        if (prev === 'roam') resetRoamingDisplay(true);
        if (prev) state.run.lastInterruptedMode = prev;
        if (prev === 'craft') {
          await refreshWorkshopFromServer(true);
        } else if (prev === 'extract') {
          await refreshExtractionFromServer(true);
        }
        store.notifyExternalHydration();
        return {
          ok: true,
          message:
            prev === 'endless'
              ? 'Chaos Chamber paused (escrow preserved)'
              : prev === 'craft'
                ? 'Workshop Bench paused'
                : prev === 'extract'
                  ? 'Extraction paused (pass progress saved)'
                  : 'Occupation paused',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not pause activity right now. Try again.');
      }
    },

    async resumeLastAction(): Promise<ActionResult> {
      const state = store.getState();
      const mode = state.run.lastInterruptedMode ?? 'roam';
      state.run.lastInterruptedMode = null;
      return (liveService.startMode as (m: ActivityMode) => Promise<ActionResult>)(mode);
    },

    async selectRoamArea(areaId: string): Promise<ActionResult> {
      const area = ROAM_AREAS.find((a) => a.id === areaId);
      if (!area) return { ok: false, message: 'Unknown roaming area.' };
      const state = store.getState();
      const wasRoaming = state.run.activeMode === 'roam' && state.run.running;
      if (wasRoaming) {
        try {
          await http.request('/activity/set', {
            method: 'POST',
            body: {
              nonce: makeNonce('act-set'),
              activity_kind: 'roaming_loot',
              target_type: 'area',
              target_id: area.id,
              target_label: area.name,
            },
          });
          roamingActivityConfirmed = true;
          pendingServerTicks = 0;
          lastTickWallMs = Date.now();
          state.run.serverSyncProgressSec = 0;
        } catch (err) {
          return actionErrorResult(err, 'Could not change roaming area. Try again.');
        }
      }
      state.run.roamAreaId = area.id;
      if (wasRoaming || !state.run.running) resetRoamingDisplay();
      else {
        lastKillCycle = null;
        state.run.recentTickKills = [];
        state.run.recentTickLogs = [];
      }
      store.notifyExternalHydration();
      return { ok: true, message: wasRoaming ? `Relocated to ${area.name}` : `Selected ${area.name}` };
    },

    advanceTime(dtSeconds: number): void {
      if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
      const state = store.getState();

      // Clear transient tick gain toast after 1.6s
      if (state.run.tickGainToast && Date.now() - state.run.tickGainToast.ts > 1600) {
        state.run.tickGainToast = null;
      }

      // Keep server-owned parallel research & dispatch timers synced to real wall clock on every tick.
      syncResearchTimerFromServerClock();
      syncDispatchTimersFromServerClock();

      // Server-owned death state: reflect countdown only; never clear death locally without POST /api/resurrect.
      if (serverDeathRecord) {
        const remainingSec = (serverDeathRecord.freeReadyAtMs - Date.now()) / 1000;
        const previousSecond = Math.ceil(state.run.deathOverlaySec);
        state.run.deathOverlaySec = Math.max(0.01, remainingSec);
        if (Math.ceil(state.run.deathOverlaySec) !== previousSecond) store.notifyExternalHydration();
        if (remainingSec <= 0 && autoFreeResurrectAttemptedForDiedAt !== serverDeathRecord.diedAtMs) {
          autoFreeResurrectAttemptedForDiedAt = serverDeathRecord.diedAtMs;
          void (liveService.resurrectNow as () => Promise<ActionResult>)();
        }
        return;
      }

      if (state.run.activeMode === 'roam' && state.run.running) {
        roamingPlayback.advance(state, dtSeconds, lastKillCycle, (fx) => store.emitExternalFx(fx));
      }

      // Roaming mode: 1s visual beat only + 3s real-wall-clock Chef claim scheduler.
      if (state.run.activeMode === 'roam') {
        if (!state.run.running || !roamingActivityConfirmed || !session.getAccessTokenSync()) {
          return;
        }
        // 1-second cosmetic animation beat (never mutates XP, credits, scrap, drops, damage, or death)
        state.run.tickProgress += dtSeconds;
        if (state.run.tickProgress >= 1) {
          state.run.tickProgress = state.run.tickProgress % 1;
          const primaryId = state.hunters[state.activeHunterId]?.loadout.primary;
          const primary = primaryId ? state.inventory.find((i) => i.id === primaryId) : undefined;
          if (state.run.viewMode === state.run.activeMode) store.emitExternalFx({
            kind: 'shot',
            element: primary?.element ?? 'kinetic',
            rarity: primary?.rarity ?? 'common',
          });
        }

        // Authoritative 3-second server tick accumulator paced by real wall clock
        const now = Date.now();
        if (lastTickWallMs <= 0) lastTickWallMs = now;
        const elapsedMs = Math.max(0, now - lastTickWallMs);
        if (elapsedMs >= CHEF_SERVER_TICK_MS) {
          const gained = Math.floor(elapsedMs / CHEF_SERVER_TICK_MS);
          pendingServerTicks = Math.min(CHEF_MAX_CLAIM_TICKS, pendingServerTicks + gained);
          lastTickWallMs += gained * CHEF_SERVER_TICK_MS;
        }

        state.run.serverSyncProgressSec = Math.min(
          CHEF_SERVER_TICK_SEC,
          pendingServerTicks * CHEF_SERVER_TICK_SEC + Math.min(CHEF_SERVER_TICK_MS, Math.max(0, now - lastTickWallMs)) / 1000,
        );

        if (!claimInFlight && pendingServerTicks >= 1 && now >= claimBackoffUntilMs) {
          void flushRoamingClaim();
        }
        return;
      }

      // Boss and Chamber playback animate only the resolved server outcome.
      if (bossPlayback && bossPlayback.mode === state.run.activeMode && state.run.running) {
        bossPlayback.elapsedSec += dtSeconds;
        const frac = Math.min(1, bossPlayback.elapsedSec / Math.max(0.1, bossPlayback.durationSec));
        state.run.enemyHp = Math.max(
          0,
          Math.round(bossPlayback.startHp + (bossPlayback.endHp - bossPlayback.startHp) * frac),
        );
        state.run.tickProgress += dtSeconds;
        if (state.run.tickProgress >= 0.7) {
          state.run.tickProgress = state.run.tickProgress % 0.7;
          const primaryId = state.hunters[state.activeHunterId]?.loadout.primary;
          const primary = primaryId ? state.inventory.find((i) => i.id === primaryId) : undefined;
          if (state.run.viewMode === state.run.activeMode) store.emitExternalFx({
            kind: 'shot',
            element: primary?.element ?? 'kinetic',
            rarity: primary?.rarity ?? 'common',
          });
        }
        if (frac >= 1) {
          if (bossPlayback.victory && state.run.viewMode === bossPlayback.mode) store.emitExternalFx({ kind: 'kill' });
          if (bossPlayback.mode === 'boss') {
            state.run.bossFightActive = false;
            state.run.running = false;
            state.run.activeMode = null;
          }
          bossPlayback = null;
          store.notifyExternalHydration();
        }
        return;
      }

      // Endless mode: only fire during resolved playback above. Use the wall-clock Chef POST /api/endless/encounter scheduler (8.5s cadence).
      if (state.run.activeMode === 'endless') {
        if (!state.run.running || !endlessActiveRunId || !session.getAccessTokenSync()) {
          return;
        }
        const now = Date.now();
        if (
          !endlessEncounterInFlight &&
          now >= endlessBackoffUntilMs &&
          (endlessLastEncounterMs === 0 || now - endlessLastEncounterMs >= ENDLESS_ENCOUNTER_INTERVAL_MS)
        ) {
          void advanceEndlessEncounter();
        }
        return;
      }

      // Craft / Workshop mode: visual countdown between server reads + heartbeat + GET /api/workshop/me auto-settle.
      if (state.run.activeMode === 'craft') {
        if (!state.run.running || !session.getAccessTokenSync()) return;
        sendActivityHeartbeatIfDue();
        let anyUnitFinishedLocally = false;
        for (const job of state.craft.jobs) {
          if (job.status !== 'running') continue;
          job.elapsedSec = Math.min(job.secPerUnit, job.elapsedSec + dtSeconds);
          if (job.elapsedSec >= job.secPerUnit) {
            anyUnitFinishedLocally = true;
          }
        }
        const now = Date.now();
        if (
          !workshopPollInFlight &&
          (anyUnitFinishedLocally || now - lastWorkshopPollMs >= WORKSHOP_POLL_INTERVAL_MS)
        ) {
          void refreshWorkshopFromServer(anyUnitFinishedLocally);
        }
        return;
      }

      // Extraction mode: visual pass progress ONLY between server reads (never invents passes locally) + heartbeat + GET /api/extraction/state settle.
      if (state.run.activeMode === 'extract') {
        if (!state.run.running || !serverExtractionActive || !session.getAccessTokenSync()) return;
        sendActivityHeartbeatIfDue();
        const now = Date.now();
        const elapsedSinceSyncMs = Math.max(0, now - serverExtractionSyncAtMs);
        const estAccruedMs = serverExtractionAccruedMs + elapsedSinceSyncMs;
        const passSec = Math.max(60, Math.round(serverExtractionPassMs / 1000));
        state.run.extractPassTotalSec = passSec;
        state.run.extractPassSec = Math.min(passSec, estAccruedMs / 1000);
        state.run.extractSavedProgress = state.run.extractPassSec;
        const passBoundaryReached = estAccruedMs >= serverExtractionPassMs;
        if (
          !extractionPollInFlight &&
          (passBoundaryReached || now - lastExtractionPollMs >= EXTRACTION_POLL_INTERVAL_MS)
        ) {
          void refreshExtractionFromServer(passBoundaryReached);
        }
        return;
      }
    },

    async resurrectNow(): Promise<ActionResult> {
      const activeSession = session.getSessionSync();
      if (!activeSession) return { ok: false, message: 'Sign in first to recover your hunter.' };
      const method: 'free' | 'paid' =
        serverDeathRecord && Date.now() >= serverDeathRecord.freeReadyAtMs ? 'free' : 'paid';
      try {
        const res = await http.request<ChefResurrectResponse>('/resurrect', {
          method: 'POST',
          body: {
            playerId: activeSession.account.id,
            method,
            nonce: makeNonce('resurrect'),
          },
        });
        if (!res?.resurrected) {
          return { ok: false, message: 'Could not recover your hunter right now. Try again.' };
        }
        applyDeathRecord(null);
        if (res.profile) applyProfileSnapshot(res.profile);
        const state = store.getState();
        hasSurvival = false;
        recomputeVitals(state);
        lastTickWallMs = Date.now();
        pendingServerTicks = 0;
        store.notifyExternalHydration();
        void refreshActivityLogFromServer(true);
        const charged = Math.max(0, Number(res.creditsCharged ?? 0) || 0);
        return {
          ok: true,
          message: charged > 0 ? `Recovered at Beacon (-${charged.toLocaleString()} Cr)` : 'Recovered at Beacon (Free)',
        };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.body?.reason === 'no_death_recorded') {
          applyDeathRecord(null);
          void refreshProfileAndItems();
          store.notifyExternalHydration();
          return { ok: true, message: 'Hunter is already recovered.' };
        }
        return actionErrorResult(err, 'Could not recover your hunter right now. Try again.');
      }
    },

    async claimOfflineRecap(): Promise<ActionResult> {
      const state = store.getState();
      if (!state.claimables.offlineRecap) {
        return { ok: false, message: 'No offline haul waiting to claim.' };
      }
      if (!offlineHoldIsRoam) {
        state.claimables.offlineRecap = null;
        store.notifyExternalHydration();
        return { ok: true, message: 'Return summary acknowledged.' };
      }
      try {
        const res = await http.request<ChefClaimOfflineResponse>('/claim-offline', {
          method: 'POST',
          body: {},
        });
        if (res?.profile) {
          applyProfileSnapshot(res.profile);
        }
        const endTick = toFiniteNum(res?.endTick);
        if (endTick !== null && endTick > lastClaimedTick) {
          lastClaimedTick = Math.floor(endTick);
        }
        if (!res?.claimed) {
          state.claimables.offlineRecap = null;
          offlineHoldIsRoam = false;
          store.notifyExternalHydration();
          return { ok: false, message: 'Offline haul was already claimed.' };
        }
        if (Array.isArray(res.feedEvents) && res.feedEvents.length > 0) {
          prependFeedEvents(res.feedEvents);
        }
        if (Array.isArray(res.items) && res.items.length > 0) {
          await refreshItemsFromServer(res.items).catch(() => {});
        }
        state.claimables.offlineRecap = null;
        offlineHoldIsRoam = false;
        store.notifyExternalHydration();
        void refreshActivityLogFromServer(true);
        const cr = Math.max(0, Math.round(toFiniteNum(res.rewards?.creditsAwarded) ?? 0));
        const sc = Math.max(0, Math.round(toFiniteNum(res.rewards?.scrapAwarded) ?? 0));
        const xp = Math.max(0, Math.round(toFiniteNum(res.rewards?.xpAwarded) ?? 0));
        return {
          ok: true,
          message: `Collected offline haul (+${cr.toLocaleString()} Cr, +${sc.toLocaleString()} Scrap, +${xp.toLocaleString()} XP)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not collect your offline haul right now. Try again.');
      }
    },

    async useBeltSlot(role: 'pre' | 'mid' | 'emergency'): Promise<ActionResult> {
      const stackId = store.getState().belt[role];
      if (!stackId) return { ok: false, message: 'No consumable assigned to that belt slot.' };
      return (liveService.useStackItem as (id: string) => Promise<ActionResult>)(stackId);
    },

    async useStackItem(stackId: string): Promise<ActionResult> {
      const state = store.getState();
      const stk = state.stacks.find((s) => s.id === stackId);
      if (!stk) return { ok: false, message: 'Consumable not found.' };
      if (stk.category !== 'consumable') {
        return { ok: false, message: `${stk.name} is used in Garage or Workshop.` };
      }
      if (stk.qty <= 0) {
        return { ok: false, message: `Out of ${stk.name}.` };
      }
      const activityType = state.run.activeMode === 'roam' ? 'roaming' : state.run.activeMode ?? 'roaming';
      try {
        const res = await http.request<ChefOpResponse>('/ops/consume-consumable', {
          method: 'POST',
          body: {
            nonce: makeNonce('consume'),
            item_key: stackId,
            quantity: 1,
            activity_type: activityType,
            reason: 'manual_belt_use',
          },
        });
        syncOpResult(res);
        void refreshActivityLogFromServer(false);
        return { ok: true, message: `Used ${stk.name}` };
      } catch (err) {
        return actionErrorResult(err, `Could not use ${stk.name}. Try again.`);
      }
    },

    // ---- Slice 4 Wired Methods: Hunters, Skill Trees, Action Skills, Cache Rank & Research ----

    async confirmStarterHunter(hunterId: HunterId): Promise<ActionResult> {
      if (!isHunterId(hunterId)) return { ok: false, message: 'Unknown Cache Hunter.' };
      try {
        const res = await http.request<ChefActionSkillResponse>('/action-skill/set-hunter', {
          method: 'POST',
          body: {
            nonce: makeNonce('set-hunter'),
            hunterId,
          },
        });
        const state = store.getState();
        state.activeHunterId = hunterId;
        state.account.starterHunterPicked = true;
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.actionSkill) applyActionSkillView(res.actionSkill);
        await refreshItemsFromServer();
        const name = state.hunters[hunterId]?.name ?? hunterId;
        return { ok: true, message: `Selected ${name} as Primary Hunter` };
      } catch (err) {
        return actionErrorResult(err, 'Could not set starter hunter. Try again.');
      }
    },

    async switchHunter(hunterId: HunterId): Promise<ActionResult> {
      if (!isHunterId(hunterId)) return { ok: false, message: 'Unknown Cache Hunter.' };
      try {
        const res = await http.request<ChefActionSkillResponse>('/action-skill/set-hunter', {
          method: 'POST',
          body: {
            nonce: makeNonce('set-hunter'),
            hunterId,
          },
        });
        const state = store.getState();
        state.activeHunterId = hunterId;
        state.account.starterHunterPicked = true;
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.actionSkill) applyActionSkillView(res.actionSkill);
        await refreshItemsFromServer();
        const name = state.hunters[hunterId]?.name ?? hunterId;
        return { ok: true, message: `Fielded ${name}` };
      } catch (err) {
        return actionErrorResult(err, 'Could not switch hunter right now. Try again.');
      }
    },

    async spendSkillPoint(nodeId: string, count = 1): Promise<ActionResult> {
      const targetCount = Math.max(1, Math.min(5, Math.floor(count)));
      const state = store.getState();
      const h = state.hunters[state.activeHunterId];
      const nodeDef = HUNTER_SKILL_TREES[h.id]?.find((n) => n.id === nodeId);
      let trained = 0;
      let lastRank = h.skillRanks[nodeId] ?? 0;
      let lastErr: unknown = null;

      for (let i = 0; i < targetCount; i++) {
        try {
          const res = await http.request<ChefOpResponse>('/ops/train-skill', {
            method: 'POST',
            body: {
              nonce: makeNonce('train-skill'),
              node_id: nodeId,
            },
          });
          if (res?.profile) applyProfileSnapshot(res.profile);
          if (typeof res?.node_points === 'number') lastRank = res.node_points;
          else lastRank = store.getState().hunters[state.activeHunterId]?.skillRanks[nodeId] ?? lastRank + 1;
          trained++;
        } catch (err) {
          lastErr = err;
          break;
        }
      }

      if (trained === 0) {
        return actionErrorResult(lastErr, 'Could not train skill node.');
      }

      const asRes = await http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null);
      if (asRes?.actionSkill) applyActionSkillView(asRes.actionSkill);
      recomputeVitals(store.getState());
      store.notifyExternalHydration();

      const label = nodeDef ? `${nodeDef.name} Rank ${lastRank}/${nodeDef.maxRank}` : `${nodeId} Rank ${lastRank}`;
      const costPts = (nodeDef?.pointCost ?? 1) * trained;
      return {
        ok: true,
        message: `${label} (-${costPts} pt${costPts > 1 ? 's' : ''})`,
      };
    },

    async applyPlannedSkills(plannedRanks: Record<string, number>): Promise<ActionResult> {
      const state = store.getState();
      const h = state.hunters[state.activeHunterId];
      const tree = HUNTER_SKILL_TREES[h.id] ?? [];
      const current = h.skillRanks;

      // Validate no reductions & order deltas by tier ascending so prerequisites land first.
      const steps: Array<{ nodeId: string; tier: number; adds: number }> = [];
      for (const node of tree) {
        const curRk = current[node.id] ?? 0;
        const targetRk = Math.max(0, Math.floor(plannedRanks[node.id] ?? curRk));
        if (targetRk < curRk) {
          return { ok: false, message: 'Planner cannot reduce committed ranks without Respec.' };
        }
        if (targetRk > node.maxRank) {
          return { ok: false, message: 'Invalid planned node rank.' };
        }
        if (targetRk > curRk) {
          steps.push({ nodeId: node.id, tier: node.tier, adds: targetRk - curRk });
        }
      }

      if (steps.length === 0) {
        return { ok: false, message: 'No new skill ranks planned.' };
      }

      steps.sort((a, b) => a.tier - b.tier);
      let trainedCalls = 0;
      let lastErr: unknown = null;

      outer: for (const step of steps) {
        for (let i = 0; i < step.adds; i++) {
          try {
            const res = await http.request<ChefOpResponse>('/ops/train-skill', {
              method: 'POST',
              body: {
                nonce: makeNonce('train-plan'),
                node_id: step.nodeId,
              },
            });
            if (res?.profile) applyProfileSnapshot(res.profile);
            trainedCalls++;
          } catch (err) {
            lastErr = err;
            break outer;
          }
        }
      }

      const asRes = await http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null);
      if (asRes?.actionSkill) applyActionSkillView(asRes.actionSkill);
      recomputeVitals(store.getState());
      store.notifyExternalHydration();

      if (trainedCalls === 0) {
        return actionErrorResult(lastErr, 'Could not commit skill plan.');
      }
      if (lastErr) {
        return {
          ok: true,
          message: `Partially committed ${trainedCalls} rank${trainedCalls > 1 ? 's' : ''} (${mapErrorToPlayerMessage(lastErr, 'stopped early')})`,
        };
      }
      return {
        ok: true,
        message: `Committed Skill Plan (+${trainedCalls} rank${trainedCalls > 1 ? 's' : ''})`,
      };
    },

    async respecHunterSkills(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefOpResponse>('/ops/retrain', {
          method: 'POST',
          body: { nonce: makeNonce('retrain') },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        const asRes = await http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null);
        if (asRes?.actionSkill) applyActionSkillView(asRes.actionSkill);
        recomputeVitals(store.getState());
        store.notifyExternalHydration();
        const price = Math.max(0, Number(res?.total_price ?? 0) || 0);
        return {
          ok: true,
          message: price > 0 ? `Respecced skills (-${price.toLocaleString()} Cr)` : 'Respecced skills',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not respec skills right now.');
      }
    },

    async toggleActionSkillSelected(): Promise<ActionResult> {
      const state = store.getState();
      const h = state.hunters[state.activeHunterId];
      const nextTree: ChefSkillTreeName | null = h.actionSkillSelected ? null : HUNTER_TO_CHEF_TREE[h.id];
      try {
        const res = await http.request<ChefActionSkillResponse>('/action-skill/select', {
          method: 'POST',
          body: {
            nonce: makeNonce('action-skill-select'),
            tree: nextTree,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.actionSkill) {
          applyActionSkillView(res.actionSkill);
        } else {
          const fresh = await http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null);
          if (fresh?.actionSkill) applyActionSkillView(fresh.actionSkill);
        }
        store.notifyExternalHydration();
        const isNowSelected = store.getState().hunters[state.activeHunterId]?.actionSkillSelected ?? false;
        return {
          ok: true,
          message: isNowSelected ? `${h.actionSkillName} selected` : 'Action Skill cleared',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not update Action Skill selection.');
      }
    },

    async spendCacheRankToken(perkKey: string): Promise<ActionResult> {
      const track = CACHE_RANK_TRACKS.find((t) => t.key === perkKey);
      try {
        const res = await http.request<ChefCacheRankResponse>('/cache-rank/spend', {
          method: 'POST',
          body: {
            nonce: makeNonce('cache-rank-spend'),
            bonusId: perkKey,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.cacheRank) applyCacheRankView(res.cacheRank);
        recomputeVitals(store.getState());
        store.notifyExternalHydration();
        const rankAfter = res?.spent?.rankAfter ?? store.getState().account.cacheRankPerks[perkKey] ?? 1;
        const cost = res?.spent?.cost ?? 1;
        return {
          ok: true,
          message: `${track?.name ?? perkKey} Rank ${rankAfter} (-${cost} token${cost > 1 ? 's' : ''})`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not spend Cache Rank token.');
      }
    },

    async enrollResearch(courseId: string): Promise<ActionResult> {
      const course = RESEARCH_COURSES.find((c) => c.id === courseId);
      try {
        const res = await http.request<ChefResearchResponse>('/research/enroll', {
          method: 'POST',
          body: {
            nonce: makeNonce('research-enroll'),
            courseId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.research) applyResearchView(res.research);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Enrolled: ${course?.name ?? courseId}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not enroll in research course.');
      }
    },

    async cancelResearch(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefResearchResponse>('/research/cancel', {
          method: 'POST',
          body: {
            nonce: makeNonce('research-cancel'),
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.research) {
          applyResearchView(res.research);
        } else {
          activeResearchEnrollment = null;
          store.getState().research.activeCourseId = null;
          store.getState().research.elapsedSec = 0;
        }
        store.notifyExternalHydration();
        return {
          ok: true,
          message: 'Research cancelled (progress and fee forfeited)',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not cancel research course.');
      }
    },

    // ---- Slice 5: Boss playback skip, Action Skill arming, Endless bank, World Boss ----
    leaveBossFight(): ActionResult {
      const state = store.getState();
      bossPlayback = null;
      state.run.bossFightActive = false;
      if (state.run.activeMode === 'boss') {
        state.run.running = false;
        state.run.activeMode = null;
      }
      store.notifyExternalHydration();
      return { ok: true, message: 'Skipped playback (server fight result already stands).' };
    },

    triggerActionSkill(): ActionResult {
      const state = store.getState();
      const h = state.hunters[state.activeHunterId];
      if (!h?.actionSkillSelected) {
        return { ok: false, message: 'Select an Action Skill on the Hunter tab first.' };
      }
      if (state.run.actionSkillCharge < 100) {
        return {
          ok: false,
          message: `${h.actionSkillName} is charging (${Math.floor(state.run.actionSkillCharge)}/100).`,
        };
      }
      actionSkillArmed = !actionSkillArmed;
      state.run.actionSkillArmed = actionSkillArmed;
      store.notifyExternalHydration();
      return {
        ok: true,
        message: actionSkillArmed
          ? `${h.actionSkillName} armed — will fire on next Boss or Endless attempt`
          : `${h.actionSkillName} disarmed`,
      };
    },

    async bankEndlessAndLeave(): Promise<ActionResult> {
      const state = store.getState();
      try {
        const res = await http.request<ChefEndlessBankResponse>('/endless/bank', {
          method: 'POST',
          body: { nonce: makeNonce('endless-bank') },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.actionSkill) applyActionSkillView(res.actionSkill);
        endlessActiveRunId = null;
        state.run.running = false;
        if (state.run.activeMode === 'endless') state.run.activeMode = null;
        state.run.endlessEscrowCr = 0;
        state.run.endlessEscrowScrap = 0;
        state.run.endlessEscrowXp = 0;
        state.run.endlessEscrowItems = [];
        const depthReached = toFiniteNum(res?.depthReached);
        if (depthReached !== null && depthReached > state.lifetime.bestEndlessDepth) {
          state.lifetime.bestEndlessDepth = Math.trunc(depthReached);
        }
        store.notifyExternalHydration();
        void refreshActivityLogFromServer(true);
        const cr = Math.max(0, Math.trunc(toFiniteNum(res?.payout?.credits) ?? 0));
        const sc = Math.max(0, Math.trunc(toFiniteNum(res?.payout?.scrap) ?? 0));
        const xp = Math.max(0, Math.trunc(toFiniteNum(res?.payout?.xp) ?? 0));
        return {
          ok: true,
          message: `Banked D-${depthReached ?? state.run.endlessDepth}: +${cr.toLocaleString()} Cr · +${sc.toLocaleString()} Scrap · +${xp.toLocaleString()} XP`,
        };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          endlessActiveRunId = null;
          state.run.running = false;
          if (state.run.activeMode === 'endless') state.run.activeMode = null;
          state.run.endlessEscrowCr = 0;
          state.run.endlessEscrowScrap = 0;
          state.run.endlessEscrowXp = 0;
          state.run.endlessEscrowItems = [];
          store.notifyExternalHydration();
          return { ok: false, message: 'No active Chaos Chamber run to bank.' };
        }
        return actionErrorResult(err, 'Could not bank Chaos Chamber run right now.');
      }
    },

    getSharedSnapshot(): SharedBackendSnapshot {
      const state = store.getState();
      const wb = state.worldBoss;
      const chassis = wb
        ? WORLD_BOSS_CHASSIS.find((c) => c.id === wb.chassisId) ?? WORLD_BOSS_CHASSIS[0]
        : WORLD_BOSS_CHASSIS[0];
      const modNames = wb
        ? wb.modifierIds
            .map((id) => WORLD_BOSS_MODIFIERS.find((m) => m.id === id)?.name)
            .filter((x): x is string => Boolean(x))
        : [];
      const liveWb: WorldBossLiveState = wb
        ? {
            bossId: wb.chassisId,
            chassisId: wb.chassisId,
            bossName: `${chassis.name} [T${wb.currentTier} WORLD BOSS]`,
            tier: wb.currentTier,
            modifiers: modNames,
            hpRemaining: wb.tierHpRemaining,
            hpMax: wb.tierHpMax,
            activeHunters: wb.participants,
            endsInLabel: wb.weekKey || '—',
            yourContributionDmg: wb.personalDamage,
          }
        : buildEmptyLiveWorldBossLiveState();

      return {
        mode: 'remote-http',
        regionLabel: 'Chef Live',
        lastSyncedAt: Math.max(lastMarketSyncedAtMs, lastStandingsSyncedAtMs) || Date.now(),
        market: {
          ticker: [],
          listingsCount: state.market.listings.length,
          masterCrafters: [],
          serviceHistory: [],
          syndicatePoints: {
            redline: 0,
            ironwood: 0,
            blastforge: 0,
            prismatek: 0,
            throwtech: 0,
            helixworks: 0,
          },
        },
        worldBoss: {
          ...liveWb,
          recentAttempts: [],
        },
        standings: {
          races: liveWeeklyRaces,
          globalDrops: [],
        },
      };
    },

    async syncSharedBackend(
      scope: 'market' | 'worldBoss' | 'standings',
    ): Promise<{ ok: boolean; syncedAt: number; source: 'local-mock' | 'remote-http' }> {
      if (scope === 'worldBoss') {
        const ok = await refreshWorldBossFromServer();
        return { ok, syncedAt: Date.now(), source: 'remote-http' };
      }
      if (scope === 'market') {
        const ok = await refreshMarketAndBoardsFromServer();
        return { ok, syncedAt: Date.now(), source: 'remote-http' };
      }
      const ok = await refreshStandingsFromServer();
      return { ok, syncedAt: Date.now(), source: 'remote-http' };
    },

    async attackWorldBoss(): Promise<
      ActionResult<{
        dmg: number;
        isCrit: boolean;
        element: ElementType;
        tiersCleared: number;
        milestonesHit: number[];
        crEarned: number;
        xpEarned: number;
        keysEarned: number;
      }>
    > {
      if (worldBossAttemptInFlight) {
        return { ok: false, message: 'World Boss strike already in flight.' };
      }
      const state = store.getState();
      worldBossAttemptInFlight = true;
      try {
        const prevMilestones = new Set(state.worldBoss.claimedPersonalMilestones);
        const res = await http.request<ChefWorldBossAttemptResponse>('/world-boss/attempt', {
          method: 'POST',
          body: {
            nonce: makeNonce('wb-attempt'),
            risk: toChefRisk(state.run.riskSetting),
          },
        });
        const dmg = Math.max(0, Math.trunc(toFiniteNum(res?.damage) ?? 0));
        const tiersCleared = Math.max(0, Math.trunc(toFiniteNum(res?.tiersCleared) ?? 0));
        const currentTier = Math.max(1, Math.trunc(toFiniteNum(res?.currentTier) ?? state.worldBoss.currentTier));
        const tierHpMax = Math.max(1, Math.trunc(toFiniteNum(res?.tierHpMax) ?? state.worldBoss.tierHpMax));
        const tierHpRemaining = Math.max(0, Math.trunc(toFiniteNum(res?.tierHpRemaining) ?? state.worldBoss.tierHpRemaining));
        const personalDmg = Math.max(0, Math.trunc(toFiniteNum(res?.contribution?.totalDamage) ?? state.worldBoss.personalDamage + dmg));

        state.worldBoss.currentTier = currentTier;
        state.worldBoss.tierHpMax = tierHpMax;
        state.worldBoss.tierHpRemaining = tierHpRemaining;
        state.worldBoss.personalDamage = personalDmg;
        if (!res?.idempotentReplay) {
          state.worldBoss.attemptsUsedToday = state.worldBoss.attemptsUsedToday + 1;
        }
        state.worldBoss.tiersClearedPaid = Math.max(
          0,
          Math.trunc(toFiniteNum(res?.tiersClearedTotal) ?? Math.max(0, currentTier - 1)),
        );

        const primaryId = state.hunters[state.activeHunterId]?.loadout.primary;
        const primary = primaryId ? state.inventory.find((i) => i.id === primaryId) : undefined;
        const element: ElementType = primary?.element ?? 'kinetic';

        state.worldBoss.recentAttackLog = [
          {
            id: `wb_${Date.now().toString(36)}`,
            ts: Date.now(),
            dmg,
            isCrit: false,
            element,
            tierAtHit: currentTier,
            tierCleared: tiersCleared > 0,
            note: tiersCleared > 0 ? `Cleared ${tiersCleared} tier${tiersCleared === 1 ? '' : 's'}!` : `Tier ${currentTier} strike`,
          },
          ...state.worldBoss.recentAttackLog,
        ].slice(0, 12);

        // Refresh full current view so server personalMilestone & attemptsToday stay exact
        await refreshWorldBossFromServer();

        const milestonesHit = store
          .getState()
          .worldBoss.claimedPersonalMilestones.filter((idx) => !prevMilestones.has(idx));

        store.notifyExternalHydration();
        const tierNote = tiersCleared > 0 ? ` · ${tiersCleared} Tier${tiersCleared === 1 ? '' : 's'} Cleared!` : '';
        return {
          ok: true,
          message: `World Boss Strike: ${dmg.toLocaleString()} DMG${tierNote} (payouts settle weekly)`,
          data: {
            dmg,
            isCrit: false,
            element,
            tiersCleared,
            milestonesHit,
            crEarned: 0,
            xpEarned: 0,
            keysEarned: 0,
          },
        };
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 429) {
            const detail = String(err.body?.detail ?? err.body?.error ?? '');
            if (detail.includes('world_boss_daily_cap')) {
              return { ok: false, message: 'Daily World Boss attempt limit reached. Resets at 00:00 UTC.' };
            }
            return { ok: false, message: 'Wait 8 seconds between World Boss attempts.' };
          }
          if (err.status === 409) {
            return actionErrorResult(err, 'Cannot attempt World Boss right now.');
          }
        }
        return actionErrorResult(err, 'Could not complete World Boss attempt right now.');
      } finally {
        worldBossAttemptInFlight = false;
      }
    },

    // =========================================================================
    // Slice 6 — Crafting Workshop, Extraction & Dispatch
    // =========================================================================

    setViewMode(mode: ActivityMode): void {
      store.setViewMode(mode);
      const now = Date.now();
      if (mode === 'craft' && now - lastWorkshopPollMs > 8_000 && session.getAccessTokenSync()) {
        void refreshWorkshopFromServer(false);
      } else if (mode === 'extract' && now - lastExtractionPollMs > 8_000 && session.getAccessTokenSync()) {
        void refreshExtractionFromServer(false);
      }
    },

    getCraftQueueEtaSec(): number {
      const state = store.getState();
      let total = 0;
      for (const j of state.craft.jobs) {
        if (j.status === 'ready') continue;
        const remUnits = Math.max(0, j.unitsTotal - j.unitsDone);
        total += Math.max(0, remUnits * j.secPerUnit - j.elapsedSec);
      }
      return Math.ceil(total);
    },

    getBenchQueueLimits(): { maxRunning: number; maxTotal: number } {
      const state = store.getState();
      const wide = state.craft.benchTimeBankSec > 0;
      const maxRunning = state.craft.benchRunningLimit ?? (wide ? 3 : 1);
      const maxQueued = state.craft.benchQueueLimit ?? (wide ? 15 : 5);
      return {
        maxRunning,
        maxTotal: maxRunning + maxQueued,
      };
    },

    async workBenchInstead(): Promise<ActionResult> {
      return (liveService.startMode as (m: ActivityMode) => Promise<ActionResult>)('craft');
    },

    async workServiceJob(jobId: string): Promise<ActionResult> {
      if (!jobId) return { ok: false, message: 'Select a service job first.' };
      const state = store.getState();
      try {
        await http.request('/activity/set', {
          method: 'POST',
          body: {
            nonce: makeNonce('act-set'),
            activity_kind: 'workshop_service',
            target_type: 'service_job',
            target_id: jobId,
            target_label: 'Workshop Service',
          },
        });
        roamingActivityConfirmed = false;
        state.run.activeMode = 'craft';
        state.run.viewMode = 'craft';
        state.run.running = true;
        state.run.bossFightActive = false;
        lastActivityHeartbeatMs = Date.now();
        await refreshWorkshopFromServer(false);
        store.notifyExternalHydration();
        return { ok: true, message: 'Working service job on bench' };
      } catch (err) {
        return actionErrorResult(err, 'Could not start service job right now.');
      }
    },

    async queueCraftRecipe(recipeId: string, units: number): Promise<ActionResult> {
      const qty = Math.max(1, Math.trunc(Number(units) || 1));
      const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
      // Gear frames (non-relic) require a TitleCase rarity (Common–Epic); default to Common unless named relic.
      const isGearFrame = recipeId.startsWith('frame_');
      const rarity = isGearFrame ? 'Common' : undefined;
      try {
        const res = await http.request<ChefOpResponse>('/ops/craft-enqueue', {
          method: 'POST',
          body: {
            nonce: makeNonce('craft-enq'),
            bench: 1,
            recipe_id: recipeId,
            units: qty,
            ...(rarity ? { rarity } : {}),
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        const state = store.getState();
        state.craft.lastCrafted = { recipeId, units: qty };
        await refreshWorkshopFromServer(false);
        if (isGearFrame) {
          await refreshItemsFromServer().catch(() => {});
        }
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Queued ${recipe?.name ?? recipeId} ×${qty}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not queue craft job right now.');
      }
    },

    async repeatLastCraft(): Promise<ActionResult> {
      const last = store.getState().craft.lastCrafted;
      if (!last) return { ok: false, message: 'No previous craft recipe to repeat.' };
      return (liveService.queueCraftRecipe as (id: string, u: number) => Promise<ActionResult>)(
        last.recipeId,
        last.units,
      );
    },

    async cancelCraftJob(jobId: string): Promise<ActionResult> {
      if (!jobId) return { ok: false, message: 'Craft job not found.' };
      try {
        const res = await http.request<ChefOpResponse>('/ops/craft-cancel', {
          method: 'POST',
          body: {
            nonce: makeNonce('craft-cancel'),
            job_id: jobId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await Promise.all([
          refreshWorkshopFromServer(false),
          refreshProfileAndItems().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return { ok: true, message: 'Craft job cancelled & uncrafted inputs refunded' };
      } catch (err) {
        return actionErrorResult(err, 'Could not cancel craft job right now.');
      }
    },

    async claimReadyCraftJobs(): Promise<ActionResult> {
      try {
        const beforeCount = store.getState().craft.jobs.length;
        const res = await http.request<ChefWorkshopStateResponse>('/workshop/me');
        applyWorkshopView(res);
        await refreshProfileAndItems();
        store.notifyExternalHydration();
        const afterCount = store.getState().craft.jobs.length;
        const settled = Math.max(0, beforeCount - afterCount);
        return {
          ok: true,
          message:
            settled > 0
              ? `Settled ${settled} completed bench job${settled === 1 ? '' : 's'}`
              : 'Workshop bench synced with server',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not sync workshop bench right now.');
      }
    },

    async bankAdBenchTime(adUnitId?: string): Promise<ActionResult> {
      try {
        const res = await http.request<ChefOpResponse>('/ops/bank-bench-time', {
          method: 'POST',
          body: {
            nonce: makeNonce('bench-time'),
            ad_unit_id: adUnitId ?? null,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await refreshWorkshopFromServer(false);
        store.notifyExternalHydration();
        return { ok: true, message: 'Banked +1h Wide Bench time' };
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) {
          return { ok: false, message: 'Wait 25 seconds between rewarded ad requests.' };
        }
        return actionErrorResult(err, 'Rewarded bench time is unavailable on this client.');
      }
    },

    async triggerFixerOverclock(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefFireWorkshopResponse>('/action-skill/fire-workshop', {
          method: 'POST',
          body: {
            nonce: makeNonce('overclock-ws'),
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        const [actionSkillRes] = await Promise.all([
          http.request<ChefActionSkillResponse>('/action-skill/me').catch(() => null),
          refreshWorkshopFromServer(false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        if (actionSkillRes?.actionSkill) applyActionSkillView(actionSkillRes.actionSkill);
        store.notifyExternalHydration();
        const count = Array.isArray(res?.completions) ? res.completions.length : 0;
        const xp = Math.max(0, Math.trunc(toFiniteNum(res?.xpAwarded) ?? 0));
        return {
          ok: true,
          message:
            xp > 0
              ? `Overclock fired! Completed ${count || 1} unit${count === 1 ? '' : 's'} (+${xp.toLocaleString()} XP)`
              : `Overclock fired! Completed ${count || 1} active bench unit${count === 1 ? '' : 's'}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Fixer Overclock is not ready to fire.');
      }
    },

    async queueVehicleRepairBench(vehicleId: string): Promise<ActionResult> {
      if (!vehicleId) return { ok: false, message: 'Select a vehicle to repair.' };
      const state = store.getState();
      // Pick the first owned patch kit in burn preference order; default to 'PatchKit' so Chef gives canonical refusal if none owned.
      const kitOrder = ['PatchKit', 'FieldPatchKit', 'MasterPatchKit'] as const;
      const ownedKit = kitOrder.find((k) => (state.stacks.find((s) => s.id === k)?.qty ?? 0) > 0) ?? 'PatchKit';
      try {
        const res = await http.request<ChefOpResponse>('/ops/repair-enqueue', {
          method: 'POST',
          body: {
            nonce: makeNonce('repair-enq'),
            item_id: vehicleId,
            item_key: ownedKit,
            units: 1,
            use_rush_ticket: false,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await Promise.all([
          refreshWorkshopFromServer(false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return { ok: true, message: `Queued vehicle self-repair (${ownedKit})` };
      } catch (err) {
        return actionErrorResult(err, 'Could not queue vehicle repair right now.');
      }
    },

    async repairVehicleSelf(vehicleId: string): Promise<ActionResult> {
      // OD-10: Chef retired instant patch-kit repair — self-repair is strictly a timed bench job.
      return (liveService.queueVehicleRepairBench as (id: string) => Promise<ActionResult>)(vehicleId);
    },

    async queueShieldRecalBench(itemId: string, targetBehavior: ShieldBehavior): Promise<ActionResult> {
      if (!itemId) return { ok: false, message: 'Select a shield to recalibrate.' };
      // Chef shieldtech-enqueue expects lowercase ShieldBehaviorId ('standard' | 'nova' | 'absorb' | 'amp' | 'turtle').
      const chefBehavior = targetBehavior.toLowerCase();
      try {
        const res = await http.request<ChefOpResponse>('/ops/shieldtech-enqueue', {
          method: 'POST',
          body: {
            nonce: makeNonce('shield-enq'),
            item_id: itemId,
            to_behavior: chefBehavior,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await Promise.all([
          refreshWorkshopFromServer(false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return { ok: true, message: `Queued shield recalibration → ${targetBehavior}` };
      } catch (err) {
        return actionErrorResult(err, 'Could not queue shield recalibration right now.');
      }
    },

    async recalibrateShield(itemId: string, targetBehavior?: ShieldBehavior): Promise<ActionResult<GearItem>> {
      // OD-10: Chef has no instant shield recalibration — self-recalibration is strictly a timed bench job.
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      const cur: ShieldBehavior = item?.shieldBehavior ?? 'Standard';
      const legalTargets: ShieldBehavior[] =
        item?.rarity === 'legendary'
          ? ['Nova', 'Absorb', 'Amp', 'Turtle']
          : ['Standard', 'Nova', 'Absorb', 'Amp', 'Turtle'];
      const chosen: ShieldBehavior =
        targetBehavior ?? legalTargets.find((b) => b !== cur) ?? 'Nova';
      const r = await (
        liveService.queueShieldRecalBench as (id: string, b: ShieldBehavior) => Promise<ActionResult>
      )(itemId, chosen);
      return {
        ok: r.ok,
        message: r.message,
        requiresAuth: r.requiresAuth,
        data: item,
      };
    },

    async setExtractConfig(siteId: string, method: 'surface' | 'deep'): Promise<ActionResult> {
      const site = EXTRACT_SITES.find((s) => s.id === siteId);
      if (!site) return { ok: false, message: 'Unknown extraction area.' };
      const state = store.getState();
      const wasExtracting = state.run.running && state.run.activeMode === 'extract';
      state.run.extractSiteId = site.id;
      state.run.extractMethod = method;
      if (wasExtracting) {
        try {
          await http.request('/activity/set', {
            method: 'POST',
            body: {
              nonce: makeNonce('act-set'),
              activity_kind: 'extraction',
              target_type: 'area',
              target_id: site.id,
              target_label: site.name,
              activity_payload: { method },
            },
          });
          await refreshExtractionFromServer(false);
          store.notifyExternalHydration();
          return {
            ok: true,
            message: `Switched extraction to ${site.name} (${method === 'deep' ? 'Deep Delve' : 'Surface'})`,
          };
        } catch (err) {
          return actionErrorResult(err, 'Could not update extraction configuration.');
        }
      }
      await refreshExtractionFromServer(false);
      store.notifyExternalHydration();
      return {
        ok: true,
        message: `Selected ${site.name} (${method === 'deep' ? 'Deep Delve' : 'Surface'})`,
      };
    },

    async resumeExtract(): Promise<ActionResult> {
      return (liveService.startMode as (m: ActivityMode) => Promise<ActionResult>)('extract');
    },

    async abandonExtract(): Promise<ActionResult> {
      const state = store.getState();
      try {
        await http.request('/activity/clear', {
          method: 'POST',
          body: { nonce: makeNonce('act-clear') },
        });
        serverExtractionActive = false;
        if (state.run.activeMode === 'extract') {
          state.run.activeMode = null;
          state.run.running = false;
        }
        await refreshExtractionFromServer(true);
        store.notifyExternalHydration();
        return { ok: true, message: 'Extraction stopped (server pass progress preserved)' };
      } catch (err) {
        return actionErrorResult(err, 'Could not stop extraction right now.');
      }
    },

    async startDispatchMission(missionId: string, vehicleId?: string, gearIds?: string[]): Promise<ActionResult> {
      if (!missionId) return { ok: false, message: 'Select a dispatch offer first.' };
      const state = store.getState();
      const offer = state.dispatch.find((m) => m.id === missionId);
      const isCourier = offer?.kind === 'courier';
      try {
        const res = await http.request<ChefDispatchResponse>('/dispatch/start', {
          method: 'POST',
          body: {
            nonce: makeNonce('dispatch-start'),
            offerId: missionId,
            ...(isCourier
              ? { vehicleItemId: vehicleId || null }
              : { itemIds: Array.isArray(gearIds) ? gearIds : [] }),
          },
        });
        if (res?.dispatch) applyDispatchView(res.dispatch);
        await refreshProfileAndItems();
        store.notifyExternalHydration();
        return {
          ok: true,
          message: isCourier
            ? `Dispatched Courier contract (${offer?.title ?? 'active'})`
            : `Dispatched Foot contract (${offer?.title ?? 'active'})`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not start dispatch contract right now.');
      }
    },

    async cancelDispatchMission(missionId: string): Promise<ActionResult> {
      if (!missionId) return { ok: false, message: 'Dispatch mission not found.' };
      try {
        const res = await http.request<ChefDispatchResponse>('/dispatch/recall', {
          method: 'POST',
          body: {
            nonce: makeNonce('dispatch-recall'),
            missionId,
          },
        });
        if (res?.settlement?.profile) applyProfileSnapshot(res.settlement.profile);
        if (res?.dispatch) applyDispatchView(res.dispatch);
        await refreshProfileAndItems();
        store.notifyExternalHydration();
        const s = res?.settlement;
        const cr = Math.max(0, Math.trunc(toFiniteNum(s?.payout?.credits ?? s?.credits_paid ?? s?.credits) ?? 0));
        const sc = Math.max(0, Math.trunc(toFiniteNum(s?.payout?.scrap ?? s?.scrap_paid ?? s?.scrap) ?? 0));
        const parts: string[] = ['Contract recalled'];
        if (cr > 0) parts.push(`+${cr.toLocaleString()} Cr`);
        if (sc > 0) parts.push(`+${sc.toLocaleString()} Scrap`);
        parts.push('gear unlocked');
        return { ok: true, message: parts.join(' · ') };
      } catch (err) {
        return actionErrorResult(err, 'Could not recall dispatch contract right now.');
      }
    },

    async claimDispatchMission(_missionId: string): Promise<ActionResult> {
      // Chef settles due dispatch missions automatically on GET /api/dispatch/me.
      try {
        const beforeActive = store.getState().dispatch.filter((m) => m.status === 'active' || m.status === 'ready').length;
        const res = await http.request<ChefDispatchResponse>('/dispatch/me');
        if (res?.dispatch) applyDispatchView(res.dispatch);
        await refreshProfileAndItems();
        store.notifyExternalHydration();
        const afterActive = store.getState().dispatch.filter((m) => m.status === 'active' || m.status === 'ready').length;
        const settled = Math.max(0, beforeActive - afterActive);
        return {
          ok: true,
          message:
            settled > 0
              ? `Settled ${settled} completed dispatch contract${settled === 1 ? '' : 's'} & unlocked gear`
              : 'Dispatch board synced with server',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not sync dispatch contracts right now.');
      }
    },

    async redealDispatchOffers(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefDispatchResponse>('/dispatch/reroll', {
          method: 'POST',
          body: {
            nonce: makeNonce('dispatch-reroll'),
          },
        });
        if (res?.dispatch) applyDispatchView(res.dispatch);
        const profile = await http.request<ChefProfileRow>('/profile/me').catch(() => null);
        if (profile) applyProfileSnapshot(profile);
        store.notifyExternalHydration();
        const cost = Math.max(0, Math.trunc(toFiniteNum(res?.rerolled?.credits_charged) ?? 0));
        return {
          ok: true,
          message: cost > 0 ? `Re-dealt dispatch board (-${cost.toLocaleString()} Cr)` : 'Re-dealt dispatch board',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not re-deal dispatch offers right now.');
      }
    },

    // =========================================================================
    // Slice 7: Player Market, Marla Quill Vendor, Service Boards & Standing
    // =========================================================================

    async buyMarketListing(listingId: string): Promise<ActionResult> {
      if (!listingId) return { ok: false, message: 'Listing not found.' };
      const state = store.getState();
      const target = state.market.listings.find((l) => l.id === listingId);
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-accept', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-buy'),
            listing_id: listingId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        const totalPaid =
          listingTotalPriceById.get(listingId) ?? (target ? target.unitPriceCr * target.qty : 0);
        if (target) {
          state.market.history.unshift({
            id: `tr_${Date.now().toString(36)}`,
            ts: Date.now(),
            side: 'buy',
            itemName: target.itemName,
            priceCr: totalPaid,
            counterparty: target.seller,
          });
          if (state.market.history.length > 40) state.market.history.length = 40;
        }
        state.market.listings = state.market.listings.filter((l) => l.id !== listingId);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: target
            ? `Bought ${target.itemName} for ${totalPaid.toLocaleString()} Cr`
            : 'Purchase complete',
        };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          void refreshMarketAndBoardsFromServer();
        }
        return actionErrorResult(err, 'Could not complete market purchase right now.');
      }
    },

    async listItemOnMarket(itemId: string, priceCr: number): Promise<ActionResult> {
      if (!itemId) return { ok: false, message: 'Select an unlocked item to list.' };
      const price = Math.max(1, Math.round(priceCr));
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-create', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-list-item'),
            item_id: itemId,
            price_credits: price,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Listed ${item?.name ?? 'item'} for ${price.toLocaleString()} Cr (25 Scrap deposit)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not list item on the Player Market.');
      }
    },

    async listStackOnMarket(stackId: string, qty: number, priceCr: number): Promise<ActionResult> {
      const state = store.getState();
      const stk = state.stacks.find((s) => s.id === stackId);
      const q = Math.max(1, Math.trunc(qty));
      const totalPrice = Math.max(1, Math.round(priceCr * q));
      if (!stk) return { ok: false, message: 'Stack item not found.' };

      try {
        let res: ChefOpResponse;
        if (stk.category === 'consumable') {
          const batch = findConsumableBatchFor(stk.id, q);
          if (!batch) {
            // If guest, still let the server's 403 surface via requiresAuth if appropriate
            if (state.account.isGuest) {
              return { ok: false, requiresAuth: true, message: 'Sign in with an account to use the Player Market.' };
            }
            return {
              ok: false,
              message: `No single ${stk.name} batch of x${q} is synced yet. Buy or craft a fresh stack, or try a smaller quantity.`,
            };
          }
          res = await http.request<ChefOpResponse>('/ops/market-create-consumable', {
            method: 'POST',
            body: {
              nonce: makeNonce('mkt-list-cons'),
              batch_id: batch.id,
              quantity: q,
              price_credits: totalPrice,
            },
          });
        } else if (stk.category === 'essence') {
          res = await http.request<ChefOpResponse>('/ops/market-create-essence', {
            method: 'POST',
            body: {
              nonce: makeNonce('mkt-list-ess'),
              essence_id: stk.id,
              quantity: q,
              price_credits: totalPrice,
            },
          });
        } else {
          res = await http.request<ChefOpResponse>('/ops/market-create-material', {
            method: 'POST',
            body: {
              nonce: makeNonce('mkt-list-mat'),
              material_id: stk.id,
              quantity: q,
              price_credits: totalPrice,
            },
          });
        }
        if (res?.profile) applyProfileSnapshot(res.profile);
        await refreshMarketAndBoardsFromServer().catch(() => false);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Listed ${q}x ${stk.name} for ${totalPrice.toLocaleString()} Cr (25 Scrap deposit)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not list stack on the Player Market.');
      }
    },

    async listScrapOnMarket(qty: number, priceCr: number): Promise<ActionResult> {
      const q = Math.max(1, Math.trunc(qty));
      const totalPrice = Math.max(1, Math.round(priceCr * q));
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-create-material', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-list-scrap'),
            material_id: 'Scrap',
            quantity: q,
            price_credits: totalPrice,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await refreshMarketAndBoardsFromServer().catch(() => false);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Listed ${q.toLocaleString()} Scrap for ${totalPrice.toLocaleString()} Cr (25 Scrap deposit)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not list Scrap on the Player Market.');
      }
    },

    async listCoreOnMarket(qty: number, priceCr: number): Promise<ActionResult> {
      const q = Math.max(1, Math.trunc(qty));
      const totalPrice = Math.max(1, Math.round(priceCr * q));
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-create-core', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-list-core'),
            quantity: q,
            price_credits: totalPrice,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        await refreshMarketAndBoardsFromServer().catch(() => false);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Listed ${q}x Legendary Core for ${totalPrice.toLocaleString()} Cr (25 Scrap deposit)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not list Legendary Cores on the Player Market.');
      }
    },

    async listSkinOnMarket(skinId: string, priceCr: number): Promise<ActionResult> {
      const state = store.getState();
      if (state.account.isGuest) {
        return { ok: false, requiresAuth: true, message: 'Sign in with an account to use the Player Market.' };
      }
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(skinId);
      if (!isUuid) {
        return {
          ok: false,
          message: 'Account-bound skins cannot be listed on the Player Market.',
        };
      }
      const price = Math.max(1, Math.round(priceCr));
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-create', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-list-skin'),
            item_id: skinId,
            price_credits: price,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        await refreshMarketAndBoardsFromServer().catch(() => false);
        store.notifyExternalHydration();
        return { ok: true, message: `Listed cosmetic for ${price.toLocaleString()} Cr (25 Scrap deposit)` };
      } catch (err) {
        return actionErrorResult(err, 'Could not list cosmetic on the Player Market.');
      }
    },

    async cancelMyListing(listingId: string): Promise<ActionResult> {
      if (!listingId) return { ok: false, message: 'Listing not found.' };
      const state = store.getState();
      const meta = listingMetaById.get(listingId);
      const existing = state.market.listings.find((l) => l.id === listingId);
      try {
        const res = await http.request<ChefOpResponse>('/ops/market-cancel', {
          method: 'POST',
          body: {
            nonce: makeNonce('mkt-cancel'),
            listing_id: listingId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        const returnedItemId = res?.item?.id ?? meta?.itemId;
        if (meta || existing) {
          const kind = meta?.kind ?? 'gear';
          const itemName = meta?.itemName ?? existing?.itemName ?? 'Listing';
          const qty = meta?.qty ?? existing?.qty ?? 1;
          const unitPrice = meta?.unitPriceCr ?? existing?.unitPriceCr ?? 500;
          lastCanceledMarketMeta = {
            kind,
            itemName,
            priceCr: unitPrice,
            qty,
            itemId: returnedItemId,
            stackId: meta?.stackId ?? existing?.stackId,
            skinId: meta?.skinId ?? existing?.skinId,
          };
          state.market.lastCanceledListing = { ...lastCanceledMarketMeta };
        }
        state.market.listings = state.market.listings.filter((l) => l.id !== listingId);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Canceled ${meta?.itemName ?? existing?.itemName ?? 'listing'} · 25 Scrap deposit burned`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not cancel listing right now.');
      }
    },

    async relistLastCanceled(): Promise<ActionResult> {
      const last = lastCanceledMarketMeta ?? store.getState().market.lastCanceledListing;
      if (!last) return { ok: false, message: 'No recently canceled listing to relist.' };
      let res: ActionResult;
      if (last.kind === 'gear' && last.itemId) {
        res = await (liveService.listItemOnMarket as (id: string, p: number) => Promise<ActionResult>)(
          last.itemId,
          last.priceCr,
        );
      } else if (last.kind === 'stack' && last.stackId) {
        res = await (liveService.listStackOnMarket as (id: string, q: number, p: number) => Promise<ActionResult>)(
          last.stackId,
          last.qty,
          last.priceCr,
        );
      } else if (last.kind === 'scrap') {
        res = await (liveService.listScrapOnMarket as (q: number, p: number) => Promise<ActionResult>)(
          last.qty,
          last.priceCr,
        );
      } else if (last.kind === 'core') {
        res = await (liveService.listCoreOnMarket as (q: number, p: number) => Promise<ActionResult>)(
          last.qty,
          last.priceCr,
        );
      } else if (last.kind === 'skin' && (last.itemId || last.skinId)) {
        res = await (liveService.listSkinOnMarket as (id: string, p: number) => Promise<ActionResult>)(
          last.itemId ?? last.skinId!,
          last.priceCr,
        );
      } else {
        return { ok: false, message: 'Item is no longer available to relist.' };
      }
      if (res.ok) {
        lastCanceledMarketMeta = null;
        store.getState().market.lastCanceledListing = null;
        store.notifyExternalHydration();
      }
      return res;
    },

    async buyVendorStaple(stackId: string, qty: number): Promise<ActionResult> {
      const q = Math.max(1, Math.trunc(qty || 1));
      const staple = VENDOR_STAPLES.find((s) => s.stackId === stackId);
      try {
        const res = await http.request<ChefOpResponse & { total_price?: number; item_key?: string }>('/ops/vendor-buy', {
          method: 'POST',
          body: {
            nonce: makeNonce('vend-buy'),
            item_key: stackId,
            quantity: q,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.total_price);
        return {
          ok: true,
          message:
            paid !== null
              ? `Bought ${q}x ${staple?.name ?? stackId} (-${paid.toLocaleString()} Cr)`
              : `Bought ${q}x ${staple?.name ?? stackId}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not complete vendor purchase right now.');
      }
    },

    async buyVendorToCap(stackId: string): Promise<ActionResult> {
      const state = store.getState();
      const owned = state.stacks.find((s) => s.id === stackId)?.qty ?? 0;
      const cap = state.market.vendorBuyCaps[stackId] ?? 10;
      const needed = Math.max(0, cap - owned);
      if (needed <= 0) return { ok: false, message: 'Already at or above buy cap.' };
      return (liveService.buyVendorStaple as (id: string, q: number) => Promise<ActionResult>)(stackId, needed);
    },

    async buyVendorDaily(): Promise<ActionResult> {
      const daily = getChefVendorDailyStock().itemOfTheDay;
      try {
        const res = await http.request<ChefOpResponse & { total_price?: number }>('/ops/vendor-buy', {
          method: 'POST',
          body: {
            nonce: makeNonce('vend-daily'),
            item_key: daily.itemKey,
            quantity: 1,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.total_price) ?? daily.discountedPriceCr;
        return {
          ok: true,
          message: `Bought Item of the Day: ${daily.name} (-${paid.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not buy today’s featured deal right now.');
      }
    },

    async buyVendorRotating(rotatingId: string): Promise<ActionResult> {
      const dailyStock = getChefVendorDailyStock();
      // Support both canonical Chef item_key ('CorrosiveAmmo', 'IgnitionFluid') and legacy 'rot_1..3' index
      let itemKey = rotatingId;
      let label = rotatingId;
      const direct = dailyStock.rotating.find((r) => r.id === rotatingId || r.itemKey === rotatingId);
      if (direct) {
        itemKey = direct.itemKey;
        label = direct.name;
      } else if (rotatingId.startsWith('rot_')) {
        const idx = Math.max(0, Number.parseInt(rotatingId.slice(4), 10) - 1);
        const slot = dailyStock.rotating[idx];
        if (slot) {
          itemKey = slot.itemKey;
          label = slot.name;
        }
      }
      try {
        const res = await http.request<ChefOpResponse & { total_price?: number }>('/ops/vendor-buy', {
          method: 'POST',
          body: {
            nonce: makeNonce('vend-rot'),
            item_key: itemKey,
            quantity: 1,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.total_price);
        return {
          ok: true,
          message: paid !== null ? `Bought ${label} (-${paid.toLocaleString()} Cr)` : `Bought ${label}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not buy rotating stock right now.');
      }
    },

    async vendorBuybackItem(itemId: string): Promise<ActionResult> {
      if (!itemId) return { ok: false, message: 'Select an item to sell.' };
      const state = store.getState();
      const item = state.inventory.find((i) => i.id === itemId);
      try {
        const res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
          method: 'POST',
          body: {
            nonce: makeNonce('vend-sell-gear'),
            kind: 'gear',
            item_id: itemId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        else {
          removeGear(itemId);
        }
        store.notifyExternalHydration();
        const payout = toFiniteNum(res?.total_payout) ?? 0;
        return {
          ok: true,
          message: `Sold ${item?.name ?? 'gear'} to Marla Quill (+${payout.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not sell item to Marla Quill right now.');
      }
    },

    async vendorSellStack(stackId: string, qty: number): Promise<ActionResult> {
      const state = store.getState();
      const stk = state.stacks.find((s) => s.id === stackId);
      const q = Math.max(1, Math.trunc(qty || 1));
      if (!stk || stk.qty < q) return { ok: false, message: 'Not enough quantity to sell.' };
      try {
        let res: ChefOpResponse & { total_payout?: number };
        if (stk.category === 'consumable') {
          const batch = findConsumableBatchFor(stk.id, q);
          if (!batch) {
            return {
              ok: false,
              message: `No synced ${stk.name} batch is available to sell right now. Buy or craft a unit first to sync batch IDs.`,
            };
          }
          res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
            method: 'POST',
            body: {
              nonce: makeNonce('vend-sell-cons'),
              kind: 'consumable',
              batch_id: batch.id,
              quantity: q,
            },
          });
        } else {
          const vendorMat = CHEF_VENDOR_MATERIALS.find((m) => m.id === stk.id);
          if (!vendorMat) {
            return { ok: false, message: `Marla Quill does not buy ${stk.name}.` };
          }
          res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
            method: 'POST',
            body: {
              nonce: makeNonce('vend-sell-mat'),
              kind: 'material',
              material_id: stk.id,
              quantity: q,
            },
          });
        }
        if (res?.profile) applyProfileSnapshot(res.profile);
        store.notifyExternalHydration();
        const payout = toFiniteNum(res?.total_payout) ?? 0;
        return {
          ok: true,
          message: `Sold ${q}x ${stk.name} (+${payout.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not sell stack to Marla Quill right now.');
      }
    },

    async vendorSellAllStacks(): Promise<ActionResult<{ count: number; credits: number }>> {
      const state = store.getState();
      const vendorMatIds = new Set(CHEF_VENDOR_MATERIALS.map((m) => m.id));
      let totalCount = 0;
      let totalCredits = 0;

      // 1. Sell synced consumable batches
      const batchesSnapshot = [...consumableBatches].filter((b) => b.quantity > 0);
      for (const batch of batchesSnapshot) {
        try {
          const res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
            method: 'POST',
            body: {
              nonce: makeNonce('vend-sell-all-c'),
              kind: 'consumable',
              batch_id: batch.id,
              quantity: batch.quantity,
            },
          });
          if (res?.profile) applyProfileSnapshot(res.profile);
          totalCount += batch.quantity;
          totalCredits += toFiniteNum(res?.total_payout) ?? 0;
        } catch {
          // Skip unsellable or already-consumed batches and continue
        }
      }

      // 2. Sell vendor-accepted materials and essences (never Scrap)
      const matStacks = state.stacks.filter(
        (s) => (s.category === 'material' || s.category === 'essence') && s.qty > 0 && vendorMatIds.has(s.id),
      );
      for (const stk of matStacks) {
        try {
          const res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
            method: 'POST',
            body: {
              nonce: makeNonce('vend-sell-all-m'),
              kind: 'material',
              material_id: stk.id,
              quantity: stk.qty,
            },
          });
          if (res?.profile) applyProfileSnapshot(res.profile);
          totalCount += stk.qty;
          totalCredits += toFiniteNum(res?.total_payout) ?? 0;
        } catch {
          // Skip and continue
        }
      }

      store.notifyExternalHydration();
      if (totalCount === 0) {
        return { ok: false, message: 'No vendor-sellable stacks in stock.' };
      }
      return {
        ok: true,
        message: `Sold ${totalCount}x stacks to Marla Quill (+${totalCredits.toLocaleString()} Cr)`,
        data: { count: totalCount, credits: totalCredits },
      };
    },

    async sellAllJunk(): Promise<ActionResult<{ count: number; credits: number }>> {
      const state = store.getState();
      const junkItems = state.inventory.filter((i) => !i.locked && i.junk);
      if (junkItems.length === 0) {
        return { ok: false, message: 'No unlocked junk gear to sell.' };
      }
      let soldCount = 0;
      let totalCredits = 0;
      for (const item of junkItems) {
        try {
          const res = await http.request<ChefOpResponse & { total_payout?: number }>('/ops/vendor-sell', {
            method: 'POST',
            body: {
              nonce: makeNonce('vend-sell-junk'),
              kind: 'gear',
              item_id: item.id,
            },
          });
          if (res?.profile) applyProfileSnapshot(res.profile);
          if (res?.item) applyItemRow(res.item);
          else {
            removeGear(item.id);
          }
          soldCount += 1;
          totalCredits += toFiniteNum(res?.total_payout) ?? 0;
        } catch {
          // Continue selling remaining junk items
        }
      }
      scheduleSnapshotSave();
      store.notifyExternalHydration();
      if (soldCount === 0) {
        return { ok: false, message: 'Could not sell junk items right now.' };
      }
      return {
        ok: true,
        message: `Sold ${soldCount} junk item${soldCount === 1 ? '' : 's'} to Marla Quill (+${totalCredits.toLocaleString()} Cr)`,
        data: { count: soldCount, credits: totalCredits },
      };
    },

    async postServiceTicket(
      board: 'repair' | 'shield',
      targetId: string,
      rewardCr: number,
      toBehavior?: ShieldBehavior,
    ): Promise<ActionResult> {
      if (!targetId) {
        return { ok: false, message: board === 'repair' ? 'Select a vehicle to repair.' : 'Select a shield to recalibrate.' };
      }
      const price = Math.max(1, Math.round(rewardCr));
      try {
        let res: ChefOpResponse;
        if (board === 'repair') {
          res = await http.request<ChefOpResponse>('/ops/repair-post', {
            method: 'POST',
            body: {
              nonce: makeNonce('repair-post'),
              item_id: targetId,
              price_credits: price,
            },
          });
        } else {
          const chefBehavior = (toBehavior ?? 'Nova').toLowerCase();
          res = await http.request<ChefOpResponse>('/ops/shieldtech-post', {
            method: 'POST',
            body: {
              nonce: makeNonce('shield-post'),
              item_id: targetId,
              to_behavior: chefBehavior,
              price_credits: price,
            },
          });
        }
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: `Posted ${board === 'repair' ? 'Repair' : 'Shield Tech'} ticket (${price.toLocaleString()} Cr escrowed)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not post service ticket right now.');
      }
    },

    async postServiceTicketWithTip(
      board: 'repair' | 'shield',
      targetId: string,
      rewardCr: number,
      tipCr: number,
      toBehavior?: ShieldBehavior,
    ): Promise<ActionResult> {
      // Chef has a single price_credits escrow field; fold reward + tip into price_credits.
      const totalPrice = Math.max(1, Math.round(rewardCr + Math.max(0, tipCr || 0)));
      return (
        liveService.postServiceTicket as (
          b: 'repair' | 'shield',
          t: string,
          r: number,
          tb?: ShieldBehavior,
        ) => Promise<ActionResult>
      )(board, targetId, totalPrice, toBehavior);
    },

    async cancelServiceTicket(ticketId: string): Promise<ActionResult> {
      if (!ticketId) return { ok: false, message: 'Service ticket not found.' };
      const state = store.getState();
      const meta = serviceTicketMetaById.get(ticketId);
      const board: 'repair' | 'shield' =
        meta?.board ??
        (state.market.shieldBoard.some((t) => t.id === ticketId) ? 'shield' : 'repair');
      try {
        const endpoint = board === 'repair' ? '/ops/repair-cancel' : '/ops/shieldtech-cancel';
        const res = await http.request<ChefOpResponse>(endpoint, {
          method: 'POST',
          body: {
            nonce: makeNonce(`${board}-cancel`),
            job_id: ticketId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return { ok: true, message: 'Service ticket canceled and item returned.' };
      } catch (err) {
        return actionErrorResult(err, 'Could not cancel service ticket right now.');
      }
    },

    async reclaimExpiredTicket(ticketId: string): Promise<ActionResult> {
      if (!ticketId) return { ok: false, message: 'Service ticket not found.' };
      const state = store.getState();
      const meta = serviceTicketMetaById.get(ticketId);
      const board: 'repair' | 'shield' =
        meta?.board ??
        (state.market.shieldBoard.some((t) => t.id === ticketId) ? 'shield' : 'repair');
      try {
        const endpoint = board === 'repair' ? '/ops/repair-reclaim' : '/ops/shieldtech-reclaim';
        const res = await http.request<ChefOpResponse>(endpoint, {
          method: 'POST',
          body: {
            nonce: makeNonce(`${board}-reclaim`),
            job_id: ticketId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshItemsFromServer().catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return { ok: true, message: 'Reclaimed stalled service ticket.' };
      } catch (err) {
        return actionErrorResult(err, 'Could not reclaim service ticket right now.');
      }
    },

    async acceptAndDeliverTicket(ticketId: string): Promise<ActionResult> {
      if (!ticketId) return { ok: false, message: 'Service ticket not found.' };
      const state = store.getState();
      const meta = serviceTicketMetaById.get(ticketId);
      const board: 'repair' | 'shield' =
        meta?.board ??
        (state.market.shieldBoard.some((t) => t.id === ticketId) ? 'shield' : 'repair');
      const isAlreadyAcceptedByMe = Boolean(meta?.isProvider && meta.status === 'active');

      try {
        if (isAlreadyAcceptedByMe) {
          // Step 2: Finish an accepted job (pays pro-rata minus 5% fee)
          const finishEndpoint = board === 'repair' ? '/ops/repair-finish' : '/ops/shieldtech-finish';
          const res = await http.request<ChefOpResponse & { paid_credits?: number }>(finishEndpoint, {
            method: 'POST',
            body: {
              nonce: makeNonce(`${board}-finish`),
              job_id: ticketId,
            },
          });
          if (res?.profile) applyProfileSnapshot(res.profile);
          await Promise.all([
            refreshMarketAndBoardsFromServer().catch(() => false),
            refreshWorkshopFromServer(false).catch(() => {}),
          ]);
          store.notifyExternalHydration();
          const paid = toFiniteNum(res?.paid_credits);
          return {
            ok: true,
            message:
              paid !== null
                ? `Finished service job (+${paid.toLocaleString()} Cr after 5% fee)`
                : 'Finished service job',
          };
        }

        // Step 1: Accept the open ticket (escrows kits/cores), then switch active action to workshop_service
        const acceptEndpoint = board === 'repair' ? '/ops/repair-accept' : '/ops/shieldtech-accept';
        const acceptBody: Record<string, unknown> = {
          nonce: makeNonce(`${board}-accept`),
          job_id: ticketId,
        };
        if (board === 'repair') {
          const kitOrder = ['PatchKit', 'ReinforcedPatchKit', 'NanoRepairKit'];
          acceptBody.item_key =
            kitOrder.find((k) => (state.stacks.find((s) => s.id === k)?.qty ?? 0) > 0) ?? 'PatchKit';
        }
        const acceptRes = await http.request<ChefOpResponse>(acceptEndpoint, {
          method: 'POST',
          body: acceptBody,
        });
        if (acceptRes?.profile) applyProfileSnapshot(acceptRes.profile);

        // Immediately start workshop_service targeting this job so work accrues
        await http
          .request('/activity/set', {
            method: 'POST',
            body: {
              nonce: makeNonce('act-svc'),
              activity_kind: 'workshop_service',
              target_type: board === 'repair' ? 'repair_job' : 'shieldtech_job',
              target_id: ticketId,
              target_label: board === 'repair' ? 'Repair Contract' : 'Shield Tech Contract',
              scene_key: 'workshop',
            },
          })
          .catch(() => {});
        state.run.activeMode = 'craft';
        state.run.running = true;

        await Promise.all([
          refreshMarketAndBoardsFromServer().catch(() => false),
          refreshWorkshopFromServer(false).catch(() => {}),
        ]);
        store.notifyExternalHydration();
        return {
          ok: true,
          message: 'Accepted contract & started workshop service — tap Finish once progress accrues.',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not process service ticket right now.');
      }
    },

    async turnInRepGear(_maker: ManufacturerId, itemId: string): Promise<ActionResult> {
      if (!itemId) return { ok: false, message: 'Select an unlocked item to turn in.' };
      try {
        const res = await http.request<ChefStandingResponse>('/standing/turn-in', {
          method: 'POST',
          body: {
            nonce: makeNonce('rep-turnin'),
            itemId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        else removeGear(itemId);
        if (res?.standing) applyStandingView(res.standing);
        store.notifyExternalHydration();
        const awarded = toFiniteNum(res?.turnedIn?.standingAwarded) ?? 0;
        const mfr = res?.turnedIn?.manufacturer ?? '';
        return {
          ok: true,
          message:
            awarded > 0
              ? `Turned in gear: +${awarded.toLocaleString()} ${mfr} Standing`
              : 'Gear turned in for Manufacturer Standing',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not turn in gear for standing right now.');
      }
    },

    async rankUpManufacturer(maker: ManufacturerId): Promise<ActionResult> {
      const chefMaker = toChefManufacturer(maker);
      const state = store.getState();
      // Check if next rank requires a tribute item (ranks 3-5: Rare / Epic / Epic of that manufacturer)
      const mView = lastStandingView?.manufacturers?.find(
        (m) => fromChefManufacturer(m.manufacturer) === maker,
      );
      const minRarityStr = mView?.nextRank?.tributeMinRarity ?? null;
      let tributeItemId: string | null = null;
      if (minRarityStr) {
        const minIdx = RARITY_ORDER.indexOf(fromChefRarity(minRarityStr));
        const equippedIds = new Set(
          Object.values(state.hunters[state.activeHunterId]?.loadout ?? {}).filter(Boolean),
        );
        const candidates = state.inventory
          .filter(
            (i) =>
              !i.locked &&
              !equippedIds.has(i.id) &&
              i.manufacturer === maker &&
              RARITY_ORDER.indexOf(i.rarity) >= minIdx,
          )
          .sort(
            (a, b) =>
              RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity) ||
              a.stats.power - b.stats.power,
          );
        tributeItemId = candidates[0]?.id ?? null;
      }

      try {
        const res = await http.request<ChefStandingResponse>('/standing/rank-up', {
          method: 'POST',
          body: {
            nonce: makeNonce('rep-rankup'),
            manufacturer: chefMaker,
            ...(tributeItemId ? { tributeItemId } : {}),
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.item) applyItemRow(res.item);
        if (res?.standing) applyStandingView(res.standing);
        store.notifyExternalHydration();
        const newRank = toFiniteNum(res?.rankedUp?.newRank) ?? state.market.repRanks[maker];
        const tributeCr = toFiniteNum(res?.rankedUp?.tributeCredits) ?? 0;
        return {
          ok: true,
          message: `${chefMaker} Rank ${newRank} unlocked (-${tributeCr.toLocaleString()} Cr tribute)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not rank up Manufacturer Standing right now.');
      }
    },

    async buyRepShelfItem(shelfId: string): Promise<ActionResult> {
      // Map either canonical 'shelf:Maker' or legacy 'shelf_1..4' to Chef offerKey
      const offerKey = shelfId.startsWith('shelf:')
        ? shelfId
        : (() => {
            const found = REP_SHELF_ITEMS.find((s) => s.id === shelfId);
            return found ? `shelf:${toChefManufacturer(found.maker)}` : shelfId;
          })();
      try {
        const res = await http.request<ChefStandingResponse>('/standing/buy', {
          method: 'POST',
          body: {
            nonce: makeNonce('rep-shelf'),
            offerKey,
            quantity: 1,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.standing) applyStandingView(res.standing);
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.bought?.totalPrice) ?? 0;
        const itemLabel = res?.bought?.consumableType ?? 'Rep Shelf item';
        return {
          ok: true,
          message: `Bought ${itemLabel} from Rep Shelf (-${paid.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not purchase Rep Shelf item right now.');
      }
    },

    async openRank4Crate(maker: ManufacturerId): Promise<ActionResult> {
      const chefMaker = toChefManufacturer(maker);
      try {
        const res = await http.request<ChefStandingResponse>('/standing/buy', {
          method: 'POST',
          body: {
            nonce: makeNonce('rep-crate'),
            offerKey: `crate:${chefMaker}`,
            quantity: 1,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.standing) applyStandingView(res.standing);
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.bought?.totalPrice) ?? 0;
        return {
          ok: true,
          message: `Opened ${chefMaker} Rank-4 Parts Crate (-${paid.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not buy Rank-4 Parts Crate right now.');
      }
    },

    async claimWeeklySignatureOrder(maker?: ManufacturerId): Promise<ActionResult> {
      const state = store.getState();
      let targetMaker: ManufacturerId | null = maker ?? null;
      if (!targetMaker && lastStandingView?.manufacturers) {
        const ready = lastStandingView.manufacturers.find((m) => m.order?.available);
        if (ready) targetMaker = fromChefManufacturer(ready.manufacturer);
      }
      if (!targetMaker) {
        const rank5 = (Object.entries(state.market.repRanks) as Array<[ManufacturerId, number]>).find(
          ([, r]) => r >= 5,
        );
        targetMaker = rank5?.[0] ?? 'redline';
      }
      const chefMaker = toChefManufacturer(targetMaker);
      try {
        const res = await http.request<ChefStandingResponse>('/standing/order', {
          method: 'POST',
          body: {
            nonce: makeNonce('rep-order'),
            manufacturer: chefMaker,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        const orderedItem = res?.item ?? res?.ordered?.item ?? null;
        if (orderedItem) applyItemRow(orderedItem);
        if (res?.standing) applyStandingView(res.standing);
        await refreshItemsFromServer().catch(() => {});
        store.notifyExternalHydration();
        const paid = toFiniteNum(res?.ordered?.totalPrice) ?? 0;
        return {
          ok: true,
          message: `Commissioned ${chefMaker} Signature Order (-${paid.toLocaleString()} Cr)`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not place weekly Signature Order right now.');
      }
    },

    // ---- Slice 8 Wired Methods: Login Streak, Contracts, Collections, Standings, Profile Stats & Showcase Pins ----

    async claimDailyStreak(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefLoginStreakResponse>('/login-streak/claim', {
          method: 'POST',
          body: {},
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.loginStreak) applyLoginStreakView(res.loginStreak);
        store.notifyExternalHydration();
        if (res?.granted?.alreadyClaimed) {
          return { ok: true, message: 'Daily streak reward already claimed today.' };
        }
        const cr = Math.max(0, Math.trunc(toFiniteNum(res?.granted?.creditsAwarded) ?? 0));
        const keys = Math.max(0, Math.trunc(toFiniteNum(res?.granted?.cacheKeysAwarded) ?? 0));
        const parts: string[] = [];
        if (cr > 0) parts.push(`+${cr.toLocaleString()} Cr`);
        if (keys > 0) parts.push(`+${keys} Cache Key${keys === 1 ? '' : 's'}`);
        return {
          ok: true,
          message: parts.length > 0 ? `Daily Streak Claimed: ${parts.join(' · ')}` : 'Daily streak claimed.',
        };
      } catch (err) {
        // Refresh state on 409 so UI reflects current server streak status cleanly.
        const fresh = await http.request<ChefLoginStreakResponse>('/login-streak/me').catch(() => null);
        if (fresh?.loginStreak) {
          applyLoginStreakView(fresh.loginStreak);
          store.notifyExternalHydration();
        }
        return actionErrorResult(err, 'Could not claim daily streak reward right now.');
      }
    },

    async claimContract(contractId: string): Promise<ActionResult> {
      if (!contractId) return { ok: false, message: 'Select a contract to claim.' };
      try {
        const res = await http.request<ChefContractsResponse>('/contracts/claim', {
          method: 'POST',
          body: {
            nonce: makeNonce('contract-claim'),
            instanceId: contractId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.contracts) applyContractsBoard(res.contracts);
        store.notifyExternalHydration();
        const cr = Math.max(0, Math.trunc(toFiniteNum(res?.claimed?.creditsAwarded) ?? 0));
        const sb = res?.claimed?.setBonus;
        let bonusNote = '';
        if (sb && typeof sb === 'object') {
          const sbCr = Math.max(0, Math.trunc(toFiniteNum(sb.creditsAwarded ?? sb.credits) ?? 0));
          const sbKeys = Math.max(0, Math.trunc(toFiniteNum(sb.cacheKeysAwarded ?? sb.cacheKeys) ?? 0));
          const bParts: string[] = [];
          if (sbCr > 0) bParts.push(`+${sbCr.toLocaleString()} Cr`);
          if (sbKeys > 0) bParts.push(`+${sbKeys} Key${sbKeys === 1 ? '' : 's'}`);
          if (bParts.length > 0) bonusNote = ` + Set Bonus (${bParts.join(' · ')})`;
        }
        return {
          ok: true,
          message: `Contract claimed: +${cr.toLocaleString()} Cr${bonusNote}`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not claim contract right now.');
      }
    },

    async claimContractSetBonus(kind: 'daily' | 'weekly'): Promise<ActionResult> {
      try {
        const res = await http.request<ChefContractsResponse>('/contracts/me');
        if (res?.contracts) applyContractsBoard(res.contracts);
        store.notifyExternalHydration();
        const set = kind === 'daily' ? res?.contracts?.daily : res?.contracts?.weekly;
        if (set?.setBonus?.earned) {
          return {
            ok: true,
            message: `${kind === 'daily' ? 'Daily' : 'Weekly'} set bonus was automatically paid when you completed the set.`,
          };
        }
        return {
          ok: false,
          message: `Complete and claim all ${kind} contracts — the set bonus pays automatically.`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not refresh contract set status.');
      }
    },

    async rerollContractSet(kind: 'daily' | 'weekly', instanceId?: string): Promise<ActionResult> {
      const state = store.getState();
      const targetId =
        instanceId && instanceId.trim().length > 0
          ? instanceId.trim()
          : state.claimables.contracts.find((c) => c.kind === kind && !c.claimed && c.progress < c.target)?.id;
      if (!targetId) {
        return { ok: false, message: `No open incomplete ${kind} contract available to reroll.` };
      }
      try {
        const res = await http.request<ChefContractsResponse>('/contracts/reroll', {
          method: 'POST',
          body: {
            nonce: makeNonce('contract-reroll'),
            instanceId: targetId,
          },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        if (res?.contracts) applyContractsBoard(res.contracts);
        store.notifyExternalHydration();
        const cost = Math.max(0, Math.trunc(toFiniteNum(res?.rerolled?.scrapCharged) ?? 0));
        return {
          ok: true,
          message: res?.rerolled?.freeReroll || cost === 0
            ? `Rerolled ${kind} contract (Free).`
            : `Rerolled ${kind} contract (-${cost} Scrap).`,
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not reroll contract right now.');
      }
    },

    async claimWeeklyEarnings(): Promise<ActionResult> {
      try {
        const res = await http.request<ChefWeeklyLeaderboardsResponse>('/leaderboard/weekly');
        if (res) {
          const ids = applyWeeklyLeaderboards(res);
          if (ids.length > 0) void fetchHunterLooks(ids);
        }
        store.notifyExternalHydration();
        if (lastPreviousWeekSettledRewards.length > 0) {
          const totalKeys = lastPreviousWeekSettledRewards.reduce((s, r) => s + r.cacheKeys, 0);
          const summary = lastPreviousWeekSettledRewards
            .map((r) => `${r.raceLabel} #${r.rank}`)
            .join(', ');
          return {
            ok: true,
            message: totalKeys > 0
              ? `Weekly race rewards settled automatically (${summary} · +${totalKeys} Key${totalKeys === 1 ? '' : 's'}).`
              : `Weekly race buff settled automatically (${summary}).`,
          };
        }
        return {
          ok: true,
          message: 'Weekly leaderboard rewards settle automatically after Monday reset.',
        };
      } catch (err) {
        return actionErrorResult(err, 'Could not check weekly standings right now.');
      }
    },

    async togglePinnedProof(proofIdxOrWeaponId: number | string): Promise<ActionResult> {
      const weaponId = typeof proofIdxOrWeaponId === 'string' ? proofIdxOrWeaponId.trim() : '';
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!UUID_RE.test(weaponId)) {
        return { ok: false, message: 'Select an owned weapon to pin to your Trophy Shelf.' };
      }
      const state = store.getState();
      const h = state.hunters[state.activeHunterId];
      const currentPins = [...(h.pinnedWeaponIds ?? [])];
      const existingIdx = currentPins.indexOf(weaponId);
      let nextPins: string[];
      let actionLabel: string;
      if (existingIdx >= 0) {
        nextPins = currentPins.filter((id) => id !== weaponId);
        actionLabel = 'Unpinned weapon from Trophy Shelf.';
      } else {
        if (currentPins.length >= 3) {
          return { ok: false, message: 'Max 3 pinned weapons on your Trophy Shelf. Unpin one first.' };
        }
        nextPins = [...currentPins, weaponId];
        actionLabel = 'Pinned weapon to Trophy Shelf.';
      }
      try {
        const res = await http.request<{ ok: boolean; error?: string; pinned_item_ids?: string[] }>(
          '/profile/showcase-pins',
          {
            method: 'POST',
            body: { item_ids: nextPins },
          },
        );
        if (!res?.ok) {
          return {
            ok: false,
            message: mapValidationDataError(res?.error, 'Could not update Trophy Shelf pins.'),
          };
        }
        const confirmed = Array.isArray(res.pinned_item_ids) ? res.pinned_item_ids : nextPins;
        for (const hid of HUNTER_IDS) {
          state.hunters[hid].pinnedWeaponIds = [...confirmed];
        }
        const statsRes = await http.request<ChefProfileStatsResponse>('/profile/stats').catch(() => null);
        if (statsRes) applyProfileStats(statsRes);
        store.notifyExternalHydration();
        return { ok: true, message: actionLabel };
      } catch (err) {
        return actionErrorResult(err, 'Could not update Trophy Shelf pins right now.');
      }
    },

    async fetchPublicProfile(playerId: string): Promise<PublicProfileSnapshot | null> {
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!UUID_RE.test(playerId)) return null;
      try {
        const row = await http.request<ChefPublicProfileRow>(
          `/players/${encodeURIComponent(playerId)}/public-profile`,
        );
        if (!row?.player_id) return null;
        return {
          playerId: row.player_id,
          username: row.username ?? null,
          displayName: row.display_name ?? null,
          level: Math.max(1, Number(row.level) || 1),
          xp: Math.max(0, Number(row.xp) || 0),
          netWorth: Math.max(0, Number(row.net_worth) || 0),
          totalKills: Math.max(0, Number(row.total_kills) || 0),
          totalDeaths: Math.max(0, Number(row.total_deaths) || 0),
          kdr: row.kill_death_ratio ?? null,
          highestBossTier: Math.max(0, Number(row.highest_boss_tier) || 0),
          totalMasteryXp: Math.max(0, Number(row.total_mastery_xp) || 0),
          highestMasteryLevel: Math.max(0, Number(row.highest_mastery_level) || 0),
          legendaryItems: Math.max(0, Number(row.legendary_items) || 0),
          totalItems: Math.max(0, Number(row.total_items) || 0),
          weaponsOwned: Math.max(0, Number(row.weapons_owned) || 0),
          highestItemLevel: Math.max(0, Number(row.highest_item_level) || 0),
          joinedAt: row.joined_at ?? '',
          lastActiveAt: row.last_active_at ?? '',
          showcase: {
            topWeapons: (row.showcase?.top_weapons ?? [])
              .map((it) => mapServerRowToGear(it, junkItemIds))
              .filter((g): g is GearItem => g !== null),
            pinnedItemIds: row.showcase?.pinned_item_ids ?? [],
            bestEndlessDepth: Math.max(0, Number(row.showcase?.best_endless_depth) || 0),
            cacheRankTokens: Math.max(0, Number(row.showcase?.cache_rank_tokens) || 0),
            cacheRankTotalRanks: Math.max(0, Number(row.showcase?.cache_rank_total_ranks) || 0),
            collectionsDiscovered: Math.max(0, Number(row.showcase?.collections_discovered) || 0),
          },
        };
      } catch {
        return null;
      }
    },

    async fetchLeaderboard(metric: string, period: 'all_time' | 'weekly' | 'daily' = 'all_time'): Promise<boolean> {
      return refreshLeaderboardMetric(metric, period);
    },

    // ---- Client-Only State Selectors & Local UI Mutators (zero mock gameplay) ----

    getState: () => store.getState(),
    subscribe: (listener: () => void) => store.subscribe(listener),
    onStageFx: (listener: (ev: StageFxEvent) => void) => store.onStageFx(listener),
    getComputedStats(hunterId?: HunterId) {
      const stats = store.getComputedStats(hunterId);
      const { run } = store.getState();
      const tick = run.recentTickLogs?.[0];
      // Keep comparisons on the preview model. Only the active roaming
      // rundown can report confirmed, post-mitigation damage for a tick.
      if (hunterId || run.activeMode !== 'roam' || !run.running || run.viewMode !== 'roam'
        || tick?.effectiveDps == null || !Number.isFinite(tick.effectiveDps)) return stats;
      stats.confirmedTick = tick.tickNum;
      stats.dps = tick.effectiveDps;
      stats.dmgPerTick = tick.totalDmg;
      stats.mitigationPct = tick.mitigatedPct;
      stats.ehp = Math.round(run.maxHp / (1 - tick.mitigatedPct / 100));
      for (const [key, detail, value] of [
        ['dps', 'Effective DPS before enemy defense', stats.dps],
        ['dmgPerTick', tick.enemyName || 'No target', stats.dmgPerTick],
        ['mitigation', 'Damage reduction (%)', stats.mitigationPct],
      ] as const) {
        stats.waterfall[key] = [{ bucket: 'Last tick', detail, value, display: String(value) }];
      }
      return stats;
    },
    getClassModBoosts: (hunterId?: HunterId) => store.getClassModBoosts(hunterId),
    getAreaDuel: (areaId: string) => store.getAreaDuel(areaId),
    getCraftingXpPerUnit: (secPerUnit: number) => store.getCraftingXpPerUnit(secPerUnit),
    getMasteryOrbits: () => store.getMasteryOrbits(),
    getEffectiveDps: (item: GearItem, vsPreppedBoss?: boolean) => store.getEffectiveDps(item, vsPreppedBoss),
    getOfflineCapHours: () => store.getOfflineCapHours(),
    getDamageBreakdown: () => store.getDamageBreakdown(),
    getIdleEfficiency: () => store.getIdleEfficiency(),
    getRecipeQualityRange: (baseQuality: number) => store.getRecipeQualityRange(baseQuality),
    previewPresetDiff: (presetId: string) => store.previewPresetDiff(presetId),
    previewEquipDelta: (itemId: string) => store.previewEquipDelta(itemId),
    previewSkillPlanStats: (plannedRanks: Record<string, number>) => store.previewSkillPlanStats(plannedRanks),
    comparePresets: (presetAId: string, presetBId: string) => store.comparePresets(presetAId, presetBId),
    exportBuildSnapshot: () => store.exportBuildSnapshot(),
    exportActivityLog: (format: 'json' | 'csv') => store.exportActivityLog(format),
    getSkinUnlockProgress: (skinId: string) => store.getSkinUnlockProgress(skinId),

    dismissStarterBanner: () => store.dismissStarterBanner(),
    dismissInterruptedAction: () => store.dismissInterruptedAction(),
    setPinnedGoal: (goal: PinnedGoal | null) => store.setPinnedGoal(goal),
    toggleAutoActionSkill: () => store.toggleAutoActionSkill(),
    toggleAutoEquipUpgrades: () => store.toggleAutoEquipUpgrades(),
    toggleAutoRefillConsumables: () => store.toggleAutoRefillConsumables(),
    dismissMajorLoot: () => store.dismissMajorLoot(),
    dismissDisplacement: () => store.dismissDisplacement(),
    dismissResearchCompletion: () => store.dismissResearchCompletion(),
    assignBeltSlot: (role: 'pre' | 'mid' | 'emergency', stackId: string | null) => {
      const res = store.assignBeltSlot(role, stackId);
      scheduleSnapshotSave();
      return res;
    },
    saveInvPreset: (preset: Omit<SavedInvPreset, 'id'>) => {
      const res = store.saveInvPreset(preset);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },
    deleteInvPreset: (presetId: string) => {
      const res = store.deleteInvPreset(presetId);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },
    toggleFavoriteRecipe: (recipeId: string) => {
      const res = store.toggleFavoriteRecipe(recipeId);
      scheduleSnapshotSave();
      return res;
    },
    toggleLegacyRecipes: () => store.toggleLegacyRecipes(),
    toggleWatchlist: (term: string) => {
      const res = store.toggleWatchlist(term);
      if (res.ok) scheduleSnapshotSave();
      return res;
    },
    setVendorBuyCap: (stackId: string, cap: number) => {
      const res = store.setVendorBuyCap(stackId, cap);
      scheduleSnapshotSave();
      return res;
    },
    buyOrToggleSkin: (skinId: string) => store.buyOrToggleSkin(skinId),
    setHunterTint: (tintId: TintId) => store.setHunterTint(tintId),
    markAllNotificationsRead: () => store.markAllNotificationsRead(),
    toggleMilestonesCollapsed: () => store.toggleMilestonesCollapsed(),
    dismissMilestones: () => store.dismissMilestones(),
    reopenMilestones: () => store.reopenMilestones(),
    skipOnboarding: () => store.skipOnboarding(),
    restartOnboarding: () => store.restartOnboarding(),
    dismissFirstFiveMinBanner: () => store.dismissFirstFiveMinBanner(),
    toggleAutoRepeatBossEndless: () => store.toggleAutoRepeatBossEndless(),

    // ---- Cut / Deferred §2 Systems (fail plainly with player-safe message; never mock-backed) ----

    resolveEncounterChoice: (_choiceId: string): ActionResult => ({
      ok: false,
      message: 'Interactive sector encounters are not available in live mode.',
    }),
    dismissEncounter: (): ActionResult => {
      store.getState().run.activeEncounter = null;
      store.notifyExternalHydration();
      return { ok: true };
    },
    rerollSectorMutators: (): ActionResult => ({
      ok: false,
      message: 'Sector mutators are not available in live mode.',
    }),
    cycleSubZone: (): ActionResult => ({
      ok: false,
      message: 'Shifting sub-zones are not available in live mode.',
    }),
    toggleLockMutator: (_mutatorId: SectorMutatorId): ActionResult => ({
      ok: false,
      message: 'Sector mutators are not available in live mode.',
    }),
    moveCraftJob: (_jobId: string, _dir: -1 | 1): ActionResult => ({
      ok: false,
      message: 'Reordering queued workshop jobs is not supported on the live server.',
    }),
    claimWeeklyRepCrate: (): ActionResult => ({
      ok: false,
      message: 'Rank-4 Parts Crates are purchased directly from the Rep Desk.',
    }),
    toggleFollowHandle: (_handle: string): ActionResult => ({
      ok: false,
      message: 'Social follows are not available yet.',
    }),
    toggleRivalHandle: (_handle: string): ActionResult => ({
      ok: false,
      message: 'Rivals are not available yet.',
    }),
    commendHandle: (_handle: string, _kind: CommendationKind): ActionResult => ({
      ok: false,
      message: 'Commendations are not available yet.',
    }),
    setCallsign: (_callsign: string): ActionResult => ({
      ok: false,
      message: 'Callsigns are not available yet. Update your username in Account settings instead.',
    }),
    runArenaDuel: (_opponentHandle: string): ActionResult<ArenaDuelResult> => ({
      ok: false,
      message: 'PvP Arena Duels are not available yet.',
    }),
    respondDistressSignal: (_signalId: string): ActionResult => ({
      ok: false,
      message: 'Distress signals are not available yet.',
    }),
    sendCrewPing: (_pingText: string): ActionResult => ({
      ok: false,
      message: 'Crews are not available yet.',
    }),
    borrowCrewStashItem: (_stashId: string): ActionResult => ({
      ok: false,
      message: 'Crew Stash is not available yet.',
    }),
    returnCrewStashItem: (_stashId: string): ActionResult => ({
      ok: false,
      message: 'Crew Stash is not available yet.',
    }),
    togglePublicLog: (): ActionResult => ({
      ok: false,
      message: 'Public activity feeds are not available yet.',
    }),
    placeAuctionBid: (_listingId: string, _bidCr: number): ActionResult => ({
      ok: false,
      message: 'Auctions are not available yet. Use fixed-price Buy Now listings on the Market.',
    }),
    postBuyOrder: (
      _itemName: string,
      _category: MarketListing['category'],
      _rarity: Rarity,
      _qty: number,
      _unitPriceCr: number,
    ): ActionResult => ({
      ok: false,
      message: 'Buy Orders (WTB) are not available yet.',
    }),
    cancelBuyOrder: (_orderId: string): ActionResult => ({
      ok: false,
      message: 'Buy Orders (WTB) are not available yet.',
    }),
    fulfillBuyOrder: (_orderId: string): ActionResult => ({
      ok: false,
      message: 'Buy Orders (WTB) are not available yet.',
    }),
    submitHaggleOffer: (
      _listingId: string,
      _offerCr: number,
    ): ActionResult<{ status: 'accepted' | 'countered' | 'declined'; counterCr?: number }> => ({
      ok: false,
      message: 'Haggle offers are not available yet.',
    }),
    acceptHaggleCounter: (_offerId: string): ActionResult => ({
      ok: false,
      message: 'Haggle offers are not available yet.',
    }),
    pledgeSyndicate: (_maker: ManufacturerId): ActionResult => ({
      ok: false,
      message: 'Syndicate Wars are not available yet. Manufacturer Standing ladders are independent.',
    }),
    claimSyndicateStipend: (): ActionResult => ({
      ok: false,
      message: 'Syndicate Wars are not available yet.',
    }),
    postRivalBounty: (
      _targetHandle: string,
      _metric: RivalBounty['metric'],
      _targetValue: number,
      _rewardCr: number,
    ): ActionResult => ({
      ok: false,
      message: 'Rival Bounties are not available yet.',
    }),
    claimRivalBounty: (_bountyId: string): ActionResult => ({
      ok: false,
      message: 'Rival Bounties are not available yet.',
    }),
    claimMilestone: async (milestoneId: string): Promise<ActionResult> => {
      if (!milestoneId) return { ok: false, message: 'Select a milestone to claim.' };
      try {
        const res = await http.request<ChefMilestoneClaimResponse>('/milestones/claim', {
          method: 'POST',
          body: { milestoneId },
        });
        if (res?.profile) applyProfileSnapshot(res.profile);
        applyMilestonesView(res);
        store.notifyExternalHydration();
        const rw = res?.rewards;
        const parts: string[] = [];
        const cr = Math.max(0, Math.trunc(toFiniteNum(rw?.credits) ?? 0));
        const sc = Math.max(0, Math.trunc(toFiniteNum(rw?.scrap) ?? 0));
        const keys = Math.max(0, Math.trunc(toFiniteNum(rw?.cacheKeys) ?? 0));
        const tokens = Math.max(0, Math.trunc(toFiniteNum(rw?.cacheRankTokens) ?? 0));
        const fuel = Math.max(0, Math.trunc(toFiniteNum(rw?.fuelCells) ?? 0));
        if (cr > 0) parts.push(`+${cr.toLocaleString()} Cr`);
        if (sc > 0) parts.push(`+${sc.toLocaleString()} Scrap`);
        if (keys > 0) parts.push(`+${keys} Key${keys === 1 ? '' : 's'}`);
        if (tokens > 0) parts.push(`+${tokens} Token${tokens === 1 ? '' : 's'}`);
        if (fuel > 0) parts.push(`+${fuel} Fuel Cell${fuel === 1 ? '' : 's'}`);
        return {
          ok: true,
          message: parts.length > 0 ? `Milestone Claimed: ${parts.join(' · ')}!` : 'Milestone claimed!',
        };
      } catch (err) {
        // Refresh milestone state from server on refusal so UI stays in sync.
        const fresh = await http.request<ChefMilestonesResponse>('/milestones/me').catch(() => null);
        if (fresh) {
          applyMilestonesView(fresh);
          store.notifyExternalHydration();
        }
        return actionErrorResult(err, 'Could not claim milestone right now.');
      }
    },
    claimOnboardingStep: (): ActionResult => ({
      ok: false,
      message: 'Starter supplies are granted automatically by the server when your account is created.',
    }),
  };

  return liveService;
}


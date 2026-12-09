// Chef Live Adapter — Slice 1: Auth, Session Lifecycle & Boot Hydration
//
// Wires Slice 1 IGameService methods to the authoritative Chef backend:
//   - startSession (POST /api/auth/guest, POST /api/ops/initial-bundle, boot hydration)
//   - linkAccount (POST /api/auth/google | /api/auth/apple | /api/auth/register)
//   - setUsername (POST /api/profile/set-username)
//   - signOutToGuest (POST /api/auth/logout + POST /api/auth/guest)
//   - deleteAccountData (POST /api/account/delete)
//   - updateSettings (POST /api/profile/auto-salvage, POST /api/profile/offline-cap,
//                     PUT /api/runtime/snapshot)
//   - Boot hydration reads: GET /api/profile/me, GET /api/runtime/items,
//                           GET /api/activity/me, GET /api/runtime/snapshot,
//                           GET /api/profile/auto-salvage
//
// Deliberately left mock (Slices 2-8): roaming ticks, combat, crafting, market,
// skills, bosses, endless, dispatch, standing, world boss. Those methods delegate
// to the internal MockGameService instance (hybrid pattern) and are tagged with
// the slice that will wire them in SLICE_MAP.

import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { SocialLogin } from '@capgo/capacitor-social-login';
import type { AppleProviderResponse, GoogleLoginResponseOnline } from '@capgo/capacitor-social-login';
import type {
  ActivityMode,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  ManufacturerId,
  MarketTickerEntry,
  Rarity,
  RiskSetting,
  SharedBackendSnapshot,
  ShieldBehavior,
  SyncTickBatch,
  Vehicle,
  WeaponType,
  WorldBossLiveState,
} from '../types';
import type { ActionResult, IGameService } from './service';
import { MockGameService } from './mockService';
import {
  HUNTER_IDS,
  WEEKLY_RACES,
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_MODIFIERS,
  xpToNextLevel,
} from '../data/catalog';
import {
  GLOBAL_DROP_TICKER,
  LIVE_BOSS_ATTEMPTS,
  MASTER_CRAFTER_BOARD,
  PUBLIC_SERVICE_HISTORY,
  SYNDICATE_WAR_BASE,
  type GlobalDropTickerEntry,
  type LiveBossAttemptEntry,
} from '../data/social';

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
    if (error.code === 'rate_limited' || error.status === 429) {
      return 'Too many requests right now. Wait a moment and try again.';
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
    if (error.code === 'not_found' || error.status === 404) return 'Account data could not be found.';
    return fallback;
  }
  return fallback;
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

interface ChefProfileRow {
  id: string;
  username: string | null;
  display_name?: string | null;
  player_level: number;
  player_xp: number;
  credits: number;
  scrap: number;
  cache_tokens: number;
  legendary_cores?: number | null;
  vehicle_fuel?: number | null;
  offline_cap_hours?: number | null;
  active_hunter_id?: string | null;
  account_type?: string | null;
  email?: string | null;
  boss_state?: Record<string, unknown> | null;
}

interface ChefItemRow {
  id: string;
  item_level?: number | string | null;
  rarity?: string | null;
  is_locked?: boolean | null;
  runtime_state?: string | null;
  equipped_slot?: string | null;
  payload?: Record<string, unknown> | null;
  kind?: string | null;
  condition_current?: number | string | null;
  condition_max?: number | string | null;
}

interface ChefActivityRow {
  active_action?: string | null;
  target_id?: string | null;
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

interface ChefSnapshotPayload {
  wlPrefs?: Partial<GameState['settings']>;
  [key: string]: unknown;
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

function mapServerRowToGear(row: ChefItemRow): GearItem | null {
  if (isVehicleRow(row)) return null;
  const payload = row.payload;
  if (!payload || typeof payload !== 'object') return null;

  const slot = inferGearSlot(row, payload);
  const rarity = fromChefRarity(String(payload.rarity ?? row.rarity ?? 'Common'));
  const level = Math.max(1, Number(payload.level ?? row.item_level ?? 1) || 1);
  const element = fromChefElement(String(payload.element ?? 'Kinetic'));
  const manufacturer = fromChefManufacturer(String(payload.manufacturer ?? 'Redline'));
  const power = Math.max(
    1,
    Math.round(Number(payload.combatPower ?? payload.power ?? payload.baseDamage ?? level * 12) || level * 12),
  );
  const rawAffixes = Array.isArray(payload.affixes) ? payload.affixes : [];
  const affixes = rawAffixes.map((a) =>
    typeof a === 'string'
      ? a
      : typeof a === 'object' && a !== null && 'label' in a
        ? String((a as { label?: unknown }).label ?? '')
        : '',
  ).filter(Boolean);

  return {
    id: row.id,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name : `${rarity.toUpperCase()} ${slot}`,
    slot,
    weaponType: typeof payload.weaponType === 'string' ? (payload.weaponType as WeaponType) : undefined,
    rarity,
    level,
    element,
    manufacturer,
    stats: {
      power,
      damage: typeof payload.baseDamage === 'number' ? payload.baseDamage : undefined,
      fireRate: typeof payload.attackSpeed === 'number' ? payload.attackSpeed : undefined,
      critChance: typeof payload.critChance === 'number' ? payload.critChance : undefined,
      shieldCap: typeof payload.hp === 'number' ? payload.hp : undefined,
    },
    affixes,
    legendaryEffect: typeof payload.legendaryEffect === 'string' ? payload.legendaryEffect : undefined,
    shieldBehavior: typeof payload.shieldBehavior === 'string' ? (payload.shieldBehavior as ShieldBehavior) : undefined,
    rollQuality: Math.max(1, Math.min(100, Number(payload.rollQuality ?? 50) || 50)),
    locked: Boolean(row.is_locked),
    createdAt: Date.now(),
    valueCr: Math.max(1, Number(payload.estimatedValue ?? payload.valueCr ?? level * 25) || level * 25),
    salvageScrap: Math.max(1, Number(payload.salvageScrap ?? Math.round(level * 4)) || 4),
  };
}

function mapChefActivityToMode(action: string | null | undefined): ActivityMode | null {
  switch (action) {
    case 'roaming_loot':
      return 'roam';
    case 'crafting':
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
 * Documents which slice owns each IGameService method.
 * Slice 1 methods are live on Chef; Slices 2-8 deliberately delegate to the
 * internal MockGameService until their slice lands.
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
  // Slice 2: Gear, Loadout, Salvage, Reforge, Presets, Vehicles & Caches (MOCK)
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
  // Slice 3: Roaming Loop, 3s Tick Claims, Death/Resurrect & Offline Hold-and-Claim (MOCK)
  advanceTime: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  startMode: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  stopActiveMode: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  resumeLastAction: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  selectRoamArea: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  resurrectNow: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  claimOfflineRecap: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  useBeltSlot: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  useStackItem: 'Slice 3 (Roaming, 3s Claims & Offline Hold-and-Claim)',
  // Slice 4: Hunters, Skill Trees, Action Skills, Cache Rank & Research (MOCK)
  confirmStarterHunter: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  switchHunter: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  spendSkillPoint: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  applyPlannedSkills: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  respecHunterSkills: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  toggleActionSkillSelected: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  spendCacheRankToken: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  enrollResearch: 'Slice 4 (Hunters, Skills, Cache Rank & Research)',
  // Slice 5: Bosses, Endless Mode & Weekly World Boss (MOCK)
  selectBoss: 'Slice 5 (Bosses, Endless & World Boss)',
  setRiskSetting: 'Slice 5 (Bosses, Endless & World Boss)',
  leaveBossFight: 'Slice 5 (Bosses, Endless & World Boss)',
  triggerActionSkill: 'Slice 5 (Bosses, Endless & World Boss)',
  bankEndlessAndLeave: 'Slice 5 (Bosses, Endless & World Boss)',
  attackWorldBoss: 'Slice 5 (Bosses, Endless & World Boss)',
  // Slice 6: Crafting Workshop, Extraction & Dispatch (MOCK)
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
  // Slice 7: Player Market, Marla Quill Vendor, Service Boards & Manufacturer Standing (MOCK)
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
  // Slice 8: Login Streak, Contracts, Collections, Standings, Profile Stats & Mock Retirement (MOCK)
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

export type LiveGameServiceHandle = IGameService & {
  readonly http: ChefHttpClient;
  readonly session: ChefSessionStore;
  hydrateFromChef(): Promise<void>;
};

/**
 * Creates the hybrid LiveGameService (Slice 1 wired to Chef; Slices 2-8
 * delegate to MockGameService while preserving real Chef-hydrated state).
 */
export function createLiveGameService(config: LiveGameServiceConfig = {}): LiveGameServiceHandle {
  const baseUrl = config.baseUrl ?? resolveChefBase();
  const session = new ChefSessionStore({ baseUrl, storage: config.storage });
  const http = new ChefHttpClient({ baseUrl, session });
  const mock = new MockGameService(null);
  // In live mode, the session is not started until restoreSession() finds a
  // stored Chef session or the player starts via startSession() (Play as Guest).
  mock.getState().account.started = false;

  let initialBundleSettledForAccount: string | null = null;
  let snapshotSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSnapshotObject: ChefSnapshotPayload = {};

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

  function scheduleSnapshotSave(): void {
    if (!session.getAccessTokenSync()) return;
    if (snapshotSaveTimer !== null) clearTimeout(snapshotSaveTimer);
    snapshotSaveTimer = setTimeout(() => {
      snapshotSaveTimer = null;
      if (!session.getAccessTokenSync()) return;
      const nextSnapshot: ChefSnapshotPayload = {
        ...lastSnapshotObject,
        wlPrefs: pickDisplayPrefs(mock.getState().settings),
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

    // 2. Parallel canonical reads: runtime items, active activity, display snapshot, auto-salvage.
    const [items, activity, snapshot, autoSalvageRes] = await Promise.all([
      http.request<ChefItemRow[]>('/runtime/items').catch(() => [] as ChefItemRow[]),
      http.request<ChefActivityRow | null>('/activity/me').catch(() => null),
      http.request<ChefSnapshotPayload | null>('/runtime/snapshot').catch(() => null),
      http.request<ChefAutoSalvageResponse>('/profile/auto-salvage').catch(() => null),
    ]);

    const state = mock.getState();

    // 3. Hydrate Account (canonical from session + /api/profile/me)
    const acct = activeSession.account;
    state.account.id = acct.id;
    state.account.email = acct.email ?? profile.email ?? null;
    state.account.isGuest = acct.isGuest;
    state.account.authProvider = acct.isGuest
      ? 'guest'
      : profile.account_type === 'apple'
        ? 'apple'
        : profile.account_type === 'google'
          ? 'google'
          : 'email';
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

    // 4. Hydrate Wallet (canonical from /api/profile/me — NEVER from runtime/snapshot)
    const fuel = Math.max(0, Number(profile.vehicle_fuel ?? 100) || 0);
    state.wallet.credits = Math.max(0, Number(profile.credits ?? 0) || 0);
    state.wallet.scrap = Math.max(0, Number(profile.scrap ?? 0) || 0);
    state.wallet.cacheKeys = Math.max(0, Number(profile.cache_tokens ?? 0) || 0);
    state.wallet.legendaryCores = Math.max(0, Number(profile.legendary_cores ?? 0) || 0);
    state.wallet.vehicleFuel = fuel;
    state.wallet.vehicleFuelMax = Math.max(100, fuel);

    // 5. Hydrate Vehicles & Gear Inventory (canonical from /api/runtime/items)
    const rows = Array.isArray(items) ? items : [];
    const serverVehicles: Vehicle[] = [];
    const serverGear: GearItem[] = [];
    let equippedVehicleId: string | null = null;
    const equippedSlots: Partial<Record<GearSlot, string>> = {};

    for (const row of rows) {
      if (isVehicleRow(row)) {
        const veh = mapServerRowToVehicle(row, state.wallet.vehicleFuel, state.wallet.vehicleFuelMax);
        if (veh) {
          serverVehicles.push(veh);
          if (row.equipped_slot === 'vehicle') equippedVehicleId = veh.id;
        }
      } else {
        const gear = mapServerRowToGear(row);
        if (gear) {
          serverGear.push(gear);
          if (typeof row.equipped_slot === 'string' && VALID_GEAR_SLOTS.has(row.equipped_slot as GearSlot)) {
            equippedSlots[row.equipped_slot as GearSlot] = gear.id;
          }
        }
      }
    }

    state.vehicles = serverVehicles;
    state.equippedVehicleId = equippedVehicleId ?? (serverVehicles[0]?.id ?? null);
    state.inventory = serverGear;
    state.hunters[state.activeHunterId].loadout = equippedSlots;

    // 6. Hydrate Active Activity (from /api/activity/me)
    if (activity) {
      const mode = mapChefActivityToMode(activity.active_action);
      state.run.activeMode = mode;
      if (mode) state.run.viewMode = mode;
      if (activity.active_action === 'roaming_loot' && typeof activity.target_id === 'string' && activity.target_id) {
        state.run.roamAreaId = activity.target_id;
      }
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

    // Recompute combat vitals from hydrated state
    const stats = mock.getComputedStats();
    state.run.maxHp = stats.maxHp;
    state.run.hp = Math.min(state.run.hp || stats.maxHp, stats.maxHp);
    state.run.maxShield = stats.maxShield;
    state.run.shield = Math.min(state.run.shield || stats.maxShield, stats.maxShield);

    mock.notifyExternalHydration();
  }

  // ---- Slice 1 Wired Methods ----

  const slice1Overrides: Partial<LiveGameServiceHandle> = {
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
        if (hunterId && mock.getState().hunters[hunterId]) {
          mock.getState().activeHunterId = hunterId;
        }
        mock.getState().account.starterHunterPicked = !deferredPick;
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
      provider: 'google' | 'apple' | 'register',
      credentials?: { idToken?: string; email?: string; password?: string },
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
        const label = provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : 'Email';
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
        mock.getState().account.handle = confirmed;
        mock.notifyExternalHydration();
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
      mock.resetForFreshSession(true);

      try {
        const guestBody = await http.request<ChefSession>('/auth/guest', {
          method: 'POST',
          auth: false,
        });
        await session.setSession(guestBody);
        await hydrateFromChef();
        return { ok: true, message: 'Signed out to a fresh Guest session.' };
      } catch (err) {
        mock.resetForFreshSession(false);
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
        mock.resetForFreshSession(false);
        return { ok: true, message: 'Account data permanently deleted.' };
      } catch (err) {
        return {
          ok: false,
          message: mapErrorToPlayerMessage(err, 'Could not delete account data. Try again.'),
        };
      }
    },

    async updateSettings(patch: Partial<GameState['settings']>): Promise<ActionResult> {
      mock.updateSettings(patch);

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
  };

  return new Proxy(slice1Overrides, {
    get(target, prop, receiver) {
      if (prop in target) {
        const val = Reflect.get(target, prop, receiver);
        return typeof val === 'function' ? val.bind(target) : val;
      }
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      // Deliberately-unwired methods (Slices 2-8) delegate to the backing MockGameService.
      const mockVal = Reflect.get(mock, prop, mock);
      return typeof mockVal === 'function' ? mockVal.bind(mock) : mockVal;
    },
  }) as unknown as LiveGameServiceHandle;
}

// ============================================================================
// 8. Legacy LocalMockBackendAdapter (used by MockGameService until Slice 7/8)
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

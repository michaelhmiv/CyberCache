// CrazyGames platform adapter for CyberCache: Wasteland Loot.
//
// Mirrors wl/src/platform.native.ts (Capacitor/AdMob): extends the web
// adapter, installs at boot only when the CrazyGames build flavour is on
// and the SDK is present and enabled, and grants rewards only on genuine
// ad completion. Standing law (PLAN.md section 4): rewarded ads ONLY at the
// two existing user-initiated placements - no midgame, no banners, no ads
// on the play screen. Server acceptance of the `crazygames-rewarded:`
// sentinel is slice 4; this adapter only produces it (PLAN.md section 4.5).
//
// SDK shape (docs.crazygames.com/sdk/intro, /sdk/game, /sdk/video-ads):
//   window.CrazyGames.SDK.init()                     Promise, awaited
//   window.CrazyGames.SDK.environment                'local' | 'crazygames' | 'disabled' | 'uninitialized'
//   window.CrazyGames.SDK.game.loadingStart/Stop(), gameplayStart/Stop()
//   window.CrazyGames.SDK.game.settings              { muteAudio, disableChat }
//   window.CrazyGames.SDK.game.addSettingsChangeListener(listener)
//   window.CrazyGames.SDK.ad.requestAd('rewarded', { adStarted, adFinished, adError })

import { audio } from './audio';
import {
  WebLocalPlatformAdapter,
  setPlatformAdapter,
  type PlatformKind,
  type PortalUserInfo,
  type RewardedAdResult,
} from './platform';

declare const __WL_CRAZYGAMES_BUILD__: boolean | undefined;

/**
 * Bounded SDK init wait. On a non-CrazyGames domain the documented init
 * resolves as `disabled` only after about 7s; boot must never stall that
 * long (PLAN.md section 4.2), so the installer races init against this
 * budget and falls back to the web adapter on timeout/error/disabled.
 */
export const CRAZYGAMES_SDK_INIT_TIMEOUT_MS = 3_000;

/** Backstop mirroring the native adapter: never leave a request hanging. */
export const CRAZYGAMES_REWARDED_AD_TIMEOUT_MS = 180_000;

export const CRAZYGAMES_REWARDED_PROVIDER = 'crazygames';

export type CrazyGamesAdErrorCode = 'adblock' | 'unfilled' | 'adsDisabled' | 'adCooldown' | 'other';

export interface CrazyGamesGameSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}

export interface CrazyGamesRewardedCallbacks {
  adStarted: () => void;
  adFinished: () => void;
  adError: (error: unknown) => void;
}

/** A CrazyGames user as the SDK returns it (display fields only). */
export interface CrazyGamesUserLike {
  username?: string;
  profilePictureUrl?: string;
}

/** The slice of the CrazyGames SDK v3 surface this adapter uses. */
export interface CrazyGamesSdkLike {
  environment?: string;
  init?: () => Promise<void> | void;
  game?: {
    loadingStart?: () => void;
    loadingStop?: () => void;
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    settings?: CrazyGamesGameSettings;
    addSettingsChangeListener?: (listener: (settings: CrazyGamesGameSettings) => void) => void;
    removeSettingsChangeListener?: (listener: (settings: CrazyGamesGameSettings) => void) => void;
  };
  ad?: {
    requestAd?: (type: 'rewarded', callbacks: CrazyGamesRewardedCallbacks) => void | Promise<unknown>;
  };
  user?: {
    isUserAccountAvailable?: boolean;
    getUser?: () => Promise<CrazyGamesUserLike | null> | CrazyGamesUserLike | null;
    getUserToken?: (options?: { signingKeyType?: string }) => Promise<string>;
    showAuthPrompt?: () => Promise<unknown> | unknown;
    addAuthListener?: (listener: (user: CrazyGamesUserLike | null) => void) => void;
    removeAuthListener?: (listener: (user: CrazyGamesUserLike | null) => void) => void;
  };
}

export interface CrazyGamesPlatformAdapterOptions {
  sdk?: CrazyGamesSdkLike | null;
  timeoutMs?: number;
  setExternalMuteOverride?: (muted: boolean) => void;
}

export interface InstallCrazyGamesPlatformAdapterOptions {
  sdk?: CrazyGamesSdkLike | null;
  timeoutMs?: number;
}

/** Player-safe reasons per SDK error code (PLAN.md section 4.4 and 4.9). Raw SDK text never surfaces. */
export const CRAZYGAMES_AD_ERROR_REASONS: Record<CrazyGamesAdErrorCode, string> = {
  adblock: 'Rewarded ads are unavailable right now.',
  unfilled: 'No rewarded ad is available right now. Try again shortly.',
  adsDisabled: 'Rewarded ads are unavailable in this session.',
  adCooldown: 'Rewarded ads are cooling down. Try again in a moment.',
  other: 'The rewarded ad could not be shown right now. Try again shortly.',
};

const CRAZYGAMES_AD_ERROR_CODES: readonly CrazyGamesAdErrorCode[] = [
  'adblock',
  'unfilled',
  'adsDisabled',
  'adCooldown',
  'other',
];

export function resolveCrazyGamesAdErrorCode(error: unknown): CrazyGamesAdErrorCode {
  let candidate = '';
  if (typeof error === 'string') {
    candidate = error;
  } else if (error !== null && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    candidate = typeof code === 'string' ? code : '';
  }
  return (CRAZYGAMES_AD_ERROR_CODES as readonly string[]).includes(candidate)
    ? (candidate as CrazyGamesAdErrorCode)
    : 'other';
}

export function mapCrazyGamesAdErrorToReason(error: unknown): string {
  return CRAZYGAMES_AD_ERROR_REASONS[resolveCrazyGamesAdErrorCode(error)];
}

export function isCrazyGamesBuild(): boolean {
  if (typeof __WL_CRAZYGAMES_BUILD__ === 'boolean') {
    return __WL_CRAZYGAMES_BUILD__;
  }
  const globalFlag = (globalThis as unknown as Record<string, unknown>).__WL_CRAZYGAMES_BUILD__;
  return globalFlag === true;
}

export function getCrazyGamesSdk(): CrazyGamesSdkLike | null {
  if (typeof window === 'undefined') return null;
  try {
    const cgWindow = window as unknown as { CrazyGames?: { SDK?: CrazyGamesSdkLike } };
    return cgWindow.CrazyGames?.SDK ?? null;
  } catch {
    return null;
  }
}

function isUnavailableEnvironment(sdk: CrazyGamesSdkLike): boolean {
  try {
    return sdk.environment === 'disabled' || sdk.environment === 'uninitialized';
  } catch {
    return true;
  }
}

async function initCrazyGamesSdkWithTimeout(sdk: CrazyGamesSdkLike, timeoutMs: number): Promise<boolean> {
  if (typeof sdk.init !== 'function') return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const initPromise = (async () => {
      await sdk.init!();
      return true;
    })().catch(() => false);
    return await Promise.race([initPromise, timeoutPromise]);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export class CrazyGamesPlatformAdapter extends WebLocalPlatformAdapter {
  public override readonly name: string = 'CrazyGamesPlatformAdapter';

  private readonly sdkOverride: CrazyGamesSdkLike | null;
  private readonly hasSdkOverride: boolean;
  private readonly timeoutMs: number;
  private readonly setExternalMuteOverrideFn: (muted: boolean) => void;

  private adInFlight = false;
  private adMuteActive = false;
  private cgSettingsMuted = false;
  private settingsListener: ((settings: CrazyGamesGameSettings) => void) | null = null;
  private loadingActive = false;
  private loadingStopped = false;
  private gameplayActive = false;

  constructor(options: CrazyGamesPlatformAdapterOptions = {}) {
    super();
    this.hasSdkOverride = options.sdk !== undefined;
    this.sdkOverride = options.sdk ?? null;
    this.timeoutMs = options.timeoutMs ?? CRAZYGAMES_REWARDED_AD_TIMEOUT_MS;
    this.setExternalMuteOverrideFn =
      options.setExternalMuteOverride ?? ((muted: boolean) => audio.setExternalMuteOverride(muted));
    this.attachSettingsListener();
  }

  public override getPlatform(): PlatformKind {
    return 'crazygames';
  }

  private resolveSdk(): CrazyGamesSdkLike | null {
    if (this.hasSdkOverride) return this.sdkOverride;
    return getCrazyGamesSdk();
  }

  private applyExternalMute(): void {
    try {
      this.setExternalMuteOverrideFn(this.cgSettingsMuted || this.adMuteActive);
    } catch {
      // Audio wiring must never break boot, lifecycle or an ad attempt.
    }
  }

  private clearAdMute(): void {
    if (!this.adMuteActive) return;
    this.adMuteActive = false;
    this.applyExternalMute();
  }

  private attachSettingsListener(): void {
    const sdk = this.resolveSdk();
    if (!sdk) return;
    try {
      this.cgSettingsMuted = sdk.game?.settings?.muteAudio === true;
    } catch {
      this.cgSettingsMuted = false;
    }
    try {
      const addListener = sdk.game?.addSettingsChangeListener;
      if (typeof addListener === 'function') {
        this.settingsListener = (settings: CrazyGamesGameSettings) => {
          // Prefer the settings the SDK hands the listener; if a given SDK
          // shape invokes the listener with no argument, re-read the
          // documented game.settings snapshot instead of assuming unmuted.
          if (settings && typeof settings.muteAudio === 'boolean') {
            this.cgSettingsMuted = settings.muteAudio;
          } else {
            try {
              this.cgSettingsMuted = sdk.game?.settings?.muteAudio === true;
            } catch {
              this.cgSettingsMuted = false;
            }
          }
          this.applyExternalMute();
        };
        addListener.call(sdk.game, this.settingsListener);
      }
    } catch {
      this.settingsListener = null;
    }
    this.applyExternalMute();
  }

  private tryGameCall(method: 'loadingStart' | 'loadingStop' | 'gameplayStart' | 'gameplayStop'): boolean {
    const game = this.resolveSdk()?.game;
    const fn = game?.[method];
    if (typeof fn !== 'function') return false;
    try {
      fn.call(game);
      return true;
    } catch {
      return false;
    }
  }

  /** PLAN.md section 4.3: fired once from boot after init, before restore. */
  public onLoadingStart(): void {
    if (this.loadingActive || this.loadingStopped || this.gameplayActive) return;
    if (this.tryGameCall('loadingStart')) {
      this.loadingActive = true;
    }
  }

  /**
   * PLAN.md section 4.3 transition sync, driven per-frame from
   * syncWindowHandleState: SDK events fire only on transitions.
   * First playable stops loading, then every resume starts gameplay;
   * every break (death overlay, sign-out, ...) stops it. Focus changes
   * never reach here as a state change, so they fire nothing.
   */
  public syncPlayableState(playing: boolean): void {
    if (playing) {
      if (this.loadingActive) {
        if (this.tryGameCall('loadingStop')) {
          this.loadingActive = false;
          this.loadingStopped = true;
        }
      }
      if (!this.gameplayActive) {
        if (this.tryGameCall('gameplayStart')) {
          this.gameplayActive = true;
        }
      }
    } else if (this.gameplayActive) {
      if (this.tryGameCall('gameplayStop')) {
        this.gameplayActive = false;
      }
    }
  }

  private portalUserFrom(user: CrazyGamesUserLike | null | undefined): PortalUserInfo | null {
    if (!user) return null;
    return {
      username: typeof user.username === 'string' ? user.username : null,
      avatarUrl: typeof user.profilePictureUrl === 'string' ? user.profilePictureUrl : null,
    };
  }

  /** The logged-in portal user, or null for a portal guest / unavailable accounts (slice 6). */
  public async getPortalUser(): Promise<PortalUserInfo | null> {
    const sdk = this.resolveSdk();
    const userApi = sdk?.user;
    if (!sdk || !userApi || typeof userApi.getUser !== 'function' || isUnavailableEnvironment(sdk)) return null;
    if (userApi.isUserAccountAvailable === false) return null;
    try {
      return this.portalUserFrom(await userApi.getUser());
    } catch {
      return null;
    }
  }

  /** The IN_GAME_AUTH token for the Chef exchange, or null when unavailable (slice 6). */
  public async getPortalUserToken(): Promise<string | null> {
    const userApi = this.resolveSdk()?.user;
    if (!userApi || typeof userApi.getUserToken !== 'function') return null;
    try {
      const token = await userApi.getUserToken({ signingKeyType: 'IN_GAME_AUTH' });
      return typeof token === 'string' && token.length > 0 ? token : null;
    } catch {
      return null;
    }
  }

  /** Voluntary portal login prompt; resolves the user afterwards (slice 6). Never auto-fired. */
  public async promptPortalLogin(): Promise<PortalUserInfo | null> {
    const userApi = this.resolveSdk()?.user;
    if (!userApi || typeof userApi.showAuthPrompt !== 'function') return null;
    try {
      await userApi.showAuthPrompt();
    } catch {
      return null;
    }
    return this.getPortalUser();
  }

  /** Mid-session portal login events (slice 6). Returns an unsubscribe. */
  public addPortalAuthListener(listener: (user: PortalUserInfo | null) => void): () => void {
    const userApi = this.resolveSdk()?.user;
    if (!userApi || typeof userApi.addAuthListener !== 'function') return () => {};
    const wrapped = (user: CrazyGamesUserLike | null) => listener(this.portalUserFrom(user));
    try {
      userApi.addAuthListener(wrapped);
    } catch {
      return () => {};
    }
    return () => {
      try {
        userApi.removeAuthListener?.(wrapped);
      } catch {
        /* unsubscribe is best-effort */
      }
    };
  }

  public override async showRewardedAd(placement: string): Promise<RewardedAdResult> {
    const sdk = this.resolveSdk();
    const ad = sdk?.ad;
    if (!sdk || !ad || typeof ad.requestAd !== 'function' || isUnavailableEnvironment(sdk)) {
      return {
        rewarded: false,
        provider: CRAZYGAMES_REWARDED_PROVIDER,
        reason: CRAZYGAMES_AD_ERROR_REASONS.other,
      };
    }

    if (this.adInFlight) {
      return {
        rewarded: false,
        provider: CRAZYGAMES_REWARDED_PROVIDER,
        reason: 'A rewarded ad is already in progress.',
      };
    }

    this.adInFlight = true;
    const adUnitId = 'crazygames-rewarded:' + placement;

    try {
      return await new Promise<RewardedAdResult>((resolve) => {
        let settled = false;
        const settle = (result: RewardedAdResult) => {
          if (settled) return;
          settled = true;
          if (timer !== undefined) clearTimeout(timer);
          resolve(result);
        };

        const timer = setTimeout(() => {
          this.clearAdMute();
          settle({
            rewarded: false,
            provider: CRAZYGAMES_REWARDED_PROVIDER,
            reason: 'The ad timed out before completing. Try again shortly.',
          });
        }, this.timeoutMs);

        try {
          const maybePromise = ad.requestAd!('rewarded', {
            adStarted: () => {
              this.adMuteActive = true;
              this.applyExternalMute();
            },
            adFinished: () => {
              this.clearAdMute();
              settle({ rewarded: true, provider: CRAZYGAMES_REWARDED_PROVIDER, adUnitId });
            },
            adError: (error: unknown) => {
              this.clearAdMute();
              settle({
                rewarded: false,
                provider: CRAZYGAMES_REWARDED_PROVIDER,
                reason: mapCrazyGamesAdErrorToReason(error),
              });
            },
          });
          if (maybePromise && typeof maybePromise === 'object' && 'catch' in maybePromise) {
            void Promise.resolve(maybePromise).catch(() => {
              this.clearAdMute();
              settle({
                rewarded: false,
                provider: CRAZYGAMES_REWARDED_PROVIDER,
                reason: CRAZYGAMES_AD_ERROR_REASONS.other,
              });
            });
          }
        } catch {
          this.clearAdMute();
          settle({
            rewarded: false,
            provider: CRAZYGAMES_REWARDED_PROVIDER,
            reason: CRAZYGAMES_AD_ERROR_REASONS.other,
          });
        }
      });
    } finally {
      this.adInFlight = false;
      this.clearAdMute();
    }
  }
}

/**
 * Boot installer (PLAN.md sections 4.1 and 4.2). Installs only when the
 * CrazyGames build flavour define is on AND the SDK exists, inits with a
 * bounded wait, and on disabled/timeout/error leaves the active (web)
 * adapter untouched and shows the player nothing. Fires loadingStart
 * after a successful init, before boot continues to restore.
 */
export async function installCrazyGamesPlatformAdapterIfAvailable(
  options: InstallCrazyGamesPlatformAdapterOptions = {},
): Promise<boolean> {
  if (!isCrazyGamesBuild()) return false;

  const sdk = options.sdk !== undefined ? options.sdk : getCrazyGamesSdk();
  if (!sdk || typeof sdk.init !== 'function') return false;

  const ready = await initCrazyGamesSdkWithTimeout(sdk, options.timeoutMs ?? CRAZYGAMES_SDK_INIT_TIMEOUT_MS);
  if (!ready || isUnavailableEnvironment(sdk)) return false;

  const adapter = new CrazyGamesPlatformAdapter({ sdk });
  setPlatformAdapter(adapter);
  adapter.onLoadingStart();
  return true;
}

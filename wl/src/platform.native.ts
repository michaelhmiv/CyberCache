// Native Capacitor platform adapter for CyberCache: Wasteland Loot.
//
// Wires @capacitor-community/admob (v8) for user-initiated rewarded ad
// placements (ad_cache_crack and bench_time_bank_1h). Standing law: rewarded
// ads ONLY at existing user-initiated placements — no interstitials, no
// banners, no ads on the play screen.
//
// Mirrors the proven behavior of src/lib/ads/ (rewardedCacheAd.ts,
// rewardedBenchTimeAd.ts, rewardedAdPresentation.ts) without importing it:
//  - Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AdMob') gate
//  - AdMob.initialize() once per session
//  - UMP consent best-effort, NEVER a gate (failures warn and proceed)
//  - iOS ATT resolution once per session (fails closed to npa: true)
//  - Presentation race against Dismissed / FailedToShow / timeout backstop
//  - Plain, player-safe failure reasons (raw SDK error text never surfaces)
//  - Exact adUnitId returned so server attestation matches the unit shown

import {
  AdMob,
  AdmobConsentStatus,
  RewardAdPluginEvents,
  type RewardAdOptions,
} from '@capacitor-community/admob';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  WebLocalPlatformAdapter,
  setPlatformAdapter,
  type PlatformKind,
  type RewardedAdResult,
} from './platform';

declare const __WL_ADMOB_REWARDED_CACHE_KEY_AD_UNIT_ID__: string | undefined;
declare const __WL_ADMOB_REWARDED_BENCH_TIME_AD_UNIT_ID__: string | undefined;
declare const __WL_ADMOB_TEST_ADS__: string | undefined;

export const TEST_REWARDED_AD_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';
export const REWARDED_AD_ATTEMPT_TIMEOUT_MS = 180_000;

export const PLACEMENT_CACHE_CRACK = 'ad_cache_crack';
export const PLACEMENT_BENCH_TIME = 'bench_time_bank_1h';

export interface NativePlatformAdapterOptions {
  timeoutMs?: number;
  cacheAdUnitId?: string;
  benchAdUnitId?: string;
  testAds?: boolean;
}

type TrackingOutcome = 'personalized' | 'non-personalized';

function readBuildCacheAdUnitId(): string {
  return typeof __WL_ADMOB_REWARDED_CACHE_KEY_AD_UNIT_ID__ === 'string'
    ? __WL_ADMOB_REWARDED_CACHE_KEY_AD_UNIT_ID__.trim()
    : '';
}

function readBuildBenchAdUnitId(): string {
  return typeof __WL_ADMOB_REWARDED_BENCH_TIME_AD_UNIT_ID__ === 'string'
    ? __WL_ADMOB_REWARDED_BENCH_TIME_AD_UNIT_ID__.trim()
    : '';
}

function readBuildTestAdsFlag(): string {
  return typeof __WL_ADMOB_TEST_ADS__ === 'string' ? __WL_ADMOB_TEST_ADS__.trim() : '';
}

export function isCapacitorNativePlatform(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function canUseNativeRewardedAds(): boolean {
  try {
    return isCapacitorNativePlatform() && Capacitor.isPluginAvailable('AdMob');
  } catch {
    return false;
  }
}

export function resolveRewardedAdUnitId(
  placement: string,
  overrides?: { cacheAdUnitId?: string; benchAdUnitId?: string },
): string {
  const cacheUnit = (overrides?.cacheAdUnitId ?? readBuildCacheAdUnitId()).trim();
  const benchUnit = (overrides?.benchAdUnitId ?? readBuildBenchAdUnitId()).trim();

  if (placement === PLACEMENT_BENCH_TIME) {
    if (benchUnit) return benchUnit;
    if (cacheUnit) return cacheUnit;
    return TEST_REWARDED_AD_UNIT_ID;
  }

  if (cacheUnit) return cacheUnit;
  return TEST_REWARDED_AD_UNIT_ID;
}

export function shouldUseTestAds(adUnitId?: string, override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  const configured = readBuildTestAdsFlag();
  if (configured !== '') return configured.toLowerCase() !== 'false';
  return !adUnitId || adUnitId === TEST_REWARDED_AD_UNIT_ID;
}

export class CapacitorNativePlatformAdapter extends WebLocalPlatformAdapter {
  public override readonly name: string = 'CapacitorNativePlatformAdapter';

  private readonly timeoutMs: number;
  private readonly cacheAdUnitIdOverride?: string;
  private readonly benchAdUnitIdOverride?: string;
  private readonly testAdsOverride?: boolean;

  private initPromise: Promise<void> | null = null;
  private trackingOutcomePromise: Promise<TrackingOutcome> | null = null;
  private adInFlight = false;

  constructor(options: NativePlatformAdapterOptions = {}) {
    super();
    this.timeoutMs = options.timeoutMs ?? REWARDED_AD_ATTEMPT_TIMEOUT_MS;
    this.cacheAdUnitIdOverride = options.cacheAdUnitId;
    this.benchAdUnitIdOverride = options.benchAdUnitId;
    this.testAdsOverride = options.testAds;
  }

  public override getPlatform(): PlatformKind {
    try {
      const p = Capacitor.getPlatform();
      if (p === 'ios' || p === 'android') return p;
    } catch {
      // fall through
    }
    return super.getPlatform();
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await AdMob.initialize();

        // UMP consent is best-effort, never a gate on the ad attempt.
        // A publisher account with no form configured fails requestConsentInfo;
        // log and continue so raw SDK error text never reaches the player.
        try {
          const consentInfo = await AdMob.requestConsentInfo();
          if (!consentInfo.canRequestAds && consentInfo.status === AdmobConsentStatus.REQUIRED) {
            await AdMob.showConsentForm();
          }
        } catch (err) {
          console.warn('[wl/ads] consent step failed; continuing to the ad attempt', err);
        }
      })().catch((err) => {
        // Do not latch failed initialization so a later attempt can retry.
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async determineTrackingOutcome(): Promise<TrackingOutcome> {
    try {
      let { status } = await AdMob.trackingAuthorizationStatus();
      if (status === 'notDetermined') {
        await AdMob.requestTrackingAuthorization();
        ({ status } = await AdMob.trackingAuthorizationStatus());
      }
      return status === 'authorized' ? 'personalized' : 'non-personalized';
    } catch {
      return 'non-personalized';
    }
  }

  private async withTrackingAuthorization(options: RewardAdOptions): Promise<RewardAdOptions> {
    if (Capacitor.getPlatform() !== 'ios') return options;
    this.trackingOutcomePromise ??= this.determineTrackingOutcome();
    const outcome = await this.trackingOutcomePromise;
    return outcome === 'personalized' ? options : { ...options, npa: true };
  }

  public override async showRewardedAd(placement: string): Promise<RewardedAdResult> {
    if (!canUseNativeRewardedAds()) {
      return {
        rewarded: false,
        provider: 'admob',
        reason: 'Rewarded ads are unavailable on this device.',
      };
    }

    if (this.adInFlight) {
      return {
        rewarded: false,
        provider: 'admob',
        reason: 'A rewarded ad is already in progress.',
      };
    }

    this.adInFlight = true;
    const adUnitId = resolveRewardedAdUnitId(placement, {
      cacheAdUnitId: this.cacheAdUnitIdOverride,
      benchAdUnitId: this.benchAdUnitIdOverride,
    });

    try {
      try {
        await this.ensureInitialized();
      } catch (err) {
        console.warn('[wl/ads] AdMob initialization failed', err);
        return {
          rewarded: false,
          provider: 'admob',
          adUnitId,
          reason: 'Rewarded ads could not be initialized right now. Try again shortly.',
        };
      }

      const baseOptions: RewardAdOptions = {
        adId: adUnitId,
        isTesting: shouldUseTestAds(adUnitId, this.testAdsOverride),
        immersiveMode: true,
      };

      try {
        const preparedOptions = await this.withTrackingAuthorization(baseOptions);
        await AdMob.prepareRewardVideoAd(preparedOptions);
      } catch (err) {
        console.warn('[wl/ads] failed to load rewarded ad', err);
        return {
          rewarded: false,
          provider: 'admob',
          adUnitId,
          reason: 'No rewarded ad is available right now. Try again shortly.',
        };
      }

      return await this.presentPreparedAd(adUnitId);
    } finally {
      this.adInFlight = false;
    }
  }

  private async presentPreparedAd(adUnitId: string): Promise<RewardedAdResult> {
    const handles: PluginListenerHandle[] = [];
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const trackHandle = (pending: Promise<PluginListenerHandle>) => {
      void pending
        .then((handle) => {
          if (settled) void handle.remove().catch(() => {});
          else handles.push(handle);
        })
        .catch(() => {});
    };

    try {
      return await new Promise<RewardedAdResult>((resolve) => {
        const settle = (result: RewardedAdResult) => {
          if (settled) return;
          settled = true;
          resolve(result);
        };

        timer = setTimeout(() => {
          settle({
            rewarded: false,
            provider: 'admob',
            adUnitId,
            reason: 'The ad timed out before completing. Try again shortly.',
          });
        }, this.timeoutMs);

        trackHandle(
          AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
            settle({
              rewarded: false,
              provider: 'admob',
              adUnitId,
              reason: 'Ad closed before the reward was earned.',
            });
          }),
        );

        trackHandle(
          AdMob.addListener(RewardAdPluginEvents.FailedToShow, () => {
            settle({
              rewarded: false,
              provider: 'admob',
              adUnitId,
              reason: 'The ad could not be shown right now. Try again shortly.',
            });
          }),
        );

        AdMob.showRewardVideoAd().then(
          () => {
            settle({
              rewarded: true,
              provider: 'admob',
              adUnitId,
            });
          },
          (err: unknown) => {
            console.warn('[wl/ads] showRewardVideoAd rejected', err);
            settle({
              rewarded: false,
              provider: 'admob',
              adUnitId,
              reason: 'The ad could not be shown right now. Try again shortly.',
            });
          },
        );
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      settled = true;
      await Promise.allSettled(handles.map((handle) => handle.remove()));
    }
  }
}

export function installNativePlatformAdapterIfAvailable(): boolean {
  if (!isCapacitorNativePlatform()) return false;
  setPlatformAdapter(new CapacitorNativePlatformAdapter());
  return true;
}

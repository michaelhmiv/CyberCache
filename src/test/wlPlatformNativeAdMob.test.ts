/**
 * Native Capacitor AdMob rewarded adapter for Wasteland Loot (`wl/src/platform.native.ts`).
 *
 * Mirrors the testing pattern of `rewardedAdModules.test.ts` and `rewardedAdAtt.test.ts`:
 *  - Capacitor & @capacitor-community/admob are mocked to model the real v8 plugin
 *    (where `showRewardVideoAd()` resolves only on reward and dismiss/fail-to-show
 *    arrive as listener events).
 *  - Pins boot seam gating (web keeps WebLocalPlatformAdapter; native installs
 *    CapacitorNativePlatformAdapter), plugin-absence handling, single-init + best-effort
 *    UMP consent, iOS ATT fail-closed behavior, reward/dismiss/fail-to-show/load-failure/
 *    timeout settlement, listener cleanup, player-safe reasons (never raw SDK text),
 *    and exact adUnitId attestation for both cache-open and bench-time placements.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SDK_ERROR_MESSAGE =
  "Publisher misconfiguration: Failed to read publisher's account configuration; no form(s) configured for the input app ID. Received app ID: ca-app-pub-2708638041809482~7527406300";

const TEST_AD_UNIT_ID = 'ca-app-pub-3940256099942544/5224354917';
const PROD_CACHE_UNIT_ID = 'ca-app-pub-2708638041809482/1111111111';
const PROD_BENCH_UNIT_ID = 'ca-app-pub-2708638041809482/2222222222';

const capState = vi.hoisted(() => ({
  platform: 'android' as 'android' | 'ios' | 'web',
  admobAvailable: true,
}));

const plugin = vi.hoisted(() => ({
  initialize: vi.fn(),
  requestConsentInfo: vi.fn(),
  showConsentForm: vi.fn(),
  prepareRewardVideoAd: vi.fn(),
  showRewardVideoAd: vi.fn(),
  addListener: vi.fn(),
  trackingAuthorizationStatus: vi.fn(),
  requestTrackingAuthorization: vi.fn(),
  listeners: new Map<string, Set<() => void>>(),
  handles: [] as Array<{ remove: ReturnType<typeof vi.fn> }>,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => capState.platform !== 'web',
    isPluginAvailable: (name: string) => name === 'AdMob' && capState.admobAvailable,
    getPlatform: () => capState.platform,
  },
}));

vi.mock('@capacitor-community/admob', () => ({
  AdMob: plugin,
  AdmobConsentStatus: {
    NOT_REQUIRED: 'NOT_REQUIRED',
    OBTAINED: 'OBTAINED',
    REQUIRED: 'REQUIRED',
    UNKNOWN: 'UNKNOWN',
  },
  RewardAdPluginEvents: {
    Loaded: 'onRewardedVideoAdLoaded',
    FailedToLoad: 'onRewardedVideoAdFailedToLoad',
    Showed: 'onRewardedVideoAdShowed',
    FailedToShow: 'onRewardedVideoAdFailedToShow',
    Dismissed: 'onRewardedVideoAdDismissed',
    Rewarded: 'onRewardedVideoAdReward',
  },
}));

function armPluginHappyPath() {
  plugin.initialize.mockResolvedValue(undefined);
  plugin.requestConsentInfo.mockResolvedValue({ canRequestAds: true, status: 'NOT_REQUIRED' });
  plugin.showConsentForm.mockResolvedValue(undefined);
  plugin.prepareRewardVideoAd.mockResolvedValue(undefined);
  plugin.showRewardVideoAd.mockResolvedValue({ amount: 1, type: 'reward' });
  plugin.trackingAuthorizationStatus.mockResolvedValue({ status: 'authorized' });
  plugin.requestTrackingAuthorization.mockResolvedValue(undefined);
  plugin.listeners.clear();
  plugin.handles.length = 0;
  plugin.addListener.mockImplementation((eventName: string, listener: () => void) => {
    const handle = {
      remove: vi.fn(async () => {
        plugin.listeners.get(eventName)?.delete(listener);
      }),
    };
    plugin.handles.push(handle);
    const set = plugin.listeners.get(eventName) ?? new Set<() => void>();
    set.add(listener);
    plugin.listeners.set(eventName, set);
    return Promise.resolve(handle);
  });
}

function emitPluginEvent(eventName: string) {
  plugin.listeners.get(eventName)?.forEach((listener) => listener());
}

function expectAllListenersRemoved() {
  expect(plugin.handles.length).toBeGreaterThan(0);
  for (const handle of plugin.handles) {
    expect(handle.remove).toHaveBeenCalledTimes(1);
  }
  expect(plugin.listeners.get('onRewardedVideoAdDismissed')?.size ?? 0).toBe(0);
  expect(plugin.listeners.get('onRewardedVideoAdFailedToShow')?.size ?? 0).toBe(0);
}

describe('WL native AdMob platform adapter', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    capState.platform = 'android';
    capState.admobAvailable = true;
    armPluginHappyPath();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('boot seam: web keeps WebLocalPlatformAdapter untouched', async () => {
    capState.platform = 'web';
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installNativePlatformAdapterIfAvailable } = await import('../../wl/src/platform.native');

    expect(installNativePlatformAdapterIfAvailable()).toBe(false);
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
    const res = await getPlatformAdapter().showRewardedAd('ad_cache_crack');
    expect(res).toEqual({
      rewarded: true,
      provider: 'local-web',
      reason: 'placement:ad_cache_crack',
    });
    expect(plugin.initialize).not.toHaveBeenCalled();
  });

  it('boot seam: Capacitor native installs CapacitorNativePlatformAdapter', async () => {
    capState.platform = 'android';
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installNativePlatformAdapterIfAvailable } = await import('../../wl/src/platform.native');

    expect(installNativePlatformAdapterIfAvailable()).toBe(true);
    expect(getPlatformAdapter().name).toBe('CapacitorNativePlatformAdapter');
    expect(getPlatformAdapter().getPlatform()).toBe('android');
  });

  it('resolves rewarded: false with a player-safe reason when AdMob plugin is absent', async () => {
    capState.admobAvailable = false;
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const res = await adapter.showRewardedAd('ad_cache_crack');

    expect(res.rewarded).toBe(false);
    expect(res.provider).toBe('admob');
    expect(res.reason).toBe('Rewarded ads are unavailable on this device.');
    expect(plugin.initialize).not.toHaveBeenCalled();
    expect(plugin.prepareRewardVideoAd).not.toHaveBeenCalled();
  });

  it('initializes AdMob once per session and proceeds even when UMP consent rejects', async () => {
    plugin.requestConsentInfo.mockRejectedValue(new Error(SDK_ERROR_MESSAGE));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const first = await adapter.showRewardedAd('ad_cache_crack');
    const second = await adapter.showRewardedAd('bench_time_bank_1h');

    expect(plugin.initialize).toHaveBeenCalledTimes(1);
    expect(plugin.requestConsentInfo).toHaveBeenCalledTimes(1);
    expect(plugin.showConsentForm).not.toHaveBeenCalled();
    expect(first).toEqual({ rewarded: true, provider: 'admob', adUnitId: TEST_AD_UNIT_ID });
    expect(second).toEqual({ rewarded: true, provider: 'admob', adUnitId: TEST_AD_UNIT_ID });
  });

  it('shows UMP consent form when REQUIRED and continues even if the form rejects', async () => {
    plugin.requestConsentInfo.mockResolvedValue({ canRequestAds: false, status: 'REQUIRED' });
    plugin.showConsentForm.mockRejectedValue(new Error(SDK_ERROR_MESSAGE));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const res = await adapter.showRewardedAd('ad_cache_crack');

    expect(plugin.showConsentForm).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ rewarded: true, provider: 'admob', adUnitId: TEST_AD_UNIT_ID });
  });

  it('returns player-safe failure if AdMob.initialize rejects and retries on the next call', async () => {
    plugin.initialize.mockRejectedValueOnce(new Error(SDK_ERROR_MESSAGE));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const first = await adapter.showRewardedAd('ad_cache_crack');
    expect(first.rewarded).toBe(false);
    expect(first.reason).not.toContain('Publisher misconfiguration');
    expect(first.reason).not.toContain('ca-app-pub');

    const second = await adapter.showRewardedAd('ad_cache_crack');
    expect(plugin.initialize).toHaveBeenCalledTimes(2);
    expect(second).toEqual({ rewarded: true, provider: 'admob', adUnitId: TEST_AD_UNIT_ID });
  });

  it('resolves rewarded: false on dismiss-before-reward and ignores a late reward', async () => {
    let resolveShow: (reward: { amount: number; type: string }) => void = () => {};
    plugin.showRewardVideoAd.mockReturnValue(
      new Promise((resolve) => {
        resolveShow = resolve;
      }),
    );
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const attempt = adapter.showRewardedAd('ad_cache_crack');
    await vi.waitFor(() => expect(plugin.showRewardVideoAd).toHaveBeenCalledTimes(1));
    emitPluginEvent('onRewardedVideoAdDismissed');
    resolveShow({ amount: 1, type: 'reward' });

    const res = await attempt;
    expect(res).toEqual({
      rewarded: false,
      provider: 'admob',
      adUnitId: TEST_AD_UNIT_ID,
      reason: 'Ad closed before the reward was earned.',
    });
    expectAllListenersRemoved();
  });

  it('resolves rewarded: false on FailedToShow event and removes listeners', async () => {
    plugin.showRewardVideoAd.mockReturnValue(new Promise(() => {}));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const attempt = adapter.showRewardedAd('bench_time_bank_1h');
    await vi.waitFor(() => expect(plugin.showRewardVideoAd).toHaveBeenCalledTimes(1));
    emitPluginEvent('onRewardedVideoAdFailedToShow');

    const res = await attempt;
    expect(res.rewarded).toBe(false);
    expect(res.adUnitId).toBe(TEST_AD_UNIT_ID);
    expect(res.reason).toBe('The ad could not be shown right now. Try again shortly.');
    expectAllListenersRemoved();
  });

  it('resolves rewarded: false on load failure / no-fill without leaking raw SDK errors', async () => {
    plugin.prepareRewardVideoAd.mockRejectedValue(new Error(SDK_ERROR_MESSAGE));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const res = await adapter.showRewardedAd('ad_cache_crack');

    expect(res.rewarded).toBe(false);
    expect(res.reason).toBe('No rewarded ad is available right now. Try again shortly.');
    expect(res.reason).not.toContain('Publisher misconfiguration');
    expect(plugin.showRewardVideoAd).not.toHaveBeenCalled();
  });

  it('resolves rewarded: false when showRewardVideoAd rejects directly', async () => {
    plugin.showRewardVideoAd.mockRejectedValue(new Error(SDK_ERROR_MESSAGE));
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const res = await adapter.showRewardedAd('ad_cache_crack');

    expect(res.rewarded).toBe(false);
    expect(res.reason).toBe('The ad could not be shown right now. Try again shortly.');
    expect(res.reason).not.toContain('Publisher misconfiguration');
    expectAllListenersRemoved();
  });

  it('resolves rewarded: false on presentation timeout backstop', async () => {
    vi.useFakeTimers();
    try {
      plugin.showRewardVideoAd.mockReturnValue(new Promise(() => {}));
      const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
      const adapter = new CapacitorNativePlatformAdapter({ timeoutMs: 5_000 });

      const attempt = adapter.showRewardedAd('ad_cache_crack');
      await vi.advanceTimersByTimeAsync(5_000);

      const res = await attempt;
      expect(res.rewarded).toBe(false);
      expect(res.reason).toBe('The ad timed out before completing. Try again shortly.');
      expectAllListenersRemoved();
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks concurrent ad attempts while one is already in flight', async () => {
    let resolveShow: (reward: { amount: number; type: string }) => void = () => {};
    plugin.showRewardVideoAd.mockReturnValue(
      new Promise((resolve) => {
        resolveShow = resolve;
      }),
    );
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    const first = adapter.showRewardedAd('ad_cache_crack');
    await vi.waitFor(() => expect(plugin.showRewardVideoAd).toHaveBeenCalledTimes(1));

    const second = await adapter.showRewardedAd('bench_time_bank_1h');
    expect(second).toEqual({
      rewarded: false,
      provider: 'admob',
      reason: 'A rewarded ad is already in progress.',
    });

    resolveShow({ amount: 1, type: 'reward' });
    expect((await first).rewarded).toBe(true);
    expect(plugin.prepareRewardVideoAd).toHaveBeenCalledTimes(1);
  });

  it('resolves and attests the exact adUnitId per placement (dedicated bench unit vs shared cache unit)', async () => {
    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');

    // Only cache unit configured -> both placements share cache unit
    const shared = new CapacitorNativePlatformAdapter({
      cacheAdUnitId: PROD_CACHE_UNIT_ID,
      testAds: false,
    });
    const cacheRes = await shared.showRewardedAd('ad_cache_crack');
    const benchSharedRes = await shared.showRewardedAd('bench_time_bank_1h');

    expect(cacheRes).toEqual({ rewarded: true, provider: 'admob', adUnitId: PROD_CACHE_UNIT_ID });
    expect(benchSharedRes).toEqual({ rewarded: true, provider: 'admob', adUnitId: PROD_CACHE_UNIT_ID });
    expect(plugin.prepareRewardVideoAd).toHaveBeenNthCalledWith(1, {
      adId: PROD_CACHE_UNIT_ID,
      isTesting: false,
      immersiveMode: true,
    });
    expect(plugin.prepareRewardVideoAd).toHaveBeenNthCalledWith(2, {
      adId: PROD_CACHE_UNIT_ID,
      isTesting: false,
      immersiveMode: true,
    });

    // Dedicated bench unit configured -> bench placement uses bench unit
    const split = new CapacitorNativePlatformAdapter({
      cacheAdUnitId: PROD_CACHE_UNIT_ID,
      benchAdUnitId: PROD_BENCH_UNIT_ID,
      testAds: false,
    });
    const benchSplitRes = await split.showRewardedAd('bench_time_bank_1h');
    expect(benchSplitRes).toEqual({ rewarded: true, provider: 'admob', adUnitId: PROD_BENCH_UNIT_ID });
    expect(plugin.prepareRewardVideoAd).toHaveBeenNthCalledWith(3, {
      adId: PROD_BENCH_UNIT_ID,
      isTesting: false,
      immersiveMode: true,
    });
  });

  it('iOS ATT: prompts once when undetermined, fails closed to npa: true on deny/error, skips off iOS', async () => {
    capState.platform = 'ios';
    plugin.trackingAuthorizationStatus
      .mockResolvedValueOnce({ status: 'notDetermined' })
      .mockResolvedValueOnce({ status: 'denied' });

    const { CapacitorNativePlatformAdapter } = await import('../../wl/src/platform.native');
    const adapter = new CapacitorNativePlatformAdapter();

    await adapter.showRewardedAd('ad_cache_crack');
    await adapter.showRewardedAd('bench_time_bank_1h');

    expect(plugin.requestTrackingAuthorization).toHaveBeenCalledTimes(1);
    expect(plugin.prepareRewardVideoAd).toHaveBeenNthCalledWith(1, {
      adId: TEST_AD_UNIT_ID,
      isTesting: true,
      immersiveMode: true,
      npa: true,
    });
    expect(plugin.prepareRewardVideoAd).toHaveBeenNthCalledWith(2, {
      adId: TEST_AD_UNIT_ID,
      isTesting: true,
      immersiveMode: true,
      npa: true,
    });

    // Android never calls ATT
    capState.platform = 'android';
    plugin.trackingAuthorizationStatus.mockClear();
    plugin.requestTrackingAuthorization.mockClear();
    const androidAdapter = new CapacitorNativePlatformAdapter();
    await androidAdapter.showRewardedAd('ad_cache_crack');
    expect(plugin.trackingAuthorizationStatus).not.toHaveBeenCalled();
    expect(plugin.requestTrackingAuthorization).not.toHaveBeenCalled();
  });
});

/**
 * CrazyGames platform adapter for Wasteland Loot (`wl/src/platform.crazygames.ts`).
 *
 * Modelled on `wlPlatformNativeAdMob.test.ts`: a fake SDK object stands in for
 * `window.CrazyGames.SDK` (the real SDK is never bundled). Pins the flavour
 * gate, bounded init with disabled/timeout/error fallback to the web adapter,
 * rewarded-only-from-adFinished with the sentinel unit id, per-code safe
 * error reasons (raw SDK text never surfaces), the in-flight guard, lifecycle
 * transitions firing exactly once per state change, and the audio
 * external-mute override winning over the profile flag.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CrazyGamesSdkLike } from '../../wl/src/platform.crazygames';

interface FakeCallbacks {
  adStarted: () => void;
  adFinished: () => void;
  adError: (error: unknown) => void;
}

function createFakeSdk(initial: { environment?: string; muteAudio?: boolean } = {}) {
  let settingsListener: ((settings: { muteAudio?: boolean; disableChat?: boolean }) => void) | null = null;
  let capturedCallbacks: FakeCallbacks | null = null;

  const sdk = {
    environment: initial.environment ?? 'local',
    init: vi.fn(async () => undefined),
    game: {
      loadingStart: vi.fn(),
      loadingStop: vi.fn(),
      gameplayStart: vi.fn(),
      gameplayStop: vi.fn(),
      settings: { muteAudio: initial.muteAudio ?? false, disableChat: false },
      addSettingsChangeListener: vi.fn(
        (listener: (settings: { muteAudio?: boolean; disableChat?: boolean }) => void) => {
          settingsListener = listener;
        },
      ),
      removeSettingsChangeListener: vi.fn(
        (listener: (settings: { muteAudio?: boolean; disableChat?: boolean }) => void) => {
          if (settingsListener === listener) settingsListener = null;
        },
      ),
    },
    ad: {
      requestAd: vi.fn((_type: string, callbacks: FakeCallbacks) => {
        capturedCallbacks = callbacks;
      }),
    },
  };

  return {
    sdk,
    asSdk: () => sdk as unknown as CrazyGamesSdkLike,
    getCallbacks: () => capturedCallbacks,
    emitSettings: (muteAudio: boolean) => {
      settingsListener?.({ muteAudio, disableChat: false });
    },
    emitSettingsNoArg: (muteAudio: boolean) => {
      sdk.game.settings.muteAudio = muteAudio;
      (settingsListener as unknown as ((settings?: unknown) => void) | null)?.(undefined);
    },
    hasSettingsListener: () => settingsListener !== null,
  };
}

function installFakeSdkOnWindow(sdk: unknown): void {
  (window as unknown as { CrazyGames?: { SDK: unknown } }).CrazyGames = { SDK: sdk };
}

function clearFakeSdkFromWindow(): void {
  delete (window as unknown as { CrazyGames?: { SDK: unknown } }).CrazyGames;
}

function setCrazyGamesBuildFlag(value: boolean | undefined): void {
  const globalRecord = globalThis as unknown as Record<string, unknown>;
  if (value === undefined) {
    delete globalRecord.__WL_CRAZYGAMES_BUILD__;
  } else {
    globalRecord.__WL_CRAZYGAMES_BUILD__ = value;
  }
}

describe('WL CrazyGames platform adapter', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    clearFakeSdkFromWindow();
    setCrazyGamesBuildFlag(undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    clearFakeSdkFromWindow();
    setCrazyGamesBuildFlag(undefined);
    vi.restoreAllMocks();
  });

  it('boot gate: without the flavour define the web adapter stays and SDK init never runs', async () => {
    setCrazyGamesBuildFlag(false);
    const fake = createFakeSdk();
    installFakeSdkOnWindow(fake.sdk);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(installCrazyGamesPlatformAdapterIfAvailable()).resolves.toBe(false);

    expect(fake.sdk.init).not.toHaveBeenCalled();
    expect(fake.sdk.game.loadingStart).not.toHaveBeenCalled();
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
    expect(getPlatformAdapter().getPlatform()).toBe('web');
  });

  it('boot gate: flavour on but no SDK object keeps the web adapter', async () => {
    setCrazyGamesBuildFlag(true);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(installCrazyGamesPlatformAdapterIfAvailable()).resolves.toBe(false);
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
  });

  it('init-disabled fallback: disabled environment keeps web adapter and fires no loadingStart', async () => {
    setCrazyGamesBuildFlag(true);
    const fake = createFakeSdk({ environment: 'disabled' });
    installFakeSdkOnWindow(fake.sdk);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(installCrazyGamesPlatformAdapterIfAvailable()).resolves.toBe(false);

    expect(fake.sdk.init).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.loadingStart).not.toHaveBeenCalled();
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
  });

  it('init rejection falls back to the web adapter without surfacing SDK text', async () => {
    setCrazyGamesBuildFlag(true);
    const fake = createFakeSdk();
    fake.sdk.init.mockRejectedValueOnce(new Error('RAW_SDK_SECRET_INIT'));
    installFakeSdkOnWindow(fake.sdk);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(installCrazyGamesPlatformAdapterIfAvailable()).resolves.toBe(false);

    expect(fake.sdk.game.loadingStart).not.toHaveBeenCalled();
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
  });

  it('bounded init wait: a hung init times out into fallback instead of stalling boot', async () => {
    setCrazyGamesBuildFlag(true);
    const fake = createFakeSdk();
    fake.sdk.init.mockImplementation(() => new Promise(() => {}));
    installFakeSdkOnWindow(fake.sdk);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(
      installCrazyGamesPlatformAdapterIfAvailable({ timeoutMs: 20 }),
    ).resolves.toBe(false);

    expect(fake.sdk.game.loadingStart).not.toHaveBeenCalled();
    expect(getPlatformAdapter().name).toBe('WebLocalPlatformAdapter');
  });

  it('enabled SDK installs the CrazyGames adapter, fires loadingStart once and wires settings + rewarded', async () => {
    setCrazyGamesBuildFlag(true);
    const fake = createFakeSdk({ environment: 'crazygames' });
    installFakeSdkOnWindow(fake.sdk);
    const { getPlatformAdapter } = await import('../../wl/src/platform');
    const { installCrazyGamesPlatformAdapterIfAvailable } = await import(
      '../../wl/src/platform.crazygames'
    );

    await expect(installCrazyGamesPlatformAdapterIfAvailable()).resolves.toBe(true);

    expect(fake.sdk.init).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.loadingStart).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.addSettingsChangeListener).toHaveBeenCalledTimes(1);
    expect(fake.hasSettingsListener()).toBe(true);
    const adapter = getPlatformAdapter();
    expect(adapter.name).toBe('CrazyGamesPlatformAdapter');
    expect(adapter.getPlatform()).toBe('crazygames');

    const attempt = adapter.showRewardedAd('ad_cache_crack');
    fake.getCallbacks()!.adFinished();
    await expect(attempt).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:ad_cache_crack',
    });
  });

  it('rewarded success: all three callbacks always passed, rewarded only from adFinished, sentinel per placement, mute only while ad runs', async () => {
    const fake = createFakeSdk();
    const setExternalMuteOverride = vi.fn();
    const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fake.asSdk(),
      setExternalMuteOverride,
    });
    expect(adapter.getPlatform()).toBe('crazygames');

    const cacheAttempt = adapter.showRewardedAd('ad_cache_crack');
    expect(fake.sdk.ad.requestAd).toHaveBeenCalledTimes(1);
    expect(fake.sdk.ad.requestAd).toHaveBeenNthCalledWith(
      1,
      'rewarded',
      expect.objectContaining({
        adStarted: expect.any(Function),
        adFinished: expect.any(Function),
        adError: expect.any(Function),
      }),
    );
    const callbacks = fake.getCallbacks()!;
    expect(Object.keys(callbacks).sort()).toEqual(['adError', 'adFinished', 'adStarted']);

    // Requesting alone must not mute; adStarted mutes; adFinished unmutes.
    expect(setExternalMuteOverride).not.toHaveBeenLastCalledWith(true);
    callbacks.adStarted();
    expect(setExternalMuteOverride).toHaveBeenLastCalledWith(true);
    callbacks.adFinished();
    expect(setExternalMuteOverride).toHaveBeenLastCalledWith(false);

    await expect(cacheAttempt).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:ad_cache_crack',
    });

    // A late adError after adFinished is ignored (settled guard).
    callbacks.adError({ code: 'unfilled', message: 'RAW_SDK_SECRET_LATE' });
    await expect(cacheAttempt).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:ad_cache_crack',
    });

    const benchAttempt = adapter.showRewardedAd('bench_time_bank_1h');
    fake.getCallbacks()!.adFinished();
    await expect(benchAttempt).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:bench_time_bank_1h',
    });
  });

  it('in-flight guard: a second concurrent call is refused and the first still completes', async () => {
    const fake = createFakeSdk();
    const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fake.asSdk(),
      setExternalMuteOverride: vi.fn(),
    });

    const first = adapter.showRewardedAd('ad_cache_crack');

    const second = await adapter.showRewardedAd('bench_time_bank_1h');
    expect(second).toEqual({
      rewarded: false,
      provider: 'crazygames',
      reason: 'A rewarded ad is already in progress.',
    });
    expect(fake.sdk.ad.requestAd).toHaveBeenCalledTimes(1);

    fake.getCallbacks()!.adFinished();
    await expect(first).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:ad_cache_crack',
    });

    // Guard released after settlement: a later call runs normally.
    const third = adapter.showRewardedAd('bench_time_bank_1h');
    fake.getCallbacks()!.adFinished();
    await expect(third).resolves.toEqual({
      rewarded: true,
      provider: 'crazygames',
      adUnitId: 'crazygames-rewarded:bench_time_bank_1h',
    });
    expect(fake.sdk.ad.requestAd).toHaveBeenCalledTimes(2);
  });

  it('sync throw and rejected requestAd promise settle rewarded=false with a safe reason and release the guard', async () => {
    const fake = createFakeSdk();
    const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fake.asSdk(),
      setExternalMuteOverride: vi.fn(),
    });

    fake.sdk.ad.requestAd.mockImplementationOnce(() => {
      throw new Error('RAW_SDK_SECRET_THROW');
    });
    const thrown = await adapter.showRewardedAd('ad_cache_crack');
    expect(thrown.rewarded).toBe(false);
    expect(thrown.provider).toBe('crazygames');
    expect(thrown.reason).not.toContain('RAW_SDK_SECRET_THROW');

    fake.sdk.ad.requestAd.mockRejectedValueOnce(new Error('RAW_SDK_SECRET_REJECT'));
    const rejected = await adapter.showRewardedAd('ad_cache_crack');
    expect(rejected.rewarded).toBe(false);
    expect(rejected.reason).not.toContain('RAW_SDK_SECRET_REJECT');

    const ok = adapter.showRewardedAd('ad_cache_crack');
    fake.getCallbacks()!.adFinished();
    await expect(ok).resolves.toMatchObject({ rewarded: true });
  });

  const adErrorCases = [
    ['adblock', 'Rewarded ads are unavailable right now.'],
    ['unfilled', 'No rewarded ad is available right now. Try again shortly.'],
    ['adsDisabled', 'Rewarded ads are unavailable in this session.'],
    ['adCooldown', 'Rewarded ads are cooling down. Try again in a moment.'],
    ['other', 'The rewarded ad could not be shown right now. Try again shortly.'],
    ['someFutureCode', 'The rewarded ad could not be shown right now. Try again shortly.'],
  ] as const;

  for (const [code, expectedReason] of adErrorCases) {
    it('adError code ' + code + ' maps to rewarded=false with a player-safe reason and clears ad mute', async () => {
      const fake = createFakeSdk();
      const setExternalMuteOverride = vi.fn();
      const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
      const adapter = new CrazyGamesPlatformAdapter({
        sdk: fake.asSdk(),
        setExternalMuteOverride,
      });

      const attempt = adapter.showRewardedAd('ad_cache_crack');
      const callbacks = fake.getCallbacks()!;
      callbacks.adStarted();
      expect(setExternalMuteOverride).toHaveBeenLastCalledWith(true);

      callbacks.adError({ code, message: 'RAW_SDK_SECRET_MESSAGE' });

      const res = await attempt;
      expect(res).toEqual({
        rewarded: false,
        provider: 'crazygames',
        reason: expectedReason,
      });
      expect(res.reason).not.toContain('RAW_SDK_SECRET_MESSAGE');
      expect(setExternalMuteOverride).toHaveBeenLastCalledWith(false);

      // A late adFinished after adError must never grant the reward.
      callbacks.adFinished();
      await expect(attempt).resolves.toEqual({
        rewarded: false,
        provider: 'crazygames',
        reason: expectedReason,
      });
    });
  }

  it('lifecycle: loading gameplay transitions fire exactly once per state change', async () => {
    const fake = createFakeSdk();
    const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
    const adapter = new CrazyGamesPlatformAdapter({
      sdk: fake.asSdk(),
      setExternalMuteOverride: vi.fn(),
    });

    adapter.onLoadingStart();
    adapter.onLoadingStart();
    expect(fake.sdk.game.loadingStart).toHaveBeenCalledTimes(1);

    // Not playable yet (title screen): no stop, no loadingStop.
    adapter.syncPlayableState(false);
    adapter.syncPlayableState(false);
    expect(fake.sdk.game.gameplayStop).not.toHaveBeenCalled();
    expect(fake.sdk.game.loadingStop).not.toHaveBeenCalled();
    expect(fake.sdk.game.gameplayStart).not.toHaveBeenCalled();

    // First playable: loadingStop then gameplayStart, exactly once.
    adapter.syncPlayableState(true);
    adapter.syncPlayableState(true);
    adapter.syncPlayableState(true);
    expect(fake.sdk.game.loadingStop).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.gameplayStart).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.gameplayStop).not.toHaveBeenCalled();

    // Death overlay / break: one gameplayStop, repeats are no-ops.
    adapter.syncPlayableState(false);
    adapter.syncPlayableState(false);
    expect(fake.sdk.game.gameplayStop).toHaveBeenCalledTimes(1);

    // Resurrect / resume: gameplayStart again, but loadingStop never re-fires.
    adapter.syncPlayableState(true);
    adapter.syncPlayableState(true);
    expect(fake.sdk.game.gameplayStart).toHaveBeenCalledTimes(2);
    expect(fake.sdk.game.loadingStop).toHaveBeenCalledTimes(1);
    expect(fake.sdk.game.loadingStart).toHaveBeenCalledTimes(1);
  });

  it('audio override: external mute ORs with the profile flag and wins over profile sync', async () => {
    const { audio } = await import('../../wl/src/audio');
    try {
      audio.syncSettings(true, true, 100, false);
      expect(audio.isEffectivelyMuted()).toBe(false);

      audio.setExternalMuteOverride(true);
      expect(audio.isExternallyMuted()).toBe(true);
      expect(audio.isEffectivelyMuted()).toBe(true);

      // A profile sync to unmuted cannot fight the external override.
      audio.syncSettings(true, true, 100, false);
      expect(audio.isEffectivelyMuted()).toBe(true);

      // Clearing the override hands control back to the profile flag.
      audio.setExternalMuteOverride(false);
      expect(audio.isEffectivelyMuted()).toBe(false);

      audio.syncSettings(true, true, 100, true);
      expect(audio.isEffectivelyMuted()).toBe(true);

      audio.syncSettings(true, true, 100, false);
      expect(audio.isEffectivelyMuted()).toBe(false);
    } finally {
      audio.setExternalMuteOverride(false);
      audio.syncSettings(true, true, 75, false);
    }
  });

  it('muteAudio listener: SDK mute wins over the in-game toggle and ad mute never clears it early', async () => {
    const { audio } = await import('../../wl/src/audio');
    const fake = createFakeSdk({ muteAudio: false });
    try {
      audio.syncSettings(true, true, 100, false);
      const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
      const adapter = new CrazyGamesPlatformAdapter({ sdk: fake.asSdk() });
      expect(audio.isEffectivelyMuted()).toBe(false);

      fake.emitSettings(true);
      expect(audio.isEffectivelyMuted()).toBe(true);

      // Profile sync to unmuted while the SDK says mute: SDK still wins.
      audio.syncSettings(true, true, 100, false);
      expect(audio.isEffectivelyMuted()).toBe(true);

      // An ad finishing clears only the ad mute, not the SDK mute.
      const attempt = adapter.showRewardedAd('ad_cache_crack');
      const callbacks = fake.getCallbacks()!;
      callbacks.adStarted();
      callbacks.adFinished();
      await attempt;
      expect(audio.isEffectivelyMuted()).toBe(true);

      // SDK unmute: the player profile setting rules again.
      fake.emitSettings(false);
      expect(audio.isEffectivelyMuted()).toBe(false);
    } finally {
      audio.setExternalMuteOverride(false);
      audio.syncSettings(true, true, 75, false);
    }
  });

  it('muteAudio listener invoked with no argument re-reads the game.settings snapshot', async () => {
    const { audio } = await import('../../wl/src/audio');
    const fake = createFakeSdk({ muteAudio: false });
    try {
      audio.syncSettings(true, true, 100, false);
      const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
      new CrazyGamesPlatformAdapter({ sdk: fake.asSdk() });
      expect(audio.isEffectivelyMuted()).toBe(false);

      fake.emitSettingsNoArg(true);
      expect(audio.isEffectivelyMuted()).toBe(true);

      fake.emitSettingsNoArg(false);
      expect(audio.isEffectivelyMuted()).toBe(false);
    } finally {
      audio.setExternalMuteOverride(false);
      audio.syncSettings(true, true, 75, false);
    }
  });

  it('muteAudio initial settings: an SDK that starts muted mutes audio on adapter creation', async () => {
    const { audio } = await import('../../wl/src/audio');
    const fake = createFakeSdk({ muteAudio: true });
    try {
      audio.syncSettings(true, true, 100, false);
      const { CrazyGamesPlatformAdapter } = await import('../../wl/src/platform.crazygames');
      new CrazyGamesPlatformAdapter({ sdk: fake.asSdk() });
      expect(audio.isExternallyMuted()).toBe(true);
      expect(audio.isEffectivelyMuted()).toBe(true);
      expect(fake.hasSettingsListener()).toBe(true);
    } finally {
      audio.setExternalMuteOverride(false);
      audio.syncSettings(true, true, 75, false);
    }
  });
});

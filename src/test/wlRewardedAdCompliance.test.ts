/**
 * CrazyGames slice 7: rewarded-ad labelling + Basic-phase rendering.
 *
 * Pins, in the `wlPlatformNativeAdMob.test.ts` style (resetModules + dynamic
 * import so the build-define guards in `featureFlags.ts` re-read):
 *  - the CrazyGames phase gate: Basic hiding only for a CrazyGames flavour
 *    build whose phase define is "basic" (Full and every non-CrazyGames
 *    build render the rewarded surfaces exactly as before);
 *  - cache crack modal: the ad button carries explicit watch-video-ad
 *    wording with the drawn `video` icon, the vault affordance says the
 *    exchange plainly, the 25s cooldown timer display and both Cache Key
 *    buttons stay, and in Basic neither the button nor the vault ad tap
 *    renders (keys remain);
 *  - Home tab: the +1h Bank button and both Free Boost badges state the
 *    video-ad exchange in visible text (badge text is now "Watch Video Ad",
 *    not title-only "Free Boost"), and none of them render in Basic while
 *    the Cache/Workshop launchers and bench work remain;
 *  - the not-rewarded toast path: adblock/unavailable reasons gain the
 *    per-placement alternative (Cache Key / normal bench work), other
 *    adapter reasons pass through, and a missing reason never falls back
 *    to the vague "skipped" copy.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComputedStats, GameState } from '../../wl/src/types';
import type { HomeComputedMeta, HomeUiState } from '../../wl/src/ui/tabs/homeTab';
import type { ModalHelpers } from '../../wl/src/ui/modals';

function setCrazyGamesDefines(build: boolean | undefined, phase: string | undefined) {
  const g = globalThis as unknown as Record<string, unknown>;
  if (build === undefined) delete g.__WL_CRAZYGAMES_BUILD__;
  else g.__WL_CRAZYGAMES_BUILD__ = build;
  if (phase === undefined) delete g.__WL_CRAZYGAMES_PHASE__;
  else g.__WL_CRAZYGAMES_PHASE__ = phase;
}

const statsStub = {
  dps: 0,
  bossDps: 0,
  equippedCount: 0,
  maxHp: 100,
  maxShield: 0,
  critChance: 0,
  mitigationPct: 0,
} as unknown as ComputedStats;

const metaStub = {
  bossEntryFee: 0,
  endlessEntryFee: 0,
  resurrectFee: 0,
  craftXpPerUnit: 1,
  craftStrongestArea: 'Dustwaste',
  craftRoamXpPerHr: 0,
  idleEfficiency: 0,
  craftQueueEtaSec: 0,
  tickIntervalSec: 1,
  benchLimits: { maxRunning: 1, maxTotal: 1 },
  sharedSnapshot: {
    worldBoss: { bossName: 'Test Boss', hpRemaining: 10, hpMax: 10, activeHunters: 0 },
    standings: { globalDrops: [] },
  },
  getQualityRange: () => ({ min: 0, max: 0 }),
} as unknown as HomeComputedMeta;

const uiStub: HomeUiState = { craftCategory: 'All', craftSearch: '', craftOnlyCraftable: false, craftQty: 1 };

const helpersStub = {} as unknown as ModalHelpers;

function minimalCacheState(adCacheReadyAt: number, cacheKeys = 0): GameState {
  return {
    activeHunterId: 'vesper',
    hunters: { vesper: { loadout: {} } },
    wallet: { cacheKeys },
    market: { adCacheReadyAt },
  } as unknown as GameState;
}

describe('WL rewarded-ad compliance (CrazyGames slice 7)', () => {
  beforeEach(() => {
    vi.resetModules();
    setCrazyGamesDefines(undefined, undefined);
  });

  afterEach(() => {
    setCrazyGamesDefines(undefined, undefined);
    vi.restoreAllMocks();
  });

  it('phase gate: Basic hiding only for flavour build + phase "basic"', async () => {
    const { isCrazyGamesBasicPhase, isCrazyGamesBuild, getCrazyGamesPhase, FEATURE_FLAGS } =
      await import('../../wl/src/data/featureFlags');

    // No build defines (vitest / plain web): identical to a normal build.
    expect(isCrazyGamesBuild()).toBe(false);
    expect(getCrazyGamesPhase()).toBe('basic');
    expect(isCrazyGamesBasicPhase()).toBe(false);
    expect(FEATURE_FLAGS.crazyGamesBasicPhase).toBe(false);

    expect(isCrazyGamesBasicPhase(true, 'basic')).toBe(true);
    expect(isCrazyGamesBasicPhase(true, ' Basic ')).toBe(true);
    expect(isCrazyGamesBasicPhase(true, 'full')).toBe(false);
    expect(isCrazyGamesBasicPhase(false, 'basic')).toBe(false);
    expect(isCrazyGamesBasicPhase(false, 'full')).toBe(false);
  });

  it('phase gate: FEATURE_FLAGS re-reads the defines on a fresh import', async () => {
    setCrazyGamesDefines(true, 'basic');
    const basic = await import('../../wl/src/data/featureFlags');
    expect(basic.FEATURE_FLAGS.crazyGamesBuild).toBe(true);
    expect(basic.FEATURE_FLAGS.crazyGamesBasicPhase).toBe(true);

    vi.resetModules();
    setCrazyGamesDefines(true, 'full');
    const full = await import('../../wl/src/data/featureFlags');
    expect(full.FEATURE_FLAGS.crazyGamesBuild).toBe(true);
    expect(full.FEATURE_FLAGS.crazyGamesBasicPhase).toBe(false);
    expect(full.isCrazyGamesBasicPhase()).toBe(false);
  });

  it('drawn video icon: screen rect + play triangle from the shared icon system', async () => {
    const { icon } = await import('../../wl/src/ui/icons');
    const svg = icon('video', 12);
    expect(svg).toContain('<svg');
    expect(svg).toContain('<rect');
    expect(svg).toContain('<polygon');
    expect(svg).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
  });

  it('free-boost badge: visible ad text meets the 11px type floor (DESIGN \u00a75)', () => {
    const html = readFileSync(join(process.cwd(), 'wl/index.html'), 'utf8');
    const block = html.match(/\.free-boost-badge \{[^}]*\}/)?.[0] ?? '';
    expect(block).toContain('font-size: 11px;');
    expect(block).not.toContain('font-size: 7.5px;');
  });

  it('cache modal (normal build): explicit watch-video-ad label + vault wording, keys + cooldown intact', async () => {
    const { renderModal } = await import('../../wl/src/ui/modals');

    const ready = renderModal({ type: 'crackCache' }, minimalCacheState(Date.now() - 1000), statsStub, helpersStub);
    expect(ready).not.toBeNull();
    const body = ready!.body;
    expect(body).toContain('id="crack-btn-ad"');
    expect(body).toContain('id="crack-btn-ad-label">Watch Video Ad');
    expect(body).toContain('<svg');
    expect(body).toContain('watch a video ad for a free cache');
    expect(body).toContain('WATCH VIDEO AD FOR FREE CACHE');
    expect(body).not.toContain('Free Ad Cache');
    // Cache Key alternatives unchanged on the same modal.
    expect(body).toContain('data-do-crack="key"');
    expect(body).toContain('Open 1× (1 Key)');
    expect(body).toContain('data-do-crack="five"');
    expect(body).toContain('Open 5× (5 Keys)');

    // 25-second cooldown timer display unchanged while cooling down.
    const cooling = renderModal({ type: 'crackCache' }, minimalCacheState(Date.now() + 25_000), statsStub, helpersStub);
    expect(cooling!.body).toMatch(/id="crack-btn-ad-label">Ad \d+s</);
    expect(cooling!.body).toContain('disabled');
  });

  it('cache modal (CrazyGames Basic): ad button and vault ad tap not rendered, keys remain', async () => {
    setCrazyGamesDefines(true, 'basic');
    const { renderModal } = await import('../../wl/src/ui/modals');
    const res = renderModal({ type: 'crackCache' }, minimalCacheState(Date.now() - 1000), statsStub, helpersStub);
    expect(res).not.toBeNull();
    const body = res!.body;
    expect(body).not.toContain('crack-btn-ad');
    expect(body).not.toContain('Watch Video Ad');
    expect(body).not.toContain('data-do-crack="ad"');
    expect(body).not.toContain('video ad for a free cache');
    expect(body).toContain('data-do-crack="key"');
    expect(body).toContain('Open 1× (1 Key)');
    expect(body).toContain('data-do-crack="five"');
    expect(body).toContain('EARN KEYS FROM BOSSES & DISPATCH');
  });

  it('cache modal (CrazyGames Full): rewarded surfaces render as in a normal build', async () => {
    setCrazyGamesDefines(true, 'full');
    const { renderModal } = await import('../../wl/src/ui/modals');
    const res = renderModal({ type: 'crackCache' }, minimalCacheState(Date.now() - 1000), statsStub, helpersStub);
    expect(res!.body).toContain('id="crack-btn-ad"');
    expect(res!.body).toContain('Watch Video Ad');
    expect(res!.body).toContain('data-do-crack="ad"');
  });

  it('home tab (normal build): bench button + badges state the video-ad exchange in visible text', async () => {
    const { renderHomeTab } = await import('../../wl/src/ui/tabs/homeTab');
    const { createEmptyLiveState } = await import('../../wl/src/api/clientStateStore');
    const state = createEmptyLiveState();
    state.run.viewMode = 'craft';
    state.wallet.cacheKeys = 0;
    state.market.adCacheReadyAt = Date.now() - 1000;
    state.craft.benchTimeBankSec = 0;

    const html = renderHomeTab(state, statsStub, uiStub, metaStub);
    expect(html).toContain('data-bank-ad-bench="1"');
    expect(html).toContain('Watch Video Ad: +1h Bank');
    expect(html).toContain('<svg');
    expect(html.match(/free-boost-badge/g)).toHaveLength(2);
    expect(html.match(/>Watch Video Ad<\/span>/g)).toHaveLength(2);
    expect(html).not.toContain('>Free Boost<');
    expect(html).toContain('Free Cache Ready · Watch a Video Ad to Open');
    expect(html).not.toContain('Free Ad Cache Ready');
  });

  it('home tab (CrazyGames Basic): bench button + badges not rendered, launchers and bench work remain', async () => {
    setCrazyGamesDefines(true, 'basic');
    const { renderHomeTab } = await import('../../wl/src/ui/tabs/homeTab');
    const { createEmptyLiveState } = await import('../../wl/src/api/clientStateStore');
    const state = createEmptyLiveState();
    state.run.viewMode = 'craft';
    state.wallet.cacheKeys = 0;
    state.market.adCacheReadyAt = Date.now() - 1000;
    state.craft.benchTimeBankSec = 0;

    const html = renderHomeTab(state, statsStub, uiStub, metaStub);
    expect(html).not.toContain('data-bank-ad-bench');
    expect(html).not.toContain('free-boost-badge');
    expect(html).not.toContain('Watch Video Ad');
    expect(html).not.toContain('Free Ad Cache');
    // Normal bench work + key path remain fully available.
    expect(html).toContain('Workshop Bench');
    expect(html).toContain('data-open-modal="crackCache"');
    expect(html).toContain('Cache (0)');
    expect(html).toContain('Earn Keys from Bosses, Dispatch & Market');
  });

  it('home tab (CrazyGames Full): bench button + badges render as in a normal build', async () => {
    setCrazyGamesDefines(true, 'full');
    const { renderHomeTab } = await import('../../wl/src/ui/tabs/homeTab');
    const { createEmptyLiveState } = await import('../../wl/src/api/clientStateStore');
    const state = createEmptyLiveState();
    state.run.viewMode = 'craft';
    state.wallet.cacheKeys = 0;
    state.market.adCacheReadyAt = Date.now() - 1000;
    state.craft.benchTimeBankSec = 0;

    const html = renderHomeTab(state, statsStub, uiStub, metaStub);
    expect(html).toContain('data-bank-ad-bench="1"');
    expect(html).toContain('Watch Video Ad: +1h Bank');
    expect(html.match(/>Watch Video Ad<\/span>/g)).toHaveLength(2);
  });

  it('not-rewarded toast copy: adblock + unavailable gain the placement alternative', async () => {
    const { rewardedAdFailureToast } = await import('../../wl/src/platform');
    const keyAlt = 'Open with a Cache Key instead.';

    expect(
      rewardedAdFailureToast({ rewarded: false, provider: 'crazygames', reason: 'Adblock detected' }, keyAlt),
    ).toBe('Rewarded video ads are unavailable (ad blocked). Open with a Cache Key instead.');
    expect(rewardedAdFailureToast({ rewarded: false, provider: 'crazygames', reason: 'ad-blocker' }, keyAlt)).toBe(
      'Rewarded video ads are unavailable (ad blocked). Open with a Cache Key instead.',
    );
    expect(
      rewardedAdFailureToast(
        { rewarded: false, provider: 'crazygames', reason: 'Rewarded ads are unavailable right now.' },
        keyAlt,
      ),
    ).toBe('Rewarded ads are unavailable right now. Open with a Cache Key instead.');
    expect(
      rewardedAdFailureToast(
        { rewarded: false, provider: 'admob', reason: 'Rewarded ads are unavailable on this device' },
        keyAlt,
      ),
    ).toBe('Rewarded ads are unavailable on this device. Open with a Cache Key instead.');
    expect(
      rewardedAdFailureToast({ rewarded: false, provider: 'crazygames', reason: 'Rewarded ads unavailable!' }, keyAlt),
    ).toBe('Rewarded ads unavailable! Open with a Cache Key instead.');
  });

  it('not-rewarded toast copy: other reasons pass through; missing reason is plain, never "skipped"', async () => {
    const { rewardedAdFailureToast } = await import('../../wl/src/platform');
    const benchAlt = 'Bench work continues as normal.';

    expect(
      rewardedAdFailureToast(
        { rewarded: false, provider: 'admob', reason: 'Ad closed before the reward was earned.' },
        benchAlt,
      ),
    ).toBe('Ad closed before the reward was earned.');
    const fallback = rewardedAdFailureToast({ rewarded: false, provider: 'admob' }, benchAlt);
    expect(fallback).toBe('Rewarded video ad not completed. Bench work continues as normal.');
    expect(fallback).not.toContain('skipped');
  });
});

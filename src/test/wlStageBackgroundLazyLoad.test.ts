/**
 * Lazy stage backgrounds for Wasteland Loot (wl/src/ui/stageCanvas.ts,
 * CrazyGames slice 8, PLAN sections 3/5/8 priority asset work).
 *
 * There is no pre-existing stageCanvas canvas-render test harness in the
 * repo, so this file deliberately does not invent one (no pixel/canvas
 * assertions). It covers the logic that can be pinned without a canvas:
 * the preload-list computation, the mode-to-background mapping, the
 * lazy-load trigger in ensureBackgroundForMode (called by render() with
 * the current view mode on every frame), and the readiness predicate
 * render() uses to keep its existing solid fallback (#120c06) until an
 * image has loaded. Full-mode pixel rendering is unchanged code after
 * the readiness guard and is verified by inspection / capture notes in
 * the PR, not claimed here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INITIAL_STAGE_PRELOAD_PATHS,
  LAZY_STAGE_BACKGROUND_PATHS,
  LiveStageRenderer,
  STAGE_BOSS_BACKGROUND_PATH,
  STAGE_CRAFT_BACKGROUND_PATH,
  STAGE_EXTRACT_BACKGROUND_PATH,
  STAGE_ROAM_BACKGROUND_PATH,
  isStageBackgroundReady,
  stageBackgroundPathForMode,
} from '../../wl/src/ui/stageCanvas';

class FakeImage {
  static instances: FakeImage[] = [];
  src = '';
  complete = false;
  naturalWidth = 0;
  naturalHeight = 0;

  constructor() {
    FakeImage.instances.push(this);
  }

  static reset(): void {
    FakeImage.instances = [];
  }

  static forSrc(src: string): FakeImage[] {
    return FakeImage.instances.filter((img) => img.src === src);
  }
}

function asFakeImage(img: HTMLImageElement): FakeImage {
  return img as unknown as FakeImage;
}

function markLoaded(img: FakeImage): void {
  img.complete = true;
  img.naturalWidth = 396;
  img.naturalHeight = 158;
}

function markFailed(img: FakeImage): void {
  img.complete = true;
  img.naturalWidth = 0;
  img.naturalHeight = 0;
}

describe('wl stage backgrounds lazy load (slice 8)', () => {
  beforeEach(() => {
    FakeImage.reset();
    vi.stubGlobal('Image', FakeImage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    FakeImage.reset();
  });

  it('maps every view mode to its existing background path', () => {
    expect(stageBackgroundPathForMode('roam')).toBe(STAGE_ROAM_BACKGROUND_PATH);
    expect(stageBackgroundPathForMode('endless')).toBe(STAGE_ROAM_BACKGROUND_PATH);
    expect(stageBackgroundPathForMode('boss')).toBe(STAGE_BOSS_BACKGROUND_PATH);
    expect(stageBackgroundPathForMode('craft')).toBe(STAGE_CRAFT_BACKGROUND_PATH);
    expect(stageBackgroundPathForMode('extract')).toBe(STAGE_EXTRACT_BACKGROUND_PATH);
  });

  it('preload list is roam plus the six sprites, with boss/craft/extract deferred', () => {
    expect([...INITIAL_STAGE_PRELOAD_PATHS]).toEqual([
      'assets/backgrounds/stage_roam.png',
      'assets/sprites/hunter_gunslinger.png',
      'assets/sprites/hunter_demo.png',
      'assets/sprites/hunter_scavenger.png',
      'assets/sprites/hunter_fixer.png',
      'assets/sprites/enemy_drone.png',
      'assets/sprites/enemy_boss.png',
    ]);
    expect([...LAZY_STAGE_BACKGROUND_PATHS]).toEqual([
      STAGE_BOSS_BACKGROUND_PATH,
      STAGE_CRAFT_BACKGROUND_PATH,
      STAGE_EXTRACT_BACKGROUND_PATH,
    ]);
    for (const lazyPath of LAZY_STAGE_BACKGROUND_PATHS) {
      expect(INITIAL_STAGE_PRELOAD_PATHS).not.toContain(lazyPath);
    }
    expect(INITIAL_STAGE_PRELOAD_PATHS).toContain(STAGE_ROAM_BACKGROUND_PATH);
  });

  it('construction preloads only the initial list, exactly as before for roam/sprites', () => {
    const renderer = new LiveStageRenderer();
    expect(renderer).toBeInstanceOf(LiveStageRenderer);
    // The constructor also builds the hunter rig (its own body/weapon
    // sprites, pre-existing and unrelated to backgrounds), so pin the
    // background/sprite preloads in order rather than the full list.
    const preloadedSrcs = FakeImage.instances
      .map((img) => img.src)
      .filter((src) => INITIAL_STAGE_PRELOAD_PATHS.includes(src));
    expect(preloadedSrcs).toEqual([...INITIAL_STAGE_PRELOAD_PATHS]);
    for (const lazyPath of LAZY_STAGE_BACKGROUND_PATHS) {
      expect(FakeImage.forSrc(lazyPath)).toHaveLength(0);
    }
  });

  it('lazy-loads a background on first entry to its mode and de-duplicates while in flight', () => {
    const renderer = new LiveStageRenderer();
    const preloadCount = FakeImage.instances.length;

    const first = asFakeImage(renderer.ensureBackgroundForMode('boss'));
    expect(first.src).toBe(STAGE_BOSS_BACKGROUND_PATH);
    expect(FakeImage.instances.length).toBe(preloadCount + 1);
    expect(isStageBackgroundReady(first as unknown as HTMLImageElement)).toBe(false);

    const again = asFakeImage(renderer.ensureBackgroundForMode('boss'));
    expect(again).toBe(first);
    expect(FakeImage.forSrc(STAGE_BOSS_BACKGROUND_PATH)).toHaveLength(1);

    markLoaded(first);
    expect(isStageBackgroundReady(first as unknown as HTMLImageElement)).toBe(true);
    const loaded = asFakeImage(renderer.ensureBackgroundForMode('boss'));
    expect(loaded).toBe(first);
    expect(FakeImage.forSrc(STAGE_BOSS_BACKGROUND_PATH)).toHaveLength(1);

    const craft = asFakeImage(renderer.ensureBackgroundForMode('craft'));
    const extract = asFakeImage(renderer.ensureBackgroundForMode('extract'));
    expect(craft.src).toBe(STAGE_CRAFT_BACKGROUND_PATH);
    expect(extract.src).toBe(STAGE_EXTRACT_BACKGROUND_PATH);
    expect(FakeImage.forSrc(STAGE_CRAFT_BACKGROUND_PATH)).toHaveLength(1);
    expect(FakeImage.forSrc(STAGE_EXTRACT_BACKGROUND_PATH)).toHaveLength(1);
  });

  it('endless reuses the preloaded roam background without a new request', () => {
    const renderer = new LiveStageRenderer();
    const roamPreload = FakeImage.forSrc(STAGE_ROAM_BACKGROUND_PATH)[0];
    const endlessBg = asFakeImage(renderer.ensureBackgroundForMode('endless'));
    expect(endlessBg).toBe(roamPreload);
    expect(FakeImage.forSrc(STAGE_ROAM_BACKGROUND_PATH)).toHaveLength(1);
  });

  it('keeps the fallback on a failed load and retries only on the next mode entry', () => {
    const renderer = new LiveStageRenderer();

    const first = asFakeImage(renderer.ensureBackgroundForMode('extract'));
    markFailed(first);
    expect(isStageBackgroundReady(first as unknown as HTMLImageElement)).toBe(false);

    const sameEntry = asFakeImage(renderer.ensureBackgroundForMode('extract'));
    expect(sameEntry).toBe(first);
    expect(FakeImage.forSrc(STAGE_EXTRACT_BACKGROUND_PATH)).toHaveLength(1);

    renderer.ensureBackgroundForMode('roam');
    const retried = asFakeImage(renderer.ensureBackgroundForMode('extract'));
    expect(retried).not.toBe(first);
    expect(retried.src).toBe(STAGE_EXTRACT_BACKGROUND_PATH);
    expect(FakeImage.forSrc(STAGE_EXTRACT_BACKGROUND_PATH)).toHaveLength(2);
    expect(isStageBackgroundReady(retried as unknown as HTMLImageElement)).toBe(false);

    markLoaded(retried);
    expect(isStageBackgroundReady(retried as unknown as HTMLImageElement)).toBe(true);
  });

  it('readiness predicate: missing, in-flight and failed images are not ready', () => {
    expect(isStageBackgroundReady(undefined)).toBe(false);
    const inFlight = new FakeImage();
    expect(isStageBackgroundReady(inFlight as unknown as HTMLImageElement)).toBe(false);
    markLoaded(inFlight);
    expect(isStageBackgroundReady(inFlight as unknown as HTMLImageElement)).toBe(true);
    markFailed(inFlight);
    expect(isStageBackgroundReady(inFlight as unknown as HTMLImageElement)).toBe(false);
  });
});

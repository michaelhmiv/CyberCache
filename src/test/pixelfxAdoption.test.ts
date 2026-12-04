/**
 * pixelfx adoption guards (adoption brief, 2026-12-04).
 *
 * The vendored subset (src/vendor/pixelfx, pinned at patch-gg/pixelfx
 * 5294518ce7c72e48b6100a744596e0acf57f2826) is plain JS with no test
 * suite of its own — these tests are the in-repo half of its gate
 * (the CI fx:check job runs upstream check.mjs over the same set):
 *
 *  - the registry holds exactly the brief's take-list (23 effects);
 *  - every adopted effect renders real pixels under a GAME palette
 *    with the light buffer forced off, deterministically per seed;
 *  - one-shots end empty and report done (they can never outlive
 *    their beat or hold a drop hostage);
 *  - no vendored file reaches for unseeded randomness;
 *  - the concurrency budget refuses past its cap.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// Vendored pixelfx runtime (plain JS, MIT — see src/vendor/pixelfx).
import { createFrame, clearFrame, createFx } from '@/vendor/pixelfx/src/core/fx.js';
import {
  PIXELFX_ADOPTED_IDS,
  PIXELFX_MAX_LIVE,
  createPixelfxBudget,
  getPixelfxModule,
  pixelfxContactPalette,
  pixelfxSeed,
} from '@/lib/pixel/pixelfx';

const EXPECTED_IDS = [
  'pickups/collect-burst',
  'pickups/coin-spin',
  'pickups/crystal-shard',
  'pickups/gem-spin',
  'pickups/key-glint',
  'spawn/coin-drop',
  'spawn/poof',
  'spawn/disintegrate',
  'status/bleeding',
  'status/burning',
  'status/charmed',
  'status/confused',
  'status/cursed',
  'status/frozen',
  'status/haste',
  'status/petrified',
  'status/poisoned',
  'status/rage',
  'status/sleep',
  'status/slowed',
  'status/stunned',
  'impacts/crit-hit',
  'impacts/hit-spark',
].sort();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderFrames(id: string, seed: number, steps: number): any[] {
  const mod = getPixelfxModule(id as never);
  const meta = mod.meta;
  const frame = createFrame(meta.size[0], meta.size[1]);
  const inst = createFx(mod, {
    x: meta.origin[0],
    y: meta.origin[1],
    seed,
    palette: pixelfxContactPalette(id as never),
    light: 0,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const frames: any[] = [];
  for (let i = 0; i < steps; i++) {
    inst.update(1 / 30);
    clearFrame(frame);
    inst.draw(frame);
    frames.push({ color: frame.color.slice(), inst });
  }
  return frames;
}

const litPixels = (frame: { color: Uint32Array }): number => {
  let n = 0;
  for (const c of frame.color) if (c >>> 24) n++;
  return n;
};

describe('pixelfx adoption', () => {
  it('registers exactly the brief take-list', () => {
    expect([...PIXELFX_ADOPTED_IDS].sort()).toEqual(EXPECTED_IDS);
    for (const id of PIXELFX_ADOPTED_IDS) {
      const mod = getPixelfxModule(id);
      expect(mod?.meta, id).toBeTruthy();
      expect(mod.draw || mod.create, id).toBeTruthy();
    }
  });

  it('renders every adopted effect deterministically under game palettes, light off', () => {
    for (const id of PIXELFX_ADOPTED_IDS) {
      const a = renderFrames(id, 7, 20);
      const b = renderFrames(id, 7, 20);
      const peakA = Math.max(...a.map(litPixels));
      expect(peakA, `${id} draws nothing`).toBeGreaterThan(0);
      for (let i = 0; i < a.length; i++) {
        expect(Buffer.from(a[i].color.buffer).equals(Buffer.from(b[i].color.buffer)), `${id} frame ${i}`).toBe(true);
      }
    }
  });

  it('one-shots end empty and report done', () => {
    for (const id of PIXELFX_ADOPTED_IDS) {
      const mod = getPixelfxModule(id);
      if (mod.meta.loop) continue;
      const frames = renderFrames(id, 11, Math.ceil((mod.meta.duration + 0.6) * 30));
      const last = frames[frames.length - 1];
      expect(last.inst.done(), `${id} never finishes`).toBe(true);
      expect(litPixels(last), `${id} still drawn at the end`).toBe(0);
    }
  });

  it('no vendored file uses unseeded randomness', () => {
    const root = join(process.cwd(), 'src/vendor/pixelfx/src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, name.name);
        if (name.isDirectory()) walk(p);
        else if (name.name.endsWith('.js')) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('Math.random');
    }
  });

  it('the concurrency budget refuses past the cap and recovers on release', () => {
    const budget = createPixelfxBudget(2);
    expect(budget.acquire()).toBe(true);
    expect(budget.acquire()).toBe(true);
    expect(budget.acquire()).toBe(false);
    budget.release();
    expect(budget.acquire()).toBe(true);
    expect(PIXELFX_MAX_LIVE).toBeGreaterThan(0);
  });

  it('beat seeds are stable per id', () => {
    expect(pixelfxSeed('tick:abc:impacts/crit-hit')).toBe(pixelfxSeed('tick:abc:impacts/crit-hit'));
    expect(pixelfxSeed('tick:abc')).not.toBe(pixelfxSeed('tick:abd'));
  });
});

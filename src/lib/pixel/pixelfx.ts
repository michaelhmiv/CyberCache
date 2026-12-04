/**
 * pixelfx glue — the game's one door to the vendored pixelfx subset
 * (src/vendor/pixelfx, pinned at patch-gg/pixelfx
 * 5294518ce7c72e48b6100a744596e0acf57f2826; see that folder's README).
 *
 * Laws this module holds (adoption brief, 2026-12-04):
 *  - Palettes are CyberCache game hexes only. Ramps are BUILT from game
 *    colors (element dialects, drop beam colors, the credits gold) —
 *    no stock pixelfx ramp ever reaches a shipped surface.
 *  - `light: 0` everywhere: the additive light buffer stays OFF until
 *    the owner makes a per-surface ruling (DESIGN.md §12, OPEN).
 *  - Presentation only. Effects are seeded from beat ids and mounted
 *    after the Chef has already awarded the drop; they can never
 *    delay, alter, or lose one. Sample B timings and the LootMoment
 *    rarity ladder are untouched — nothing here retimes anything.
 *  - A concurrency cap per surface; when the cap is full the layer
 *    simply does not mount (the in-house DOM kit is already running —
 *    that IS the degradation path).
 */
import { Element } from '@/types/game';
import { ELEMENT_DIALECTS } from './elementFx';
// Vendored pixelfx modules (plain JS, MIT — see src/vendor/pixelfx).
import { hex, mix, toHex } from '@/vendor/pixelfx/src/core/color.js';
import * as collectBurst from '@/vendor/pixelfx/src/fx/pickups/collect-burst.js';
import * as coinSpin from '@/vendor/pixelfx/src/fx/pickups/coin-spin.js';
import * as crystalShard from '@/vendor/pixelfx/src/fx/pickups/crystal-shard.js';
import * as gemSpin from '@/vendor/pixelfx/src/fx/pickups/gem-spin.js';
import * as keyGlint from '@/vendor/pixelfx/src/fx/pickups/key-glint.js';
import * as coinDrop from '@/vendor/pixelfx/src/fx/spawn/coin-drop.js';
import * as poof from '@/vendor/pixelfx/src/fx/spawn/poof.js';
import * as disintegrate from '@/vendor/pixelfx/src/fx/spawn/disintegrate.js';
import * as bleeding from '@/vendor/pixelfx/src/fx/status/bleeding.js';
import * as burning from '@/vendor/pixelfx/src/fx/status/burning.js';
import * as charmed from '@/vendor/pixelfx/src/fx/status/charmed.js';
import * as confused from '@/vendor/pixelfx/src/fx/status/confused.js';
import * as cursed from '@/vendor/pixelfx/src/fx/status/cursed.js';
import * as frozen from '@/vendor/pixelfx/src/fx/status/frozen.js';
import * as haste from '@/vendor/pixelfx/src/fx/status/haste.js';
import * as petrified from '@/vendor/pixelfx/src/fx/status/petrified.js';
import * as poisoned from '@/vendor/pixelfx/src/fx/status/poisoned.js';
import * as rage from '@/vendor/pixelfx/src/fx/status/rage.js';
import * as sleep from '@/vendor/pixelfx/src/fx/status/sleep.js';
import * as slowed from '@/vendor/pixelfx/src/fx/status/slowed.js';
import * as stunned from '@/vendor/pixelfx/src/fx/status/stunned.js';
import * as critHit from '@/vendor/pixelfx/src/fx/impacts/crit-hit.js';
import * as hitSpark from '@/vendor/pixelfx/src/fx/impacts/hit-spark.js';

export type PixelfxId =
  | 'pickups/collect-burst'
  | 'pickups/coin-spin'
  | 'pickups/crystal-shard'
  | 'pickups/gem-spin'
  | 'pickups/key-glint'
  | 'spawn/coin-drop'
  | 'spawn/poof'
  | 'spawn/disintegrate'
  | 'status/bleeding'
  | 'status/burning'
  | 'status/charmed'
  | 'status/confused'
  | 'status/cursed'
  | 'status/frozen'
  | 'status/haste'
  | 'status/petrified'
  | 'status/poisoned'
  | 'status/rage'
  | 'status/sleep'
  | 'status/slowed'
  | 'status/stunned'
  | 'impacts/crit-hit'
  | 'impacts/hit-spark';

/** The adopted first wave — exactly the brief's take-list, no more. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const PIXELFX_MODULES: Record<PixelfxId, any> = {
  'pickups/collect-burst': collectBurst,
  'pickups/coin-spin': coinSpin,
  'pickups/crystal-shard': crystalShard,
  'pickups/gem-spin': gemSpin,
  'pickups/key-glint': keyGlint,
  'spawn/coin-drop': coinDrop,
  'spawn/poof': poof,
  'spawn/disintegrate': disintegrate,
  'status/bleeding': bleeding,
  'status/burning': burning,
  'status/charmed': charmed,
  'status/confused': confused,
  'status/cursed': cursed,
  'status/frozen': frozen,
  'status/haste': haste,
  'status/petrified': petrified,
  'status/poisoned': poisoned,
  'status/rage': rage,
  'status/sleep': sleep,
  'status/slowed': slowed,
  'status/stunned': stunned,
  'impacts/crit-hit': critHit,
  'impacts/hit-spark': hitSpark,
};

export const PIXELFX_ADOPTED_IDS = Object.keys(PIXELFX_MODULES) as PixelfxId[];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getPixelfxModule = (id: PixelfxId): any => PIXELFX_MODULES[id];

/** Max simultaneous live pixelfx instances on one surface. */
export const PIXELFX_MAX_LIVE = 6;

/**
 * A tiny counting budget for live instances. Acquire before mounting;
 * when it returns false the caller skips the effect — the in-house DOM
 * kit underneath is the degradation path, so a skipped effect is never
 * a missing beat.
 */
export function createPixelfxBudget(max: number = PIXELFX_MAX_LIVE) {
  let live = 0;
  return {
    acquire(): boolean {
      if (live >= max) return false;
      live += 1;
      return true;
    },
    release(): void {
      live = Math.max(0, live - 1);
    },
    get live(): number {
      return live;
    },
  };
}

/** FNV-1a hash of a beat id — the seed every mounted effect runs on. */
export function pixelfxSeed(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100000;
}

const BLACK = '#000000';
const WHITE = '#ffffff';

/**
 * Build a dark→bright ramp from ONE game hex: shaded toward black
 * below, lifted toward white above. Every step is derived from the
 * passed game color — no foreign hue ever enters.
 */
export function buildRamp(baseHex: string, steps = 8): string[] {
  const base = hex(baseHex);
  const black = hex(BLACK);
  const white = hex(WHITE);
  const out: string[] = [];
  const darks = Math.floor((steps - 1) / 2);
  for (let i = darks; i >= 1; i--) out.push(toHex(mix(base, black, (i / (darks + 1)) * 0.85)));
  out.push(toHex(base));
  const lights = steps - 1 - darks;
  for (let i = 1; i <= lights; i++) out.push(toHex(mix(base, white, (i / (lights + 1)) * 0.8)));
  return out;
}

/** The element's ramp, built from its dialect colors (§4.6). */
export function elementRamp(element: Element): string[] {
  const d = ELEMENT_DIALECTS[element];
  const stops = [d.tracerTrailColor, d.tracerColor, d.impactColor, d.muzzleColor];
  const out: string[] = [toHex(mix(hex(stops[0]), hex(BLACK), 0.45))];
  for (const s of stops) out.push(toHex(hex(s)));
  out.push(toHex(mix(hex(d.muzzleColor), hex(WHITE), 0.5)));
  out.push(WHITE);
  return out;
}

/** A ramp in a drop's own beam color (dropColors identity). */
export const beamRamp = (beamHex: string): string[] => buildRamp(beamHex);

/** The credits gold ramp (dropColors: credits speak #FFD700). */
export const GOLD_RAMP = buildRamp('#FFD700');

/**
 * Which status loop an element speaks while its target is engaged.
 * Keyed to server state as the client receives it: the loadout's
 * element is server-derived, the target is the Chef-synced kill
 * cycle. The other seven adopted status loops (charmed, confused,
 * haste, petrified, rage, sleep, slowed) are registered and checked
 * but mount only when a server state names them — none does yet.
 */
export const STATUS_BY_ELEMENT: Record<Element, PixelfxId> = {
  [Element.Kinetic]: 'status/bleeding',
  [Element.Fire]: 'status/burning',
  [Element.Shock]: 'status/stunned',
  [Element.Corrosive]: 'status/poisoned',
  [Element.Cryo]: 'status/frozen',
  [Element.Void]: 'status/cursed',
};

/** Representative game palette per adopted effect — the contact-sheet
 *  driver (scripts/fx/contact-sheets.ts) renders exactly these, so
 *  what the owner reviews is what the game runs. */
export function pixelfxContactPalette(id: PixelfxId): string[] {
  switch (id) {
    case 'pickups/collect-burst':
    case 'pickups/coin-spin':
    case 'pickups/key-glint':
    case 'spawn/coin-drop':
      return GOLD_RAMP;
    case 'pickups/crystal-shard':
      return elementRamp(Element.Cryo);
    case 'pickups/gem-spin':
      return elementRamp(Element.Void);
    case 'spawn/poof':
      return elementRamp(Element.Kinetic);
    case 'spawn/disintegrate':
      return elementRamp(Element.Void);
    case 'impacts/crit-hit':
    case 'impacts/hit-spark':
      return elementRamp(Element.Fire);
    case 'status/bleeding':
      return elementRamp(Element.Kinetic);
    case 'status/burning':
      return elementRamp(Element.Fire);
    case 'status/stunned':
      return elementRamp(Element.Shock);
    case 'status/poisoned':
      return elementRamp(Element.Corrosive);
    case 'status/frozen':
    case 'status/slowed':
      return elementRamp(Element.Cryo);
    case 'status/cursed':
      return elementRamp(Element.Void);
    default:
      return GOLD_RAMP;
  }
}

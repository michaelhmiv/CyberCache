import type { ActivityMode, CraftJob, ElementType, GameState, GearItem, HunterId, Rarity, WeaponType } from '../types';
import type { StageFxEvent } from '../data/stateHelpers';
import { BOSSES } from '../data/catalog';
import { ENEMY_VARIANTS, SECTOR_MUTATORS, SHIFTING_SUBZONES } from '../data/procedural';
import { GHOST_RUNNER_HANDLES } from '../data/social';
import { ArticulatedHunterRig } from './hunterRig';

interface GhostRunner {
  handle: string;
  spritePath: string;
  x: number;
  y: number;
  vx: number;
  w: number;
  h: number;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  lane: 'left' | 'right' | 'center';
  isCrit?: boolean;
  isMajor?: boolean;
}

interface ImpactRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  core: string;
  width: number;
  life: number;
  maxLife: number;
}

interface GroundRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  core: string;
  life: number;
  maxLife: number;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
}

interface HunterBark {
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  life: number;
}

interface ShellCasing {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  color: string;
  life: number;
}

interface TracerBolt {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  core: string;
  width: number;
  life: number;
  maxLife: number;
  rarityGlow?: string;
}

interface LootBeam {
  x: number;
  color: string;
  life: number;
  maxLife: number;
  isLegendary: boolean;
}

interface RisingCraftUnit {
  x: number;
  y: number;
  vy: number;
  label: string;
  life: number;
  maxLife: number;
}

interface WeatherDrop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
}

const RARITY_HEX: Record<Rarity, string> = {
  common: '#f5ecda',
  uncommon: '#57d93d',
  rare: '#57b6ff',
  epic: '#f07df2',
  legendary: '#ffd21f',
};

const RARITY_FX_SCALE: Record<Rarity, number> = {
  common: 0.85,
  uncommon: 0.96,
  rare: 1.12,
  epic: 1.28,
  legendary: 1.48,
};

const HUNTER_BARKS: Record<HunterId, Record<'crit' | 'bossKill' | 'lowHp', string[]>> = {
  vesper: {
    crit: ['Dead center.', 'Rivet through the optics.', 'Called it.'],
    bossKill: ['Big iron, bigger scrap pile.', 'Bounty closed.', 'Next tyrant up.'],
    lowHp: ['Still standing—barely.', 'Need a patch, now!', 'Running hot!'],
  },
  silas: {
    crit: ['Right in the seam!', 'Shrapnel special!', 'Feel that shockwave!'],
    bossKill: ['Demolition complete!', 'Reduced to slag!', 'That left a crater!'],
    lowHp: ['Armor\'s smoking—keep firing!', 'Hull\'s rattling!', 'Patch me up!'],
  },
  josie: {
    crit: ['Pristine salvage!', 'Clean strip!', 'Extra Cr on that one.'],
    bossKill: ['Dibs on the core!', 'Jackpot haul!', 'Stripped to the frame!'],
    lowHp: ['Too close for comfort!', 'Not losing this haul!', 'Shields—anybody?!'],
  },
  doc: {
    crit: ['Calibrated to the mil.', 'Optimal impact.', 'Textbook fracture.'],
    bossKill: ['Chassis neutralized.', 'Telemetry logged.', 'Clean teardown.'],
    lowHp: ['Vitals dipping!', 'Emergency patch needed!', 'Integrity critical!'],
  },
};

const ELEMENT_HEX: Record<ElementType, { core: string; glow: string }> = {
  kinetic: { core: '#fff2cc', glow: '#ffa01f' },
  fire: { core: '#ffe28a', glow: '#ff5c1c' },
  shock: { core: '#e6fbff', glow: '#3fd6e8' },
  corrosive: { core: '#e8ffb5', glow: '#7ee342' },
  cryo: { core: '#f0fcff', glow: '#78d8ff' },
  void: { core: '#f3d9ff', glow: '#b975ff' },
};

/**
 * Stage background paths by view mode (CrazyGames slice 8, PLAN sections 3/5/8).
 *
 * Only the roam background (also used by endless) preloads at construction:
 * it is what the player sees first. The boss, craft and extract backgrounds
 * (9,339,402 bytes combined) lazy-load on first entry to their mode via
 * ensureBackgroundForMode; until the image arrives the renderer draws its
 * existing solid fallback (#120c06 in render) and then swaps the image in,
 * with the same layout and draw order as before.
 */
export const STAGE_ROAM_BACKGROUND_PATH = 'assets/backgrounds/stage_roam.png';
export const STAGE_BOSS_BACKGROUND_PATH = 'assets/backgrounds/stage_boss.png';
export const STAGE_CRAFT_BACKGROUND_PATH = 'assets/backgrounds/stage_craft.png';
export const STAGE_EXTRACT_BACKGROUND_PATH = 'assets/backgrounds/stage_extract.png';

export const STAGE_BACKGROUND_PATH_BY_MODE = {
  roam: STAGE_ROAM_BACKGROUND_PATH,
  endless: STAGE_ROAM_BACKGROUND_PATH,
  boss: STAGE_BOSS_BACKGROUND_PATH,
  craft: STAGE_CRAFT_BACKGROUND_PATH,
  extract: STAGE_EXTRACT_BACKGROUND_PATH,
} as const;

export function stageBackgroundPathForMode(mode: ActivityMode): string {
  return STAGE_BACKGROUND_PATH_BY_MODE[mode] ?? STAGE_ROAM_BACKGROUND_PATH;
}

/** Backgrounds deferred until first entry to their mode (slice 8). */
export const LAZY_STAGE_BACKGROUND_PATHS: readonly string[] = [
  STAGE_BOSS_BACKGROUND_PATH,
  STAGE_CRAFT_BACKGROUND_PATH,
  STAGE_EXTRACT_BACKGROUND_PATH,
];

/**
 * Images fetched at construction: the roam background (the first screen
 * shown) plus the six hunter/enemy sprites the stage draws immediately.
 * The lazy backgrounds above are deliberately absent.
 */
export const INITIAL_STAGE_PRELOAD_PATHS: readonly string[] = [
  STAGE_ROAM_BACKGROUND_PATH,
  'assets/sprites/hunter_gunslinger.png',
  'assets/sprites/hunter_demo.png',
  'assets/sprites/hunter_scavenger.png',
  'assets/sprites/hunter_fixer.png',
  'assets/sprites/enemy_drone.png',
  'assets/sprites/enemy_boss.png',
];

/**
 * True only when an image has actually loaded and can be drawn.
 * Missing, still-in-flight, or failed (complete with no pixels) images
 * all read as not-ready, so render keeps its solid fallback.
 */
export function isStageBackgroundReady(
  img: HTMLImageElement | undefined,
): img is HTMLImageElement {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

export class LiveStageRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private activeBackgroundPath: string | null = null;
  private imgs = new Map<string, HTMLImageElement>();
  private hunterRig = new ArticulatedHunterRig();
  private lastBarrelTip = { x: 138, y: 96 };
  private lastBreech = { x: 118, y: 94 };
  private lastWeaponAngle = 0;
  private lastWeaponType: WeaponType = 'Shotgun';
  private currentHunterId: HunterId = 'vesper';
  private scrollX = 0;
  private time = 0;
  private recoil = 0;
  private enemyHitFlash = 0;
  private enemyRecoil = 0;
  private enemyKillAnim = 0;
  private muzzleFlash = 0;
  private muzzleElement: ElementType = 'kinetic';
  private muzzleRarity: Rarity = 'common';
  private equipFlash = 0;
  private equipColor = '#ffd21f';
  private shieldBreakFlash = 0;
  private shieldRechargeFlash = 0;
  private skillFlash = 0;
  private critFlash = 0;
  private hitStopTimer = 0;
  private shakeTime = 0;
  private shakeMag = 0;
  private legendaryFlash = 0;
  private weldSparkCd = 0;
  private barkCooldown = 0;
  private activeBark: HunterBark | null = null;
  private floats: FloatingText[] = [];
  private impactRings: ImpactRing[] = [];
  private groundRings: GroundRing[] = [];
  private sparks: Spark[] = [];
  private shells: ShellCasing[] = [];
  private tracers: TracerBolt[] = [];
  private beams: LootBeam[] = [];
  private risingUnits: RisingCraftUnit[] = [];
  private weather: WeatherDrop[] = [];
  private dustMotes: DustMote[] = [];
  private ghostRunners: GhostRunner[] = [];
  private ghostSpawnCd = 1.5;
  private resizeObserver: ResizeObserver | null = null;
  private observedCanvas: HTMLCanvasElement | null = null;
  private cssW = 396;
  private cssH = 158;
  private viewScale = 1;
  private offsetX = 0;
  private offsetY = 0;

  constructor() {
    // Slice 8: only the roam background (shown first) and the sprites
    // preload here. Boss/craft/extract backgrounds lazy-load on first
    // entry to their mode via ensureBackgroundForMode (called in render).
    INITIAL_STAGE_PRELOAD_PATHS.forEach((src) => {
      const img = new Image();
      img.src = src;
      this.imgs.set(src, img);
    });
    for (let i = 0; i < 28; i++) {
      this.weather.push({
        x: Math.random() * 396,
        y: Math.random() * 158,
        vx: (Math.random() - 0.5) * 30,
        vy: 30 + Math.random() * 60,
        size: 1.5 + Math.random() * 1.8,
      });
    }
    for (let i = 0; i < 20; i++) {
      this.dustMotes.push({
        x: Math.random() * 480,
        y: 18 + Math.random() * 126,
        vx: -(7 + Math.random() * 14),
        vy: (Math.random() - 0.5) * 5,
        size: 1 + Math.random() * 1.3,
        alpha: 0.16 + Math.random() * 0.24,
      });
    }
  }

  /**
   * Start loading the background for mode if it is not already loaded or
   * in flight, and return its image (CrazyGames slice 8). Called from
   * render() every frame with the current view mode; until the image
   * arrives render() keeps drawing the existing solid fallback, then
   * swaps the image in with no other change.
   *
   * A failed image (complete but naturalWidth is 0) stays on the fallback
   * for the rest of that mode entry and retries only on the next entry,
   * so a persistent failure cannot spawn a new request every frame.
   */
  public ensureBackgroundForMode(mode: ActivityMode): HTMLImageElement {
    const bgPath = stageBackgroundPathForMode(mode);
    const isEntry = bgPath !== this.activeBackgroundPath;
    this.activeBackgroundPath = bgPath;
    const existing = this.imgs.get(bgPath);
    if (existing && (!existing.complete || existing.naturalWidth > 0)) {
      return existing;
    }
    if (existing && !isEntry) {
      return existing;
    }
    const img = new Image();
    img.src = bgPath;
    this.imgs.set(bgPath, img);
    return img;
  }

  private spawnGhostRunner(startX?: number): void {
    const sprites = [
      'assets/sprites/hunter_gunslinger.png',
      'assets/sprites/hunter_demo.png',
      'assets/sprites/hunter_scavenger.png',
      'assets/sprites/hunter_fixer.png',
    ];
    const handle = GHOST_RUNNER_HANDLES[Math.floor(Math.random() * GHOST_RUNNER_HANDLES.length)];
    const spritePath = sprites[Math.floor(Math.random() * sprites.length)];
    const fromLeft = startX !== undefined ? true : Math.random() < 0.6;
    this.ghostRunners.push({
      handle,
      spritePath,
      x: startX ?? (fromLeft ? -56 : 404),
      y: 46 + Math.random() * 10,
      vx: fromLeft ? 16 + Math.random() * 12 : -(16 + Math.random() * 12),
      w: 52,
      h: 52,
    });
  }

  public hitTestGhostRunner(canvasX: number, canvasY: number): string | null {
    const scale = this.viewScale > 0 ? this.viewScale : 1;
    const sx = canvasX / scale - this.offsetX;
    const sy = canvasY / scale - this.offsetY;
    for (let i = this.ghostRunners.length - 1; i >= 0; i--) {
      const g = this.ghostRunners[i];
      if (sx >= g.x - 8 && sx <= g.x + g.w + 8 && sy >= g.y - 14 && sy <= g.y + g.h + 6) {
        return g.handle;
      }
    }
    return null;
  }

  public attach(canvas: HTMLCanvasElement | null): void {
    if (canvas === this.observedCanvas) return;
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.observedCanvas = canvas;
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas) {
      if (canvas.clientWidth > 0 && canvas.clientHeight > 0) {
        this.cssW = canvas.clientWidth;
        this.cssH = canvas.clientHeight;
      }
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const cr = entry.contentRect;
            if (cr.width > 0 && cr.height > 0) {
              this.cssW = cr.width;
              this.cssH = cr.height;
            }
          }
        });
        this.resizeObserver.observe(canvas);
      }
    }
  }

  public pushFx(ev: StageFxEvent): void {
    if (ev.kind === 'shot') {
      const el = ev.element ?? 'kinetic';
      const elCol = ELEMENT_HEX[el] ?? ELEMENT_HEX.kinetic;
      const rarity = ev.rarity ?? 'common';
      const rScale = RARITY_FX_SCALE[rarity] ?? 1;
      const rarityGlow = rarity === 'epic' || rarity === 'legendary' ? RARITY_HEX[rarity] : undefined;
      const wType = this.lastWeaponType;
      const bx = this.lastBarrelTip.x;
      const by = this.lastBarrelTip.y;
      const ex = this.lastBreech.x;
      const ey = this.lastBreech.y;

      this.recoil = wType === 'Launcher' ? 1.2 : wType === 'Beam' ? 0.45 : wType === 'Pistol' ? 0.72 : 1;
      this.muzzleFlash = wType === 'Beam' ? 0.24 : 0.17;
      this.muzzleElement = el;
      this.muzzleRarity = rarity;

      // Muzzle sparks erupting from exact barrel tip (scaled by weapon rarity & element)
      const baseSparks = wType === 'Shotgun' || wType === 'Launcher' ? 11 : 7;
      const sparkCount = Math.max(5, Math.round(baseSparks * rScale));
      for (let i = 0; i < sparkCount; i++) {
        this.sparks.push({
          x: bx,
          y: by + (Math.random() - 0.5) * 4,
          vx: 190 + Math.random() * 165,
          vy: (Math.random() - 0.5) * (wType === 'Shotgun' ? 80 : 48),
          color: i % 3 === 0 ? elCol.core : rarityGlow && i % 4 === 1 ? rarityGlow : elCol.glow,
          size: (i % 3 === 0 ? 2.6 : 1.9) * Math.min(1.3, 0.85 + rScale * 0.25),
          life: 0.2 + Math.random() * 0.14,
        });
      }

      // Flying shell casings ejecting from weapon breech (Beams don't eject brass)
      if (wType !== 'Beam') {
        const casingCount = wType === 'Shotgun' || wType === 'SMG' ? 2 : 1;
        for (let c = 0; c < casingCount; c++) {
          this.shells.push({
            x: ex + Math.random() * 3,
            y: ey + Math.random() * 2,
            vx: -32 - Math.random() * 38,
            vy: -76 - Math.random() * 44,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 12),
            color: c === 0 ? '#e8b954' : elCol.glow,
            life: 0.85 + Math.random() * 0.25,
          });
        }
      }

      // Weapon-type-specific elemental projectile / tracer / beam scaled by weapon rarity
      if (wType === 'Shotgun') {
        for (let p = -1; p <= 1; p++) {
          this.tracers.push({
            x1: bx,
            y1: by,
            x2: 266 + Math.random() * 24,
            y2: 88 + p * 12 + (Math.random() - 0.5) * 6,
            color: elCol.glow,
            core: elCol.core,
            width: 2.1 * rScale,
            life: 0.11,
            maxLife: 0.11,
            rarityGlow,
          });
        }
      } else if (wType === 'Beam') {
        this.tracers.push({
          x1: bx,
          y1: by,
          x2: 278,
          y2: 88 + (Math.random() - 0.5) * 8,
          color: elCol.glow,
          core: elCol.core,
          width: 4.8 * rScale,
          life: 0.24,
          maxLife: 0.24,
          rarityGlow,
        });
      } else if (wType === 'Launcher') {
        this.tracers.push({
          x1: bx,
          y1: by,
          x2: 274,
          y2: 86 + (Math.random() - 0.5) * 10,
          color: elCol.glow,
          core: elCol.core,
          width: 4.2 * rScale,
          life: 0.18,
          maxLife: 0.18,
          rarityGlow,
        });
      } else if (wType === 'SMG') {
        for (let s = 0; s < 2; s++) {
          this.tracers.push({
            x1: bx,
            y1: by + (s === 0 ? -2 : 2),
            x2: 268 + Math.random() * 22,
            y2: 88 + (Math.random() - 0.5) * 16,
            color: elCol.glow,
            core: elCol.core,
            width: 1.9 * rScale,
            life: 0.1,
            maxLife: 0.1,
            rarityGlow,
          });
        }
      } else {
        this.tracers.push({
          x1: bx,
          y1: by,
          x2: 272 + Math.random() * 18,
          y2: 88 + (Math.random() - 0.5) * (wType === 'Sniper' ? 6 : 14),
          color: elCol.glow,
          core: elCol.core,
          width: (wType === 'Sniper' ? 3.0 : 2.2) * rScale,
          life: wType === 'Sniper' ? 0.15 : 0.11,
          maxLife: wType === 'Sniper' ? 0.15 : 0.11,
          rarityGlow,
        });
      }
    } else if (ev.kind === 'hit') {
      const rarity = ev.rarity ?? this.muzzleRarity ?? 'common';
      const rScale = RARITY_FX_SCALE[rarity] ?? 1;
      const rarityAccent = rarity === 'rare' || rarity === 'epic' || rarity === 'legendary' ? RARITY_HEX[rarity] : null;
      this.enemyHitFlash = ev.crit ? 0.28 : 0.17;
      this.enemyRecoil = ev.crit ? 1.18 : 0.72;
      if (ev.crit) {
        this.critFlash = 0.16;
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.06);
        this.shakeTime = Math.max(this.shakeTime, 0.15);
        this.shakeMag = Math.max(this.shakeMag, 4.2);
      }
      const el = ev.element ?? 'kinetic';
      const elPair = ELEMENT_HEX[el] ?? ELEMENT_HEX.kinetic;
      const elCol = elPair.glow;
      const impactX = 278 + (Math.random() - 0.5) * 14;
      const impactY = 88 + (Math.random() - 0.5) * 14;

      // Expanding elemental impact shockwave ring (double ring on Crit!)
      this.impactRings.push({
        x: impactX,
        y: impactY,
        r: 4,
        maxR: (ev.crit ? 32 : 19) * Math.min(1.3, 0.85 + rScale * 0.22),
        color: ev.crit ? '#ffd21f' : elCol,
        core: elPair.core,
        width: (ev.crit ? 3.0 : 1.9) * Math.min(1.3, 0.88 + rScale * 0.2),
        life: ev.crit ? 0.24 : 0.17,
        maxLife: ev.crit ? 0.24 : 0.17,
      });
      if (ev.crit) {
        this.impactRings.push({
          x: impactX,
          y: impactY,
          r: 2,
          maxR: 22 * Math.min(1.25, 0.88 + rScale * 0.2),
          color: rarityAccent ?? elCol,
          core: '#ffffff',
          width: 2.2,
          life: 0.16,
          maxLife: 0.16,
        });
      }

      // Elemental hit-sparks bursting off enemy impact point (density scaled by rarity)
      const sparkCount = Math.max(7, Math.round((ev.crit ? 16 : 10) * rScale));
      for (let i = 0; i < sparkCount; i++) {
        const ang = (Math.PI * 2 * i) / sparkCount + (Math.random() - 0.5) * 0.35;
        const spd = (75 + Math.random() * (ev.crit ? 145 : 95)) * Math.min(1.2, 0.9 + rScale * 0.14);
        this.sparks.push({
          x: impactX,
          y: impactY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 24,
          color: i % 3 === 0 ? elPair.core : ev.crit && i % 2 === 0 ? '#ffd21f' : rarityAccent && i % 4 === 1 ? rarityAccent : elPair.glow,
          size: (ev.crit && i % 2 === 0 ? 3.2 : 2.3) * Math.min(1.25, 0.88 + rScale * 0.18),
          life: 0.26 + Math.random() * 0.2,
        });
      }

      this.pushFloat({
        x: 278 + (Math.random() - 0.5) * 20,
        y: 74,
        vy: ev.crit ? -38 : -32,
        text: `${ev.crit ? 'CRIT ' : ''}-${ev.damage ?? 0}`,
        color: ev.crit ? '#ffd21f' : elCol,
        life: ev.crit ? 0.92 : 0.78,
        lane: 'right',
        isCrit: Boolean(ev.crit),
      });
    } else if (ev.kind === 'gimmick') {
      this.pushFloat({
        x: 268,
        y: 56,
        vy: -34,
        text: ev.message ?? `+${ev.damage ?? 0}`,
        color: '#3fd6e8',
        life: 0.92,
        lane: 'right',
      });
    } else if (ev.kind === 'kill') {
      this.enemyKillAnim = 0.65;
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.08);
      this.shakeTime = Math.max(this.shakeTime, 0.2);
      this.shakeMag = Math.max(this.shakeMag, 5.2);
      this.impactRings.push({
        x: 286,
        y: 94,
        r: 6,
        maxR: 42,
        color: '#ff6e40',
        core: '#ffd21f',
        width: 3.4,
        life: 0.3,
        maxLife: 0.3,
      });
      this.pushFloat({
        x: 294,
        y: 56,
        vy: -26,
        text: 'KO!',
        color: '#ff6e40',
        life: 0.82,
        lane: 'right',
        isMajor: true,
      });
      for (let i = 0; i < 22; i++) {
        this.sparks.push({
          x: 286,
          y: 96,
          vx: (Math.random() - 0.5) * 220,
          vy: -50 - Math.random() * 140,
          color: i % 3 === 0 ? '#ffd21f' : i % 2 === 0 ? '#ffa01f' : '#ff5566',
          size: i % 3 === 0 ? 3.6 : 2.8,
          life: 0.54,
        });
      }
    } else if (ev.kind === 'loot') {
      const isLeg = ev.rarity === 'legendary';
      const bx = 265 + Math.random() * 48;
      this.beams.push({
        x: bx,
        color: RARITY_HEX[ev.rarity ?? 'rare'],
        life: isLeg ? 3.8 : 2.1,
        maxLife: isLeg ? 3.8 : 2.1,
        isLegendary: isLeg,
      });
      if (isLeg) {
        this.legendaryFlash = 0.55;
        this.shakeTime = Math.max(this.shakeTime, 0.22);
        this.shakeMag = Math.max(this.shakeMag, 4.2);
        for (let i = 0; i < 20; i++) {
          this.sparks.push({
            x: bx + (Math.random() - 0.5) * 24,
            y: 128 - Math.random() * 30,
            vx: (Math.random() - 0.5) * 70,
            vy: -70 - Math.random() * 90,
            color: i % 2 === 0 ? '#ffd21f' : '#fff7cc',
            size: 2.5 + Math.random() * 1.5,
            life: 0.9 + Math.random() * 0.5,
          });
        }
      }
    } else if (ev.kind === 'craft') {
      for (let i = 0; i < 16; i++) {
        this.sparks.push({
          x: 198 + (Math.random() - 0.5) * 22,
          y: 96,
          vx: (Math.random() - 0.5) * 150,
          vy: -60 - Math.random() * 95,
          color: i % 3 === 0 ? '#fff2cc' : i % 2 === 0 ? '#ffa01f' : '#3fd6e8',
          size: 2.5,
          life: 0.55,
        });
      }
      this.risingUnits.push({
        x: 198,
        y: 88,
        vy: -28,
        label: '+UNIT FORGED',
        life: 1.4,
        maxLife: 1.4,
      });
    } else if (ev.kind === 'extract') {
      for (let i = 0; i < 10; i++) {
        this.sparks.push({
          x: 244 + (Math.random() - 0.5) * 32,
          y: 132,
          vx: (Math.random() - 0.5) * 22,
          vy: -80 - Math.random() * 50,
          color: i % 3 === 0 ? '#ffd21f' : '#3fd6e8',
          size: 3,
          life: 0.78,
        });
      }
    } else if (ev.kind === 'skill') {
      this.skillFlash = 0.45;
    } else if (ev.kind === 'equip') {
      const isGold = ev.rarity === 'legendary' || ev.rarity === 'epic';
      this.equipFlash = 0.52;
      this.equipColor = isGold ? '#ffd21f' : '#3fd6e8';
      const hx = this.lastBreech.x;
      const hy = this.lastBreech.y;
      for (let i = 0; i < 12; i++) {
        const ang = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.25;
        const spd = 45 + Math.random() * 65;
        this.sparks.push({
          x: hx,
          y: hy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 16,
          color: i % 2 === 0 ? '#ffd21f' : '#3fd6e8',
          size: 2.4,
          life: 0.34 + Math.random() * 0.14,
        });
      }
      const delta = ev.dpsDelta ?? 0;
      const deltaText =
        delta > 0 ? `+${delta} DPS` : delta < 0 ? `${delta} DPS` : 'EQUIPPED!';
      const deltaColor = delta > 0 ? '#5fd95f' : delta < 0 ? '#ff6675' : '#3fd6e8';
      this.pushFloat({
        x: 108,
        y: 52,
        vy: -22,
        text: deltaText,
        color: deltaColor,
        life: 1.05,
        lane: 'left',
        isMajor: delta > 0,
      });
    } else if (ev.kind === 'shieldBreak') {
      this.shieldBreakFlash = 0.32;
      this.shakeTime = Math.max(this.shakeTime, 0.14);
      this.shakeMag = Math.max(this.shakeMag, 3.2);
      this.impactRings.push({
        x: 98,
        y: 95,
        r: 14,
        maxR: 48,
        color: '#3fd6e8',
        core: '#ffffff',
        width: 3.2,
        life: 0.28,
        maxLife: 0.28,
      });
      for (let i = 0; i < 14; i++) {
        const ang = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.3;
        const spd = 70 + Math.random() * 105;
        this.sparks.push({
          x: 98 + Math.cos(ang) * 14,
          y: 95 + Math.sin(ang) * 18,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 20,
          color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#3fd6e8' : '#78d8ff',
          size: 2.8,
          life: 0.36 + Math.random() * 0.16,
        });
      }
      this.pushFloat({
        x: 102,
        y: 48,
        vy: -22,
        text: 'SHIELD BREAK!',
        color: '#5ce6f7',
        life: 0.9,
        lane: 'left',
      });
    } else if (ev.kind === 'shieldRecharge') {
      this.shieldRechargeFlash = 0.38;
      this.impactRings.push({
        x: 98,
        y: 95,
        r: 42,
        maxR: 16,
        color: '#3fd6e8',
        core: '#e6fbff',
        width: 2.4,
        life: 0.32,
        maxLife: 0.32,
      });
      for (let i = 0; i < 8; i++) {
        this.sparks.push({
          x: 98 + (Math.random() - 0.5) * 32,
          y: 126 - Math.random() * 18,
          vx: (Math.random() - 0.5) * 16,
          vy: -48 - Math.random() * 36,
          color: i % 2 === 0 ? '#e6fbff' : '#3fd6e8',
          size: 2.1,
          life: 0.42,
        });
      }
    } else if (ev.kind === 'bark' && ev.barkTrigger) {
      if (this.barkCooldown <= 0 || ev.barkTrigger === 'bossKill') {
        const pool = HUNTER_BARKS[this.currentHunterId]?.[ev.barkTrigger];
        if (pool && pool.length > 0) {
          const text = pool[Math.floor(Math.random() * pool.length)];
          const color =
            ev.barkTrigger === 'bossKill'
              ? '#ffd21f'
              : ev.barkTrigger === 'lowHp'
                ? '#ff7080'
                : '#f5ecda';
          this.activeBark = { text, color, life: 2.35, maxLife: 2.35 };
          this.barkCooldown = 8.5;
        }
      }
    } else if (ev.kind === 'tickGain') {
      const parts: string[] = [];
      if (ev.cr && ev.cr > 0) parts.push(`+${ev.cr} Cr`);
      if (ev.scrap && ev.scrap > 0) parts.push(`+${ev.scrap} Sc`);
      if (ev.xp && ev.xp > 0) parts.push(`+${ev.xp} XP`);
      if (parts.length > 0) {
        this.pushFloat({
          x: 108,
          y: 54,
          vy: -20,
          text: parts.join(' '),
          color: '#5fd95f',
          life: 0.9,
          lane: 'left',
        });
      }
    } else if (ev.kind === 'levelUp') {
      this.skillFlash = 0.55;
      // Clean amber shockwave rings at the hunter's feet
      this.groundRings.push({
        x: 98,
        y: 141,
        r: 8,
        maxR: 58,
        color: '#ffa01f',
        core: '#ffd21f',
        life: 0.62,
        maxLife: 0.62,
      });
      this.groundRings.push({
        x: 98,
        y: 141,
        r: 4,
        maxR: 36,
        color: '#ffd21f',
        core: '#fff7cc',
        life: 0.44,
        maxLife: 0.44,
      });
      this.pushFloat({
        x: 112,
        y: 44,
        vy: -16,
        text: ev.message ?? 'LEVEL UP!',
        color: '#ffd21f',
        life: 1.5,
        lane: 'left',
        isMajor: true,
      });
      for (let i = 0; i < 18; i++) {
        this.sparks.push({
          x: 108,
          y: 80,
          vx: (Math.random() - 0.5) * 160,
          vy: -60 - Math.random() * 110,
          color: i % 2 === 0 ? '#ffd21f' : '#3fd6e8',
          size: 3,
          life: 0.7,
        });
      }
    } else if (ev.kind === 'execute') {
      this.shakeTime = Math.max(this.shakeTime, 0.18);
      this.shakeMag = Math.max(this.shakeMag, 4.4);
      this.pushFloat({
        x: 286,
        y: 44,
        vy: -28,
        text: ev.message ?? 'EXECUTE!',
        color: '#ff4466',
        life: 0.95,
        lane: 'right',
        isMajor: true,
      });
      for (let i = 0; i < 12; i++) {
        this.sparks.push({
          x: 284 + (Math.random() - 0.5) * 20,
          y: 84 + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 180,
          vy: -40 - Math.random() * 110,
          color: i % 2 === 0 ? '#ff4466' : '#ffd21f',
          size: 3,
          life: 0.48,
        });
      }
    } else if (ev.kind === 'overkill') {
      this.pushFloat({
        x: 270,
        y: 62,
        vy: -32,
        text: ev.message ?? `OVERKILL +${ev.damage ?? 0}`,
        color: '#ffa01f',
        life: 0.9,
        lane: 'right',
      });
    } else if (ev.kind === 'ambush') {
      this.pushFloat({
        x: 210,
        y: 42,
        vy: -24,
        text: ev.message ?? 'AMBUSH!',
        color: '#3fd6e8',
        life: 0.95,
        lane: 'center',
        isMajor: true,
      });
      for (let i = 0; i < 10; i++) {
        this.sparks.push({
          x: 248 + (Math.random() - 0.5) * 24,
          y: 86 + (Math.random() - 0.5) * 18,
          vx: (Math.random() - 0.5) * 140,
          vy: -35 - Math.random() * 80,
          color: i % 2 === 0 ? '#3fd6e8' : '#e6fbff',
          size: 2.5,
          life: 0.42,
        });
      }
    } else if (ev.kind === 'pack') {
      this.pushFloat({
        x: 294,
        y: 38,
        vy: -16,
        text: ev.message ?? `PACK ×${ev.count ?? 2}`,
        color: '#ffd21f',
        life: 1.0,
        lane: 'right',
      });
    } else if (ev.kind === 'multikill') {
      this.shakeTime = Math.max(this.shakeTime, 0.24);
      this.shakeMag = Math.max(this.shakeMag, 5.6);
      this.pushFloat({
        x: 210,
        y: 34,
        vy: -20,
        text: ev.message ?? `×${ev.count ?? 2} KILL!`,
        color: '#ffd21f',
        life: 1.1,
        lane: 'center',
        isMajor: true,
      });
      for (let i = 0; i < 16; i++) {
        this.sparks.push({
          x: 278 + (Math.random() - 0.5) * 32,
          y: 84 + (Math.random() - 0.5) * 22,
          vx: (Math.random() - 0.5) * 210,
          vy: -50 - Math.random() * 120,
          color: i % 3 === 0 ? '#ffd21f' : i % 2 === 0 ? '#ff6e40' : '#3fd6e8',
          size: 3.2,
          life: 0.62,
        });
      }
    }
  }

  private pushFloat(f: Omit<FloatingText, 'maxLife'>): void {
    // Stagger vertically within the same lane so 1s-paced numbers & gain popups never overlap
    let y = f.y;
    let x = f.x;
    for (let pass = 0; pass < 4; pass++) {
      const clash = this.floats.find(
        (other) => other.lane === f.lane && Math.abs(other.y - y) < 16 && Math.abs(other.x - x) < 76,
      );
      if (!clash) break;
      y -= 16;
      if (y < 24) {
        y = Math.max(24, f.y - 8);
        x += (pass % 2 === 0 ? -1 : 1) * 42;
      }
    }
    this.floats.push({ ...f, x, y, maxLife: f.life });
    // Keep active floats lean and uncluttered
    if (this.floats.length > 6) {
      this.floats.shift();
    }
  }

  private drawShieldShimmerBack(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    shield: GearItem,
    shieldPct: number,
    reduced: boolean,
  ): void {
    const elCol = ELEMENT_HEX[shield.element] ?? ELEMENT_HEX.shock;
    const behavior = shield.shieldBehavior ?? 'Standard';
    const shimmerColor =
      behavior === 'Nova' ? '#ff942e' : behavior === 'Absorb' ? '#3fd6e8' : behavior === 'Amp' ? '#ffd21f' : elCol.glow;
    const breathe = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(this.time * 3.4);
    const strength = Math.max(0.18, Math.min(1, shieldPct)) * breathe;

    ctx.save();
    ctx.translate(cx, cy);
    // Soft translucent energy field halo behind the hunter (zero hard vector edges)
    const rx = behavior === 'Turtle' ? 44 : 40;
    const ry = behavior === 'Turtle' ? 54 : 50;
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.52, 0, 0, rx);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.76, `${shimmerColor}08`);
    grad.addColorStop(0.92, `${shimmerColor}1f`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = strength * 0.85;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawShieldShimmerFront(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    shield: GearItem,
    shieldPct: number,
    reduced: boolean,
  ): void {
    const elCol = ELEMENT_HEX[shield.element] ?? ELEMENT_HEX.shock;
    const behavior = shield.shieldBehavior ?? 'Standard';
    const rimColor =
      behavior === 'Nova' ? '#ff942e' : behavior === 'Absorb' ? '#3fd6e8' : behavior === 'Amp' ? '#ffd21f' : elCol.glow;
    const coreColor = behavior === 'Amp' ? '#fff7cc' : elCol.core;
    const pulse = reduced ? 0.38 : 0.3 + 0.16 * Math.sin(this.time * 4.2);
    const alpha = Math.max(0.12, Math.min(0.48, shieldPct * pulse));

    const rx = behavior === 'Turtle' ? 43 : 39;
    const ry = behavior === 'Turtle' ? 53 : 49;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = 'lighter';

    // 1. Delicate soft-glowing outer rim
    ctx.save();
    ctx.scale(1, ry / rx);
    ctx.strokeStyle = rimColor;
    ctx.globalAlpha = alpha * 0.36;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, rx, -Math.PI * 0.52, Math.PI * 0.52);
    ctx.stroke();

    // 2. Crisp thin luminous inner shimmer arc
    const sweep = reduced ? -0.35 : (this.time * 1.45) % (Math.PI * 2);
    ctx.strokeStyle = coreColor;
    ctx.globalAlpha = alpha * 0.62;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.arc(0, 0, rx - 0.5, sweep, sweep + Math.PI * 0.38);
    ctx.stroke();

    if (behavior === 'Absorb' || behavior === 'Turtle') {
      ctx.strokeStyle = rimColor;
      ctx.globalAlpha = alpha * 0.45;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.arc(0, 0, rx - 0.5, sweep + Math.PI, sweep + Math.PI * 1.32);
      ctx.stroke();
    }

    // 3. Subtle traveling shimmer glint dot on rim
    const gx = Math.cos(sweep + 0.19) * (rx - 0.5);
    const gy = Math.sin(sweep + 0.19) * (rx - 0.5);
    ctx.fillStyle = coreColor;
    ctx.globalAlpha = alpha * 0.85;
    ctx.beginPath();
    ctx.arc(gx, gy, 1.5, 0, Math.PI * 2);
    ctx.fill();

    if (behavior === 'Nova' && !reduced) {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 1.8 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#ffd21f';
        ctx.globalAlpha = alpha * 0.55;
        ctx.fillRect(Math.cos(a) * rx - 1, Math.sin(a) * rx - 1, 2, 2);
      }
    }
    ctx.restore();
    ctx.restore();
  }

  private drawEnemyHpBar(
    ctx: CanvasRenderingContext2D,
    name: string,
    hp: number,
    maxHp: number,
    isBoss: boolean,
    variantLabel: string | undefined,
    fillHex: string,
  ): void {
    const bw = 166;
    const bh = 23;
    const bx = 396 - bw - 6;
    const by = 27;
    const pct = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;

    const fmtHp = (v: number) => {
      const n = Math.max(0, Math.round(v));
      if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
      if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
      return `${n}`;
    };

    ctx.save();
    // Outer espresso drop plate
    ctx.fillStyle = 'rgba(18, 12, 6, 0.92)';
    ctx.fillRect(bx, by, bw, bh);

    // Dark-bronze inner plate header
    ctx.fillStyle = '#1f160d';
    ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);

    // Subtle top bevel highlight & muted bronze border
    ctx.strokeStyle = isBoss ? '#7a332a' : '#453218';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    ctx.fillStyle = isBoss ? 'rgba(255, 85, 102, 0.22)' : 'rgba(255, 160, 31, 0.14)';
    ctx.fillRect(bx + 1, by + 1, bw - 2, 1);

    // Corner bronze rivets
    ctx.fillStyle = '#6b4f2a';
    ctx.fillRect(bx + 2, by + 2, 1, 1);
    ctx.fillRect(bx + bw - 3, by + 2, 1, 1);
    ctx.fillRect(bx + 2, by + bh - 3, 1, 1);
    ctx.fillRect(bx + bw - 3, by + bh - 3, 1, 1);

    // Header text row: Enemy/Boss Name (left) + Numeric HP (right)
    const prefix = isBoss ? 'BOSS ' : variantLabel ? `${variantLabel.toUpperCase()} ` : '';
    const shortName = `${prefix}${name.split(',')[0]}`.slice(0, 18).toUpperCase();
    const hpText = `${fmtHp(hp)}/${fmtHp(maxHp)}`;

    ctx.font = '700 8px SpaceMono, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = isBoss ? '#ff8f99' : '#f5ecda';
    ctx.fillText(shortName, bx + 5, by + 3);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#d4c3a3';
    ctx.fillText(hpText, bx + bw - 5, by + 3);

    // Recessed HP bar track
    const tx = bx + 5;
    const ty = by + 13;
    const tw = bw - 10;
    const th = 6;
    ctx.fillStyle = '#0d0804';
    ctx.fillRect(tx, ty, tw, th);

    // Crisp HP fill with subtle top sheen
    const fillW = Math.round(tw * pct);
    if (fillW > 0) {
      ctx.fillStyle = fillHex;
      ctx.fillRect(tx, ty, fillW, th);
      ctx.fillStyle = 'rgba(255, 245, 220, 0.32)';
      ctx.fillRect(tx, ty, fillW, 1.5);
      ctx.fillStyle = 'rgba(18, 12, 6, 0.28)';
      ctx.fillRect(tx, ty + th - 1.5, fillW, 1.5);
    }

    // Subtle quarter-tick notches
    ctx.fillStyle = 'rgba(18, 12, 6, 0.55)';
    for (let q = 1; q <= 3; q++) {
      ctx.fillRect(tx + Math.round((tw * q) / 4), ty, 1, th);
    }

    // Inner track rim
    ctx.strokeStyle = '#332412';
    ctx.lineWidth = 1;
    ctx.strokeRect(tx - 0.5, ty - 0.5, tw + 1, th + 1);

    ctx.restore();
  }

  private drawBossSilhouetteOverlay(
    ctx: CanvasRenderingContext2D,
    bossId: string,
    ex: number,
    ey: number,
    ew: number,
    eh: number,
    reduced: boolean,
  ): void {
    const cx = ex + ew / 2;
    const cy = ey + eh / 2;
    const pulse = reduced ? 0.7 : 0.55 + 0.45 * Math.sin(this.time * 5);

    ctx.save();
    switch (bossId) {
      case 'dune_tyrant': {
        // Horned dune warlord plow + twin exhaust stacks
        ctx.fillStyle = '#5c4128';
        ctx.fillRect(ex + 18, ey + 6, 8, 22);
        ctx.fillRect(ex + ew - 26, ey + 6, 8, 22);
        ctx.fillStyle = `rgba(255, 138, 0, ${0.4 + pulse * 0.4})`;
        ctx.fillRect(ex + 20, ey + 2, 4, 6);
        ctx.fillRect(ex + ew - 24, ey + 2, 4, 6);
        // Rusted ram horns
        ctx.strokeStyle = '#d9913b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ex + 12, ey + 44);
        ctx.lineTo(ex - 8, ey + 26);
        ctx.moveTo(ex + ew - 12, ey + 44);
        ctx.lineTo(ex + ew + 8, ey + 26);
        ctx.stroke();
        break;
      }
      case 'kiln_crusher': {
        // Molten furnace core + heavy hydraulic press arms
        ctx.fillStyle = `rgba(255, 92, 28, ${0.5 + pulse * 0.4})`;
        ctx.fillRect(cx - 12, cy - 8, 24, 18);
        ctx.strokeStyle = '#ff7733';
        ctx.lineWidth = 3;
        ctx.strokeRect(ex - 4, ey + 26, 14, 48);
        ctx.strokeRect(ex + ew - 10, ey + 26, 14, 48);
        break;
      }
      case 'volt_matriarch': {
        // Twin Tesla pylons + crackling EMP ring
        ctx.strokeStyle = '#3fd6e8';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.5 + pulse * 0.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 48, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e6fbff';
        ctx.fillRect(ex + 8, ey + 2, 4, 24);
        ctx.fillRect(ex + ew - 12, ey + 2, 4, 24);
        break;
      }
      case 'slag_dredger': {
        // Toxic acid tank + heavy drill claw
        ctx.fillStyle = `rgba(126, 227, 66, ${0.45 + pulse * 0.4})`;
        ctx.fillRect(ex + ew - 16, ey + 20, 14, 42);
        ctx.fillStyle = '#7ee342';
        ctx.beginPath();
        ctx.moveTo(ex + 6, cy - 8);
        ctx.lineTo(ex - 16, cy + 2);
        ctx.lineTo(ex + 6, cy + 12);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'rail_wraith': {
        // Void assassin sightline laser
        ctx.strokeStyle = `rgba(185, 117, 255, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ex + 10, cy - 6);
        ctx.lineTo(ex - 120, cy + 4);
        ctx.stroke();
        ctx.setLineDash([]);
        break;
      }
      case 'furnace_baron': {
        // Blazing fire crown + smelter stacks
        ctx.strokeStyle = '#ff5c1c';
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.65 + pulse * 0.3;
        ctx.beginPath();
        ctx.arc(cx, ey + 18, 28, Math.PI, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'magnet_hydra': {
        // Triple magnetic crane tendrils
        ctx.strokeStyle = '#ffa01f';
        ctx.lineWidth = 2.5;
        for (let k = -1; k <= 1; k++) {
          const sway = reduced ? 0 : Math.sin(this.time * 4 + k * 1.4) * 6;
          ctx.beginPath();
          ctx.moveTo(cx + k * 20, ey + 20);
          ctx.lineTo(cx + k * 34 + sway, ey - 2);
          ctx.stroke();
        }
        break;
      }
      case 'prism_archon': {
        // Floating geometric crystal prism halo
        ctx.strokeStyle = '#4fd8ff';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.65 + pulse * 0.3;
        ctx.beginPath();
        ctx.moveTo(cx, ey - 6);
        ctx.lineTo(ex + ew + 6, cy);
        ctx.lineTo(cx, ey + eh - 4);
        ctx.lineTo(ex - 6, cy);
        ctx.closePath();
        ctx.stroke();
        break;
      }
      case 'aegis_bastion': {
        // Giant front riot-wall shield barrier
        ctx.fillStyle = `rgba(63, 214, 232, ${0.22 + pulse * 0.18})`;
        ctx.strokeStyle = '#3fd6e8';
        ctx.lineWidth = 2.5;
        ctx.fillRect(ex - 10, ey + 14, 12, eh - 28);
        ctx.strokeRect(ex - 10, ey + 14, 12, eh - 28);
        break;
      }
      case 'cinder_valkyrie': {
        // Swept twin jet-wings + afterburner flames
        ctx.fillStyle = '#3a2d22';
        ctx.strokeStyle = '#ff7733';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 16);
        ctx.lineTo(ex - 14, ey + 10);
        ctx.lineTo(ex + 4, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy - 16);
        ctx.lineTo(ex + ew + 14, ey + 10);
        ctx.lineTo(ex + ew - 4, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case 'void_harvester': {
        // Swirling singularity gravity rings
        ctx.strokeStyle = '#b975ff';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.6 + pulse * 0.35;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 52, 20, reduced ? 0.3 : this.time * 1.4, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'iron_sovereign': {
        // Crowned titan pauldrons + twin heavy cannons
        ctx.fillStyle = '#ffd21f';
        ctx.fillRect(cx - 18, ey + 4, 6, 10);
        ctx.fillRect(cx - 3, ey, 6, 14);
        ctx.fillRect(cx + 12, ey + 4, 6, 10);
        break;
      }
      case 'vaultkeeper_omega': {
        // Floating golden tri-elemental orbital rings
        ctx.strokeStyle = '#ffd21f';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 54, 18, reduced ? 0.4 : this.time * 1.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#3fd6e8';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 54, 18, reduced ? -0.4 : -this.time * 1.5, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      default:
        break;
    }
    ctx.restore();
  }

  private drawCraftedItemPreview(
    ctx: CanvasRenderingContext2D,
    job: CraftJob,
    pct: number,
    isRunning: boolean,
    reduced: boolean,
  ): void {
    const cx = 198;
    const cy = 88;
    const lower = job.name.toLowerCase();

    ctx.save();
    // Blueprint grid under-glow
    ctx.fillStyle = 'rgba(63, 214, 232, 0.14)';
    ctx.fillRect(142, 62, 112, 44);
    ctx.strokeStyle = 'rgba(63, 214, 232, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(142, 62, 112, 44);

    // Draw actual item silhouette being assembled (revealed left-to-right by pct)
    const drawShape = (fill: boolean) => {
      if (job.kind === 'shieldTech' || lower.includes('shield') || lower.includes('barrier')) {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 16);
        ctx.lineTo(cx + 16, cy - 8);
        ctx.lineTo(cx + 13, cy + 12);
        ctx.lineTo(cx, cy + 18);
        ctx.lineTo(cx - 13, cy + 12);
        ctx.lineTo(cx - 16, cy - 8);
        ctx.closePath();
        if (fill) ctx.fill();
        else ctx.stroke();
      } else if (lower.includes('med') || lower.includes('patch') || job.kind === 'repair') {
        if (fill) {
          ctx.fillRect(cx - 20, cy - 12, 40, 24);
          ctx.fillStyle = '#5fd95f';
          ctx.fillRect(cx - 3, cy - 8, 6, 16);
          ctx.fillRect(cx - 8, cy - 3, 16, 6);
        } else {
          ctx.strokeRect(cx - 20, cy - 12, 40, 24);
        }
      } else if (lower.includes('ammo') || lower.includes('cell') || lower.includes('fuel') || lower.includes('essence')) {
        if (fill) {
          ctx.fillRect(cx - 14, cy - 14, 28, 28);
          ctx.fillStyle = '#3fd6e8';
          ctx.fillRect(cx - 8, cy - 8, 16, 16);
        } else {
          ctx.strokeRect(cx - 14, cy - 14, 28, 28);
        }
      } else {
        // Weapon / frame assembly silhouette
        if (fill) {
          ctx.fillRect(cx - 30, cy - 6, 26, 12);
          ctx.fillRect(cx - 4, cy - 8, 34, 6);
          ctx.fillRect(cx - 4, cy - 1, 28, 5);
          ctx.fillRect(cx - 12, cy + 5, 10, 8);
        } else {
          ctx.strokeRect(cx - 30, cy - 6, 26, 12);
          ctx.strokeRect(cx - 4, cy - 8, 34, 6);
          ctx.strokeRect(cx - 4, cy - 1, 28, 5);
        }
      }
    };

    // 1. Wireframe blueprint outline
    ctx.strokeStyle = 'rgba(63, 214, 232, 0.75)';
    ctx.lineWidth = 1.5;
    drawShape(false);

    // 2. Progressive solid forged fill clipped to pct
    ctx.save();
    ctx.beginPath();
    ctx.rect(142, 62, Math.round(112 * pct), 44);
    ctx.clip();
    ctx.fillStyle = job.kind === 'craft' ? '#ffa01f' : '#3fd6e8';
    drawShape(true);
    ctx.restore();

    // 3. Animated overhead welding arm & live weld flash
    const armX = 152 + Math.round(92 * pct);
    const armY = 62 + (isRunning && !reduced ? Math.sin(this.time * 22) * 1.5 : 0);
    ctx.strokeStyle = '#c2b096';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(armX, 16);
    ctx.lineTo(armX, armY + 18);
    ctx.stroke();
    ctx.fillStyle = '#453218';
    ctx.fillRect(armX - 5, armY + 12, 10, 7);

    if (isRunning) {
      const flashR = reduced ? 4 : 4 + Math.random() * 5;
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.arc(armX, armY + 21, flashR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Item name caption on bench
    ctx.fillStyle = '#f5ecda';
    ctx.font = '700 9px SpaceMono, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(job.name.slice(0, 24).toUpperCase(), cx, 57);
    ctx.restore();
  }

  private drawSubZoneSilhouette(ctx: CanvasRenderingContext2D, w: number, h: number, silhouette: string): void {
    const span = 396;
    const baseY = h - 158;
    const ox = -((this.scrollX * 0.45) % span);
    ctx.save();
    ctx.translate(0, baseY);
    ctx.fillStyle = 'rgba(20, 13, 8, 0.44)';
    const drawCopy = (dx: number) => {
      if (silhouette === 'foundry') {
        ctx.fillRect(dx + 32, 64, 18, 66);
        ctx.fillRect(dx + 58, 52, 22, 78);
        ctx.fillRect(dx + 188, 58, 28, 72);
        ctx.fillRect(dx + 224, 72, 16, 58);
      } else if (silhouette === 'rail') {
        ctx.fillRect(dx + 0, 96, span, 5);
        for (let x = 18; x < span; x += 68) {
          ctx.fillRect(dx + x, 96, 8, 42);
        }
      } else if (silhouette === 'spire') {
        ctx.beginPath();
        ctx.moveTo(dx + 140, 28);
        ctx.lineTo(dx + 154, 128);
        ctx.lineTo(dx + 126, 128);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(dx + 138, 20, 4, 18);
      } else if (silhouette === 'crane') {
        ctx.fillRect(dx + 76, 44, 10, 88);
        ctx.fillRect(dx + 54, 44, 96, 6);
        ctx.fillRect(dx + 132, 50, 2, 26);
      } else if (silhouette === 'reactor') {
        ctx.fillRect(dx + 108, 48, 34, 82);
        ctx.fillRect(dx + 152, 60, 26, 70);
        ctx.fillStyle = 'rgba(63, 214, 232, 0.16)';
        ctx.fillRect(dx + 116, 62, 18, 8);
        ctx.fillStyle = 'rgba(20, 13, 8, 0.44)';
      } else if (silhouette === 'bunker') {
        ctx.fillRect(dx + 44, 76, 118, 56);
        ctx.fillRect(dx + 64, 66, 78, 12);
      } else {
        ctx.fillRect(dx + 120, 36, 44, 96);
        ctx.fillRect(dx + 96, 58, 24, 74);
        ctx.fillRect(dx + 164, 58, 24, 74);
      }
    };
    for (let dx = ox; dx < w + span; dx += span) {
      drawCopy(dx);
    }
    ctx.restore();
  }

  private renderWeather(ctx: CanvasRenderingContext2D, dt: number, w: number, h: number, state: GameState, motionScale: number): void {
    const primaryMutId = state.run.activeMutators?.[0];
    if (!primaryMutId) return;
    const mut = SECTOR_MUTATORS[primaryMutId];
    if (!mut) return;

    ctx.save();
    ctx.fillStyle = `${mut.color}14`;
    ctx.fillRect(0, 0, w, h);

    for (const p of this.weather) {
      if (mut.weatherKind === 'acid') {
        p.x -= 28 * dt * motionScale;
        p.y += 120 * dt * motionScale;
        ctx.fillStyle = 'rgba(126, 227, 66, 0.55)';
        ctx.fillRect(p.x, p.y, 1.5, 6);
      } else if (mut.weatherKind === 'float') {
        p.x -= 14 * dt * motionScale;
        p.y -= 18 * dt * motionScale;
        ctx.fillStyle = 'rgba(156, 230, 255, 0.45)';
        ctx.fillRect(p.x, p.y, p.size, p.size);
      } else if (mut.weatherKind === 'embers') {
        p.x += Math.sin(this.time * 3 + p.y * 0.05) * 16 * dt * motionScale;
        p.y -= 36 * dt * motionScale;
        ctx.fillStyle = 'rgba(255, 119, 51, 0.72)';
        ctx.fillRect(p.x, p.y, 2, 2);
      } else if (mut.weatherKind === 'lightning') {
        p.x -= 40 * dt * motionScale;
        p.y += 85 * dt * motionScale;
        ctx.fillStyle = 'rgba(79, 216, 255, 0.5)';
        ctx.fillRect(p.x, p.y, 1.5, 4);
      } else if (mut.weatherKind === 'dust') {
        p.x -= 64 * dt * motionScale;
        p.y += 10 * dt * motionScale;
        ctx.fillStyle = 'rgba(255, 210, 31, 0.42)';
        ctx.fillRect(p.x, p.y, 4, 1.5);
      } else {
        p.x -= 32 * dt * motionScale;
        p.y += Math.sin(this.time * 6 + p.x * 0.08) * 20 * dt * motionScale;
        ctx.fillStyle = 'rgba(255, 160, 31, 0.5)';
        ctx.fillRect(p.x, p.y, 2, 2);
      }

      if (p.x < -6) p.x = w + 4;
      if (p.x > w + 6) p.x = -4;
      if (p.y > h + 6) p.y = -6;
      if (p.y < -6) p.y = h + 4;
    }

    if (mut.weatherKind === 'lightning' && Math.sin(this.time * 4.7) > 0.96) {
      const lx = w * 0.53;
      ctx.strokeStyle = 'rgba(79, 216, 255, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx - 12, 42);
      ctx.lineTo(lx + 4, 72);
      ctx.lineTo(lx - 8, 116);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCoverBackground(
    ctx: CanvasRenderingContext2D,
    bg: HTMLImageElement,
    viewW: number,
    viewH: number,
    zoom = 1,
    anchorY = 0.5,
  ): void {
    const imgW = bg.naturalWidth;
    const imgH = bg.naturalHeight;
    if (imgW <= 0 || imgH <= 0) return;

    const imgAspect = imgW / imgH;
    const viewAspect = viewW / Math.max(1, viewH);

    let sw = imgW;
    let sh = imgH;
    if (viewAspect > imgAspect) {
      sh = imgW / viewAspect;
    } else {
      sw = imgH * viewAspect;
    }
    if (zoom > 1) {
      sw /= zoom;
      sh /= zoom;
    }
    const sx = (imgW - sw) * 0.5;
    const sy = Math.max(0, Math.min(imgH - sh, (imgH - sh) * anchorY));
    ctx.drawImage(bg, sx, sy, sw, sh, 0, 0, viewW, viewH);
  }

  private drawAmbientDustAndHaze(
    ctx: CanvasRenderingContext2D,
    dt: number,
    viewW: number,
    viewH: number,
    mode: string,
    motionScale: number,
    reduced: boolean,
  ): void {
    // Subtle atmospheric heat-haze shimmer bands near horizon in wasteland modes
    if (mode === 'roam' || mode === 'endless' || mode === 'boss') {
      ctx.save();
      const hazeY = viewH * 0.52;
      const hazeGrad = ctx.createLinearGradient(0, hazeY - 14, 0, hazeY + 26);
      const wave = reduced ? 0.06 : 0.045 + 0.025 * Math.sin(this.time * 2.1);
      hazeGrad.addColorStop(0, 'rgba(255, 178, 72, 0)');
      hazeGrad.addColorStop(0.5, `rgba(255, 168, 56, ${wave})`);
      hazeGrad.addColorStop(1, 'rgba(255, 178, 72, 0)');
      ctx.fillStyle = hazeGrad;
      const shiftY = reduced ? 0 : Math.sin(this.time * 1.7) * 3;
      ctx.fillRect(0, hazeY - 14 + shiftY, viewW, 40);
      ctx.restore();
    }

    // Drifting ambient dust motes
    ctx.save();
    for (const m of this.dustMotes) {
      m.x += m.vx * dt * motionScale;
      m.y += (m.vy + Math.sin(this.time * 1.8 + m.x * 0.04) * 3.5) * dt * motionScale;
      if (m.x < -6) m.x = viewW + 6;
      if (m.x > viewW + 8) m.x = -4;
      if (m.y < 14) m.y = viewH - 18;
      if (m.y > viewH - 14) m.y = 16;
      ctx.globalAlpha = m.alpha;
      ctx.fillStyle = mode === 'extract' ? '#a6ecf5' : '#f5dfb8';
      ctx.fillRect(m.x, m.y, m.size, m.size);
    }
    ctx.restore();
  }

  private drawForegroundScrap(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    mode: string,
  ): void {
    const span = 220;
    const ox = mode === 'roam' || mode === 'endless' ? -((this.scrollX * 1.35) % span) : 0;
    ctx.save();
    ctx.fillStyle = 'rgba(11, 7, 3, 0.78)';
    for (let dx = ox - span; dx < viewW + span; dx += span) {
      // Low-profile rusted girder tips, scrap plates & rebar silhouettes along bottom edge
      ctx.beginPath();
      ctx.moveTo(dx + 14, viewH);
      ctx.lineTo(dx + 22, viewH - 9);
      ctx.lineTo(dx + 38, viewH - 6);
      ctx.lineTo(dx + 46, viewH);
      ctx.closePath();
      ctx.fill();

      // Angled rebar stub
      ctx.fillRect(dx + 112, viewH - 11, 3, 11);
      ctx.fillRect(dx + 118, viewH - 7, 14, 7);

      // Low scrap mound
      ctx.beginPath();
      ctx.moveTo(dx + 166, viewH);
      ctx.lineTo(dx + 178, viewH - 8);
      ctx.lineTo(dx + 194, viewH - 12);
      ctx.lineTo(dx + 208, viewH - 5);
      ctx.lineTo(dx + 216, viewH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawPowerTierAura(
    ctx: CanvasRenderingContext2D,
    cx: number,
    feetY: number,
    level: number,
    reduced: boolean,
  ): void {
    if (level < 10) return;
    const tier = level >= 100 ? 5 : level >= 75 ? 4 : level >= 50 ? 3 : level >= 25 ? 2 : 1;
    const palette: Record<number, { primary: string; secondary: string; alpha: number; radius: number }> = {
      1: { primary: '#ffa01f', secondary: '#ffd21f', alpha: 0.22, radius: 34 },
      2: { primary: '#3fd6e8', secondary: '#ffa01f', alpha: 0.28, radius: 38 },
      3: { primary: '#ffd21f', secondary: '#ff7733', alpha: 0.34, radius: 42 },
      4: { primary: '#d280ff', secondary: '#ffd21f', alpha: 0.38, radius: 46 },
      5: { primary: '#ffd21f', secondary: '#3fd6e8', alpha: 0.46, radius: 50 },
    };
    const cfg = palette[tier];
    const pulse = reduced ? 0.85 : 0.76 + 0.24 * Math.sin(this.time * (2.6 + tier * 0.45));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Ground aura pad at hunter's feet
    ctx.save();
    ctx.translate(cx, feetY);
    ctx.scale(1, 0.26);
    const pad = ctx.createRadialGradient(0, 0, 4, 0, 0, cfg.radius);
    pad.addColorStop(0, cfg.secondary);
    pad.addColorStop(0.55, cfg.primary);
    pad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = cfg.alpha * pulse;
    ctx.fillStyle = pad;
    ctx.beginPath();
    ctx.arc(0, 0, cfg.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle vertical body halo for Lv.25+
    if (tier >= 2) {
      const bodyGrad = ctx.createRadialGradient(cx, feetY - 46, 6, cx, feetY - 46, cfg.radius * 0.92);
      bodyGrad.addColorStop(0, cfg.secondary);
      bodyGrad.addColorStop(0.6, cfg.primary);
      bodyGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = cfg.alpha * 0.55 * pulse;
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.arc(cx, feetY - 46, cfg.radius * 0.92, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle rising/orbiting power flecks for Lv.25+ (respecting reducedMotion)
    if (tier >= 2 && !reduced) {
      const count = tier === 2 ? 2 : tier === 3 ? 3 : tier === 4 ? 4 : 6;
      for (let i = 0; i < count; i++) {
        const phase = (this.time * (0.7 + tier * 0.14) + i / count) % 1;
        const angle = this.time * (1.8 + tier * 0.25) + (i * Math.PI * 2) / count;
        const px = cx + Math.cos(angle) * (20 + tier * 2.5);
        const py = feetY - 8 - phase * 76;
        ctx.globalAlpha = Math.sin(phase * Math.PI) * (0.52 + tier * 0.07);
        ctx.fillStyle = i % 2 === 0 ? cfg.secondary : cfg.primary;
        ctx.fillRect(px - 1, py - 1, tier >= 5 ? 2.4 : 1.8, tier >= 5 ? 2.4 : 1.8);
      }
    }
    ctx.restore();
  }

  private drawEnemyDropShadow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    floorY: number,
    rx: number,
    ry: number,
    alpha: number,
  ): void {
    if (alpha <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, floorY);
    ctx.scale(1, ry / Math.max(1, rx));
    const grad = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
    grad.addColorStop(0, 'rgba(8, 4, 2, 0.72)');
    grad.addColorStop(0.58, 'rgba(10, 6, 3, 0.38)');
    grad.addColorStop(1, 'rgba(10, 6, 3, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHunterBark(ctx: CanvasRenderingContext2D, dt: number): void {
    const bark = this.activeBark;
    if (!bark) return;
    bark.life -= dt;
    if (bark.life <= 0) {
      this.activeBark = null;
      return;
    }
    const fadeIn = Math.min(1, (bark.maxLife - bark.life) / 0.16);
    const fadeOut = Math.min(1, bark.life / 0.35);
    const alpha = Math.min(fadeIn, fadeOut);
    const bx = 112;
    const by = 26;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '700 8.5px SpaceMono, monospace';
    const textW = Math.min(168, ctx.measureText(bark.text).width);
    const padX = 6;
    const boxW = textW + padX * 2 + 3;
    const boxH = 15;
    const left = Math.max(8, bx - boxW * 0.38);

    ctx.fillStyle = 'rgba(16, 11, 6, 0.9)';
    ctx.fillRect(left, by, boxW, boxH);
    ctx.strokeStyle = 'rgba(110, 82, 44, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, by + 0.5, boxW - 1, boxH - 1);
    ctx.fillStyle = bark.color;
    ctx.fillRect(left, by, 2.5, boxH);

    // Small pointer tail toward hunter head
    ctx.fillStyle = 'rgba(16, 11, 6, 0.9)';
    ctx.beginPath();
    ctx.moveTo(left + 16, by + boxH);
    ctx.lineTo(left + 21, by + boxH);
    ctx.lineTo(left + 14, by + boxH + 4);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = bark.color;
    ctx.fillText(bark.text, left + padX + 2, by + boxH * 0.5 + 0.5, 168);
    ctx.restore();
  }

  public render(dt: number, state: GameState): void {
    const canvas = this.canvas;
    const ctx = this.ctx;
    if (!canvas || !ctx) return;

    const DESIGN_W = 396;
    const DESIGN_H = 158;
    const liveCssW = canvas.clientWidth;
    const liveCssH = canvas.clientHeight;
    if (liveCssW > 0 && liveCssH > 0) {
      this.cssW = liveCssW;
      this.cssH = liveCssH;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bufW = Math.max(1, Math.round(this.cssW * dpr));
    const bufH = Math.max(1, Math.round(this.cssH * dpr));
    if (canvas.width !== bufW || canvas.height !== bufH) {
      canvas.width = bufW;
      canvas.height = bufH;
    }

    // Uniform 1:1 square-pixel scale: fits core 396x158 diorama without horizontal/vertical stretching
    const scale = Math.min(bufW / DESIGN_W, bufH / DESIGN_H);
    const viewW = bufW / scale;
    const viewH = bufH / scale;
    const offsetX = (viewW - DESIGN_W) * 0.5;
    const offsetY = viewH - DESIGN_H;
    this.viewScale = scale;
    this.offsetX = offsetX;
    this.offsetY = offsetY;

    const h = DESIGN_H;

    const reduced = state.settings.reducedMotion;
    const motionScale = reduced ? 0.2 : 1;

    let simDt = dt;
    if (!reduced && this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      simDt = dt * 0.08;
    }

    if (reduced) {
      this.shakeTime = 0;
      this.shakeMag = 0;
    } else if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      if (this.shakeTime <= 0) this.shakeMag = 0;
    }

    this.currentHunterId = state.activeHunterId;
    this.time += simDt * motionScale;
    this.recoil = Math.max(0, this.recoil - dt * 5.2);
    this.enemyHitFlash = Math.max(0, this.enemyHitFlash - dt);
    this.enemyRecoil = Math.max(0, this.enemyRecoil - dt * 6.5);
    this.enemyKillAnim = Math.max(0, this.enemyKillAnim - dt);
    this.muzzleFlash = Math.max(0, this.muzzleFlash - dt);
    this.equipFlash = Math.max(0, this.equipFlash - dt);
    this.shieldBreakFlash = Math.max(0, this.shieldBreakFlash - dt);
    this.shieldRechargeFlash = Math.max(0, this.shieldRechargeFlash - dt);
    this.barkCooldown = Math.max(0, this.barkCooldown - dt);
    this.skillFlash = Math.max(0, this.skillFlash - dt);
    this.legendaryFlash = Math.max(0, this.legendaryFlash - dt);

    const mode = state.run.viewMode;
    const isRunningThis = state.run.running && state.run.activeMode === mode;

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    if (!reduced && this.shakeTime > 0 && this.shakeMag > 0) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeMag;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMag;
      ctx.translate(Math.round(sx), Math.round(sy));
    }

    // 1. Background plate (1:1 aspect ratio, seamless full-bleed across wide desktop & mobile)
    // Slice 8: boss/craft/extract backgrounds lazy-load on first entry to
    // their mode here. Until the image is ready the solid fallback below
    // (#120c06) is drawn exactly as before, then the image swaps in.
    const bg = this.ensureBackgroundForMode(mode);
    ctx.fillStyle = '#120c06';
    ctx.fillRect(-8, -8, viewW + 16, viewH + 16);

    if (isStageBackgroundReady(bg)) {
      if (mode === 'roam' || mode === 'endless') {
        const tileW = Math.max(1, viewH * (bg.naturalWidth / bg.naturalHeight));
        if (isRunningThis) {
          this.scrollX = (this.scrollX + simDt * 22 * motionScale) % tileW;
        } else {
          this.scrollX = this.scrollX % tileW;
        }
        for (let tx = -this.scrollX; tx < viewW + 2; tx += tileW) {
          ctx.drawImage(bg, tx, 0, tileW, viewH);
        }
      } else if (mode === 'craft') {
        this.drawCoverBackground(ctx, bg, viewW, viewH, 1.28, 0.55);
      } else {
        this.drawCoverBackground(ctx, bg, viewW, viewH, 1, 0.55);
      }
    }

    // 1b. Procedural Sub-Zone silhouette & Sector Mutator weather overlay (Roam/Endless)
    if (mode === 'roam' || mode === 'endless') {
      const sz = SHIFTING_SUBZONES.find((z) => z.id === state.run.activeSubZoneId);
      if (sz) {
        this.drawSubZoneSilhouette(ctx, viewW, viewH, sz.silhouette);
      }
      if (mode === 'roam') {
        this.renderWeather(ctx, simDt, viewW, viewH, state, motionScale);
      }
    }

    // 1c. Atmospheric heat-haze shimmer & drifting dust motes
    this.drawAmbientDustAndHaze(ctx, simDt, viewW, viewH, mode, motionScale, reduced);

    // Subtle dark vignette for crisp sprite & HUD readability
    const vig = ctx.createLinearGradient(0, 0, 0, viewH);
    vig.addColorStop(0, 'rgba(18,12,6,0.38)');
    vig.addColorStop(0.55, 'rgba(18,12,6,0.08)');
    vig.addColorStop(1, 'rgba(18,12,6,0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, viewW, viewH);

    // Core 396x158 diorama centered horizontally and anchored to bottom edge
    ctx.save();
    ctx.translate(offsetX, offsetY);

    // 2. Active Hunter — True Segmented Articulated Rig with Live Equipped Weapon, Shield Shimmer, Power Aura & Cosmetics
    const hunter = state.hunters[state.activeHunterId];
    const eqWeapon =
      state.inventory.find((i) => i.id === hunter.loadout.primary) ??
      state.inventory.find((i) => i.id === hunter.loadout.heavy) ??
      state.inventory.find((i) => i.id === hunter.loadout.secondary);
    const eqShield = state.inventory.find((i) => i.id === hunter.loadout.shield);
    this.lastWeaponType = eqWeapon?.weaponType ?? 'Shotgun';

    if (mode !== 'craft') {
      const shPct = eqShield && state.run.shield > 0 ? state.run.shield / Math.max(1, state.run.maxShield) : 0;

      // Evolving Power-Tier Aura (Lv. 10, 25, 50, 75, 100)
      this.drawPowerTierAura(ctx, 98, 141, state.account.level, reduced);

      // Subtle rear energy shield glow behind Hunter
      if (eqShield && shPct > 0) {
        this.drawShieldShimmerBack(ctx, 98, 95, eqShield, shPct, reduced);
      }

      const rigOut = this.hunterRig.render({
        ctx,
        hunterId: hunter.id,
        skinId: hunter.equippedSkinId,
        tintId: hunter.equippedTintId,
        weapon: eqWeapon,
        mode,
        isRunning: isRunningThis,
        time: this.time,
        recoil: this.recoil,
        reduced,
        rootX: 98,
        rootY: 142,
      });

      this.lastBarrelTip = rigOut.barrelTip;
      this.lastBreech = rigOut.breech;
      this.lastWeaponAngle = rigOut.weaponAngle;

      // Subtle front energy shield shimmer rim
      if (eqShield && shPct > 0) {
        this.drawShieldShimmerFront(ctx, rigOut.center.x, rigOut.center.y, eqShield, shPct, reduced);
      }

      // Crisp Shield-Break shatter flash & Shield-Recharge pulse around hunter
      if (this.shieldBreakFlash > 0 && !reduced) {
        const bf = this.shieldBreakFlash / 0.32;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = bf * 0.9;
        ctx.lineWidth = 2;
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 + 0.3;
          const r1 = 18 + (1 - bf) * 16;
          const r2 = r1 + 10;
          ctx.beginPath();
          ctx.moveTo(98 + Math.cos(a) * r1, 95 + Math.sin(a) * r1);
          ctx.lineTo(98 + Math.cos(a) * r2, 95 + Math.sin(a) * r2);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (this.shieldRechargeFlash > 0 && !reduced) {
        const rf = this.shieldRechargeFlash / 0.38;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const rg = ctx.createRadialGradient(98, 95, 8, 98, 95, 46);
        rg.addColorStop(0, 'rgba(63, 214, 232, 0)');
        rg.addColorStop(0.7, `rgba(63, 214, 232, ${0.42 * rf})`);
        rg.addColorStop(1, 'rgba(230, 251, 255, 0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(98, 95, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Brief golden/cyan equip flash on the hunter's hands when equipping a new weapon
      if (this.equipFlash > 0) {
        const ef = Math.min(1, this.equipFlash / 0.52);
        const hx = rigOut.breech.x;
        const hy = rigOut.breech.y;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const eg = ctx.createRadialGradient(hx, hy, 2, hx, hy, 28 * (1.2 - ef * 0.35));
        eg.addColorStop(0, '#ffffff');
        eg.addColorStop(0.35, this.equipColor);
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = ef * 0.92;
        ctx.fillStyle = eg;
        ctx.beginPath();
        ctx.arc(hx, hy, 28, 0, Math.PI * 2);
        ctx.fill();
        // Crisp cross-glint on hands
        ctx.strokeStyle = '#fff9d6';
        ctx.lineWidth = 1.6;
        const gl = 14 * ef;
        ctx.beginPath();
        ctx.moveTo(hx - gl, hy);
        ctx.lineTo(hx + gl, hy);
        ctx.moveTo(hx, hy - gl);
        ctx.lineTo(hx, hy + gl);
        ctx.stroke();
        ctx.restore();
      }

      // Barrel-aligned multi-layer elemental muzzle flash scaled by weapon rarity & element
      if (this.muzzleFlash > 0) {
        const elCol = ELEMENT_HEX[eqWeapon?.element ?? this.muzzleElement] ?? ELEMENT_HEX.kinetic;
        const wType = this.lastWeaponType;
        const rScale = RARITY_FX_SCALE[eqWeapon?.rarity ?? this.muzzleRarity] ?? 1;
        const flashMax = wType === 'Beam' ? 0.24 : 0.17;
        const flashRatio = Math.min(1, this.muzzleFlash / flashMax);
        const snap = (0.72 + 0.42 * flashRatio) * rScale;
        const flashLen = (wType === 'Launcher' ? 44 : wType === 'Shotgun' ? 40 : wType === 'Sniper' ? 36 : wType === 'Beam' ? 28 : 26) * snap;
        const flashHalf = (wType === 'Shotgun' ? 14 : wType === 'Launcher' ? 15 : wType === 'Beam' ? 8 : 9.5) * snap;
        ctx.save();
        ctx.translate(rigOut.barrelTip.x, rigOut.barrelTip.y);
        ctx.rotate(rigOut.weaponAngle);
        ctx.globalCompositeOperation = 'lighter';

        // Radial muzzle flash bloom
        const rad = ctx.createRadialGradient(4, 0, 1, 4, 0, flashHalf * 1.45);
        rad.addColorStop(0, elCol.core);
        rad.addColorStop(0.45, elCol.glow);
        rad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.72 * flashRatio;
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(4, 0, flashHalf * 1.45, 0, Math.PI * 2);
        ctx.fill();

        // Outer elemental cone
        ctx.globalAlpha = 0.9 * flashRatio;
        ctx.fillStyle = elCol.glow;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(flashLen, -flashHalf);
        ctx.lineTo(flashLen * 0.68, -flashHalf * 0.18);
        ctx.lineTo(flashLen * 1.12, 0);
        ctx.lineTo(flashLen * 0.68, flashHalf * 0.18);
        ctx.lineTo(flashLen, flashHalf);
        ctx.closePath();
        ctx.fill();

        // White-hot inner core + perpendicular star spike
        ctx.globalAlpha = 0.98 * flashRatio;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(1, 0);
        ctx.lineTo(flashLen * 0.58, -flashHalf * 0.36);
        ctx.lineTo(flashLen * 0.76, 0);
        ctx.lineTo(flashLen * 0.58, flashHalf * 0.36);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = elCol.core;
        ctx.beginPath();
        ctx.moveTo(2, -flashHalf * 0.85);
        ctx.lineTo(5, 0);
        ctx.lineTo(2, flashHalf * 0.85);
        ctx.lineTo(-1, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else {
      // Craft Stage: Articulated Hunter hammering at the Workshop Bench + forged blueprint & sparks
      const activeJob = state.craft.jobs.find((j) => j.status === 'running') ?? state.craft.jobs[0];
      ctx.fillStyle = '#241a10';
      ctx.fillRect(118, 110, 212, 24);
      ctx.strokeStyle = '#ffa01f';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(118, 110, 212, 24);

      if (activeJob) {
        const pct = Math.min(1, activeJob.elapsedSec / Math.max(1, activeJob.secPerUnit));
        ctx.save();
        ctx.translate(26, 0);
        this.drawCraftedItemPreview(ctx, activeJob, pct, isRunningThis, reduced);
        ctx.restore();

        // Continuous live welding sparks when bench is running
        if (isRunningThis && !reduced) {
          this.weldSparkCd -= dt;
          if (this.weldSparkCd <= 0) {
            this.weldSparkCd = 0.09;
            const sx = 178 + Math.round(92 * pct);
            for (let k = 0; k < 2; k++) {
              this.sparks.push({
                x: sx,
                y: 83,
                vx: (Math.random() - 0.5) * 110,
                vy: -35 - Math.random() * 65,
                color: Math.random() < 0.4 ? '#fff9d6' : '#ffa01f',
                size: 2,
                life: 0.32 + Math.random() * 0.2,
              });
            }
          }
        }

        ctx.fillStyle = '#120c06';
        ctx.fillRect(136, 119, 176, 6);
        ctx.fillStyle = isRunningThis ? '#5fd95f' : '#ffa01f';
        ctx.fillRect(136, 119, Math.round(176 * pct), 6);

        if (activeJob.unitsDone > 0) {
          const riseOffset = (this.time * 16) % 24;
          ctx.save();
          ctx.globalAlpha = 1 - riseOffset / 28;
          ctx.fillStyle = '#5fd95f';
          ctx.font = '700 10px SpaceMono, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`${activeJob.unitsDone}/${activeJob.unitsTotal} DONE`, 224, 44 - riseOffset * 0.6);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = '#9a8a6e';
        ctx.font = '700 10px SpaceMono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BENCH CLEAR — QUEUE A JOB', 224, 96);
      }

      // Articulated Hunter at the bench swinging forge hammer
      const craftRigOut = this.hunterRig.render({
        ctx,
        hunterId: hunter.id,
        skinId: hunter.equippedSkinId,
        tintId: hunter.equippedTintId,
        weapon: eqWeapon,
        mode: 'craft',
        isRunning: isRunningThis && Boolean(activeJob),
        time: this.time,
        recoil: 0,
        reduced,
        rootX: 82,
        rootY: 142,
      });

      if (craftRigOut.hammerStrikePulse > 0 && !reduced) {
        for (let k = 0; k < 8; k++) {
          this.sparks.push({
            x: 124 + Math.random() * 8,
            y: 108,
            vx: 30 + (Math.random() - 0.3) * 120,
            vy: -45 - Math.random() * 75,
            color: k % 2 === 0 ? '#fff2cc' : '#ffa01f',
            size: 2.2,
            life: 0.28 + Math.random() * 0.2,
          });
        }
      }

      for (let i = this.risingUnits.length - 1; i >= 0; i--) {
        const u = this.risingUnits[i];
        u.life -= dt;
        if (u.life <= 0) {
          this.risingUnits.splice(i, 1);
          continue;
        }
        u.y += u.vy * dt;
        ctx.save();
        ctx.globalAlpha = Math.min(1, u.life / u.maxLife);
        ctx.fillStyle = '#5fd95f';
        ctx.font = '700 10px SpaceMono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(u.label, u.x + 26, u.y);
        ctx.restore();
      }
    }

    // 3. Mode-specific foreground actors (Distinct Boss Silhouettes, Enemy Variants, Animated Extract Rig)
    if (mode === 'roam' || mode === 'endless' || mode === 'boss') {
      const isBoss = mode === 'boss';
      const variant = isBoss ? 'standard' : (state.run.enemyVariant ?? 'standard');
      const vDef = ENEMY_VARIANTS[variant] ?? ENEMY_VARIANTS.standard;
      const ePath = isBoss ? 'assets/sprites/enemy_boss.png' : 'assets/sprites/enemy_drone.png';
      const eImg = this.imgs.get(ePath);
      const baseEx = isBoss ? 254 : 262;
      const bobFreq = variant === 'swift' ? 9.5 : 5.2;
      const baseEy = isBoss ? 34 + Math.sin(this.time * 3) * 2 : 56 + Math.sin(this.time * bobFreq) * 5;
      const ew = isBoss ? 100 : 80;
      const eh = isBoss ? 112 : 80;

      // Distinct non-lethal hit stagger vs. kill collapse -> next-enemy slide-in
      let ex = baseEx + (reduced ? 0 : Math.round(this.enemyRecoil * 7));
      let ey = baseEy;
      let enemyAlpha = 1;
      let enemyScale = 1;
      if (!reduced && this.enemyKillAnim > 0) {
        if (this.enemyKillAnim > 0.35) {
          // 0.65 -> 0.35: defeated enemy flashes, drops, and collapses
          const t = (0.65 - this.enemyKillAnim) / 0.3;
          enemyAlpha = Math.max(0, 1 - t * 1.15);
          enemyScale = Math.max(0.55, 1 - t * 0.45);
          ex = baseEx + Math.round(t * 14);
          ey = baseEy + Math.round(t * 10);
        } else {
          // 0.35 -> 0.0: freshly spawned enemy slides in from right
          const t = this.enemyKillAnim / 0.35;
          const ease = t * t;
          ex = baseEx + Math.round(ease * 84);
          enemyAlpha = Math.min(1, (1 - t) * 1.35);
        }
      }

      if (!isBoss && variant !== 'standard' && enemyAlpha > 0.05) {
        ctx.save();
        const pulse = 0.25 + 0.15 * Math.sin(this.time * 7);
        ctx.strokeStyle = vDef.color;
        ctx.globalAlpha = (pulse + 0.25) * enemyAlpha;
        ctx.lineWidth = variant === 'armored' ? 2.5 : 1.5;
        if (variant === 'armored') {
          ctx.strokeRect(ex + 6, ey + 8, ew - 12, eh - 16);
        } else {
          ctx.beginPath();
          ctx.arc(ex + ew / 2, ey + eh / 2, 34 + Math.sin(this.time * 6) * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (variant === 'swift' && eImg && eImg.complete && eImg.naturalWidth > 0) {
          ctx.globalAlpha = 0.28 * enemyAlpha;
          ctx.drawImage(eImg, ex + 10, ey, ew, eh);
        }
        ctx.restore();
      }

      if (eImg && eImg.complete && eImg.naturalWidth > 0 && enemyAlpha > 0.02) {
        const packAlive = !isBoss ? Math.min(3, Math.max(1, state.run.enemyPackAlive ?? 1)) : 1;

        // Soft, anchored ground drop shadows under enemy & pack drones (scales with hover bob)
        const hoverHeight = Math.max(0, 142 - (ey + eh));
        const shadowScale = Math.max(0.68, 1 - hoverHeight * 0.009) * enemyScale;
        this.drawEnemyDropShadow(
          ctx,
          ex + ew * 0.5,
          142,
          (isBoss ? 44 : 26) * shadowScale,
          (isBoss ? 8.5 : 5.5) * shadowScale,
          enemyAlpha * (isBoss ? 0.92 : 0.8),
        );

        // Draw rear pack members first (staggered formation) when a Pack Spawn is active
        if (packAlive > 1) {
          const offsets: Array<{ dx: number; dy: number; sc: number }> =
            packAlive === 3
              ? [
                  { dx: 36, dy: -12, sc: 0.78 },
                  { dx: 24, dy: 14, sc: 0.84 },
                ]
              : [{ dx: 30, dy: -6, sc: 0.84 }];
          for (let p = 0; p < offsets.length; p++) {
            const o = offsets[p];
            const pBob = reduced ? 0 : Math.sin(this.time * (bobFreq + 0.7) + (p + 1) * 1.9) * 4;
            const pw = ew * o.sc * enemyScale;
            const ph = eh * o.sc * enemyScale;
            this.drawEnemyDropShadow(
              ctx,
              ex + o.dx + ew * 0.5,
              142,
              20 * o.sc * enemyScale,
              4.5 * o.sc * enemyScale,
              enemyAlpha * 0.58,
            );
            ctx.save();
            ctx.globalAlpha = enemyAlpha * 0.88;
            if (this.enemyHitFlash > 0) {
              ctx.filter = 'brightness(2.0) contrast(1.15)';
            } else if (variant === 'toxic') {
              ctx.filter = 'hue-rotate(65deg) saturate(1.25) brightness(0.9)';
            } else if (variant === 'overcharged') {
              ctx.filter = 'hue-rotate(175deg) brightness(1.05)';
            } else {
              ctx.filter = 'brightness(0.86)';
            }
            ctx.drawImage(eImg, ex + o.dx + (ew - pw) * 0.5, ey + o.dy + pBob + (eh - ph) * 0.5, pw, ph);
            ctx.restore();
          }
        }

        ctx.save();
        ctx.globalAlpha = enemyAlpha;
        if (this.enemyKillAnim > 0.35 && !reduced) {
          ctx.filter = 'brightness(2.4) saturate(1.8) hue-rotate(-25deg)';
        } else if (this.enemyHitFlash > 0) {
          ctx.filter = 'brightness(2.2) contrast(1.2)';
        } else if (isBoss) {
          const bossIdx = BOSSES.findIndex((b) => b.id === state.run.preppedBossId);
          if (bossIdx > 0) {
            ctx.filter = `hue-rotate(${(bossIdx * 34) % 360}deg) saturate(1.18)`;
          }
        } else if (variant === 'toxic') {
          ctx.filter = 'hue-rotate(65deg) saturate(1.35)';
        } else if (variant === 'overcharged') {
          ctx.filter = 'hue-rotate(175deg) brightness(1.15)';
        } else if (variant === 'swift') {
          ctx.filter = 'hue-rotate(250deg) saturate(1.25)';
        }
        if (enemyScale !== 1) {
          const dw = ew * enemyScale;
          const dh = eh * enemyScale;
          ctx.drawImage(eImg, ex + (ew - dw) * 0.5, ey + (eh - dh) * 0.5, dw, dh);
        } else {
          ctx.drawImage(eImg, ex, ey, ew, eh);
        }
        ctx.restore();
      }

      // Distinct Boss Silhouette / Rig Overlay for the boss currently being fought
      if (isBoss) {
        this.drawBossSilhouetteOverlay(ctx, state.run.preppedBossId, ex, ey, ew, eh, reduced);
      }
    } else if (mode === 'extract') {
      // Animated Extraction Beacon / Drill Rig & Live Haul Progress
      const haulPct = Math.min(1, state.run.extractPassSec / Math.max(1, state.run.extractPassTotalSec));
      const pulse = reduced ? 0.28 : 0.22 + 0.16 * Math.sin(this.time * 6);
      const pistonY = isRunningThis && !reduced ? Math.sin(this.time * 9) * 5 : 0;

      // Vertical siphon beacon
      ctx.fillStyle = `rgba(63, 214, 232, ${pulse})`;
      ctx.fillRect(230, 12, 40, h - 22);
      ctx.fillStyle = 'rgba(63, 214, 232, 0.8)';
      ctx.fillRect(247, 12, 6, h - 22);

      // Extraction rig tripod & drill housing
      ctx.fillStyle = '#2e2113';
      ctx.strokeStyle = '#ffa01f';
      ctx.lineWidth = 1.5;
      ctx.fillRect(222, 92, 56, 34);
      ctx.strokeRect(222, 92, 56, 34);
      // Oscillating siphon piston
      ctx.fillStyle = '#c2b096';
      ctx.fillRect(245, 76 + pistonY, 10, 22);
      ctx.fillStyle = '#3fd6e8';
      ctx.fillRect(247, 72 + pistonY, 6, 5);

      // Rising resource packets inside beacon
      if (isRunningThis && !reduced) {
        for (let k = 0; k < 3; k++) {
          const py = 128 - ((this.time * 42 + k * 36) % 108);
          ctx.fillStyle = k === 0 ? '#ffd21f' : '#3fd6e8';
          ctx.fillRect(244 + (k - 1) * 7, py, 4, 4);
        }
      }

      // Live Haul Progress bar on rig
      ctx.fillStyle = '#120c06';
      ctx.fillRect(226, 114, 48, 7);
      ctx.fillStyle = '#5fd95f';
      ctx.fillRect(227, 115, Math.round(46 * haulPct), 5);
      ctx.fillStyle = '#f5ecda';
      ctx.font = '700 8.5px SpaceMono, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`HAUL ${Math.round(haulPct * 100)}%`, 250, 107);
    }

    // 3b. Fast elemental tracer streaks / beams (with rarity glow pass for Epic/Legendary)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.tracers.splice(i, 1);
        continue;
      }
      const alpha = tr.life / tr.maxLife;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      if (tr.rarityGlow) {
        ctx.globalAlpha = alpha * 0.36;
        ctx.strokeStyle = tr.rarityGlow;
        ctx.lineWidth = tr.width * 2.1;
        ctx.beginPath();
        ctx.moveTo(tr.x1, tr.y1);
        ctx.lineTo(tr.x2, tr.y2);
        ctx.stroke();
      }
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = tr.width;
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();
      ctx.strokeStyle = tr.core;
      ctx.lineWidth = Math.max(1, tr.width * 0.42);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Loot drop beams (with signature golden Legendary beam!)
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.beams.splice(i, 1);
        continue;
      }
      const alpha = Math.min(1, b.life / Math.min(1, b.maxLife * 0.45));
      ctx.save();
      if (b.isLegendary) {
        const shimmer = reduced ? 0.85 : 0.78 + 0.22 * Math.sin(this.time * 14);
        const grad = ctx.createLinearGradient(b.x - 18, 0, b.x + 22, 0);
        grad.addColorStop(0, 'rgba(255, 210, 31, 0)');
        grad.addColorStop(0.5, `rgba(255, 210, 31, ${0.42 * alpha * shimmer})`);
        grad.addColorStop(1, 'rgba(255, 210, 31, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(b.x - 18, 0, 40, h - 8);
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = '#ffd21f';
        ctx.fillRect(b.x - 2, 0, 8, h - 10);
        ctx.fillStyle = '#fff9d6';
        ctx.fillRect(b.x, 0, 4, h - 10);
        ctx.fillStyle = '#ffd21f';
        ctx.globalAlpha = alpha * 0.7;
        ctx.fillRect(b.x - 12, h - 16, 28, 4);
        ctx.globalAlpha = alpha;
        ctx.font = '700 9px SpaceMono, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#120c06';
        ctx.fillText('★ LEGENDARY ★', b.x + 3, 21);
        ctx.fillStyle = '#ffd21f';
        ctx.fillText('★ LEGENDARY ★', b.x + 2, 20);
      } else {
        ctx.globalAlpha = alpha * 0.65;
        ctx.fillStyle = b.color;
        ctx.fillRect(b.x, 10, 4, h - 24);
        ctx.globalAlpha = alpha * 0.25;
        ctx.fillRect(b.x - 5, 10, 14, h - 24);
      }
      ctx.restore();
    }

    // 4b. Flying shell casings with gravity + floor bounce
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      if (sh.life <= 0) {
        this.shells.splice(i, 1);
        continue;
      }
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.vy += 310 * dt;
      sh.rot += sh.vrot * dt;
      if (sh.y > 142) {
        sh.y = 142;
        sh.vy = -Math.abs(sh.vy) * 0.42;
        sh.vx *= 0.68;
      }
      ctx.save();
      ctx.globalAlpha = Math.min(1, sh.life * 2);
      ctx.translate(sh.x, sh.y);
      ctx.rotate(sh.rot);
      ctx.fillStyle = sh.color;
      ctx.fillRect(-2.5, -1, 5, 2.2);
      ctx.restore();
    }

    // 4c. Expanding elemental impact shockwave rings
    for (let i = this.impactRings.length - 1; i >= 0; i--) {
      const ring = this.impactRings[i];
      ring.life -= dt;
      if (ring.life <= 0) {
        this.impactRings.splice(i, 1);
        continue;
      }
      const prog = 1 - ring.life / ring.maxLife;
      const curR = ring.r + (ring.maxR - ring.r) * (1 - Math.pow(1 - prog, 2));
      const alpha = Math.max(0, 1 - prog);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(1, ring.width * (1 - prog * 0.65));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, curR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = alpha * 0.95;
      ctx.strokeStyle = ring.core;
      ctx.lineWidth = Math.max(0.8, ring.width * 0.42 * (1 - prog * 0.5));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, curR * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 4d. Amber level-up shockwave rings on the stage floor at the hunter's feet
    for (let i = this.groundRings.length - 1; i >= 0; i--) {
      const gr = this.groundRings[i];
      gr.life -= dt;
      if (gr.life <= 0) {
        this.groundRings.splice(i, 1);
        continue;
      }
      const prog = 1 - gr.life / gr.maxLife;
      const curR = gr.r + (gr.maxR - gr.r) * (1 - Math.pow(1 - prog, 2.2));
      const alpha = Math.max(0, 1 - prog);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(gr.x, gr.y);
      ctx.scale(1, 0.28);
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = gr.color;
      ctx.lineWidth = Math.max(1.2, 4.2 * (1 - prog * 0.6));
      ctx.beginPath();
      ctx.arc(0, 0, curR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = gr.core;
      ctx.lineWidth = Math.max(0.8, 1.8 * (1 - prog * 0.5));
      ctx.beginPath();
      ctx.arc(0, 0, curR * 0.92, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Sparks (crisp streaked hit-sparks)
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      const prevX = s.x;
      const prevY = s.y;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 220 * dt;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(1.2, s.size * 0.7);
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.fillStyle = s.color;
      ctx.fillRect(s.x - s.size * 0.5, s.y - s.size * 0.5, s.size, s.size);
      ctx.restore();
    }

    // 6. Floating damage & gain numbers (clean, non-overlapping, bold high-contrast outline)
    ctx.textAlign = 'center';
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.floats.splice(i, 1);
        continue;
      }
      f.y += f.vy * dt;
      const age = f.maxLife - f.life;
      const isCrit = Boolean(f.isCrit) || f.text.startsWith('CRIT');
      const isMajor = Boolean(f.isMajor) || f.text === 'KO!';
      const isDmg = isCrit || isMajor || f.text.startsWith('-');
      const popScale =
        !reduced && age < 0.12
          ? 1 + (isCrit || isMajor ? 0.26 : 0.1) * (1 - age / 0.12)
          : 1;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (f.life / f.maxLife) * 1.35);
      ctx.translate(f.x, f.y);
      if (popScale !== 1) ctx.scale(popScale, popScale);
      ctx.font = isCrit
        ? '700 13.5px SpaceMono, monospace'
        : isMajor
          ? '700 13px SpaceMono, monospace'
          : isDmg
            ? '700 12px SpaceMono, monospace'
            : '700 10.5px SpaceMono, monospace';
      ctx.lineJoin = 'round';
      ctx.lineWidth = isCrit || isMajor ? 3.8 : 3.2;
      ctx.strokeStyle = 'rgba(10, 7, 4, 0.96)';
      ctx.strokeText(f.text, 0, 0);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }

    // 6b. Occasional punchy 1-line Hunter Bark popup above hunter
    if (mode !== 'craft') {
      this.drawHunterBark(ctx, dt);
    }

    ctx.restore();

    // 7. Subtle foreground scrap silhouettes along bottom edge for depth framing
    this.drawForegroundScrap(ctx, viewW, viewH, mode);

    // Crit impact flash, Action skill & Legendary drop screen flashes (full viewport)
    if (this.critFlash > 0) {
      this.critFlash = Math.max(0, this.critFlash - dt);
      if (!reduced) {
        ctx.fillStyle = `rgba(255, 210, 31, ${this.critFlash * 0.95})`;
        ctx.fillRect(0, 0, viewW, viewH);
      }
    }
    if (this.skillFlash > 0 && !reduced) {
      ctx.fillStyle = `rgba(63, 214, 232, ${this.skillFlash * 0.45})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }
    if (this.legendaryFlash > 0 && !reduced) {
      ctx.fillStyle = `rgba(255, 210, 31, ${this.legendaryFlash * 0.28})`;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    ctx.restore();

    // 1-second visual attack animation hairline across bottom of stage (Chef server tick is 3s authoritative, OD-3)
    const tickInterval = 1.0;
    const tickPct = Math.min(1, state.run.tickProgress / tickInterval);
    ctx.fillStyle = 'rgba(18,12,6,0.75)';
    ctx.fillRect(0, viewH - 3, viewW, 3);
    ctx.fillStyle = isRunningThis ? '#ffa01f' : '#453218';
    ctx.fillRect(0, viewH - 3, Math.round(viewW * tickPct), 3);
  }
}

// Unified High-Detail Pixel-Art Weapon Renderer for CyberCache.
// Shared single source of truth used by BOTH the live combat stage (hunterRig.ts)
// and every UI thumbnail/card/inspect/reveal/market surface across the app.

import type { ElementType, GearItem, ManufacturerId, Rarity, WeaponType } from '../types';
import { GLITCH_BEHAVIORS } from '../data/weaponVariations';

export interface WeaponSpriteSpec {
  spritePath: string;
  /** Natural image dimensions (POT padded) */
  imgW: number;
  imgH: number;
  /** Opaque crop rect inside natural image for crisp scaling */
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  /** Target rendered width of the opaque weapon on the 396x158 stage */
  targetWidth: number;
  /** Grip pivot inside the opaque crop (pixels relative to cropX, cropY) */
  gripX: number;
  gripY: number;
  /** Barrel tip inside the opaque crop (pixels relative to cropX, cropY) */
  barrelX: number;
  barrelY: number;
  /** Breech / shell ejection port inside the opaque crop (pixels relative to cropX, cropY) */
  breechX: number;
  breechY: number;
  /** Elemental conduit accent point inside the opaque crop (pixels relative to cropX, cropY) */
  conduitX: number;
  conduitY: number;
  /** Recoil kick distance in stage pixels and upward pitch in radians */
  recoilKick: number;
  recoilPitch: number;
}

export const ELEMENT_COLORS: Record<ElementType, { core: string; glow: string }> = {
  kinetic: { core: '#fff5d1', glow: '#ffa01f' },
  fire: { core: '#ffe28a', glow: '#ff5c1c' },
  shock: { core: '#e6fbff', glow: '#3fd6e8' },
  corrosive: { core: '#e8ffb5', glow: '#7ee342' },
  cryo: { core: '#f0fcff', glow: '#78d8ff' },
  void: { core: '#f5e0ff', glow: '#b975ff' },
};

export const RARITY_GLINT: Record<Rarity, string | null> = {
  common: null,
  uncommon: null,
  rare: '#57b6ff',
  epic: '#f07df2',
  legendary: '#ffd21f',
};

export const MAKER_TINT_HEX: Record<ManufacturerId, string> = {
  redline: '#d64554',
  ironwood: '#b0743d',
  blastforge: '#e06928',
  prismatek: '#3fd6e8',
  throwtech: '#72b846',
  helixworks: '#9c66e0',
};

const RARITY_BG_HEX: Record<Rarity, string> = {
  common: '#231a11',
  uncommon: '#152513',
  rare: '#122231',
  epic: '#27132c',
  legendary: '#30220a',
};

const RARITY_GLOW_HEX: Record<Rarity, string> = {
  common: '#9a8a6e',
  uncommon: '#57d93d',
  rare: '#57b6ff',
  epic: '#f07df2',
  legendary: '#ffd21f',
};

const ELEMENT_BORDER_HEX: Record<ElementType, string> = {
  kinetic: '#d8ccb8',
  fire: '#ff7733',
  shock: '#4fd8ff',
  corrosive: '#7ee342',
  cryo: '#9ce6ff',
  void: '#b975ff',
};

export const WEAPON_SPECS: Record<WeaponType, WeaponSpriteSpec> = {
  Shotgun: {
    spritePath: 'assets/sprites/weapon_shotgun.png',
    imgW: 512,
    imgH: 128,
    cropX: 94,
    cropY: 8,
    cropW: 324,
    cropH: 114,
    targetWidth: 70,
    gripX: 112,
    gripY: 78,
    barrelX: 320,
    barrelY: 46,
    breechX: 168,
    breechY: 46,
    conduitX: 196,
    conduitY: 56,
    recoilKick: 6.2,
    recoilPitch: 0.16,
  },
  Pistol: {
    spritePath: 'assets/sprites/weapon_pistol.png',
    imgW: 512,
    imgH: 256,
    cropX: 94,
    cropY: 64,
    cropW: 324,
    cropH: 190,
    targetWidth: 38,
    gripX: 60,
    gripY: 108,
    barrelX: 320,
    barrelY: 42,
    breechX: 128,
    breechY: 50,
    conduitX: 146,
    conduitY: 52,
    recoilKick: 4.5,
    recoilPitch: 0.22,
  },
  SMG: {
    spritePath: 'assets/sprites/weapon_smg.png',
    imgW: 512,
    imgH: 256,
    cropX: 96,
    cropY: 86,
    cropW: 322,
    cropH: 168,
    targetWidth: 54,
    gripX: 98,
    gripY: 94,
    barrelX: 318,
    barrelY: 36,
    breechX: 162,
    breechY: 34,
    conduitX: 136,
    conduitY: 38,
    recoilKick: 3.6,
    recoilPitch: 0.1,
  },
  Sniper: {
    spritePath: 'assets/sprites/weapon_sniper.png',
    imgW: 512,
    imgH: 128,
    cropX: 94,
    cropY: 34,
    cropW: 324,
    cropH: 86,
    targetWidth: 78,
    gripX: 92,
    gripY: 58,
    barrelX: 320,
    barrelY: 41,
    breechX: 136,
    breechY: 40,
    conduitX: 182,
    conduitY: 42,
    recoilKick: 6.8,
    recoilPitch: 0.14,
  },
  Launcher: {
    spritePath: 'assets/sprites/weapon_launcher.png',
    imgW: 512,
    imgH: 256,
    cropX: 96,
    cropY: 56,
    cropW: 322,
    cropH: 198,
    targetWidth: 68,
    gripX: 134,
    gripY: 148,
    barrelX: 318,
    barrelY: 66,
    breechX: 164,
    breechY: 62,
    conduitX: 190,
    conduitY: 74,
    recoilKick: 7.4,
    recoilPitch: 0.19,
  },
  Beam: {
    spritePath: 'assets/sprites/weapon_beam.png',
    imgW: 512,
    imgH: 128,
    cropX: 94,
    cropY: 10,
    cropW: 322,
    cropH: 114,
    targetWidth: 66,
    gripX: 82,
    gripY: 84,
    barrelX: 318,
    barrelY: 46,
    breechX: 164,
    breechY: 46,
    conduitX: 174,
    conduitY: 48,
    recoilKick: 2.4,
    recoilPitch: 0.06,
  },
};

export type NonWeaponGearSlot = 'shield' | 'ordnance' | 'classMod' | 'relic';

export interface GearSpriteSpec {
  spritePath: string;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  /** Glowing elemental core center inside the opaque crop */
  coreX: number;
  coreY: number;
  coreRadius: number;
}

export const GEAR_SPECS: Record<NonWeaponGearSlot, GearSpriteSpec> = {
  shield: {
    spritePath: 'assets/sprites/gear_shield.png',
    cropX: 6,
    cropY: 4,
    cropW: 244,
    cropH: 248,
    coreX: 122,
    coreY: 120,
    coreRadius: 48,
  },
  ordnance: {
    spritePath: 'assets/sprites/gear_ordnance.png',
    cropX: 59,
    cropY: 4,
    cropW: 138,
    cropH: 248,
    coreX: 74,
    coreY: 152,
    coreRadius: 36,
  },
  classMod: {
    spritePath: 'assets/sprites/gear_classmod.png',
    cropX: 8,
    cropY: 4,
    cropW: 240,
    cropH: 248,
    coreX: 94,
    coreY: 138,
    coreRadius: 38,
  },
  relic: {
    spritePath: 'assets/sprites/gear_relic.png',
    cropX: 4,
    cropY: 4,
    cropW: 248,
    cropH: 248,
    coreX: 124,
    coreY: 124,
    coreRadius: 46,
  },
};

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h, s, l];
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, tIn: number) => {
    let t = tIn;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

const weaponImages = new Map<string, HTMLImageElement>();
const tintedWeaponCache = new Map<string, HTMLCanvasElement>();
const weaponDataUrlCache = new Map<string, string>();
const gearDataUrlCache = new Map<string, string>();
let preloaded = false;

function preloadSpritePath(spritePath: string): void {
  if (weaponImages.has(spritePath)) return;
  const img = new Image();
  img.onload = () => {
    hydratePendingWeaponThumbs();
  };
  img.src = spritePath;
  weaponImages.set(spritePath, img);
}

function ensurePreloaded(): void {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  Object.values(WEAPON_SPECS).forEach((spec) => preloadSpritePath(spec.spritePath));
  Object.values(GEAR_SPECS).forEach((spec) => preloadSpritePath(spec.spritePath));
}

// Kick off preload immediately in browser environments so thumbnails are ready by first paint
if (typeof window !== 'undefined') {
  ensurePreloaded();
}

function getWeaponBaseImage(spritePath: string): HTMLImageElement | null {
  ensurePreloaded();
  const img = weaponImages.get(spritePath);
  if (!img || !img.complete || img.naturalWidth <= 0) return null;
  return img;
}

export interface WeaponRenderKeyParams {
  weaponType: WeaponType;
  element: ElementType;
  secondaryElement?: ElementType;
  manufacturer: ManufacturerId;
  rarity: Rarity;
  glitchForged?: boolean;
}

/**
 * Returns the cropped high-detail pixel-art weapon canvas with luminance-preserving
 * elemental coil/sight re-tinting and subtle manufacturer panel finish accents,
 * keeping dark outlines, metallic bevels, and highlights razor crisp.
 * Shared directly by the live combat stage and all UI item thumbnails.
 */
export function getWeaponSpriteCanvas(
  weaponType: WeaponType,
  weapon?: Pick<GearItem, 'element' | 'secondaryElement' | 'manufacturer' | 'rarity' | 'glitchForged'>,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const spec = WEAPON_SPECS[weaponType] ?? WEAPON_SPECS.Shotgun;
  const baseImg = getWeaponBaseImage(spec.spritePath);
  if (!baseImg) return null;

  const element: ElementType = weapon?.element ?? 'kinetic';
  const secEl: ElementType | undefined = weapon?.secondaryElement;
  const maker: ManufacturerId = weapon?.manufacturer ?? 'ironwood';
  const rarity: Rarity = weapon?.rarity ?? 'common';
  const cacheKey = `${weaponType}|${element}|${secEl ?? ''}|${maker}|${rarity}`;
  const cached = tintedWeaponCache.get(cacheKey);
  if (cached) return cached;

  const off = document.createElement('canvas');
  off.width = spec.cropW;
  off.height = spec.cropH;
  const octx = off.getContext('2d');
  if (!octx) return null;

  octx.imageSmoothingEnabled = false;
  octx.drawImage(
    baseImg,
    spec.cropX,
    spec.cropY,
    spec.cropW,
    spec.cropH,
    0,
    0,
    spec.cropW,
    spec.cropH,
  );

  // Subtle accent shift for non-kinetic elements, dual elements, or distinctive manufacturer finishes
  if (
    element !== 'kinetic' ||
    secEl ||
    rarity === 'legendary' ||
    maker === 'prismatek' ||
    maker === 'helixworks' ||
    maker === 'redline' ||
    maker === 'throwtech'
  ) {
    try {
      const imgData = octx.getImageData(0, 0, spec.cropW, spec.cropH);
      const d = imgData.data;

      const elCol = ELEMENT_COLORS[element] ?? ELEMENT_COLORS.kinetic;
      const [er, eg, eb] = hexToRgb(elCol.glow);
      const [eh, es] = rgbToHsl(er, eg, eb);

      const secCol = secEl ? ELEMENT_COLORS[secEl] : null;
      const [sr, sg, sb] = secCol ? hexToRgb(secCol.glow) : [er, eg, eb];
      const [sh, ss] = secCol ? rgbToHsl(sr, sg, sb) : [eh, es];

      const makerHex = MAKER_TINT_HEX[maker] ?? '#b0743d';
      const [mr, mg, mb] = hexToRgb(makerHex);
      const [mh, ms] = rgbToHsl(mr, mg, mb);

      const midX = spec.cropW * 0.56;

      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 24) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const [ph, ps, pl] = rgbToHsl(r, g, b);

        // Preserve thick dark espresso outlines and bright white specular highlights
        if (pl < 0.14 || pl > 0.88) continue;

        // Re-tint glowing amber/cyan coils & sights directly to the weapon's Element(s)
        const isGlowAccent =
          ps > 0.55 && pl > 0.42 && ((ph >= 0.06 && ph <= 0.17) || (ph >= 0.46 && ph <= 0.58));
        if ((element !== 'kinetic' || secEl) && isGlowAccent) {
          const pxX = (i >> 2) % spec.cropW;
          const useSec = Boolean(secEl && pxX >= midX);
          const targetH = useSec ? sh : eh;
          const targetS = useSec ? ss : es;
          const [nr, ng, nb] = hslToRgb(targetH, Math.max(0.75, targetS), Math.min(0.78, pl * 1.05));
          d[i] = Math.round(r + (nr - r) * 0.82);
          d[i + 1] = Math.round(g + (ng - g) * 0.82);
          d[i + 2] = Math.round(b + (nb - b) * 0.82);
          continue;
        }

        // Subtle manufacturer finish tint on warm brass/painted casing panels (keeps gunmetal crisp)
        if (
          ps > 0.28 &&
          pl > 0.24 &&
          pl < 0.68 &&
          (maker === 'redline' || maker === 'prismatek' || maker === 'helixworks' || maker === 'throwtech')
        ) {
          const [nr, ng, nb] = hslToRgb(mh, Math.min(0.65, ps * 0.6 + ms * 0.4), pl);
          d[i] = Math.round(r + (nr - r) * 0.34);
          d[i + 1] = Math.round(g + (ng - g) * 0.34);
          d[i + 2] = Math.round(b + (nb - b) * 0.34);
        }
      }
      octx.putImageData(imgData, 0, 0);
    } catch {
      // Fallback to untinted base sprite if canvas readback is blocked
    }
  }

  if (tintedWeaponCache.size > 96) tintedWeaponCache.clear();
  tintedWeaponCache.set(cacheKey, off);
  return off;
}

/**
 * Generates and caches a crisp transparent PNG data URL for a weapon thumbnail
 * using the exact same high-detail cropped & tinted weapon canvas as the live stage,
 * including the elemental conduit glow (and dual-element / rarity sheen).
 */
export function getWeaponThumbnailDataUrl(params: WeaponRenderKeyParams): string | null {
  if (typeof document === 'undefined') return null;
  const { weaponType, element, secondaryElement, manufacturer, rarity, glitchForged } = params;
  const cacheKey = `${weaponType}|${element}|${secondaryElement ?? ''}|${manufacturer}|${rarity}|${glitchForged ? 'g' : ''}`;
  const cached = weaponDataUrlCache.get(cacheKey);
  if (cached) return cached;

  const spec = WEAPON_SPECS[weaponType] ?? WEAPON_SPECS.Shotgun;
  const spriteCanvas = getWeaponSpriteCanvas(weaponType, {
    element,
    secondaryElement,
    manufacturer,
    rarity,
    glitchForged,
  });
  if (!spriteCanvas) return null;

  // Render onto a padded canvas so elemental conduit glow & rarity glint never clip
  const pad = 12;
  const outW = spec.cropW + pad * 2;
  const outH = spec.cropH + pad * 2;
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(spriteCanvas, pad, pad);

  // Elemental conduit energy glow matching the live stage renderer (hunterRig.ts)
  if (element !== 'kinetic') {
    const elCol = ELEMENT_COLORS[element] ?? ELEMENT_COLORS.kinetic;
    const cx = pad + spec.conduitX;
    const cy = pad + spec.conduitY;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(cx, cy, 3, cx, cy, 30);
    grad.addColorStop(0, elCol.core);
    grad.addColorStop(0.38, elCol.glow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = elCol.core;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(Math.round(cx - 8), Math.round(cy - 3), 16, 6);
    ctx.restore();
  }

  // Dual-elemental secondary conduit accent along barrel
  if (secondaryElement && secondaryElement !== element) {
    const secCol = ELEMENT_COLORS[secondaryElement] ?? ELEMENT_COLORS.shock;
    const sx = pad + Math.round((spec.conduitX + spec.barrelX) * 0.5);
    const sy = pad + Math.round((spec.conduitY + spec.barrelY) * 0.5);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(sx, sy, 2, sx, sy, 22);
    grad.addColorStop(0, secCol.core);
    grad.addColorStop(0.42, secCol.glow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.58;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sx, sy, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle rarity star glint on Rare+ weapons (matches live stage rarity sheen)
  const glint = RARITY_GLINT[rarity];
  if (glint) {
    const gx = pad + Math.round(spec.cropW * 0.62);
    const gy = pad + Math.round(spec.cropH * 0.34);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glint;
    ctx.globalAlpha = rarity === 'legendary' ? 0.78 : rarity === 'epic' ? 0.62 : 0.45;
    ctx.fillRect(gx - 10, gy - 1, 21, 3);
    ctx.fillRect(gx - 1, gy - 10, 3, 21);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.85;
    ctx.fillRect(gx - 2, gy - 2, 5, 5);
    ctx.restore();
  }

  try {
    const url = out.toDataURL('image/png');
    if (weaponDataUrlCache.size > 128) weaponDataUrlCache.clear();
    weaponDataUrlCache.set(cacheKey, url);
    return url;
  } catch {
    return spec.spritePath;
  }
}

export interface GearRenderKeyParams {
  slot: NonWeaponGearSlot;
  element: ElementType;
  manufacturer?: ManufacturerId;
  rarity: Rarity;
}

/**
 * Generates and caches a crisp transparent PNG data URL for non-weapon gear
 * (Shield, Ordnance, Class Mod, Relic) using high-detail pixel-art sprites with
 * luminance-preserving elemental core re-tinting, subtle manufacturer accents,
 * elemental glow, and Rare+ glint — matching the unified weapon art tier.
 */
export function getGearThumbnailDataUrl(params: GearRenderKeyParams): string | null {
  if (typeof document === 'undefined') return null;
  const { slot, element, rarity } = params;
  const maker: ManufacturerId = params.manufacturer ?? 'ironwood';
  const cacheKey = `${slot}|${element}|${maker}|${rarity}`;
  const cached = gearDataUrlCache.get(cacheKey);
  if (cached) return cached;

  const spec = GEAR_SPECS[slot];
  if (!spec) return null;
  const baseImg = getWeaponBaseImage(spec.spritePath);
  if (!baseImg) return null;

  const off = document.createElement('canvas');
  off.width = spec.cropW;
  off.height = spec.cropH;
  const octx = off.getContext('2d');
  if (!octx) return null;

  octx.imageSmoothingEnabled = false;
  octx.drawImage(
    baseImg,
    spec.cropX,
    spec.cropY,
    spec.cropW,
    spec.cropH,
    0,
    0,
    spec.cropW,
    spec.cropH,
  );

  if (
    element !== 'kinetic' ||
    maker === 'prismatek' ||
    maker === 'helixworks' ||
    maker === 'redline' ||
    maker === 'throwtech'
  ) {
    try {
      const imgData = octx.getImageData(0, 0, spec.cropW, spec.cropH);
      const d = imgData.data;

      const elCol = ELEMENT_COLORS[element] ?? ELEMENT_COLORS.kinetic;
      const [er, eg, eb] = hexToRgb(elCol.glow);
      const [eh, es] = rgbToHsl(er, eg, eb);

      const makerHex = MAKER_TINT_HEX[maker] ?? '#b0743d';
      const [mr, mg, mb] = hexToRgb(makerHex);
      const [mh, ms] = rgbToHsl(mr, mg, mb);

      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 24) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const [ph, ps, pl] = rgbToHsl(r, g, b);

        // Preserve thick dark espresso outlines and bright white specular highlights
        if (pl < 0.14 || pl > 0.88) continue;

        // Re-tint glowing amber/cyan energy cores to the item's Element
        const isGlowCore =
          ps > 0.52 && pl > 0.4 && ((ph >= 0.05 && ph <= 0.18) || (ph >= 0.45 && ph <= 0.59));
        if (element !== 'kinetic' && isGlowCore) {
          const [nr, ng, nb] = hslToRgb(eh, Math.max(0.75, es), Math.min(0.8, pl * 1.04));
          d[i] = Math.round(r + (nr - r) * 0.82);
          d[i + 1] = Math.round(g + (ng - g) * 0.82);
          d[i + 2] = Math.round(b + (nb - b) * 0.82);
          continue;
        }

        // Subtle manufacturer finish tint on painted/brass casing trim
        if (
          ps > 0.28 &&
          pl > 0.24 &&
          pl < 0.66 &&
          (maker === 'redline' || maker === 'prismatek' || maker === 'helixworks' || maker === 'throwtech')
        ) {
          const [nr, ng, nb] = hslToRgb(mh, Math.min(0.62, ps * 0.6 + ms * 0.4), pl);
          d[i] = Math.round(r + (nr - r) * 0.3);
          d[i + 1] = Math.round(g + (ng - g) * 0.3);
          d[i + 2] = Math.round(b + (nb - b) * 0.3);
        }
      }
      octx.putImageData(imgData, 0, 0);
    } catch {
      // Fallback to untinted base sprite if canvas readback is blocked
    }
  }

  const pad = 12;
  const outW = spec.cropW + pad * 2;
  const outH = spec.cropH + pad * 2;
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, pad, pad);

  if (element !== 'kinetic') {
    const elCol = ELEMENT_COLORS[element] ?? ELEMENT_COLORS.kinetic;
    const cx = pad + spec.coreX;
    const cy = pad + spec.coreY;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, spec.coreRadius);
    grad.addColorStop(0, elCol.core);
    grad.addColorStop(0.42, elCol.glow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.56;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, spec.coreRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const glint = RARITY_GLINT[rarity];
  if (glint) {
    const gx = pad + Math.round(spec.cropW * 0.68);
    const gy = pad + Math.round(spec.cropH * 0.28);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = glint;
    ctx.globalAlpha = rarity === 'legendary' ? 0.78 : rarity === 'epic' ? 0.62 : 0.45;
    ctx.fillRect(gx - 12, gy - 1, 25, 3);
    ctx.fillRect(gx - 1, gy - 12, 3, 25);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.85;
    ctx.fillRect(gx - 2, gy - 2, 5, 5);
    ctx.restore();
  }

  try {
    const url = out.toDataURL('image/png');
    if (gearDataUrlCache.size > 128) gearDataUrlCache.clear();
    gearDataUrlCache.set(cacheKey, url);
    return url;
  } catch {
    return spec.spritePath;
  }
}

/**
 * Hydrates any weapon or gear thumbnail <img> elements that rendered before the base
 * PNGs finished loading on initial page boot.
 */
export function hydratePendingWeaponThumbs(): void {
  if (typeof document === 'undefined') return;
  const imgs = document.querySelectorAll<HTMLImageElement>('img[data-wthumb]');
  imgs.forEach((img) => {
    const raw = img.dataset.wthumb;
    if (!raw) return;
    const [weaponType, element, secondaryElement, manufacturer, rarity, glitchFlag] = raw.split('|');
    const url = getWeaponThumbnailDataUrl({
      weaponType: (weaponType as WeaponType) || 'Shotgun',
      element: (element as ElementType) || 'kinetic',
      secondaryElement: secondaryElement ? (secondaryElement as ElementType) : undefined,
      manufacturer: (manufacturer as ManufacturerId) || 'ironwood',
      rarity: (rarity as Rarity) || 'common',
      glitchForged: glitchFlag === '1',
    });
    if (url) {
      img.src = url;
      img.removeAttribute('data-wthumb');
    }
  });

  const gearImgs = document.querySelectorAll<HTMLImageElement>('img[data-gthumb]');
  gearImgs.forEach((img) => {
    const raw = img.dataset.gthumb;
    if (!raw) return;
    const [slot, element, manufacturer, rarity] = raw.split('|');
    const url = getGearThumbnailDataUrl({
      slot: (slot as NonWeaponGearSlot) || 'shield',
      element: (element as ElementType) || 'kinetic',
      manufacturer: (manufacturer as ManufacturerId) || 'ironwood',
      rarity: (rarity as Rarity) || 'common',
    });
    if (url) {
      img.src = url;
      img.removeAttribute('data-gthumb');
    }
  });
}

/**
 * Renders the unified high-detail weapon thumbnail HTML frame for any UI container
 * (Loot Feed, Gear Inventory, Loadout Slots, Slot Picker, Item Inspect, Market Listings,
 * Cache Reveal Deck, External Profiles, Crew Stash, and Drop Cards).
 */
export function renderWeaponThumbHtml(item: GearItem, width = 44, height = 28): string {
  const weaponType: WeaponType = item.weaponType ?? 'Shotgun';
  const element: ElementType = item.element ?? 'kinetic';
  const secondaryElement = item.secondaryElement;
  const manufacturer: ManufacturerId = item.manufacturer ?? 'ironwood';
  const rarity: Rarity = item.rarity ?? 'common';
  const glitchForged = Boolean(item.glitchForged);
  const spec = WEAPON_SPECS[weaponType] ?? WEAPON_SPECS.Shotgun;

  const bgHex = RARITY_BG_HEX[rarity] ?? RARITY_BG_HEX.common;
  const rarityHex = RARITY_GLOW_HEX[rarity] ?? RARITY_GLOW_HEX.common;
  const elHex = ELEMENT_BORDER_HEX[element] ?? ELEMENT_BORDER_HEX.kinetic;
  const secHex = secondaryElement ? ELEMENT_BORDER_HEX[secondaryElement] : elHex;
  const glitchCol = glitchForged && item.glitchBehavior ? GLITCH_BEHAVIORS[item.glitchBehavior].color : secHex;

  const borderCol = glitchForged
    ? glitchCol
    : rarity === 'legendary'
      ? '#ffd21f'
      : `${elHex}88`;

  const glowAlpha = rarity === 'legendary' ? '4a' : rarity === 'epic' ? '38' : rarity === 'rare' ? '2a' : '18';
  const bgStyle = `radial-gradient(ellipse at 52% 50%, ${rarityHex}${glowAlpha} 0%, ${bgHex} 78%)`;

  const dataUrl = getWeaponThumbnailDataUrl({
    weaponType,
    element,
    secondaryElement,
    manufacturer,
    rarity,
    glitchForged,
  });

  const thumbKey = `${weaponType}|${element}|${secondaryElement ?? ''}|${manufacturer}|${rarity}|${glitchForged ? '1' : '0'}`;
  const imgTag = dataUrl
    ? `<img class="weapon-thumb-img" src="${dataUrl}" alt="${weaponType}" draggable="false" />`
    : `<img class="weapon-thumb-img" src="${spec.spritePath}" data-wthumb="${thumbKey}" alt="${weaponType}" draggable="false" />`;

  const glitchOverlay = glitchForged
    ? `<span class="weapon-glitch-scan" style="--gl-col:${glitchCol}" aria-hidden="true"></span>`
    : '';

  return `
    <span class="gear-art bl-${rarity} weapon-art-frame${glitchForged ? ' is-glitch' : ''}" style="width:${width}px;height:${height}px;background:${bgStyle};border:1px solid ${borderCol};box-shadow:inset 0 0 8px ${rarityHex}33;flex-shrink:0">
      ${glitchOverlay}
      ${imgTag}
    </span>
  `;
}

/**
 * Renders the unified high-detail pixel-art gear thumbnail HTML frame for non-weapon slots
 * (Shield, Ordnance, Class Mod, Relic) matching the exact same art tier and framing as weapons.
 */
export function renderGearThumbHtml(
  slot: NonWeaponGearSlot,
  element: ElementType,
  rarity: Rarity,
  width = 44,
  height = 28,
  manufacturer?: ManufacturerId,
): string {
  const maker: ManufacturerId = manufacturer ?? 'ironwood';
  const spec = GEAR_SPECS[slot] ?? GEAR_SPECS.shield;
  const bgHex = RARITY_BG_HEX[rarity] ?? RARITY_BG_HEX.common;
  const rarityHex = RARITY_GLOW_HEX[rarity] ?? RARITY_GLOW_HEX.common;
  const elHex = ELEMENT_BORDER_HEX[element] ?? ELEMENT_BORDER_HEX.kinetic;

  const borderCol = rarity === 'legendary' ? '#ffd21f' : `${elHex}88`;
  const glowAlpha = rarity === 'legendary' ? '4a' : rarity === 'epic' ? '38' : rarity === 'rare' ? '2a' : '18';
  const bgStyle = `radial-gradient(ellipse at 50% 50%, ${rarityHex}${glowAlpha} 0%, ${bgHex} 78%)`;

  const dataUrl = getGearThumbnailDataUrl({ slot, element, manufacturer: maker, rarity });
  const thumbKey = `${slot}|${element}|${maker}|${rarity}`;
  const imgTag = dataUrl
    ? `<img class="weapon-thumb-img" src="${dataUrl}" alt="${slot}" draggable="false" />`
    : `<img class="weapon-thumb-img" src="${spec.spritePath}" data-gthumb="${thumbKey}" alt="${slot}" draggable="false" />`;

  return `
    <span class="gear-art bl-${rarity} weapon-art-frame" style="width:${width}px;height:${height}px;background:${bgStyle};border:1px solid ${borderCol};box-shadow:inset 0 0 8px ${rarityHex}33;flex-shrink:0">
      ${imgTag}
    </span>
  `;
}

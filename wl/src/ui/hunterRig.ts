import type { ActivityMode, GearItem, HunterId, TintId, WeaponType } from '../types';
import { COSMETIC_SKINS, TINT_PALETTES } from '../data/catalog';
import {
  ELEMENT_COLORS,
  getWeaponSpriteCanvas,
  hexToRgb,
  hslToRgb,
  RARITY_GLINT,
  rgbToHsl,
  WEAPON_SPECS,
} from './weaponRenderer';

export interface Vec2 {
  x: number;
  y: number;
}

export interface HunterRigRenderInput {
  ctx: CanvasRenderingContext2D;
  hunterId: HunterId;
  skinId: string | null;
  tintId: TintId;
  weapon: GearItem | undefined;
  mode: ActivityMode;
  isRunning: boolean;
  time: number;
  recoil: number;
  reduced: boolean;
  rootX: number;
  rootY: number;
}

export interface HunterRigOutput {
  barrelTip: Vec2;
  breech: Vec2;
  weaponAngle: number;
  center: Vec2;
  hammerStrikePulse: number;
}

interface HunterBodySpec {
  spritePath: string;
  /** Render height on the 396x158 stage canvas */
  drawSize: number;
  /** Normalized feet anchor (0..1 of sprite width/height) placed at (rootX, rootY) */
  feetX: number;
  feetY: number;
  /** Normalized hand grip anchor (0..1 of sprite width/height) where weapon grip attaches */
  gripX: number;
  gripY: number;
  /** Extra slight weapon vertical offset for heavy/two-handed stance balance */
  aimOffsetY: number;
}

const HUNTER_BODY_SPECS: Record<HunterId, HunterBodySpec> = {
  vesper: {
    spritePath: 'assets/sprites/hunter_gunslinger_body.png',
    drawSize: 98,
    feetX: 0.43,
    feetY: 0.975,
    gripX: 0.55,
    gripY: 0.36,
    aimOffsetY: 0,
  },
  silas: {
    spritePath: 'assets/sprites/hunter_demo_body.png',
    drawSize: 98,
    feetX: 0.49,
    feetY: 0.975,
    gripX: 0.57,
    gripY: 0.51,
    aimOffsetY: -1,
  },
  josie: {
    spritePath: 'assets/sprites/hunter_scavenger_body.png',
    drawSize: 98,
    feetX: 0.54,
    feetY: 0.975,
    gripX: 0.63,
    gripY: 0.49,
    aimOffsetY: -1,
  },
  doc: {
    spritePath: 'assets/sprites/hunter_fixer_body.png',
    drawSize: 98,
    feetX: 0.48,
    feetY: 0.975,
    gripX: 0.56,
    gripY: 0.49,
    aimOffsetY: -1,
  },
};

const HAMMER_SPEC = {
  spritePath: 'assets/sprites/weapon_hammer.png',
  cropX: 4,
  cropY: 96,
  cropW: 248,
  cropH: 156,
  targetWidth: 44,
  gripX: 42,
  gripY: 84,
};

interface OutfitTintConfig {
  targetHex: string;
  strength: number;
  desaturate?: boolean;
  accentHex?: string;
}

function resolveOutfitTint(skinId: string | null, tintId: TintId): OutfitTintConfig | null {
  const skinDef = skinId ? COSMETIC_SKINS.find((s) => s.id === skinId) : undefined;
  const hasCustomSkin = Boolean(skinDef && !skinDef.isStandard);
  const hasCustomTint = tintId !== 'arctic';

  if (!hasCustomSkin && !hasCustomTint) return null;

  // When a custom whole-outfit skin is equipped, always apply its signature primary & accent palette
  if (hasCustomSkin && skinDef && !hasCustomTint) {
    return {
      targetHex: skinDef.primaryHex,
      strength: 0.85,
      accentHex: skinDef.accentHex,
    };
  }

  if (hasCustomTint) {
    if (tintId === 'chrome') {
      return {
        targetHex: '#c9c2b4',
        strength: 0.78,
        desaturate: true,
        accentHex: hasCustomSkin && skinDef ? skinDef.accentHex : '#9ce6ff',
      };
    }
    const tintDef = TINT_PALETTES.find((t) => t.id === tintId);
    if (tintDef) {
      return {
        targetHex: hasCustomSkin && skinDef ? skinDef.primaryHex : tintDef.hex,
        strength: hasCustomSkin ? 0.85 : 0.56,
        accentHex: tintDef.hex,
      };
    }
  }

  return null;
}

/**
 * Two-Piece High-Detail Pixel-Art Hunter + Equipped Weapon Renderer.
 *
 * Piece 1: Whole-outfit richly shaded pixel-art character sprite with
 *          luminance-preserving whole-outfit skin/tint palette support,
 *          idle breathing/stride bobbing, and recoil lean.
 * Piece 2: High-detail pixel-art weapon sprite anchored to the hunter's hands,
 *          with subtle manufacturer/elemental accents, recoil kick + muzzle rise,
 *          and exact barrel-tip / breech coordinates for muzzle flash & casings.
 */
export class ArticulatedHunterRig {
  private imgs = new Map<string, HTMLImageElement>();
  private tintedHunterCache = new Map<string, HTMLCanvasElement>();
  private lastHammerCycle = -1;

  constructor() {
    const paths = new Set<string>([
      ...Object.values(HUNTER_BODY_SPECS).map((s) => s.spritePath),
      HAMMER_SPEC.spritePath,
    ]);
    paths.forEach((src) => {
      const img = new Image();
      img.src = src;
      this.imgs.set(src, img);
    });
  }

  private getImage(src: string): HTMLImageElement | null {
    const img = this.imgs.get(src);
    if (!img || !img.complete || img.naturalWidth <= 0) return null;
    return img;
  }

  /**
   * Generates and caches a whole-outfit recolored copy of a hunter sprite while
   * preserving dark espresso outlines, specular highlights, skin tones, and glowing optics.
   */
  private getHunterSprite(
    hunterId: HunterId,
    skinId: string | null,
    tintId: TintId,
  ): HTMLImageElement | HTMLCanvasElement | null {
    const spec = HUNTER_BODY_SPECS[hunterId];
    const baseImg = this.getImage(spec.spritePath);
    if (!baseImg) return null;

    const tintCfg = resolveOutfitTint(skinId, tintId);
    if (!tintCfg) return baseImg;

    const cacheKey = `${hunterId}|${skinId ?? 'std'}|${tintId}`;
    const cached = this.tintedHunterCache.get(cacheKey);
    if (cached) return cached;

    const w = baseImg.naturalWidth;
    const h = baseImg.naturalHeight;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return baseImg;

    octx.imageSmoothingEnabled = false;
    octx.drawImage(baseImg, 0, 0);
    const imgData = octx.getImageData(0, 0, w, h);
    const d = imgData.data;

    const [tr, tg, tb] = hexToRgb(tintCfg.targetHex);
    const [targetH, targetS] = rgbToHsl(tr, tg, tb);

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a < 24) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      const [ph, ps, pl] = rgbToHsl(r, g, b);

      // Protect crisp dark espresso outlines and deep crevice shadows
      if (pl < 0.13) continue;
      // Protect bright specular glints and glowing cyan/amber optics
      if (pl > 0.84) continue;
      if (ph > 0.45 && ph < 0.62 && ps > 0.45 && pl > 0.42) continue;

      // Protect warm facial skin tones in the upper head zone (y < 0.30 * h)
      const py = (i >> 2) / w;
      const isFaceZone = py < h * 0.28 && hunterId !== 'silas';
      if (isFaceZone && ph >= 0.04 && ph <= 0.11 && pl > 0.46 && pl < 0.82 && ps > 0.25 && ps < 0.72) {
        continue;
      }

      if (tintCfg.desaturate) {
        // Polished Alloy / Chrome whole-outfit treatment: cool metallic sheen with boosted contrast
        const newS = ps * 0.18;
        const newL = Math.min(0.92, pl * 1.08 + 0.03);
        const [nr, ng, nb] = hslToRgb(0.11, newS, newL);
        d[i] = Math.round(r + (nr - r) * tintCfg.strength);
        d[i + 1] = Math.round(g + (ng - g) * tintCfg.strength);
        d[i + 2] = Math.round(b + (nb - b) * tintCfg.strength);
      } else {
        // Whole-outfit hue/chroma remapping preserving original pixel luminance & volume shading
        const blendS = Math.min(0.82, ps * 0.45 + targetS * 0.55);
        const [nr, ng, nb] = hslToRgb(targetH, blendS, pl);
        const weight = ps > 0.14 ? tintCfg.strength : tintCfg.strength * 0.52;
        d[i] = Math.round(r + (nr - r) * weight);
        d[i + 1] = Math.round(g + (ng - g) * weight);
        d[i + 2] = Math.round(b + (nb - b) * weight);
      }
    }

    octx.putImageData(imgData, 0, 0);
    if (this.tintedHunterCache.size > 24) this.tintedHunterCache.clear();
    this.tintedHunterCache.set(cacheKey, off);
    return off;
  }

  private drawSkinSilhouetteBack(
    ctx: CanvasRenderingContext2D,
    silhouette: string,
    primaryHex: string,
    accentHex: string,
    time: number,
    reduced: boolean,
  ): void {
    const sway = reduced ? 0 : Math.sin(time * 4.2) * 2.2;
    ctx.save();
    if (silhouette === 'shoulder_mantle') {
      // Billowing armored mantle behind hunter's back
      ctx.fillStyle = '#1b130b';
      ctx.beginPath();
      ctx.moveTo(-14, -66);
      ctx.lineTo(-32 + sway, -24);
      ctx.lineTo(-16 + sway * 0.5, -18);
      ctx.lineTo(-6, -54);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = primaryHex;
      ctx.beginPath();
      ctx.moveTo(-13, -64);
      ctx.lineTo(-29 + sway, -26);
      ctx.lineTo(-17 + sway * 0.5, -21);
      ctx.lineTo(-8, -54);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-28 + sway, -27);
      ctx.lineTo(-17 + sway * 0.5, -22);
      ctx.stroke();
    } else if (silhouette === 'exhaust_stacks') {
      // Twin dorsal foundry / cryo exhaust stacks rising behind shoulders
      ctx.fillStyle = '#1b130b';
      ctx.fillRect(-20, -86, 7, 26);
      ctx.fillRect(-10, -89, 7, 28);
      ctx.fillStyle = primaryHex;
      ctx.fillRect(-19, -84, 5, 22);
      ctx.fillRect(-9, -87, 5, 24);
      ctx.fillStyle = accentHex;
      ctx.fillRect(-19, -85, 5, 3);
      ctx.fillRect(-9, -88, 5, 3);
      // Vent glow wisps
      const puff = reduced ? 0.5 : 0.45 + 0.45 * Math.sin(time * 6);
      ctx.globalAlpha = puff;
      ctx.fillRect(-18, -90 - (reduced ? 0 : Math.round((time * 12) % 5)), 3, 3);
      ctx.fillRect(-8, -93 - (reduced ? 0 : Math.round((time * 12 + 2) % 5)), 3, 3);
    } else if (silhouette === 'halo_rig') {
      // Floating gilded / calibration telemetry ring behind head & shoulders
      const pulse = reduced ? 0.8 : 0.65 + 0.35 * Math.sin(time * 4.5);
      ctx.strokeStyle = '#1b130b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(-2, -74, 20, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2;
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.arc(-2, -74, 20, Math.PI * 0.85, Math.PI * 2.15);
      ctx.stroke();
    } else if (silhouette === 'visor_crest') {
      // Twin dorsal sensor antennae
      ctx.strokeStyle = '#1b130b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-12, -74);
      ctx.lineTo(-18, -92);
      ctx.moveTo(-6, -76);
      ctx.lineTo(-9, -95);
      ctx.stroke();
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-12, -74);
      ctx.lineTo(-18, -92);
      ctx.moveTo(-6, -76);
      ctx.lineTo(-9, -95);
      ctx.stroke();
      ctx.fillStyle = accentHex;
      ctx.fillRect(-19, -94, 3, 3);
      ctx.fillRect(-10, -97, 3, 3);
    }
    ctx.restore();
  }

  private drawSkinSilhouetteFront(
    ctx: CanvasRenderingContext2D,
    silhouette: string,
    primaryHex: string,
    accentHex: string,
    time: number,
    reduced: boolean,
  ): void {
    const pulse = reduced ? 0.8 : 0.65 + 0.35 * Math.sin(time * 5.2);
    ctx.save();
    if (silhouette === 'shoulder_mantle') {
      // Gilded/accented shoulder pauldron plate
      ctx.fillStyle = '#1b130b';
      ctx.fillRect(-14, -67, 14, 9);
      ctx.fillStyle = primaryHex;
      ctx.fillRect(-13, -66, 12, 7);
      ctx.fillStyle = accentHex;
      ctx.fillRect(-13, -66, 12, 2);
    } else if (silhouette === 'blast_shield') {
      // Reinforced reactive shoulder shield plate
      ctx.fillStyle = '#1b130b';
      ctx.fillRect(-18, -70, 14, 22);
      ctx.fillStyle = primaryHex;
      ctx.fillRect(-17, -69, 12, 20);
      ctx.fillStyle = accentHex;
      ctx.fillRect(-16, -67, 10, 3);
      ctx.fillRect(-16, -54, 10, 2);
    } else if (silhouette === 'visor_crest') {
      // Bright tactical visor glint
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = pulse;
      ctx.fillRect(0, -77, 10, 3);
    } else if (silhouette === 'halo_rig') {
      // Glowing chest core emblem
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = pulse;
      ctx.fillRect(-3, -58, 6, 4);
    }
    ctx.restore();
  }

  public render(input: HunterRigRenderInput): HunterRigOutput {
    const { ctx, hunterId, skinId, tintId, weapon, mode, isRunning, time, recoil, reduced, rootX, rootY } = input;
    const bodySpec = HUNTER_BODY_SPECS[hunterId] ?? HUNTER_BODY_SPECS.vesper;
    const weaponType: WeaponType = weapon?.weaponType ?? 'Shotgun';
    const weaponSpec = WEAPON_SPECS[weaponType] ?? WEAPON_SPECS.Shotgun;

    // 1. Subtle idle breathing / stride bobbing & recoil lean
    const isMoving = (mode === 'roam' || mode === 'endless') && isRunning && !reduced;
    const breathWave = reduced ? 0 : Math.sin(time * 2.8);
    const strideBob = isMoving ? Math.abs(Math.sin(time * 6.8)) * 2.1 : 0;
    const idleBob = isMoving ? -strideBob : breathWave * 0.85;
    const squashY = reduced ? 1 : 1 + breathWave * 0.014 - (isMoving ? strideBob * 0.006 : 0);
    const squashX = reduced ? 1 : 1 - breathWave * 0.008 + (isMoving ? strideBob * 0.004 : 0);

    // Recoil lean-back on shot
    const leanBackAngle = mode === 'craft' ? 0 : -recoil * 0.055;
    const recoilShiftX = mode === 'craft' ? 0 : -recoil * 1.8;

    // 2. Soft anchored ground drop shadow under hunter boots (scales subtly with stride bob)
    const bobShadowScale = Math.max(0.84, 1 - Math.abs(idleBob) * 0.035);
    const shCx = rootX + recoilShiftX * 0.3;
    const shCy = rootY + 1;
    const shRx = 27 * bobShadowScale;
    const shRy = 6.2 * bobShadowScale;
    ctx.save();
    ctx.translate(shCx, shCy);
    ctx.scale(1, shRy / shRx);
    const shGrad = ctx.createRadialGradient(0, 0, shRx * 0.15, 0, 0, shRx);
    shGrad.addColorStop(0, 'rgba(8, 4, 2, 0.72)');
    shGrad.addColorStop(0.55, 'rgba(10, 6, 3, 0.44)');
    shGrad.addColorStop(1, 'rgba(10, 6, 3, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.arc(0, 0, shRx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. PIECE 1: Whole-Outfit High-Detail Pixel-Art Hunter Sprite + Skin Silhouette Accents
    const hunterImg = this.getHunterSprite(hunterId, skinId, tintId);
    const skinDef = skinId ? COSMETIC_SKINS.find((s) => s.id === skinId) : undefined;
    const drawSize = bodySpec.drawSize;
    const drawOffX = -bodySpec.feetX * drawSize;
    const drawOffY = -bodySpec.feetY * drawSize;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(rootX + recoilShiftX), Math.round(rootY + idleBob));
    ctx.rotate(leanBackAngle);
    ctx.scale(squashX, squashY);

    if (skinDef && !skinDef.isStandard && skinDef.silhouette && skinDef.silhouette !== 'none') {
      this.drawSkinSilhouetteBack(ctx, skinDef.silhouette, skinDef.primaryHex, skinDef.accentHex, time, reduced);
    }

    if (hunterImg) {
      ctx.drawImage(hunterImg, drawOffX, drawOffY, drawSize, drawSize);
    }

    if (skinDef && !skinDef.isStandard && skinDef.silhouette && skinDef.silhouette !== 'none') {
      this.drawSkinSilhouetteFront(ctx, skinDef.silhouette, skinDef.primaryHex, skinDef.accentHex, time, reduced);
    }
    ctx.restore();

    // Compute world-space grip anchor matching the hunter's hands after breathing + lean
    const localGripX = (bodySpec.gripX - bodySpec.feetX) * drawSize * squashX;
    const localGripY = (bodySpec.gripY - bodySpec.feetY) * drawSize * squashY + bodySpec.aimOffsetY;
    const cosL = Math.cos(leanBackAngle);
    const sinL = Math.sin(leanBackAngle);
    const handWorldX = rootX + recoilShiftX + localGripX * cosL - localGripY * sinL;
    const handWorldY = rootY + idleBob + localGripX * sinL + localGripY * cosL;

    // 4. PIECE 2: High-Detail Equipped Weapon (or Forge Hammer in Craft Mode)
    let hammerStrikePulse = 0;
    let weaponAngle: number;
    let barrelTip: Vec2 = { x: handWorldX + 38, y: handWorldY - 4 };
    let breech: Vec2 = { x: handWorldX + 12, y: handWorldY - 4 };

    if (mode === 'craft') {
      const hammerImg = this.getImage(HAMMER_SPEC.spritePath);
      const speed = isRunning ? 3.8 : 0.7;
      const rawPhase = reduced ? 0.35 : (time * speed) % (Math.PI * 2);
      const cycle = Math.floor((time * speed) / (Math.PI * 2));
      const swingSin = Math.sin(rawPhase);
      if (isRunning && !reduced && swingSin > 0.88 && cycle !== this.lastHammerCycle) {
        this.lastHammerCycle = cycle;
        hammerStrikePulse = 1;
      }
      weaponAngle = isRunning ? -0.95 + Math.pow(Math.max(0, swingSin), 1.8) * 1.38 : -0.35;

      const scale = HAMMER_SPEC.targetWidth / HAMMER_SPEC.cropW;
      const drawW = Math.round(HAMMER_SPEC.cropW * scale);
      const drawH = Math.round(HAMMER_SPEC.cropH * scale);
      const pivX = HAMMER_SPEC.gripX * scale;
      const pivY = HAMMER_SPEC.gripY * scale;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(handWorldX + 2), Math.round(handWorldY - 2));
      ctx.rotate(weaponAngle);
      if (hammerImg) {
        ctx.drawImage(
          hammerImg,
          HAMMER_SPEC.cropX,
          HAMMER_SPEC.cropY,
          HAMMER_SPEC.cropW,
          HAMMER_SPEC.cropH,
          -pivX,
          -pivY,
          drawW,
          drawH,
        );
      }
      ctx.restore();
    } else {
      const weaponCanvas = getWeaponSpriteCanvas(weaponType, weapon);
      const scale = weaponSpec.targetWidth / weaponSpec.cropW;
      const drawW = Math.round(weaponSpec.cropW * scale);
      const drawH = Math.round(weaponSpec.cropH * scale);

      // Subtle aiming sway + snappy recoil kick & muzzle rise
      const aimSway = reduced ? 0 : Math.sin(time * 2.2) * 0.018;
      weaponAngle = aimSway - recoil * weaponSpec.recoilPitch;
      const kickX = -recoil * weaponSpec.recoilKick;
      const kickY = -recoil * (weaponSpec.recoilKick * 0.25);

      const anchorX = handWorldX + kickX;
      const anchorY = handWorldY + kickY;
      const pivX = weaponSpec.gripX * scale;
      const pivY = weaponSpec.gripY * scale;

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(anchorX, anchorY);
      ctx.rotate(weaponAngle);

      if (weaponCanvas) {
        ctx.drawImage(weaponCanvas, -pivX, -pivY, drawW, drawH);
      }

      // Crisp elemental energy pulse & rarity sheen along the weapon's conduit
      const el = weapon?.element ?? 'kinetic';
      const elCol = ELEMENT_COLORS[el] ?? ELEMENT_COLORS.kinetic;
      const condX = weaponSpec.conduitX * scale - pivX;
      const condY = weaponSpec.conduitY * scale - pivY;

      if (el !== 'kinetic') {
        const pulse = reduced ? 0.65 : 0.45 + 0.55 * Math.sin(time * 7.5);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = elCol.glow;
        ctx.globalAlpha = 0.28 + pulse * 0.24;
        ctx.beginPath();
        ctx.arc(condX, condY, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = elCol.core;
        ctx.globalAlpha = 0.65 + pulse * 0.3;
        ctx.fillRect(Math.round(condX - 2), Math.round(condY - 1), 4, 2);
        ctx.restore();
      }

      const rarityGlint = weapon ? RARITY_GLINT[weapon.rarity] : null;
      if (rarityGlint && !reduced) {
        const glintPhase = (time * 1.3) % 3.2;
        if (glintPhase < 0.7) {
          const t = glintPhase / 0.7;
          const gx = -pivX + drawW * (0.18 + t * 0.68);
          const gy = -pivY + drawH * 0.36;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = rarityGlint;
          ctx.globalAlpha = Math.sin(t * Math.PI) * 0.75;
          ctx.fillRect(Math.round(gx - 2), Math.round(gy), 5, 1);
          ctx.fillRect(Math.round(gx), Math.round(gy - 2), 1, 5);
          ctx.restore();
        }
      }

      ctx.restore();

      // Transform barrel tip & breech from weapon-local space to exact stage world coordinates
      const cosW = Math.cos(weaponAngle);
      const sinW = Math.sin(weaponAngle);
      const bdx = weaponSpec.barrelX * scale - pivX;
      const bdy = weaponSpec.barrelY * scale - pivY;
      barrelTip = {
        x: anchorX + bdx * cosW - bdy * sinW,
        y: anchorY + bdx * sinW + bdy * cosW,
      };
      const ex = weaponSpec.breechX * scale - pivX;
      const ey = weaponSpec.breechY * scale - pivY;
      breech = {
        x: anchorX + ex * cosW - ey * sinW,
        y: anchorY + ex * sinW + ey * cosW,
      };
    }

    return {
      barrelTip,
      breech,
      weaponAngle,
      center: { x: rootX, y: rootY - 47 },
      hammerStrikePulse,
    };
  }
}

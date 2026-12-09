// Interactive Close-Up Weapon Showcase & Tailored Weapon-Type Animation Renderer.
// Uses the exact same high-detail pixel-art weapon renderer (weaponRenderer.ts) as the live stage.

import type { ElementType, GameState, GearItem, Rarity, WeaponType } from '../types';
import {
  ELEMENT_COLORS,
  getWeaponSpriteCanvas,
  RARITY_GLINT,
  WEAPON_SPECS,
} from './weaponRenderer';

interface ShowcaseParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'ember' | 'spark' | 'smoke' | 'droplet' | 'crystal' | 'voidOrb' | 'casing';
  rot?: number;
  vrot?: number;
}

interface ShowcaseRing {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  core: string;
  life: number;
  maxLife: number;
  lineWidth: number;
}

interface ShowcaseTracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  core: string;
  width: number;
  life: number;
  maxLife: number;
}

interface CanvasAnimState {
  itemId: string;
  time: number;
  burstTimer: number;
  burstPhase: number;
  recoil: number;
  flash: number;
  pumpProgress: number;
  chargeGlow: number;
  autoPulseCd: number;
  burstQueue: number;
  burstQueueCd: number;
  ambientCd: number;
  particles: ShowcaseParticle[];
  rings: ShowcaseRing[];
  tracers: ShowcaseTracer[];
}

const RARITY_AURA: Record<Rarity, string> = {
  common: '#9a8a6e',
  uncommon: '#57d93d',
  rare: '#57b6ff',
  epic: '#f07df2',
  legendary: '#ffd21f',
};

export function getWeaponShowcaseTag(weaponType: WeaponType): string {
  switch (weaponType) {
    case 'Shotgun':
      return 'PUMP & SPREAD PULSE';
    case 'Launcher':
      return 'EXHAUST & COIL GLOW';
    case 'Beam':
      return 'OPTIC & CONDUIT CHARGE';
    case 'Sniper':
      return 'OPTIC & RAIL CHARGE';
    case 'Pistol':
      return 'SLIDE & CHAMBER SHIMMER';
    case 'SMG':
      return 'BOLT & BURST SHIMMER';
    default:
      return 'CONDUIT PULSE';
  }
}

function resolveItemById(state: GameState, itemId: string): GearItem | undefined {
  const inInv = state.inventory.find((i) => i.id === itemId);
  if (inInv) return inInv;
  const inDrops = state.recentDrops.find((i) => i.id === itemId);
  if (inDrops) return inDrops;
  const inMuseum = state.social.glitchMuseum.find((i) => i.id === itemId);
  if (inMuseum) return inMuseum;
  for (const l of state.market.listings) {
    if (l.gearData && l.gearData.id === itemId) return l.gearData;
  }
  for (const s of state.social.crew.stash) {
    if (s.item.id === itemId) return s.item;
  }
  return undefined;
}

class WeaponShowcaseController {
  private states = new WeakMap<HTMLCanvasElement, CanvasAnimState>();

  private getOrCreateState(canvas: HTMLCanvasElement, itemId: string): CanvasAnimState {
    let st = this.states.get(canvas);
    if (!st || st.itemId !== itemId) {
      st = {
        itemId,
        time: 0,
        burstTimer: 0,
        burstPhase: 0,
        recoil: 0,
        flash: 0,
        pumpProgress: 0,
        chargeGlow: 0.35,
        autoPulseCd: 0.32, // Auto-showcase pulse shortly after opening
        burstQueue: 0,
        burstQueueCd: 0,
        ambientCd: 0,
        particles: [],
        rings: [],
        tracers: [],
      };
      this.states.set(canvas, st);
    }
    return st;
  }

  public triggerBurst(itemId?: string): void {
    if (typeof document === 'undefined') return;
    const selector = itemId
      ? `canvas[data-showcase-item="${CSS.escape(itemId)}"]`
      : 'canvas[data-showcase-item]';
    const canvases = document.querySelectorAll<HTMLCanvasElement>(selector);
    canvases.forEach((canvas) => {
      const id = canvas.dataset.showcaseItem;
      if (!id) return;
      const st = this.getOrCreateState(canvas, id);
      st.autoPulseCd = 3.8;
      st.burstQueue = Math.max(st.burstQueue, 1);
      st.burstQueueCd = 0;
    });
  }

  public renderTick(dt: number, state: GameState): void {
    if (typeof document === 'undefined') return;
    const canvases = document.querySelectorAll<HTMLCanvasElement>('canvas[data-showcase-item]');
    if (canvases.length === 0) return;

    const reduced = Boolean(state.settings.reducedMotion);
    canvases.forEach((canvas) => {
      const itemId = canvas.dataset.showcaseItem;
      if (!itemId) return;
      const item = resolveItemById(state, itemId);
      if (!item) return;
      this.renderCanvas(canvas, item, dt, reduced);
    });
  }

  private fireWeaponBurst(
    st: CanvasAnimState,
    item: GearItem,
    barrelX: number,
    barrelY: number,
    breechX: number,
    breechY: number,
    conduitX: number,
    conduitY: number,
    rearX: number,
    rearY: number,
    w: number,
  ): void {
    const weaponType: WeaponType = item.weaponType ?? 'Shotgun';
    const el: ElementType = item.element ?? 'kinetic';
    const elCol = ELEMENT_COLORS[el] ?? ELEMENT_COLORS.kinetic;
    const secCol = item.secondaryElement ? ELEMENT_COLORS[item.secondaryElement] : elCol;

    if (weaponType === 'Shotgun') {
      st.recoil = 1.0;
      st.flash = 0.24;
      st.pumpProgress = 1.0;
      st.chargeGlow = 1.0;
      // 5-pellet elemental spread flash
      for (let p = -2; p <= 2; p++) {
        const ang = p * 0.14 + (Math.random() - 0.5) * 0.04;
        const len = 58 + Math.random() * 28;
        st.tracers.push({
          x1: barrelX,
          y1: barrelY,
          x2: Math.min(w - 6, barrelX + Math.cos(ang) * len),
          y2: barrelY + Math.sin(ang) * len,
          color: p % 2 === 0 ? elCol.glow : secCol.glow,
          core: elCol.core,
          width: p === 0 ? 3.2 : 2.1,
          life: 0.16,
          maxLife: 0.16,
        });
      }
      st.rings.push({
        x: barrelX + 4,
        y: barrelY,
        r: 4,
        maxR: 28,
        color: elCol.glow,
        core: elCol.core,
        life: 0.24,
        maxLife: 0.24,
        lineWidth: 2.6,
      });
      // Eject brass shell casing from breech
      st.particles.push({
        x: breechX,
        y: breechY,
        vx: -28 - Math.random() * 22,
        vy: -76 - Math.random() * 25,
        size: 3.5,
        color: '#e8b954',
        alpha: 1,
        life: 0.75,
        maxLife: 0.75,
        kind: 'casing',
        rot: Math.random() * Math.PI,
        vrot: 14,
      });
      for (let i = 0; i < 12; i++) {
        const ang = (Math.random() - 0.5) * 0.85;
        const spd = 95 + Math.random() * 115;
        st.particles.push({
          x: barrelX,
          y: barrelY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.2 + Math.random() * 1.6,
          color: i % 3 === 0 ? elCol.core : elCol.glow,
          alpha: 1,
          life: 0.28 + Math.random() * 0.16,
          maxLife: 0.44,
          kind: 'spark',
        });
      }
    } else if (weaponType === 'Launcher') {
      st.recoil = 1.25;
      st.flash = 0.32;
      st.chargeGlow = 1.0;
      // Heavy mortar blast cone + shockwave
      st.rings.push({
        x: barrelX + 8,
        y: barrelY,
        r: 6,
        maxR: 42,
        color: elCol.glow,
        core: elCol.core,
        life: 0.34,
        maxLife: 0.34,
        lineWidth: 3.5,
      });
      st.tracers.push({
        x1: barrelX,
        y1: barrelY,
        x2: Math.min(w - 4, barrelX + 74),
        y2: barrelY,
        color: elCol.glow,
        core: elCol.core,
        width: 8.5,
        life: 0.22,
        maxLife: 0.22,
      });
      // Rear exhaust back-blast & kiln smoke clouds
      for (let i = 0; i < 10; i++) {
        st.particles.push({
          x: rearX + (Math.random() - 0.5) * 6,
          y: rearY + (Math.random() - 0.5) * 8,
          vx: -48 - Math.random() * 68,
          vy: (Math.random() - 0.5) * 38 - 10,
          size: 4.5 + Math.random() * 4.5,
          color: i % 3 === 0 ? elCol.glow : '#8c7258',
          alpha: 0.72,
          life: 0.48 + Math.random() * 0.26,
          maxLife: 0.74,
          kind: 'smoke',
        });
      }
      for (let i = 0; i < 14; i++) {
        const ang = (Math.random() - 0.5) * 0.7;
        const spd = 80 + Math.random() * 120;
        st.particles.push({
          x: barrelX,
          y: barrelY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.8 + Math.random() * 2,
          color: i % 2 === 0 ? elCol.core : secCol.glow,
          alpha: 1,
          life: 0.35 + Math.random() * 0.18,
          maxLife: 0.53,
          kind: 'ember',
        });
      }
    } else if (weaponType === 'Beam') {
      st.recoil = 0.38;
      st.flash = 0.42;
      st.chargeGlow = 1.0;
      // Coherent high-energy beam + conduit surge rings
      st.tracers.push({
        x1: barrelX,
        y1: barrelY,
        x2: w - 4,
        y2: barrelY,
        color: elCol.glow,
        core: elCol.core,
        width: 7.2,
        life: 0.36,
        maxLife: 0.36,
      });
      st.rings.push({
        x: conduitX,
        y: conduitY,
        r: 4,
        maxR: 26,
        color: secCol.glow,
        core: '#ffffff',
        life: 0.3,
        maxLife: 0.3,
        lineWidth: 2.2,
      });
      st.rings.push({
        x: barrelX,
        y: barrelY,
        r: 3,
        maxR: 22,
        color: elCol.glow,
        core: elCol.core,
        life: 0.26,
        maxLife: 0.26,
        lineWidth: 2.0,
      });
      for (let i = 0; i < 10; i++) {
        st.particles.push({
          x: barrelX + Math.random() * 38,
          y: barrelY + (Math.random() - 0.5) * 8,
          vx: 30 + Math.random() * 75,
          vy: (Math.random() - 0.5) * 44,
          size: 2.0 + Math.random() * 1.5,
          color: i % 2 === 0 ? elCol.core : secCol.glow,
          alpha: 1,
          life: 0.28 + Math.random() * 0.18,
          maxLife: 0.46,
          kind: 'spark',
        });
      }
    } else if (weaponType === 'Sniper') {
      st.recoil = 1.05;
      st.flash = 0.26;
      st.chargeGlow = 1.0;
      // Hyper-velocity railgun streak + twin bore shock rings
      st.tracers.push({
        x1: barrelX,
        y1: barrelY,
        x2: w - 4,
        y2: barrelY,
        color: elCol.glow,
        core: '#ffffff',
        width: 4.0,
        life: 0.24,
        maxLife: 0.24,
      });
      st.rings.push({
        x: barrelX + 10,
        y: barrelY,
        r: 3,
        maxR: 20,
        color: elCol.glow,
        core: '#ffffff',
        life: 0.22,
        maxLife: 0.22,
        lineWidth: 2.2,
      });
      st.particles.push({
        x: breechX,
        y: breechY,
        vx: -24 - Math.random() * 18,
        vy: -72 - Math.random() * 20,
        size: 3.2,
        color: '#e8b954',
        alpha: 1,
        life: 0.72,
        maxLife: 0.72,
        kind: 'casing',
        rot: Math.random() * Math.PI,
        vrot: 16,
      });
      for (let i = 0; i < 8; i++) {
        st.particles.push({
          x: barrelX,
          y: barrelY,
          vx: 110 + Math.random() * 90,
          vy: (Math.random() - 0.5) * 28,
          size: 2.1,
          color: i % 2 === 0 ? '#ffffff' : elCol.glow,
          alpha: 1,
          life: 0.22 + Math.random() * 0.14,
          maxLife: 0.36,
          kind: 'spark',
        });
      }
    } else if (weaponType === 'SMG') {
      st.recoil = 0.62;
      st.flash = 0.15;
      st.pumpProgress = 0.75; // Slide/bolt kick shimmer
      st.chargeGlow = 0.9;
      for (let s = 0; s < 2; s++) {
        st.tracers.push({
          x1: barrelX,
          y1: barrelY + (s === 0 ? -2 : 2),
          x2: Math.min(w - 6, barrelX + 66 + Math.random() * 18),
          y2: barrelY + (Math.random() - 0.5) * 14,
          color: elCol.glow,
          core: elCol.core,
          width: 2.2,
          life: 0.12,
          maxLife: 0.12,
        });
      }
      st.particles.push({
        x: breechX,
        y: breechY,
        vx: -26 - Math.random() * 26,
        vy: -68 - Math.random() * 26,
        size: 2.8,
        color: '#e8b954',
        alpha: 1,
        life: 0.62,
        maxLife: 0.62,
        kind: 'casing',
        rot: Math.random() * Math.PI,
        vrot: 18,
      });
      for (let i = 0; i < 6; i++) {
        st.particles.push({
          x: barrelX,
          y: barrelY,
          vx: 90 + Math.random() * 95,
          vy: (Math.random() - 0.5) * 44,
          size: 1.9,
          color: i % 2 === 0 ? elCol.core : elCol.glow,
          alpha: 1,
          life: 0.18 + Math.random() * 0.12,
          maxLife: 0.3,
          kind: 'spark',
        });
      }
    } else {
      // Pistol: crisp slide kick + muzzle flip + chamber shimmer
      st.recoil = 0.78;
      st.flash = 0.18;
      st.pumpProgress = 0.9;
      st.chargeGlow = 0.92;
      st.tracers.push({
        x1: barrelX,
        y1: barrelY,
        x2: Math.min(w - 6, barrelX + 68),
        y2: barrelY + (Math.random() - 0.5) * 8,
        color: elCol.glow,
        core: elCol.core,
        width: 2.6,
        life: 0.14,
        maxLife: 0.14,
      });
      st.rings.push({
        x: barrelX + 2,
        y: barrelY,
        r: 3,
        maxR: 18,
        color: elCol.glow,
        core: elCol.core,
        life: 0.18,
        maxLife: 0.18,
        lineWidth: 2.0,
      });
      st.particles.push({
        x: breechX,
        y: breechY,
        vx: -22 - Math.random() * 18,
        vy: -66 - Math.random() * 22,
        size: 2.8,
        color: '#e8b954',
        alpha: 1,
        life: 0.65,
        maxLife: 0.65,
        kind: 'casing',
        rot: Math.random() * Math.PI,
        vrot: 15,
      });
      for (let i = 0; i < 7; i++) {
        st.particles.push({
          x: barrelX,
          y: barrelY,
          vx: 85 + Math.random() * 90,
          vy: (Math.random() - 0.5) * 40,
          size: 2.0,
          color: i % 2 === 0 ? elCol.core : elCol.glow,
          alpha: 1,
          life: 0.2 + Math.random() * 0.14,
          maxLife: 0.34,
          kind: 'spark',
        });
      }
    }
  }

  private spawnAmbientElementParticle(
    st: CanvasAnimState,
    el: ElementType,
    cx: number,
    cy: number,
    drawW: number,
    drawH: number,
  ): void {
    const col = ELEMENT_COLORS[el] ?? ELEMENT_COLORS.kinetic;
    if (st.particles.length > 48) return;

    if (el === 'fire') {
      st.particles.push({
        x: cx + (Math.random() - 0.5) * drawW * 0.6,
        y: cy + (Math.random() - 0.5) * drawH * 0.4,
        vx: (Math.random() - 0.5) * 14,
        vy: -18 - Math.random() * 24,
        size: 1.8 + Math.random() * 1.6,
        color: Math.random() < 0.35 ? col.core : col.glow,
        alpha: 0.9,
        life: 0.65 + Math.random() * 0.4,
        maxLife: 1.05,
        kind: 'ember',
      });
    } else if (el === 'corrosive') {
      st.particles.push({
        x: cx + (Math.random() - 0.4) * drawW * 0.55,
        y: cy + drawH * 0.15,
        vx: (Math.random() - 0.5) * 8,
        vy: 16 + Math.random() * 20,
        size: 2.0 + Math.random() * 1.4,
        color: Math.random() < 0.3 ? col.core : col.glow,
        alpha: 0.85,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        kind: 'droplet',
      });
    } else if (el === 'cryo') {
      st.particles.push({
        x: cx + (Math.random() - 0.5) * drawW * 0.65,
        y: cy + (Math.random() - 0.5) * drawH * 0.55,
        vx: (Math.random() - 0.5) * 10,
        vy: -8 + Math.random() * 16,
        size: 2.2 + Math.random() * 1.4,
        color: Math.random() < 0.45 ? '#ffffff' : col.glow,
        alpha: 0.85,
        life: 0.75 + Math.random() * 0.45,
        maxLife: 1.2,
        kind: 'crystal',
      });
    } else if (el === 'void') {
      const ang = Math.random() * Math.PI * 2;
      const dist = 22 + Math.random() * 24;
      st.particles.push({
        x: cx + Math.cos(ang) * dist,
        y: cy + Math.sin(ang) * (dist * 0.55),
        vx: -Math.cos(ang) * 20,
        vy: -Math.sin(ang) * 12,
        size: 2.0 + Math.random() * 1.5,
        color: Math.random() < 0.35 ? col.core : col.glow,
        alpha: 0.9,
        life: 0.6 + Math.random() * 0.35,
        maxLife: 0.95,
        kind: 'voidOrb',
      });
    } else if (el === 'shock') {
      st.particles.push({
        x: cx + (Math.random() - 0.5) * drawW * 0.5,
        y: cy + (Math.random() - 0.5) * drawH * 0.4,
        vx: (Math.random() - 0.5) * 48,
        vy: (Math.random() - 0.5) * 48,
        size: 1.8 + Math.random() * 1.2,
        color: Math.random() < 0.5 ? '#ffffff' : col.glow,
        alpha: 0.95,
        life: 0.2 + Math.random() * 0.16,
        maxLife: 0.36,
        kind: 'spark',
      });
    } else {
      // Kinetic warm metallic glint motes
      st.particles.push({
        x: cx + (Math.random() - 0.5) * drawW * 0.6,
        y: cy + (Math.random() - 0.5) * drawH * 0.45,
        vx: (Math.random() - 0.5) * 12,
        vy: -10 - Math.random() * 14,
        size: 1.5 + Math.random() * 1.1,
        color: Math.random() < 0.4 ? '#fff5d1' : '#ffa01f',
        alpha: 0.65,
        life: 0.55 + Math.random() * 0.35,
        maxLife: 0.9,
        kind: 'ember',
      });
    }
  }

  private renderCanvas(
    canvas: HTMLCanvasElement,
    item: GearItem,
    dt: number,
    reduced: boolean,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const st = this.getOrCreateState(canvas, item.id);
    const weaponType: WeaponType = item.weaponType ?? 'Shotgun';
    const spec = WEAPON_SPECS[weaponType] ?? WEAPON_SPECS.Shotgun;
    const el: ElementType = item.element ?? 'kinetic';
    const elCol = ELEMENT_COLORS[el] ?? ELEMENT_COLORS.kinetic;
    const secCol = item.secondaryElement ? ELEMENT_COLORS[item.secondaryElement] : null;
    const rarityHex = RARITY_AURA[item.rarity] ?? RARITY_AURA.common;

    if (!reduced) {
      st.time += dt;
      st.recoil = Math.max(0, st.recoil - dt * (weaponType === 'Launcher' ? 2.6 : 4.2));
      st.flash = Math.max(0, st.flash - dt);
      st.pumpProgress = Math.max(0, st.pumpProgress - dt * 2.4);
      st.chargeGlow = Math.max(0.32, st.chargeGlow - dt * 1.1);
      st.autoPulseCd -= dt;
      if (st.autoPulseCd <= 0) {
        st.autoPulseCd = 3.6;
        st.burstQueue = weaponType === 'SMG' ? 3 : weaponType === 'Pistol' ? 2 : 1;
        st.burstQueueCd = 0;
      }
    }

    // 1. Industrial Blueprint / Workbench Backdrop
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#140e08';
    ctx.fillRect(0, 0, w, h);

    // Subtle workbench grid
    ctx.strokeStyle = 'rgba(255, 198, 120, 0.055)';
    ctx.lineWidth = 1;
    const gridStep = 16;
    ctx.beginPath();
    for (let gx = 0.5; gx < w; gx += gridStep) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    for (let gy = 0.5; gy < h; gy += gridStep) {
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    ctx.stroke();

    // Rarity + Element radial showcase aura
    const auraPulse = reduced ? 0.28 : 0.24 + 0.08 * Math.sin(st.time * 2.8) + st.flash * 0.35;
    const bgGrad = ctx.createRadialGradient(w * 0.46, h * 0.52, 6, w * 0.46, h * 0.52, w * 0.48);
    bgGrad.addColorStop(0, rarityHex);
    bgGrad.addColorStop(0.55, elCol.glow);
    bgGrad.addColorStop(1, 'rgba(20, 14, 8, 0)');
    ctx.save();
    ctx.globalAlpha = Math.min(0.45, auraPulse);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // 2. Compute Crisp Pixel-Art Scale & Weapon Placement
    const maxW = w * 0.68;
    const maxH = h * 0.68;
    const scale = Math.min(maxW / spec.cropW, maxH / spec.cropH);
    const drawW = Math.round(spec.cropW * scale);
    const drawH = Math.round(spec.cropH * scale);

    const floatY = reduced ? 0 : Math.sin(st.time * 2.3) * 2.4;
    const kickX = -st.recoil * (weaponType === 'Launcher' ? 14 : weaponType === 'Shotgun' ? 11 : 7.5);
    const kickY = -st.recoil * 2.8;
    const pitch = (reduced ? 0 : Math.sin(st.time * 1.5) * 0.015) - st.recoil * spec.recoilPitch * 0.85;

    const centerX = Math.round(w * 0.44 + kickX);
    const centerY = Math.round(h * 0.53 + floatY + kickY);
    const topLeftX = -Math.round(drawW / 2);
    const topLeftY = -Math.round(drawH / 2);

    // Key anchor points in showcase canvas coordinates
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const toWorld = (lx: number, ly: number) => ({
      x: centerX + lx * cosP - ly * sinP,
      y: centerY + lx * sinP + ly * cosP,
    });

    const barrelWorld = toWorld(topLeftX + spec.barrelX * scale, topLeftY + spec.barrelY * scale);
    const breechWorld = toWorld(topLeftX + spec.breechX * scale, topLeftY + spec.breechY * scale);
    const conduitWorld = toWorld(topLeftX + spec.conduitX * scale, topLeftY + spec.conduitY * scale);
    const rearWorld = toWorld(topLeftX + 6, topLeftY + drawH * 0.46);

    // Process queued burst shots (enables SMG 3-round burst & Pistol double-tap!)
    if (!reduced && st.burstQueue > 0) {
      st.burstQueueCd -= dt;
      if (st.burstQueueCd <= 0) {
        this.fireWeaponBurst(
          st,
          item,
          barrelWorld.x,
          barrelWorld.y,
          breechWorld.x,
          breechWorld.y,
          conduitWorld.x,
          conduitWorld.y,
          rearWorld.x,
          rearWorld.y,
          w,
        );
        st.burstQueue -= 1;
        st.burstQueueCd = weaponType === 'SMG' ? 0.11 : 0.16;
      }
    }

    // Spawn ambient elemental particles
    if (!reduced) {
      st.ambientCd -= dt;
      if (st.ambientCd <= 0) {
        st.ambientCd = el === 'shock' ? 0.09 : 0.14;
        this.spawnAmbientElementParticle(st, el, conduitWorld.x, conduitWorld.y, drawW, drawH);
      }
    }

    // Subtle ground pedestal shadow under weapon
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(w * 0.44, h * 0.87, drawW * 0.42, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3. Draw High-Detail Pixel-Art Weapon Sprite (exact same canvas as live stage!)
    const weaponCanvas = getWeaponSpriteCanvas(weaponType, item);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(centerX, centerY);
    ctx.rotate(pitch);

    // Weapon-specific behind-weapon effects (Sniper laser sightline, Launcher rear vent glow)
    if (weaponType === 'Sniper') {
      const opticX = topLeftX + drawW * 0.56;
      const opticY = topLeftY + drawH * 0.18;
      const laserAlpha = reduced ? 0.35 : 0.25 + 0.22 * Math.sin(st.time * 6.5) + st.flash * 0.45;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = elCol.glow;
      ctx.globalAlpha = Math.min(0.85, laserAlpha);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(opticX, opticY);
      ctx.lineTo(w * 0.72, opticY);
      ctx.stroke();
      // Optic lens pulse
      ctx.fillStyle = elCol.core;
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(st.time * 5.2);
      ctx.beginPath();
      ctx.arc(opticX, opticY, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (weaponCanvas) {
      ctx.drawImage(weaponCanvas, topLeftX, topLeftY, drawW, drawH);
    }

    // 4. Weapon-Type-Specific Surface Overlays (in weapon-local space)
    const condLx = topLeftX + spec.conduitX * scale;
    const condLy = topLeftY + spec.conduitY * scale;

    // Elemental conduit pulse glow
    const condPulse = reduced ? 0.6 : 0.45 + 0.55 * Math.sin(st.time * 6.4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const condRad = (weaponType === 'Beam' || weaponType === 'Launcher' ? 22 : 16) * (0.85 + st.chargeGlow * 0.35);
    const cGrad = ctx.createRadialGradient(condLx, condLy, 2, condLx, condLy, condRad);
    cGrad.addColorStop(0, elCol.core);
    cGrad.addColorStop(0.42, elCol.glow);
    cGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = el === 'kinetic' ? 0.26 + st.flash * 0.4 : 0.42 + condPulse * 0.32;
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.arc(condLx, condLy, condRad, 0, Math.PI * 2);
    ctx.fill();

    // Dual-elemental secondary conduit glow along barrel
    if (secCol) {
      const sLx = topLeftX + (spec.conduitX + spec.barrelX) * 0.5 * scale;
      const sLy = topLeftY + (spec.conduitY + spec.barrelY) * 0.5 * scale;
      const sGrad = ctx.createRadialGradient(sLx, sLy, 1, sLx, sLy, 14);
      sGrad.addColorStop(0, secCol.core);
      sGrad.addColorStop(0.45, secCol.glow);
      sGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.4 + condPulse * 0.28;
      ctx.fillStyle = sGrad;
      ctx.beginPath();
      ctx.arc(sLx, sLy, 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shotgun: Pump-action shockwave pulse gliding along under-barrel
    if (weaponType === 'Shotgun' && st.pumpProgress > 0.02) {
      const px = topLeftX + drawW * (0.46 + (1 - st.pumpProgress) * 0.34);
      const py = topLeftY + drawH * 0.62;
      ctx.fillStyle = elCol.core;
      ctx.globalAlpha = st.pumpProgress * 0.78;
      ctx.fillRect(Math.round(px - 8), Math.round(py - 2), 16, 4);
      ctx.fillStyle = elCol.glow;
      ctx.globalAlpha = st.pumpProgress * 0.5;
      ctx.fillRect(Math.round(px - 14), Math.round(py - 4), 28, 8);
    }

    // Launcher: Pulsing coil/exhaust glow along rear nozzle & pressure drum
    if (weaponType === 'Launcher') {
      const exhaustPulse = reduced ? 0.5 : 0.4 + 0.6 * Math.abs(Math.sin(st.time * 4.5));
      const exX = topLeftX + drawW * 0.1;
      const exY = topLeftY + drawH * 0.44;
      const eGrad = ctx.createRadialGradient(exX, exY, 2, exX, exY, 18);
      eGrad.addColorStop(0, elCol.core);
      eGrad.addColorStop(0.45, elCol.glow);
      eGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.3 + exhaustPulse * 0.38 + st.flash * 0.45;
      ctx.fillStyle = eGrad;
      ctx.beginPath();
      ctx.arc(exX, exY, 18, 0, Math.PI * 2);
      ctx.fill();
    }

    // Beam: Harmonic energy charge rings sweeping into emitter prongs
    if (weaponType === 'Beam' && !reduced) {
      const ringT = (st.time * 1.8) % 1;
      const rx = topLeftX + drawW * (0.45 + ringT * 0.48);
      const ry = topLeftY + drawH * 0.43;
      ctx.strokeStyle = elCol.glow;
      ctx.globalAlpha = Math.sin(ringT * Math.PI) * 0.75;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 4, 11, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pistol / SMG: Metallic slide & chamber specular shimmer sweep
    if ((weaponType === 'Pistol' || weaponType === 'SMG') && !reduced) {
      const shimmerPhase = st.pumpProgress > 0.05 ? 1 - st.pumpProgress : (st.time * 0.9) % 2.2;
      if (shimmerPhase < 1.0) {
        const sx = topLeftX + drawW * (0.18 + shimmerPhase * 0.66);
        const sy = topLeftY + drawH * 0.28;
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = Math.sin(shimmerPhase * Math.PI) * (st.pumpProgress > 0.05 ? 0.72 : 0.42);
        ctx.fillRect(Math.round(sx - 6), Math.round(sy - 2), 12, 3);
      }
    }

    // Shock jagged micro-arcs around conduit
    if (el === 'shock' && !reduced) {
      ctx.strokeStyle = '#e6fbff';
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(st.time * 24);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(condLx - 9, condLy - 4);
      ctx.lineTo(condLx - 2, condLy + (Math.sin(st.time * 38) > 0 ? -7 : 5));
      ctx.lineTo(condLx + 5, condLy + (Math.cos(st.time * 31) > 0 ? 6 : -5));
      ctx.lineTo(condLx + 11, condLy + 2);
      ctx.stroke();
    }

    // Rarity glint sweep for Rare+
    const rGlint = RARITY_GLINT[item.rarity];
    if (rGlint && !reduced) {
      const gp = (st.time * 1.15) % 2.8;
      if (gp < 0.75) {
        const t = gp / 0.75;
        const gx = topLeftX + drawW * (0.15 + t * 0.72);
        const gy = topLeftY + drawH * 0.34;
        ctx.fillStyle = rGlint;
        ctx.globalAlpha = Math.sin(t * Math.PI) * 0.85;
        ctx.fillRect(Math.round(gx - 5), Math.round(gy), 11, 2);
        ctx.fillRect(Math.round(gx), Math.round(gy - 5), 2, 11);
      }
    }

    ctx.restore();
    ctx.restore();

    // 5. World-Space Muzzle Flash, Tracers, Shockwave Rings & Particles
    if (st.flash > 0) {
      const fRatio = Math.min(1, st.flash / 0.24);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const fRad = (weaponType === 'Launcher' ? 28 : weaponType === 'Shotgun' ? 22 : 16) * (0.6 + fRatio * 0.6);
      const fGrad = ctx.createRadialGradient(barrelWorld.x, barrelWorld.y, 1, barrelWorld.x, barrelWorld.y, fRad);
      fGrad.addColorStop(0, '#ffffff');
      fGrad.addColorStop(0.35, elCol.core);
      fGrad.addColorStop(0.7, elCol.glow);
      fGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = Math.min(1, fRatio * 0.95);
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.arc(barrelWorld.x, barrelWorld.y, fRad, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Tracers / Beams
    for (let i = st.tracers.length - 1; i >= 0; i--) {
      const tr = st.tracers[i];
      if (!reduced) tr.life -= dt;
      if (tr.life <= 0) {
        st.tracers.splice(i, 1);
        continue;
      }
      const a = Math.max(0, tr.life / tr.maxLife);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = tr.color;
      ctx.globalAlpha = a * 0.72;
      ctx.lineWidth = tr.width * (0.7 + a * 0.5);
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();

      ctx.strokeStyle = tr.core;
      ctx.globalAlpha = a;
      ctx.lineWidth = Math.max(1.2, tr.width * 0.42);
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Expanding shockwave rings
    for (let i = st.rings.length - 1; i >= 0; i--) {
      const rg = st.rings[i];
      if (!reduced) rg.life -= dt;
      if (rg.life <= 0) {
        st.rings.splice(i, 1);
        continue;
      }
      const t = 1 - rg.life / rg.maxLife;
      const rad = rg.r + (rg.maxR - rg.r) * t;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = rg.color;
      ctx.globalAlpha = (1 - t) * 0.85;
      ctx.lineWidth = rg.lineWidth * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles (sparks, embers, smoke, acid droplets, ice crystals, void orbs, brass casings)
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const pt = st.particles[i];
      if (!reduced) {
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.kind === 'casing') {
          pt.vy += 260 * dt;
          pt.rot = (pt.rot ?? 0) + (pt.vrot ?? 10) * dt;
        } else if (pt.kind === 'droplet') {
          pt.vy += 60 * dt;
        } else if (pt.kind === 'smoke') {
          pt.size += 8 * dt;
          pt.vx *= 0.96;
        }
      }
      if (pt.life <= 0) {
        st.particles.splice(i, 1);
        continue;
      }
      const a = Math.max(0, (pt.life / pt.maxLife) * pt.alpha);
      ctx.save();
      ctx.globalAlpha = a;
      if (pt.kind === 'casing') {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot ?? 0);
        ctx.fillStyle = '#140c06';
        ctx.fillRect(-pt.size * 0.8 - 1, -pt.size * 0.45 - 1, pt.size * 1.6 + 2, pt.size * 0.9 + 2);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-pt.size * 0.8, -pt.size * 0.45, pt.size * 1.6, pt.size * 0.9);
      } else if (pt.kind === 'smoke') {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'crystal') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = pt.color;
        ctx.translate(pt.x, pt.y);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = pt.color;
        ctx.fillRect(Math.round(pt.x - pt.size / 2), Math.round(pt.y - pt.size / 2), Math.ceil(pt.size), Math.ceil(pt.size));
      }
      ctx.restore();
    }

    // Glitch-Forged horizontal chromatic scanlines
    if (item.glitchForged) {
      ctx.save();
      ctx.fillStyle = secCol ? secCol.glow : elCol.glow;
      ctx.globalAlpha = 0.14;
      const offset = reduced ? 0 : Math.floor(st.time * 28) % 6;
      for (let sy = offset; sy < h; sy += 6) {
        ctx.fillRect(0, sy, w, 1);
      }
      ctx.restore();
    }
  }
}

export const weaponShowcase = new WeaponShowcaseController();

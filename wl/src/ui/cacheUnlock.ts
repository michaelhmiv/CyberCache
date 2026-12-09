// Multi-stage CyberCache Vault Unlock Animator (Canvas 2D + synchronized phase state).
// Renders the high-detail 16-bit industrial pixel-art CyberCache vault sprites
// (sealed & unlatched/charging) with synchronized VFX:
//   Stage 1 ('seal'):   Lock ring spin-up, 4 latch disengagement flashes, venting steam, crate rumble.
//   Stage 2 ('charge'): Unlatched cracked-lid transition, rarity-charged energy build-up
//                       (Blue Rare / Purple Epic / Blazing Gold Legendary with anticipation hold).
//   Stage 3 ('reveal'): Explosive lid-blow flash, expanding dual shockwave rings, and physics
//                       spark particles framing the high-detail revealed item.

import type { Rarity } from '../types';
import { audio } from '../audio';

export type CacheUnlockPhase = 'idle' | 'seal' | 'charge' | 'reveal';

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  sparkle: boolean;
}

interface ShockRing {
  radius: number;
  maxRadius: number;
  alpha: number;
  lineWidth: number;
  color: string;
}

interface VaultSpriteMeta {
  src: string;
  img: HTMLImageElement | null;
  loaded: boolean;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
}

const VAULT_SEALED: VaultSpriteMeta = {
  src: 'assets/sprites/cache_vault_sealed.png',
  img: null,
  loaded: false,
  cropX: 86,
  cropY: 14,
  cropW: 340,
  cropH: 238,
};

const VAULT_OPEN: VaultSpriteMeta = {
  src: 'assets/sprites/cache_vault_open.png',
  img: null,
  loaded: false,
  cropX: 82,
  cropY: 26,
  cropW: 347,
  cropH: 226,
};

function ensureVaultSpritesLoaded(): void {
  if (typeof Image === 'undefined') return;
  for (const meta of [VAULT_SEALED, VAULT_OPEN]) {
    if (meta.img) continue;
    const img = new Image();
    img.onload = () => {
      meta.loaded = true;
    };
    img.src = meta.src;
    meta.img = img;
  }
}

const RARITY_PALETTE: Record<Rarity, { core: string; glow: string; dark: string; label: string }> = {
  common: { core: '#fff5e0', glow: '#c2b096', dark: '#362717', label: 'COMMON' },
  uncommon: { core: '#d9ffcf', glow: '#57d93d', dark: '#173015', label: 'UNCOMMON' },
  rare: { core: '#d9f2ff', glow: '#57b6ff', dark: '#10263a', label: 'RARE' },
  epic: { core: '#ffe0ff', glow: '#f07df2', dark: '#2d1136', label: 'EPIC' },
  legendary: { core: '#fff9cc', glow: '#ffd21f', dark: '#3d2806', label: 'LEGENDARY' },
};

const SEAL_DURATION_SEC = 0.56;
const CHARGE_DURATION_SEC: Record<Rarity, number> = {
  common: 0.42,
  uncommon: 0.45,
  rare: 0.54,
  epic: 0.78,
  legendary: 1.24,
};

export class CacheUnlockController {
  private phase: CacheUnlockPhase = 'idle';
  private rarity: Rarity = 'rare';
  private elapsedInPhase = 0;
  private totalBurstElapsed = 0;
  private reducedMotion = false;
  private seqId = 0;
  private onPhaseChange: ((phase: CacheUnlockPhase, seqId: number) => void) | null = null;

  private particles: SparkParticle[] = [];
  private rings: ShockRing[] = [];
  private flashAlpha = 0;
  private latchPopFired = false;
  private chargeAudioFired = false;
  private idleTime = 0;

  constructor() {
    ensureVaultSpritesLoaded();
  }

  public start(
    rarity: Rarity,
    reducedMotion: boolean,
    onPhaseChange: (phase: CacheUnlockPhase, seqId: number) => void,
  ): number {
    ensureVaultSpritesLoaded();
    this.seqId += 1;
    this.rarity = rarity;
    this.reducedMotion = reducedMotion;
    this.onPhaseChange = onPhaseChange;
    this.particles = [];
    this.rings = [];
    this.elapsedInPhase = 0;
    this.totalBurstElapsed = 0;
    this.flashAlpha = 0;
    this.latchPopFired = false;
    this.chargeAudioFired = false;

    if (reducedMotion) {
      this.phase = 'reveal';
      audio.playCacheBurst(rarity);
      this.onPhaseChange('reveal', this.seqId);
      return this.seqId;
    }

    this.phase = 'seal';
    audio.playCacheSealSpin();
    return this.seqId;
  }

  public skipToReveal(): void {
    if (this.phase === 'seal' || this.phase === 'charge') {
      this.enterReveal();
    }
  }

  public stop(): void {
    this.phase = 'idle';
    this.particles = [];
    this.rings = [];
    this.onPhaseChange = null;
  }

  public isPlaying(): boolean {
    return this.phase === 'seal' || this.phase === 'charge';
  }

  public getPhase(): CacheUnlockPhase {
    return this.phase;
  }

  private enterCharge(): void {
    this.phase = 'charge';
    this.elapsedInPhase = 0;
    this.latchPopFired = false;
    if (!this.chargeAudioFired) {
      this.chargeAudioFired = true;
      audio.playCacheCharge(this.rarity);
    }
    this.onPhaseChange?.('charge', this.seqId);
  }

  private enterReveal(): void {
    this.phase = 'reveal';
    this.elapsedInPhase = 0;
    this.totalBurstElapsed = 0;
    this.flashAlpha = this.rarity === 'legendary' ? 0.92 : this.rarity === 'epic' ? 0.72 : 0.56;
    audio.playCacheBurst(this.rarity);

    const pal = RARITY_PALETTE[this.rarity] ?? RARITY_PALETTE.rare;
    // Dual expanding shockwave rings
    this.rings.push({
      radius: 14,
      maxRadius: this.rarity === 'legendary' ? 210 : 165,
      alpha: 0.95,
      lineWidth: this.rarity === 'legendary' ? 4.5 : 3,
      color: pal.glow,
    });
    this.rings.push({
      radius: 8,
      maxRadius: this.rarity === 'legendary' ? 155 : 115,
      alpha: 0.85,
      lineWidth: 2,
      color: pal.core,
    });

    // Explosive particle sparks
    const count = this.rarity === 'legendary' ? 38 : this.rarity === 'epic' ? 26 : 18;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
      const spd = (this.rarity === 'legendary' ? 115 : 88) + Math.random() * 140;
      const isGold = this.rarity === 'legendary' && i % 3 === 0;
      this.particles.push({
        x: 0,
        y: 0,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        size: (isGold ? 3.2 : 2.2) + Math.random() * 2.2,
        color: i % 4 === 0 ? '#ffffff' : isGold ? '#ff991f' : pal.glow,
        alpha: 1,
        life: 0,
        maxLife: (this.rarity === 'legendary' ? 1.15 : 0.78) + Math.random() * 0.4,
        gravity: 165,
        sparkle: this.rarity === 'legendary' || i % 2 === 0,
      });
    }

    this.onPhaseChange?.('reveal', this.seqId);
  }

  public renderTick(dt: number, reducedMotion: boolean): void {
    this.reducedMotion = reducedMotion;
    const canvas = document.getElementById('cache-unlock-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;

    const isIdleVault = this.phase === 'idle' && canvas.dataset.vaultIdle === '1';
    if (this.phase === 'idle' && !isIdleVault) return;

    ensureVaultSpritesLoaded();

    // Advance phase timeline even on fixed-step or slow frames
    const clampedDt = Math.min(0.06, Math.max(0.001, dt));
    this.idleTime += clampedDt;
    if (!isIdleVault) {
      this.elapsedInPhase += clampedDt;
    }

    if (this.phase === 'seal' && this.elapsedInPhase >= SEAL_DURATION_SEC) {
      this.enterCharge();
    } else if (this.phase === 'charge') {
      const targetDur = CHARGE_DURATION_SEC[this.rarity] ?? 0.54;
      if (this.elapsedInPhase >= targetDur) {
        this.enterReveal();
      }
    } else if (this.phase === 'reveal') {
      this.totalBurstElapsed += clampedDt;
    }

    // Resize canvas crisply to container
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(180, Math.round(rect.width || 320));
    const cssH = Math.max(120, Math.round(rect.height || 190));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const cx = cssW * 0.5;
    const cy = cssH * 0.5;
    const pal = RARITY_PALETTE[this.rarity] ?? RARITY_PALETTE.rare;

    if (isIdleVault) {
      const hasKeys = canvas.dataset.hasKeys === '1';
      this.renderIdleVault(ctx, cssW, cssH, cx, cy, hasKeys, clampedDt);
    } else if (this.phase === 'seal' || this.phase === 'charge') {
      this.renderVaultSequence(ctx, cssW, cssH, cx, cy, pal, clampedDt);
    } else if (this.phase === 'reveal') {
      this.renderRevealEffects(ctx, cssW, cssH, cx, cy, pal, clampedDt);
    }

    ctx.restore();
  }

  /**
   * Draws a high-detail 16-bit pixel-art CyberCache vault sprite centered at (0, 0)
   * with pixel-crisp nearest-neighbor scaling. Returns rendered width & height.
   */
  private drawVaultSprite(
    ctx: CanvasRenderingContext2D,
    meta: VaultSpriteMeta,
    targetW: number,
    glowColor?: string,
    glowBlur = 0,
  ): { drawW: number; drawH: number } {
    const aspect = meta.cropH / meta.cropW;
    const drawW = Math.round(targetW);
    const drawH = Math.round(targetW * aspect);

    if (meta.loaded && meta.img && meta.img.naturalWidth > 0) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (glowColor && glowBlur > 0) {
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = glowBlur;
      }
      ctx.drawImage(
        meta.img,
        meta.cropX,
        meta.cropY,
        meta.cropW,
        meta.cropH,
        Math.round(-drawW * 0.5),
        Math.round(-drawH * 0.5),
        drawW,
        drawH,
      );
      ctx.restore();
    } else {
      // Minimal dark silhouette placeholder while image loads on very first frame
      ctx.save();
      ctx.fillStyle = '#241a10';
      ctx.strokeStyle = '#c9933b';
      ctx.lineWidth = 2;
      ctx.fillRect(-drawW * 0.45, -drawH * 0.45, drawW * 0.9, drawH * 0.9);
      ctx.strokeRect(-drawW * 0.45, -drawH * 0.45, drawW * 0.9, drawH * 0.9);
      ctx.restore();
    }

    return { drawW, drawH };
  }

  private renderIdleVault(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    hasKeys: boolean,
    dt: number,
  ): void {
    const t = this.reducedMotion ? 0 : this.idleTime;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.8);
    const bobY = this.reducedMotion ? 0 : Math.sin(t * 1.9) * 2.2;

    const accentGlow = hasKeys ? '#ffd21f' : '#3fd6e8';
    const accentCore = hasKeys ? '#fff6c4' : '#d9fbff';

    // Breathing industrial pedestal aura
    const bgGrad = ctx.createRadialGradient(cx, cy + 4, 10, cx, cy + 4, 102 + pulse * 18);
    bgGrad.addColorStop(0, hasKeys ? 'rgba(255, 210, 31, 0.34)' : 'rgba(63, 214, 232, 0.28)');
    bgGrad.addColorStop(0.55, hasKeys ? 'rgba(255, 138, 0, 0.11)' : 'rgba(63, 214, 232, 0.08)');
    bgGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle floor shadow & vault pedestal ring
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 52, 74, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = hasKeys ? 'rgba(255, 210, 31, 0.38)' : 'rgba(63, 214, 232, 0.32)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 52, 80 + pulse * 4, 13, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Draw crisp 16-bit pixel-art CyberCache Vault Crate
    ctx.save();
    ctx.translate(cx, cy - 2 + bobY);

    const { drawW, drawH } = this.drawVaultSprite(ctx, VAULT_SEALED, 152, accentGlow, 10 + pulse * 8);

    // Subtle pulsing energy bloom over the central octagonal lock core & horizontal seams
    const coreY = drawH * 0.06;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const coreGrad = ctx.createRadialGradient(0, coreY, 2, 0, coreY, 28 + pulse * 8);
    coreGrad.addColorStop(0, accentCore);
    coreGrad.addColorStop(0.45, accentGlow);
    coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.22 + pulse * 0.26;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, coreY, 34, 0, Math.PI * 2);
    ctx.fill();

    // Horizontal seam glint pulse
    ctx.fillStyle = accentGlow;
    ctx.globalAlpha = 0.14 + pulse * 0.22;
    ctx.fillRect(-drawW * 0.28, coreY - 2, drawW * 0.56, 4);
    ctx.restore();

    ctx.restore();

    // Ambient venting energy sparks from side vents
    if (!this.reducedMotion && this.particles.length < 18 && Math.random() < 0.24) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.particles.push({
        x: side * (56 + Math.random() * 14),
        y: (Math.random() - 0.5) * 20 + bobY,
        vx: side * (12 + Math.random() * 24),
        vy: -16 - Math.random() * 28,
        size: 1.5 + Math.random() * 1.6,
        color: Math.random() < 0.35 ? accentCore : accentGlow,
        alpha: 0.85,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
        gravity: -4,
        sparkle: true,
      });
    }

    this.updateAndDrawParticles(ctx, cx, cy, dt);
  }

  private renderVaultSequence(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    pal: { core: string; glow: string; dark: string; label: string },
    dt: number,
  ): void {
    const isCharge = this.phase === 'charge';
    const sealP = this.phase === 'seal' ? Math.min(1, this.elapsedInPhase / SEAL_DURATION_SEC) : 1;
    const chargeDur = CHARGE_DURATION_SEC[this.rarity] ?? 0.54;
    const chargeP = isCharge ? Math.min(1, this.elapsedInPhase / chargeDur) : 0;

    // For Legendary, escalate perceived color from Rare -> Epic -> Blazing Gold during charge
    let activeGlow = '#ffa01f';
    let activeCore = '#fff5d1';
    if (isCharge) {
      if (this.rarity === 'legendary') {
        if (chargeP < 0.28) {
          activeGlow = '#57b6ff';
          activeCore = '#d9f2ff';
        } else if (chargeP < 0.54) {
          activeGlow = '#f07df2';
          activeCore = '#ffe0ff';
        } else {
          activeGlow = '#ffd21f';
          activeCore = '#fffbe0';
        }
      } else {
        activeGlow = pal.glow;
        activeCore = pal.core;
      }
    }

    // Spawn a crisp spark burst the moment the latches pop open at the start of Stage 2
    const useOpenSprite = isCharge && chargeP >= 0.14;
    if (useOpenSprite && !this.latchPopFired && !this.reducedMotion) {
      this.latchPopFired = true;
      for (const side of [-1, 1]) {
        for (let k = 0; k < 5; k++) {
          this.particles.push({
            x: side * 62,
            y: -14 + (Math.random() - 0.5) * 18,
            vx: side * (55 + Math.random() * 70),
            vy: -35 - Math.random() * 55,
            size: 2.0 + Math.random() * 1.8,
            color: k % 2 === 0 ? activeCore : activeGlow,
            alpha: 0.95,
            life: 0,
            maxLife: 0.38 + Math.random() * 0.24,
            gravity: 110,
            sparkle: true,
          });
        }
      }
    }

    // Legendary anticipation heartbeat pause right before detonation (0.76..0.94)
    const isAnticipationHold = isCharge && this.rarity === 'legendary' && chargeP > 0.76 && chargeP < 0.94;
    const shakeMag = this.reducedMotion
      ? 0
      : isCharge
        ? isAnticipationHold
          ? 5.5
          : 1.5 + chargeP * (this.rarity === 'legendary' ? 4.8 : 3.2)
        : sealP * 1.8;
    const ox = (Math.random() * 2 - 1) * shakeMag;
    const oy = (Math.random() * 2 - 1) * shakeMag;

    // Ambient radial glow behind the vault crate
    const bgGlowR = 54 + sealP * 28 + chargeP * (this.rarity === 'legendary' ? 125 : 88);
    const bgGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, bgGlowR);
    bgGrad.addColorStop(0, isCharge ? activeGlow : 'rgba(255,160,31,0.48)');
    bgGrad.addColorStop(0.5, isCharge ? `${activeGlow}44` : 'rgba(255,160,31,0.14)');
    bgGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalAlpha = isCharge ? 0.5 + chargeP * 0.48 : 0.38;
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Converging energy arcs during Stage 2 charge
    if (isCharge && !this.reducedMotion) {
      const arcCount = this.rarity === 'legendary' ? 10 : 6;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < arcCount; i++) {
        const ang = (Math.PI * 2 * i) / arcCount + this.elapsedInPhase * 2.8;
        const rOut = 98 * (1 - ((this.elapsedInPhase * 1.8 + i * 0.17) % 1));
        const rIn = Math.max(16, rOut - 24);
        ctx.strokeStyle = i % 2 === 0 ? activeCore : activeGlow;
        ctx.lineWidth = this.rarity === 'legendary' ? 2.4 : 1.6;
        ctx.globalAlpha = Math.min(0.88, chargeP + 0.25);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
        ctx.lineTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Floor shadow
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath();
    ctx.ellipse(cx + ox * 0.4, cy + 52, 72 + chargeP * 10, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw high-detail pixel-art CyberCache Vault Crate
    ctx.save();
    ctx.translate(cx + ox, cy - 2 + oy);
    const popBump = useOpenSprite && chargeP < 0.28 ? 0.06 * (1 - (chargeP - 0.14) / 0.14) : 0;
    const scale = 1 + popBump + (isCharge ? chargeP * (this.rarity === 'legendary' ? 0.14 : 0.08) : sealP * 0.02);
    ctx.scale(scale, scale);

    const spriteMeta = useOpenSprite ? VAULT_OPEN : VAULT_SEALED;
    const targetW = useOpenSprite ? 164 : 150;
    const { drawW, drawH } = this.drawVaultSprite(
      ctx,
      spriteMeta,
      targetW,
      isCharge ? activeGlow : '#ffa01f',
      isCharge ? 14 + chargeP * 22 : 8 + sealP * 10,
    );

    const coreY = useOpenSprite ? drawH * 0.12 : drawH * 0.06;

    // Stage 1: Spinning HUD lock-disengagement ring + 4 latch unlock flashes
    if (this.phase === 'seal') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(0, coreY);
      ctx.rotate(sealP * Math.PI * 2.2);
      ctx.strokeStyle = '#ffd21f';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.72;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // 4 latch spark glints disengaging sequentially
      const latches: Array<[number, number, number]> = [
        [-drawW * 0.28, -drawH * 0.28, 0.15],
        [drawW * 0.28, -drawH * 0.28, 0.35],
        [-drawW * 0.28, drawH * 0.34, 0.55],
        [drawW * 0.28, drawH * 0.34, 0.75],
      ];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [lx, ly, triggerAt] of latches) {
        const dtLatch = sealP - triggerAt;
        if (dtLatch > 0 && dtLatch < 0.28) {
          const a = 1 - dtLatch / 0.28;
          ctx.globalAlpha = a * 0.95;
          ctx.fillStyle = '#fff5d1';
          const r = 4 + (1 - a) * 10;
          ctx.fillRect(lx - r, ly - 1.2, r * 2, 2.4);
          ctx.fillRect(lx - 1.2, ly - r, 2.4, r * 2);
        }
      }
      ctx.restore();
    }

    // Stage 2: Rarity-charged light pouring from the cracked lid seam & blazing core
    if (isCharge) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Blazing lid seam light beam (aligned with the open lid gap in cache_vault_open.png)
      const seamY = -drawH * 0.22;
      const seamGrad = ctx.createRadialGradient(0, seamY, 4, 0, seamY, drawW * 0.44);
      seamGrad.addColorStop(0, activeCore);
      seamGrad.addColorStop(0.45, activeGlow);
      seamGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.38 + chargeP * 0.56;
      ctx.fillStyle = seamGrad;
      ctx.fillRect(-drawW * 0.44, seamY - 18, drawW * 0.88, 36);

      // Blazing octagonal lock core overcharge
      const coreGrad = ctx.createRadialGradient(0, coreY, 2, 0, coreY, 26 + chargeP * 24);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.35, activeCore);
      coreGrad.addColorStop(0.7, activeGlow);
      coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.45 + chargeP * 0.5;
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, coreY, 26 + chargeP * 24, 0, Math.PI * 2);
      ctx.fill();

      // Spinning overcharge ring around the dial
      ctx.translate(0, coreY);
      ctx.rotate(chargeP * Math.PI * 4.5);
      ctx.strokeStyle = activeCore;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.55 + chargeP * 0.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 20 + chargeP * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    ctx.restore();

    // Spawn venting steam/sparks during seal & charge
    if (!this.reducedMotion && Math.random() < (isCharge ? 0.78 : 0.38)) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.particles.push({
        x: side * (48 + Math.random() * 18),
        y: (Math.random() - 0.5) * 24,
        vx: side * (28 + Math.random() * 58),
        vy: -22 - Math.random() * 58,
        size: 1.8 + Math.random() * 2.0,
        color: isCharge ? activeGlow : '#f5d9a6',
        alpha: 0.9,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.25,
        gravity: 30,
        sparkle: isCharge,
      });
    }

    this.updateAndDrawParticles(ctx, cx, cy, dt);
  }

  private renderRevealEffects(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    cx: number,
    cy: number,
    pal: { core: string; glow: string; dark: string; label: string },
    dt: number,
  ): void {
    if (!this.reducedMotion) {
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const ring = this.rings[i];
        ring.radius += (ring.maxRadius - ring.radius) * Math.min(1, dt * 6.5) + dt * 55;
        ring.alpha = Math.max(0, 1 - ring.radius / ring.maxRadius);
        if (ring.alpha <= 0.02) {
          this.rings.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = ring.lineWidth * ring.alpha + 0.8;
        ctx.globalAlpha = ring.alpha;
        ctx.beginPath();
        ctx.arc(cx, cy, ring.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Continuous subtle ambient rarity embers on Epic & Legendary reveals
      if (
        (this.rarity === 'legendary' || this.rarity === 'epic') &&
        this.particles.length < 28 &&
        Math.random() < (this.rarity === 'legendary' ? 0.35 : 0.16)
      ) {
        this.particles.push({
          x: (Math.random() - 0.5) * (w * 0.72),
          y: h * 0.52,
          vx: (Math.random() - 0.5) * 18,
          vy: -28 - Math.random() * 34,
          size: 1.6 + Math.random() * 1.8,
          color: Math.random() < 0.35 ? '#ffffff' : pal.glow,
          alpha: 0.85,
          life: 0,
          maxLife: 1.2 + Math.random() * 0.7,
          gravity: -6,
          sparkle: true,
        });
      }

      this.updateAndDrawParticles(ctx, cx, cy, dt);

      // Brief explosive lid-blow white-gold flash decay
      if (this.flashAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = this.flashAlpha;
        const fl = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.7);
        fl.addColorStop(0, '#ffffff');
        fl.addColorStop(0.45, pal.glow);
        fl.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fl;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.8);
      }
    }
  }

  private updateAndDrawParticles(ctx: CanvasRenderingContext2D, cx: number, cy: number, dt: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.vx *= 1 - dt * 1.6;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = 1 - p.life / p.maxLife;
      const alpha = p.alpha * t;

      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const px = cx + p.x;
      const py = cy + p.y;
      if (p.sparkle) {
        const s = p.size * (0.5 + t * 0.7);
        ctx.fillRect(px - s, py - 0.8, s * 2, 1.6);
        ctx.fillRect(px - 0.8, py - s, 1.6, s * 2);
      } else {
        ctx.fillRect(px - p.size * 0.5, py - p.size * 0.5, p.size, p.size);
      }
    }
    ctx.restore();
  }
}

export const cacheUnlock = new CacheUnlockController();

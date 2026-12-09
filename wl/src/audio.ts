// Industrial scrap-punk audio engine:
// - Loops generated wasteland BGM (assets/audio/bgm_wasteland.wav)
// - Master Volume + Master Mute routing through DynamicsCompressor + masterGain
// - Grounded, punchy tactical combat & industrial scrap-punk SFX:
//   * Distinct weapon fire (Pistol, SMG, Shotgun, Sniper, Launcher, Beam)
//   * Meaty elemental hit thuds, sharp crit crackles, electrical/shatter shield break
//   * Tactile mechanical UI clicks, metallic clanks, warm low-mid synth chords
//   * Deep bass cache unlock buildup & resonant industrial chord reveals.

import type { ElementType, ManufacturerId, WeaponType } from './types';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgm: HTMLAudioElement | null = null;
  private unlocked = false;
  public soundEnabled = true;
  public musicEnabled = true;
  public muted = false;
  private externalMuteOverride = false;
  public masterVolume = 0.75; // 0..1

  public unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.effectiveSfxGain();

        // Gentle master dynamics glue to keep overlapping combat SFX punchy and non-harsh
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(16, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(5, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
        if (this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
      }
    } catch {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
    }
    this.startBgmIfEnabled();
  }

  private effectiveMuted(): boolean {
    return this.muted || this.externalMuteOverride;
  }

  /**
   * External-mute override (PLAN.md section 4.8): ORs with the profile
   * muted flag, so profile sync, the CrazyGames settings listener and ad
   * mute can never fight. True forces silence regardless of in-game toggles.
   */
  public setExternalMuteOverride(muted: boolean): void {
    this.externalMuteOverride = muted;
    this.applyEffectiveAudioState();
  }

  public isExternallyMuted(): boolean {
    return this.externalMuteOverride;
  }

  public isEffectivelyMuted(): boolean {
    return this.effectiveMuted();
  }

  private applyEffectiveAudioState(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.effectiveSfxGain(), this.ctx.currentTime, 0.015);
    }
    if (this.bgm) {
      this.bgm.volume = this.effectiveBgmVolume();
    }
    if ((this.effectiveMuted() || !this.musicEnabled) && this.bgm) {
      this.bgm.pause();
    } else if (!this.effectiveMuted() && this.musicEnabled && this.unlocked) {
      this.startBgmIfEnabled();
    }
  }

  private effectiveSfxGain(): number {
    if (this.effectiveMuted() || !this.soundEnabled) return 0;
    return Math.max(0, Math.min(1, this.masterVolume));
  }

  private effectiveBgmVolume(): number {
    if (this.effectiveMuted() || !this.musicEnabled) return 0;
    return Math.max(0, Math.min(1, this.masterVolume)) * 0.28;
  }

  public syncSettings(sound: boolean, music: boolean, masterVolumePct?: number, muted?: boolean): void {
    this.soundEnabled = sound;
    this.musicEnabled = music;
    if (typeof masterVolumePct === 'number' && Number.isFinite(masterVolumePct)) {
      this.masterVolume = Math.max(0, Math.min(1, masterVolumePct / 100));
    }
    if (typeof muted === 'boolean') {
      this.muted = muted;
    }
    this.applyEffectiveAudioState();
  }

  private startBgmIfEnabled(): void {
    if (this.effectiveMuted() || !this.musicEnabled || !this.unlocked) return;
    if (!this.bgm) {
      this.bgm = new Audio('assets/audio/bgm_wasteland.wav');
      this.bgm.loop = true;
    }
    this.bgm.volume = this.effectiveBgmVolume();
    if (this.bgm.paused) {
      void this.bgm.play().catch(() => {
        // autoplay blocked until next gesture
      });
    }
  }

  private ensureCtx(): { ctx: AudioContext; out: AudioNode } | null {
    if (this.effectiveMuted() || !this.soundEnabled || !this.unlocked || !this.ctx || !this.masterGain) return null;
    if (this.masterVolume <= 0.001) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  private createNoiseBurst(ctx: AudioContext, durationSec: number, decayFactor: number): AudioBufferSourceNode {
    const bufLen = Math.max(64, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * decayFactor));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  /** Helper: grounded sub-bass punch / impact thud. */
  private playSubPunch(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    startHz: number,
    endHz: number,
    durSec: number,
    level: number,
    wave: OscillatorType = 'sine',
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + durSec);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + durSec + 0.015);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + durSec + 0.025);
  }

  /** Helper: filtered noise burst with optional frequency sweep. */
  private playFilteredNoise(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    durSec: number,
    decay: number,
    filterType: BiquadFilterType,
    startHz: number,
    endHz: number,
    q: number,
    level: number,
  ): void {
    const noise = this.createNoiseBurst(ctx, durSec, decay);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startHz, t);
    if (endHz !== startHz) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), t + durSec * 0.9);
    }
    filter.Q.setValueAtTime(q, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + durSec);
    noise.connect(filter).connect(g).connect(out);
    noise.start(t);
  }

  /** Helper: subtle metallic latch / bolt click transient. */
  private playMetalTick(ctx: AudioContext, out: AudioNode, t: number, freq = 1450, level = 0.065): void {
    this.playFilteredNoise(ctx, out, t, 0.022, 0.24, 'bandpass', freq, freq * 0.85, 3.2, level);
  }

  /** Helper: warm low-mid industrial synth chord with sweeping lowpass filter. */
  private playIndustrialChord(
    ctx: AudioContext,
    out: AudioNode,
    t: number,
    freqs: number[],
    durSec: number,
    level: number,
    filterStartHz = 360,
    filterPeakHz = 1250,
    filterEndHz = 480,
  ): void {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(1.6, t);
    lp.frequency.setValueAtTime(filterStartHz, t);
    lp.frequency.exponentialRampToValueAtTime(filterPeakHz, t + Math.min(0.14, durSec * 0.28));
    lp.frequency.exponentialRampToValueAtTime(filterEndHz, t + durSec);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.001, t);
    bus.gain.linearRampToValueAtTime(level, t + 0.028);
    bus.gain.setValueAtTime(level * 0.88, t + durSec * 0.45);
    bus.gain.exponentialRampToValueAtTime(0.001, t + durSec);

    lp.connect(bus).connect(out);

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sawtooth';
      // Slight analog detune for warm industrial thickness
      const detune = idx === 0 ? 0 : idx % 2 === 1 ? -5 : 6;
      osc.frequency.setValueAtTime(f, t);
      osc.detune.setValueAtTime(detune, t);
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.34 / Math.max(1, freqs.length - 1), t);
      osc.connect(voiceGain).connect(lp);
      osc.start(t);
      osc.stop(t + durSec + 0.03);
    });
  }

  /** Tactile mechanical microswitch click (no high-pitched xylophone beep). */
  public playClick(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;
    // Crisp damped switch transient + low mechanical body tap
    this.playFilteredNoise(ctx, out, t, 0.018, 0.22, 'bandpass', 1950, 1100, 2.2, 0.09);
    this.playSubPunch(ctx, out, t, 175, 68, 0.026, 0.075, 'triangle');
  }

  /** Grounded, punchy gunfire differentiated by weaponType with manufacturer character. */
  public playWeaponFire(
    manufacturer: ManufacturerId = 'ironwood',
    weaponType: WeaponType = 'Shotgun',
    _element: ElementType = 'kinetic',
  ): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    const isRedline = manufacturer === 'redline';
    const isBlast = manufacturer === 'blastforge';
    const isThrow = manufacturer === 'throwtech';

    switch (weaponType) {
      case 'Pistol': {
        // Snappy tactical sidearm crack: tight low-mid punch + dry noise snap + slide click
        const shots = isRedline ? [0, 0.065] : [0];
        shots.forEach((off) => {
          this.playSubPunch(ctx, out, t + off, 195, 56, 0.075, 0.16, 'triangle');
          this.playFilteredNoise(ctx, out, t + off, 0.065, 0.26, 'bandpass', 1450, 520, 1.3, 0.17);
          this.playMetalTick(ctx, out, t + off + 0.024, 2100, 0.06);
        });
        break;
      }

      case 'SMG': {
        // Tight 3-round tactical submachine gun burst
        const offsets = [0, 0.048, 0.096];
        offsets.forEach((off, idx) => {
          const jitter = idx === 1 ? 1.04 : idx === 2 ? 0.97 : 1;
          this.playSubPunch(ctx, out, t + off, 170 * jitter, 58, 0.05, 0.125, 'triangle');
          this.playFilteredNoise(ctx, out, t + off, 0.042, 0.25, 'bandpass', 1650 * jitter, 680, 1.5, 0.14);
          this.playMetalTick(ctx, out, t + off + 0.016, 2300, 0.045);
        });
        break;
      }

      case 'Sniper': {
        // Heavy high-velocity rifle crack + chest kick + low-mid barrel resonance (no high sine chime)
        this.playSubPunch(ctx, out, t, 165, 34, 0.18, 0.22, 'sine');
        this.playFilteredNoise(ctx, out, t, 0.032, 0.2, 'highpass', 2200, 1200, 0.9, 0.18);
        this.playFilteredNoise(ctx, out, t + 0.008, 0.16, 0.34, 'bandpass', 1100, 320, 1.2, 0.19);
        // Low-mid metallic receiver ring
        const ring = ctx.createOscillator();
        const rlp = ctx.createBiquadFilter();
        const rg = ctx.createGain();
        ring.type = 'sawtooth';
        ring.frequency.setValueAtTime(290, t + 0.01);
        ring.frequency.exponentialRampToValueAtTime(140, t + 0.16);
        rlp.type = 'lowpass';
        rlp.frequency.setValueAtTime(680, t + 0.01);
        rg.gain.setValueAtTime(0.085, t + 0.01);
        rg.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
        ring.connect(rlp).connect(rg).connect(out);
        ring.start(t + 0.01);
        ring.stop(t + 0.18);
        this.playMetalTick(ctx, out, t + 0.075, 1600, 0.06);
        break;
      }

      case 'Launcher': {
        // Concussive industrial mortar thump + low-pass rumble + tube clank
        this.playSubPunch(ctx, out, t, 122, 26, 0.26, 0.26, 'sine');
        this.playSubPunch(ctx, out, t, 88, 32, 0.18, 0.14, 'triangle');
        this.playFilteredNoise(ctx, out, t, 0.24, 0.44, 'lowpass', 580, 130, 1.0, 0.23);
        this.playMetalTick(ctx, out, t + 0.012, 920, 0.09);
        break;
      }

      case 'Beam': {
        // Grounded industrial plasma/arc discharge (low-mid detuned saw + sweeping lowpass + arc hiss)
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.Q.setValueAtTime(3.2, t);
        lp.frequency.setValueAtTime(420, t);
        lp.frequency.exponentialRampToValueAtTime(1180, t + 0.05);
        lp.frequency.exponentialRampToValueAtTime(260, t + 0.18);

        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.001, t);
        bg.gain.linearRampToValueAtTime(0.14, t + 0.015);
        bg.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
        lp.connect(bg).connect(out);

        [110, 164.8].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          osc.type = idx === 0 ? 'sawtooth' : 'triangle';
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.78, t + 0.18);
          osc.connect(lp);
          osc.start(t);
          osc.stop(t + 0.2);
        });
        this.playFilteredNoise(ctx, out, t, 0.14, 0.38, 'bandpass', 1950, 950, 2.4, 0.095);
        break;
      }

      case 'Shotgun':
      default: {
        // Heavy pneumatic rivet shotgun punch + gritty mid-low blast + bolt clack
        this.playShotgun();
        break;
      }
    }

    // Subtle manufacturer flavor overlays
    if (isBlast && weaponType !== 'Launcher') {
      this.playSubPunch(ctx, out, t + 0.015, 95, 32, 0.12, 0.1, 'sine');
    } else if (isThrow) {
      this.playFilteredNoise(ctx, out, t + 0.02, 0.11, 0.42, 'bandpass', 1800, 900, 2.2, 0.075);
    }
  }

  /** Heavy pneumatic rivet shotgun: chest thump + gritty spread blast + metallic bolt clack. */
  public playShotgun(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // Low-end chest kick
    this.playSubPunch(ctx, out, t, 142, 36, 0.14, 0.22, 'sine');
    // Gritty low-mid saw body through lowpass
    const body = ctx.createOscillator();
    const blp = ctx.createBiquadFilter();
    const bg = ctx.createGain();
    body.type = 'sawtooth';
    body.frequency.setValueAtTime(125, t);
    body.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    blp.type = 'lowpass';
    blp.frequency.setValueAtTime(520, t);
    bg.gain.setValueAtTime(0.11, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    body.connect(blp).connect(bg).connect(out);
    body.start(t);
    body.stop(t + 0.13);

    // Wide pneumatic spread blast
    this.playFilteredNoise(ctx, out, t, 0.125, 0.32, 'bandpass', 1050, 380, 1.1, 0.21);
    // Crisp metallic pneumatic bolt click
    this.playMetalTick(ctx, out, t + 0.048, 1650, 0.075);
  }

  /** Meaty impact thud + grounded elemental texture (plus sharp crit crackle when isCrit is true). */
  public playElementalHit(element: ElementType, isCrit = false): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime + 0.032;

    // Grounded impact thud on every hit
    this.playSubPunch(ctx, out, t, 108, 42, 0.07, isCrit ? 0.15 : 0.095, 'sine');

    switch (element) {
      case 'fire': {
        // Warm low-mid thermal sear whoosh
        this.playFilteredNoise(ctx, out, t, 0.12, 0.45, 'bandpass', 720, 260, 1.5, isCrit ? 0.14 : 0.095);
        break;
      }
      case 'shock': {
        // Gritty electrical arc crackle + low 120Hz hum (no high sawtooth melody)
        this.playFilteredNoise(ctx, out, t, 0.035, 0.25, 'bandpass', 2400, 1400, 2.4, isCrit ? 0.12 : 0.08);
        this.playFilteredNoise(ctx, out, t + 0.03, 0.045, 0.28, 'bandpass', 1900, 1100, 2.0, isCrit ? 0.11 : 0.07);
        this.playSubPunch(ctx, out, t, 130, 88, 0.075, 0.07, 'sawtooth');
        break;
      }
      case 'corrosive': {
        // Pressurized acid sizzle
        this.playFilteredNoise(ctx, out, t, 0.13, 0.48, 'bandpass', 1750, 820, 2.8, isCrit ? 0.13 : 0.085);
        break;
      }
      case 'cryo': {
        // Brittle ice-fracture crunch + dull frost snap (no high sine chimes)
        this.playFilteredNoise(ctx, out, t, 0.032, 0.22, 'bandpass', 2600, 1600, 3.2, isCrit ? 0.12 : 0.08);
        this.playFilteredNoise(ctx, out, t + 0.024, 0.04, 0.25, 'bandpass', 3100, 1900, 3.0, isCrit ? 0.1 : 0.065);
        this.playSubPunch(ctx, out, t, 190, 74, 0.06, 0.085, 'triangle');
        break;
      }
      case 'void': {
        // Deep gravity pull sub-drop
        this.playSubPunch(ctx, out, t, 150, 34, 0.14, isCrit ? 0.16 : 0.11, 'sine');
        this.playFilteredNoise(ctx, out, t, 0.11, 0.4, 'lowpass', 420, 140, 1.5, 0.09);
        break;
      }
      default: {
        // Kinetic solid armor impact
        this.playFilteredNoise(ctx, out, t, 0.045, 0.26, 'bandpass', 950, 420, 1.4, isCrit ? 0.12 : 0.075);
        break;
      }
    }

    if (isCrit) {
      this.playCritImpact();
    }
  }

  /** Sharp meaty crit impact: punchy low-mid thud + crisp metallic/electric crackle. */
  public playCritImpact(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // Punchy chest thud
    this.playSubPunch(ctx, out, t, 155, 48, 0.085, 0.16, 'triangle');
    // Crisp high-energy armor crackle
    this.playFilteredNoise(ctx, out, t, 0.065, 0.25, 'bandpass', 2650, 1300, 2.2, 0.14);
    // Short filtered metallic crunch
    const crunch = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    crunch.type = 'sawtooth';
    crunch.frequency.setValueAtTime(340, t);
    crunch.frequency.exponentialRampToValueAtTime(145, t + 0.065);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, t);
    bp.Q.setValueAtTime(1.8, t);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    crunch.connect(bp).connect(g).connect(out);
    crunch.start(t);
    crunch.stop(t + 0.08);
  }

  /** Electrical capacitor discharge + ceramic/glass shatter sweep for shield break. */
  public playShieldBreak(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // Heavy capacitor power-down drop
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(380, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.26);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t);
    lp.frequency.exponentialRampToValueAtTime(220, t + 0.25);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
    osc.connect(lp).connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.28);

    // Sub impact
    this.playSubPunch(ctx, out, t, 115, 36, 0.16, 0.16, 'sine');

    // Cascading glass/capacitor shatter bursts
    [0, 0.035, 0.075].forEach((off, idx) => {
      this.playFilteredNoise(
        ctx,
        out,
        t + off,
        0.095 - idx * 0.015,
        0.28,
        'highpass',
        2100 + idx * 550,
        1500,
        1.2,
        0.13 - idx * 0.02,
      );
    });
  }

  /** Grounded triumphant level-up: deep bass hit + rising resonant industrial synth chords. */
  public playLevelUp(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    this.playSubPunch(ctx, out, t, 110, 42, 0.22, 0.2, 'sine');
    // Two-step industrial power chord resolution: A2 -> D3/A3
    this.playIndustrialChord(ctx, out, t, [110.0, 164.81, 220.0], 0.26, 0.13, 340, 1050, 460);
    this.playIndustrialChord(ctx, out, t + 0.16, [146.83, 220.0, 293.66, 369.99], 0.56, 0.16, 420, 1650, 560);
    this.playMetalTick(ctx, out, t + 0.16, 1750, 0.07);
  }

  /** Workshop craft complete: heavy pneumatic lock-in + warm low-mid synth fifth + steam hiss. */
  public playCraftComplete(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // Mechanical lock-in clank
    this.playSubPunch(ctx, out, t, 145, 54, 0.09, 0.14, 'triangle');
    this.playMetalTick(ctx, out, t, 1400, 0.08);
    // Warm low-mid D3-A3-D4 industrial confirmation chord
    this.playIndustrialChord(ctx, out, t + 0.05, [146.83, 220.0, 293.66], 0.34, 0.125, 320, 1050, 420);
    // Pneumatic steam valve release
    this.playFilteredNoise(ctx, out, t + 0.06, 0.16, 0.42, 'bandpass', 2400, 1200, 1.8, 0.065);
  }

  /** Loot drop feedback: subtle metallic latch + warm low-mid tone (or resonant industrial brass chord for Legendary). */
  public playLootChime(legendary = false): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    if (legendary) {
      // Deep sub-bass drop + resonant warm industrial synth chord
      this.playSubPunch(ctx, out, t, 118, 34, 0.32, 0.24, 'sine');
      this.playMetalTick(ctx, out, t, 1850, 0.09);
      this.playIndustrialChord(ctx, out, t + 0.03, [73.42, 146.83, 220.0, 293.66, 369.99], 0.72, 0.18, 300, 1850, 520);
      return;
    }

    // Standard loot: crisp mechanical catch + warm low-mid two-tone confirm
    this.playMetalTick(ctx, out, t, 1550, 0.065);
    this.playIndustrialChord(ctx, out, t + 0.015, [196.0, 293.66], 0.18, 0.09, 320, 880, 420);
  }

  /** Milestone / contract completion: punchy bass hit + warm industrial chord cadence. */
  public playMilestoneFanfare(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    this.playSubPunch(ctx, out, t, 115, 44, 0.18, 0.17, 'sine');
    this.playIndustrialChord(ctx, out, t, [98.0, 146.83, 196.0], 0.22, 0.12, 320, 980, 440);
    this.playIndustrialChord(ctx, out, t + 0.13, [130.81, 196.0, 261.63, 329.63], 0.44, 0.145, 380, 1450, 520);
  }

  /** Heavy metallic clank / salvage & forge hammer strike (no high-pitched square beeps). */
  public playCraftHammer(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    [0, 0.115].forEach((offset, idx) => {
      // Heavy iron thud
      this.playSubPunch(ctx, out, t + offset, idx === 0 ? 165 : 145, 52, 0.085, 0.14, 'triangle');
      // Inharmonic metallic clang (filtered low-mid)
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(idx === 0 ? 780 : 660, t + offset);
      bp.Q.setValueAtTime(3.0, t + offset);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.11, t + offset);
      cg.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.11);
      bp.connect(cg).connect(out);

      [285, 437].forEach((f) => {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(idx === 0 ? f : f * 0.92, t + offset);
        osc.connect(bp);
        osc.start(t + offset);
        osc.stop(t + offset + 0.12);
      });

      this.playMetalTick(ctx, out, t + offset, 1750, 0.075);
    });
  }

  /** Tactical action-skill overdrive engage: sub hydraulic swell + mechanical lock. */
  public playActionSkill(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    this.playSubPunch(ctx, out, t, 82, 38, 0.14, 0.17, 'sine');
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(92, t);
    osc.frequency.exponentialRampToValueAtTime(275, t + 0.22);
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(2.4, t);
    lp.frequency.setValueAtTime(280, t);
    lp.frequency.exponentialRampToValueAtTime(1450, t + 0.22);
    g.gain.setValueAtTime(0.13, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    osc.connect(lp).connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 0.3);

    this.playFilteredNoise(ctx, out, t + 0.04, 0.16, 0.38, 'bandpass', 1400, 2200, 1.8, 0.085);
    this.playMetalTick(ctx, out, t + 0.2, 1900, 0.08);
  }

  /** Stage 1: Heavy vault deadbolt disengagement clanks + deep rising servo turbine. */
  public playCacheSealSpin(): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // 4 heavy metallic deadbolt-retract clanks
    [0, 0.095, 0.195, 0.305].forEach((offset, idx) => {
      this.playSubPunch(ctx, out, t + offset, 155 + idx * 18, 52, 0.06, 0.13, 'triangle');
      this.playMetalTick(ctx, out, t + offset, 1300 + idx * 180, 0.08);
    });

    // Pressurized pneumatic hiss
    this.playFilteredNoise(ctx, out, t + 0.06, 0.36, 0.48, 'bandpass', 1350, 2300, 1.8, 0.075);

    // Deep low-pass filtered servo spin-up
    const turbine = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const tg = ctx.createGain();
    turbine.type = 'sawtooth';
    turbine.frequency.setValueAtTime(68, t);
    turbine.frequency.exponentialRampToValueAtTime(195, t + 0.52);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(920, t + 0.52);
    tg.gain.setValueAtTime(0.04, t);
    tg.gain.linearRampToValueAtTime(0.11, t + 0.46);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.56);
    turbine.connect(lp).connect(tg).connect(out);
    turbine.start(t);
    turbine.stop(t + 0.58);
  }

  /** Stage 2: Deep rumbling bass buildup swell (extra heartbeat tension for Epic/Legendary). */
  public playCacheCharge(rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;
    const dur = rarity === 'legendary' ? 1.1 : rarity === 'epic' ? 0.72 : 0.48;
    const endFreq = rarity === 'legendary' ? 260 : rarity === 'epic' ? 215 : 175;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(65, t);
    osc1.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    osc2.frequency.setValueAtTime(97.5, t);
    osc2.frequency.exponentialRampToValueAtTime(endFreq * 1.5, t + dur);

    lp.type = 'lowpass';
    lp.Q.setValueAtTime(2.2, t);
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(rarity === 'legendary' ? 1650 : 1100, t + dur);

    g.gain.setValueAtTime(0.03, t);
    g.gain.linearRampToValueAtTime(rarity === 'legendary' ? 0.16 : 0.12, t + dur * 0.88);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.04);

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(g).connect(out);
    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.05);
    osc2.stop(t + dur + 0.05);

    // Deep tension heartbeat thumps before the lid blows
    if (rarity === 'legendary') {
      [0.42, 0.78].forEach((offset) => {
        this.playSubPunch(ctx, out, t + offset, 105, 34, 0.18, 0.24, 'sine');
      });
    } else if (rarity === 'epic') {
      this.playSubPunch(ctx, out, t + 0.36, 98, 36, 0.16, 0.18, 'sine');
    }
  }

  /** Stage 3: Concussive vault lid-blow blast + resonant industrial synth chord reveal. */
  public playCacheBurst(rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'): void {
    const audioCtx = this.ensureCtx();
    if (!audioCtx) return;
    const { ctx, out } = audioCtx;
    const t = ctx.currentTime;

    // Concussive vault lid blow bass impact
    this.playSubPunch(
      ctx,
      out,
      t,
      rarity === 'legendary' ? 145 : 122,
      26,
      rarity === 'legendary' ? 0.42 : 0.26,
      rarity === 'legendary' ? 0.28 : 0.21,
      'sine',
    );

    // Heavy metallic blast transient
    this.playFilteredNoise(
      ctx,
      out,
      t,
      rarity === 'legendary' ? 0.28 : 0.18,
      0.35,
      'bandpass',
      1150,
      360,
      1.1,
      rarity === 'legendary' ? 0.2 : 0.14,
    );

    // Resonant industrial synth chord scaled by rarity
    if (rarity === 'legendary') {
      this.playIndustrialChord(ctx, out, t + 0.04, [73.42, 146.83, 220.0, 293.66, 369.99], 0.85, 0.19, 320, 1950, 520);
    } else if (rarity === 'epic') {
      this.playIndustrialChord(ctx, out, t + 0.04, [110.0, 164.81, 220.0, 277.18], 0.6, 0.16, 320, 1600, 480);
    } else if (rarity === 'rare') {
      this.playIndustrialChord(ctx, out, t + 0.04, [130.81, 196.0, 261.63], 0.42, 0.135, 320, 1250, 440);
    } else {
      this.playIndustrialChord(ctx, out, t + 0.04, [146.83, 220.0], 0.28, 0.11, 300, 950, 400);
    }
  }
}

export const audio = new AudioEngine();

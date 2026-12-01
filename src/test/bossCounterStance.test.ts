/**
 * Boss Counter Stance (PR-10, owner-ruled Option A) + the Chamber
 * shield-pierce seam — simulator pricing pins.
 *
 * The stance is a Chef-pure pre-fight choice priced inside the
 * shared simulator from src/content/counterStance.ts constants:
 *   Guard Special — the cadence special's share of the boss's total
 *     damage lands at half strength (survival leg only).
 *   Punish Wind-up — shield break rises by the wind-up's share of
 *     the special cycle (break leg only).
 * Both are INERT without an authored cadence, and every pre-PR-10
 * call (no stance passed) sims bit-identically — the parity pins
 * below hold the whole output object equal.
 */
import { describe, expect, it } from 'vitest';
import { REGION_1_BOSSES } from '../constants/bosses';
import {
  simulateBoss,
  type BossSimulationInput,
} from '../lib/simulation/bossSimulator';
import { processBossAttempt, type BossAttemptRequest } from '../server/chef';
import type { BossDef } from '../types/boss';
import { DropSource, Element, Manufacturer, Rarity, RiskSetting, WeaponType } from '../types/game';
import type { Shield, Weapon } from '../types/items';

function makeWeapon(overrides: Partial<Weapon> = {}): Weapon {
  return {
    id: 'stance-primary',
    name: 'Stance Gun',
    level: 50,
    rarity: Rarity.Epic,
    weaponType: WeaponType.Sniper,
    manufacturer: Manufacturer.Redline,
    element: Element.Kinetic,
    rollQuality: 75,
    baseDamage: 100,
    attackSpeed: 3,
    critChance: 0.15,
    critDamage: 1.5,
    statusChance: 0.1,
    statusDamage: 1,
    bossDamageMod: 1,
    waveDamageMod: 1,
    shieldDamageMod: 1,
    armorDamageMod: 1,
    offlineEarningsMod: 1,
    rareDropChanceMod: 1,
    scrapYieldMod: 1,
    parts: [],
    affixes: [],
    sourceTag: DropSource.WorldDrop,
    isLocked: false,
    pixelSeed: 0,
    combatPower: 0,
    bossPower: 0,
    farmPower: 0,
    economyScore: 0,
    ...overrides,
  } as Weapon;
}

function makeShield(overrides: Partial<Shield> = {}): Shield {
  return {
    id: 'stance-shield',
    name: 'Stance Shield',
    level: 50,
    rarity: Rarity.Rare,
    hp: 1200,
    rechargeRate: 0,
    mitigation: 0,
    element: Element.Kinetic,
    affixes: [],
    sourceTag: DropSource.WorldDrop,
    isLocked: false,
    pixelSeed: 0,
    ...overrides,
  } as Shield;
}

function inputFor(boss: BossDef, overrides: Partial<BossSimulationInput> = {}): BossSimulationInput {
  return {
    primary: makeWeapon(),
    secondary: null,
    heavy: null,
    ordnance: null,
    shield: makeShield(),
    classMod: null,
    relic: null,
    consumables: {},
    risk: RiskSetting.Balanced,
    boss,
    playerLevel: boss.level,
    skillBonuses: {},
    pityCount: 0,
    playerCredits: 0,
    ...overrides,
  } as BossSimulationInput;
}

function withoutCadence(boss: BossDef): BossDef {
  const clone: BossDef = { ...boss };
  delete clone.cadence;
  return clone;
}

const CADENCE_BOSS = REGION_1_BOSSES.find((b) => b.id === 'dune_tyrant')!;
const CADENCE = CADENCE_BOSS.cadence!;

describe('counter stance pricing (bossSimulator)', () => {
  it('fixture sanity: the pinned boss carries an authored cadence', () => {
    expect(CADENCE).toBeDefined();
    expect(CADENCE.specialShare).toBeGreaterThan(0);
    expect(CADENCE.windupSeconds).toBeGreaterThan(0);
  });

  it('absent stance sims bit-identically to the shipped sim', () => {
    const base = simulateBoss(inputFor(CADENCE_BOSS));
    const explicitUndefined = simulateBoss(inputFor(CADENCE_BOSS, { counterStance: undefined }));
    expect(explicitUndefined).toEqual(base);
    expect(base.counterStance).toBeUndefined();
  });

  it('Guard Special: the survival leg improves, break/dps legs are untouched, the echo reports the special', () => {
    const base = simulateBoss(inputFor(CADENCE_BOSS));
    const guarded = simulateBoss(inputFor(CADENCE_BOSS, { counterStance: 'guard' }));
    expect(guarded.survivalScore).toBeGreaterThan(base.survivalScore);
    expect(guarded.winChance).toBeGreaterThanOrEqual(base.winChance);
    expect(guarded.breakScore).toBe(base.breakScore);
    expect(guarded.dpsScore).toBe(base.dpsScore);
    expect(guarded.effectiveDPS).toBe(base.effectiveDPS);
    expect(guarded.counterStance).toEqual({ stance: 'guard', specialName: CADENCE.specialName });
    // The timeline walks the guarded budget: the special lands softer.
    expect(guarded.cadence?.perSpecialDamage).toBeLessThan(base.cadence?.perSpecialDamage ?? Infinity);
    expect(guarded.reasons.some((r) => r.includes('Guard Special'))).toBe(true);
  });

  it('Guard Special prices exactly the special share at half strength', () => {
    // survivalScore = totalSurvival / budget and totalSurvival is
    // stance-independent at rechargeRate 0, so the score ratio IS
    // the budget ratio: 1 / (1 − share × (1 − 0.5)).
    const base = simulateBoss(inputFor(CADENCE_BOSS));
    const guarded = simulateBoss(inputFor(CADENCE_BOSS, { counterStance: 'guard' }));
    const expectedRatio = 1 / (1 - CADENCE.specialShare * 0.5);
    expect(guarded.survivalScore / base.survivalScore).toBeCloseTo(expectedRatio, 10);
  });

  it('Punish Wind-up: shield break rises by the wind-up share of the cycle', () => {
    const base = simulateBoss(inputFor(CADENCE_BOSS));
    const punished = simulateBoss(inputFor(CADENCE_BOSS, { counterStance: 'punish' }));
    const windupShare = Math.min(1, CADENCE.windupSeconds / CADENCE.specialEverySeconds);
    expect(windupShare).toBeGreaterThan(0);
    expect(punished.shieldBreakValue).toBeCloseTo(base.shieldBreakValue * (1 + windupShare), 6);
    expect(punished.breakScore).toBeGreaterThanOrEqual(base.breakScore);
    expect(punished.survivalScore).toBe(base.survivalScore);
    expect(punished.counterStance).toEqual({ stance: 'punish', specialName: CADENCE.specialName });
    expect(punished.reasons.some((r) => r.includes('Punish Wind-up'))).toBe(true);
  });

  it('a stance against a cadence-less boss prices nothing', () => {
    const plain = withoutCadence(CADENCE_BOSS);
    const base = simulateBoss(inputFor(plain));
    for (const stance of ['guard', 'punish'] as const) {
      const out = simulateBoss(inputFor(plain, { counterStance: stance }));
      expect(out).toEqual(base);
      expect(out.counterStance).toBeUndefined();
    }
  });

  it('every cadence boss prices both stances in the right direction', () => {
    for (const boss of REGION_1_BOSSES.filter((b) => b.cadence)) {
      const base = simulateBoss(inputFor(boss));
      const guarded = simulateBoss(inputFor(boss, { counterStance: 'guard' }));
      const punished = simulateBoss(inputFor(boss, { counterStance: 'punish' }));
      expect(guarded.survivalScore).toBeGreaterThan(base.survivalScore);
      expect(punished.shieldBreakValue).toBeGreaterThan(base.shieldBreakValue);
    }
  });
});

describe('chamber shield pierce seam (bossSimulator)', () => {
  it('absent pierce sims bit-identically; pierce taxes only the shield share of the pool', () => {
    const base = simulateBoss(inputFor(CADENCE_BOSS));
    const explicitZero = simulateBoss(inputFor(CADENCE_BOSS, { chamberShieldPierceShare: 0 }));
    expect(explicitZero).toEqual(base);
    const pierced = simulateBoss(inputFor(CADENCE_BOSS, { chamberShieldPierceShare: 0.2 }));
    expect(pierced.survivalScore).toBeLessThan(base.survivalScore);
    expect(pierced.breakScore).toBe(base.breakScore);
    expect(pierced.dpsScore).toBe(base.dpsScore);
    expect(pierced.reasons.some((r) => r.includes('pierce 20%'))).toBe(true);
  });

  it('pierce with no shield equipped changes nothing', () => {
    const base = simulateBoss(inputFor(CADENCE_BOSS, { shield: null }));
    const pierced = simulateBoss(inputFor(CADENCE_BOSS, { shield: null, chamberShieldPierceShare: 0.5 }));
    expect(pierced.survivalScore).toBe(base.survivalScore);
  });
});

describe('counter stance through the Chef (processBossAttempt)', () => {
  function attemptRequest(overrides: Partial<BossAttemptRequest> = {}): BossAttemptRequest {
    return {
      playerId: '11111111-1111-4111-8111-111111111111',
      bossId: CADENCE_BOSS.id,
      attemptNonce: 424242,
      primary: makeWeapon(),
      secondary: null,
      heavy: null,
      ordnance: null,
      shield: makeShield(),
      classMod: null,
      relic: null,
      consumables: {},
      risk: RiskSetting.Balanced,
      playerLevel: CADENCE_BOSS.level,
      playerCredits: 10000,
      skillBonuses: {},
      pityCount: 0,
      ...overrides,
    } as BossAttemptRequest;
  }

  it('the priced stance echoes onto the attempt result record', () => {
    const out = processBossAttempt(attemptRequest({ counterStance: 'guard' }));
    expect(out.result.counterStance).toEqual({ stance: 'guard', specialName: CADENCE.specialName });
    expect(out.result.reasons.some((r) => r.includes('Guard Special'))).toBe(true);
  });

  it('no stance — no echo, the record shape is the shipped one', () => {
    const out = processBossAttempt(attemptRequest());
    expect(out.result.counterStance).toBeUndefined();
  });
});

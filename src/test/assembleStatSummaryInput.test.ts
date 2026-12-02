/**
 * assembleStatSummaryInput — the ONE summary-input assembly.
 *
 * Pins: the class-mod boost fold (the truth fix), slot-exact
 * overrides for hypothetical loadouts, and field-for-field parity
 * with the hand-rolled assembly this helper replaced (the
 * assembly-drift pin: a future second assembly cannot land quietly
 * because this helper's output shape is locked here).
 */
import { describe, expect, it } from 'vitest';
import { assembleStatSummaryInput, type StatSummaryAssemblyState } from '@/lib/stats/assembleStatSummaryInput';
import { computeSkillBonuses, effectiveSkillPoints } from '@/lib/skills/skillBonuses';
import { applySynergyModifiers, resolveBuildSynergies } from '@/content/buildSynergies';
import { buildCharacterMechanicsSnapshot } from '@/lib/mechanics/buildCharacterMechanicsSnapshot';
import { buildCharacterStatSummary } from '@/lib/stats/characterStats';
import { simulateBoss } from '@/lib/simulation/bossSimulator';
import { REGION_1_BOSSES } from '@/constants/bosses';
import { RiskSetting } from '@/types/game';
import { DropSource, Element, Manufacturer, Rarity, WeaponType } from '@/types/game';
import type { ClassMod, Weapon } from '@/types/items';
import type { PlayerProfile } from '@/types/player';

const player: PlayerProfile = {
  id: 'test-player',
  name: 'Test Hunter',
  level: 10,
  xp: 0,
  credits: 0,
  scrap: 0,
  cacheKeys: 0,
  cacheRankTokens: 0,
  cacheRankSpends: {},
  vehicleFuel: 0,
  legendaryCores: 0,
  currentZoneId: 'zone-1',
  highestZoneId: 'zone-1',
  offlineCapHours: 8,
  lastClaimTime: 0,
  deathFeeInsurance: false,
  consumables: {},
  consumableBatches: [],
  materials: {},
  essences: {},
  workshopQueues: [],
  lastWorkshopTick: 0,
  lastClaimedTick: 0,
};

function weapon(id: string, overrides: Partial<Weapon> = {}): Weapon {
  return {
    id, name: id, level: 5, rarity: Rarity.Rare,
    weaponType: WeaponType.SMG, manufacturer: Manufacturer.HelixWorks,
    element: Element.Kinetic, rollQuality: 50, baseDamage: 50, attackSpeed: 2,
    critChance: 0.1, critDamage: 1.5, statusChance: 0.1, statusDamage: 0.5,
    bossDamageMod: 0, waveDamageMod: 0, shieldDamageMod: 0.5, armorDamageMod: 0.5,
    offlineEarningsMod: 0, rareDropChanceMod: 0, scrapYieldMod: 0,
    parts: [], affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false,
    pixelSeed: 1, combatPower: 100, bossPower: 100, farmPower: 100, economyScore: 0,
    ...overrides,
  };
}

function classMod(id: string, overrides: Partial<ClassMod> = {}): ClassMod {
  return {
    id, name: id, level: 5, rarity: Rarity.Rare,
    treeBonus: 'Scavenger', nodeBoosts: { scav_idle_1: 2 },
    affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false,
    ...overrides,
  };
}

const wornMod = classMod('worn-mod');
const spent = { scav_idle_1: 2, gs_dmg_1: 3 };

function state(overrides: Partial<StatSummaryAssemblyState> = {}): StatSummaryAssemblyState {
  return {
    player,
    weapons: [weapon('primary-gun'), undefined, weapon('heavy-gun')],
    classMod: wornMod,
    spent,
    classModBoosts: { treeBonus: wornMod.treeBonus, nodeBoosts: { ...wornMod.nodeBoosts } },
    medKitBuffer: 25,
    ...overrides,
  };
}

describe('assembleStatSummaryInput', () => {
  it('folds class-mod boosts through effectiveSkillPoints (the truth fix)', () => {
    const input = assembleStatSummaryInput(state());
    // scav_idle_1: 2 spent + 2 nodeBoost, then the Scavenger
    // treeBonus +1 (capped at maxPoints 5) = 5. gs_dmg_1 is a
    // Gunslinger node: untouched by the Scavenger folds, stays 3.
    expect(input.spentSkills.scav_idle_1).toBe(5);
    expect(input.spentSkills.gs_dmg_1).toBe(3);
    expect(input.spentSkills).toEqual(
      effectiveSkillPoints(spent, { treeBonus: 'Scavenger', nodeBoosts: { scav_idle_1: 2 } }),
    );
  });

  it('with no boosts the spent map passes through as effective points unchanged', () => {
    const input = assembleStatSummaryInput(state({ classMod: undefined, classModBoosts: { nodeBoosts: {} } }));
    expect(input.spentSkills).toEqual(spent);
  });

  it('matches the replaced hand-rolled assembly field-for-field (drift pin)', () => {
    const s = state();
    const input = assembleStatSummaryInput(s);
    expect(input).toEqual({
      player: s.player,
      weapons: s.weapons,
      shield: undefined,
      classMod: s.classMod,
      relic: undefined,
      ordnance: undefined,
      spentSkills: effectiveSkillPoints(s.spent, s.classModBoosts),
      boss: undefined,
      activeBuffs: undefined,
      consumableMods: undefined,
      consumableInventory: undefined,
      medKitBuffer: 25,
    });
  });

  it('a weapon override is slot-exact: secondary fills the hole, primary and heavy untouched', () => {
    const candidate = weapon('candidate-gun');
    const input = assembleStatSummaryInput(state(), { slot: 'secondary', item: candidate });
    expect(input.weapons[0]?.id).toBe('primary-gun');
    expect(input.weapons[1]?.id).toBe('candidate-gun');
    expect(input.weapons[2]?.id).toBe('heavy-gun');
  });

  it('a weapon override with null prices the slot empty', () => {
    const input = assembleStatSummaryInput(state(), { slot: 'primary', item: null });
    expect(input.weapons[0]).toBeUndefined();
    expect(input.weapons[2]?.id).toBe('heavy-gun');
  });

  it('a classMod override re-derives boosts from the CANDIDATE mod, not the worn one', () => {
    const candidate = classMod('candidate-mod', { treeBonus: 'Gunslinger', nodeBoosts: { gs_dmg_1: 2 } });
    const input = assembleStatSummaryInput(state(), { slot: 'classMod', item: candidate });
    expect(input.classMod?.id).toBe('candidate-mod');
    // Candidate boosts: gs_dmg_1 nodeBoost +2 (3 spent -> 5) and the
    // Gunslinger treeBonus +1 capped at maxPoints 5 -> still 5.
    // The worn mod's scav_idle_1 boost is GONE: 2 spent, no fold.
    expect(input.spentSkills.gs_dmg_1).toBe(5);
    expect(input.spentSkills.scav_idle_1).toBe(2);
  });

  it('a classMod override with null strips all boosts', () => {
    const input = assembleStatSummaryInput(state(), { slot: 'classMod', item: null });
    expect(input.classMod).toBeUndefined();
    expect(input.spentSkills).toEqual(spent);
  });

  it('a non-classMod override leaves the worn mod and its boosts in place', () => {
    const input = assembleStatSummaryInput(state(), { slot: 'shield', item: null });
    expect(input.classMod?.id).toBe('worn-mod');
    expect(input.spentSkills.scav_idle_1).toBe(5);
  });
});

describe('audit HTR-05 — boss-context summaries carry the sim numbers', () => {
  it('injects bossSimDps / bossSimShieldBreak equal to simulateBoss on the same loadout', () => {
    const boss = REGION_1_BOSSES[0];
    // Speed nodes maxed: the approximation weights attackSpeed at
    // ×1.0, the sim's composite at ×0.3 — the worked divergence.
    const s = state({ boss, spent: { gs_speed_1: 5, gs_speed_2: 5 } });
    const input = assembleStatSummaryInput(s);
    const sim = simulateBoss({
      primary: s.weapons[0] ?? null,
      secondary: s.weapons[1] ?? null,
      heavy: s.weapons[2] ?? null,
      ordnance: null,
      shield: null,
      classMod: s.classMod ?? null,
      relic: null,
      consumables: {},
      risk: RiskSetting.Balanced,
      boss,
      playerLevel: s.player.level,
      // PR-11: the assembly folds build synergies onto the record
      // (this fixture's two HelixWorks weapons light the 2-pc shield
      // breakpoint) — the expected sim folds the same resolution
      // through the same public helpers.
      skillBonuses: applySynergyModifiers(
        computeSkillBonuses(s.spent, s.classModBoosts),
        resolveBuildSynergies(
          { weapons: s.weapons, classMod: s.classMod },
          effectiveSkillPoints(s.spent, s.classModBoosts),
        ).modifiers,
      ),
    });
    expect(input.bossSimDps).toBeCloseTo(sim.effectiveDPS, 6);
    expect(input.bossSimShieldBreak).toBeCloseTo(sim.shieldBreakValue, 6);

    // The printed Totals metrics are the sim's numbers (within 1%).
    const summary = buildCharacterStatSummary(input);
    const bossMetric = summary.all.find((m) => m.key === 'boss')!;
    expect(Math.abs(bossMetric.value - sim.effectiveDPS) / sim.effectiveDPS).toBeLessThan(0.01);
    const breakMetric = summary.all.find((m) => m.key === 'shieldBreak')!;
    expect(Math.abs(breakMetric.value - sim.shieldBreakValue) / Math.max(1, sim.shieldBreakValue)).toBeLessThan(0.01);

    // And the approximation the overrides replace genuinely disagrees
    // on this build — the tripwire is not vacuous.
    const approx = buildCharacterMechanicsSnapshot({ ...input, bossSimDps: undefined, bossSimShieldBreak: undefined });
    expect(Math.abs(approx.simulatedBossDps.value - sim.effectiveDPS) / sim.effectiveDPS).toBeGreaterThan(0.01);
  });

  it('no boss in context → no overrides (standing Totals unchanged)', () => {
    const input = assembleStatSummaryInput(state());
    expect(input.bossSimDps).toBeUndefined();
    expect(input.bossSimShieldBreak).toBeUndefined();
  });
});

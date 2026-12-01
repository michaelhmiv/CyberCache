/**
 * PR-11 — manufacturer gear-set breakpoints & Overclock Combos.
 *
 * Pins:
 *  - the content census (6 makers × 2/4-pc, 10 combos, all ids real);
 *  - the resolver (counting, breakpoints, combo gating on EFFECTIVE
 *    points, legacy untagged gear invisible);
 *  - snapshot ↔ Chef parity: the same build resolves to the same
 *    modifiers on the client snapshot, in the server derivation
 *    (skillBonusesFromRecords), and in the boss simulator's output;
 *  - The Trade breakpoint/combo crossing lines;
 *  - the ChestScreen reveal breakpoint chip;
 *  - the balance band: no single breakpoint or combo may swing a
 *    mid-tier boss sim's effective DPS by more than the stated rail.
 */
import { describe, expect, it } from 'vitest';
import {
  MANUFACTURER_SYNERGIES,
  OVERCLOCK_COMBOS,
  applySynergyModifiers,
  resolveBuildSynergies,
  synergyCompositeDps,
  type SynergyGearInput,
} from '@/content/buildSynergies';
import { LEGENDARY_EFFECTS } from '@/constants/legendaryEffects';
import { SKILL_NODES } from '@/constants/skillTrees';
import { REGION_1_BOSSES } from '@/constants/bosses';
import { buildCharacterMechanicsSnapshot } from '@/lib/mechanics/buildCharacterMechanicsSnapshot';
import { computeHunterSkillBonuses, effectivePointsForHunter } from '@/lib/hunters/hunters';
import { simulateBoss } from '@/lib/simulation/bossSimulator';
import { skillBonusesFromRecords, synergyModifiersFromRecords } from '@/server/gameplay/serverLoadout';
import { assembleStatSummaryInput, type StatSummaryAssemblyState } from '@/lib/stats/assembleStatSummaryInput';
import { buildSwapComparison } from '@/lib/stats/buildSwapComparison';
import { qualifiedActionSkillTrees } from '@/content/actionSkills';
import { buildRevealBreakpointChip } from '@/lib/gear/revealSynergyChips';
import { DropSource, Element, Manufacturer, Rarity, RiskSetting, WeaponType } from '@/types/game';
import type { ClassMod, GearItem, Ordnance, Relic, Shield, Weapon } from '@/types/items';
import type { PlayerProfile } from '@/types/player';

function makeWeapon(overrides: Partial<Weapon> = {}): Weapon {
  return {
    id: 'w', name: 'Test Weapon', level: 10, rarity: Rarity.Epic,
    weaponType: WeaponType.SMG, manufacturer: Manufacturer.Prismatek,
    element: Element.Kinetic, rollQuality: 50, baseDamage: 100, attackSpeed: 5,
    critChance: 0.2, critDamage: 1.5, statusChance: 0.1, statusDamage: 1.0,
    bossDamageMod: 0, waveDamageMod: 0, shieldDamageMod: 0, armorDamageMod: 0,
    offlineEarningsMod: 0, rareDropChanceMod: 0, scrapYieldMod: 0,
    parts: [], affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false,
    pixelSeed: 0, combatPower: 0, bossPower: 0, farmPower: 0, economyScore: 0,
    ...overrides,
  };
}

function makeShield(overrides: Partial<Shield> = {}): Shield {
  return {
    id: 's', name: 'Test Shield', level: 10, rarity: Rarity.Epic,
    hp: 500, rechargeRate: 25, mitigation: 0.1, element: Element.Kinetic,
    affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false, pixelSeed: 0,
    ...overrides,
  };
}

function makeClassMod(overrides: Partial<ClassMod> = {}): ClassMod {
  return {
    id: 'cm', name: 'Test Mod', level: 10, rarity: Rarity.Epic,
    treeBonus: 'Gunslinger', nodeBoosts: {},
    affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false,
    ...overrides,
  };
}

function makeRelic(overrides: Partial<Relic> = {}): Relic {
  return {
    id: 'r', name: 'Test Relic', level: 10, rarity: Rarity.Epic,
    affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false,
    ...overrides,
  };
}

function makeOrdnance(overrides: Partial<Ordnance> = {}): Ordnance {
  return {
    id: 'o', name: 'Test Ordnance', level: 10, rarity: Rarity.Epic,
    damage: 200, shieldDamage: 100, armorDamage: 100, element: Element.Shock,
    effect: 'Shock', affixes: [], sourceTag: DropSource.WorldDrop, isLocked: false, pixelSeed: 0,
    ...overrides,
  };
}

/** Four Prismatek pieces (3 weapons + shield) — a full 4-pc set. */
function prismatekSet(): SynergyGearInput {
  return {
    weapons: [
      makeWeapon({ id: 'w1' }),
      makeWeapon({ id: 'w2' }),
      makeWeapon({ id: 'w3' }),
    ],
    shield: makeShield({ manufacturer: Manufacturer.Prismatek }),
  };
}

describe('content census', () => {
  it('defines 2-pc and 4-pc breakpoints for all six manufacturers', () => {
    expect(MANUFACTURER_SYNERGIES).toHaveLength(6);
    expect(new Set(MANUFACTURER_SYNERGIES.map((d) => d.manufacturer)).size).toBe(6);
    for (const def of MANUFACTURER_SYNERGIES) {
      expect(def.breakpoints.map((b) => b.pieces)).toEqual([2, 4]);
      for (const bp of def.breakpoints) {
        expect(bp.name.length).toBeGreaterThan(0);
        expect(bp.hook.length).toBeGreaterThan(0);
        expect(Object.keys(bp.modifiers).length).toBeGreaterThan(0);
      }
    }
  });

  it('defines 8–12 combos, each pairing a real legendary effect with a real skill node at its cap', () => {
    expect(OVERCLOCK_COMBOS.length).toBeGreaterThanOrEqual(8);
    expect(OVERCLOCK_COMBOS.length).toBeLessThanOrEqual(12);
    const effectIds = new Set(LEGENDARY_EFFECTS.map((e) => e.id));
    for (const combo of OVERCLOCK_COMBOS) {
      expect(effectIds.has(combo.legendaryEffectId)).toBe(true);
      const node = SKILL_NODES.find((n) => n.id === combo.skillNodeId);
      expect(node, combo.skillNodeId).toBeDefined();
      expect(combo.requiredPoints).toBe(node!.maxPoints);
    }
    // Every skill tree carries at least one combo.
    const trees = new Set(OVERCLOCK_COMBOS.map((c) => c.skillNodeId.split('_')[0]));
    expect(trees).toEqual(new Set(['gs', 'demo', 'scav', 'fix']));
  });
});

describe('resolver', () => {
  it('counts tagged items across all seven slots; legacy untagged items do not count', () => {
    const gear = prismatekSet();
    gear.relic = makeRelic({ manufacturer: Manufacturer.Prismatek });
    gear.ordnance = makeOrdnance({}); // no manufacturer field — legacy shape
    const res = resolveBuildSynergies(gear, {});
    expect(res.counts[Manufacturer.Prismatek]).toBe(5);
    expect(res.activeSynergies.map((s) => s.pieces)).toEqual([2, 4]);
  });

  it('activates nothing below two pieces', () => {
    const res = resolveBuildSynergies({ weapons: [makeWeapon({})] }, {});
    expect(res.activeSynergies).toHaveLength(0);
    expect(res.modifiers).toEqual({});
  });

  it('gates combos on the effect riding an equipped weapon AND effective points at the node cap', () => {
    const gear: SynergyGearInput = {
      weapons: [makeWeapon({ legendaryEffectId: 'the_accountant' })],
    };
    expect(resolveBuildSynergies(gear, {}).activeCombos).toHaveLength(0);
    expect(resolveBuildSynergies(gear, { gs_major_3: 1 }).activeCombos.map((c) => c.id)).toEqual(['full_ledger']);
    // Effect in the vault (not equipped) completes nothing.
    expect(resolveBuildSynergies({ weapons: [makeWeapon({})] }, { gs_major_3: 1 }).activeCombos).toHaveLength(0);
  });

  it('sums breakpoint and combo modifiers into one record', () => {
    const base = prismatekSet();
    const gear: SynergyGearInput = {
      ...base,
      weapons: [makeWeapon({ id: 'w1', legendaryEffectId: 'the_accountant' }), base.weapons![1], base.weapons![2]],
    };
    const res = resolveBuildSynergies(gear, { gs_major_3: 1 });
    // Prismatek 2-pc (+5% crit) + 4-pc (+40% crit dmg, +5% crit) + Full Ledger (+6% crit, +25% crit dmg)
    expect(res.modifiers.critChance).toBeCloseTo(0.16);
    expect(res.modifiers.critDamage).toBeCloseTo(0.65);
  });
});

describe('snapshot ↔ Chef parity', () => {
  const player = { level: 20, cacheRankSpends: {} };

  it('snapshot exposes the same resolution the resolver produces', () => {
    const gear = prismatekSet();
    const snapshot = buildCharacterMechanicsSnapshot({
      player,
      weapons: gear.weapons as Weapon[],
      shield: gear.shield ?? undefined,
      spentSkills: { gs_major_3: 1 },
    });
    expect(snapshot.synergyCounts[Manufacturer.Prismatek]).toBe(4);
    expect(snapshot.activeSynergies.map((s) => s.pieces)).toEqual([2, 4]);
    const expected = resolveBuildSynergies(gear, { gs_major_3: 1 });
    expect(snapshot.synergyModifiers).toEqual(expected.modifiers);
    // The roaming fold carries a named synergy contribution at the composite weight.
    const line = snapshot.roamingDps.contributions.find((c) => c.stat === 'synergyDps');
    expect(line).toBeDefined();
    expect(line!.value).toBeGreaterThan(0);
  });

  it('server derivation folds the identical modifiers into the bonus record', () => {
    const gear = prismatekSet();
    const flat: GearItem[] = [
      ...(gear.weapons as Weapon[]),
      gear.shield as Shield,
    ];
    const spends = { gs_major_3: 1 };
    const fromRecords = synergyModifiersFromRecords(flat, spends, { active_hunter_id: 'vesper' });
    expect(fromRecords).toEqual(resolveBuildSynergies(gear, spends).modifiers);

    const base = computeHunterSkillBonuses(spends, { nodeBoosts: {} }, 'vesper');
    const derived = skillBonusesFromRecords(flat, spends, { active_hunter_id: 'vesper' });
    expect(derived.dps).toBeCloseTo((base.dps ?? 0) + synergyCompositeDps(fromRecords));
    expect(derived.critChance).toBeCloseTo((base.critChance ?? 0) + (fromRecords.critChance ?? 0));
  });

  it('a class-mod node boost completes a combo server-side (effective points, not raw spends)', () => {
    // No raw spend in gs_major_3 — the equipped mod's +1 boost is the
    // only point. The combo must still complete: the derivation reads
    // cc_skill_effective_points semantics, exactly like the SQL twin.
    const gear: GearItem[] = [
      makeWeapon({ id: 'w1', legendaryEffectId: 'the_accountant' }),
      makeClassMod({ id: 'cm1', nodeBoosts: { gs_major_3: 1 } }),
    ];
    const mods = synergyModifiersFromRecords(gear, {}, { active_hunter_id: 'vesper' });
    expect(mods.critChance).toBeCloseTo(0.06);
    expect(mods.critDamage).toBeCloseTo(0.25);
    // Without the mod, the same records complete nothing.
    const bare = synergyModifiersFromRecords([gear[0]], {}, { active_hunter_id: 'vesper' });
    expect(bare).toEqual({});
  });

  it('boss sim output is identical for the server-derived and client-folded records', () => {
    const gear = prismatekSet();
    const flat: GearItem[] = [...(gear.weapons as Weapon[]), gear.shield as Shield];
    const spends = { gs_major_3: 1 };
    const boss = REGION_1_BOSSES[0];
    const serverRecord = skillBonusesFromRecords(flat, spends, { active_hunter_id: 'vesper' });
    const clientRecord = applySynergyModifiers(
      computeHunterSkillBonuses(spends, { nodeBoosts: {} }, 'vesper'),
      resolveBuildSynergies(gear, spends).modifiers,
    );
    const simInput = {
      primary: gear.weapons![0]!, secondary: gear.weapons![1]!, heavy: gear.weapons![2]!,
      ordnance: null, shield: gear.shield!, classMod: null, relic: null,
      consumables: {}, risk: RiskSetting.Balanced, boss, playerLevel: 20,
    };
    const serverSim = simulateBoss({ ...simInput, skillBonuses: serverRecord });
    const clientSim = simulateBoss({ ...simInput, skillBonuses: clientRecord });
    expect(clientSim.effectiveDPS).toBeCloseTo(serverSim.effectiveDPS, 6);
    // And synergy actually moves the fight vs the unfolded record.
    const baseSim = simulateBoss({
      ...simInput,
      skillBonuses: computeHunterSkillBonuses(spends, { nodeBoosts: {} }, 'vesper'),
    });
    expect(serverSim.effectiveDPS).toBeGreaterThan(baseSim.effectiveDPS);
  });
});

describe('The Trade crossings', () => {
  const tradePlayer: PlayerProfile = {
    id: 'p', name: 'T', level: 10, xp: 0, credits: 0, scrap: 0, cacheKeys: 0,
    legendaryCores: 0, cacheRankTokens: 0, cacheRankSpends: {}, vehicleFuel: 0,
    currentZoneId: 'z', highestZoneId: 'z', offlineCapHours: 8, lastClaimTime: 0,
    deathFeeInsurance: false, consumables: {}, consumableBatches: [], materials: {},
    essences: {}, workshopQueues: [], lastWorkshopTick: 0, lastClaimedTick: 0,
  };

  function tradeState(weapons: Weapon[], shield?: Shield): StatSummaryAssemblyState {
    return {
      player: tradePlayer,
      weapons,
      shield,
      spent: {},
      classModBoosts: { nodeBoosts: {} },
    };
  }

  it('prints Activates on completion and Breaks on loss', () => {
    // Three Prismatek weapons worn (2-pc live); the 4-pc crossing is
    // the SHIELD swap — the loadout's fourth tagged slot.
    const three = [0, 1, 2].map((i) => makeWeapon({ id: `p${i}` }));
    const plainShield = makeShield({ id: 'sh0' });
    const setShield = makeShield({ id: 'sh1', manufacturer: Manufacturer.Prismatek });
    const state = tradeState(three, plainShield);
    const comparison = buildSwapComparison(
      assembleStatSummaryInput(state),
      assembleStatSummaryInput(state, { slot: 'shield', item: setShield }),
      {
        currentItem: plainShield,
        candidateItem: setShield,
        spent: {},
        currentQualified: qualifiedActionSkillTrees({}),
        candidateQualified: qualifiedActionSkillTrees({}),
      },
    );
    expect(comparison.gains.some((l) => l.kind === 'note' && l.text.startsWith('Activates Prismatek 4-pc'))).toBe(true);

    const stateSet = tradeState(three, setShield);
    const breakComparison = buildSwapComparison(
      assembleStatSummaryInput(stateSet),
      assembleStatSummaryInput(stateSet, { slot: 'shield', item: plainShield }),
      {
        currentItem: setShield,
        candidateItem: plainShield,
        spent: {},
        currentQualified: qualifiedActionSkillTrees({}),
        candidateQualified: qualifiedActionSkillTrees({}),
      },
    );
    expect(breakComparison.losses.some((l) => l.kind === 'note' && l.text.startsWith('Breaks Prismatek 4-pc'))).toBe(true);
  });

  it('prints combo completion and drop lines', () => {
    const plain = makeWeapon({ id: 'g0' });
    const ledger = makeWeapon({ id: 'g1', legendaryEffectId: 'the_accountant' });
    const state: StatSummaryAssemblyState = {
      player: tradePlayer,
      weapons: [plain],
      spent: { gs_major_3: 1 },
      classModBoosts: { nodeBoosts: {} },
    };
    const comparison = buildSwapComparison(
      assembleStatSummaryInput(state),
      assembleStatSummaryInput(state, { slot: 'primary', item: ledger }),
      {
        currentItem: plain,
        candidateItem: ledger,
        spent: { gs_major_3: 1 },
        currentQualified: qualifiedActionSkillTrees({ gs_major_3: 1 }),
        candidateQualified: qualifiedActionSkillTrees({ gs_major_3: 1 }),
      },
    );
    expect(comparison.gains.some((l) => l.kind === 'note' && l.text === 'Completes combo Full Ledger')).toBe(true);
  });
});

describe('reveal breakpoint chip', () => {
  it('names the crossing only when the revealed piece completes a breakpoint', () => {
    const equipped = [0, 1, 2].map((i) => makeWeapon({ id: `e${i}` }));
    const candidate = makeWeapon({ id: 'new' });
    const chip = buildRevealBreakpointChip(candidate, equipped);
    expect(chip?.label).toBe('Completes Prismatek 4-pc');
    // Already at 4 — no crossing.
    expect(buildRevealBreakpointChip(candidate, [...equipped, makeWeapon({ id: 'e3' })])).toBeNull();
    // Untagged legacy candidate — no chip.
    const legacy = makeWeapon({ id: 'old' });
    delete (legacy as Partial<Weapon>).manufacturer;
    expect(buildRevealBreakpointChip(legacy, equipped)).toBeNull();
  });
});

describe('balance band', () => {
  const boss = REGION_1_BOSSES[REGION_1_BOSSES.length - 1];
  type Hunter = 'vesper' | 'silas' | 'josie' | 'doc';
  function simDps(gear: SynergyGearInput, spends: Record<string, number>, hunter: Hunter = 'vesper'): number {
    const weapons = (gear.weapons ?? []).filter((w): w is Weapon => !!w);
    const record = applySynergyModifiers(
      computeHunterSkillBonuses(spends, { nodeBoosts: {} }, hunter),
      resolveBuildSynergies(gear, effectivePointsForHunter(spends, { nodeBoosts: {} }, hunter)).modifiers,
    );
    return simulateBoss({
      primary: weapons[0] ?? null, secondary: weapons[1] ?? null, heavy: weapons[2] ?? null,
      ordnance: gear.ordnance ?? null, shield: gear.shield ?? null,
      classMod: gear.classMod ?? null, relic: gear.relic ?? null,
      consumables: {}, risk: RiskSetting.Balanced, boss, playerLevel: 20,
      skillBonuses: record,
    }).effectiveDPS;
  }

  it('no single manufacturer set (2-pc + 4-pc together) swings boss DPS by more than 35%', () => {
    // Baseline: identical stats, four DIFFERENT makers — no breakpoint
    // active anywhere. Test: all four pieces in the maker's set.
    const mixed: SynergyGearInput = {
      weapons: [
        makeWeapon({ id: 'm0', manufacturer: Manufacturer.Redline }),
        makeWeapon({ id: 'm1', manufacturer: Manufacturer.Ironwood }),
        makeWeapon({ id: 'm2', manufacturer: Manufacturer.BlastForge }),
      ],
      shield: makeShield({ manufacturer: Manufacturer.HelixWorks }),
    };
    const base = simDps(mixed, {});
    for (const def of MANUFACTURER_SYNERGIES) {
      const set: SynergyGearInput = {
        weapons: [0, 1, 2].map((i) => makeWeapon({ id: `s${i}`, manufacturer: def.manufacturer })),
        shield: makeShield({ manufacturer: def.manufacturer }),
      };
      const swing = (simDps(set, {}) - base) / base;
      expect(swing, def.manufacturer).toBeGreaterThanOrEqual(0);
      expect(swing, def.manufacturer).toBeLessThan(0.35);
    }
  });

  it('no single combo swings boss DPS by more than 25%', () => {
    for (const combo of OVERCLOCK_COMBOS) {
      const hunter: Hunter = combo.skillNodeId.startsWith('demo') ? 'silas'
        : combo.skillNodeId.startsWith('scav') ? 'josie'
        : combo.skillNodeId.startsWith('fix') ? 'doc' : 'vesper';
      const gear: SynergyGearInput = {
        weapons: [makeWeapon({ id: 'c1', legendaryEffectId: combo.legendaryEffectId })],
      };
      const without = simDps(gear, {}, hunter);
      const withCombo = simDps(gear, { [combo.skillNodeId]: combo.requiredPoints }, hunter);
      const swing = (withCombo - without) / Math.max(1, without);
      expect(swing, combo.id).toBeLessThan(0.25);
    }
  });
});

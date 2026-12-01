/**
 * Chamber milestone mutators (PR-10, migration 0108) — the pins:
 *
 *  1. Content: the roster census (18 contracts, 6 per archetype),
 *     every def carrying real effect terms and a mechanics blurb.
 *  2. SQL parity: migration 0108's seeded definitions table matches
 *     the TS roster (ids / names / archetypes, in order), the offer
 *     ordering expression is the cc_hash_string twin of the TS
 *     derivation, the pick applier validates against the stored
 *     offer, and every run-ending path wipes both mutator fields.
 *  3. Offer determinism: endlessMutatorOffer is a pure function of
 *     (run id, depth, signed ids) — same inputs, same hand; signed
 *     contracts are never re-dealt.
 *  4. Engine folds (processEndlessEncounter): escrow multiplier
 *     math, enemy dps/pool scaling, the skill-bonus merge — and the
 *     no-mutator path resolving bit-identically to the shipped
 *     Chamber.
 *  5. Store mirror (InMemoryChefGameplayStore): the milestone deals
 *     the TS-mirror hand, the pick signs only what was offered
 *     (forged ids rejected), the offer resolves once, and run end —
 *     death or the depth cap — wipes offer + contracts clean.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ENDLESS_MUTATORS,
  endlessMutatorFold,
  endlessMutatorOffer,
  endlessMutatorsByIds,
} from '@/content/endless';
import { processEndlessEncounter, type EndlessEncounterRequest } from '../server/chef';
import { InMemoryChefGameplayStore } from '../server/gameplay/memory';
import { GameplayStoreError } from '../server/gameplay/store';
import { DropSource, Element, Manufacturer, Rarity, RiskSetting, WeaponType } from '@/types/game';
import type { Weapon } from '@/types/items';

const A = '11111111-1111-4111-8111-111111111111';

// ---------------------------------------------------------------------------
// 1. Content census
// ---------------------------------------------------------------------------

describe('mutator roster (content)', () => {
  it('holds 18 contracts, 6 per archetype, with unique ids', () => {
    expect(ENDLESS_MUTATORS.length).toBe(18);
    expect(new Set(ENDLESS_MUTATORS.map((d) => d.id)).size).toBe(18);
    for (const archetype of ['power', 'greed', 'pivot'] as const) {
      expect(ENDLESS_MUTATORS.filter((d) => d.archetype === archetype).length).toBe(6);
    }
  });

  it('every contract carries at least one real effect term and a mechanics blurb', () => {
    for (const def of ENDLESS_MUTATORS) {
      expect(Object.keys(def.effects).length).toBeGreaterThan(0);
      expect(def.blurb.length).toBeGreaterThan(10);
      // Intel discipline: contract copy states terms, never odds.
      expect(def.blurb).not.toMatch(/chance|odds|win|readiness/i);
      // Every greed contract pays a combat or survival price.
      if (def.archetype === 'greed') {
        const fx = def.effects;
        const price =
          (fx.survivalBonus ?? 0) < 0 ||
          (fx.shieldPierceShare ?? 0) > 0 ||
          (fx.enemyDpsMult ?? 1) > 1 ||
          (fx.enemyPoolMult ?? 1) > 1;
        expect(price, `${def.id} must carry a downside`).toBe(true);
        expect(fx.escrowMult ?? 1).toBeGreaterThan(1);
      }
    }
  });

  it('the plan examples are on the roster', () => {
    const fever = ENDLESS_MUTATORS.find((d) => d.id === 'escrow-fever')!;
    expect(fever.effects.escrowMult).toBe(1.4);
    expect(fever.effects.shieldPierceShare).toBe(0.2);
    expect(ENDLESS_MUTATORS.some((d) => (d.effects.critDpsBonus ?? 0) > 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 2. SQL parity pins (migration 0108)
// ---------------------------------------------------------------------------

describe('migration 0108 parity pins', () => {
  const migration = readFileSync(join(process.cwd(), 'db/migrations/0108_endless_mutators.sql'), 'utf8');

  it('seeds the definitions twin in roster order (id, name, archetype)', () => {
    const rows = [...migration.matchAll(/\('([a-z0-9-]+)', '([^']+)', '(power|greed|pivot)', (\d+)\)/g)].map(
      (m) => ({ id: m[1], name: m[2], archetype: m[3], sort: Number(m[4]) }),
    );
    expect(rows.length).toBe(ENDLESS_MUTATORS.length);
    rows.forEach((row, i) => {
      expect(row.id).toBe(ENDLESS_MUTATORS[i].id);
      expect(row.name).toBe(ENDLESS_MUTATORS[i].name);
      expect(row.archetype).toBe(ENDLESS_MUTATORS[i].archetype);
      expect(row.sort).toBe(i + 1);
    });
  });

  it('deals the offer by the cc_hash_string twin of the TS ordering, inside the encounter applier', () => {
    expect(migration).toContain("':mutators:'");
    expect(migration).toContain('public.cc_hash_string(v_run.id::text');
    expect(migration).toContain('public.endless_mutator_definitions');
    // Milestone cadence: every 5 depths (ENDLESS_MILESTONE_EVERY).
    expect(migration).toContain('_depth % 5 = 0');
  });

  it('the pick applier validates against the stored offer and ledgers the pick', () => {
    expect(migration).toContain('cc_pick_endless_mutator');
    expect(migration).toContain("raise exception 'Mutator is not in the pending offer'");
    expect(migration).toContain("pending_mutator_offer, '[]'::jsonb) ? _mutator_id");
  });

  it('the run snapshot carries both mutator fields', () => {
    expect(migration).toContain("'pending_mutator_offer', coalesce(run_row.pending_mutator_offer, '[]'::jsonb)");
    expect(migration).toContain("'active_mutators', coalesce(run_row.active_mutators, '[]'::jsonb)");
  });

  it('every run-ending path wipes both mutator fields', () => {
    // apply (death + cap), end (bank), start (abandon settle).
    const wipes = migration.match(/pending_mutator_offer = '(\[\])'::jsonb|pending_mutator_offer := '(\[\])'::jsonb/g) ?? [];
    expect(wipes.length).toBeGreaterThanOrEqual(3);
    expect(migration).toContain("v_run.pending_mutator_offer := '[]'::jsonb");
    expect(migration).toContain("v_run.active_mutators := '[]'::jsonb");
  });
});

// ---------------------------------------------------------------------------
// 3. Offer determinism + fold math
// ---------------------------------------------------------------------------

describe('endlessMutatorOffer determinism', () => {
  const RUN = '12345678-1234-4234-8234-1234567890ab';

  it('same run + depth + signed set deals the identical hand, every time', () => {
    const first = endlessMutatorOffer(RUN, 5, []);
    expect(first.length).toBe(3);
    expect(new Set(first).size).toBe(3);
    for (let i = 0; i < 25; i++) {
      expect(endlessMutatorOffer(RUN, 5, [])).toEqual(first);
    }
    for (const id of first) {
      expect(ENDLESS_MUTATORS.some((d) => d.id === id)).toBe(true);
    }
  });

  it('signed contracts are never re-dealt; the hand refills from the rest of the roster', () => {
    const signed = endlessMutatorOffer(RUN, 5, []);
    const next = endlessMutatorOffer(RUN, 10, signed);
    expect(next.length).toBe(3);
    for (const id of next) expect(signed).not.toContain(id);
    // Sign almost everything: the offer shrinks to what remains.
    const almostAll = ENDLESS_MUTATORS.slice(0, 16).map((d) => d.id);
    const tail = endlessMutatorOffer(RUN, 15, almostAll);
    expect(tail.length).toBe(2);
    expect(new Set(tail)).toEqual(new Set(ENDLESS_MUTATORS.slice(16).map((d) => d.id)));
  });

  it('different runs deal different hands (the seed is the run)', () => {
    const hands = new Set<string>();
    for (let i = 0; i < 12; i++) {
      hands.add(endlessMutatorOffer(`run-seed-${i}`, 5, []).join(','));
    }
    expect(hands.size).toBeGreaterThan(6);
  });
});

describe('endlessMutatorFold math', () => {
  it('composes terms the way the engine prices them', () => {
    const fold = endlessMutatorFold(endlessMutatorsByIds(['escrow-fever', 'bunker-doctrine', 'redline-overdrive']));
    expect(fold.escrowMult).toBeCloseTo(1.4 * 0.75, 10);
    expect(fold.shieldPierceShare).toBeCloseTo(0.2, 10);
    expect(fold.skillBonuses.survival).toBeCloseTo(0.35, 10);
    expect(fold.skillBonuses.dps).toBeCloseTo(0.15, 10);
    expect(fold.xpMult).toBe(1);
  });

  it('the empty fold is the identity on every term', () => {
    const fold = endlessMutatorFold([]);
    expect(fold).toEqual({
      skillBonuses: { dps: 0, shieldBreak: 0, armorBreak: 0, survival: 0, critDpsBonus: 0 },
      shieldPierceShare: 0,
      enemyDpsMult: 1,
      enemyPoolMult: 1,
      escrowMult: 1,
      xpMult: 1,
    });
  });

  it('unknown ids resolve to nothing (a forged id folds to the identity)', () => {
    expect(endlessMutatorsByIds(['not-a-mutator'])).toEqual([]);
    expect(endlessMutatorFold(endlessMutatorsByIds(['not-a-mutator']))).toEqual(endlessMutatorFold([]));
  });
});

// ---------------------------------------------------------------------------
// 4. Engine folds (processEndlessEncounter)
// ---------------------------------------------------------------------------

function strongWeapon(): Weapon {
  return {
    id: 'mutator-test-gun',
    name: 'Mutator Test Gun',
    level: 50,
    rarity: Rarity.Legendary,
    weaponType: WeaponType.SMG,
    manufacturer: Manufacturer.Redline,
    element: Element.Fire,
    rollQuality: 100,
    baseDamage: 10000,
    attackSpeed: 10,
    critChance: 0.5,
    critDamage: 2,
    statusChance: 0,
    statusDamage: 0,
    bossDamageMod: 2,
    waveDamageMod: 0,
    shieldDamageMod: 1,
    armorDamageMod: 1,
    offlineEarningsMod: 0,
    rareDropChanceMod: 0,
    scrapYieldMod: 0,
    parts: [],
    affixes: [],
    sourceTag: DropSource.WorldDrop,
    isLocked: false,
    pixelSeed: 1,
    combatPower: 0,
    bossPower: 0,
    farmPower: 0,
    economyScore: 0,
  } as Weapon;
}

function engineRequest(runId: string, overrides: Partial<EndlessEncounterRequest> = {}): EndlessEncounterRequest {
  return {
    playerId: A,
    runId,
    startLevel: 20,
    depth: 3,
    playerLevel: 50,
    playerCredits: 10000,
    consumables: {},
    risk: RiskSetting.Balanced,
    pityCount: 0,
    primary: strongWeapon(),
    secondary: null,
    heavy: null,
    ordnance: null,
    shield: null,
    classMod: null,
    relic: null,
    skillBonuses: {},
    ...overrides,
  } as EndlessEncounterRequest;
}

describe('engine mutator folds (processEndlessEncounter)', () => {
  it('enemy-side contracts scale the encounter def itself', () => {
    const base = processEndlessEncounter(engineRequest('fold-run'));
    const harder = processEndlessEncounter(engineRequest('fold-run', { activeMutatorIds: ['double-or-nothing'] }));
    expect(harder.encounter.dps).toBe(Math.round(base.encounter.dps * 1.25));
    expect(harder.encounter.health).toBe(base.encounter.health);
    const tougher = processEndlessEncounter(engineRequest('fold-run', { activeMutatorIds: ['scrap-magnet'] }));
    expect(tougher.encounter.health).toBe(Math.round(base.encounter.health * 1.15));
    expect(tougher.encounter.shield).toBe(Math.round(base.encounter.shield * 1.15));
    expect(tougher.encounter.dps).toBe(base.encounter.dps);
  });

  it('a damage contract raises the telemetry DPS through the merged skill bonuses', () => {
    const base = processEndlessEncounter(engineRequest('fold-run'));
    const boosted = processEndlessEncounter(engineRequest('fold-run', { activeMutatorIds: ['redline-overdrive'] }));
    expect(boosted.telemetry.effectiveDps).toBeGreaterThan(base.telemetry.effectiveDps);
    expect(boosted.result.activeMutators).toEqual([{ id: 'redline-overdrive', name: 'Redline Overdrive' }]);
  });

  it('escrow multiplier math: a signed yield contract scales every escrow currency', () => {
    // Find a run seed where the depth clears with AND without the
    // contract (the victory roll stream is mutator-independent; the
    // contract's pierce can only move the chance across the roll).
    let found: { base: ReturnType<typeof processEndlessEncounter>; boosted: ReturnType<typeof processEndlessEncounter> } | null = null;
    for (let i = 0; i < 40 && !found; i++) {
      const runId = `escrow-math-${i}`;
      const base = processEndlessEncounter(engineRequest(runId));
      if (!base.result.victory) continue;
      const boosted = processEndlessEncounter(engineRequest(runId, { activeMutatorIds: ['escrow-fever'] }));
      if (boosted.result.victory) found = { base, boosted };
    }
    expect(found).not.toBeNull();
    const { base, boosted } = found!;
    // escrow-fever: escrow ×1.4 on all three currencies (rounding at
    // the final fold can move a unit either way — the band is ±1.5).
    for (const key of ['credits', 'xp', 'scrap'] as const) {
      expect(Math.abs(boosted.rewards[key] - base.rewards[key] * 1.4)).toBeLessThanOrEqual(1.5);
      expect(boosted.rewards[key]).toBeGreaterThan(base.rewards[key]);
    }
  });

  it('no contracts — the encounter resolves exactly as the shipped Chamber', () => {
    const plain = processEndlessEncounter(engineRequest('fold-run'));
    const empty = processEndlessEncounter(engineRequest('fold-run', { activeMutatorIds: [] }));
    expect(empty).toEqual(plain);
    expect(plain.result.activeMutators).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 5. Store mirror (InMemoryChefGameplayStore)
// ---------------------------------------------------------------------------

describe('mutator draft lifecycle (in-memory store twin)', () => {
  let nonceCounter = 0;
  const nonce = (kind: string) => `mutator-test-${kind}-${++nonceCounter}-abcdefgh`;

  async function startRun(store: InMemoryChefGameplayStore): Promise<string> {
    const started = await store.startEndlessRun(A, {
      nonce: nonce('start'),
      risk: 'Balanced',
      preparedConsumables: {},
      entryFee: 0,
      deathPayoutFraction: 0.5,
    });
    return (started.run as { id: string }).id;
  }

  async function applyDepth(
    store: InMemoryChefGameplayStore,
    runId: string,
    depth: number,
    victory: boolean,
    capReached = false,
  ): Promise<Record<string, unknown>> {
    return (await store.applyEndlessEncounter(A, {
      nonce: nonce('encounter'),
      runId,
      depth,
      victory,
      rewards: { xp: 10, credits: 10, scrap: 1 },
      encounter: {},
      milestoneDrop: victory && depth % 5 === 0 ? { rarity: 'Epic', kind: 'weapon', name: 'Test Drop' } : null,
      capReached,
      deathPayoutFraction: 0.5,
    })) as Record<string, unknown>;
  }

  async function runToMilestone(store: InMemoryChefGameplayStore): Promise<string> {
    const runId = await startRun(store);
    for (let d = 1; d <= 5; d++) await applyDepth(store, runId, d, true);
    return runId;
  }

  it('a milestone clear deals the deterministic TS-mirror hand onto the run', async () => {
    const store = new InMemoryChefGameplayStore();
    store.seedProfile({ id: A, player_level: 20, credits: 10000, consumables: {} });
    const runId = await runToMilestone(store);
    const run = store.endlessRuns.find((r) => r.id === runId)!;
    expect(run.pending_mutator_offer).toEqual(endlessMutatorOffer(runId, 5, []));
    expect(run.pending_mutator_offer.length).toBe(3);
    expect(run.active_mutators).toEqual([]);
  });

  it('the pick signs only what was offered — forged ids and second picks are rejected', async () => {
    const store = new InMemoryChefGameplayStore();
    store.seedProfile({ id: A, player_level: 20, credits: 10000, consumables: {} });
    const runId = await runToMilestone(store);
    const run = store.endlessRuns.find((r) => r.id === runId)!;
    const offered = [...run.pending_mutator_offer];
    const notOffered = ENDLESS_MUTATORS.map((d) => d.id).filter((id) => !offered.includes(id));

    // A real mutator that was never dealt to this run: rejected.
    await expect(
      store.pickEndlessMutator(A, { nonce: nonce('pick'), mutatorId: notOffered[0] }),
    ).rejects.toBeInstanceOf(GameplayStoreError);
    // A garbage id: rejected the same way.
    await expect(
      store.pickEndlessMutator(A, { nonce: nonce('pick'), mutatorId: 'forged-mutator' }),
    ).rejects.toThrow('Mutator is not in the pending offer');
    expect(run.active_mutators).toEqual([]);

    // The offered pick signs, clears the offer, and cannot repeat.
    const picked = (await store.pickEndlessMutator(A, {
      nonce: nonce('pick'),
      mutatorId: offered[0],
    })) as Record<string, unknown>;
    expect(picked.mutator_id).toBe(offered[0]);
    expect(run.active_mutators).toEqual([offered[0]]);
    expect(run.pending_mutator_offer).toEqual([]);
    await expect(
      store.pickEndlessMutator(A, { nonce: nonce('pick'), mutatorId: offered[1] }),
    ).rejects.toThrow('Mutator is not in the pending offer');

    // The next milestone deals a fresh hand that excludes the signed one.
    for (let d = 6; d <= 10; d++) await applyDepth(store, runId, d, true);
    expect(run.pending_mutator_offer).toEqual(endlessMutatorOffer(runId, 10, [offered[0]]));
    expect(run.pending_mutator_offer).not.toContain(offered[0]);
  });

  it('run end wipes offer and contracts clean — death and cap alike', async () => {
    const store = new InMemoryChefGameplayStore();
    store.seedProfile({ id: A, player_level: 20, credits: 10000, consumables: {} });

    // Death path: sign a contract, then die at depth 6.
    const runId = await runToMilestone(store);
    const run = store.endlessRuns.find((r) => r.id === runId)!;
    await store.pickEndlessMutator(A, { nonce: nonce('pick'), mutatorId: run.pending_mutator_offer[0] });
    expect(run.active_mutators.length).toBe(1);
    await applyDepth(store, runId, 6, false);
    expect(run.status).toBe('died');
    expect(run.active_mutators).toEqual([]);
    expect(run.pending_mutator_offer).toEqual([]);

    // Cap path: a milestone victory AT the cap banks instead of dealing.
    const capRunId = await startRun(store);
    const capRun = store.endlessRuns.find((r) => r.id === capRunId)!;
    for (let d = 1; d <= 4; d++) await applyDepth(store, capRunId, d, true);
    await applyDepth(store, capRunId, 5, true, true);
    expect(capRun.status).toBe('banked');
    expect(capRun.pending_mutator_offer).toEqual([]);
    expect(capRun.active_mutators).toEqual([]);
  });

  it('picking with no active run is refused', async () => {
    const store = new InMemoryChefGameplayStore();
    store.seedProfile({ id: A, player_level: 20, credits: 10000, consumables: {} });
    await expect(
      store.pickEndlessMutator(A, { nonce: nonce('pick'), mutatorId: 'escrow-fever' }),
    ).rejects.toThrow('No active endless run');
  });
});

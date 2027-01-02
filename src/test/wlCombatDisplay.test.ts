import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveGameService, type LiveGameServiceHandle } from '../../wl/src/api/liveAdapter';
import { renderHomeTab, updateHomeCombatHud } from '../../wl/src/ui/tabs/homeTab';
import { BOSSES, ROAM_AREAS } from '../../wl/src/data/catalog';

function render(api: LiveGameServiceHandle) {
  document.body.innerHTML = renderHomeTab(api.getState(), api.getComputedStats(),
    { craftCategory: 'all', craftSearch: '', craftOnlyCraftable: false, craftQty: 1 },
    {
      bossEntryFee: 0, endlessEntryFee: 0, resurrectFee: 0, craftXpPerUnit: 0, craftStrongestArea: '',
      craftRoamXpPerHr: 0, idleEfficiency: 0, craftQueueEtaSec: 0, tickIntervalSec: 3,
      benchLimits: { maxRunning: 1, maxTotal: 1 }, sharedSnapshot: api.getSharedSnapshot(),
      getQualityRange: () => ({ min: 0, max: 100 }),
    });
}

function step(api: LiveGameServiceHandle, seconds: number) {
  vi.setSystemTime(Date.now() + seconds * 1000);
  api.advanceTime(seconds);
  updateHomeCombatHud(api.getState(), 3);
}

function expectBar(label: string, width: string) {
  expect(document.querySelector('.seh-hp')?.textContent).toBe(label);
  expect(document.querySelector<HTMLElement>('.seh-fill')?.style.width).toBe(width);
}

const cycle = {
  currentTargetId: 'dustwaste_raider', currentTargetHp: 30, currentTargetHpMax: 45,
  monstersKilledCount: 0, totalKills: 0, lastKilledMonsterId: null,
};
const hit = { targetId: 'dustwaste_raider', before: 45, after: 30, maxHp: 45, damage: 15 };

async function game(responses: unknown[]) {
  const api = createLiveGameService({ storage: localStorage });
  await api.session.setSession({
    accessToken: 'test', refreshToken: 'test', refreshExpiresAt: new Date(Date.now() + 3600000).toISOString(),
    account: { id: 'hunter', email: null, emailVerified: false, isGuest: true },
  });
  const fx: string[] = [];
  api.onStageFx((event) => fx.push(event.kind));
  const requests: unknown[] = [];
  vi.spyOn(api.http, 'request').mockImplementation(async (path, options) => {
    if (path === '/endless/start') return { run: { id: 'chamber', status: 'active' } };
    if (path === '/resurrect') return { resurrected: true };
    if (path === '/claim' || path === '/verify-boss' || path === '/endless/encounter') {
      requests.push(options?.body);
      return responses.shift();
    }
    if (path === '/profile/me') return {
      id: 'hunter', player_level: 12, boss_state: { initial_bundle_claimed: true },
      materials: { Scrap: 12, BallisticParts: 7 }, consumables: { AmmoPack: 4 }, essences: { Shock: 3 },
      roaming_survival_state: { tickCount: 0, currentHp: 81, shieldHp: 0, trickleArmed: false },
    };
    if (path === '/runtime/items') return [{
      id: 'shield', kind: 'shield', equipped_slot: 'shield', runtime_state: 'equipped',
      payload: { name: 'Test Turtle', hp: 90, mitigation: 0.1, behavior: 'turtle' },
    }, ...(requests.length ? [{
      id: 'drop-1', kind: 'weapon', runtime_state: 'available', payload: { name: 'Kept weapon' },
    }] : [])];
    return null;
  });
  await api.hydrateFromChef();
  return { api, fx, requests };
}

describe('live combat display', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
    document.body.replaceChildren();
  });

  it('distinguishes a reward roll from a kill and carries only settled HP into the next request', async () => {
    const next = { ...cycle, currentTargetHp: 45, monstersKilledCount: 1, totalKills: 1, lastKilledMonsterId: hit.targetId };
    const { api, fx, requests } = await game([
      { killCycle: cycle, rewards: { killsRecorded: 1 }, combatTicks: [{ tick: 1, hits: [hit], damageTaken: 5, effectiveDps: 23, mitigation: 0.1 }] },
      { killCycle: next, rewards: { killsRecorded: 0 },
        combatTicks: [{ tick: 2, effectiveDps: 30, mitigation: 0.1, hits: [{ ...hit, before: 30, after: 0, damage: 80 }], damageTaken: 0 }] },
    ]);
    await api.startMode('roam');
    const { run } = api.getState();
    step(api, 3);
    await vi.waitFor(() => expect(run.lastBatchSync?.damage).toBe(15));
    render(api);
    expectBar('45/45', '100%');
    expect(api.getComputedStats()).toMatchObject({ dps: 23, dmgPerTick: 15, mitigationPct: 10 });
    expect(document.querySelector('[data-open-stat=dmgPerTick] .v')?.textContent).toBe('15');
    step(api, 0.2);
    expectBar('30/45', '66.67%');
    expect(fx).not.toContain('kill');
    step(api, 2.8);
    await vi.waitFor(() => expect(run.lastBatchSync?.damage).toBe(80));
    expect(requests[1]).toMatchObject({ killCycle: cycle, tickCount: 2, ticks: 1 });
    render(api);
    step(api, 0.2);
    expectBar('0/45', '0%');
    step(api, 0.6);
    expectBar('45/45', '100%');
    expect(fx.filter((kind) => kind === 'kill')).toHaveLength(1);
    expect(run.recentTickKills).toEqual([0, 1]);
    expect(run.kills).toBe(1);
  });

  it('keeps zero shield through loot refreshes and replaces only supplied stack balances', async () => {
    const { api } = await game([{
      killCycle: cycle, items: [{ id: 'drop-1', rarity: 'common' }], profile: { consumables: {}, essences: { Shock: 2 } },
      survival: { currentHp: 70, shieldHp: 0, trickleArmed: true, isDead: false },
    }]);
    const state = api.getState();
    expect(state.run).toMatchObject({ hp: 81, maxShield: 90, shield: 0, killedSinceLastDeath: false });
    expect(api.getAreaDuel(ROAM_AREAS[0].id)).toMatchObject({ enemyHp: 45, yourDmgPerTick: 0 });
    expect(state.stacks.find((s) => s.id === 'AmmoPack')?.qty).toBe(4);
    await api.startMode('roam');
    step(api, 3);
    await vi.waitFor(() => expect(state.run.hp).toBe(70));
    expect(state.run).toMatchObject({ maxShield: 90, shield: 0, shieldBroken: true, killedSinceLastDeath: true });
    expect(state.recentDrops.map((drop) => drop.id)).toEqual(['drop-1']);
    expect(state.recentDrops[0]).toBe(state.inventory.find((item) => item.id === 'drop-1'));
    expect(state.stacks.map(({ id, qty }) => [id, qty])).toEqual([['BallisticParts', 7], ['Shock', 2]]);
    render(api);
    expect(document.querySelector('[data-open-stat=maxShield] .v')?.textContent).toBe('0/90');
    expectBar('30/45', '66.67%');
  });

  it('does not replay a delayed response in the newly selected area', async () => {
    let settle!: (value: unknown) => void;
    const pending = new Promise((resolve) => { settle = resolve; });
    const { api, fx } = await game([pending]);
    await api.startMode('roam');
    step(api, 3);
    expect((await api.selectRoamArea(ROAM_AREAS[1].id)).ok).toBe(true);
    settle({ killCycle: cycle, combatTicks: [{ tick: 1, effectiveDps: 23, mitigation: 0.1, hits: [hit], damageTaken: 0 }] });
    await vi.waitFor(() => expect(vi.mocked(api.http.request).mock.calls.filter(([path]) => path === '/profile/me')).toHaveLength(2));
    step(api, 0.2);
    expect(api.getState().run.enemyMaxHp).toBe(0);
    expect(fx).not.toContain('hit');
  });

  it('keeps a dead hunter at zero until a successful resurrection', async () => {
    const { api, fx } = await game([{
      survival: { currentHp: 0, shieldHp: 0, isDead: true, trickleArmed: false },
      death: { monsterName: 'Raider', diedAtMs: Date.now(), freeReadyAtMs: Date.now() + 60000 },
    }]);
    await api.startMode('roam');
    const { run } = api.getState();
    step(api, 3);
    await vi.waitFor(() => expect(fx).toContain('death'));
    expect(run).toMatchObject({ hp: 0, shield: 0, killedSinceLastDeath: false });
    // Match the whole seconds shown by the HUD, including fractional network time.
    expect(Math.ceil(run.deathOverlaySec)).toBe(57);
    step(api, 1);
    expect(Math.ceil(run.deathOverlaySec)).toBe(56);
    expect((await api.resurrectNow()).ok).toBe(true);
    expect(run).toMatchObject({ hp: run.maxHp, shield: 90, deathOverlaySec: 0 });
  });

  it('uses each Chamber encounter’s own pool and stops shooting after a win', async () => {
    const { api, fx } = await game([
      { victory: true, encounter: { name: 'War Pack', health: 400 }, runStatus: 'active' },
      { victory: false, encounter: { name: 'Second Pack', health: 600 }, result: { bossHpRemaining: 65 }, runStatus: 'dead' },
    ]);
    await api.startMode('endless');
    const { run } = api.getState();
    await vi.waitFor(() => expect(run.enemyMaxHp).toBe(400));
    render(api);
    step(api, 1.5);
    expectBar('200/400', '50%');
    step(api, 1.5);
    expectBar('0/400', '0%');
    expect(fx.at(-1)).toBe('kill');
    step(api, 6);
    await vi.waitFor(() => expect(run.running).toBe(false));
    render(api);
    expectBar('390/600', '65%');
    expect(fx.at(-1)).toBe('kill');
  });

  it('advances both boss readouts together and stops at the returned percentage on defeat', async () => {
    const { api, fx } = await game([{ victory: false, result: { bossHpRemaining: 40 } }]);
    await api.startMode('boss');
    render(api);
    expect(BOSSES[0].hp).toBe(800);
    expectBar('800/800', '100%');
    step(api, 1.5);
    expectBar('560/800', '70%');
    expect(document.getElementById('boss-hp')?.textContent).toBe('560 / 800');
    expect(document.getElementById('boss-hp-fill')?.style.width).toBe('70%');
    step(api, 1.5);
    expectBar('320/800', '40%');
    expect(fx).not.toContain('kill');
  });

  it('shows the area enemy HP bar immediately before the first claim and mounts it in HUD updates', async () => {
    const { api } = await game([{
      killCycle: cycle,
      profile: { consumable_batches: [{ id: 'b1', consumable_type: 'AmmoPack', quantity: 2, quality_percent: 100 }] },
      combatTicks: [{ tick: 1, hits: [hit], damageTaken: 0, effectiveDps: 23, mitigation: 0.1 }],
    }]);
    await api.startMode('roam');
    render(api);
    expect(document.querySelector('.stage-enemy-hud')).not.toBeNull();
    expect(document.querySelector('.seh-hp')?.textContent).toBe('45/45');

    // Removing the HUD simulates a deferred render; updateHomeCombatHud must remount it.
    document.querySelector('.stage-enemy-hud')?.remove();
    step(api, 3);
    await vi.waitFor(() => expect(api.getState().run.lastBatchSync?.damage).toBe(15));
    updateHomeCombatHud(api.getState(), 3);
    expect(document.querySelector('.stage-enemy-hud')).not.toBeNull();

    expect(document.querySelector('.seh-hp')?.textContent).toBe('45/45');
  });
});

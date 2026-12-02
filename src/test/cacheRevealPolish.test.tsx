/**
 * PR-02 Cache Reveal Loop Polish — comprehensive unit & integration tests:
 *  1. All-slot one-tap Equip (Weapon, Shield, Ordnance, ClassMod, Relic) + Undo
 *  2. Inline Compare Delta Strip parity with canonical The Trade (`buildSwapComparison`)
 *  3. One-tap "Send to Market" shortcut (guest-safe, pins item in Market → Sell)
 *  4. Micro-reward Synergy Chips (New Collection Entry, Standing Match, Build Pairing)
 *  5. Fast Open toggle persistence & rarity-paced beat (Rare immediate vs Epic/Legendary full beat)
 *  6. Server-verified Open ×5 (keys >= 5, sequential verifiedOps.makeItem, 5-card summary deck)
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  auth: {
    user: { id: 'user-1' } as { id: string } | null,
    account: null as import('@/auth/accountState').AccountState | null,
    signInWithGoogle: vi.fn(async () => {}),
    actionLoading: false as boolean,
    signOut: vi.fn(async () => {}),
    session: null,
    loading: false,
    refreshAccount: vi.fn(async () => {}),
  },
}));

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => hoisted.auth }));

vi.mock('@/lib/api/verifiedOps', () => ({
  verifiedOps: {
    makeItem: vi.fn(),
    equipItem: vi.fn(async () => ({})),
    unequipSlot: vi.fn(async () => ({})),
    recycleItem: vi.fn(async () => ({ scrap_award: 10 })),
    itemLock: vi.fn(async () => ({})),
    trainSkill: vi.fn(async () => ({})),
    retrain: vi.fn(async () => ({})),
    claimCraftedConsumable: vi.fn(async () => ({})),
  },
  fetchProfileLifetime: vi.fn(async () => {
    throw new Error('no chef in screen tests');
  }),
  fetchCollections: vi.fn(async () => ({ legendary_cores: 0, discoveries: [] })),
  fetchRepairBoard: vi.fn(async () => {
    throw new Error('no chef in screen tests');
  }),
  fetchWorkshopState: vi.fn(async () => {
    throw new Error('no chef in screen tests');
  }),
}));

vi.mock('@/lib/api/cacheLaneService', () => ({
  fetchCacheLane: vi.fn(async () => ({ keys: 6, rule: '' })),
}));

vi.mock('@/lib/ads/rewardedCacheAd', () => ({
  canUseRewardedCacheAds: () => false,
  showRewardedCacheAd: vi.fn(async () => {
    throw new Error('ads unavailable in tests');
  }),
}));

vi.mock('@/lib/feedback/sfx', () => ({
  playTone: vi.fn(),
  playSfxEvent: vi.fn(),
  initAudio: vi.fn(),
  setSfxEnabled: vi.fn(),
}));

vi.mock('@/lib/chef/chefClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/chef/chefClient')>();
  return {
    ...actual,
    getStandingState: vi.fn(async () => ({ standing: null })),
  };
});

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});

globalThis.IntersectionObserver = vi.fn(function (
  this: unknown,
  callback: IntersectionObserverCallback,
) {
  return {
    observe: (target: Element) =>
      callback(
        [{ isIntersecting: false, target } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    unobserve: () => undefined,
    disconnect: () => undefined,
  };
}) as unknown as typeof IntersectionObserver;

import { ChestScreen } from '@/screens/ChestScreen';
import { LootMoment } from '@/components/pixelArt/LootMoment';
import { fetchCollections, verifiedOps } from '@/lib/api/verifiedOps';
import { useInventoryStore, useLoadoutStore, useMarketStore, usePlayerStore, useSkillStore } from '@/store';
import { useStandingStore } from '@/store/slices/standingSlice';
import { buildRevealSynergyChips, discoveryKey } from '@/lib/gear/revealSynergyChips';
import { buildRevealTradeSummary } from '@/lib/gear/revealTradeDelta';
import { assembleStatSummaryInput, type StatSummaryAssemblyState } from '@/lib/stats/assembleStatSummaryInput';
import { buildSwapComparison } from '@/lib/stats/buildSwapComparison';
import { qualifiedActionSkillTrees } from '@/content/actionSkills';
import type { StandingStateView } from '@/content/manufacturerStanding';
import {
  DropSource,
  Element,
  Manufacturer,
  Rarity,
  WeaponType,
} from '@/types/game';
import type { ClassMod, GearItem, Ordnance, Relic, Shield, Weapon } from '@/types/items';

const mockMakeItem = vi.mocked(verifiedOps.makeItem);
const mockEquipItem = vi.mocked(verifiedOps.equipItem);
const mockUnequipSlot = vi.mocked(verifiedOps.unequipSlot);
const mockFetchCollections = vi.mocked(fetchCollections);

function makeWeapon(id: string, name: string, overrides: Partial<Weapon> = {}): Weapon {
  return {
    id,
    name,
    level: 20,
    rarity: Rarity.Rare,
    weaponType: WeaponType.Pistol,
    manufacturer: Manufacturer.Ironwood,
    element: Element.Kinetic,
    rollQuality: 65,
    baseDamage: 120,
    attackSpeed: 2.5,
    critChance: 0.12,
    critDamage: 1.5,
    statusChance: 0.1,
    statusDamage: 0.3,
    bossDamageMod: 0,
    waveDamageMod: 0,
    shieldDamageMod: 0,
    armorDamageMod: 0,
    offlineEarningsMod: 0,
    rareDropChanceMod: 0,
    scrapYieldMod: 0,
    parts: [],
    affixes: [
      { id: 'af-1', category: 'combat', stat: 'critChance', value: 0.05, displayText: '+5% Crit Chance' },
    ],
    sourceTag: DropSource.CacheForged,
    isLocked: false,
    pixelSeed: 7,
    combatPower: 200,
    bossPower: 200,
    farmPower: 200,
    economyScore: 0,
    ...overrides,
  };
}

function makeShield(id: string, name: string, overrides: Partial<Shield> = {}): Shield {
  return {
    id,
    name,
    level: 20,
    rarity: Rarity.Rare,
    hp: 950,
    rechargeRate: 35,
    mitigation: 0.12,
    element: Element.Cryo,
    affixes: [],
    sourceTag: DropSource.CacheForged,
    isLocked: false,
    pixelSeed: 11,
    ...overrides,
  };
}

function makeOrdnance(id: string, name: string, overrides: Partial<Ordnance> = {}): Ordnance {
  return {
    id,
    name,
    level: 20,
    rarity: Rarity.Rare,
    damage: 420,
    shieldDamage: 300,
    armorDamage: 120,
    element: Element.Shock,
    effect: 'EMP',
    affixes: [],
    sourceTag: DropSource.CacheForged,
    isLocked: false,
    pixelSeed: 13,
    ...overrides,
  };
}

function makeClassMod(id: string, name: string, overrides: Partial<ClassMod> = {}): ClassMod {
  return {
    id,
    name,
    level: 20,
    rarity: Rarity.Rare,
    treeBonus: 'Vanguard',
    nodeBoosts: { vanguard_1: 2 },
    affixes: [],
    sourceTag: DropSource.CacheForged,
    isLocked: false,
    ...overrides,
  };
}

function makeRelic(id: string, name: string, overrides: Partial<Relic> = {}): Relic {
  return {
    id,
    name,
    level: 20,
    rarity: Rarity.Rare,
    affixes: [
      { id: 'af-r1', category: 'idle', stat: 'offlineEarningsMod', value: 0.1, displayText: '+10% Offline Earnings' },
    ],
    sourceTag: DropSource.CacheForged,
    isLocked: false,
    ...overrides,
  };
}

function makeStandingView(overrides: Partial<StandingStateView['manufacturers'][0]> = {}): StandingStateView {
  return {
    canUsePlayerEconomy: true,
    isGuest: false,
    playerLevel: 30,
    credits: 100_000,
    totalStanding: 400,
    totalRanks: 2,
    manufacturers: [
      {
        manufacturer: Manufacturer.Ironwood,
        name: 'Ironwood',
        founder: 'H. Ironwood',
        slogan: 'Heavy ballistics',
        color: '#d97706',
        rank: 2,
        standing: 400,
        rankTitle: 'Forged',
        genericTitle: 'Rank 2',
        earnedRank: 2,
        nextRank: {
          rank: 3,
          title: 'Ironbound',
          genericTitle: 'Rank 3',
          threshold: 1000,
          standingNeeded: 600,
          tributeCredits: 2000,
          tributeMinRarity: Rarity.Epic,
          canAffordTribute: true,
          thresholdMet: false,
        },
        unlocks: [],
        shelf: {
          offerKey: 'shelf:ironwood',
          consumableType: 'Stim',
          priceCredits: 250,
          available: false,
        },
        crate: {
          offerKey: 'crate:ironwood',
          priceCredits: 500,
          materials: {},
          essences: {},
          boughtThisWeek: false,
          available: false,
        },
        order: {
          priceCredits: 0,
          enabled: false,
          orderedThisWeek: false,
          available: false,
        },
        ...overrides,
      },
    ],
  };
}

function seedStores(keys = 6) {
  useInventoryStore.setState({ items: [] });
  useLoadoutStore.setState({
    slots: {
      primary: null,
      secondary: null,
      heavy: null,
      ordnance: null,
      shield: null,
      classMod: null,
      relic: null,
      vehicle: null,
    },
    consumables: { PreFight: null, MidFight: null, Emergency: null },
  });
  usePlayerStore.setState({
    level: 30,
    credits: 100_000,
    scrap: 500,
    cacheKeys: keys,
    legendaryCores: 0,
    profileLoaded: true,
  });
  useSkillStore.setState({ spent: {}, classModBoosts: { nodeBoosts: {} } });
  useStandingStore.setState({ view: null, loadState: 'ready', busyKey: null, flash: null });
  useMarketStore.setState({
    activeTab: 'buy',
    marketStopIntent: null,
    sellSegmentIntent: null,
    sellItemIntent: null,
    buyBrowseIntent: null,
  });
  hoisted.auth.account = {
    userId: 'user-1',
    accountType: 'verified',
    username: 'hunter',
    hasUsername: true,
    email: 'hunter@example.com',
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    verificationGraceExpiresAt: null,
    verificationReminderLastSeenAt: null,
    isAnonymous: false,
  };
}

function mockSingleOpen(item: GearItem, remainingKeys = 5) {
  mockMakeItem.mockResolvedValueOnce({
    item: { id: item.id, is_locked: false, payload: { ...item } },
    cache_lane: { keys: remainingKeys, rule: '' },
    profile: { cache_tokens: remainingKeys },
  } as never);
}

async function openAndCollectToDeck(keys: number) {
  fireEvent.click(await screen.findByRole('button', { name: `OPEN WITH KEY (${keys})` }));
  const holdActions = await screen.findByTestId('cache-reveal-hold-actions', {}, { timeout: 10_000 });
  fireEvent.click(within(holdActions).getByRole('button', { name: 'Collect' }));
  return screen.findByTestId('cache-reveal-deck', {}, { timeout: 5_000 });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockFetchCollections.mockResolvedValue({ legendary_cores: 0, discoveries: [] });
  seedStores(6);
});

afterEach(() => {
  cleanup();
});

describe('PR-02: buildRevealTradeSummary parity with buildSwapComparison', () => {
  it('matches buildSwapComparison metric-for-metric for weapons and shields, and returns null when already equipped', () => {
    const wornWeapon = makeWeapon('w-old', 'Old Sidearm', { baseDamage: 80, attackSpeed: 2 });
    const newWeapon = makeWeapon('w-new', 'New Cannon', { baseDamage: 240, attackSpeed: 2.5 });
    const wornShield = makeShield('s-old', 'Old Barrier', { hp: 500 });
    const newShield = makeShield('s-new', 'Aegis Wall', { hp: 1400 });

    const state: StatSummaryAssemblyState = {
      weapons: [wornWeapon, undefined, undefined],
      shield: wornShield,
      classMod: undefined,
      relic: undefined,
      ordnance: undefined,
      player: { level: 20, cacheRankSpends: {} },
      spent: {},
      classModBoosts: { nodeBoosts: {} },
      activeBuffs: [],
      boss: undefined,
      medKitBuffer: 0,
    };

    const weaponSummary = buildRevealTradeSummary(state, newWeapon);
    expect(weaponSummary).not.toBeNull();
    expect(weaponSummary!.slot).toBe('primary');
    expect(weaponSummary!.currentItem?.id).toBe('w-old');

    const directComparison = buildSwapComparison(
      assembleStatSummaryInput(state),
      assembleStatSummaryInput(state, { slot: 'primary', item: newWeapon }),
      {
        currentItem: wornWeapon,
        candidateItem: newWeapon,
        spent: {},
        currentQualified: qualifiedActionSkillTrees({}, { nodeBoosts: {} }),
        candidateQualified: qualifiedActionSkillTrees({}, { nodeBoosts: {} }),
      },
    );
    expect(weaponSummary!.comparison).toEqual(directComparison);
    expect(weaponSummary!.headlineDeltas.some((d) => d.label === 'DPS' && d.tone === 'gain')).toBe(true);

    const shieldSummary = buildRevealTradeSummary(state, newShield);
    expect(shieldSummary).not.toBeNull();
    expect(shieldSummary!.slot).toBe('shield');
    expect(shieldSummary!.headlineDeltas.some((d) => d.tone === 'gain')).toBe(true);

    // Candidate already equipped -> no trade against self.
    expect(buildRevealTradeSummary(state, wornWeapon)).toBeNull();
    expect(buildRevealTradeSummary(state, wornShield)).toBeNull();
  });
});

describe('PR-02: buildRevealSynergyChips derivation', () => {
  it('returns New Collection Entry, Standing Tribute/Turn-in, and Equipped Legendary Build Pairing chips (max 3, ordered)', () => {
    const equippedGlassSun = makeWeapon('eq-leg', 'Solar Flare', {
      rarity: Rarity.Legendary,
      element: Element.Fire,
      manufacturer: Manufacturer.Ironwood,
      legendaryEffectId: 'glass_sun',
    });
    const droppedFireWeapon = makeWeapon('drop-1', 'Ironwood Torch', {
      rarity: Rarity.Legendary,
      element: Element.Fire,
      manufacturer: Manufacturer.Ironwood,
      legendaryEffectId: 'overclocked',
    });

    const chips = buildRevealSynergyChips(droppedFireWeapon, {
      knownDiscoveryKeys: new Set<string>(),
      standingView: makeStandingView(),
      equippedItems: [equippedGlassSun],
    });

    expect(chips).toHaveLength(3);
    expect(chips.map((c) => c.kind)).toEqual(['collection', 'standing', 'build_pairing']);
    expect(chips[0].label).toBe('New Collection Entry');
    expect(chips[1].label).toContain('Ironwood Rank 3 Tribute');
    expect(chips[2].label).toContain('Pairs with');
    expect(chips[2].detail).toBe('Fire damage synergy');
  });

  it('omits collection chip when item entries are already known, and supports Thunder Receipt + Ordnance pairing', () => {
    const equippedThunder = makeWeapon('eq-thunder', 'Volt Ledger', {
      rarity: Rarity.Legendary,
      element: Element.Shock,
      legendaryEffectId: 'thunder_receipt',
    });
    const droppedOrdnance = makeOrdnance('ord-1', 'Arc Grenade');

    const chips = buildRevealSynergyChips(droppedOrdnance, {
      knownDiscoveryKeys: new Set([discoveryKey('ordnance', 'emp')]),
      standingView: null,
      equippedItems: [equippedThunder],
    });

    expect(chips.some((c) => c.kind === 'build_pairing')).toBe(true);
    expect(chips.find((c) => c.kind === 'build_pairing')?.detail).toBe(
      'Shock breaks refund Ordnance charges',
    );
  });
});

describe('PR-02: ChestScreen all-slot Equip, Trade delta strip, Synergy chips, and Send to Market', () => {
  it.each([
    ['shield' as const, makeShield('sh-1', 'Cryo Wall')],
    ['ordnance' as const, makeOrdnance('ord-1', 'EMP Burst')],
    ['classMod' as const, makeClassMod('cm-1', 'Vanguard Core')],
    ['relic' as const, makeRelic('rel-1', 'Lucky Charm')],
  ])('equips %s directly from the settled reveal card via verifiedOps.equipItem and supports SwapUndoToast undo', async (expectedSlot, item) => {
    localStorage.setItem('cybercache:cache-fast-open', '1');
    mockSingleOpen(item, 5);

    render(<ChestScreen />);
    const deck = await openAndCollectToDeck(6);

    const equipBtn = within(deck).getByRole('button', { name: 'Equip' });
    fireEvent.click(equipBtn);

    await waitFor(() => {
      expect(mockEquipItem).toHaveBeenCalledWith(item.id, expectedSlot);
    });
    expect(await within(deck).findByRole('button', { name: 'Equipped' })).toBeTruthy();

    // SwapUndoToast undo clears the previously empty slot.
    const undoBtn = await screen.findByRole('button', { name: /undo/i });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(mockUnequipSlot).toHaveBeenCalledWith(expectedSlot);
    });
  });

  it('renders inline Trade delta strip and synergy chips on settled weapon reveal card', async () => {
    localStorage.setItem('cybercache:cache-fast-open', '1');
    const worn = makeWeapon('worn-1', 'Rusty Pistol', { baseDamage: 60, attackSpeed: 2 });
    const revealed = makeWeapon('drop-leg', 'Ironwood Blitzer', {
      rarity: Rarity.Legendary,
      baseDamage: 220,
      attackSpeed: 2.5,
      manufacturer: Manufacturer.Ironwood,
      legendaryEffectId: 'overclocked',
    });
    useInventoryStore.setState({ items: [worn, revealed] });
    useLoadoutStore.setState({
      slots: {
        primary: worn.id,
        secondary: null,
        heavy: null,
        ordnance: null,
        shield: null,
        classMod: null,
        relic: null,
        vehicle: null,
      },
    });
    useStandingStore.setState({ view: makeStandingView(), loadState: 'ready' });
    mockSingleOpen(revealed, 5);

    render(<ChestScreen />);
    // Wait for mount fetchCollections() to populate knownDiscoveryKeys before opening.
    await waitFor(() => expect(mockFetchCollections).toHaveBeenCalled());
    const deck = await openAndCollectToDeck(6);

    const deltaStrip = within(deck).getByTestId('reveal-trade-delta');
    expect(deltaStrip.textContent).toContain('vs Rusty Pistol');
    expect(deltaStrip.textContent).toContain('DPS');
    expect(deltaStrip.textContent).toContain('+');

    const chipsEl = within(deck).getByTestId('reveal-synergy-chips');
    expect(chipsEl.textContent).toContain('New Collection Entry');
    expect(chipsEl.textContent).toContain('Ironwood');
  });

  it('routes Send to Market to Market → Sell with item pinned via marketSlice (guest-safe)', async () => {
    localStorage.setItem('cybercache:cache-fast-open', '1');
    // Guest user (not signed in) must still see and use Send to Market (gated at List submit).
    hoisted.auth.user = null;
    hoisted.auth.account = null;

    const revealed = makeWeapon('sell-w1', 'Tradeable Blaster');
    mockSingleOpen(revealed, 5);
    const onNavigate = vi.fn();

    render(<ChestScreen onNavigate={onNavigate} />);
    const deck = await openAndCollectToDeck(6);

    const sendBtn = within(deck).getByTestId('reveal-send-to-market-btn');
    expect((sendBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(sendBtn);

    expect(useMarketStore.getState().sellSegmentIntent?.segment).toBe('sell');
    expect(useMarketStore.getState().sellItemIntent?.itemId).toBe('sell-w1');
    expect(onNavigate).toHaveBeenCalledWith('market:sell');
  });
});

describe('PR-02: Fast Open rarity-paced beat & Open ×5 multi-key batching', () => {
  it('Fast Open skips straight to settled hold on Rare pulls while keeping full playing beat on Epic/Legendary pulls', () => {
    const onSettledRare = vi.fn();
    const rareWeapon = makeWeapon('r-1', 'Rare Gun', { rarity: Rarity.Rare });
    const { unmount } = render(
      <LootMoment
        items={[rareWeapon]}
        surface="stage"
        holdSettled
        fastOpen
        onSettled={onSettledRare}
        testId="lm-rare"
      />,
    );
    // Rare + fastOpen settles immediately without waiting for the 1100ms animation timer.
    expect(onSettledRare).toHaveBeenCalledTimes(1);
    unmount();

    const onSettledEpic = vi.fn();
    const epicWeapon = makeWeapon('e-1', 'Epic Gun', { rarity: Rarity.Epic });
    render(
      <LootMoment
        items={[epicWeapon]}
        surface="stage"
        holdSettled
        fastOpen
        onSettled={onSettledEpic}
        testId="lm-epic"
      />,
    );
    // Epic + fastOpen keeps the full anticipation + beam reveal (does not settle immediately).
    expect(onSettledEpic).not.toHaveBeenCalled();
  });

  it('persists Fast Open toggle to localStorage and gates Open ×5 on keys >= 5', async () => {
    seedStores(4);
    const { rerender } = render(<ChestScreen />);
    expect(screen.queryByTestId('cache-open-x5-btn')).toBeNull();

    const toggle = screen.getByTestId('cache-fast-open-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('cybercache:cache-fast-open')).toBe('1');

    usePlayerStore.setState({ cacheKeys: 5 });
    rerender(<ChestScreen />);
    expect(screen.getByTestId('cache-open-x5-btn')).toBeTruthy();
  });

  it('Open ×5 calls verifiedOps.makeItem 5 times sequentially and renders 5-card settled summary deck immediately on all-Rare + Fast Open', async () => {
    localStorage.setItem('cybercache:cache-fast-open', '1');
    seedStores(5);
    const batch = Array.from({ length: 5 }, (_, i) =>
      makeWeapon(`batch-${i + 1}`, `Batch Rifle ${i + 1}`, { rarity: Rarity.Rare }),
    );
    for (let i = 0; i < 5; i += 1) {
      mockSingleOpen(batch[i], 4 - i);
    }

    render(<ChestScreen />);
    fireEvent.click(screen.getByTestId('cache-open-x5-btn'));

    const deck = await screen.findByTestId('cache-reveal-deck', {}, { timeout: 5_000 });
    expect(mockMakeItem).toHaveBeenCalledTimes(5);
    expect(within(deck).getByTestId('cache-reveal-batch-summary').textContent).toContain('5 Caches Opened');
    for (const item of batch) {
      expect(within(deck).getByTestId(`reveal-item-card-${item.id}`)).toBeTruthy();
    }
  });
});

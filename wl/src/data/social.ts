import type {
  CommendationKind,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  ManufacturerId,
  Rarity,
  RivalBounty,
  WeaponType,
} from '../types';
import {
  BOSSES,
  HUNTER_IDS,
  HUNTER_SKILL_TREES,
  MANUFACTURERS,
  RIVAL_PROFILES,
  ROAM_AREAS,
} from './catalog';
import {
  applyWeaponPartsToStats,
  createSeededRng,
  hashStringSeed,
  rollModularWeaponParts,
} from './procedural';
import {
  rollGlitchBehavior,
  rollTieredAffixes,
  rollWeaponQuirk,
} from './weaponVariations';

export interface RichHunterProfile {
  handle: string;
  isSelf: boolean;
  callsign: string;
  hunterId: HunterId;
  hunterName: string;
  archetype: string;
  treeName: string;
  keystoneName: string;
  actionSkillName: string;
  spritePath: string;
  level: number;
  power: number;
  dps: number;
  maxHp: number;
  maxShield: number;
  critChance: number;
  mitigationPct: number;
  proofCount: number;
  bestEndlessDepth: number;
  trophies: number[];
  allegiance: ManufacturerId;
  liveStatus: string;
  merchantTier: 'Verified Merchant' | 'Bulk Broker' | 'Foundry Artisan' | 'Wasteland Trader';
  merchantRating: number; // 4.5 - 5.0
  tradeVolumeCr: number;
  serviceBadge?: string;
  commendations: Record<CommendationKind, number>;
  highlights: Array<{ date: string; text: string }>;
  loadout: Record<GearSlot, GearItem>;
}

const CALLSIGNS = [
  'Scrapyard Sovereign',
  'Foundry Breaker',
  'Amber Broker',
  'Vault Bore Delver',
  'Rivet Deadeye',
  'Kiln-Forged Vet',
  'Relay Ghost',
  'Chaos Runner',
];

const LIVE_STATUSES = [
  'Roaming Rust Flats',
  'Pushing Endless D-34',
  'Fighting Kiln Crusher',
  'Extracting Silo Delta',
  'Bench Crafting',
  'Browsing Relay Market',
  'Challenging Vaultkeeper',
];

const MAKERS: ManufacturerId[] = ['redline', 'ironwood', 'blastforge', 'prismatek', 'throwtech', 'helixworks'];
const ELEMENTS: ElementType[] = ['kinetic', 'fire', 'shock', 'corrosive', 'cryo', 'void'];

export const GHOST_RUNNER_HANDLES = [
  '@RustViper',
  '@AshRunner',
  '@IronMaw',
  '@PrismAce',
  '@KilnBreaker',
  '@BrassForge',
  '@VaultArchivist',
  '@ScrapSiren',
  '@AlloyBench',
  '@DeepDelver',
];

export interface GlobalDropTickerEntry {
  id: string;
  handle: string;
  itemName: string;
  rarity: Rarity;
  zone: string;
  odds: string;
  ago: string;
}

export const GLOBAL_DROP_TICKER: GlobalDropTickerEntry[] = [
  { id: 'gd_1', handle: '@RustViper', itemName: 'Glitch-Forged Sovereign Rivet Shotgun', rarity: 'legendary', zone: 'Slag Pit', odds: '0.28%', ago: '14s' },
  { id: 'gd_2', handle: '@VaultArchivist', itemName: 'Kiln-Forged Prismatek Nova Frame', rarity: 'legendary', zone: 'Boss #9', odds: '4.60%', ago: '48s' },
  { id: 'gd_3', handle: '@IronMaw', itemName: 'Scrap-Lord BlastForge Mortar', rarity: 'legendary', zone: 'Endless D-40', odds: '3.70%', ago: '2m' },
  { id: 'gd_4', handle: '@AshRunner', itemName: 'Relic-Grade HelixWorks Void Sniper', rarity: 'legendary', zone: 'CyberCache', odds: '2.00%', ago: '4m' },
  { id: 'gd_5', handle: '@PrismAce', itemName: 'Apex Arc-Capacitor Beam', rarity: 'epic', zone: 'Ion Ridge', odds: '3.80%', ago: '5m' },
];

export interface LiveBossAttemptEntry {
  id: string;
  handle: string;
  bossName: string;
  bossOrder: number;
  outcome: 'cleared' | 'in_progress' | 'downed';
  timeLabel: string;
}

export const LIVE_BOSS_ATTEMPTS: LiveBossAttemptEntry[] = [
  { id: 'ba_1', handle: '@KilnBreaker', bossName: 'Vaultkeeper Omega', bossOrder: 13, outcome: 'cleared', timeLabel: '38s' },
  { id: 'ba_2', handle: '@IronMaw', bossName: 'Siege-Rig Goliath', bossOrder: 9, outcome: 'in_progress', timeLabel: 'Live' },
  { id: 'ba_3', handle: '@ScrapSiren', bossName: 'Volt Archon', bossOrder: 6, outcome: 'cleared', timeLabel: '52s' },
  { id: 'ba_4', handle: '@AlloyBench', bossName: 'Kiln Crusher', bossOrder: 4, outcome: 'downed', timeLabel: '1m ago' },
];

export interface WastelandDistressSignal {
  id: string;
  handle: string;
  zone: string;
  message: string;
  rewardCr: number;
  rewardScrap: number;
  rewardRepMaker: ManufacturerId;
}

export const DISTRESS_SIGNALS: WastelandDistressSignal[] = [
  {
    id: 'dist_1',
    handle: '@AshRunner',
    zone: 'Rust Flats Yard',
    message: 'Pinned by 3 Overcharged Drones — need cover fire!',
    rewardCr: 380,
    rewardScrap: 45,
    rewardRepMaker: 'ironwood',
  },
  {
    id: 'dist_2',
    handle: '@BrassForge',
    zone: 'Slag Foundry Pit',
    message: 'Hauler axle cracked mid-run — spare rivet patch needed!',
    rewardCr: 460,
    rewardScrap: 60,
    rewardRepMaker: 'blastforge',
  },
  {
    id: 'dist_3',
    handle: '@DeepDelver',
    zone: 'Dustwaste Frontier',
    message: 'Ion squall jammed extraction winch — send relay pulse!',
    rewardCr: 520,
    rewardScrap: 55,
    rewardRepMaker: 'prismatek',
  },
];

export const SECTOR_KINGS: Record<string, { handle: string; metric: string; firstClear: string }> = {
  dustwaste_frontier: { handle: '@RustViper', metric: '4,820 kills/wk', firstClear: '@AshRunner' },
  redline_circuit: { handle: '@AshRunner', metric: '3,940 kills/wk', firstClear: '@RustViper' },
  ironwood_bastion: { handle: '@KilnBreaker', metric: '3,120 kills/wk', firstClear: '@IronMaw' },
  blastforge_yards: { handle: '@PrismAce', metric: '2,680 kills/wk', firstClear: '@PrismAce' },
  prismatek_reactor: { handle: '@IronMaw', metric: '2,150 kills/wk', firstClear: '@KilnBreaker' },
  throwtech_dumpnet: { handle: '@ScrapSiren', metric: '1,890 kills/wk', firstClear: '@VaultArchivist' },
  helixworks_labyrinth: { handle: '@VaultArchivist', metric: '1,640 kills/wk', firstClear: '@VaultArchivist' },
};

export const ENDLESS_RIVAL_BENCHMARKS: Array<{ handle: string; depth: number }> = [
  { handle: '@AlloyBench', depth: 8 },
  { handle: '@ScrapSiren', depth: 16 },
  { handle: '@AshRunner', depth: 25 },
  { handle: '@PrismAce', depth: 38 },
  { handle: '@Kestrel', depth: 42 },
  { handle: '@IronMaw', depth: 56 },
  { handle: '@VaultArchivist', depth: 78 },
];

export function getEndlessRivalBenchmark(playerBestDepth: number): { handle: string; depth: number; beaten: boolean } {
  const next = ENDLESS_RIVAL_BENCHMARKS.find((r) => r.depth > playerBestDepth);
  if (next) return { ...next, beaten: false };
  const top = ENDLESS_RIVAL_BENCHMARKS[ENDLESS_RIVAL_BENCHMARKS.length - 1];
  return { ...top, beaten: true };
}

export function getBossRivalBenchmark(bossId: string): { handle: string; clearSec: number } {
  const seed = hashStringSeed(`boss_rival_${bossId}`);
  const handles = ['@Kestrel', '@KilnBreaker', '@RustViper', '@IronMaw', '@PrismAce', '@ScrapSiren', '@AshRunner'];
  const handle = handles[seed % handles.length];
  const bossIdx = Math.max(0, BOSSES.findIndex((b) => b.id === bossId));
  const clearSec = 14 + bossIdx * 3 + (seed % 11);
  return { handle, clearSec };
}

export function getSectorPercentile(areaId: string, playerDps: number): {
  topPct: number;
  avgDps: number;
  areaShort: string;
} {
  const area = ROAM_AREAS.find((a) => a.id === areaId) ?? ROAM_AREAS[0];
  // Baseline sector average DPS scales smoothly with zone level
  const avgDps = Math.round(52 + area.level * 18.5 + Math.pow(area.level, 1.42) * 2.1);
  const ratio = playerDps / Math.max(1, avgDps);
  // ratio = 1.0 -> Top 50%, ratio >= 2.2 -> Top 3%, ratio <= 0.4 -> Top 92%
  const rawPct = Math.round(50 / Math.pow(Math.max(0.25, ratio), 1.35));
  const topPct = Math.max(1, Math.min(95, rawPct));
  const areaShort = area.name.replace(' Yard', '').replace(' Docks', '').replace(' Core', '');
  return { topPct, avgDps, areaShort };
}

export function getSectorPopulation(areaId: string, timeBucket = Math.floor(Date.now() / 30_000)): {
  hunters: number;
  crowdBonusPct: number;
} {
  const area = ROAM_AREAS.find((a) => a.id === areaId);
  const seed = hashStringSeed(`${areaId}_${timeBucket % 12}`);
  const base = area?.hotDay ? 16 : 7;
  const hunters = base + (seed % 11);
  const crowdBonusPct = area?.hotDay || hunters >= 14 ? 8 : hunters >= 10 ? 4 : 0;
  return { hunters, crowdBonusPct };
}

export interface MasterCrafterEntry {
  rank: number;
  handle: string;
  jobsDone: number;
  avgQuality: number;
  speedBadge: string;
  qualityBadge: string;
  tipsEarnedCr: number;
}

export const MASTER_CRAFTER_BOARD: MasterCrafterEntry[] = [
  { rank: 1, handle: '@BrassForge', jobsDone: 312, avgQuality: 97, speedBadge: '⚡ 4m Avg', qualityBadge: '★ 97% Q', tipsEarnedCr: 48200 },
  { rank: 2, handle: '@AlloyBench', jobsDone: 264, avgQuality: 95, speedBadge: '⚡ 6m Avg', qualityBadge: '★ 95% Q', tipsEarnedCr: 36900 },
  { rank: 3, handle: '@PrismAce', jobsDone: 218, avgQuality: 96, speedBadge: '⚡ 7m Avg', qualityBadge: '★ 96% Q', tipsEarnedCr: 31400 },
];

export const PUBLIC_SERVICE_HISTORY: Array<{
  id: string;
  board: 'repair' | 'shield';
  crafter: string;
  client: string;
  target: string;
  tipCr: number;
  ago: string;
}> = [
  { id: 'psh_1', board: 'repair', crafter: '@BrassForge', client: '@IronMaw', target: 'Ironwood Hauler Rig (100%)', tipCr: 150, ago: '3m' },
  { id: 'psh_2', board: 'shield', crafter: '@PrismAce', client: '@RustViper', target: 'Nova Bulkhead → Amp', tipCr: 240, ago: '9m' },
  { id: 'psh_3', board: 'repair', crafter: '@AlloyBench', client: '@ScrapSiren', target: 'Scrap Bike (100%)', tipCr: 90, ago: '16m' },
  { id: 'psh_4', board: 'shield', crafter: '@KilnArtisan', client: '@VaultArchivist', target: 'Aegis Ward → Nova', tipCr: 300, ago: '24m' },
];

export const SYNDICATE_WAR_BASE: Record<ManufacturerId, number> = {
  ironwood: 142800,
  prismatek: 138400,
  blastforge: 129600,
  redline: 121900,
  helixworks: 114200,
  throwtech: 108500,
};

export function createInitialBounties(): RivalBounty[] {
  const now = Date.now();
  return [
    {
      id: 'bnt_1',
      targetHandle: '@IronMaw',
      poster: '@RustViper',
      objective: 'Beat @IronMaw Endless Depth (Reach D-5+)',
      metric: 'endless',
      targetValue: 5,
      rewardCr: 1200,
      status: 'open',
      createdAt: now - 3600_000,
    },
    {
      id: 'bnt_2',
      targetHandle: '@KilnBreaker',
      poster: '@PrismAce',
      objective: 'Clear at least 2 Foundry Bosses',
      metric: 'boss',
      targetValue: 2,
      rewardCr: 950,
      status: 'open',
      createdAt: now - 7200_000,
    },
    {
      id: 'bnt_3',
      targetHandle: '@AlloyBench',
      poster: '@ScrapSiren',
      objective: 'Surpass 220 Combat Power benchmark',
      metric: 'power',
      targetValue: 220,
      rewardCr: 800,
      status: 'open',
      createdAt: now - 10800_000,
    },
  ];
}

export function getProofSocialMeta(proofIdx: number): {
  ownedByPct: string;
  serverFirstHandle: string;
  serverFirstDate: string;
} {
  const seed = hashStringSeed(`proof_meta_${proofIdx}`);
  const rawPct = 1.4 + ((seed % 620) / 10);
  const ownedByPct = rawPct.toFixed(1);
  const handles = Object.keys(RIVAL_PROFILES);
  const serverFirstHandle = handles[seed % handles.length];
  const day = 1 + (seed % 26);
  const serverFirstDate = `Nov ${day}`;
  return { ownedByPct, serverFirstHandle, serverFirstDate };
}

function buildDeterministicSlotItem(handle: string, slot: GearSlot, level: number, maker: ManufacturerId, nameOverride?: string): GearItem {
  const seed = hashStringSeed(`${handle}_${slot}_${level}`);
  const rng = createSeededRng(seed);
  const sPick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length) % arr.length];
  const rarity: Rarity = slot === 'primary' || slot === 'shield' ? (rng() < 0.65 ? 'legendary' : 'epic') : rng() < 0.4 ? 'legendary' : 'epic';
  const element = sPick(ELEMENTS);
  const isWeapon = slot === 'primary' || slot === 'secondary' || slot === 'heavy';
  const weaponType: WeaponType | undefined = isWeapon
    ? slot === 'primary'
      ? sPick(['Shotgun', 'SMG', 'Sniper', 'Beam'])
      : slot === 'secondary'
        ? sPick(['Pistol', 'SMG'])
        : 'Launcher'
    : undefined;
  const power = Math.round((28 + level * 9.8) * (rarity === 'legendary' ? 2.25 : 1.9));
  const stats: GearItem['stats'] = { power };
  const weaponParts = isWeapon ? rollModularWeaponParts(seed, maker) : undefined;
  const glitchForged = isWeapon && rng() < 0.35;
  const secondaryElement = glitchForged ? sPick(ELEMENTS.filter((e) => e !== element)) : undefined;
  const glitchBehavior = glitchForged ? rollGlitchBehavior(rng) : undefined;
  const rollQuality = 78 + (seed % 21);
  const affixRolls = rollTieredAffixes(rng, rarity, rarity === 'legendary' ? 4 : 3, rollQuality);
  const quirk = isWeapon ? rollWeaponQuirk(rng, rarity, rarity === 'legendary') : undefined;

  if (isWeapon || slot === 'ordnance') {
    stats.damage = Math.round(power * 1.15);
    stats.fireRate = Number((slot === 'primary' ? 2.1 : 3.0).toFixed(1));
    stats.critChance = 16 + (seed % 12);
    stats.statusChance = 20 + (seed % 15);
    if (isWeapon && weaponType && weaponParts) {
      applyWeaponPartsToStats(stats, weaponType, weaponParts, glitchForged, glitchBehavior, element, secondaryElement);
    }
  } else if (slot === 'shield') {
    stats.shieldCap = Math.round(power * 2.5);
    stats.rechargeRate = Math.round(power * 0.38);
    stats.armor = Math.round(power * 0.45);
    stats.mitigationPct = 24 + (seed % 14);
  } else {
    stats.skillPower = 24 + (seed % 18);
    stats.lootLuck = 14 + (seed % 12);
    stats.armor = Math.round(power * 0.32);
  }

  const defaultNames: Record<GearSlot, string> = {
    primary: `${MANUFACTURERS[maker].name} ${weaponType ?? 'Rivet Shotgun'}`,
    secondary: `${MANUFACTURERS[maker].name} Rapid Sidearm`,
    heavy: `${MANUFACTURERS[maker].name} Siege Mortar`,
    ordnance: `${MANUFACTURERS[maker].name} Cluster Charge`,
    shield: `${MANUFACTURERS[maker].name} Bulkhead Frame`,
    classMod: `${MANUFACTURERS[maker].name} Tactical Rig`,
    relic: `${MANUFACTURERS[maker].name} Vault Sigil`,
  };

  return {
    id: `ext_${hashStringSeed(`${handle}_${slot}`).toString(36)}`,
    seed,
    name: nameOverride ?? (glitchForged ? `Glitch-Forged ${defaultNames[slot]}` : defaultNames[slot]),
    slot,
    weaponType,
    rarity,
    level,
    element,
    secondaryElement,
    glitchForged: glitchForged || undefined,
    glitchBehavior,
    manufacturer: maker,
    stats,
    affixes: affixRolls.map((a) => a.label),
    affixRolls,
    quirk,
    legendaryEffect: rarity === 'legendary' ? 'Overpressured chamber procs bonus elemental burst every 3rd tick.' : undefined,
    shieldBehavior: slot === 'shield' ? sPick(['Nova', 'Amp', 'Absorb', 'Turtle'] as const) : undefined,
    rollQuality,
    parts: weaponParts?.map((p) => p.name),
    weaponParts,
    locked: true,
    createdAt: Date.now() - 86400_000,
    valueCr: Math.round(power * 9),
    salvageScrap: Math.round(level * 4),
  };
}

export function getRichProfile(rawHandle: string, state: GameState, playerDps: number, playerHp: number, playerShield: number, playerPower: number, playerCrit: number, playerMit: number): RichHunterProfile {
  const handle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const selfHandle = `@${state.account.handle}`;
  const isSelf = handle.toLowerCase() === selfHandle.toLowerCase();

  if (isSelf) {
    const h = state.hunters[state.activeHunterId];
    const tree = HUNTER_SKILL_TREES[h.id];
    const keystone = tree.find((n) => n.isKeystone);
    const allegiance = state.social.allegiance ?? 'ironwood';
    const slots: GearSlot[] = ['primary', 'secondary', 'heavy', 'ordnance', 'shield', 'classMod', 'relic'];
    const loadout = {} as Record<GearSlot, GearItem>;
    for (const s of slots) {
      const equipped = state.inventory.find((i) => i.id === h.loadout[s]);
      loadout[s] = equipped ?? buildDeterministicSlotItem(handle, s, state.account.level, allegiance, `Empty ${s.toUpperCase()} Slot`);
    }
    return {
      handle: selfHandle,
      isSelf: true,
      callsign: state.social.callsign || 'Scrapyard Specialist',
      hunterId: h.id,
      hunterName: h.name,
      archetype: h.archetype,
      treeName: h.treeName,
      keystoneName: keystone?.name ?? 'Keystone',
      actionSkillName: h.actionSkillName,
      spritePath: h.spritePath,
      level: state.account.level,
      power: playerPower,
      dps: playerDps,
      maxHp: playerHp,
      maxShield: playerShield,
      critChance: playerCrit,
      mitigationPct: playerMit,
      proofCount: state.collections.length,
      bestEndlessDepth: state.lifetime.bestEndlessDepth,
      trophies: h.pinnedTrophies && h.pinnedTrophies.length > 0 ? h.pinnedTrophies : [0, 1, 2],
      allegiance,
      liveStatus: state.run.running && state.run.activeMode ? `Active: ${state.run.activeMode.toUpperCase()}` : 'Standby in Camp',
      merchantTier: state.lifetime.tradesCompleted >= 10 ? 'Verified Merchant' : 'Wasteland Trader',
      merchantRating: 4.9,
      tradeVolumeCr: state.market.history.reduce((s, t) => s + t.priceCr, 0),
      serviceBadge: state.lifetime.servicesDone >= 3 ? '⚡ Reliable Tech' : undefined,
      commendations: { clean_build: 4, fair_trader: 3, clutch_carry: 2 },
      highlights: [
        { date: 'Today', text: `Reached Lv.${state.account.level} · ${state.lifetime.totalKills} drones scrapped` },
        { date: 'Season', text: `Cleared ${state.lifetime.bossesCleared} Foundry Bosses · Endless D-${state.lifetime.bestEndlessDepth}` },
        { date: 'Archive', text: `Unlocked ${state.collections.length}/81 Collection Proofs` },
      ],
      loadout,
    };
  }

  const known = RIVAL_PROFILES[handle];
  const seed = hashStringSeed(handle);
  const hunterId: HunterId = known
    ? known.archetype === 'Demolition'
      ? 'silas'
      : known.archetype === 'Scavenger'
        ? 'josie'
        : known.archetype === 'Fixer'
          ? 'doc'
          : 'vesper'
    : HUNTER_IDS[seed % HUNTER_IDS.length];

  const hTemplate = state.hunters[hunterId];
  const tree = HUNTER_SKILL_TREES[hunterId];
  const keystone = tree.find((n) => n.isKeystone);
  const level = known?.level ?? 22 + (seed % 64);
  const power = known?.power ?? Math.round(320 + level * 22);
  const allegiance = MAKERS[seed % MAKERS.length];
  const dps = Math.round(power * (1.15 + (seed % 35) / 100));
  const maxHp = Math.round(280 + level * 24 + power * 0.45);
  const maxShield = Math.round(220 + level * 18 + power * 0.52);
  const critChance = 18 + (seed % 26);
  const mitigationPct = 16 + (seed % 28);
  const bestEndlessDepth = 12 + (seed % 52);

  const slots: GearSlot[] = ['primary', 'secondary', 'heavy', 'ordnance', 'shield', 'classMod', 'relic'];
  const loadout = {} as Record<GearSlot, GearItem>;
  for (const s of slots) {
    const override = s === 'primary' ? known?.weapon : s === 'shield' ? known?.shield : undefined;
    loadout[s] = buildDeterministicSlotItem(handle, s, level, allegiance, override);
  }

  const given = state.social.commendationsGiven[handle] ?? [];
  const baseComm: Record<CommendationKind, number> = {
    clean_build: 6 + (seed % 24) + (given.includes('clean_build') ? 1 : 0),
    fair_trader: 4 + ((seed >> 3) % 19) + (given.includes('fair_trader') ? 1 : 0),
    clutch_carry: 3 + ((seed >> 5) % 16) + (given.includes('clutch_carry') ? 1 : 0),
  };

  const bossIdx = seed % BOSSES.length;
  const crafter = MASTER_CRAFTER_BOARD.find((c) => c.handle === handle);

  return {
    handle,
    isSelf: false,
    callsign: CALLSIGNS[seed % CALLSIGNS.length],
    hunterId,
    hunterName: known?.hunterName ?? hTemplate.name,
    archetype: known?.archetype ?? hTemplate.archetype,
    treeName: hTemplate.treeName,
    keystoneName: keystone?.name ?? 'Keystone',
    actionSkillName: hTemplate.actionSkillName,
    spritePath: hTemplate.spritePath,
    level,
    power,
    dps,
    maxHp,
    maxShield,
    critChance,
    mitigationPct,
    proofCount: known?.proofCount ?? 28 + (seed % 49),
    bestEndlessDepth,
    trophies: known?.trophies ?? [seed % 20, 21 + (seed % 25), 47 + (seed % 30)],
    allegiance,
    liveStatus: LIVE_STATUSES[seed % LIVE_STATUSES.length],
    merchantTier: crafter ? 'Foundry Artisan' : power > 1800 ? 'Verified Merchant' : 'Bulk Broker',
    merchantRating: Number((4.6 + (seed % 5) * 0.1).toFixed(1)),
    tradeVolumeCr: 42000 + (seed % 380000),
    serviceBadge: crafter ? `${crafter.speedBadge} · ${crafter.qualityBadge}` : undefined,
    commendations: baseComm,
    highlights: [
      { date: '2d ago', text: `Cleared ${BOSSES[bossIdx].name} (Boss #${BOSSES[bossIdx].order}) solo` },
      { date: '5d ago', text: `Reached Endless Chaos Depth D-${bestEndlessDepth}` },
      { date: '1w ago', text: `Pledged allegiance to ${MANUFACTURERS[allegiance].name}` },
    ],
    loadout,
  };
}

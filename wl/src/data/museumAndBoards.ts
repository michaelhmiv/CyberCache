// Dedicated Collection Museum catalog and Per-Stat Leaderboard / Multiplayer Comparison engine.

import type { ComputedStats, GameState, Rarity } from '../types';
import {
  BOSSES,
  CACHE_FORGE_LEGENDARY_EFFECTS,
  MANUFACTURERS,
  ROAM_AREAS,
} from './catalog';

export type MuseumCategory = 'all' | 'legendaries' | 'boss_drops' | 'frames' | 'elites';

export interface MuseumEntry {
  id: string;
  name: string;
  category: Exclude<MuseumCategory, 'all'>;
  rarity: Rarity;
  sourceHint: string;
  lore: string;
  serverFirst: string;
  ownershipPct: number;
  iconKind: 'weapon' | 'boss' | 'shield' | 'relic' | 'elite';
  discovered: boolean;
}

const SERVER_FIRST_HANDLES = [
  '@VaultArchivist',
  '@KilnBreaker',
  '@IronMaw',
  '@RustViper',
  '@PrismAce',
  '@AshRunner',
  '@BrassForge',
];

export function buildCollectionMuseum(state: GameState): MuseumEntry[] {
  const entries: MuseumEntry[] = [];
  const invNames = new Set(state.inventory.map((i) => i.name.toLowerCase()));
  const invEffects = new Set(state.inventory.map((i) => (i.legendaryEffect ?? '').toLowerCase()));
  const clearedBosses = new Set(state.run.bossFirstClearedIds);

  // 1. Boss-Dedicated Drops (13 sequential Foundry Bosses)
  BOSSES.forEach((b, idx) => {
    const discovered =
      clearedBosses.has(b.id) ||
      invNames.has(b.signatureDrop.toLowerCase()) ||
      state.collections.includes(idx);
    entries.push({
      id: `mus_boss_${b.id}`,
      name: b.signatureDrop,
      category: 'boss_drops',
      rarity: 'legendary',
      sourceHint: `Boss-drop only: ${b.name} (Boss #${b.order}, Lv.${b.level})`,
      lore: b.signatureEffect,
      serverFirst: SERVER_FIRST_HANDLES[idx % SERVER_FIRST_HANDLES.length],
      ownershipPct: Number(Math.max(0.8, 18.5 - idx * 1.35).toFixed(1)),
      iconKind: 'boss',
      discovered,
    });
  });

  // 2. Cache-Forge Legendaries (8 signature Legendary effects)
  CACHE_FORGE_LEGENDARY_EFFECTS.forEach((ef, idx) => {
    const lowerName = ef.name.toLowerCase();
    const hasEffect = Array.from(invEffects).some((e) => e.includes(lowerName));
    const discovered = hasEffect || state.lifetime.legendariesFound > idx || state.collections.includes(20 + idx);
    entries.push({
      id: `mus_leg_${idx + 1}`,
      name: `${ef.name} Frame`,
      category: 'legendaries',
      rarity: 'legendary',
      sourceHint: 'CyberCache Box (2.0% Leg) or Roaming / Cache-Forge rolls',
      lore: `${ef.desc} Best with: ${ef.bestWith}`,
      serverFirst: SERVER_FIRST_HANDLES[(idx + 2) % SERVER_FIRST_HANDLES.length],
      ownershipPct: Number(Math.max(2.4, 14.2 - idx * 1.1).toFixed(1)),
      iconKind: 'weapon',
      discovered,
    });
  });

  // 3. Weapon, Shield & Relic Frames (12 Epic/Rare frames)
  const frameSpecs: Array<{
    id: string;
    name: string;
    rarity: Rarity;
    matchSlot: string;
    matchMaker?: string;
    hint: string;
    lore: string;
    iconKind: MuseumEntry['iconKind'];
  }> = [
    { id: 'frm_iw_shot', name: 'Ironwood Pneumatic Rivet Shotgun', rarity: 'rare', matchSlot: 'primary', matchMaker: 'ironwood', hint: 'Rust Flats Roam or Workshop Primary Frame', lore: 'Heavy-gauge tungsten rivet scattergun favored by scrapyard breachers.', iconKind: 'weapon' },
    { id: 'frm_rl_smg', name: 'Redline Overpressure SMG', rarity: 'rare', matchSlot: 'primary', matchMaker: 'redline', hint: 'Crane Spine Ridge or Redline Rep Desk', lore: 'High-RPM rotary iron chamber built to stack sustained Overdrive.', iconKind: 'weapon' },
    { id: 'frm_bf_mort', name: 'BlastForge Kiln Mortar', rarity: 'epic', matchSlot: 'heavy', matchMaker: 'blastforge', hint: 'Furnace Row Docks or Workshop Mortar Frame', lore: 'Slag-lined heavy launcher delivering thermite splash ordnance.', iconKind: 'weapon' },
    { id: 'frm_pr_beam', name: 'Prismatek Coherent Beam', rarity: 'epic', matchSlot: 'primary', matchMaker: 'prismatek', hint: 'Capacitor Rift or Prismatek Rep Desk', lore: 'Focused arc-lens emitter that chains elemental status across drones.', iconKind: 'weapon' },
    { id: 'frm_tt_spray', name: 'ThrowTech Acid Sprayer', rarity: 'rare', matchSlot: 'secondary', matchMaker: 'throwtech', hint: 'Dustwaste Frontier or ThrowTech Rep Desk', lore: 'Modular corrosive sidearm with explosive mag-detonation chambers.', iconKind: 'weapon' },
    { id: 'frm_hw_sniper', name: 'HelixWorks Void Longarm', rarity: 'epic', matchSlot: 'primary', matchMaker: 'helixworks', hint: 'Bulkhead Seven or HelixWorks Rank-2 Shelf', lore: 'Void-tuned precision rail rifle built for boss weakpoint crits.', iconKind: 'weapon' },
    { id: 'frm_sh_nova', name: 'Prismatek Nova Bulkhead', rarity: 'epic', matchSlot: 'shield', hint: 'Shield Tech Recalibration or Capacitor Rift', lore: 'Discharges a 150% capacity shockwave the moment the barrier breaks.', iconKind: 'shield' },
    { id: 'frm_sh_absorb', name: 'Aegis Absorb Shell', rarity: 'rare', matchSlot: 'shield', hint: 'Starter Loadout or Workshop Shield Frame', lore: '15% chance per incoming hit to siphon impact directly into capacitor charge.', iconKind: 'shield' },
    { id: 'frm_sh_amp', name: 'Foundry Amp Capacitor', rarity: 'epic', matchSlot: 'shield', hint: 'Boss Drops or Shield Tech Board', lore: 'Channels +25% amplified shot output while capacitor holds at 100%.', iconKind: 'shield' },
    { id: 'frm_sh_turtle', name: 'Ironwood Turtle Ward', rarity: 'rare', matchSlot: 'shield', hint: 'Bulkhead Seven or Workshop Shield Frame', lore: 'Massive 1.5x bulkhead barrier capacity engineered for Endless depth pushes.', iconKind: 'shield' },
    { id: 'frm_rel_gyro', name: 'Crafted Amber Gyro-Relic', rarity: 'rare', matchSlot: 'relic', hint: 'Workshop Relic Recipe or Silo Delta Extraction', lore: 'Stabilized salvage gyroscope boosting scrapyard yield and drop luck.', iconKind: 'relic' },
    { id: 'frm_rel_comp', name: 'Crafted Vault Compass', rarity: 'epic', matchSlot: 'relic', hint: 'Workshop Relic Recipe (Lv.7+) or Vault Bore', lore: 'Deep-strata compass attuned to rare essence veins and hidden caches.', iconKind: 'relic' },
  ];

  frameSpecs.forEach((f, idx) => {
    const hasMatch = state.inventory.some(
      (it) =>
        it.slot === f.matchSlot &&
        (!f.matchMaker || it.manufacturer === f.matchMaker) &&
        (f.rarity === 'rare' || it.rarity === 'epic' || it.rarity === 'legendary'),
    );
    const discovered = hasMatch || state.collections.includes(idx) || (idx < 2 && state.lifetime.totalKills >= 1);
    entries.push({
      id: `mus_${f.id}`,
      name: f.name,
      category: 'frames',
      rarity: f.rarity,
      sourceHint: f.hint,
      lore: f.lore,
      serverFirst: SERVER_FIRST_HANDLES[(idx + 4) % SERVER_FIRST_HANDLES.length],
      ownershipPct: Number(Math.max(12, 68 - idx * 4.5).toFixed(1)),
      iconKind: f.iconKind,
      discovered,
    });
  });

  // 4. Zone Elites (7 Sector Elite Trophies)
  ROAM_AREAS.forEach((a, idx) => {
    const masteryRank = state.areaMastery[a.id]?.rank ?? 0;
    const discovered =
      masteryRank >= 1 ||
      (idx === 0 && state.lifetime.totalKills >= 5) ||
      state.account.level >= a.level + 4;
    const makerName = MANUFACTURERS[a.manufacturerBias]?.name ?? a.manufacturerBias;
    entries.push({
      id: `mus_elite_${a.id}`,
      name: `${a.enemyPool[0]} Trophy`,
      category: 'elites',
      rarity: idx >= 4 ? 'epic' : 'rare',
      sourceHint: `Defeat Elites in ${a.name} (Lv.${a.level}+ · ${makerName} sector)`,
      lore: `Recovered elite telemetry core from ${a.name} (${a.danger} danger, weak to ${a.weakness.toUpperCase()}).`,
      serverFirst: SERVER_FIRST_HANDLES[(idx + 1) % SERVER_FIRST_HANDLES.length],
      ownershipPct: Number(Math.max(4.5, 58 - idx * 8.2).toFixed(1)),
      iconKind: 'elite',
      discovered,
    });
  });

  return entries;
}

// ===== Per-Stat Leaderboards & Multiplayer Comparison Engine =====

export type LeaderboardStatId =
  | 'level'
  | 'kills'
  | 'bosses'
  | 'endless'
  | 'caches'
  | 'legendaries'
  | 'market'
  | 'crafts'
  | 'proofs'
  | 'dps';

export interface LeaderboardEntryRow {
  rank: number;
  handle: string;
  value: number;
  isSelf?: boolean;
  isRival?: boolean;
  isFollowed?: boolean;
  deltaVsMe: number; // entry.value - myValue (positive means they are ahead)
  myDeltaVsThem: number; // myValue - entry.value (positive means I am ahead)
}

export interface PerStatLeaderboard {
  id: LeaderboardStatId;
  label: string;
  shortLabel: string;
  unit: string;
  myValue: number;
  myRank: number;
  totalPlayers: number;
  percentileTop: number; // e.g., Top 14%
  leader: LeaderboardEntryRow;
  nextAbove: LeaderboardEntryRow | null;
  rivalComparisons: LeaderboardEntryRow[];
  rows: LeaderboardEntryRow[];
}

interface RosterSeed {
  handle: string;
  level: number;
  kills: number;
  bosses: number;
  endless: number;
  caches: number;
  legendaries: number;
  market: number;
  crafts: number;
  proofs: number;
  dps: number;
}

const SERVER_LEADERBOARD_ROSTER: RosterSeed[] = [
  { handle: '@VaultArchivist', level: 88, kills: 5120, bosses: 58, endless: 44, caches: 92, legendaries: 24, market: 540_000, crafts: 184, proofs: 79, dps: 3420 },
  { handle: '@KilnBreaker', level: 81, kills: 4480, bosses: 64, endless: 39, caches: 78, legendaries: 21, market: 410_000, crafts: 142, proofs: 74, dps: 3180 },
  { handle: '@IronMaw', level: 78, kills: 4190, bosses: 51, endless: 42, caches: 66, legendaries: 19, market: 365_000, crafts: 128, proofs: 71, dps: 2890 },
  { handle: '@PrismAce', level: 74, kills: 3640, bosses: 44, endless: 38, caches: 71, legendaries: 17, market: 337_100, crafts: 155, proofs: 66, dps: 2450 },
  { handle: '@RustViper', level: 72, kills: 4820, bosses: 49, endless: 34, caches: 61, legendaries: 16, market: 298_000, crafts: 118, proofs: 68, dps: 2310 },
  { handle: '@AshRunner', level: 68, kills: 4410, bosses: 38, endless: 29, caches: 54, legendaries: 14, market: 245_000, crafts: 96, proofs: 62, dps: 1940 },
  { handle: '@BrassForge', level: 65, kills: 2920, bosses: 31, endless: 24, caches: 48, legendaries: 11, market: 215_000, crafts: 215, proofs: 59, dps: 1680 },
  { handle: '@AmberBroker', level: 58, kills: 1940, bosses: 22, endless: 19, caches: 43, legendaries: 10, market: 640_000, crafts: 134, proofs: 52, dps: 1420 },
  { handle: '@SlagHound', level: 42, kills: 1180, bosses: 14, endless: 14, caches: 26, legendaries: 6, market: 94_000, crafts: 68, proofs: 34, dps: 980 },
  { handle: '@RivetKid', level: 24, kills: 420, bosses: 6, endless: 8, caches: 14, legendaries: 3, market: 32_000, crafts: 31, proofs: 19, dps: 640 },
  { handle: '@DustScout', level: 12, kills: 145, bosses: 2, endless: 4, caches: 6, legendaries: 1, market: 8_400, crafts: 12, proofs: 11, dps: 410 },
  { handle: '@ScrapRookie', level: 5, kills: 32, bosses: 1, endless: 2, caches: 2, legendaries: 0, market: 1_800, crafts: 4, proofs: 6, dps: 240 },
];

export const LEADERBOARD_STATS: Array<{
  id: LeaderboardStatId;
  label: string;
  shortLabel: string;
  unit: string;
}> = [
  { id: 'level', label: 'Account Level', shortLabel: 'Level', unit: 'Lv.' },
  { id: 'kills', label: 'Total Kills', shortLabel: 'Kills', unit: '' },
  { id: 'bosses', label: 'Boss Clears', shortLabel: 'Bosses', unit: '' },
  { id: 'endless', label: 'Endless Depth', shortLabel: 'Endless', unit: 'D-' },
  { id: 'caches', label: 'Caches Opened', shortLabel: 'Caches', unit: '' },
  { id: 'legendaries', label: 'Legendaries Found', shortLabel: 'Leg.', unit: '' },
  { id: 'market', label: 'Market Volume', shortLabel: 'Market', unit: 'Cr' },
  { id: 'crafts', label: 'Crafts Completed', shortLabel: 'Crafts', unit: '' },
  { id: 'proofs', label: 'Collection Proofs', shortLabel: 'Proofs', unit: '/81' },
  { id: 'dps', label: 'Effective DPS', shortLabel: 'DPS', unit: '' },
];

export function getPlayerStatValue(statId: LeaderboardStatId, state: GameState, stats: ComputedStats): number {
  switch (statId) {
    case 'level':
      return state.account.level;
    case 'kills':
      return state.lifetime.totalKills;
    case 'bosses':
      return state.lifetime.bossesCleared;
    case 'endless':
      return state.lifetime.bestEndlessDepth;
    case 'caches':
      return state.milestones.cachesCracked;
    case 'legendaries':
      return state.lifetime.legendariesFound;
    case 'market':
      return state.market.history.reduce((sum, h) => sum + h.priceCr, 0) + state.lifetime.creditsEarned;
    case 'crafts':
      return state.lifetime.itemsCrafted;
    case 'proofs':
      return state.collections.length;
    case 'dps':
      return Math.round(stats.dps);
  }
}

export function formatLeaderboardValue(statId: LeaderboardStatId, val: number): string {
  const n = Math.round(val);
  if (statId === 'level') return `Lv.${n}`;
  if (statId === 'endless') return `D-${n}`;
  if (statId === 'proofs') return `${n}/81`;
  if (statId === 'market') {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M Cr`;
    if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K Cr`;
    return `${n.toLocaleString()} Cr`;
  }
  return n.toLocaleString();
}

export function buildPerStatLeaderboard(
  statId: LeaderboardStatId,
  state: GameState,
  stats: ComputedStats,
): PerStatLeaderboard {
  const meta = LEADERBOARD_STATS.find((s) => s.id === statId) ?? LEADERBOARD_STATS[0];
  const myValue = getPlayerStatValue(statId, state, stats);
  const myHandle = state.account.handle.startsWith('@') ? state.account.handle : `@${state.account.handle}`;
  const rivals = new Set(state.social.rivalHandles);
  const followed = new Set(state.social.followedHandles);

  const combined: Array<{ handle: string; value: number; isSelf: boolean }> = [
    ...SERVER_LEADERBOARD_ROSTER.map((r) => ({ handle: r.handle, value: r[statId], isSelf: false })),
    { handle: myHandle, value: myValue, isSelf: true },
  ].sort((a, b) => b.value - a.value || (a.isSelf ? -1 : 1));

  const rows: LeaderboardEntryRow[] = combined.map((entry, idx) => ({
    rank: idx + 1,
    handle: entry.handle,
    value: entry.value,
    isSelf: entry.isSelf,
    isRival: rivals.has(entry.handle),
    isFollowed: followed.has(entry.handle),
    deltaVsMe: entry.value - myValue,
    myDeltaVsThem: myValue - entry.value,
  }));

  const myRowIdx = rows.findIndex((r) => r.isSelf);
  const myRank = myRowIdx >= 0 ? rows[myRowIdx].rank : rows.length;
  const totalPlayers = 1240;
  // Smooth percentile projection from roster rank
  const pctRaw = myRank === 1 ? 1 : Math.min(99, Math.max(1, Math.round((myRank / rows.length) * 65)));
  const nextAbove = myRowIdx > 0 ? rows[myRowIdx - 1] : null;
  const rivalComparisons = rows.filter((r) => !r.isSelf && (r.isRival || r.isFollowed)).slice(0, 3);

  return {
    id: statId,
    label: meta.label,
    shortLabel: meta.shortLabel,
    unit: meta.unit,
    myValue,
    myRank,
    totalPlayers,
    percentileTop: pctRaw,
    leader: rows[0],
    nextAbove,
    rivalComparisons,
    rows,
  };
}

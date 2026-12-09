// Pure build-planning, combo-discovery, boss-projection, and bottleneck analytics
// for CyberCache: Wasteland Loot. Zero side effects; safe to call from any UI view or modal.

import type {
  ComputedStats,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  StackItem,
} from '../types';
import {
  ALL_LEGENDARY_EFFECTS,
  BOSSES,
  ELEMENT_LABELS,
  GEAR_SLOTS,
  HUNTER_SKILL_TREES,
  MANUFACTURERS,
  RARITY_ORDER,
  RISK_SETTINGS,
  SLOT_LABELS,
  calcSkillPointsSpent,
  getHunterSkillPointPool,
} from './catalog';
import { hashStringSeed, MANUFACTURER_GIMMICKS } from './procedural';
import { getDualElementCombo, GLITCH_BEHAVIORS } from './weaponVariations';

export interface SynergyEntry {
  id: string;
  label: string;
  detail: string;
  tone: 'green' | 'cyan' | 'amber' | 'red';
  isAnti?: boolean;
}

export interface EndlessBreakpointInfo {
  breakpointDepth: number;
  currentDepth: number;
  enemyDmgAtBreakpoint: number;
  status: 'safe' | 'approaching' | 'danger';
  summary: string;
}

export interface BuildIdentityDiagnosis {
  title: string;
  strengths: string[];
  bottleneck: {
    label: string;
    detail: string;
    fixAction: string;
    fixAttr: string;
  };
}

function getEquippedItems(state: GameState): GearItem[] {
  const h = state.hunters[state.activeHunterId];
  const out: GearItem[] = [];
  for (const slot of GEAR_SLOTS) {
    const id = h.loadout[slot];
    if (!id) continue;
    const it = state.inventory.find((x) => x.id === id);
    if (it) out.push(it);
  }
  return out;
}

/** 1-line "Best With" hint for any of the 25 Legendary Effects. */
export function getLegendaryBestWith(effectText?: string): string | null {
  if (!effectText) return null;
  const match = ALL_LEGENDARY_EFFECTS.find(
    (e) => effectText.toLowerCase().startsWith(e.name.toLowerCase()) || effectText === e.desc,
  );
  return match?.bestWith ?? 'High-power builds matching your active Hunter archetype.';
}

/** Deterministic per-affix roll quality (42..100%) derived from item seed + rollQuality. */
export function getAffixRollPercents(item: GearItem): number[] {
  const seed = item.seed ?? hashStringSeed(item.id);
  return item.affixes.map((_, idx) => {
    const h = Math.imul(seed ^ ((idx + 1) * 0x45d9f3b), 0x27d4eb2d) >>> 0;
    const jitter = (h % 19) - 9; // -9..+9 around item.rollQuality
    return Math.max(38, Math.min(100, Math.round(item.rollQuality + jitter)));
  });
}

/** Detects active build synergies & anti-synergies across equipped gear, hunter, and tree. */
export function detectBuildSynergies(
  state: GameState,
  stats: ComputedStats,
): { combos: SynergyEntry[]; antiSynergies: SynergyEntry[] } {
  const h = state.hunters[state.activeHunterId];
  const eq = getEquippedItems(state);
  const primary = eq.find((i) => i.slot === 'primary');
  const secondary = eq.find((i) => i.slot === 'secondary');
  const heavy = eq.find((i) => i.slot === 'heavy');
  const shield = eq.find((i) => i.slot === 'shield');
  const classMod = eq.find((i) => i.slot === 'classMod');
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];

  const combos: SynergyEntry[] = [];
  const antiSynergies: SynergyEntry[] = [];

  // 1. Hunter + Manufacturer / Weapon Type Combos
  if (h.id === 'vesper' && primary && (primary.manufacturer === 'ironwood' || primary.manufacturer === 'redline')) {
    combos.push({
      id: 'gs_crit_iron',
      label: 'Deadeye Crit Engine',
      detail: `${h.name}'s +15% Crit pairs with ${MANUFACTURERS[primary.manufacturer].name} (${MANUFACTURER_GIMMICKS[primary.manufacturer].name}).`,
      tone: 'green',
    });
  }
  if (h.id === 'silas' && (primary?.manufacturer === 'blastforge' || heavy?.manufacturer === 'blastforge')) {
    combos.push({
      id: 'demo_splash',
      label: 'Foundry Splash Chain',
      detail: 'Demolition +15% Heavy/Splash stacks multiplicatively with BlastForge Explosive Splash.',
      tone: 'green',
    });
  }
  if (h.id === 'doc' && shield && (shield.manufacturer === 'prismatek' || shield.shieldBehavior === 'Nova' || shield.shieldBehavior === 'Amp')) {
    combos.push({
      id: 'fixer_cap',
      label: 'Capacitor Overdrive',
      detail: `Fixer +12% Max Shield amplifies ${shield.shieldBehavior ?? 'Prismatek'} barrier output.`,
      tone: 'cyan',
    });
  }
  if (h.id === 'josie' && eq.some((i) => i.manufacturer === 'throwtech' || (i.stats.lootLuck ?? 0) >= 8)) {
    combos.push({
      id: 'scav_magnet',
      label: 'Magnet Salvage Loop',
      detail: 'Scavenger +18% Loot & Scrap compounds with ThrowTech salvage & Relic Luck.',
      tone: 'green',
    });
  }

  // 2. Dual-Element / Glitch-Forged Combo
  if (primary?.glitchForged && primary.secondaryElement) {
    const dualCombo = getDualElementCombo(primary.element, primary.secondaryElement);
    const gb = primary.glitchBehavior ? GLITCH_BEHAVIORS[primary.glitchBehavior] : null;
    combos.push({
      id: 'glitch_dual',
      label: dualCombo ? `${dualCombo.name}${gb ? ` · ${gb.shortTag}` : ''}` : `Dual-El (${ELEMENT_LABELS[primary.element]}/${ELEMENT_LABELS[primary.secondaryElement]})`,
      detail: `Glitch-Forged primary checks both elements for ×1.30 weakness triggers${dualCombo ? ` (${dualCombo.bonusDesc})` : ''}${gb ? ` · ${gb.name}` : ''}.`,
      tone: 'cyan',
    });
  }

  // 2b. Weapon Quirk / Anointment Synergy
  if (primary?.quirk) {
    combos.push({
      id: 'primary_quirk',
      label: `Quirk: ${primary.quirk.shortLabel}`,
      detail: `${primary.quirk.name} — ${primary.quirk.desc}`,
      tone: 'amber',
    });
  }

  // 3. Boss Element Counter Combo
  if (primary && (primary.element === boss.weakness || primary.secondaryElement === boss.weakness)) {
    combos.push({
      id: 'boss_weak_match',
      label: `Boss Counter (×1.30)`,
      detail: `${ELEMENT_LABELS[boss.weakness]} primary exploits ${boss.name}'s elemental weakness.`,
      tone: 'green',
    });
  }

  // 4. Class Mod + Skill Tree Synergy
  if (classMod && classMod.classModHunter === h.id && classMod.classModBoosts) {
    const boostSum = Object.values(classMod.classModBoosts).reduce((a, b) => a + b, 0);
    if (boostSum > 0) {
      combos.push({
        id: 'mod_tree_link',
        label: `Mod Link (+${boostSum} Ranks)`,
        detail: `${classMod.name} adds +${boostSum} effective skill ranks (+${boostSum * 4}% DMG, +${boostSum * 18} HP).`,
        tone: 'cyan',
      });
    }
  }

  // 5. Secondary Weapon 30% + Crit / Hot Swapper
  if (primary && secondary) {
    if (secondary.manufacturer === 'redline' || (secondary.stats.critChance ?? 0) >= 10) {
      combos.push({
        id: 'sec_crit_feed',
        label: 'Sidearm Crit Feed',
        detail: `${secondary.name} contributes 30% DPS + crit chance to your active volley.`,
        tone: 'amber',
      });
    }
  }

  // 6. Shield + Mitigation Combos
  if (shield?.shieldBehavior === 'Amp' && stats.mitigationPct >= 30) {
    combos.push({
      id: 'amp_uptime',
      label: 'Amp Barrier Lock',
      detail: 'High Mitigation / Shield restore preserves 100% Amp +25% damage uptime.',
      tone: 'green',
    });
  }
  if (shield?.shieldBehavior === 'Nova' && stats.maxShield >= 220) {
    combos.push({
      id: 'nova_blast',
      label: `Nova Blast (${Math.round(stats.maxShield * 1.5)} DMG)`,
      detail: 'Shield break unleashes 150% Max Shield shockwave; re-arms above 50% Shield.',
      tone: 'cyan',
    });
  }

  // 7. Manufacturer Matching Parts (3+ same-maker parts on primary out of 6)
  if (primary?.weaponParts) {
    const matchCount = primary.weaponParts.filter((p) => p.manufacturer === primary.manufacturer).length;
    if (matchCount >= 3) {
      combos.push({
        id: 'matching_parts',
        label: `${matchCount}/${primary.weaponParts.length} Matching Parts`,
        detail: `${MANUFACTURERS[primary.manufacturer].name} factory-matched frame boosts primary efficiency.`,
        tone: 'amber',
      });
    }
  }

  // --- ANTI-SYNERGIES ---
  const hasVoidBargain = eq.some((i) => i.legendaryEffect?.includes('Void Bargain'));
  if (hasVoidBargain && shield?.shieldBehavior === 'Amp') {
    antiSynergies.push({
      id: 'anti_void_amp',
      label: 'Void Bargain × Amp',
      detail: 'Void Bargain drains 10% Shield per attack, immediately breaking Amp Shield 100% uptime (+25% DMG lost).',
      tone: 'red',
      isAnti: true,
    });
  }
  if (shield?.shieldBehavior === 'Turtle' && (h.id === 'vesper' || state.run.riskSetting === 'AllIn' || eq.some((i) => i.affixes.some((a) => a.includes('Shield Recharge'))))) {
    antiSynergies.push({
      id: 'anti_turtle_recharge',
      label: 'Turtle 0.5× Recharge',
      detail: 'Turtle Shield halves recharge rate (2-tick delay), slowing shield recovery on fast/aggressive builds.',
      tone: 'amber',
      isAnti: true,
    });
  }
  if (classMod && classMod.classModHunter && classMod.classModHunter !== h.id) {
    antiSynergies.push({
      id: 'anti_wrong_mod',
      label: 'Off-Class Mod',
      detail: `${classMod.name} is bound to ${state.hunters[classMod.classModHunter].name} — its +N skill boosts are inactive on ${h.name}!`,
      tone: 'red',
      isAnti: true,
    });
  }
  if (primary && primary.element === boss.resistance && primary.secondaryElement !== boss.weakness) {
    antiSynergies.push({
      id: 'anti_boss_res',
      label: `Resisted by ${boss.name.split(',')[0]}`,
      detail: `${ELEMENT_LABELS[primary.element]} deals ×0.70 damage vs prepped boss (${boss.name}). Swap to ${ELEMENT_LABELS[boss.weakness]}!`,
      tone: 'red',
      isAnti: true,
    });
  }
  if (state.run.riskSetting === 'AllIn' && stats.mitigationPct < 25) {
    antiSynergies.push({
      id: 'anti_allin_low_mit',
      label: 'All-In + Low Mit',
      detail: `All-In reduces survival by 20% while Mitigation is only ${stats.mitigationPct}% — high knockdown risk.`,
      tone: 'amber',
      isAnti: true,
    });
  }

  return { combos, antiSynergies };
}

/** Item-specific "Synergizes With" & anti-synergy tags for Item Inspect. */
export function getItemSynergies(
  item: GearItem,
  state: GameState,
): { matches: string[]; warnings: string[] } {
  const h = state.hunters[state.activeHunterId];
  const eq = getEquippedItems(state);
  const shield = eq.find((i) => i.slot === 'shield');
  const primary = eq.find((i) => i.slot === 'primary');
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];

  const matches: string[] = [];
  const warnings: string[] = [];

  if (item.element === boss.weakness || item.secondaryElement === boss.weakness) {
    matches.push(`×1.30 vs ${boss.name.split(',')[0]} (${ELEMENT_LABELS[boss.weakness]})`);
  } else if (item.element === boss.resistance && item.secondaryElement !== boss.weakness) {
    warnings.push(`×0.70 Resisted by ${boss.name.split(',')[0]}`);
  }

  if (item.manufacturer === 'ironwood' && h.id === 'vesper') {
    matches.push(`${h.name} Deadeye Crit (+15% Crit × Heavy Crit)`);
  } else if (item.manufacturer === 'blastforge' && h.id === 'silas') {
    matches.push(`${h.name} Splash Mastery (+15% Heavy/Splash)`);
  } else if (item.manufacturer === 'prismatek' && h.id === 'doc') {
    matches.push(`${h.name} Shield & Capacitor Mesh (+12% Shield)`);
  } else if (item.manufacturer === 'throwtech' && h.id === 'josie') {
    matches.push(`${h.name} Scrap Magnet (+18% Loot/Scrap)`);
  } else if (item.manufacturer === 'redline' && h.id === 'vesper') {
    matches.push(`${h.name} Hair Trigger + Overdrive ROF`);
  }

  if (item.slot === 'classMod') {
    if (item.classModHunter === h.id) {
      matches.push(`Active on ${h.name} (${h.treeName} tree)`);
    } else if (item.classModHunter) {
      warnings.push(`Bound to ${state.hunters[item.classModHunter].name} (inactive on ${h.name})`);
    }
  }

  if (item.slot === 'shield') {
    if (item.shieldBehavior === 'Amp' && eq.some((i) => i.legendaryEffect?.includes('Void Bargain'))) {
      warnings.push('Anti-Synergy: Void Bargain drains Shield, breaking Amp 100% uptime');
    }
    if (item.shieldBehavior === 'Turtle') {
      warnings.push('Turtle halves recharge rate (2-tick delay) — slows Amp/fast-clear recovery');
      if (h.id === 'silas') matches.push(`${h.name} High-Mitigation Hull Tanking`);
    }
    if (item.shieldBehavior === 'Nova' && h.id === 'doc') {
      matches.push(`${h.name} Harmonic Shielding scales 150% Nova blast`);
    }
  }

  if (item.legendaryEffect?.includes('Void Bargain') && shield?.shieldBehavior === 'Amp') {
    warnings.push('Anti-Synergy: Drains 10% Shield, breaking equipped Amp Shield');
  }
  if (item.legendaryEffect?.includes('Hot Swapper') && eq.some((i) => i.slot === 'secondary')) {
    matches.push('Equipped Secondary Weapon triggers +20% swap burst');
  }
  if (item.legendaryEffect?.includes('Twin Rivet Bore') && (item.weaponType === 'Shotgun' || primary?.weaponType === 'Shotgun')) {
    matches.push('Pneumatic Rivet Shotgun (+2 tungsten slugs)');
  }
  if (item.glitchForged && item.secondaryElement) {
    matches.push(`Dual-Element (${ELEMENT_LABELS[item.element]}+${ELEMENT_LABELS[item.secondaryElement]})`);
  }

  // Tree synergy check
  const spentCount = Object.values(h.skillRanks).reduce((a, b) => a + b, 0);
  if (spentCount > 0 && item.affixes.some((a) => a.includes('Crit')) && h.id === 'vesper') {
    matches.push('Deadeye Iron Crit Scaling');
  }
  if (item.affixes.some((a) => a.includes('Skill Charge'))) {
    matches.push(`${h.actionSkillName} Faster Charge`);
  }

  return { matches: matches.slice(0, 4), warnings: warnings.slice(0, 3) };
}

/** Finds the weakest or missing gear slot across all 7 slots for the Gap Finder. */
export function findWeakestSlot(state: GameState): {
  slot: GearSlot;
  item: GearItem | null;
  reason: string;
  severity: 'empty' | 'low' | 'ok';
} {
  const h = state.hunters[state.activeHunterId];
  const lvl = state.account.level;

  // Priority 1: Empty slots (prioritize Primary > Shield > Secondary > ClassMod > Relic > Heavy > Ordnance)
  const priority: GearSlot[] = ['primary', 'shield', 'secondary', 'classMod', 'relic', 'heavy', 'ordnance'];
  for (const slot of priority) {
    const id = h.loadout[slot];
    const it = id ? state.inventory.find((x) => x.id === id) : null;
    if (!it) {
      const inBag = state.inventory.filter((x) => x.slot === slot).length;
      return {
        slot,
        item: null,
        reason: inBag > 0 ? `Empty (${inBag} available in Bag)` : 'Empty slot — Roam or Craft a frame',
        severity: 'empty',
      };
    }
  }

  // Priority 2: Lowest normalized score (power + rarity + level match + classMod fit)
  let worstSlot: GearSlot = 'primary';
  let worstItem: GearItem | null = null;
  let worstScore = Infinity;
  let worstReason = 'Lowest relative power';

  for (const slot of GEAR_SLOTS) {
    const it = state.inventory.find((x) => x.id === h.loadout[slot]);
    if (!it) continue;
    const rIdx = RARITY_ORDER.indexOf(it.rarity);
    const levelGap = Math.max(0, lvl - it.level);
    let score = it.stats.power + rIdx * 25 - levelGap * 18;
    let reason = `Lv.${it.level} ${it.rarity} (${it.stats.power} PWR)`;
    if (slot === 'classMod' && it.classModHunter && it.classModHunter !== h.id) {
      score -= 500;
      reason = `Wrong Hunter Mod (${state.hunters[it.classModHunter].name})`;
    } else if (levelGap >= 3) {
      reason = `${levelGap} levels behind Lv.${lvl}`;
    } else if (rIdx <= 1) {
      reason = `${it.rarity} rarity — upgrade to Rare+`;
    }
    if (score < worstScore) {
      worstScore = score;
      worstSlot = slot;
      worstItem = it;
      worstReason = reason;
    }
  }

  return {
    slot: worstSlot,
    item: worstItem,
    reason: worstReason,
    severity: worstScore < 120 ? 'low' : 'ok',
  };
}

/** 6-Element Coverage Matrix across equipped weapons/ordnance vs prepped boss. */
export function getElementalCoverage(state: GameState): Array<{
  element: ElementType;
  covered: boolean;
  sources: string[];
  isBossWeak: boolean;
  isBossResist: boolean;
}> {
  const h = state.hunters[state.activeHunterId];
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];
  const weaponSlots: GearSlot[] = ['primary', 'secondary', 'heavy', 'ordnance'];
  const allEls: ElementType[] = ['kinetic', 'fire', 'shock', 'corrosive', 'cryo', 'void'];

  return allEls.map((el) => {
    const sources: string[] = [];
    for (const s of weaponSlots) {
      const it = state.inventory.find((x) => x.id === h.loadout[s]);
      if (!it) continue;
      if (it.element === el || it.secondaryElement === el) {
        sources.push(SLOT_LABELS[s]);
      }
    }
    return {
      element: el,
      covered: sources.length > 0,
      sources,
      isBossWeak: boss.weakness === el,
      isBossResist: boss.resistance === el,
    };
  });
}

/** Computes the Endless Depth breakpoint where enemy scaling overtakes current EHP. */
export function computeEndlessBreakpoint(
  state: GameState,
  stats: ComputedStats,
): EndlessBreakpointInfo {
  const risk = RISK_SETTINGS.find((r) => r.id === state.run.riskSetting) ?? RISK_SETTINGS[1];
  const curDepth = Math.max(1, state.run.endlessDepth);
  // Enemy 1s tick dmg at depth d: (24/3) * 1.03^(d-1) mitigated vs player HP+Shield
  let bpDepth = 250;
  let dmgAtBp = 0;
  for (let d = 1; d <= 250; d++) {
    const enemyHp = Math.round(180 * Math.pow(1.06, d - 1));
    const ticksToKill = Math.max(1, Math.ceil(enemyHp / Math.max(1, stats.dmgPerTick)));
    const rawDmg = Math.max(2, Math.round((24 * Math.pow(1.03, d - 1)) / 3));
    const mitDmg = Math.max(2, Math.round((rawDmg * (1 - stats.mitigationPct / 100)) / risk.survMult));
    const ticksToSurvive = Math.max(1, Math.floor(stats.maxHp / mitDmg));
    if (ticksToKill >= ticksToSurvive) {
      bpDepth = d;
      dmgAtBp = mitDmg;
      break;
    }
    dmgAtBp = mitDmg;
  }

  const gap = bpDepth - curDepth;
  const status: EndlessBreakpointInfo['status'] =
    gap <= 0 ? 'danger' : gap <= 5 ? 'approaching' : 'safe';

  const summary =
    status === 'danger'
      ? `PAST BREAKPOINT (D-${bpDepth}): Enemy scaling (${dmgAtBp}/t) overtakes ${stats.ehp.toLocaleString()} EHP — Bank & Leave!`
      : status === 'approaching'
        ? `Approaching EHP Breakpoint at D-${bpDepth} (${gap} depths left · ~${dmgAtBp}/t incoming)`
        : `Safe to ~D-${bpDepth} (EHP ${stats.ehp.toLocaleString()} vs ~${dmgAtBp}/t at breakpoint)`;

  return {
    breakpointDepth: bpDepth,
    currentDepth: curDepth,
    enemyDmgAtBreakpoint: dmgAtBp,
    status,
    summary,
  };
}

/** Action Skill Charge Estimator (+34 Boss, +20 Endless, +3 Fixer craft, +14 Roam tick). */
export function computeActionSkillEstimator(charge: number): {
  rem: number;
  bossAttempts: number;
  endlessKills: number;
  fixerCrafts: number;
  roamTicks: number;
} {
  const rem = Math.max(0, 100 - Math.floor(charge));
  return {
    rem,
    bossAttempts: rem === 0 ? 0 : Math.ceil(rem / 34),
    endlessKills: rem === 0 ? 0 : Math.ceil(rem / 20),
    fixerCrafts: rem === 0 ? 0 : Math.ceil(rem / 3),
    roamTicks: rem === 0 ? 0 : Math.ceil(rem / 14),
  };
}

/** Shortest point-cost path of prerequisite nodes to unlock a locked Keystone or tier node. */
export function computeKeystoneShortestPath(
  hunterId: HunterId,
  ranks: Record<string, number>,
  targetNodeId: string,
): { neededPts: number; pathNodeIds: string[]; summary: string } {
  const tree = HUNTER_SKILL_TREES[hunterId];
  const target = tree.find((n) => n.id === targetNodeId);
  if (!target) return { neededPts: 0, pathNodeIds: [], summary: '' };

  const spent = calcSkillPointsSpent(hunterId, ranks);
  const neededPts = Math.max(0, target.requiresPts - spent);

  // Trace ancestor chain along the target's branch
  const pathSet = new Set<string>();
  const traceParents = (nodeId: string) => {
    const n = tree.find((x) => x.id === nodeId);
    if (!n) return;
    if (n.parentIds.length > 0 && !n.parentIds.some((pid) => (ranks[pid] ?? 0) > 0)) {
      const sameBranchParent = n.parentIds.find((pid) => tree.find((x) => x.id === pid)?.branch === n.branch) ?? n.parentIds[0];
      if (sameBranchParent && !pathSet.has(sameBranchParent)) {
        pathSet.add(sameBranchParent);
        traceParents(sameBranchParent);
      }
    }
  };
  traceParents(target.id);
  pathSet.add(target.id);

  if (neededPts === 0 && pathSet.size === 1) {
    return {
      neededPts: 0,
      pathNodeIds: [target.id],
      summary: `${target.name} is unlocked! Costs ${target.pointCost} pts.`,
    };
  }

  const pathIds = Array.from(pathSet);
  const missingParents = Math.max(0, pathIds.length - 1);
  return {
    neededPts,
    pathNodeIds: pathIds,
    summary:
      neededPts > 0
        ? `Path to ${target.name}: spend ${neededPts} more pts${missingParents > 0 ? ` along ${missingParents} highlighted branch node(s)` : ''}, then ${target.pointCost} pts.`
        : `Path to ${target.name}: invest 1+ rank in ${missingParents} highlighted prerequisite node(s).`,
  };
}

/** Exact live Consumable Buff Uptime Preview for Belt Ledger / Stack Inspect. */
export function getConsumablePreview(
  stk: StackItem,
  stats: ComputedStats,
): string {
  const id = stk.id;
  if (id === 'stk_overdrive') {
    const gain = Math.round(stats.dps * 0.22);
    return `While active (30s): +${gain} DPS (+22%), +10% Crit, +0.15× Crit Mult`;
  }
  if (id === 'stk_ammopack') {
    const gain = Math.round(stats.dps * 0.18);
    return `Roam Window (10m): +${gain} DPS (+18% Weapon DMG)`;
  }
  if (id === 'stk_medkit') {
    const heal = Math.round(stats.maxHp * 0.45);
    return `Auto <50% HP: Instant +${heal} HP restored (+${Math.round(heal / Math.max(0.2, 1 - stats.mitigationPct / 100))} EHP)`;
  }
  if (id === 'stk_shieldcap') {
    const sh = Math.round(stats.maxShield * 0.5);
    return `Auto <25% Shield: Instant +${sh} Shield restored`;
  }
  if (stk.effect.includes('Crit Chance')) {
    return `Active (${stk.durationSec ?? 600}s): Raises Crit ${stats.critChance}% → ${Math.min(85, stats.critChance + 10)}%`;
  }
  if (stk.effect.includes('Mitigation')) {
    const nextMit = Math.min(80, stats.mitigationPct + 12);
    const nextEhp = Math.round(stats.maxHp / Math.max(0.2, 1 - nextMit / 100));
    return `Active (${stk.durationSec ?? 600}s): Mit ${stats.mitigationPct}% → ${nextMit}% (+${Math.max(0, nextEhp - stats.ehp)} EHP)`;
  }
  if (stk.effect.includes('DMG') || stk.effect.includes('DPS')) {
    const gain = Math.round(stats.dps * 0.16);
    return `Active (${stk.durationSec ?? 600}s): ~+${gain} DPS while active`;
  }
  return `${stk.effect}${stk.durationSec ? ` (${stk.durationSec}s uptime)` : ''}`;
}

/** Diagnoses Build Identity & #1 Bottleneck for Hunter -> Profile. */
export function diagnoseBuildIdentity(
  state: GameState,
  stats: ComputedStats,
): BuildIdentityDiagnosis {
  const h = state.hunters[state.activeHunterId];
  const primary = state.inventory.find((i) => i.id === h.loadout.primary);
  const { combos, antiSynergies } = detectBuildSynergies(state, stats);
  const weak = findWeakestSlot(state);
  const pool = getHunterSkillPointPool(state.account.level).total;
  const spent = calcSkillPointsSpent(h.id, h.skillRanks);
  const unspent = Math.max(0, pool - spent);
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];

  const styleTag =
    stats.critChance >= 28
      ? 'CRIT-BURST'
      : stats.mitigationPct >= 40
        ? 'BULWARK TANK'
        : stats.lootLuck >= 25
          ? 'LOOT-MAGNET'
          : 'ALL-ROUNDER';
  const makerTag = primary ? MANUFACTURERS[primary.manufacturer].name.toUpperCase() : 'SCRAPYARD';
  const title = `${styleTag} ${makerTag} ${h.archetype.toUpperCase()}`;

  const strengths: string[] = [];
  if (stats.critChance >= 20) strengths.push(`Strong Crit Engine (${stats.critChance}% · ${stats.critMult.toFixed(2)}×)`);
  if (stats.ehp >= stats.maxHp * 1.35) strengths.push(`Solid EHP Pool (${stats.ehp.toLocaleString()} EHP · ${stats.mitigationPct}% Mit)`);
  if (combos.length > 0) strengths.push(`${combos.length} Active Build Synerg${combos.length > 1 ? 'ies' : 'y'} (${combos[0].label})`);
  if (stats.secondaryDps > 0) strengths.push(`Dual-Weapon Output (+${stats.secondaryDps} Secondary DPS)`);
  if (strengths.length < 2) strengths.push(`Active Power ${stats.power} PWR (${stats.dps} DPS)`);

  // Diagnose #1 Bottleneck in priority order
  if (antiSynergies.length > 0) {
    return {
      title,
      strengths: strengths.slice(0, 2),
      bottleneck: {
        label: `Anti-Synergy: ${antiSynergies[0].label}`,
        detail: antiSynergies[0].detail,
        fixAction: 'Fix on Loadout',
        fixAttr: 'data-go-tab="gear"',
      },
    };
  }
  if (weak.severity === 'empty') {
    return {
      title,
      strengths: strengths.slice(0, 2),
      bottleneck: {
        label: `Empty ${SLOT_LABELS[weak.slot]} Slot`,
        detail: weak.reason,
        fixAction: `Fill ${SLOT_LABELS[weak.slot]}`,
        fixAttr: `data-open-slot-picker="${weak.slot}"`,
      },
    };
  }
  if (unspent > 0) {
    return {
      title,
      strengths: strengths.slice(0, 2),
      bottleneck: {
        label: `${unspent} Unspent Skill Point${unspent > 1 ? 's' : ''}`,
        detail: `Unspent points leave +${unspent * 4}% DMG and +${unspent * 18} HP on the table.`,
        fixAction: 'Open Skill Tree',
        fixAttr: 'data-hunter-sub="skills"',
      },
    };
  }
  if (stats.mitigationPct < 25) {
    return {
      title,
      strengths: strengths.slice(0, 2),
      bottleneck: {
        label: `Low Mitigation (${stats.mitigationPct}% / 80% Cap)`,
        detail: 'Upgrade Shield frame or Armor platings to multiply Effective HP.',
        fixAction: 'Upgrade Shield',
        fixAttr: 'data-open-slot-picker="shield"',
      },
    };
  }
  if (primary && primary.element !== boss.weakness && primary.secondaryElement !== boss.weakness) {
    return {
      title,
      strengths: strengths.slice(0, 2),
      bottleneck: {
        label: `Missing ${ELEMENT_LABELS[boss.weakness]} vs ${boss.name.split(',')[0]}`,
        detail: `Matching ${ELEMENT_LABELS[boss.weakness]} grants ×1.30 Boss DPS.`,
        fixAction: 'Swap Weapon',
        fixAttr: 'data-open-slot-picker="primary"',
      },
    };
  }
  return {
    title,
    strengths: strengths.slice(0, 2),
    bottleneck: {
      label: `Weakest Piece: ${SLOT_LABELS[weak.slot]}`,
      detail: weak.reason,
      fixAction: `Upgrade ${SLOT_LABELS[weak.slot]}`,
      fixAttr: `data-open-slot-picker="${weak.slot}"`,
    },
  };
}

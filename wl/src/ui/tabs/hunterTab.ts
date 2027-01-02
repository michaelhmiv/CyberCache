import type { ComputedStats, GameState, HunterId, SharedBackendSnapshot } from '../../types';
import { FEATURE_FLAGS, isLiveBackendMode } from '../../data/featureFlags';
import {
  CACHE_RANK_BUNDLES,
  CACHE_RANK_COSTS,
  CACHE_RANK_TRACKS,
  COSMETIC_SKINS,
  HUNTER_BRANCH_META,
  HUNTER_IDS,
  HUNTER_SKILL_TREES,
  PROOF_CATALOG,
  RESEARCH_COURSES,
  SKILL_BUILD_TEMPLATES,
  SKILL_TIER_LABELS,
  TINT_PALETTES,
  calcSkillPointsSpent,
  getFinishTier,
  getHunterSkillPointPool,
  getMaxTreePoints,
  isSkillNodeUnlocked,
  type SkillBranchId,
  type SkillNodeDef,
  type SkillTemplateId,
  type SkillTier,
} from '../../data/catalog';
import { confirmGate, deltaSpan, elementPill, escHtml, fmtNum, fmtTime, handleLink, rarityBadge, rarityBorderClass, rarityClass } from '../components';
import { renderModularWeaponSvg } from '../../data/procedural';
import {
  computeActionSkillEstimator,
  computeKeystoneShortestPath,
  diagnoseBuildIdentity,
} from '../../data/buildAnalytics';
import {
  buildCollectionMuseum,
  buildPerStatLeaderboard,
  formatLeaderboardValue,
  LEADERBOARD_STATS,
  type LeaderboardStatId,
  type MuseumCategory,
} from '../../data/museumAndBoards';
import { icon, proofArt } from '../icons';

export interface HunterUiState {
  subView: 'roster' | 'skills' | 'research' | 'rank' | 'standings' | 'collections' | 'wardrobe' | 'account';
  selectedNodeId: string | null;
  expandedRaceId: string | null;
  previewSkinId: string | null;
  plannerMode: boolean;
  plannerLv100?: boolean;
  plannerRanks: Record<string, number>;
  activeTemplateId: SkillTemplateId | null;
  keystonePathIds?: string[];
  keystonePathNote?: string;
  standingsLoading: boolean;
  standingsSub?: 'leaderboards' | 'races' | 'bounties';
  leaderboardStat?: LeaderboardStatId;
  collectionsSub?: 'museum' | 'proofs' | 'glitch';
  museumCat?: MuseumCategory;
  museumFilter?: 'all' | 'discovered' | 'locked';
  bountyFormOpen?: boolean;
}

export interface HunterPlanPreview {
  dpsDelta: number;
  hpDelta: number;
  shieldDelta: number;
  ehpDelta: number;
  critDelta: number;
  projectedDps: number;
  projectedEhp: number;
}

function calcSpentPts(hId: HunterId, skillRanks: Record<string, number>): number {
  return calcSkillPointsSpent(hId, skillRanks);
}

export function renderHunterTab(
  state: GameState,
  stats: ComputedStats,
  ui: HunterUiState,
  orbits: ReturnType<import('../../api/service').IGameService['getMasteryOrbits']>,
  classModBoosts: Record<string, number>,
  planPreview?: HunterPlanPreview | null,
  sharedSnapshot?: SharedBackendSnapshot,
): string {
  const h = state.hunters[state.activeHunterId];
  const poolInfo = getHunterSkillPointPool(state.account.level);
  const pool = poolInfo.total;
  const spent = calcSpentPts(h.id, h.skillRanks);
  const unspent = Math.max(0, pool - spent);
  const isMaxLv = state.account.level >= 100;
  const xpPct = isMaxLv ? 100 : Math.min(100, Math.round((state.account.xp / Math.max(1, state.account.xpToNext)) * 100));

  const activeRes = RESEARCH_COURSES.find((c) => c.id === state.research.activeCourseId);
  const resPct = activeRes ? Math.min(100, Math.round((state.research.elapsedSec / activeRes.durationSec) * 100)) : 0;

  const hero = `
    <div class="panel-hi stack" style="gap:5px">
      <div class="row-between">
        <div class="row">
          <img class="hunter-thumb" src="${h.spritePath}" alt="${escHtml(h.name)}" style="width:52px;height:52px" />
          <div>
            <div style="font-weight:700;font-size:14px">${escHtml(h.name)} <span style="color:var(--amber)">Lv.${state.account.level}</span></div>
            <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(h.archetype)}${h.treeName !== h.archetype ? ' · '+escHtml(h.treeName) : ''} · ${escHtml(h.basePerk)}</div>
            <div style="font-size:10px;color:${state.account.isGuest ? 'var(--cyan)' : 'var(--green)'}">
              ${handleLink(state.account.handle)} · ${escHtml(state.social.callsign)} · ${state.account.isGuest ? 'Guest' : state.account.authProvider.toUpperCase()}
            </div>
            ${(() => {
              const prim = state.inventory.find((i) => i.id === h.loadout.primary);
              if (!prim) return '';
              const wk = prim.kills ?? 0;
              return `<div style="font-size:9.5px;color:var(--text-dim);font-family:var(--font-mono);margin-top:1px">${icon('skull', 9, 'var(--amber)')} <strong style="color:var(--text)">${fmtNum(wk)}</strong> kills on <span class="${rarityClass(prim.rarity)}">${escHtml(prim.name)}</span></div>`;
            })()}
          </div>
        </div>
      </div>
      <div class="mini-bar" style="height:5px"><div class="mini-bar-fill" style="width:${xpPct}%;background:var(--amber)"></div></div>
      <div class="ico-strip">
        ${unspent > 0 ? `<button class="ico-pill amber" data-hunter-sub="skills" title="${unspent} Unspent Skill Point${unspent > 1 ? 's' : ''}">${icon('bolt', 11, 'var(--amber)')}${unspent}</button>` : ''}
        ${state.claimables.weeklyEarningsReadyCr > 0 ? `<button class="ico-pill green" data-claim-weekly="1" title="Claim Weekly Earnings (+${fmtNum(state.claimables.weeklyEarningsReadyCr)} Cr)">${icon('credits', 11, 'var(--green)')}+${fmtNum(state.claimables.weeklyEarningsReadyCr)}</button>` : ''}
        ${activeRes ? `<button class="ico-pill cyan" data-hunter-sub="research" title="Active Research: ${escHtml(activeRes.name)} (${resPct}%)">${icon('book', 10, 'var(--cyan)')}${resPct}%</button>` : ''}
        ${FEATURE_FLAGS.crews ? `<button class="ico-pill green" data-open-modal="crew" title="Crew Roster (4/4 · +5% Bonus)">${icon('users', 11, 'var(--green)')}4/4<span class="ico-sub">+5%</span></button>` : ''}
      </div>
    </div>
  `;

  const subTabs: Array<{ id: HunterUiState['subView']; label: string; badge?: string }> = [
    { id: 'roster', label: 'Roster', badge: !state.account.starterHunterPicked ? '!' : undefined },
    { id: 'skills', label: 'Skills', badge: unspent > 0 ? `${unspent}` : `${spent}` },
    { id: 'research', label: 'Research', badge: activeRes ? `${resPct}%` : undefined },
    { id: 'rank', label: 'Cache Rank', badge: `${state.account.cacheTokens}T` },
    { id: 'standings', label: 'Standings', badge: state.claimables.weeklyEarningsReadyCr > 0 ? 'PAY' : '2d' },
    { id: 'collections', label: 'Proofs', badge: `${state.collections.length}/81` },
    { id: 'wardrobe', label: 'Wardrobe' },
    { id: 'account', label: 'Profile' },
  ];

  const nav = `
    <div class="seg-grid-4">
      ${subTabs
        .map(
          (t) => `
        <button class="seg-btn ${ui.subView === t.id ? 'active' : ''}" data-hunter-sub="${t.id}">
          <span>${t.label}</span>
          ${t.badge ? `<span class="tag amber" style="font-size:8px;padding:0 3px">${t.badge}</span>` : ''}
        </button>
      `,
        )
        .join('')}
    </div>
  `;

  let body: string;
  if (ui.subView === 'roster') body = renderRoster(state, pool);
  else if (ui.subView === 'skills') body = renderSkills(state, pool, spent, ui, orbits, classModBoosts, planPreview ?? null);
  else if (ui.subView === 'research') body = renderResearch(state);
  else if (ui.subView === 'rank') body = renderCacheRank(state);
  else if (ui.subView === 'standings') body = renderStandings(state, stats, ui, sharedSnapshot);
  else if (ui.subView === 'collections') body = renderCollections(state, ui);
  else if (ui.subView === 'wardrobe') body = renderWardrobe(state, ui);
  else body = renderAccountAndRecord(state, stats);

  return `${hero}${nav}<div class="tab-fill stack" style="gap:6px">${body}</div>`;
}

function renderRoster(state: GameState, pool: number): string {
  const spentSummary = HUNTER_IDS.map((id) => {
    const h = state.hunters[id];
    const sp = calcSpentPts(h.id, h.skillRanks);
    const short = id === 'vesper' ? 'Guns' : id === 'silas' ? 'Demo' : id === 'josie' ? 'Scav' : 'Fixer';
    return `${short}: ${sp}/${pool}`;
  }).join(' · ');

  return `
    <div class="panel stack">
      ${
        !state.account.starterHunterPicked
          ? `
        <div class="panel-hi stack" style="border-color:var(--amber);background:rgba(255,160,31,0.1);gap:4px">
          <div style="font-weight:700;font-size:12px;color:var(--amber)">Deferred Starting Hunter Pick</div>
          <div style="font-size:10.5px;color:var(--text-dim)">You entered on Gunslinger (Vesper Cole). Confirm your starter or pick another Hunter.</div>
          <div class="row">
            <button class="btn btn-xs btn-primary" data-confirm-starter="${state.activeHunterId}">Confirm Current</button>
            <button class="btn btn-xs" data-dismiss-starter="1">Dismiss</button>
          </div>
        </div>
      `
          : ''
      }
      <div class="row-between">
        <span class="section-title">Cache Hunter Roster (4 Hunters)</span>
        <button class="btn btn-xs btn-primary" data-hunter-sub="skills">Skill Trees (88) →</button>
      </div>
      <div style="font-size:10px;color:var(--text-dim)">Shared Account Inventory & Level · Per-Hunter Pools: ${escHtml(spentSummary)}</div>
      <div class="desktop-2col" style="gap:5px">
        ${HUNTER_IDS.map((id) => {
          const h = state.hunters[id];
          const active = state.activeHunterId === id;
          const sp = calcSpentPts(h.id, h.skillRanks);
          const un = Math.max(0, pool - sp);
          return `
            <div class="hunter-pick-card ${active ? 'selected' : ''}" ${active ? '' : `data-confirm-switch-hunter="${id}"`}>
              <img class="hunter-thumb" src="${h.spritePath}" alt="${escHtml(h.name)}" />
              <div style="flex:1;min-width:0">
                <div style="font-weight:700;font-size:12.5px">${escHtml(h.name)} <span class="tag">${escHtml(h.archetype)}</span> ${active ? '<span class="tag green">FIELDED</span>' : '<span class="tag cyan">TAP TO SWITCH</span>'}</div>
                <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(h.treeName)} · ${escHtml(h.basePerk)}</div>
                <div style="font-size:10px;color:var(--amber)">${sp} spent · ${un} unspent · Action: ${escHtml(h.actionSkillName)}</div>
              </div>
              ${active ? `<button class="btn btn-xs btn-cyan" data-hunter-sub="skills">Trees</button>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function formatScaledEffectPreview(node: SkillNodeDef, rank: number): string {
  if (rank <= 0) return 'Not invested yet';
  const fx = node.effects;
  const parts: string[] = [];
  if (fx.dpsPct) parts.push(`+${Number((fx.dpsPct * rank).toFixed(1))}% DPS`);
  if (fx.critChance) parts.push(`+${Number((fx.critChance * rank).toFixed(1))}% Crit`);
  if (fx.critMultPct) parts.push(`+${Math.round(fx.critMultPct * rank)}% Crit Mult`);
  if (fx.bossDmgPct) parts.push(`+${Math.round(fx.bossDmgPct * rank)}% Boss DMG`);
  if (fx.maxHp) parts.push(`+${Math.round(fx.maxHp * rank)} Max HP`);
  if (fx.hpPct) parts.push(`+${Number((fx.hpPct * rank).toFixed(1))}% HP`);
  if (fx.maxShield) parts.push(`+${Math.round(fx.maxShield * rank)} Shield`);
  if (fx.shieldPct) parts.push(`+${Number((fx.shieldPct * rank).toFixed(1))}% Shield`);
  if (fx.mitigationPct) parts.push(`+${Number((fx.mitigationPct * rank).toFixed(1))}% Mitigation`);
  if (fx.armor) parts.push(`+${Math.round(fx.armor * rank)} Armor`);
  if (fx.lootLuck) parts.push(`+${Number((fx.lootLuck * rank).toFixed(1))}% Loot Luck`);
  if (fx.scrapPct) parts.push(`+${Math.round(fx.scrapPct * rank)}% Scrap`);
  if (fx.creditPct) parts.push(`+${Math.round(fx.creditPct * rank)}% Credits`);
  if (fx.benchSpeedPct) parts.push(`+${Math.round(fx.benchSpeedPct * rank)}% Bench Speed`);
  if (fx.offlineHours) parts.push(`+${Number((fx.offlineHours * rank).toFixed(1))}h Away Cap`);
  if (fx.actionChargePct) parts.push(`+${Math.round(fx.actionChargePct * rank)}% Charge`);
  if (fx.allStatsPct) parts.push(`+${Math.round(fx.allStatsPct * rank)}% All Stats`);
  if (fx.overkillPct) parts.push(`+${Math.round(fx.overkillPct * rank)}% Overkill`);
  if (fx.executePct) parts.push(`+${Number((fx.executePct * rank).toFixed(1))}% Execute`);
  if (fx.ambushChancePct) parts.push(`+${Number((fx.ambushChancePct * rank).toFixed(1))}% Ambush`);
  return parts.join(' · ') || node.statPerRank;
}

function renderSkills(
  state: GameState,
  pool: number,
  committedSpent: number,
  ui: HunterUiState,
  orbits: ReturnType<import('../../api/service').IGameService['getMasteryOrbits']>,
  classModBoosts: Record<string, number>,
  planPreview: HunterPlanPreview | null,
): string {
  const h = state.hunters[state.activeHunterId];
  const nodes = HUNTER_SKILL_TREES[h.id];
  const branchMeta = HUNTER_BRANCH_META[h.id];
  const maxTreePts = getMaxTreePoints(h.id);
  const activeRanks = ui.plannerMode ? ui.plannerRanks : h.skillRanks;
  const effectivePool = ui.plannerMode && ui.plannerLv100 ? 99 : pool;
  const spent = calcSpentPts(h.id, activeRanks);
  const unspent = Math.max(0, effectivePool - spent);
  const respecCost = committedSpent * 100;
  const respecKey = 'respec_skills';
  const respecArmed = confirmGate.isArmed(respecKey);
  const keystones = nodes.filter((n) => n.isKeystone);
  const unlockedKeystones = keystones.filter((k) => (activeRanks[k.id] ?? 0) > 0).length;
  const selectedNode = nodes.find((n) => n.id === ui.selectedNodeId) ?? nodes[0];

  const templates = SKILL_BUILD_TEMPLATES[h.id] ?? [];
  const activeTpl = ui.activeTemplateId ? templates.find((t) => t.id === ui.activeTemplateId) : null;
  const highlightedIds = new Set(activeTpl?.nodeIds ?? []);
  const pathIds = new Set(ui.keystonePathIds ?? []);

  // Auto-compute shortest path if a locked node is selected
  const selUnlock = selectedNode ? isSkillNodeUnlocked(h.id, activeRanks, selectedNode) : { unlocked: true };
  const autoKeystonePath =
    selectedNode && !selUnlock.unlocked
      ? computeKeystoneShortestPath(h.id, activeRanks, selectedNode.id)
      : null;
  if (autoKeystonePath) {
    autoKeystonePath.pathNodeIds.forEach((id) => pathIds.add(id));
  }

  const branchCols: SkillBranchId[] = ['left', 'center', 'right'];
  const branchX: Record<SkillBranchId, number> = { left: 16.66, center: 50, right: 83.33 };
  const branchSpent: Record<SkillBranchId, number> = { left: 0, center: 0, right: 0 };
  nodes.forEach((n) => {
    branchSpent[n.branch] += (activeRanks[n.id] ?? 0) * n.pointCost;
  });

  const renderConnectorsBetween = (fromTier: SkillTier, toTier: SkillTier): string => {
    const toNodes = nodes.filter((n) => n.tier === toTier);
    const lines: string[] = [];
    for (const child of toNodes) {
      const childRk = activeRanks[child.id] ?? 0;
      const childUnlock = isSkillNodeUnlocked(h.id, activeRanks, child).unlocked;
      const x2 = branchX[child.branch];
      for (const pid of child.parentIds) {
        const parent = nodes.find((n) => n.id === pid);
        if (!parent || parent.tier !== fromTier) continue;
        const parentRk = activeRanks[parent.id] ?? 0;
        const x1 = branchX[parent.branch];
        const isLit = parentRk > 0 && (childRk > 0 || childUnlock);
        const isPathEdge = pathIds.has(parent.id) && pathIds.has(child.id);
        const isTplEdge = highlightedIds.has(parent.id) && highlightedIds.has(child.id);
        const stroke = isPathEdge
          ? '#3fd6e8'
          : childRk > 0
            ? '#5fd95f'
            : isLit
              ? '#ffa01f'
              : isTplEdge
                ? 'rgba(95,217,95,0.55)'
                : 'rgba(110,82,48,0.42)';
        const width = isLit || isPathEdge ? 2.4 : 1.4;
        const dash = isLit || isPathEdge ? '' : 'stroke-dasharray="3 3"';
        lines.push(
          `<line x1="${x1}%" y1="0" x2="${x2}%" y2="18" stroke="${stroke}" stroke-width="${width}" ${dash} />`,
        );
      }
    }
    return `<svg class="skill-conn-svg" viewBox="0 0 300 18" preserveAspectRatio="none">${lines.join('')}</svg>`;
  };

  const renderTierSection = (tier: SkillTier): string => {
    const meta = SKILL_TIER_LABELS[tier];
    const tierNodes = branchCols.map((b) => nodes.find((n) => n.tier === tier && n.branch === b)!).filter(Boolean);
    const tierUnlocked = spent >= meta.reqPts;
    const sepCls =
      tier === 7
        ? 'tier-keystone'
        : tierUnlocked
          ? 'tier-unlocked'
          : '';

    const conn = tier > 1 ? renderConnectorsBetween((tier - 1) as SkillTier, tier) : '';
    return `
      ${conn}
      <div class="skill-tier-sep ${sepCls}">
        <span>${meta.label} · ${meta.badge}</span>
      </div>
      <div class="skill-tier-row">
        ${tierNodes
          .map((n) => {
            const rk = activeRanks[n.id] ?? 0;
            const modBoost = classModBoosts[n.id] ?? 0;
            const unlock = isSkillNodeUnlocked(h.id, activeRanks, n);
            const maxed = rk >= n.maxRank;
            const invested = rk > 0 && !maxed;
            const available = unlock.unlocked && !maxed && unspent >= n.pointCost;
            const sel = selectedNode?.id === n.id;
            const isTpl = highlightedIds.has(n.id);
            const isPath = pathIds.has(n.id);
            const pct = Math.min(100, Math.round((rk / Math.max(1, n.maxRank)) * 100));
            const bMeta = branchMeta[n.branch];

            const stateCls = maxed
              ? 'is-maxed'
              : invested
                ? 'is-invested'
                : available
                  ? 'is-available'
                  : !unlock.unlocked
                    ? 'is-locked'
                    : '';
            const kindCls = `kind-${n.kind}`;
            const extraCls = `${sel ? 'is-selected' : ''} ${isTpl ? 'skill-node-glow' : ''} ${isPath ? 'skill-node-path' : ''}`;

            const badgeColor =
              n.kind === 'keystone'
                ? 'var(--r-legendary)'
                : n.kind === 'major'
                  ? 'var(--amber)'
                  : bMeta.accent;
            const badgeText =
              maxed
                ? '✓ MAX'
                : n.kind === 'keystone'
                  ? `✦ KEY (${n.pointCost})`
                  : n.kind === 'major'
                    ? `★ MAJ (${n.pointCost})`
                    : `${n.pointCost}pt`;
            const iconColor = !unlock.unlocked
              ? '#786248'
              : maxed
                ? '#5fd95f'
                : n.kind === 'keystone'
                  ? '#ffd21f'
                  : bMeta.accent;
            const barColor = maxed ? 'var(--green)' : n.kind === 'keystone' ? 'var(--r-legendary)' : 'var(--amber)';

            return `
              <button style="--branch:${bMeta.accent}" class="skill-node-card ${kindCls} ${stateCls} ${extraCls}" data-select-skill-node="${n.id}" aria-pressed="${n.id === selectedNode?.id}">
                <div class="skill-node-kind-badge" style="color:${badgeColor};background:rgba(0,0,0,0.45)">${isPath ? `→ ${badgeText}` : badgeText}</div>
                <div class="skill-node-icon">
                  ${!unlock.unlocked && rk === 0 ? icon('lock', 12, '#786248') : icon(n.icon, n.kind === 'keystone' ? 16 : 14, iconColor)}
                </div>
                <div class="skill-node-name">${escHtml(n.name)}</div>
                <div class="skill-rank-pill">
                  <span>${rk}/${n.maxRank}</span>
                  ${modBoost > 0 ? `<span style="color:var(--cyan)">+${modBoost}</span>` : ''}
                </div>
                <div class="skill-node-bar"><div class="skill-node-bar-fill" style="width:${pct}%;background:${barColor}"></div></div>
              </button>
            `;
          })
          .join('')}
      </div>
      ${selectedNode?.tier === tier ? selectedDetail : ''}
    `;
  };

  const selRk = selectedNode ? activeRanks[selectedNode.id] ?? 0 : 0;
  const selCommittedRk = selectedNode ? h.skillRanks[selectedNode.id] ?? 0 : 0;
  const selBoost = selectedNode ? classModBoosts[selectedNode.id] ?? 0 : 0;
  const selEffRk = selRk + selBoost;
  const selReqMet = selUnlock.unlocked;
  const selMaxed = selectedNode ? selRk >= selectedNode.maxRank : false;
  const canAffordSel = selectedNode ? unspent >= selectedNode.pointCost && selReqMet && !selMaxed : false;
  const maxBulkAdd = selectedNode && canAffordSel
    ? Math.min(5, selectedNode.maxRank - selRk, Math.floor(unspent / selectedNode.pointCost))
    : 0;
  const chargePct = Math.min(100, Math.floor(state.run.actionSkillCharge));
  const est = computeActionSkillEstimator(state.run.actionSkillCharge);
  const canApplyNow = !ui.plannerLv100 && spent <= pool;
  const treePct = Math.min(100, Math.round((spent / Math.max(1, maxTreePts)) * 100));

  const treeLeftCol = () => `
    <div class="panel stack" style="gap:6px">
      <div class="row-between wrap" style="gap:4px">
        <div>
          <div class="path-title">${escHtml(h.treeName)} <span>${spent}/${maxTreePts} PTS · ${treePct}%</span></div>
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${treePct}%;background:var(--amber)"></div></div>
          <div style="font-size:10.5px;color:var(--amber)">
            ${ui.plannerMode ? (ui.plannerLv100 ? 'PLAN Lv.100 (99pt): ' : 'PLAN MODE: ') : ''}
            <strong>${unspent}</strong> unspent / ${effectivePool} pool
            <span style="color:var(--text-muted)"> · +1 per level after Lv.1 (99 at Lv.100)</span>
          </div>
        </div>
        <div class="row" style="gap:3px">
          <button class="btn btn-xs ${ui.plannerMode ? 'btn-cyan' : ''}" data-toggle-planner="1">${ui.plannerMode ? 'Plan ON' : 'Plan Mode'}</button>
          <button class="btn btn-xs ${respecArmed ? 'btn-confirm' : 'btn-danger'}" data-respec-skills="1" ${committedSpent === 0 ? 'disabled' : ''}>
            ${respecArmed ? `Confirm -${respecCost} Cr?` : `Respec (${respecCost} Cr)`}
          </button>
        </div>
      </div>

      ${
        ui.plannerMode
          ? `
        <div class="panel-hi stack" style="border-color:var(--cyan);background:rgba(63,214,232,0.09);gap:4px">
          <div class="row-between wrap" style="gap:4px">
            <span style="font-size:10px;color:var(--cyan);font-weight:700">Dry-Run Plan Mode (No credits spent)</span>
            <div class="row" style="gap:3px">
              <button class="btn btn-xs ${ui.plannerLv100 ? 'btn-amber' : ''}" data-toggle-plan-lv100="1">${ui.plannerLv100 ? 'Lv.100 (99pt) ✓' : 'Preview 99pt'}</button>
              <button class="btn btn-xs" data-reset-planner="1">Reset</button>
              <button class="btn btn-xs btn-primary" data-apply-planner="1" ${canApplyNow ? '' : 'disabled title="Exceeds current point pool"'}>Apply</button>
            </div>
          </div>
          ${
            planPreview
              ? `
            <div class="row-between wrap" style="font-family:var(--font-mono);font-size:10px;border-top:1px solid rgba(63,214,232,0.25);padding-top:3px">
              <span>Proj. DPS ${deltaSpan(planPreview.dpsDelta)} (${fmtNum(planPreview.projectedDps)})</span>
              <span>HP ${deltaSpan(planPreview.hpDelta)}</span>
              <span>EHP ${deltaSpan(planPreview.ehpDelta)}</span>
            </div>
          `
              : ''
          }
        </div>
      `
          : ''
      }

      <div class="row wrap" style="gap:4px">
        <span style="font-size:10px;color:var(--text-dim)">Build Paths:</span>
        ${templates
          .map(
            (t) => `<button class="btn btn-xs ${ui.activeTemplateId === t.id ? 'btn-green' : ''}" data-skill-template="${t.id}" title="${escHtml(t.desc)}">${t.label}</button>`,
          )
          .join('')}
        ${activeTpl ? `<span style="font-size:9.5px;color:var(--green)">★ ${escHtml(activeTpl.desc)}</span>` : ''}
      </div>

      ${
        autoKeystonePath
          ? `<div class="panel-hi" style="border-color:var(--cyan);font-size:10px;color:var(--cyan)">${escHtml(autoKeystonePath.summary)}</div>`
          : ''
      }

      <div class="skill-constellation">
        <div class="skill-branch-headers">
          ${branchCols
            .map((b) => {
              const m = branchMeta[b];
              return `
                <div class="skill-branch-hdr" style="--branch-accent:${m.accent}">
                  <div class="b-title">${icon(m.icon, 11, m.accent)} ${escHtml(m.name)}</div>
                  <div class="b-sub">${escHtml(m.subtitle)} · ${branchSpent[b]}pt</div>
                </div>
              `;
            })
            .join('')}
        </div>
        ${([1, 2, 3, 4, 5, 6, 7] as const).map((t) => renderTierSection(t)).join('')}
      </div>
    </div>
  `;

  const selKindLabel =
    selectedNode?.kind === 'keystone'
      ? 'KEYSTONE (5pt)'
      : selectedNode?.kind === 'major'
        ? 'MAJOR NODE (3pt)'
        : 'SMALL NODE (1pt)';
  const selKindColor =
    selectedNode?.kind === 'keystone'
      ? 'var(--r-legendary)'
      : selectedNode?.kind === 'major'
        ? 'var(--amber)'
        : 'var(--cyan)';

  const selectedDetail = `      ${
        selectedNode
          ? `
        <div class="panel-hi stack selected-detail" style="gap:6px;border-color:${selMaxed ? 'var(--green)' : selKindColor}">
          <div class="row-between" style="align-items:flex-start;gap:6px">
            <div class="row" style="gap:7px;align-items:flex-start">
              <div class="skill-node-icon" style="width:32px;height:32px;border-color:${selKindColor}">
                ${icon(selectedNode.icon, 18, selKindColor)}
              </div>
              <div>
                <div class="row wrap" style="gap:4px">
                  <span style="font-weight:700;font-size:13px">${escHtml(selectedNode.name)}</span>
                  <span class="tag" style="font-size:8.5px;color:${selKindColor};border-color:${selKindColor}">${selKindLabel}</span>
                  <span class="tag amber" style="font-size:8.5px">${selRk}/${selectedNode.maxRank}</span>
                  ${selBoost > 0 ? `<span class="tag cyan" style="font-size:8.5px">+${selBoost} Mod</span>` : ''}
                </div>
                <div style="font-size:10.5px;color:var(--text-dim);margin-top:2px">${escHtml(selectedNode.desc)}</div>
              </div>
            </div>
          </div>

          <div class="row wrap" style="gap:3px">
            <span class="tag" style="font-size:8.5px;color:${branchMeta[selectedNode.branch].accent}">${escHtml(branchMeta[selectedNode.branch].name)} Branch</span>
            ${selectedNode.synergyTags.map((tg) => `<span class="tag" style="font-size:8.5px">${escHtml(tg)}</span>`).join('')}
            <span class="tag amber" style="font-size:8.5px">Cost: ${selectedNode.pointCost} pt/rank</span>
          </div>

          <div class="panel stack" style="gap:3px;font-size:10.5px;padding:6px">
            <div class="row-between">
              <span style="color:var(--text-muted)">Per Rank:</span>
              <strong style="color:var(--amber)">${escHtml(selectedNode.statPerRank)}</strong>
            </div>
            <div class="row-between">
              <span style="color:var(--text-muted)">Current (${selEffRk} eff. rk):</span>
              <strong style="color:${selEffRk > 0 ? 'var(--green)' : 'var(--text-dim)'}">${escHtml(formatScaledEffectPreview(selectedNode, selEffRk))}</strong>
            </div>
            ${
              !selMaxed
                ? `<div class="row-between">
                    <span style="color:var(--text-muted)">Next Rank (${selEffRk + 1}):</span>
                    <strong style="color:var(--cyan)">${escHtml(formatScaledEffectPreview(selectedNode, selEffRk + 1))}</strong>
                  </div>`
                : ''
            }
          </div>

          <div class="row-between wrap" style="gap:5px">
            <div style="font-size:9.5px;color:${selReqMet ? 'var(--green)' : 'var(--red)'}">
              ${selReqMet ? `✓ Unlocked (Tier ${selectedNode.tier})` : `🔒 ${escHtml(selUnlock.reason ?? `Requires ${selectedNode.requiresPts} pts`)}`}
            </div>
            <div class="row" style="gap:4px">
              ${ui.plannerMode ? `<button class="btn btn-xs" data-plan-dec="${selectedNode.id}" ${selRk <= (ui.plannerLv100 ? 0 : selCommittedRk) ? 'disabled' : ''}>-1</button>` : ''}
              ${
                maxBulkAdd >= 2
                  ? `<button class="btn btn-xs btn-cyan" ${ui.plannerMode ? `data-plan-inc="${selectedNode.id}"` : `data-spend-skill="${selectedNode.id}"`} data-spend-count="${maxBulkAdd}">
                      +${maxBulkAdd} (${maxBulkAdd * selectedNode.pointCost}pt)
                    </button>`
                  : ''
              }
              <button class="btn btn-xs ${canAffordSel ? 'btn-primary' : ''}" ${ui.plannerMode ? `data-plan-inc="${selectedNode.id}"` : `data-spend-skill="${selectedNode.id}"`} ${canAffordSel ? '' : 'disabled'}>
                ${selMaxed ? 'MAXED' : `+1 (${selectedNode.pointCost}pt)`}
              </button>
            </div>
          </div>
        </div>
      `
          : ''
      }

`;
  const treeRightCol = `
    <div class="stack" style="gap:6px">
      <div class="panel-hi stack" style="border-color:var(--cyan);gap:4px">
        <div class="row-between">
          <div style="font-weight:700;color:var(--cyan);font-size:12px">${icon('bolt', 12, 'var(--cyan)')} Action Skill: ${escHtml(h.actionSkillName)}</div>
          <div class="row">
            <span class="tag ${unlockedKeystones > 0 ? 'amber' : ''}">${unlockedKeystones > 0 ? `${unlockedKeystones}/3 Keystones` : `Keystone: ${spent}/50`}</span>
            <button class="btn btn-xs ${h.actionSkillSelected ? 'btn-cyan' : ''}" data-toggle-action-skill="1">
              ${h.actionSkillSelected ? 'Clear' : 'Select'}
            </button>
          </div>
        </div>
        <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(h.actionSkillDesc)}</div>
        <div class="row-between" style="font-family:var(--font-mono);font-size:10px;color:var(--amber)">
          <span>Charge: <strong>${chargePct}/100</strong></span>
          <span style="font-size:9px;color:${est.rem === 0 ? 'var(--green)' : 'var(--cyan)'}">
            ${est.rem === 0 ? 'READY NOW!' : `Boss: ${est.bossAttempts} (+34) · Endless: ${est.endlessKills} (+20) · Craft: ${est.fixerCrafts} (+3)`}
          </span>
        </div>
        <div class="mini-bar" style="height:5px"><div class="mini-bar-fill" style="width:${chargePct}%;background:var(--cyan)"></div></div>
      </div>

      <div class="panel stack" style="gap:4px">
        <div class="section-title">6 Progression-Tracked Mastery Orbits</div>
        <div class="grid-2">
          ${orbits
            .map((o) => {
              const pct = Math.min(100, Math.round((o.current / Math.max(1, o.nextTarget)) * 100));
              return `
                <div class="panel-hi stack" style="gap:2px">
                  <div class="row-between">
                    <span style="font-weight:700;font-size:11px;color:var(--amber)">${escHtml(o.name)}</span>
                    <span class="tag">Rk.${o.rank}</span>
                  </div>
                  <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(o.bonusText)}</div>
                  <div style="font-family:var(--font-mono);font-size:9px;color:var(--cyan)">${fmtNum(o.current)} / ${fmtNum(o.nextTarget)}</div>
                  <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--cyan)"></div></div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  return `
    <div class="desktop-split-grid">
      ${treeLeftCol()}
      ${treeRightCol}
    </div>
  `;
}

function renderResearch(state: GameState): string {
  const total = RESEARCH_COURSES.length;
  const doneCount = state.research.completedIds.length;
  const overallPct = Math.round((doneCount / total) * 100);
  const activeCourse = RESEARCH_COURSES.find((c) => c.id === state.research.activeCourseId);
  const faculties = ['Fabrication', 'Field Mechanics', 'Logistics & Markets', 'Xenotech'] as const;
  const cancelArmed = confirmGate.isArmed('cancel_research');

  return `
    <div class="panel stack">
      <div class="row-between">
        <span class="section-title">Research Tree (4 Faculties × 3 Tiers)</span>
        <span class="tag cyan">${doneCount}/${total} · +10 Mast XP/hr</span>
      </div>
      <div class="mini-bar" style="height:5px"><div class="mini-bar-fill" style="width:${overallPct}%;background:var(--cyan)"></div></div>

      ${
        activeCourse
          ? (() => {
              const pct = Math.min(100, Math.round((state.research.elapsedSec / activeCourse.durationSec) * 100));
              const remSec = Math.max(0, activeCourse.durationSec - state.research.elapsedSec);
              return `
                <div class="panel-hi stack" style="gap:4px;border-color:var(--cyan)">
                  <div class="row-between">
                    <div>
                      <div style="font-weight:700;font-size:11.5px;color:var(--cyan)">Studying: ${escHtml(activeCourse.name)}</div>
                      <div style="font-size:9.5px;color:var(--text-dim)">${pct}% · ${fmtTime(remSec)} left · ${escHtml(activeCourse.bonusText)}</div>
                    </div>
                    <button class="btn btn-xs ${cancelArmed ? 'btn-confirm' : 'btn-danger'}" data-cancel-res="1">
                      ${cancelArmed ? 'Confirm Cancel (Forfeit)?' : 'Cancel'}
                    </button>
                  </div>
                  <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--cyan)"></div></div>
                </div>
              `;
            })()
          : ''
      }

      <div class="stack" style="gap:5px">
        ${faculties
          .map((fac) => {
            const row = RESEARCH_COURSES.filter((c) => c.faculty === fac).sort((a, b) => a.tier - b.tier);
            return `
              <div class="panel-hi stack" style="gap:3px">
                <div class="section-title" style="font-size:10px;color:var(--amber)">${fac}</div>
                <div class="res-tree-grid">
                  ${row
                    .map((c) => {
                      const done = state.research.completedIds.includes(c.id);
                      const active = state.research.activeCourseId === c.id;
                      const prereq = c.tier > 1 ? row.find((x) => x.tier === c.tier - 1) : null;
                      const prereqMet = !prereq || state.research.completedIds.includes(prereq.id);
                      const cls = done ? 'done' : active ? 'active' : !prereqMet ? 'locked' : '';
                      const pct = active ? Math.min(100, Math.round((state.research.elapsedSec / c.durationSec) * 100)) : 0;
                      return `
                        <button class="res-node ${cls}" data-inspect-course="${c.id}">
                          <div style="font-weight:700;color:${done ? 'var(--green)' : active ? 'var(--cyan)' : 'var(--text)'}">T${c.tier}: ${escHtml(c.name.split(' ').slice(0, 2).join(' '))}</div>
                          <div style="font-size:8.5px;color:var(--text-dim)">${done ? 'DONE' : active ? `${pct}% · ${fmtTime(c.durationSec - state.research.elapsedSec)}` : `${Math.round(c.durationSec / 3600)}h · ${fmtNum(c.costCr)}`}</div>
                        </button>
                      `;
                    })
                    .join('')}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>

      <details class="collapse-panel">
        <summary>All ${total} Courses &amp; Quick Enroll</summary>
        <div class="collapse-body">
          ${RESEARCH_COURSES.map((c) => {
            const done = state.research.completedIds.includes(c.id);
            const active = state.research.activeCourseId === c.id;
            const prereq = c.tier > 1 ? RESEARCH_COURSES.find((x) => x.faculty === c.faculty && x.tier === c.tier - 1) : null;
            const prereqMet = !prereq || state.research.completedIds.includes(prereq.id);
            const pct = active ? Math.min(100, Math.round((state.research.elapsedSec / c.durationSec) * 100)) : 0;
            const enrollKey = `enroll_overwrite_${c.id}`;
            const overwriteArmed = confirmGate.isArmed(enrollKey);
            return `
              <div class="panel-hi stack" style="gap:3px">
                <div class="row-between">
                  <div style="cursor:pointer;flex:1" data-inspect-course="${c.id}">
                    <div style="font-weight:700;font-size:11.5px">${escHtml(c.name)} <span class="tag">${c.faculty} T${c.tier}</span></div>
                    <div style="font-size:10px;color:var(--green)">${escHtml(c.bonusText)} · ${Math.round(c.durationSec / 3600)}h</div>
                  </div>
                  <div class="row">
                    ${
                      done
                        ? '<span class="tag green">DONE</span>'
                        : active
                          ? `<span class="tag cyan">${fmtTime(c.durationSec - state.research.elapsedSec)}</span>`
                          : `<button class="btn btn-xs ${overwriteArmed ? 'btn-confirm' : 'btn-primary'}" data-enroll-res="${c.id}" data-has-active="${activeCourse ? '1' : ''}" ${prereqMet ? '' : 'disabled'}>
                              ${!prereqMet ? `Need T${c.tier - 1}` : overwriteArmed ? 'Overwrite?' : `${fmtNum(c.costCr)} Cr`}
                            </button>`
                    }
                  </div>
                </div>
                ${active ? `<div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--cyan)"></div></div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </details>
    </div>
  `;
}

function renderCacheRank(state: GameState): string {
  const rankPct = Math.min(100, Math.round((state.account.cacheRankXp / Math.max(1, state.account.cacheRankXpToNext)) * 100));
  const milestones = [10, 25, 50, 75, 100];
  const nextMilestone = milestones.find((m) => state.account.level < m) ?? 100;
  const nextBundle = CACHE_RANK_BUNDLES[nextMilestone] ?? 25;
  const spentTrackTokens = CACHE_RANK_TRACKS.reduce((sum, tr) => {
    const rk = state.account.cacheRankPerks[tr.key] ?? 0;
    let s = 0;
    for (let i = 0; i < rk; i++) s += CACHE_RANK_COSTS[i] ?? 0;
    return sum + s;
  }, 0);
  const earnedTotal = state.account.cacheTokens + spentTrackTokens;

  return `
    <div class="panel stack">
      <div class="row-between">
        <span class="section-title">Cache Rank (7 Canonical Tracks)</span>
        <span class="tag amber">Tokens: ${state.account.cacheTokens}</span>
      </div>
      <div class="panel-hi stack" style="gap:4px">
        <div class="row-between" style="font-size:10px">
          <span>Next Bundle: <strong>Lv.${nextMilestone} (+${nextBundle} Tokens)</strong></span>
          <span style="font-family:var(--font-mono);color:var(--cyan)">Earned: ${earnedTotal} / 174</span>
        </div>
        <div class="row wrap" style="gap:3px">
          ${milestones
            .map((m) => {
              const hit = state.account.level >= m;
              return `<span class="tag ${hit ? 'green' : 'amber'}" style="font-size:8.5px">L${m}: +${CACHE_RANK_BUNDLES[m]}T ${hit ? '✓' : ''}</span>`;
            })
            .join('')}
        </div>
        <div class="mini-bar" style="height:6px"><div class="mini-bar-fill" style="width:${rankPct}%;background:var(--amber)"></div></div>
        <div style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-dim);text-align:right">${fmtNum(state.account.cacheRankXp)} / ${fmtNum(state.account.cacheRankXpToNext)} Cache Rank XP</div>
      </div>

      <div class="section-title" style="margin-top:4px">Account Stat Tracks (7 Tracks · 30 Tokens/Track)</div>
      ${CACHE_RANK_TRACKS.map((p) => {
        const rk = state.account.cacheRankPerks[p.key] ?? 0;
        const maxed = rk >= CACHE_RANK_COSTS.length;
        const cost = maxed ? 0 : CACHE_RANK_COSTS[rk];
        return `
          <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:6px;border-radius:3px">
            <div>
              <div style="font-weight:700;font-size:12px">${p.name} <span style="color:var(--amber)">Rk.${rk}/10</span></div>
              <div style="font-size:10px;color:var(--text-dim)">${p.perRankText} · ${p.desc}</div>
            </div>
            <button class="btn btn-xs btn-primary" data-spend-token="${p.key}" ${maxed || state.account.cacheTokens < cost ? 'disabled' : ''}>
              ${maxed ? 'MAX' : `Rank +1 (${cost}T)`}
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderStandings(state: GameState, stats: ComputedStats, ui: HunterUiState, sharedSnapshot?: SharedBackendSnapshot): string {
  const bounties = state.social.bounties ?? [];
  const races = sharedSnapshot?.standings.races ?? [];
  const sub = ui.standingsSub ?? 'leaderboards';
  const activeStat = ui.leaderboardStat ?? 'level';
  const board = buildPerStatLeaderboard(activeStat, state, stats);

  const fmtSignedDelta = (delta: number) => {
    const abs = Math.abs(Math.round(delta));
    const numStr = abs >= 10_000 ? `${(abs / 1000).toFixed(1)}K` : abs.toLocaleString();
    if (delta > 0) return `<span style="color:var(--green);font-family:var(--font-mono);font-weight:700">▲ +${numStr}</span>`;
    if (delta < 0) return `<span style="color:var(--red);font-family:var(--font-mono);font-weight:700">▼ -${numStr}</span>`;
    return `<span style="color:var(--text-muted);font-family:var(--font-mono)">• 0</span>`;
  };

  return `
    <div class="panel stack" data-pull-refresh="standings">
      <div class="row-between">
        <div class="row" style="gap:5px">
          <span class="section-title">Standings</span>
          <span class="ico-pill green" title="Weekly Top 25 Drop-Luck Buff">${icon('star', 10, 'var(--green)')}+${state.run.dropLuckBuffPct}% · ${fmtTime(state.run.dropLuckBuffSec)}</span>
        </div>
        <div class="row" style="gap:3px">
          <button class="btn btn-xs btn-cyan" data-refresh-standings="1" title="Refresh Standings (${escHtml(sharedSnapshot?.regionLabel ?? 'Local Mock')})">↻</button>
          <span class="tag red">2d 14h</span>
        </div>
      </div>

      <div class="seg-bar">
        <button class="seg-btn ${sub === 'leaderboards' ? 'active' : ''}" data-standings-sub="leaderboards">Boards (${isLiveBackendMode() ? 'Live' : '10'})</button>
        <button class="seg-btn ${sub === 'races' ? 'active' : ''}" data-standings-sub="races">Races (${races.length})</button>
        ${FEATURE_FLAGS.rivalBounties ? `<button class="seg-btn ${sub === 'bounties' ? 'active' : ''}" data-standings-sub="bounties">Bounties (${bounties.filter((b) => b.status === 'open').length})</button>` : ''}
      </div>

      ${
        state.claimables.weeklyEarningsReadyCr > 0
          ? `
        <div class="panel-hi row-between" style="border-color:var(--green);gap:6px">
          <div>
            <div style="font-size:10.5px;font-weight:700;color:var(--green)">Weekly Earnings Ready: +${fmtNum(state.claimables.weeklyEarningsReadyCr)} Cr</div>
            <div style="font-size:9.5px;color:var(--text-dim)">Settled Races: 8/8 · Auto-pay Sunday 08:00 UTC</div>
          </div>
          <button class="btn btn-primary btn-xs" data-claim-weekly="1">Claim</button>
        </div>
      `
          : ''
      }

      ${
        sub === 'leaderboards'
          ? `
        <div class="row wrap" style="gap:3px">
          ${LEADERBOARD_STATS.map(
            (s) => `
            <button class="btn btn-xs ${activeStat === s.id ? 'btn-primary' : ''}" data-lb-stat="${s.id}" style="padding:3px 6px;font-size:10px">
              ${escHtml(s.shortLabel)}
            </button>
          `,
          ).join('')}
        </div>

        <div class="panel-hi stack" style="border-color:var(--cyan);background:linear-gradient(135deg, rgba(63,214,232,0.1), var(--panel-hi));gap:5px">
          <div class="row-between">
            <span class="section-title" style="color:var(--cyan)">Compare With Me · ${escHtml(board.label)}</span>
            <span class="tag cyan">Top ${board.percentileTop}% · Rank #${board.myRank}</span>
          </div>
          <div class="grid-3" style="gap:4px">
            <div class="stat-cell">
              <div class="k">Your ${escHtml(board.shortLabel)}</div>
              <div class="v" style="color:var(--amber)">${escHtml(formatLeaderboardValue(board.id, board.myValue))}</div>
            </div>
            <div class="stat-cell">
              <div class="k">vs #1 (${escHtml(board.leader.handle)})</div>
              <div class="v" style="font-size:10.5px">${fmtSignedDelta(board.myValue - board.leader.value)}</div>
            </div>
            <div class="stat-cell">
              <div class="k">${board.nextAbove ? `vs #${board.nextAbove.rank} Above` : 'Rank Status'}</div>
              <div class="v" style="font-size:10.5px">${board.nextAbove ? fmtSignedDelta(board.myValue - board.nextAbove.value) : '<span style="color:var(--r-legendary)">#1 LEADER</span>'}</div>
            </div>
          </div>
          ${
            board.rivalComparisons.length > 0
              ? `
            <div class="row wrap" style="gap:4px;border-top:1px solid var(--border);padding-top:4px;font-size:9.5px">
              <span style="color:var(--text-muted);font-weight:700">Rivals:</span>
              ${board.rivalComparisons
                .map(
                  (rv) => `
                <span class="tag" style="gap:3px">
                  ${handleLink(rv.handle)} ${fmtSignedDelta(rv.myDeltaVsThem)}
                </span>
              `,
                )
                .join('')}
            </div>
          `
              : ''
          }
        </div>

        <div class="stack" style="gap:3px">
          ${(() => {
            if (isLiveBackendMode()) {
              const chefMetricMap: Record<string, string> = {
                level: 'level',
                kills: 'total_kills',
                bosses: 'highest_boss_tier',
                credits: 'net_worth',
                legendaries: 'legendary_items',
                dps: 'xp',
                power: 'total_items',
                endless: 'highest_boss_tier',
                crafts: 'total_mastery_xp',
                collections: 'highest_mastery_level',
              };
              const chefKey = chefMetricMap[activeStat] ?? 'level';
              const liveRows = state.liveLeaderboards?.[chefKey] ?? state.liveLeaderboards?.level ?? [];
              if (liveRows.length === 0) {
                return `<div style="font-size:10.5px;color:var(--text-muted);padding:8px">Tap ↻ to load live Chef standings for ${escHtml(board.label)}.</div>`;
              }
              return liveRows
                .map((row) => {
                  const isSelf = Boolean(state.account.id && row.playerId === state.account.id);
                  return `
                    <div class="row-between" style="background:${isSelf ? 'rgba(63,214,232,0.12)' : 'var(--panel-lo)'};border:1px solid ${isSelf ? 'var(--cyan)' : 'var(--border)'};padding:5px 7px;border-radius:3px;gap:6px">
                      <div class="row" style="gap:6px;min-width:0">
                        <span style="font-family:var(--font-mono);font-size:10.5px;font-weight:700;min-width:24px;color:${row.rank <= 3 ? 'var(--r-legendary)' : 'var(--text-dim)'}">#${row.rank}</span>
                        <div style="min-width:0">
                          <div style="font-size:11.5px;font-weight:700">
                            ${isSelf ? `<span style="color:var(--cyan)">${escHtml(row.handle)} (YOU)</span>` : handleLink(row.handle)}
                          </div>
                        </div>
                      </div>
                      <div class="row" style="gap:8px;flex-shrink:0;font-size:10.5px">
                        <strong style="font-family:var(--font-mono);color:var(--amber)">${fmtNum(row.value)}</strong>
                        ${isSelf ? '<span class="tag cyan" style="font-size:8px">YOU</span>' : ''}
                      </div>
                    </div>
                  `;
                })
                .join('');
            }
            return board.rows
              .map(
                (row) => `
              <div class="row-between" style="background:${row.isSelf ? 'rgba(63,214,232,0.12)' : 'var(--panel-lo)'};border:1px solid ${row.isSelf ? 'var(--cyan)' : row.isRival ? 'rgba(255,85,102,0.45)' : 'var(--border)'};padding:5px 7px;border-radius:3px;gap:6px">
                <div class="row" style="gap:6px;min-width:0">
                  <span style="font-family:var(--font-mono);font-size:10.5px;font-weight:700;min-width:24px;color:${row.rank <= 3 ? 'var(--r-legendary)' : 'var(--text-dim)'}">#${row.rank}</span>
                  <div style="min-width:0">
                    <div style="font-size:11.5px;font-weight:700">
                      ${row.isSelf ? `<span style="color:var(--cyan)">${escHtml(row.handle)} (YOU)</span>` : handleLink(row.handle)}
                      ${row.isRival ? '<span class="tag red" style="font-size:8px">RIVAL</span>' : row.isFollowed ? '<span class="tag cyan" style="font-size:8px">FOLLOW</span>' : ''}
                    </div>
                  </div>
                </div>
                <div class="row" style="gap:8px;flex-shrink:0;font-size:10.5px">
                  <strong style="font-family:var(--font-mono);color:var(--amber)">${escHtml(formatLeaderboardValue(board.id, row.value))}</strong>
                  <span style="min-width:54px;text-align:right">${row.isSelf ? '<span class="tag cyan" style="font-size:8px">YOU</span>' : fmtSignedDelta(row.myDeltaVsThem)}</span>
                </div>
              </div>
            `,
              )
              .join('');
          })()}
        </div>
      `
          : sub === 'bounties'
            ? `
        <div class="panel-hi stack" style="border-color:var(--red);gap:5px">
          <div class="row-between">
            <span class="section-title" style="color:var(--red)">Rival Bounty Board (${bounties.filter((b) => b.status === 'open').length} Open)</span>
            <button class="btn btn-xs btn-primary" data-toggle-bounty-form="1">${ui.bountyFormOpen ? 'Close' : '+ Post Bounty'}</button>
          </div>
          ${
            ui.bountyFormOpen
              ? `
            <div class="panel stack" style="gap:4px">
              <div class="grid-2">
                <input class="inp" id="bounty-target-inp" placeholder="@RivalHandle" value="@IronMaw" style="padding:3px 6px;font-size:11px" />
                <select class="sel" id="bounty-metric-sel" style="padding:3px 5px;font-size:11px">
                  <option value="endless">Endless Depth</option>
                  <option value="boss">Bosses Cleared</option>
                  <option value="power">Combat Power</option>
                </select>
              </div>
              <div class="row">
                <input class="inp" id="bounty-val-inp" type="number" min="2" value="10" placeholder="Target" style="width:76px;padding:3px 6px;font-size:11px" />
                <input class="inp" id="bounty-rew-inp" type="number" min="300" value="600" placeholder="Reward Cr" style="flex:1;padding:3px 6px;font-size:11px" />
                <button class="btn btn-xs btn-primary" data-submit-bounty="1">Post</button>
              </div>
            </div>
          `
              : ''
          }
          ${bounties
            .map((b) => {
              const cur = b.metric === 'endless' ? state.lifetime.bestEndlessDepth : b.metric === 'boss' ? state.lifetime.bossesCleared : stats.power;
              const ready = b.status === 'open' && cur >= b.targetValue;
              return `
                <div class="row-between" style="background:var(--panel-lo);border:1px solid ${ready ? 'var(--green)' : 'var(--border)'};padding:5px 6px;border-radius:3px">
                  <div style="min-width:0;flex:1">
                    <div style="font-size:11px;font-weight:700">${escHtml(b.objective)}</div>
                    <div style="font-size:9.5px;color:var(--text-dim)">Target: ${handleLink(b.targetHandle)} · By ${handleLink(b.poster)} · Progress: ${cur}/${b.targetValue}</div>
                  </div>
                  ${
                    b.status === 'claimed'
                      ? '<span class="tag green">Claimed</span>'
                      : `<button class="btn btn-xs ${ready ? 'btn-primary' : ''}" data-claim-bounty="${b.id}" ${ready ? '' : 'disabled'}>+${fmtNum(b.rewardCr)} Cr</button>`
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `
            : ui.standingsLoading
              ? `<div class="stack" style="gap:4px"><div class="skel-chip" style="width:100%;height:42px"></div><div class="skel-chip" style="width:100%;height:42px"></div><div class="skel-chip" style="width:100%;height:42px"></div></div>`
              : `
        <div class="stack" style="gap:4px">
          ${races.map((r) => {
            const open = ui.expandedRaceId === r.id;
            const deltaTag =
              r.rankDelta > 0
                ? `<span class="tag green">▲ +${r.rankDelta}</span>`
                : r.rankDelta < 0
                  ? `<span class="tag red">▼ ${r.rankDelta}</span>`
                  : `<span class="tag">• 0</span>`;
            return `
              <div class="panel-hi stack" style="gap:4px;padding:6px">
                <div class="row-between" style="cursor:pointer" data-toggle-race="${r.id}">
                  <div>
                    <div style="font-weight:700;font-size:11.5px">${escHtml(r.name)} <span style="color:var(--text-muted)">(${r.metric})</span></div>
                    <div style="font-size:10px;color:var(--text-dim)">#1 ${handleLink(r.leader)} (${r.leaderVal}) · You: ${r.yourVal}</div>
                  </div>
                  <div class="row" style="gap:3px">
                    ${deltaTag}
                    <span class="tag amber">#${r.yourRank}</span>
                    <span class="tag">${open ? 'Hide' : 'Ranks'}</span>
                  </div>
                </div>
                ${
                  open
                    ? `
                  <div class="stack" style="gap:2px;border-top:1px solid var(--border);padding-top:4px;font-size:10px">
                    ${r.rankings
                      .map(
                        (rk) => `
                      <div class="row-between">
                        <span><strong>#${rk.rank}</strong> ${handleLink(rk.handle)} (${rk.value})</span>
                        <span style="color:var(--amber)">${escHtml(rk.reward)}</span>
                      </div>
                    `,
                      )
                      .join('')}
                    <div class="row-between" style="color:var(--green)">
                      <span><strong>#${r.yourRank}</strong> ${handleLink(state.account.handle)} (${r.yourVal})</span>
                      <span>Top 25 Tier (+450 Cr)</span>
                    </div>
                  </div>
                `
                    : ''
                }
              </div>
            `;
          }).join('')}
        </div>
      `
      }
    </div>
  `;
}

function renderCollections(state: GameState, ui: HunterUiState): string {
  const isLive = isLiveBackendMode();
  const sub = ui.collectionsSub === 'glitch' && isLive ? 'proofs' : (ui.collectionsSub ?? 'museum');
  const h = state.hunters[state.activeHunterId];
  const pinned = h.pinnedTrophies ?? [];
  const pinnedWeaponIds = h.pinnedWeaponIds ?? [];
  const categories: Array<'Weapons' | 'Bosses' | 'Zones' | 'Foundry' | 'Relics'> = ['Weapons', 'Bosses', 'Zones', 'Foundry', 'Relics'];
  const discoveredSet = new Set(state.collections);
  const legCount = PROOF_CATALOG.filter((p) => p.family === 'legendary_effect' && discoveredSet.has(p.index)).length;
  const bossCount = PROOF_CATALOG.filter((p) => p.family === 'boss' && discoveredSet.has(p.index)).length;
  const frameCount = PROOF_CATALOG.filter((p) => p.family === 'weapon_frame' && discoveredSet.has(p.index)).length;
  const eliteCount = PROOF_CATALOG.filter((p) => p.family === 'named_elite' && discoveredSet.has(p.index)).length;
  const museum = state.social.glitchMuseum ?? [];
  const allMuseumEntries = buildCollectionMuseum(state);
  const discoveredTotal = allMuseumEntries.filter((e) => e.discovered).length;

  const subNav = `
    <div class="seg-bar">
      <button class="seg-btn ${sub === 'museum' ? 'active' : ''}" data-collections-sub="museum">Museum (${discoveredTotal}/${allMuseumEntries.length})</button>
      <button class="seg-btn ${sub === 'proofs' ? 'active' : ''}" data-collections-sub="proofs">Proofs (${state.collections.length}/81)</button>
      ${isLive ? '' : `<button class="seg-btn ${sub === 'glitch' ? 'active' : ''}" data-collections-sub="glitch">Glitch (${museum.length})</button>`}
    </div>
  `;

  if (sub === 'museum') {
    const cat = ui.museumCat ?? 'all';
    const filter = ui.museumFilter ?? 'all';
    const catList: Array<{ id: MuseumCategory; label: string }> = [
      { id: 'all', label: 'All' },
      { id: 'legendaries', label: 'Legendaries' },
      { id: 'boss_drops', label: 'Boss Drops' },
      { id: 'frames', label: 'Frames' },
      { id: 'elites', label: 'Elites' },
    ];
    const visible = allMuseumEntries.filter((e) => {
      if (cat !== 'all' && e.category !== cat) return false;
      if (filter === 'discovered' && !e.discovered) return false;
      if (filter === 'locked' && e.discovered) return false;
      return true;
    });
    const pct = Math.round((discoveredTotal / Math.max(1, allMuseumEntries.length)) * 100);

    return `
      <div class="panel stack">
        ${subNav}
        <div class="row-between">
          <div>
            <div class="section-title" style="color:var(--r-legendary)">Wasteland Collection Museum</div>
            <div style="font-size:10px;color:var(--text-dim)">Browse discovered &amp; undiscovered Legendaries, Boss Drops, Frames &amp; Elites.</div>
          </div>
          <span class="tag amber">${discoveredTotal}/${allMuseumEntries.length} (${pct}%)</span>
        </div>
        <div class="mini-bar" style="height:5px;margin:0"><div class="mini-bar-fill" style="width:${pct}%;background:var(--r-legendary)"></div></div>

        <div class="row-between wrap" style="gap:4px">
          <div class="row wrap" style="gap:3px">
            ${catList
              .map(
                (c) => `
              <button class="btn btn-xs ${cat === c.id ? 'btn-primary' : ''}" data-museum-cat="${c.id}">
                ${escHtml(c.label)}
              </button>
            `,
              )
              .join('')}
          </div>
          <div class="row" style="gap:3px">
            ${(['all', 'discovered', 'locked'] as const)
              .map(
                (f) => `
              <button class="btn btn-xs ${filter === f ? 'btn-cyan' : ''}" data-museum-filter="${f}" style="text-transform:capitalize">
                ${f}
              </button>
            `,
              )
              .join('')}
          </div>
        </div>

        <div class="stack" style="gap:4px">
          ${
            visible.length === 0
              ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No museum entries match the current filter.</div>'
              : visible
                  .map((e) => {
                    const icName =
                      e.iconKind === 'boss'
                        ? 'skull'
                        : e.iconKind === 'shield'
                          ? 'shield'
                          : e.iconKind === 'relic'
                            ? 'core'
                            : e.iconKind === 'elite'
                              ? 'trophy'
                              : 'flame';
                    const catLabel =
                      e.category === 'boss_drops'
                        ? 'Boss Drop'
                        : e.category === 'legendaries'
                          ? 'Legendary'
                          : e.category === 'frames'
                            ? 'Frame'
                            : 'Elite';
                    return `
                      <div class="panel-hi stack" style="gap:3px;border-color:${e.discovered ? `var(--r-${e.rarity})` : 'var(--border)'};opacity:${e.discovered ? 1 : 0.78}">
                        <div class="row-between" style="gap:6px">
                          <div class="row" style="gap:7px;min-width:0;flex:1">
                            <div style="width:28px;height:28px;border-radius:3px;background:var(--bg-deep);border:1px solid ${e.discovered ? `var(--r-${e.rarity})` : 'var(--border)'};display:flex;align-items:center;justify-content:center;flex-shrink:0;${e.discovered ? '' : 'filter:brightness(0.32) contrast(1.6)'}">
                              ${icon(icName, 14, e.discovered ? `var(--r-${e.rarity})` : '#8a7a64')}
                            </div>
                            <div style="min-width:0;flex:1">
                              <div class="row wrap" style="gap:4px;align-items:center">
                                ${rarityBadge(e.rarity)}
                                <strong class="${e.discovered ? rarityClass(e.rarity) : ''}" style="font-size:11.5px;${e.discovered ? '' : 'color:var(--text-muted)'}">
                                  ${e.discovered ? escHtml(e.name) : `🔒 ${escHtml(e.name)}`}
                                </strong>
                                <span class="tag" style="font-size:8px">${catLabel}</span>
                              </div>
                              <div style="font-size:10px;color:${e.discovered ? 'var(--text-dim)' : 'var(--amber)'};margin-top:1px">
                                ${e.discovered ? escHtml(e.lore) : `Unlock Hint: ${escHtml(e.sourceHint)}`}
                              </div>
                            </div>
                          </div>
                          <span class="tag ${e.discovered ? 'green' : ''}" style="flex-shrink:0;font-size:8.5px">
                            ${e.discovered ? 'OWNED ✓' : 'LOCKED'}
                          </span>
                        </div>
                        <div class="row-between" style="font-size:9px;color:var(--text-muted);border-top:1px solid var(--border);padding-top:3px">
                          <span>Server-First: ${handleLink(e.serverFirst)}</span>
                          <span style="font-family:var(--font-mono)">Owned by ${e.ownershipPct}% of Hunters</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;
  }

  if (sub === 'glitch') {
    return `
      <div class="panel stack">
        ${subNav}
        <div class="row-between">
          <span class="section-title" style="color:var(--cyan)">Glitch-Forged Dual-Element Archive</span>
          <span class="tag cyan">Owned by ~2.8% of Hunters</span>
        </div>
        <div style="font-size:10px;color:var(--text-dim)">Dual-element weapons forged by Prismatek anomalies or Epic/Legendary rolls are preserved here permanently.</div>
        <div class="stack" style="gap:4px">
          ${
            museum.length === 0
              ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No Glitch-Forged weapons discovered yet. Hunt Rare+ Prismatek or Epic/Legendary drops!</div>'
              : museum
                  .map(
                    (it) => `
                <div class="item-row ${rarityBorderClass(it.rarity)}" data-inspect="${it.id}">
                  ${renderModularWeaponSvg(it, 42, 26)}
                  <div class="item-info">
                    <div class="item-name ${rarityClass(it.rarity)}">${rarityBadge(it.rarity)} ${escHtml(it.name)}</div>
                    <div class="item-sub">
                      ${elementPill(it.element)}
                      ${it.secondaryElement ? elementPill(it.secondaryElement) : ''}
                      <span>${it.rollQuality}% Finish</span>
                    </div>
                  </div>
                  <div class="item-stat">
                    <div class="${rarityClass(it.rarity)}">${it.stats.power} PWR</div>
                    <div style="font-size:9px;color:var(--cyan)">Dual-El</div>
                  </div>
                </div>
              `,
                  )
                  .join('')
          }
        </div>
      </div>
    `;
  }

  const cells = PROOF_CATALOG.map((p) => {
    const found = state.collections.includes(p.index);
    const isPinned = pinned.includes(p.index);
    return `
      <button class="proof-cell ${found ? 'found' : ''}" style="${isPinned ? 'box-shadow:inset 0 0 0 1px var(--cyan)' : ''}" data-inspect-proof="${p.index}" title="${escHtml(p.name)} (${p.category})">
        ${proofArt(p.category, found, 12)}
        <span style="font-size:7.5px;line-height:1">${isPinned ? '★' : ''}${p.index + 1}</span>
      </button>
    `;
  }).join('');

  const ownedWeapons = state.inventory.filter((it) => it.slot === 'primary' || it.slot === 'secondary' || it.slot === 'heavy');
  const trophyShelfHtml = isLive
    ? `
      <div class="panel-hi stack" style="gap:4px;border-color:var(--cyan)">
        <div class="row-between">
          <span class="section-title" style="color:var(--cyan)">Trophy Shelf · Pinned Weapons (${pinnedWeaponIds.length}/3)</span>
          <span class="tag cyan" style="font-size:8.5px">Public Profile</span>
        </div>
        ${
          ownedWeapons.length === 0
            ? '<div style="font-size:10px;color:var(--text-muted)">Acquire weapons to pin up to 3 to your public Trophy Shelf.</div>'
            : `<div class="stack" style="gap:3px">${ownedWeapons
                .slice(0, 8)
                .map((w) => {
                  const isPinnedWep = pinnedWeaponIds.includes(w.id);
                  return `
                    <div class="row-between" style="padding:3px 6px;background:var(--panel-lo);border:1px solid ${isPinnedWep ? 'var(--cyan)' : 'var(--border)'};border-radius:3px;gap:6px">
                      <div style="min-width:0;flex:1">
                        <div class="${rarityClass(w.rarity)}" style="font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(w.name)}</div>
                        <div style="font-size:9px;color:var(--text-dim)">Lv.${w.level} · ${w.stats.power} PWR</div>
                      </div>
                      <button class="btn btn-xs ${isPinnedWep ? 'btn-cyan' : ''}" data-toggle-pin-weapon="${w.id}" style="flex-shrink:0">${isPinnedWep ? '★ Pinned' : 'Pin'}</button>
                    </div>
                  `;
                })
                .join('')}</div>`
        }
      </div>
    `
    : '';

  return `
    <div class="panel stack">
      ${subNav}
      <div class="row-between">
        <span class="section-title">Collection Proofs (${state.collections.length}/81)</span>
        <span class="tag amber">Cores: ${state.wallet.legendaryCores} · Pinned ${isLive ? pinnedWeaponIds.length : pinned.length}/3</span>
      </div>
      ${trophyShelfHtml}

      <div class="grid-2" style="gap:4px">
        ${categories
          .map((cat) => {
            const totalCat = PROOF_CATALOG.filter((p) => p.category === cat).length;
            const gotCat = PROOF_CATALOG.filter((p) => p.category === cat && state.collections.includes(p.index)).length;
            const pct = Math.round((gotCat / Math.max(1, totalCat)) * 100);
            return `
              <div class="stat-cell">
                <div class="row-between"><span class="k">${cat}</span><span style="font-family:var(--font-mono);font-size:9px">${gotCat}/${totalCat}</span></div>
                <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--r-legendary)"></div></div>
              </div>
            `;
          })
          .join('')}
        <div class="stat-cell">
          <div class="k">Milestones</div>
          <div style="font-size:9px;color:var(--text-dim)">Leg ${Math.min(25, legCount)}/25 · Boss ${bossCount}/13 · Frm ${frameCount}/36 · Elite ${eliteCount}/7</div>
        </div>
      </div>

      <div style="font-size:10px;color:var(--text-dim)">Tap any Proof cell for Server-First stamps, global % rarity, or "Find on Market" on missing proofs.</div>
      <div class="proof-grid">${cells}</div>
    </div>
  `;
}

function renderWardrobe(state: GameState, ui: HunterUiState): string {
  const h = state.hunters[state.activeHunterId];
  const skins = COSMETIC_SKINS.filter((s) => s.hunterId === h.id || s.hunterId === 'all');
  const activeSkinId = ui.previewSkinId ?? h.equippedSkinId ?? `std_${h.id}`;
  const previewSkin = skins.find((s) => s.id === activeSkinId) ?? skins[0];
  const activeTint = TINT_PALETTES.find((t) => t.id === h.equippedTintId) ?? TINT_PALETTES[0];
  const primaryItem = state.inventory.find((i) => i.id === h.loadout.primary);
  const finishTier = primaryItem ? getFinishTier(primaryItem.rollQuality) : 'Standard';

  const silhouetteLabels: Record<string, string> = {
    none: 'Standard Frame',
    shoulder_mantle: 'Armored Mantle',
    visor_crest: 'Visor Crest + Antennae',
    exhaust_stacks: 'Twin Exhaust Stacks',
    blast_shield: 'Reactive Blast Shield',
    halo_rig: 'Telemetry Halo Rig',
  };

  const getSkinProgress = (s: (typeof COSMETIC_SKINS)[number]) => {
    const owned = Boolean(s.isStandard || state.ownedSkins.includes(s.id));
    if (owned || !s.unlockCondition) {
      return { owned, ready: false, current: 1, target: 1, label: '' };
    }
    const c = s.unlockCondition;
    let cur = 0;
    if (c.kind === 'boss_clears') cur = Math.max(state.lifetime.bossesCleared, state.run.bossFirstClearedIds.length);
    else if (c.kind === 'endless_depth') cur = Math.max(state.lifetime.bestEndlessDepth, state.run.endlessDepth);
    else if (c.kind === 'collections') cur = state.collections.length;
    else if (c.kind === 'world_boss_tiers') cur = Math.max(0, (state.worldBoss?.currentTier ?? 1) - 1);
    return {
      owned: false,
      ready: cur >= c.target,
      current: Math.min(c.target, cur),
      target: c.target,
      label: c.label,
    };
  };

  const prevPrimary = previewSkin?.primaryHex ?? activeTint.hex;
  const prevAccent = previewSkin?.accentHex ?? activeTint.hex;
  const prevSil = silhouetteLabels[previewSkin?.silhouette ?? 'none'] ?? 'Standard Frame';

  return `
    <div class="panel stack">
      <div class="row-between">
        <span class="section-title">Wardrobe · ${escHtml(h.name)}</span>
        <span class="tag cyan">Chromaweave: ${state.stacks.find((s) => s.id === 'Chromaweave')?.qty ?? 0} · ${finishTier} Finish</span>
      </div>

      <div class="panel-hi row" style="gap:10px;background:linear-gradient(135deg, ${prevPrimary}44, #171008);border-color:${prevAccent}">
        <div style="position:relative;width:74px;height:74px;background:radial-gradient(circle at 50% 45%, ${prevPrimary}55, rgba(18,12,6,0.9));border:2px solid ${prevAccent};border-radius:4px;display:flex;align-items:center;justify-content:center;flex-shrink:0">
          <img src="${h.spritePath}" alt="${escHtml(h.name)}" style="width:62px;height:62px;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 0 4px ${prevAccent}88)" />
          <span style="position:absolute;bottom:2px;left:2px;width:11px;height:11px;border-radius:2px;background:${prevPrimary};border:1px solid #fff" title="Primary Palette"></span>
          <span style="position:absolute;bottom:2px;right:2px;width:11px;height:11px;border-radius:2px;background:${prevAccent};border:1px solid #fff" title="Accent Trim"></span>
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase">Whole-Outfit Skins · Live Stage Visuals</div>
          <div style="font-weight:700;font-size:13px;color:var(--amber)">${escHtml(previewSkin?.name ?? 'Standard Issue')}</div>
          <div class="row wrap" style="gap:3px;margin-top:2px">
            <span class="tag" style="border-color:${prevAccent};color:${prevAccent}">${escHtml(previewSkin?.paletteTag ?? 'Default')}</span>
            <span class="tag cyan">${escHtml(prevSil)}</span>
          </div>
          <div style="font-size:10px;color:var(--text-dim);margin-top:2px">Tint: ${escHtml(activeTint.name)} · Zero combat stats</div>
        </div>
      </div>

      <div class="section-title">Tints (7 · 1 CW)</div>
      <div class="row wrap" style="gap:4px">
        ${TINT_PALETTES.map((t) => {
          const owned = t.free || state.ownedTints.includes(t.id);
          const active = h.equippedTintId === t.id;
          return `
            <button class="btn btn-xs ${active ? 'btn-primary' : ''}" data-set-tint="${t.id}" style="border-color:${t.hex}">
              <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${t.hex}"></span>
              ${t.name}${!owned ? ' (1)' : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div class="section-title" style="margin-top:2px">Skins (${skins.filter((s) => s.isStandard || state.ownedSkins.includes(s.id)).length}/${skins.length})</div>
      ${skins
        .map((s) => {
          const prog = getSkinProgress(s);
          const wearing = (h.equippedSkinId ?? `std_${h.id}`) === s.id;
          const pct = Math.min(100, Math.round((prog.current / Math.max(1, prog.target)) * 100));
          const silName = silhouetteLabels[s.silhouette ?? 'none'] ?? 'Standard';
          const btnLabel = wearing
            ? 'Worn ✓'
            : prog.owned
              ? 'Wear'
              : prog.ready
                ? 'Unlock & Wear'
                : s.unlockCondition
                  ? `${prog.current}/${prog.target}`
                  : s.craftable
                    ? 'Craftable'
                    : `${fmtNum(s.costCr)} Cr`;
          const btnCls = wearing
            ? 'btn-green'
            : prog.owned || prog.ready
              ? 'btn-primary'
              : '';
          return `
            <div class="stack" style="background:var(--panel-lo);border:1px solid ${wearing ? 'var(--green)' : prog.ready ? 'var(--amber)' : 'var(--border)'};padding:6px;border-radius:3px;cursor:pointer;gap:4px" data-preview-skin="${s.id}">
              <div class="row-between" style="gap:6px">
                <div style="min-width:0;flex:1">
                  <div class="row wrap" style="gap:4px;align-items:center">
                    <span style="display:inline-flex;gap:2px;align-items:center">
                      <span style="width:9px;height:9px;border-radius:2px;background:${s.primaryHex};border:1px solid rgba(255,255,255,0.45)"></span>
                      <span style="width:9px;height:9px;border-radius:2px;background:${s.accentHex};border:1px solid rgba(255,255,255,0.45)"></span>
                    </span>
                    <strong style="font-size:12px">${escHtml(s.name)}</strong>
                    <span class="tag">${escHtml(s.paletteTag)}</span>
                    ${s.silhouette && s.silhouette !== 'none' ? `<span class="tag cyan" style="font-size:8.5px">${escHtml(silName)}</span>` : ''}
                  </div>
                  <div style="font-size:10px;color:var(--text-dim);margin-top:1px">${escHtml(s.desc)}</div>
                </div>
                <button class="btn btn-xs ${btnCls}" data-toggle-skin="${s.id}" ${!prog.owned && s.unlockCondition && !prog.ready ? 'disabled' : ''} style="flex-shrink:0">
                  ${btnLabel}
                </button>
              </div>
              ${
                !prog.owned && s.unlockCondition
                  ? `
                <div class="stack" style="gap:2px">
                  <div class="row-between" style="font-size:9.5px;color:${prog.ready ? 'var(--green)' : 'var(--amber)'}">
                    <span>Milestone: ${escHtml(prog.label)}</span>
                    <span style="font-family:var(--font-mono)">${prog.current}/${prog.target}</span>
                  </div>
                  <div class="mini-bar" style="height:3px;margin:0"><div class="mini-bar-fill" style="width:${pct}%;background:${prog.ready ? 'var(--green)' : 'var(--amber)'}"></div></div>
                </div>
              `
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderAccountAndRecord(state: GameState, stats: ComputedStats): string {
  const h = state.hunters[state.activeHunterId];
  const signOutKey = 'signout_guest';
  const armed = confirmGate.isArmed(signOutKey);
  const pinned = h.pinnedTrophies ?? [];

  const totalWepKills = Math.max(1, Object.values(state.lifetime.killsByWeaponType ?? {}).reduce((a, b) => a + b, 0));
  const totalElKills = Math.max(1, Object.values(state.lifetime.killsByElement ?? {}).reduce((a, b) => a + b, 0));
  const wepTop = Object.entries(state.lifetime.killsByWeaponType ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const elTop = Object.entries(state.lifetime.killsByElement ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);

  const diag = diagnoseBuildIdentity(state, stats);

  return `
    <div class="desktop-split-grid">
      <div class="panel stack">
        <div class="row-between">
          <span class="section-title">Profile &amp; Build Identity</span>
          <div class="row" style="gap:3px">
            <button class="btn btn-xs btn-cyan" data-open-modal="shareBuild">Share Build</button>
            <button class="btn btn-xs" data-open-modal="statBreakdown">Sources</button>
          </div>
        </div>

        <div class="panel-hi stack" style="border-color:var(--amber);gap:5px">
          <div class="row-between">
            <div>
              <div style="font-size:9px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px">Build Identity &amp; Bottleneck</div>
              <div style="font-weight:700;font-size:12.5px;color:var(--amber)">${escHtml(diag.title)}</div>
            </div>
            <button class="btn btn-xs btn-cyan" data-hunter-sub="collections">Proofs (${pinned.length}/3)</button>
          </div>
          <div class="stack" style="gap:2px;font-size:10px">
            ${diag.strengths.map((s) => `<div style="color:var(--green)">✓ ${escHtml(s)}</div>`).join('')}
          </div>
          <div class="row-between" style="background:rgba(255,85,102,0.1);border:1px solid var(--red);border-radius:3px;padding:4px 6px;gap:6px">
            <div style="min-width:0;flex:1">
              <div style="font-size:10px;font-weight:700;color:var(--red)">#1 Bottleneck: ${escHtml(diag.bottleneck.label)}</div>
              <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(diag.bottleneck.detail)}</div>
            </div>
            <button class="btn btn-xs btn-primary" ${diag.bottleneck.fixAttr}>${escHtml(diag.bottleneck.fixAction)}</button>
          </div>
          ${
            pinned.length > 0
              ? `<div class="row wrap" style="gap:4px">${pinned.map((idx) => `<span class="tag amber">${proofArt(PROOF_CATALOG[idx]?.category ?? 'Weapons', true, 10)} ${escHtml(PROOF_CATALOG[idx]?.name ?? `#${idx + 1}`)}</span>`).join('')}</div>`
              : `<div style="font-size:9.5px;color:var(--text-muted)">No pinned trophies yet — tap any unlocked Proof in Collections to pin 3.</div>`
          }
          <div class="grid-2" style="font-size:9.5px;border-top:1px solid var(--border);padding-top:4px">
            <div>
              <div style="color:var(--text-muted);font-weight:700">BY WEAPON TYPE</div>
              ${wepTop.map(([k, v]) => `<div>${escHtml(k)}: <strong>${Math.round((v / totalWepKills) * 100)}%</strong></div>`).join('')}
            </div>
            <div>
              <div style="color:var(--text-muted);font-weight:700">BY ELEMENT</div>
              ${elTop.map(([k, v]) => `<div>${escHtml(k.toUpperCase())}: <strong>${Math.round((v / totalElKills) * 100)}%</strong></div>`).join('')}
            </div>
          </div>
        </div>

        <div class="grid-2" style="font-size:11px">
          <div class="stat-cell"><div class="k">Total Kills</div><div class="v">${fmtNum(state.lifetime.totalKills)}</div></div>
          <div class="stat-cell"><div class="k">Bosses Cleared</div><div class="v">${state.lifetime.bossesCleared}</div></div>
          <div class="stat-cell"><div class="k">Best Endless</div><div class="v">D-${state.lifetime.bestEndlessDepth}</div></div>
          <div class="stat-cell"><div class="k">Legendaries</div><div class="v" style="color:var(--r-legendary)">${state.lifetime.legendariesFound}</div></div>
          <div class="stat-cell"><div class="k">Items Crafted</div><div class="v">${state.lifetime.itemsCrafted}</div></div>
          <div class="stat-cell"><div class="k">EHP / DPS</div><div class="v">${fmtNum(stats.ehp)} / ${fmtNum(stats.dps)}</div></div>
        </div>
      </div>

      <div class="panel stack">
        <div class="row-between">
          <span class="section-title">Account &amp; Save Sync</span>
          <button class="btn btn-xs" data-open-modal="usernameEdit">Edit Username</button>
        </div>
        ${
          state.account.id
            ? `<div style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-muted)">ID: ${escHtml(state.account.id)} · @${escHtml(state.account.handle)}</div>`
            : ''
        }
        ${
          state.account.isGuest
            ? FEATURE_FLAGS.crazyGamesBuild
              ? `
          <div class="panel-hi stack" style="border-color:var(--cyan);gap:4px">
            <div style="font-size:10.5px;color:var(--cyan);font-weight:700">Guest Mode: View Everything · Vendor &amp; Crafting Open</div>
            <div style="font-size:10px;color:var(--text-dim)">Log in with CrazyGames to unlock Player Market, Extraction, Manufacturer Standing, and Contract payouts.</div>
          </div>
          <div class="stack" style="gap:5px">
            <div>
              <button class="btn btn-sm btn-cyan" data-link-provider="crazygames">Login with CrazyGames</button>
            </div>
            <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-signout-guest="1">
              ${armed ? 'Abandon unlinked guest progress?' : 'Sign Out (Guest)'}
            </button>
          </div>
        `
              : `
          <div class="panel-hi stack" style="border-color:var(--cyan);gap:4px">
            <div style="font-size:10.5px;color:var(--cyan);font-weight:700">Guest Mode: View Everything · Vendor &amp; Crafting Open</div>
            <div style="font-size:10px;color:var(--text-dim)">Sign in with Google or Apple to unlock Player Market, Extraction, Manufacturer Standing, and Contract payouts.</div>
          </div>
          <div class="stack" style="gap:5px">
            <div class="grid-2">
              <button class="btn btn-sm btn-cyan" data-link-provider="google">Sign in with Google</button>
              <button class="btn btn-sm" data-link-provider="apple">Sign in with Apple</button>
            </div>
            <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-signout-guest="1">
              ${armed ? 'Abandon unlinked guest progress?' : 'Sign Out (Guest)'}
            </button>
          </div>
        `
            : `
          <div class="row-between">
            <span style="color:var(--green);font-weight:700">Cloud Linked (${state.account.authProvider.toUpperCase()}) · @${escHtml(state.account.handle)}</span>
            <button class="btn btn-xs btn-danger" data-signout-linked="1">Sign Out</button>
          </div>
          ${
            state.account.authProvider === 'crazygames' && state.account.portalDisplayName
              ? `<div class="row" style="gap:6px;align-items:center">${state.account.portalAvatarUrl ? `<img src="${escHtml(state.account.portalAvatarUrl)}" alt="" width="18" height="18" style="border-radius:50%" />` : ''}<span style="font-size:11px;color:var(--text-dim)">CrazyGames: ${escHtml(state.account.portalDisplayName)}</span></div>`
              : ''
          }
        `
        }
        ${
          state.account.level >= 100
            ? `<div class="panel-hi" style="border-color:var(--r-legendary);background:rgba(255,210,31,0.1)"><strong style="color:var(--r-legendary)">LEVEL 100 CAP REACHED</strong><div style="font-size:10px;color:var(--text-dim)">Max level reached (12,480,235 XP · 99 Skill Points per Hunter · 174 lifetime Cache Rank Tokens).</div></div>`
            : `<div class="panel-hi" style="font-size:10px;color:var(--text-dim)"><strong>Path to Lv.100:</strong> 12,480,235 cumulative XP to Lv.100, 99 Skill Points per Hunter (level - 1), and 174 lifetime Cache Rank Tokens across 7 tracks.</div>`
        }
        <div class="grid-3">
          <button class="btn btn-xs" data-open-modal="fieldManual">${icon('book', 11)} Manual</button>
          <button class="btn btn-xs" data-open-modal="activityLog">Log</button>
          <button class="btn btn-xs" data-open-modal="settings">Settings</button>
        </div>
      </div>
    </div>
  `;
}

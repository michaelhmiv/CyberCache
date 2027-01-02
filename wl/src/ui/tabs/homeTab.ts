import { bossFeeMultiplier, FIRST_CLEAR_FEE_FRACTION } from '../../../../src/lib/bossFees';
import { getMonster } from '../../../../src/constants/monsters';
import { getRoamingArea } from '../../../../src/constants/roamingAreas';
import type { ActivityMode, ComputedStats, GameState, RundownStatKey, SharedBackendSnapshot } from '../../types';
import { FEATURE_FLAGS } from '../../data/featureFlags';
import {
  BOSS_DROP_RATES,
  BOSSES,
  CRAFT_RECIPES,
  ELEMENT_LABELS,
  ENDLESS_DROP_RATES,
  EXTRACT_SITES,
  GUIDED_MILESTONES,
  MANUFACTURERS,
  ONBOARDING_STEPS,
  RESEARCH_COURSES,
  RISK_SETTINGS,
  ROAM_AREAS,
  UPGRADE_MATERIALS,
  WORLD_PULSE_EVENTS,
  calcSkillPointsSpent,
  getHunterSkillPointPool,
} from '../../data/catalog';
import { getMilestoneProgress, isOnboardingStepReady } from '../../data/stateHelpers';
import {
  confirmGate,
  elementPill,
  escHtml,
  fmtNum,
  fmtTime,
  fmtTimestamp,
  handleLink,
  rarityClass,
  renderCompactItemRow,
} from '../components';
import { getAreaSubZones, MANUFACTURER_GIMMICKS, SHIFTING_SUBZONES } from '../../data/procedural';
import {
  detectBuildSynergies,
} from '../../data/buildAnalytics';
import {
  DISTRESS_SIGNALS,
  getBossRivalBenchmark,
  getEndlessRivalBenchmark,
  getSectorPercentile,
  getSectorPopulation,
  SECTOR_KINGS,
} from '../../data/social';
import { icon } from '../icons';

export interface HomeUiState {
  craftCategory: string;
  craftSearch: string;
  craftOnlyCraftable: boolean;
  craftExpanded?: boolean;
  craftQty: number;
  tickLogExpanded?: boolean;
}

export interface HomeComputedMeta {
  bossEntryFee: number;
  endlessEntryFee: number;
  resurrectFee: number;
  craftXpPerUnit: number;
  craftStrongestArea: string;
  craftRoamXpPerHr: number;
  idleEfficiency: number;
  craftQueueEtaSec: number;
  tickIntervalSec: number;
  benchLimits: { maxRunning: number; maxTotal: number };
  sharedSnapshot: SharedBackendSnapshot;
  getQualityRange: (baseQ: number) => { min: number; max: number };
}

const MODES: Array<{ id: ActivityMode; label: string }> = [
  { id: 'roam', label: 'Roam' },
  { id: 'boss', label: 'Boss' },
  { id: 'endless', label: 'Endless' },
  { id: 'extract', label: 'Extract' },
  { id: 'craft', label: 'Craft' },
];

function modPctBadge(effective: number, base: number): string {
  if (base <= 0) return '';
  const pct = Math.round(((effective - base) / base) * 100);
  if (pct === 0) return '';
  const cls = pct > 0 ? 'pos' : 'neg';
  return `<span class="stat-mod ${cls}">${pct > 0 ? '+' : ''}${pct}%</span>`;
}


function countActiveAutomations(state: GameState): number {
  let n = 0;
  if (state.run.autoEquipUpgrades) n++;
  if (state.run.autoRefillConsumables) n++;
  if (state.run.autoRepeatBossEndless) n++;
  if (state.run.actionSkillAutoFire) n++;
  if (state.settings.autoSalvageBelow !== 'none') n++;
  return n;
}

function _renderOnboardingOrMilestoneBanner(state: GameState): string {
  // 1. Hands-on Starter Guide (only in mock mode where onboardingClaim is enabled)
  if (FEATURE_FLAGS.onboardingClaim && state.onboarding.active && !state.onboarding.completed && !state.onboarding.skipped) {
    const stepDef = ONBOARDING_STEPS[state.onboarding.step];
    if (stepDef) {
      const ready = isOnboardingStepReady(state, stepDef.step);
      return `
        <div class="onboarding-card" id="starter-onboarding-card">
          <div class="row-between" style="gap:6px">
            <div class="row" style="gap:6px;min-width:0">
              <span class="tag cyan" style="font-size:8.5px">${escHtml(stepDef.tag)}</span>
              <strong style="font-size:11.5px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(stepDef.title)}</strong>
            </div>
            <button class="btn btn-xs" data-skip-onboarding="1" style="padding:1px 6px;font-size:9.5px" title="Skip Starter Guide anytime">Skip</button>
          </div>
          <div style="font-size:10px;color:var(--text-dim);line-height:1.3">${escHtml(stepDef.desc)}</div>
          <div class="row-between" style="gap:6px;margin-top:1px">
            <div class="stack" style="gap:3px;min-width:0;flex:1">
              <div class="ob-dots">
                ${ONBOARDING_STEPS.map((s) => `<span class="ob-dot ${s.step < stepDef.step ? 'done' : s.step === stepDef.step ? 'active' : ''}"></span>`).join('')}
              </div>
              <span style="font-size:9.5px;color:var(--amber);font-family:var(--font-mono)">Gift: ${escHtml(stepDef.rewardText)}</span>
            </div>
            <div class="row" style="gap:4px;flex-shrink:0">
              ${
                ready
                  ? `<button class="btn btn-xs btn-green pulse-new" data-claim-onboarding="1">Claim Gift ✓</button>`
                  : `<button class="btn btn-xs btn-primary" data-go-onboarding="${stepDef.goAction}">${escHtml(stepDef.goLabel)} →</button>`
              }
            </div>
          </div>
        </div>
      `;
    }
  }

  // 2. Guided Milestones ("Next Milestone" Banner — 9 steps, collapsible & dismissible; checklist-only in live mode)
  if (state.milestones.dismissed) return '';
  const canClaim = FEATURE_FLAGS.milestonesClaim;
  const total = GUIDED_MILESTONES.length;
  const doneCount = canClaim
    ? state.milestones.claimedIds.length
    : GUIDED_MILESTONES.filter((m) => getMilestoneProgress(state, m.id).ready).length;
  const next = canClaim
    ? GUIDED_MILESTONES.find((m) => !state.milestones.claimedIds.includes(m.id))
    : GUIDED_MILESTONES.find((m) => !getMilestoneProgress(state, m.id).ready);
  if (!next) {
    return `
      <div class="milestone-collapsed" style="border-color:var(--green)">
        <span style="color:var(--green);font-weight:700">${icon('trophy', 11, 'var(--green)')} All ${total}/${total} Guided Milestones Complete!</span>
        <button class="btn btn-xs" data-dismiss-milestones="1" style="padding:1px 5px">×</button>
      </div>
    `;
  }

  const prog = getMilestoneProgress(state, next.id);
  if (state.milestones.collapsed) {
    return `
      <div class="milestone-collapsed" style="${prog.ready ? 'border-color:var(--green)' : ''}">
        <button data-toggle-milestones="1" style="background:none;border:none;color:var(--text);padding:0;cursor:pointer;display:flex;align-items:center;gap:5px;flex:1;min-width:0;text-align:left;font-family:var(--font-ui);font-size:10.5px">
          <span class="tag ${prog.ready ? 'green' : 'amber'}" style="font-size:8.5px">Milestone ${next.step}/${total}</span>
          <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:700">${escHtml(next.title)}</span>
          <span style="color:var(--text-muted);font-size:9.5px">▸</span>
        </button>
        ${
          canClaim && prog.claimable
            ? `<button class="btn btn-xs btn-green" data-claim-milestone="${next.id}">Claim</button>`
            : `<button class="btn btn-xs btn-primary" data-go-milestone="${next.goAction}">Go</button>`
        }
      </div>
    `;
  }

  const barPct = Math.round(((doneCount + (canClaim && prog.claimable ? 0.5 : 0)) / total) * 100);
  return `
    <div class="milestone-banner ${prog.ready ? 'ready' : ''}" id="next-milestone-banner">
      <div class="row-between" style="gap:4px">
        <div class="row" style="gap:5px;min-width:0">
          <span class="tag ${prog.ready ? 'green' : 'amber'}" style="font-size:8.5px">NEXT MILESTONE · ${next.step}/${total}</span>
          <strong style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(next.title)}</strong>
        </div>
        <div class="row" style="gap:3px;flex-shrink:0">
          <button class="btn btn-xs" data-toggle-milestones="1" style="padding:1px 5px;font-size:9px" title="Collapse banner">▾</button>
          <button class="btn btn-xs" data-dismiss-milestones="1" style="padding:1px 5px;font-size:9px" title="Dismiss banner">×</button>
        </div>
      </div>
      <div class="row-between" style="gap:6px">
        <div style="min-width:0;flex:1">
          <div style="font-size:10px;color:var(--text-dim)">${escHtml(next.goalText)}</div>
          <div style="font-size:9.5px;color:${prog.ready ? 'var(--green)' : 'var(--amber)'};font-family:var(--font-mono);margin-top:1px">
            ${escHtml(prog.label)}${canClaim ? ` · Reward: ${escHtml(next.rewardLabel)}` : ''}
          </div>
        </div>
        ${
          canClaim && prog.claimable
            ? `<button class="btn btn-xs btn-green pulse-new" data-claim-milestone="${next.id}" style="flex-shrink:0">Claim ✓</button>`
            : `<button class="btn btn-xs btn-primary" data-go-milestone="${next.goAction}" style="flex-shrink:0">${escHtml(next.goLabel)} →</button>`
        }
      </div>
      <div class="mini-bar" style="height:3px;margin:0"><div class="mini-bar-fill" style="width:${barPct}%;background:${prog.ready ? 'var(--green)' : 'var(--amber)'}"></div></div>
    </div>
  `;
}


function renderFirstFiveMinBanner(state: GameState): string {
  if (!state.onboarding.firstFiveMinBanner || state.onboarding.firstFiveMinDismissed) return '';
  return `
    <div class="first-five-banner" id="first-five-banner">
      <div class="row-between" style="gap:6px">
        <div class="row" style="gap:6px;min-width:0">
          ${icon('trophy', 14, 'var(--r-legendary)')}
          <strong style="font-size:12px;color:var(--r-legendary)">First 5 Minutes Complete!</strong>
        </div>
        <button class="btn btn-xs btn-green" data-dismiss-first-five="1" style="flex-shrink:0">Nice! ✓</button>
      </div>
      <div style="font-size:10px;color:var(--text-dim);line-height:1.3">
        Harrow, the Dune Tyrant fell — sequential Foundry Bosses & full wasteland loop unlocked.
      </div>
    </div>
  `;
}

function hpPercent(current: number, maximum: number): number {
  return maximum > 0 ? Math.max(0, Math.min(100, Math.round(10000 * current / maximum) / 100)) : 0;
}

function stageTarget({ run }: GameState) {
  if (run.viewMode === 'boss') {
    if (!run.bossFightActive) {
      const boss = BOSSES.find((b) => b.id === run.preppedBossId) ?? BOSSES[0];
      if (run.enemyMode !== 'boss' || run.enemyName !== boss.name) {
        return { name: boss.name, hp: boss.hp, max: boss.hp };
      }
    }
    if (run.enemyMaxHp > 0 && (!run.enemyMode || run.enemyMode === 'boss')) {
      return { name: run.enemyName, hp: run.enemyHp, max: run.enemyMaxHp };
    }
    const boss = BOSSES.find((b) => b.id === run.preppedBossId) ?? BOSSES[0];
    return { name: boss.name, hp: boss.hp, max: boss.hp };
  }
  if (run.viewMode === 'roam') {
    if (run.enemyMaxHp > 0 && (!run.enemyMode || run.enemyMode === 'roam')) {
      return { name: run.enemyName, hp: run.enemyHp, max: run.enemyMaxHp };
    }
    const def = getRoamingArea(run.roamAreaId);
    const firstId = def.monsterIds?.[0];
    const monster = firstId ? getMonster(firstId) : undefined;
    if (monster) {
      return { name: monster.name, hp: monster.hp, max: monster.hp };
    }
    return null;
  }
  if (run.viewMode === 'endless') {
    if (run.enemyMaxHp > 0 && (!run.enemyMode || run.enemyMode === 'endless')) {
      return { name: run.enemyName, hp: run.enemyHp, max: run.enemyMaxHp };
    }
    const depth = Math.max(1, Math.trunc(run.endlessDepth || 1));
    const depthHp = Math.round(180 * Math.pow(1.06, depth - 1));
    return { name: `Chaos Depth ${depth}`, hp: depthHp, max: depthHp };
  }
  if (run.enemyMode && run.enemyMode !== run.viewMode) return null;
  if (run.enemyMaxHp <= 0) return null;
  return { name: run.enemyName, hp: run.enemyHp, max: run.enemyMaxHp };
}

function stageClock(state: GameState, tickSeconds: number): string {
  const { run } = state;
  if (run.deathOverlaySec > 0) return 'DOWN';
  if (!run.running || !run.activeMode) return 'IDLE';
  if (run.viewMode !== run.activeMode || run.activeMode !== 'roam') return run.activeMode.toUpperCase();
  if (run.syncStalled) return 'RETRYING';
  const left = tickSeconds - run.serverSyncProgressSec;
  return left <= 0 ? 'SYNC' : `${left.toFixed(1)}s`;
}

// The canvas has its own frame loop. Keep the HTML readouts in step
// between server notifications without replacing the canvas or the controls.
export function updateHomeCombatHud(state: GameState, tickSeconds: number): void {
  const stage = document.getElementById('home-stage-wrap');
  if (!stage) return;
  const setText = (node: Element | null, value: string) => {
    if (node && node.textContent !== value) node.textContent = value;
  };
  setText(stage.querySelector('.stage-hud-tr'), stageClock(state, tickSeconds));
  if (!state.run.tickGainToast) stage.querySelector('.stage-tick-toast')?.remove();
  const viewMode = state.run.viewMode;
  const showEnemyHud = viewMode === 'roam' || viewMode === 'boss' || viewMode === 'endless';
  const target = showEnemyHud ? stageTarget(state) : null;
  let hud = stage.querySelector<HTMLElement>('.stage-enemy-hud');
  if (!target) {
    hud?.remove();
    return;
  }
  const isBoss = viewMode === 'boss';
  const fillColor = isBoss ? 'var(--red)' : 'var(--amber)';
  const displayName = isBoss ? 'BOSS · ' + target.name.split(',')[0] : target.name;
  const hp = fmtNum(Math.max(0, Math.round(target.hp)));
  const max = fmtNum(Math.max(1, Math.round(target.max)));
  const width = hpPercent(target.hp, target.max) + '%';
  if (!hud) {
    hud = document.createElement('div');
    hud.className = `stage-enemy-hud ${isBoss ? 'is-boss' : ''}`;
    hud.innerHTML = `<div class="seh-top"><span class="seh-name"></span><span class="seh-hp"></span></div><div class="seh-bar"><div class="seh-fill"></div></div>`;
    const anchor = stage.querySelector('.stage-hud-tr');
    if (anchor) anchor.insertAdjacentElement('afterend', hud);
    else stage.appendChild(hud);
  }
  hud.classList.toggle('is-boss', isBoss);
  setText(hud.querySelector('.seh-name'), displayName);
  setText(hud.querySelector('.seh-hp'), `${hp}/${max}`);
  const fill = hud.querySelector<HTMLElement>('.seh-fill');
  if (fill) {
    if (fill.style.width !== width) fill.style.width = width;
    if (fill.style.background !== fillColor) fill.style.background = fillColor;
  }
  if (isBoss) {
    setText(document.getElementById('boss-hp'), `${hp} / ${max}`);
    const bossFill = document.getElementById('boss-hp-fill');
    if (bossFill && bossFill.style.width !== width) bossFill.style.width = width;
  }
}

export function renderHomeTab(
  state: GameState,
  stats: ComputedStats,
  ui: HomeUiState,
  meta: HomeComputedMeta,
): string {
  const viewMode = state.run.viewMode;
  const activeMode = state.run.activeMode;
  const hunter = state.hunters[state.activeHunterId];

  // 1. Mode Rail (Roam · Boss · Endless · Extract · Craft)
  const modeSwitcher = `
    <div class="seg-bar" role="group" aria-label="Activity view" data-scroll-key="home-modes">
      ${MODES.map((m) => {
        const isActiveRun = state.run.running && activeMode === m.id;
        const roamKillDot =
          m.id === 'roam'
            ? `<span class="run-dot ${state.run.killedSinceLastDeath ? '' : 'paused'}" title="${state.run.killedSinceLastDeath ? 'Kill secured (earnings active)' : 'No kill since death (paused)'}"></span>`
            : isActiveRun
              ? '<span class="run-dot"></span>'
              : '';
        return `
          <button class="seg-btn ${viewMode === m.id ? 'active' : ''}" data-view-mode="${m.id}" aria-pressed="${viewMode === m.id}">
            ${roamKillDot}
            ${icon(m.id, 28)} ${m.label}
          </button>
        `;
      }).join('')}
    </div>
  `;

  // 3. Live Visual Stage (swipe left/right cycles occupation view)
  const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
  const subZone = SHIFTING_SUBZONES.find((z) => z.id === state.run.activeSubZoneId) ?? getAreaSubZones(area.id)[0];
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];
  const site = EXTRACT_SITES.find((s) => s.id === state.run.extractSiteId) ?? EXTRACT_SITES[0];
  const stageTitle =
    viewMode === 'roam'
      ? `${subZone.name}`
      : viewMode === 'boss'
        ? `BOSS: ${boss.name}`
        : viewMode === 'endless'
          ? `Chaos Depth ${state.run.endlessDepth}`
          : viewMode === 'extract'
            ? `${site.name} (${state.run.extractMethod === 'deep' ? 'Deep' : 'Surface'})`
            : `Workshop Bench`;

  const target = stageTarget(state);
  let stageOverlay = '';
  if (state.run.deathOverlaySec > 0) {
    const latestDf = (state.social.deathForensics ?? [])[0];
    stageOverlay = `
      <div class="stage-overlay-card" style="border-color:var(--red)">
        <div style="color:var(--red);font-weight:700;font-size:13px">${icon('skull', 14, 'var(--red)')} HUNTER DOWN — RECONSTRUCTING</div>
        <div style="font-size:11px;color:var(--text-dim)">${meta.resurrectFee === 0 ? 'Free beacon ready — tap to recover:' : `Free beacon in ${fmtTime(state.run.deathOverlaySec)} · Or recover instantly:`}</div>
        ${latestDf ? `<div style="font-size:11px;color:var(--cyan);background:rgba(63,214,232,0.08);border:1px solid rgba(63,214,232,0.3);border-radius:3px;padding:2px 5px"><strong>How to Fix:</strong> ${escHtml(latestDf.advice)}</div>` : ''}
        <button class="btn btn-primary btn-xs" data-resurrect-now="1" ${state.wallet.credits < meta.resurrectFee ? 'disabled' : ''}>
          ${meta.resurrectFee === 0 ? 'Recover Free' : `Recover Now (-${fmtNum(meta.resurrectFee)} Cr)`}
        </button>
      </div>
    `;
  }

  const gainToast = state.run.tickGainToast
    ? `<div class="stage-tick-toast">${state.run.tickGainToast.cr > 0 ? `+${state.run.tickGainToast.cr} Cr · ` : ''}${state.run.tickGainToast.scrap > 0 ? `+${state.run.tickGainToast.scrap} Sc · ` : ''}+${state.run.tickGainToast.xp} XP</div>`
    : '';

  const showEnemyHud = viewMode === 'roam' || viewMode === 'boss' || viewMode === 'endless';
  const enemyHudHtml = showEnemyHud && target
    ? (() => {
        const isBossMode = viewMode === 'boss';
        const enemyName = isBossMode ? target.name.split(',')[0] : target.name;
        const eHp = Math.max(0, Math.round(target.hp));
        const eMax = Math.max(1, Math.round(target.max));
        const ePct = hpPercent(target.hp, target.max);
        const packAlive = !isBossMode ? (state.run.enemyPackAlive ?? 1) : 1;
        const fillColor = isBossMode ? 'var(--red)' : 'var(--amber)';
        return `
          <div class="stage-enemy-hud ${isBossMode ? 'is-boss' : ''}">
            <div class="seh-top">
              <span class="seh-name">${isBossMode ? 'BOSS · ' : ''}${escHtml(enemyName)}${packAlive > 1 ? ` <span style="color:var(--r-legendary)">×${packAlive}</span>` : ''}</span>
              <span class="seh-hp">${fmtNum(eHp)}/${fmtNum(eMax)}</span>
            </div>
            <div class="seh-bar"><div class="seh-fill" style="width:${ePct}%;background:${fillColor}"></div></div>
          </div>
        `;
      })()
    : '';

  const eqPrimary = state.inventory.find((i) => i.id === hunter.loadout.primary);
  const hunterShort = hunter.name.split(' ')[0];
  const weaponKills = eqPrimary?.kills;

  const stageHtml = `
    <div class="stage-wrap" id="home-stage-wrap" data-stage-swipe="1" title="Swipe left/right to switch mode">
      <canvas id="stage-canvas"></canvas>
      <div class="stage-tl-bar">
        ${
          state.run.running
            ? `<button class="stage-stop-btn" data-stop-mode="1" title="Stop occupation" aria-label="Stop action">${icon('stop', 14)} Stop</button>`
            : ''
        }
        <div class="stage-hud-tl">${escHtml(stageTitle)}</div>
      </div>
      <div class="stage-hud-tr">${stageClock(state, meta.tickIntervalSec)}</div>
      ${enemyHudHtml}
      <div class="stage-foot">
        <div class="stage-hud-bl" title="${escHtml(hunter.name)} · ${eqPrimary ? escHtml(eqPrimary.name) : 'No primary equipped'}">
          <span style="color:var(--text);font-weight:700">${escHtml(hunterShort)}</span>
          ${eqPrimary && weaponKills != null ? `<span style="color:var(--amber)" title="Personal kills on ${escHtml(eqPrimary.name)}">· ${icon('weapon', 12)} ${fmtNum(weaponKills)}</span>` : ''}
          <span>· ${icon('bolt', 10, 'var(--amber)')} ${fmtNum(viewMode === 'boss' ? stats.bossDps : stats.dps)}</span>
        </div>
        ${gainToast}
      </div>
      ${stageOverlay}
    </div>
  `;

  // 3b. Expandable 3-Second Tick Combat Log under the stage (numbers-first collapsed header)
  const tickLogs = state.run.recentTickLogs ?? [];
  const lastTick = tickLogs[0];
  const tickLogHtml =
    viewMode === 'roam'
      ? `
      <div class="tick-log-box">
        <button class="tick-log-toggle" data-toggle-tick-log="1" aria-expanded="${ui.tickLogExpanded ? 'true' : 'false'}">
          <span>
            ${icon('disclosure', 11)} ${meta.tickIntervalSec}s:
            ${
              lastTick
                ? `<strong class="tick-log-dmg" style="color:${lastTick.isCrit ? '#ffc43d' : '#ffad33'}">${fmtNum(lastTick.totalDmg)}</strong>
                   ${lastTick.isCrit ? `<span class="tag amber" style="font-size:11px;padding:1px 4px">×${lastTick.critMult.toFixed(1)}</span>` : ''}
                   ${(lastTick.killsThisTick ?? 0) >= 2 ? `<span class="tag gold" style="font-size:11px;padding:1px 4px">×${lastTick.killsThisTick} KILL</span>` : ''}
                   ${lastTick.executed ? `<span class="tag red" style="font-size:11px;padding:1px 4px">EXEC</span>` : ''}
                   ${lastTick.overkillDmg ? `<span class="tag amber" style="font-size:11px;padding:1px 4px">SPILL</span>` : ''}
                   ${lastTick.ambushProcs ? `<span class="tag cyan" style="font-size:11px;padding:1px 4px">AMBUSH</span>` : ''}
                   ${(lastTick.packSize ?? 1) > 1 ? `<span class="tag" style="font-size:11px;padding:1px 4px">PACK×${lastTick.packSize}</span>` : ''}
                   ${lastTick.gimmickDmg && !(lastTick.killsThisTick && lastTick.killsThisTick >= 2) ? `<span class="tag cyan" style="font-size:11px;padding:1px 4px">+${lastTick.gimmickDmg}</span>` : ''}`
                : `<span style="color:var(--text-muted)">—</span>`
            }
          </span>
          <span style="color:var(--red);font-size:11px">${lastTick ? `-${lastTick.incomingDmg}` : `${tickLogs.length}t`}</span>
        </button>
        ${
          ui.tickLogExpanded
            ? `
          <div class="stack" style="gap:3px;padding:5px 7px;border-top:1px solid var(--border);font-family:var(--font-mono);font-size:11px">
            ${
              tickLogs.length === 0
                ? '<div style="color:var(--text-muted)">No combat ticks recorded yet.</div>'
                : tickLogs
                    .slice(0, 5)
                    .map(
                      (tl) => `
                  <div class="row-between" style="gap:4px">
                    <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                      <strong style="color:${tl.isCrit ? 'var(--amber)' : 'var(--text)'}">${fmtNum(tl.totalDmg)}</strong>
                      ${tl.isCrit ? `CRIT` : 'hit'} · ${escHtml(tl.enemyName || 'No target')}${tl.packSize && tl.packSize > 1 ? ` · PACK×${tl.packSize}${tl.aoeHit ? ' AoE' : ''}` : ''}${tl.overkillDmg ? ` · SPILL +${fmtNum(tl.overkillDmg)}` : ''}${tl.executed ? ' · <span style="color:var(--red)">EXEC</span>' : ''}${tl.ambushProcs ? ' · <span style="color:var(--cyan)">AMBUSH</span>' : ''}${tl.killed ? ` <span style="color:${(tl.killsThisTick ?? 1) >= 2 ? 'var(--r-legendary)' : 'var(--green)'}">${(tl.killsThisTick ?? 1) >= 2 ? `×${tl.killsThisTick} KILL` : 'KILL'}</span>` : ''}
                    </span>
                    <span style="color:var(--red);flex-shrink:0">-${tl.incomingDmg} taken</span>
                  </div>
                `,
                    )
                    .join('')
            }
          </div>
        `
            : ''
        }
      </div>
    `
      : '';

  // 4. Hero Rundown (attached to the stage's foot)
  const rundownHtml = renderModeRundown(state, stats, viewMode, meta);

  // 5. Consumable Belt (3 compact slots; active buffs collapsed into top icon pill)
  const beltRoles: Array<{ role: 'pre' | 'mid' | 'emergency'; label: string; tip: string }> = [
    { role: 'pre', label: 'PRE', tip: 'Pre-Fight consumable slot' },
    { role: 'mid', label: 'MID', tip: 'Mid-Fight (<25% Shield) consumable slot' },
    { role: 'emergency', label: 'EMG', tip: 'Emergency (<50% HP) consumable slot' },
  ];
  const beltHtml = `
    <div class="belt-row" id="home-belt-row">
      ${beltRoles
        .map(({ role, label, tip }) => {
          const stkId = state.belt[role];
          const stk = state.stacks.find((s) => s.id === stkId);
          const buff = state.activeBuffs.find((b) => b.id === stkId);
          return `
            <button class="belt-slot ${buff ? 'active-buff' : ''}" data-open-belt-ledger="${role}" title="${tip}">
              <div style="min-width:0;flex:1">
                <div class="b-tag">${label}${buff ? ` · ${Math.ceil(buff.remainingSec)}s` : ''}</div>
                <div class="b-name" title="${stk ? escHtml(stk.name) : 'Empty'}">${stk ? escHtml(stk.name.replace('Rivet ', '').replace('Field ', '')) : '—'}</div>
              </div>
              <span class="b-qty" style="${stk && stk.qty === 0 ? 'color:var(--red)' : ''}">${stk ? `x${stk.qty}` : '—'}</span>
            </button>
          `;
        })
        .join('')}
    </div>
  `;

  // 5b. Slim Live Race Rank strip when within striking distance of a leaderboard prize
  const liveRaceStripHtml = (() => {
    const races = meta.sharedSnapshot.standings.races ?? [];
    // Pick the race where the player is closest to the next prize cutoff (Top 3, Top 10, or Top 25)
    const candidates = races
      .map((r) => {
        const nextCutoff = r.yourRank <= 3 ? 1 : r.yourRank <= 10 ? 3 : r.yourRank <= 25 ? 10 : 25;
        const spotsAway = Math.max(0, r.yourRank - nextCutoff);
        const prizeTier =
          r.yourRank <= 3
            ? 'Podium Prize'
            : r.yourRank <= 10
              ? `Top 10 Prize · ${spotsAway} to Top 3`
              : r.yourRank <= 25
                ? `Top 25 Prize · ${spotsAway} to Top 10`
                : `${spotsAway} to Top 25 Prize`;
        return { race: r, spotsAway, prizeTier };
      })
      .filter((c) => c.race.yourRank <= 30)
      .sort((a, b) => a.spotsAway - b.spotsAway || a.race.yourRank - b.race.yourRank);

    const best = candidates[0];
    if (!best) return '';
    const r = best.race;
    const deltaHtml =
      r.rankDelta > 0
        ? `<span style="color:var(--green)">▲${r.rankDelta}</span>`
        : r.rankDelta < 0
          ? `<span style="color:var(--red)">▼${Math.abs(r.rankDelta)}</span>`
          : '';
    return `
      <button class="live-race-strip" data-go-hunter-sub="standings" title="Tap to open Live Weekly Races & Standings">
        <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
          ${icon('trophy', 11, 'var(--r-legendary)')} <strong style="color:var(--r-legendary)">#${r.yourRank}</strong> ${deltaHtml} · ${escHtml(r.name)}
        </span>
        <span style="color:var(--cyan);flex-shrink:0;font-size:11px">${escHtml(best.prizeTier)} ${icon('disclosure', 10)}</span>
      </button>
    `;
  })();

  // 6. First 5 Min Celebration + Standby Panel + Mode Workspace + Quick Launch Deck
  const firstFiveHtml = renderFirstFiveMinBanner(state);
  const standbyHtml = !state.run.running ? renderStandbyPanel(state, stats, viewMode, meta) : '';
  const workspaceHtml = renderModeWorkspace(state, stats, viewMode, ui, meta, hunter.actionSkillName, hunter.actionSkillSelected, hunter.actionSkillDesc);
  const deckHtml = renderQuickLaunchDeck(state, stats, meta);

  return `
    ${firstFiveHtml}
    <div class="desktop-home-grid tab-fill ink-home">
      <div class="desktop-col-primary stack" style="gap:5px">
        ${modeSwitcher}
        ${stageHtml}
        ${standbyHtml}
        ${tickLogHtml}
        ${rundownHtml}
        ${beltHtml}
        ${liveRaceStripHtml}
      </div>
      <div class="desktop-col-secondary stack" style="gap:6px">
        <section class="activity activity-${viewMode}" aria-label="${viewMode} controls">
          ${workspaceHtml}
        </section>
        ${deckHtml}
      </div>
    </div>
  `;
}

function renderStandbyPanel(
  state: GameState,
  stats: ComputedStats,
  viewMode: ActivityMode,
  meta: HomeComputedMeta,
): string {
  const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
  const autoCount = countActiveAutomations(state);
  const ctaLabel =
    viewMode === 'roam'
      ? `Start Roam (${area.name.split(' ')[0]})`
      : viewMode === 'boss'
        ? `Fight Boss (-${fmtNum(meta.bossEntryFee)} Cr)`
        : viewMode === 'endless'
          ? `Start Endless (-${fmtNum(meta.endlessEntryFee)} Cr)`
          : viewMode === 'extract'
            ? 'Start Extract (10m)'
            : 'Work Bench';

  return `
    <div class="panel-hi stack standby-panel" style="gap:5px;border-color:var(--amber)">
      <div class="row-between">
        <span class="section-title" style="color:var(--amber)">Standby</span>
        <div class="row" style="gap:4px">
          <button class="ico-pill ${meta.idleEfficiency >= 80 ? 'green' : 'amber'}" data-open-modal="idleEfficiency" title="Idle Efficiency">${icon('gauge', 11)}${meta.idleEfficiency}%</button>
          <button class="ico-pill cyan" data-open-modal="offlineRecap" title="Offline Away Cap (${stats.offlineCapHours}h / 24h)">${icon('clock', 10, 'var(--cyan)')}${stats.offlineCapHours}h</button>
        </div>
      </div>
      <div class="row standby-actions">
        <button class="btn btn-primary btn-sm" data-start-mode="${viewMode}">${escHtml(ctaLabel)} ${icon('advance', 20)}</button>
        ${state.run.lastInterruptedMode ? `<button class="btn btn-sm btn-cyan" data-resume-last="1">Resume</button>` : ''}
        <button class="btn btn-sm ${autoCount > 0 ? 'btn-green' : ''}" data-open-modal="automation" title="Idle Automation Rules">${icon('wrench', 12)} Auto${autoCount > 0 ? ` ${autoCount}` : ''}</button>
        <button class="btn btn-sm" data-open-modal="switchAction">Switch</button>
      </div>
    </div>
  `;
}

function renderModeRundown(state: GameState, stats: ComputedStats, viewMode: ActivityMode, meta: HomeComputedMeta): string {
  if (viewMode === 'craft' || (state.run.running && state.run.activeMode === 'craft')) {
    const waitingJobs = state.craft.jobs.filter((j) => j.status !== 'ready');
    const runningJob = state.craft.jobs.find((j) => j.status === 'running') ?? waitingJobs[0];
    const queuedJobs = waitingJobs.filter((j) => j.id !== runningJob?.id);
    const isRunning = state.run.running && state.run.activeMode === 'craft';
    const craftStateLabel =
      waitingJobs.length === 0
        ? isRunning
          ? 'Idle'
          : 'Standby'
        : isRunning
          ? runningJob?.kind === 'repair' || runningJob?.kind === 'shieldTech'
            ? 'Service'
            : 'Running'
          : 'Paused';
    const stateColor =
      craftStateLabel === 'Running'
        ? 'var(--green)'
        : craftStateLabel === 'Service'
          ? 'var(--cyan)'
          : craftStateLabel === 'Paused'
            ? 'var(--amber)'
            : 'var(--text-dim)';
    const unitPct = runningJob ? Math.min(100, Math.round((runningJob.elapsedSec / Math.max(1, runningJob.secPerUnit)) * 100)) : 0;
    const unitsLeft = runningJob ? Math.max(0, runningJob.unitsTotal - runningJob.unitsDone) : 0;
    const unitLeftSec = runningJob ? Math.max(0, runningJob.secPerUnit - runningJob.elapsedSec) : 0;
    const totalLeftSec = runningJob ? unitLeftSec + Math.max(0, unitsLeft - 1) * runningJob.secPerUnit : 0;
    const isWide = state.craft.benchTimeBankSec > 0;
    const qLim = `${meta.benchLimits.maxRunning}+${meta.benchLimits.maxTotal - meta.benchLimits.maxRunning}`;

    return `
      <div class="stack" style="gap:3px">
        <div class="bench-rundown-grid">
          <div class="stat-cell">
            <div class="k">Working Job</div>
            <div class="v">${runningJob ? escHtml(runningJob.name) : 'Idle'}</div>
            <div class="mini-bar"><div class="mini-bar-fill" style="width:${unitPct}%;background:${stateColor}"></div></div>
          </div>
          <div class="stat-cell">
            <div class="k">State · Rate</div>
            <div class="v" style="color:${stateColor}">${craftStateLabel} · ${runningJob ? `${runningJob.secPerUnit}s/u` : '—'}</div>
          </div>
          <div class="stat-cell">
            <div class="k">Unit · Left</div>
            <div class="v">${runningJob ? `${unitPct}% · ${fmtTime(totalLeftSec)}` : '—'}</div>
          </div>
          <div class="stat-cell">
            <div class="k">Queue (${qLim})</div>
            <div class="v">${queuedJobs.length} behind</div>
          </div>
        </div>
        <div class="row-between" style="font-size:11px;color:var(--text-dim);padding:2px 6px;background:var(--panel-lo);border:1px solid var(--border);border-radius:3px">
          <span>HP <strong style="color:var(--green)">${Math.round(state.run.hp)}/${state.run.maxHp}</strong> · Shield <strong style="color:var(--cyan)">${Math.round(state.run.shield)}/${state.run.maxShield}</strong></span>
          <span>Bank: <strong style="color:var(--amber)">${fmtTime(state.craft.benchTimeBankSec)}</strong>${isWide ? ' (Wide)' : ''}</span>
        </div>
      </div>
    `;
  }

  const isBossCtx = viewMode === 'boss' || (state.run.running && state.run.activeMode === 'boss');
  const effDps = isBossCtx ? stats.bossDps : stats.dps;
  const effTickDmg = isBossCtx ? stats.bossDmgPerTick : stats.dmgPerTick;
  const fmtPair = (cur: number, max: number) => {
    const c = Math.round(cur);
    const m = Math.round(max);
    return `${c}/<wbr>${m}`;
  };
  const hpVal = fmtPair(state.run.hp, state.run.maxHp);
  const shVal = state.run.maxShield ? fmtPair(state.run.shield, state.run.maxShield) : '0';
  const hpPct = hpPercent(state.run.hp, state.run.maxHp);
  const shPct = hpPercent(state.run.shield, state.run.maxShield);

  const cell = (
    key: RundownStatKey,
    label: string,
    val: string,
    baseVal: number | null,
    effVal: number,
    barPct?: number,
    barColor?: string,
    valColor?: string,
    overrideModal?: string,
    extraCls = '',
  ) => `
    <button class="stat-cell stat-btn ${extraCls}" ${overrideModal ? `data-open-modal="${overrideModal}"` : `data-open-stat="${key}"`} title="Tap for ${label} breakdown">
      <div class="k">${label}</div>
      <div class="v-row">
        <span class="v" ${valColor ? `style="color:${valColor}"` : ''}>${val}</span>
        ${baseVal !== null ? modPctBadge(effVal, baseVal) : ''}
      </div>
      ${typeof barPct === 'number' ? `<div class="mini-bar"><div class="mini-bar-fill" style="width:${barPct}%;background:${barColor}"></div></div>` : ''}
    </button>
  `;

  const { combos, antiSynergies } = detectBuildSynergies(state, stats);
  const pulse = WORLD_PULSE_EVENTS[state.run.worldPulseIndex % WORLD_PULSE_EVENTS.length];
  const makerAccent = stats.activeGimmick
    ? MANUFACTURER_GIMMICKS[stats.activeGimmick.manufacturer].accentHex
    : 'var(--text-dim)';
  const makerShort = stats.activeGimmick
    ? MANUFACTURERS[stats.activeGimmick.manufacturer].name.split(' ')[0]
    : '';

  const telemetryBar = `
    <div class="telemetry-bar" data-scroll-key="home-telemetry">
      <button class="ico-pill stat-pop ${stats.liveKillsPerTick >= 1.2 ? 'amber' : 'cyan'}" data-open-stat="killSpeed" title="Kill Speed: ${stats.liveKillsPerTick.toFixed(2)} Kills/Tick (Proj ${stats.projectedKillsPerTick.toFixed(2)}/t) · Overkill ${stats.overkillSpilloverPct}% · Exec ${stats.executeThresholdPct}% · Ambush ${stats.ambushChancePct}%">
        ${icon('skull', 11, stats.liveKillsPerTick >= 1.2 ? '#ffb833' : '#5ee6f7')}${stats.liveKillsPerTick.toFixed(2)}<span class="ico-sub">/t</span>
      </button>
      <button class="ico-pill ${stats.mitigationPct >= 75 ? 'amber' : 'green'}" data-open-stat="mitigation" title="EHP ${fmtNum(stats.ehp)} · Mitigation ${stats.mitigationPct}%/80%">
        ${icon('shield', 11)}${fmtNum(stats.ehp)}<span class="ico-sub">·${stats.mitigationPct}%</span>
      </button>
      <button class="ico-pill ${stats.secondaryDps > 0 ? 'cyan' : ''}" data-info-pill="secondaryWeapon" title="Primary vs Secondary (30% off-hand DPS)">
        ${icon('weapon', 11, stats.secondaryDps > 0 ? 'var(--cyan)' : 'var(--text-muted)')}${stats.secondaryDps > 0 ? `+${fmtNum(stats.secondaryDps)}` : '—'}
      </button>
      ${
        stats.activeGimmick
          ? `<button class="ico-pill" data-open-maker="${stats.activeGimmick.manufacturer}" style="border-color:${makerAccent}44;color:${makerAccent}" title="${escHtml(MANUFACTURERS[stats.activeGimmick.manufacturer].name)}: ${escHtml(stats.activeGimmick.name)} — ${escHtml(stats.activeGimmick.liveDetail)}">
              ${icon('spark', 10, makerAccent)}<span class="ico-sub">${escHtml(makerShort)}</span>
            </button>`
          : ''
      }
      ${
        combos.length > 0 || antiSynergies.length > 0
          ? `<button class="ico-pill ${antiSynergies.length > 0 ? 'amber' : 'green'}" data-open-modal="synergyDetail" title="${combos.length} Active Combos${antiSynergies.length > 0 ? ` · ${antiSynergies.length} Warnings` : ''}">
              ${icon('layers', 11)}${combos.length}${antiSynergies.length > 0 ? `<span class="ico-warn">⚠${antiSynergies.length}</span>` : ''}
            </button>`
          : ''
      }
      <button class="ico-pill ${meta.idleEfficiency >= 80 ? 'green' : 'amber'}" data-open-modal="idleEfficiency" title="Idle Efficiency ${meta.idleEfficiency}%">
        ${icon('gauge', 11)}${meta.idleEfficiency}%
      </button>
      <button class="ico-pill ${pulse.tone}" data-info-pill="worldPulse" title="World Pulse: ${escHtml(pulse.title)} (${escHtml(pulse.zone)})">
        ${icon('pulse', 11)}<span class="ico-sub">PULSE</span>
      </button>
    </div>
  `;

  return `
    <div class="stack" style="gap:3px">
      <div class="rundown-grid">
        ${cell('dps', isBossCtx ? 'Boss DPS' : 'Eff. DPS', fmtNum(effDps), stats.confirmedTick ? null : stats.baseDps, effDps, undefined, undefined, '#ffa826', undefined, 'stat-pop')}
        ${cell('dmgPerTick', stats.confirmedTick ? 'Last Dmg' : 'Dmg/Tick', fmtNum(effTickDmg), stats.confirmedTick ? null : stats.baseDmgPerTick, effTickDmg, undefined, undefined, '#ffc43d', undefined, 'stat-pop')}
        ${cell('critChance', 'Crit %', `${stats.critChance}%`, stats.baseCritChance, stats.critChance)}
        ${cell('critMult', 'Crit Mult', `${stats.critMult.toFixed(2)}x`, Math.round(stats.baseCritMult * 100), Math.round(stats.critMult * 100))}
      </div>
      <div class="rundown-grid">
        ${cell('maxHp', 'HP', hpVal, null, stats.maxHp, hpPct, hpPct < 35 ? 'var(--red)' : 'var(--green)', hpPct < 35 ? '#ff6675' : '#6be86b', undefined, 'stat-pop stat-pop-hp')}
        ${cell('maxShield', 'Shield', shVal, null, stats.maxShield, shPct, 'var(--cyan)', '#5ce6f7', undefined, 'stat-pop stat-pop-shield')}
        ${cell('mitigation', 'Mitigation', `${stats.mitigationPct}%`, stats.confirmedTick ? null : stats.baseMitigationPct, stats.mitigationPct)}
        ${cell('shieldBreak', 'Shield Break', escHtml(stats.shieldBreakLabel), null, 0, undefined, undefined, stats.shieldBreakLabel === 'Broken' ? 'var(--red)' : undefined)}
      </div>
      ${telemetryBar}
    </div>
  `;
}

function renderModeWorkspace(
  state: GameState,
  stats: ComputedStats,
  viewMode: ActivityMode,
  ui: HomeUiState,
  meta: HomeComputedMeta,
  skillName: string,
  skillSelected: boolean,
  skillDesc: string,
): string {
  const riskControls = () => `
    <div class="seg-bar risk-options" role="group" aria-label="Risk level">
      ${RISK_SETTINGS.map((r) => `<button class="seg-btn ${state.run.riskSetting === r.id ? 'active' : ''}" data-set-risk="${r.id}" aria-pressed="${state.run.riskSetting === r.id}" title="${r.desc}">${r.label}</button>`).join('')}
    </div>
    <div class="risk-readout">${escHtml(RISK_SETTINGS.find(r => r.id === state.run.riskSetting)?.desc ?? '')}</div>
  `;
  const skillReady = state.run.actionSkillCharge >= 100;
  const skillArmed = Boolean(state.run.actionSkillArmed) && skillReady;
  const skillControls = `
    <div class="row skill-controls">
      <button class="btn skill-btn btn-xs ${skillReady ? 'ready' : ''} ${skillArmed ? 'btn-amber' : ''}" data-trigger-skill="1" title="${escHtml(skillDesc)}">
        <span class="skill-fill" style="width:${state.run.actionSkillCharge}%"></span>
        <span style="position:relative;z-index:1">${icon('bolt', 10)} ${!skillSelected ? 'No Skill' : skillArmed ? `ARMED · ${skillName}` : skillReady ? skillName : `${Math.floor(state.run.actionSkillCharge)}%`}</span>
      </button>
      <button class="btn btn-xs ${state.run.actionSkillAutoFire ? 'btn-cyan' : ''}" data-toggle-autofire="1" aria-pressed="${state.run.actionSkillAutoFire}" title="Auto-fire Action Skill at 100% charge">
        Auto: ${state.run.actionSkillAutoFire ? 'ON' : 'OFF'}
      </button>
    </div>
  `;

  if (viewMode === 'roam') {
    const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
    const subZones = getAreaSubZones(area.id);
    const activeSz = SHIFTING_SUBZONES.find((z) => z.id === state.run.activeSubZoneId) ?? subZones[0];
    const discCount = subZones.filter((z) => state.run.discoveredSubZones.includes(z.id)).length;
    const bias = MANUFACTURERS[area.manufacturerBias].name;
    const cov = state.run.roamCoverage;
    const covQty = cov ? (state.stacks.find((s) => s.id === cov.stackId)?.qty ?? 0) : 0;

    const enc = state.run.activeEncounter;
    const encounterHtml = enc
      ? `
        <div class="panel-hi stack" style="border-color:var(--amber);background:rgba(255,160,31,0.09);gap:4px">
          <div class="row-between">
            <strong style="font-size:11.5px;color:var(--amber)">${escHtml(enc.title)}</strong>
            <div class="row" style="gap:3px">
              <span class="tag amber">${escHtml(enc.tag)}</span>
              <button class="btn btn-xs" style="padding:1px 5px" data-dismiss-encounter="1" title="Pass" aria-label="Pass">${icon('close', 12)}</button>
            </div>
          </div>
          <div style="font-size:11px;color:var(--text-dim)">${escHtml(enc.body)}</div>
          <div class="row wrap" style="gap:4px">
            ${enc.choices
              .map((c) => {
                const cls = c.tone === 'primary' ? 'btn-primary' : c.tone === 'cyan' ? 'btn-cyan' : c.tone === 'danger' ? 'btn-danger' : '';
                return `<button class="btn btn-xs ${cls}" data-enc-choice="${c.id}" title="${escHtml(c.hint)}" style="flex:1">${escHtml(c.label)}</button>`;
              })
              .join('')}
          </div>
        </div>
      `
      : '';

    const autoCount = countActiveAutomations(state);
    const _pop = getSectorPopulation(area.id);
    const _king = SECTOR_KINGS[area.id] ?? SECTOR_KINGS.dustwaste_frontier;
    const secPct = getSectorPercentile(area.id, stats.dps);
    const mutCount = (state.run.activeMutators ?? []).length;

    return `
      ${
        !state.run.killedSinceLastDeath
          ? `
        <div class="panel-hi row-between" style="border-color:var(--red);background:rgba(255,85,102,0.12)">
          <span style="font-size:11px;color:var(--red);font-weight:700">${icon('alert', 12, 'var(--red)')} Paused until next kill</span>
          <span style="font-size:11px;color:var(--text-dim)">No kill since death</span>
        </div>
      `
          : ''
      }
      ${encounterHtml}

      <div class="panel stack sector">
        <div class="section-head">
          <span class="section-title" style="color:var(--amber)">
            ${icon('roam', 25)}
            <span class="run-dot ${state.run.killedSinceLastDeath ? '' : 'paused'}" title="Kill-since-death status"></span>
            ${escHtml(area.name)} Lv.${area.level}
            ${area.hotDay ? `<span class="hot-flame" title="Hot Area (+25%)">${icon('flame', 12, 'var(--amber)')}</span>` : ''}
          </span>
          <div class="row" style="gap:3px">
            <button class="btn btn-xs ${autoCount > 0 ? 'btn-green' : ''}" data-open-modal="automation" aria-label="Idle automation rules" title="Idle Automation Rules">${icon('wrench', 13)}${autoCount > 0 ? ` ${autoCount}` : ''}</button>
            <button class="btn btn-xs" data-open-modal="areaPicker">Areas</button>
            <button class="btn btn-xs" data-open-modal="switchAction">Switch</button>
          </div>
        </div>
        <div class="ico-strip" data-scroll-key="home-roam-meta">
          <button class="ico-pill ${secPct.topPct <= 25 ? 'gold' : secPct.topPct <= 50 ? 'green' : 'amber'}" data-open-stat="dps" title="You vs. Sector Avg: ${fmtNum(stats.dps)} DPS vs ${fmtNum(secPct.avgDps)} avg in ${escHtml(area.name)}">
            ${icon('trophy', 10, secPct.topPct <= 25 ? 'var(--r-legendary)' : 'var(--green)')}Top ${secPct.topPct}%<span class="ico-sub">·${escHtml(secPct.areaShort.split(' ')[0])}</span>
          </button>
          ${
            FEATURE_FLAGS.sectorMutatorsAndEncounters
              ? `<button class="ico-pill cyan" data-info-pill="sectorIntel" title="Sub-Zone: ${escHtml(activeSz.name)} (${escHtml(activeSz.bonusLabel)}) · ${discCount}/${subZones.length} discovered">
                  ${icon('target', 10, 'var(--cyan)')}${state.run.subZoneProgress}%
                </button>`
              : ''
          }
          ${
            FEATURE_FLAGS.sectorMutatorsAndEncounters && mutCount > 0
              ? `<button class="ico-pill amber" data-info-pill="sectorIntel" title="${mutCount} Active Sector Mutator${mutCount > 1 ? 's' : ''} — Tap for details">
                  ${icon('spark', 10, 'var(--amber)')}${mutCount}
                </button>`
              : ''
          }
          <button class="ico-pill" data-info-pill="sectorIntel" title="XP ${area.xpMult}x · Bias: ${bias} · Danger: ${area.danger}">
            ${icon('info', 10, 'var(--text-dim)')}${area.xpMult}x
          </button>
          <button class="ico-pill" data-open-modal="elementCheatSheet" title="Sector Weakness: ${ELEMENT_LABELS[area.weakness]} — Tap for Elemental Matchups">
            ${elementPill(area.weakness)}
          </button>
          ${FEATURE_FLAGS.sectorMutatorsAndEncounters ? `<button class="ico-pill" data-reroll-mutator="1" title="Shift sector weather">↻</button>` : ''}
        </div>
        <div class="rundown-grid">
          <div class="stat-cell"><div class="k">Credits</div><div class="v">${fmtNum(area.baseCreditsPerHr)}/h</div></div>
          <div class="stat-cell"><div class="k">Scrap</div><div class="v">${fmtNum(area.baseScrapPerHr)}/h</div></div>
          <div class="stat-cell"><div class="k">Gear</div><div class="v">${area.baseGearPerHr}/h</div></div>
          <button class="stat-cell stat-btn" data-open-stat="killSpeed" title="Tap for Kill Speed, Overkill, Execute, Ambush & Pack breakdown">
            <div class="k">Kills/Tick</div>
            <div class="v" style="color:${stats.liveKillsPerTick >= 1.2 ? 'var(--amber)' : 'var(--cyan)'}">${stats.liveKillsPerTick.toFixed(2)}/t</div>
          </button>
        </div>
        <button class="row-between sector-effects" data-open-stat="killSpeed" style="width:100%;text-align:left;cursor:pointer;font-family:var(--font-mono);font-size:11px;color:var(--text-dim);background:var(--panel-lo);border:1px solid var(--border);padding:4px 7px;border-radius:3px" title="Tap for Encounter Speed & Kill Frequency breakdown">
          <span>Spill <strong style="color:var(--amber)">${stats.overkillSpilloverPct}%</strong> · Exec <strong style="color:var(--red)">${stats.executeThresholdPct}%</strong> · Amb <strong style="color:var(--cyan)">${stats.ambushChancePct}%</strong></span>
          <span style="color:${stats.isAoeWeapon ? 'var(--green)' : 'var(--text-muted)'}">${stats.isAoeWeapon ? 'AoE' : 'Single'} · Pack ${stats.packSpawnChancePct}%</span>
        </button>
        <div class="row-between sector-sync" style="font-family:var(--font-mono);font-size:11px;color:var(--cyan);background:var(--panel-lo);border:1px solid var(--border);padding:4px 7px;border-radius:3px">
          <span>${state.run.running && state.run.activeMode === 'roam' ? state.run.syncStalled ? 'Rewards paused · Retrying' : `${meta.tickIntervalSec}s combat tick` : 'Paused'} · ${fmtTimestamp(state.run.lastTickSyncedAt)}</span>
          <span>${cov ? `${cov.name.split(' ')[0]} ${fmtTime(cov.remainingSec)} (x${covQty})` : `Away ${stats.offlineCapHours}h`}</span>
        </div>
        ${
          state.run.running && state.run.activeMode === 'roam'
            ? `<div class="row controls-row">${skillControls}<button class="btn btn-xs btn-cache-cta ${state.wallet.cacheKeys > 0 ? 'has-keys' : ''}" data-open-modal="crackCache" title="Crack CyberCache Vault (${state.wallet.cacheKeys} Keys)">${icon('key', 11, state.wallet.cacheKeys > 0 ? 'var(--r-legendary)' : 'var(--cyan)')} Cache (${state.wallet.cacheKeys})</button><button class="btn btn-xs" data-open-modal="contracts">Orders</button></div>`
            : ''
        }
      </div>

      <div class="panel stack loot-feed">
        <div class="section-head">
          <span class="section-title">Loot Feed (${state.recentDrops.length})</span>
          <div class="row" style="gap:4px">
            <button class="btn btn-xs ${state.run.autoEquipUpgrades ? 'btn-green' : ''}" data-toggle-autoequip="1" title="Auto-equip higher-PWR same-type weapons while roaming">
              Auto-Eq ${state.run.autoEquipUpgrades ? 'ON' : 'OFF'}
            </button>
            <button class="btn btn-xs" data-open-modal="activityLog">Log</button>
          </div>
        </div>
        ${
          state.recentDrops.length === 0
            ? '<div style="color:var(--text-muted);font-size:12px">Roam for gear, materials and XP.</div>'
            : state.recentDrops
                .slice(0, 4)
                .map((it) => {
                  const sKey = `salv_feed_${it.id}`;
                  const armed = confirmGate.isArmed(sKey);
                  return `
                    <div class="stack loot-drop">
                      ${renderCompactItemRow(it)}
                      <div class="row" style="justify-content:flex-end;gap:4px">
                        <button class="btn btn-xs btn-primary" data-equip-item="${it.id}">Equip</button>
                        <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-salvage-feed="${it.id}" ${it.locked ? 'disabled' : ''}>
                          ${armed ? 'Confirm?' : `Salvage (+${it.salvageScrap})`}
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;
  }

  if (viewMode === 'boss') {
    const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];
    const inFight = state.run.bossFightActive && state.run.running && state.run.activeMode === 'boss';
    const firstCleared = state.run.bossFirstClearedIds.includes(boss.id);
    const fails = state.run.bossFailures[boss.id] ?? 0;
    const pityPct = Math.min(30, fails * 3);
    const attemptsToday = state.run.bossAttemptsToday.counts[boss.id] ?? 0;
    const rematchMult = firstCleared ? bossFeeMultiplier(attemptsToday) : FIRST_CLEAR_FEE_FRACTION;

    if (inFight) {
      const hpPct = hpPercent(state.run.enemyHp, state.run.enemyMaxHp);
      return `
        <div class="panel stack boss-live" style="border-color:var(--red)">
          <div class="section-head">
            <span class="section-title" style="color:var(--red)">${icon('boss', 25)} Boss #${boss.order}/${BOSSES.length}</span>
            <div class="row">${skillControls}<button class="btn btn-xs btn-danger" data-leave-boss="1">Leave</button></div>
          </div>
          <div class="row-between">
            <strong style="color:var(--red);font-size:13px">${escHtml(boss.name)} Lv.${boss.level}</strong>
            <span id="boss-hp" style="font-family:var(--font-mono);font-size:11px">${fmtNum(state.run.enemyHp)} / ${fmtNum(state.run.enemyMaxHp)}</span>
          </div>
          <div class="mini-bar" style="height:6px"><div id="boss-hp-fill" class="mini-bar-fill" style="width:${hpPct}%;background:var(--red)"></div></div>
          <div style="font-size:11px;color:var(--text-dim)">
            ${boss.mechanics.map((m) => `<div>• ${escHtml(m)}</div>`).join('')}
          </div>
        </div>
      `;
    }
    const bossRival = getBossRivalBenchmark(boss.id);
    const wb = meta.sharedSnapshot.worldBoss;
    const wbPct = Math.max(0, Math.min(100, Math.round((wb.hpRemaining / Math.max(1, wb.hpMax)) * 100)));
    const wbCap = state.worldBoss?.dailyAttemptCap ?? 10;
    const wbAttemptsLeft = Math.max(0, wbCap - (state.worldBoss?.attemptsUsedToday ?? 0));
    return `
      <div class="panel-hi stack raid" style="border-color:var(--red);background:linear-gradient(135deg, rgba(255,85,102,0.12), var(--panel-hi));gap:4px">
        <div class="row-between" style="gap:6px">
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:11.5px;color:var(--red);overflow-wrap:anywhere">
              ${icon('skull', 11, 'var(--red)')} T${state.worldBoss?.currentTier ?? 1} ${escHtml(wb.bossName.replace(/\s*\[.*\]/, ''))} · ${wbPct}%
            </div>
          </div>
          <button class="btn btn-xs btn-primary" data-open-modal="worldBoss" style="flex-shrink:0">Raid (${wbAttemptsLeft}/${wbCap})</button>
        </div>
        <div class="mini-bar" style="height:4px;margin:0"><div class="mini-bar-fill" style="width:${wbPct}%;background:var(--red)"></div></div>
      </div>

      <div class="panel stack">
        <div class="section-head">
          <span class="section-title">${icon('boss', 25)} Boss #${boss.order}/${BOSSES.length}</span>
          <div class="row">
            <button class="icon-btn" data-open-modal="elementCheatSheet" title="Elemental Matchups" aria-label="Elemental matchups">${icon('book', 16)}</button>
            <button class="btn btn-xs btn-cyan" data-open-modal="bossSelector">All ${BOSSES.length}</button>
            <button class="btn btn-xs" data-open-modal="switchAction">Switch</button>
          </div>
        </div>
        <div class="row-between boss-target">
          <div>
            <div class="target-name">${escHtml(boss.name)} <span style="color:var(--text-muted)">Lv.${boss.level}</span></div>
            <div style="font-size:11px;color:var(--text-dim)">HP ${fmtNum(boss.hp)} · +${fmtNum(boss.rewardCr)} Cr · +${fmtNum(boss.rewardXp)} XP</div>
          </div>
          <div class="row" style="gap:3px">
            <span class="tag green">Weak · ${ELEMENT_LABELS[boss.weakness]}</span>
            <span class="tag red">Resists · ${boss.resistance ? ELEMENT_LABELS[boss.resistance] : 'None'}</span>
          </div>
        </div>
        <div class="rival-bench-bar">
          <span>${icon('target', 10, 'var(--amber)')} Rival ${handleLink(bossRival.handle)}: <strong style="color:var(--amber)">${bossRival.clearSec}s clear</strong></span>
          <span style="color:var(--text-muted)">Intel Only</span>
        </div>
        <div class="ico-strip">
          <span class="ico-pill ${pityPct > 0 ? 'amber' : ''}" title="Pity Bonus (+3% per fail, +30% cap)">${icon('flame', 10)}+${pityPct}%</span>
          <span class="ico-pill ${rematchMult >= 4 ? 'red' : ''}" title="${firstCleared ? `Same-Day Rematch ×${rematchMult} Fee` : 'First Clear 50% Fee Discount'}">${firstCleared ? `×${rematchMult}` : '50% 1st'}</span>
          <span class="ico-pill gold" title="Dedicated Drop: ${escHtml(boss.signatureDrop)} (${BOSS_DROP_RATES.dedicatedLegendaryPct.toFixed(0)}%)">${icon('trophy', 10, 'var(--r-legendary)')}${BOSS_DROP_RATES.dedicatedLegendaryPct.toFixed(0)}%</span>
        </div>
        ${riskControls()}
        <details class="collapse-panel boss-intel">
          <summary>Intel &amp; Dedicated Drop</summary>
          <div class="collapse-body" style="font-size:11px;color:var(--text-dim)">
            ${boss.mechanics.map((m) => `<div>• ${escHtml(m)}</div>`).join('')}
            <div style="color:var(--r-legendary)">Drop: ${escHtml(boss.signatureDrop)} (${BOSS_DROP_RATES.dedicatedLegendaryPct.toFixed(0)}% dedicated roll)</div>
          </div>
        </details>
        <div class="row">
          <button class="btn btn-primary btn-sm" data-start-mode="boss" style="flex:1">Challenge (-${fmtNum(meta.bossEntryFee)} Cr)</button>
          <button class="btn btn-sm" data-open-belt-ledger="pre">Belt</button>
        </div>
      </div>
    `;
  }

  if (viewMode === 'endless') {
    const items = state.run.endlessEscrowItems;
    const isActive = state.run.running && state.run.activeMode === 'endless';
    const nextBossDepth = Math.ceil(Math.max(1, state.run.endlessDepth) / 5) * 5;
    const nextBossMult = (1 + (nextBossDepth - 1) * 0.04).toFixed(2);
    const deathCr = Math.round(state.run.endlessEscrowCr * 0.5);
    const bankCr = Math.round(state.run.endlessEscrowCr);
    const endlessRival = getEndlessRivalBenchmark(Math.max(state.lifetime.bestEndlessDepth, state.run.endlessDepth));

    return `
      <div class="panel stack">
        <div class="section-head">
          <span class="section-title">${icon('endless', 25)} Endless · D-250</span>
          <div class="row">${isActive ? skillControls : ''}<button class="btn btn-xs" data-open-modal="switchAction">Switch</button></div>
        </div>
        <div class="rival-bench-bar">
          <span>${icon('target', 10, 'var(--amber)')} Rival ${handleLink(endlessRival.handle)}: <strong style="color:var(--amber)">Depth ${endlessRival.depth}</strong></span>
          <span style="color:${endlessRival.beaten ? 'var(--green)' : 'var(--cyan)'}">${endlessRival.beaten ? 'Beaten' : `Best: D-${state.lifetime.bestEndlessDepth}`}</span>
        </div>
        <div class="rundown-grid">
          <div class="stat-cell"><div class="k">Depth</div><div class="v" style="color:var(--amber)">D-${state.run.endlessDepth}</div></div>
          <div class="stat-cell"><div class="k">Boss D-${nextBossDepth}</div><div class="v" style="color:var(--cyan)">×${nextBossMult}</div></div>
          <div class="stat-cell"><div class="k">Escrow Cr</div><div class="v" style="color:var(--r-legendary)">${fmtNum(bankCr)}</div></div>
          <div class="stat-cell"><div class="k">Escrow Sc</div><div class="v">${fmtNum(state.run.endlessEscrowScrap)}</div></div>
        </div>
        <div class="panel-hi row-between" style="border-color:var(--border-hi);gap:5px">
          <span style="font-size:11px;color:var(--text-dim)">
            Scaling: +6% HP / +3% DPS / +4% reward per depth · Milestone gear every 5 depths
          </span>
          <span class="tag cyan">Intel Only</span>
        </div>
        ${riskControls()}
        <div class="panel-hi stack escrow-outcomes">
          <div class="payout loss">On death · 50% <strong>${fmtNum(deathCr)} Cr</strong></div>
          <div class="payout bank">Bank now · 100% <strong>${fmtNum(bankCr)} Cr</strong></div>
          <div style="font-size:11px;color:var(--text-dim)">
            D-${nextBossDepth}: Epic+ (${ENDLESS_DROP_RATES.bossWaveBaseLegendaryPct.toFixed(1)}% Leg) · Best: D-${state.lifetime.bestEndlessDepth}
          </div>
        </div>
        <div class="section-title" style="margin-top:2px">Escrow (${items.length})</div>
        ${
          items.length === 0
            ? '<div style="font-size:11px;color:var(--text-muted)">Clear waves to build Escrow (+4%/depth).</div>'
            : `<div class="stack" style="gap:3px">${items.slice(0, 4).map((it) => renderCompactItemRow(it)).join('')}</div>`
        }
        <div class="row">
          ${!isActive ? `<button class="btn btn-primary btn-sm" data-start-mode="endless" style="flex:1">Enter (-${fmtNum(meta.endlessEntryFee)} Cr)</button>` : ''}
          <button class="btn btn-green btn-sm" data-bank-endless="1" style="flex:1" ${!isActive && bankCr === 0 && items.length === 0 ? 'disabled' : ''}>
            Bank 100% (+${fmtNum(bankCr)})
          </button>
        </div>
      </div>
    `;
  }

  if (viewMode === 'extract') {
    const site = EXTRACT_SITES.find((s) => s.id === state.run.extractSiteId) ?? EXTRACT_SITES[0];
    const rawFactor = stats.power / Math.max(1, site.gearFactorReq);
    const gearFactor = Math.max(0.4, rawFactor);
    const siteMastery = state.areaMastery[site.id]?.rank ?? 0;
    const curSec = state.run.running && state.run.activeMode === 'extract' ? state.run.extractPassSec : state.run.extractSavedProgress;
    const pct = Math.min(100, Math.round((curSec / Math.max(1, site.passSec)) * 100));
    const hasSaved = !state.run.running && state.run.extractSavedProgress > 0;
    return `
      <div class="panel stack">
        <div class="section-head">
          <span class="section-title">${icon('extract', 25)} Extract · ${fmtTime(site.passSec)}</span>
          <div class="row" style="gap:3px">
            <button class="ico-pill ${meta.idleEfficiency >= 80 ? 'green' : 'amber'}" data-open-modal="idleEfficiency" title="Idle Efficiency">${icon('gauge', 10)}${meta.idleEfficiency}%</button>
            <span class="ico-pill ${rawFactor < 0.8 ? 'red' : 'cyan'}" title="Gear Factor ×${gearFactor.toFixed(2)} · Mastery Rk.${siteMastery}">×${gearFactor.toFixed(2)} · Rk.${siteMastery}</span>
          </div>
        </div>
        ${
          state.account.isGuest
            ? `<div class="panel-hi row-between" style="border-color:var(--cyan)"><span style="font-size:11px;color:var(--cyan)">${icon('lock', 11)} Link handle for Extraction</span><button class="btn btn-xs btn-cyan" data-open-modal="authPrompt">Link</button></div>`
            : ''
        }
        <div class="pass-progress">
          <div class="row-between">
            <strong>${escHtml(site.name)}</strong>
            <span>${pct}%</span>
          </div>
          <div class="mini-bar" role="progressbar" aria-label="Extraction pass" aria-valuenow="${pct}">
            <div class="mini-bar-fill" style="width:${pct}%"></div>
          </div>
          <div class="row-between">
            <span>${fmtTime(site.passSec - curSec)} left</span>
            <span>Away ${stats.offlineCapHours}h · +20 Mast</span>
          </div>
        </div>
        <div class="grid-2">
          ${EXTRACT_SITES.map((s) => {
            const rk = state.areaMastery[s.id]?.rank ?? 0;
            return `
              <button class="site-choice" data-extract-site="${s.id}" aria-pressed="${s.id === site.id}">
                <strong>${escHtml(s.name)}</strong>
                <span>Lv.${s.level} · Rk.${rk}</span>
                ${s.id === site.id ? icon('check', 16) : ''}

              </button>
            `;
          }).join('')}
        </div>
        <div class="row">
          <button class="btn btn-sm ${state.run.extractMethod === 'surface' ? 'btn-cyan' : ''}" data-extract-method="surface" aria-pressed="${state.run.extractMethod === 'surface'}" style="flex:1">Surface (192/h)</button>
          <button class="btn btn-sm ${state.run.extractMethod === 'deep' ? 'btn-danger' : ''}" data-extract-method="deep" aria-pressed="${state.run.extractMethod === 'deep'}" style="flex:1">Deep 1.5x (Rk.5+)</button>
        </div>
        <div style="font-size:11px;color:${state.run.extractMethod === 'deep' ? 'var(--amber)' : 'var(--text-dim)'}">
          ${escHtml(state.run.extractMethod === 'deep' ? site.deepWarning : site.essenceYield)}
        </div>
        <div class="row">
          ${!(state.run.running && state.run.activeMode === 'extract') ? `<button class="btn btn-primary btn-sm" data-start-mode="extract" style="flex:1">Start Extract</button>` : ''}
          ${hasSaved ? `<button class="btn btn-cyan btn-sm" data-resume-extract="1">Resume</button><button class="btn btn-danger btn-xs" data-abandon-extract="1">Abandon</button>` : ''}
          <button class="btn btn-sm" data-open-modal="switchAction">Switch</button>
        </div>
      </div>
    `;
  }

  // CRAFT WORKSPACE (90 recipes, 0.775x roaming XP, Wide 3/15 bench when Bank > 0)
  const craftJobs = state.craft.jobs.filter((j) => j.kind === 'craft');
  const serviceJobs = state.craft.jobs.filter((j) => j.kind !== 'craft');
  const waitingJobs = state.craft.jobs.filter((j) => j.status !== 'ready');
  const waitingCraftJobs = craftJobs.filter((j) => j.status !== 'ready');
  const isWorkshopRunning = state.run.running && state.run.activeMode === 'craft';
  const activeJob = state.craft.jobs.find((j) => j.status === 'running');
  const isServiceActive = Boolean(isWorkshopRunning && activeJob && activeJob.kind !== 'craft');
  const isWide = state.craft.benchTimeBankSec > 0;
  // CrazyGames Basic phase: the rewarded +1h Bank button is not rendered.
  const hideRewardedAds = FEATURE_FLAGS.crazyGamesBasicPhase;
  const runLim = state.craft.benchRunningLimit ?? (isWide ? 3 : 1);
  const qLim = state.craft.benchQueueLimit ?? (isWide ? 15 : 5);
  const bankHrs = (state.craft.benchTimeBankSec / 3600).toFixed(1);
  const bankCapHrs = Math.round((state.craft.benchBankCapSec ?? 24 * 3600) / 3600);
  const scrapFor = (r: (typeof CRAFT_RECIPES)[number]) =>
    typeof state.craft.recipeScrapCosts?.[r.id] === 'number' ? state.craft.recipeScrapCosts[r.id]! : r.scrapCost;
  const favIds = state.craft.favoriteRecipeIds ?? [];
  const lastCraft = state.craft.lastCrafted ? CRAFT_RECIPES.find((x) => x.id === state.craft.lastCrafted!.recipeId) : null;

  let truthBanner = '';
  if (!isWorkshopRunning && waitingJobs.length > 0) {
    const why = state.run.running && state.run.activeMode ? `you're in ${state.run.activeMode.toUpperCase()}` : 'bench is stopped';
    truthBanner = `
      <div class="row-between" data-bench-truth="paused" style="background:rgba(255,160,31,0.1);border:1px solid var(--amber);border-radius:3px;padding:5px 7px;gap:6px">
        <span style="font-size:11px;color:var(--amber)">Bench Paused — ${why}. ${waitingJobs.length} job(s) waiting.</span>
        <button class="btn btn-primary btn-xs" data-work-bench-instead="1" style="flex-shrink:0">Work Bench</button>
      </div>
    `;
  } else if (isServiceActive && activeJob) {
    truthBanner = `
      <div class="row-between" data-bench-truth="service" style="background:rgba(63,214,232,0.1);border:1px solid var(--cyan);border-radius:3px;padding:5px 7px;gap:6px">
        <span style="font-size:11px;color:var(--cyan)">Service Running — ${escHtml(activeJob.name)}.</span>
        ${waitingCraftJobs.length > 0 ? `<button class="btn btn-primary btn-xs" data-work-bench-instead="1" style="flex-shrink:0">Work Bench instead</button>` : ''}
      </div>
    `;
  } else if (isWorkshopRunning && activeJob) {
    truthBanner = `
      <div class="row-between" data-bench-truth="running" style="background:rgba(95,217,95,0.1);border:1px solid var(--green);border-radius:3px;padding:5px 7px;gap:6px">
        <span style="font-size:11px;color:var(--green)">Bench Running — Forging ${escHtml(activeJob.name)} (${activeJob.unitsDone}/${activeJob.unitsTotal}).</span>
        <button class="btn btn-xs" data-start-mode="roam" style="flex-shrink:0" title="Switch back to Roaming (pauses bench)">Roam</button>
      </div>
    `;
  }

  const headerStatus = isWorkshopRunning
    ? isServiceActive
      ? { cls: 'cyan', label: 'SERVICE' }
      : waitingJobs.length > 0
        ? { cls: 'green', label: 'RUNNING' }
        : { cls: 'cyan', label: 'IDLE' }
    : waitingJobs.length > 0
      ? { cls: 'amber', label: 'PAUSED' }
      : { cls: '', label: 'STANDBY' };

  const cats = ['All', 'Consumables', 'Vehicle', 'Refining', 'Frames', 'Relics', 'Batch', 'Standing', 'Cosmetics', 'Tint'];
  const getStackQty = (id: string) => state.stacks.find((s) => s.id === id)?.qty ?? 0;
  const essOwned = getStackQty('stk_essence');
  const initialRecipeCount = 35;
  const filteredRecipes = CRAFT_RECIPES.filter((r) => {
    if (!state.craft.showLegacyRecipes && ui.craftCategory !== 'Cosmetics' && r.category === 'Cosmetics') return false;
    if (ui.craftCategory !== 'All' && r.category !== ui.craftCategory) return false;
    if (ui.craftSearch && !r.name.toLowerCase().includes(ui.craftSearch.toLowerCase())) return false;
    if (ui.craftOnlyCraftable) {
      const matOk = !r.materialReq || getStackQty(r.materialReq.stackId) >= r.materialReq.qty * ui.craftQty;
      const okCost =
        state.account.level >= r.unlockLevel &&
        state.wallet.scrap >= scrapFor(r) * ui.craftQty &&
        state.wallet.credits >= r.crCost * ui.craftQty &&
        essOwned >= (r.essenceCost ?? 0) * ui.craftQty &&
        matOk;
      if (!okCost) return false;
    }
    return true;
  }).sort((a, b) => {
    const aFav = favIds.includes(a.id) ? 1 : 0;
    const bFav = favIds.includes(b.id) ? 1 : 0;
    return bFav - aFav;
  });

  // Skill gating at the action instant: Overclock fires only when Chef reports full Fixer charge (100%).
  const ocReady = state.craft.fixerOverclockPct >= 100;
  const readyCount = state.craft.jobs.filter((j) => j.status === 'ready').length;

  return `
    <div class="panel stack" style="gap:7px">
      <div class="craft-bench-header stack" style="gap:5px">
        <div class="row-between wrap" style="gap:4px">
          <div>
            <div class="section-title" style="display:flex;align-items:center;gap:5px">
              ${icon('craft', 25)} Workshop Bench
              <span class="tag ${isWide ? 'cyan' : ''}" style="font-size:11px">${isWide ? `Wide ${runLim}+${qLim}` : `Std ${runLim}+${qLim}`}</span>
              <span class="tag ${headerStatus.cls}" style="font-size:11px">${headerStatus.label}</span>
            </div>
            <div style="font-size:11px;color:var(--text-dim);margin-top:2px">
              XP: 0.775x Roam (~${meta.craftXpPerUnit} XP/u) · Banked: <strong style="color:var(--cyan)">${bankHrs}h / ${bankCapHrs}h</strong>
            </div>
          </div>
          <div class="row" style="gap:3px">
            ${hideRewardedAds ? '' : `<button class="btn btn-xs btn-cyan" data-bank-ad-bench="1" title="Optional rewarded ad: +1h Bench Bank (${bankCapHrs}h cap)">${icon('video', 11)} Watch Video Ad: +1h Bank</button>`}
            <button class="btn btn-xs ${ocReady ? 'btn-cyan' : ''}" data-trigger-overclock="1" ${ocReady ? '' : 'disabled'} title="Fixer Overclock (100% charge): instantly completes the in-progress unit on active benches">
              ${ocReady ? 'Overclock' : `OC ${Math.floor(state.craft.fixerOverclockPct)}%`}
            </button>
          </div>
        </div>
      </div>

      <div class="stack" style="gap:3px">
        <div class="row-between">
          <span class="section-title">Upgrade Materials Pantry</span>
          <button class="btn btn-xs" data-craft-cat="Refining" style="font-size:11px;padding:2px 6px">Refine Materials</button>
        </div>
        <div class="craft-pantry-grid">
          <button class="craft-mat-chip" style="--mat-accent:var(--amber)" data-craft-cat="Refining" title="Raw Scrap — looted from Roam, Salvage & Bosses">
            <span class="m-name">Scrap</span>
            <span class="m-qty">${fmtNum(state.wallet.scrap)}</span>
          </button>
          ${UPGRADE_MATERIALS.map((m) => {
            const qty = getStackQty(m.id);
            return `
              <button class="craft-mat-chip" style="--mat-accent:${m.accent}" data-inspect-recipe="${m.recipeId}" title="${escHtml(m.name)} — ${escHtml(m.sourceHint)}">
                <span class="m-name">${escHtml(m.shortName)}</span>
                <span class="m-qty">${fmtNum(qty)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      ${truthBanner}
      ${readyCount > 0 ? `<button class="btn btn-green btn-sm" data-claim-craft="1">${icon('check', 12, '#0c1a0c')} Claim ${readyCount} Ready Bench Output${readyCount > 1 ? 's' : ''}</button>` : ''}

      <div class="row-between" style="margin-top:2px">
        <span class="section-title">Crafting Queue (${craftJobs.length})</span>
        <div class="row" style="gap:4px">
          ${craftJobs.length > 0 ? `<span class="tag cyan">Batch ETA: ${fmtTime(meta.craftQueueEtaSec)}</span>` : ''}
          ${lastCraft ? `<button class="btn btn-xs btn-primary" data-repeat-craft="1" title="Repeat last craft">Repeat ${escHtml(lastCraft.name.split(' ')[0])} x${state.craft.lastCrafted!.units}</button>` : ''}
        </div>
      </div>
      <div class="stack" style="gap:5px">
        ${
          craftJobs.length === 0
            ? `<div class="craft-job-card is-paused" style="align-items:center;text-align:center;padding:10px"><span style="font-size:11px;color:var(--text-muted)">Bench idle — queue blueprints below to start forging.</span></div>`
            : craftJobs
                .map((j, idx) => {
                  const cKey = `cancel_job_${j.id}`;
                  const armed = confirmGate.isArmed(cKey);
                  const totalSec = Math.max(1, j.unitsTotal * j.secPerUnit);
                  const doneSec = j.status === 'ready' ? totalSec : Math.min(totalSec, j.unitsDone * j.secPerUnit + j.elapsedSec);
                  const overallPct = Math.min(100, Math.round((doneSec / totalSec) * 100));
                  const remSec = Math.max(0, Math.ceil(totalSec - doneSec));
                  const statusCls = j.status === 'ready' ? 'is-ready' : j.status === 'running' ? 'is-running' : j.status === 'paused' ? 'is-paused' : '';
                  const statusBadge =
                    j.status === 'ready'
                      ? '<span class="tag green">READY</span>'
                      : j.status === 'running'
                        ? `<span class="tag amber">FORGING · ${overallPct}%</span>`
                        : j.status === 'paused'
                          ? `<span class="tag">PAUSED #${idx + 1}</span>`
                          : `<span class="tag cyan">QUEUED #${idx + 1}</span>`;
                  return `
                    <div class="craft-job-card ${statusCls}">
                      <div class="row-between" style="gap:6px">
                        <div class="job-description">
                          <div class="row wrap" style="gap:4px">
                            <span style="font-weight:700;font-size:11.5px">${escHtml(j.name)}</span>
                            ${statusBadge}
                          </div>
                          <div style="font-size:11px;color:var(--text-dim);margin-top:1px">
                            Unit <strong style="color:var(--text)">${j.unitsDone}/${j.unitsTotal}</strong> · ${j.secPerUnit}s/u${j.status !== 'ready' ? ` · ~${fmtTime(remSec)} left` : ' · Ready to claim'}
                          </div>
                        </div>
                        <div class="row" style="gap:2px;flex-shrink:0">
                          <button class="btn btn-xs" data-move-job="${j.id}:-1" ${idx === 0 || j.status === 'ready' ? 'disabled' : ''} title="Move up" aria-label="Move job up">${icon('disclosure', 12)}</button>
                          <button class="btn btn-xs" data-move-job="${j.id}:1" ${idx === craftJobs.length - 1 || j.status === 'ready' ? 'disabled' : ''} title="Move down" aria-label="Move job down">${icon('disclosure', 12)}</button>
                          <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-cancel-job="${j.id}" title="Cancel & refund uncrafted units">${armed ? 'Refund?' : 'Cancel'}</button>
                        </div>
                      </div>
                      <div class="craft-progress-track">
                        <div class="craft-progress-fill" style="width:${overallPct}%"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>

      <div class="section-title" style="margin-top:2px;color:var(--cyan)">Repairs &amp; Service (${serviceJobs.length}/3)</div>
      ${
        serviceJobs.length === 0
          ? `<div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:5px 6px;border-radius:3px"><span style="font-size:11px;color:var(--text-muted)">No vehicle or shield service jobs queued.</span><button class="btn btn-xs btn-cyan" data-go-garage="1">Garage</button></div>`
          : serviceJobs
              .map((j) => {
                const cKey = `cancel_job_${j.id}`;
                const armed = confirmGate.isArmed(cKey);
                const pct = Math.min(100, Math.round((j.elapsedSec / Math.max(1, j.secPerUnit)) * 100));
                return `
                  <div class="panel-hi stack" style="gap:4px;border-color:var(--cyan)">
                    <div class="row-between">
                      <div>
                        <div style="font-weight:700;font-size:11.5px">${escHtml(j.name)} <span class="tag cyan">${j.kind === 'repair' ? 'Vehicle' : 'Shield Tech'}</span></div>
                        <div style="font-size:11px;color:var(--text-dim)">Kits/Cores: ${j.kitsApplied ?? 1} · ${escHtml(j.restoreLabel ?? 'Full')}</div>
                      </div>
                      <span style="font-family:var(--font-mono);font-size:11px">${pct}%</span>
                    </div>
                    <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--cyan)"></div></div>
                    <div class="row-between">
                      <button class="btn btn-xs btn-cyan" data-work-service="${j.id}">Work service</button>
                      <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-cancel-job="${j.id}">${armed ? 'Refund Kits?' : 'Cancel (Refund)'}</button>
                    </div>
                  </div>
                `;
              })
              .join('')
      }

      <div class="section-head" style="margin-top:4px">
        <span class="section-title">Blueprints (${filteredRecipes.length})</span>
        <div class="row" style="gap:3px">
          <button class="btn btn-xs ${state.craft.showLegacyRecipes ? 'btn-amber' : ''}" data-toggle-legacy="1" aria-pressed="${state.craft.showLegacyRecipes}" title="Toggle 26 retired cosmetic blueprints">Legacy (26)</button>
          ${[1, 3, 5, 10].map((q) => `<button class="btn btn-xs ${ui.craftQty === q ? 'btn-primary' : ''}" data-craft-qty="${q}" aria-pressed="${ui.craftQty === q}">x${q}</button>`).join('')}
        </div>
      </div>
      <div class="row">
        <input class="inp" aria-label="Search blueprints" placeholder="Search blueprints..." value="${escHtml(ui.craftSearch)}" data-craft-search="1" style="flex:1" />
        <label style="font-size:11px;color:var(--text-dim);display:inline-flex;align-items:center;gap:3px;white-space:nowrap">
          <input type="checkbox" data-craft-only="1" ${ui.craftOnlyCraftable ? 'checked' : ''} /> Craftable
        </label>
      </div>
      <div class="seg-bar" data-scroll-key="home-craft-cats">
        ${cats.map((c) => `<button class="seg-btn ${ui.craftCategory === c ? 'active' : ''}" data-craft-cat="${c}" aria-pressed="${ui.craftCategory === c}">${c}</button>`).join('')}
      </div>
      <div class="stack" data-scroll-key="home-craft-list" style="gap:4px">
        ${
          filteredRecipes.length === 0
            ? `<div class="panel-hi row-between"><span style="font-size:11px;color:var(--text-muted)">No blueprints match filters.</span><button class="btn btn-xs btn-primary" data-craft-cat="All" data-reset-filters="1">Show All</button></div>`
            : filteredRecipes
                .slice(0, ui.craftExpanded ? filteredRecipes.length : initialRecipeCount)
                .map((r) => {
                  const qty = ui.craftQty;
                  const locked = state.account.level < r.unlockLevel;
                  const scrapNeed = scrapFor(r) * qty;
                  const crNeed = r.crCost * qty;
                  const essNeed = (r.essenceCost ?? 0) * qty;
                  const matNeed = r.materialReq ? r.materialReq.qty * qty : 0;
                  const matOwned = r.materialReq ? getStackQty(r.materialReq.stackId) : 0;
                  const shortScrap = state.wallet.scrap < scrapNeed;
                  const shortCr = state.wallet.credits < crNeed;
                  const shortEss = essNeed > essOwned;
                  const shortMat = matNeed > matOwned;
                  const can = !locked && !shortScrap && !shortCr && !shortEss && !shortMat;
                  const isFav = favIds.includes(r.id);
                  return `
                    <div class="craft-recipe-card ${isFav ? 'is-fav' : ''} ${locked ? 'is-locked' : ''}">
                      <button class="icon-btn" data-fav-recipe="${r.id}" aria-pressed="${isFav}" aria-label="Pin ${escHtml(r.name)}" title="Pin blueprint">
                        ${icon('star', 16)}
                      </button>
                      <div style="min-width:0;cursor:pointer;flex:1" data-inspect-recipe="${r.id}">
                        <div class="row wrap" style="gap:4px">
                          <span class="recipe-name">${escHtml(r.name)}</span>
                          <span class="tag" style="font-size:11px">${r.category}</span>
                          <span style="font-size:11px;color:var(--text-muted)">${fmtTime(r.secPerUnit)}/u</span>
                          ${locked ? `<span class="tag red" style="font-size:11px">Lv.${r.unlockLevel}</span>` : ''}
                        </div>
                        <div class="row wrap" style="gap:3px;margin-top:3px">
                          ${scrapNeed > 0 ? `<span class="craft-cost-pill ${shortScrap ? 'short' : 'ok'}">${scrapNeed} Scrap</span>` : ''}
                          ${crNeed > 0 ? `<span class="craft-cost-pill ${shortCr ? 'short' : 'ok'}">${fmtNum(crNeed)} Cr</span>` : ''}
                          ${
                            r.materialReq
                              ? `<span class="craft-cost-pill ${shortMat ? 'short' : 'ok'}">${matOwned}/${matNeed} ${escHtml(r.materialReq.name)}</span>`
                              : ''
                          }
                          ${
                            essNeed > 0
                              ? `<span class="craft-cost-pill ${shortEss ? 'short' : 'ok'}">${essOwned}/${essNeed} Ess</span>`
                              : ''
                          }
                        </div>
                      </div>
                      <div class="row" style="gap:3px;flex-shrink:0">
                        <button class="btn btn-xs" data-inspect-recipe="${r.id}">Info</button>
                        <button class="btn btn-xs ${can ? 'btn-primary' : ''}" data-queue-recipe="${r.id}" ${can ? '' : 'disabled'}>Queue x${qty}</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>

      ${!ui.craftExpanded && filteredRecipes.length > initialRecipeCount
        ? `<button class="btn btn-sm" data-expand-recipes="1">Show ${filteredRecipes.length - initialRecipeCount} more blueprints</button>`
        : ''}

      ${
        state.craft.recentCompletions.length > 0
          ? `
        <div class="section-title" style="margin-top:2px">Recent Completions</div>
        <div class="row wrap" style="gap:4px">
          ${state.craft.recentCompletions.slice(0, 4).map((c) => `<span class="tag green">${escHtml(c)}</span>`).join('')}
        </div>
      `
          : ''
      }
    </div>
  `;
}

function renderQuickLaunchDeck(state: GameState, stats: ComputedStats, meta: HomeComputedMeta): string {
  // CrazyGames Basic phase: no Free Boost badges and no free-ad banner copy
  // (the vault banner still opens the modal for the Cache Key path).
  const hideRewardedAds = FEATURE_FLAGS.crazyGamesBasicPhase;
  const activeRes = RESEARCH_COURSES.find((c) => c.id === state.research.activeCourseId);
  const doneCourse = state.research.justCompletedCourseId ? RESEARCH_COURSES.find((c) => c.id === state.research.justCompletedCourseId) : null;
  const resPct = activeRes ? Math.min(100, Math.round((state.research.elapsedSec / activeRes.durationSec) * 100)) : 0;
  const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
  const h = state.hunters[state.activeHunterId];
  const spentPts = calcSkillPointsSpent(h.id, h.skillRanks);
  const pool = getHunterSkillPointPool(state.account.level).total;
  const unspentPts = Math.max(0, pool - spentPts);
  const readyDispatch = state.dispatch.filter((d) => d.status === 'ready').length;
  const openCraft = state.craft.jobs.length;
  const pulse = WORLD_PULSE_EVENTS[state.run.worldPulseIndex % WORLD_PULSE_EVENTS.length];
  const wb = meta.sharedSnapshot.worldBoss;
  const wbPct = Math.max(0, Math.min(100, Math.round((wb.hpRemaining / Math.max(1, wb.hpMax)) * 100)));

  return `
    ${
      doneCourse
        ? `
      <div class="panel-hi row-between" style="border-color:var(--green);background:rgba(95,217,95,0.1)">
        <div>
          <div style="font-size:11px;color:var(--green);font-weight:700">RESEARCH COMPLETE · +10 MASTERY XP/HR</div>
          <div style="font-size:12px;font-weight:700">${escHtml(doneCourse.name)} · ${escHtml(doneCourse.bonusText)}</div>
        </div>
        <button class="btn btn-xs" data-dismiss-research="1">Dismiss</button>
      </div>
    `
        : ''
    }

    <div class="panel stack">
      <button class="cache-home-banner ${state.wallet.cacheKeys > 0 ? 'has-keys' : ''}" data-open-modal="crackCache">
        <div class="row" style="gap:8px;min-width:0">
          <span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:4px;background:rgba(12,8,5,0.75);border:1px solid ${state.wallet.cacheKeys > 0 ? 'var(--r-legendary)' : 'var(--cyan)'};flex-shrink:0">
            ${icon('crate', 18, state.wallet.cacheKeys > 0 ? 'var(--r-legendary)' : 'var(--cyan)')}
          </span>
          <div style="min-width:0">
            <div style="font-size:12.5px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;color:${state.wallet.cacheKeys > 0 ? 'var(--r-legendary)' : 'var(--cyan)'}">
              Crack CyberCache Vault
            </div>
            <div style="font-size:11px;color:var(--text-dim);white-space:normal">
              ${state.wallet.cacheKeys > 0 ? `${state.wallet.cacheKeys} Key${state.wallet.cacheKeys > 1 ? 's' : ''} ready · Rare / Epic / Legendary Gear` : !hideRewardedAds && state.market.adCacheReadyAt <= Date.now() ? 'Free Cache Ready · Watch a Video Ad to Open' : 'Earn Keys from Bosses, Dispatch & Market'}
            </div>
          </div>
        </div>
        <span class="btn btn-xs ${state.wallet.cacheKeys > 0 ? 'btn-primary' : 'btn-cyan'}" style="flex-shrink:0;pointer-events:none">
          ${state.wallet.cacheKeys > 0 ? `Open (${state.wallet.cacheKeys})` : !hideRewardedAds && state.market.adCacheReadyAt <= Date.now() ? 'Watch Ad' : 'Vault →'}
        </span>
      </button>

      <div class="grid-2 home-shortcuts">
        <button class="btn btn-sm" data-go-hunter-sub="research" style="justify-content:space-between">
          <span>Research</span>
          <span style="color:var(--cyan)">${activeRes ? `${resPct}%` : 'Enroll'}</span>
        </button>
        <button class="btn btn-sm" data-open-modal="areaPicker" style="justify-content:space-between">
          <span>Area</span>
          <span style="color:var(--amber)">${escHtml(area.name.split(' ')[0])}</span>
        </button>
      </div>

      <div class="section-title" style="margin-top:2px">Quick Launchers</div>
      <div class="grid-3">
        <button class="btn btn-sm" data-scroll-stage="1">Roaming</button>
        <button class="btn btn-sm" data-go-tab="market">Market</button>
        <button class="btn btn-sm" data-open-modal="dispatch">Dispatch ${readyDispatch > 0 ? `<span class="tag green">${readyDispatch}</span>` : ''}</button>
        <div class="quick-btn-wrap">
          ${!hideRewardedAds && state.wallet.cacheKeys <= 0 && state.market.adCacheReadyAt <= Date.now() ? '<span class="free-boost-badge" title="Optional rewarded ad: Open a Free CyberCache">Watch Video Ad</span>' : ''}
          <button class="btn btn-sm btn-cache-cta ${state.wallet.cacheKeys > 0 ? 'has-keys' : ''}" data-open-modal="crackCache">Cache (${state.wallet.cacheKeys})</button>
        </div>
        ${FEATURE_FLAGS.crews ? '<button class="btn btn-sm" data-open-modal="crew">Crew (4/4)</button>' : ''}
        <button class="btn btn-sm" data-go-tab="gear">Loadout ${stats.equippedCount}/7</button>
        <button class="btn btn-sm" data-go-hunter-sub="skills">Skills ${unspentPts > 0 ? `<span class="tag amber">${unspentPts}</span>` : ''}</button>
        <div class="quick-btn-wrap">
          ${!hideRewardedAds && state.craft.benchTimeBankSec <= 0 ? '<span class="free-boost-badge" title="Optional rewarded ad: +1h Wide-Bench Bank Time">Watch Video Ad</span>' : ''}
          <button class="btn btn-sm" data-view-mode="craft">Workshop (${openCraft})</button>
        </div>
        <button class="btn btn-sm" data-open-modal="automation">Auto (${countActiveAutomations(state)})</button>
      </div>

      <div class="panel-hi stack" style="gap:5px">
        <div class="row-between world-status" style="gap:4px">
          <button class="ico-pill ${pulse.tone}" data-info-pill="worldPulse" title="${escHtml(pulse.title)} · ${escHtml(pulse.effect)}">
            ${icon('pulse', 11)}<span class="ico-sub">${escHtml(pulse.title)}</span>
          </button>
          <div class="row" style="gap:3px">
            <button class="ico-pill gold" data-info-pill="worldPulse" title="Global Legendary Drop Ticker (${meta.sharedSnapshot.standings.globalDrops.length})">
              ${icon('trophy', 10, 'var(--r-legendary)')}${meta.sharedSnapshot.standings.globalDrops.length}
            </button>
            <button class="ico-pill red" data-open-modal="worldBoss" title="${escHtml(wb.bossName)} · ${wbPct}% HP · ${wb.activeHunters} Hunters">
              ${icon('skull', 10, 'var(--red)')}${wbPct}%
            </button>
            ${(() => {
              const openSig = DISTRESS_SIGNALS.find((s) => !state.social.distressRespondedIds.includes(s.id));
              return openSig
                ? `<button class="ico-pill amber pulse-new" data-respond-distress="${openSig.id}" title="SOS Distress: ${escHtml(openSig.handle)} (${escHtml(openSig.zone)}) — Tap to Aid (+${openSig.rewardCr} Cr)">
                    ${icon('alert', 10, 'var(--amber)')}<span class="ico-sub">SOS</span>
                  </button>`
                : '';
            })()}
          </div>
        </div>
        <div class="mini-bar" style="height:3px;margin:0;cursor:pointer" data-open-modal="worldBoss" title="World Boss HP: ${wbPct}%"><div class="mini-bar-fill" style="width:${wbPct}%;background:var(--red)"></div></div>
      </div>

      <div class="section-head" style="margin-top:2px">
        <span class="section-title">Now Feed</span>
        <button class="btn btn-xs" data-open-modal="activityLog">Log</button>
      </div>
      <div class="stack now-feed">
        ${state.activityLog
          .slice(0, 3)
          .map(
            (l) => `
          <div style="font-size:12px;color:var(--text-dim);display:flex;gap:5px">
            <span class="tag" style="font-size:11px">${l.tag}</span>
            <span class="${l.rarity ? rarityClass(l.rarity) : ''}" style="overflow-wrap:anywhere">${escHtml(l.text)}</span>
          </div>
        `,
          )
          .join('')}
      </div>
    </div>
  `;
}

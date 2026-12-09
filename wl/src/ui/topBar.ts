import type { ComputedStats, GameState, TabId } from '../types';
import { FEATURE_FLAGS } from '../data/featureFlags';
import { GUIDED_MILESTONES } from '../data/catalog';
import { getMilestoneProgress, isOnboardingStepReady } from '../data/stateHelpers';
import { escHtml, fmtNum, fmtNumTap, fmtTime } from './components';
import { icon } from './icons';

let prevWallet = { credits: -1, scrap: -1, keys: -1, cores: -1, xp: -1 };
let pulseFlags = { credits: false, scrap: false, keys: false, cores: false, xp: false };

export function renderTopBar(
  state: GameState,
  stats: ComputedStats,
  activeTab: TabId,
  loading = false,
): string {
  if (loading) {
    return `
      <div class="res-row">
        <span class="skel-chip" style="width:58px"></span>
        <span class="skel-chip" style="width:52px"></span>
        <span class="skel-chip" style="width:38px"></span>
        <span class="skel-chip" style="width:68px"></span>
        <div class="res-spacer"></div>
        <span class="skel-chip" style="width:62px"></span>
      </div>
      ${activeTab === 'home' ? '<div class="top-sub-row"><span class="skel-chip" style="width:100%;height:20px"></span></div>' : ''}
    `;
  }

  // Value-change pulse feedback
  if (prevWallet.credits !== -1) {
    pulseFlags = {
      credits: state.wallet.credits !== prevWallet.credits,
      scrap: state.wallet.scrap !== prevWallet.scrap,
      keys: state.wallet.cacheKeys !== prevWallet.keys,
      cores: state.wallet.legendaryCores !== prevWallet.cores,
      xp: state.account.xp !== prevWallet.xp,
    };
  }
  prevWallet = {
    credits: state.wallet.credits,
    scrap: state.wallet.scrap,
    keys: state.wallet.cacheKeys,
    cores: state.wallet.legendaryCores,
    xp: state.account.xp,
  };

  const isMaxLv = state.account.level >= 100;
  const xpPct = isMaxLv ? 100 : Math.min(100, Math.round((state.account.xp / Math.max(1, state.account.xpToNext)) * 100));
  const veh = state.vehicles.find((v) => v.id === state.equippedVehicleId);
  const fuelCells = state.stacks.find((s) => s.id === 'stk_fuel')?.qty ?? 0;

  let vehAlertLabel = '';
  let vehAlertAttr = 'data-go-garage="1"';
  if (veh) {
    if (veh.fuel <= 0) {
      if (fuelCells > 0) {
        vehAlertLabel = 'Refuel';
        vehAlertAttr = 'data-go-garage="1"';
      } else {
        vehAlertLabel = 'Buy cells';
        vehAlertAttr = 'data-go-market-sub="vendor"';
      }
    } else if (veh.condition < 55) {
      vehAlertLabel = veh.condition <= 30 ? 'Repair' : 'Worn';
      vehAlertAttr = 'data-go-garage="1"';
    } else if (veh.fuel < 10) {
      if (fuelCells > 0) {
        vehAlertLabel = 'Low Fuel';
        vehAlertAttr = 'data-go-garage="1"';
      } else {
        vehAlertLabel = 'Buy cells';
        vehAlertAttr = 'data-go-market-sub="vendor"';
      }
    }
  }
  const vehAlert = Boolean(vehAlertLabel);
  const luckSec = state.run.dropLuckBuffSec ?? 0;
  const luckPct = state.run.dropLuckBuffPct ?? 0;
  const luckHours = Math.floor(luckSec / 3600);
  const luckMins = Math.floor((luckSec % 3600) / 60);
  const luckChip =
    luckPct > 0 && luckSec > 0
      ? `<button class="ico-pill green" data-go-hunter-sub="standings" title="Weekly Top 25 Drop-Luck Buff (+${luckPct}% · ${luckHours > 0 ? `${luckHours}h` : `${luckMins}m`})">${icon('star', 10, 'var(--green)')}+${luckPct}%</button>`
      : '';

  const adCacheReady = !FEATURE_FLAGS.crazyGamesBasicPhase && state.market.adCacheReadyAt <= Date.now();
  const keysChip = `<button class="res-chip cyan ${state.wallet.cacheKeys > 0 || adCacheReady ? 'btn-cache-cta' : ''} ${state.wallet.cacheKeys > 0 ? 'has-keys' : ''} ${pulseFlags.keys ? 'pulse-val' : ''}" data-open-modal="crackCache" title="Crack CyberCache (${state.wallet.cacheKeys} Keys${adCacheReady ? ' · Video Ad: Free Cache Ready' : ''})">${icon('key', 11, state.wallet.cacheKeys > 0 ? 'var(--r-legendary)' : 'var(--cyan)')}${state.wallet.cacheKeys}</button>`;

  // Missions & Milestones Target button state
  const obActive = FEATURE_FLAGS.onboardingClaim && state.onboarding.active && !state.onboarding.completed && !state.onboarding.skipped;
  const obReady = obActive && isOnboardingStepReady(state, state.onboarding.step);
  const readyMilestones = FEATURE_FLAGS.milestonesClaim
    ? GUIDED_MILESTONES.filter(
        (m) => !state.milestones.claimedIds.includes(m.id) && getMilestoneProgress(state, m.id).claimable,
      ).length
    : 0;
  const readyContracts = state.claimables.contracts.filter((c) => !c.claimed && c.progress >= c.target).length;
  const missionReadyCount = (obReady ? 1 : 0) + readyMilestones + readyContracts;
  const hasUnclaimedMilestones =
    obActive ||
    (FEATURE_FLAGS.milestonesClaim
      ? state.milestones.claimedIds.length < GUIDED_MILESTONES.length
      : GUIDED_MILESTONES.some((m) => !getMilestoneProgress(state, m.id).ready));

  const fuelPct = veh ? Math.round((veh.fuel / Math.max(1, veh.maxFuel)) * 100) : 0;
  const condPct = veh ? Math.round(veh.condition) : 0;

  const homeSubRows =
    activeTab === 'home'
      ? `
      <div class="top-sub-row">
        <button class="veh-chip ${vehAlert ? 'alert' : ''}" ${vehAlertAttr}>
          ${icon('vehicle', 12, vehAlert ? 'var(--amber)' : 'var(--text-dim)')}
          ${
            veh
              ? `
            <span class="v-name">${escHtml(veh.name)}</span>
            <div class="veh-dual-bars" title="Fuel ${veh.fuel}/${veh.maxFuel}u · Cond ${veh.condition}%">
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${fuelPct}%;background:${veh.fuel < 10 ? 'var(--red)' : 'var(--amber)'}"></div></div>
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${condPct}%;background:${veh.condition < 55 ? 'var(--red)' : 'var(--green)'}"></div></div>
            </div>
            <span class="v-meta">${veh.fuel}u · ${veh.condition}% · ${veh.yieldMult.toFixed(2)}x</span>
            ${vehAlert ? `<span class="v-alert-tag">${vehAlertLabel}</span>` : ''}
          `
              : `<span class="v-name">On foot</span><span class="v-meta">1.00x · Garage</span>`
          }
        </button>
        ${luckChip}
      </div>
      <div class="xp-home-row ${pulseFlags.xp ? 'pulse-val' : ''}" data-open-modal="offlineRecap" title="Account XP Progress · Away Cap ${stats.offlineCapHours}h">
        <span class="xp-lbl">XP</span>
        <div class="xp-home-track"><div class="xp-home-fill" style="width:${xpPct}%"></div></div>
        <span class="xp-frac">${isMaxLv ? 'MAX' : `${fmtNum(state.account.xp)}/${fmtNum(state.account.xpToNext)}`}</span>
      </div>
    `
      : '';

  return `
    <div class="res-row">
      <button class="res-chip ${pulseFlags.credits ? 'pulse-val' : ''}" data-go-tab="market" title="Credits (Exact: ${state.wallet.credits.toLocaleString()})">
        ${icon('credits', 11, 'var(--amber)')}${fmtNumTap(state.wallet.credits)}
      </button>
      <button class="res-chip ${pulseFlags.scrap ? 'pulse-val' : ''}" data-go-tab="home" title="Scrap (Exact: ${state.wallet.scrap.toLocaleString()})">
        ${icon('scrap', 11, 'var(--text-dim)')}${fmtNumTap(state.wallet.scrap)}
      </button>
      ${keysChip}
      <button class="res-chip gold ${pulseFlags.cores ? 'pulse-val' : ''}" data-go-tab="gear" title="Legendary Cores">
        ${icon('core', 11, 'var(--r-legendary)')}${state.wallet.legendaryCores}
      </button>
      <button class="res-chip" data-go-tab="gear" title="Inventory ${state.inventory.length}/2,000 · ${stats.equippedCount}/7 Equipped">
        ${icon('bag', 11, 'var(--text-dim)')}${state.inventory.length}
      </button>
      <div class="res-spacer"></div>
      <button class="lvl-chip" data-open-modal="offlineRecap" title="Account Level & Return Summary · Away ${fmtTime(stats.offlineCapHours * 3600)}">
        <span class="lvl-num">Lv.${state.account.level}</span>
        <div class="xp-mini-track"><div class="xp-mini-fill" style="width:${xpPct}%"></div></div>
      </button>
      <button class="icon-btn" style="position:relative" data-open-modal="milestones" aria-label="Missions and Milestones" title="${missionReadyCount > 0 ? `${missionReadyCount} Mission${missionReadyCount > 1 ? 's' : ''} Ready to Claim!` : 'Missions & Milestones'}">
        ${icon('target', 13, missionReadyCount > 0 ? 'var(--amber)' : hasUnclaimedMilestones ? 'var(--cyan)' : 'currentColor')}
        ${
          missionReadyCount > 0
            ? `<span style="position:absolute;top:-3px;right:-3px;min-width:13px;height:13px;padding:0 2px;border-radius:7px;background:var(--amber);color:#120c06;font-family:var(--font-mono);font-size:8.5px;font-weight:700;display:flex;align-items:center;justify-content:center;border:1px solid #120c06">!</span>`
            : ''
        }
      </button>
      ${
        FEATURE_FLAGS.socialSphere
          ? `<button class="icon-btn" style="position:relative" data-open-modal="notifications" aria-label="Notifications" title="Notification Center">
        ${icon('bell', 13, (state.social?.notifications ?? []).some((n) => !n.read) ? 'var(--amber)' : 'currentColor')}
        ${(() => {
          const unread = (state.social?.notifications ?? []).filter((n) => !n.read).length;
          return unread > 0
            ? `<span style="position:absolute;top:-3px;right:-3px;min-width:13px;height:13px;padding:0 2px;border-radius:7px;background:var(--red);color:#fff;font-family:var(--font-mono);font-size:8px;font-weight:700;display:flex;align-items:center;justify-content:center">${unread}</span>`
            : '';
        })()}
      </button>`
          : ''
      }
      <button class="icon-btn" data-toggle-mute="1" aria-label="${!state.settings.muted && (state.settings.soundEnabled || state.settings.musicEnabled) ? 'Mute audio' : 'Unmute audio'}" title="${!state.settings.muted && (state.settings.soundEnabled || state.settings.musicEnabled) ? 'Mute Audio' : 'Unmute Audio'}">
        ${icon(!state.settings.muted && (state.settings.soundEnabled || state.settings.musicEnabled) ? 'soundOn' : 'soundOff', 13, !state.settings.muted && (state.settings.soundEnabled || state.settings.musicEnabled) ? 'var(--amber)' : 'var(--text-muted)')}
      </button>
      <button class="icon-btn" data-open-modal="settings" aria-label="Settings" title="Settings">
        ${icon('settings', 13)}
      </button>
    </div>
    ${homeSubRows}
  `;
}

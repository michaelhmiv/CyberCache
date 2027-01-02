import type {
  ActivityLogTag,
  ActivityMode,
  CommendationKind,
  ElementType,
  GearSlot,
  HunterId,
  ManufacturerId,
  Rarity,
  RiskSetting,
  RundownStatKey,
  ShieldBehavior,
  TabId,
  TintId,
} from './types';
import type { AsyncActionResult, IGameService } from './api/service';
import { createGameService } from './api/factory';
import { isOnboardingStepReady } from './data/stateHelpers';
import {
  HUNTER_IDS,
  HUNTER_SKILL_TREES,
  SKILL_BUILD_TEMPLATES,
  calcSkillPointsSpent,
  getHunterSkillPointPool,
  type SkillTemplateId,
} from './data/catalog';
import { getPlatformAdapter, loadSavedJson, registerAutoSave, rewardedAdFailureToast, saveJson } from './platform';
import { installCrazyGamesPlatformAdapterIfAvailable } from './platform.crazygames';
import { installNativePlatformAdapterIfAvailable } from './platform.native';
import { audio } from './audio';
import { icon } from './ui/icons';
import { confirmGate, escHtml, rarityClass, showActionToast, showToast } from './ui/components';
import { LiveStageRenderer } from './ui/stageCanvas';
import { renderTopBar, updateStrip } from './ui/topBar';
import { renderHomeTab, updateHomeCombatHud, type HomeComputedMeta, type HomeUiState } from './ui/tabs/homeTab';
import { bagPitch, renderGearTab, type GearUiState } from './ui/tabs/gearTab';
import { renderMarketTab, type MarketUiState } from './ui/tabs/marketTab';
import { renderHunterTab, type HunterUiState } from './ui/tabs/hunterTab';
import { CRACK_AD_BUTTON_LABEL, renderModal, type ModalSpec } from './ui/modals';
import { weaponShowcase } from './ui/weaponShowcase';
import { cacheUnlock } from './ui/cacheUnlock';

const ACTION_DATASET_KEYS = new Set([
  'startGame', 'startDeferred', 'pickStarter',
  'goTab', 'goGarage', 'goHunterSub', 'goMarketSub', 'jumpCraft', 'scrollStage',
  'viewMode', 'startMode', 'stopMode', 'leaveBoss', 'resurrectNow', 'triggerSkill', 'toggleActionSkill',
  'useBelt', 'useStack', 'openBeltLedger', 'clearBelt', 'encChoice', 'dismissEncounter', 'rerollMutator', 'cycleSubzone', 'setRisk',
  'dismissDisplacement', 'dismissResearch', 'dismissMajor', 'equipMajor', 'salvageMajor', 'salvageFeed', 'salvageCrack', 'skipCacheAnim',
  'bankEndless', 'extractSite', 'extractMethod', 'resumeExtract', 'abandonExtract',
  'craftCat', 'expandRecipes', 'craftQty', 'queueRecipe', 'cancelJob', 'workService', 'workBenchInstead', 'triggerOverclock', 'bankAdBench', 'claimCraft',
  'resumeLast', 'cyclePinnedGoal', 'toggleAutofire', 'toggleAutoequip', 'repeatCraft', 'moveJob', 'toggleLegacy', 'favRecipe',
  'closeModal', 'openStat', 'openModal', 'infoPill', 'openMaker', 'toggleMute', 'toggleMasterMute', 'toggleTickLog', 'inspect', 'inspectListing', 'inspectStack', 'inspectRecipe', 'inspectCourse', 'inspectProof',
  'openSlotPicker', 'openWeaponShowcase', 'showcaseFire', 'slotGrid', 'openProfile', 'exactNum', 'tourNext', 'tourSkip', 'startTour', 'copyBuild', 'copyLog', 'oddsTip', 'togglePinProof', 'togglePinWeapon', 'confirmReforge', 'autoDispatch',
  'gearSub', 'bagTools', 'equipItem', 'unequipSlot', 'lockItem', 'junkItem', 'quickCompare', 'salvageItem', 'salvageJunk', 'sellJunk', 'reforgeItem', 'confirmReforge', 'pickReforgeAffix', 'recalShield',
  'savePreset', 'switchPreset', 'createPreset', 'renamePreset', 'deletePreset', 'applyInvPreset', 'delInvPreset', 'saveInvPreset', 'resetInvFilters', 'toggleAutorefill',
  'equipVehicle', 'refuelVeh', 'repairVeh', 'benchRepairVeh', 'toggleCompare', 'comparePick', 'toggleGrid', 'bulkSalvage', 'assignBelt',
  'marketLane', 'refreshMarket', 'pullRefresh', 'toggleWatchOnly', 'toggleWatchlist', 'resetMktFilters', 'retryBuy', 'simBuyErr', 'mktMore',
  'sellSub', 'sellKind', 'sellMax', 'relistLast', 'retrySell', 'listItem', 'listStack', 'listScrap', 'listCore', 'listSkin', 'cancelListing', 'buyListing',
  'stapleQty', 'buyStaple', 'buyCap', 'buyDaily', 'buyRotating', 'vendorSell', 'vendorSellStack', 'vendorSellAll',
  'togglePostTicket', 'submitTicket', 'toggleMyTickets', 'cancelTicket', 'reclaimTicket', 'selfRecal', 'benchRecal', 'deliverTicket', 'quickCraft',
  'repMaker', 'repRankup', 'buyRepShelf', 'repTurnin', 'openRank4Crate', 'claimRepCrate', 'claimRepSig',
  'hunterSub', 'confirmStarter', 'dismissStarter', 'confirmSwitchHunter', 'switchHunter',
  'selectSkillNode', 'spendSkill', 'respecSkills', 'togglePlanner', 'togglePlanLv100', 'resetPlanner', 'applyPlanner', 'skillTemplate', 'planDec', 'planInc',
  'enrollRes', 'cancelRes', 'spendToken', 'claimWeekly', 'refreshStandings', 'toggleRace', 'previewSkin', 'toggleSkin', 'setTint',
  'linkProvider', 'saveUsername', 'signoutGuest', 'signoutLinked',
  'doCrack', 'dispatchGear', 'startDispatch', 'cancelDispatch', 'claimDispatch', 'redealDispatch',
  'pickArea', 'roamAnyway', 'cancelAreaWarn', 'pickBoss', 'previewBoss', 'attackWorldBoss', 'claimDaily', 'claimContract', 'claimSetBonus', 'rerollContracts',
  'logFilter', 'claimOffline', 'toggleNotifPrimer', 'toggleSfx', 'toggleBgm', 'toggleReducedMotion', 'toggleDensity',
  'togglePush', 'toggleSupport', 'deleteAccount', 'manualStep', 'manualJump',
  // Social Sphere, PvP Market, Profiles, Crew, Bounties, Syndicate Wars & Forensic Logs
  'toggleFollow', 'toggleRival', 'commendHandle', 'saveCallsign', 'inspectExt', 'startDuel',
  'respondDistress', 'markNotifsRead', 'crewPing', 'borrowStash', 'returnStash',
  'buySub', 'bidAuction', 'postWtb', 'cancelWtb', 'fulfillWtb', 'submitHaggle', 'acceptCounter',
  'pledgeSyndicate', 'claimWarStipend', 'toggleBountyForm', 'submitBounty', 'claimBounty',
  'collectionsSub', 'museumCat', 'museumFilter', 'standingsSub', 'lbStat', 'findOnMarket', 'logSub', 'logScope', 'togglePublicLog', 'exportLog', 'openDropCard', 'copyDropCard',
  // Guided Milestones, Hands-On Onboarding, Automation & Meta-Perks
  'claimMilestone', 'goMilestone', 'toggleMilestones', 'dismissMilestones', 'reopenMilestones',
  'claimOnboarding', 'goOnboarding', 'skipOnboarding', 'restartOnboarding', 'dismissFirstFive',
  'toggleAutorepeat', 'lockMutator', 'setAutoSalvage',
]);

const TOUR_STEPS: Array<{ title: string; body: string; tab?: TabId; spotlight?: string }> = [
  {
    title: '1/4 · Live Combat Stage',
    body: 'Roaming damage updates every 3 seconds. Tap a stat below to see its breakdown.',
    tab: 'home',
    spotlight: '#home-stage-wrap',
  },
  {
    title: '2/4 · Auto-Fire Belt',
    body: 'Pre-Fight, Mid (<25% SH), and Emergency (<50% HP) consumables fire automatically.',
    tab: 'home',
    spotlight: '#home-belt-row',
  },
  {
    title: '3/4 · Loadout & Combos',
    body: 'Check Weakest Slot, 6-Element Coverage, and true DPS/EHP upgrade deltas.',
    tab: 'gear',
    spotlight: '[data-go-tab="gear"]',
  },
  {
    title: '4/4 · 4 Hunters & Skill Plans',
    body: 'Dry-run Lv.100 builds, glow Archetypes, and switch Hunters with shared bag.',
    tab: 'hunter',
    spotlight: '[data-go-tab="hunter"]',
  },
];

class CyberCacheApp {
  private api!: IGameService;
  private stage = new LiveStageRenderer();
  private lastHudUpdate = 0;
  private actionInFlight = false;

  private activeTab: TabId = 'home';
  private modalStack: Exclude<ModalSpec, null>[] = [];
  private modalReturnFocus: HTMLElement | null = null;
  private isHydrating = true;
  private paused = false;
  private selectedStarterHunter: HunterId = 'vesper';
  private lastRaf = 0;
  private tourStep: number | null = null;
  private suppressNextClickUntil = 0;
  private isTouchDragging = false;
  private pendingTickRender = false;
  private touchDragTimer: number | null = null;
  private lastLegDockKey = '';

  private homeUi: HomeUiState = {
    craftCategory: 'All',
    craftSearch: '',
    craftOnlyCraftable: false,
    craftQty: 1,
  };
  private gearUi: GearUiState = {
    subView: 'loadout',
    search: '',
    sortBy: 'power',
    filterRarity: 'all',
    filterSlot: 'all',
    filterElement: 'all',
    filterMaker: 'all',
    filterLock: 'all',
    gridMode: false,
    compareMode: false,
    compareIds: [],
    bulkRarity: 'common',
    invScrollTop: 0,
    previewPresetId: undefined,
  };
  private marketUi: MarketUiState = {
    lane: 'buy',
    buySearch: '',
    buyCat: 'all',
    buyRarity: 'all',
    buyElement: 'all',
    buyMaker: 'all',
    buyMaxPrice: 0,
    buySort: 'newest',
    buyPage: 1,
    buyError: null,
    watchOnly: false,
    skeletonLoading: false,
    sellSub: 'list',
    sellKind: 'gear',
    sellItemId: '',
    sellQty: 1,
    sellPrice: 0,
    mineSort: 'newest',
    sellError: null,
    stapleBulkQty: 1,
    boardSearch: '',
    boardMineOnly: false,
    boardSort: 'rewardDesc',
    postOpen: false,
    postTargetId: '',
    postReward: 450,
    recalShieldId: '',
    recalToBehavior: 'Nova',
    repMaker: 'ironwood',
  };
  private hunterUi: HunterUiState = {
    subView: 'roster',
    selectedNodeId: null,
    expandedRaceId: null,
    previewSkinId: null,
    plannerMode: false,
    plannerRanks: {},
    activeTemplateId: null,
    standingsLoading: false,
  };

  private get activeModal(): ModalSpec {
    return this.modalStack.length > 0 ? this.modalStack[this.modalStack.length - 1] : null;
  }

  private pushModal(modal: Exclude<ModalSpec, null>): void {
    if (this.modalStack.length === 0) {
      this.modalReturnFocus = document.activeElement as HTMLElement | null;
    }
    this.modalStack.push(modal);
    this.renderModalSheet(true);
  }

  private popModal(): void {
    if (this.modalStack.length === 0) return;
    const popped = this.modalStack.pop();
    if (popped?.type === 'crackCache') cacheUnlock.stop();
    this.renderModalSheet(true);
    if (this.modalStack.length === 0 && this.modalReturnFocus && typeof this.modalReturnFocus.focus === 'function') {
      this.modalReturnFocus.focus();
      this.modalReturnFocus = null;
    }
  }

  private clearModals(): void {
    cacheUnlock.stop();
    this.modalStack = [];
    this.renderModalSheet(true);
    if (this.modalReturnFocus && typeof this.modalReturnFocus.focus === 'function') {
      this.modalReturnFocus.focus();
      this.modalReturnFocus = null;
    }
  }

  private triggerHapticPop(selector: string): void {
    const st = this.api.getState();
    if (st.settings.reducedMotion) return;
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    el.classList.remove('haptic-pop');
    void el.offsetWidth;
    el.classList.add('haptic-pop');
  }

  /**
   * CrazyGames identity exchange (slice 6, PLAN 4.7): when the portal has
   * a logged-in user, fetch the IN_GAME_AUTH token and hand it to the Chef
   * via linkAccount — auto-login for a returning user, auto-register for a
   * new one, in-place upgrade for a guest session. Portal guests resolve
   * no user and the normal Chef guest flow continues. Best-effort: any
   * failure leaves the stored/guest session untouched.
   */
  private async exchangeCrazyGamesIdentity(): Promise<void> {
    try {
      const adapter = getPlatformAdapter();
      if (typeof adapter.getPortalUser !== 'function' || typeof adapter.getPortalUserToken !== 'function') return;
      const user = await adapter.getPortalUser();
      if (!user) return;
      const token = await adapter.getPortalUserToken();
      if (!token) return;
      await this.api.linkAccount('', 'crazygames', { cgToken: token });
    } catch {
      // Identity is an enhancement at boot, never a blocker.
    }
  }

  /** Voluntary portal login (Account door / auth prompt): prompt first, then the same exchange. */
  private async runCrazyGamesLogin() {
    const adapter = getPlatformAdapter();
    if (typeof adapter.promptPortalLogin !== 'function' || typeof adapter.getPortalUserToken !== 'function') {
      return { ok: false, message: 'CrazyGames sign-in is not available here.' };
    }
    const user = await adapter.promptPortalLogin();
    if (!user) return { ok: false, message: 'CrazyGames sign-in did not complete. Try again.' };
    const token = await adapter.getPortalUserToken();
    if (!token) return { ok: false, message: 'CrazyGames sign-in did not complete. Try again.' };
    return this.api.linkAccount('', 'crazygames', { cgToken: token });
  }

  public async boot(): Promise<void> {
    // Order: CrazyGames, then native, then web (PLAN.md section 4.1). The
    // CrazyGames installer awaits SDK init with a bounded wait and fires
    // loadingStart on success, before service creation and session restore
    // below; on disabled/timeout/error it leaves the web adapter active
    // and shows the player nothing, and native may still install.
    const crazyGamesInstalled = await installCrazyGamesPlatformAdapterIfAvailable();
    if (!crazyGamesInstalled) {
      installNativePlatformAdapterIfAvailable();
    }
    this.api = createGameService();
    if (crazyGamesInstalled) {
      // CrazyGames identity (slice 6, PLAN 4.7): resolve the portal user
      // before the stored session restores — a logged-in portal user
      // lands on their linked Chef account, and the exchange adopts that
      // session as the stored one. The auth listener covers mid-session
      // logins; portal logout refreshes the page (platform behaviour),
      // so boot re-resolves from scratch on the next load.
      await this.exchangeCrazyGamesIdentity();
      getPlatformAdapter().addPortalAuthListener?.((user) => {
        if (user) void this.exchangeCrazyGamesIdentity();
      });
    }
    const topEl = document.getElementById('top-bar');
    if (topEl) topEl.innerHTML = renderTopBar(this.api.getState(), this.api.getComputedStats(), this.activeTab, true);

    if (typeof this.api.restoreSession === 'function') {
      // Live Chef mode: restore stored Chef session & hydrate authoritative server state.
      // Never hydrate economy/wallet/items from localStorage saves.
      await this.api.restoreSession();
      this.isHydrating = false;
    } else {
      const saved = await loadSavedJson<ReturnType<IGameService['getState']>>();
      this.isHydrating = false;
      this.api = createGameService({ mode: 'mock', savedState: saved });
      registerAutoSave(() => this.api.getState());
    }

    this.api.subscribe(() => {
      if (this.isTouchDragging) {
        this.pendingTickRender = true;
        return;
      }
      this.renderAll();
    });
    this.api.onStageFx((ev) => {
      this.stage.pushFx(ev);
      if (ev.kind === 'benchReady' && ev.message) {
        const st = this.api.getState();
        if (this.activeTab !== 'home' || st.run.viewMode !== 'craft' || st.settings.pushCraftReady) {
          showToast(ev.message, 'cyan');
          audio.playCraftHammer();
        }
      } else if (ev.kind === 'lowAlert' && ev.message) {
        showToast(ev.message, 'red');
      } else if (ev.kind === 'levelUp' && ev.message) {
        showToast(ev.message, 'amber');
        this.triggerHapticPop('#top-bar');
      } else if (ev.kind === 'loot' && ev.rarity === 'legendary') {
        this.triggerHapticPop('#home-stage-wrap');
      } else if (ev.kind === 'upgradeToast' && ev.itemId && ev.itemName) {
        const dropId = ev.itemId;
        const delta = ev.deltaPwr ?? 0;
        showActionToast({
          id: `upgrade_${dropId}`,
          text: `Upgrade: ${ev.itemName}`,
          subtext: `${delta > 0 ? `+${delta} PWR` : 'Upgrade'} · Uncommon Weapon`,
          tone: 'green',
          actionLabel: 'Equip',
          durationMs: 12000,
          onAction: () => {
            audio.unlock();
            audio.playClick();
            this.handleResult(this.api.equipItem(dropId));
          },
        });
      }
    });

    this.bindEvents();
    this.registerWindowHandle();
    this.renderAll();
    this.renderTitleOverlay();

    this.lastRaf = performance.now();
    requestAnimationFrame((now) => this.loop(now));
  }

  private loop(now: number): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.lastRaf) / 1000));
    this.lastRaf = now;

    if (!this.paused && this.api.getState().account.started) {
      this.api.advanceTime(dt);
    }

    if (this.activeTab === 'home') {
      const canvas = document.getElementById('stage-canvas') as HTMLCanvasElement | null;
      this.stage.attach(canvas);
      this.stage.render(dt, this.api.getState());
      if (now - this.lastHudUpdate >= 50) {
        this.lastHudUpdate = now;
        updateHomeCombatHud(this.api.getState(), this.api.getServerTickIntervalSec());
      }
    }
    weaponShowcase.renderTick(dt, this.api.getState());
    cacheUnlock.renderTick(dt, this.api.getState().settings.reducedMotion);
    this.syncWindowHandleState();
    requestAnimationFrame((t) => this.loop(t));
  }

  private registerWindowHandle(): void {
    window.game = {
      state: {
        screen: this.api.getState().account.started ? 'playing' : 'title',
        score: this.api.getState().wallet.credits,
        lives: 1,
        player: {
          hunter: this.api.getState().activeHunterId,
          level: this.api.getState().account.level,
          hp: this.api.getState().run.hp,
          credits: this.api.getState().wallet.credits,
          mode: this.api.getState().run.activeMode,
          tab: this.activeTab,
        },
      },
      sim: (seconds: number) => {
        if (!this.api.getState().account.started) {
          this.api.startSession(this.selectedStarterHunter, false);
          this.renderTitleOverlay();
        }
        const steps = Math.max(1, Math.ceil(seconds / 0.25));
        const stepDt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          this.api.advanceTime(stepDt);
        }
        this.renderAll();
        this.syncWindowHandleState();
      },
      pause: () => {
        this.paused = true;
      },
      resume: () => {
        this.paused = false;
      },
      openTab: (tab: TabId) => {
        this.activeTab = tab;
        this.renderAll();
      },
      getFullState: () => this.api.getState(),
    };
  }

  private syncWindowHandleState(): void {
    if (!window.game) return;
    const st = this.api.getState();
    window.game.state.screen = st.account.started ? 'playing' : 'title';
    window.game.state.score = st.wallet.credits;
    window.game.state.lives = st.run.hp > 0 ? 1 : 0;
    window.game.state.player = {
      hunter: st.activeHunterId,
      level: st.account.level,
      hp: st.run.hp,
      credits: st.wallet.credits,
      mode: st.run.activeMode,
      tab: this.activeTab,
    };
    // Single lifecycle choke point (PLAN.md section 4.3): playable means a
    // started, hydrated session with no death overlay up. The adapter fires
    // SDK events only on transitions; nothing fires on focus change.
    const playable = st.account.started && !this.isHydrating && st.run.deathOverlaySec <= 0;
    getPlatformAdapter().syncPlayableState?.(playable);
  }

  /**
   * Pause + block UI around a rewarded ad request (PLAN.md section 4.4):
   * sets the simulation pause flag and the click handler in-flight guard
   * before the request, clears both in a finally, then re-renders. Audio
   * ducking itself lives in the platform adapter (adStarted/adFinished).
   */
  private async withRewardedAdPause<T>(run: () => Promise<T>): Promise<T> {
    this.paused = true;
    this.actionInFlight = true;
    try {
      return await run();
    } finally {
      this.paused = false;
      this.actionInFlight = false;
      this.renderAll();
    }
  }

  private renderTitleOverlay(): void {
    const overlay = document.getElementById('title-overlay');
    const shell = document.getElementById('app-shell');
    if (!overlay) return;
    const st = this.api.getState();
    if (st.account.started) {
      overlay.classList.add('hidden');
      shell?.classList.remove('title-open');
      return;
    }
    overlay.classList.remove('hidden');
    shell?.classList.add('title-open');

    overlay.innerHTML = `
      <div>
        <img class="title-logo-art" src="assets/brand/cybercache-logo.jpg" alt="CyberCache cache chest logo" />
        <div class="title-logo">CYBER<span>CACHE</span></div>
        <div class="title-sub">WASTELAND LOOT · IDLE ROGUELITE RPG</div>
      </div>

      <div class="stack" style="gap:6px">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--amber);letter-spacing:0.7px">
          Select Starting Cache Hunter (Or Choose Later)
        </div>
        ${HUNTER_IDS.map((id) => {
          const h = st.hunters[id];
          const sel = this.selectedStarterHunter === id;
          return `
            <button type="button" aria-pressed="${sel}" class="hunter-pick-card ${sel ? 'selected' : ''}" data-pick-starter="${id}">
              <img class="hunter-thumb" src="${h.spritePath}" alt="${escHtml(h.name)}" />
              <span class="starter-copy">
                <span style="font-weight:700;font-size:13px">${escHtml(h.name)} <span class="tag">${escHtml(h.archetype)}</span></span>
                <span style="font-size:10.5px;color:var(--text-dim)">${escHtml(h.basePerk)}</span>
                <span style="font-size:10px;color:var(--cyan)">Skill: ${escHtml(h.actionSkillName)}</span>
              </span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="stack" style="gap:6px">
        <button class="btn btn-primary" id="btn-enter-wasteland" data-start-game="1" style="padding:11px;font-size:14px">
          START RUN · ENTER SCRAPYARD
        </button>
        <button class="btn" id="btn-defer-hunter" data-start-deferred="1" style="padding:7px;font-size:12px">
          Not now — Enter immediately on Gunslinger
        </button>
        <div style="text-align:center;font-size:10.5px;color:var(--text-muted)">
          Guest-friendly · 3s combat ticks · Progress auto-saved
        </div>
      </div>
    `;
  }

  private captureFocusedInput(container: HTMLElement): { selector: string; start: number | null; end: number | null } | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) return null;
    if (!container.contains(active)) return null;
    if (active.id) {
      return { selector: `#${active.id}`, start: active.selectionStart, end: active.selectionEnd };
    }
    const keys = Object.keys(active.dataset);
    if (keys.length > 0) {
      const attr = keys[0].replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      return { selector: `[data-${attr}]`, start: active.selectionStart, end: active.selectionEnd };
    }
    return null;
  }

  private restoreFocusedInput(container: HTMLElement, snap: { selector: string; start: number | null; end: number | null } | null): void {
    if (!snap) return;
    const el = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(snap.selector);
    if (!el) return;
    el.focus({ preventScroll: true });
    if (snap.start !== null && snap.end !== null && typeof el.setSelectionRange === 'function') {
      try {
        el.setSelectionRange(snap.start, snap.end);
      } catch {
        // ignore non-selectable input types (e.g. range)
      }
    }
  }

  private captureScrollPositions(container: HTMLElement): {
    rootTop: number;
    rootLeft: number;
    byKey: Map<string, { top: number; left: number }>;
    byId: Map<string, { top: number; left: number }>;
    byClassIdx: Map<string, { top: number; left: number }>;
  } {
    const byKey = new Map<string, { top: number; left: number }>();
    const byId = new Map<string, { top: number; left: number }>();
    const byClassIdx = new Map<string, { top: number; left: number }>();
    const classCounts = new Map<string, number>();

    const all = container.querySelectorAll<HTMLElement>('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const top = el.scrollTop;
      const left = el.scrollLeft;
      const key = el.dataset.scrollKey;
      const sig = `${el.tagName}:${el.className}`;
      const idx = classCounts.get(sig) ?? 0;
      classCounts.set(sig, idx + 1);

      if (top === 0 && left === 0) continue;
      if (key) {
        byKey.set(key, { top, left });
      } else if (el.id) {
        byId.set(el.id, { top, left });
      } else {
        byClassIdx.set(`${sig}#${idx}`, { top, left });
      }
    }

    return {
      rootTop: container.scrollTop,
      rootLeft: container.scrollLeft,
      byKey,
      byId,
      byClassIdx,
    };
  }

  private restoreScrollPositions(
    container: HTMLElement,
    snap: {
      rootTop: number;
      rootLeft: number;
      byKey: Map<string, { top: number; left: number }>;
      byId: Map<string, { top: number; left: number }>;
      byClassIdx: Map<string, { top: number; left: number }>;
    },
  ): void {
    container.scrollTop = snap.rootTop;
    container.scrollLeft = snap.rootLeft;

    if (snap.byKey.size === 0 && snap.byId.size === 0 && snap.byClassIdx.size === 0) return;

    const classCounts = new Map<string, number>();
    const all = container.querySelectorAll<HTMLElement>('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const key = el.dataset.scrollKey;
      const sig = `${el.tagName}:${el.className}`;
      const idx = classCounts.get(sig) ?? 0;
      classCounts.set(sig, idx + 1);

      const pos =
        (key ? snap.byKey.get(key) : undefined) ??
        (el.id ? snap.byId.get(el.id) : undefined) ??
        snap.byClassIdx.get(`${sig}#${idx}`);
      if (pos) {
        el.scrollTop = pos.top;
        el.scrollLeft = pos.left;
      }
    }
  }

  private renderAll(): void {
    const state = this.api.getState();
    const stats = this.api.getComputedStats();
    const shell = document.getElementById('app-shell');
    if (shell) {
      shell.classList.toggle('reduced-motion', state.settings.reducedMotion);
      shell.classList.toggle('density-comfortable', state.settings.uiDensity === 'comfortable');
    }

    const topEl = document.getElementById('top-bar');
    if (topEl) updateStrip(topEl, renderTopBar(state, stats, this.activeTab, this.isHydrating));

    const mainEl = document.getElementById('main-content');
    if (mainEl) {
      const focusSnap = this.captureFocusedInput(mainEl);
      const scrollSnap = this.captureScrollPositions(mainEl);
      const sharedSnapshot = this.api.getSharedSnapshot();
      if (this.activeTab === 'home') {
        const craftRate = this.api.getCraftingXpPerUnit(12);
        const eff = this.api.getIdleEfficiency();
        const homeMeta: HomeComputedMeta = {
          bossEntryFee: this.api.getBossEntryFee(state.run.preppedBossId),
          endlessEntryFee: this.api.getEndlessEntryFee(),
          resurrectFee: this.api.getResurrectFee(),
          craftXpPerUnit: craftRate.xpPerUnit,
          craftStrongestArea: craftRate.strongestAreaName,
          craftRoamXpPerHr: craftRate.roamXpPerHr,
          idleEfficiency: eff.score,
          craftQueueEtaSec: this.api.getCraftQueueEtaSec(),
          tickIntervalSec: this.api.getServerTickIntervalSec(),
          benchLimits: this.api.getBenchQueueLimits(),
          sharedSnapshot,
          getQualityRange: (baseQ) => this.api.getRecipeQualityRange(baseQ),
        };
        // A regular tick must not fold the boss mechanics while the player reads them.
        const intelOpen = mainEl.querySelector('.boss-intel[open]');
        mainEl.innerHTML = renderHomeTab(state, stats, this.homeUi, homeMeta);
        if (intelOpen) mainEl.querySelector('.boss-intel')?.setAttribute('open', '');
      } else if (this.activeTab === 'gear') {
        let drawWindow: ((top: number, height: number) => string | null) | undefined;
        const tiersOpen = mainEl.querySelector('.garage details[open]');
        mainEl.innerHTML = renderGearTab(state, stats, this.gearUi, {
          bindWindow: draw => { drawWindow = draw; },
          previewPresetDiff: (id) => this.api.previewPresetDiff(id),
        });
        if (tiersOpen) mainEl.querySelector('.garage details')?.setAttribute('open', '');
        const vp = document.getElementById('inv-scroll-viewport');
        const rows = vp?.querySelector<HTMLElement>('.bag-window');
        if (vp && rows) {
          // The bag owns this offset. A generic scroll snapshot would undo a filter reset.
          scrollSnap.byId.delete(vp.id);
          vp.scrollTop = this.gearUi.invScrollTop;
          const update = () => {
            if (!vp.isConnected || !vp.clientHeight) return;
            this.gearUi.invScrollTop = vp.scrollTop;
            this.gearUi.invViewportHeight = vp.clientHeight;
            const html = drawWindow?.(vp.scrollTop, vp.clientHeight);
            if (html != null) rows.innerHTML = html;
          };
          update();
          vp.addEventListener('scroll', update, { passive: true });
        }
      } else if (this.activeTab === 'market') {
        mainEl.innerHTML = renderMarketTab(state, this.marketUi, sharedSnapshot);
      } else {
        const planPreview = this.hunterUi.plannerMode
          ? this.api.previewSkillPlanStats(this.hunterUi.plannerRanks)
          : null;
        mainEl.innerHTML = renderHunterTab(
          state,
          stats,
          this.hunterUi,
          this.api.getMasteryOrbits(),
          this.api.getClassModBoosts(),
          planPreview,
          sharedSnapshot,
        );
      }
      this.restoreScrollPositions(mainEl, scrollSnap);
      this.restoreFocusedInput(mainEl, focusSnap);
    }

    const navEl = document.getElementById('bottom-nav');
    if (navEl) {
      const h = state.hunters[state.activeHunterId];
      const spentPts = calcSkillPointsSpent(h.id, h.skillRanks);
      const pool = getHunterSkillPointPool(state.account.level).total;
      const unspentPts = Math.max(0, pool - spentPts);
      const tabs: Array<{ id: TabId; label: string; ic: string; badge?: number }> = [
        { id: 'home', label: 'Home', ic: 'home' },
        { id: 'gear', label: 'Gear', ic: 'gear' },
        { id: 'market', label: 'Market', ic: 'market' },
        { id: 'hunter', label: 'Hunter', ic: 'hunter', badge: unspentPts > 0 ? unspentPts : undefined },
      ];
      navEl.innerHTML = tabs
        .map(
          (t) => `
        <button class="nav-btn ${this.activeTab === t.id ? 'active' : ''}" data-go-tab="${t.id}" aria-current="${this.activeTab === t.id ? 'page' : 'false'}" aria-label="${t.label} tab${t.badge ? ` · ${t.badge} unspent points` : ''}">
          ${icon(t.ic, 16)}
          <span>${t.label}</span>
          ${t.badge ? `<span class="nav-badge">${t.badge}</span>` : ''}
        </button>
      `,
        )
        .join('');
    }

    if (this.activeModal?.type === 'crackCache') {
      this.syncCrackCacheLiveUi();
    } else {
      this.renderModalSheet(false);
    }
    this.renderLegendaryDock();
    this.renderTourOverlay();
    this.applyOnboardingSpotlight();
  }

  private renderLegendaryDock(): void {
    const host = document.getElementById('legendary-drop-host');
    const shell = document.getElementById('app-shell');
    if (!host) return;
    const state = this.api.getState();
    const it = state.run.majorLootReveal;
    const show = Boolean(it && state.account.started && state.run.deathOverlaySec <= 0);
    const salvArmed = it ? confirmGate.isArmed(`salv_major_${it.id}`) : false;
    const nextKey = show && it ? `${it.id}:${salvArmed ? '1' : '0'}` : '';
    shell?.classList.toggle('has-leg-dock', Boolean(nextKey));
    if (nextKey === this.lastLegDockKey) return;
    this.lastLegDockKey = nextKey;

    if (!show || !it) {
      host.innerHTML = '';
      return;
    }

    const slotLabel = it.slot.replace(/([A-Z])/g, ' $1').trim();
    host.innerHTML = `
      <div class="stage-leg-dock" id="legendary-drop-card" data-leg-item="${it.id}">
        <div class="row-between" style="gap:6px">
          <span style="font-size:11px;color:var(--r-legendary);font-weight:700;letter-spacing:0.7px">${icon('star', 12)} LEGENDARY DROP</span>
          <button class="btn btn-xs" style="min-width:24px;min-height:22px;padding:0 6px;line-height:1;font-size:12px" data-dismiss-major="1" title="Dismiss" aria-label="Dismiss legendary drop">${icon('close', 12)}</button>
        </div>
        <button class="stage-leg-dock-hit" data-inspect="${it.id}" title="Inspect ${escHtml(it.name)}">
          <div class="leg-dock-name ${rarityClass(it.rarity)}" style="font-size:12px;font-weight:700;line-height:1.25;word-break:break-word">${escHtml(it.name)}</div>
          <div style="font-size:11px;color:var(--text-dim);font-family:var(--font-mono)">${it.stats.power} PWR · Lv.${it.level} ${escHtml(slotLabel)}</div>
        </button>
        <div class="stage-leg-dock-actions">
          <button class="btn btn-primary btn-xs" style="flex:1" data-equip-major="${it.id}">Equip</button>
          <button class="btn btn-cyan btn-xs" data-inspect="${it.id}">Inspect</button>
          <button class="btn btn-xs ${salvArmed ? 'btn-confirm' : 'btn-danger'}" data-salvage-major="${it.id}">
            ${salvArmed ? 'Sure?' : 'Salv'}
          </button>
        </div>
      </div>
    `;
  }

  private syncCrackCacheLiveUi(): void {
    const sheet = document.getElementById('modal-sheet');
    if (!sheet || this.activeModal?.type !== 'crackCache') return;
    const state = this.api.getState();
    const isAnimating =
      (this.activeModal.revealed?.length ?? 0) > 0 &&
      (this.activeModal.unlockPhase === 'seal' || this.activeModal.unlockPhase === 'charge');
    const adCooldownLeft = Math.max(0, Math.ceil((state.market.adCacheReadyAt - Date.now()) / 1000));
    const hasKeys = state.wallet.cacheKeys >= 1;

    const keysEl = sheet.querySelector<HTMLElement>('#crack-cache-keys-label');
    if (keysEl) {
      keysEl.textContent = `Cache Keys: ${state.wallet.cacheKeys}`;
      keysEl.style.color = hasKeys ? 'var(--r-legendary)' : 'var(--cyan)';
    }

    const btnKey = sheet.querySelector<HTMLButtonElement>('#crack-btn-key');
    if (btnKey) btnKey.disabled = state.wallet.cacheKeys < 1 || isAnimating;

    const btnFive = sheet.querySelector<HTMLButtonElement>('#crack-btn-five');
    if (btnFive) btnFive.disabled = state.wallet.cacheKeys < 5 || isAnimating;

    const btnAd = sheet.querySelector<HTMLButtonElement>('#crack-btn-ad');
    if (btnAd) {
      btnAd.disabled = adCooldownLeft > 0 || isAnimating;
      const adLabel = adCooldownLeft > 0 ? `Ad ${adCooldownLeft}s` : CRACK_AD_BUTTON_LABEL;
      const btnAdLabel = btnAd.querySelector<HTMLElement>('#crack-btn-ad-label');
      if (btnAdLabel) btnAdLabel.textContent = adLabel;
      else btnAd.textContent = adLabel;
    }

    const canvas = sheet.querySelector<HTMLCanvasElement>('#cache-unlock-canvas');
    if (canvas && canvas.dataset.vaultIdle === '1') {
      canvas.dataset.hasKeys = hasKeys ? '1' : '0';
    }
  }

  private syncCrackCacheEquipButtons(): void {
    const sheet = document.getElementById('modal-sheet');
    if (!sheet || this.activeModal?.type !== 'crackCache') return;
    const state = this.api.getState();
    const activeLoadoutIds = new Set(
      Object.values(state.hunters[state.activeHunterId]?.loadout ?? {}).filter((id): id is string => Boolean(id)),
    );
    sheet.querySelectorAll<HTMLButtonElement>('[data-equip-item]').forEach((btn) => {
      const id = btn.dataset.equipItem;
      if (!id) return;
      const isEq = activeLoadoutIds.has(id);
      const isHero = btn.dataset.equipHero === '1';
      btn.disabled = isEq;
      btn.classList.toggle('btn-green', isEq);
      btn.classList.toggle('btn-primary', !isEq);
      btn.textContent = isEq ? 'Equipped ✓' : isHero ? 'Equip Now' : 'Equip';
    });
  }

  private applyOnboardingSpotlight(): void {
    document.querySelectorAll('.guide-spotlight-pulse').forEach((n) => n.classList.remove('guide-spotlight-pulse'));
    const state = this.api.getState();
    const ob = state.onboarding;
    if (!ob.active || ob.completed || ob.skipped || !state.account.started) return;
    if (this.modalStack.length > 0 || this.tourStep !== null) return;

    const ready = isOnboardingStepReady(state, ob.step);
    let selector: string | null = null;
    if (ready) {
      selector = '[data-open-modal="milestones"]';
    } else {
      switch (ob.step) {
        case 0:
          // Score first kill on Roam
          selector = this.activeTab === 'home' ? '[data-view-mode="roam"]' : '[data-go-tab="home"]';
          break;
        case 1:
          // Equip new gear upgrade
          if (this.activeTab === 'home') {
            selector = '[data-go-tab="gear"]';
          } else if (this.activeTab === 'gear') {
            selector = this.gearUi.subView !== 'inventory' ? '[data-gear-sub="inventory"]' : '[data-equip-item]';
          } else {
            selector = '[data-go-tab="gear"]';
          }
          break;
        case 2:
          // Crack CyberCache Box
          selector = this.activeTab === 'home' ? '[data-open-modal="crackCache"]' : '[data-go-tab="home"]';
          break;
        case 3:
          // Craft at Bench
          if (this.activeTab === 'home') {
            selector = state.run.viewMode !== 'craft' ? '[data-view-mode="craft"]' : '[data-queue-recipe]';
          } else {
            selector = '[data-go-tab="home"]';
          }
          break;
        case 4:
          // Challenge Boss #1: Harrow
          if (this.activeTab === 'home') {
            selector = state.run.viewMode !== 'boss' ? '[data-view-mode="boss"]' : '[data-start-mode="boss"]';
          } else {
            selector = '[data-go-tab="home"]';
          }
          break;
        default:
          break;
      }
    }

    if (selector) {
      document.querySelector(selector)?.classList.add('guide-spotlight-pulse');
    }
  }

  private renderTourOverlay(): void {
    document.querySelectorAll('.tour-spotlight').forEach((n) => n.classList.remove('tour-spotlight'));
    const el = document.getElementById('tour-overlay');
    if (!el) return;
    if (this.tourStep === null || !this.api.getState().account.started) {
      el.classList.remove('open');
      el.style.pointerEvents = '';
      el.innerHTML = '';
      return;
    }
    const step = TOUR_STEPS[this.tourStep];
    if (!step) {
      this.tourStep = null;
      el.classList.remove('open');
      el.innerHTML = '';
      return;
    }
    if (step.spotlight) {
      document.querySelector(step.spotlight)?.classList.add('tour-spotlight');
    }
    el.classList.add('open');
    el.style.pointerEvents = 'none';
    el.innerHTML = `
      <div class="tour-card" style="pointer-events:auto">
        <div class="row-between">
          <strong style="color:var(--cyan);font-size:12.5px">${escHtml(step.title)}</strong>
          <button class="btn btn-xs" data-tour-skip="1">Skip</button>
        </div>
        <div style="font-size:11px;color:var(--text)">${escHtml(step.body)}</div>
        <div class="row-between">
          <span style="font-size:11px;color:var(--text-muted)">Visual Spotlight · Step ${this.tourStep + 1}/4</span>
          <button class="btn btn-xs btn-primary" data-tour-next="1">
            ${this.tourStep >= TOUR_STEPS.length - 1 ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    `;
  }

  private renderModalSheet(focusInitial: boolean): void {
    const backdrop = document.getElementById('modal-backdrop');
    const sheet = document.getElementById('modal-sheet');
    const shell = document.getElementById('app-shell');
    const mainEl = document.getElementById('main-content');
    const topEl = document.getElementById('top-bar');
    const navEl = document.getElementById('bottom-nav');
    if (!backdrop || !sheet) return;

    const modal = this.activeModal;
    if (!modal) {
      delete sheet.dataset.sheet;
      backdrop.classList.remove('open');
      sheet.innerHTML = '';
      shell?.classList.remove('modal-open');
      mainEl?.removeAttribute('inert');
      topEl?.removeAttribute('inert');
      navEl?.removeAttribute('inert');
      return;
    }

    sheet.dataset.sheet = modal.type;
    const focusSnap = focusInitial ? null : this.captureFocusedInput(sheet);
    const bodyScroll = sheet.querySelector<HTMLElement>('.modal-body')?.scrollTop ?? 0;

    const built = renderModal(modal, this.api.getState(), this.api.getComputedStats(), {
      getEffectiveDps: (it, vsBoss) => this.api.getEffectiveDps(it, vsBoss),
      getAreaDuel: (areaId) => this.api.getAreaDuel(areaId),
      getBossEntryFee: (bossId) => this.api.getBossEntryFee(bossId),
      getDamageBreakdown: () => this.api.getDamageBreakdown(),
      getIdleEfficiency: () => this.api.getIdleEfficiency(),
      getRecipeQualityRange: (baseQ) => this.api.getRecipeQualityRange(baseQ),
      exportBuildSnapshot: () => this.api.exportBuildSnapshot(),
      previewEquipDelta: (itemId) => this.api.previewEquipDelta(itemId),
      comparePresets: (a, b) => this.api.comparePresets(a, b),
      getSharedSnapshot: () => this.api.getSharedSnapshot(),
      getCraftQueueEtaSec: () => this.api.getCraftQueueEtaSec(),
      getCraftRoamXpPerHr: () => this.api.getCraftingXpPerUnit(12).roamXpPerHr,
      getTickIntervalSec: () => this.api.getServerTickIntervalSec(),
    });
    if (!built) {
      this.popModal();
      return;
    }

    backdrop.classList.add('open');
    shell?.classList.add('modal-open');
    mainEl?.setAttribute('inert', 'true');
    topEl?.setAttribute('inert', 'true');
    navEl?.setAttribute('inert', 'true');

    sheet.innerHTML = `
      <div class="modal-head">
        <span class="modal-title" id="modal-title-el">${escHtml(built.title)}</span>
        <button class="icon-btn" data-close-modal="1" aria-label="Close modal">${icon('close', 13)}</button>
      </div>
      <div class="modal-body">${built.body}</div>
      ${built.foot ? `<div class="modal-foot">${built.foot}</div>` : ''}
    `;

    const newBody = sheet.querySelector<HTMLElement>('.modal-body');
    if (newBody && !focusInitial) newBody.scrollTop = bodyScroll;

    if (focusInitial) {
      const closeBtn = sheet.querySelector<HTMLElement>('[data-close-modal]');
      (closeBtn ?? sheet).focus();
    } else {
      this.restoreFocusedInput(sheet, focusSnap);
    }
  }

  private handleResult<T>(resOrPromise: AsyncActionResult<T>): void {
    const apply = (res: { ok: boolean; message?: string; requiresAuth?: boolean }) => {
      if (res.requiresAuth) {
        this.pushModal({ type: 'authPrompt', reason: res.message ?? 'Sign in to continue.' });
        return;
      }
      if (res.message) {
        showToast(res.message, res.ok ? 'green' : 'red');
      }
      if (res.ok && typeof this.api.restoreSession !== 'function') {
        void saveJson(this.api.getState());
      }
    };
    if (resOrPromise instanceof Promise) {
      void resOrPromise.then(apply).catch(() => {
        showToast('Action failed. Please try again.', 'red');
      });
      return;
    }
    apply(resOrPromise);
  }

  private findActionTarget(raw: HTMLElement | null, root: HTMLElement): HTMLElement | null {
    let cur: HTMLElement | null = raw;
    while (cur && cur !== root) {
      if (cur.dataset) {
        for (const k of Object.keys(cur.dataset)) {
          if (ACTION_DATASET_KEYS.has(k)) return cur;
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }

  private triggerPullRefresh(scope: 'market' | 'standings'): void {
    void this.api.syncSharedBackend(scope).then((res) => {
      if (scope === 'market') {
        this.marketUi.skeletonLoading = false;
        if (!res.ok) {
          this.marketUi.buyError = 'Could not load Player Market listings. Check your connection and tap Retry.';
        } else {
          this.marketUi.buyError = null;
          showToast(`Market synced (${res.source}).`, 'cyan');
        }
      } else {
        this.hunterUi.standingsLoading = false;
        showToast(`Standings synced (${res.source}).`, 'cyan');
      }
      this.renderAll();
    });
  }

  private bindEvents(): void {
    const root = document.getElementById('app-shell');
    if (!root) return;

    // Accessibility Chrome: Never intercept Ctrl/Cmd+W or fullscreen Escape when no modal is open
    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) return;
      if (this.modalStack.length === 0) {
        return;
      }
      if (e.key === 'Escape' && !document.fullscreenElement) {
        this.popModal();
        return;
      }
      if (e.key === 'Tab') {
        const sheet = document.getElementById('modal-sheet');
        if (!sheet) return;
        const focusables = Array.from(
          sheet.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });

    // Touch swipe gestures for Stage mode cycling, Inventory row lock/junk, and Pull-to-Refresh
    let touchStartX = 0;
    let touchStartY = 0;
    let swipeEl: HTMLElement | null = null;
    const finishTouchDrag = () => {
      if (this.touchDragTimer !== null) {
        window.clearTimeout(this.touchDragTimer);
        this.touchDragTimer = null;
      }
      if (this.isTouchDragging) {
        this.isTouchDragging = false;
        if (this.pendingTickRender) {
          this.pendingTickRender = false;
          this.renderAll();
        }
      }
    };
    root.addEventListener(
      'touchstart',
      (e) => {
        const t = e.touches[0];
        if (!t) return;
        touchStartX = t.clientX;
        touchStartY = t.clientY;
        swipeEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-stage-swipe],[data-swipe-item]') ?? null;
      },
      { passive: true },
    );
    root.addEventListener(
      'touchmove',
      () => {
        this.isTouchDragging = true;
        if (this.touchDragTimer !== null) window.clearTimeout(this.touchDragTimer);
        this.touchDragTimer = window.setTimeout(finishTouchDrag, 1500);
      },
      { passive: true },
    );
    root.addEventListener('touchcancel', finishTouchDrag, { passive: true });
    root.addEventListener(
      'touchend',
      (e) => {
        finishTouchDrag();
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;

        // Pull-to-refresh at scroll top
        const mainEl = document.getElementById('main-content');
        if (dy > 75 && Math.abs(dx) < 40 && mainEl && mainEl.scrollTop <= 2) {
          if (this.activeTab === 'market') {
            this.triggerPullRefresh('market');
            return;
          }
          if (this.activeTab === 'hunter' && this.hunterUi.subView === 'standings') {
            this.triggerPullRefresh('standings');
            return;
          }
        }

        if (!swipeEl) return;
        const el = swipeEl;
        swipeEl = null;

        if (Math.abs(dx) > 52 && Math.abs(dy) < 42) {
          this.suppressNextClickUntil = Date.now() + 250;
          if (el.dataset.stageSwipe) {
            const order: ActivityMode[] = ['roam', 'boss', 'endless', 'extract', 'craft'];
            const cur = this.api.getState().run.viewMode;
            const idx = order.indexOf(cur);
            const next = dx < 0 ? order[(idx + 1) % order.length] : order[(idx - 1 + order.length) % order.length];
            this.api.setViewMode(next);
            audio.playClick();
            showToast(`Stage: ${next.toUpperCase()}`, 'cyan');
            return;
          }
          if (el.dataset.swipeItem) {
            if (dx < 0) {
              this.handleResult(this.api.toggleJunkItem(el.dataset.swipeItem));
            } else {
              this.handleResult(this.api.toggleLockItem(el.dataset.swipeItem));
            }
          }
        }
      },
      { passive: true },
    );

    root.addEventListener('click', async (e) => {
      if (Date.now() < this.suppressNextClickUntil) return;
      if (this.actionInFlight) return;
      if (e.target === document.getElementById('modal-backdrop')) {
        this.popModal();
        return;
      }
      if ((e.target as HTMLElement | null)?.id === 'stage-canvas') {
        const cv = e.target as HTMLCanvasElement;
        const rect = cv.getBoundingClientRect();
        const cx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * cv.width;
        const cy = ((e.clientY - rect.top) / Math.max(1, rect.height)) * cv.height;
        const ghostHandle = this.stage.hitTestGhostRunner(cx, cy);
        if (ghostHandle) {
          audio.playClick();
          this.pushModal({ type: 'profileCard', handle: ghostHandle });
          return;
        }
      }
      const target = this.findActionTarget(e.target as HTMLElement | null, root);
      if (!target) return;

      audio.unlock();
      const d = target.dataset;

      // Title / Start & Tour
      if (d.pickStarter) {
        this.selectedStarterHunter = d.pickStarter as HunterId;
        audio.playClick();
        this.renderTitleOverlay();
        document.querySelector<HTMLButtonElement>('#title-overlay [aria-pressed="true"]')?.focus({ preventScroll: true });
        return;
      }
      if (d.startGame) {
        audio.playActionSkill();
        const res = await this.api.startSession(this.selectedStarterHunter, false);
        this.handleResult(res);
        this.renderTitleOverlay();
        this.renderAll();
        return;
      }
      if (d.startDeferred) {
        audio.playActionSkill();
        const res = await this.api.startSession('vesper', true);
        this.handleResult(res);
        this.renderTitleOverlay();
        this.renderAll();
        return;
      }
      if (d.startTour) {
        this.clearModals();
        this.tourStep = 0;
        this.activeTab = 'home';
        this.renderAll();
        return;
      }
      if (d.tourNext) {
        if (this.tourStep === null) return;
        const next = this.tourStep + 1;
        if (next >= TOUR_STEPS.length) {
          this.tourStep = null;
          this.api.updateSettings({ tourCompleted: true });
          showToast('Tour complete! Good luck out there.', 'green');
        } else {
          this.tourStep = next;
          const tab = TOUR_STEPS[next].tab;
          if (tab) this.activeTab = tab;
          this.renderAll();
        }
        return;
      }
      if (d.tourSkip) {
        this.tourStep = null;
        this.api.updateSettings({ tourCompleted: true });
        this.renderAll();
        return;
      }

      // Navigation
      if (d.goTab) {
        this.activeTab = d.goTab as TabId;
        this.clearModals();
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.goGarage) {
        this.activeTab = 'gear';
        this.gearUi.subView = 'garage';
        this.clearModals();
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.goHunterSub) {
        this.activeTab = 'hunter';
        this.hunterUi.subView = d.goHunterSub as HunterUiState['subView'];
        this.clearModals();
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.goMarketSub) {
        this.activeTab = 'market';
        this.marketUi.lane = d.goMarketSub as MarketUiState['lane'];
        this.clearModals();
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.jumpCraft) {
        this.activeTab = 'home';
        this.api.setViewMode('craft');
        this.clearModals();
        audio.playClick();
        return;
      }
      if (d.quickCraft) {
        this.activeTab = 'home';
        this.api.setViewMode('craft');
        this.homeUi.craftCategory = 'All';
        this.homeUi.craftSearch = d.quickCraft;
        this.clearModals();
        audio.playClick();
        showToast(`Filtered Craft Bench for "${d.quickCraft}"`, 'cyan');
        return;
      }
      if (d.scrollStage) {
        this.activeTab = 'home';
        this.renderAll();
        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (d.exactNum) {
        showToast(`Exact value: ${d.exactNum}`, 'cyan');
        return;
      }

      // Home Mode Controls & QoL
      if (d.resumeLast) {
        this.handleResult(this.api.resumeLastAction());
        return;
      }
      if (d.cyclePinnedGoal) {
        const cur = this.api.getState().run.pinnedGoal?.kind;
        const next =
          cur === 'level'
            ? { kind: 'research' as const, label: 'Research' }
            : cur === 'research'
              ? { kind: 'craft' as const, label: 'Craft' }
              : { kind: 'level' as const, label: 'Next Level' };
        this.api.setPinnedGoal(next);
        return;
      }
      if (d.toggleAutofire) {
        this.handleResult(this.api.toggleAutoActionSkill());
        return;
      }
      if (d.toggleAutoequip) {
        this.handleResult(this.api.toggleAutoEquipUpgrades());
        return;
      }
      if (d.toggleAutorefill) {
        this.handleResult(this.api.toggleAutoRefillConsumables());
        return;
      }
      if (d.toggleAutorepeat) {
        this.handleResult(this.api.toggleAutoRepeatBossEndless());
        return;
      }
      if (d.setAutoSalvage) {
        const lvl = d.setAutoSalvage as Rarity | 'none';
        this.handleResult(this.api.updateSettings({ autoSalvageBelow: lvl }));
        return;
      }
      if (d.lockMutator) {
        this.handleResult(this.api.toggleLockMutator(d.lockMutator as import('./types').SectorMutatorId));
        return;
      }
      if (d.claimMilestone) {
        this.handleResult(this.api.claimMilestone(d.claimMilestone));
        return;
      }
      if (d.toggleMilestones) {
        this.api.toggleMilestonesCollapsed();
        void saveJson(this.api.getState());
        audio.playClick();
        return;
      }
      if (d.dismissMilestones) {
        this.api.dismissMilestones();
        void saveJson(this.api.getState());
        audio.playClick();
        showToast('Milestones updated (tap Target icon in header anytime).', 'cyan');
        return;
      }
      if (d.reopenMilestones) {
        this.api.reopenMilestones();
        void saveJson(this.api.getState());
        audio.playClick();
        return;
      }
      if (d.claimOnboarding) {
        this.handleResult(this.api.claimOnboardingStep());
        return;
      }
      if (d.skipOnboarding) {
        this.handleResult(this.api.skipOnboarding());
        return;
      }
      if (d.restartOnboarding) {
        this.clearModals();
        this.activeTab = 'home';
        this.handleResult(this.api.restartOnboarding());
        return;
      }
      if (d.dismissFirstFive) {
        this.api.dismissFirstFiveMinBanner();
        void saveJson(this.api.getState());
        audio.playClick();
        return;
      }
      if (d.goMilestone || d.goOnboarding) {
        const action = d.goMilestone ?? d.goOnboarding;
        this.clearModals();
        audio.playClick();
        if (action === 'roam') {
          this.activeTab = 'home';
          const st = this.api.getState();
          if (!st.run.running || st.run.activeMode !== 'roam') this.api.startMode('roam');
          else this.api.setViewMode('roam');
        } else if (action === 'gear_inv') {
          this.activeTab = 'gear';
          this.gearUi.subView = 'inventory';
        } else if (action === 'crack_cache') {
          this.activeTab = 'home';
          this.pushModal({ type: 'crackCache' });
        } else if (action === 'boss') {
          this.activeTab = 'home';
          this.api.setViewMode('boss');
        } else if (action === 'craft') {
          this.activeTab = 'home';
          this.api.setViewMode('craft');
        } else if (action === 'endless') {
          this.activeTab = 'home';
          this.api.setViewMode('endless');
        } else if (action === 'dispatch') {
          this.activeTab = 'home';
          this.pushModal({ type: 'dispatch' });
        } else if (action === 'research') {
          this.activeTab = 'hunter';
          this.hunterUi.subView = 'research';
        } else if (action === 'market') {
          this.activeTab = 'market';
          this.marketUi.lane = 'buy';
        } else if (action === 'cache_rank') {
          this.activeTab = 'hunter';
          this.hunterUi.subView = 'rank';
        }
        this.renderAll();
        return;
      }
      if (d.viewMode) {
        this.activeTab = 'home';
        const nextMode = d.viewMode as ActivityMode;
        if (nextMode === 'roam') {
          const st = this.api.getState();
          const alreadyRoaming = st.run.running && st.run.activeMode === 'roam';
          if (alreadyRoaming) {
            this.api.setViewMode('roam');
          } else if (st.run.viewMode !== 'roam') {
            this.handleResult(this.api.startMode('roam'));
          }
          this.pushModal({ type: 'areaPicker' });
        } else {
          this.api.setViewMode(nextMode);
        }
        audio.playClick();
        return;
      }
      if (d.startMode) {
        this.handleResult(this.api.startMode(d.startMode as ActivityMode));
        if (this.activeModal?.type === 'switchAction') this.popModal();
        return;
      }
      if (d.stopMode) {
        this.handleResult(this.api.stopActiveMode());
        return;
      }
      if (d.leaveBoss) {
        this.handleResult(this.api.leaveBossFight());
        return;
      }
      if (d.resurrectNow) {
        this.handleResult(this.api.resurrectNow());
        return;
      }
      if (d.triggerSkill) {
        this.handleResult(this.api.triggerActionSkill());
        return;
      }
      if (d.toggleActionSkill) {
        this.handleResult(this.api.toggleActionSkillSelected());
        return;
      }
      if (d.useBelt) {
        this.handleResult(this.api.useBeltSlot(d.useBelt as 'pre' | 'mid' | 'emergency'));
        return;
      }
      if (d.useStack) {
        this.handleResult(this.api.useStackItem(d.useStack));
        return;
      }
      if (d.openBeltLedger) {
        this.pushModal({ type: 'beltSlotLedger', role: d.openBeltLedger as 'pre' | 'mid' | 'emergency' });
        return;
      }
      if (d.clearBelt) {
        this.handleResult(this.api.assignBeltSlot(d.clearBelt as 'pre' | 'mid' | 'emergency', null));
        return;
      }
      if (d.encChoice) {
        audio.playClick();
        this.handleResult(this.api.resolveEncounterChoice(d.encChoice));
        return;
      }
      if (d.dismissEncounter) {
        audio.playClick();
        this.handleResult(this.api.dismissEncounter());
        return;
      }
      if (d.rerollMutator) {
        audio.playClick();
        this.handleResult(this.api.rerollSectorMutators());
        return;
      }
      if (d.cycleSubzone) {
        audio.playClick();
        this.handleResult(this.api.cycleSubZone());
        return;
      }
      if (d.setRisk) {
        this.handleResult(this.api.setRiskSetting(d.setRisk as RiskSetting));
        return;
      }
      if (d.dismissDisplacement) {
        this.api.dismissDisplacement();
        return;
      }
      if (d.dismissResearch) {
        this.api.dismissResearchCompletion();
        return;
      }
      if (d.dismissMajor) {
        this.api.dismissMajorLoot();
        return;
      }
      if (d.equipMajor) {
        this.handleResult(this.api.equipItem(d.equipMajor));
        this.api.dismissMajorLoot();
        return;
      }
      if (d.salvageMajor) {
        confirmGate.tap(
          `salv_major_${d.salvageMajor}`,
          () => {
            void (async () => {
              const it = this.api.getState().inventory.find((x) => x.id === d.salvageMajor);
              if (it?.locked) {
                const unlockRes = await this.api.toggleLockItem(it.id);
                if (!unlockRes.ok) {
                  this.handleResult(unlockRes);
                  return;
                }
              }
              this.handleResult(await this.api.salvageItem(d.salvageMajor!));
            })();
          },
          () => this.renderAll(),
        );
        return;
      }
      if (d.salvageFeed) {
        confirmGate.tap(`salv_feed_${d.salvageFeed}`, () => this.handleResult(this.api.salvageItem(d.salvageFeed!)), () => this.renderAll());
        return;
      }
      if (d.salvageCrack) {
        confirmGate.tap(
          `salv_crack_${d.salvageCrack}`,
          () => {
            void Promise.resolve(this.api.salvageItem(d.salvageCrack!)).then((res) => {
              this.handleResult(res);
              if (res.ok && this.activeModal?.type === 'crackCache' && this.activeModal.revealed) {
                this.activeModal.revealSettled = true;
                this.activeModal.revealed = this.activeModal.revealed.filter((x) => x.id !== d.salvageCrack);
                this.renderModalSheet(false);
              }
            });
          },
          () => {
            if (this.activeModal?.type === 'crackCache') {
              this.activeModal.revealSettled = true;
            }
            this.renderModalSheet(false);
          },
        );
        return;
      }
      if (d.bankEndless) {
        this.handleResult(this.api.bankEndlessAndLeave());
        return;
      }
      if (d.extractSite) {
        this.handleResult(this.api.setExtractConfig(d.extractSite, this.api.getState().run.extractMethod));
        return;
      }
      if (d.extractMethod) {
        this.handleResult(this.api.setExtractConfig(this.api.getState().run.extractSiteId, d.extractMethod as 'surface' | 'deep'));
        return;
      }
      if (d.resumeExtract) {
        this.handleResult(this.api.resumeExtract());
        return;
      }
      if (d.abandonExtract) {
        this.handleResult(this.api.abandonExtract());
        return;
      }
      if (d.expandRecipes) {
        this.homeUi.craftExpanded = true;
        this.renderAll();
        return;
      }
      if (d.craftCat) {
        if (d.resetFilters) {
          this.homeUi.craftSearch = '';
          this.homeUi.craftOnlyCraftable = false;
        }
        this.homeUi.craftCategory = d.craftCat;
        this.renderAll();
        return;
      }
      if (d.craftQty) {
        this.homeUi.craftQty = Number(d.craftQty) || 1;
        this.renderAll();
        return;
      }
      if (d.queueRecipe) {
        this.handleResult(this.api.queueCraftRecipe(d.queueRecipe, this.homeUi.craftQty));
        if (this.activeModal?.type === 'recipeInspect') this.popModal();
        return;
      }
      if (d.repeatCraft) {
        this.handleResult(this.api.repeatLastCraft());
        return;
      }
      if (d.moveJob) {
        const [jobId, dirStr] = d.moveJob.split(':');
        this.handleResult(this.api.moveCraftJob(jobId, Number(dirStr) === -1 ? -1 : 1));
        return;
      }
      if (d.toggleLegacy) {
        this.handleResult(this.api.toggleLegacyRecipes());
        return;
      }
      if (d.favRecipe) {
        this.handleResult(this.api.toggleFavoriteRecipe(d.favRecipe));
        return;
      }
      if (d.cancelJob) {
        confirmGate.tap(`cancel_job_${d.cancelJob}`, () => this.handleResult(this.api.cancelCraftJob(d.cancelJob!)), () => this.renderAll());
        return;
      }
      if (d.workService) {
        this.handleResult(this.api.workServiceJob(d.workService));
        return;
      }
      if (d.workBenchInstead) {
        this.handleResult(this.api.workBenchInstead());
        return;
      }
      if (d.triggerOverclock) {
        this.handleResult(this.api.triggerFixerOverclock());
        return;
      }
      if (d.bankAdBench) {
        void this.withRewardedAdPause(async () => {
          const adRes = await getPlatformAdapter().showRewardedAd('bench_time_bank_1h');
          if (adRes.rewarded) {
            this.handleResult(this.api.bankAdBenchTime(adRes.adUnitId));
          } else {
            showToast(rewardedAdFailureToast(adRes, 'Bench work continues as normal.'), 'amber');
          }
        });
        return;
      }
      if (d.claimCraft) {
        this.handleResult(this.api.claimReadyCraftJobs());
        return;
      }

      // Modals & Modal Helpers
      if (d.toggleMute || d.toggleMasterMute) {
        const s = this.api.getState().settings;
        const nextMuted = !s.muted;
        this.api.updateSettings({ muted: nextMuted });
        showToast(nextMuted ? 'Audio muted.' : 'Audio unmuted.', 'cyan');
        return;
      }
      if (d.attackWorldBoss) {
        const res = await this.api.attackWorldBoss();
        if (res.ok && res.data && this.activeModal?.type === 'worldBoss') {
          this.activeModal.lastHitDmg = res.data.dmg;
          this.activeModal.lastHitCrit = res.data.isCrit;
        }
        this.handleResult(res);
        this.renderModalSheet(false);
        return;
      }
      if (d.toggleTickLog) {
        this.homeUi.tickLogExpanded = !this.homeUi.tickLogExpanded;
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.openMaker) {
        this.pushModal({ type: 'manufacturerDetail', makerId: d.openMaker as ManufacturerId });
        audio.playClick();
        return;
      }
      if (d.closeModal) {
        this.popModal();
        return;
      }
      if (d.openStat) {
        if (this.activeModal?.type === 'statBreakdown') {
          this.activeModal.focusStat = d.openStat as RundownStatKey;
          this.renderModalSheet(false);
        } else {
          this.pushModal({ type: 'statBreakdown', focusStat: d.openStat as RundownStatKey });
        }
        audio.playClick();
        return;
      }
      if (d.openModal) {
        this.pushModal({ type: d.openModal } as Exclude<ModalSpec, null>);
        if (d.openModal === 'worldBoss') {
          void this.api.syncSharedBackend('worldBoss').then(() => {
            if (this.activeModal?.type === 'worldBoss') this.renderModalSheet(false);
          });
        }
        audio.playClick();
        return;
      }
      if (d.infoPill) {
        this.pushModal({ type: 'infoPill', kind: d.infoPill as import('./ui/modals').InfoPillKind });
        audio.playClick();
        return;
      }
      if (d.inspect) {
        this.pushModal({ type: 'inspectItem', itemId: d.inspect });
        return;
      }
      if (d.inspectListing) {
        this.pushModal({ type: 'inspectListing', listingId: d.inspectListing });
        return;
      }
      if (d.inspectStack) {
        this.pushModal({ type: 'stackInspect', stackId: d.inspectStack });
        return;
      }
      if (d.inspectRecipe) {
        this.pushModal({ type: 'recipeInspect', recipeId: d.inspectRecipe });
        return;
      }
      if (d.inspectCourse) {
        this.pushModal({ type: 'courseDetail', courseId: d.inspectCourse });
        return;
      }
      if (d.inspectProof !== undefined) {
        this.pushModal({ type: 'proofInspect', proofIdx: Number(d.inspectProof) });
        return;
      }
      if (d.togglePinProof !== undefined) {
        this.handleResult(this.api.togglePinnedProof(Number(d.togglePinProof)));
        this.renderModalSheet(false);
        return;
      }
      if (d.togglePinWeapon) {
        this.handleResult(this.api.togglePinnedProof(d.togglePinWeapon));
        return;
      }
      if (d.openWeaponShowcase) {
        this.pushModal({ type: 'weaponShowcase', itemId: d.openWeaponShowcase });
        return;
      }
      if (d.showcaseFire) {
        weaponShowcase.triggerBurst(d.showcaseFire);
        const st = this.api.getState();
        const it =
          st.inventory.find((i) => i.id === d.showcaseFire) ??
          st.recentDrops.find((i) => i.id === d.showcaseFire) ??
          st.market.listings.find((l) => l.gearData?.id === d.showcaseFire)?.gearData;
        audio.playWeaponFire(it?.manufacturer ?? 'ironwood', it?.weaponType ?? 'Shotgun', it?.element ?? 'kinetic');
        return;
      }
      if (d.openSlotPicker) {
        this.pushModal({ type: 'slotPicker', slot: d.openSlotPicker as GearSlot });
        return;
      }
      if (d.slotGrid && this.activeModal?.type === 'slotPicker') {
        this.activeModal.gridMode = !this.activeModal.gridMode;
        this.renderModalSheet(false);
        return;
      }
      if (d.openProfile) {
        const handle = d.openProfile;
        const st = this.api.getState();
        const playerId = st.livePlayerIdByHandle?.[handle] ?? (handle === `@${st.account.handle}` ? st.account.id : undefined);
        if (playerId && typeof this.api.fetchPublicProfile === 'function') {
          this.pushModal({ type: 'profileCard', handle, playerId, loading: true });
          void this.api.fetchPublicProfile(playerId).then((liveProfile) => {
            const top = this.activeModal;
            if (top && top.type === 'profileCard' && top.handle === handle) {
              top.loading = false;
              top.liveProfile = liveProfile;
              this.renderModalSheet(false);
            }
          });
        } else {
          this.pushModal({ type: 'profileCard', handle });
        }
        return;
      }
      if (d.copyBuild) {
        const snap = this.api.exportBuildSnapshot();
        void navigator.clipboard?.writeText(snap).catch(() => {});
        showToast('Build snapshot copied!', 'green');
        return;
      }
      if (d.copyLog) {
        const summary = this.api
          .getState()
          .activityLog.slice(0, 25)
          .map((l) => `[${l.tag}] ${l.text}${l.odds ? ` (${l.odds})` : ''}`)
          .join('\n');
        void navigator.clipboard?.writeText(summary).catch(() => {});
        showToast('Copied recent run summary!', 'green');
        return;
      }
      if (d.oddsTip && this.activeModal?.type === 'activityLog') {
        this.activeModal.oddsTipId = this.activeModal.oddsTipId === d.oddsTip ? undefined : d.oddsTip;
        this.renderModalSheet(false);
        return;
      }

      // Gear Actions
      if (d.bagTools) {
        this.gearUi.toolsOpen = !this.gearUi.toolsOpen;
        this.renderAll();
        return;
      }
      if (d.gearSub) {
        this.gearUi.subView = d.gearSub as GearUiState['subView'];
        this.renderAll();
        return;
      }
      if (d.equipItem) {
        const slotOverride = this.activeModal?.type === 'slotPicker' ? this.activeModal.slot : undefined;
        const res = await this.api.equipItem(d.equipItem, slotOverride);
        this.handleResult(res);
        if (res.ok) {
          if (this.activeModal?.type === 'slotPicker' || this.activeModal?.type === 'inspectItem') {
            this.popModal();
          } else if (this.activeModal?.type === 'crackCache') {
            this.activeModal.revealSettled = true;
            this.syncCrackCacheEquipButtons();
          }
        }
        return;
      }
      if (d.unequipSlot) {
        const res = await this.api.unequipSlot(d.unequipSlot as GearSlot);
        this.handleResult(res);
        if (res.ok) this.popModal();
        return;
      }
      if (d.lockItem) {
        const res = await this.api.toggleLockItem(d.lockItem);
        this.handleResult(res);
        if (this.activeModal?.type === 'inspectItem') this.renderModalSheet(false);
        return;
      }
      if (d.junkItem) {
        this.handleResult(this.api.toggleJunkItem(d.junkItem));
        return;
      }
      if (d.salvageJunk) {
        confirmGate.tap('salv_all_junk', () => this.handleResult(this.api.salvageAllJunk()), () => this.renderAll());
        return;
      }
      if (d.sellJunk) {
        confirmGate.tap('sell_all_junk', () => this.handleResult(this.api.sellAllJunk()), () => this.renderAll());
        return;
      }
      if (d.saveInvPreset) {
        const parts: string[] = [];
        if (this.gearUi.filterRarity !== 'all') parts.push(this.gearUi.filterRarity);
        if (this.gearUi.filterSlot !== 'all') parts.push(this.gearUi.filterSlot);
        if (this.gearUi.filterElement !== 'all') parts.push(this.gearUi.filterElement);
        if (this.gearUi.filterLock === 'junk') parts.push('Junk');
        const label = (this.gearUi.search || parts.join(' ') || `Preset ${this.api.getState().savedInvPresets.length + 1}`).slice(0, 14);
        this.handleResult(
          this.api.saveInvPreset({
            name: label,
            search: this.gearUi.search,
            filterRarity: this.gearUi.filterRarity,
            filterSlot: this.gearUi.filterSlot,
            filterElement: this.gearUi.filterElement,
            junkOnly: this.gearUi.filterLock === 'junk',
          }),
        );
        return;
      }
      if (d.applyInvPreset) {
        const p = this.api.getState().savedInvPresets.find((x) => x.id === d.applyInvPreset);
        if (p) {
          this.gearUi.search = p.search;
          this.gearUi.filterRarity = p.filterRarity;
          this.gearUi.filterSlot = p.filterSlot;
          this.gearUi.filterElement = p.filterElement;
          this.gearUi.filterLock = p.junkOnly ? 'junk' : 'all';
          this.gearUi.invScrollTop = 0;
          this.renderAll();
        }
        return;
      }
      if (d.delInvPreset) {
        this.handleResult(this.api.deleteInvPreset(d.delInvPreset));
        return;
      }
      if (d.resetInvFilters) {
        this.gearUi.search = '';
        this.gearUi.filterRarity = 'all';
        this.gearUi.filterSlot = 'all';
        this.gearUi.filterElement = 'all';
        this.gearUi.filterMaker = 'all';
        this.gearUi.filterLock = 'all';
        this.gearUi.invScrollTop = 0;
        this.renderAll();
        return;
      }
      if (d.quickCompare) {
        this.gearUi.compareMode = true;
        if (!this.gearUi.compareIds.includes(d.quickCompare)) {
          this.gearUi.compareIds = [...this.gearUi.compareIds.slice(-1), d.quickCompare];
        }
        this.renderAll();
        return;
      }
      if (d.salvageItem) {
        confirmGate.tap(
          `salv_${d.salvageItem}`,
          () => {
            void Promise.resolve(this.api.salvageItem(d.salvageItem!)).then((res) => {
              this.handleResult(res);
              if (res.ok) this.popModal();
            });
          },
          () => this.renderModalSheet(false),
        );
        return;
      }
      if (d.pickReforgeAffix && this.activeModal?.type === 'inspectItem') {
        this.activeModal.selectedAffixId = d.pickReforgeAffix;
        this.renderModalSheet(false);
        return;
      }
      if (d.confirmReforge) {
        const affixId =
          d.affixId || (this.activeModal?.type === 'inspectItem' ? this.activeModal.selectedAffixId : undefined);
        confirmGate.tap(
          `reforge_${d.confirmReforge}`,
          () => {
            void Promise.resolve(this.api.reforgeItem(d.confirmReforge!, affixId)).then((res) => {
              this.handleResult(res);
              if (this.activeModal?.type === 'inspectItem') {
                this.activeModal.selectedAffixId = undefined;
                this.renderModalSheet(false);
              }
            });
          },
          () => this.renderModalSheet(false),
        );
        return;
      }
      if (d.reforgeItem) {
        const affixId =
          d.affixId || (this.activeModal?.type === 'inspectItem' ? this.activeModal.selectedAffixId : undefined);
        const res = await this.api.reforgeItem(d.reforgeItem, affixId);
        this.handleResult(res);
        if (this.activeModal?.type === 'inspectItem') {
          this.activeModal.selectedAffixId = undefined;
          this.renderModalSheet(false);
        }
        return;
      }
      if (d.recalShield) {
        this.handleResult(this.api.recalibrateShield(d.recalShield));
        return;
      }
      if (d.savePreset) {
        this.handleResult(this.api.savePreset(d.savePreset));
        return;
      }
      if (d.switchPreset) {
        this.handleResult(this.api.loadPreset(d.switchPreset));
        return;
      }
      if (d.createPreset) {
        const inp = document.getElementById('preset-name-inp') as HTMLInputElement | null;
        this.handleResult(this.api.createPreset(inp?.value ?? 'New Preset'));
        this.popModal();
        return;
      }
      if (d.renamePreset) {
        const inp = document.getElementById('preset-rename-inp') as HTMLInputElement | null;
        const res = await this.api.renamePreset(d.renamePreset, inp?.value ?? '');
        this.handleResult(res);
        if (res.ok) this.popModal();
        return;
      }
      if (d.deletePreset) {
        confirmGate.tap(`del_preset_${d.deletePreset}`, () => this.handleResult(this.api.deletePreset(d.deletePreset!)), () => this.renderAll());
        return;
      }
      if (d.equipVehicle !== undefined) {
        this.handleResult(this.api.equipVehicle(d.equipVehicle || null));
        return;
      }
      if (d.refuelVeh) {
        this.handleResult(this.api.refuelVehicle(d.refuelVeh));
        return;
      }
      if (d.repairVeh) {
        this.handleResult(this.api.repairVehicleSelf(d.repairVeh));
        return;
      }
      if (d.benchRepairVeh) {
        this.handleResult(this.api.queueVehicleRepairBench(d.benchRepairVeh));
        return;
      }
      if (d.toggleCompare) {
        this.gearUi.compareMode = !this.gearUi.compareMode;
        this.gearUi.compareIds = [];
        this.renderAll();
        return;
      }
      if (d.comparePick) {
        const id = d.comparePick;
        if (this.gearUi.compareIds.includes(id)) {
          this.gearUi.compareIds = this.gearUi.compareIds.filter((x) => x !== id);
        } else {
          this.gearUi.compareIds = [...this.gearUi.compareIds.slice(-1), id];
        }
        this.renderAll();
        return;
      }
      if (d.toggleGrid) {
        const grid = this.gearUi.gridMode;
        const item = Math.floor(this.gearUi.invScrollTop / bagPitch(grid)) * (grid ? 2 : 1);
        this.gearUi.gridMode = !grid;
        this.gearUi.invScrollTop = Math.floor(item / (grid ? 1 : 2)) * bagPitch(!grid);
        this.renderAll();
        return;
      }
      if (d.bulkSalvage) {
        const r = d.bulkSalvage as Rarity;
        confirmGate.tap(`bulk_salvage_${r}`, () => this.handleResult(this.api.bulkSalvage(r)), () => this.renderAll());
        return;
      }
      if (d.assignBelt) {
        const [role, stkId] = d.assignBelt.split(':') as ['pre' | 'mid' | 'emergency', string];
        this.handleResult(this.api.assignBeltSlot(role, stkId));
        return;
      }

      // Market Actions
      if (d.marketLane) {
        this.marketUi.lane = d.marketLane as MarketUiState['lane'];
        this.renderAll();
        return;
      }
      if (d.refreshMarket || d.pullRefresh === 'market') {
        this.triggerPullRefresh('market');
        return;
      }
      if (d.toggleWatchOnly) {
        this.marketUi.watchOnly = !this.marketUi.watchOnly;
        this.renderAll();
        return;
      }
      if (d.toggleWatchlist) {
        this.handleResult(this.api.toggleWatchlist(d.toggleWatchlist));
        return;
      }
      if (d.resetMktFilters) {
        this.marketUi.buySearch = '';
        this.marketUi.buyCat = 'all';
        this.marketUi.buyRarity = 'all';
        this.marketUi.buyElement = 'all';
        this.marketUi.buyMaker = 'all';
        this.marketUi.buyMaxPrice = 0;
        this.marketUi.watchOnly = false;
        this.renderAll();
        return;
      }
      if (d.retryBuy) {
        this.marketUi.buyError = null;
        this.marketUi.skeletonLoading = true;
        this.renderAll();
        this.triggerPullRefresh('market');
        return;
      }
      if (d.simBuyErr) {
        this.marketUi.buyError = 'Relay timeout (simulated) — tap Retry Fetch to reconnect.';
        this.renderAll();
        return;
      }
      if (d.mktMore) {
        this.marketUi.buyPage += 1;
        this.renderAll();
        return;
      }
      if (d.sellSub) {
        this.marketUi.sellSub = d.sellSub as MarketUiState['sellSub'];
        this.renderAll();
        return;
      }
      if (d.sellKind) {
        this.marketUi.sellKind = d.sellKind as MarketUiState['sellKind'];
        this.marketUi.sellItemId = '';
        this.marketUi.sellQty =
          this.marketUi.sellKind === 'scrap'
            ? Math.min(50, Math.max(1, Math.floor(this.api.getState().wallet.scrap)))
            : 1;
        this.marketUi.sellPrice = 0;
        this.renderAll();
        return;
      }
      if (d.sellMax) {
        this.marketUi.sellQty = Math.max(1, Number(d.sellMax) || 1);
        this.renderAll();
        return;
      }
      if (d.relistLast) {
        this.handleResult(this.api.relistLastCanceled());
        return;
      }
      if (d.retrySell) {
        this.marketUi.sellError = null;
        this.renderAll();
        return;
      }
      if (d.listItem) {
        this.handleResult(this.api.listItemOnMarket(d.listItem, this.marketUi.sellPrice || 500));
        return;
      }
      if (d.listStack) {
        this.handleResult(this.api.listStackOnMarket(d.listStack, this.marketUi.sellQty, this.marketUi.sellPrice || 160));
        return;
      }
      if (d.listScrap) {
        this.handleResult(this.api.listScrapOnMarket(this.marketUi.sellQty, this.marketUi.sellPrice || 5));
        return;
      }
      if (d.listCore) {
        this.handleResult(this.api.listCoreOnMarket(this.marketUi.sellQty, this.marketUi.sellPrice || 2500));
        return;
      }
      if (d.listSkin) {
        this.handleResult(this.api.listSkinOnMarket(d.listSkin, this.marketUi.sellPrice || 2000));
        return;
      }
      if (d.cancelListing) {
        confirmGate.tap(`cancel_lst_${d.cancelListing}`, () => this.handleResult(this.api.cancelMyListing(d.cancelListing!)), () => this.renderAll());
        return;
      }
      if (d.buyListing) {
        const price = Number(d.listingPrice || 0);
        const exec = async () => {
          const res = await this.api.buyMarketListing(d.buyListing!);
          this.handleResult(res);
          if (res.ok) this.popModal();
        };
        if (price >= 5000) {
          confirmGate.tap(`buy_mkt_${d.buyListing}`, exec, () => this.renderModalSheet(false));
        } else {
          exec();
        }
        return;
      }
      if (d.stapleQty) {
        this.marketUi.stapleBulkQty = Number(d.stapleQty) || 1;
        this.renderAll();
        return;
      }
      if (d.buyStaple) {
        this.handleResult(this.api.buyVendorStaple(d.buyStaple, this.marketUi.stapleBulkQty));
        return;
      }
      if (d.buyCap) {
        this.handleResult(this.api.buyVendorToCap(d.buyCap));
        return;
      }
      if (d.buyDaily) {
        this.handleResult(this.api.buyVendorDaily());
        return;
      }
      if (d.buyRotating) {
        this.handleResult(this.api.buyVendorRotating(d.buyRotating));
        return;
      }
      if (d.vendorSell) {
        confirmGate.tap(`vend_sell_${d.vendorSell}`, () => this.handleResult(this.api.vendorBuybackItem(d.vendorSell!)), () => this.renderAll());
        return;
      }
      if (d.vendorSellStack) {
        this.handleResult(this.api.vendorSellStack(d.vendorSellStack, 1));
        return;
      }
      if (d.vendorSellAll) {
        confirmGate.tap('vendor_sell_all', () => this.handleResult(this.api.vendorSellAllStacks()), () => this.renderAll());
        return;
      }
      if (d.togglePostTicket) {
        this.marketUi.postOpen = !this.marketUi.postOpen;
        this.renderAll();
        return;
      }
      if (d.submitTicket) {
        const board = d.submitTicket as 'repair' | 'shield';
        const st = this.api.getState();
        const fallbackId = board === 'repair' ? st.vehicles[0]?.id ?? '' : st.inventory.find((i) => i.slot === 'shield')?.id ?? '';
        const targetId = this.marketUi.postTargetId || fallbackId;
        const res = await this.api.postServiceTicketWithTip(
          board,
          targetId,
          this.marketUi.postReward,
          this.marketUi.postTip ?? 75,
          this.marketUi.recalToBehavior,
        );
        this.handleResult(res);
        if (res.ok) this.marketUi.postOpen = false;
        return;
      }
      if (d.toggleMyTickets) {
        this.marketUi.boardMineOnly = !this.marketUi.boardMineOnly;
        this.renderAll();
        return;
      }
      if (d.cancelTicket) {
        confirmGate.tap(`cancel_tkt_${d.cancelTicket}`, () => this.handleResult(this.api.cancelServiceTicket(d.cancelTicket!)), () => this.renderAll());
        return;
      }
      if (d.reclaimTicket) {
        this.handleResult(this.api.reclaimExpiredTicket(d.reclaimTicket));
        return;
      }
      if (d.selfRecal) {
        this.handleResult(this.api.recalibrateShield(d.selfRecal, this.marketUi.recalToBehavior));
        return;
      }
      if (d.benchRecal) {
        this.handleResult(this.api.queueShieldRecalBench(d.benchRecal, this.marketUi.recalToBehavior));
        return;
      }
      if (d.deliverTicket) {
        this.handleResult(this.api.acceptAndDeliverTicket(d.deliverTicket));
        return;
      }
      if (d.repMaker) {
        this.marketUi.repMaker = d.repMaker as ManufacturerId;
        this.renderAll();
        return;
      }
      if (d.repRankup) {
        const mk = d.repRankup as ManufacturerId;
        confirmGate.tap(`rep_rankup_${mk}`, () => this.handleResult(this.api.rankUpManufacturer(mk)), () => this.renderAll());
        return;
      }
      if (d.buyRepShelf) {
        this.handleResult(this.api.buyRepShelfItem(d.buyRepShelf));
        return;
      }
      if (d.repTurnin) {
        const [maker, itemId] = d.repTurnin.split(':') as [ManufacturerId, string];
        confirmGate.tap(`rep_turnin_${itemId}`, () => this.handleResult(this.api.turnInRepGear(maker, itemId)), () => this.renderAll());
        return;
      }
      if (d.openRank4Crate) {
        this.handleResult(this.api.openRank4Crate(d.openRank4Crate as ManufacturerId));
        return;
      }
      if (d.claimRepCrate) {
        this.handleResult(this.api.claimWeeklyRepCrate());
        return;
      }
      if (d.claimRepSig) {
        const sigMaker = d.claimRepSig !== '1' ? (d.claimRepSig as ManufacturerId) : undefined;
        this.handleResult(this.api.claimWeeklySignatureOrder(sigMaker));
        return;
      }

      // Hunter Actions
      if (d.hunterSub) {
        this.hunterUi.subView = d.hunterSub as HunterUiState['subView'];
        this.renderAll();
        return;
      }
      if (d.refreshStandings || d.pullRefresh === 'standings') {
        this.triggerPullRefresh('standings');
        return;
      }
      if (d.confirmStarter) {
        this.handleResult(this.api.confirmStarterHunter(d.confirmStarter as HunterId));
        return;
      }
      if (d.dismissStarter) {
        this.api.dismissStarterBanner();
        return;
      }
      if (d.confirmSwitchHunter) {
        const targetId = d.confirmSwitchHunter as HunterId;
        if (targetId === this.api.getState().activeHunterId) return;
        this.pushModal({ type: 'hunterSwitchConfirm', hunterId: targetId });
        return;
      }
      if (d.switchHunter) {
        this.hunterUi.selectedNodeId = null;
        this.hunterUi.previewSkinId = null;
        this.hunterUi.plannerMode = false;
        this.hunterUi.plannerRanks = {};
        this.hunterUi.activeTemplateId = null;
        this.handleResult(this.api.switchHunter(d.switchHunter as HunterId));
        if (this.activeModal?.type === 'hunterSwitchConfirm') this.popModal();
        return;
      }
      if (d.selectSkillNode) {
        this.hunterUi.selectedNodeId = d.selectSkillNode;
        this.renderAll();
        return;
      }
      if (d.spendSkill) {
        const count = d.spendCount ? Math.max(1, Number(d.spendCount)) : 1;
        this.handleResult(this.api.spendSkillPoint(d.spendSkill, count));
        return;
      }
      if (d.togglePlanner) {
        this.hunterUi.plannerMode = !this.hunterUi.plannerMode;
        const h = this.api.getState().hunters[this.api.getState().activeHunterId];
        this.hunterUi.plannerRanks = this.hunterUi.plannerMode ? { ...h.skillRanks } : {};
        if (!this.hunterUi.plannerMode) this.hunterUi.plannerLv100 = false;
        this.renderAll();
        return;
      }
      if (d.togglePlanLv100) {
        this.hunterUi.plannerLv100 = !this.hunterUi.plannerLv100;
        this.renderAll();
        return;
      }
      if (d.resetPlanner) {
        const h = this.api.getState().hunters[this.api.getState().activeHunterId];
        this.hunterUi.plannerRanks = { ...h.skillRanks };
        this.renderAll();
        return;
      }
      if (d.applyPlanner) {
        const res = await this.api.applyPlannedSkills(this.hunterUi.plannerRanks);
        this.handleResult(res);
        if (res.ok) {
          this.hunterUi.plannerMode = false;
          this.hunterUi.plannerLv100 = false;
          this.hunterUi.plannerRanks = {};
        }
        return;
      }
      if (d.skillTemplate) {
        const tplId = d.skillTemplate as SkillTemplateId;
        this.hunterUi.activeTemplateId = this.hunterUi.activeTemplateId === tplId ? null : tplId;
        const tpls = SKILL_BUILD_TEMPLATES[this.api.getState().activeHunterId];
        const tpl = tpls.find((x) => x.id === tplId);
        if (tpl && this.hunterUi.activeTemplateId) {
          this.hunterUi.selectedNodeId = tpl.nodeIds[0] ?? null;
        }
        this.renderAll();
        return;
      }
      if (d.planInc) {
        const st = this.api.getState();
        const h = st.hunters[st.activeHunterId];
        const tree = HUNTER_SKILL_TREES[h.id];
        const node = tree.find((n) => n.id === d.planInc);
        if (node) {
          const curRk = this.hunterUi.plannerRanks[node.id] ?? 0;
          const spent = tree.reduce((a, n) => a + (this.hunterUi.plannerRanks[n.id] ?? 0) * n.pointCost, 0);
          const pool = this.hunterUi.plannerLv100 ? 99 : getHunterSkillPointPool(st.account.level).total;
          const unspent = Math.max(0, pool - spent);
          const parentOk = node.parentIds.length === 0 || node.parentIds.some((pid) => (this.hunterUi.plannerRanks[pid] ?? 0) > 0);
          const add = d.spendCount ? Math.max(1, Number(d.spendCount)) : 1;
          const maxAdd = Math.min(add, node.maxRank - curRk, Math.floor(unspent / node.pointCost));
          if (maxAdd > 0 && spent >= node.requiresPts && parentOk) {
            this.hunterUi.plannerRanks[node.id] = curRk + maxAdd;
            this.renderAll();
          }
        }
        return;
      }
      if (d.planDec) {
        const st = this.api.getState();
        const h = st.hunters[st.activeHunterId];
        const committed = this.hunterUi.plannerLv100 ? 0 : (h.skillRanks[d.planDec] ?? 0);
        const curRk = this.hunterUi.plannerRanks[d.planDec] ?? committed;
        if (curRk > committed) {
          this.hunterUi.plannerRanks[d.planDec] = curRk - 1;
          this.renderAll();
        }
        return;
      }
      if (d.respecSkills) {
        confirmGate.tap('respec_skills', () => this.handleResult(this.api.respecHunterSkills()), () => this.renderAll());
        return;
      }
      if (d.enrollRes) {
        const cid = d.enrollRes;
        if (d.hasActive) {
          confirmGate.tap(
            `enroll_overwrite_${cid}`,
            () => {
              this.handleResult(this.api.enrollResearch(cid));
              if (this.activeModal?.type === 'courseDetail') this.popModal();
            },
            () => this.renderAll(),
          );
        } else {
          this.handleResult(this.api.enrollResearch(cid));
          if (this.activeModal?.type === 'courseDetail') this.popModal();
        }
        return;
      }
      if (d.cancelRes) {
        confirmGate.tap(
          'cancel_research',
          () => {
            this.handleResult(this.api.cancelResearch());
            if (this.activeModal?.type === 'courseDetail') this.popModal();
          },
          () => this.renderAll(),
        );
        return;
      }
      if (d.spendToken) {
        this.handleResult(this.api.spendCacheRankToken(d.spendToken));
        return;
      }
      if (d.claimWeekly) {
        this.handleResult(this.api.claimWeeklyEarnings());
        return;
      }
      if (d.toggleRace) {
        this.hunterUi.expandedRaceId = this.hunterUi.expandedRaceId === d.toggleRace ? null : d.toggleRace;
        this.renderAll();
        return;
      }
      if (d.previewSkin) {
        this.hunterUi.previewSkinId = d.previewSkin;
        this.renderAll();
        return;
      }
      if (d.toggleSkin) {
        this.handleResult(this.api.buyOrToggleSkin(d.toggleSkin));
        return;
      }
      if (d.setTint) {
        this.handleResult(this.api.setHunterTint(d.setTint as TintId));
        return;
      }
      if (d.linkProvider) {
        const prov = d.linkProvider as 'google' | 'apple' | 'crazygames';
        const res = prov === 'crazygames' ? await this.runCrazyGamesLogin() : await this.api.linkAccount('', prov);
        this.handleResult(res);
        if (res.ok && this.activeModal?.type === 'authPrompt') this.popModal();
        return;
      }
      if (d.saveUsername) {
        const inp = document.getElementById('username-edit-inp') as HTMLInputElement | null;
        const res = await this.api.setUsername(inp?.value ?? '');
        this.handleResult(res);
        if (res.ok) this.popModal();
        return;
      }
      if (d.signoutGuest) {
        confirmGate.tap(
          'signout_guest',
          () => {
            void Promise.resolve(this.api.signOutToGuest()).then((res) => {
              this.handleResult(res);
              this.renderTitleOverlay();
              this.renderAll();
            });
          },
          () => this.renderAll(),
        );
        return;
      }
      if (d.signoutLinked) {
        const res = await this.api.signOutToGuest();
        this.handleResult(res);
        this.renderTitleOverlay();
        this.renderAll();
        return;
      }

      // Modal Specific Actions
      if (d.skipCacheAnim) {
        cacheUnlock.skipToReveal();
        return;
      }
      if (d.doCrack) {
        const launchCrackReveal = (items: import('./types').GearItem[]) => {
          const rank: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4 };
          const hero = [...items].sort(
            (a, b) => rank[b.rarity] - rank[a.rarity] || b.stats.power - a.stats.power,
          )[0];
          const heroRarity: Rarity = hero?.rarity ?? 'rare';
          const reduced = this.api.getState().settings.reducedMotion;
          const initialPhase = reduced ? 'reveal' : 'seal';
          this.modalStack[this.modalStack.length - 1] = {
            type: 'crackCache',
            revealed: items,
            unlockPhase: initialPhase,
            revealSettled: false,
          };
          if (!reduced) {
            this.renderModalSheet(false);
          }
          let activeSeqId = 0;
          activeSeqId = cacheUnlock.start(heroRarity, reduced, (phase, seqId) => {
            if (activeSeqId !== 0 && seqId !== activeSeqId) return;
            if (this.activeModal?.type !== 'crackCache') return;
            const nextPhase = phase === 'idle' ? 'reveal' : phase;
            this.activeModal.unlockPhase = nextPhase;
            this.activeModal.revealSettled = false;
            this.renderModalSheet(false);
            if (nextPhase === 'reveal') {
              this.activeModal.revealSettled = true;
            }
            cacheUnlock.renderTick(0.001, reduced);
          });
          cacheUnlock.renderTick(0.001, reduced);
        };

        if (d.doCrack === 'ad') {
          void this.withRewardedAdPause(async () => {
            const adRes = await getPlatformAdapter().showRewardedAd('ad_cache_crack');
            if (!adRes.rewarded) {
              showToast(rewardedAdFailureToast(adRes, 'Open with a Cache Key instead.'), 'amber');
              return;
            }
            const res = await this.api.crackCache(true, adRes.adUnitId);
            if (res.ok && res.data) {
              launchCrackReveal(res.data);
            } else {
              this.handleResult(res);
            }
          });
          return;
        }
        const res = await (d.doCrack === 'five' ? this.api.crackCacheBatch(5) : this.api.crackCache(false));
        if (res.ok && res.data) {
          launchCrackReveal(res.data);
        } else {
          this.handleResult(res);
        }
        return;
      }
      if (d.autoDispatch && this.activeModal?.type === 'dispatch') {
        const st = this.api.getState();
        const spareVeh = st.vehicles
          .filter((v) => v.id !== st.equippedVehicleId && !v.assignedToDispatch)
          .sort((a, b) => b.condition - a.condition)[0];
        const equippedIds = new Set<string>();
        Object.values(st.hunters).forEach((h) => Object.values(h.loadout).forEach((id) => id && equippedIds.add(id)));
        const bestGear = st.inventory
          .filter((i) => !equippedIds.has(i.id) && !i.junk && !i.inService)
          .sort((a, b) => b.stats.power - a.stats.power)
          .slice(0, 3)
          .map((g) => g.id);
        this.activeModal.pickedVehId = spareVeh?.id ?? '';
        this.activeModal.pickedGearIds = bestGear;
        this.renderModalSheet(false);
        showToast(`Auto-filled ${bestGear.length} gear${spareVeh ? ` + ${spareVeh.name}` : ''}`, 'cyan');
        return;
      }
      if (d.dispatchGear && this.activeModal?.type === 'dispatch') {
        const cur = this.activeModal.pickedGearIds ?? [];
        const id = d.dispatchGear;
        this.activeModal.pickedGearIds = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-2), id];
        this.renderModalSheet(false);
        return;
      }
      if (d.startDispatch) {
        const st = this.api.getState();
        const spareVeh = st.vehicles.find((v) => v.id !== st.equippedVehicleId && !v.assignedToDispatch)?.id;
        const vehId = this.activeModal?.type === 'dispatch' ? (this.activeModal.pickedVehId ?? spareVeh) : spareVeh;
        const gearIds = this.activeModal?.type === 'dispatch' ? (this.activeModal.pickedGearIds ?? []) : [];
        this.handleResult(this.api.startDispatchMission(d.startDispatch, vehId, gearIds));
        return;
      }
      if (d.cancelDispatch) {
        confirmGate.tap(`recall_dsp_${d.cancelDispatch}`, () => this.handleResult(this.api.cancelDispatchMission(d.cancelDispatch!)), () => this.renderModalSheet(false));
        return;
      }
      if (d.claimDispatch) {
        this.handleResult(this.api.claimDispatchMission(d.claimDispatch));
        return;
      }
      if (d.redealDispatch) {
        this.handleResult(this.api.redealDispatchOffers());
        return;
      }
      if (d.pickArea) {
        if (d.outmatched === '1' && this.activeModal?.type === 'areaPicker') {
          this.activeModal.confirmAreaId = d.pickArea;
          this.renderModalSheet(false);
          return;
        }
        this.handleResult(this.api.selectRoamArea(d.pickArea));
        this.popModal();
        return;
      }
      if (d.roamAnyway) {
        this.handleResult(this.api.selectRoamArea(d.roamAnyway));
        this.popModal();
        return;
      }
      if (d.cancelAreaWarn && this.activeModal?.type === 'areaPicker') {
        this.activeModal.confirmAreaId = undefined;
        this.renderModalSheet(false);
        return;
      }
      if (d.previewBoss && this.activeModal?.type === 'bossSelector') {
        this.activeModal.previewBossId = d.previewBoss;
        audio.playClick();
        this.renderModalSheet(false);
        return;
      }
      if (d.pickBoss) {
        this.handleResult(this.api.selectBoss(d.pickBoss));
        this.popModal();
        return;
      }
      if (d.claimDaily) {
        this.handleResult(this.api.claimDailyStreak());
        this.popModal();
        return;
      }
      if (d.claimContract) {
        this.handleResult(this.api.claimContract(d.claimContract));
        return;
      }
      if (d.claimSetBonus) {
        this.handleResult(this.api.claimContractSetBonus(d.claimSetBonus as 'daily' | 'weekly'));
        return;
      }
      if (d.rerollContracts) {
        const [kindRaw, instanceId] = d.rerollContracts.split(':');
        this.handleResult(this.api.rerollContractSet(kindRaw as 'daily' | 'weekly', instanceId));
        return;
      }
      if (d.logFilter && this.activeModal?.type === 'activityLog') {
        this.activeModal.tagFilter = d.logFilter as ActivityLogTag | 'All';
        this.renderModalSheet(false);
        return;
      }
      if (d.claimOffline) {
        this.handleResult(this.api.claimOfflineRecap());
        this.popModal();
        return;
      }
      if (d.toggleNotifPrimer) {
        this.api.updateSettings({ notificationsEnabled: !this.api.getState().settings.notificationsEnabled });
        return;
      }
      if (d.toggleSfx) {
        this.api.updateSettings({ soundEnabled: !this.api.getState().settings.soundEnabled });
        return;
      }
      if (d.toggleBgm) {
        this.api.updateSettings({ musicEnabled: !this.api.getState().settings.musicEnabled });
        return;
      }
      if (d.toggleReducedMotion) {
        this.api.updateSettings({ reducedMotion: !this.api.getState().settings.reducedMotion });
        return;
      }
      if (d.toggleDensity) {
        const cur = this.api.getState().settings.uiDensity;
        this.api.updateSettings({ uiDensity: cur === 'comfortable' ? 'compact' : 'comfortable' });
        return;
      }
      if (d.togglePush) {
        const key = d.togglePush as 'pushDispatchReady' | 'pushCraftReady' | 'pushWeeklyReset' | 'pushLowFuelCondition';
        this.api.updateSettings({ [key]: !this.api.getState().settings[key] });
        return;
      }
      if (d.toggleSupport && this.activeModal?.type === 'settings') {
        this.activeModal.showSupport = !this.activeModal.showSupport;
        this.renderModalSheet(false);
        return;
      }
      if (d.deleteAccount) {
        confirmGate.tap(
          'delete_account_confirm',
          () => {
            void Promise.resolve(this.api.deleteAccountData()).then((res) => {
              this.handleResult(res);
              if (res.ok) {
                this.clearModals();
                this.renderTitleOverlay();
                this.renderAll();
              }
            });
          },
          () => this.renderModalSheet(false),
        );
        return;
      }
      if (d.manualStep && this.activeModal?.type === 'fieldManual') {
        this.activeModal.step = Number(d.manualStep);
        this.renderModalSheet(false);
        return;
      }
      if (d.manualJump) {
        this.activeTab = d.manualJump as TabId;
        this.clearModals();
        this.renderAll();
        return;
      }

      // ===== Social Sphere, Profiles, Arena Duels, Crew & Notifications =====
      if (d.toggleFollow) {
        this.handleResult(this.api.toggleFollowHandle(d.toggleFollow));
        return;
      }
      if (d.toggleRival) {
        this.handleResult(this.api.toggleRivalHandle(d.toggleRival));
        return;
      }
      if (d.commendHandle) {
        const [handle, kind] = d.commendHandle.split(':');
        this.handleResult(this.api.commendHandle(handle, kind as CommendationKind));
        return;
      }
      if (d.saveCallsign) {
        const inp = document.getElementById('callsign-inp') as HTMLInputElement | null;
        this.handleResult(this.api.setCallsign(inp?.value ?? ''));
        return;
      }
      if (d.inspectExt) {
        const [handle, slot] = d.inspectExt.split(':');
        this.pushModal({ type: 'inspectExternal', handle, slot: slot as GearSlot });
        return;
      }
      if (d.startDuel) {
        const res = await this.api.runArenaDuel(d.startDuel);
        this.handleResult(res);
        if (res.ok && res.data) {
          this.pushModal({ type: 'arenaDuel', result: res.data });
        }
        return;
      }
      if (d.respondDistress) {
        this.handleResult(this.api.respondDistressSignal(d.respondDistress));
        return;
      }
      if (d.markNotifsRead) {
        this.api.markAllNotificationsRead();
        showToast('All notifications marked read.', 'cyan');
        return;
      }
      if (d.crewPing) {
        this.handleResult(this.api.sendCrewPing(d.crewPing));
        return;
      }
      if (d.borrowStash) {
        this.handleResult(this.api.borrowCrewStashItem(d.borrowStash));
        return;
      }
      if (d.returnStash) {
        this.handleResult(this.api.returnCrewStashItem(d.returnStash));
        return;
      }

      // ===== PvP Market (Auctions, WTB Buy Orders, Haggle, Bundles) & Syndicate Wars =====
      if (d.buySub) {
        this.marketUi.buySub = d.buySub as MarketUiState['buySub'];
        this.marketUi.buyPage = 1;
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.bidAuction) {
        const [listingId, bidStr] = d.bidAuction.split(':');
        this.handleResult(this.api.placeAuctionBid(listingId, Number(bidStr) || 0));
        return;
      }
      if (d.postWtb) {
        const nameEl = document.getElementById('wtb-name-inp') as HTMLInputElement | null;
        const qtyEl = document.getElementById('wtb-qty-inp') as HTMLInputElement | null;
        const priceEl = document.getElementById('wtb-price-inp') as HTMLInputElement | null;
        this.handleResult(
          this.api.postBuyOrder(
            nameEl?.value ?? '',
            'materials',
            'rare',
            Number(qtyEl?.value ?? 1),
            Number(priceEl?.value ?? 100),
          ),
        );
        return;
      }
      if (d.cancelWtb) {
        this.handleResult(this.api.cancelBuyOrder(d.cancelWtb));
        return;
      }
      if (d.fulfillWtb) {
        this.handleResult(this.api.fulfillBuyOrder(d.fulfillWtb));
        return;
      }
      if (d.submitHaggle) {
        const inp = document.getElementById('haggle-offer-inp') as HTMLInputElement | null;
        const res = await this.api.submitHaggleOffer(d.submitHaggle, Number(inp?.value ?? 0));
        this.handleResult(res);
        if (res.ok && res.data?.status === 'accepted') this.popModal();
        return;
      }
      if (d.acceptCounter) {
        this.handleResult(this.api.acceptHaggleCounter(d.acceptCounter));
        return;
      }
      if (d.pledgeSyndicate) {
        this.handleResult(this.api.pledgeSyndicate(d.pledgeSyndicate as ManufacturerId));
        return;
      }
      if (d.claimWarStipend) {
        this.handleResult(this.api.claimSyndicateStipend());
        return;
      }

      // ===== Rival Bounties, Collections & Forensic Logs =====
      if (d.toggleBountyForm) {
        this.hunterUi.bountyFormOpen = !this.hunterUi.bountyFormOpen;
        this.renderAll();
        return;
      }
      if (d.submitBounty) {
        const tgt = (document.getElementById('bounty-target-inp') as HTMLInputElement | null)?.value ?? '@IronMaw';
        const metric = ((document.getElementById('bounty-metric-sel') as HTMLSelectElement | null)?.value ?? 'endless') as 'endless' | 'power' | 'boss';
        const val = Number((document.getElementById('bounty-val-inp') as HTMLInputElement | null)?.value ?? 10);
        const rew = Number((document.getElementById('bounty-rew-inp') as HTMLInputElement | null)?.value ?? 600);
        const res = await this.api.postRivalBounty(tgt, metric, val, rew);
        this.handleResult(res);
        if (res.ok) this.hunterUi.bountyFormOpen = false;
        return;
      }
      if (d.claimBounty) {
        this.handleResult(this.api.claimRivalBounty(d.claimBounty));
        return;
      }
      if (d.collectionsSub) {
        this.hunterUi.collectionsSub = d.collectionsSub as 'museum' | 'proofs' | 'glitch';
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.museumCat) {
        this.hunterUi.museumCat = d.museumCat as import('./data/museumAndBoards').MuseumCategory;
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.museumFilter) {
        this.hunterUi.museumFilter = d.museumFilter as 'all' | 'discovered' | 'locked';
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.standingsSub) {
        this.hunterUi.standingsSub = d.standingsSub as 'leaderboards' | 'races' | 'bounties';
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.lbStat) {
        this.hunterUi.leaderboardStat = d.lbStat as import('./data/museumAndBoards').LeaderboardStatId;
        if (typeof this.api.fetchLeaderboard === 'function') {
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
          const metric = chefMetricMap[d.lbStat] ?? 'level';
          void this.api.fetchLeaderboard(metric, 'all_time');
        }
        audio.playClick();
        this.renderAll();
        return;
      }
      if (d.findOnMarket) {
        this.activeTab = 'market';
        this.marketUi.lane = 'buy';
        this.marketUi.buySub = 'all';
        this.marketUi.buySearch = d.findOnMarket;
        this.clearModals();
        this.renderAll();
        showToast(`Searching Market for "${d.findOnMarket}"`, 'cyan');
        return;
      }
      if (d.logSub && this.activeModal?.type === 'activityLog') {
        this.activeModal.subView = d.logSub as 'feed' | 'pnl' | 'forensics';
        this.renderModalSheet(false);
        return;
      }
      if (d.logScope && this.activeModal?.type === 'activityLog') {
        this.activeModal.scope = d.logScope as 'all' | 'public' | 'private' | 'rivals';
        this.renderModalSheet(false);
        return;
      }
      if (d.togglePublicLog) {
        this.handleResult(this.api.togglePublicLog());
        return;
      }
      if (d.exportLog) {
        const fmt = d.exportLog as 'json' | 'csv';
        const payload = this.api.exportActivityLog(fmt);
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(payload).catch(() => {});
        }
        showToast(`Exported ${fmt.toUpperCase()} log (${payload.length} chars) to clipboard!`, 'cyan');
        return;
      }
      if (d.openDropCard) {
        this.pushModal({ type: 'dropCard', logId: d.openDropCard });
        return;
      }
      if (d.copyDropCard) {
        const entry = this.api.getState().activityLog.find((l) => l.id === d.copyDropCard);
        if (entry) {
          const text = `[CyberCache Drop] @${this.api.getState().account.handle}: ${entry.text} (${entry.rollReceipt?.finalOdds ?? entry.odds ?? 'Verified'})`;
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(text).catch(() => {});
          }
          showToast('Shareable Drop Card copied!', 'green');
        }
        return;
      }
    });

    // Inputs & Selects
    root.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      const d = el.dataset;
      if (d.craftSearch) {
        this.homeUi.craftSearch = el.value;
        this.renderAll();
      } else if (d.invSearch) {
        this.gearUi.search = el.value;
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.mktSearch) {
        this.marketUi.buySearch = el.value;
        this.renderAll();
      } else if (d.mktMaxprice) {
        this.marketUi.buyMaxPrice = Number(el.value) || 0;
        this.renderAll();
      } else if (d.boardSearch) {
        this.marketUi.boardSearch = el.value;
        this.renderAll();
      } else if (d.postReward) {
        this.marketUi.postReward = Number(el.value) || 200;
      } else if (d.postTip) {
        this.marketUi.postTip = Math.max(0, Number(el.value) || 0);
      } else if (d.sellQty) {
        this.marketUi.sellQty = Math.max(1, Number(el.value) || 1);
        this.renderAll();
      } else if (d.sellPrice) {
        this.marketUi.sellPrice = Number(el.value) || 0;
      } else if (d.slotSearch && this.activeModal?.type === 'slotPicker') {
        this.activeModal.search = el.value;
        this.renderModalSheet(false);
      } else if (d.manualSearch && this.activeModal?.type === 'fieldManual') {
        this.activeModal.search = el.value;
        this.renderModalSheet(false);
      } else if (d.logSearch && this.activeModal?.type === 'activityLog') {
        this.activeModal.search = el.value;
        this.renderModalSheet(false);
      } else if (d.masterVolume) {
        const val = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)));
        this.api.updateSettings({ masterVolume: val, muted: false });
      }
    });

    root.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      const d = el.dataset;
      if (d.craftOnly) {
        this.homeUi.craftOnlyCraftable = (el as HTMLInputElement).checked;
        this.renderAll();
      } else if (d.loadPreset) {
        this.handleResult(this.api.loadPreset(el.value));
      } else if (d.invSort) {
        this.gearUi.invScrollTop = 0;
        this.gearUi.sortBy = el.value as GearUiState['sortBy'];
        this.renderAll();
      } else if (d.invRarity) {
        this.gearUi.filterRarity = el.value as GearUiState['filterRarity'];
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.invSlot) {
        this.gearUi.filterSlot = el.value;
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.invElement) {
        this.gearUi.filterElement = el.value as ElementType | 'all';
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.invMaker) {
        this.gearUi.filterMaker = el.value as ManufacturerId | 'all';
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.invLock) {
        this.gearUi.filterLock = el.value as GearUiState['filterLock'];
        this.gearUi.invScrollTop = 0;
        this.renderAll();
      } else if (d.bulkRarity) {
        this.gearUi.bulkRarity = el.value as Rarity;
        this.renderAll();
      } else if (d.mktCat) {
        this.marketUi.buyCat = el.value;
        this.marketUi.buyPage = 1;
        this.renderAll();
      } else if (d.mktRarity) {
        this.marketUi.buyRarity = el.value as Rarity | 'all';
        this.renderAll();
      } else if (d.mktElement) {
        this.marketUi.buyElement = el.value as ElementType | 'all';
        this.renderAll();
      } else if (d.mktMaker) {
        this.marketUi.buyMaker = el.value as ManufacturerId | 'all';
        this.renderAll();
      } else if (d.mktSort) {
        this.marketUi.buySort = el.value as MarketUiState['buySort'];
        this.renderAll();
      } else if (d.mineSort) {
        this.marketUi.mineSort = el.value as MarketUiState['mineSort'];
        this.renderAll();
      } else if (d.boardSort) {
        this.marketUi.boardSort = el.value as MarketUiState['boardSort'];
        this.renderAll();
      } else if (d.postTarget) {
        this.marketUi.postTargetId = el.value;
      } else if (d.recalShieldPick) {
        this.marketUi.recalShieldId = el.value;
        this.renderAll();
      } else if (d.recalTo) {
        this.marketUi.recalToBehavior = el.value as ShieldBehavior;
      } else if (d.sellPick) {
        this.marketUi.sellItemId = el.value;
        const st = this.api.getState();
        const it = st.inventory.find((i) => i.id === el.value);
        const stk = st.stacks.find((s) => s.id === el.value);
        this.marketUi.sellPrice = it?.valueCr ?? stk?.valueCr ?? 500;
        this.renderAll();
      } else if (d.setAutosalvage) {
        this.handleResult(this.api.updateSettings({ autoSalvageBelow: el.value as Rarity | 'none' }));
      } else if (d.setOfflineCap) {
        const raw = el.value;
        const cap = raw === 'auto' ? null : Math.max(1, Math.min(24, Math.round(Number(raw) || 0)));
        this.handleResult(this.api.updateSettings({ offlineCapHours: cap }));
      } else if (d.slotSort && this.activeModal?.type === 'slotPicker') {
        this.activeModal.sortBy = el.value as 'power' | 'rarity' | 'level' | 'newest';
        this.renderModalSheet(false);
      } else if (d.slotRarity && this.activeModal?.type === 'slotPicker') {
        this.activeModal.filterRarity = el.value as Rarity | 'all';
        this.renderModalSheet(false);
      } else if (d.slotElement && this.activeModal?.type === 'slotPicker') {
        this.activeModal.filterElement = el.value as ElementType | 'all';
        this.renderModalSheet(false);
      } else if (d.slotMaker && this.activeModal?.type === 'slotPicker') {
        this.activeModal.filterMaker = el.value as ManufacturerId | 'all';
        this.renderModalSheet(false);
      } else if (d.dispatchVeh && this.activeModal?.type === 'dispatch') {
        this.activeModal.pickedVehId = el.value;
        this.renderModalSheet(false);
      } else if (d.presetDiffA && this.activeModal?.type === 'presetDiff') {
        this.activeModal.presetAId = el.value;
        this.renderModalSheet(false);
      } else if (d.presetDiffB && this.activeModal?.type === 'presetDiff') {
        this.activeModal.presetBId = el.value;
        this.renderModalSheet(false);
      }
    });
  }
}

const app = new CyberCacheApp();
void app.boot();

import { FEATURE_FLAGS } from '../data/featureFlags';
import type { PublicProfileSnapshot } from '../api/service';
import type {
  ActivityLogTag,
  AreaDuelPreview,
  ArenaDuelResult,
  ComputedStats,
  DamageBreakdown,
  ElementType,
  GameState,
  GearItem,
  GearSlot,
  HunterId,
  IdleEfficiencyBreakdown,
  ManufacturerId,
  MarketListing,
  Rarity,
  RundownStatKey,
  SharedBackendSnapshot,
} from '../types';
import {
  ACTIVITY_LOG_TAGS,
  APP_VERSION,
  BOSS_DROP_RATES,
  BOSSES,
  CACHE_DROP_RATES,
  CHANGELOG_ENTRIES,
  CRAFT_RECIPES,
  ELEMENT_LABELS,
  FIELD_MANUAL_STEPS,
  GLOSSARY_ENTRIES,
  GUIDED_MILESTONES,
  HUNTER_SKILL_TREES,
  MANUFACTURERS,
  ONBOARDING_STEPS,
  PROOF_CATALOG,
  RARITY_LABELS,
  RARITY_ORDER,
  RESEARCH_COURSES,
  ROAM_AREAS,
  SHIELD_BEHAVIOR_DESCS,
  SLOT_LABELS,
  WORLD_BOSS_CHASSIS,
  WORLD_BOSS_MODIFIERS,
  WORLD_BOSS_PERSONAL_MILESTONES,
  WORLD_BOSS_RULES,
  WORLD_PULSE_EVENTS,
  calcSkillPointsSpent,
  calcWorldBossTierHp,
  getFinishTier,
  getHunterSkillPointPool,
} from '../data/catalog';
import { getPlatformAdapter } from '../platform';
import { getLocalRolloverLabel, getMilestoneProgress, isOnboardingStepReady } from '../data/stateHelpers';
import {
  confirmGate,
  deltaSpan,
  elementPill,
  escHtml,
  fmtNum,
  fmtNumTap,
  fmtTime,
  fmtTimestamp,
  handleLink,
  rarityBadge,
  rarityClass,
  renderCompactItemRow,
  renderPriceSparkline,
} from './components';
import {
  getAreaSubZones,
  hashStringSeed,
  MANUFACTURER_GIMMICKS,
  renderModularWeaponSvg,
  SECTOR_MUTATORS,
  SHIFTING_SUBZONES,
  WEAPON_PART_SLOT_LABELS,
} from '../data/procedural';
import {
  getDualElementCombo,
  GLITCH_BEHAVIORS,
  hydrateLegacyAffixRolls,
} from '../data/weaponVariations';
import {
  detectBuildSynergies,
  getAffixRollPercents,
  getConsumablePreview,
  getItemSynergies,
  getLegendaryBestWith,
} from '../data/buildAnalytics';
import { DISTRESS_SIGNALS, getProofSocialMeta, getSectorPopulation, SECTOR_KINGS } from '../data/social';
import {
  renderArenaDuelModal,
  renderCrewModal,
  renderDropCardModal,
  renderExternalItemModal,
  renderNotificationsModal,
  renderRichProfileModal,
} from './socialModals';
import { gearArt, icon, proofArt } from './icons';
import { getWeaponShowcaseTag } from './weaponShowcase';

export type InfoPillKind =
  | 'streak'
  | 'pinnedGoal'
  | 'buffs'
  | 'nextAction'
  | 'worldPulse'
  | 'secondaryWeapon'
  | 'sectorIntel'
  | 'idleCue';

export type ModalSpec =
  | null
  | { type: 'infoPill'; kind: InfoPillKind }
  | { type: 'inspectItem'; itemId: string; selectedAffixId?: string }
  | { type: 'weaponShowcase'; itemId: string }
  | { type: 'inspectListing'; listingId: string }
  | { type: 'inspectExternal'; handle: string; slot: GearSlot }
  | {
      type: 'slotPicker';
      slot: GearSlot;
      search?: string;
      sortBy?: 'power' | 'rarity' | 'level' | 'newest';
      filterRarity?: Rarity | 'all';
      filterElement?: ElementType | 'all';
      filterMaker?: ManufacturerId | 'all';
      gridMode?: boolean;
    }
  | { type: 'beltSlotLedger'; role: 'pre' | 'mid' | 'emergency' }
  | { type: 'stackInspect'; stackId: string }
  | { type: 'recipeInspect'; recipeId: string }
  | { type: 'switchAction' }
  | { type: 'crackCache'; revealed?: GearItem[]; unlockPhase?: 'seal' | 'charge' | 'reveal'; revealSettled?: boolean }
  | { type: 'dispatch'; selectedMissionId?: string; pickedVehId?: string; pickedGearIds?: string[] }
  | { type: 'areaPicker'; confirmAreaId?: string }
  | { type: 'bossSelector'; previewBossId?: string }
  | { type: 'worldBoss'; lastHitDmg?: number; lastHitCrit?: boolean }
  | { type: 'dailyStreak' }
  | { type: 'contracts' }
  | { type: 'offlineRecap' }
  | { type: 'settings'; showSupport?: boolean }
  | { type: 'fieldManual'; step?: number; search?: string }
  | {
      type: 'activityLog';
      tagFilter?: ActivityLogTag | 'All';
      search?: string;
      oddsTipId?: string;
      subView?: 'feed' | 'pnl' | 'forensics';
      scope?: 'all' | 'public' | 'private' | 'rivals';
    }
  | { type: 'statBreakdown'; focusStat?: RundownStatKey }
  | { type: 'damageBreakdown' }
  | { type: 'elementCheatSheet' }
  | { type: 'idleEfficiency' }
  | { type: 'manufacturerDetail'; makerId: ManufacturerId }
  | { type: 'synergyDetail' }
  | { type: 'presetDiff'; presetAId?: string; presetBId?: string }
  | { type: 'hunterSwitchConfirm'; hunterId: HunterId }
  | { type: 'shareBuild' }
  | { type: 'whatsNew' }
  | { type: 'profileCard'; handle: string; playerId?: string; liveProfile?: PublicProfileSnapshot | null; loading?: boolean }
  | { type: 'arenaDuel'; result: ArenaDuelResult }
  | { type: 'notifications' }
  | { type: 'crew' }
  | { type: 'dropCard'; logId: string }
  | { type: 'courseDetail'; courseId: string }
  | { type: 'proofInspect'; proofIdx: number }
  | { type: 'presetNew' }
  | { type: 'presetRename' }
  | { type: 'usernameEdit' }
  | { type: 'automation' }
  | { type: 'milestones' }
  | { type: 'authPrompt'; reason: string };

export interface ModalHelpers {
  getEffectiveDps: (item: GearItem, vsPreppedBoss?: boolean) => number;
  getAreaDuel: (areaId: string) => AreaDuelPreview;
  getBossEntryFee: (bossId: string) => number;
  getDamageBreakdown: () => DamageBreakdown;
  getIdleEfficiency: () => IdleEfficiencyBreakdown;
  getRecipeQualityRange: (baseQuality: number) => { min: number; max: number };
  exportBuildSnapshot: () => string;
  previewEquipDelta: (itemId: string) => { dpsDelta: number; ehpDelta: number; shieldDelta: number; hpDelta: number };
  comparePresets: (presetAId: string, presetBId: string) => { statsA: ComputedStats; statsB: ComputedStats } | null;
  getSharedSnapshot: () => SharedBackendSnapshot;
  getCraftQueueEtaSec: () => number;
  getCraftRoamXpPerHr: () => number;
  getTickIntervalSec: () => number;
}

/** Visible label for the rewarded cache button (kept in lockstep with the live-sync updater in main.ts). */
export const CRACK_AD_BUTTON_LABEL = 'Watch Video Ad';

export function renderModal(
  modal: ModalSpec,
  state: GameState,
  stats: ComputedStats,
  helpers: ModalHelpers,
): { title: string; body: string; foot?: string } | null {
  if (!modal) return null;

  switch (modal.type) {
    case 'infoPill': {
      return renderInfoPillModal(modal.kind, state, stats, helpers);
    }
    case 'automation': {
      const autoEquip = state.run.autoEquipUpgrades;
      const autoVendor = state.run.autoRefillConsumables;
      const autoRepeat = state.run.autoRepeatBossEndless;
      const autoSkill = state.run.actionSkillAutoFire;
      const reclaimerRank = 0;
      const medQty = state.stacks.find((s) => s.id === 'MedKit')?.qty ?? 0;
      const fuelQty = state.stacks.find((s) => s.id === 'GenericFuelCell')?.qty ?? 0;
      const medCap = state.market.vendorBuyCaps.MedKit ?? 5;
      const fuelCap = state.market.vendorBuyCaps.GenericFuelCell ?? 5;
      return {
        title: 'Progressive Idle Automation',
        body: `
          <div class="stack" style="gap:6px">
            <div style="font-size:10.5px;color:var(--text-dim)">
              Configure hands-free scrapyard rules. All rules run on the server tick and respect your Credits &amp; HP safety checks.
            </div>

            <div class="auto-row ${autoEquip ? 'active' : ''}">
              <div style="min-width:0;flex:1">
                <div style="font-weight:700;font-size:12px">Auto-Equip Upgrades</div>
                <div style="font-size:10px;color:var(--text-dim)">Automatically equip higher-PWR drops of the same weapon type while roaming.</div>
              </div>
              <button class="btn btn-xs ${autoEquip ? 'btn-green' : ''}" data-toggle-autoequip="1">
                ${autoEquip ? 'ON' : 'OFF'}
              </button>
            </div>

            <div class="auto-row ${autoVendor ? 'active' : ''}">
              <div style="min-width:0;flex:1">
                <div style="font-weight:700;font-size:12px">Auto-Buy Vendor Caps</div>
                <div style="font-size:10px;color:var(--text-dim)">Tops up Med Kits (${medQty}/${medCap}), Fuel Cells (${fuelQty}/${fuelCap}) &amp; Belt Staples from Vendor when stock hits 0.</div>
              </div>
              <button class="btn btn-xs ${autoVendor ? 'btn-green' : ''}" data-toggle-autorefill="1">
                ${autoVendor ? 'ON' : 'OFF'}
              </button>
            </div>

            <div class="auto-row ${autoRepeat ? 'active' : ''}">
              <div style="min-width:0;flex:1">
                <div style="font-weight:700;font-size:12px">Auto-Repeat Boss / Endless</div>
                <div style="font-size:10px;color:var(--text-dim)">Automatically re-enter the selected Boss or Endless run after victory/settlement if HP &amp; Credits allow.</div>
              </div>
              <button class="btn btn-xs ${autoRepeat ? 'btn-green' : ''}" data-toggle-autorepeat="1">
                ${autoRepeat ? 'ON' : 'OFF'}
              </button>
            </div>

            <div class="auto-row ${autoSkill ? 'active' : ''}">
              <div style="min-width:0;flex:1">
                <div style="font-weight:700;font-size:12px">Auto-Fire Action Skill</div>
                <div style="font-size:10px;color:var(--text-dim)">Fires your Hunter's Action Skill automatically on the tick it reaches 100% charge.</div>
              </div>
              <button class="btn btn-xs ${autoSkill ? 'btn-cyan' : ''}" data-toggle-autofire="1">
                ${autoSkill ? 'ON' : 'OFF'}
              </button>
            </div>

            <div class="panel-hi stack" style="gap:4px">
              <div class="row-between">
                <span style="font-weight:700;font-size:11.5px">Auto-Salvage Threshold</span>
                ${reclaimerRank > 0 ? `<span class="tag cyan">Reclaimer Furnace +${reclaimerRank * 10}% Scrap</span>` : '<span class="tag">Cache Rank boosts Scrap</span>'}
              </div>
              <div class="seg-bar">
                ${(['none', 'common', 'uncommon', 'rare'] as const)
                  .map(
                    (lvl) => `
                  <button class="seg-btn ${state.settings.autoSalvageBelow === lvl ? 'active' : ''}" data-set-auto-salvage="${lvl}">
                    ${lvl === 'none' ? 'Off' : `≤ ${RARITY_LABELS[lvl]}`}
                  </button>
                `,
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `,
        foot: `<button class="btn btn-primary btn-sm" data-close-modal="1" style="width:100%">Done</button>`,
      };
    }
    case 'inspectItem': {
      const item = state.inventory.find((i) => i.id === modal.itemId) ?? state.social.glitchMuseum.find((i) => i.id === modal.itemId);
      if (!item) return null;
      return renderItemInspect(item, state, null, helpers.getEffectiveDps, modal.selectedAffixId);
    }
    case 'weaponShowcase': {
      const item =
        state.inventory.find((i) => i.id === modal.itemId) ??
        state.recentDrops.find((i) => i.id === modal.itemId) ??
        state.social.glitchMuseum.find((i) => i.id === modal.itemId) ??
        state.market.listings.find((l) => l.gearData?.id === modal.itemId)?.gearData;
      if (!item) return null;
      const wType = item.weaponType ?? 'Shotgun';
      const maker = MANUFACTURERS[item.manufacturer];
      const gimmick = MANUFACTURER_GIMMICKS[item.manufacturer];
      const tag = getWeaponShowcaseTag(wType);
      const partsHtml =
        item.weaponParts && item.weaponParts.length > 0
          ? `<div class="grid-2" style="gap:4px">${item.weaponParts
              .map((p) => {
                const pm = MANUFACTURER_GIMMICKS[p.manufacturer];
                return `<div style="background:var(--panel-lo);border:1px solid var(--border);border-radius:3px;padding:4px 6px;font-size:9.5px">
                  <div style="font-size:8px;color:var(--text-muted);text-transform:uppercase">${WEAPON_PART_SLOT_LABELS[p.slot]}</div>
                  <div style="color:${pm.accentHex};font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(p.name)}</div>
                </div>`;
              })
              .join('')}</div>`
          : '';
      return {
        title: `${RARITY_LABELS[item.rarity]} ${wType} Showcase`,
        body: `
          <div class="stack" style="gap:8px">
            <div class="weapon-showcase-wrap bl-${item.rarity}" data-showcase-fire="${item.id}" title="Tap to test-fire weapon">
              <canvas class="weapon-showcase-canvas" width="360" height="176" data-showcase-item="${item.id}"></canvas>
              <div class="weapon-showcase-hud">
                <span class="weapon-showcase-chip" style="color:var(--amber)">${tag}</span>
                <span class="weapon-showcase-chip" style="color:var(--cyan)">TAP TO TEST FIRE</span>
              </div>
            </div>
            <div class="panel-hi stack" style="gap:4px">
              <div class="row-between">
                <div class="${rarityClass(item.rarity)}" style="font-size:14px;font-weight:700">${rarityBadge(item.rarity)} ${escHtml(item.name)}</div>
                <span style="font-family:var(--font-mono);font-size:12px;font-weight:700;color:var(--amber)">${item.stats.power} PWR</span>
              </div>
              <div class="row wrap" style="gap:4px;font-size:10px;color:var(--text-dim)">
                <span>Lv.${item.level} ${wType}</span>
                <span style="color:${gimmick.accentHex}">· ${escHtml(maker.name)}</span>
                ${elementPill(item.element)}
                ${item.secondaryElement ? elementPill(item.secondaryElement) : ''}
                ${item.glitchForged ? `<span class="tag cyan" style="font-size:8px">GLITCH-FORGED</span>` : ''}
              </div>
              ${item.quirk ? `<div style="font-size:10px;color:var(--r-epic)">✦ ${escHtml(item.quirk.name)} — ${escHtml(item.quirk.desc)}</div>` : ''}
              ${item.legendaryEffect ? `<div style="font-size:10px;color:var(--r-legendary)">★ ${escHtml(item.legendaryEffect)}</div>` : ''}
            </div>
            ${partsHtml}
          </div>
        `,
        foot: `
          <div class="row-between" style="width:100%">
            <button class="btn btn-primary btn-xs" data-showcase-fire="${item.id}">Test Fire</button>
            <div class="row" style="gap:4px">
              <button class="btn btn-cyan btn-xs" data-inspect="${item.id}">Full Inspect</button>
              <button class="btn btn-xs" data-close-modal="1">Close</button>
            </div>
          </div>
        `,
      };
    }
    case 'inspectExternal': {
      return renderExternalItemModal(modal.handle, modal.slot, state, stats);
    }
    case 'arenaDuel': {
      return renderArenaDuelModal(modal.result, state);
    }
    case 'notifications': {
      return renderNotificationsModal(state, stats, helpers);
    }
    case 'milestones': {
      return renderMilestonesModal(state);
    }
    case 'crew': {
      return renderCrewModal(state);
    }
    case 'dropCard': {
      const entry = state.activityLog.find((l) => l.id === modal.logId);
      if (!entry) return null;
      return renderDropCardModal(entry, state);
    }
    case 'inspectListing': {
      const listing = state.market.listings.find((l) => l.id === modal.listingId);
      if (!listing) return null;
      if (listing.gearData) {
        return renderItemInspect(listing.gearData, state, listing, helpers.getEffectiveDps);
      }
      const total = listing.unitPriceCr * listing.qty;
      const buyKey = `buy_mkt_${listing.id}`;
      const armed = confirmGate.isArmed(buyKey);
      const median = Math.round(listing.unitPriceCr * 1.24);
      const spark = renderPriceSparkline(listing.itemName, median);
      const watched = state.market.watchlist.some((w) => w.toLowerCase() === listing.itemName.toLowerCase());
      const dealPct = listing.unitPriceCr <= median * 0.82 ? Math.round((1 - listing.unitPriceCr / median) * 100) : 0;
      const defaultOffer = Math.max(50, Math.round(total * 0.85));

      return {
        title: listing.listingKind === 'bundle' ? 'Bundle / Crate Listing' : 'Market Listing',
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div class="row-between">
              <div class="${rarityClass(listing.rarity)}" style="font-size:15px;font-weight:700">${rarityBadge(listing.rarity)} ${escHtml(listing.itemName)}</div>
              <button class="btn btn-xs ${watched ? 'btn-cyan' : ''}" data-toggle-watchlist="${escHtml(listing.itemName)}">${watched ? '★ Watched' : '☆ Watch'}</button>
            </div>
            <div style="font-size:11px;color:var(--text-dim)">Seller: ${handleLink(listing.seller)} <span class="tag amber" style="font-size:8px">Verified ✓</span> · Qty: ${listing.qty} · ${fmtNum(listing.unitPriceCr)} Cr/unit</div>
            ${
              listing.bundleContents
                ? `<div class="panel" style="font-size:10.5px;color:var(--cyan)"><strong>Crate Contents:</strong> ${escHtml(listing.bundleContents.join(' · '))}</div>`
                : ''
            }
            <div class="row-between" style="font-size:10.5px;border-top:1px solid var(--border);padding-top:4px">
              <span>7d Trend: ${spark.svg} <strong style="color:${spark.trendPct >= 0 ? 'var(--green)' : 'var(--red)'}">${spark.trendPct >= 0 ? '+' : ''}${spark.trendPct}%</strong></span>
              ${dealPct >= 18 ? `<span class="tag green">ARB +${dealPct}%</span>` : `<span style="color:var(--text-muted)">Median ~${fmtNum(median)} Cr</span>`}
            </div>
            ${
              FEATURE_FLAGS.marketExtensions && !listing.isMine && listing.haggleAllowed
                ? `
              <div class="row" style="border-top:1px solid var(--border);padding-top:5px;gap:4px">
                <input class="inp" id="haggle-offer-inp" type="number" min="50" value="${defaultOffer}" style="width:92px;padding:3px 6px;font-size:11px" />
                <button class="btn btn-xs btn-cyan" data-submit-haggle="${listing.id}" style="flex:1">Haggle / Offer</button>
              </div>
            `
                : ''
            }
          </div>
        `,
        foot: listing.isMine
          ? `<span style="font-size:11px;color:var(--text-muted)">Your active listing (25 Scrap deposit burned on cancel)</span>`
          : `
          <div class="row-between" style="width:100%">
            <span style="font-family:var(--font-mono);color:var(--amber);font-weight:700">${fmtNumTap(total, ' Cr')}</span>
            <button class="btn ${armed ? 'btn-confirm' : 'btn-primary'} btn-sm" data-buy-listing="${listing.id}" data-listing-price="${total}">
              ${armed ? 'Confirm Buy?' : 'Buy Now'}
            </button>
          </div>
        `,
      };
    }
    case 'slotPicker': {
      const h = state.hunters[state.activeHunterId];
      const cur = state.inventory.find((i) => i.id === h.loadout[modal.slot]);
      const q = (modal.search ?? '').toLowerCase();
      const sortBy = modal.sortBy ?? 'power';
      const fRar = modal.filterRarity ?? 'all';
      const fEl = modal.filterElement ?? 'all';
      const fMak = modal.filterMaker ?? 'all';
      const candidates = state.inventory
        .filter((i) => {
          if (i.slot !== modal.slot) return false;
          if (fRar !== 'all' && i.rarity !== fRar) return false;
          if (fEl !== 'all' && i.element !== fEl) return false;
          if (fMak !== 'all' && i.manufacturer !== fMak) return false;
          if (q && !i.name.toLowerCase().includes(q)) return false;
          return true;
        })
        .sort((a, b) => {
          if (sortBy === 'rarity') return RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity);
          if (sortBy === 'level') return b.level - a.level;
          if (sortBy === 'newest') return b.createdAt - a.createdAt;
          return b.stats.power - a.stats.power;
        });

      return {
        title: `Equip ${SLOT_LABELS[modal.slot]}${modal.slot === 'secondary' ? ' (×0.30)' : ''}`,
        body: `
          ${modal.slot === 'secondary' ? '<div style="font-size:10px;color:var(--cyan)">Secondary slot contributes 30% weapon DPS + active element & perks.</div>' : ''}
          <div class="row">
            <input class="inp" placeholder="Search ${SLOT_LABELS[modal.slot]}..." value="${escHtml(modal.search ?? '')}" data-slot-search="1" style="flex:1" />
            <select class="sel" data-slot-sort="1" style="width:92px">
              <option value="power" ${sortBy === 'power' ? 'selected' : ''}>Power</option>
              <option value="rarity" ${sortBy === 'rarity' ? 'selected' : ''}>Rarity</option>
              <option value="level" ${sortBy === 'level' ? 'selected' : ''}>Level</option>
              <option value="newest" ${sortBy === 'newest' ? 'selected' : ''}>Newest</option>
            </select>
            <button class="btn btn-xs" data-slot-grid="1">${modal.gridMode ? 'List' : 'Grid'}</button>
          </div>
          <div class="grid-3">
            <select class="sel" data-slot-rarity="1" style="font-size:10px;padding:3px">
              <option value="all">Rarity</option>
              ${RARITY_ORDER.map((r) => `<option value="${r}" ${fRar === r ? 'selected' : ''}>${RARITY_LABELS[r]}</option>`).join('')}
            </select>
            <select class="sel" data-slot-element="1" style="font-size:10px;padding:3px">
              <option value="all">Element</option>
              ${Object.entries(ELEMENT_LABELS).map(([k, v]) => `<option value="${k}" ${fEl === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
            <select class="sel" data-slot-maker="1" style="font-size:10px;padding:3px">
              <option value="all">Maker</option>
              ${Object.values(MANUFACTURERS).map((m) => `<option value="${m.id}" ${fMak === m.id ? 'selected' : ''}>${m.name}</option>`).join('')}
            </select>
          </div>
          <div class="${modal.gridMode ? 'grid-2' : 'stack'}" style="gap:4px;max-height:290px;overflow-y:auto">
            ${
              cur
                ? `<div class="sticky-head row-between" style="font-size:11px;color:var(--text-dim);grid-column:1/-1"><span>Equipped: <strong class="${rarityClass(cur.rarity)}">${escHtml(cur.name)}</strong> (${cur.stats.power} PWR)</span><button class="btn btn-xs" data-unequip-slot="${modal.slot}">Unequip</button></div>`
                : ''
            }
            ${
              candidates.length === 0
                ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No items for this slot.</div>'
                : candidates
                    .map((it) => {
                      const d = cur?.id === it.id ? null : helpers.previewEquipDelta(it.id);
                      const rightExtra = d
                        ? `<div style="font-family:var(--font-mono);font-size:9px;white-space:nowrap">
                             ${d.dpsDelta !== 0 ? `DPS ${deltaSpan(d.dpsDelta)}` : ''}
                             ${d.dpsDelta !== 0 && (d.shieldDelta !== 0 || d.ehpDelta !== 0) ? ' · ' : ''}
                             ${d.shieldDelta !== 0 ? `SH ${deltaSpan(d.shieldDelta)}` : d.ehpDelta !== 0 ? `EHP ${deltaSpan(d.ehpDelta)}` : d.dpsDelta === 0 ? '<span style="color:var(--text-muted)">±0</span>' : ''}
                           </div>`
                        : `<div style="font-size:9px;color:var(--green)">Equipped</div>`;
                      return renderCompactItemRow(it, {
                        equipped: cur?.id === it.id,
                        compareAgainst: cur && cur.id !== it.id ? cur : undefined,
                        actionAttr: `data-equip-item="${it.id}"`,
                        rightExtra,
                      });
                    })
                    .join('')
            }
          </div>
        `,
      };
    }
    case 'beltSlotLedger': {
      const role = modal.role;
      const roleTitle = role === 'pre' ? 'Pre-Fight' : role === 'mid' ? 'Mid (<25% Shield)' : 'Emergency (<50% HP)';
      const curId = state.belt[role];
      const curStk = state.stacks.find((s) => s.id === curId);
      const consumables = state.stacks.filter((s) => s.category === 'consumable');

      return {
        title: `Belt Ledger · ${roleTitle}`,
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div class="row-between">
              <div>
                <div style="font-weight:700;font-size:13px">${curStk ? escHtml(curStk.name) : 'Slot Empty'}</div>
                <div style="font-size:10.5px;color:var(--green)">${curStk ? escHtml(getConsumablePreview(curStk, stats)) : 'Assign a consumable below'}</div>
                ${curStk ? `<div style="font-size:9.5px;color:var(--text-dim)">${curStk.quality}% Q · Qty: x${curStk.qty}</div>` : ''}
              </div>
              ${
                curStk
                  ? `
                <div class="row">
                  <button class="btn btn-xs btn-primary" data-use-belt="${role}" ${curStk.qty <= 0 ? 'disabled' : ''}>Use Now</button>
                  <button class="btn btn-xs" data-clear-belt="${role}">Clear</button>
                </div>
              `
                  : ''
              }
            </div>
          </div>
          <div class="section-title">Swap / Assign Consumable (Live Gain Preview)</div>
          <div class="stack" style="gap:4px">
            ${consumables
              .map(
                (s) => `
              <div class="row-between" style="background:var(--panel-lo);border:1px solid ${curId === s.id ? 'var(--amber)' : 'var(--border)'};padding:5px 7px;border-radius:3px">
                <div style="cursor:pointer;flex:1" data-inspect-stack="${s.id}">
                  <div style="font-weight:700;font-size:11.5px">${escHtml(s.name)} (x${s.qty})</div>
                  <div style="font-size:10px;color:var(--green)">${escHtml(getConsumablePreview(s, stats))}</div>
                </div>
                <div class="row">
                  <button class="btn btn-xs" data-inspect-stack="${s.id}">Info</button>
                  <button class="btn btn-xs btn-primary" data-assign-belt="${role}:${s.id}">${curId === s.id ? 'Assigned' : 'Equip'}</button>
                </div>
              </div>
            `,
              )
              .join('')}
          </div>
        `,
      };
    }
    case 'stackInspect': {
      const stk = state.stacks.find((s) => s.id === modal.stackId);
      if (!stk) return null;
      return {
        title: `Stack Inspect · ${stk.category.toUpperCase()}`,
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div class="row-between">
              <strong style="font-size:14px;color:var(--amber)">${escHtml(stk.name)}</strong>
              <span class="tag cyan">${stk.quality}% Quality · x${stk.qty}</span>
            </div>
            <div style="font-size:11.5px;color:var(--text)">${escHtml(stk.effect)}</div>
            ${stk.category === 'consumable' ? `<div class="panel" style="font-size:10.5px;color:var(--green);border-color:rgba(95,217,95,0.4)"><strong>Buff Uptime Preview:</strong> ${escHtml(getConsumablePreview(stk, stats))}</div>` : ''}
            ${stk.coverageWindowSec ? `<div style="font-size:10.5px;color:var(--green)">Coverage Window: ${Math.round(stk.coverageWindowSec / 60)}m roaming window (auto-cycles from bag)</div>` : stk.durationSec ? `<div style="font-size:10.5px;color:var(--green)">Duration: ${stk.durationSec}s active buff</div>` : ''}
            <div style="font-size:10.5px;color:var(--text-dim)">Source: ${escHtml(stk.sourceHint ?? 'Wasteland drops & Vendor')}</div>
            <div style="font-size:10.5px;color:var(--text-muted)">Marla Quill Buyback: ${Math.round(stk.valueCr * 0.4)} Cr each (40%)</div>
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            ${stk.category === 'consumable' ? `<button class="btn btn-xs btn-primary" data-use-stack="${stk.id}" ${stk.qty <= 0 ? 'disabled' : ''}>Use 1</button>` : ''}
            ${stk.craftRecipeId ? `<button class="btn btn-xs btn-cyan" data-jump-craft="1">Craft at Bench</button>` : ''}
            <button class="btn btn-xs" data-go-market-sub="vendor" style="margin-left:auto">Marla Quill →</button>
          </div>
        `,
      };
    }
    case 'recipeInspect': {
      const r = CRAFT_RECIPES.find((x) => x.id === modal.recipeId);
      if (!r) return null;
      const locked = state.account.level < r.unlockLevel;
      const essQty = state.stacks.find((s) => s.id === 'stk_essence')?.qty ?? 0;
      const essDeficit = Math.max(0, (r.essenceCost ?? 0) - essQty);
      const scrapDeficit = Math.max(0, r.scrapCost - state.wallet.scrap);
      const matOwned = r.materialReq ? (state.stacks.find((s) => s.id === r.materialReq!.stackId)?.qty ?? 0) : 0;
      const matDeficit = r.materialReq ? Math.max(0, r.materialReq.qty - matOwned) : 0;
      return {
        title: `Blueprint · ${r.name}`,
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div style="font-weight:700;font-size:14px;color:var(--amber)">${escHtml(r.name)}</div>
            <div style="font-size:11px;color:var(--text-dim)">${escHtml(r.desc)}</div>
            <div class="row wrap">
              <span class="tag">${r.category}</span>
              <span class="tag ${locked ? 'red' : 'green'}">${locked ? `Requires Lv.${r.unlockLevel}` : `Unlocked (Lv.${r.unlockLevel})`}</span>
              <span class="tag cyan">${r.secPerUnit}s/u · 0.775x Roam XP</span>
              <span class="tag amber">Standardized Output</span>
            </div>
          </div>
          <div class="panel stack" style="gap:3px">
            <div class="section-title">Materials Required (Per Unit)</div>
            <div class="row-between" style="font-size:11px">
              <span>Scrap</span>
              <strong style="color:${scrapDeficit === 0 ? 'var(--green)' : 'var(--red)'}">${state.wallet.scrap} / ${r.scrapCost}${scrapDeficit > 0 ? ` (-${scrapDeficit})` : ''}</strong>
            </div>
            <div class="row-between" style="font-size:11px"><span>Credits</span><strong style="color:${state.wallet.credits >= r.crCost ? 'var(--green)' : 'var(--red)'}">${fmtNum(state.wallet.credits)} / ${r.crCost}</strong></div>
            ${
              r.materialReq
                ? `<div class="row-between" style="font-size:11px">
                    <span>${escHtml(r.materialReq.name)}</span>
                    <strong style="color:${matDeficit === 0 ? 'var(--green)' : 'var(--red)'}">${matOwned} / ${r.materialReq.qty}${matDeficit > 0 ? ` (-${matDeficit})` : ''}</strong>
                  </div>`
                : ''
            }
            ${
              r.essenceCost
                ? `<div class="row-between" style="font-size:11px">
                    <span>Amber Spark Essence</span>
                    <div class="row" style="gap:4px">
                      <strong style="color:${essDeficit === 0 ? 'var(--green)' : 'var(--red)'}">${essQty} / ${r.essenceCost}</strong>
                      ${essDeficit > 0 ? `<button class="btn btn-xs btn-cyan" data-go-market-sub="vendor">Buy (-${essDeficit})</button>` : ''}
                    </div>
                  </div>`
                : ''
            }
          </div>
          <div class="panel stack" style="gap:3px">
            <div class="section-title">Material Sources</div>
            ${r.materialSources.map((s) => `<div style="font-size:10.5px;color:var(--text-dim)">• ${escHtml(s)}</div>`).join('')}
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-xs" data-go-market-sub="vendor">Quick-Buy Vendor</button>
            <button class="btn btn-xs" data-go-market-sub="buy">Market Buy</button>
            <button class="btn btn-xs btn-primary" data-queue-recipe="${r.id}" style="margin-left:auto" ${locked ? 'disabled' : ''}>Queue Craft</button>
          </div>
        `,
      };
    }
    case 'switchAction': {
      const modes: Array<{ id: 'roam' | 'boss' | 'endless' | 'extract' | 'craft'; label: string; desc: string }> = [
        { id: 'roam', label: 'Roam', desc: 'Hunt scrapyard flats for gear, XP & credits every 3 seconds.' },
        { id: 'boss', label: 'Boss', desc: 'Target 13 sequential Foundry Bosses for signature drops.' },
        { id: 'endless', label: 'Endless', desc: 'Push Chaos waves into Escrow (50% death/abandon, D-250 cap).' },
        { id: 'extract', label: 'Extract', desc: '10m passes (192 draws/hr, 0.75x XP, Accounts only).' },
        { id: 'craft', label: 'Craft', desc: 'Work the workshop bench (0.775x Roam XP/u) & service repairs.' },
      ];
      const salvArmed = confirmGate.isArmed('bulk_salvage_common');
      return {
        title: 'Switch Active Occupation',
        body: `
          ${modes
            .map((m) => {
              const active = state.run.running && state.run.activeMode === m.id;
              return `
                <div class="panel-hi row-between" style="border-color:${active ? 'var(--green)' : 'var(--border)'}">
                  <div>
                    <div style="font-weight:700;font-size:12.5px">${m.label} ${active ? '<span class="tag green">ACTIVE</span>' : ''}</div>
                    <div style="font-size:10px;color:var(--text-dim)">${m.desc}</div>
                  </div>
                  <button class="btn btn-xs ${active ? '' : 'btn-primary'}" data-start-mode="${m.id}" ${active ? 'disabled' : ''}>${active ? 'Running' : 'Switch'}</button>
                </div>
              `;
            })
            .join('')}
          <div class="panel-hi row-between" style="border-color:var(--amber)">
            <div>
              <div style="font-weight:700;font-size:12.5px">Salvage (Instant)</div>
              <div style="font-size:10px;color:var(--text-dim)">Instantly salvage unlocked Common gear in bag without leaving Home.</div>
            </div>
            <button class="btn btn-xs ${salvArmed ? 'btn-confirm' : 'btn-danger'}" data-bulk-salvage="common">${salvArmed ? 'Confirm?' : 'Salvage Common'}</button>
          </div>
        `,
      };
    }
    case 'crackCache': {
      const revealed = modal.revealed ?? [];
      const unlockPhase = modal.unlockPhase ?? 'reveal';
      const isAnimating = revealed.length > 0 && (unlockPhase === 'seal' || unlockPhase === 'charge');
      const isSettled = Boolean(modal.revealSettled);
      const adCooldownLeft = Math.max(0, Math.ceil((state.market.adCacheReadyAt - Date.now()) / 1000));
      const counts = revealed.reduce(
        (acc, it) => {
          acc[it.rarity] = (acc[it.rarity] ?? 0) + 1;
          return acc;
        },
        {} as Record<Rarity, number>,
      );
      const hero =
        revealed.length > 0
          ? [...revealed].sort(
              (a, b) => RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity) || b.stats.power - a.stats.power,
            )[0]
          : null;
      const hasKeys = state.wallet.cacheKeys >= 1;
      // CrazyGames Basic phase: no rewarded surfaces at all (the vault tap and
      // the ad button are not rendered / not wired to the ad), keys remain.
      const hideRewardedAds = FEATURE_FLAGS.crazyGamesBasicPhase;
      const canAd = adCooldownLeft <= 0 && !hideRewardedAds;
      const vaultTapAction = hasKeys ? 'data-do-crack="key"' : canAd ? 'data-do-crack="ad"' : '';
      const activeLoadoutIds = new Set(
        Object.values(state.hunters[state.activeHunterId]?.loadout ?? {}).filter((id): id is string => Boolean(id)),
      );
      return {
        title: 'Crack CyberCache',
        body: `
          <div class="row-between panel-hi">
            <div>
              <div id="crack-cache-keys-label" style="font-weight:700;font-size:13px;color:${hasKeys ? 'var(--r-legendary)' : 'var(--cyan)'}">Cache Keys: ${state.wallet.cacheKeys}</div>
              <div style="font-size:11px;color:var(--text-dim)">Odds: Rare ${CACHE_DROP_RATES.rarePct}% · Epic ${CACHE_DROP_RATES.epicPct}% · Legendary ${CACHE_DROP_RATES.legendaryPct}% / item</div>
              <div style="font-size:10px;color:var(--text-muted)">+8 Cache-Forge Legendaries · High-detail pixel-art gear drops</div>
            </div>
            <img src="assets/sprites/cache_vault_sealed.png" alt="CyberCache Vault" style="width:46px;height:32px;object-fit:contain;image-rendering:pixelated;flex-shrink:0;filter:drop-shadow(0 0 6px ${hasKeys ? 'rgba(255,210,31,0.55)' : 'rgba(63,214,232,0.45)'})" />
          </div>
          ${
            hero && isAnimating
              ? (() => {
                  const phaseLabel =
                    unlockPhase === 'seal'
                      ? 'DISENGAGING VAULT LOCKS...'
                      : hero.rarity === 'legendary'
                        ? '★ ANOMALY DETECTED — OVERCHARGE ★'
                        : hero.rarity === 'epic'
                          ? 'PLASMA SURGE — EPIC SIGNATURE'
                          : 'CHARGING VAULT CORE...';
                  const badgeTone =
                    unlockPhase === 'charge'
                      ? hero.rarity === 'legendary'
                        ? 'color:var(--r-legendary);border-color:var(--r-legendary)'
                        : hero.rarity === 'epic'
                          ? 'color:var(--r-epic);border-color:var(--r-epic)'
                          : 'color:var(--r-rare);border-color:var(--r-rare)'
                      : '';
                  return `
            <div class="cache-unlock-vault-stage phase-${unlockPhase} rarity-${hero.rarity}" data-skip-cache-anim="1" title="Tap to skip animation">
              <canvas id="cache-unlock-canvas" class="cache-unlock-canvas"></canvas>
              <div class="cache-stage-pips">
                <span class="cache-stage-pip ${unlockPhase === 'seal' ? 'active' : 'done'}">1. LOCKS</span>
                <span class="cache-stage-pip ${unlockPhase === 'charge' ? 'active' : ''}">2. CHARGE</span>
                <span class="cache-stage-pip">3. REVEAL</span>
              </div>
              <div style="flex:1"></div>
              <div class="row-between" style="width:100%;position:relative;z-index:2;gap:6px">
                <span class="cache-phase-badge" style="${badgeTone}">${phaseLabel}</span>
                <button class="btn btn-xs" data-skip-cache-anim="1" style="flex-shrink:0">Skip ›</button>
              </div>
            </div>
          `;
                })()
              : hero
                ? (() => {
                    const isHeroWeapon = hero.slot === 'primary' || hero.slot === 'secondary' || hero.slot === 'heavy';
                    const heroArt = isHeroWeapon
                      ? renderModularWeaponSvg(hero, 156, 72)
                      : gearArt(hero.slot, hero.element, hero.rarity, 72, hero.shieldBehavior, hero.manufacturer, 112);
                    const heroMaker = MANUFACTURERS[hero.manufacturer]?.name ?? hero.manufacturer;
                    const heroEquipped = activeLoadoutIds.has(hero.id);
                    return `
            <div class="cache-reveal-stage rarity-${hero.rarity}${isSettled ? ' settled' : ''}" data-reveal-id="${hero.id}">
              <canvas id="cache-unlock-canvas" class="cache-fx-overlay"></canvas>
              <div class="cache-rays"></div>
              <div class="cache-beams">
                <span class="cb-beam cb-1"></span>
                <span class="cb-beam cb-2"></span>
                <span class="cb-beam cb-3"></span>
              </div>
              ${isSettled ? '' : '<div class="cache-shockwave"></div>'}
              ${
                isSettled
                  ? ''
                  : `<div class="cache-burst-sparks" aria-hidden="true">
                ${Array.from({ length: 12 }, (_, idx) => `<span class="cb-spark" style="--sp-ang:${idx * 30}deg;--sp-dist:${52 + (idx % 3) * 18}px;--sp-delay:${(idx % 4) * 0.03}s"></span>`).join('')}
              </div>`
              }
              <div class="cache-hero-pop">
                <div style="font-size:10.5px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase" class="${rarityClass(hero.rarity)}">
                  ✦ ${RARITY_LABELS[hero.rarity]} ${hero.weaponType ?? SLOT_LABELS[hero.slot]} REVEAL ✦
                </div>
                <div class="cache-art-plate">${heroArt}</div>
                <div class="prize-name ${rarityClass(hero.rarity)}">${escHtml(hero.name)}</div>
                <div class="row wrap" style="justify-content:center;gap:4px;font-size:10.5px;color:var(--text-dim)">
                  <span style="font-family:var(--font-mono);color:var(--text);font-weight:700">${hero.stats.power} PWR</span>
                  <span>· ${escHtml(heroMaker)}</span>
                  ${elementPill(hero.element)}
                  ${hero.secondaryElement ? elementPill(hero.secondaryElement) : ''}
                  ${hero.quirk ? `<span class="tag" style="font-size:9px;color:var(--r-epic);border-color:rgba(240,125,242,0.45)">✦ ${escHtml(hero.quirk.shortLabel)}</span>` : ''}
                </div>
                ${hero.legendaryEffect ? `<div style="font-size:10.5px;color:var(--r-legendary);max-width:300px">${escHtml(hero.legendaryEffect)}</div>` : ''}
                <div class="row" style="justify-content:center;gap:6px;margin-top:3px">
                  <button class="btn ${heroEquipped ? 'btn-green' : 'btn-primary'} btn-xs" data-equip-item="${hero.id}" data-equip-hero="1" ${heroEquipped ? 'disabled' : ''}>${heroEquipped ? 'Equipped ✓' : 'Equip Now'}</button>
                  <button class="btn btn-xs" data-inspect="${hero.id}">Inspect Parts</button>
                </div>
              </div>
            </div>
            <div class="row-between" style="margin-top:4px">
              <span class="section-title">Reveal Deck (${revealed.length} Drop${revealed.length > 1 ? 's' : ''})</span>
              <span style="font-size:11px;color:var(--text-dim)">
                ${counts.legendary ? `<strong class="r-legendary">${counts.legendary}L</strong> ` : ''}${counts.epic ? `<strong class="r-epic">${counts.epic}E</strong> ` : ''}${counts.rare ? `<strong class="r-rare">${counts.rare}R</strong>` : ''}
              </span>
            </div>
            <div class="stack reveal-deck" style="gap:4px">
              ${revealed
                .map((it) => {
                  const sKey = `salv_crack_${it.id}`;
                  const armed = confirmGate.isArmed(sKey);
                  const itEquipped = activeLoadoutIds.has(it.id);
                  return `
                    <div class="panel-hi stack" style="gap:4px">
                      ${renderCompactItemRow(it)}
                      <div class="row">
                        <button class="btn ${itEquipped ? 'btn-green' : 'btn-primary'} btn-xs" data-equip-item="${it.id}" ${itEquipped ? 'disabled' : ''}>${itEquipped ? 'Equipped ✓' : 'Equip'}</button>
                        <button class="btn btn-xs" data-inspect="${it.id}">Inspect</button>
                        <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-salvage-crack="${it.id}" ${it.locked ? 'disabled' : ''}>
                          ${armed ? 'Confirm Salvage?' : `Salvage (+${it.salvageScrap})`}
                        </button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;
                  })()
                : `
            <div class="cache-unlock-vault-stage phase-idle ${hasKeys ? 'has-keys' : ''}" ${vaultTapAction} title="${hasKeys ? 'Tap vault crate to crack open (1 Key)' : canAd ? 'Tap vault crate: watch a video ad for a free cache' : 'Earn Cache Keys to crack vault'}">
              <canvas id="cache-unlock-canvas" class="cache-unlock-canvas" data-vault-idle="1" data-has-keys="${hasKeys ? '1' : '0'}"></canvas>
              <div class="cache-stage-pips">
                <span class="cache-stage-pip active">1. LOCKS</span>
                <span class="cache-stage-pip">2. CHARGE</span>
                <span class="cache-stage-pip">3. REVEAL</span>
              </div>
              <div style="flex:1"></div>
              <div class="row-between" style="width:100%;position:relative;z-index:2;gap:6px;justify-content:center">
                <span class="cache-phase-badge" style="${hasKeys ? 'color:var(--r-legendary);border-color:var(--r-legendary)' : 'color:var(--cyan);border-color:var(--cyan)'}">
                  ${hasKeys ? `VAULT SEALED · ${state.wallet.cacheKeys} KEY${state.wallet.cacheKeys > 1 ? 'S' : ''} READY — TAP TO CRACK` : canAd ? 'WATCH VIDEO AD FOR FREE CACHE' : 'VAULT SEALED · EARN KEYS FROM BOSSES & DISPATCH'}
                </span>
              </div>
            </div>
          `
          }
          <div class="${hideRewardedAds ? 'grid-2' : 'grid-3'}">
            <button id="crack-btn-key" class="btn btn-primary btn-sm" data-do-crack="key" ${state.wallet.cacheKeys < 1 || isAnimating ? 'disabled' : ''}>Open 1× (1 Key)</button>
            <button id="crack-btn-five" class="btn btn-amber btn-sm" data-do-crack="five" ${state.wallet.cacheKeys < 5 || isAnimating ? 'disabled' : ''}>Open 5× (5 Keys)</button>
            ${
              hideRewardedAds
                ? ''
                : `<button id="crack-btn-ad" class="btn btn-cyan btn-sm" style="white-space:normal;line-height:1.15" data-do-crack="ad" ${adCooldownLeft > 0 || isAnimating ? 'disabled' : ''}>${icon('video', 12)}<span id="crack-btn-ad-label">${adCooldownLeft > 0 ? `Ad ${adCooldownLeft}s` : CRACK_AD_BUTTON_LABEL}</span></button>`
            }
          </div>
        `,
      };
    }
    case 'dispatch': {
      const spareVehs = state.vehicles.filter((v) => v.id !== state.equippedVehicleId && !v.assignedToDispatch);
      const equippedIds = new Set<string>();
      Object.values(state.hunters).forEach((h) => Object.values(h.loadout).forEach((id) => id && equippedIds.add(id)));
      const spareGear = state.inventory.filter((i) => !equippedIds.has(i.id) && !i.junk && !i.inService).slice(0, 8);
      const pickedVehId = modal.pickedVehId ?? spareVehs[0]?.id ?? '';
      const pickedVeh = state.vehicles.find((v) => v.id === pickedVehId);
      const pickedGear = (modal.pickedGearIds ?? []).filter((id) => spareGear.some((g) => g.id === id));
      const activeSlots = state.dispatch.filter((d) => d.status === 'active').length;
      const maxSlots = state.dispatchRedealToday.slots ?? 2;
      const ladder = [250, 500, 1000, 2000, 4000];
      const redealCount = state.dispatchRedealToday.count;
      const rerollsLeft = state.dispatchRedealToday.rerollsRemaining ?? Math.max(0, 5 - redealCount);
      const redealCost =
        state.dispatchRedealToday.rerollPrice !== undefined
          ? state.dispatchRedealToday.rerollPrice
          : rerollsLeft > 0
            ? ladder[Math.min(ladder.length - 1, redealCount)]
            : null;

      return {
        title: `Parallel Dispatch (${activeSlots}/${maxSlots} Active)`,
        body: `
          <div class="row-between">
            <span style="font-size:10.5px;color:var(--text-dim)">Board offers · Re-deal ladder: 250→4k Cr (${rerollsLeft} left today)</span>
            <button class="btn btn-xs btn-cyan" data-redeal-dispatch="1" ${rerollsLeft <= 0 || redealCost === null ? 'disabled' : ''}>
              ${rerollsLeft <= 0 || redealCost === null ? 'Re-deal 5/5' : `Re-deal (${redealCost} Cr)`}
            </button>
          </div>
          <div class="panel-hi stack" style="gap:4px">
            <div class="row-between">
              <span class="section-title">Spare Loadout Assignment</span>
              <div class="row" style="gap:4px">
                <button class="btn btn-xs btn-cyan" data-auto-dispatch="1">Auto-Fill Best</button>
                <span class="tag cyan">+${pickedGear.length * 15 + (pickedVehId ? 25 : 0)}% Bonus</span>
              </div>
            </div>
            <select class="sel" data-dispatch-veh="1">
              <option value="">No Spare Vehicle (Foot only)</option>
              ${spareVehs.map((v) => `<option value="${v.id}" ${pickedVehId === v.id ? 'selected' : ''}>${escHtml(v.name)} (${v.condition}% Cond · +25%)</option>`).join('')}
            </select>
            ${
              pickedVeh && pickedVeh.condition < 40
                ? `<div style="font-size:10px;color:var(--red)">${icon('alert', 10, 'var(--red)')} Breakdown Warning: ${escHtml(pickedVeh.name)} is at ${pickedVeh.condition}% Cond (8h=-24%, 24h=-72%).</div>`
                : ''
            }
            <div class="row wrap" style="gap:3px">
              ${
                spareGear.length === 0
                  ? '<span style="font-size:10px;color:var(--text-muted)">No spare unequipped gear.</span>'
                  : spareGear
                      .map((g) => {
                        const on = pickedGear.includes(g.id);
                        return `<button class="btn btn-xs ${on ? 'btn-cyan' : ''}" data-dispatch-gear="${g.id}">${escHtml(g.name.split(' ').slice(-1)[0])} (${g.stats.power})</button>`;
                      })
                      .join('')
              }
            </div>
          </div>
          ${state.dispatch
            .map((m) => {
              const pct = Math.min(100, Math.round((m.elapsedSec / m.durationSec) * 100));
              const recKey = `recall_dsp_${m.id}`;
              const recArmed = confirmGate.isArmed(recKey);
              const hrs = Math.round(m.durationSec / 3600);
              const projWear = hrs * 3;
              const willBreak = m.kind === 'courier' && pickedVeh && pickedVeh.condition - projWear <= 0;
              const lowCond = m.kind === 'courier' && pickedVeh && pickedVeh.condition - projWear < 25;
              return `
                <div class="panel-hi stack" style="gap:4px;${willBreak ? 'border-color:var(--red)' : ''}">
                  <div class="row-between">
                    <div>
                      <div style="font-weight:700;font-size:12px"><span class="tag ${m.kind === 'courier' ? 'amber' : ''}">${m.kind.toUpperCase()}</span> ${escHtml(m.title)}</div>
                      <div style="font-size:10px;color:var(--text-dim)">${hrs}h · ${escHtml(m.rewardPreview)}${m.kind === 'courier' && pickedVeh ? ` · <span style="color:${willBreak ? 'var(--red)' : lowCond ? 'var(--amber)' : 'var(--text-muted)'}">Wear -${projWear}%${willBreak ? ' (BREAKS!)' : ''}</span>` : ''}</div>
                    </div>
                    ${
                      m.status === 'ready'
                        ? `<button class="btn btn-green btn-xs" data-claim-dispatch="${m.id}">Claim</button>`
                        : m.status === 'active'
                          ? `<div class="row"><span class="tag cyan">${fmtTime(m.durationSec - m.elapsedSec)}</span><button class="btn btn-xs ${recArmed ? 'btn-confirm' : 'btn-danger'}" data-cancel-dispatch="${m.id}">${recArmed ? 'Confirm?' : 'Recall'}</button></div>`
                          : `<button class="btn btn-primary btn-xs" data-start-dispatch="${m.id}" ${activeSlots >= maxSlots ? 'disabled' : ''}>Send</button>`
                    }
                  </div>
                  ${m.status === 'active' ? `<div class="mini-bar"><div class="mini-bar-fill" style="width:${pct}%;background:var(--cyan)"></div></div>` : ''}
                </div>
              `;
            })
            .join('')}
        `,
      };
    }
    case 'areaPicker': {
      return {
        title: 'Select Roam Area (7 Zones)',
        body: `
          ${ROAM_AREAS.map((a) => {
            const active = state.run.roamAreaId === a.id;
            const duel = helpers.getAreaDuel(a.id);
            const pop = getSectorPopulation(a.id);
            const king = SECTOR_KINGS[a.id] ?? SECTOR_KINGS.dustwaste_frontier;
            const borderColor = active ? 'var(--amber)' : 'var(--border)';
            return `
              <div class="panel-hi stack" style="border-color:${borderColor};cursor:pointer;gap:3px" data-pick-area="${a.id}">
                <div class="row-between">
                  <div>
                    <div style="font-weight:700;font-size:12.5px;display:flex;align-items:center;gap:5px;flex-wrap:wrap">
                      <span>${escHtml(a.name)} <span style="color:var(--amber)">Lv.${a.level}</span></span>
                      ${a.hotDay ? `<span class="hot-flame" title="Hot Area">${icon('flame', 12, 'var(--amber)')}</span>` : ''}
                      <span class="tag">${a.danger}</span>
                    </div>
                    <div style="font-size:10px;color:var(--text-dim)">XP ${a.xpMult}x · Leg Weight ${a.legendaryWeight} · Bias: ${MANUFACTURERS[a.manufacturerBias].name}</div>
                  </div>
                  ${elementPill(a.weakness)}
                </div>
                <div class="row-between" style="font-size:9.5px;color:var(--green);gap:4px">
                  <span>● ${pop.hunters} Hunters${pop.crowdBonusPct > 0 ? ` <span class="tag amber" style="font-size:8px;padding:0 3px">+${pop.crowdBonusPct}% Crowd</span>` : ''}</span>
                  <span style="color:var(--r-legendary);font-weight:700;white-space:nowrap" title="Sector Crown Holder · ${escHtml(king.metric)}">👑 Crown: ${handleLink(king.handle)}</span>
                </div>
                <div class="row-between" style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-dim);border-top:1px solid var(--border);padding-top:3px;gap:4px">
                  <span>Foe HP: <strong>${fmtNum(duel.enemyHp)}</strong></span>
                  <span>Foe DMG: <strong>${fmtNum(duel.enemyDmgPerTick)}/t</strong></span>
                </div>
              </div>
            `;
          }).join('')}
        `,
      };
    }
    case 'bossSelector': {
      const previewId = modal.previewBossId ?? state.run.preppedBossId;
      const previewBoss = BOSSES.find((b) => b.id === previewId) ?? BOSSES[0];
      const previewIdx = BOSSES.findIndex((b) => b.id === previewBoss.id);
      const previewUnlocked = previewIdx <= state.run.unlockedBossIdx;

      return {
        title: 'Foundry Bosses (13 Sequential · Intel Only)',
        body: `
          <div class="panel-hi stack" style="border-color:var(--border-hi);gap:4px">
            <div class="row-between">
              <strong style="color:var(--red);font-size:12.5px">#${previewBoss.order} ${escHtml(previewBoss.name)} (Lv.${previewBoss.level})</strong>
              <span class="tag">${escHtml(previewBoss.title)}</span>
            </div>
            <div class="grid-3">
              <div class="stat-cell"><div class="k">Boss HP</div><div class="v" style="color:var(--red)">${fmtNum(previewBoss.hp)}</div></div>
              <div class="stat-cell"><div class="k">Weakness</div><div class="v" style="color:var(--green)">${ELEMENT_LABELS[previewBoss.weakness]}</div></div>
              <div class="stat-cell"><div class="k">Resistance</div><div class="v" style="color:var(--red)">${previewBoss.resistance ? ELEMENT_LABELS[previewBoss.resistance] : 'None'}</div></div>
            </div>
            <div style="font-size:10px;color:var(--text-dim)">${previewBoss.mechanics.map((m) => `• ${escHtml(m)}`).join(' · ')}</div>
            <div style="font-size:9.5px;color:var(--r-legendary)">Dedicated Drop (${BOSS_DROP_RATES.dedicatedLegendaryPct.toFixed(0)}% on guaranteed boss roll): ${escHtml(previewBoss.signatureDrop)}</div>
            <div class="row-between" style="gap:6px">
              <span style="font-size:10px;color:var(--text-dim);flex:1">Reward: +${fmtNum(previewBoss.rewardCr)} Cr · +${fmtNum(previewBoss.rewardXp)} XP</span>
              <button class="btn btn-xs btn-primary" data-pick-boss="${previewBoss.id}" ${previewUnlocked ? '' : 'disabled'}>
                ${previewBoss.id === state.run.preppedBossId ? 'Prepped ✓' : previewUnlocked ? 'Prep Boss' : 'Locked'}
              </button>
            </div>
          </div>

          <div class="stack" style="gap:4px;max-height:240px;overflow-y:auto">
            ${BOSSES.map((b, idx) => {
              const active = previewBoss.id === b.id;
              const unlocked = idx <= state.run.unlockedBossIdx;
              const fee = helpers.getBossEntryFee(b.id);
              const cleared = state.run.bossFirstClearedIds.includes(b.id);
              const fails = state.run.bossFailures[b.id] ?? 0;
              const pityPct = Math.min(30, fails * 3);
              const todayAttempts = state.run.bossAttemptsToday.counts[b.id] ?? 0;
              const feeScale = todayAttempts === 0 ? 1 : todayAttempts === 1 ? 2 : todayAttempts === 2 ? 4 : 8;
              return `
                <div class="panel-hi stack" style="border-color:${active ? 'var(--amber)' : 'var(--border)'};opacity:${unlocked ? 1 : 0.62};cursor:pointer;gap:3px" data-preview-boss="${b.id}">
                  <div class="row-between">
                    <strong style="color:${unlocked ? 'var(--red)' : 'var(--text-muted)'}">#${b.order} ${escHtml(b.name)} (Lv.${b.level})</strong>
                    <div class="row" style="gap:3px">
                      ${pityPct > 0 ? `<span class="tag cyan">+${pityPct}% Pity</span>` : ''}
                      ${cleared ? '<span class="tag green">Cleared</span>' : '<span class="tag amber">50% Fee</span>'}
                    </div>
                  </div>
                  <div class="row wrap" style="gap:3px">
                    <span class="tag green">Weak: ${ELEMENT_LABELS[b.weakness]}</span>
                    <span class="tag red">Res: ${b.resistance ? ELEMENT_LABELS[b.resistance] : 'None'}</span>
                    ${feeScale >= 4 ? `<span class="tag red">${feeScale}× Rematch Fee!</span>` : ''}
                  </div>
                  <div style="font-size:10px;color:var(--text-dim)">HP ${fmtNum(b.hp)} · Fee: ${fmtNum(fee)} Cr · Drop: ${escHtml(b.signatureDrop)}</div>
                </div>
              `;
            }).join('')}
          </div>
        `,
      };
    }
    case 'worldBoss': {
      const wb = state.worldBoss;
      const chassis = WORLD_BOSS_CHASSIS.find((c) => c.id === wb.chassisId) ?? WORLD_BOSS_CHASSIS[0];
      const mods =
        wb.modifierDetails && wb.modifierDetails.length > 0
          ? wb.modifierDetails.map((m) => {
              const cat = WORLD_BOSS_MODIFIERS.find((x) => x.id === m.id);
              return { id: m.id, name: m.name, desc: m.intel, tone: cat?.tone ?? ('amber' as const) };
            })
          : wb.modifierIds
              .map((id) => WORLD_BOSS_MODIFIERS.find((m) => m.id === id))
              .filter((m): m is (typeof WORLD_BOSS_MODIFIERS)[number] => Boolean(m));
      const hpPct = Math.max(0, Math.min(100, Math.round((wb.tierHpRemaining / Math.max(1, wb.tierHpMax)) * 100)));
      const nextTierHp = calcWorldBossTierHp(wb.tier1Hp, wb.currentTier + 1);
      const dailyCap = wb.dailyAttemptCap ?? WORLD_BOSS_RULES.dailyAttemptLimit;
      const attemptsLeft = Math.max(0, dailyCap - wb.attemptsUsedToday);
      const personalPct = Math.min(100, (wb.personalDamage / Math.max(1, wb.tier1Hp)) * 100);
      const tiersCleared = Math.max(0, wb.currentTier - 1);
      const dossierLine = wb.chassisDossier ?? chassis.lore;
      const mechLine = wb.chassisMechanic ? `${wb.chassisMechanic.name}: ${wb.chassisMechanic.description}` : chassis.signatureMechanic;

      return {
        title: `Weekly World Boss · ${wb.weekKey}`,
        body: `
          <div class="panel-hi stack" style="border-color:${chassis.accentHex};background:linear-gradient(135deg, ${chassis.accentHex}22, var(--panel-hi));gap:5px">
            <div class="row-between" style="gap:6px">
              <div style="min-width:0">
                <div style="font-size:9.5px;color:${chassis.accentHex};font-weight:700;text-transform:uppercase;letter-spacing:0.6px">Active Weekly Chassis · Tier ${wb.currentTier}</div>
                <div style="font-weight:700;font-size:14px;color:var(--text)">${escHtml(chassis.name)}</div>
                <div style="font-size:10px;color:var(--text-dim)">${escHtml(dossierLine)}</div>
                <div style="font-size:9.5px;color:var(--amber);margin-top:2px">${escHtml(mechLine)}</div>
              </div>
              <div class="stack" style="gap:3px;align-items:flex-end;flex-shrink:0">
                <span class="tag green">Weak: ${ELEMENT_LABELS[chassis.weakness]}</span>
                <span class="tag red">Res: ${ELEMENT_LABELS[chassis.resistance]}</span>
              </div>
            </div>

            <div class="row wrap" style="gap:4px">
              ${mods
                .map(
                  (m) => `
                <span class="tag ${m.tone}" title="${escHtml(m.desc)}">✦ ${escHtml(m.name)}: ${escHtml(m.desc)}</span>
              `,
                )
                .join('')}
            </div>

            <div class="stack" style="gap:2px;border-top:1px solid var(--border);padding-top:5px">
              <div class="row-between" style="font-size:10.5px">
                <strong style="color:var(--red)">Communal Tier ${wb.currentTier} HP</strong>
                <span style="font-family:var(--font-mono);color:var(--text)">${fmtNum(wb.tierHpRemaining)} / ${fmtNum(wb.tierHpMax)} (${hpPct}%)</span>
              </div>
              <div class="mini-bar" style="height:8px;margin:0"><div class="mini-bar-fill" style="width:${hpPct}%;background:${chassis.accentHex}"></div></div>
              <div class="row-between" style="font-size:9px;color:var(--text-muted);font-family:var(--font-mono)">
                <span>T1 HP = max(${wb.participants},8)×max(${fmtNum(wb.priorMedianDamage)},40k)×4.5 = ${fmtNum(wb.tier1Hp)}</span>
                <span>T${wb.currentTier + 1}: ${fmtNum(nextTierHp)} (×1.6)</span>
              </div>
            </div>

            ${
              modal.lastHitDmg
                ? `
              <div class="haptic-pop row-between" style="background:rgba(255,160,31,0.14);border:1px solid var(--amber);border-radius:3px;padding:4px 7px;font-size:11px">
                <strong style="color:${modal.lastHitCrit ? 'var(--r-legendary)' : 'var(--amber)'}">
                  ${modal.lastHitCrit ? '✦ CRIT RAID STRIKE!' : 'RAID STRIKE LANDED'} -${modal.lastHitDmg.toLocaleString()} DMG
                </strong>
                <span style="font-family:var(--font-mono);font-size:9.5px;color:var(--cyan)">No consumables used</span>
              </div>
            `
                : ''
            }

            <div class="row-between" style="gap:6px;margin-top:2px">
              <div style="font-size:10px;color:var(--text-dim)">
                Daily Attempts: <strong style="color:${attemptsLeft > 0 ? 'var(--green)' : 'var(--red)'};font-family:var(--font-mono)">${attemptsLeft}/${dailyCap}</strong>
                · <span style="color:var(--cyan)">No consumables consumed</span>
              </div>
              <button class="btn btn-primary btn-sm" data-attack-world-boss="1" ${attemptsLeft <= 0 ? 'disabled' : ''}>
                ${attemptsLeft > 0 ? 'Strike World Boss →' : `0/${dailyCap} Left Today`}
              </button>
            </div>
          </div>

          <div class="panel stack" style="gap:4px">
            <div class="row-between">
              <span class="section-title">60% Personal Milestones (of T1 HP)</span>
              <span style="font-family:var(--font-mono);font-size:10px;color:var(--amber)">Your DMG: ${fmtNum(wb.personalDamage)} (${personalPct.toFixed(1)}%)</span>
            </div>
            <div class="grid-5" style="display:grid;grid-template-columns:repeat(5,1fr);gap:3px">
              ${WORLD_BOSS_PERSONAL_MILESTONES.map((ms) => {
                const hit = wb.claimedPersonalMilestones.includes(ms.idx);
                return `
                  <div class="stat-cell" style="text-align:center;border-color:${hit ? 'var(--green)' : 'var(--border)'};background:${hit ? 'rgba(95,217,95,0.1)' : 'var(--panel-lo)'}">
                    <div class="k" style="color:${hit ? 'var(--green)' : 'var(--text-dim)'}">${ms.pct}% ${hit ? '✓' : ''}</div>
                    <div class="v" style="font-size:9.5px">${fmtNum(ms.rewardCr)} Cr</div>
                    <div style="font-size:8.5px;color:var(--cyan)">${ms.rewardXp} XP</div>
                    ${ms.rewardKeys > 0 ? `<div style="font-size:8.5px;color:var(--r-legendary);font-weight:700">+${ms.rewardKeys} Key</div>` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="panel stack" style="gap:4px">
            <div class="row-between">
              <span class="section-title">40% Communal Payout · ${tiersCleared} Tier${tiersCleared === 1 ? '' : 's'} Cleared</span>
              <span class="tag cyan">Weekly Keys: ${wb.weeklyKeysEarned}/${WORLD_BOSS_RULES.weeklyKeyCap} Cap</span>
            </div>
            <div style="font-size:10px;color:var(--text-dim)">
              <strong>300 Cr + 150 XP</strong> per tier cleared · <strong>+1 Cache Key</strong> every 3 tiers (cap ${WORLD_BOSS_RULES.weeklyKeyCap}/wk across personal + communal).
              <span style="color:var(--amber);font-weight:700">Never pays Legendary Cores.</span>
            </div>
          </div>

          <div class="panel stack" style="gap:4px">
            <span class="section-title">4-Week Rotating Chassis</span>
            <div class="grid-2" style="gap:4px">
              ${WORLD_BOSS_CHASSIS.map((c) => {
                const isCur = c.id === chassis.id;
                return `
                  <div class="stat-cell" style="border-color:${isCur ? c.accentHex : 'var(--border)'};background:${isCur ? `${c.accentHex}18` : 'var(--panel-lo)'}">
                    <div class="row-between" style="font-size:10.5px">
                      <strong style="color:${isCur ? c.accentHex : 'var(--text)'}">${escHtml(c.name)}</strong>
                      ${isCur ? '<span class="tag green" style="font-size:8px">LIVE</span>' : ''}
                    </div>
                    <div style="font-size:9px;color:var(--text-dim)">Weak: ${ELEMENT_LABELS[c.weakness]} · Res: ${ELEMENT_LABELS[c.resistance]}</div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          ${
            wb.recentAttackLog.length > 0
              ? `
            <div class="panel stack" style="gap:3px">
              <span class="section-title">Recent Raid Strikes</span>
              <div class="stack" style="gap:2px;max-height:110px;overflow-y:auto;font-family:var(--font-mono);font-size:9.5px">
                ${wb.recentAttackLog
                  .map(
                    (e) => `
                  <div class="row-between" style="padding:2px 4px;background:var(--panel-lo);border-radius:2px">
                    <span><strong style="color:${e.isCrit ? 'var(--r-legendary)' : 'var(--amber)'}">${e.dmg.toLocaleString()}</strong> · ${escHtml(e.note)}</span>
                    <span style="color:var(--text-muted)">T${e.tierAtHit}</span>
                  </div>
                `,
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        `,
      };
    }
    case 'dailyStreak': {
      const localRollover = getLocalRolloverLabel();
      const ladder =
        state.claimables.loginStreakLadder && state.claimables.loginStreakLadder.length > 0
          ? state.claimables.loginStreakLadder
          : [100, 150, 200, 250, 300, 400, 500].map((cr, i) => ({
              cycleDay: i + 1,
              tier: state.claimables.loginStreakTier ?? 1,
              credits: cr,
              cacheKeys: i === 6 ? 1 : 0,
              state:
                i + 1 < state.claimables.dailyStreakDay
                  ? ('earned' as const)
                  : i + 1 === state.claimables.dailyStreakDay
                    ? state.claimables.dailyClaimedToday
                      ? ('earned-today' as const)
                      : ('today' as const)
                    : ('upcoming' as const),
            }));
      const curStreak = state.claimables.loginStreakCurrent ?? state.claimables.dailyStreakDay;
      const longestStreak = state.claimables.loginStreakLongest ?? curStreak;
      const tier = state.claimables.loginStreakTier ?? 1;
      const claimedToday = state.claimables.dailyClaimedToday;
      return {
        title: `7-Day Login Streak${curStreak > 0 ? ` · ${curStreak}d` : ''}`,
        body: `
          <div style="font-size:10.5px;color:var(--cyan)">08:00 UTC Rollover (Your local: ${escHtml(localRollover)}) · Tier ${tier} · Best ${longestStreak}d</div>
          <div class="grid-4">
            ${ladder
              .map((cell) => {
                const isToday = cell.state === 'today' || cell.state === 'earned-today';
                const isEarned = cell.state === 'earned' || cell.state === 'earned-today';
                return `
                  <div class="stat-cell streak-day ${isToday ? 'today' : ''} ${isEarned ? 'earned' : ''}" style="text-align:center;border-color:${isToday ? (isEarned ? 'var(--green)' : 'var(--amber)') : isEarned ? 'var(--green)' : 'var(--border)'}">
                    <div class="k">Day ${cell.cycleDay} ${isEarned ? '✓' : ''}</div>
                    <div class="v" style="font-size:10px">${fmtNum(cell.credits)} Cr</div>
                    ${cell.cacheKeys > 0 ? `<div style="font-size:8.5px;color:var(--cyan)">+${cell.cacheKeys} Key</div>` : ''}
                    ${cell.state === 'earned-today' ? '<div style="font-size:8.5px;color:var(--green);font-weight:700">CLAIMED</div>' : ''}
                  </div>
                `;
              })
              .join('')}
          </div>
          ${
            claimedToday
              ? `<div style="font-size:10.5px;color:var(--text-dim);text-align:center;padding-top:4px">Today's streak reward is claimed. Next streak day opens at ${escHtml(localRollover)} local (08:00 UTC).</div>`
              : ''
          }
        `,
        foot: claimedToday
          ? `<div style="font-size:11px;color:var(--green);text-align:center;font-weight:700;padding:4px 0">Checked In &amp; Claimed Today ✓</div>`
          : `<button class="btn btn-primary" style="width:100%" data-claim-daily="1">Claim Day ${state.claimables.dailyStreakDay}</button>`,
      };
    }
    case 'contracts': {
      const dailies = state.claimables.contracts.filter((c) => c.kind === 'daily');
      const weeklies = state.claimables.contracts.filter((c) => c.kind === 'weekly');
      const events = state.claimables.contracts.filter((c) => c.kind === 'event');
      const dailyBonusCr = state.claimables.dailySetBonusCredits ?? 30;
      const weeklyBonusCr = state.claimables.weeklySetBonusCredits ?? 500;
      const weeklyBonusKeys = state.claimables.weeklySetBonusKeys ?? 1;
      const dailyRerollCost = state.claimables.dailyRerollCostScrap ?? 100;
      const weeklyRerollCost = state.claimables.weeklyRerollCostScrap ?? 400;

      const renderRow = (c: GameState['claimables']['contracts'][number]) => {
        const ready = !c.claimed && c.progress >= c.target;
        const canReroll = !c.claimed && !ready && (c.kind === 'daily' || c.kind === 'weekly');
        const freeUsed = c.kind === 'daily' ? state.claimables.dailyRerollFreeUsed : state.claimables.weeklyRerollFreeUsed;
        const cost = c.kind === 'daily' ? dailyRerollCost : weeklyRerollCost;
        return `
          <div class="panel-hi row-between order-slip ${ready ? 'ready' : ''}" style="gap:6px">
            <div style="min-width:0;flex:1">
              <div style="font-weight:700;font-size:12px">${escHtml(c.title)}</div>
              <div style="font-size:10px;color:var(--text-dim)">${c.progress}/${c.target} · ${escHtml(c.rewardText)}</div>
              <progress aria-label="${escHtml(c.title)}" max="${Math.max(1,c.target)}" value="${c.progress}"></progress>
            </div>
            <div class="row" style="gap:4px;flex-shrink:0">
              ${
                canReroll
                  ? `<button class="btn btn-xs" data-reroll-contracts="${c.kind}:${c.id}" title="Reroll this contract">${freeUsed ? `↻ ${cost} Sc` : '↻ Free'}</button>`
                  : ''
              }
              ${
                c.claimed
                  ? '<span class="tag green">Claimed</span>'
                  : ready
                    ? `<button class="btn btn-primary btn-xs" data-claim-contract="${c.id}">${state.account.isGuest ? icon('lock', 10) + ' Link' : 'Claim'}</button>`
                    : '<span class="tag">Active</span>'
              }
            </div>
          </div>
        `;
      };

      return {
        title: 'Contracts (Daily 3 · Weekly 5)',
        body: `
          ${
            state.account.isGuest
              ? `<div class="panel-hi row-between" style="border-color:var(--cyan)"><span style="font-size:10.5px;color:var(--cyan)">${icon('lock', 11)} Guest: Progress tracks; claiming requires linked account.</span><button class="btn btn-xs btn-cyan" data-open-modal="authPrompt">Link</button></div>`
              : ''
          }
          ${events.length > 0 ? `<div class="section-title" style="color:var(--amber)">Field Event Contracts</div>${events.map(renderRow).join('')}` : ''}
          <div class="row-between">
            <span class="section-title">Daily Set (${dailies.length} · +${fmtNum(dailyBonusCr)} Cr Auto-Bonus)</span>
            <span class="tag ${state.claimables.dailySetBonusClaimed ? 'green' : ''}" style="font-size:9px">${state.claimables.dailySetBonusClaimed ? 'Set Bonus Paid ✓' : 'Auto-paid on 3/3'}</span>
          </div>
          ${dailies.length > 0 ? dailies.map(renderRow).join('') : '<div style="font-size:10.5px;color:var(--text-muted)">No daily contracts loaded yet.</div>'}
          <div class="row-between" style="margin-top:4px">
            <span class="section-title">Weekly Set (${weeklies.length} · ${weeklyBonusKeys > 0 ? `+${weeklyBonusKeys} Key & ` : ''}+${fmtNum(weeklyBonusCr)} Cr)</span>
            <span class="tag ${state.claimables.weeklySetBonusClaimed ? 'green' : ''}" style="font-size:9px">${state.claimables.weeklySetBonusClaimed ? 'Set Bonus Paid ✓' : 'Auto-paid on 5/5'}</span>
          </div>
          ${weeklies.length > 0 ? weeklies.map(renderRow).join('') : '<div style="font-size:10.5px;color:var(--text-muted)">No weekly contracts loaded yet.</div>'}
        `,
      };
    }
    case 'offlineRecap': {
      const r = state.claimables.offlineRecap;
      const isMaxLv = state.account.level >= 100;
      const capHours = Math.min(24, stats.offlineCapHours);
      const capMin = capHours * 60;
      const awayHours = r ? Math.max(1 / 60, r.awayMinutes / 60) : 0;
      const crHr = r ? Math.round(r.credits / awayHours) : 0;
      const xpHr = r ? Math.round(r.xp / awayHours) : 0;
      const dropsHr = r ? (r.itemsFound / awayHours).toFixed(1) : '0';
      const capRemMin = r ? Math.max(0, capMin - r.awayMinutes) : capMin;

      return {
        title: 'Return Summary & Away Cap (24h Max)',
        body: `
          ${
            r
              ? `
            <div class="panel-hi stack" style="border-color:var(--amber);gap:5px">
              <div class="row-between">
                <div style="font-weight:700;color:var(--amber)">While You Were Away · ${fmtTime(r.awayMinutes * 60)} (${r.activityKind.toUpperCase()})</div>
                ${r.wasCapped ? `<span class="tag red" style="font-size:8.5px">CAPPED (${capHours}h / 24h MAX)</span>` : ''}
              </div>
              <div style="font-size:11px;color:var(--text-dim)">
                ${r.activityKind === 'crafting' ? 'Bench Automation processed queued units while away.' : r.activityKind === 'extraction' ? 'Vault Bore shaft completed automated extraction passes.' : r.credits === 0 ? 'Area outmatched or earnings paused — settled at 0.' : 'Scrapyard patrol cleared rogue salvage drones.'}
              </div>
              <div class="haul">
                ${([['Credits', r.credits], ['Scrap', r.scrap], ['XP', r.xp], ['Gear drops', r.itemsFound]] as const)
                  .map(([label,value]) => `<div><strong>+${fmtNum(value)}</strong>${label}</div>`).join('')}
              </div>
              <div class="grid-3">
                <div class="stat-cell"><div class="k">Credits/hr</div><div class="v" style="color:var(--amber)">${fmtNum(crHr)}</div></div>
                <div class="stat-cell"><div class="k">XP/hr</div><div class="v" style="color:var(--cyan)">${fmtNum(xpHr)}</div></div>
                <div class="stat-cell"><div class="k">Drops/hr</div><div class="v" style="color:var(--green)">${dropsHr}</div></div>
              </div>
              <div style="font-size:10px;color:var(--text-muted)">
                Active Cap: ${capHours}h / 24h Strict Max${r.wasCapped && r.rawAwayMinutes ? ` · Away ${fmtTime(r.rawAwayMinutes * 60)} (clamped to ${capHours}h)` : ` · ${fmtTime(capRemMin * 60)} headroom left`}
              </div>
            </div>
          `
              : `
            <div class="panel-hi stack" style="gap:4px">
              <div style="font-weight:700">${isMaxLv ? 'MAX LEVEL (Lv. 100 · 1.50B XP)' : `Account Level ${state.account.level} / 100`}</div>
              <div style="font-size:11px;color:var(--text-dim)">${isMaxLv ? 'Level 100 cap reached (12,480,235 XP total).' : `XP to next: ${fmtNum(state.account.xp)} / ${fmtNum(state.account.xpToNext)}`}</div>
              <div class="row-between" style="font-size:10.5px;color:var(--cyan);border-top:1px solid var(--border);padding-top:4px">
                <span>Offline Gains Cap</span>
                <strong>${capHours}h 00m active · 24h 00m strict max</strong>
              </div>
              <div style="font-size:9.5px;color:var(--text-muted)">2h base + Skills + Research + Relics — strictly capped at 24h (86,400s) maximum.</div>
            </div>
          `
          }
          <div class="panel-hi row-between">
            <div>
              <div style="font-weight:700;font-size:11.5px">${icon('bell', 11, 'var(--cyan)')} Return & Bench Alerts</div>
              <div style="font-size:10px;color:var(--text-dim)">Get notified when Dispatch or Craft batches finish.</div>
            </div>
            <button class="btn btn-xs ${state.settings.notificationsEnabled ? 'btn-green' : 'btn-cyan'}" data-toggle-notif-primer="1">
              ${state.settings.notificationsEnabled ? 'Enabled' : 'Enable Alerts'}
            </button>
          </div>
        `,
        foot: r ? `<button class="btn btn-primary" style="width:100%" data-claim-offline="1">Collect Offline Haul</button>` : undefined,
      };
    }
    case 'settings': {
      const delAccKey = 'delete_account_confirm';
      const delAccArmed = confirmGate.isArmed(delAccKey);
      const adapter = getPlatformAdapter();
      const volPct = Math.round(state.settings.masterVolume ?? 75);
      return {
        title: 'Settings & Accessibility',
        body: `
          <div class="section-title">Audio</div>
          <div class="panel-hi stack" style="gap:6px">
            <div class="row-between">
              <span style="font-weight:700">Master Audio Volume</span>
              <div class="row" style="gap:6px">
                <span style="font-family:var(--font-mono);font-size:11px;color:var(--amber)">${state.settings.muted ? 'MUTED' : `${volPct}%`}</span>
                <button class="btn btn-xs ${state.settings.muted ? 'btn-danger' : 'btn-green'}" data-toggle-master-mute="1">
                  ${state.settings.muted ? 'Unmute' : 'Mute All'}
                </button>
              </div>
            </div>
            <div class="row" style="gap:8px;align-items:center">
              <span style="font-size:10px;color:var(--text-muted)">0%</span>
              <input
                type="range"
                class="vol-slider"
                min="0"
                max="100"
                step="1"
                value="${volPct}"
                data-master-volume="1"
                aria-label="Master Audio Volume"
                style="flex:1"
                ${state.settings.muted ? 'disabled' : ''}
              />
              <span style="font-size:10px;color:var(--text-muted)">100%</span>
            </div>
          </div>
          <div class="panel-hi row-between"><span>Sound Effects (SFX)</span><button class="btn btn-xs ${state.settings.soundEnabled ? 'btn-green' : ''}" data-toggle-sfx="1">${state.settings.soundEnabled ? 'ON' : 'MUTED'}</button></div>
          <div class="panel-hi row-between"><span>Industrial Wasteland BGM</span><button class="btn btn-xs ${state.settings.musicEnabled ? 'btn-green' : ''}" data-toggle-bgm="1">${state.settings.musicEnabled ? 'ON' : 'MUTED'}</button></div>
          <div class="section-title">Display</div>
          <div class="panel-hi row-between"><span>Reduced Motion</span><button class="btn btn-xs ${state.settings.reducedMotion ? 'btn-green' : ''}" data-toggle-reduced-motion="1" aria-label="Reduced motion" aria-pressed="${state.settings.reducedMotion}">${state.settings.reducedMotion ? 'ON' : 'OFF'}</button></div>
          <div class="panel-hi row-between">
            <span>Font Size / UI Density</span>
            <button class="btn btn-xs ${state.settings.uiDensity === 'comfortable' ? 'btn-cyan' : ''}" data-toggle-density="1">
              ${state.settings.uiDensity === 'comfortable' ? 'Comfortable' : 'Compact'}
            </button>
          </div>
          <div class="section-title">Automation &amp; away time</div>
          <div class="panel-hi row-between">
            <span>Auto-Salvage Threshold</span>
            <select class="sel" data-set-autosalvage="1" aria-label="Auto-salvage threshold" style="width:130px">
              <option value="none" ${state.settings.autoSalvageBelow === 'none' ? 'selected' : ''}>Off</option>
              ${(['common', 'uncommon', 'rare'] as Rarity[]).map((r) => `<option value="${r}" ${state.settings.autoSalvageBelow === r ? 'selected' : ''}>&le; ${RARITY_LABELS[r]}</option>`).join('')}
            </select>
          </div>
          <div class="panel-hi row-between">
            <span>Offline Away Cap Limiter</span>
            <select class="sel" data-set-offline-cap="1" aria-label="Offline cap" style="width:130px">
              <option value="auto" ${state.settings.offlineCapHours == null ? 'selected' : ''}>Earned Max</option>
              ${[1, 2, 4, 6, 8, 12, 16, 24].map((h) => `<option value="${h}" ${state.settings.offlineCapHours === h ? 'selected' : ''}>${h}h</option>`).join('')}
            </select>
          </div>
          <div class="panel stack" style="gap:4px">
            <div class="section-title">Push & Local Alerts</div>
            <div class="row-between" style="font-size:11px"><span>Low Fuel (&lt;10u) / Worn (&lt;55%)</span><button class="btn btn-xs ${state.settings.pushLowFuelCondition ? 'btn-green' : ''}" data-toggle-push="pushLowFuelCondition">${state.settings.pushLowFuelCondition ? 'ON' : 'OFF'}</button></div>
            <div class="row-between" style="font-size:11px"><span>Dispatch Completed</span><button class="btn btn-xs ${state.settings.pushDispatchReady ? 'btn-green' : ''}" data-toggle-push="pushDispatchReady">${state.settings.pushDispatchReady ? 'ON' : 'OFF'}</button></div>
            <div class="row-between" style="font-size:11px"><span>Craft Batch Ready</span><button class="btn btn-xs ${state.settings.pushCraftReady ? 'btn-green' : ''}" data-toggle-push="pushCraftReady">${state.settings.pushCraftReady ? 'ON' : 'OFF'}</button></div>
            <div class="row-between" style="font-size:11px"><span>Weekly Standings Reset</span><button class="btn btn-xs ${state.settings.pushWeeklyReset ? 'btn-green' : ''}" data-toggle-push="pushWeeklyReset">${state.settings.pushWeeklyReset ? 'ON' : 'OFF'}</button></div>
          </div>
          <div class="panel stack" style="gap:5px">
            <div class="section-title">Field Guide &amp; Tutorials</div>
            <div class="row-between" style="font-size:11px">
              <span>Field Manual &amp; Glossary</span>
              <button class="btn btn-xs btn-cyan" data-open-modal="fieldManual">${icon('book', 10)} Open Manual</button>
            </div>
            <div class="row-between" style="font-size:11px">
              <span>Starter Guide (Hands-On Steps)</span>
              <button class="btn btn-xs" data-restart-onboarding="1">${state.onboarding.active && !state.onboarding.completed && !state.onboarding.skipped ? 'Restart Guide' : 'Launch Guide'}</button>
            </div>
            <div class="row-between" style="font-size:11px">
              <span>60s Quick Visual Tour</span>
              <button class="btn btn-xs btn-cyan" data-start-tour="1">${state.settings.tourCompleted ? 'Replay Tour' : 'Start Tour'}</button>
            </div>
          </div>
          <div class="section-title">Support &amp; account</div>
          <div class="row wrap" style="gap:4px">
            <button class="btn btn-xs" data-open-modal="dailyStreak">Daily Streak (Day ${state.claimables.dailyStreakDay})</button>
            <button class="btn btn-xs" data-open-modal="whatsNew">What's New (${APP_VERSION})</button>
            <button class="btn btn-xs" data-toggle-support="1">Support</button>
            <button class="btn btn-xs ${delAccArmed ? 'btn-confirm' : 'btn-danger'}" data-delete-account="1" style="margin-left:auto">
              ${delAccArmed ? 'Confirm Wipe?' : 'Delete Account'}
            </button>
          </div>
          ${
            modal.showSupport
              ? `<div class="panel-hi stack" style="gap:4px"><div style="font-size:11px;font-weight:700">Support Diagnostics</div><div style="font-size:10px;color:var(--text-dim)">Build: ${APP_VERSION} · Handle: @${escHtml(state.account.handle)}${state.account.id ? ` · Account: ${escHtml(state.account.id)}` : ''} · Platform: ${escHtml(adapter.getPlatform())} (${escHtml(adapter.name)})</div></div>`
              : ''
          }
          <div style="font-size:10px;color:var(--text-muted);text-align:center;padding-top:4px">CyberCache ${APP_VERSION} · Terms of Salvage · Privacy Policy</div>
        `,
      };
    }
    case 'fieldManual': {
      const step = modal.step ?? 0;
      const q = (modal.search ?? '').toLowerCase();
      const s = FIELD_MANUAL_STEPS[step] ?? FIELD_MANUAL_STEPS[0];
      const gloss = GLOSSARY_ENTRIES.filter((g) => !q || g.term.toLowerCase().includes(q) || g.def.toLowerCase().includes(q));
      return {
        title: 'Field Manual & Glossary',
        body: `
          <div class="panel-hi stack">
            <div class="row-between">
              <div style="font-weight:700;color:var(--amber)">${escHtml(s.title)}</div>
              <button class="btn btn-xs btn-cyan" data-start-tour="1">60s Tour</button>
            </div>
            <div style="font-size:11.5px;color:var(--text)">${escHtml(s.body)}</div>
            <button class="btn btn-xs btn-cyan" data-manual-jump="${s.tab}">${escHtml(s.cta)} →</button>
            <div class="row-between" style="margin-top:4px">
              <button class="btn btn-xs" data-manual-step="${Math.max(0, step - 1)}" ${step === 0 ? 'disabled' : ''}>Prev</button>
              <span style="font-size:10px;color:var(--text-muted)">${step + 1} / ${FIELD_MANUAL_STEPS.length}</span>
              <button class="btn btn-xs btn-primary" data-manual-step="${Math.min(FIELD_MANUAL_STEPS.length - 1, step + 1)}" ${step === FIELD_MANUAL_STEPS.length - 1 ? 'disabled' : ''}>Next</button>
            </div>
          </div>
          <input class="inp" placeholder="Search glossary terms (Escrow, Core, Bank)..." value="${escHtml(modal.search ?? '')}" data-manual-search="1" />
          <div class="stack" style="gap:4px">
            ${
              gloss.length === 0
                ? '<div style="font-size:11px;color:var(--text-muted)">No glossary matches.</div>'
                : gloss.map((g) => `<div style="font-size:11px"><strong style="color:var(--cyan)">${escHtml(g.term)}:</strong> <span style="color:var(--text-dim)">${escHtml(g.def)}</span></div>`).join('')
            }
          </div>
        `,
      };
    }
    case 'activityLog': {
      const subView = modal.subView ?? 'feed';
      const scope = modal.scope ?? 'all';
      const filter = modal.tagFilter ?? 'All';
      const q = (modal.search ?? '').toLowerCase();
      const rivals = new Set(state.social.rivalHandles);

      const subBar = `
        <div class="seg-bar">
          <button class="seg-btn ${subView === 'feed' ? 'active' : ''}" data-log-sub="feed">Activity Feed</button>
          <button class="seg-btn ${subView === 'pnl' ? 'active' : ''}" data-log-sub="pnl">Market P&amp;L</button>
          <button class="seg-btn ${subView === 'forensics' ? 'active' : ''}" data-log-sub="forensics">Death Forensics</button>
        </div>
      `;

      let body: string;
      if (subView === 'pnl') {
        const hist = state.market.history;
        const totalSold = hist.filter((h) => h.side === 'sell').reduce((s, h) => s + h.priceCr, 0);
        const totalBought = hist.filter((h) => h.side === 'buy').reduce((s, h) => s + h.priceCr, 0);
        const feesBurned = hist.reduce((s, h) => s + (h.feeCr ?? (h.side === 'sell' ? Math.round(h.priceCr * 0.05) : 0)), 0);
        const net = totalSold - totalBought - feesBurned;
        body = `
          ${subBar}
          <div class="grid-4">
            <div class="stat-cell"><div class="k">Sales</div><div class="v" style="color:var(--green)">+${fmtNum(totalSold)}</div></div>
            <div class="stat-cell"><div class="k">Buys</div><div class="v" style="color:var(--red)">-${fmtNum(totalBought)}</div></div>
            <div class="stat-cell"><div class="k">5% Fees</div><div class="v" style="color:var(--amber)">-${fmtNum(feesBurned)}</div></div>
            <div class="stat-cell"><div class="k">Net P&amp;L</div><div class="v" style="color:${net >= 0 ? 'var(--green)' : 'var(--red)'}">${net >= 0 ? '+' : ''}${fmtNum(net)}</div></div>
          </div>
          <div class="stack" style="gap:3px;max-height:260px;overflow-y:auto">
            ${
              hist.length === 0
                ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No market trades recorded yet.</div>'
                : hist
                    .map(
                      (h) => `
                  <div class="row-between" style="font-size:10.5px;padding:4px 6px;background:var(--panel-lo);border:1px solid var(--border);border-radius:3px">
                    <div>
                      <span class="tag ${h.side === 'sell' ? 'green' : 'amber'}">${h.side.toUpperCase()}</span>
                      <strong>${escHtml(h.itemName)}</strong>
                      <div style="font-size:9px;color:var(--text-dim)">vs ${handleLink(h.counterparty)} · ${fmtTimestamp(h.ts)}</div>
                    </div>
                    <span style="font-family:var(--font-mono);color:${h.side === 'sell' ? 'var(--green)' : 'var(--red)'}">${h.side === 'sell' ? '+' : '-'}${fmtNum(h.priceCr)} Cr</span>
                  </div>
                `,
                    )
                    .join('')
            }
          </div>
        `;
      } else if (subView === 'forensics') {
        const list = state.social.deathForensics ?? [];
        body = `
          ${subBar}
          <div style="font-size:10px;color:var(--text-dim)">Post-mortem combat telemetry from recent hunter knockdowns with tactical counter-advice.</div>
          <div class="stack" style="gap:5px;max-height:290px;overflow-y:auto">
            ${
              list.length === 0
                ? '<div style="font-size:11px;color:var(--green);padding:8px">Zero deaths recorded! Clean survival streak.</div>'
                : list
                    .map(
                      (df) => `
                  <div class="panel-hi stack" style="border-color:var(--red);gap:3px">
                    <div class="row-between">
                      <strong style="color:var(--red);font-size:11.5px">${icon('skull', 11, 'var(--red)')} ${escHtml(df.enemyName)}</strong>
                      <span style="font-size:9.5px;color:var(--text-muted)">${escHtml(df.location)} · ${fmtTimestamp(df.ts)}</span>
                    </div>
                    <div class="grid-3">
                      <div class="stat-cell"><div class="k">Incoming/Tick</div><div class="v" style="color:var(--red)">${fmtNum(df.incomingDmgPerTick)}</div></div>
                      <div class="stat-cell"><div class="k">HP / Shield</div><div class="v">${fmtNum(df.playerMaxHp)}/${fmtNum(df.playerMaxShield)}</div></div>
                      <div class="stat-cell"><div class="k">Mitigation</div><div class="v">${df.mitigationPct}%</div></div>
                    </div>
                    <div style="font-size:10px;color:var(--text)"><strong>Cause:</strong> ${escHtml(df.cause)}</div>
                    <div style="font-size:10px;color:var(--cyan)"><strong>Tactical Fix:</strong> ${escHtml(df.advice)}</div>
                  </div>
                `,
                    )
                    .join('')
            }
          </div>
        `;
      } else {
        const filtered = state.activityLog.filter((l) => {
          if (filter !== 'All' && l.tag !== filter) return false;
          if (scope === 'public' && l.isPublic === false) return false;
          if (scope === 'private' && l.isPublic !== false) return false;
          if (scope === 'rivals' && (!l.handle || !rivals.has(l.handle))) return false;
          if (q && !l.text.toLowerCase().includes(q) && !l.tag.toLowerCase().includes(q)) return false;
          return true;
        });
        body = `
          ${subBar}
          <div class="row-between wrap" style="gap:4px">
            <div class="row" style="gap:2px">
              ${(['all', 'public', 'private', 'rivals'] as const)
                .map(
                  (sc) => `<button class="btn btn-xs ${scope === sc ? 'btn-cyan' : ''}" data-log-scope="${sc}">${sc === 'rivals' ? `Rivals (${rivals.size})` : sc.toUpperCase()}</button>`,
                )
                .join('')}
            </div>
            <button class="btn btn-xs ${state.social.publicLogEnabled ? 'btn-green' : ''}" data-toggle-public-log="1" title="Toggle whether new log events are Public or Private">
              ${state.social.publicLogEnabled ? 'Broadcast: PUBLIC' : 'Broadcast: PRIVATE'}
            </button>
          </div>
          <div class="row">
            <input class="inp" placeholder="Search log by item or event..." value="${escHtml(modal.search ?? '')}" data-log-search="1" style="flex:1" />
            <button class="btn btn-xs btn-cyan" data-export-log="json">JSON</button>
            <button class="btn btn-xs" data-export-log="csv">CSV</button>
          </div>
          <div class="row wrap" style="gap:3px">
            <button class="btn btn-xs ${filter === 'All' ? 'btn-primary' : ''}" data-log-filter="All">All</button>
            ${ACTIVITY_LOG_TAGS.map((t) => `<button class="btn btn-xs ${filter === t ? 'btn-primary' : ''}" data-log-filter="${t}">${t}</button>`).join('')}
          </div>
          <div class="stack" style="gap:2px;max-height:250px;overflow-y:auto">
            ${
              filtered.length === 0
                ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No entries match this filter.</div>'
                : filtered
                    .map(
                      (l) => `
                <div style="font-size:10.5px;padding:4px 0;border-bottom:1px solid var(--border)">
                  <span class="tag" style="font-size:8.5px">${l.tag}</span>
                  <span class="${l.rarity ? rarityClass(l.rarity) : ''}">${escHtml(l.text)}</span>
                  ${l.handle ? ` ${handleLink(l.handle)}` : ''}
                  ${l.rollReceipt || l.itemSnapshot ? `<button class="tag cyan" style="font-size:8px;margin-left:3px;cursor:pointer" data-open-drop-card="${l.id}">Receipt / Card</button>` : l.odds ? `<button class="tag cyan" style="font-size:8px;margin-left:3px;cursor:pointer" data-odds-tip="${l.id}">Odds ⓘ</button>` : ''}
                  ${modal.oddsTipId === l.id && l.odds ? `<div style="font-size:9.5px;color:var(--cyan);margin-top:2px;padding-left:6px">Roll Receipt: ${escHtml(l.odds)}</div>` : ''}
                </div>
              `,
                    )
                    .join('')
            }
          </div>
        `;
      }

      return {
        title: 'Forensic Activity Log & Ledger',
        body,
      };
    }
    case 'statBreakdown': {
      const focus: RundownStatKey = modal.focusStat ?? 'dps';
      const wfKey: keyof ComputedStats['waterfall'] =
        focus === 'critMult'
          ? 'critChance'
          : focus === 'shieldBreak'
            ? 'maxShield'
            : focus === 'killSpeed'
              ? 'dps'
              : focus;
      const wfRows = stats.waterfall[wfKey] ?? stats.waterfall.dps;
      const wfMax = Math.max(1, ...wfRows.map((r) => Math.abs(r.value)));
      const mitCapPct = Math.min(100, Math.round((stats.mitigationPct / 80) * 100));
      const eq = stats.dmgEquation;

      const pills: Array<{ k: RundownStatKey; lbl: string }> = [
        { k: 'dps', lbl: 'DPS' },
        { k: 'dmgPerTick', lbl: 'Dmg/Tick' },
        { k: 'killSpeed', lbl: 'Kill Speed' },
        { k: 'critChance', lbl: 'Crit' },
        { k: 'maxHp', lbl: 'HP' },
        { k: 'maxShield', lbl: 'Shield' },
        { k: 'mitigation', lbl: 'Mitigation' },
      ];

      const confirmed = stats.confirmedTick && ['dps', 'dmgPerTick', 'mitigation'].includes(wfKey);
      const filteredSources = confirmed ? [] : stats.sources.filter((s) => !s.statKey || s.statKey === focus);
      const killsPerMin = Number((stats.projectedKillsPerTick * 20).toFixed(1));
      return {
        title: `Waterfall Breakdown · ${focus === 'killSpeed' ? 'KILL SPEED' : focus.toUpperCase()}`,
        body: `
          <div class="seg-bar">
            ${pills.map((p) => `<button class="seg-btn ${focus === p.k ? 'active' : ''}" data-open-stat="${p.k}">${p.lbl}</button>`).join('')}
          </div>

          <div class="grid-4">
            <div class="stat-cell" style="${focus === 'dps' ? 'border-color:var(--amber)' : ''}"><div class="k">Eff. DPS</div><div class="v" style="color:var(--amber)">${fmtNum(stats.dps)}</div></div>
            <div class="stat-cell" style="${focus === 'dmgPerTick' ? 'border-color:var(--amber)' : ''}"><div class="k">Dmg/Tick</div><div class="v">${fmtNum(stats.dmgPerTick)}</div></div>
            <div class="stat-cell" style="${focus === 'killSpeed' ? 'border-color:var(--amber)' : ''}"><div class="k">Kills/Tick</div><div class="v" style="color:var(--cyan)">${stats.liveKillsPerTick.toFixed(2)}/t</div></div>
            <div class="stat-cell" style="${focus === 'maxHp' || focus === 'mitigation' ? 'border-color:var(--amber)' : ''}"><div class="k">EHP</div><div class="v" style="color:var(--green)">${fmtNum(stats.ehp)}</div></div>
          </div>

          ${
            focus === 'killSpeed'
              ? `
            <div class="panel-hi stack" style="border-color:var(--cyan);gap:5px">
              <div class="row-between">
                <span class="section-title" style="color:var(--cyan)">Encounter Speed &amp; Kill Frequency</span>
                <span class="tag amber">~${killsPerMin} Kills/min</span>
              </div>
              <div class="grid-4">
                <div class="stat-cell"><div class="k">Overkill</div><div class="v" style="color:var(--amber)">${stats.overkillSpilloverPct}%</div></div>
                <div class="stat-cell"><div class="k">Execute</div><div class="v" style="color:var(--red)">${stats.executeThresholdPct}%</div></div>
                <div class="stat-cell"><div class="k">Ambush</div><div class="v" style="color:var(--cyan)">${stats.ambushChancePct}%</div></div>
                <div class="stat-cell"><div class="k">Pack %</div><div class="v" style="color:var(--green)">${stats.packSpawnChancePct}%</div></div>
              </div>
              <div style="font-size:10px;color:var(--text-dim);line-height:1.35">
                <div>• <strong>Weapon Mode:</strong> <span style="color:${stats.isAoeWeapon ? 'var(--green)' : 'var(--text)'}">${escHtml(stats.aoeWeaponLabel)}</span> — ${stats.isAoeWeapon ? 'hits all Pack members simultaneously.' : 'hits front target & spills via Overkill.'}</div>
                <div>• <strong>Projected Pace:</strong> ${stats.projectedKillsPerTick.toFixed(2)} kills/tick · <strong>Live (10t avg):</strong> ${stats.liveKillsPerTick.toFixed(2)} kills/tick</div>
                <div>• Scale via Skill Trees, Relic affixes, and deployed Vehicles.</div>
              </div>
            </div>
          `
              : ''
          }

          ${
            focus === 'dmgPerTick' && !confirmed
              ? `
            <div class="panel-hi stack" style="border-color:var(--amber);gap:4px">
              <div class="section-title" style="color:var(--amber)">Loadout estimate (${escHtml(eq.targetName)})</div>
              <div style="font-size:10px;color:var(--text-dim)">Weapon Base × (1 + Skill/Mod %) × Crit Avg × Element Matchup × Mutator × 0.48</div>
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--cyan);background:var(--bg-base);border:1px solid var(--border);border-radius:3px;padding:5px 7px">
                ${eq.weaponBase} × ${eq.skillModMult.toFixed(2)} × ${eq.critAvgMult.toFixed(2)} × ${eq.elementMult.toFixed(2)} × ${eq.mutatorMult.toFixed(2)} × 0.48 = <strong style="color:var(--amber)">${fmtNum(eq.total)} / tick</strong>
              </div>
            </div>
          `
              : ''
          }

          ${
            focus === 'dps' && !confirmed
              ? `
            <div class="panel-hi row-between" style="border-color:var(--cyan);font-size:10.5px">
              <span><strong>Weapon Split:</strong> Primary <strong style="color:var(--amber)">+${fmtNum(stats.primaryDps)} DPS</strong></span>
              <span class="tag cyan">Secondary (30% wt): +${fmtNum(stats.secondaryDps)} DPS</span>
            </div>
          `
              : ''
          }

          ${
            focus === 'maxHp' || focus === 'maxShield' || focus === 'mitigation'
              ? `
            <div class="panel-hi stack" style="border-color:var(--green);gap:4px">
              <div class="row-between" style="font-size:10.5px">
                <span>Effective HP (EHP): <strong style="color:var(--green);font-family:var(--font-mono)">${fmtNum(stats.ehp)}</strong></span>
                <span class="tag ${stats.mitigationPct >= 75 ? 'amber' : 'cyan'}">Mitigation ${stats.mitigationPct}% / 80% Cap</span>
              </div>
              <div class="mini-bar" style="height:6px"><div class="mini-bar-fill" style="width:${mitCapPct}%;background:${stats.mitigationPct >= 75 ? 'var(--amber)' : 'var(--cyan)'}"></div></div>
              <div style="font-size:9.5px;color:var(--text-dim)">
                EHP = (${fmtNum(stats.hullHp)} Hull + ${fmtNum(stats.maxShield)} Shield) ÷ (1 − ${stats.mitigationPct}%) · ${Math.max(0, 80 - stats.mitigationPct)}% headroom to cap.
              </div>
            </div>
          `
              : ''
          }

          <div class="panel stack" style="gap:4px">
            <div class="section-title">${confirmed ? `Confirmed roaming tick #${stats.confirmedTick}` : 'Loadout breakdown'}</div>
            ${wfRows
              .map((row) => {
                const pct = row.value > 0 ? Math.max(6, Math.round((row.value / wfMax) * 100)) : 0;
                const barCol =
                  row.bucket === 'Base'
                    ? 'var(--text-dim)'
                    : row.bucket === 'Gear'
                      ? 'var(--amber)'
                      : row.bucket === 'Skill Tree'
                        ? 'var(--cyan)'
                        : row.bucket === 'Cache Rank'
                          ? 'var(--r-legendary)'
                          : 'var(--green)';
                return `
                  <div class="stack" style="gap:2px">
                    <div class="row-between" style="font-size:10.5px">
                      <span><strong>${row.bucket}</strong> <span style="color:var(--text-muted);font-size:9.5px">· ${escHtml(row.detail)}</span></span>
                      <strong style="font-family:var(--font-mono);color:${barCol}">${escHtml(row.display)}</strong>
                    </div>
                    <div class="mini-bar" style="height:4px"><div class="mini-bar-fill" style="width:${pct}%;background:${barCol}"></div></div>
                  </div>
                `;
              })
              .join('')}
          </div>

          ${filteredSources.length ? '<div class="section-title" style="margin-top:2px">Active Modifier Sources</div>' : ''}
          ${filteredSources.map((s) => `<div class="row-between" style="font-size:10.5px;padding:2px 0;border-bottom:1px solid var(--border)"><span>${escHtml(s.label)}</span><strong style="color:var(--amber)">${escHtml(s.value)}</strong></div>`).join('')}
        `,
        foot:
          focus === 'dps'
            ? `<button class="btn btn-xs btn-cyan" style="width:100%" data-open-modal="damageBreakdown">View Elemental &amp; Crit Share →</button>`
            : undefined,
      };
    }
    case 'manufacturerDetail': {
      const m = MANUFACTURERS[modal.makerId];
      const g = MANUFACTURER_GIMMICKS[modal.makerId];
      if (!m || !g) return null;
      const repRank = state.market.repRanks[modal.makerId] ?? 0;
      const repStanding = state.market.repStanding[modal.makerId] ?? 0;
      return {
        title: `Manufacturer · ${m.name}`,
        body: `
          <div class="panel-hi stack" style="border-color:${g.accentHex};gap:5px">
            <div class="row-between">
              <div>
                <div style="font-weight:700;font-size:15px;color:${g.accentHex}">${escHtml(m.name)}</div>
                <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(m.tagline)}</div>
              </div>
              <span class="tag" style="color:${g.accentHex};border-color:${g.accentHex}66">Rep Rk.${repRank} (${fmtNum(repStanding)})</span>
            </div>
            <div class="panel stack" style="gap:3px">
              <div class="section-title" style="color:${g.accentHex}">Live Combat Gimmick: ${escHtml(g.name)}</div>
              <div style="font-size:11px;color:var(--text)">${escHtml(g.desc)}</div>
              <div style="font-size:10px;color:var(--amber)">Signature Perk: ${escHtml(m.signaturePerk)}</div>
            </div>
            <div class="grid-2">
              <div class="stat-cell">
                <div class="k">Best Weapon Types</div>
                <div class="v" style="font-size:11px;color:var(--cyan)">${m.bestWeapons.join(' · ')}</div>
              </div>
              <div class="stat-cell">
                <div class="k">Best Hunter Pairing</div>
                <div class="v" style="font-size:10.5px">${escHtml(m.bestHunter)}</div>
              </div>
            </div>
            <div style="font-size:10px;color:var(--text-dim)">Specialty: ${escHtml(m.specialty)}</div>
          </div>
        `,
        foot: `<button class="btn btn-xs btn-cyan" style="width:100%" data-go-market-sub="rep">Open ${escHtml(m.name)} Rep Desk →</button>`,
      };
    }
    case 'synergyDetail': {
      const { combos, antiSynergies } = detectBuildSynergies(state, stats);
      return {
        title: `Active Combos (${combos.length}) & Warnings (${antiSynergies.length})`,
        body: `
          <div class="section-title" style="color:var(--green)">Active Build Synergies</div>
          ${
            combos.length === 0
              ? '<div class="panel" style="font-size:11px;color:var(--text-muted)">No active combos yet. Match weapon manufacturer to your Hunter, equip a matching Class Mod, or counter the prepped Boss element!</div>'
              : combos
                  .map(
                    (c) => `
                <div class="panel-hi stack" style="border-color:var(--${c.tone});gap:2px">
                  <div style="font-weight:700;font-size:11.5px;color:var(--${c.tone})">✦ ${escHtml(c.label)}</div>
                  <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(c.detail)}</div>
                </div>
              `,
                  )
                  .join('')
          }
          <div class="section-title" style="color:var(--red);margin-top:4px">Anti-Synergies &amp; Conflicts</div>
          ${
            antiSynergies.length === 0
              ? '<div class="panel" style="font-size:11px;color:var(--green)">✓ Clean build — zero anti-synergy conflicts detected!</div>'
              : antiSynergies
                  .map(
                    (a) => `
                <div class="panel-hi stack" style="border-color:var(--${a.tone});background:rgba(255,85,102,0.08);gap:2px">
                  <div style="font-weight:700;font-size:11.5px;color:var(--${a.tone})">⚠ ${escHtml(a.label)}</div>
                  <div style="font-size:10.5px;color:var(--text)">${escHtml(a.detail)}</div>
                </div>
              `,
                  )
                  .join('')
          }
        `,
      };
    }
    case 'presetDiff': {
      const h = state.hunters[state.activeHunterId];
      const presets = h.presets;
      const aId = modal.presetAId && presets.some((p) => p.id === modal.presetAId) ? modal.presetAId : h.activePresetId;
      const bId =
        modal.presetBId && presets.some((p) => p.id === modal.presetBId)
          ? modal.presetBId
          : (presets.find((p) => p.id !== aId)?.id ?? aId);
      const pA = presets.find((p) => p.id === aId) ?? presets[0];
      const pB = presets.find((p) => p.id === bId) ?? presets[0];
      const cmp = pA && pB ? helpers.comparePresets(pA.id, pB.id) : null;

      return {
        title: 'Preset Side-by-Side Diff',
        body: `
          <div class="grid-2">
            <select class="sel" data-preset-diff-a="1">
              ${presets.map((p) => `<option value="${p.id}" ${p.id === aId ? 'selected' : ''}>A: ${escHtml(p.name)}</option>`).join('')}
            </select>
            <select class="sel" data-preset-diff-b="1">
              ${presets.map((p) => `<option value="${p.id}" ${p.id === bId ? 'selected' : ''}>B: ${escHtml(p.name)}</option>`).join('')}
            </select>
          </div>
          ${
            cmp && pA && pB
              ? `
            <div class="panel-hi stack" style="gap:3px;font-size:10.5px">
              <div class="section-title">Stat Comparison (A → B)</div>
              <div class="row-between"><span>Eff. DPS</span><span>${fmtNum(cmp.statsA.dps)} → <strong>${fmtNum(cmp.statsB.dps)}</strong> (${deltaSpan(cmp.statsB.dps - cmp.statsA.dps)})</span></div>
              <div class="row-between"><span>Boss DPS</span><span>${fmtNum(cmp.statsA.bossDps)} → <strong>${fmtNum(cmp.statsB.bossDps)}</strong> (${deltaSpan(cmp.statsB.bossDps - cmp.statsA.bossDps)})</span></div>
              <div class="row-between"><span>Effective HP</span><span>${fmtNum(cmp.statsA.ehp)} → <strong>${fmtNum(cmp.statsB.ehp)}</strong> (${deltaSpan(cmp.statsB.ehp - cmp.statsA.ehp)})</span></div>
              <div class="row-between"><span>Max Shield</span><span>${fmtNum(cmp.statsA.maxShield)} → <strong>${fmtNum(cmp.statsB.maxShield)}</strong> (${deltaSpan(cmp.statsB.maxShield - cmp.statsA.maxShield)})</span></div>
              <div class="row-between"><span>Mitigation</span><span>${cmp.statsA.mitigationPct}% → <strong>${cmp.statsB.mitigationPct}%</strong> (${deltaSpan(cmp.statsB.mitigationPct - cmp.statsA.mitigationPct, '%')})</span></div>
              <div class="row-between"><span>Crit Chance</span><span>${cmp.statsA.critChance}% → <strong>${cmp.statsB.critChance}%</strong> (${deltaSpan(cmp.statsB.critChance - cmp.statsA.critChance, '%')})</span></div>
            </div>
            <div class="panel stack" style="gap:3px;font-size:10px">
              <div class="section-title">Slot-by-Slot Loadout Diff</div>
              ${(['primary', 'secondary', 'heavy', 'ordnance', 'shield', 'classMod', 'relic'] as GearSlot[])
                .map((slot) => {
                  const itA = state.inventory.find((i) => i.id === pA.slots[slot]);
                  const itB = state.inventory.find((i) => i.id === pB.slots[slot]);
                  const same = itA?.id === itB?.id;
                  return `
                    <div class="grid-3" style="padding:3px 0;border-bottom:1px solid var(--border);opacity:${same ? 0.65 : 1}">
                      <strong style="color:var(--text-muted)">${SLOT_LABELS[slot]}</strong>
                      <span class="${itA ? rarityClass(itA.rarity) : ''}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${itA ? escHtml(itA.name) : '—'}</span>
                      <span class="${itB ? rarityClass(itB.rarity) : ''}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${itB ? escHtml(itB.name) : '—'}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
              : '<div style="font-size:11px;color:var(--text-muted)">Save at least 2 presets to compare side-by-side.</div>'
          }
        `,
        foot:
          pB && pB.id !== h.activePresetId
            ? `<button class="btn btn-primary btn-sm" style="width:100%" data-switch-preset="${pB.id}">Equip Preset B (${escHtml(pB.name)})</button>`
            : undefined,
      };
    }
    case 'damageBreakdown': {
      const db = helpers.getDamageBreakdown();
      const rows = [
        { label: 'Kinetic Base', pct: db.kineticPct, color: 'var(--el-kinetic)' },
        { label: `Elemental (${ELEMENT_LABELS[db.primaryElement]})`, pct: db.elementalPct, color: 'var(--cyan)' },
        { label: 'Critical Hits', pct: db.critPct, color: 'var(--amber)' },
        { label: 'Legendary & Skill', pct: db.legendarySkillPct, color: 'var(--r-legendary)' },
      ];
      return {
        title: `Damage Breakdown · ${fmtNum(db.totalDps)} DPS`,
        body: `
          <div class="panel-hi stack" style="gap:6px">
            <div style="font-size:11px;color:var(--text-dim)">Live DPS contribution across weapon type, element, crit optics, and legendary perks.</div>
            ${rows
              .map(
                (r) => `
              <div>
                <div class="row-between" style="font-size:11px"><span>${escHtml(r.label)}</span><strong style="color:${r.color}">${r.pct}%</strong></div>
                <div class="mini-bar"><div class="mini-bar-fill" style="width:${r.pct}%;background:${r.color}"></div></div>
              </div>
            `,
              )
              .join('')}
          </div>
        `,
        foot: `<button class="btn btn-xs btn-cyan" style="width:100%" data-open-stat="dps">Open Full Stat Sources →</button>`,
      };
    }
    case 'elementCheatSheet': {
      const elements: Array<{ el: ElementType; strongAgainst: string; weakAgainst: string; note: string }> = [
        { el: 'kinetic', strongAgainst: 'Salvage Drones, Unarmored Flats', weakAgainst: 'Armored Bastions', note: 'Baseline reliable slug damage' },
        { el: 'fire', strongAgainst: 'Dust Stalkers, Organic / Acid Skimmers', weakAgainst: 'Kiln / Foundry Plates', note: 'High burn pressure on soft targets' },
        { el: 'shock', strongAgainst: 'Grid Shields, Volt & Rail Units', weakAgainst: 'Insulated Prism Cores', note: 'Strips capacitor shields rapidly' },
        { el: 'corrosive', strongAgainst: 'Heavy Armor, Harrow & Citadel Titans', weakAgainst: 'Slag-Coated Pit Mechs', note: 'Melts plating & reduces defense' },
        { el: 'cryo', strongAgainst: 'Kiln Crushers, Furnace & Cinder Airframes', weakAgainst: 'Volt Relay Overcoats', note: 'Chills targets & cools molten vents' },
        { el: 'void', strongAgainst: 'Kestrel Assassins, Prism & Omega Vaults', weakAgainst: 'Null Singularity Rigs', note: 'Bypasses standard shielding' },
      ];
      return {
        title: 'Elemental Matchup Cheat-Sheet',
        body: `
          <div class="panel-hi row-between" style="font-size:11px">
            <span style="color:var(--green)">Weakness Match: <strong>×1.30</strong></span>
            <span style="color:var(--text-dim)">Neutral: <strong>×1.00</strong></span>
            <span style="color:var(--red)">Resist Match: <strong>×0.70</strong></span>
          </div>
          <div style="font-size:10px;color:var(--text-muted)">First matching weapon/ordnance element applies (non-stacking).</div>
          <div class="stack" style="gap:4px">
            ${elements
              .map(
                (row) => `
              <div class="panel-hi stack" style="gap:2px">
                <div class="row-between">${elementPill(row.el)}<span style="font-size:10px;color:var(--text-dim)">${row.note}</span></div>
                <div style="font-size:10px"><span style="color:var(--green)">×1.3 vs:</span> ${row.strongAgainst}</div>
                <div style="font-size:10px"><span style="color:var(--red)">×0.7 vs:</span> ${row.weakAgainst}</div>
              </div>
            `,
              )
              .join('')}
          </div>
        `,
      };
    }
    case 'idleEfficiency': {
      const eff = helpers.getIdleEfficiency();
      return {
        title: `Idle Efficiency · ${eff.score}%`,
        body: `
          <div class="panel-hi stack" style="gap:5px">
            <div class="row-between">
              <strong style="font-size:14px;color:${eff.score >= 80 ? 'var(--green)' : 'var(--amber)'}">${eff.score} / 100 Score</strong>
              <span class="tag ${eff.score >= 80 ? 'green' : 'amber'}">${eff.score >= 80 ? 'Optimal' : 'Improvable'}</span>
            </div>
            ${eff.factors
              .map(
                (f) => `
              <div class="row-between" style="font-size:11px;padding:3px 0;border-bottom:1px solid var(--border)">
                <span>${f.ok ? '✓' : '○'} ${escHtml(f.label)}</span>
                <strong style="color:${f.ok ? 'var(--green)' : 'var(--text-muted)'}">+${f.pts}</strong>
              </div>
            `,
              )
              .join('')}
          </div>
        `,
      };
    }
    case 'hunterSwitchConfirm': {
      const target = state.hunters[modal.hunterId];
      const cur = state.hunters[state.activeHunterId];
      if (!target) return null;
      return {
        title: `Switch to ${escHtml(target.name)}?`,
        body: `
          <div class="panel-hi stack" style="gap:5px">
            <div style="font-weight:700;font-size:12.5px;color:var(--amber)">${escHtml(cur.name)} → ${escHtml(target.name)} (${escHtml(target.archetype)})</div>
            <div style="font-size:11px;color:var(--green)"><strong>Stays Shared:</strong> Account Level (${state.account.level}), Bag Inventory (${state.inventory.length}), Credits, Scrap, Research & Vehicle.</div>
            <div style="font-size:11px;color:var(--cyan)"><strong>Changes Per Hunter:</strong> Equipped Loadout, Skill Tree (${Object.values(target.skillRanks).reduce((a, b) => a + b, 0)} pts spent), Action Skill (${escHtml(target.actionSkillName)}), Skin/Tint.</div>
          </div>
        `,
        foot: `<button class="btn btn-primary" style="width:100%" data-switch-hunter="${target.id}">Confirm Switch</button>`,
      };
    }
    case 'shareBuild': {
      const snap = helpers.exportBuildSnapshot();
      return {
        title: 'Shareable Build Card',
        body: `
          <div style="font-size:11px;color:var(--text-dim)">Snapshot of your active Hunter, Loadout, Skill Tree, and DPS totals.</div>
          <textarea class="inp" id="share-build-text" rows="10" readonly style="width:100%;font-family:var(--font-mono);font-size:10px">${escHtml(snap)}</textarea>
        `,
        foot: `<button class="btn btn-primary" style="width:100%" data-copy-build="1">Copy Build JSON</button>`,
      };
    }
    case 'whatsNew': {
      return {
        title: `Changelog · ${APP_VERSION}`,
        body: `
          <div class="stack" style="gap:6px">
            ${CHANGELOG_ENTRIES.map(
              (c) => `
              <div class="panel-hi stack" style="gap:3px">
                <div class="row-between">
                  <strong style="color:var(--amber)">${escHtml(c.version)}</strong>
                  <span class="tag cyan">${escHtml(c.date)}</span>
                </div>
                ${c.highlights.map((hl) => `<div style="font-size:10.5px;color:var(--text-dim)">• ${escHtml(hl)}</div>`).join('')}
              </div>
            `,
            ).join('')}
          </div>
        `,
      };
    }
    case 'profileCard': {
      return renderRichProfileModal(modal.handle, state, stats, modal.liveProfile, modal.loading);
    }
    case 'courseDetail': {
      const c = RESEARCH_COURSES.find((x) => x.id === modal.courseId);
      if (!c) return null;
      const done = state.research.completedIds.includes(c.id);
      const active = state.research.activeCourseId === c.id;
      const hasActive = Boolean(state.research.activeCourseId && !active);
      const prevTier = c.tier > 1 ? RESEARCH_COURSES.find((x) => x.faculty === c.faculty && x.tier === c.tier - 1) : null;
      const prereqMet = !prevTier || state.research.completedIds.includes(prevTier.id);
      const cancelArmed = confirmGate.isArmed('cancel_research');
      return {
        title: `Research · ${c.faculty} T${c.tier}`,
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div style="font-weight:700;font-size:14px;color:var(--amber)">${escHtml(c.name)}</div>
            <div style="font-size:11px;color:var(--green)">Bonus: ${escHtml(c.bonusText)}</div>
            <div style="font-size:11px;color:var(--text-dim)">${escHtml(c.syllabus)}</div>
            <div style="font-size:10.5px;color:var(--cyan)">Duration: ${Math.round(c.durationSec / 3600)}h · Cost: ${fmtNum(c.costCr)} Cr · +10 Mastery XP/hr</div>
            ${!prereqMet && prevTier ? `<div style="font-size:10.5px;color:var(--red)">Prerequisite: Complete ${escHtml(prevTier.name)} first.</div>` : ''}
            ${hasActive && prereqMet ? `<div style="font-size:10.5px;color:var(--red)">Another course is active — cancel it first before enrolling.</div>` : ''}
            ${active ? `<div style="font-size:10px;color:var(--text-dim)">Cancel and it’s gone: progress is lost and the enrollment fee is not refunded.</div>` : ''}
          </div>
        `,
        foot: done
          ? `<span class="tag green">Completed</span>`
          : active
            ? `<button class="btn ${cancelArmed ? 'btn-confirm' : 'btn-danger'}" style="width:100%" data-cancel-res="1">${cancelArmed ? 'Confirm Cancel (Forfeit Progress & Fee)?' : 'Cancel Research'}</button>`
            : `<button class="btn btn-primary" style="width:100%" data-enroll-res="${c.id}" data-has-active="${hasActive ? '1' : ''}" ${!prereqMet || hasActive ? 'disabled' : ''}>${hasActive ? 'Cancel Active Course First' : `Enroll (${fmtNum(c.costCr)} Cr)`}</button>`,
      };
    }
    case 'proofInspect': {
      const p = PROOF_CATALOG[modal.proofIdx];
      if (!p) return null;
      const found = state.collections.includes(p.index);
      const h = state.hunters[state.activeHunterId];
      const pinned = (h.pinnedTrophies ?? []).includes(p.index);
      const meta = getProofSocialMeta(p.index);
      const searchTerm = p.name.split(' ')[1] ?? p.category;
      return {
        title: `Collection Proof #${p.index + 1}`,
        body: `
          <div class="panel-hi row" style="gap:10px">
            <div style="padding:10px;background:var(--bg-base);border:1px solid ${found ? 'var(--r-legendary)' : 'var(--border)'};border-radius:4px">
              ${proofArt(p.category, found, 28)}
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-weight:700;font-size:13px;color:${found ? 'var(--r-legendary)' : 'var(--text-muted)'}">${escHtml(p.name)}</div>
              <div class="row wrap" style="margin-top:3px">
                <span class="tag">${p.category}</span>
                <span class="tag ${found ? 'green' : ''}">${found ? 'Unlocked' : 'Undiscovered'}</span>
                <span class="tag cyan">Owned by ${meta.ownedByPct}%</span>
              </div>
              <div style="font-size:10.5px;color:var(--text-dim);margin-top:4px">${escHtml(p.desc)}</div>
              <div style="font-size:10px;color:${found ? 'var(--cyan)' : 'var(--amber)'};margin-top:4px">Source: ${escHtml(p.sourceHint)}</div>
            </div>
          </div>
          <div class="panel row-between" style="font-size:10px">
            <span><strong>Server-First Stamp:</strong> ${handleLink(meta.serverFirstHandle)}</span>
            <span class="tag amber">${meta.serverFirstDate} · Verified</span>
          </div>
        `,
        foot: found
          ? `<button class="btn btn-xs ${pinned ? 'btn-cyan' : 'btn-primary'}" style="width:100%" data-toggle-pin-proof="${p.index}">${pinned ? '★ Unpin from Trophy Shelf' : '☆ Pin to Trophy Shelf (Max 3)'}</button>`
          : `<button class="btn btn-xs btn-cyan" style="width:100%" data-find-on-market="${escHtml(searchTerm)}">Find on Market →</button>`,
      };
    }
    case 'presetNew': {
      return {
        title: 'Create Loadout Preset (Max 5)',
        body: `<input class="inp" id="preset-name-inp" placeholder="Preset name (e.g. Boss Burn)" />`,
        foot: `<button class="btn btn-primary" style="width:100%" data-create-preset="1">Create Preset from Current</button>`,
      };
    }
    case 'presetRename': {
      const h = state.hunters[state.activeHunterId];
      const cur = h.presets.find((p) => p.id === h.activePresetId);
      return {
        title: 'Rename Loadout Preset',
        body: `<input class="inp" id="preset-rename-inp" value="${escHtml(cur?.name ?? '')}" placeholder="New preset name" />`,
        foot: `<button class="btn btn-primary" style="width:100%" data-rename-preset="${h.activePresetId}">Save Name</button>`,
      };
    }
    case 'usernameEdit': {
      return {
        title: 'Set / Edit Hunter Username',
        body: `
          <div style="font-size:11px;color:var(--text-dim)">3–16 characters (letters, numbers, underscore).</div>
          <input class="inp" id="username-edit-inp" value="${escHtml(state.account.handle)}" />
        `,
        foot: `<button class="btn btn-primary" style="width:100%" data-save-username="1">Update Username</button>`,
      };
    }
    case 'authPrompt': {
      // CrazyGames flavour (slice 6): external logins are not offered on
      // the portal — the remedy is Login with CrazyGames, and never the
      // blocking main call to action (the Stay as Guest foot stays).
      if (FEATURE_FLAGS.crazyGamesBuild) {
        return {
          title: 'Verified Account Required',
          body: `
            <div style="font-size:12px;color:var(--text-dim)">${escHtml(modal.reason)}</div>
            <div style="font-size:10.5px;color:var(--text-dim)">Log in with CrazyGames to upgrade this guest account in place without losing progress.</div>
            <div>
              <button class="btn btn-sm btn-cyan" data-link-provider="crazygames">Login with CrazyGames</button>
            </div>
          `,
          foot: `<button class="btn" style="width:100%" data-close-modal="1">Stay as Guest</button>`,
        };
      }
      return {
        title: 'Verified Account Required',
        body: `
          <div style="font-size:12px;color:var(--text-dim)">${escHtml(modal.reason)}</div>
          <div style="font-size:10.5px;color:var(--text-dim)">Sign in with Google or Apple to upgrade this guest account in place without losing progress.</div>
          <div class="grid-2">
            <button class="btn btn-sm btn-cyan" data-link-provider="google">Sign in with Google</button>
            <button class="btn btn-sm" data-link-provider="apple">Sign in with Apple</button>
          </div>
        `,
        foot: `<button class="btn" style="width:100%" data-close-modal="1">Stay as Guest</button>`,
      };
    }
  }
}

function renderItemInspect(
  item: GearItem,
  state: GameState,
  listing: MarketListing | null,
  getEffectiveDps: (item: GearItem, vsPreppedBoss?: boolean) => number,
  selectedAffixId?: string,
): { title: string; body: string; foot: string } {
  const boss = BOSSES.find((b) => b.id === state.run.preppedBossId) ?? BOSSES[0];
  const matchup =
    item.element === boss.weakness
      ? `<span style="color:var(--green)">x1.30 Strong vs ${escHtml(boss.name)}</span>`
      : item.element === boss.resistance
        ? `<span style="color:var(--red)">x0.70 Resisted by ${escHtml(boss.name)}</span>`
        : `<span style="color:var(--text-dim)">x1.00 Neutral vs ${escHtml(boss.name)}</span>`;

  const maker = MANUFACTURERS[item.manufacturer];
  const salvKey = `salv_${item.id}`;
  const salvArmed = confirmGate.isArmed(salvKey);

  const stdDps = getEffectiveDps(item, false);
  const bossDps = getEffectiveDps(item, true);
  const floorPrice = Math.round(item.valueCr * 0.78);
  const medianPrice = item.valueCr;
  const finish = getFinishTier(item.rollQuality);
  const reforgeScrap = item.salvageScrap * 3;
  const reforgeCores = item.rarity === 'legendary' ? 2 : 0;
  const highRollLeg = item.rarity === 'legendary' && item.rollQuality >= 85;
  const reforgeKey = `reforge_${item.id}`;
  const reforgeArmed = confirmGate.isArmed(reforgeKey);

  const spark = renderPriceSparkline(item.name, medianPrice);
  const dealPct = listing && listing.unitPriceCr <= medianPrice * 0.8 ? Math.round((1 - listing.unitPriceCr / medianPrice) * 100) : 0;
  const watched = state.market.watchlist.some((w) => w.toLowerCase() === item.name.toLowerCase());

  let classModLine = '';
  if (item.slot === 'classMod' && item.classModHunter) {
    const h = state.hunters[item.classModHunter];
    const tree = HUNTER_SKILL_TREES[item.classModHunter];
    const boostStr = Object.entries(item.classModBoosts ?? {})
      .map(([nid, amt]) => `+${amt} ${tree.find((n) => n.id === nid)?.name ?? nid}`)
      .join(', ');
    classModLine = `<div style="font-size:10.5px;color:var(--cyan)">Bound to: <strong>${escHtml(h.name)} (${escHtml(h.archetype)})</strong> · ${escHtml(boostStr)}</div>`;
  }

  const affixRolls = getAffixRollPercents(item);
  const structuredAffixes =
    item.affixRolls && item.affixRolls.length > 0
      ? item.affixRolls
      : hydrateLegacyAffixRolls(item.affixes, item.rollQuality, item.seed ?? hashStringSeed(item.id));
  const reforgeableAffixes = structuredAffixes.filter((a) => a.reforgeable !== false);
  const pickedAffix =
    (selectedAffixId ? reforgeableAffixes.find((a) => a.id === selectedAffixId) : undefined) ??
    reforgeableAffixes[0] ??
    null;

  let foot: string;
  if (listing) {
    const total = listing.unitPriceCr * listing.qty;
    const buyKey = `buy_mkt_${listing.id}`;
    const buyArmed = confirmGate.isArmed(buyKey);
    const isAuction = listing.listingKind === 'auction';
    const nextBid = (listing.currentBidCr ?? total) + 150;
    const defaultOffer = Math.max(50, Math.round(total * 0.85));
    foot = listing.isMine
      ? `<span style="font-size:11px;color:var(--text-muted)">Your active listing (25 Scrap deposit burned on cancel)</span>`
      : `
      <div class="stack" style="width:100%;gap:5px">
        ${
          FEATURE_FLAGS.marketExtensions && listing.haggleAllowed && !isAuction
            ? `
          <div class="row" style="gap:4px">
            <input class="inp" id="haggle-offer-inp" type="number" min="50" value="${defaultOffer}" style="width:92px;padding:3px 6px;font-size:11px" />
            <button class="btn btn-xs btn-cyan" data-submit-haggle="${listing.id}" style="flex:1">Haggle / Counter-Offer</button>
          </div>
        `
            : ''
        }
        <div class="row-between" style="width:100%">
          <div>
            <div style="font-size:10px;color:var(--text-dim)">Seller: ${handleLink(listing.seller)} <span class="tag amber" style="font-size:7.5px">Verified ✓</span></div>
            <div style="font-family:var(--font-mono);font-weight:700;color:var(--amber)">${isAuction ? `Bid ${fmtNum(listing.currentBidCr ?? total)} Cr · 60s Guard` : fmtNumTap(total, ' Cr')}</div>
          </div>
          ${
            isAuction
              ? `<button class="btn btn-primary btn-sm" data-bid-auction="${listing.id}:${nextBid}">Bid ${fmtNum(nextBid)} Cr</button>`
              : `<button class="btn ${buyArmed ? 'btn-confirm' : 'btn-primary'} btn-sm" data-buy-listing="${listing.id}" data-listing-price="${total}">
                  ${buyArmed ? 'Confirm >=5K Buy?' : 'Buy Now'}
                </button>`
          }
        </div>
      </div>
    `;
  } else {
    const canReforge = Boolean(pickedAffix) && !item.inService;
    const inSvc = Boolean(item.inService);
    foot = `
      <div class="row wrap" style="width:100%">
        ${inSvc ? `<span class="tag amber">ON CONTRACT</span>` : ''}
        <button class="btn btn-primary btn-xs" data-equip-item="${item.id}" ${inSvc ? 'disabled title="Committed to a Dispatch contract"' : ''}>Equip</button>
        <button class="btn btn-xs" data-lock-item="${item.id}" ${inSvc ? 'disabled title="Committed to a Dispatch contract"' : ''}>${item.locked ? 'Unlock' : 'Lock'}</button>
        <button class="btn btn-xs ${reforgeArmed ? 'btn-confirm' : 'btn-cyan'}" ${highRollLeg ? `data-confirm-reforge="${item.id}"` : `data-reforge-item="${item.id}"`} ${pickedAffix ? `data-affix-id="${escHtml(pickedAffix.id)}"` : ''} ${canReforge ? '' : 'disabled'}>
          ${reforgeArmed ? 'High-Roll! Confirm?' : `Reforge (${reforgeScrap}Sc${reforgeCores > 0 ? `+${reforgeCores}C` : ''})`}
        </button>
        ${item.slot === 'shield' ? `<button class="btn btn-xs btn-cyan" data-go-market-sub="shield" ${inSvc ? 'disabled' : ''}>Shield Tech →</button>` : ''}
        <button class="btn btn-xs ${salvArmed ? 'btn-confirm' : 'btn-danger'}" data-salvage-item="${item.id}" style="margin-left:auto" ${inSvc ? 'disabled title="Committed to a Dispatch contract"' : ''}>
          ${salvArmed ? 'Confirm Salvage?' : `Salvage (+${item.salvageScrap})`}
        </button>
      </div>
    `;
  }

  const isWeapon = item.slot === 'primary' || item.slot === 'secondary' || item.slot === 'heavy';
  const inspectArt = isWeapon ? renderModularWeaponSvg(item, 86, 54) : gearArt(item.slot, item.element, item.rarity, 48, item.shieldBehavior, item.manufacturer);
  const gimmick = MANUFACTURER_GIMMICKS[item.manufacturer];
  const dualCombo = getDualElementCombo(item.element, item.secondaryElement);
  const glitchDef = item.glitchForged && item.glitchBehavior ? GLITCH_BEHAVIORS[item.glitchBehavior] : null;

  const partsAndGimmickHtml = isWeapon
    ? `
      <div class="panel stack" style="gap:4px">
        <div class="row-between">
          <span class="section-title" style="color:${gimmick.accentHex}">Weapon Parts (${item.weaponParts?.length ?? 6}) &amp; Gimmick</span>
          <button class="tag" data-open-maker="${item.manufacturer}" style="color:${gimmick.accentHex};border-color:${gimmick.accentHex}55;cursor:pointer;background:transparent">${escHtml(maker.name)}: ${escHtml(gimmick.name)} ⓘ</button>
        </div>
        <div style="font-size:10px;color:var(--text-dim)">${escHtml(gimmick.desc)}</div>
        ${
          item.weaponParts && item.weaponParts.length > 0
            ? `
          <div class="stack" style="gap:2px;margin-top:2px">
            ${item.weaponParts
              .map((p) => {
                const pm = MANUFACTURER_GIMMICKS[p.manufacturer];
                return `
                  <div class="row-between" style="font-size:9.5px;padding:2px 5px;background:var(--panel-lo);border:1px solid var(--border);border-radius:3px;gap:4px">
                    <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                      <strong style="color:var(--text-muted);text-transform:uppercase;font-size:8px;margin-right:4px">${WEAPON_PART_SLOT_LABELS[p.slot]}</strong>
                      <span style="color:${pm.accentHex};font-weight:700">${escHtml(MANUFACTURERS[p.manufacturer].name)}</span>
                      <span style="color:var(--text)">${escHtml(p.name)}</span>
                    </span>
                    <span style="font-family:var(--font-mono);font-size:8.5px;color:var(--cyan);flex-shrink:0">${escHtml(p.statSummary)}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
            : ''
        }
      </div>
    `
    : '';

  const itemSyn = getItemSynergies(item, state);
  const bestWith = getLegendaryBestWith(item.legendaryEffect);

  const tierColor = (t: number) =>
    t >= 5 ? 'var(--r-legendary)' : t === 4 ? 'var(--r-epic)' : t === 3 ? 'var(--cyan)' : t === 2 ? 'var(--green)' : 'var(--text-muted)';

  const wType = item.weaponType ?? 'Shotgun';
  const inspectShowcaseHtml = isWeapon
    ? `
      <div class="weapon-showcase-wrap bl-${item.rarity}" data-showcase-fire="${item.id}" title="Tap weapon to play firing/charge animation">
        <canvas class="weapon-showcase-canvas" width="340" height="114" data-showcase-item="${item.id}"></canvas>
        <div class="weapon-showcase-hud">
          <span class="weapon-showcase-chip" style="color:var(--amber)">${getWeaponShowcaseTag(wType)}</span>
          <span class="weapon-showcase-chip" style="color:var(--cyan)">TAP TO FIRE</span>
        </div>
      </div>
    `
    : '';

  return {
    title: `${RARITY_LABELS[item.rarity]} ${item.weaponType ?? SLOT_LABELS[item.slot]}`,
    body: `
      <div class="panel-hi row inspect-head bl-${item.rarity}" style="gap:8px">
        ${isWeapon ? `<span class="loadout-weapon-trigger" data-open-weapon-showcase="${item.id}" title="Open Full Close-Up Showcase">${inspectArt}</span>` : inspectArt}
        <div class="stack" style="gap:3px;flex:1;min-width:0">
          <div class="row-between">
            <div class="${rarityClass(item.rarity)}" style="font-size:14px;font-weight:700">${rarityBadge(item.rarity)} ${escHtml(item.name)}</div>
            <div class="row" style="gap:3px">
              ${isWeapon ? `<button class="btn btn-xs btn-amber" data-showcase-fire="${item.id}" title="Trigger weapon animation">Fire</button>` : ''}
              <button class="btn btn-xs ${watched ? 'btn-cyan' : ''}" data-toggle-watchlist="${escHtml(item.name)}">${watched ? '★' : '☆'}</button>
            </div>
          </div>
          <div class="row wrap">
            <span class="tag">Lv.${item.level}</span>
            <button class="tag" data-open-maker="${item.manufacturer}" style="cursor:pointer;color:${gimmick.accentHex};border-color:${gimmick.accentHex}66;background:transparent" title="Tap for Manufacturer Gimmick & Best Weapons">${escHtml(maker.name)} ⓘ</button>
            ${elementPill(item.element)}
            ${item.secondaryElement ? elementPill(item.secondaryElement) : ''}
            ${item.glitchForged ? `<span class="tag cyan" style="${glitchDef ? `color:${glitchDef.color};border-color:${glitchDef.color}77` : ''}">GLITCH${glitchDef ? `·${glitchDef.shortTag}` : '-FORGED'}</span>` : ''}
            <span class="tag ${item.rollQuality >= 85 ? 'cyan' : 'amber'}">${finish} (${item.rollQuality}%)</span>
            ${item.shieldBehavior ? `<span class="tag cyan">${item.shieldBehavior}</span>` : ''}
            ${dealPct >= 20 ? `<span class="tag green">DEAL -${dealPct}%</span>` : ''}
          </div>
        </div>
      </div>
      ${inspectShowcaseHtml}
      <div class="grid-3 inspect-stats">
        <div class="stat-cell"><div class="k">Power</div><div class="v">${item.stats.power}</div></div>
        ${item.stats.damage ? `<div class="stat-cell"><div class="k">Damage</div><div class="v">${item.stats.damage}${item.stats.pelletCount && item.stats.pelletCount > 1 ? ` ×${item.stats.pelletCount}` : ''}</div></div>` : ''}
        ${item.stats.fireRate ? `<div class="stat-cell"><div class="k">Fire Rate</div><div class="v">${item.stats.fireRate}/s</div></div>` : ''}
        ${item.stats.critChance ? `<div class="stat-cell"><div class="k">Crit</div><div class="v">${item.stats.critChance}%</div></div>` : ''}
        ${item.stats.statusChance ? `<div class="stat-cell"><div class="k">Status</div><div class="v">${item.stats.statusChance}%</div></div>` : ''}
        ${item.stats.magSize ? `<div class="stat-cell"><div class="k">Mag / Rel</div><div class="v">${item.stats.magSize} · ${item.stats.reloadSec ?? 1.8}s</div></div>` : ''}
        ${item.stats.shieldCap ? `<div class="stat-cell"><div class="k">Shield Cap</div><div class="v">${item.stats.shieldCap}</div></div>` : ''}
        ${item.stats.mitigationPct ? `<div class="stat-cell"><div class="k">Mitigation</div><div class="v">${item.stats.mitigationPct}%</div></div>` : ''}
        ${item.stats.armor ? `<div class="stat-cell"><div class="k">Armor</div><div class="v">${item.stats.armor}</div></div>` : ''}
        <div class="stat-cell"><div class="k">Eff. DPS${item.slot === 'secondary' ? ' (×0.30)' : ''}</div><div class="v" style="color:var(--amber)">${fmtNum(stdDps)}</div></div>
      </div>


      ${highRollLeg ? `<div style="font-size:10px;color:var(--amber)">Protected Roll: ${item.rollQuality}% Pristine Legendary — reforging requires two-tap confirmation.</div>` : ''}
      ${classModLine}
      ${item.shieldBehavior ? `<div style="font-size:10.5px;color:var(--cyan)">${escHtml(SHIELD_BEHAVIOR_DESCS[item.shieldBehavior])}</div>` : ''}
      ${
        glitchDef || dualCombo
          ? `
        <div class="stack" style="gap:2px;font-size:10.5px;padding:5px 7px;background:rgba(63,214,232,0.08);border:1px solid ${glitchDef ? glitchDef.color : 'rgba(63,214,232,0.4)'};border-radius:3px">
          <div class="row-between">
            <strong style="color:${glitchDef ? glitchDef.color : 'var(--cyan)'}">
              ${glitchDef ? `⚡ Glitch-Forged: ${escHtml(glitchDef.name)}` : '⚡ Dual-Elemental Matrix'}
            </strong>
            ${dualCombo ? `<span class="tag cyan" style="font-size:8.5px">${escHtml(dualCombo.name)} (${escHtml(dualCombo.bonusDesc)})</span>` : ''}
          </div>
          ${glitchDef ? `<div style="font-size:10px;color:var(--text-dim)">${escHtml(glitchDef.desc)}</div>` : ''}
        </div>
      `
          : ''
      }
      ${
        item.quirk
          ? `
        <div class="stack" style="gap:2px;font-size:10.5px;padding:5px 7px;background:rgba(240,125,242,0.09);border:1px solid rgba(240,125,242,0.38);border-radius:3px">
          <div class="row-between">
            <strong style="color:var(--r-epic)">✦ Quirk · ${escHtml(item.quirk.name)}</strong>
            <span class="tag" style="font-size:8.5px;color:var(--r-epic);border-color:rgba(240,125,242,0.45)">${escHtml(item.quirk.shortLabel)}</span>
          </div>
          <div style="font-size:10px;color:var(--text)">${escHtml(item.quirk.desc)}</div>
        </div>
      `
          : ''
      }
      ${
        item.legendaryEffect
          ? `
        <div class="stack" style="gap:3px;font-size:11px;color:var(--r-legendary);padding:5px 7px;background:rgba(255,210,31,0.08);border:1px solid rgba(255,210,31,0.3);border-radius:3px">
          <div class="effect-title">Legendary effect</div><div>${escHtml(item.legendaryEffect)}</div>
          ${bestWith ? `<div style="font-size:9.5px;color:var(--cyan)"><strong>Best With:</strong> ${escHtml(bestWith)}</div>` : ''}
        </div>
      `
          : ''
      }
      ${
        itemSyn.matches.length > 0 || itemSyn.warnings.length > 0
          ? `
        <div class="panel stack" style="gap:3px">
          ${
            itemSyn.matches.length > 0
              ? `
            <div style="font-size:9.5px;color:var(--green);font-weight:700;text-transform:uppercase">Synergizes With Equipped Build</div>
            <div class="row wrap" style="gap:3px">
              ${itemSyn.matches.map((m) => `<span class="tag green" style="font-size:9px">✦ ${escHtml(m)}</span>`).join('')}
            </div>
          `
              : ''
          }
          ${
            itemSyn.warnings.length > 0
              ? `
            <div class="row wrap" style="gap:3px;margin-top:${itemSyn.matches.length > 0 ? '2px' : '0'}">
              ${itemSyn.warnings.map((w) => `<span class="tag red" style="font-size:9px">⚠ ${escHtml(w)}</span>`).join('')}
            </div>
          `
              : ''
          }
        </div>
      `
          : ''
      }

      ${partsAndGimmickHtml}

      <div class="panel stack" style="gap:4px">
        <div class="row-between">
          <div class="section-title">Stat Poster, Tiered Affixes (T1–T5) &amp; Boss Matchup</div>
          ${!listing && reforgeableAffixes.length > 0 ? `<span style="font-size:9px;color:var(--cyan)">Tap an affix to pick reforge target</span>` : ''}
        </div>
        <div style="font-size:10.5px;color:var(--text-dim)">
          vs Standard Target: <strong style="color:var(--text)">${fmtNum(stdDps)} DPS</strong> ·
          vs ${escHtml(boss.name)}: <strong style="color:var(--amber)">${fmtNum(bossDps)} DPS</strong>
        </div>
        <div>${matchup}</div>
        <div class="stack" style="gap:3px;margin-top:2px">
          ${structuredAffixes
            .map((ar, idx) => {
              const rPct = ar.rollPct ?? affixRolls[idx] ?? item.rollQuality;
              const tCol = tierColor(ar.tier);
              const hi = ar.tier >= 5 || rPct >= 94;
              const good = ar.tier >= 4 || rPct >= 82;
              const cls = hi ? 'affix-max' : good ? 'affix-hi' : '';
              const canPick = !listing && ar.reforgeable !== false;
              const isPicked = canPick && pickedAffix?.id === ar.id;
              return `
                <div class="row-between" ${canPick ? `data-pick-reforge-affix="${escHtml(ar.id)}"` : ''} style="gap:6px;font-size:10.5px;${canPick ? `cursor:pointer;padding:3px 5px;border-radius:3px;border:1px solid ${isPicked ? 'var(--cyan)' : 'transparent'};background:${isPicked ? 'rgba(63,214,232,0.10)' : 'transparent'};` : ''}">
                  <span class="${cls}" style="display:flex;align-items:center;gap:4px">
                    <span class="tag" style="font-size:8px;padding:0 3px;color:${tCol};border-color:${tCol}66;font-family:var(--font-mono)">T${ar.tier}</span>
                    <span>${escHtml(ar.label)}</span>
                  </span>
                  <span class="row" style="gap:4px;flex-shrink:0">
                    ${canPick ? `<span class="tag ${isPicked ? 'cyan' : ''}" style="font-size:7.5px;padding:0 4px">${isPicked ? 'REFORGE' : 'PICK'}</span>` : !listing ? `<span class="tag" style="font-size:7.5px;padding:0 4px;opacity:0.6">FIXED</span>` : ''}
                    <span class="mini-bar" style="width:40px;height:4px;margin:0"><span class="mini-bar-fill" style="width:${rPct}%;background:${tCol}"></span></span>
                    <span style="font-family:var(--font-mono);font-size:9px;color:${tCol}">${rPct}%</span>
                  </span>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="panel-hi row-between" style="font-size:10.5px">
        <span class="row" style="gap:4px"><span class="section-title">7d Tape</span> ${spark.svg}</span>
        <span style="font-family:var(--font-mono);color:var(--amber)">Floor ${fmtNum(floorPrice)} · Med ${fmtNum(medianPrice)} Cr</span>
      </div>
    `,
    foot,
  };
}

function renderInfoPillModal(
  kind: InfoPillKind,
  state: GameState,
  stats: ComputedStats,
  helpers: ModalHelpers,
): { title: string; body: string; foot?: string } {
  switch (kind) {
    case 'streak': {
      const ticks = state.run.tickStreak ?? 0;
      const pct = Math.min(5, Math.floor(ticks / 5));
      const nextTickGoal = pct >= 5 ? 25 : (pct + 1) * 5;
      const barPct = Math.min(100, Math.round((ticks / 25) * 100));
      return {
        title: 'Tick Streak Bonus',
        body: `
          <div class="panel-hi stack" style="gap:5px;border-color:var(--green)">
            <div class="row-between">
              <span class="row" style="gap:5px">${icon('flame', 14, 'var(--green)')} <strong style="font-size:13px;color:var(--green)">+${pct}% Loot &amp; XP</strong></span>
              <span class="tag green">${ticks} Ticks</span>
            </div>
            <div style="font-size:10.5px;color:var(--text-dim)">
              Uninterrupted server combat ticks build a streak bonus (+1% per 5 ticks, capping at +5% at 25 ticks).
            </div>
            <div class="mini-bar" style="height:5px"><div class="mini-bar-fill" style="width:${barPct}%;background:var(--green)"></div></div>
            <div class="row-between" style="font-size:9.5px;color:var(--text-muted)">
              <span>Current: ${ticks} ticks</span>
              <span>${pct >= 5 ? 'MAXED (+5%)' : `Next +1% at ${nextTickGoal} ticks`}</span>
            </div>
          </div>
        `,
        foot: `<button class="btn btn-primary btn-sm" data-close-modal="1" style="width:100%">Got It</button>`,
      };
    }
    case 'pinnedGoal': {
      const goal = state.run.pinnedGoal;
      let label: string;
      let detail: string;
      let eta: string;
      if (!goal || goal.kind === 'level') {
        if (state.account.level >= 100) {
          label = 'Lv.100 Maxed (Prestige)';
          eta = 'Maxed';
          detail = 'Level 100 cap reached (12,480,235 XP total).';
        } else {
          const remXp = Math.max(0, state.account.xpToNext - state.account.xp);
          const rate = Math.max(100, helpers.getCraftRoamXpPerHr());
          label = `Target: Level ${state.account.level + 1}`;
          eta = fmtTime((remXp / rate) * 3600);
          detail = `${fmtNum(remXp)} XP remaining at ~${fmtNum(rate)} XP/hr.`;
        }
      } else if (goal.kind === 'research') {
        const c = RESEARCH_COURSES.find((x) => x.id === state.research.activeCourseId);
        label = c ? `Research: ${c.name}` : 'Research: Idle';
        eta = c ? fmtTime(Math.max(0, c.durationSec - state.research.elapsedSec)) : 'Idle';
        detail = c ? `${c.bonusText}` : 'Enroll in a Research course under Hunter → Research.';
      } else {
        const j = state.craft.jobs.find((x) => x.status !== 'ready');
        label = j ? `Craft: ${j.name}` : 'Workshop Bench Clear';
        eta = j ? fmtTime(helpers.getCraftQueueEtaSec()) : 'Clear';
        detail = j ? `Unit ${j.unitsDone}/${j.unitsTotal} (${j.secPerUnit}s/u)` : 'Queue blueprints in Craft mode.';
      }
      return {
        title: 'Pinned Target Tracker',
        body: `
          <div class="panel-hi stack" style="gap:5px;border-color:var(--cyan)">
            <div class="row-between">
              <span class="row" style="gap:5px">${icon('target', 14, 'var(--cyan)')} <strong style="font-size:13px">${escHtml(label)}</strong></span>
              <span class="tag cyan">ETA ${escHtml(eta)}</span>
            </div>
            <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(detail)}</div>
          </div>
          <div style="font-size:10px;color:var(--text-muted)">Cycle between Level, Active Research, and Craft Bench queue ETA.</div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-cyan btn-sm" data-cycle-pinned-goal="1" style="flex:1">Cycle Target</button>
            <button class="btn btn-sm" data-close-modal="1">Close</button>
          </div>
        `,
      };
    }
    case 'buffs': {
      const act = state.activeBuffs;
      const sec = state.run.sectorBuffs;
      const autoOn: string[] = [];
      if (state.run.autoRefillConsumables) autoOn.push('Auto-Buy Vendor Caps');
      if (state.run.autoRepeatBossEndless) autoOn.push('Auto-Repeat Boss/Endless');
      if (state.run.autoEquipUpgrades) autoOn.push('Auto-Equip Upgrades');
      if (state.run.actionSkillAutoFire) autoOn.push('Auto-Fire Action Skill');
      return {
        title: 'Active Buffs & Automation',
        body: `
          <div class="stack" style="gap:5px">
            <div class="section-title">Consumable Buffs (${act.length})</div>
            ${
              act.length === 0
                ? '<div style="font-size:10.5px;color:var(--text-muted)">No active consumable buffs. Assign consumables to your Belt slots.</div>'
                : act
                    .map(
                      (b) => `
                  <div class="panel-hi row-between" style="border-color:var(--green)">
                    <div>
                      <div style="font-weight:700;font-size:12px;color:var(--green)">${escHtml(b.name)}</div>
                      <div style="font-size:10px;color:var(--text-dim)">${escHtml(b.effect)}</div>
                    </div>
                    <span class="tag green">${Math.ceil(b.remainingSec)}s</span>
                  </div>
                `,
                    )
                    .join('')
            }
            ${
              sec.length > 0
                ? `
              <div class="section-title" style="margin-top:3px">Sector Buffs (${sec.length})</div>
              ${sec
                .map(
                  (sb) => `
                <div class="panel-hi row-between" style="border-color:var(--amber)">
                  <div>
                    <div style="font-weight:700;font-size:12px;color:var(--amber)">${escHtml(sb.name)}</div>
                    <div style="font-size:10px;color:var(--text-dim)">${escHtml(sb.effect)}</div>
                  </div>
                  <span class="tag amber">${Math.ceil(sb.remainingSec)}s</span>
                </div>
              `,
                )
                .join('')}
            `
                : ''
            }
            <div class="section-title" style="margin-top:3px">Active Automation (${autoOn.length})</div>
            ${
              autoOn.length === 0
                ? '<div style="font-size:10.5px;color:var(--text-muted)">No automation rules enabled.</div>'
                : `<div class="row wrap" style="gap:4px">${autoOn.map((a) => `<span class="tag cyan">${escHtml(a)}</span>`).join('')}</div>`
            }
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-cyan btn-sm" data-open-modal="automation" style="flex:1">Automation Rules</button>
            <button class="btn btn-sm" data-close-modal="1">Close</button>
          </div>
        `,
      };
    }
    case 'nextAction': {
      // Compute the highest-priority recommendation dynamically
      const h = state.hunters[state.activeHunterId];
      const spentPts = calcSkillPointsSpent(h.id, h.skillRanks);
      const pool = getHunterSkillPointPool(state.account.level).total;
      const unspentPts = Math.max(0, pool - spentPts);
      const readyCraftCount = state.craft.jobs.filter((j) => j.status === 'ready').length;
      const readyDispatch = state.dispatch.filter((d) => d.status === 'ready').length;
      const claimableContracts = state.claimables.contracts.filter((c) => !c.claimed && c.progress >= c.target).length;
      const eqVeh = state.vehicles.find((v) => v.id === state.equippedVehicleId);

      let title = 'Keep Roaming';
      let detail = 'Your hunter is earning credits, scrap, and XP every server tick.';
      let btnLabel = 'Close';
      let btnAttr = 'data-close-modal="1"';

      if (!state.claimables.dailyClaimedToday) {
        title = `Claim Day ${state.claimables.dailyStreakDay} Daily Streak`;
        detail = 'Free daily streak reward ready to collect.';
        btnLabel = 'Open Daily Streak →';
        btnAttr = 'data-open-modal="dailyStreak"';
      } else if (eqVeh && eqVeh.maxFuel > 0 && eqVeh.fuel / eqVeh.maxFuel < 0.25) {
        const fuelStack = state.stacks.find((s) => s.id === 'stk_fuel');
        title = fuelStack && fuelStack.qty > 0 ? 'Refuel Equipped Rig' : 'Buy Fuel Cells';
        detail = `${eqVeh.name} fuel is low (${eqVeh.fuel}/${eqVeh.maxFuel}u). Running dry drops vehicle yield.`;
        btnLabel = fuelStack && fuelStack.qty > 0 ? 'Open Garage →' : 'Open Vendor →';
        btnAttr = fuelStack && fuelStack.qty > 0 ? 'data-go-garage="1"' : 'data-go-market-sub="vendor"';
      } else if (unspentPts > 0) {
        title = `Spend ${unspentPts} Skill Point${unspentPts > 1 ? 's' : ''}`;
        detail = `${h.name} has unspent Skill Tree points ready to boost DPS, Crit, or EHP.`;
        btnLabel = 'Open Skill Tree →';
        btnAttr = 'data-go-hunter-sub="skills"';
      } else if (readyCraftCount > 0) {
        title = `Claim ${readyCraftCount} Bench Craft${readyCraftCount > 1 ? 's' : ''}`;
        detail = 'Completed workshop items are waiting to be collected.';
        btnLabel = 'Claim Now ✓';
        btnAttr = 'data-claim-craft="1"';
      } else if (readyDispatch > 0) {
        title = `Claim ${readyDispatch} Dispatch Reward${readyDispatch > 1 ? 's' : ''}`;
        detail = 'A parallel dispatch mission has returned with loot.';
        btnLabel = 'Open Dispatch →';
        btnAttr = 'data-open-modal="dispatch"';
      } else if (state.wallet.cacheKeys > 0) {
        title = `Crack CyberCache (${state.wallet.cacheKeys} Key${state.wallet.cacheKeys > 1 ? 's' : ''})`;
        detail = 'Open a CyberCache box for Rare, Epic, or Legendary gear drops.';
        btnLabel = 'Crack Cache →';
        btnAttr = 'data-open-modal="crackCache"';
      } else if (claimableContracts > 0) {
        title = `Claim ${claimableContracts} Order${claimableContracts > 1 ? 's' : ''}`;
        detail = 'Completed daily/weekly orders have credit & XP payouts ready.';
        btnLabel = 'Open Orders →';
        btnAttr = 'data-open-modal="contracts"';
      } else if (state.account.cacheTokens > 0) {
        title = `Spend ${state.account.cacheTokens} Cache Token${state.account.cacheTokens > 1 ? 's' : ''}`;
        detail = 'Upgrade account-wide Cache Rank Meta-Perks or Stat Tracks.';
        btnLabel = 'Open Cache Rank →';
        btnAttr = 'data-go-hunter-sub="rank"';
      }

      return {
        title: 'Next Best Action',
        body: `
          <div class="panel-hi stack" style="gap:5px;border-color:var(--amber)">
            <strong style="font-size:13px;color:var(--amber)">${escHtml(title)}</strong>
            <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(detail)}</div>
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-primary btn-sm" ${btnAttr} style="flex:1">${escHtml(btnLabel)}</button>
            <button class="btn btn-sm" data-close-modal="1">Dismiss</button>
          </div>
        `,
      };
    }
    case 'worldPulse': {
      const pulse = WORLD_PULSE_EVENTS[state.run.worldPulseIndex % WORLD_PULSE_EVENTS.length];
      const snap = helpers.getSharedSnapshot();
      const wb = snap.worldBoss;
      const wbPct = Math.max(0, Math.min(100, Math.round((wb.hpRemaining / Math.max(1, wb.hpMax)) * 100)));
      const openSig = DISTRESS_SIGNALS.find((s) => !state.social.distressRespondedIds.includes(s.id));
      return {
        title: 'World Pulse & Live Wasteland',
        body: `
          <div class="panel-hi stack" style="gap:4px;border-color:var(--${pulse.tone})">
            <div class="row-between">
              <strong style="color:var(--${pulse.tone});font-size:12.5px">${escHtml(pulse.title)}</strong>
              <span class="tag ${pulse.tone}">${escHtml(pulse.zone)}</span>
            </div>
            <div style="font-size:10.5px;color:var(--text-dim)">${escHtml(pulse.effect)}</div>
          </div>

          <div class="panel-hi stack" style="gap:4px;border-color:var(--red);cursor:pointer" data-open-modal="worldBoss">
            <div class="row-between" style="font-size:10px">
              <strong style="color:var(--red)">${escHtml(wb.bossName)}</strong>
              <span style="font-family:var(--font-mono);color:var(--text-dim)">${wbPct}% HP · ${wb.activeHunters}H</span>
            </div>
            <div class="mini-bar" style="height:4px;margin:0"><div class="mini-bar-fill" style="width:${wbPct}%;background:var(--red)"></div></div>
          </div>

          <div class="panel stack" style="gap:3px">
            <div class="section-title" style="color:var(--r-legendary)">Global Legendary Drops</div>
            ${snap.standings.globalDrops
              .slice(0, 3)
              .map(
                (d) => `
              <div class="row-between" style="font-size:10px;gap:4px">
                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                  ${handleLink(d.handle)} → <strong class="${rarityClass(d.rarity)}">${escHtml(d.itemName)}</strong>
                </span>
                <span style="font-family:var(--font-mono);font-size:9px;color:var(--text-muted);flex-shrink:0">${d.odds} · ${d.ago}</span>
              </div>
            `,
              )
              .join('')}
          </div>

          <div class="panel stack" style="gap:3px">
            <div class="section-title" style="color:var(--red)">Live Boss Feed</div>
            ${wb.recentAttempts
              .slice(0, 3)
              .map(
                (b) => `
              <div class="row-between" style="font-size:10px">
                <span>${handleLink(b.handle)} vs <strong>#${b.bossOrder} ${escHtml(b.bossName)}</strong></span>
                <span class="tag ${b.outcome === 'cleared' ? 'green' : b.outcome === 'in_progress' ? 'amber' : 'red'}" style="font-size:8.5px">
                  ${b.outcome === 'cleared' ? `CLEAR ${b.timeLabel}` : b.outcome === 'in_progress' ? 'LIVE' : `DOWN ${b.timeLabel}`}
                </span>
              </div>
            `,
              )
              .join('')}
          </div>

          ${
            openSig
              ? `
            <div class="panel-hi row-between" style="border-color:var(--red);gap:6px">
              <div style="min-width:0;flex:1">
                <div style="font-size:10px;font-weight:700;color:var(--red)">SOS · ${handleLink(openSig.handle)} (${escHtml(openSig.zone)})</div>
                <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(openSig.message)}</div>
              </div>
              <button class="btn btn-xs btn-primary" data-respond-distress="${openSig.id}">Aid (+${openSig.rewardCr})</button>
            </div>
          `
              : `<div style="font-size:10px;color:var(--green)">✓ All active Distress Signals answered.</div>`
          }
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-primary btn-sm" data-open-modal="worldBoss" style="flex:1">Raid World Boss →</button>
            <button class="btn btn-sm" data-close-modal="1">Close</button>
          </div>
        `,
      };
    }
    case 'secondaryWeapon': {
      const h = state.hunters[state.activeHunterId];
      const pri = state.inventory.find((i) => i.id === h.loadout.primary);
      const sec = state.inventory.find((i) => i.id === h.loadout.secondary);
      return {
        title: 'Primary vs Secondary Weapon',
        body: `
          <div class="panel-hi stack" style="gap:5px;border-color:var(--cyan)">
            <div class="grid-2">
              <div class="stat-cell">
                <div class="k">Primary (100%)</div>
                <div class="v" style="color:var(--amber)">${fmtNum(stats.primaryDps)} DPS</div>
                <div style="font-size:9px;color:var(--text-dim);margin-top:2px">${pri ? escHtml(pri.name) : 'Empty'}</div>
              </div>
              <div class="stat-cell">
                <div class="k">Secondary (30%)</div>
                <div class="v" style="color:var(--cyan)">+${fmtNum(stats.secondaryDps)} DPS</div>
                <div style="font-size:9px;color:var(--text-dim);margin-top:2px">${sec ? escHtml(sec.name) : 'Empty'}</div>
              </div>
            </div>
            <div style="font-size:10.5px;color:var(--text-dim);line-height:1.35">
              Both weapons fire passively on every <strong>${helpers.getTickIntervalSec()}s combat tick</strong>—no manual swapping required:
            </div>
            <div style="font-size:10px;color:var(--text)">
              • <strong>Primary (100%):</strong> Full Power, Damage, Crit, Affixes, Quirks, Manufacturer Gimmick &amp; Boss Elemental Matchup.<br/>
              • <strong>Secondary (30%):</strong> Always adds 30% of its Power, Damage, Crit, Parts, Affixes &amp; Quirks every tick, plus full Utility stats (Armor, Mitigation, Loot Luck) and Elemental Coverage.
            </div>
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-cyan btn-sm" data-open-slot-picker="secondary" style="flex:1">${sec ? 'Swap Secondary' : 'Equip Secondary'}</button>
            <button class="btn btn-sm" data-open-stat="dps">DPS Waterfall</button>
          </div>
        `,
      };
    }
    case 'sectorIntel': {
      const area = ROAM_AREAS.find((a) => a.id === state.run.roamAreaId) ?? ROAM_AREAS[0];
      const subZones = getAreaSubZones(area.id);
      const activeSz = SHIFTING_SUBZONES.find((z) => z.id === state.run.activeSubZoneId) ?? subZones[0];
      const discCount = subZones.filter((z) => state.run.discoveredSubZones.includes(z.id)).length;
      const pop = getSectorPopulation(area.id);
      const king = SECTOR_KINGS[area.id] ?? SECTOR_KINGS.dustwaste_frontier;
      const canLockMut = false;
      return {
        title: `Sector Intel · ${area.name}`,
        body: `
          <div class="panel-hi stack" style="gap:4px">
            <div class="row-between">
              <strong style="color:var(--amber)">${escHtml(area.name)} Lv.${area.level}</strong>
              <span class="tag">${area.danger} · XP ${area.xpMult}x</span>
            </div>
            <div class="row-between" style="font-size:10px;color:var(--text-dim)">
              <span>Maker Bias: <strong>${escHtml(MANUFACTURERS[area.manufacturerBias].name)}</strong></span>
              <span>Weak: ${elementPill(area.weakness)}</span>
            </div>
            <div class="row-between" style="font-size:10px;border-top:1px solid var(--border);padding-top:4px">
              <span style="color:var(--green)">● <strong>${pop.hunters} Hunters</strong>${pop.crowdBonusPct > 0 ? ` (+${pop.crowdBonusPct}% Crowd)` : ''}</span>
              <span style="color:var(--text-dim)">👑 ${handleLink(king.handle)} · 1st: ${handleLink(king.firstClear)}</span>
            </div>
          </div>

          <div class="panel-hi stack" style="gap:4px;border-color:var(--cyan)">
            <div class="row-between">
              <span class="section-title" style="color:var(--cyan)">Sub-Zone (${discCount}/${subZones.length})</span>
              <button class="btn btn-xs btn-cyan" data-cycle-subzone="1">Cycle Sub-Zone</button>
            </div>
            <div style="font-size:11px;font-weight:700">${escHtml(activeSz.name)} · <span style="color:var(--cyan)">${escHtml(activeSz.bonusLabel)}</span> (${state.run.subZoneProgress}%)</div>
          </div>

          <div class="panel stack" style="gap:4px">
            <div class="row-between">
              <span class="section-title">Active Mutators</span>
              <button class="btn btn-xs" data-reroll-mutator="1">Shift Weather</button>
            </div>
            ${(state.run.activeMutators ?? [])
              .map((mid) => {
                const m = SECTOR_MUTATORS[mid];
                if (!m) return '';
                const isLocked = state.run.lockedMutatorId === mid;
                return `
                  <div class="row-between" style="font-size:10px;padding:3px 0;border-bottom:1px solid var(--border)">
                    <div>
                      <strong style="color:${m.color}">${escHtml(m.name)}</strong>
                      <div style="color:var(--text-dim)">${escHtml(m.desc)}</div>
                    </div>
                    ${canLockMut ? `<button class="btn btn-xs ${isLocked ? 'btn-cyan' : ''}" data-lock-mutator="${mid}">${isLocked ? '🔒 Locked' : 'Lock'}</button>` : ''}
                  </div>
                `;
              })
              .join('')}
          </div>
        `,
        foot: `
          <div class="row" style="width:100%">
            <button class="btn btn-sm" data-open-modal="areaPicker" style="flex:1">Change Area</button>
            <button class="btn btn-sm" data-open-modal="elementCheatSheet">Elements</button>
            <button class="btn btn-primary btn-sm" data-close-modal="1">Done</button>
          </div>
        `,
      };
    }
    case 'idleCue':
    default: {
      return {
        title: `${helpers.getTickIntervalSec()}s Combat Tick`,
        body: `
          <div class="panel-hi stack" style="gap:5px;border-color:var(--cyan)">
            <div class="row" style="gap:6px">${icon('bolt', 14, 'var(--cyan)')} <strong style="font-size:12.5px">Roaming combat and server updates</strong></div>
            <div style="font-size:10.5px;color:var(--text-dim);line-height:1.35">
              While roaming, the server resolves combat every <strong>${helpers.getTickIntervalSec()}s</strong>. Shots between updates are visual. Time away settles when you return, up to your <strong>${stats.offlineCapHours}h</strong> Away Cap.
            </div>
          </div>
        `,
        foot: `<button class="btn btn-primary btn-sm" data-close-modal="1" style="width:100%">Got It</button>`,
      };
    }
  }
}

function renderMilestonesModal(state: GameState): { title: string; body: string; foot: string } {
  const canClaimMilestones = FEATURE_FLAGS.milestonesClaim;
  const enriched = GUIDED_MILESTONES.map((m) => {
    const claimed = canClaimMilestones ? state.milestones.claimedIds.includes(m.id) : false;
    const prog = getMilestoneProgress(state, m.id);
    const done = canClaimMilestones ? claimed : prog.ready;
    return { m, claimed, done, prog };
  });

  const doneCount = enriched.filter((x) => x.done).length;
  const total = GUIDED_MILESTONES.length;
  const barPct = Math.round((doneCount / Math.max(1, total)) * 100);
  const readyContracts = state.claimables.contracts.filter((c) => !c.claimed && c.progress >= c.target).length;

  let starterHtml = '';
  if (FEATURE_FLAGS.onboardingClaim && state.onboarding.active && !state.onboarding.completed && !state.onboarding.skipped) {
    const stepDef = ONBOARDING_STEPS[state.onboarding.step];
    if (stepDef) {
      const ready = isOnboardingStepReady(state, stepDef.step);
      starterHtml = `
        <div class="onboarding-card">
          <div class="row-between" style="gap:6px">
            <div class="row" style="gap:6px;min-width:0">
              <span class="tag cyan" style="font-size:8.5px">${escHtml(stepDef.tag)}</span>
              <strong style="font-size:12px;color:var(--text)">${escHtml(stepDef.title)}</strong>
            </div>
            <button class="btn btn-xs" data-skip-onboarding="1" style="padding:1px 6px;font-size:9.5px">Skip</button>
          </div>
          <div style="font-size:10.5px;color:var(--text-dim);line-height:1.35">${escHtml(stepDef.desc)}</div>
          <div class="row-between" style="gap:6px;margin-top:2px">
            <div class="stack" style="gap:3px;min-width:0;flex:1">
              <div class="ob-dots">
                ${ONBOARDING_STEPS.map((s) => `<span class="ob-dot ${s.step < stepDef.step ? 'done' : s.step === stepDef.step ? 'active' : ''}"></span>`).join('')}
              </div>
              <span style="font-size:9.5px;color:var(--amber);font-family:var(--font-mono)">Gift: ${escHtml(stepDef.rewardText)}</span>
            </div>
            ${
              ready
                ? `<button class="btn btn-xs btn-green pulse-new" data-claim-onboarding="1">Claim Gift ✓</button>`
                : `<button class="btn btn-xs btn-primary" data-go-onboarding="${stepDef.goAction}">${escHtml(stepDef.goLabel)} →</button>`
            }
          </div>
        </div>
      `;
    }
  }

  const readyList = canClaimMilestones ? enriched.filter((x) => !x.claimed && x.prog.claimable) : [];
  const pendingList = enriched.filter((x) => !x.done && !(canClaimMilestones && x.prog.claimable));
  const completedList = enriched.filter((x) => x.done);

  const renderRow = (entry: (typeof enriched)[number]) => {
    const { m, claimed, done, prog } = entry;
    const borderCol = done ? 'var(--green)' : prog.ready ? 'var(--amber)' : 'var(--border)';
    return `
      <div class="panel-hi row-between" style="gap:8px;border-left:3px solid ${borderCol};opacity:${done ? '0.72' : '1'}">
        <div style="min-width:0;flex:1">
          <div class="row" style="gap:5px">
            <span class="tag ${done ? 'green' : prog.ready ? 'amber' : ''}" style="font-size:8px">#${m.step}</span>
            <strong style="font-size:11.5px;color:${done ? 'var(--green)' : 'var(--text)'}">${escHtml(m.title)}</strong>
          </div>
          <div style="font-size:10px;color:var(--text-dim);margin-top:1px">${escHtml(m.goalText)}</div>
          <div style="font-size:9.5px;font-family:var(--font-mono);color:${done ? 'var(--green)' : prog.ready ? 'var(--green)' : 'var(--amber)'};margin-top:2px">
            ${done ? 'Completed' : escHtml(prog.label)}${canClaimMilestones ? ` · ${escHtml(m.rewardLabel)}` : ''}
          </div>
        </div>
        ${
          done
            ? `<span class="tag green" style="flex-shrink:0">${canClaimMilestones && claimed ? '✓ Claimed' : '✓ Done'}</span>`
            : canClaimMilestones && prog.claimable
              ? `<button class="btn btn-xs btn-green pulse-new" data-claim-milestone="${m.id}" style="flex-shrink:0">Claim ✓</button>`
              : `<button class="btn btn-xs btn-primary" data-go-milestone="${m.goAction}" style="flex-shrink:0">${escHtml(m.goLabel)} →</button>`
        }
      </div>
    `;
  };

  return {
    title: `Missions & Milestones (${doneCount}/${total})`,
    body: `
      ${starterHtml}
      <div class="panel stack" style="gap:4px">
        <div class="row-between">
          <span class="section-title">${icon('target', 12, 'var(--amber)')} Guided Milestones${canClaimMilestones ? '' : ' (Checklist)'}</span>
          <span style="font-family:var(--font-mono);font-size:10px;color:${doneCount >= total ? 'var(--green)' : 'var(--amber)'}">${doneCount}/${total} Complete</span>
        </div>
        <div class="mini-bar" style="height:5px;margin:0"><div class="mini-bar-fill" style="width:${barPct}%;background:${doneCount >= total ? 'var(--green)' : 'var(--amber)'}"></div></div>
      </div>

      ${
        readyList.length > 0
          ? `<div class="stack" style="gap:4px"><div class="section-title" style="color:var(--green)">Ready to Claim (${readyList.length})</div>${readyList.map(renderRow).join('')}</div>`
          : ''
      }
      ${
        pendingList.length > 0
          ? `<div class="stack" style="gap:4px"><div class="section-title">Active Goals (${pendingList.length})</div>${pendingList.map(renderRow).join('')}</div>`
          : ''
      }
      ${
        completedList.length > 0
          ? `<details class="collapse-panel"${readyList.length === 0 && pendingList.length === 0 ? ' open' : ''}>
              <summary>Completed Milestones (${completedList.length})</summary>
              <div class="collapse-body">${completedList.map(renderRow).join('')}</div>
            </details>`
          : ''
      }
    `,
    foot: `
      <div class="row" style="width:100%">
        <button class="btn btn-sm ${readyContracts > 0 ? 'btn-green' : 'btn-cyan'}" data-open-modal="contracts" style="flex:1">
          Contracts${readyContracts > 0 ? ` (${readyContracts} Ready)` : ''} →
        </button>
        <button class="btn btn-primary btn-sm" data-close-modal="1">Done</button>
      </div>
    `,
  };
}

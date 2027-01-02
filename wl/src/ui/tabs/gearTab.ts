import type { ComputedStats, ElementType, GameState, GearItem, ManufacturerId, Rarity } from '../../types';
import {
  ELEMENT_LABELS,
  GEAR_SLOTS,
  MANUFACTURERS,
  RARITY_LABELS,
  RARITY_ORDER,
  SLOT_LABELS,
} from '../../data/catalog';
import {
  confirmGate,
  deltaSpan,
  elementPill,
  escHtml,
  fmtNum,
  rarityBorderClass,
  rarityClass,
  renderCompactItemRow,
} from '../components';
import { renderModularWeaponSvg } from '../../data/procedural';
import {
  detectBuildSynergies,
  findWeakestSlot,
  getConsumablePreview,
  getElementalCoverage,
} from '../../data/buildAnalytics';
import { elementColor } from '../components';
import { gearArt, icon } from '../icons';

export interface GearUiState {
  subView: 'loadout' | 'inventory' | 'garage' | 'belt';
  search: string;
  sortBy: 'power' | 'rarity' | 'level' | 'newest' | 'name' | 'value' | 'affixes' | 'salvage';
  filterRarity: Rarity | 'all';
  filterSlot: string;
  filterElement: ElementType | 'all';
  filterMaker: ManufacturerId | 'all';
  filterLock: 'all' | 'locked' | 'unlocked' | 'junk';
  gridMode: boolean;
  toolsOpen?: boolean;
  compareMode: boolean;
  compareIds: string[];
  bulkRarity: Rarity;
  invScrollTop: number;
  invViewportHeight?: number;
  previewPresetId?: string;
}

export interface GearMetaHelpers {
  bindWindow?: (draw: (top: number, height: number) => string | null) => void;
  previewPresetDiff: (presetId: string) => { dpsDelta: number; hpDelta: number; shieldDelta: number; powerDelta: number };
}

// Both dimensions include the inter-row gap. Keep the DOM window anchored
// to the same scrolling element during touch drags.
const GAP = 4;
export function bagPitch(grid: boolean): number {
  return grid ? 180 : 116;
}

export function renderGearTab(state: GameState, stats: ComputedStats, ui: GearUiState, helpers: GearMetaHelpers): string {
  const runningCraft = state.craft.jobs.filter((j) => j.status === 'running').length;
  const queuedCraft = state.craft.jobs.filter((j) => j.status === 'queued' || j.status === 'paused').length;
  const readyCraft = state.craft.jobs.filter((j) => j.status === 'ready').length;

  const subNav = `
    <div class="seg-bar gear-tabs" data-scroll-key="gear-tabs" role="group" aria-label="Gear views">
      <button class="seg-btn ${ui.subView === 'loadout' ? 'active' : ''}" data-gear-sub="loadout" aria-pressed="${ui.subView === 'loadout'}">Loadout</button>
      <button class="seg-btn ${ui.subView === 'inventory' ? 'active' : ''}" data-gear-sub="inventory" aria-pressed="${ui.subView === 'inventory'}">Bag (${state.inventory.length})</button>
      <button class="seg-btn ${ui.subView === 'garage' ? 'active' : ''}" data-gear-sub="garage" aria-pressed="${ui.subView === 'garage'}">Garage</button>
      <button class="seg-btn ${ui.subView === 'belt' ? 'active' : ''}" data-gear-sub="belt" aria-pressed="${ui.subView === 'belt'}">Belt & Stacks</button>
    </div>
  `;

  const loadoutHtml = renderLoadoutSection(state, stats, ui, helpers);
  const secondaryHtml =
    ui.subView === 'garage'
      ? renderGarageSection(state)
      : ui.subView === 'belt'
        ? renderBeltSection(state, stats)
        : renderInventorySection(state, ui, helpers);

  const workshopFooter = `
    <button class="panel row-between" data-jump-craft="1" style="width:100%;cursor:pointer;text-align:left">
      <span class="section-title">${icon('wrench', 12, 'var(--amber)')} Workshop Bench</span>
      <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-dim)">
        <strong style="color:var(--green)">${runningCraft}</strong> run · <strong>${queuedCraft}</strong> q · <strong style="color:var(--amber)">${readyCraft}</strong> ready →
      </span>
    </button>
  `;

  const isBagView = ui.subView === 'inventory';
  const isBagVisibleOnDesktop = ui.subView !== 'garage' && ui.subView !== 'belt';

  return `
    ${subNav}
    <div class="desktop-gear-grid ${isBagView ? 'bag-active' : 'tab-fill'} ${isBagVisibleOnDesktop ? 'desktop-bag-active' : ''}">
      <div class="desktop-gear-left ${ui.subView === 'loadout' ? 'mobile-show tab-fill' : 'mobile-hide'} stack" style="gap:6px">
        ${loadoutHtml}
        ${workshopFooter}
      </div>
      <div class="desktop-gear-right ${ui.subView !== 'loadout' ? 'mobile-show' : 'mobile-hide'} ${isBagView ? 'bag-active' : 'tab-fill'} stack" style="gap:6px">
        ${secondaryHtml}
      </div>
    </div>
  `;
}

function renderLoadoutSection(state: GameState, stats: ComputedStats, ui: GearUiState, helpers: GearMetaHelpers): string {
  const h = state.hunters[state.activeHunterId];
  const veh = state.vehicles.find((v) => v.id === state.equippedVehicleId);
  const primary = state.inventory.find(it => it.id === h.loadout.primary);
  const delKey = `del_preset_${h.activePresetId}`;
  const delArmed = confirmGate.isArmed(delKey);

  const previewPresetId = ui.previewPresetId && h.presets.some((p) => p.id === ui.previewPresetId)
    ? ui.previewPresetId
    : h.presets.find((p) => p.id !== h.activePresetId)?.id;
  const presetDiff = previewPresetId ? helpers.previewPresetDiff(previewPresetId) : null;
  const previewPresetObj = previewPresetId ? h.presets.find((p) => p.id === previewPresetId) : null;

  const { combos, antiSynergies } = detectBuildSynergies(state, stats);
  const weak = findWeakestSlot(state);
  const coverage = getElementalCoverage(state);

  return `
    <div class="panel stack">
      <div class="row-between">
        <div class="row">
          <img class="hunter-thumb" src="${h.spritePath}" alt="${escHtml(h.name)}" />
          <div>
            <div style="font-weight:700;font-size:13px">${escHtml(h.name)} <span style="color:var(--amber);font-size:11px">${stats.power} PWR</span></div>
            <div style="font-size:11px;color:var(--text-dim)">${escHtml(h.archetype)} · ${stats.equippedCount}/7 · EHP <strong style="color:var(--green)">${fmtNum(stats.ehp)}</strong></div>
          </div>
        </div>
        <div class="row" style="gap:3px">
          <button class="btn btn-xs ${state.run.autoEquipUpgrades ? 'btn-green' : ''}" data-toggle-autoequip="1" title="Auto-equip same-type higher-PWR weapons while roaming">
            Auto-Eq ${state.run.autoEquipUpgrades ? 'ON' : 'OFF'}
          </button>
          <button class="btn btn-xs" data-go-hunter-sub="wardrobe">Wardrobe</button>
        </div>
      </div>

      <div class="armory">
        ${primary ? `<button class="featured-gun" data-inspect="${primary.id}">
          ${renderModularWeaponSvg(primary, 148, 84)}
          <span><small>PRIMARY / ${escHtml(MANUFACTURERS[primary.manufacturer]?.name ?? primary.manufacturer)}</small>
          <strong class="${rarityClass(primary.rarity)}">${escHtml(primary.name)}</strong>
          <em>Inspect weapon ${icon('disclosure', 11)}</em></span></button>` :
          '<button class="btn btn-primary" data-open-slot-picker="primary">Choose primary</button>'}
        <div class="specs">${([['dps','DPS',stats.dps],['maxHp','HP',stats.maxHp],['maxShield','Shield',stats.maxShield]] as const)
          .map(([key,label,value])=>`<button data-open-stat="${key}"><small>${label}</small><strong>${fmtNum(value)}</strong></button>`).join('')}</div>
      </div>
      <div class="ico-strip" data-scroll-key="gear-meta-pills">
        ${
          combos.length > 0 || antiSynergies.length > 0
            ? `<button class="ico-pill ${antiSynergies.length > 0 ? 'amber' : 'green'}" data-open-modal="synergyDetail" title="Active Build Combos & Warnings">
                ${icon('layers', 11)}${combos.length}${antiSynergies.length > 0 ? `<span class="ico-warn">Warning ${antiSynergies.length}</span>` : ''}
              </button>`
            : ''
        }
        <button class="ico-pill ${weak.severity === 'empty' ? 'red' : 'amber'}" data-open-slot-picker="${weak.slot}" title="Weakest Slot: ${SLOT_LABELS[weak.slot]} — ${escHtml(weak.reason)}">
          ${icon('alert', 10)}${SLOT_LABELS[weak.slot]} →
        </button>
        <button class="ico-pill cyan" data-info-pill="secondaryWeapon" title="Secondary weapon contributes 30% DPS + full utility stats every tick">
          ${icon('weapon', 10, 'var(--cyan)')}30%: +${fmtNum(stats.secondaryDps)}
        </button>
        <button class="ico-pill" data-open-modal="elementCheatSheet" title="6-Element Coverage (${coverage.filter((c) => c.covered).length}/6)">
          ${icon('target', 10, 'var(--text-dim)')}${coverage.filter((c) => c.covered).length}/6 El
        </button>
      </div>

      <div class="el-matrix" title="6-Element Coverage Matrix (✓ Equipped · 🎯 Boss Weak)">
        ${coverage
          .map(
            (c) => `
          <div class="el-cell ${c.covered ? 'covered' : ''} ${c.isBossWeak ? 'boss-weak' : ''}" title="${ELEMENT_LABELS[c.element]}: ${c.covered ? `Covered by ${c.sources.join(', ')}` : 'Not covered'}${c.isBossWeak ? ' · Prepped Boss Weakness (×1.30)' : c.isBossResist ? ' · Prepped Boss Resist (×0.70)' : ''}">
            <span style="color:${elementColor(c.element)};font-weight:700">${ELEMENT_LABELS[c.element].slice(0, 4)}</span>
            <span style="font-size:11px">${c.covered ? '<span style="color:var(--green)">✓</span>' : '<span style="color:var(--text-muted)">·</span>'}${c.isBossWeak ? '🎯' : c.isBossResist ? '✕' : ''}</span>
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="row">
        <select class="sel" data-load-preset="1" aria-label="load preset" style="flex:1">
          ${h.presets.map((p) => `<option value="${p.id}" ${p.id === h.activePresetId ? 'selected' : ''}>${h.presets.length}/5: ${escHtml(p.name)}</option>`).join('')}
        </select>
        <button class="btn btn-xs" data-save-preset="${h.activePresetId}">Save</button>
        <button class="btn btn-xs btn-cyan" data-open-modal="presetDiff" title="Side-by-Side Preset Diff" ${h.presets.length < 2 ? 'disabled' : ''}>Diff</button>
        <button class="btn btn-xs btn-cyan" data-open-modal="presetNew" title="Create Preset (Max 5)" ${h.presets.length >= 5 ? 'disabled' : ''}>+</button>
        <button class="btn btn-xs" data-open-modal="presetRename" title="Rename Preset">${icon('edit', 10)}</button>
        <button class="btn btn-xs ${delArmed ? 'btn-confirm' : 'btn-danger'}" data-delete-preset="${h.activePresetId}" ${h.presets.length <= 1 ? 'disabled' : ''} title="Delete Preset">
          ${delArmed ? 'Del?' : icon('trash', 10)}
        </button>
      </div>

      ${
        presetDiff && previewPresetObj && h.presets.length > 1
          ? `
        <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px;font-size:11px">
          <span>vs <strong>${escHtml(previewPresetObj.name)}</strong>: DPS ${deltaSpan(presetDiff.dpsDelta)} · HP ${deltaSpan(presetDiff.hpDelta)} · SH ${deltaSpan(presetDiff.shieldDelta)}</span>
          <div class="row" style="gap:3px">
            <button class="btn btn-xs" data-open-modal="presetDiff">Diff</button>
            <button class="btn btn-xs btn-cyan" data-switch-preset="${previewPresetObj.id}">Swap</button>
          </div>
        </div>
      `
          : ''
      }

      <div class="stack" style="gap:4px">
        ${GEAR_SLOTS.map((slot) => {
          const itemId = h.loadout[slot];
          const item = state.inventory.find((i) => i.id === itemId);
          const isWeapon = slot === 'primary' || slot === 'secondary' || slot === 'heavy';
          const artHtml = item
            ? isWeapon
              ? `<span class="loadout-weapon-trigger" data-open-weapon-showcase="${item.id}" title="Tap weapon for Close-Up Showcase" role="button" tabindex="0">${renderModularWeaponSvg(item, 42, 28)}</span>`
              : gearArt(item.slot, item.element, item.rarity, 26)
            : `<span class="gear-art" style="width:${isWeapon ? 42 : 26}px;height:28px;background:var(--bg-base);border:1px dashed var(--border)">${icon('gear', 12, 'var(--text-muted)')}</span>`;
          return `
            <div class="item-row ${item ? rarityBorderClass(item.rarity) : ''}" data-open-slot-picker="${slot}">
              ${artHtml}
              <div style="width:7.5em;font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text-muted);flex-shrink:0;overflow-wrap:anywhere">
                ${SLOT_LABELS[slot]}
                ${slot === 'secondary' ? `<span class="tag cyan" style="font-size:11px;padding:0 3px;margin-top:2px">×30%</span>` : ''}
              </div>
              <div class="item-info">
                ${
                  item
                    ? `<div class="item-name ${rarityClass(item.rarity)}">${escHtml(item.name)}${item.glitchForged ? ` <span class="tag cyan" style="font-size:11px;padding:0 3px">GLITCH</span>` : ''}</div>
                       <div class="item-sub">${elementPill(item.element)}${item.secondaryElement ? elementPill(item.secondaryElement) : ''}${item.quirk ? `<span class="tag" style="font-size:11px;padding:0 3px;color:var(--r-epic);border-color:rgba(240,125,242,0.45)">${escHtml(item.quirk.shortLabel)}</span>` : ''}<span>Lv.${item.level}</span></div>`
                    : `<div style="color:var(--text-muted);font-size:11px">Empty — Tap</div>`
                }
              </div>
              <div class="item-stat">${item ? `${slot === 'secondary' ? Math.round(item.stats.power * 0.3) : item.stats.power} PWR` : '+'}</div>
            </div>
          `;
        }).join('')}
      </div>

      <button class="veh-chip" data-gear-sub="garage" style="margin-top:2px;padding:5px 7px">
        ${icon('vehicle', 13, 'var(--amber)')}
        <span class="v-name">${veh ? escHtml(veh.name) : 'On Foot'}</span>
        <span class="v-meta" style="margin-left:auto">${veh ? `${state.wallet.vehicleFuel}u · ${veh.condition}%` : 'Garage'}</span>
      </button>
    </div>
  `;
}

function renderGarageSection(state: GameState): string {
  const fuelQty = state.stacks.find((s) => s.id === 'GenericFuelCell' || s.id === 'FuelCell')?.qty ?? 0;
  const kitQty = state.stacks.find((s) => s.id === 'PatchKit')?.qty ?? 0;
  const dispatchVehIds = new Set(state.dispatch.filter((d) => d.status === 'active' && d.assignedVehicleId).map((d) => d.assignedVehicleId!));

  return `
    <div class="panel stack tab-fill garage">
      <div class="section-head">
        <span class="section-title">Garage · Tank ${state.wallet.vehicleFuel}/${state.wallet.vehicleFuelMax}u</span>
        <span style="font-size:11px;color:var(--text-dim)">Fuel Cells: <strong>${fuelQty}</strong> · Patch Kits: <strong>${kitQty}</strong></span>
      </div>
      ${
        fuelQty === 0 || kitQty === 0
          ? `
        <div class="row-between" style="background:rgba(255,160,31,0.1);border:1px solid var(--amber);padding:4px 7px;border-radius:3px">
          <span style="font-size:11px;color:var(--amber)">${fuelQty === 0 ? 'Out of Fuel Cells' : 'Out of Patch Kits'}</span>
          <button class="btn btn-xs btn-primary" data-go-market-sub="vendor">Buy at Vendor</button>
        </div>
      `
          : ''
      }
      ${state.vehicles
        .map((v) => {
          const eq = state.equippedVehicleId === v.id;
          const onDispatch = v.assignedToDispatch || dispatchVehIds.has(v.id);
          const repairJob = state.craft.jobs.find((j) => j.kind === 'repair' && j.targetId === v.id);
          const repPct = repairJob ? Math.min(100, Math.round((repairJob.elapsedSec / Math.max(1, repairJob.secPerUnit)) * 100)) : 0;
          const cancelKey = repairJob ? `cancel_job_${repairJob.id}` : '';
          const cancelArmed = repairJob ? confirmGate.isArmed(cancelKey) : false;

          return `
            <div class="panel-hi stack vehicle">
              <div class="row-between">
                <div>
                  <div class="${rarityClass(v.tier)}" style="font-weight:700;font-size:13px">
                    ${escHtml(v.name)}
                    ${eq ? '<span class="tag green">DEPLOYED</span>' : ''}
                    ${onDispatch ? '<span class="tag cyan">DISPATCH</span>' : ''}
                  </div>
                  <div style="font-size:11px;color:var(--text-dim)">Yield ${v.yieldMult.toFixed(2)}x · Ambush +${v.speedBonus}%</div>
                </div>
                <button class="btn btn-xs ${eq ? '' : 'btn-primary'}" data-equip-vehicle="${eq ? '' : v.id}" ${onDispatch && !eq ? 'disabled title="Currently out on Dispatch"' : ''}>
                  ${eq ? 'Unequip' : onDispatch ? 'On Dispatch' : 'Deploy'}
                </button>
              </div>
              <div class="grid-2">
                <div class="stat-cell">
                  <div class="k">Fuel Tank</div>
                  <div class="v" style="color:${v.fuel < 10 ? 'var(--red)' : 'var(--amber)'}">${v.fuel}u / ${v.maxFuel}u</div>
                  <div class="mini-bar"><div class="mini-bar-fill" style="width:${Math.round((v.fuel / v.maxFuel) * 100)}%;background:${v.fuel < 10 ? 'var(--red)' : 'var(--amber)'}"></div></div>
                </div>
                <div class="stat-cell">
                  <div class="k">Condition</div>
                  <div class="v" style="color:${v.condition < 55 ? 'var(--red)' : 'var(--green)'}">${v.condition}%</div>
                  <div class="mini-bar"><div class="mini-bar-fill" style="width:${v.condition}%;background:${v.condition < 55 ? 'var(--red)' : 'var(--green)'}"></div></div>
                </div>
              </div>
              ${
                repairJob
                  ? `
                <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--cyan);padding:4px 6px;border-radius:3px">
                  <div style="flex:1">
                    <div style="font-size:11px;color:var(--cyan);font-weight:700">Bench Repair (${repairJob.status}) · ${repPct}%</div>
                    <div class="mini-bar"><div class="mini-bar-fill" style="width:${repPct}%;background:var(--cyan)"></div></div>
                  </div>
                  <button class="btn btn-xs ${cancelArmed ? 'btn-confirm' : 'btn-danger'}" data-cancel-job="${repairJob.id}">${cancelArmed ? 'Confirm?' : 'Cancel'}</button>
                  <button class="btn btn-xs" data-jump-craft="1">Manage</button>
                </div>
              `
                  : ''
              }
              <div class="row wrap">
                <button class="btn btn-xs" data-refuel-veh="${v.id}">Load Fuel Cell</button>
                <button class="btn btn-xs" data-repair-veh="${v.id}">Patch Kit (+30%)</button>
                <button class="btn btn-xs btn-cyan" data-bench-repair-veh="${v.id}">Bench Repair</button>
              </div>
            </div>
          `;
        })
        .join('')}

      <details class="collapse-panel">
        <summary>Yield Tiers (×1.15 – ×1.60)</summary>
        <div class="collapse-body">
          <div class="grid-4" style="font-size:11px;text-align:center">
            <div class="stat-cell"><div class="k">Unc</div><div class="v r-uncommon">×1.15–1.22</div></div>
            <div class="stat-cell"><div class="k">Rare</div><div class="v r-rare">×1.25–1.35</div></div>
            <div class="stat-cell"><div class="k">Epic</div><div class="v r-epic">×1.38–1.48</div></div>
            <div class="stat-cell"><div class="k">Leg</div><div class="v r-legendary">×1.50–1.60</div></div>
          </div>
        </div>
      </details>

      <button class="btn btn-sm" data-jump-craft="1">Bench Repairs</button>
    </div>
  `;
}

function renderCompareBlock(a: GearItem, b: GearItem): string {
  const rows: Array<{ label: string; aVal: string; bVal: string; delta?: number; suffix?: string }> = [
    { label: 'Power', aVal: `${a.stats.power}`, bVal: `${b.stats.power}`, delta: b.stats.power - a.stats.power },
  ];
  if (a.stats.damage || b.stats.damage) {
    rows.push({ label: 'Damage / Payload', aVal: `${a.stats.damage ?? 0}`, bVal: `${b.stats.damage ?? 0}`, delta: (b.stats.damage ?? 0) - (a.stats.damage ?? 0) });
  }
  if (a.stats.fireRate || b.stats.fireRate) {
    rows.push({
      label: 'Fire Rate',
      aVal: `${a.stats.fireRate ?? 0}/s`,
      bVal: `${b.stats.fireRate ?? 0}/s`,
      delta: Number(((b.stats.fireRate ?? 0) - (a.stats.fireRate ?? 0)).toFixed(2)),
    });
  }
  if (a.stats.critChance || b.stats.critChance) {
    rows.push({ label: 'Crit Chance', aVal: `${a.stats.critChance ?? 0}%`, bVal: `${b.stats.critChance ?? 0}%`, delta: (b.stats.critChance ?? 0) - (a.stats.critChance ?? 0), suffix: '%' });
  }
  if (a.stats.shieldCap || b.stats.shieldCap) {
    rows.push({ label: 'Shield HP', aVal: `${a.stats.shieldCap ?? 0}`, bVal: `${b.stats.shieldCap ?? 0}`, delta: (b.stats.shieldCap ?? 0) - (a.stats.shieldCap ?? 0) });
    rows.push({ label: 'Mitigation', aVal: `${a.stats.mitigationPct ?? 0}%`, bVal: `${b.stats.mitigationPct ?? 0}%`, delta: (b.stats.mitigationPct ?? 0) - (a.stats.mitigationPct ?? 0), suffix: '%' });
    rows.push({ label: 'Recharge/s', aVal: `${a.stats.rechargeRate ?? 0}`, bVal: `${b.stats.rechargeRate ?? 0}`, delta: (b.stats.rechargeRate ?? 0) - (a.stats.rechargeRate ?? 0) });
  }
  if (a.stats.skillPower || b.stats.skillPower) {
    rows.push({ label: 'Skill Power', aVal: `${a.stats.skillPower ?? 0}`, bVal: `${b.stats.skillPower ?? 0}`, delta: (b.stats.skillPower ?? 0) - (a.stats.skillPower ?? 0) });
  }
  if (a.stats.lootLuck || b.stats.lootLuck) {
    rows.push({ label: 'Loot Luck', aVal: `${a.stats.lootLuck ?? 0}%`, bVal: `${b.stats.lootLuck ?? 0}%`, delta: (b.stats.lootLuck ?? 0) - (a.stats.lootLuck ?? 0), suffix: '%' });
  }
  if (a.shieldBehavior || b.shieldBehavior) {
    rows.push({ label: 'Behavior', aVal: a.shieldBehavior ?? '—', bVal: b.shieldBehavior ?? '—' });
  }
  if (a.quirk || b.quirk) {
    rows.push({
      label: 'Quirk',
      aVal: a.quirk ? escHtml(a.quirk.shortLabel) : '—',
      bVal: b.quirk ? escHtml(b.quirk.shortLabel) : '—',
    });
  }
  if (a.glitchForged || b.glitchForged || a.secondaryElement || b.secondaryElement) {
    const fmtG = (it: GearItem) => {
      if (!it.glitchForged && !it.secondaryElement) return '—';
      const dual = it.secondaryElement ? `${ELEMENT_LABELS[it.element].slice(0, 3)}/${ELEMENT_LABELS[it.secondaryElement].slice(0, 3)}` : ELEMENT_LABELS[it.element];
      const gb = it.glitchBehavior ? ` · ${it.glitchBehavior.replace('_', ' ').toUpperCase()}` : '';
      return `${dual}${gb}`;
    };
    rows.push({ label: 'Glitch / Dual', aVal: fmtG(a), bVal: fmtG(b) });
  }
  rows.push({ label: 'Affixes', aVal: `${a.affixes.length}`, bVal: `${b.affixes.length}`, delta: b.affixes.length - a.affixes.length });

  const gainedAffixes = b.affixRolls && b.affixRolls.length > 0
    ? b.affixRolls
        .filter((ar) => !a.affixes.includes(ar.label))
        .map((ar) => `[T${ar.tier}] ${ar.label}`)
        .join(', ')
    : b.affixes.filter((x) => !a.affixes.includes(x)).join(', ');

  return `
    <div class="stack" style="gap:3px;font-size:11px">
      <div class="grid-2">
        <div><strong class="${rarityClass(a.rarity)}">${escHtml(a.name)}</strong></div>
        <div><strong class="${rarityClass(b.rarity)}">${escHtml(b.name)}</strong></div>
      </div>
      ${rows
        .map(
          (r) => `
        <div class="row-between" style="border-bottom:1px solid var(--border);padding:2px 0;gap:6px">
          <span style="color:var(--text-muted);flex-shrink:0">${r.label}</span>
          <span style="text-align:right">${r.aVal} → <strong>${r.bVal}</strong> ${typeof r.delta === 'number' ? `(${deltaSpan(r.delta, r.suffix ?? '')})` : ''}</span>
        </div>
      `,
        )
        .join('')}
      ${
        b.quirk
          ? `<div style="font-size:11px;color:var(--r-epic)"><strong>${escHtml(b.quirk.name)}:</strong> ${escHtml(b.quirk.desc)}</div>`
          : ''
      }
      <div style="font-size:11px;color:var(--text-dim)">
        Affixes Gained: ${escHtml(gainedAffixes || 'None')}
      </div>
    </div>
  `;
}

function renderInventorySection(state: GameState, ui: GearUiState, helpers: GearMetaHelpers): string {
  // Junk protection covers the entire roster, including inactive hunters.
  const equippedIds = new Set(Object.values(state.hunters).flatMap(h => Object.values(h.loadout)));
  const junkCount = state.inventory.filter((i) => i.junk && !i.locked && !i.inService && !equippedIds.has(i.id)).length;
  const capPct = Math.min(100, Math.round((state.inventory.length / 2000) * 100));

  const items = state.inventory
    .filter((it) => {
      if (ui.filterRarity !== 'all' && it.rarity !== ui.filterRarity) return false;
      if (ui.filterSlot !== 'all' && it.slot !== ui.filterSlot) return false;
      if (ui.filterElement !== 'all' && it.element !== ui.filterElement) return false;
      if (ui.filterMaker !== 'all' && it.manufacturer !== ui.filterMaker) return false;
      if (ui.filterLock === 'locked' && !it.locked) return false;
      if (ui.filterLock === 'unlocked' && it.locked) return false;
      if (ui.filterLock === 'junk' && !it.junk) return false;
      if (ui.search && !it.name.toLowerCase().includes(ui.search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      switch (ui.sortBy) {
        case 'rarity': return RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity);
        case 'level': return b.level - a.level;
        case 'newest': return b.createdAt - a.createdAt;
        case 'name': return a.name.localeCompare(b.name);
        case 'value': return b.valueCr - a.valueCr;
        case 'affixes': return b.affixes.length - a.affixes.length;
        case 'salvage': return b.salvageScrap - a.salvageScrap;
        default: return b.stats.power - a.stats.power;
      }
    });

  let compareBox = '';
  if (ui.compareMode) {
    const [aId, bId] = ui.compareIds;
    const itemA = state.inventory.find((i) => i.id === aId);
    const itemB = state.inventory.find((i) => i.id === bId);
    compareBox = `
      <div class="panel-hi stack bag-comparison" data-scroll-key="bag-compare">
        <div class="row-between">
          <span class="section-title" style="color:var(--cyan)">2-Item Compare Mode</span>
          <button class="btn btn-xs" data-toggle-compare="1">Exit Compare</button>
        </div>
        ${
          itemA && itemB
            ? renderCompareBlock(itemA, itemB)
            : `<div style="font-size:11px;color:var(--text-dim)">Tap any 2 items below to compare all-kind stat deltas (${ui.compareIds.length}/2 selected).</div>`
        }
      </div>
    `;
  }

  const bulkKey = `bulk_salvage_${ui.bulkRarity}`;
  const bulkArmed = confirmGate.isArmed(bulkKey);
  const salvJunkArmed = confirmGate.isArmed('salv_all_junk');
  const sellJunkArmed = confirmGate.isArmed('sell_all_junk');

  const legend = state.inventory.find(it => it.rarity === 'legendary' && it.weaponType);
  const filterCount = [ui.filterRarity, ui.filterSlot, ui.filterElement, ui.filterMaker, ui.filterLock].filter(v => v !== 'all').length;
  const cols = ui.gridMode ? 2 : 1;
  const pitch = bagPitch(ui.gridMode);
  const rowCount = Math.ceil(items.length / cols);
  let lastWindow = '';
  const draw = (top: number, height: number) => {
    const visibleRows = Math.ceil(height / pitch) + 8;
    const startRow = Math.max(0, Math.min(rowCount - visibleRows, Math.floor(top / pitch) - 3));
    const endRow = Math.min(rowCount, startRow + visibleRows);
    const key = startRow + '/' + endRow;
    if (lastWindow === key || !items.length) return null;
    lastWindow = key;
    const padTop = startRow * pitch;
    const padBottom = (rowCount - endRow) * pitch;
    const windowItems = items.slice(startRow * cols, endRow * cols);
    return `
          <div style="height:${padTop}px"></div>
          <div class="${ui.gridMode ? 'grid-2' : 'stack'}" style="gap:${GAP}px;margin-top:${GAP}px">
            ${windowItems
              .map((it: GearItem) =>
                renderCompactItemRow(it, {
                  equipped: equippedIds.has(it.id),
                  selected: ui.compareMode && ui.compareIds.includes(it.id),
                  actionAttr: ui.compareMode ? `data-compare-pick="${it.id}"` : `data-inspect="${it.id}"`,
                  showInlineControls: !ui.gridMode,
                  bagRow: true,
                }),
              )
              .join('')}
          </div>
          <div style="height:${padBottom}px"></div>
    `;
  };
  helpers.bindWindow?.(draw);
  const fallback = typeof window === 'undefined' ? 640 : window.innerHeight;
  return `
    <div class="panel stack inv-panel" style="--bag-height:${pitch - GAP}px">
      <div class="panel-hi stack" style="gap:3px">
        <div class="row-between" style="font-size:11px">
          <span>Bag <strong>${state.inventory.length.toLocaleString()} / 2,000</strong></span>
          ${legend ? `<button class="btn btn-xs btn-primary" data-inspect="${legend.id}">${icon('star', 12)} Legendary</button>` : ''}
          <button class="btn btn-xs" data-open-modal="settings">Auto-Salvage: ${state.settings.autoSalvageBelow === 'none' ? 'Off' : state.settings.autoSalvageBelow}</button>
        </div>
        <div class="mini-bar" style="height:4px"><div class="mini-bar-fill" style="width:${capPct}%;background:${capPct > 85 ? 'var(--red)' : 'var(--amber)'}"></div></div>
      </div>

      <div class="row">
        <input class="inp" placeholder="Search gear..." value="${escHtml(ui.search)}" data-inv-search="1" style="flex:1.4" />
        <select class="sel" data-inv-sort="1" aria-label="Inventory sort" style="flex:1">
          <option value="power" ${ui.sortBy === 'power' ? 'selected' : ''}>Best Overall</option>
          <option value="rarity" ${ui.sortBy === 'rarity' ? 'selected' : ''}>Rarity</option>
          <option value="level" ${ui.sortBy === 'level' ? 'selected' : ''}>Level</option>
          <option value="newest" ${ui.sortBy === 'newest' ? 'selected' : ''}>Newest</option>
          <option value="name" ${ui.sortBy === 'name' ? 'selected' : ''}>Name</option>
          <option value="value" ${ui.sortBy === 'value' ? 'selected' : ''}>Value</option>
          <option value="affixes" ${ui.sortBy === 'affixes' ? 'selected' : ''}>Affixes</option>
          <option value="salvage" ${ui.sortBy === 'salvage' ? 'selected' : ''}>Salvage</option>
        </select>
      </div>
      <div class="row bag-tools">
        <button class="btn btn-xs" data-bag-tools="1" aria-expanded="${!!ui.toolsOpen}">Filters${filterCount ? ' (' + filterCount + ')' : ''} &amp; bulk</button>
        <button class="btn btn-xs ${ui.compareMode ? 'btn-cyan' : ''}" data-toggle-compare="1" aria-pressed="${ui.compareMode}">Compare</button>
        <button class="btn btn-xs" data-toggle-grid="1" aria-pressed="${ui.gridMode}">${ui.gridMode ? 'List' : 'Grid'}</button>
      </div>
      ${ui.toolsOpen ? `<div class="bag-options stack" data-scroll-key="bag-options">
      <div class="grid-3">
        <select class="sel" data-inv-rarity="1" aria-label="Inventory rarity">
          <option value="all">All Rarities</option>
          ${RARITY_ORDER.map((r) => `<option value="${r}" ${ui.filterRarity === r ? 'selected' : ''}>${RARITY_LABELS[r]}</option>`).join('')}
        </select>
        <select class="sel" data-inv-slot="1" aria-label="Inventory slot">
          <option value="all">All Slots</option>
          ${GEAR_SLOTS.map((s) => `<option value="${s}" ${ui.filterSlot === s ? 'selected' : ''}>${SLOT_LABELS[s]}</option>`).join('')}
        </select>
        <select class="sel" data-inv-element="1" aria-label="Inventory element">
          <option value="all">All Elements</option>
          ${Object.entries(ELEMENT_LABELS).map(([k, v]) => `<option value="${k}" ${ui.filterElement === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="row wrap">
        <select class="sel" data-inv-maker="1" aria-label="Inventory maker" style="flex:1">
          <option value="all">All Makers</option>
          ${Object.values(MANUFACTURERS).map((m) => `<option value="${m.id}" ${ui.filterMaker === m.id ? 'selected' : ''}>${m.name.split(' ')[0]}</option>`).join('')}
        </select>
        <select class="sel" data-inv-lock="1" aria-label="Inventory lock" style="flex:0.8">
          <option value="all" ${ui.filterLock === 'all' ? 'selected' : ''}>Lock: All</option>
          <option value="locked" ${ui.filterLock === 'locked' ? 'selected' : ''}>Locked</option>
          <option value="unlocked" ${ui.filterLock === 'unlocked' ? 'selected' : ''}>Unlocked</option>
          <option value="junk" ${ui.filterLock === 'junk' ? 'selected' : ''}>Junk (${junkCount})</option>
        </select>
      </div>

      <div class="row wrap" style="gap:3px">
        ${state.savedInvPresets
          .map(
            (p) => `
          <span class="row" style="gap:1px">
            <button class="btn btn-xs" data-apply-inv-preset="${p.id}">${escHtml(p.name)}</button>
            <button class="btn btn-xs" style="padding:2px 4px" data-del-inv-preset="${p.id}" title="Delete preset">${icon('close', 12)}</button>
          </span>
        `,
          )
          .join('')}
        <button class="btn btn-xs btn-cyan" data-save-inv-preset="1">+ Save Filter</button>
      </div>

      <div class="row-between wrap" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px;gap:4px">
        <div class="row" style="gap:3px">
          <button class="btn btn-xs ${salvJunkArmed ? 'btn-confirm' : 'btn-danger'}" data-salvage-junk="1" ${junkCount === 0 ? 'disabled' : ''}>
            ${salvJunkArmed ? 'Confirm?' : `Salvage Junk (${junkCount})`}
          </button>
          <button class="btn btn-xs ${sellJunkArmed ? 'btn-confirm' : ''}" data-sell-junk="1" ${junkCount === 0 ? 'disabled' : ''}>
            ${sellJunkArmed ? 'Confirm?' : `Sell Junk (${junkCount})`}
          </button>
        </div>
        <div class="row" style="gap:3px">
          <select class="sel" data-bulk-rarity="1" aria-label="bulk rarity" style="width:auto;padding:2px 5px;font-size:11px">
            <option value="common" ${ui.bulkRarity === 'common' ? 'selected' : ''}>&le;Com</option>
            <option value="uncommon" ${ui.bulkRarity === 'uncommon' ? 'selected' : ''}>&le;Unc</option>
            <option value="rare" ${ui.bulkRarity === 'rare' ? 'selected' : ''}>&le;Rare</option>
          </select>
          <button class="btn btn-xs ${bulkArmed ? 'btn-confirm' : 'btn-danger'}" data-bulk-salvage="${ui.bulkRarity}">
            ${bulkArmed ? 'Confirm?' : 'Bulk Salvage'}
          </button>
        </div>
      </div>

      </div>` : ''}
      ${compareBox}

      <div id="inv-scroll-viewport" data-inv-viewport="1" class="inv-scroll-viewport">
        <div class="sticky-head row-between" style="font-size:11px;color:var(--text-dim)">
          <span>${items.length} items · Swipe left: junk · right: lock</span>
          <button class="btn btn-xs" data-reset-inv-filters="1">Reset</button>
        </div>
        ${
          items.length === 0
            ? `<div class="panel-hi row-between" style="margin-top:6px"><span style="font-size:11px;color:var(--text-muted)">No matching items.</span><button class="btn btn-xs btn-primary" data-reset-inv-filters="1">Clear</button></div>`
            : `
          <div class="bag-window">${draw(ui.invScrollTop, Math.max(ui.invViewportHeight ?? 0, fallback))}</div>
        `
        }
      </div>
    </div>
  `;
}

function renderBeltSection(state: GameState, stats: ComputedStats): string {
  const consumables = state.stacks.filter((s) => s.category === 'consumable');
  const mats = state.stacks.filter((s) => s.category !== 'consumable');
  return `
    <div class="panel stack tab-fill belt">
      <div class="belt-loadout">
        ${(['pre','mid','emergency'] as const).map(role => {
          const stack = state.stacks.find(s => s.id === state.belt[role]);
          return `<button data-open-belt-ledger="${role}"><small>${role}</small>
            <strong>${stack ? escHtml(stack.name) : 'Empty'}</strong>
            <span>${stack ? '×' + stack.qty : 'Ledger'}</span></button>`;
        }).join('')}
      </div>
      <div class="row-between">
        <span class="section-title">Belt &amp; Consumables</span>
        <div class="row" style="gap:3px">
          <button class="btn btn-xs ${state.run.autoRefillConsumables ? 'btn-cyan' : ''}" data-toggle-autorefill="1">Auto: ${state.run.autoRefillConsumables ? 'ON' : 'OFF'}</button>
          ${(['pre', 'mid', 'emergency'] as const).map((r) => state.belt[r] ? `<button class="btn btn-xs" data-clear-belt="${r}" aria-label="Clear ${r}">Clear ${r.slice(0, 3)}</button>` : '').join('')}
        </div>
      </div>
      ${consumables
        .map(
          (s) => `
        <div class="panel-hi stack consumable" style="gap:4px">
          <div class="row-between" style="cursor:pointer" data-inspect-stack="${s.id}">
            <div>
              <div style="font-weight:700;font-size:12px">${escHtml(s.name)} <span style="color:var(--cyan)">${s.quality}%</span></div>
              <div style="font-size:11px;color:var(--green)">${escHtml(getConsumablePreview(s, stats))}</div>
            </div>
            <span style="font-family:var(--font-mono);font-weight:700;color:var(--amber)">x${s.qty}</span>
          </div>
          <div class="row">
            <button class="btn btn-xs ${state.belt.pre === s.id ? 'btn-primary' : ''}" data-assign-belt="pre:${s.id}">Pre</button>
            <button class="btn btn-xs ${state.belt.mid === s.id ? 'btn-primary' : ''}" data-assign-belt="mid:${s.id}">Mid</button>
            <button class="btn btn-xs ${state.belt.emergency === s.id ? 'btn-primary' : ''}" data-assign-belt="emergency:${s.id}">Emergency</button>
            <button class="btn btn-xs btn-cyan" data-inspect-stack="${s.id}" style="margin-left:auto">Info</button>
          </div>
        </div>
      `,
        )
        .join('')}

      <div class="section-title" style="margin-top:4px">Materials &amp; Essences</div>
      ${mats
        .map(
          (s) => `
        <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:5px 6px;border-radius:3px;cursor:pointer" data-inspect-stack="${s.id}">
          <div>
            <div style="font-weight:700;font-size:11.5px">${escHtml(s.name)} <span class="tag">${s.category}</span></div>
            <div style="font-size:11px;color:var(--text-dim)">${escHtml(s.effect)} · ${s.quality}% Q</div>
          </div>
          <span style="font-family:var(--font-mono);font-weight:700;color:var(--amber)">x${s.qty}</span>
        </div>
      `,
        )
        .join('')}
    </div>
  `;
}

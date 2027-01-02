import type { ElementType, GearItem, Rarity } from '../types';
import { ELEMENT_LABELS, MANUFACTURERS, RARITY_LABELS, SLOT_LABELS } from '../data/catalog';
import { renderModularWeaponSvg } from '../data/procedural';
import { GLITCH_BEHAVIORS } from '../data/weaponVariations';
import { gearArt, icon } from './icons';

export function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return Math.floor(n).toLocaleString();
}

export function fmtNumTap(n: number, suffix = ''): string {
  const short = fmtNum(n);
  if (Math.abs(n) >= 10_000) {
    const exact = `${Math.floor(n).toLocaleString()}${suffix}`;
    return `<span class="num-tap" data-exact-num="${escHtml(exact)}" title="Exact: ${escHtml(exact)}">${short}${suffix}</span>`;
  }
  return `${short}${suffix}`;
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return `${h}h ${rm}m`;
  }
  return m > 0 ? `${m}m ${rem.toString().padStart(2, '0')}s` : `${rem}s`;
}

export function fmtTimestamp(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function escHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function handleLink(rawHandle: string, extraStyle = ''): string {
  const h = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  return `<span class="handle-link" data-open-profile="${escHtml(h)}" style="${extraStyle}">${escHtml(h)}</span>`;
}

export function rarityClass(r: Rarity): string {
  return `r-${r}`;
}

export function rarityBorderClass(r: Rarity): string {
  return `bl-${r}`;
}

const RARITY_SHORT: Record<Rarity, string> = {
  common: 'C',
  uncommon: 'U',
  rare: 'R',
  epic: 'E',
  legendary: 'L',
};

export function rarityBadge(r: Rarity): string {
  return `<span class="cb-badge ${rarityClass(r)}" title="${RARITY_LABELS[r]}">${RARITY_SHORT[r]}</span>`;
}

/** Deterministic 7-day price history sparkline SVG + trend pct. */
export function renderPriceSparkline(seedStr: string, medianCr: number): { svg: string; trendPct: number; points: number[] } {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const points: number[] = [];
  for (let d = 0; d < 7; d++) {
    hash = Math.imul(hash ^ (d + 7), 16777619);
    const jitter = ((hash >>> 0) % 29) - 14; // -14%..+14%
    points.push(Math.max(20, Math.round(medianCr * (1 + jitter / 100))));
  }
  const min = Math.min(...points);
  const max = Math.max(...points, min + 1);
  const w = 54;
  const h = 16;
  const coords = points
    .map((v, i) => {
      const x = Math.round((i / 6) * (w - 4) + 2);
      const y = Math.round(h - 2 - ((v - min) / (max - min)) * (h - 4));
      return `${x},${y}`;
    })
    .join(' ');
  const trendPct = Math.round(((points[6] - points[0]) / Math.max(1, points[0])) * 100);
  const stroke = trendPct >= 0 ? '#5fd95f' : '#ff5566';
  const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="vertical-align:middle"><polyline fill="none" stroke="${stroke}" stroke-width="1.5" points="${coords}"/></svg>`;
  return { svg, trendPct, points };
}

export function elementColor(el: ElementType): string {
  switch (el) {
    case 'fire': return 'var(--el-fire)';
    case 'shock': return 'var(--el-shock)';
    case 'corrosive': return 'var(--el-corrosive)';
    case 'cryo': return 'var(--el-cryo)';
    case 'void': return 'var(--el-void)';
    default: return 'var(--el-kinetic)';
  }
}

export function elementPill(el: ElementType): string {
  return `<span class="tag" style="color:${elementColor(el)};border-color:${elementColor(el)}44">${ELEMENT_LABELS[el]}</span>`;
}

export function deltaSpan(diff: number, suffix = ''): string {
  if (diff === 0) return `<span style="color:var(--text-muted)">0${suffix}</span>`;
  const pos = diff > 0;
  return `<span style="color:${pos ? 'var(--green)' : 'var(--red)'}">${pos ? '+' : ''}${diff}${suffix}</span>`;
}

/** Computes all-kind stat deltas between candidate item and baseline item. */
export function renderAllKindDeltaLines(cand: GearItem, base?: GearItem): string {
  if (!base) return '';
  const parts: string[] = [];
  parts.push(`PWR ${deltaSpan(cand.stats.power - base.stats.power)}`);

  if (cand.slot === 'shield' || base.slot === 'shield') {
    if (cand.stats.shieldCap || base.stats.shieldCap) {
      parts.push(`SH ${deltaSpan((cand.stats.shieldCap ?? 0) - (base.stats.shieldCap ?? 0))}`);
    }
    if (cand.stats.mitigationPct || base.stats.mitigationPct) {
      parts.push(`MIT ${deltaSpan((cand.stats.mitigationPct ?? 0) - (base.stats.mitigationPct ?? 0), '%')}`);
    }
    if (cand.stats.rechargeRate || base.stats.rechargeRate) {
      parts.push(`REC ${deltaSpan((cand.stats.rechargeRate ?? 0) - (base.stats.rechargeRate ?? 0))}`);
    }
  } else if (cand.slot === 'ordnance' || base.slot === 'ordnance') {
    parts.push(`PAY ${deltaSpan((cand.stats.damage ?? 0) - (base.stats.damage ?? 0))}`);
    parts.push(`STAT ${deltaSpan((cand.stats.statusChance ?? 0) - (base.stats.statusChance ?? 0), '%')}`);
  } else if (cand.slot === 'classMod' || base.slot === 'classMod') {
    parts.push(`SKL ${deltaSpan((cand.stats.skillPower ?? 0) - (base.stats.skillPower ?? 0))}`);
    const candBoost = Object.values(cand.classModBoosts ?? {}).reduce((a, b) => a + b, 0);
    const baseBoost = Object.values(base.classModBoosts ?? {}).reduce((a, b) => a + b, 0);
    parts.push(`NODES ${deltaSpan(candBoost - baseBoost)}`);
  } else if (cand.slot === 'relic' || base.slot === 'relic') {
    parts.push(`LUCK ${deltaSpan((cand.stats.lootLuck ?? 0) - (base.stats.lootLuck ?? 0), '%')}`);
    parts.push(`AFX ${deltaSpan(cand.affixes.length - base.affixes.length)}`);
  } else {
    parts.push(`DMG ${deltaSpan((cand.stats.damage ?? 0) - (base.stats.damage ?? 0))}`);
    parts.push(`CRIT ${deltaSpan((cand.stats.critChance ?? 0) - (base.stats.critChance ?? 0), '%')}`);
  }
  return parts.join(' · ');
}

export function renderCompactItemRow(
  item: GearItem,
  opts?: {
    equipped?: boolean;
    selected?: boolean;
    deltaPower?: number;
    compareAgainst?: GearItem;
    actionAttr?: string;
    rightExtra?: string;
    showInlineControls?: boolean;
    bagRow?: boolean;
  },
): string {
  const maker = MANUFACTURERS[item.manufacturer]?.name.split(' ')[0] ?? item.manufacturer;
  const deltaHtml =
    opts?.compareAgainst
      ? `<div style="font-size:9.5px">${renderAllKindDeltaLines(item, opts.compareAgainst)}</div>`
      : typeof opts?.deltaPower === 'number'
        ? `<div>${deltaSpan(opts.deltaPower, ' PWR')}</div>`
        : '';

  const inlineCtrls = opts?.showInlineControls
    ? `
      <div class="row" style="gap:3px;margin-left:3px">
        <button class="icon-btn" style="width:22px;height:22px" data-lock-item="${item.id}" title="${item.locked ? 'Unlock' : 'Lock'}">
          ${icon(item.locked ? 'lock' : 'unlock', 11, item.locked ? 'var(--amber)' : 'var(--text-muted)')}
        </button>
        <button class="icon-btn" style="width:22px;height:22px;border-color:${item.junk ? 'var(--red)' : 'var(--border)'}" data-junk-item="${item.id}" title="${item.junk ? 'Unmark Junk' : 'Tag Junk'}">
          ${icon('trash', 11, item.junk ? 'var(--red)' : 'var(--text-muted)')}
        </button>
        <button class="icon-btn" style="width:22px;height:22px" data-quick-compare="${item.id}" title="Compare">
          ${icon('compare', 11, 'var(--cyan)')}
        </button>
      </div>
    `
    : '';

  const hiRollTag = item.rollQuality >= 85 ? `<span class="tag ${item.rollQuality >= 95 ? 'amber' : 'cyan'}" style="font-size:8px;padding:0 3px">${item.rollQuality}%</span>` : '';
  const glitchTag = item.glitchForged
    ? (() => {
        const gb = item.glitchBehavior ? GLITCH_BEHAVIORS[item.glitchBehavior] : null;
        return `<span class="tag cyan" style="margin-left:3px;font-size:8px;padding:0 3px;${gb ? `color:${gb.color};border-color:${gb.color}66` : ''}">GLITCH${gb ? `·${gb.shortTag}` : ''}</span>`;
      })()
    : '';
  const quirkPill = item.quirk
    ? `<span class="tag" style="font-size:8px;padding:0 3px;color:var(--r-epic);border-color:rgba(240,125,242,0.45)" title="${escHtml(item.quirk.name + ': ' + item.quirk.desc)}">✦ ${escHtml(item.quirk.shortLabel)}</span>`
    : '';
  const isWeapon = item.slot === 'primary' || item.slot === 'secondary' || item.slot === 'heavy';
  const artHtml = isWeapon
    ? renderModularWeaponSvg(item, 44, 28)
    : gearArt(item.slot, item.element, item.rarity, 28, item.shieldBehavior, item.manufacturer, 44);

  return `
    <div class="item-row ${rarityBorderClass(item.rarity)} ${opts?.selected ? 'selected' : ''}" data-swipe-item="${item.id}" ${opts?.actionAttr ?? `data-inspect="${item.id}"`}>
      ${artHtml}
      <div class="item-info">
        <div class="item-name ${rarityClass(item.rarity)}">
          ${rarityBadge(item.rarity)}
          ${item.locked ? icon('lock', 10, 'var(--amber)') + ' ' : ''}${escHtml(item.name)}
          ${opts?.equipped ? '<span class="tag green" style="margin-left:4px">EQP</span>' : ''}
          ${glitchTag}
          ${item.junk ? '<span class="tag red" style="margin-left:3px">JUNK</span>' : ''}
          ${hiRollTag}
        </div>
        <div class="item-sub">
          ${opts?.bagRow ? `<strong class="item-metric">${item.stats.damage ? fmtNum(item.stats.damage) + ' DMG' : item.stats.shieldCap ? fmtNum(item.stats.shieldCap) + ' SH' : item.stats.armor ? fmtNum(item.stats.armor) + ' ARM' : item.affixes.length + ' affixes'}</strong>` : ''}
          <span>Lv.${item.level} ${item.weaponType ?? SLOT_LABELS[item.slot]}</span>
          <span>${maker}</span>
          ${elementPill(item.element)}
          ${item.secondaryElement ? elementPill(item.secondaryElement) : ''}
          ${quirkPill}
          <span>${RARITY_LABELS[item.rarity]}</span>
        </div>
      </div>
      <div class="item-stat">
        <div class="${rarityClass(item.rarity)}">${item.stats.power} PWR</div>
        ${deltaHtml}
        ${opts?.rightExtra ?? `<div style="font-size:9.5px;color:var(--text-muted)">${fmtNum(item.valueCr)} Cr</div>`}
      </div>
      ${inlineCtrls}
    </div>
  `;
}

// Two-tap confirmation manager for destructive or high-value actions
class TwoTapConfirm {
  private armedKey: string | null = null;
  private timer: number | null = null;

  public isArmed(key: string): boolean {
    return this.armedKey === key;
  }

  public tap(key: string, onConfirmed: () => void, onArmChange: () => void): void {
    if (this.armedKey === key) {
      this.clear();
      onConfirmed();
      return;
    }
    this.clear();
    this.armedKey = key;
    this.timer = window.setTimeout(() => {
      this.armedKey = null;
      onArmChange();
    }, 3500);
    onArmChange();
  }

  public clear(): void {
    this.armedKey = null;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

export const confirmGate = new TwoTapConfirm();

export function showToast(text: string, tone: 'amber' | 'green' | 'red' | 'cyan' = 'amber'): void {
  const host = document.getElementById('toast-host');
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = text;
  host.appendChild(el);
  while (host.children.length > 3) {
    host.removeChild(host.firstChild!);
  }
  window.setTimeout(() => {
    el.remove();
  }, 2600);
}

export function showActionToast(opts: {
  id?: string;
  text: string;
  subtext?: string;
  tone?: 'amber' | 'green' | 'red' | 'cyan';
  actionLabel: string;
  onAction: () => void;
  durationMs?: number;
}): void {
  const host = document.getElementById('toast-host');
  if (!host) return;
  if (opts.id) {
    host.querySelector(`[data-action-toast-id="${opts.id}"]`)?.remove();
  }
  const el = document.createElement('div');
  el.className = `toast toast-action ${opts.tone ?? 'green'}`;
  if (opts.id) el.dataset.actionToastId = opts.id;
  el.innerHTML = `
    <div style="flex:1;min-width:0">
      <div style="font-size:11px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(opts.text)}</div>
      ${opts.subtext ? `<div style="font-size:9.5px;color:var(--green);font-family:var(--font-mono)">${escHtml(opts.subtext)}</div>` : ''}
    </div>
    <button type="button" class="btn btn-xs btn-green" data-toast-action-btn="1">${escHtml(opts.actionLabel)}</button>
    <button type="button" class="btn btn-xs" data-toast-dismiss-btn="1" style="padding:2px 5px" aria-label="Dismiss">${icon('close', 12)}</button>
  `;
  const timer = window.setTimeout(() => {
    el.remove();
  }, opts.durationMs ?? 10000);

  el.querySelector('[data-toast-action-btn]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    window.clearTimeout(timer);
    el.remove();
    opts.onAction();
  });
  el.querySelector('[data-toast-dismiss-btn]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    window.clearTimeout(timer);
    el.remove();
  });

  host.appendChild(el);
  while (host.children.length > 3) {
    host.removeChild(host.firstChild!);
  }
}

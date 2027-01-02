import { isLiveBackendMode } from '../data/featureFlags';
import type { PublicProfileSnapshot } from '../api/service';
import type {
  ActivityLogEntry,
  ArenaDuelResult,
  CommendationKind,
  ComputedStats,
  GameState,
  GearItem,
  GearSlot,
} from '../types';
import {
  GEAR_SLOTS,
  GUIDED_MILESTONES,
  MANUFACTURERS,
  PROOF_CATALOG,
  RARITY_LABELS,
  RESEARCH_COURSES,
  SLOT_LABELS,
  calcSkillPointsSpent,
  getFinishTier,
  getHunterSkillPointPool,
} from '../data/catalog';
import {
  MANUFACTURER_GIMMICKS,
  renderModularWeaponSvg,
  WEAPON_PART_SLOT_LABELS,
} from '../data/procedural';
import { getRichProfile } from '../data/social';
import {
  deltaSpan,
  elementPill,
  escHtml,
  fmtNum,
  fmtTime,
  fmtTimestamp,
  handleLink,
  rarityBadge,
  rarityBorderClass,
  rarityClass,
} from './components';
import { gearArt, icon, proofArt } from './icons';

export function renderRichProfileModal(
  handle: string,
  state: GameState,
  stats: ComputedStats,
  liveProfile?: PublicProfileSnapshot | null,
  loading?: boolean,
): { title: string; body: string; foot?: string } {
  if (isLiveBackendMode()) {
    const displayHandle = liveProfile?.username ? `@${liveProfile.username}` : handle;
    if (loading) {
      return {
        title: `Hunter Profile · ${displayHandle}`,
        body: `<div class="panel-hi" style="text-align:center;padding:16px;font-size:11px;color:var(--text-dim)">Loading live Hunter Profile from Chef...</div>`,
      };
    }
    if (!liveProfile) {
      return {
        title: `Hunter Profile · ${displayHandle}`,
        body: `<div class="panel-hi" style="text-align:center;padding:14px;font-size:11px;color:var(--text-dim)">Public profile data is not available for ${escHtml(displayHandle)}.</div>`,
      };
    }
    const pinnedSet = new Set(liveProfile.showcase.pinnedItemIds);
    return {
      title: `Hunter Profile · ${displayHandle}`,
      body: `
        <div class="panel-hi stack" style="gap:6px;border-color:var(--cyan)">
          <div class="row-between">
            <strong style="font-size:14px;color:var(--amber)">${escHtml(displayHandle)}</strong>
            <span class="tag cyan">Lv.${liveProfile.level}</span>
          </div>
          <div class="grid-3" style="gap:4px">
            <div class="stat-cell"><div class="k">Kills</div><div class="v">${fmtNum(liveProfile.totalKills)}</div></div>
            <div class="stat-cell"><div class="k">Boss Tier</div><div class="v">#${liveProfile.highestBossTier}</div></div>
            <div class="stat-cell"><div class="k">Endless</div><div class="v">D-${liveProfile.showcase.bestEndlessDepth}</div></div>
            <div class="stat-cell"><div class="k">Proofs</div><div class="v">${liveProfile.showcase.collectionsDiscovered}/81</div></div>
            <div class="stat-cell"><div class="k">Cache Rk</div><div class="v">${liveProfile.showcase.cacheRankTotalRanks}</div></div>
            <div class="stat-cell"><div class="k">Legendaries</div><div class="v">${fmtNum(liveProfile.legendaryItems)}</div></div>
          </div>
        </div>
        <div class="panel stack" style="gap:4px">
          <div class="row-between">
            <span class="section-title" style="color:var(--cyan)">Trophy Shelf (${liveProfile.showcase.topWeapons.length})</span>
            <span class="tag" style="font-size:8.5px">Pinned: ${liveProfile.showcase.pinnedItemIds.length}/3</span>
          </div>
          ${
            liveProfile.showcase.topWeapons.length === 0
              ? '<div style="font-size:10.5px;color:var(--text-muted)">No showcase weapons yet.</div>'
              : liveProfile.showcase.topWeapons
                  .map(
                    (w) => `
                  <div class="row-between" style="padding:4px 6px;background:var(--panel-lo);border:1px solid ${pinnedSet.has(w.id) ? 'var(--cyan)' : 'var(--border)'};border-radius:3px;gap:6px">
                    <div style="min-width:0;flex:1">
                      <div class="${rarityClass(w.rarity)}" style="font-size:11px;font-weight:700">${pinnedSet.has(w.id) ? '★ ' : ''}${escHtml(w.name)}</div>
                      <div style="font-size:9.5px;color:var(--text-dim)">Lv.${w.level} · ${w.stats.power} PWR · ${w.element.toUpperCase()}</div>
                    </div>
                    ${rarityBadge(w.rarity)}
                  </div>
                `,
                  )
                  .join('')
          }
        </div>
      `,
    };
  }
  const p = getRichProfile(
    handle,
    state,
    stats.dps,
    stats.maxHp,
    stats.maxShield,
    stats.power,
    stats.critChance,
    stats.mitigationPct,
  );
  const isFollowed = state.social.followedHandles.includes(p.handle);
  const isRival = state.social.rivalHandles.includes(p.handle);
  const given = state.social.commendationsGiven[p.handle] ?? [];
  const maker = MANUFACTURERS[p.allegiance];
  const gimmick = MANUFACTURER_GIMMICKS[p.allegiance];

  const myEhp = stats.maxHp + stats.maxShield;
  const oppEhp = p.maxHp + p.maxShield;
  const dpsDiff = stats.dps - p.dps;
  const ehpDiff = myEhp - oppEhp;

  const commBtn = (kind: CommendationKind, label: string) => {
    const sent = given.includes(kind);
    return `
      <button class="btn btn-xs ${sent ? 'btn-green' : ''}" data-commend-handle="${escHtml(p.handle)}:${kind}" ${p.isSelf || sent ? 'disabled' : ''}>
        ${sent ? '✓ ' : ''}${label} (${p.commendations[kind]})
      </button>
    `;
  };

  return {
    title: `Hunter Profile · ${p.handle}`,
    body: `
      <div class="panel-hi stack" style="gap:5px;border-color:${gimmick.accentHex}">
        <div class="row" style="gap:8px">
          <img class="hunter-thumb" src="${p.spritePath}" alt="${escHtml(p.hunterName)}" style="width:54px;height:54px;border-color:${gimmick.accentHex}" />
          <div style="flex:1;min-width:0">
            <div class="row-between">
              <strong style="font-size:14px;color:var(--amber)">${escHtml(p.handle)}</strong>
              <span class="tag green" style="font-size:8.5px">● ${escHtml(p.liveStatus)}</span>
            </div>
            <div style="font-size:11px;color:var(--text)">${escHtml(p.callsign)} · <span style="color:var(--text-dim)">Lv.${p.level} ${escHtml(p.archetype)}</span></div>
            <div class="row wrap" style="gap:3px;margin-top:2px">
              <span class="tag" style="color:${gimmick.accentHex};border-color:${gimmick.accentHex}55">⚑ ${escHtml(maker.name)}</span>
              <span class="tag amber">★ ${p.merchantRating} ${escHtml(p.merchantTier)}</span>
              ${p.serviceBadge ? `<span class="tag cyan">${escHtml(p.serviceBadge)}</span>` : ''}
            </div>
          </div>
        </div>

        ${
          !p.isSelf
            ? `
          <div class="row" style="gap:4px">
            <button class="btn btn-xs ${isFollowed ? 'btn-cyan' : ''}" data-toggle-follow="${escHtml(p.handle)}" style="flex:1">
              ${isFollowed ? '✓ Following' : '+ Follow'}
            </button>
            <button class="btn btn-xs ${isRival ? 'btn-danger' : ''}" data-toggle-rival="${escHtml(p.handle)}" style="flex:1">
              ${isRival ? '⚔ Rival Marked' : '⚔ Mark Rival'}
            </button>
          </div>
        `
            : `
          <div class="row" style="gap:4px">
            <input class="inp" id="callsign-inp" value="${escHtml(state.social.callsign)}" placeholder="Custom callsign/title..." style="padding:3px 6px;font-size:11px" />
            <button class="btn btn-xs btn-primary" data-save-callsign="1">Set Title</button>
          </div>
        `
        }

        <div class="row wrap" style="gap:3px">
          ${commBtn('clean_build', 'Clean Build')}
          ${commBtn('fair_trader', 'Fair Trader')}
          ${commBtn('clutch_carry', 'Clutch Carry')}
        </div>
      </div>

      ${
        !p.isSelf
          ? (() => {
              const lvlDiff = state.account.level - p.level;
              const endDiff = state.lifetime.bestEndlessDepth - p.bestEndlessDepth;
              const prfDiff = state.collections.length - p.proofCount;
              const fmtDelta = (d: number) =>
                `<strong style="color:${d >= 0 ? 'var(--green)' : 'var(--red)'};font-family:var(--font-mono)">${d >= 0 ? `▲ +${fmtNum(d)}` : `▼ ${fmtNum(d)}`}</strong>`;
              return `
                <div class="panel-hi stack" style="border-color:var(--cyan);gap:4px">
                  <div class="row-between">
                    <span class="section-title" style="color:var(--cyan)">Compare With Me · You vs ${escHtml(p.handle)}</span>
                    <span class="tag ${dpsDiff >= 0 ? 'green' : 'amber'}" style="font-size:8.5px">${dpsDiff >= 0 ? 'You Lead DPS' : 'Rival Leads DPS'}</span>
                  </div>
                  <div class="grid-3" style="gap:3px;font-size:10px">
                    <div class="stat-cell"><div class="k">Level</div><div class="v" style="font-size:10.5px">${fmtDelta(lvlDiff)}</div></div>
                    <div class="stat-cell"><div class="k">Eff. DPS</div><div class="v" style="font-size:10.5px">${fmtDelta(dpsDiff)}</div></div>
                    <div class="stat-cell"><div class="k">EHP Pool</div><div class="v" style="font-size:10.5px">${fmtDelta(ehpDiff)}</div></div>
                    <div class="stat-cell"><div class="k">Endless</div><div class="v" style="font-size:10.5px">${fmtDelta(endDiff)}</div></div>
                    <div class="stat-cell"><div class="k">Proofs</div><div class="v" style="font-size:10.5px">${fmtDelta(prfDiff)}</div></div>
                    <div class="stat-cell"><div class="k">Power</div><div class="v" style="font-size:10.5px">${fmtDelta(stats.power - p.power)}</div></div>
                  </div>
                </div>
              `;
            })()
          : ''
      }

      <div class="panel stack" style="gap:4px">
        <div class="row-between">
          <span class="section-title">Interactive Build Card</span>
          <span class="tag cyan">${escHtml(p.treeName)}</span>
        </div>
        <div style="font-size:10.5px;color:var(--text-dim)">
          Hunter: <strong style="color:var(--text)">${escHtml(p.hunterName)}</strong> · Action: <strong style="color:var(--cyan)">${escHtml(p.actionSkillName)}</strong>
        </div>
        <div style="font-size:10.5px;color:var(--r-legendary)">
          Keystone: <strong>${escHtml(p.keystoneName)}</strong> · Best Endless: <strong>D-${p.bestEndlessDepth}</strong> · Trade Vol: <strong>${fmtNum(p.tradeVolumeCr)} Cr</strong>
        </div>
        <div class="grid-4">
          <div class="stat-cell"><div class="k">PWR</div><div class="v" style="color:var(--amber)">${fmtNum(p.power)}</div></div>
          <div class="stat-cell"><div class="k">DPS</div><div class="v">${fmtNum(p.dps)}</div></div>
          <div class="stat-cell"><div class="k">HP+SH</div><div class="v" style="color:var(--cyan)">${fmtNum(oppEhp)}</div></div>
          <div class="stat-cell"><div class="k">Crit/Mit</div><div class="v">${p.critChance}%/${p.mitigationPct}%</div></div>
        </div>
      </div>

      <div class="panel stack" style="gap:4px">
        <div class="row-between">
          <span class="section-title">7-Slot Loadout Showcase (Tap to Inspect Parts)</span>
          <span style="font-size:9.5px;color:var(--text-muted)">${p.proofCount}/81 Proofs</span>
        </div>
        <div class="stack" style="gap:3px">
          ${GEAR_SLOTS.map((slot: GearSlot) => {
            const it = p.loadout[slot];
            const isWep = slot === 'primary' || slot === 'secondary' || slot === 'heavy';
            const art = isWep ? renderModularWeaponSvg(it, 34, 22) : gearArt(slot, it.element, it.rarity, 24);
            return `
              <div class="item-row ${rarityBorderClass(it.rarity)}" data-inspect-ext="${escHtml(p.handle)}:${slot}">
                ${art}
                <div class="item-info">
                  <div class="item-name ${rarityClass(it.rarity)}">
                    ${rarityBadge(it.rarity)} ${escHtml(it.name)}
                    ${it.glitchForged ? '<span class="tag cyan" style="font-size:7.5px;padding:0 3px">GLITCH</span>' : ''}
                  </div>
                  <div class="item-sub">
                    <span>${SLOT_LABELS[slot]}</span>
                    <span>${MANUFACTURERS[it.manufacturer].name.split(' ')[0]}</span>
                    ${elementPill(it.element)}
                    <span>${it.rollQuality}% Q</span>
                  </div>
                </div>
                <div class="item-stat">
                  <div class="${rarityClass(it.rarity)}">${it.stats.power} PWR</div>
                  <div style="font-size:9px;color:var(--cyan)">Parts →</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="panel stack" style="gap:4px">
        <div class="section-title">3-Slot Trophy Shelf</div>
        <div class="grid-3">
          ${p.trophies
            .slice(0, 3)
            .map((idx) => {
              const pr = PROOF_CATALOG[idx];
              return `<div class="panel-hi" style="text-align:center;font-size:9.5px;padding:5px">${proofArt(pr?.category ?? 'Weapons', true, 15)}<div style="margin-top:2px">${escHtml(pr?.name ?? `#${idx + 1}`)}</div></div>`;
            })
            .join('')}
        </div>
      </div>

      <div class="panel stack" style="gap:3px">
        <div class="section-title">Career Highlights Timeline</div>
        ${p.highlights
          .map(
            (hl) => `
          <div class="row-between" style="font-size:10.5px;padding:2px 0;border-bottom:1px solid var(--border)">
            <span style="color:var(--text-dim)">• ${escHtml(hl.text)}</span>
            <span class="tag" style="font-size:8.5px">${escHtml(hl.date)}</span>
          </div>
        `,
          )
          .join('')}
      </div>
    `,
    foot: p.isSelf
      ? `<div class="row-between" style="width:100%;font-size:10.5px"><span>Arena Record: <strong style="color:var(--green)">${state.social.duelRecord.wins}W</strong> - <strong style="color:var(--red)">${state.social.duelRecord.losses}L</strong></span><button class="btn btn-xs btn-cyan" data-open-modal="shareBuild">Export Build Card</button></div>`
      : `
      <div class="stack" style="width:100%;gap:4px">
        <div class="row-between" style="font-size:10px;background:var(--bg-base);border:1px solid var(--border);padding:3px 6px;border-radius:3px">
          <span><strong>Compare With Me:</strong> DPS ${deltaSpan(dpsDiff)} · EHP ${deltaSpan(ehpDiff)}</span>
          <span style="color:var(--text-muted)">${state.social.duelRecord.wins}W-${state.social.duelRecord.losses}L</span>
        </div>
        <button class="btn btn-primary btn-sm" style="width:100%" data-start-duel="${escHtml(p.handle)}">
          ⚔ Arena Duel (30s Sim · Zero Item Loss · +Pot)
        </button>
      </div>
    `,
  };
}

export function renderExternalItemModal(
  handle: string,
  slot: GearSlot,
  state: GameState,
  stats: ComputedStats,
): { title: string; body: string; foot: string } {
  const p = getRichProfile(
    handle,
    state,
    stats.dps,
    stats.maxHp,
    stats.maxShield,
    stats.power,
    stats.critChance,
    stats.mitigationPct,
  );
  const item: GearItem = p.loadout[slot];
  const maker = MANUFACTURERS[item.manufacturer];
  const gimmick = MANUFACTURER_GIMMICKS[item.manufacturer];
  const isWeapon = slot === 'primary' || slot === 'secondary' || slot === 'heavy';
  const art = isWeapon ? renderModularWeaponSvg(item, 68, 44) : gearArt(slot, item.element, item.rarity, 38);
  const finish = getFinishTier(item.rollQuality);

  return {
    title: `${p.handle}'s ${SLOT_LABELS[slot]}`,
    body: `
      <div class="panel-hi row inspect-head bl-${item.rarity}" style="gap:8px">
        ${art}
        <div class="stack" style="gap:3px;flex:1;min-width:0">
          <div class="${rarityClass(item.rarity)}" style="font-size:14px;font-weight:700">${rarityBadge(item.rarity)} ${escHtml(item.name)}</div>
          <div class="row wrap">
            <span class="tag">Lv.${item.level}</span>
            <span class="tag">${escHtml(maker.name)}</span>
            ${elementPill(item.element)}
            ${item.secondaryElement ? elementPill(item.secondaryElement) : ''}
            ${item.glitchForged ? `<span class="tag cyan">GLITCH${item.glitchBehavior ? `·${item.glitchBehavior.replace('_', ' ').toUpperCase()}` : '-FORGED'}</span>` : ''}
            <span class="tag amber">${finish} (${item.rollQuality}%)</span>
          </div>
        </div>
      </div>
      ${item.quirk ? `<div style="font-size:10.5px;color:var(--r-epic);padding:4px 6px;background:rgba(240,125,242,0.08);border:1px solid rgba(240,125,242,0.35);border-radius:3px"><strong>✦ Quirk · ${escHtml(item.quirk.name)}:</strong> ${escHtml(item.quirk.desc)}</div>` : ''}
      ${item.legendaryEffect ? `<div style="font-size:10.5px;color:var(--r-legendary);padding:4px 6px;background:rgba(255,210,31,0.08);border:1px solid rgba(255,210,31,0.3);border-radius:3px">${escHtml(item.legendaryEffect)}</div>` : ''}
      <div class="grid-3 inspect-stats">
        <div class="stat-cell"><div class="k">Power</div><div class="v">${item.stats.power}</div></div>
        ${item.stats.damage ? `<div class="stat-cell"><div class="k">Damage</div><div class="v">${item.stats.damage}</div></div>` : ''}
        ${item.stats.fireRate ? `<div class="stat-cell"><div class="k">Fire Rate</div><div class="v">${item.stats.fireRate}/s</div></div>` : ''}
        ${item.stats.critChance ? `<div class="stat-cell"><div class="k">Crit</div><div class="v">${item.stats.critChance}%</div></div>` : ''}
        ${item.stats.shieldCap ? `<div class="stat-cell"><div class="k">Shield</div><div class="v">${item.stats.shieldCap}</div></div>` : ''}
        ${item.stats.mitigationPct ? `<div class="stat-cell"><div class="k">Mitigation</div><div class="v">${item.stats.mitigationPct}%</div></div>` : ''}
      </div>
      ${
        item.weaponParts && item.weaponParts.length > 0
          ? `
        <div class="panel stack" style="gap:3px">
          <div class="row-between">
            <span class="section-title" style="color:${gimmick.accentHex}">Procedural Weapon Parts</span>
            <span class="tag" style="color:${gimmick.accentHex}">${escHtml(gimmick.name)}</span>
          </div>
          ${item.weaponParts
            .map(
              (wp) => `
            <div class="row-between" style="font-size:9.5px;padding:2px 5px;background:var(--panel-lo);border:1px solid var(--border);border-radius:3px">
              <span><strong style="color:var(--text-muted)">${WEAPON_PART_SLOT_LABELS[wp.slot]}:</strong> ${escHtml(MANUFACTURERS[wp.manufacturer].name)} ${escHtml(wp.name)}</span>
              <span style="font-family:var(--font-mono);color:var(--cyan)">${escHtml(wp.statSummary)}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      `
          : ''
      }
    `,
    foot: `
      <div class="row-between" style="width:100%">
        <button class="btn btn-xs btn-cyan" data-find-on-market="${escHtml(item.weaponType ?? SLOT_LABELS[slot])}">Find Similar on Market →</button>
        <button class="btn btn-xs" data-toggle-watchlist="${escHtml(item.name)}">★ Watch Item</button>
      </div>
    `,
  };
}

export function renderArenaDuelModal(result: ArenaDuelResult, state: GameState): { title: string; body: string; foot: string } {
  return {
    title: `Arena Duel · ${result.won ? 'VICTORY' : 'DEFEAT'}`,
    body: `
      <div class="panel-hi stack" style="border-color:${result.won ? 'var(--green)' : 'var(--red)'};gap:5px;text-align:center">
        <div style="font-size:15px;font-weight:700;color:${result.won ? 'var(--green)' : 'var(--red)'}">
          ${result.won ? '🏆 VICTORY OVER ' : '💀 DEFEATED BY '}${escHtml(result.opponentHandle)}
        </div>
        <div style="font-size:11px;color:var(--text-dim)">
          Simulated 30s Async Arena (${result.rounds * 3}s · Zero Item Loss) · Credit Pot: <strong style="color:var(--amber)">+${fmtNum(result.creditPot)} Cr</strong>
        </div>
        <div class="grid-2">
          <div class="stat-cell"><div class="k">Your EHP Left</div><div class="v" style="color:var(--green)">${fmtNum(result.playerHpLeft)}</div></div>
          <div class="stat-cell"><div class="k">${escHtml(result.opponentHandle)} EHP</div><div class="v" style="color:var(--red)">${fmtNum(result.opponentHpLeft)}</div></div>
        </div>
        <div style="font-size:10px;color:var(--cyan)">Season Record: ${state.social.duelRecord.wins}W - ${state.social.duelRecord.losses}L</div>
      </div>
      <div class="panel stack" style="gap:2px;max-height:220px;overflow-y:auto">
        <div class="section-title">Combat Replay Log (1s Attack Ticks)</div>
        ${result.log.map((line) => `<div style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-dim);border-bottom:1px solid var(--border);padding:2px 0">${escHtml(line)}</div>`).join('')}
      </div>
    `,
    foot: `
      <div class="row-between" style="width:100%">
        <button class="btn btn-xs" data-open-profile="${escHtml(result.opponentHandle)}">Back to Profile</button>
        <button class="btn btn-xs btn-primary" data-start-duel="${escHtml(result.opponentHandle)}">⚔ Rematch</button>
      </div>
    `,
  };
}

export function renderNotificationsModal(
  state: GameState,
  stats?: ComputedStats,
  helpers?: {
    getCraftQueueEtaSec: () => number;
    getCraftRoamXpPerHr: () => number;
    getTickIntervalSec: () => number;
  },
): { title: string; body: string; foot: string } {
  const list = state.social.notifications;
  const unread = list.filter((n) => !n.read).length;

  // Tucked-away Home status telemetry
  const ticks = state.run.tickStreak ?? 0;
  const streakPct = Math.min(5, Math.floor(ticks / 5));

  const goal = state.run.pinnedGoal;
  let goalLabel: string;
  let goalEta: string;
  if (!goal || goal.kind === 'level') {
    if (state.account.level >= 100) {
      goalLabel = 'Lv.100 Maxed';
      goalEta = 'Prestige';
    } else {
      const remXp = Math.max(0, state.account.xpToNext - state.account.xp);
      const rate = Math.max(100, helpers?.getCraftRoamXpPerHr() ?? 600);
      goalLabel = `Lv.${state.account.level + 1}`;
      goalEta = fmtTime((remXp / rate) * 3600);
    }
  } else if (goal.kind === 'research') {
    const c = RESEARCH_COURSES.find((x) => x.id === state.research.activeCourseId);
    goalLabel = c ? c.name.split(' ')[0] : 'Research';
    goalEta = c ? fmtTime(Math.max(0, c.durationSec - state.research.elapsedSec)) : 'Idle';
  } else {
    const j = state.craft.jobs.find((x) => x.status !== 'ready');
    goalLabel = j ? j.name : 'Craft Bench';
    goalEta = j ? fmtTime(helpers?.getCraftQueueEtaSec() ?? 0) : 'Clear';
  }

  const totalBuffCount =
    state.activeBuffs.length +
    state.run.sectorBuffs.length +
    (state.run.autoRefillConsumables ? 1 : 0) +
    (state.run.autoRepeatBossEndless ? 1 : 0);
  const tickSec = helpers?.getTickIntervalSec() ?? 3;

  // Recommended next action inside Alerts
  const h = state.hunters[state.activeHunterId];
  const spentPts = calcSkillPointsSpent(h.id, h.skillRanks);
  const pool = getHunterSkillPointPool(state.account.level).total;
  const unspentPts = Math.max(0, pool - spentPts);
  const readyCraftCount = state.craft.jobs.filter((j) => j.status === 'ready').length;
  const readyDispatchCount = state.dispatch.filter((d) => d.status === 'ready').length;
  const claimableContracts = state.claimables.contracts.filter((c) => !c.claimed && c.progress >= c.target).length;
  const eqVeh = state.vehicles.find((v) => v.id === state.equippedVehicleId);

  let nextActionCard = '';
  if (!state.claimables.dailyClaimedToday) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--amber);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--amber);font-weight:700;letter-spacing:0.4px">RECOMMENDED</div>
          <div style="font-size:11.5px;font-weight:700">Claim Day ${state.claimables.dailyStreakDay} Daily Streak</div>
        </div>
        <button class="btn btn-xs btn-primary" data-open-modal="dailyStreak">Claim →</button>
      </div>
    `;
  } else if (eqVeh && eqVeh.maxFuel > 0 && eqVeh.fuel / eqVeh.maxFuel < 0.25) {
    const fuelStack = state.stacks.find((s) => s.id === 'stk_fuel');
    const hasFuel = Boolean(fuelStack && fuelStack.qty > 0);
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--red);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--red);font-weight:700;letter-spacing:0.4px">RIG FUEL LOW</div>
          <div style="font-size:11.5px;font-weight:700">${escHtml(eqVeh.name)} (${eqVeh.fuel}/${eqVeh.maxFuel}u)</div>
        </div>
        <button class="btn btn-xs btn-danger" ${hasFuel ? 'data-go-garage="1"' : 'data-go-market-sub="vendor"'}>${hasFuel ? 'Refuel →' : 'Buy Cells →'}</button>
      </div>
    `;
  } else if (unspentPts > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--amber);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--amber);font-weight:700;letter-spacing:0.4px">RECOMMENDED</div>
          <div style="font-size:11.5px;font-weight:700">${unspentPts} Unspent Skill Point${unspentPts > 1 ? 's' : ''}</div>
        </div>
        <button class="btn btn-xs btn-primary" data-go-hunter-sub="skills">Skills →</button>
      </div>
    `;
  } else if (readyCraftCount > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--green);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--green);font-weight:700;letter-spacing:0.4px">WORKSHOP READY</div>
          <div style="font-size:11.5px;font-weight:700">${readyCraftCount} Bench Craft${readyCraftCount > 1 ? 's' : ''} Complete</div>
        </div>
        <button class="btn btn-xs btn-green" data-claim-craft="1">Claim ✓</button>
      </div>
    `;
  } else if (readyDispatchCount > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--green);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--green);font-weight:700;letter-spacing:0.4px">DISPATCH READY</div>
          <div style="font-size:11.5px;font-weight:700">${readyDispatchCount} Mission Reward${readyDispatchCount > 1 ? 's' : ''} Ready</div>
        </div>
        <button class="btn btn-xs btn-green" data-open-modal="dispatch">Open →</button>
      </div>
    `;
  } else if (state.wallet.cacheKeys > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--cyan);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--cyan);font-weight:700;letter-spacing:0.4px">RECOMMENDED</div>
          <div style="font-size:11.5px;font-weight:700">Crack Cache (${state.wallet.cacheKeys} Key${state.wallet.cacheKeys > 1 ? 's' : ''})</div>
        </div>
        <button class="btn btn-xs btn-cyan" data-open-modal="crackCache">Open →</button>
      </div>
    `;
  } else if (claimableContracts > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--green);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--green);font-weight:700;letter-spacing:0.4px">CONTRACTS READY</div>
          <div style="font-size:11.5px;font-weight:700">${claimableContracts} Claimable Order${claimableContracts > 1 ? 's' : ''}</div>
        </div>
        <button class="btn btn-xs btn-green" data-open-modal="contracts">Claim →</button>
      </div>
    `;
  } else if (state.account.cacheTokens > 0) {
    nextActionCard = `
      <div class="panel-hi row-between" style="border-color:var(--cyan);gap:6px">
        <div style="min-width:0">
          <div style="font-size:10px;color:var(--cyan);font-weight:700;letter-spacing:0.4px">CACHE RANK</div>
          <div style="font-size:11.5px;font-weight:700">${state.account.cacheTokens} Unspent Cache Token${state.account.cacheTokens > 1 ? 's' : ''}</div>
        </div>
        <button class="btn btn-xs btn-cyan" data-go-hunter-sub="rank">Spend →</button>
      </div>
    `;
  }

  const reopenMilestonesRow =
    state.milestones.claimedIds.length < GUIDED_MILESTONES.length
      ? `
        <div class="panel-hi row-between" style="gap:6px">
          <span style="font-size:10.5px;color:var(--text-dim)">${icon('target', 11, 'var(--amber)')} Missions &amp; Milestones (${state.milestones.claimedIds.length}/${GUIDED_MILESTONES.length})</span>
          <button class="btn btn-xs btn-cyan" data-open-modal="milestones">Open →</button>
        </div>
      `
      : '';

  return {
    title: unread > 0 ? `Alerts & Status (${unread} Unread)` : 'Alerts & Status',
    body: `
      ${nextActionCard}
      <div class="panel stack" style="gap:5px">
        <div class="row-between">
          <span class="section-title">Run Status &amp; Telemetry</span>
          <button class="btn btn-xs" data-cycle-pinned-goal="1" title="Cycle Target between Level, Research & Craft">Cycle Target</button>
        </div>
        <div class="grid-2" style="gap:4px">
          <button class="stat-cell" data-info-pill="pinnedGoal" style="text-align:left;cursor:pointer">
            <div class="k">${icon('target', 10, 'var(--cyan)')} Target</div>
            <div class="v" style="font-size:11px;color:var(--cyan)">${escHtml(goalLabel)} · ${escHtml(goalEta)}</div>
          </button>
          <button class="stat-cell" data-info-pill="streak" style="text-align:left;cursor:pointer">
            <div class="k">${icon('flame', 10, streakPct > 0 ? 'var(--green)' : 'var(--text-muted)')} Tick Streak</div>
            <div class="v" style="font-size:11px;color:${streakPct > 0 ? 'var(--green)' : 'var(--text-dim)'}">+${streakPct}% (${ticks}t)</div>
          </button>
          <button class="stat-cell" data-info-pill="buffs" style="text-align:left;cursor:pointer">
            <div class="k">${icon('bolt', 10, totalBuffCount > 0 ? 'var(--green)' : 'var(--text-muted)')} Buffs &amp; Auto</div>
            <div class="v" style="font-size:11px;color:${totalBuffCount > 0 ? 'var(--green)' : 'var(--text-dim)'}">${totalBuffCount} Active</div>
          </button>
          <button class="stat-cell" data-info-pill="idleCue" style="text-align:left;cursor:pointer">
            <div class="k">${icon('clock', 10, 'var(--amber)')} Attack Tick</div>
            <div class="v" style="font-size:11px;color:var(--amber)">${tickSec}s combat tick</div>
          </button>
        </div>
        <div class="grid-3" style="gap:4px">
          <button class="btn btn-xs ${!state.claimables.dailyClaimedToday ? 'btn-primary' : ''}" data-open-modal="dailyStreak">
            Daily D${state.claimables.dailyStreakDay}${!state.claimables.dailyClaimedToday ? ' •' : ''}
          </button>
          <button class="btn btn-xs ${claimableContracts > 0 ? 'btn-green' : ''}" data-open-modal="contracts">
            Contracts${claimableContracts > 0 ? ` (${claimableContracts})` : ''}
          </button>
          <button class="btn btn-xs ${state.claimables.offlineRecap && state.claimables.offlineRecap.awayMinutes > 0 ? 'btn-cyan' : ''}" data-open-modal="offlineRecap">
            Recap${state.claimables.offlineRecap && state.claimables.offlineRecap.awayMinutes > 0 ? ` ${state.claimables.offlineRecap.awayMinutes}m` : ''}
          </button>
        </div>
        ${reopenMilestonesRow}
      </div>

      <div class="section-title" style="margin-top:2px">Relay Alerts (${unread} Unread)</div>
      ${
        list.length === 0
          ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">All quiet on the Scrapyard relay.</div>'
          : list
              .map(
                (n) => `
              <div class="panel-hi stack" style="gap:2px;border-color:${n.read ? 'var(--border)' : 'var(--amber)'}">
                <div class="row-between">
                  <strong style="font-size:11.5px;color:${n.read ? 'var(--text-dim)' : 'var(--amber)'}">${escHtml(n.title)}</strong>
                  <span style="font-size:9.5px;color:var(--text-muted)">${fmtTimestamp(n.ts)}</span>
                </div>
                <div style="font-size:10.5px;color:var(--text)">${escHtml(n.text)}</div>
                ${n.handle ? `<div style="font-size:10px">Hunter: ${handleLink(n.handle)}</div>` : ''}
              </div>
            `,
              )
              .join('')
      }
    `,
    foot: `<button class="btn btn-xs btn-cyan" style="width:100%" data-mark-notifs-read="1" ${unread === 0 ? 'disabled' : ''}>Mark All Read</button>`,
  };
}

export function renderCrewModal(state: GameState): { title: string; body: string; foot: string } {
  const crew = state.social.crew;
  const pings = ['GG!', 'Nice Drop!', 'Need Repair', 'Boss Up!'];
  return {
    title: `Salvage Crew · ${crew.name} (4/4)`,
    body: `
      <div class="panel-hi row-between" style="border-color:var(--green);background:rgba(95,217,95,0.08)">
        <div>
          <div style="font-weight:700;font-size:12px;color:var(--green)">+5% Crew Synergy Active</div>
          <div style="font-size:10px;color:var(--text-dim)">Shared Crew Log · Bonus Drop Luck & Credits across all 4 hunters</div>
        </div>
        <span class="tag green">4/4 SQUAD</span>
      </div>

      <div class="panel stack" style="gap:4px">
        <div class="section-title">Squad Roster (Tap Player to Inspect)</div>
        <div class="row-between" style="font-size:11px;padding:4px 6px;background:var(--panel-lo);border:1px solid var(--amber);border-radius:3px">
          <span><strong>@${escHtml(state.account.handle)}</strong> <span class="tag amber">YOU</span></span>
          <span style="color:var(--green);font-size:10px">● Online</span>
        </div>
        ${crew.members
          .map(
            (m) => `
          <div class="row-between" style="font-size:11px;padding:4px 6px;background:var(--panel-lo);border:1px solid var(--border);border-radius:3px">
            <div>
              ${handleLink(m.handle)} <span class="tag">${escHtml(m.role)}</span>
              <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(m.status)}</div>
            </div>
            <span style="font-size:9.5px;color:${m.online ? 'var(--green)' : 'var(--text-muted)'}">${m.online ? '● Online' : '○ Away'}</span>
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="panel stack" style="gap:4px">
        <div class="section-title">Crew Stash Loaner Rack (Zero Loss · Return Anytime)</div>
        ${crew.stash
          .map((s) => {
            const isWeapon = s.item.slot === 'primary' || s.item.slot === 'secondary' || s.item.slot === 'heavy';
            const art = isWeapon ? renderModularWeaponSvg(s.item, 32, 20) : gearArt(s.item.slot, s.item.element, s.item.rarity, 24);
            return `
              <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:5px 6px;border-radius:3px;gap:6px">
                ${art}
                <div style="flex:1;min-width:0">
                  <div class="${rarityClass(s.item.rarity)}" style="font-weight:700;font-size:11px">${escHtml(s.item.name)}</div>
                  <div style="font-size:9.5px;color:var(--text-dim)">Owner: ${handleLink(s.owner)} · ${s.item.stats.power} PWR</div>
                </div>
                ${
                  s.borrowedBy
                    ? `<button class="btn btn-xs btn-danger" data-return-stash="${s.id}">Return</button>`
                    : `<button class="btn btn-xs btn-cyan" data-borrow-stash="${s.id}">Borrow</button>`
                }
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="panel stack" style="gap:3px">
        <div class="section-title">Quick-Ping Reactions</div>
        <div class="grid-4">
          ${pings.map((pg) => `<button class="btn btn-xs btn-primary" data-crew-ping="${escHtml(pg)}">${escHtml(pg)}</button>`).join('')}
        </div>
        <div class="stack" style="gap:2px;max-height:130px;overflow-y:auto;margin-top:3px">
          ${crew.log
            .map(
              (l) => `
            <div style="font-size:10px;padding:3px 0;border-bottom:1px solid var(--border)">
              ${handleLink(l.handle)} <span style="color:var(--text-dim)">${escHtml(l.text)}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `,
    foot: `<span style="font-size:10px;color:var(--text-dim)">Crew Stash items are locked & auto-return cleanly without salvage loss.</span>`,
  };
}

export function renderDropCardModal(entry: ActivityLogEntry, state: GameState): { title: string; body: string; foot: string } {
  const it = entry.itemSnapshot;
  const r = entry.rollReceipt;
  const isWep = it && (it.slot === 'primary' || it.slot === 'secondary' || it.slot === 'heavy');
  const art = it ? (isWep ? renderModularWeaponSvg(it, 74, 46) : gearArt(it.slot, it.element, it.rarity, 40)) : icon('crate', 32, 'var(--amber)');

  return {
    title: 'Shareable Drop Card & Roll Receipt',
    body: `
      <div class="panel-hi stack" style="border-color:${it ? `var(--r-${it.rarity})` : 'var(--amber)'};gap:6px">
        <div class="row-between">
          <span class="tag amber">CYBERCACHE VERIFIED DROP</span>
          <span style="font-size:10px;color:var(--cyan)">@${escHtml(state.account.handle)}</span>
        </div>
        <div class="row" style="gap:8px">
          ${art}
          <div style="flex:1;min-width:0">
            <div class="${it ? rarityClass(it.rarity) : ''}" style="font-size:14px;font-weight:700">${escHtml(it?.name ?? entry.text)}</div>
            ${
              it
                ? `<div class="row wrap" style="gap:3px;margin-top:2px">
                    <span class="tag">${RARITY_LABELS[it.rarity]}</span>
                    <span class="tag">Lv.${it.level}</span>
                    <span class="tag amber">${it.stats.power} PWR</span>
                    ${elementPill(it.element)}
                    ${it.glitchForged ? '<span class="tag cyan">GLITCH-FORGED</span>' : ''}
                  </div>`
                : ''
            }
          </div>
        </div>
        ${
          r
            ? `
          <div class="panel stack" style="gap:2px;font-family:var(--font-mono);font-size:10px">
            <div class="section-title">Forensic Roll-Odds Receipt</div>
            <div class="row-between"><span>Source:</span><strong>${escHtml(r.source)}</strong></div>
            <div class="row-between"><span>Base Tier Chance:</span><strong>${escHtml(r.baseChance)}</strong></div>
            <div class="row-between"><span>Luck + Synergy:</span><strong style="color:var(--green)">${escHtml(r.luckBonus)}</strong></div>
            <div class="row-between"><span>Sector Crowd Bonus:</span><strong style="color:var(--cyan)">${escHtml(r.hotBonus)}</strong></div>
            <div class="row-between"><span>Final Outcome:</span><strong style="color:var(--amber)">${escHtml(r.finalOdds)}</strong></div>
            ${r.seed ? `<div class="row-between"><span>Deterministic Seed:</span><span style="color:var(--text-muted)">#${r.seed}</span></div>` : ''}
          </div>
        `
            : `<div style="font-size:10.5px;color:var(--cyan)">Odds: ${escHtml(entry.odds ?? 'Verified Drop')}</div>`
        }
      </div>
    `,
    foot: `<button class="btn btn-primary btn-sm" style="width:100%" data-copy-drop-card="${entry.id}">Copy Shareable Drop Card</button>`,
  };
}

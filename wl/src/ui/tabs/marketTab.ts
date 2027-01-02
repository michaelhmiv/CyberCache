import { supplyArt } from '../supplyArt';
import type { ElementType, GameState, ManufacturerId, Rarity, SharedBackendSnapshot, ShieldBehavior } from '../../types';
import { FEATURE_FLAGS } from '../../data/featureFlags';
import {
  COSMETIC_SKINS,
  ELEMENT_LABELS,
  MANUFACTURERS,
  RARITY_LABELS,
  RARITY_ORDER,
  REP_RANK_THRESHOLDS,
  REP_RANK_TRIBUTES,
  REP_SHELF_ITEMS,
  SHIELD_BEHAVIOR_DESCS,
  SHIELD_BEHAVIORS,
  VENDOR_STAPLES,
  getChefVendorDailyStock,
} from '../../data/catalog';
import {
  confirmGate,
  elementPill,
  escHtml,
  fmtNum,
  fmtTime,
  fmtTimestamp,
  handleLink,
  rarityBadge,
  rarityBorderClass,
  rarityClass,
  renderPriceSparkline,
} from '../components';
import { renderModularWeaponSvg } from '../../data/procedural';
import { gearArt, icon } from '../icons';

export interface MarketUiState {
  lane: 'buy' | 'sell' | 'vendor' | 'repair' | 'shield' | 'rep';
  buySub?: 'all' | 'auctions' | 'wtb' | 'bundles';
  buySearch: string;
  buyCat: string;
  buyRarity: Rarity | 'all';
  buyElement: ElementType | 'all';
  buyMaker: ManufacturerId | 'all';
  buyMaxPrice: number;
  buySort: 'newest' | 'priceAsc' | 'priceDesc' | 'rarity';
  buyPage: number;
  buyError: string | null;
  watchOnly: boolean;
  skeletonLoading: boolean;
  sellSub: 'list' | 'mine' | 'history';
  sellKind: 'gear' | 'stack' | 'scrap' | 'core' | 'skin';
  sellItemId: string;
  sellQty: number;
  sellPrice: number;
  mineSort: 'priceDesc' | 'priceAsc' | 'newest';
  sellError: string | null;
  stapleBulkQty: number;
  boardSearch: string;
  boardMineOnly: boolean;
  boardSort: 'rewardDesc' | 'newest';
  postOpen: boolean;
  postTargetId: string;
  postReward: number;
  postTip?: number;
  recalShieldId: string;
  recalToBehavior: ShieldBehavior;
  repMaker: ManufacturerId;
}

function getUtcResetCountdown(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 0, 0));
  if (now.getTime() >= next.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  const diffSec = Math.max(0, Math.floor((next.getTime() - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  return `${h}h ${m}m`;
}

export function renderMarketTab(state: GameState, ui: MarketUiState, sharedSnapshot: SharedBackendSnapshot): string {
  const lanes: Array<{ id: MarketUiState['lane']; label: string }> = [
    { id: 'buy', label: 'Buy' },
    { id: 'sell', label: 'Sell' },
    { id: 'vendor', label: 'Vendor' },
    { id: 'repair', label: 'Repair' },
    { id: 'shield', label: 'Shield Tech' },
    { id: 'rep', label: 'Rep Desk' },
  ];

  const tickerItems = sharedSnapshot.market.ticker.slice(0, 3);
  const ticker =
    tickerItems.length > 0
      ? `
    <div class="row-between" style="gap:4px">
      <div class="ticker-strip" style="flex:1;min-width:0" title="Relay Exchange Ticker · ${escHtml(sharedSnapshot.regionLabel)}">
        <span class="tag amber" style="font-size:8px">${sharedSnapshot.mode === 'remote-http' ? 'LIVE' : 'SYNC'}</span>
        ${tickerItems
          .map(
            (t, idx) =>
              `${idx > 0 ? '<span style="color:var(--border-hi)">|</span>' : ''}<span>${handleLink(t.handle)} <span class="${t.rarity ? rarityClass(t.rarity) : ''}">${escHtml(t.text)}</span>${t.delta ? ` <span style="color:var(--green)">${escHtml(t.delta)}</span>` : ''}</span>`,
          )
          .join('')}
      </div>
      <button class="btn btn-xs ${state.run.autoRefillConsumables ? 'btn-green' : ''}" data-open-modal="automation" title="Idle Automation Rules">
        ${icon('wrench', 10)} Auto
      </button>
    </div>
  `
      : '';

  const nav = `
    <div class="seg-grid-4">
      ${lanes.map((l) => `<button class="seg-btn ${ui.lane === l.id ? 'active' : ''}" data-market-lane="${l.id}">${l.label}</button>`).join('')}
    </div>
  `;

  let body: string;
  if (ui.lane === 'buy') body = renderBuyLane(state, ui);
  else if (ui.lane === 'sell') body = renderSellLane(state, ui);
  else if (ui.lane === 'vendor') body = renderVendorLane(state, ui);
  else if (ui.lane === 'repair') body = renderServiceBoard(state, 'repair', ui, sharedSnapshot);
  else if (ui.lane === 'shield') body = renderServiceBoard(state, 'shield', ui, sharedSnapshot);
  else body = renderRepDesk(state, ui, sharedSnapshot);

  return `${nav}${ui.lane !== 'vendor' ? `<div class="exchange-title">${ui.lane === 'buy' ? 'Player exchange' : ui.lane === 'sell' ? 'Sell on exchange' : lanes.find(l=>l.id === ui.lane)?.label}</div>` : ''}${ticker}<div class="tab-fill stack" style="gap:6px">${body}</div>`;
}

function renderBuyLane(state: GameState, ui: MarketUiState): string {
  const cats = ['all', 'gear', 'consumables', 'materials', 'scrap', 'essences', 'cores', 'skins'];
  const buySub = ui.buySub ?? 'all';

  if (ui.skeletonLoading) {
    return `
      <div class="panel stack">
        <div class="row-between"><span class="section-title">Refreshing Relay Exchange...</span><span class="skel-chip" style="width:60px"></span></div>
        <div class="skel-chip" style="width:100%;height:48px"></div>
        <div class="skel-chip" style="width:100%;height:48px"></div>
        <div class="skel-chip" style="width:100%;height:48px"></div>
      </div>
    `;
  }

  if (ui.buyError) {
    return `
      <div class="panel stack" style="border-color:var(--red)">
        <div class="section-title" style="color:var(--red)">Relay Exchange Unavailable</div>
        <div style="font-size:11px;color:var(--text-dim)">${escHtml(ui.buyError)}</div>
        <button class="btn btn-primary btn-sm" data-retry-buy="1">Retry Fetch</button>
      </div>
    `;
  }

  const buyOrders = FEATURE_FLAGS.marketExtensions ? (state.social.buyOrders ?? []) : [];
  const haggles = FEATURE_FLAGS.marketExtensions ? (state.social.haggleOffers ?? []) : [];
  const auctionsCount = state.market.listings.filter((l) => !l.isMine && l.listingKind === 'auction').length;
  const bundlesCount = state.market.listings.filter((l) => !l.isMine && l.listingKind === 'bundle').length;

  const subBar = FEATURE_FLAGS.marketExtensions
    ? `
    <div class="seg-grid-4">
      <button class="seg-btn ${buySub === 'all' ? 'active' : ''}" data-buy-sub="all">Listings</button>
      <button class="seg-btn ${buySub === 'auctions' ? 'active' : ''}" data-buy-sub="auctions">Auctions (${auctionsCount})</button>
      <button class="seg-btn ${buySub === 'wtb' ? 'active' : ''}" data-buy-sub="wtb">WTB (${buyOrders.length})</button>
      <button class="seg-btn ${buySub === 'bundles' ? 'active' : ''}" data-buy-sub="bundles">Bundles (${bundlesCount})</button>
    </div>
  `
    : '';

  // Live Order Book / Bid-Ask Spread snapshot (gated behind marketExtensions)
  const topBid = buyOrders[0]?.unitPriceCr ?? 310;
  const lowAsk = Math.min(...state.market.listings.filter((l) => !l.isMine).map((l) => l.unitPriceCr), 360);
  const spreadPct = Math.max(2, Math.round((Math.abs(lowAsk - topBid) / Math.max(1, topBid)) * 100));
  const orderBookHtml = FEATURE_FLAGS.marketExtensions
    ? `
    <div class="panel-hi row-between" style="font-size:9.5px;padding:4px 6px">
      <span>Bid <strong style="color:var(--green)">${fmtNum(topBid)}</strong></span>
      <span>Ask <strong style="color:var(--amber)">${fmtNum(lowAsk)}</strong></span>
      <span class="tag cyan" style="font-size:8.5px">${spreadPct}% Spread</span>
    </div>
  `
    : '';

  // Active Counter-Offers from Haggling
  const counterOffersHtml =
    haggles.length > 0
      ? `
      <div class="panel-hi stack" style="border-color:var(--cyan);gap:3px">
        <div class="section-title" style="color:var(--cyan)">Active Haggle Counter-Offers (${haggles.length})</div>
        ${haggles
          .map(
            (h) => `
          <div class="row-between" style="font-size:10.5px">
            <span>${handleLink(h.seller)} countered <strong>${fmtNum(h.counterCr ?? h.offerCr)} Cr</strong> on ${escHtml(h.itemName)}</span>
            <button class="btn btn-xs btn-primary" data-accept-counter="${h.id}">Accept</button>
          </div>
        `,
          )
          .join('')}
      </div>
    `
      : '';

  if (buySub === 'wtb') {
    return `
      <div class="panel stack">
        ${subBar}
        ${orderBookHtml}
        <div class="panel-hi stack" style="gap:4px;border-color:var(--amber)">
          <div class="section-title" style="color:var(--amber)">Post Buy Order (WTB · Credit Escrow)</div>
          <div class="row">
            <input class="inp" id="wtb-name-inp" placeholder="Item (e.g. Amber Spark Essence)" value="Amber Spark Essence" style="flex:1;padding:3px 6px;font-size:11px" />
            <input class="inp" id="wtb-qty-inp" type="number" min="1" max="20" value="2" style="width:48px;padding:3px 5px;font-size:11px" />
          </div>
          <div class="row">
            <input class="inp" id="wtb-price-inp" type="number" min="50" value="320" placeholder="Unit Cr" style="flex:1;padding:3px 6px;font-size:11px" />
            <button class="btn btn-xs btn-primary" data-post-wtb="1">Escrow &amp; Post WTB</button>
          </div>
        </div>
        <div class="stack" style="gap:4px">
          ${buyOrders
            .map((o) => {
              const ownedQty =
                o.itemName.trim().toLowerCase() === 'scrap'
                  ? state.wallet.scrap
                  : (state.stacks.find((s) => s.name.toLowerCase() === o.itemName.toLowerCase())?.qty ?? 0);
              const canFill = !o.isMine && ownedQty >= o.qty;
              return `
                <div class="row-between" style="background:var(--panel-lo);border:1px solid ${o.isMine ? 'var(--cyan)' : 'var(--border)'};padding:5px 6px;border-radius:3px">
                  <div style="min-width:0;flex:1">
                    <div class="${rarityClass(o.rarity)}" style="font-weight:700;font-size:11.5px">${o.qty}x ${escHtml(o.itemName)} <span class="tag green">WTB</span></div>
                    <div style="font-size:9.5px;color:var(--text-dim)">Buyer: ${handleLink(o.buyer)} · ${fmtNum(o.unitPriceCr)}/u · Escrow: ${fmtNum(o.escrowCr)} Cr</div>
                  </div>
                  ${
                    o.isMine
                      ? `<button class="btn btn-xs btn-danger" data-cancel-wtb="${o.id}">Cancel</button>`
                      : `<button class="btn btn-xs ${canFill ? 'btn-primary' : ''}" data-fulfill-wtb="${o.id}" ${canFill ? '' : 'disabled'}>${canFill ? `Sell (+${fmtNum(Math.round(o.escrowCr * 0.95))})` : `Need ${o.qty} (${ownedQty})`}</button>`
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  const watchlist = state.market.watchlist ?? [];
  const filtered = state.market.listings
    .filter((l) => {
      if (l.isMine) return false;
      if (buySub === 'auctions' && l.listingKind !== 'auction') return false;
      if (buySub === 'bundles' && l.listingKind !== 'bundle') return false;
      if (ui.buyCat !== 'all' && l.category !== ui.buyCat) return false;
      if (ui.buyRarity !== 'all' && l.rarity !== ui.buyRarity) return false;
      if (ui.buyElement !== 'all' && l.element !== ui.buyElement) return false;
      if (ui.buyMaker !== 'all' && l.manufacturer !== ui.buyMaker) return false;
      if (ui.buyMaxPrice > 0 && l.unitPriceCr * l.qty > ui.buyMaxPrice) return false;
      if (ui.watchOnly && watchlist.length > 0) {
        const hay = `${l.itemName} ${l.element ?? ''} ${l.gearData?.weaponType ?? ''} ${l.rarity}`.toLowerCase();
        if (!watchlist.some((w) => hay.includes(w.toLowerCase()))) return false;
      }
      if (ui.buySearch && !l.itemName.toLowerCase().includes(ui.buySearch.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      if (ui.buySort === 'priceAsc') return a.unitPriceCr * a.qty - b.unitPriceCr * b.qty;
      if (ui.buySort === 'priceDesc') return b.unitPriceCr * b.qty - a.unitPriceCr * a.qty;
      if (ui.buySort === 'rarity') return RARITY_ORDER.indexOf(b.rarity) - RARITY_ORDER.indexOf(a.rarity);
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });

  const pageSize = ui.buyPage * 6;
  const shown = filtered.slice(0, pageSize);

  return `
    <div class="panel stack" data-pull-refresh="market">
      ${subBar}
      ${orderBookHtml}
      ${counterOffersHtml}
      <div class="row">
        <input class="inp" placeholder="Search player listings..." value="${escHtml(ui.buySearch)}" data-mkt-search="1" style="flex:1.4" />
        <select class="sel" data-mkt-cat="1" style="flex:0.9">
          ${cats.map((c) => `<option value="${c}" ${ui.buyCat === c ? 'selected' : ''}>${c.toUpperCase()}</option>`).join('')}
        </select>
        <button class="btn btn-xs btn-cyan" data-refresh-market="1" title="Pull-to-Refresh listings">↻</button>
      </div>
      <div class="grid-4">
        <select class="sel" data-mkt-rarity="1" style="font-size:10px;padding:3px">
          <option value="all">Rarity</option>
          ${RARITY_ORDER.map((r) => `<option value="${r}" ${ui.buyRarity === r ? 'selected' : ''}>${RARITY_LABELS[r]}</option>`).join('')}
        </select>
        <select class="sel" data-mkt-element="1" style="font-size:10px;padding:3px">
          <option value="all">Element</option>
          ${Object.entries(ELEMENT_LABELS).map(([k, v]) => `<option value="${k}" ${ui.buyElement === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <select class="sel" data-mkt-maker="1" style="font-size:10px;padding:3px">
          <option value="all">Maker</option>
          ${Object.values(MANUFACTURERS).map((m) => `<option value="${m.id}" ${ui.buyMaker === m.id ? 'selected' : ''}>${m.name.split(' ')[0]}</option>`).join('')}
        </select>
        <select class="sel" data-mkt-sort="1" style="font-size:10px;padding:3px">
          <option value="newest" ${ui.buySort === 'newest' ? 'selected' : ''}>Newest</option>
          <option value="priceAsc" ${ui.buySort === 'priceAsc' ? 'selected' : ''}>Price ↑</option>
          <option value="priceDesc" ${ui.buySort === 'priceDesc' ? 'selected' : ''}>Price ↓</option>
          <option value="rarity" ${ui.buySort === 'rarity' ? 'selected' : ''}>Rarity</option>
        </select>
      </div>
      <div class="row wrap" style="gap:3px">
        <span style="font-size:10px;color:var(--text-dim);white-space:nowrap">Max Cr:</span>
        <input class="inp" type="number" min="0" placeholder="Any" value="${ui.buyMaxPrice || ''}" data-mkt-maxprice="1" style="padding:3px 6px;font-size:11px;width:72px" />
        <button class="btn btn-xs ${ui.watchOnly ? 'btn-amber' : ''}" data-toggle-watch-only="1">★ Watch (${watchlist.length})</button>
        ${ui.buySearch ? `<button class="btn btn-xs btn-cyan" data-toggle-watchlist="${escHtml(ui.buySearch)}">+ Bookmark</button>` : ''}
        <button class="btn btn-xs" data-sim-buy-err="1" title="Test error retry state" style="margin-left:auto">Sync</button>
      </div>
      ${
        watchlist.length > 0
          ? `<div class="row wrap" style="gap:3px">${watchlist.map((w) => `<button class="tag amber" data-toggle-watchlist="${escHtml(w)}" title="Tap to unwatch" style="cursor:pointer">★ ${escHtml(w)} ×</button>`).join('')}</div>`
          : ''
      }
      ${state.account.isGuest ? `<div style="font-size:10.5px;color:var(--cyan)">Browsing as Guest — sign-in prompted only when buying.</div>` : ''}
      <div class="sticky-head row-between" style="font-size:10px;color:var(--text-dim)">
        <span>${filtered.length} Listings</span>
        ${ui.buySearch || ui.watchOnly || ui.buyCat !== 'all' ? `<button class="btn btn-xs" data-reset-mkt-filters="1">Clear</button>` : ''}
      </div>
      <div class="stack" style="gap:4px">
        ${
          shown.length === 0
            ? `<div class="panel-hi row-between"><span style="font-size:11px;color:var(--text-muted)">No matching listings found.</span><button class="btn btn-xs btn-primary" data-reset-mkt-filters="1">Reset Filters</button></div>`
            : shown
                .map((l) => {
                  const total = l.unitPriceCr * l.qty;
                  const serverMedian = l.identityKey ? state.market.priceStats?.[l.identityKey]?.median : undefined;
                  const medianRef = serverMedian ?? (l.gearData ? l.gearData.valueCr : Math.round(l.unitPriceCr * 1.24));
                  const discountPct = medianRef > 0 ? Math.round(((medianRef - l.unitPriceCr) / medianRef) * 100) : 0;
                  const isDeal = discountPct >= 18;
                  const spark = renderPriceSparkline(l.itemName, medianRef);
                  const isAuction = l.listingKind === 'auction';
                  const isBundle = l.listingKind === 'bundle';
                  const remSec = isAuction && l.auctionEndsAt ? Math.max(12, Math.floor((l.auctionEndsAt - Date.now()) / 1000)) : 0;
                  const nextBid = (l.currentBidCr ?? l.unitPriceCr) + 150;
                  const listingArt = l.gearData
                    ? (l.gearData.slot === 'primary' || l.gearData.slot === 'secondary' || l.gearData.slot === 'heavy')
                      ? renderModularWeaponSvg(l.gearData, 44, 28)
                      : gearArt(l.gearData.slot, l.gearData.element, l.gearData.rarity, 28, l.gearData.shieldBehavior, l.gearData.manufacturer)
                    : '';
                  return `
                    <div class="item-row ${rarityBorderClass(l.rarity)}" data-inspect-listing="${l.id}">
                      ${listingArt}
                      <div class="item-info">
                        <div class="item-name ${rarityClass(l.rarity)}">
                          ${rarityBadge(l.rarity)}
                          ${escHtml(l.itemName)}
                          ${isAuction ? `<span class="tag amber" style="font-size:7.5px;margin-left:2px">AUC ${fmtTime(remSec)}</span>` : ''}
                          ${isBundle ? `<span class="tag cyan" style="font-size:7.5px;margin-left:2px">BUNDLE</span>` : ''}
                          ${isDeal ? `<span class="tag green" style="font-size:7.5px;margin-left:2px">ARB +${discountPct}%</span>` : ''}
                        </div>
                        <div class="item-sub">
                          <span>${handleLink(l.seller)} <span style="color:var(--amber);font-size:8.5px" title="Verified Merchant">✓</span></span>
                          ${isAuction ? `<span>Bid: ${fmtNum(l.currentBidCr ?? total)} (${l.bidCount ?? 1}) · 60s Guard</span>` : `<span>${fmtNum(l.unitPriceCr)}/u</span>`}
                          ${l.element ? elementPill(l.element) : ''}
                          <span>${spark.svg}</span>
                        </div>
                        ${isBundle && l.bundleContents ? `<div style="font-size:9px;color:var(--cyan)">${escHtml(l.bundleContents.join(' · '))}</div>` : ''}
                      </div>
                      <div class="item-stat">
                        ${
                          isAuction
                            ? `<button class="btn btn-xs btn-primary" data-bid-auction="${l.id}:${nextBid}">Bid ${fmtNum(nextBid)}</button>`
                            : `<div style="color:var(--amber)">${fmtNum(total)} Cr</div><div style="font-size:9px;color:var(--text-muted)">${l.haggleAllowed ? 'Haggle OK' : total >= 5000 ? '2-Tap Safe' : 'Inspect'}</div>`
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
      ${
        filtered.length > shown.length
          ? `<button class="btn btn-sm" data-mkt-more="1">Load More (${filtered.length - shown.length} remaining)</button>`
          : ''
      }
    </div>
  `;
}

function renderSellLane(state: GameState, ui: MarketUiState): string {
  const myListings = state.market.listings
    .filter((l) => l.isMine)
    .sort((a, b) => {
      if (ui.mineSort === 'priceAsc') return a.unitPriceCr - b.unitPriceCr;
      if (ui.mineSort === 'priceDesc') return b.unitPriceCr - a.unitPriceCr;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });

  const sellableGear = state.inventory.filter((i) => !i.locked);
  const sellableStacks = state.stacks.filter((s) => s.qty > 0);
  const tradeableSkins = COSMETIC_SKINS.filter((s) => !s.isStandard && state.ownedSkins.includes(s.id));
  const lastCanceled = state.market.lastCanceledListing;

  let listBody: string;
  if (ui.sellKind === 'gear') {
    const selected = sellableGear.find((i) => i.id === ui.sellItemId) ?? sellableGear[0];
    const price = ui.sellPrice > 0 ? ui.sellPrice : selected?.valueCr ?? 500;
    const fee = Math.max(5, Math.round(price * 0.05));
    listBody = `
      <select class="sel" data-sell-pick="1">
        ${sellableGear.length === 0 ? '<option value="">No unlocked gear</option>' : sellableGear.map((i) => `<option value="${i.id}" ${selected?.id === i.id ? 'selected' : ''}>${escHtml(i.name)} (${i.stats.power} PWR · Guide ${fmtNum(i.valueCr)} Cr)</option>`).join('')}
      </select>
      <div class="row">
        <input class="inp" type="number" min="50" value="${price}" data-sell-price="1" />
        <button class="btn btn-primary btn-sm" data-list-item="${selected?.id ?? ''}" ${!selected ? 'disabled' : ''}>List (-${fee} Cr, 25 Sc)</button>
      </div>
    `;
  } else if (ui.sellKind === 'stack') {
    const selected = sellableStacks.find((s) => s.id === ui.sellItemId) ?? sellableStacks[0];
    const maxQ = Math.max(1, selected?.qty ?? 1);
    const qty = Math.min(maxQ, Math.max(1, ui.sellQty));
    const unitPrice = ui.sellPrice > 0 ? ui.sellPrice : selected?.valueCr ?? 160;
    const fee = Math.max(5, Math.round(unitPrice * qty * 0.05));
    listBody = `
      <select class="sel" data-sell-pick="1">
        ${sellableStacks.length === 0 ? '<option value="">No stacks</option>' : sellableStacks.map((s) => `<option value="${s.id}" ${selected?.id === s.id ? 'selected' : ''}>${escHtml(s.name)} (x${s.qty} · ${s.category})</option>`).join('')}
      </select>
      <div class="row" style="gap:5px">
        <input type="range" min="1" max="${maxQ}" value="${qty}" data-sell-qty="1" style="flex:1" />
        <button class="btn btn-xs btn-cyan" data-sell-max="${maxQ}">Max (${maxQ})</button>
      </div>
      <div class="row">
        <input class="inp" type="number" min="1" max="${maxQ}" value="${qty}" data-sell-qty="1" style="width:68px" placeholder="Qty" />
        <input class="inp" type="number" min="20" value="${unitPrice}" data-sell-price="1" placeholder="Unit Cr" />
        <button class="btn btn-primary btn-sm" data-list-stack="${selected?.id ?? ''}" ${!selected ? 'disabled' : ''}>List (-${fee} Cr)</button>
      </div>
    `;
  } else if (ui.sellKind === 'scrap') {
    const ownedScrap = Math.max(0, Math.floor(state.wallet.scrap));
    const maxQ = Math.max(1, ownedScrap);
    const qty = Math.min(maxQ, Math.max(1, ui.sellQty));
    const unitPrice = ui.sellPrice > 0 ? ui.sellPrice : 5;
    const totalCr = unitPrice * qty;
    const fee = Math.max(5, Math.round(totalCr * 0.05));
    const halfQ = Math.max(1, Math.floor(ownedScrap / 2));
    listBody = `
      <div class="row-between" style="font-size:11px;color:var(--amber)">
        <span>${icon('scrap', 11, 'var(--amber)')} Owned Scrap: <strong>${fmtNum(ownedScrap)}</strong></span>
        <div class="row" style="gap:3px">
          ${ownedScrap >= 25 ? `<button class="btn btn-xs" data-sell-max="25">25</button>` : ''}
          ${ownedScrap >= 100 ? `<button class="btn btn-xs" data-sell-max="100">100</button>` : ''}
          ${ownedScrap >= 2 ? `<button class="btn btn-xs" data-sell-max="${halfQ}">50%</button>` : ''}
          <button class="btn btn-xs btn-cyan" data-sell-max="${maxQ}" ${ownedScrap < 1 ? 'disabled' : ''}>Max (${fmtNum(ownedScrap)})</button>
        </div>
      </div>
      <div class="row" style="gap:5px">
        <input type="range" min="1" max="${maxQ}" value="${qty}" data-sell-qty="1" style="flex:1" ${ownedScrap < 1 ? 'disabled' : ''} />
        <span style="font-family:var(--font-mono);font-size:10px;color:var(--text-dim);white-space:nowrap">Total: <strong style="color:var(--amber)">${fmtNum(totalCr)} Cr</strong></span>
      </div>
      <div class="row">
        <input class="inp" type="number" min="1" max="${maxQ}" value="${qty}" data-sell-qty="1" style="width:74px" placeholder="Qty" />
        <input class="inp" type="number" min="1" value="${unitPrice}" data-sell-price="1" placeholder="Cr / Scrap" />
        <button class="btn btn-primary btn-sm" data-list-scrap="1" ${ownedScrap < 1 ? 'disabled' : ''}>List (-${fee} Cr)</button>
      </div>
    `;
  } else if (ui.sellKind === 'core') {
    const maxQ = Math.max(1, state.wallet.legendaryCores);
    const qty = Math.min(maxQ, Math.max(1, ui.sellQty));
    const unitPrice = ui.sellPrice > 0 ? ui.sellPrice : 2500;
    const fee = Math.max(10, Math.round(unitPrice * qty * 0.05));
    listBody = `
      <div class="row-between" style="font-size:11px;color:var(--r-legendary)">
        <span>Owned Legendary Cores: ${state.wallet.legendaryCores}</span>
        <button class="btn btn-xs btn-cyan" data-sell-max="${maxQ}" ${state.wallet.legendaryCores < 1 ? 'disabled' : ''}>Max</button>
      </div>
      <div class="row">
        <input class="inp" type="number" min="1" max="${maxQ}" value="${qty}" data-sell-qty="1" style="width:70px" />
        <input class="inp" type="number" min="200" value="${unitPrice}" data-sell-price="1" />
        <button class="btn btn-primary btn-sm" data-list-core="1" ${state.wallet.legendaryCores < 1 ? 'disabled' : ''}>List (-${fee} Cr)</button>
      </div>
    `;
  } else {
    const selected = tradeableSkins.find((s) => s.id === ui.sellItemId) ?? tradeableSkins[0];
    const price = ui.sellPrice > 0 ? ui.sellPrice : 2000;
    const fee = Math.max(10, Math.round(price * 0.05));
    listBody = `
      <select class="sel" data-sell-pick="1">
        ${tradeableSkins.length === 0 ? '<option value="">No tradeable skins owned</option>' : tradeableSkins.map((s) => `<option value="${s.id}" ${selected?.id === s.id ? 'selected' : ''}>${escHtml(s.name)}</option>`).join('')}
      </select>
      <div class="row">
        <input class="inp" type="number" min="250" value="${price}" data-sell-price="1" />
        <button class="btn btn-primary btn-sm" data-list-skin="${selected?.id ?? ''}" ${!selected ? 'disabled' : ''}>List (-${fee} Cr)</button>
      </div>
    `;
  }

  return `
    <div class="panel stack">
      <div class="seg-bar">
        <button class="seg-btn ${ui.sellSub === 'list' ? 'active' : ''}" data-sell-sub="list">List Item</button>
        <button class="seg-btn ${ui.sellSub === 'mine' ? 'active' : ''}" data-sell-sub="mine">My Listings (${myListings.length})</button>
        <button class="seg-btn ${ui.sellSub === 'history' ? 'active' : ''}" data-sell-sub="history">History</button>
      </div>

      ${
        lastCanceled
          ? `
        <div class="panel-hi row-between" style="border-color:var(--cyan)">
          <span style="font-size:10.5px">Last canceled: <strong>${escHtml(lastCanceled.itemName)}</strong> @ ${fmtNum(lastCanceled.priceCr)} Cr</span>
          <button class="btn btn-xs btn-cyan" data-relist-last="1">One-Tap Relist</button>
        </div>
      `
          : ''
      }

      ${
        ui.sellSub === 'list'
          ? `
        <div class="seg-bar">
          <button class="seg-btn ${ui.sellKind === 'gear' ? 'active' : ''}" data-sell-kind="gear">Gear</button>
          <button class="seg-btn ${ui.sellKind === 'stack' ? 'active' : ''}" data-sell-kind="stack">Stacks</button>
          <button class="seg-btn ${ui.sellKind === 'scrap' ? 'active' : ''}" data-sell-kind="scrap">Scrap</button>
          <button class="seg-btn ${ui.sellKind === 'core' ? 'active' : ''}" data-sell-kind="core">Cores</button>
          <button class="seg-btn ${ui.sellKind === 'skin' ? 'active' : ''}" data-sell-kind="skin">Skins</button>
        </div>
        <div class="stack">${listBody}</div>
        <div class="panel-hi" style="border-color:var(--amber);font-size:10px;color:var(--amber)">
          ${icon('alert', 11, 'var(--amber)')} 5% fee · <strong>25 Scrap deposit burned</strong> if canceled
        </div>
      `
          : ui.sellSub === 'mine'
            ? ui.sellError
              ? `<div class="panel-hi stack" style="border-color:var(--red)"><span style="color:var(--red)">${escHtml(ui.sellError)}</span><button class="btn btn-xs btn-primary" data-retry-sell="1">Retry</button></div>`
              : `
                <div class="row-between">
                  <span style="font-size:10.5px;color:var(--text-dim)">Active Listings</span>
                  <select class="sel" data-mine-sort="1" style="width:120px;padding:2px 5px;font-size:10.5px">
                    <option value="newest" ${ui.mineSort === 'newest' ? 'selected' : ''}>Newest</option>
                    <option value="priceDesc" ${ui.mineSort === 'priceDesc' ? 'selected' : ''}>Price ↓</option>
                    <option value="priceAsc" ${ui.mineSort === 'priceAsc' ? 'selected' : ''}>Price ↑</option>
                  </select>
                </div>
                ${
                  myListings.length === 0
                    ? `<div class="panel-hi row-between"><span style="font-size:11px;color:var(--text-muted)">No active listings.</span><button class="btn btn-xs btn-primary" data-sell-sub="list">List Item →</button></div>`
                    : myListings
                        .map((l) => {
                          const key = `cancel_lst_${l.id}`;
                          const armed = confirmGate.isArmed(key);
                          return `
                            <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:5px 6px;border-radius:3px">
                              <div style="cursor:pointer;flex:1" data-inspect-listing="${l.id}">
                                <div class="${rarityClass(l.rarity)}" style="font-weight:700">${escHtml(l.itemName)}</div>
                                <div style="font-size:10px;color:var(--text-dim)">${fmtNum(l.unitPriceCr * l.qty)} Cr · 25 Sc burn</div>
                              </div>
                              <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-cancel-listing="${l.id}">${armed ? 'Burn 25 Sc?' : 'Cancel'}</button>
                            </div>
                          `;
                        })
                        .join('')
                }
              `
            : state.market.history.length === 0
              ? '<div style="font-size:11px;color:var(--text-muted);padding:8px">No completed Market trades yet.</div>'
              : state.market.history
                  .map(
                    (h) => `
                  <div class="row-between" style="font-size:11px;padding:4px 0;border-bottom:1px solid var(--border)">
                    <div>
                      <div><span class="tag ${h.side === 'sell' ? 'green' : 'amber'}">${h.side}</span> ${escHtml(h.itemName)}</div>
                      <div style="font-size:9.5px;color:var(--text-muted)">${handleLink(h.counterparty)} · ${fmtTimestamp(h.ts)}</div>
                    </div>
                    <span style="font-family:var(--font-mono);color:var(--amber)">${fmtNum(h.priceCr)} Cr</span>
                  </div>
                `,
                  )
                  .join('')
      }
    </div>
  `;
}

function renderVendorLane(state: GameState, ui: MarketUiState): string {
  const unlocked = state.inventory.filter((i) => !i.locked);
  const junkCount = unlocked.filter((i) => i.junk).length;
  const buybackRate = state.market.vendorBuybackRate ?? 0.4;
  const buybackPct = Math.round(buybackRate * 100);
  const sellableStacks = state.stacks.filter((s) => s.qty > 0);
  const stackTotalCr = sellableStacks.reduce((sum, s) => sum + Math.floor(s.valueCr * buybackRate) * s.qty, 0);
  const sellAllArmed = confirmGate.isArmed('vendor_sell_all');
  const sellJunkArmed = confirmGate.isArmed('sell_all_junk');
  const utcLeft = getUtcResetCountdown();
  const dailyStock = getChefVendorDailyStock();
  const iotd = dailyStock.itemOfTheDay;

  return `
    <div class="panel stack trading-post">
      <div class="section-head shop-sign">
        ${icon('market',42)}<div class="vendor-name"><small>Wasteland supply</small><strong>Marla Quill</strong></div>
        <div class="row" style="gap:3px">
          <span class="ico-pill cyan" title="Daily Rotation Resets 00:00 UTC">${icon('clock', 10, 'var(--cyan)')}${utcLeft}</span>
          <span class="ico-pill green" title="${buybackPct}% Value Buyback">${buybackPct}% buyback</span>
        </div>
      </div>

      <div class="panel-hi row-between">
        ${supplyArt(iotd.itemKey)}<div style="flex:1">
          <div style="font-size:10px;color:var(--amber);font-weight:700">Daily special / −25%</div>
          <div class="${rarityClass(iotd.rarity)}" style="font-weight:700;font-size:12.5px">${escHtml(iotd.name)}</div>
          <div style="font-size:10px;color:var(--text-dim)">${escHtml(iotd.desc)} · <span style="text-decoration:line-through;opacity:0.7">${fmtNum(iotd.basePriceCr)}</span></div>
        </div>
        <button class="btn btn-primary btn-sm" data-buy-daily="1">${fmtNum(iotd.discountedPriceCr)} Cr</button>
      </div>

      <div class="row-between">
        <span class="section-title">Daily Rotation</span>
        <span style="font-size:9.5px;color:var(--text-muted)">UTC ${escHtml(dailyStock.dateKey)}</span>
      </div>
      <div class="stack" style="gap:3px">
        ${dailyStock.rotating
          .map(
            (r) => `
          <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px">
            ${supplyArt(r.itemKey)}<div style="flex:1">
              <div class="${rarityClass(r.rarity)}" style="font-weight:700;font-size:11.5px">${escHtml(r.name)}${r.isItemOfTheDay ? ' <span class="tag amber">-25%</span>' : ''}</div>
              <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(r.desc)}</div>
            </div>
            <button class="btn btn-xs btn-primary" data-buy-rotating="${escHtml(r.itemKey)}">${fmtNum(r.priceCr)} Cr</button>
          </div>
        `,
          )
          .join('')}
      </div>

      <div class="section-head" style="margin-top:3px">
        <span class="section-title">Staples &amp; Buy-to-Cap</span>
        <div class="row" style="gap:2px">
          ${[1, 5, 10].map((q) => `<button class="btn btn-xs ${ui.stapleBulkQty === q ? 'btn-primary' : ''}" data-staple-qty="${q}">x${q}</button>`).join('')}
        </div>
      </div>
      <div class="grid-2">
        ${VENDOR_STAPLES.map((st) => {
          const owned = state.stacks.find((s) => s.id === st.stackId)?.qty ?? 0;
          const cap = state.market.vendorBuyCaps[st.stackId] ?? 10;
          const needed = Math.max(0, cap - owned);
          return `
            <div class="panel-hi stack" style="gap:3px">
              <div class="row-between">
                <span style="font-weight:700;font-size:11px">${supplyArt(st.stackId)}${escHtml(st.name)}</span>
                <span style="font-family:var(--font-mono);font-size:9.5px;color:var(--cyan)">${owned}/${cap}</span>
              </div>
              <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(st.effect)}</div>
              <div class="row" style="gap:3px">
                <button class="btn btn-xs btn-primary" data-buy-staple="${st.stackId}" style="flex:1">x${ui.stapleBulkQty} · ${fmtNum(st.priceCr * ui.stapleBulkQty)}</button>
                <button class="btn btn-xs btn-cyan" data-buy-cap="${st.stackId}" ${needed <= 0 ? 'disabled' : ''} title="Top up to cap (${cap})">
                  ${needed > 0 ? `Fill +${needed}` : 'Full'}
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="section-head" style="margin-top:3px">
        <span class="section-title">Gear Buyback (${unlocked.length} · ${buybackPct}% Value)</span>
        <button class="btn btn-xs ${sellJunkArmed ? 'btn-confirm' : 'btn-danger'}" data-sell-junk="1" ${junkCount === 0 ? 'disabled' : ''}>
          ${sellJunkArmed ? 'Confirm?' : `Sell All Junk (${junkCount})`}
        </button>
      </div>
      <div class="stack" style="gap:3px">
        ${
          unlocked.length === 0
            ? '<div style="font-size:11px;color:var(--text-muted)">No unlocked gear to sell.</div>'
            : unlocked
                .map((i) => {
                  const pay = Math.max(1, Math.floor(i.valueCr * buybackRate));
                  const k = `vend_sell_${i.id}`;
                  const armed = confirmGate.isArmed(k);
                  return `
                    <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px">
                      <span class="${rarityClass(i.rarity)}" style="font-size:11.5px;font-weight:700">${escHtml(i.name)} ${i.junk ? '<span class="tag red">JUNK</span>' : ''}</span>
                      <button class="btn btn-xs ${armed ? 'btn-confirm' : ''}" data-vendor-sell="${i.id}">${armed ? 'Confirm?' : `+${pay} Cr`}</button>
                    </div>
                  `;
                })
                .join('')
        }
      </div>

      <div class="section-head" style="margin-top:3px">
        <span class="section-title">Consumables / Mats / Essences Buyback</span>
        <button class="btn btn-xs ${sellAllArmed ? 'btn-confirm' : 'btn-danger'}" data-vendor-sell-all="1" ${stackTotalCr === 0 ? 'disabled' : ''}>
          ${sellAllArmed ? 'Confirm Sell All?' : `Sell All (+${fmtNum(stackTotalCr)} Cr)`}
        </button>
      </div>
      <div class="stack" style="gap:3px">
        ${sellableStacks
          .map((s) => {
            const unitPay = Math.max(1, Math.floor(s.valueCr * buybackRate));
            return `
              <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px">
                <span style="font-size:11px">${escHtml(s.name)} <span style="color:var(--text-muted)">x${s.qty}</span></span>
                <button class="btn btn-xs" data-vendor-sell-stack="${s.id}">Sell 1 (+${unitPay} Cr)</button>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderServiceBoard(
  state: GameState,
  board: 'repair' | 'shield',
  ui: MarketUiState,
  sharedSnapshot: SharedBackendSnapshot,
): string {
  const isRepair = board === 'repair';
  const list = (isRepair ? state.market.repairBoard : state.market.shieldBoard)
    .filter((t) => {
      if (ui.boardMineOnly && !t.isMine) return false;
      if (ui.boardSearch && !t.targetName.toLowerCase().includes(ui.boardSearch.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => (ui.boardSort === 'rewardDesc' ? b.rewardCr - a.rewardCr : (b.createdAt ?? 0) - (a.createdAt ?? 0)));

  const reqId = isRepair ? 'stk_patchkit' : 'stk_calcore';
  const reqName = isRepair ? 'Hull Patch Kit' : 'Calibration Core';
  const quickCraftId = isRepair ? 'rcp_veh_2' : 'rcp_ref_8';
  const haveQty = state.stacks.find((s) => s.id === reqId)?.qty ?? 0;
  const selfJobs = state.craft.jobs.filter((j) => j.kind !== 'craft' && j.status !== 'ready').length;

  const ownedTargets = isRepair
    ? state.vehicles.map((v) => ({ id: v.id, label: `${v.name} (${v.condition}%)` }))
    : state.inventory.filter((i) => i.slot === 'shield').map((i) => ({ id: i.id, label: `${i.name} (${i.shieldBehavior ?? 'Standard'})` }));

  const selectedShield = state.inventory.find((i) => i.id === ui.recalShieldId && i.slot === 'shield')
    ?? state.inventory.find((i) => i.slot === 'shield');
  const shieldOpts = selectedShield?.rarity === 'legendary' ? SHIELD_BEHAVIORS.filter((b) => b !== 'Standard') : SHIELD_BEHAVIORS;
  const curBehav = selectedShield?.shieldBehavior ?? 'Standard';
  const targetBehav = shieldOpts.includes(ui.recalToBehavior) ? ui.recalToBehavior : shieldOpts[0];

  return `
    <div class="panel stack" style="border-top:2px solid ${isRepair ? 'var(--amber)' : 'var(--cyan)'}">
      <div class="row-between">
        <span class="section-title" style="color:${isRepair ? 'var(--amber)' : 'var(--cyan)'}">
          ${icon(isRepair ? 'wrench' : 'shield', 12)} ${isRepair ? 'Vehicle Repair Board' : 'Shield Tech Board'}
        </span>
        <div class="row" style="gap:3px">
          <button class="tag amber" data-jump-craft="1" style="cursor:pointer">My Jobs: ${selfJobs}/3 · 48h</button>
          <span class="tag ${haveQty > 0 ? 'green' : 'red'}">${reqName}: ${haveQty}</span>
        </div>
      </div>

      <div class="row wrap" style="gap:4px">
        <button class="btn btn-xs" data-market-lane="vendor">Vendor</button>
        <button class="btn btn-xs btn-cyan" data-quick-craft="${quickCraftId}">Quick-Craft ${isRepair ? 'Patch Kit' : 'Core'}</button>
        <button class="btn btn-xs" data-market-lane="buy">Market Buy</button>
        <button class="btn btn-xs btn-primary" data-toggle-post-ticket="1" style="margin-left:auto">${ui.postOpen ? 'Close Form' : '+ Post Ticket'}</button>
      </div>

      ${
        ui.postOpen
          ? `
        <div class="panel-hi stack" style="gap:4px">
          <div style="font-weight:700;font-size:11.5px">Post ${isRepair ? 'Repair' : 'Shield Recalibration'} Ticket (5% Fee · 7d Expiry)</div>
          <select class="sel" data-post-target="1">
            ${ownedTargets.map((t) => `<option value="${t.id}" ${ui.postTargetId === t.id ? 'selected' : ''}>${escHtml(t.label)}</option>`).join('')}
          </select>
          ${
            !isRepair
              ? `<select class="sel" data-recal-to="1">${SHIELD_BEHAVIORS.map((b) => `<option value="${b}" ${ui.recalToBehavior === b ? 'selected' : ''}>Target: ${b}</option>`).join('')}</select>`
              : ''
          }
          <div class="row">
            <input class="inp" type="number" min="200" value="${ui.postReward}" data-post-reward="1" placeholder="Reward Cr" style="flex:1" />
            <input class="inp" type="number" min="0" value="${ui.postTip ?? 75}" data-post-tip="1" placeholder="Tip Cr" style="width:74px" title="Bonus Tip Escrow" />
            <button class="btn btn-xs btn-primary" data-submit-ticket="${board}" ${ownedTargets.length === 0 ? 'disabled' : ''}>Post (+5%)</button>
          </div>
        </div>
      `
          : ''
      }

      <details class="collapse-panel">
        <summary>Master Crafters (${sharedSnapshot.market.masterCrafters.length})</summary>
        <div class="collapse-body">
          ${sharedSnapshot.market.masterCrafters
            .map(
              (mc) => `
            <div class="row-between" style="font-size:10px;padding:2px 0;border-bottom:1px solid var(--border)">
              <span><strong>#${mc.rank}</strong> ${handleLink(mc.handle)} <span class="tag cyan" style="font-size:8px">${mc.speedBadge}</span> <span class="tag amber" style="font-size:8px">${mc.qualityBadge}</span></span>
              <span style="font-family:var(--font-mono);color:var(--text-dim)">${mc.jobsDone}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </details>

      ${
        !isRepair && selectedShield
          ? `
        <div class="panel-hi stack" style="gap:4px;border-color:var(--cyan)">
          <div class="section-title" style="color:var(--cyan)">Self-Recalibration (${selfJobs}/3)</div>
          <select class="sel" data-recal-shield-pick="1">
            ${state.inventory.filter((i) => i.slot === 'shield').map((s) => `<option value="${s.id}" ${s.id === selectedShield.id ? 'selected' : ''}>${escHtml(s.name)} (${s.shieldBehavior ?? 'Standard'})</option>`).join('')}
          </select>
          <div class="row-between" style="font-size:11px">
            <span><strong class="tag cyan">${curBehav}</strong></span>
            <span>→</span>
            <select class="sel" data-recal-to="1" style="width:130px">
              ${shieldOpts.map((b) => `<option value="${b}" ${targetBehav === b ? 'selected' : ''}>To: ${b}</option>`).join('')}
            </select>
          </div>
          <div class="panel" style="padding:4px 6px;font-size:10px;color:var(--text-dim)">
            <div><strong>Now:</strong> ${escHtml(SHIELD_BEHAVIOR_DESCS[curBehav])}</div>
            <div style="color:var(--cyan);margin-top:2px"><strong>New:</strong> ${escHtml(SHIELD_BEHAVIOR_DESCS[targetBehav])}</div>
          </div>
          <div class="row">
            <button class="btn btn-xs btn-cyan" data-self-recal="${selectedShield.id}" style="flex:1">Recal Now (1 Core)</button>
            <button class="btn btn-xs" data-bench-recal="${selectedShield.id}" style="flex:1" ${selfJobs >= 3 ? 'disabled' : ''}>Queue Bench</button>
          </div>
        </div>
      `
          : ''
      }

      <div class="row">
        <input class="inp" placeholder="Search tickets..." value="${escHtml(ui.boardSearch)}" data-board-search="1" style="flex:1" />
        <select class="sel" data-board-sort="1" style="width:95px">
          <option value="rewardDesc" ${ui.boardSort === 'rewardDesc' ? 'selected' : ''}>Reward ↓</option>
          <option value="newest" ${ui.boardSort === 'newest' ? 'selected' : ''}>Newest</option>
        </select>
        <button class="btn btn-xs ${ui.boardMineOnly ? 'btn-cyan' : ''}" data-toggle-my-tickets="1">Mine</button>
      </div>

      <div class="stack" style="gap:4px">
        ${
          list.length === 0
            ? '<div style="font-size:11px;color:var(--text-muted)">No matching tickets.</div>'
            : list
                .map((t) => {
                  const canKey = `cancel_tkt_${t.id}`;
                  const armed = confirmGate.isArmed(canKey);
                  const expMs = (t.expiresAt ?? (Date.now() + 7 * 86400_000)) - Date.now();
                  const expDays = Math.max(0, Math.floor(expMs / 86400_000));
                  const expHrs = Math.max(0, Math.floor((expMs % 86400_000) / 3600_000));
                  return `
                    <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:6px;border-radius:3px">
                      <div>
                        <div class="${rarityClass(t.rarity)}" style="font-weight:700;font-size:12px">${escHtml(t.targetName)} ${t.toBehavior ? `<span class="tag cyan">${t.fromBehavior ?? '?'} → ${t.toBehavior}</span>` : ''} ${t.tipCr ? `<span class="tag green">+${t.tipCr}</span>` : ''}</div>
                        <div style="font-size:10px;color:var(--text-dim)">${handleLink(t.poster)} · ${t.kitsNeeded}x · <span style="color:var(--amber)">${expDays}d ${expHrs}h</span></div>
                      </div>
                      ${
                        t.status === 'completed'
                          ? `<span class="tag green">Delivered</span>`
                          : t.isMine
                            ? `<div class="row" style="gap:3px"><button class="btn btn-xs" data-reclaim-ticket="${t.id}" title="48h reclaim">Reclaim</button><button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-cancel-ticket="${t.id}">${armed ? 'Refund?' : 'Cancel'}</button></div>`
                            : t.isProvider && t.status === 'accepted'
                              ? `<button class="btn btn-xs btn-green" data-deliver-ticket="${t.id}">Finish (${Math.round((t.progress ?? 0) * 100)}%)</button>`
                              : `<button class="btn btn-xs ${isRepair ? 'btn-primary' : 'btn-cyan'}" data-deliver-ticket="${t.id}">Accept +${fmtNum(t.rewardCr + (t.tipCr ?? 0))}</button>`
                      }
                    </div>
                  `;
                })
                .join('')
        }
      </div>

      <details class="collapse-panel">
        <summary>Public Service History</summary>
        <div class="collapse-body">
          ${sharedSnapshot.market.serviceHistory
            .filter((p) => p.board === board)
            .map(
              (p) => `
            <div class="row-between" style="font-size:9.5px;color:var(--text-dim)">
              <span>${handleLink(p.crafter)} → ${handleLink(p.client)} (${escHtml(p.target)})</span>
              <span style="color:var(--green)">+${p.tipCr} · ${p.ago}</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </details>
    </div>
  `;
}

function renderRepDesk(state: GameState, ui: MarketUiState, sharedSnapshot: SharedBackendSnapshot): string {
  const makers = Object.values(MANUFACTURERS);
  const active = MANUFACTURERS[ui.repMaker];
  const standing = state.market.repStanding[ui.repMaker] ?? 0;
  const rank = state.market.repRanks[ui.repMaker] ?? 0;
  const rankReq = rank >= 5 ? 25000 : (REP_RANK_THRESHOLDS[rank] ?? 25000);
  const pct = Math.min(100, Math.round((standing / rankReq) * 100));
  const canRankUp = rank < 5 && standing >= rankReq;
  const rankKey = `rep_rankup_${active.id}`;
  const rankArmed = confirmGate.isArmed(rankKey);
  const rank2Bonus = rank >= 2 ? 1.1 : 1.0;

  const matchedItems = state.inventory.filter((i) => !i.locked && i.manufacturer === ui.repMaker);
  const otherItems = state.inventory.filter((i) => !i.locked && i.manufacturer !== ui.repMaker);
  const turnInItems = [...matchedItems, ...otherItems];
  const shelf = REP_SHELF_ITEMS.filter((s) => s.maker === ui.repMaker);

  const warStandings = makers
    .map((m) => ({
      maker: m,
      pts: sharedSnapshot.market.syndicatePoints[m.id] ?? 100000,
    }))
    .sort((a, b) => b.pts - a.pts);
  const maxWarPts = warStandings[0]?.pts ?? 1;

  const syndicateWarHtml = FEATURE_FLAGS.syndicateWars
    ? `
      <div class="panel-hi stack" style="border-color:var(--amber);gap:4px">
        <div class="row-between">
          <span class="section-title" style="color:var(--amber)">Syndicate Wars</span>
          <span class="tag cyan">${state.social.warPoints} Pts</span>
        </div>
        <div class="stack" style="gap:2px">
          ${warStandings
            .slice(0, 4)
            .map((w, idx) => {
              const mine = state.social.allegiance === w.maker.id;
              const barW = Math.round((w.pts / maxWarPts) * 100);
              return `
                <div style="font-size:9.5px">
                  <div class="row-between">
                    <span><strong>#${idx + 1} ${escHtml(w.maker.name)}</strong> ${mine ? '<span class="tag green" style="font-size:7.5px">PLEDGED</span>' : ''}</span>
                    <span style="font-family:var(--font-mono);color:var(--text-dim)">${fmtNum(w.pts)}</span>
                  </div>
                  <div class="mini-bar"><div class="mini-bar-fill" style="width:${barW}%;background:${mine ? 'var(--green)' : 'var(--amber)'}"></div></div>
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="row" style="gap:4px;margin-top:2px">
          <button class="btn btn-xs ${state.social.allegiance === active.id ? 'btn-green' : 'btn-cyan'}" data-pledge-syndicate="${active.id}" style="flex:1">
            ${state.social.allegiance === active.id ? `✓ ${active.name.split(' ')[0]}` : `Pledge ${active.name.split(' ')[0]}`}
          </button>
          <button class="btn btn-xs btn-primary" data-claim-war-stipend="1" ${state.social.warStipendClaimed || state.social.warPoints < 200 ? 'disabled' : ''}>
            ${state.social.warStipendClaimed ? 'Stipend ✓' : '+1.5K Stipend'}
          </button>
        </div>
      </div>
    `
    : '';

  return `
    <div class="panel stack">
      ${syndicateWarHtml}

      <div class="grid-2">
        <button class="btn btn-sm ${rank >= 4 ? 'btn-primary' : ''}" data-open-rank4-crate="${active.id}" ${rank >= 4 ? '' : 'disabled'}>
          Rk.4 Crate (${fmtNum(active.rank4CrateCr)})
        </button>
        <button class="btn btn-sm ${state.market.weeklySignatureReady && rank >= 5 ? 'btn-primary' : ''}" data-claim-rep-sig="${active.id}" ${state.market.weeklySignatureReady && rank >= 5 ? '' : 'disabled'}>
          Rk.5 Sig (150K)
        </button>
      </div>

      <div class="grid-3">
        ${makers
          .map((m) => {
            const st = state.market.repStanding[m.id] ?? 0;
            const rk = state.market.repRanks[m.id] ?? 0;
            return `
              <button class="btn btn-xs ${ui.repMaker === m.id ? 'btn-primary' : ''}" data-rep-maker="${m.id}" style="flex-direction:column;gap:1px">
                <span>${m.name.split(' ')[0]}</span>
                <span style="font-size:9px;opacity:0.85">Rk.${rk} · ${fmtNum(st)}</span>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="panel-hi stack" style="gap:5px">
        <div class="row-between">
          <strong>${escHtml(active.name)} · Rk.${rank}/5</strong>
          <span class="tag amber">${active.signaturePerk}</span>
        </div>
        <div class="row-between" style="font-size:10.5px;color:var(--text-dim)">
          <span>${fmtNum(standing)} / ${fmtNum(rankReq)}</span>
          <button class="btn btn-xs ${rankArmed ? 'btn-confirm' : canRankUp ? 'btn-primary' : ''}" data-rep-rankup="${active.id}" ${canRankUp ? '' : 'disabled'}>
            ${rank >= 5 ? 'Max' : rankArmed ? 'Confirm?' : `Rank ${rank + 1}`}
          </button>
        </div>
        <div class="mini-bar" style="height:5px"><div class="mini-bar-fill" style="width:${pct}%;background:var(--amber)"></div></div>

        <details class="collapse-panel">
          <summary>Rank Tributes (${rank}/5)</summary>
          <div class="collapse-body" style="font-size:10px">
            ${REP_RANK_TRIBUTES.map(
              (rt) => `<div style="color:${rank >= rt.rank ? 'var(--green)' : 'var(--text-muted)'}">${rank >= rt.rank ? '✓' : '○'} Rk.${rt.rank}: ${escHtml(rt.bonus)}</div>`,
            ).join('')}
          </div>
        </details>

        ${
          shelf.length > 0
            ? `
          <div class="section-title" style="margin-top:3px">Rep Shelf</div>
          ${shelf
            .map(
              (sh) => `
            <div class="row-between" style="background:var(--panel-lo);border:1px solid var(--border);padding:4px 6px;border-radius:3px">
              <div>
                <div style="font-weight:700;font-size:11px">${escHtml(sh.name)} <span class="tag">Rk.${sh.minRank}+</span></div>
                <div style="font-size:9.5px;color:var(--text-dim)">${escHtml(sh.desc)}</div>
              </div>
              <button class="btn btn-xs btn-primary" data-buy-rep-shelf="${sh.id}" ${rank < sh.minRank ? 'disabled' : ''}>${fmtNum(sh.priceCr)} Cr</button>
            </div>
          `,
            )
            .join('')}
        `
            : ''
        }

        <div class="section-title" style="margin-top:3px">Turn-In (${matchedItems.length} ×1.5 Match)</div>
        <div class="stack" style="gap:3px;max-height:175px;overflow-y:auto">
          ${
            turnInItems.length === 0
              ? '<div style="font-size:10.5px;color:var(--text-muted)">No unlocked gear for turn-in.</div>'
              : turnInItems
                  .map((i) => {
                    const key = `rep_turnin_${i.id}`;
                    const armed = confirmGate.isArmed(key);
                    const matched = i.manufacturer === ui.repMaker;
                    const baseGain = 65 + RARITY_ORDER.indexOf(i.rarity) * 90;
                    const repGain = Math.round(baseGain * (matched ? 1.5 : 1.0) * rank2Bonus);
                    const ratio = (repGain / Math.max(1, i.salvageScrap / 10)).toFixed(0);
                    return `
                      <div class="row-between" style="font-size:11px;padding:3px 0;border-bottom:1px solid var(--border)">
                        <div style="min-width:0">
                          <div class="${rarityClass(i.rarity)}" style="font-weight:700">${escHtml(i.name)} ${matched ? '<span class="tag green">1.5x</span>' : ''}</div>
                          <div style="font-size:9.5px;color:var(--cyan)">+${repGain} St (${i.salvageScrap} Sc · ${ratio}/10Sc)</div>
                        </div>
                        <button class="btn btn-xs ${armed ? 'btn-confirm' : 'btn-danger'}" data-rep-turnin="${active.id}:${i.id}">${armed ? 'Destroy?' : `+${repGain}`}</button>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    </div>
  `;
}

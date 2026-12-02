import { triggerHaptic } from '@/lib/feedback/haptics';
// PR-04: register the extended painted-icon atlas before this screen renders.
import '@/lib/pixel/iconPaintingsExtended';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PxIcon, type PxIconName } from '@/components/pixelArt/PxIcon';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Info, Lock, Play, Unlock } from 'lucide-react';
import { usePlayerStore, useInventoryStore, useIdleStore, useLoadoutStore, useMarketStore } from '@/store';
import { useStandingStore } from '@/store/slices/standingSlice';
import type { LoadoutSlot } from '@/store/slices/loadoutSlice';
import { isItemCompatibleWithSlot } from '@/lib/loadout/loadoutSlotCompat';
import { SwapUndoToast } from '@/components/action/SwapUndoToast';
import { RARITIES } from '@/constants/rarities';
import { fetchCollections, verifiedOps, type VerifiedResult } from '@/lib/api/verifiedOps';
import { fetchCacheLane, type CacheLaneState } from '@/lib/api/cacheLaneService';
import { canUseRewardedCacheAds, showRewardedCacheAd, type RewardedCacheAdResult } from '@/lib/ads/rewardedCacheAd';
import { CACHE_LANE_RULE } from '@/content/cacheLane';
import { discoveryEntriesForItem } from '@/content/collections';
import { serverItemRowToDisplayGear, type ServerItemRow } from '@/lib/api/serverItemAdapter';
import { Rarity } from '@/types/game';
import { GearItem, Weapon, Shield, ClassMod, Relic, Ordnance } from '@/types/items';
import { ItemStatDeck } from '@/components/gear/itemStatDeck';
import { GearIllustration } from '@/components/gearArt/GearIllustration';
import { GearInspectSheet } from '@/components/gear/GearInspectSheet';
import { LootMoment } from '@/components/pixelArt/LootMoment';
import { getPixelSprite, pixelBackgroundForArea } from '@/lib/pixel/manifest';
import { useStatSummaryAssemblyState } from '@/hooks/useCharacterStatSummary';
import { buildRevealTradeSummary } from '@/lib/gear/revealTradeDelta';
import {
  buildRevealBreakpointChip,
  buildRevealSynergyChips,
  discoveryKey,
  type RevealBreakpointChip,
  type RevealSynergyChip,
  type RevealSynergyContext,
} from '@/lib/gear/revealSynergyChips';

const FAST_OPEN_STORAGE_KEY = 'cybercache:cache-fast-open';
const MULTI_OPEN_COUNT = 5;

const RARITY_ORDER: Record<Rarity, number> = {
  [Rarity.Common]: 0,
  [Rarity.Uncommon]: 1,
  [Rarity.Rare]: 2,
  [Rarity.Epic]: 3,
  [Rarity.Legendary]: 4,
};

function readFastOpenPref(): boolean {
  try {
    return localStorage.getItem(FAST_OPEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

// ─── helpers ──────────────────────────────────────────────────────────

function isWeapon(item: GearItem): item is Weapon {
  return 'weaponType' in item;
}
function isShield(item: GearItem): item is Shield {
  return 'hp' in item && !('weaponType' in item);
}
function isClassMod(item: GearItem): item is ClassMod {
  return 'treeBonus' in item;
}
function isOrdnance(item: GearItem): item is Ordnance {
  return 'damage' in item && 'effect' in item && !('weaponType' in item);
}
function isRelic(item: GearItem): item is Relic {
  return 'affixes' in item && !isWeapon(item) && !isShield(item) && !isClassMod(item) && !isOrdnance(item);
}

function gearTypeLabel(item: GearItem): string {
  if (isWeapon(item)) return item.weaponType;
  if (isShield(item)) return 'Shield';
  if (isClassMod(item)) return 'Class Mod';
  if (isRelic(item)) return 'Relic';
  if (isOrdnance(item)) return 'Ordnance';
  return 'Gear';
}

/**
 * Resolve the target loadout slot for any equippable GearItem
 * (Weapons, Shields, Ordnance, Class Mods, Relics), validated against
 * the canonical `isItemCompatibleWithSlot` rule.
 */
function resolveEquipSlot(
  item: GearItem,
  slots: Record<LoadoutSlot, string | null>,
): LoadoutSlot | null {
  let candidate: LoadoutSlot | null = null;
  if (isWeapon(item)) {
    candidate = (['primary', 'secondary', 'heavy'] as LoadoutSlot[]).find((s) => !slots[s]) ?? 'primary';
  } else if (isShield(item)) {
    candidate = 'shield';
  } else if (isOrdnance(item)) {
    candidate = 'ordnance';
  } else if (isClassMod(item)) {
    candidate = 'classMod';
  } else if (isRelic(item)) {
    candidate = 'relic';
  }
  if (!candidate || !isItemCompatibleWithSlot(item, candidate)) return null;
  return candidate;
}

const SYNERGY_ICON: Record<RevealSynergyChip['kind'], PxIconName> = {
  collection: 'trophy',
  standing: 'star5',
  build_pairing: 'bolt',
};

const SYNERGY_TONE_CLASS: Record<RevealSynergyChip['tone'], string> = {
  amber: 'border-amber/40 bg-amber/15 text-amber',
  cyan: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300',
  purple: 'border-purple-400/40 bg-purple-500/15 text-purple-300',
};

/**
 * Inline Trade delta strip on the settled reveal card — delegates
 * 100% of DPS/stat math to `buildRevealTradeSummary` (which runs
 * canonical `buildSwapComparison`), memoized per card so the
 * 1-second buff clock never triggers redundant recomputations.
 */
const RevealTradeDeltaStrip: React.FC<{ item: GearItem }> = ({ item }) => {
  const state = useStatSummaryAssemblyState();
  const [w0, w1, w2] = state.weapons;
  const buffKey = (state.activeBuffs ?? []).map((buff) => buff.expiresAt).join(',');

  const trade = useMemo(
    () => buildRevealTradeSummary(state, item),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      item,
      w0,
      w1,
      w2,
      state.shield,
      state.classMod,
      state.relic,
      state.ordnance,
      state.player,
      state.spent,
      state.classModBoosts,
      state.boss,
      state.medKitBuffer,
      buffKey,
    ],
  );

  if (!trade) return null;

  return (
    <div
      data-testid="reveal-trade-delta"
      className="mb-3 rounded-lg border border-border/80 bg-bg/70 px-2.5 py-2"
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold text-text-muted">
        <span className="flex items-center gap-1 uppercase tracking-wide">
          <PxIcon name="chevs" size={12} />
          The Trade
        </span>
        <span className="truncate">
          {trade.currentItem ? `vs ${trade.currentItem.name}` : 'Empty slot'}
        </span>
      </div>
      {trade.headlineDeltas.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {trade.headlineDeltas.map((line, idx) => (
            <span
              key={`${line.label}-${idx}`}
              className={`inline-flex items-baseline gap-1 rounded border px-1.5 py-0.5 text-[11px] font-black ${
                line.tone === 'gain'
                  ? 'border-green/35 bg-green/10 text-green'
                  : 'border-red/35 bg-red/10 text-red'
              }`}
            >
              <span className="text-text-muted font-bold">{line.label}</span>
              <span className="text-text-primary">{line.hero}</span>
              <span>{line.delta}</span>
            </span>
          ))}
        </div>
      ) : trade.fallbackNotes.length > 0 ? (
        <div className="space-y-0.5">
          {trade.fallbackNotes.map((note, idx) => (
            <div
              key={`${note.label}-${idx}`}
              className={`text-[11px] font-bold ${
                note.tone === 'gain' ? 'text-green' : note.tone === 'loss' ? 'text-red' : 'text-text-muted'
              }`}
            >
              {note.label}: {note.text}
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[11px] font-bold text-text-muted">No build change</div>
      )}
    </div>
  );
};

// ─── post-open item card ──────────────────────────────────────────────

const GearItemCard: React.FC<{
  item: GearItem;
  action: 'none' | 'scrapped' | 'locked' | 'unlocked' | 'equipped';
  canEquip: boolean;
  synergyChips: RevealSynergyChip[];
  /** PR-11: manufacturer breakpoint crossing chip (separate from the pinned synergy chips). */
  breakpointChip: RevealBreakpointChip | null;
  /** Audit UX-01 + PR-02: equips any compatible gear slot in place via
   *  the shipped verified equip op with SwapUndoToast reversal. */
  onEquip: () => void;
  onSendToMarket: () => void;
  onScrap: () => void;
  onLockToggle: () => void;
}> = ({ item, action, canEquip, synergyChips, breakpointChip, onEquip, onSendToMarket, onScrap, onLockToggle }) => {
  const [confirmScrap, setConfirmScrap] = useState(false);
  const rarityDef = RARITIES[item.rarity];
  const itemIsWeapon = isWeapon(item);
  const itemIsLocked = item.isLocked;

  if (action === 'scrapped') return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      data-testid={`reveal-item-card-${item.id}`}
      className="relative rounded-xl p-4 bg-surface border border-border overflow-hidden"
      style={{ borderLeftColor: rarityDef.color, borderLeftWidth: 4 }}
    >
      <div className="flex justify-center mb-3">
        <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-border bg-bg">
          <GearIllustration item={item} size={72} showBadges={false} />
        </div>
      </div>
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold" style={{ color: rarityDef.color }}>
            {item.name}
          </span>
          <span className="text-[10px] text-text-muted bg-surface-raised px-1.5 py-0.5 rounded">
            {rarityDef.name}
          </span>
        </div>
        <span className="text-[10px] text-text-muted">Lv.{item.level}</span>
      </div>

      <div className="text-[10px] text-text-muted mb-2">
        {gearTypeLabel(item)}
        {itemIsWeapon && (item as Weapon).element && (
          <span className="ml-1">· {(item as Weapon).element}</span>
        )}
        {'sourceTag' in item && (
          <span className="ml-1">· {item.sourceTag}</span>
        )}
      </div>

      {synergyChips.length > 0 && (
        <div data-testid="reveal-synergy-chips" className="mb-2.5 flex flex-wrap gap-1.5">
          {synergyChips.map((chip) => (
            <span
              key={`${chip.kind}-${chip.label}`}
              title={chip.detail}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${SYNERGY_TONE_CLASS[chip.tone]}`}
            >
              <PxIcon name={SYNERGY_ICON[chip.kind]} size={12} />
              <span>{chip.label}</span>
              <span className="opacity-80">· {chip.detail}</span>
            </span>
          ))}
        </div>
      )}

      {breakpointChip && (
        <div data-testid="reveal-breakpoint-chip" className="mb-2.5 flex flex-wrap gap-1.5">
          <span
            title={breakpointChip.detail}
            className="inline-flex items-center gap-1 rounded-md border border-amber/40 bg-amber/15 px-2 py-0.5 text-[11px] font-bold text-amber"
          >
            <PxIcon name="rings" size={12} />
            <span>{breakpointChip.label}</span>
            <span className="opacity-80">· {breakpointChip.detail}</span>
          </span>
        </div>
      )}

      <RevealTradeDeltaStrip item={item} />

      {/* The FULL stat deck — the same shared rendering the
          inspect sheet uses (itemStatDeck), so the reveal can never
          disagree with inspect about an item's numbers: DPS, every
          affix line by its display text, legendary effect name +
          description, class-mod node boosts by name. (Owner,
          2026-11-04: "show more stats" — the old hand-rolled line
          printed four weapon numbers and bare affix counts.) */}
      <div className="mb-3">
        <ItemStatDeck item={item} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canEquip && (
          <button
            type="button"
            onClick={onEquip}
            disabled={action === 'equipped'}
            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-amber/20 text-amber text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-60"
          >
            <PxIcon name="crosshair" size={13} />
            {action === 'equipped' ? 'Equipped' : 'Equip'}
          </button>
        )}
        <button
          type="button"
          data-testid="reveal-send-to-market-btn"
          onClick={onSendToMarket}
          disabled={itemIsLocked || action === 'equipped'}
          className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-raised border border-border text-text-primary text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-40"
        >
          <PxIcon name="tag" size={13} />
          Send to Market
        </button>
        <button
          type="button"
          onClick={() => { setConfirmScrap(false); onLockToggle(); }}
          className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-raised text-text-secondary text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-30"
        >
          {itemIsLocked ? <Lock size={12} /> : <Unlock size={12} />}
          {itemIsLocked ? 'Locked' : 'Lock'}
        </button>
        {confirmScrap && !itemIsLocked ? (
          <>
            <button
              type="button"
              onClick={() => { setConfirmScrap(false); onScrap(); }}
              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-red text-bg text-[11px] font-black active:scale-95 transition-transform"
            >
              <PxIcon name="recycle" size={13} />
              Confirm Salvage
            </button>
            <button
              type="button"
              onClick={() => setConfirmScrap(false)}
              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-raised text-text-secondary text-[11px] font-bold active:scale-95 transition-transform"
            >
              Keep
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmScrap(true)}
            disabled={itemIsLocked}
            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-lg bg-red/10 text-red-light text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-30"
          >
            <PxIcon name="recycle" size={13} />
            Salvage
          </button>
        )}
      </div>
    </motion.div>
  );
};

export const ChestScreen: React.FC<{ onNavigate?: (screen: string) => void }> = ({ onNavigate }) => {
  const player = usePlayerStore();
  const inventory = useInventoryStore();
  const loadoutSlots = useLoadoutStore((s) => s.slots);
  const standingView = useStandingStore((s) => s.view);

  const [fastOpen, setFastOpen] = useState<boolean>(readFastOpenPref);
  const [openingProgress, setOpeningProgress] = useState<{ current: number; total: number } | null>(null);
  const [knownDiscoveryKeys, setKnownDiscoveryKeys] = useState<ReadonlySet<string> | null>(null);
  const [preOpenDiscoveryKeys, setPreOpenDiscoveryKeys] = useState<ReadonlySet<string> | null>(null);

  const [opening, setOpening] = useState(false);
  const [adPending, setAdPending] = useState(false);
  const [revealed, setRevealed] = useState<GearItem[] | null>(null);
  // P3 loot moment: the cache's contents celebrate first (rarity
  // ladder + legendary treatment) on the reveal page's stage; when
  // the moment completes, the item cards appear BELOW the stage on
  // the same page (one page, no phase swap — owner, 2026-11-04).
  // The item was already granted by the server op before `revealed`
  // was set.
  const [momentDone, setMomentDone] = useState(false);
  // Hold-at-settled (owner ruling, 2026-11-19): the cache moment
  // PARKS on its completed stack — risen item + full deck stay on
  // the full-height stage — until the player collects. `momentHeld`
  // is reported by the moment (onSettled); `holdReleased` is the
  // Collect signal that withdraws the hold and lets the moment end
  // through its ordinary done path (stage settles, deck presents).
  const [momentHeld, setMomentHeld] = useState(false);
  const [holdReleased, setHoldReleased] = useState(false);
  // Details (owner ruling, 2026-11-20): the held reveal's third
  // action opens the canonical inspect sheet over the reveal;
  // closing it returns to the held reveal exactly as it was.
  const [inspectOpen, setInspectOpen] = useState(false);
  const reducedMotion = !!useReducedMotion();
  // One-screen fit (owner ruling, 2026-11-20): the held reveal is
  // a single non-scrolling viewport — stage, deck, and the action
  // row all in frame down to small phones. The moment composes its
  // stack above the ground line (groundYPct), so on a short stage
  // the ground line lowers until the largest stack fits. The
  // budget is that stack, top to bottom: the CACHE DECRYPTED
  // header's clearance (~66), the risen weapon plate (~125), the
  // deck gap (~6), the full Legendary deck with its effect banner,
  // module strip, and every affix line (~370), and the ground
  // spacer (~10) — 580 in all. The stage height is measured, never
  // assumed; on tall stages the shipped 74% composition stands.
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageH, setStageH] = useState(0);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const measure = () => setStageH(el.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [revealed]);
  const revealGroundYPct =
    stageH > 0 ? Math.min(100, Math.max(74, Math.ceil((580 / stageH) * 100))) : 74;
  const [itemActions, setItemActions] = useState<Record<string, 'none' | 'scrapped' | 'locked' | 'unlocked' | 'equipped'>>({});
  // Audit UX-01: the reveal equip's undo window (SwapUndoToast state).
  const [equipUndo, setEquipUndo] = useState<{ itemId: string; itemName: string; slot: LoadoutSlot; previousId: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const keys = player.cacheKeys;

  // Cache box lane (0037, rebuilt 0082): no daily budget — every
  // opening is paid with 1 cache key or one rewarded-ad
  // attestation, uncapped. The server enforces payment inside the
  // open op; this state only presents the key stock. The ad offer
  // lives HERE and nowhere else (no ads on the play screen, ever).
  const [lane, setLane] = useState<CacheLaneState | null>(null);

  const refreshLane = async () => {
    const state = await fetchCacheLane();
    if (state) setLane(state);
  };

  useEffect(() => {
    let cancelled = false;
    fetchCacheLane().then((state) => {
      if (!cancelled && state) setLane(state);
    });
    void useStandingStore.getState().load();
    fetchCollections()
      .then((payload) => {
        if (cancelled || !payload?.discoveries) return;
        setKnownDiscoveryKeys(
          new Set(payload.discoveries.map((d) => discoveryKey(d.family, d.entry_key))),
        );
      })
      .catch(() => {
        // Collections unreachable (guest/offline/test): collection chip stays absent.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleFastOpen = () => {
    setFastOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(FAST_OPEN_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage quota / private mode failures.
      }
      return next;
    });
  };

  /** Fold an open op's returned lane view (snake_case jsonb) into state. */
  const applyLaneFromResult = (result: VerifiedResult) => {
    const raw = result.cache_lane as Record<string, unknown> | undefined;
    if (!raw) return;
    const profile = result.profile as { cache_tokens?: number } | undefined;
    setLane({
      keys: Number(raw.keys ?? profile?.cache_tokens ?? keys),
      rule: typeof raw.rule === 'string' ? raw.rule : CACHE_LANE_RULE,
    });
  };

  const absorbDiscoveries = (items: GearItem[]) => {
    setKnownDiscoveryKeys((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      for (const item of items) {
        for (const entry of discoveryEntriesForItem(item, 'cache_forged')) {
          next.add(discoveryKey(entry.family, entry.entry_key));
        }
      }
      return next;
    });
  };

  const openWith = async (payment: 'ad' | 'key', adUnitId?: string) => {
    if (opening) return;
    triggerHaptic('cache_crack');
    setPreOpenDiscoveryKeys(knownDiscoveryKeys);
    setOpening(true);
    setOpeningProgress({ current: 1, total: 1 });
    setError(null);
    setItemActions({});
    setEquipUndo(null);
    setMomentDone(false);
    setMomentHeld(false);
    setHoldReleased(false);
    setInspectOpen(false);
    try {
      const result = await verifiedOps.makeItem({ payment, adUnitId });
      applyLaneFromResult(result);
      const item = serverItemRowToDisplayGear(result.item as ServerItemRow);
      if (!item) {
        setError('Cache produced an unrecognizable item.');
        return;
      }
      setRevealed([item]);
      absorbDiscoveries([item]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open cache.');
      void refreshLane();
    } finally {
      setOpening(false);
      setOpeningProgress(null);
    }
  };

  /** Server-verified Open ×5: bounded sequential verifiedOps.makeItem calls.
   *  Never client-rolled; preserves any items already granted if a later call fails. */
  const openBatchWithKey = async (count: number) => {
    if (opening || keys < count) return;
    setPreOpenDiscoveryKeys(knownDiscoveryKeys);
    setOpening(true);
    setOpeningProgress({ current: 1, total: count });
    setError(null);
    setItemActions({});
    setEquipUndo(null);
    setMomentDone(false);
    setMomentHeld(false);
    setHoldReleased(false);
    setInspectOpen(false);

    const granted: GearItem[] = [];
    try {
      for (let i = 0; i < count; i += 1) {
        setOpeningProgress({ current: i + 1, total: count });
        const result = await verifiedOps.makeItem({ payment: 'key' });
        applyLaneFromResult(result);
        const item = serverItemRowToDisplayGear(result.item as ServerItemRow);
        if (item) granted.push(item);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to finish opening all caches.');
      void refreshLane();
    } finally {
      setOpening(false);
      setOpeningProgress(null);
    }

    if (granted.length > 0) {
      const hasHighRarity = granted.some(
        (item) => item.rarity === Rarity.Epic || item.rarity === Rarity.Legendary,
      );
      setRevealed(granted);
      absorbDiscoveries(granted);
      // Fast Open on an all-Rare batch jumps directly to the 5-card settled summary deck;
      // any Epic/Legendary pull keeps the full anticipation + beam beat first.
      if (fastOpen && !hasHighRarity) {
        setMomentDone(true);
      }
    }
  };

  const handleOpenKey = () => {
    if (keys > 0) void openWith('key');
  };
  const handleOpenFive = () => {
    if (keys >= MULTI_OPEN_COUNT) void openBatchWithKey(MULTI_OPEN_COUNT);
  };
  const handleOpenAd = async () => {
    if (opening || adPending) return;
    setError(null);
    // Pending mirrors the bench lane's earn button: set BEFORE
    // the ad await so the tap lands visibly (the button disables
    // and reads "Showing ad…") and re-taps stay inert for the
    // whole attempt. A cold first load can take a while, and
    // stacked attempts only compete with each other — with no
    // pending state this button looked completely dead
    // (owner device hit, 2026-11-19).
    setAdPending(true);
    // The ad step stands alone: ANY failure in it — no fill,
    // dismissed, the ad stack not serving — lands as the game's
    // own notice. The raw SDK error text never reaches the
    // player (owner hit AdMob's publisher-misconfiguration
    // string verbatim through this catch, 2026-11-18). The open
    // op below keeps its own error handling.
    let reward: RewardedCacheAdResult;
    try {
      reward = await showRewardedCacheAd(player.id);
    } catch {
      setError('No ad available right now — the cache stays shut. Try again later.');
      return;
    } finally {
      setAdPending(false);
    }
    await openWith('ad', reward.adUnitId);
  };

  const adsReady = canUseRewardedCacheAds();

  const close = () => {
    setRevealed(null);
    setItemActions({});
    setEquipUndo(null);
    setMomentDone(false);
    setMomentHeld(false);
    setHoldReleased(false);
    setInspectOpen(false);
  };

  const handleOpenAnother = () => {
    if (opening || keys <= 0) return;
    close();
    void openWith('key');
  };

  // Reveal actions surface failures in the screen's error banner
  // (flow-fix F13) — they used to await the verified ops bare, so a
  // rejection left the card exactly as it was with no explanation.
  const handleScrap = async (item: GearItem, _idx: number) => {
    if (item.isLocked) return;
    setError(null);
    try {
      await verifiedOps.recycleItem(item.id);
      setItemActions((prev) => ({ ...prev, [item.id]: 'scrapped' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scrap that item.');
    }
  };

  const handleLockToggle = async (item: GearItem, _idx: number) => {
    const nextLocked = !item.isLocked;
    setError(null);
    try {
      await verifiedOps.itemLock(item.id, nextLocked);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the lock on that item.');
      return;
    }
    if (nextLocked) {
      inventory.lockItem(item.id);
      setItemActions((prev) => ({ ...prev, [item.id]: 'locked' }));
    } else {
      inventory.unlockItem(item.id);
      setItemActions((prev) => ({ ...prev, [item.id]: 'unlocked' }));
    }
    setRevealed((prev) => prev?.map((i) => (i.id === item.id ? { ...i, isLocked: nextLocked } : i)) ?? null);
  };

  // Audit UX-01 + PR-02: the reveal card's Equip button equips any
  // compatible gear slot (Weapons, Shields, Ordnance, Class Mods,
  // Relics) for real via verifiedOps.equipItem, with SwapUndoToast
  // offering one-tap reversal for every slot.
  const handleEquip = async (item: GearItem) => {
    const slots = useLoadoutStore.getState().slots;
    const slot = resolveEquipSlot(item, slots);
    if (!slot) {
      setError(`"${item.name}" has no compatible equip slot — open Gear to place it manually.`);
      return;
    }
    const previousId = slots[slot] ?? null;
    setError(null);
    try {
      await verifiedOps.equipItem(item.id, slot);
      setItemActions((prev) => ({ ...prev, [item.id]: 'equipped' }));
      setEquipUndo({ itemId: item.id, itemName: item.name, slot, previousId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to equip that item.');
    }
  };

  const handleSendToMarket = (item: GearItem) => {
    useMarketStore.getState().requestSellSegment('sell');
    useMarketStore.getState().requestSellItem(item.id);
    close();
    onNavigate?.('market:sell');
  };

  const handleEquipUndo = async () => {
    const undo = equipUndo;
    if (!undo) return;
    setEquipUndo(null);
    setError(null);
    try {
      if (undo.previousId) await verifiedOps.equipItem(undo.previousId, undo.slot);
      else await verifiedOps.unequipSlot(undo.slot);
      setItemActions((prev) => ({ ...prev, [undo.itemId]: 'none' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to undo that equip.');
    }
  };

  const odds: Record<string, string> = {
    Common: '0%',
    Uncommon: '0%',
    Rare: '60%',
    Epic: '32%',
    Legendary: '8%',
  };

  const visibleItems = revealed?.filter((d) => itemActions[d.id] !== 'scrapped') ?? [];
  // The cache stage dresses in the player's CURRENT area (§5.9) — the
  // old hard-coded Dustwaste backdrop is gone.
  const currentAreaId = useIdleStore((state) => state.selectedRoamingAreaId);
  const zoneBg = getPixelSprite(pixelBackgroundForArea(currentAreaId) ?? 'zone-dustwaste-bg');
  // The cache itself (the in-game crate prop — the same crate identity
  // the app icon carries): the Top-Choice logo-identity master (navy,
  // brass, gold-lit cracks, hex medallion), keyed from the adopted
  // painting. The procedural SVG chest retired with the item-moment
  // reveal (census C-5): the lane, the decrypt overlay, and the reveal
  // prop all show THIS crate, and no surface colors it by a rarity the
  // roll hasn't happened yet. Painterly art renders smooth — the
  // pixelated seat exception the light kit set inside the loot moment
  // (PR #483) applies here too.
  const cachePropSprite = getPixelSprite('prop-cache-crate');
  const canOpenAnother = !opening && keys > 0;
  const equippedItems = useMemo(() => {
    const ids = Object.values(loadoutSlots).filter((id): id is string => !!id);
    if (ids.length === 0) return [];
    const idSet = new Set(ids);
    return inventory.items.filter((i) => idSet.has(i.id));
  }, [loadoutSlots, inventory.items]);
  const synergyCtx = useMemo<RevealSynergyContext>(
    () => ({
      knownDiscoveryKeys: preOpenDiscoveryKeys,
      standingView,
      equippedItems,
    }),
    [preOpenDiscoveryKeys, standingView, equippedItems],
  );
  const inspectedRevealItem = useMemo(() => {
    if (!revealed || revealed.length === 0) return null;
    if (revealed.length === 1) return revealed[0];
    return [...revealed].sort((a, b) => RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity])[0];
  }, [revealed]);

  return (
    <div className="p-4 space-y-4 pb-20">
      <div className="flex items-center justify-between">
        <div className="text-lg font-black text-text-primary">Data Cache</div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-text-secondary">Keys:</span>
          <span className="text-amber font-bold">{keys}</span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red/30 bg-red/10 p-3 text-xs text-red-light">
          {error}
        </div>
      )}

      <div className="bg-surface-raised border border-border rounded-2xl p-6 text-center space-y-3">
        <div className="mx-auto flex items-center justify-center">
          {cachePropSprite && (
            <img
              src={cachePropSprite.url}
              alt=""
              draggable={false}
              style={{ width: 150 }}
            />
          )}
        </div>
        <div className="space-y-2">
            <button
              type="button"
              onClick={handleOpenKey}
              disabled={keys <= 0 || opening}
              className="w-full min-h-[44px] py-3 rounded-xl bg-amber text-bg font-black text-sm uppercase tracking-wider disabled:opacity-40 active:scale-95 transition-transform"
            >
              {opening ? 'Decrypting...' : `OPEN WITH KEY (${keys})`}
            </button>
            {keys >= MULTI_OPEN_COUNT && (
              <button
                type="button"
                data-testid="cache-open-x5-btn"
                onClick={handleOpenFive}
                disabled={opening}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-amber/20 border border-amber text-amber font-black text-sm uppercase tracking-wider disabled:opacity-40 active:scale-95 transition-transform"
              >
                <PxIcon name="crate" size={14} />
                {opening && openingProgress && openingProgress.total > 1
                  ? `Decrypting ${openingProgress.current}/${openingProgress.total}...`
                  : `OPEN ×${MULTI_OPEN_COUNT}`}
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenAd}
              disabled={opening || adPending || !adsReady}
              className="flex w-full min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-amber/20 border border-amber text-amber font-black text-sm uppercase tracking-wider disabled:opacity-40 active:scale-95 transition-transform"
            >
              <Play size={14} />
              {adPending ? 'Showing ad…' : 'Watch Ad to Open'}
            </button>
            <div className="flex items-center justify-center pt-1">
              <button
                type="button"
                data-testid="cache-fast-open-toggle"
                aria-pressed={fastOpen}
                onClick={toggleFastOpen}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-bold transition-colors active:scale-95 ${
                  fastOpen
                    ? 'border-amber/60 bg-amber/15 text-amber'
                    : 'border-border bg-surface text-text-secondary'
                }`}
              >
                <PxIcon name="bolt" size={13} />
                {fastOpen ? 'Fast Open: On' : 'Fast Open: Off'}
              </button>
            </div>
            {!adsReady && (
              <div className="text-[10px] text-text-muted">
                Rewarded ads are available in Android app builds.
              </div>
            )}
            <div className="text-[10px] text-text-muted">
              {lane?.rule ?? CACHE_LANE_RULE}
            </div>
          </div>
        <div className="flex items-center justify-center gap-1 text-[10px] text-text-muted">
          <Info size={10} />
          Server-verified rarity roll · Rare or better
        </div>
      </div>

      <div className="space-y-1">
        <div className="text-xs font-bold text-text-muted uppercase">Server Odds</div>
        {Object.values(RARITIES).map((r) => (
          <div key={r.id} className="flex items-center justify-between text-xs">
            <span style={{ color: r.color }} className="font-bold">{r.name}</span>
            <span className="text-text-muted">{odds[r.id] ?? '0%'}</span>
          </div>
        ))}
      </div>

      <AnimatePresence>
        {opening && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: reducedMotion ? 0 : 0.15 }}
            className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
          >
            <motion.div
              animate={
                reducedMotion
                  ? { rotate: 0, scale: 1 }
                  : { rotate: [0, -10, 10, -10, 0], scale: [1, 1.1, 1] }
              }
              transition={{ repeat: reducedMotion ? 0 : Infinity, duration: 0.4 }}
              className="text-amber"
            >
              {cachePropSprite && (
                <img
                  src={cachePropSprite.url}
                  alt=""
                  draggable={false}
                  style={{ width: 150 }}
                />
              )}
            </motion.div>
            <div
              className={`absolute bottom-20 text-amber font-bold text-sm ${reducedMotion ? '' : 'animate-pulse'}`}
            >
              {openingProgress && openingProgress.total > 1
                ? `DECRYPTING CACHE ${openingProgress.current}/${openingProgress.total}...`
                : 'DECRYPTING CACHE...'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {revealed && (
          <motion.div
            key={revealed.map((item) => item.id).join('|')}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, pointerEvents: 'none' }}
            transition={{ duration: reducedMotion ? 0 : 0.15 }}
            data-testid="cache-reveal-overlay"
            className="fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden bg-black/90"
          >
            {/* ONE reveal page (owner, 2026-11-04): the loot moment
                plays on the stage at the top — its composition,
                backdrop, header and choreography are UNTOUCHED — and
                when it completes, the stat deck + actions render
                BELOW it on this same page instead of the overlay
                swapping to a separate card phase (the old swap read
                as a second pop-up arriving too fast).
                SETTLED PRESENTATION (owner device report, 2026-11-12):
                at 'done' the moment unmounts by its own contract, so
                a stage that kept its full-viewport height stranded
                the deck exactly one screen below the fold — the
                player was left staring at the header over an empty
                stage while the item, its stats, and its actions sat
                off-screen with no scroll cue. Once the moment is
                done, the stage therefore yields its height and
                settles to the header band, so the deck presents in
                the first viewport directly under CACHE DECRYPTED.
                HOLD (owner ruling, 2026-11-19): the moment no longer
                reaches 'done' on its own — it parks on its completed
                stack at full stage height (the deck's last lines had
                only ~120–250 ms of readability before unmount), the
                Collect / Open Another row presents below the stage,
                and Collect releases the hold into the exact settled
                flow above. The deck is never stranded: while held,
                the item + its full deck are the stage itself.
                ONE SCREEN (owner ruling, 2026-11-20, revising the
                hold's scroll): the reveal itself never scrolls. The
                overlay is a single-viewport flex column — the stage
                flexes, the action row's height is reserved from the
                first frame (so the stage never resizes when the
                hold engages), and the held row carries THREE
                actions in frame: Details (the canonical inspect
                sheet for the revealed item, opened over the reveal
                and closed back into it), Open Another, and Collect.
                On short stages the moment's ground line lowers
                (revealGroundYPct) so beam, item, deck, and buttons
                all fit. Only the post-Collect deck body scrolls,
                while its Open Another / Collect footer stays pinned
                in frame so item-stat-deck can never cover actions
                (issue #572). */}
            <div
              ref={stageRef}
              data-testid="cache-reveal-stage"
              className={`relative isolate w-full overflow-hidden ${reducedMotion ? '' : 'transition-[height] duration-500 ease-out'} ${momentDone ? 'h-[120px] shrink-0' : 'min-h-0 flex-1'}`}
            >
              {/* P3 loot moment over the pixel zone backdrop — the
                  cache's actual drop, celebrated before the cards. */}
              {zoneBg && (
                <img src={zoneBg.url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55" style={{ imageRendering: 'pixelated' }} />
              )}
              {/* Header law (DESIGN.md §8): the header text is an
                  unmodified top layer above every FX canvas; it sits
                  on a soft dark underlay, and the beam's luminance is
                  notched behind this band (headerBandPx below), so
                  CACHE DECRYPTED reads clean at every reveal frame. */}
              <div className="pointer-events-none absolute left-0 right-0 top-8 z-50 text-center">
                <div
                  aria-hidden
                  className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[76px] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
                  style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.34) 48%, rgba(0,0,0,0) 74%)' }}
                />
                <div className="relative text-xl font-black text-amber">CACHE DECRYPTED</div>
              </div>
              {/* Keyed by the revealed grant: a chained Open
                  Another can land before this overlay's exit
                  finishes, and AnimatePresence would otherwise
                  reuse the subtree — the moment must start a fresh
                  playback state machine for every open. */}
              {!(revealed.length > 1 && momentDone) && (
                <LootMoment
                  key={revealed.map((item) => item.id).join('|')}
                  items={revealed}
                  surface="stage"
                  reduced={reducedMotion}
                  fastOpen={fastOpen}
                  anchorXPct={50}
                  groundYPct={revealGroundYPct}
                  propCache
                  headerBandPx={{ top: 24, bottom: 72 }}
                  onDone={() => setMomentDone(true)}
                  holdSettled={!holdReleased}
                  onSettled={() => setMomentHeld(true)}
                  testId="cache-loot-moment"
                />
              )}
            </div>
            {!momentDone && (
              <div
                data-testid="cache-reveal-actions-slot"
                className="relative z-20 flex h-[64px] shrink-0 items-center justify-center px-4"
              >
                {momentHeld && (
                  <div data-testid="cache-reveal-hold-actions" className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setInspectOpen(true)}
                      className="min-h-[44px] px-4 py-3 rounded-xl bg-surface-raised border border-border text-text-primary font-bold text-sm whitespace-nowrap active:scale-95 transition-transform"
                    >
                      Details
                    </button>
                    {canOpenAnother && (
                      <button
                        type="button"
                        onClick={handleOpenAnother}
                        className="min-h-[44px] px-4 py-3 rounded-xl bg-amber/20 border border-amber text-amber font-bold text-sm whitespace-nowrap active:scale-95 transition-transform"
                      >
                        Open Another
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHoldReleased(true)}
                      className="min-h-[44px] px-5 py-3 rounded-xl bg-amber text-bg font-bold text-sm whitespace-nowrap active:scale-95 transition-transform"
                    >
                      Collect
                    </button>
                  </div>
                )}
              </div>
            )}
            {momentDone && (
              <div
                data-testid="cache-reveal-deck"
                className="relative z-20 flex min-h-0 w-full flex-1 flex-col"
              >
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="mx-auto w-full max-w-[480px] px-4 pb-4 pt-2">
                    {revealed.length > 1 && (
                      <div
                        data-testid="cache-reveal-batch-summary"
                        className="mb-3 flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2 text-xs font-bold text-text-secondary"
                      >
                        <span>{revealed.length} Caches Opened</span>
                        <span className="text-[11px] text-text-muted">
                          {[Rarity.Legendary, Rarity.Epic, Rarity.Rare]
                            .map((r) => {
                              const count = revealed.filter((i) => i.rarity === r).length;
                              return count > 0 ? `${count} ${r}` : null;
                            })
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                    )}
                    <div className="space-y-3">
                      {visibleItems.map((item, i) => (
                        <GearItemCard
                          key={item.id}
                          item={item}
                          action={itemActions[item.id] ?? 'none'}
                          canEquip={resolveEquipSlot(item, loadoutSlots) !== null}
                          synergyChips={buildRevealSynergyChips(item, synergyCtx)}
                          breakpointChip={buildRevealBreakpointChip(item, synergyCtx.equippedItems)}
                          onEquip={() => void handleEquip(item)}
                          onSendToMarket={() => handleSendToMarket(item)}
                          onScrap={() => handleScrap(item, i)}
                          onLockToggle={() => handleLockToggle(item, i)}
                        />
                      ))}
                      {visibleItems.length === 0 && (
                        <div className="text-text-muted text-sm text-center py-8">
                          All items collected.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div
                  data-testid="cache-reveal-deck-actions"
                  className="relative z-20 shrink-0 border-t border-border/60 bg-bg/95 px-4 py-3"
                >
                  <div className="mx-auto flex w-full max-w-[480px] items-center justify-center gap-3">
                    {canOpenAnother && (
                      <button
                        type="button"
                        onClick={handleOpenAnother}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-amber/20 border border-amber text-amber font-bold text-sm whitespace-nowrap active:scale-95 transition-transform"
                      >
                        Open Another
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={close}
                      className="min-h-[44px] px-6 py-2 rounded-xl bg-amber text-bg font-bold text-sm whitespace-nowrap active:scale-95 transition-transform"
                    >
                      Collect
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Details (owner ruling, 2026-11-20): the held reveal's full
          read is the canonical inspect sheet, portaled above the
          reveal overlay. It opens and closes over the held reveal —
          the moment underneath is never unmounted or released, so
          closing the sheet returns to the reveal exactly as it was. */}
      <GearInspectSheet
        item={inspectedRevealItem}
        open={inspectOpen && !!revealed}
        onClose={() => setInspectOpen(false)}
        contextLabel="Cache Reveal"
      />

      {/* Audit UX-01: equip confirmation + UNDO, same toast the
          loadout panel uses. Portaled, so it rides above the reveal
          overlay too. */}
      <SwapUndoToast
        visible={!!equipUndo}
        itemName={equipUndo?.itemName ?? ''}
        previousName={equipUndo?.previousId ? inventory.items.find((i) => i.id === equipUndo.previousId)?.name ?? null : null}
        onUndo={() => void handleEquipUndo()}
        onDismiss={() => setEquipUndo(null)}
      />
    </div>
  );
};

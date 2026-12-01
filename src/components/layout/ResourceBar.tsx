/**
 * ResourceBar — THE STRIP (DESIGN.md §1; drift-fix F1, 2026-11-02).
 *
 * One single-row resource bar on every tab: credits · scrap ·
 * keys · cores · loot, the XP bar fused as a hairline on
 * the bottom edge, the level chip at the right, and the settings
 * gear as the Strip's one allowed resident beside the wallet
 * (DESIGN.md §1; Settings' canonical home stays Hunter → Account).
 * The wallet prints exactly once anywhere in the app.
 *
 * This replaces the six-card grid the fidelity audit found still
 * standing in for the Strip (FIDELITY-AUDIT.md finding #1): two
 * rows of skewed 46px chips consumed ~20–25% of every screen
 * before any content. The anatomy follows the approved v2 mocks
 * (m25-home / m39-buy / m36-hunter — the Strip reads identically
 * on every tab): small pixel icons + values on one line, the
 * fragment count as a micro directly after the key value, the
 * equipped fraction as a micro after the loot value, SCRAP
 * carrying the one visible text label (its icon is the least
 * distinct), LV + the level value closing the row.
 *
 * Phone-width contract (device feedback r2 — the values on this
 * bar were the original "85 cre…" truncation report): a value
 * NEVER truncates, clips, or shrinks. Values render at 13px,
 * micro counts and labels at the 11px floor (DESIGN.md §5),
 * every segment is shrink-0 with whitespace-nowrap, and the
 * formatter bounds every value to ≤6 glyphs
 * (src/lib/ui/formatValue.ts) so the row fits at the 412px
 * reference width with ordinary balances. If an extreme balance
 * set still cannot fit honestly, the row SCROLLS horizontally
 * (the owner's scroll-don't-shrink law, DESIGN.md §6) — the type
 * never drops below the floor to force a fit. (Home variant,
 * 2026-11-10: the docked vehicle chip's name is the one part
 * that yields — see the VEHICLE CHIP note below — so the
 * Home row fits at 390px without reaching the scroll.)
 *
 * Host-independence (F3 fix pass, 2026-11-02): the row's gap is
 * pinned as gap-1.5 (0.375rem) in the component, never gap-2.
 * The .bl-page density layer (index.css) remaps gap-2 to
 * --cc-gap-sm (0.375rem) on pages that carry .bl-page — which is
 * every Strip host except Market, whose root is not a .bl-page.
 * With gap-2 the row silently rendered 2px wider per gap on
 * Market (5 gaps = 10px), and together with Market's un-normalized
 * 16px page pad the row overflowed ~13px and the level digit
 * clipped at the bar's edge. The Strip is shared chrome: its
 * geometry must not depend on the host page's density layer.
 * 0.375rem is exactly what .bl-page renders today, so the
 * bl-page hosts are pixel-unchanged by the pin.
 *
 * Every segment carries an aria-label naming the resource and
 * its full state ("Keys — 15 keys"), so the
 * resource names are always present even where the mock language
 * lets the icon speak alone. Audit DISP-01's labeled-micro rule
 * is honored in that pairing: each micro sits directly after the
 * value it qualifies, on the same baseline, named in its label.
 *
 * Assumption-gaps G4 (2026-11-02): the SLOTS fraction micro's
 * denominator is taught at the counter's destination surface,
 * NOT on the Strip. A visible SLOTS label was measured in this
 * slice (fresh-guest fixture, 412×915): the row's scrollWidth
 * grew 384 → 455 against a 382 clientWidth, pushing the LV
 * segment — the row's closer — off-screen at rest, the exact
 * failure the F3 pass fixed. The one-line law (§5/§6) leaves no
 * honest room, so the teaching lives where the count is spent:
 * the Loadout header prints "{n}/7 Gear slots" over the
 * seven-slot constellation (ActionLoadout). The aria-labels
 * above carry the same names for non-sighted players.
 * (0082 retired the FRAGS micro with the fragment currency
 * itself: the keys chip now prints the whole-key count alone.)
 *
 * Audit UX-04: until the first server profile lands
 * (playerSlice.profileLoaded), the bar renders a skeleton strip
 * with the same geometry — never the store's placeholder numbers,
 * which read as a fresh account's false zeros.
 *
 * Eye-leading (2026-11-04): every counted value on the bar
 * pulses when it RISES — gain-green flash + pop + its own tint's
 * glow, tiered full/micro with a 900ms coalesce, silent on
 * decreases (the engine is src/lib/ui/stripPulse.ts; DESIGN.md
 * §10). The layout is untouched by the beat: it rides the
 * existing digits, transform + color + shadow only.
 *
 * Placement law (0037): this bar is display-only. The rewarded-ad
 * offer used to live on the Keys chip's plus button — it moved to
 * the cache surface (ChestScreen) with the cache box lane: no ads
 * on the play screen, ever. The level segment is likewise
 * display-only on every tab — EXCEPT Home (see the home variant).
 *
 * HOME VARIANT (owner direction 2026-11-05, the two-buttons
 * package): on Home the Strip drops its cache segment (keys live
 * on the claim row's CACHE button, one print of the count per
 * surface), the LV segment becomes the level pop-up's door (the
 * claim row's level pill is retired — its XP readout duplicated
 * this bar), and the fused hairline is replaced by a real XP row:
 * the current/needed fraction plus a visible progress bar. Every
 * other tab renders the shipped Strip byte-identically.
 *
 * VEHICLE CHIP (owner decision 2026-11-10): the Home variant
 * also docks the vehicle chip (VehicleStripChip) at the loot
 * segment, immediately right of the n/7 gear fraction — the
 * vehicle is the loadout's eighth slot, riding the counter that
 * counts the other seven. It is permanent (equipped or on
 * foot), carries the belt chip's facts and remedy flip, and
 * every state doors to Gear → Loadout with the Garage expanded.
 * It replaces the chip that rode the consumables belt (and
 * vanished on foot); the belt is consumables only again.
 * Width (measured 2026-11-10 at 390px): the wallet's fixed
 * residents total ~302px and the chip's full readout ~154px,
 * so the chip is the row's one elastic resident — its root
 * is min-w-0 with basis-0 (flex-1), which is what lets its
 * NAME truncate while its icon and facts never shrink:
 * inside this row a bare min-w-0 is not enough, because
 * flexbox's min-content floor keeps an item's basis at its
 * content size until the basis itself yields. The row's
 * scroll and justify-between distribution stay exactly as
 * shipped (their pins stand in marketComposition /
 * deviceLayoutContract / visualPapercuts): with the basis
 * yielded, the free space distributes as equal gaps and
 * the chip takes whatever the wallet leaves; at the tested
 * magnitudes the row fits without scrolling and the LV
 * block stays at its right-edge post.
 *
 * DISTRIBUTION (owner feedback r4, 2026-11-05: "Up top too with
 * credits etc, space out as well to not have that awkward gap"):
 * the row used to cluster its counters at the left on the pinned
 * gap-1.5 and push the gear + LV block to the right edge with an
 * ml-auto — every spare pixel pooled in ONE dead gap in front of
 * the gear. The row now distributes ALL of its items — counters
 * and the right-end resident block alike — across its full width
 * with justify-between over the same pinned gap-1.5 floor: first
 * counter flush at the left pad, gear + LV flush at the right
 * pad, the leftover width landing as equal gaps between items.
 * The right-end block keeps its internal shape (gear resident,
 * then LV) and drops only the ml-auto — an auto margin would eat
 * the whole distribution and re-cluster the counters, which is
 * the exact layout being replaced. Host-independence is
 * preserved: the distribution is computed by the row's own flex
 * layout, gap-1.5 remains the pinned minimum (never gap-2), and
 * when an extreme balance set overflows the row, space-between
 * degrades to flex-start and the row scrolls exactly as before
 * (scroll-don't-shrink is untouched). The skeleton row carries
 * the same distribution, so the geometry never shifts when the
 * profile lands. The claim-row-look geometry probe measures the
 * strip's item positions and its largest remaining dead gap.
 *
 * All icons are §7 pixel drawings via PixelWalletIcon (the
 * visualAssets registry carries their tints); the settings gear
 * is the §7 pixel icon `cog`.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { motion, useReducedMotion } from 'framer-motion';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { PixelWalletIcon } from '@/components/pixelArt/PixelWalletIcon';
import { compactResourceValue } from '@/lib/ui/formatValue';
import { xpBarTransition } from '@/lib/animation/uiMotion';
import {
  createStripPulseTracker,
  GAIN_GREEN,
  STRIP_INK,
  type StripPulseMap,
  type StripPulseTracker,
  type ValuePulse,
} from '@/lib/ui/stripPulse';
import { buildLoadoutRows, countEquippedLoadoutSlots } from '@/lib/loadout/loadoutReadModel';
import { VehicleStripChip } from './VehicleStripChip';
import { useInventoryStore, useLoadoutStore, usePlayerStore } from '@/store';
import {
  loginStreakAnnouncement,
  loginStreakGrantKey,
  useLoginStreakStore,
} from '@/store/slices/loginStreakSlice';
import { xpToNextLevel } from '@/content/simulation';

type StripResourceId = 'credits' | 'scrap' | 'cacheKey' | 'legendaryCore' | 'loot';

interface SegmentProps {
  resourceId: StripResourceId;
  value: string | number;
  /** Visible text label (only SCRAP in the mock language). */
  label?: string;
  /** Secondary count riding the value (equipped slots). */
  micro?: string;
  /** Full spoken state for the segment (names the resource and
   *  what the micro counts, in words). */
  ariaText: string;
  /** True while the wallet tick is counting this value up. */
  ticking?: boolean;
  /** The latest increase pulse for this segment, if one fired. */
  pulse?: ValuePulse;
}

/**
 * A Strip value's digits, with the pulse beat when one fires
 * (eye-leading pass, DESIGN.md §10). The beat HOLDS its peak for
 * the first ~30% before decaying — a pure ease-out spends the
 * pop in ~150ms, faster than an eye can be led (measured on the
 * design prototype; the hold is the fix). Full ≈ 0.6s, micro ≈
 * 0.4s; the reduced-motion variant keeps the hold in the tint
 * alone (no scale, nothing travels). Without a pulse this is
 * exactly the shipped static span — the layout never changes.
 */
const ValueDigits: React.FC<{
  testId: string;
  pulse?: ValuePulse;
  children: React.ReactNode;
}> = ({ testId, pulse, children }) => {
  if (!pulse) {
    return (
      <span
        data-testid={testId}
        className="whitespace-nowrap text-[13px] font-black tabular-nums leading-none text-text-primary"
      >
        {children}
      </span>
    );
  }
  const full = pulse.tier === 'full';
  const peakScale = full ? 1.22 : 1.1;
  return (
    <span className="relative inline-flex">
      <motion.span
        key={`glow-${pulse.token}`}
        aria-hidden
        className="pointer-events-none absolute inset-0"
        initial={{
          opacity: full ? 0.9 : 0.45,
          boxShadow: `0 0 12px ${pulse.tint}`,
        }}
        animate={{
          opacity: [full ? 0.9 : 0.45, full ? 0.9 : 0.45, 0],
          boxShadow: [
            `0 0 12px ${pulse.tint}`,
            `0 0 12px ${pulse.tint}`,
            `0 0 0 ${pulse.tint}`,
          ],
        }}
        transition={{ duration: full ? 0.7 : 0.45, times: [0, 0.3, 1], ease: 'easeOut' }}
      />
      <motion.span
        key={pulse.token}
        data-testid={testId}
        data-pulse={pulse.tier}
        className="relative whitespace-nowrap text-[13px] font-black tabular-nums leading-none"
        style={{ transformOrigin: 'left center' }}
        initial={
          pulse.still ? { color: GAIN_GREEN } : { scale: peakScale, color: GAIN_GREEN }
        }
        animate={
          pulse.still
            ? { color: [GAIN_GREEN, GAIN_GREEN, STRIP_INK] }
            : { scale: [peakScale, peakScale, 1], color: [GAIN_GREEN, GAIN_GREEN, STRIP_INK] }
        }
        transition={{
          duration: pulse.still ? 0.5 : full ? 0.6 : 0.4,
          times: [0, 0.32, 1],
          ease: 'easeOut',
        }}
      >
        {children}
      </motion.span>
    </span>
  );
};

const Segment: React.FC<SegmentProps> = ({ resourceId, value, label, micro, ariaText, ticking, pulse }) => (
  <span
    data-testid={`resource-chip-${resourceId}`}
    data-ticking={ticking ? 'true' : undefined}
    role="img"
    aria-label={ariaText}
    className="flex shrink-0 items-center gap-1 whitespace-nowrap"
  >
    <PixelWalletIcon id={resourceId} size={13} className="shrink-0" />
    <ValueDigits testId={`resource-value-${resourceId}`} pulse={pulse}>
      {value}
    </ValueDigits>
    {micro && (
      <span className="whitespace-nowrap text-[11px] font-bold tabular-nums leading-none text-text-muted">
        {micro}
      </span>
    )}
    {label && (
      <span className="whitespace-nowrap text-[11px] font-black uppercase leading-none tracking-wider text-text-muted">
        {label}
      </span>
    )}
  </span>
);

/** Skeleton segment (audit UX-04): same geometry, no numbers. */
const SkeletonSegment: React.FC<{ resourceId: StripResourceId | 'level' | 'vehicle' }> = ({ resourceId }) => (
  <span
    data-testid={`resource-chip-${resourceId}-skeleton`}
    className="flex shrink-0 animate-pulse items-center gap-1.5"
    aria-hidden
  >
    <span className="h-[15px] w-[15px] bg-surface-raised" />
    <span className="h-[13px] w-8 bg-surface-raised" />
  </span>
);

interface ResourceBarProps {
  /** Optional extra class for the wrapper */
  className?: string;
  /** Opens Settings — the Strip's gear resident (DESIGN.md §1).
   *  When omitted, no gear renders. */
  onOpenSettings?: () => void;
  /** Home variant only: App navigation for the vehicle chip's
   *  doors (the Garage intent; the Vendor for cell-less refuels).
   *  Other tabs never render the chip, so they never pass it. */
  onNavigate?: (target: string) => void;
  /**
   * 'home' renders the Home variant (2026-11-05): no cache segment,
   * a tappable LV door, and the XP row instead of the hairline.
   * Every other surface keeps the default 'strip'.
   */
  variant?: 'strip' | 'home';
  /** Home variant only: the LV segment's tap (the level pop-up's door). */
  onLevelPress?: () => void;
}

export const ResourceBar: React.FC<ResourceBarProps> = ({ className = '', onOpenSettings, variant = 'strip', onLevelPress, onNavigate }) => {
  const isHome = variant === 'home';
  const player = usePlayerStore(
    useShallow((s) => ({
      profileLoaded: s.profileLoaded,
      credits: s.credits,
      scrap: s.scrap,
      cacheKeys: s.cacheKeys,
      legendaryCores: s.legendaryCores,
      level: s.level,
      xp: s.xp,
    })),
  );
  const inventoryItems = useInventoryStore((s) => s.items);
  const loadoutSlots = useLoadoutStore((s) => s.slots);
  const inventory = { items: inventoryItems };
  const loadout = { slots: loadoutSlots };

  // CONS-04: gear slots only (7) via the shared loadout read model —
  // the vehicle slot in the raw map is not gear.
  const equippedCount = countEquippedLoadoutSlots(buildLoadoutRows(loadout.slots, inventory.items));

  // The XP hairline fused to the Strip's bottom edge (DESIGN.md
  // §1): the same shipped curve the claim row's level pill reads —
  // no second XP truth.
  const xpNeeded = xpToNextLevel(player.level);
  const xpProgress = xpNeeded > 0 ? Math.min(100, (player.xp / xpNeeded) * 100) : 100;

  // Wallet tick (streak poster plate — direction B's beat):
  // while a FRESH streak grant is announcing and it carried
  // credits, the credits number counts up from the pre-grant
  // balance to the balance the player store already holds — the
  // reward is seen landing, once, in the wallet it landed in.
  // The grant key is recorded in the streak store before the
  // first frame renders, so remounts, acknowledgement-order
  // races, already-claimed replays, and later balance changes
  // never re-tick it. Reduced motion snaps to the true balance.
  const streakResult = useLoginStreakStore((s) => s.result);
  const streakResultDay = useLoginStreakStore((s) => s.resultDay);
  const streakSeenGrantKey = useLoginStreakStore((s) => s.seenGrantKey);
  const markWalletTicked = useLoginStreakStore((s) => s.markWalletTicked);
  // Read through a ref: useReducedMotion resolves a beat after
  // first paint, and the tick effect must not re-run (cancelling
  // a tick mid-flight) when the preference lands.
  const reduceMotion = useReducedMotion();
  const reduceMotionRef = useRef(false);
  useEffect(() => {
    reduceMotionRef.current = Boolean(reduceMotion);
  }, [reduceMotion]);
  const [tickDisplay, setTickDisplay] = useState<number | null>(null);
  const tickRaf = useRef<number | null>(null);

  useEffect(() => {
    // Wait for the real balance: while the profile is unloaded
    // the store holds placeholder numbers, and consuming the
    // grant key against them would spend the beat on nothing.
    if (!streakResult || !player.profileLoaded) return;
    const key = loginStreakGrantKey(streakResult, streakResultDay);
    const awarded = streakResult.granted.creditsAwarded;
    if (
      !key ||
      awarded <= 0 ||
      // True claim (0079): a held, unpaid reward never ticks the
      // wallet — the count-up belongs to money that moved. When
      // the claim lands, its profile sync raises the balance and
      // the pulse-on-increase answers it.
      streakResult.granted.claimable ||
      !loginStreakAnnouncement(streakResult, streakResultDay, streakSeenGrantKey) ||
      useLoginStreakStore.getState().tickedGrantKey === key
    ) {
      return;
    }
    markWalletTicked(key);
    const target = usePlayerStore.getState().credits;
    const from = target - awarded;
    if (reduceMotionRef.current || from < 0 || target <= from) return;
    const durationMs = 700;
    // Elapsed time is measured on the frame clock itself (the
    // first frame's timestamp is the start) — mixing in
    // performance.now() assumes the two share an origin, which
    // is not guaranteed outside a real browser frame loop.
    let startedAt: number | null = null;
    const step = (now: number) => {
      if (startedAt === null) startedAt = now;
      const t = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      setTickDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) {
        tickRaf.current = requestAnimationFrame(step);
      } else {
        tickRaf.current = null;
        setTickDisplay(null);
      }
    };
    tickRaf.current = requestAnimationFrame(step);
    return () => {
      if (tickRaf.current !== null) cancelAnimationFrame(tickRaf.current);
      tickRaf.current = null;
      setTickDisplay(null);
    };
  }, [streakResult, streakResultDay, streakSeenGrantKey, markWalletTicked, player.profileLoaded]);

  // ── Pulse-on-increase (eye-leading pass, DESIGN.md §10) ─────
  // The tracker (src/lib/ui/stripPulse.ts) watches every counted
  // value the Strip prints and fires a pulse when one RISES
  // between authoritative syncs. Decreases and same-value syncs
  // stay silent by the tracker's construction; the first loaded
  // balance is the baseline. (Master's pulse pass rode fragments
  // through a keys×1000+fragments composite; 0082 abolished the
  // fragment currency, so the key segment pulses on whole keys.)
  const pulseTrackerRef = useRef<StripPulseTracker | null>(null);
  if (pulseTrackerRef.current === null) pulseTrackerRef.current = createStripPulseTracker();
  const [pulses, setPulses] = useState<StripPulseMap>({});

  // ── Scroll hint (MWG `scrollability-affordance-hints`) ──────
  // When an extreme balance set overflows the row, the Strip
  // scrolls (scroll-don't-shrink law) — ChipRail's edge fade +
  // › glyph, copied below, makes that scroll discoverable. The
  // detection differs from ChipRail's on purpose: ChipRail's
  // in-flow IntersectionObserver sentinel cannot ride this row —
  // as a flex item of the justify-between strip it would pull
  // the LV segment off the right edge whenever the row fits.
  // Scroll metrics answer the same question (is content hidden
  // to the right?) with zero geometry change.
  const stripRef = useRef<HTMLDivElement>(null);
  const [stripOverflowing, setStripOverflowing] = useState(false);

  useEffect(() => {
    const track = stripRef.current;
    if (!track) return;
    const update = () =>
      setStripOverflowing(track.scrollLeft + track.clientWidth < track.scrollWidth - 1);
    update();
    track.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      track.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  });
  const lootCount = inventory.items.length;

  useEffect(() => {
    if (!player.profileLoaded) {
      pulseTrackerRef.current?.reset();
      return;
    }
    const fired = pulseTrackerRef.current?.observe(
      {
        credits: player.credits,
        scrap: player.scrap,
        cacheKey: player.cacheKeys,
        legendaryCore: player.legendaryCores,
        loot: lootCount,
        level: player.level,
      },
      performance.now(),
      reduceMotionRef.current,
    );
    if (fired && Object.keys(fired).length > 0) {
      setPulses((p) => ({ ...p, ...fired }));
    }
  }, [
    player.profileLoaded,
    player.credits,
    player.scrap,
    player.cacheKeys,
    player.legendaryCores,
    player.level,
    lootCount,
  ]);

  const gear = onOpenSettings ? (
    <button
      type="button"
      data-testid="strip-settings-button"
      aria-label="Settings"
      onClick={onOpenSettings}
      className="flex h-9 w-9 shrink-0 items-center justify-center text-text-muted transition-transform active:scale-[0.96]"
    >
      <PxIcon name="cog" size={17} />
    </button>
  ) : null;

  const rightEnd = (children: React.ReactNode) => (
    <span className="flex shrink-0 items-center gap-1 pl-1">
      {gear}
      {children}
    </span>
  );

  if (!player.profileLoaded) {
    // Audit UX-04: no profile yet — a skeleton strip, never the
    // store's placeholder numbers (which read as a new account's
    // false zeros). Same one-row geometry as the loaded Strip.
    return (
      <div data-testid="resource-bar-loading" className={`relative border-2 border-border bg-bg ${className}`}>
        <div data-testid="resource-bar-strip" className="flex items-center justify-between gap-1.5 overflow-hidden px-2 py-1">
          <SkeletonSegment resourceId="credits" />
          <SkeletonSegment resourceId="scrap" />
          {!isHome && <SkeletonSegment resourceId="cacheKey" />}
          <SkeletonSegment resourceId="legendaryCore" />
          <SkeletonSegment resourceId="loot" />
          {/* Home variant: a skeleton cell holds the vehicle
              chip's dock (right of the loot segment) so the
              geometry never shifts when the profile lands. */}
          {isHome && <SkeletonSegment resourceId="vehicle" />}
          {rightEnd(<SkeletonSegment resourceId="level" />)}
        </div>
        {isHome && (
          <div aria-hidden className="flex items-center gap-2 px-2 pb-1.5">
            <span className="h-[11px] w-5 animate-pulse bg-surface-raised" />
            <span className="h-[6px] flex-1 animate-pulse bg-surface-raised" />
            <span className="h-[11px] w-16 animate-pulse bg-surface-raised" />
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="resource-bar" className={`relative border-2 border-border bg-bg ${className}`}>
      <div className="relative">
      <div
        ref={stripRef}
        data-testid="resource-bar-strip"
        className="flex items-center justify-between gap-1.5 overflow-x-auto px-2 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <Segment
          resourceId="credits"
          value={compactResourceValue(tickDisplay ?? player.credits)}
          ariaText={`Credits — ${player.credits}`}
          ticking={tickDisplay !== null}
          pulse={pulses.credits}
        />
        <Segment
          resourceId="scrap"
          value={compactResourceValue(player.scrap)}
          label="Scrap"
          ariaText={`Scrap — ${player.scrap}`}
          pulse={pulses.scrap}
        />
        {/* Home variant: the cache segment leaves the Strip — the
            key count prints once on Home, on the claim row's CACHE
            button (2026-11-05). Every other tab keeps it here. */}
        {!isHome && (
          <Segment
            resourceId="cacheKey"
            value={player.cacheKeys}
            ariaText={`Keys — ${player.cacheKeys} keys`}
            pulse={pulses.cacheKey}
          />
        )}
        <Segment
          resourceId="legendaryCore"
          value={player.legendaryCores}
          ariaText={`Cores — ${player.legendaryCores} legendary cores`}
          pulse={pulses.legendaryCore}
        />
        <Segment
          resourceId="loot"
          value={inventory.items.length}
          micro={`${equippedCount}/7`}
          ariaText={`Loot — ${inventory.items.length} items, ${equippedCount} of 7 gear slots equipped`}
          pulse={pulses.loot}
        />
        {/* Home variant only (owner decision 2026-11-10): the
            vehicle chip docks at the loot segment, immediately
            right of the n/7 fraction — the vehicle is the
            loadout's eighth slot, so it rides the counter that
            counts the other seven. It leaves the consumables
            belt (consumables only again) and, unlike the belt
            chip, it is permanent: on foot it reads as the door.
            Every other tab's Strip is byte-identical. */}
        {isHome && <VehicleStripChip onNavigate={onNavigate} />}
        {rightEnd(
          isHome && onLevelPress ? (
            // Home variant: the LV segment is the level pop-up's
            // door (the claim row's level pill retired 2026-11-05 —
            // its readout duplicated this bar; the door moved to
            // the level display itself).
            <button
              type="button"
              data-testid="resource-chip-level"
              aria-label={`Level ${player.level} — open level details`}
              onClick={onLevelPress}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap transition-transform active:scale-[0.96]"
            >
              <span className="whitespace-nowrap text-[11px] font-black uppercase leading-none tracking-wider text-amber">
                LV
              </span>
              <ValueDigits testId="resource-value-level" pulse={pulses.level}>
                {player.level}
              </ValueDigits>
            </button>
          ) : (
            <span
              data-testid="resource-chip-level"
              role="img"
              aria-label={`Level — ${player.level}`}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap"
            >
              <span className="whitespace-nowrap text-[11px] font-black uppercase leading-none tracking-wider text-amber">
                LV
              </span>
              <ValueDigits testId="resource-value-level" pulse={pulses.level}>
                {player.level}
              </ValueDigits>
            </span>
          ),
        )}
      </div>
      {stripOverflowing && (
        <div
          data-testid="resource-bar-scroll-hint"
          className="pointer-events-none absolute inset-y-0 right-0 flex w-8 items-center justify-end bg-gradient-to-l from-bg to-transparent pr-1"
        >
          <span className="text-xs font-black text-text-muted">›</span>
        </div>
      )}
      </div>
      {isHome ? (
        // Home variant: the real XP row — the current/needed
        // fraction as text PLUS a visible progress bar (the claim
        // row's retired pill carried the only readable XP numbers;
        // they live here now, on the bar that owns the wallet).
        <div data-testid="resource-xp-row" className="flex items-center gap-2 px-2 pb-1.5">
          <span className="whitespace-nowrap text-[11px] font-black uppercase leading-none tracking-wider text-text-muted">
            XP
          </span>
          <div
            role="progressbar"
            aria-label={`Experience — ${player.xp} of ${xpNeeded} XP to next level`}
            aria-valuemin={0}
            aria-valuemax={xpNeeded}
            aria-valuenow={player.xp}
            className="h-[6px] min-w-[24px] flex-1 overflow-hidden border border-black/50 bg-black/40"
          >
            <motion.div
              className="h-full bg-amber"
              initial={false}
              animate={{ width: `${xpProgress}%` }}
              transition={xpBarTransition(reduceMotion)}
            />
          </div>
          <span
            data-testid="resource-xp-fraction"
            className="shrink-0 whitespace-nowrap text-[11px] font-bold tabular-nums leading-none text-text-primary"
          >
            {player.xp.toLocaleString()} / {xpNeeded.toLocaleString()} XP
          </span>
        </div>
      ) : (
        // The fused XP hairline: a faint full-width track with the
        // amber fill riding the Strip's bottom edge. It tracks the
        // bar's own width, not the scrolling row above it.
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/10">
          <motion.div
            className="h-full bg-amber"
            initial={false}
            animate={{ width: `${xpProgress}%` }}
            transition={xpBarTransition(reduceMotion)}
          />
        </div>
      )}
    </div>
  );
};

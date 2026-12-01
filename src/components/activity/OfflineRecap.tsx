/**
 * Offline Recap — the RETURN SHEET card (DESIGN.md §10)
 *
 * Rendered when the player logs back in and offline settlement returns
 * rewards. Shows a durable recap of what was earned while offline.
 * Not a transient toast — the settlement stays readable until the
 * player taps "Collect".
 *
 * Return Sheet form (redesign Wave C, DESIGN.md §3/§10): the recap
 * presents as the Return Sheet — a totals row, the absence's best
 * drop as a poster card animated on the loot ladder's own timings,
 * one primary button, and the push primer in the footer once. The
 * sheet's host is DashboardTopBar: the OFFLINE button opens it.
 *
 * Hold-and-claim (migration 0083, 2026-11-05): a roaming recap now
 * has two states. HELD — the settlement was computed and is WAITING
 * unpaid: the amounts print as held, never as banked, and the
 * primary button is the real Claim (it pays the hold exactly once
 * and this card flips to the receipt in place). RECEIPT — the
 * claim landed; the primary button is Collect (acknowledge), as
 * before. The away beacon no longer reads this card's dismissed
 * flag — it reads the server hold on the OFFLINE button. The card
 * renders whenever a settlement exists so re-opening the sheet
 * always re-reads the recap. PRESENTATION ONLY — the <5-minute
 * suppression and every settlement rule stay in the recap slice /
 * settlement modules, untouched.
 *
 * PERM-01 invariant: the push-notification primer (PushPrimerRow)
 * lives inside each variant body below — it moved WITH the recap
 * and remains the only surface that can surface a permission
 * prompt, behind its value moment and session-scoped answer.
 *
 * PR-07 enrichment (roaming variant): the Totals Row also prints
 * the consumables the away window burned (the settle/claim
 * responses' consumedConsumables — the burn is never invisible),
 * and a cap-hit settlement whose binding cap sits below the
 * Research horizon carries its remedy as a one-tap row to
 * Hunter → Research (every "no" carries its remedy).
 */

import React, { useEffect, useState } from 'react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { motion, useReducedMotion } from 'framer-motion';
import { X, Clock } from 'lucide-react';
import { PixelWalletIcon } from '@/components/pixelArt/PixelWalletIcon';
import { MaterialBadge } from '@/components/common/MaterialBadge';
import { getVisualAsset } from '@/constants/visualAssets';
import { getCraftRecipe } from '@/content/crafting';
import { recapAwayDurationMs, useOfflineRecapStore } from '@/store/slices/offlineRecapSlice';
import { earnedOfflineCapHours, RESEARCH_OFFLINE_CAP_HOURS_TOTAL } from '@/content/offlineCap';
import { CONSUMABLES } from '@/constants/consumables';
import { RARITY_RANK, lootCelebrationForRarity, lootRiseBudgetMs } from '@/lib/pixel/lootMoment';
import { celebrationEntranceProps } from '@/lib/animation/uiMotion';
import { trackReturnSummaryViewed } from '@/lib/analytics/analytics';
import type { GearItem } from '@/types/items';
import { PushPrimerRow } from './PushPrimer';

/** The most offline cap Research alone can earn (base + every
 *  Logistics & Markets grant) — the remedy row's horizon. */
export const MAX_RESEARCH_CAP_HOURS = earnedOfflineCapHours(RESEARCH_OFFLINE_CAP_HOURS_TOTAL);

/**
 * The cap-hit remedy (PR-07): the settlement hit the offline
 * cap AND the cap that bound it sits below what Research can
 * still earn — so the "no" (earnings stopped at the cap)
 * carries its remedy (Hunter → Research raises the cap).
 * At or above the Research horizon there is nothing Research
 * left to sell, and no remedy row prints.
 */
export function offlineCapRemedyApplies(capReached: boolean, capHours: number): boolean {
  return capReached && capHours > 0 && capHours < MAX_RESEARCH_CAP_HOURS;
}

/** Total consumables burned across a settlement's consumed map. */
export function consumablesUsedTotal(consumed: Record<string, number> | undefined): number {
  if (!consumed) return 0;
  return Object.values(consumed).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function RewardRow({
  icon,
  label,
  value,
  accent = 'text-amber',
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  accent?: string;
}) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="flex shrink-0 items-center">{icon}</span>
      <span className="text-xs text-zinc-400 flex-1">{label}</span>
      <span className={`text-sm font-bold tabular-nums ${accent}`}>{value}</span>
    </div>
  );
}

/**
 * The Return Sheet's totals row (§10): the absence's headline
 * numbers in one strip, read straight off the settlement — the
 * detailed reward rows below stay the itemized truth.
 */
function TotalsRow({ cells }: { cells: Array<{ label: string; value: string }> }) {
  if (cells.length === 0) return null;
  return (
    <div
      data-testid="return-totals-row"
      className="grid gap-px border-b border-amber/10 bg-amber/10 px-0"
      style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}
    >
      {cells.map((cell) => (
        <div key={cell.label} className="bg-[#14100B] px-2 py-2 text-center">
          <div className="text-sm font-black tabular-nums text-text-primary">{cell.value}</div>
          <div className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
            {cell.label}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * The absence's best drop as a POSTER CARD (§10): the highest-
 * rarity item the settlement carried, presented in the loot
 * language — its entrance runs on the loot ladder's own timings
 * for that rarity (lootCelebrationForRarity → MOVEMENT constants;
 * the ladder itself is untouched). The ladder's durationMs is a
 * HOLD inside a composite, so the poster RISES on the ladder's
 * rise budget (lootRiseBudgetMs — the risen item's own curve)
 * and then holds settled for the remainder of the beat, instead
 * of stretching the full hold into one slow ease. Reduced motion
 * collapses the rise to an instant settle.
 */
function BestDropPoster({ items }: { items: GearItem[] }) {
  const reduceMotion = useReducedMotion();
  if (items.length === 0) return null;
  const best = items.reduce((a, b) => (RARITY_RANK[b.rarity] > RARITY_RANK[a.rarity] ? b : a));
  const celebration = lootCelebrationForRarity(best.rarity);
  const color = celebration.color;
  const dps = 'damagePerSecond' in best ? best.damagePerSecond : null;
  const riseFrac = lootRiseBudgetMs(celebration.durationMs) / celebration.durationMs;
  return (
    <motion.div
      data-testid="return-best-drop"
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.96 }}
      animate={
        reduceMotion
          ? { opacity: 1, y: 0, scale: 1 }
          : { opacity: [0, 1, 1], y: [28, 0, 0], scale: [0.96, 1, 1] }
      }
      transition={{
        duration: reduceMotion ? 0 : celebration.durationMs / 1000,
        times: [0, riseFrac, 1],
        ease: 'easeOut',
      }}
      className="mx-5 mt-3 border-2 bg-black/40"
      style={{
        borderColor: color,
        boxShadow:
          celebration.tier === 'grand' || celebration.tier === 'legendary'
            ? `0 0 18px ${color}55, inset 0 0 12px ${color}22`
            : undefined,
      }}
    >
      <div className="h-[3px] w-full" style={{ backgroundColor: color }} aria-hidden />
      <div className="px-3 py-2.5">
        <div
          className="text-[11px] font-black uppercase tracking-[0.14em]"
          style={{ color }}
        >
          Best drop
        </div>
        <div className="mt-0.5 truncate text-base font-black" style={{ color }}>
          {best.name}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-zinc-300">
          <span
            className="border px-1.5 py-0.5"
            style={{ borderColor: `${color}88`, color }}
          >
            {best.rarity}
          </span>
          <span className="border border-zinc-600 px-1.5 py-0.5">Lv {best.level}</span>
          {typeof dps === 'number' && (
            <span className="border border-zinc-600 px-1.5 py-0.5 tabular-nums">
              {Math.round(dps)} DPS
            </span>
          )}
          {best.affixes.length > 0 && (
            <span className="border border-zinc-600 px-1.5 py-0.5">
              {best.affixes.length} affix{best.affixes.length === 1 ? '' : 'es'}
            </span>
          )}
          {items.length > 1 && (
            <span className="text-zinc-500">+{items.length - 1} more drop{items.length === 2 ? '' : 's'}</span>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export function OfflineRecapCard({
  onDone,
  onNavigate,
}: {
  onDone?: () => void;
  /** App navigation for the cap remedy's door (Hunter → Research). */
  onNavigate?: (screen: string) => void;
}) {
  const { lastSettlement, dismiss } = useOfflineRecapStore();
  const [claiming, setClaiming] = useState(false);
  const [claimFailed, setClaimFailed] = useState(false);
  const reduceMotion = useReducedMotion();
  const cardEntrance = celebrationEntranceProps(reduceMotion);

  useEffect(() => {
    if (!lastSettlement) return;
    const awayMs = recapAwayDurationMs(lastSettlement);
    const awayMinutes =
      typeof awayMs === 'number' && Number.isFinite(awayMs)
        ? Math.max(0, Math.round(awayMs / 60_000))
        : 0;
    const isRoaming = !('crafting' in lastSettlement) && !('extraction' in lastSettlement);
    const hadHold = isRoaming && lastSettlement.held === true;
    const capHit = isRoaming ? Boolean(lastSettlement.capReached) : false;
    const dedupeKey = 'crafting' in lastSettlement
      ? `craft:${lastSettlement.crafting.advancedMs}:${lastSettlement.crafting.jobsCompleted}:${lastSettlement.crafting.xpAwarded}`
      : 'extraction' in lastSettlement
        ? `extract:${lastSettlement.extraction.advancedMs}:${lastSettlement.extraction.passesCompleted}:${lastSettlement.extraction.xpAwarded}`
        : `roam:${lastSettlement.startTick}:${lastSettlement.endTick}:${lastSettlement.elapsedMs}`;
    trackReturnSummaryViewed(
      { away_minutes: awayMinutes, had_hold: hadHold, cap_hit: capHit },
      dedupeKey,
    );
  }, [lastSettlement]);

  if (!lastSettlement) return null;

  // "Collect" acknowledges the settlement and lets the host close
  // the sheet. (Dismissing a HELD recap pays nothing and loses
  // nothing — the hold stays on the server and the OFFLINE button
  // keeps showing it.)
  const acknowledge = () => {
    dismiss();
    onDone?.();
  };

  // The Claim (0083): pay the held settlement. On success the recap
  // store flips to the receipt and this card re-renders as the paid
  // Return Sheet; on failure the hold is untouched server-side and
  // the button offers the retry.
  const claim = async () => {
    if (claiming) return;
    setClaiming(true);
    setClaimFailed(false);
    const { claimOfflineEarnings } = await import('@/lib/activity/activitySettlement');
    const receipt = await claimOfflineEarnings({});
    setClaiming(false);
    if (!receipt) setClaimFailed(true);
  };

  // Craft settlement (0024): the away time went to the benches, not
  // the wilds — render the crafting section (completions the server
  // settled under the offline cap, flag F5).
  if ('crafting' in lastSettlement) {
    const c = lastSettlement.crafting;
    return (
      <motion.div
        {...cardEntrance}
        className="bl-card w-full overflow-hidden"
      >
        <div className="px-5 pt-5 pb-3 border-b border-amber/10">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-black text-amber tracking-tight">
                While You Were Away
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">The benches never clocked out</p>
            </div>
            <button onClick={acknowledge} className="bl-secondary p-1.5 rounded" aria-label="Dismiss">
              <X className="w-4 h-4" size={16} />
            </button>
          </div>
        </div>
        <div className="px-5 py-3 space-y-1 border-b border-amber/10">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber" size={16} />
            <span className="text-sm text-zinc-300">
              Bench time settled under your {c.capHours}h offline cap
            </span>
          </div>
          <div className="text-xs text-zinc-500">
            {c.jobsCompleted} job{c.jobsCompleted === 1 ? '' : 's'} finished · {c.completions.length} unit
            {c.completions.length === 1 ? '' : 's'} completed
          </div>
        </div>
        <TotalsRow
          cells={[
            ...(c.xpAwarded > 0 ? [{ label: 'Crafting XP', value: `+${formatNumber(c.xpAwarded)}` }] : []),
            { label: 'Jobs finished', value: String(c.jobsCompleted) },
            { label: 'Units', value: String(c.completions.length) },
          ]}
        />
        <div className="px-5 py-3 space-y-1">
          {c.xpAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="xp" size={17} />}
              label="Crafting XP"
              value={`+${formatNumber(c.xpAwarded)}`}
              accent="text-purple-400"
            />
          )}
          {c.completions.slice(0, 8).map((completion, i) => {
            const name =
              getCraftRecipe(String(completion.recipeId ?? ''))?.name ?? 'Crafted unit';
            const detail =
              typeof completion.quality === 'number'
                ? `${completion.quality}% quality`
                : typeof completion.outputMaterial === 'string'
                  ? `${getVisualAsset('material', completion.outputMaterial).label} ×${String(completion.outputQuantity ?? 0)}`
                  : typeof completion.rarity === 'string'
                    ? `${completion.rarity} frame`
                    : 'completed';
            return (
              <RewardRow
                key={`craft-${i}`}
                icon={<PixelWalletIcon id="loot" size={17} />}
                label={name}
                value={detail}
                accent="text-green-400"
              />
            );
          })}
          {c.completions.length === 0 && (
            <p className="text-xs text-zinc-500 text-center">
              Nothing finished this time — the benches are still chewing on the jobs.
            </p>
          )}
        </div>
        <PushPrimerRow />
        <div className="px-5 pb-5 pt-2">
          <button onClick={acknowledge} className="w-full bl-primary text-sm font-black py-2">
            Collect
          </button>
        </div>
      </motion.div>
    );
  }

  // Extraction settlement (0033): the away time went to the dig
  // site — render the extraction section: passes finalized under
  // the offline cap, their XP, and the finds the passes brought in.
  if ('extraction' in lastSettlement) {
    const x = lastSettlement.extraction;
    const findRows = [
      ...Object.entries(x.materials).map(([id, qty]) => ({ id, qty, kind: 'material' as const })),
      ...Object.entries(x.essences).map(([id, qty]) => ({ id, qty, kind: 'essence' as const })),
    ].sort((a, b) => b.qty - a.qty);
    return (
      <motion.div
        {...cardEntrance}
        className="bl-card w-full overflow-hidden"
      >
        <div className="px-5 pt-5 pb-3 border-b border-amber/10">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-black text-amber tracking-tight">
                While You Were Away
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">The site never stopped digging</p>
            </div>
            <button onClick={acknowledge} className="bl-secondary p-1.5 rounded" aria-label="Dismiss">
              <X className="w-4 h-4" size={16} />
            </button>
          </div>
        </div>
        <div className="px-5 py-3 space-y-1 border-b border-amber/10">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber" size={16} />
            <span className="text-sm text-zinc-300">
              Site time settled under your {x.capHours}h offline cap
            </span>
          </div>
          <div className="text-xs text-zinc-500">
            {x.passesCompleted} pass{x.passesCompleted === 1 ? '' : 'es'} completed
          </div>
        </div>
        <TotalsRow
          cells={[
            ...(x.xpAwarded > 0 ? [{ label: 'Extraction XP', value: `+${formatNumber(x.xpAwarded)}` }] : []),
            { label: 'Passes', value: String(x.passesCompleted) },
            {
              label: 'Finds',
              value: String(findRows.reduce((sum, f) => sum + f.qty, 0)),
            },
          ]}
        />
        <div className="px-5 py-3 space-y-1">
          {x.xpAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="xp" size={17} />}
              label="Extraction XP"
              value={`+${formatNumber(x.xpAwarded)}`}
              accent="text-purple-400"
            />
          )}
          {findRows.slice(0, 8).map((find) => (
            <RewardRow
              key={`extract-${find.kind}-${find.id}`}
              icon={<PixelWalletIcon id="loot" size={17} />}
              label={find.id}
              value={`×${find.qty}`}
              accent="text-green-400"
            />
          ))}
          {findRows.length === 0 && (
            <p className="text-xs text-zinc-500 text-center">
              No passes finished this time — the current pass is still running.
            </p>
          )}
        </div>
        <PushPrimerRow />
        <div className="px-5 pb-5 pt-2">
          <button onClick={acknowledge} className="w-full bl-primary text-sm font-black py-2">
            Collect
          </button>
        </div>
      </motion.div>
    );
  }

  const s = lastSettlement;
  const consumablesUsed = consumablesUsedTotal(s.consumedConsumables);
  const capRemedy = offlineCapRemedyApplies(s.capReached, s.capHours);
  const hasRewards =
    s.rewards.creditsAwarded > 0 ||
    s.rewards.scrapAwarded > 0 ||
    s.rewards.xpAwarded > 0 ||
    s.rewards.cacheKeysAwarded > 0 ||
    Object.keys(s.rewards.materials).length > 0 ||
    Object.keys(s.rewards.essences).length > 0 ||
    (s.autoSalvage != null && s.autoSalvage.salvaged_count > 0) ||
    consumablesUsed > 0 ||
    s.items.length > 0;
  // Hold-and-claim (0083): a HELD recap's amounts are waiting, not
  // banked — claimable when anything in it would actually pay
  // (kills included: a tiny window can leave only kills payable,
  // its credit/XP fractions banked as remainders).
  const held = s.held === true;
  const claimable = held && (hasRewards || s.rewards.killsRecorded > 0);
  // Auto-salvage (0080): what the rule turned this settlement's
  // matching drops into — printed as its own row so the conversion
  // is never invisible in the recap.
  const autoSalvageValue = s.autoSalvage
    ? [
        ...(s.autoSalvage.scrap_award > 0 ? [`+${formatNumber(s.autoSalvage.scrap_award)} scrap`] : []),
        ...Object.entries(s.autoSalvage.materials).map(([mat, n]) => `+${n} ${mat}`),
        ...(s.autoSalvage.cores_award > 0 ? [`+${s.autoSalvage.cores_award} cores`] : []),
      ].join(' · ')
    : '';

  return (
    <motion.div
      {...cardEntrance}
      className="bl-card w-full overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-3 border-b border-amber/10">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-black text-amber tracking-tight">
              While You Were Away
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">{s.areaName}</p>
          </div>
          <button
            onClick={acknowledge}
            className="bl-secondary p-1.5 rounded"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" size={16} />
          </button>
        </div>
      </div>

      {/* Time away & cap info */}
      <div className="px-5 py-3 space-y-1 border-b border-amber/10">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber" size={16} />
          <span className="text-sm text-zinc-300">
            Away for <span className="font-bold text-white">{s.timeAway}</span>
          </span>
          {s.capReached && (
            <span className="text-[10px] bg-amber/20 text-amber px-1.5 py-0.5 rounded font-bold">
              CAPPED
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-4 w-4 items-center text-amber/60"><PxIcon name="bolt" size={13} /></span>
          <span className="text-xs text-zinc-500">
            {formatNumber(s.ticksSettled)} ticks settled
            {s.capReached && (
              <span className="text-zinc-600">
                {' '}
                · capped at {s.capHours}h · {formatNumber(s.startTick)} → {formatNumber(s.endTick)}
              </span>
            )}
          </span>
        </div>
        {held && (
          <p data-testid="return-held-note" className="text-xs font-bold text-amber">
            {claimable
              ? 'Held by the Chef — not in your wallet yet. Claim below to bank it.'
              : 'Held by the Chef — nothing payable in this stretch.'}
          </p>
        )}
        {capRemedy && (
          <button
            type="button"
            data-testid="return-cap-remedy"
            onClick={() => onNavigate?.('research')}
            className="flex w-full items-center justify-between gap-2 pt-1 text-left"
            aria-label={`Offline cap hit at ${s.capHours} hours. Research raises the cap to ${MAX_RESEARCH_CAP_HOURS} hours. Opens Hunter, Research.`}
          >
            <span className="text-xs font-bold text-amber">
              Cap hit at {s.capHours}h — Research raises it to {MAX_RESEARCH_CAP_HOURS}h
            </span>
            <PxIcon name="chevR" size={14} />
          </button>
        )}
      </div>

      {/* Totals row + best-drop poster (the Return Sheet form) */}
      <TotalsRow
        cells={[
          ...(s.rewards.creditsAwarded > 0
            ? [{ label: 'Credits', value: `+${formatNumber(s.rewards.creditsAwarded)}` }]
            : []),
          ...(s.rewards.scrapAwarded > 0
            ? [{ label: 'Scrap', value: `+${formatNumber(s.rewards.scrapAwarded)}` }]
            : []),
          ...(s.rewards.xpAwarded > 0
            ? [{ label: 'XP', value: `+${formatNumber(s.rewards.xpAwarded)}` }]
            : []),
          ...(s.rewards.cacheKeysAwarded > 0
            ? [{ label: 'Cache Keys', value: `+${s.rewards.cacheKeysAwarded}` }]
            : []),
          ...(consumablesUsed > 0
            ? [{ label: 'Consumables', value: String(consumablesUsed) }]
            : []),
        ]}
      />
      <BestDropPoster items={s.items} />

      {/* Rewards */}
      {hasRewards ? (
        <div className="px-5 py-3 space-y-1">
          {s.rewards.creditsAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="credits" size={17} />}
              label="Credits"
              value={`+${formatNumber(s.rewards.creditsAwarded)}`}
              accent="text-amber"
            />
          )}
          {s.rewards.scrapAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="scrap" size={17} />}
              label="Scrap"
              value={`+${formatNumber(s.rewards.scrapAwarded)}`}
              accent="text-zinc-300"
            />
          )}
          {s.rewards.xpAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="xp" size={17} />}
              label="XP"
              value={`+${formatNumber(s.rewards.xpAwarded)}`}
              accent="text-purple-400"
            />
          )}
          {s.rewards.cacheKeysAwarded > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="cacheKey" size={17} />}
              label="Cache Keys"
              value={`+${s.rewards.cacheKeysAwarded}`}
              accent="text-cyan-400"
            />
          )}
          {Object.entries(s.consumedConsumables ?? {})
            .filter(([, count]) => count > 0)
            .map(([id, count]) => (
              <RewardRow
                key={`con-${id}`}
                icon={<PixelWalletIcon id="loot" size={17} />}
                label={`${CONSUMABLES[id]?.name ?? id} used`}
                value={`×${count}`}
                accent="text-zinc-300"
              />
            ))}
          {s.standing && s.standing.points > 0 && (
            <RewardRow
              icon={<PixelWalletIcon id="masteryPoint" size={17} />}
              label={`${s.standing.manufacturer} Standing`}
              value={`+${s.standing.points}`}
              accent="text-emerald-400"
            />
          )}
          {s.autoSalvage && s.autoSalvage.salvaged_count > 0 && (
            <RewardRow
              icon={<PxIcon name="recycle" size={17} />}
              label={`Auto-salvaged ${s.autoSalvage.salvaged_count} item${s.autoSalvage.salvaged_count === 1 ? '' : 's'}`}
              value={autoSalvageValue}
              accent="text-amber"
            />
          )}
          {Object.entries(s.rewards.materials).map(([type, count]) => (
            <RewardRow
              key={`mat-${type}`}
              icon={<MaterialBadge id={type} count={count} />}
              label={getVisualAsset('material', type).label}
              value={`+${count}`}
              accent="text-blue-400"
            />
          ))}
          {Object.entries(s.rewards.essences).map(([type, count]) => (
            <RewardRow
              key={`ess-${type}`}
              icon={<MaterialBadge id={type} count={count} />}
              label={type}
              value={`+${count}`}
              accent="text-pink-400"
            />
          ))}
          {/* The gear count lives on the poster card above (the
              best drop + "+N more"); the detail rows stay the
              resource truth. */}
        </div>
      ) : (
        <div className="px-5 py-3">
          <p className="text-xs text-zinc-500 text-center">
            No offline rewards this time — the wilds stayed quiet.
          </p>
        </div>
      )}

      {/* The sheet's one primary button (§10): the Claim while the
          settlement is held (0083), Collect on the receipt. */}
      <PushPrimerRow />
      <div className="px-5 pb-5 pt-2">
        {claimable ? (
          <>
            <button
              data-testid="return-claim-button"
              onClick={() => void claim()}
              disabled={claiming}
              className="w-full bl-primary text-sm font-black py-2 disabled:opacity-60"
            >
              {claiming ? 'Claiming…' : 'Claim'}
            </button>
            {claimFailed && (
              <p data-testid="return-claim-failed" className="mt-2 text-center text-xs font-bold text-red-400">
                The claim bounced — your earnings are still held. Try again.
              </p>
            )}
          </>
        ) : (
          <button
            onClick={acknowledge}
            className="w-full bl-primary text-sm font-black py-2"
          >
            Collect
          </button>
        )}
      </div>
    </motion.div>
  );
}

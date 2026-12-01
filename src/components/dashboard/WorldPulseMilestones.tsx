/**
 * WorldPulseMilestones — the server-backed World Pulse strip
 * (migration 0109, Engagement PR-12): real verified milestones
 * from other hunters (World Boss tier breaches, the Chamber depth
 * record, Legendary drops) with one-tap Salutes, rendered inside
 * the Dashboard's existing Now panel — no new Home deck block
 * (DESIGN.md §4 Scarcity Rule).
 *
 * Presentation only: the feed is the Chef's projection
 * (GET /api/world-pulse) and a salute is an intent POST — the tip,
 * the daily cap, and the recipient are server records. A failed
 * load renders nothing: the Now panel's own feed still stands.
 * Salute states are honest: own milestones and spent salutes are
 * inert, the daily cap reads on the strip's foot line.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import type { PxIconName } from '@/lib/pixel/icons';
import {
  fetchWorldPulse,
  postWorldPulseSalute,
  type WorldPulseFeed,
  type WorldPulseMilestoneKind,
} from '@/lib/api/worldPulseService';

const KIND_ICON: Record<WorldPulseMilestoneKind, PxIconName> = {
  world_boss_tier: 'skull',
  endless_record: 'trophy',
  legendary_drop: 'star5',
};

const shortDay = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const WorldPulseMilestones: React.FC = () => {
  const [feed, setFeed] = useState<WorldPulseFeed | null>(null);
  const [salutingId, setSalutingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchWorldPulse()
      .then((data) => { if (!cancelled) setFeed(data); })
      .catch(() => { /* additive strip: a failed load renders nothing */ });
    return () => { cancelled = true; };
  }, []);

  const salute = useCallback(async (milestoneId: string) => {
    setSalutingId(milestoneId);
    try {
      const result = await postWorldPulseSalute(milestoneId);
      setFeed((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          salutes_today: result.salutes_today,
          salutes_remaining: Math.max(0, result.daily_cap - result.salutes_today),
          daily_cap: result.daily_cap,
          milestones: prev.milestones.map((m) => (m.id === milestoneId
            ? { ...m, saluted_by_me: true, salute_count: m.salute_count + (result.idempotent_replay ? 0 : 1) }
            : m)),
        };
      });
    } catch {
      // Cap/already-saluted races land here: re-read the feed so
      // the strip shows the server's standing, not a guess.
      try {
        setFeed(await fetchWorldPulse());
      } catch { /* keep the last good feed */ }
    } finally {
      setSalutingId(null);
    }
  }, []);

  if (!feed || feed.milestones.length === 0) return null;
  const capReached = feed.salutes_remaining <= 0;

  return (
    <div data-testid="world-pulse-milestones" className="space-y-1.5">
      <div className="text-[11px] font-black uppercase tracking-[0.18em] text-text-muted">World Pulse</div>
      {feed.milestones.map((m) => {
        const inert = m.is_mine || m.saluted_by_me || capReached;
        return (
          <div
            key={m.id}
            className="flex min-h-[44px] items-center gap-2 border border-border bg-surface-raised px-2 py-1.5"
          >
            <PxIcon name={KIND_ICON[m.kind]} size={16} className="shrink-0 text-amber" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-text-primary">
                <span className="font-black">{m.hunter_name}</span> {m.fact}
                {m.detail ? <span className="text-text-secondary"> · {m.detail}</span> : null}
              </div>
              <div className="text-[11px] text-text-muted">{shortDay(m.occurred_at)}</div>
            </div>
            <button
              type="button"
              disabled={inert || salutingId === m.id}
              onClick={() => { void salute(m.id); }}
              className="flex min-h-[44px] shrink-0 items-center gap-1.5 px-2 text-[11px] font-black uppercase tracking-wide text-amber disabled:text-text-muted"
              aria-label={m.is_mine ? 'Your milestone' : m.saluted_by_me ? 'Saluted' : `Salute ${m.hunter_name}`}
            >
              Salute{m.salute_count > 0 ? ` ${m.salute_count}` : ''}
            </button>
          </div>
        );
      })}
      <div className="text-[11px] text-text-muted">
        {capReached
          ? `Salutes spent for today · resets at UTC midnight`
          : `${feed.salutes_remaining} of ${feed.daily_cap} salutes left today · a salute sends ${feed.tip_credits} cr to the hunter`}
      </div>
    </div>
  );
};

export default WorldPulseMilestones;

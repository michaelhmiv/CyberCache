/**
 * Return Sheet facts (PR-07) — the pure derivations the roaming
 * Return Sheet's enrichment prints, kept out of the component so
 * they can be pinned without rendering it.
 *
 * Both read server facts only: the settlement's own consumed
 * map (the Chef's consumable engine burned these across the
 * away window — settle and claim responses both carry it) and
 * its cap pair (capReached / capHours) against the offline-cap
 * ladder Research owns (src/content/offlineCap.ts).
 */
import { earnedOfflineCapHours, RESEARCH_OFFLINE_CAP_HOURS_TOTAL } from '@/content/offlineCap';

/** The most offline cap Research alone can earn (base + every
 *  Logistics & Markets grant) — the remedy row's horizon. */
export const MAX_RESEARCH_CAP_HOURS = earnedOfflineCapHours(RESEARCH_OFFLINE_CAP_HOURS_TOTAL);

/**
 * The cap-hit remedy: the settlement hit the offline cap AND
 * the cap that bound it sits below what Research can still
 * earn — so the "no" (earnings stopped at the cap) carries its
 * remedy (Hunter → Research raises the cap). At or above the
 * Research horizon there is nothing Research left to sell, and
 * no remedy prints.
 */
export function offlineCapRemedyApplies(capReached: boolean, capHours: number): boolean {
  return capReached && capHours > 0 && capHours < MAX_RESEARCH_CAP_HOURS;
}

/** Total consumables burned across a settlement's consumed map. */
export function consumablesUsedTotal(consumed: Record<string, number> | undefined): number {
  if (!consumed) return 0;
  return Object.values(consumed).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

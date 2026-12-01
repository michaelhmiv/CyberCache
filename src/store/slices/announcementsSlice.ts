/**
 * Announcements store — the shared eye-leading mechanism for
 * ORPHAN EVENTS (eye-leading pass, 2026-11-04; DESIGN.md §9):
 * earning moments that have no point-of-action surface of their
 * own. The grammar is the one the streak announcement shipped
 * with — past tense, pulse-until-acknowledged, opens the
 * destination — rehoused here for the events that genuinely are
 * past-tense facts:
 *
 *  1. MARKET SALE PROCEEDS (first citizen). A listing sells
 *     while the seller is anywhere — or away — and until this
 *     slice the proceeds surfaced NOWHERE: no chip, toast, or
 *     badge existed; the only record was Sell → History, which
 *     the seller had to think to open. The signal is a real
 *     server read, not a poll: the unified activity log
 *     (GET /api/activity-log/me, kind=market) carries each sale
 *     with the proceeds the seller was actually credited
 *     (price − fee + any Silver Tongue uplift, proven by the
 *     sale's own accept rows). A persisted watermark remembers
 *     which sales have been seen; sales newer than it announce,
 *     aggregated into one chip ("Sold · +1,250 cr").
 *
 *  2. BENCH-READY (second citizen). A bench job completes while
 *     the player is elsewhere. The workshop store's refresh is
 *     the one place new server views land, and it hands each
 *     view here: a completion is news when the job was seen
 *     active earlier this session, or it completed inside the
 *     freshness window (the same rule the analytics observer
 *     uses, so the two never disagree about what a completion
 *     is). If the bench itself is in view (the Workshop screen
 *     is mounted), the completion already reads there — no chip.
 *
 *  3. DISPATCH-READY (third citizen, PR-07). A dispatch crew
 *     returns while the player is elsewhere and its payout waits
 *     on a recall tap in the Dispatch bay — until this citizen
 *     the only surface was the bay itself. The signal is the
 *     dispatch board's own server read (getDispatchState): a
 *     mission is ready when it is still 'active' and its ends_at
 *     has passed. News follows the bench rule — a mission seen
 *     out earlier this session that has since returned, or one
 *     that returned inside the freshness window; a session guard
 *     keeps a waiting crew from re-announcing on every read.
 *
 *  4. DEEP DELVE WARNING (fourth citizen, PR-07). A standing
 *     warning, not an event: while the live delve is a Deep
 *     Delve whose gear factor sits below ×0.80, the delve pays
 *     as Surface (ExtractRundown's own derivation, lifted here
 *     so the claim row can carry it too). It presents until
 *     acknowledged or until the factor moves; acknowledging
 *     suppresses that exact factor, so a further slide re-arms
 *     the warning and a recovery clears it.
 *
 * Baseline rule (shared with the Strip pulse): the FIRST sales
 * read establishes the watermark silently — opening the app
 * never replays a backlog of old sales as news. Announcements
 * live in this store (not in any screen), so they survive tab
 * switches and present when Home next renders; the claim row
 * shows at most one at a time, in the queue's priority order:
 * Sold (money banked), the Deep Delve warning (a live delve is
 * bleeding value now), dispatch-ready (money waiting), then
 * bench-ready (the owner's original order, extended by PR-07).
 */
import { create } from 'zustand';
import { fetchActivityLog, type ActivityRecord } from '@/lib/api/activityLogService';
import type { ChefDispatchMission, ChefExtractionState } from '@/lib/chef/chefClient';

export interface SoldAnnouncement {
  /** How many sales the chip aggregates. */
  count: number;
  /** Total credits actually credited across those sales. */
  totalProceeds: number;
  /** The sold item's name when exactly one sale is aggregated. */
  itemName: string | null;
}

export interface BenchAnnouncement {
  /** How many jobs completed in this announcement. */
  count: number;
  /** The most recent completed job's name. */
  latestName: string | null;
}

export interface DispatchAnnouncement {
  /** How many returned crews wait on a recall. */
  count: number;
}

export interface DelveAnnouncement {
  /** The live delve's gear factor (below the ×0.80 Deep Delve floor). */
  gearFactor: number;
}

/** Which announcement the claim row shows (priority: Sold, the
 *  live delve warning, dispatch-ready, bench-ready). */
export type VisibleAnnouncement = 'sold' | 'delve' | 'dispatch' | 'bench' | null;

export function visibleAnnouncement(state: {
  sold: SoldAnnouncement | null;
  bench: BenchAnnouncement | null;
  dispatch?: DispatchAnnouncement | null;
  delve?: DelveAnnouncement | null;
}): VisibleAnnouncement {
  if (state.sold) return 'sold';
  if (state.delve) return 'delve';
  if (state.dispatch) return 'dispatch';
  if (state.bench) return 'bench';
  return null;
}

/** A dispatch mission is READY when the board still shows it
 *  active (unsettled) and its return time has passed — the crew
 *  is back and the payout waits on the player's recall. */
export function dispatchMissionReady(mission: ChefDispatchMission, now: number): boolean {
  if (mission.status !== 'active') return false;
  const endsAt = Date.parse(mission.ends_at);
  return Number.isFinite(endsAt) && endsAt <= now;
}

/** The Deep Delve warning derivation — ExtractRundown's own
 *  formula (the pass method is deep and the preview's gear
 *  factor sits below ×0.80), shared so the claim row and the
 *  rundown never disagree about when the delve is degraded. */
export function deepDelveWarning(state: ChefExtractionState | null): DelveAnnouncement | null {
  if (!state || !state.hasState) return null;
  if (state.passMethod !== 'deep') return null;
  const gearFactor = state.preview?.gearFactor ?? 1;
  if (gearFactor >= 0.8) return null;
  return { gearFactor };
}

/** The credited amount for one sold record: the accept rows'
 *  proven proceeds when present; else price − fee (a sale with
 *  no provable fee credited at its price — the pre-fee era's
 *  shape, and the only honest reading of a missing fee). */
export function soldProceeds(record: ActivityRecord): number {
  const market = record.market;
  if (!market) return 0;
  if (typeof market.proceedsCredits === 'number') return market.proceedsCredits;
  return market.priceCredits - (market.feeCredits ?? 0);
}

interface SalesWatermark {
  /** ISO timestamp of the newest seen sale. */
  at: string;
  /** Record ids of seen sales AT that exact timestamp. */
  ids: string[];
}

const SALES_WATERMARK_KEY = 'cybercache.salesSeen.v1';

function readWatermark(): SalesWatermark | null {
  try {
    const raw = localStorage.getItem(SALES_WATERMARK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SalesWatermark>;
    if (typeof parsed.at !== 'string' || !Array.isArray(parsed.ids)) return null;
    return { at: parsed.at, ids: parsed.ids.filter((i): i is string => typeof i === 'string') };
  } catch {
    return null;
  }
}

function writeWatermark(wm: SalesWatermark): void {
  try {
    localStorage.setItem(SALES_WATERMARK_KEY, JSON.stringify(wm));
  } catch {
    // Storage unavailable (private mode): the session-level
    // announced-id guard below still prevents double-counting;
    // the announcement may simply re-derive next launch.
  }
}

/** Is this sale already covered by the watermark? */
function isSeen(record: ActivityRecord, wm: SalesWatermark): boolean {
  const at = Date.parse(record.at);
  const seenAt = Date.parse(wm.at);
  if (Number.isNaN(at) || Number.isNaN(seenAt)) return false;
  if (at < seenAt) return true;
  if (at > seenAt) return false;
  return wm.ids.includes(record.id);
}

/** Advance a watermark to cover the given (newest-first) sales. */
function coverSales(wm: SalesWatermark | null, sales: ActivityRecord[]): SalesWatermark | null {
  if (sales.length === 0) return wm;
  const newestAt = sales[0].at;
  const ids = new Set<string>();
  for (const sale of sales) {
    if (sale.at === newestAt) ids.add(sale.id);
  }
  if (wm && wm.at === newestAt) {
    for (const id of wm.ids) ids.add(id);
  }
  return { at: newestAt, ids: [...ids] };
}

function isSoldRecord(record: ActivityRecord): boolean {
  return record.kind === 'market' && record.market?.direction === 'sold';
}

/** The freshness window for a bench completion to count as news
 *  on first sight — the analytics observer's rule
 *  (CRAFT_COMPLETION_FRESH_MS), kept identical so the chip and
 *  the metrics never disagree about what a completion is. */
export const BENCH_COMPLETION_FRESH_MS = 10 * 60 * 1000;

export interface WorkshopJobObservation {
  id: string;
  name: string;
  state: 'running' | 'queued' | 'paused' | 'complete' | 'cancelled';
  completedAtMs: number | null;
}

export interface WorkshopCompletionObservation {
  jobId: string;
  name: string;
}

export interface WorkshopViewObservation {
  jobs: readonly WorkshopJobObservation[];
  recentCompletions?: readonly WorkshopCompletionObservation[];
}

interface AnnouncementsState {
  sold: SoldAnnouncement | null;
  bench: BenchAnnouncement | null;
  dispatch: DispatchAnnouncement | null;
  delve: DelveAnnouncement | null;
  /** True while the Workshop screen (the bench itself) is mounted. */
  benchInView: boolean;
  setBenchInView: (inView: boolean) => void;
  /** Read the activity log and announce any sales past the watermark. */
  checkSales: () => Promise<void>;
  /** The player has seen the sales (chip tapped, or they opened Sell → History themselves). */
  markSalesSeen: () => Promise<void>;
  acknowledgeSold: () => void;
  acknowledgeBench: () => void;
  acknowledgeDispatch: () => void;
  acknowledgeDelve: () => void;
  /** Observe one workshop server view for completions (called by the workshop store's refresh). */
  observeWorkshop: (view: WorkshopViewObservation, now?: number) => void;
  /** Read the dispatch board and announce crews that returned as news. */
  checkDispatch: (now?: number) => Promise<void>;
  /** Observe the lifted extraction view for the Deep Delve warning. */
  observeExtraction: (state: ChefExtractionState | null) => void;
}

// Session bookkeeping (module state, like the analytics
// observer's): which sales already folded into the pending
// announcement, and the bench jobs seen active / already
// reported this session.
const announcedSaleIds = new Set<string>();
const seenActiveJobs = new Set<string>();
const reportedJobs = new Set<string>();
let salesCheckInFlight = false;
// Dispatch mirrors the bench bookkeeping: missions seen out
// this session, and missions already folded into the chip.
const seenOutMissions = new Set<string>();
const announcedMissionIds = new Set<string>();
let dispatchCheckInFlight = false;
// The delve factor the player has acknowledged; the warning
// re-arms when the factor moves off this exact value.
let acknowledgedDelveFactor: number | null = null;

/** Test-only: restore pristine module state between suites. */
export function __resetAnnouncementsForTests(): void {
  announcedSaleIds.clear();
  seenActiveJobs.clear();
  reportedJobs.clear();
  salesCheckInFlight = false;
  seenOutMissions.clear();
  announcedMissionIds.clear();
  dispatchCheckInFlight = false;
  acknowledgedDelveFactor = null;
}

export const useAnnouncementsStore = create<AnnouncementsState>()((set, get) => {
  /** Fold a set of fresh sales into the pending announcement. */
  const foldSales = (fresh: ActivityRecord[]) => {
    const pending = get().sold;
    const count = (pending?.count ?? 0) + fresh.length;
    const totalProceeds =
      (pending?.totalProceeds ?? 0) + fresh.reduce((sum, r) => sum + soldProceeds(r), 0);
    for (const r of fresh) announcedSaleIds.add(r.id);
    set({
      sold: {
        count,
        totalProceeds,
        itemName: count === 1 ? (fresh[0]?.item?.name ?? pending?.itemName ?? null) : null,
      },
    });
  };

  return {
    sold: null,
    bench: null,
    dispatch: null,
    delve: null,
    benchInView: false,

    setBenchInView: (inView) => set({ benchInView: inView }),

    checkSales: async () => {
      if (salesCheckInFlight) return;
      salesCheckInFlight = true;
      try {
        const page = await fetchActivityLog({ kinds: ['market'], limit: 25 });
        const sales = page.records.filter(isSoldRecord);
        if (sales.length === 0) return;
        const wm = readWatermark();
        if (!wm) {
          // Baseline: the first read ever establishes the
          // watermark silently — no backlog replay.
          const base = coverSales(null, sales);
          if (base) writeWatermark(base);
          return;
        }
        const fresh = sales.filter((r) => !isSeen(r, wm) && !announcedSaleIds.has(r.id));
        if (fresh.length > 0) foldSales(fresh);
      } catch {
        // Announcements never surface their own failures: a
        // failed read simply means no chip this time.
      } finally {
        salesCheckInFlight = false;
      }
    },

    markSalesSeen: async () => {
      // The player opened their own trade record: everything
      // currently on the server's first page is seen by
      // definition. Clear the pending chip and move the
      // watermark past it all.
      try {
        const page = await fetchActivityLog({ kinds: ['market'], limit: 25 });
        const sales = page.records.filter(isSoldRecord);
        const wm = coverSales(readWatermark(), sales);
        if (wm) writeWatermark(wm);
      } catch {
        // If the read fails, just clear the chip — the watermark
        // stays and the next successful check re-derives honestly.
      }
      announcedSaleIds.clear();
      set({ sold: null });
    },

    acknowledgeSold: () => {
      // Acknowledging IS having seen them: clear the chip and
      // advance the watermark past the server's current sales
      // (markSalesSeen re-reads and covers), so acknowledged
      // sales never re-announce on the next check.
      void get().markSalesSeen();
    },

    acknowledgeBench: () => set({ bench: null }),

    acknowledgeDispatch: () => set({ dispatch: null }),

    acknowledgeDelve: () => {
      // Suppress the acknowledged factor exactly: the warning
      // returns only if the factor moves (a further slide) —
      // a recovery clears it in observeExtraction.
      acknowledgedDelveFactor = get().delve?.gearFactor ?? acknowledgedDelveFactor;
      set({ delve: null });
    },

    checkDispatch: async (now = Date.now()) => {
      if (dispatchCheckInFlight) return;
      dispatchCheckInFlight = true;
      try {
        const { getDispatchState } = await import('@/lib/chef/chefClient');
        const result = await getDispatchState();
        const missions = result.dispatch?.missions ?? [];
        const fresh: ChefDispatchMission[] = [];
        for (const mission of missions) {
          if (!dispatchMissionReady(mission, now)) {
            if (mission.status === 'active') seenOutMissions.add(mission.id);
            continue;
          }
          if (announcedMissionIds.has(mission.id)) continue;
          // News, bench rule: the crew was seen out this
          // session, or it returned inside the freshness window.
          const endsAt = Date.parse(mission.ends_at);
          const returnedFreshly = Number.isFinite(endsAt) && now - endsAt <= BENCH_COMPLETION_FRESH_MS;
          if (seenOutMissions.has(mission.id) || returnedFreshly) fresh.push(mission);
        }
        if (fresh.length === 0) return;
        for (const mission of fresh) announcedMissionIds.add(mission.id);
        const pending = get().dispatch;
        set({ dispatch: { count: (pending?.count ?? 0) + fresh.length } });
      } catch {
        // Announcements never surface their own failures.
      } finally {
        dispatchCheckInFlight = false;
      }
    },

    observeExtraction: (state) => {
      const warning = deepDelveWarning(state);
      if (!warning) {
        acknowledgedDelveFactor = null;
        if (get().delve) set({ delve: null });
        return;
      }
      if (acknowledgedDelveFactor === warning.gearFactor) {
        if (get().delve) set({ delve: null });
        return;
      }
      const current = get().delve;
      if (!current || current.gearFactor !== warning.gearFactor) {
        set({ delve: warning });
      }
    },

    observeWorkshop: (view, now = Date.now()) => {
      const freshNames: string[] = [];
      const isFresh = (completedAtMs: number | null) =>
        typeof completedAtMs === 'number' &&
        completedAtMs <= now + 60_000 &&
        now - completedAtMs <= BENCH_COMPLETION_FRESH_MS;

      for (const job of view.jobs) {
        if (job.state !== 'complete') {
          seenActiveJobs.add(job.id);
          continue;
        }
        if (reportedJobs.has(job.id)) continue;
        reportedJobs.add(job.id);
        if (seenActiveJobs.has(job.id) || isFresh(job.completedAtMs)) {
          freshNames.push(job.name);
        }
      }
      for (const completion of view.recentCompletions ?? []) {
        if (reportedJobs.has(completion.jobId)) continue;
        if (!seenActiveJobs.has(completion.jobId)) continue;
        reportedJobs.add(completion.jobId);
        freshNames.push(completion.name);
      }

      if (freshNames.length === 0) return;
      // The bench is on screen: the completion already reads
      // there (jobs list + recent completions). No chip.
      if (get().benchInView) return;
      const pending = get().bench;
      set({
        bench: {
          count: (pending?.count ?? 0) + freshNames.length,
          latestName: freshNames[freshNames.length - 1] ?? pending?.latestName ?? null,
        },
      });
    },
  };
});

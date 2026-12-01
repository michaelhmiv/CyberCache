import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { listEntranceProps } from '@/lib/animation/uiMotion';
import { useAuth } from '@/auth/AuthProvider';
import { useEconomyTransactLock } from '@/auth/useEconomyTransactLock';
import { useActivityStore, useLoadoutStore, useMarketStore, usePlayerStore } from '@/store';
import { useVehicleStore } from '@/store/slices/vehicleSlice';
import { fetchRepairBoard, verifiedOps } from '@/lib/api/verifiedOps';
import { formatRpcError } from '@/lib/api/rpcError';
import { buildWorkshopServiceActivity } from '@/lib/activity/activityBuilders';
import { PATCH_KIT_BASES, REPAIR_KIT_TYPES } from '@/content/repair';
import { VEHICLE_CLASSES } from '@/lib/vehicles/vehicles';
import {
  hasServiceBoardBrowseTerms,
  type ServiceBoardQuery,
} from '@/lib/market/boardQuery';
import { DEFAULT_LISTING_LIMIT } from '@/lib/market/listingQuery';

const BOARD_PAGE_SIZE = DEFAULT_LISTING_LIMIT;

const REPAIR_SORT_OPTIONS: ServiceBoardSortOption[] = [
  { value: 'newest', label: 'Sort: Newest' },
  { value: 'pay_desc', label: 'Sort: Priciest' },
  { value: 'pay_asc', label: 'Sort: Cheapest' },
  { value: 'condition', label: 'Sort: Most worn' },
  { value: 'expiring', label: 'Sort: Expiring soon' },
];
import { ServiceBoardControls, type ServiceBoardSortOption } from '@/components/market/ServiceBoardControls';
import { MarketSupplyDoor, VendorSupplyDoor } from '@/components/market/SupplyDoors';
import { BoardCallout } from '@/components/common/BoardCallout';
import { RepairBayScene } from '@/components/pixelArt/ActionScenes';
import { QuickBuyPlus } from '@/components/quickbuy/QuickBuyPlus';

/**
 * Repair Services board (mechanics & repair, migration 0025).
 *
 * The open market for vehicle repair labor: owners escrow the FULL
 * price up front, terms are fixed at posting, any mechanic accepts
 * and supplies the patch kits (price = kits + labor), and the server
 * settles payout from work actually done — full price on completion,
 * pro-rata otherwise, minus the shared market fee (destroyed). This
 * screen is a consumer only: every number it shows comes from the
 * server's board view (GET /api/repair/board) and every action is a
 * verified op. There is no NPC mechanic and no private hire — worst
 * case, you walk.
 *
 * Market-lane parity: the open postings browse with the Buy lane's
 * toolkit — server-side search / filters / sorts / pagination over
 * src/lib/market/boardQuery.ts (controls: ServiceBoardControls) —
 * and every open card carries the server's per-reader requirements
 * (kits to finish at your efficiency, your pace, escrow held, and a
 * named reason when you cannot take the job).
 */

interface RepairVehicleViewT {
  itemId: string;
  classId: string | null;
  className: string | null;
  rarity: string | null;
  conditionCurrent: number;
  conditionMax: number;
}

interface RepairKitOptionT {
  kitType: string;
  onHand: number;
  estimatedKits: number | null;
  coversTarget: boolean;
  /** Quick-buy shortfall for this kit line (QB-2), computed by the
   *  server builder: units still needed at standard quality after
   *  the reader's stock is spent. The + mounts exactly when > 0. */
  shortfallKits: number;
}

interface RepairJobRequirementsT {
  escrowCredits: number;
  canTake: boolean;
  blockers: string[];
  kitOptions: RepairKitOptionT[];
  estimatedHours: number | null;
}

interface RepairJobViewT {
  id: string;
  ownerUserId: string;
  ownerName: string | null;
  providerUserId: string | null;
  status: string;
  outcome: string | null;
  vehicle: RepairVehicleViewT | null;
  targetPoints: number;
  pointsRestored: number;
  progress: number;
  kitProgress: number;
  priceCredits: number;
  creditsPerPoint: number;
  kitType: string | null;
  kitsConsumed: Array<{ kitType: string; quality: number; pointsApplied: number }>;
  paidCredits: number | null;
  feeCredits: number | null;
  xpAwarded: number | null;
  createdAtMs: number;
  acceptedAtMs: number | null;
  completedAtMs: number | null;
  expiresAtMs: number | null;
  reclaimable: boolean;
  queuePosition: number | null;
  requirements: RepairJobRequirementsT | null;
}

interface RepairBoardViewT {
  open: RepairJobViewT[];
  openTotal: number;
  mine: RepairJobViewT[];
  work: RepairJobViewT[];
  stats: {
    medianCreditsPerPoint: number | null;
    medianSampleSize: number;
    myMasteryLevel: number;
    myJobsCompleted: number;
    myJobsAbandoned: number;
  };
  levers: {
    serviceXpPerPoint: number;
    repairAbandonWindowHours: number;
    repairListingExpiryDays: number;
    marketFeeRate: number;
  };
}

const KIT_LABELS: Record<string, string> = {
  PatchKit: 'Patch Kit',
  FieldPatchKit: 'Field Patch Kit',
  MasterPatchKit: 'Master Patch Kit',
};

function vehicleSpriteId(classId: string | null): string | null {
  // Real-item invariant: a job with no identified vehicle renders NO
  // vehicle in the bay — never a generic stand-in buggy.
  return classId ? `vehicle-${classId.replace(/_/g, '-')}` : null;
}

function vehicleLabel(job: RepairJobViewT): string {
  return job.vehicle?.className ?? 'Vehicle';
}

function fmtTimeLeft(expiresAtMs: number | null): string {
  if (!expiresAtMs) return '';
  const ms = expiresAtMs - Date.now();
  if (ms <= 0) return 'expiring…';
  const h = Math.floor(ms / 3600000);
  return h >= 24 ? `${Math.floor(h / 24)}d left` : `${h}h left`;
}

export const RepairBoard: React.FC<{
  /** App navigation for the quick-buy sheet's remedy doors. */
  onNavigate?: (screen: string) => void;
}> = ({ onNavigate }) => {
  const { user } = useAuth();
  const myId = user?.id ?? null;
  const reduceMotion = useReducedMotion();
  const consumables = usePlayerStore((s) => s.consumables);
  const vehicles = useVehicleStore((s) => s.vehicles);
  const loadout = useLoadoutStore();
  // Real-item invariant: the bay hunter carries the player's actual
  // weapon state — unequipped renders the gun-free rig.
  const hunterWeapon = loadout.getWeapon('primary') ?? loadout.getWeapon('secondary') ?? loadout.getWeapon('heavy');
  const activity = useActivityStore();

  const [board, setBoard] = useState<RepairBoardViewT | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acceptKit, setAcceptKit] = useState<Record<string, string>>({});
  const [postVehicleId, setPostVehicleId] = useState<string>('');
  const [postPrice, setPostPrice] = useState<string>('');
  const [postTarget, setPostTarget] = useState<string>('');

  // Browse state (market-lane parity): the query lives in the
  // market store so it survives tab switches; an untouched board
  // fetches unqueried (the full board, oldest first), and any
  // browse term switches fetches to paged queries of the Buy
  // lane's page size, appended by Load more.
  const boardQuery = useMarketStore((s) => s.repairBoardQuery);
  const setBoardQuery = useMarketStore((s) => s.setRepairBoardQuery);
  const browseActive = hasServiceBoardBrowseTerms(boardQuery);
  const [extraOpen, setExtraOpen] = useState<RepairJobViewT[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageArgs = useCallback(
    (offset: number): ServiceBoardQuery =>
      (browseActive ? { ...boardQuery, limit: BOARD_PAGE_SIZE, offset } : {}),
    [boardQuery, browseActive],
  );

  const refresh = useCallback(() => {
    void fetchRepairBoard(pageArgs(0))
      .then((result) => {
        setBoard(result as unknown as RepairBoardViewT);
        setExtraOpen([]);
        setError(null);
      })
      .catch((err) => setError(formatRpcError(err)))
      .finally(() => setLoading(false));
  }, [pageArgs]);

  // Mount fetch is immediate; browse changes refetch debounced
  // (the Buy lane's 200ms), restarting at page 1.
  const firstFetch = useRef(true);
  useEffect(() => {
    if (firstFetch.current) {
      firstFetch.current = false;
      refresh();
      return;
    }
    const timer = setTimeout(refresh, 200);
    return () => clearTimeout(timer);
  }, [refresh]);

  const openJobs = useMemo(
    () => [...(board?.open ?? []), ...extraOpen],
    [board, extraOpen],
  );
  const openTotal = board?.openTotal ?? 0;

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    void fetchRepairBoard(pageArgs(openJobs.length))
      .then((result) => {
        const page = result as unknown as RepairBoardViewT;
        setExtraOpen((prev) => [...prev, ...page.open]);
        setError(null);
      })
      .catch((err) => setError(formatRpcError(err)))
      .finally(() => setLoadingMore(false));
  }, [pageArgs, openJobs.length]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      refresh();
    } catch (err) {
      setError(formatRpcError(err));
    } finally {
      setBusy(false);
    }
  };

  // Guest-visibility law (2026-11-01): the board renders for every
  // session (the read accepts any JWT) — the lock sits on the
  // transact actions. A guest tapping Post / Accept / Cancel gets
  // the sign-in prompt; the server refuses the op regardless
  // (cc_post_repair_job / cc_accept_repair_job check
  // can_use_player_economy). "Work on it" is not an economy op and
  // stays on run() — a guest can never hold a job to work.
  const { locked: economyLocked, guardTransact, prompt: transactLockPrompt } = useEconomyTransactLock();
  const runTransact = (action: string, fn: () => Promise<unknown>) =>
    guardTransact(action, () => void run(fn));

  const wornVehicles = useMemo(
    () => vehicles.filter((v) => v.conditionCurrent < v.conditionMax),
    [vehicles],
  );
  const postVehicle = wornVehicles.find((v) => v.id === postVehicleId) ?? wornVehicles[0];
  const postDeficit = postVehicle ? Math.ceil(postVehicle.conditionMax - postVehicle.conditionCurrent) : 0;

  const activeWork = board?.work.find((j) => j.status === 'active') ?? null;
  const completedWork = board?.work.filter((j) => j.status === 'completed') ?? [];
  const lastCompleted = completedWork[0] ?? null;
  const sceneJob = activeWork ?? lastCompleted;

  return (
    <div className="space-y-3" data-testid="repair-board">
      <BoardCallout board="repair" />
      <div className="border border-border bg-surface/95 p-2.5 space-y-1.5">
        {/* Compressed header (drift-fix F3, mock m43): the title
            and Refresh share one row and the explainer runs the
            panel's full width in the mock's one-line form — every
            fact survives (open market / no NPC, escrow, price =
            kits + labor, expiry refund); the kits-supply term also
            prints on every job card's requirements line. */}
        <div className="flex items-center justify-between gap-2">
          <div className="text-base font-black text-text-primary">Repair Services</div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              refresh();
            }}
            className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-amber disabled:opacity-40"
          >
            Refresh
          </button>
        </div>
        <div className="text-[11px] text-text-muted">
          Open market — no NPC mechanic · price = kits + labor, escrowed in full · unfilled jobs expire and refund.
        </div>
        {board && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-muted">
            <span>
              Your repair mastery: <span className="font-bold text-text-primary">Lv {board.stats.myMasteryLevel}</span>
            </span>
            <span>
              Jobs you finished: <span className="font-bold text-text-primary">{board.stats.myJobsCompleted}</span>
            </span>
            <span>
              Abandonments: <span className="font-bold text-text-primary">{board.stats.myJobsAbandoned}</span>
            </span>
            <span>
              Board median:{' '}
              <span className="font-bold text-text-primary">
                {board.stats.medianCreditsPerPoint != null
                  ? `${board.stats.medianCreditsPerPoint.toFixed(1)} cr/point (${board.stats.medianSampleSize} jobs)`
                  : 'no completed jobs yet'}
              </span>
            </span>
            <span>
              Service fee {Math.round(board.levers.marketFeeRate * 100)}% (destroyed) ·{' '}
              {board.levers.serviceXpPerPoint} XP per point restored · listings live{' '}
              {board.levers.repairListingExpiryDays}d
            </span>
          </div>
        )}
        {error && <div className="text-xs text-red-400">{error}</div>}
      </div>

      {transactLockPrompt}

      <RepairBayScene
        working={!!activeWork}
        progress={activeWork ? activeWork.progress : lastCompleted ? 1 : 0}
        causeLabel={sceneJob ? vehicleLabel(sceneJob) : 'Repair bay'}
        buysLabel={sceneJob ? `${sceneJob.kitsConsumed.length} kits used` : 'awaiting a job'}
        result={activeWork ? undefined : lastCompleted ? 'success' : undefined}
        vehicleSpriteId={sceneJob ? vehicleSpriteId(sceneJob.vehicle?.classId ?? null) : null}
        unarmed={!hunterWeapon}
      />
      {activeWork && (
        <div className="text-[11px] text-text-muted -mt-1">
          In the bay: {vehicleLabel(activeWork)} — {Math.floor(activeWork.pointsRestored)}/
          {activeWork.targetPoints} points restored. Work accrues only while Workshop Service
          targets this job.
        </div>
      )}

      {/* My workbench — seated directly under the bay scene
          (first-screen lift, 2026-11-17): the jobs YOU are working
          used to render last, below the unbounded open-postings
          list; when the workbench is non-empty it now leads the
          sections, where the scene already points. Empty, this
          block renders nothing and the shipped order stands. */}
      {board && board.work.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-black text-text-primary">My workbench</div>
          {board.work
            .filter((j) => j.status === 'active')
            .map((job) => (
              <div key={job.id} className="border border-border bg-surface/95 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold text-text-primary">
                    {vehicleLabel(job)}
                    {job.queuePosition != null && job.queuePosition > 1 && (
                      <span className="ml-2 text-[11px] font-normal text-text-muted">
                        queue #{job.queuePosition}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-text-muted">
                    {job.kitType ? KIT_LABELS[job.kitType] ?? job.kitType : ''} · {job.priceCredits} cr
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-text-muted">
                    <span>Restored</span>
                    <span>
                      {Math.floor(job.pointsRestored)} / {job.targetPoints} points ·{' '}
                      {job.kitsConsumed.length} kits used
                    </span>
                  </div>
                  <div className="h-2 bg-background border border-border">
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${Math.round(job.progress * 100)}%` }}
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await activity.start(
                          buildWorkshopServiceActivity({
                            id: job.id,
                            label: `Repairing ${vehicleLabel(job)}`,
                          }),
                        );
                      })
                    }
                    className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-amber disabled:opacity-40"
                  >
                    Work on it
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runTransact('manage this job', () => verifiedOps.finishRepairJob(job.id))}
                    className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-emerald-400 disabled:opacity-40"
                  >
                    Deliver now
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runTransact('manage this job', () => verifiedOps.cancelRepairJob(job.id))}
                    className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-red-400 disabled:opacity-40"
                  >
                    Quit job
                  </button>
                </div>
                <div className="text-[11px] text-text-muted">
                  Delivering early pays pro-rata for points restored so far — full price only at
                  the full target.
                </div>
              </div>
            ))}
          {completedWork.slice(0, 5).map((job) => (
            <div key={job.id} className="border border-border bg-surface/60 p-2 text-[11px] text-text-muted">
              {vehicleLabel(job)} — {job.outcome ?? job.status}: restored{' '}
              {Math.floor(job.pointsRestored)}/{job.targetPoints} pts, earned {job.paidCredits ?? 0} cr
              (fee {job.feeCredits ?? 0})
              {job.xpAwarded != null ? ` · +${job.xpAwarded} XP` : ''}
            </div>
          ))}
        </div>
      )}

      {/* Post a job */}
      <div className="border border-border bg-surface/95 p-3 space-y-2">
        <div className="text-sm font-black text-text-primary">Post a repair job</div>
        {wornVehicles.length === 0 ? (
          <div className="text-[11px] text-text-muted">
            None of your vehicles need repair right now. Condition wears as you roam.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <select
                value={postVehicle?.id ?? ''}
                onChange={(e) => {
                  setPostVehicleId(e.target.value);
                  setPostTarget('');
                }}
                className="px-2 py-1.5 text-xs font-bold border border-border bg-background text-text-primary"
                aria-label="Vehicle to repair"
              >
                {wornVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {Math.floor(v.conditionCurrent)}/{v.conditionMax} condition
                  </option>
                ))}
              </select>
              <input
                value={postTarget}
                onChange={(e) => setPostTarget(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder={`Points (full = ${postDeficit})`}
                className="w-36 px-2 py-1.5 text-xs border border-border bg-background text-text-primary placeholder:text-text-muted"
                aria-label="Points to restore (blank = full)"
              />
              <input
                value={postPrice}
                onChange={(e) => setPostPrice(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="Price in credits (escrowed)"
                className="w-44 px-2 py-1.5 text-xs border border-border bg-background text-text-primary placeholder:text-text-muted"
                aria-label="Job price in credits"
              />
              <button
                type="button"
                disabled={busy || !postVehicle || !postPrice}
                onClick={() =>
                  runTransact('post a repair job', async () => {
                    await verifiedOps.postRepairJob(
                      postVehicle!.id,
                      Number(postPrice),
                      postTarget ? Number(postTarget) : undefined,
                    );
                    setPostPrice('');
                    setPostTarget('');
                  })
                }
                className="px-3 py-1.5 text-xs font-bold border border-amber bg-amber text-bg disabled:opacity-40"
              >
                Post + escrow{economyLocked && <Lock size={11} className="ml-1 inline" aria-hidden />}
              </button>
            </div>
            <div className="text-[11px] text-text-muted">
              The full price leaves your balance into escrow at posting and the terms never
              change. Completion pays the mechanic in full; anything else pays pro-rata for
              points actually restored and refunds the rest.
              {board?.stats.medianCreditsPerPoint != null && postVehicle && (
                <>
                  {' '}At the board median ({board.stats.medianCreditsPerPoint.toFixed(1)} cr/pt),
                  this job prices around{' '}
                  {Math.round(board.stats.medianCreditsPerPoint * (postTarget ? Number(postTarget) : postDeficit))}{' '}
                  credits.
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Open postings */}
      <div className="space-y-2">
        <div className="text-sm font-black text-text-primary">Open postings</div>
        <ServiceBoardControls
          query={boardQuery}
          onChange={setBoardQuery}
          total={board ? openTotal : null}
          searchPlaceholder="Search vehicles, classes, owners…"
          sortOptions={REPAIR_SORT_OPTIONS}
          noun="job"
        >
          <div className="flex gap-2 overflow-x-auto pb-1">
            {VEHICLE_CLASSES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setBoardQuery({ vehicleClass: boardQuery.vehicleClass === c.id ? undefined : c.id })}
                className={`flex h-8 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-bold ${boardQuery.vehicleClass === c.id ? 'border-amber bg-amber text-bg' : 'border-border bg-surface-raised text-text-secondary'}`}
              >
                {c.displayName}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={boardQuery.conditionMin ?? ''}
              onChange={(e) => setBoardQuery({ conditionMin: e.target.value === '' ? undefined : Number(e.target.value.replace(/[^0-9]/g, '')) || undefined })}
              inputMode="numeric"
              placeholder="Condition min %"
              aria-label="Minimum vehicle condition percent"
              className="w-full rounded-lg border border-border bg-surface-raised px-2 py-1.5 text-[11px] text-text-primary placeholder:text-text-muted"
            />
            <input
              value={boardQuery.conditionMax ?? ''}
              onChange={(e) => setBoardQuery({ conditionMax: e.target.value === '' ? undefined : Number(e.target.value.replace(/[^0-9]/g, '')) || undefined })}
              inputMode="numeric"
              placeholder="Condition max %"
              aria-label="Maximum vehicle condition percent"
              className="w-full rounded-lg border border-border bg-surface-raised px-2 py-1.5 text-[11px] text-text-primary placeholder:text-text-muted"
            />
          </div>
        </ServiceBoardControls>
        {board && openJobs.length === 0 && (
          <div className="text-[11px] text-text-muted">
            {browseActive
              ? 'No jobs match those filters. Loosen a band or clear the search.'
              : "Board's empty. Post yours above — or check back after the next roam."}
          </div>
        )}
        {openJobs.map((job, index) => {
          const mine = job.ownerUserId === myId;
          const kit = acceptKit[job.id] ?? 'PatchKit';
          const owned = consumables[kit] ?? 0;
          const req = job.requirements;
          const kitReq = req?.kitOptions.find((o) => o.kitType === kit) ?? null;
          return (
            <motion.div key={job.id} {...listEntranceProps(index, reduceMotion)} className="border border-border bg-surface/95 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-text-primary">
                  {vehicleLabel(job)}
                  <span className="ml-2 text-[11px] font-normal text-text-muted">
                    {job.vehicle?.rarity ?? ''}
                  </span>
                </div>
                <div className="text-sm font-black text-amber">{job.priceCredits} cr</div>
              </div>
              <div className="text-[11px] text-text-muted">
                Restore {job.targetPoints} points (now {Math.floor(job.vehicle?.conditionCurrent ?? 0)}/
                {job.vehicle?.conditionMax ?? 100}) · {job.creditsPerPoint.toFixed(1)} cr/point ·{' '}
                {fmtTimeLeft(job.expiresAtMs)}
                {job.ownerName && ` · posted by ${job.ownerName}`}
                {mine && ' · your posting'}
              </div>
              {req && !mine && (
                <div className="text-[11px] text-text-muted">
                  <span className="font-bold text-text-primary">Escrow held: {req.escrowCredits} cr.</span>{' '}
                  {req.blockers.includes('unverified') ? (
                    <>Sign in with a verified account to take jobs.</>
                  ) : req.blockers.includes('no_supply') ? (
                    <>
                      Needs patch kits to start — you have none. You supply the kits; the
                      price covers kits + labor. Patch Kits are a{' '}
                      <VendorSupplyDoor ariaLabel="Get Patch Kits from the Vendor">Vendor</VendorSupplyDoor> staple and craft on the
                      Workshop&apos;s Basic Bench — or buy them from another player on the{' '}
                      <MarketSupplyDoor search="Patch Kit" ariaLabel="Buy Patch Kits on the player Market">Market</MarketSupplyDoor>.
                    </>
                  ) : kitReq ? (
                    <>
                      You supply the kits: ≈{kitReq.estimatedKits ?? '—'} {KIT_LABELS[kit]} to finish
                      {req.estimatedHours != null && ` (~${req.estimatedHours}h at your pace)`} · you have {kitReq.onHand}.
                      {!kitReq.coversTarget && (
                        <> Your stock won&apos;t cover the full job — work stalls when you run dry, and banked points are kept.</>
                      )}
                    </>
                  ) : null}
                  {/* QB-2: the lone + beside the shortfall — the
                      server prices the reader's gap per selected
                      kit; the sheet carries all pricing/states.
                      onFilled re-reads the board view so the
                      requirements stop showing pre-fill stock. */}
                  {kitReq && (
                    <QuickBuyPlus
                      good={{ kind: 'consumable', id: kit }}
                      goodName={KIT_LABELS[kit] ?? kit}
                      shortfall={kitReq.shortfallKits}
                      contextLabel={vehicleLabel(job)}
                      onNavigate={onNavigate}
                      onFilled={refresh}
                    />
                  )}
                </div>
              )}
              {!mine && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={kit}
                    onChange={(e) => setAcceptKit((prev) => ({ ...prev, [job.id]: e.target.value }))}
                    className="px-2 py-1 text-xs font-bold border border-border bg-background text-text-primary"
                    aria-label="Kit you will supply"
                  >
                    {REPAIR_KIT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {KIT_LABELS[t]} — base {PATCH_KIT_BASES[t]} (own {consumables[t] ?? 0})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || (!economyLocked && owned < 1)}
                    onClick={() => runTransact('take this repair job', () => verifiedOps.acceptRepairJob(job.id, kit))}
                    className="px-3 py-1 text-xs font-bold border border-border bg-surface hover:text-amber disabled:opacity-40"
                  >
                    {economyLocked ? (<>Accept job<Lock size={11} className="ml-1 inline" aria-hidden /></>) : owned < 1 ? `No ${KIT_LABELS[kit]}s` : 'Accept job'}
                  </button>
                  <span className="text-[11px] text-text-muted">
                    You supply the kits as you work; payout is the full price on completion.
                  </span>
                </div>
              )}
            </motion.div>
          );
        })}
        {openJobs.length < openTotal && (
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="w-full rounded-lg border border-border bg-surface-raised py-2 text-xs font-bold text-text-secondary disabled:opacity-50"
          >
            {loadingMore ? 'Loading…' : `Load more (${(openTotal - openJobs.length).toLocaleString()} more)`}
          </button>
        )}
      </div>

      {/* My postings */}
      {board && board.mine.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-black text-text-primary">My postings</div>
          {board.mine.map((job) => (
            <div key={job.id} className="border border-border bg-surface/95 p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-text-primary">{vehicleLabel(job)}</div>
                <div className="text-[11px] text-text-muted">
                  {job.status}
                  {job.outcome ? ` · ${job.outcome}` : ''} · {job.priceCredits} cr escrowed
                </div>
              </div>
              <div className="text-[11px] text-text-muted">
                {Math.floor(job.pointsRestored)}/{job.targetPoints} points restored
                {job.paidCredits != null && job.paidCredits > 0
                  ? ` · paid ${job.paidCredits} cr (fee ${job.feeCredits ?? 0})`
                  : ''}
                {job.status === 'listed' && ' · waiting for a mechanic'}
              </div>
              {(job.status === 'listed' || job.status === 'active') && (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runTransact('manage this job', () => verifiedOps.cancelRepairJob(job.id))}
                    className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-red-400 disabled:opacity-40"
                  >
                    {job.status === 'listed' ? 'Cancel (full refund)' : 'Cancel job'}
                  </button>
                  {job.reclaimable && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runTransact('manage this job', () => verifiedOps.reclaimRepairJob(job.id))}
                      className="px-2 py-1 text-xs font-bold border border-border bg-surface hover:text-amber disabled:opacity-40"
                    >
                      Reclaim vehicle (mechanic idle {board.levers.repairAbandonWindowHours}h)
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {loading && !board && <div className="text-xs text-text-muted">Loading the board…</div>}
    </div>
  );
};

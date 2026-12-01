import { syncDispatchReminders } from '@/lib/notifications/localReminders';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { MobileCard } from '@/components/layout/MobileCard';
import {
  getDispatchState,
  newDispatchNonce,
  previewDispatch,
  recallDispatch,
  rerollDispatch,
  startDispatch,
  type ChefDispatchCandidate,
  type ChefDispatchMission,
  type ChefDispatchOffer,
  type ChefDispatchState,
} from '@/lib/chef/chefClient';
import { getMaterialVisual } from '@/constants/visualAssets';
import { QuickBuyPlus } from '@/components/quickbuy/QuickBuyPlus';
import { FUEL_CELL_TYPE } from '@/lib/vehicles/vehicles';
import { dispatchFuelShortfallCells } from '@/content/dispatch';
import {
  useLoadoutPresetsStore,
  type LoadoutPreset,
} from '@/store/slices/loadoutPresetsSlice';
import type { LoadoutSlot } from '@/store/slices/loadoutSlice';
import {
  computeBuildPrefill,
  type BuildPrefillLine,
} from '@/lib/dispatch/buildPrefill';

/**
 * Dispatch panel (0032) — the contract board + bay.
 *
 * Foot contracts commit a SPARE loadout; courier contracts commit a
 * SPARE vehicle (never the equipped ride). Everything priced here —
 * payouts, fuel, projected wear, the breakdown point — comes from
 * the Chef's preview over server records; this panel sends intent
 * only (offer id + item/vehicle ids + nonce) and renders server
 * state. Missions run parallel to the personal action slot: nothing
 * here touches roaming/crafting/boss state. Renders nothing until
 * the Chef answers, so an unreachable Chef omits the surface.
 *
 * SB-3 adds "Start from a build": a saved build (a reference list,
 * never a claim) prefills this prep form — its items that can
 * dispatch now arrive picked; every item that cannot is reported
 * with its reason and remedy, never silently dropped. The prefill
 * writes only this panel's pick state; departure validation is
 * the server's, unchanged.
 */

function remainingLabel(endsAt: string, nowMs: number): string {
  const ms = Date.parse(endsAt) - nowMs;
  if (ms <= 0) return 'due — refresh to settle';
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m left` : `${minutes}m left`;
}

const PREFILL_SLOT_LABELS: Record<LoadoutSlot, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  heavy: 'Heavy',
  ordnance: 'Ordnance',
  shield: 'Shield',
  classMod: 'Mod',
  relic: 'Relic',
  vehicle: 'Vehicle',
};

function formatReturnTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'soon';
  return date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** One flagged prefill line: the reason, then its remedy — every
 *  "no" carries its remedy (DESIGN.md), in SB-1's vocabulary. */
function prefillFlagText(line: BuildPrefillLine): string {
  const subject = line.name ?? `Your saved ${PREFILL_SLOT_LABELS[line.slot]}`;
  switch (line.status) {
    case 'gone':
      return `${subject} is gone (sold, salvaged, or traded away) — pick a replacement from the spares below.`;
    case 'listed':
      return `${subject} is listed on the market — delist it in the Market tab to free it for dispatch.`;
    case 'in_service':
      return `${subject} is out on a contract — back ${line.returnsAt ? formatReturnTime(line.returnsAt) : 'when the mission ends'}. Recall it from the bay above, or pick another spare.`;
    case 'locked':
      return `${subject} is committed to a repair or shield-tech job — it frees up when the job finishes; pick another spare meanwhile.`;
    case 'equipped':
      return line.slot === 'vehicle'
        ? `${subject} is your current ride — courier sends a spare vehicle. Pick another vehicle below.`
        : `${subject} is equipped — dispatch sends spares only. Unequip it on the Gear tab, or pick another spare.`;
    default:
      return '';
  }
}

function missionLine(m: ChefDispatchMission): string {
  const paid = m.payout_fraction !== null && m.payout_fraction !== undefined
    ? `paid ×${Math.round(m.payout_fraction * 100)}%`
    : '';
  const broke = m.breakdown_fraction !== null && m.breakdown_fraction < 1
    && m.payout_fraction !== null && m.payout_fraction >= m.breakdown_fraction - 1e-9;
  return `${m.contract_family === 'courier' ? 'Courier' : 'Foot'} · ${m.duration_hours}h · ${m.payout_credits} cr · ${m.payout_scrap} scrap${m.payout_material_id ? ` · ${m.payout_material_units} ${getMaterialVisual(m.payout_material_id).label}` : ''}${paid ? ` · ${paid}` : ''}${broke ? ' · BROKE DOWN' : ''}`;
}

export const DispatchPanel: React.FC = () => {
  const [state, setState] = useState<ChefDispatchState | null>(null);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [pickedItems, setPickedItems] = useState<string[]>([]);
  const [pickedVehicle, setPickedVehicle] = useState<string | null>(null);
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const [reasons, setReasons] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // SB-3: the last build prefill's report (a snapshot of the
  // prefill moment, like SB-1's apply report) — the pick state it
  // wrote stays editable below it.
  const [prefillReport, setPrefillReport] = useState<{
    buildName: string;
    lines: BuildPrefillLine[];
  } | null>(null);
  const presets = useLoadoutPresetsStore((s) => s.presets);
  // Countdown clock: sampled on mount and on every interaction
  // (refresh / depart / recall) — no timers in components per the
  // architecture guard, no impure calls during render.
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Load-state honesty (salvaged from PR #646, fixed copy only): a
  // failed first load surfaces a named unavailable state with a
  // retry — never the raw error text, which goes to the log only.
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [confirmRecallId, setConfirmRecallId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getDispatchState();
      setState(result.dispatch);
      setNowMs(Date.now());
    } catch (err) {
      console.warn('[DispatchPanel] load failed:', err instanceof Error ? err.message : err);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // PR-05: reconcile dispatch-return reminders with server state
  // (opt-in only; a recall drops the mission from active, which
  // cancels its reminder here).
  useEffect(() => {
    if (state) void syncDispatchReminders(state.missions);
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    getDispatchState()
      .then((result) => {
        if (cancelled) return;
        setState(result.dispatch);
        setNowMs(Date.now());
        setLoadError(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[DispatchPanel] load failed:', err instanceof Error ? err.message : err);
        setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const offer: ChefDispatchOffer | null = useMemo(
    () => state?.offers.find((o) => o.id === offerId) ?? null,
    [state, offerId],
  );

  // Re-price whenever the prep selection changes. (Clearing the old
  // preview happens in the offer-select handler, not here — no
  // synchronous setState in effects.) The generation counter keeps
  // last-write-wins when a re-price is triggered out of band (the
  // fuel quick-buy's onFilled) as well as by selection changes.
  const previewGen = useRef(0);
  const runPreview = useCallback(() => {
    if (!offer) return;
    const gen = ++previewGen.current;
    previewDispatch({
      offerId: offer.id,
      itemIds: offer.family === 'foot' ? pickedItems : [],
      vehicleItemId: offer.family === 'courier' ? pickedVehicle : null,
    })
      .then((result) => {
        if (previewGen.current !== gen) return;
        setPreview(result.preview);
        setReasons(result.reasons);
      })
      .catch((err) => {
        if (previewGen.current !== gen) return;
        setError(err instanceof Error ? err.message : 'Preview failed');
      });
  }, [offer, pickedItems, pickedVehicle]);

  useEffect(() => { runPreview(); }, [runPreview]);

  // QB-3: a fuel fill lands cells in inventory — the tank (and so
  // the shortfall) moves only when the Garage loads them — so a
  // fill re-reads the board state and re-prices the preview; the
  // panel never presents a purchase as a departure unblocked.
  const handleFuelFilled = useCallback(() => {
    refresh().catch(() => { /* stale state stays */ });
    runPreview();
  }, [refresh, runPreview]);

  const depart = useCallback(async () => {
    if (!offer || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await startDispatch({
        nonce: newDispatchNonce('start'),
        offerId: offer.id,
        itemIds: offer.family === 'foot' ? pickedItems : [],
        vehicleItemId: offer.family === 'courier' ? pickedVehicle : null,
      });
      if (result.dispatch) setState(result.dispatch);
      else await refresh();
      setPickedItems([]);
      setPickedVehicle(null);
      setOfferId(null);
      setPrefillReport(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Departure failed');
    } finally {
      setBusy(false);
    }
  }, [offer, busy, pickedItems, pickedVehicle, refresh]);

  const recall = useCallback(async (missionId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await recallDispatch({ nonce: newDispatchNonce('recall'), missionId });
      if (result.dispatch) setState(result.dispatch);
      else await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recall failed');
    } finally {
      setBusy(false);
    }
  }, [busy, refresh]);

  const reroll = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await rerollDispatch({ nonce: newDispatchNonce('reroll') });
      if (result.dispatch) setState(result.dispatch);
      else await refresh();
      setPickedItems([]);
      setPickedVehicle(null);
      setOfferId(null);
      setPreview(null);
      setReasons([]);
      setPrefillReport(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-deal failed');
    } finally {
      setBusy(false);
    }
  }, [busy, refresh]);

  // SB-3: prefill this offer's prep form from a saved build. The
  // build is a reference list — this writes ONLY the panel's pick
  // state (ready items in, flagged items reported); it equips,
  // reserves, and claims nothing, and departure still validates
  // on the server exactly as a hand-picked form does.
  const startFromBuild = (preset: LoadoutPreset) => {
    if (!state || !offer) return;
    const prefill = computeBuildPrefill({
      slots: preset.slots,
      family: offer.family,
      candidates: state.candidates,
      missions: state.missions,
    });
    if (offer.family === 'foot') setPickedItems(prefill.readyItemIds);
    else setPickedVehicle(prefill.readyVehicleId);
    setPrefillReport({ buildName: preset.name, lines: prefill.lines });
  };

  if (!state) {
    if (loadError) {
      return (
        <MobileCard className="space-y-2" rarityColor="#F25A5A">
          <div className="text-xs font-black uppercase tracking-wide text-text-primary">Dispatch Bay</div>
          <div className="text-xs font-black uppercase tracking-wide text-red">Dispatch unavailable</div>
          <div className="text-xs text-red-light">Unable to load Dispatch right now.</div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="bl-secondary min-h-[44px] px-3 py-2 text-xs font-black"
          >
            Retry
          </button>
        </MobileCard>
      );
    }
    if (loading) {
      return (
        <MobileCard className="space-y-2" rarityColor="#7FD4FF">
          <div className="text-xs font-black uppercase tracking-wide text-text-primary">Dispatch Bay</div>
          <div className="text-xs text-text-muted">Loading contracts…</div>
        </MobileCard>
      );
    }
    return null;
  }

  const active = state.missions.filter((m) => m.status === 'active');
  const history = state.missions.filter((m) => m.status !== 'active');
  const spareGear = state.candidates.filter((c) => c.kind !== 'vehicle');
  const vehicles = state.candidates.filter((c) => c.kind === 'vehicle');
  const slotsFull = state.slotsUsed >= state.slots;

  const toggleItem = (c: ChefDispatchCandidate) => {
    setPickedItems((prev) => (prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id].slice(0, 8)));
  };

  const payout = (preview?.payout ?? null) as { credits?: number; scrap?: number; materialId?: string | null; materialUnits?: number } | null;

  const prefillReadyCount = prefillReport?.lines.filter((l) => l.status === 'ready').length ?? 0;
  const prefillFlagged = prefillReport?.lines.filter((l) => l.status !== 'ready') ?? [];

  return (
    <div className="space-y-3">
      <MobileCard className="space-y-2" rarityColor="#7FD4FF">
        <div className="flex items-center justify-between">
          <div className="text-xs font-black uppercase tracking-wide text-text-primary">Dispatch Bay</div>
          <div className="flex items-center gap-2">
            <div className="text-[10px] font-bold text-text-muted">
              Slots {state.slotsUsed}/{state.slots} · Fuel {Math.floor(state.vehicleFuel)} units
            </div>
            <button
              onClick={() => { refresh().catch(() => { /* stale state stays */ }); }}
              className="bl-secondary px-2 py-0.5 text-[10px] font-black"
            >
              <span className="inline-flex items-center gap-1"><PxIcon name="recycle" size={13} /> Settle</span>
            </button>
          </div>
        </div>
        {/* Assumption-gaps G6: the header's fuel figure used to
            print with no unit basis — the player couldn't tell
            what a "unit" was or where fuel comes from. Fuel is
            the shared vehicle tank (profiles.vehicle_fuel): the
            Garage loads it from Generic Fuel Cells at 100 units
            per cell, the same tank roaming burns. */}
        <div className="text-[10px] leading-snug text-text-muted">
          Fuel is the shared vehicle tank, in units — one Generic Fuel Cell loads 100 units in the Garage. The vendor sells cells; the Workshop crafts them.
        </div>
        {active.length === 0 && <div className="text-xs text-text-muted">Bay's empty — pick a contract from the board below.</div>}
        {active.map((m) => (
          <div key={m.id} className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
            <div className="text-xs text-text-primary">{missionLine(m)}<div className="text-[10px] text-text-muted">{remainingLabel(m.ends_at, nowMs)}</div></div>
            {confirmRecallId === m.id ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => { setConfirmRecallId(null); void recall(m.id); }}
                  disabled={busy}
                  className="bl-primary min-h-[44px] px-2.5 py-1.5 text-[11px] font-black disabled:opacity-50"
                >
                  Confirm Recall
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRecallId(null)}
                  disabled={busy}
                  className="bl-secondary min-h-[44px] px-2.5 py-1.5 text-[11px] font-black disabled:opacity-50"
                >
                  Keep
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRecallId(m.id)}
                disabled={busy}
                className="bl-secondary min-h-[44px] shrink-0 px-3 py-1.5 text-[10px] font-black disabled:opacity-50"
              >
                Recall
              </button>
            )}
          </div>
        ))}
        {history.length > 0 && (
          <div className="border-t border-border/60 pt-2">
            <div className="text-[10px] font-black uppercase tracking-wide text-text-muted">Returned</div>
            {history.slice(0, 5).map((m) => (
              <div key={m.id} className="text-[11px] text-text-muted">{missionLine(m)} · {m.status}</div>
            ))}
          </div>
        )}
      </MobileCard>

      <MobileCard className="space-y-2" rarityColor="#F2C063">
        <div className="text-xs font-black uppercase tracking-wide text-text-primary">Contract Board — today</div>
        {state.offers.map((o) => (
          <button
            key={o.id}
            onClick={() => { setOfferId(offerId === o.id ? null : o.id); setPickedItems([]); setPickedVehicle(null); setPreview(null); setReasons([]); setPrefillReport(null); }}
            className={`flex w-full items-center justify-between gap-2 border px-2 py-2 text-left ${offerId === o.id ? 'border-amber bg-amber/10' : 'border-border/60'}`}
          >
            <span className="min-w-0">
              <span className="block text-xs font-bold text-text-primary">
                {o.family === 'courier' ? <span className="inline-flex items-center gap-1"><PxIcon name="truck" size={13} /> Courier</span> : <span className="inline-flex items-center gap-1"><PxIcon name="boot" size={13} /> Foot</span>} — {o.areaName} · {o.durationHours}h
              </span>
              {/* Face payout (first-screen pass, 2026-11-17): the
                  board priced every offer only inside the preview
                  you open after picking it — comparison shopping
                  meant opening each one. The payload's baseline
                  lines now print on the face, in the preview's own
                  format; the preview still refines them (foot
                  scales with the staffed loadout, courier adds the
                  vehicle's cargo bonus). */}
              {o.payout && (
                <span className="block text-[11px] font-bold text-text-muted">
                  Pays: {o.payout.credits} cr · {o.payout.scrap} scrap{o.payout.materialId ? ` · ${o.payout.materialUnits} ${o.payout.materialId}` : ''}
                </span>
              )}
            </span>
            <span className="text-[10px] font-bold text-text-muted">
              {`${o.dangerRating} danger`}
            </span>
          </button>
        ))}
        {state.offers.length === 0 && (
          <div className="text-xs text-text-muted">Board's cleaned out! Hit re-deal below to slap up a fresh batch of offers.</div>
        )}
        {/* Board re-deal (0068, economy brief §7.3): the price is the
            CURRENT escalating price and the count is today's
            remaining re-deals; at the cap the control disables WITH
            its remedy — every "no" carries its remedy (DESIGN.md). */}
        {state.rerollsRemaining > 0 && state.rerollPrice !== null ? (
          <div className="space-y-1 border-t border-border/60 pt-2">
            <button
              onClick={reroll}
              disabled={busy || state.credits < state.rerollPrice}
              className="bl-secondary w-full px-3 py-2 text-xs font-black disabled:opacity-50"
            >
              Re-deal board — {state.rerollPrice} cr · {state.rerollsRemaining} left today
            </button>
            {state.credits < state.rerollPrice && (
              <div className="text-[11px] font-bold text-amber">Not enough credits — contracts and roaming earn credits.</div>
            )}
          </div>
        ) : (
          <div className="space-y-1 border-t border-border/60 pt-2">
            <button disabled className="bl-secondary w-full px-3 py-2 text-xs font-black disabled:opacity-50">
              Re-deal board — no re-deals left today
            </button>
            <div className="text-[11px] font-bold text-text-muted">Board re-deals reset at the day rollover</div>
          </div>
        )}
        {slotsFull && <div className="text-[11px] font-bold text-amber">Bay's jammed—wait for a contract back (or yank one) before launching more.</div>}

        {offer && (
          <div className="space-y-2 border-t border-border/60 pt-2">
            {/* SB-3: Start from a build — the prefill door. A build
                is a reference list: picking one writes only this
                form's pick state and reports every item it could
                not pick, with the remedy. */}
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-black uppercase tracking-wide text-text-muted">
                <PxIcon name="pack" size={13} /> Start from a build
              </div>
              {presets.length === 0 ? (
                <div className="text-[11px] text-text-muted">
                  No saved builds yet — save one on the Gear tab's Loadout screen and it can prefill this list.
                </div>
              ) : (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => startFromBuild(p)}
                      className="bl-secondary min-h-11 shrink-0 px-3 text-[11px] font-black"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
              {prefillReport && (
                <div data-testid="dispatch-prefill-report" className="space-y-1 border-2 border-amber/50 px-2 py-2">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-[11px] font-black text-text-primary">
                      {prefillReport.lines.length === 0
                        ? `Started from ${prefillReport.buildName} — it names no ${offer.family === 'foot' ? 'gear' : 'vehicle'} for this contract. Pick below.`
                        : prefillFlagged.length === 0
                          ? `Started from ${prefillReport.buildName} — every item ready and picked. The toggles below still rule.`
                          : prefillReadyCount === 0
                            ? `Started from ${prefillReport.buildName} — nothing in it can dispatch right now:`
                            : `Started from ${prefillReport.buildName} — ${prefillReadyCount} ready and picked, ${prefillFlagged.length} flagged:`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPrefillReport(null)}
                      className="bl-secondary shrink-0 px-2 py-1 text-[11px] font-black"
                    >
                      Done
                    </button>
                  </div>
                  {prefillFlagged.map((line) => (
                    <div key={line.slot} className="text-[11px] font-bold text-amber">
                      {prefillFlagText(line)}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {offer.family === 'foot' ? (
              <>
                <div className="text-[11px] font-bold text-text-muted">Assign a spare loadout (gear stays locked away until return):</div>
                {spareGear.length === 0 && <div className="text-xs text-text-muted">No spare gear in inventory. Spares come from roaming drops and the vendor.</div>}
                {spareGear.map((c) => {
                  const spare = c.runtimeState === 'available' && !c.equippedSlot;
                  const picked = pickedItems.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      onClick={() => spare && toggleItem(c)}
                      disabled={!spare}
                      className={`flex w-full items-center justify-between px-2 py-1 text-left text-xs ${picked ? 'bg-amber/15 font-black text-text-primary' : 'text-text-primary'} disabled:opacity-40`}
                    >
                      <span className="inline-flex items-center gap-1">{picked ? <PxIcon name="check" size={13} /> : null}{c.name}</span>
                      <span className="text-[10px] text-text-muted">{spare ? `Lv ${c.itemLevel}` : c.equippedSlot ? 'equipped' : c.runtimeState}</span>
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                <div className="text-[11px] font-bold text-text-muted">Assign a spare vehicle (the equipped ride stays with you):</div>
                {vehicles.length === 0 && <div className="text-xs text-text-muted">No vehicles owned — they trade on the player Market.</div>}
                {vehicles.map((c) => {
                  const spare = c.runtimeState === 'available' && !c.equippedSlot;
                  const picked = pickedVehicle === c.id;
                  return (
                    <button
                      key={c.id}
                      onClick={() => spare && setPickedVehicle(picked ? null : c.id)}
                      disabled={!spare}
                      className={`flex w-full items-center justify-between px-2 py-1 text-left text-xs ${picked ? 'bg-amber/15 font-black text-text-primary' : 'text-text-primary'} disabled:opacity-40`}
                    >
                      <span className="inline-flex items-center gap-1">{picked ? <PxIcon name="check" size={13} /> : null}{c.name}</span>
                      <span className="text-[10px] text-text-muted">
                        {spare ? `condition ${Math.round(c.conditionCurrent ?? 100)}` : c.equippedSlot ? 'equipped' : c.runtimeState}
                      </span>
                    </button>
                  );
                })}
              </>
            )}

            {preview && (
              <div className="space-y-1 border-t border-border/60 pt-2 text-xs text-text-primary">
                {offer.family === 'foot' && (
                  <div>Loadout strength ×{Number(preview.strengthFactor ?? 0).toFixed(2)}</div>
                )}
                {offer.family === 'courier' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span>Fuel cost: {Math.ceil(Number(preview.fuelUnits ?? 0))} units ({String(preview.fuelCells ?? 0)} cells)</span>
                      {/* QB-3: the lone + beside the fuel line, keyed
                          to the server's own shortfall — the preview's
                          fuelAvailable is the tank the route priced
                          against, and the helper restates the route's
                          refusal count verbatim. */}
                      <QuickBuyPlus
                        good={{ kind: 'consumable', id: FUEL_CELL_TYPE }}
                        goodName="Generic Fuel Cell"
                        shortfall={dispatchFuelShortfallCells(Number(preview.fuelUnits ?? 0), Number(preview.fuelAvailable ?? state.vehicleFuel))}
                        contextLabel={typeof preview.vehicleName === 'string' ? preview.vehicleName : offer.areaName}
                        onFilled={handleFuelFilled}
                      />
                    </div>
                    <div>Projected wear: {Number(preview.wearProjected ?? 0).toFixed(1)} condition</div>
                    {preview.breaksDown ? (
                      <div className="font-black text-red-400">
                        <span className="inline-flex items-center gap-1"><PxIcon name="warn" size={13} /> BREAKDOWN</span> at {Math.round(Number(preview.breakdownFraction ?? 0) * 100)}% of the route — returns at 0 condition, payout pro-rata, unflown fuel refunded.
                      </div>
                    ) : (
                      <div>Projected return condition: {Number(preview.returnCondition ?? 0).toFixed(0)}</div>
                    )}
                    <div>Cargo bonus: +{String(preview.cargoBonusUnits ?? 0)} materials (premium ×{String(preview.premiumMultiplier ?? '')})</div>
                  </>
                )}
                {payout && (
                  <div className="font-bold">
                    Pays: {payout.credits ?? 0} cr · {payout.scrap ?? 0} scrap{payout.materialId ? ` · ${payout.materialUnits ?? 0} ${payout.materialId}` : ''}
                  </div>
                )}
              </div>
            )}
            {reasons.map((r) => (
              <div key={r} className="text-[11px] font-bold text-red-400">{r}</div>
            ))}
            <button
              onClick={depart}
              disabled={busy || reasons.length > 0 || slotsFull}
              className="bl-primary w-full px-3 py-2 text-xs font-black disabled:opacity-50"
            >
              {busy ? 'Departing…' : 'Depart'}
            </button>
          </div>
        )}
        {error && <div className="text-[11px] font-bold text-red-400">{error}</div>}
      </MobileCard>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { AlertTriangle, CheckCircle, Lock, RefreshCw } from 'lucide-react';
import {
  getExtractionState,
  type ChefExtractionPass,
  type ChefExtractionState,
} from '../../lib/chef/chefClient';
import { startActiveActivity } from '../../lib/api/activityService';
import { buildExtractionActivity } from '../../lib/activity/activityBuilders';
import { ROAMING_AREAS, getRoamingArea } from '../../constants/roamingAreas';
import { signatureMaterialForArea } from '../../content/roamingEvents';
import { pixelBackgroundForArea, requirePixelSprite } from '../../lib/pixel/manifest';
import { useExtractionFeedStore, useExtractionRunStore, useIdleStore } from '../../store';
import { useNow } from '../../hooks/useNow';
import { AreaPickerList, CurrentAreaChip } from '../common/AreaPicker';
import { BoardCallout } from '@/components/common/BoardCallout';
import { MobileCard } from '../layout/MobileCard';

/**
 * ExtractionPanel — the gathering occupation (0033), the Fight
 * workspace's extraction surface. Everything on it is a server fact:
 * the state read SETTLES first (accrual + finalization happen in the
 * Chef), and this panel presents what came back — pass progress,
 * the gear factor WITH its cause, the previewed draws/XP, and the
 * finds of the passes that just landed. The client runs NO pass
 * math: it never decides a pass completed, never rolls a find,
 * never prices XP. Starting or moving the site rides the ordinary
 * activity path (kind 'extraction'), where the server gates live.
 *
 * The countdown is a display interpolation of the server's accrued
 * figure, refreshed on every read — when it runs out the panel
 * re-reads instead of inventing an outcome.
 *
 * Settled passes are also republished to the extraction feed
 * (extractionFeedSlice) — the panel is the settle's only client
 * recipient, and the Home stage's pass presentation (M4a) reads
 * the feed. This panel remains the written record; the stage
 * appearance is additive and derives from the same payload.
 */

const slashClip = { clipPath: 'polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%)' };

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatFinds(finds: Record<string, number>): string {
  const entries = Object.entries(finds).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return 'nothing this pass';
  return entries.map(([id, qty]) => `${id} ×${qty}`).join(' · ');
}

export const ExtractionPanel: React.FC<{ onLeave?: () => void }> = ({ onLeave }) => {
  const selectedAreaId = useIdleStore((s) => s.selectedRoamingAreaId);
  const setSelectedArea = useIdleStore((s) => s.setSelectedRoamingArea);
  const now = useNow();

  const [state, setState] = useState<ChefExtractionState | null>(null);
  const [readAt, setReadAt] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [showAreas, setShowAreas] = useState(false);
  const [methodChoice, setMethodChoice] = useState<'surface' | 'deep'>('surface');
  const [sessionFinds, setSessionFinds] = useState<Record<string, number>>({});
  const [sessionEssences, setSessionEssences] = useState<Record<string, number>>({});
  const [lastPasses, setLastPasses] = useState<ChefExtractionPass[]>([]);

  const refresh = useCallback((): Promise<void> => {
    return getExtractionState()
      .then((result) => {
        const extraction = result.extraction;
        setState(extraction);
        setReadAt(Date.now());
        setError(null);
        if (extraction.hasState) {
          setMethodChoice(extraction.method === 'deep' ? 'deep' : 'surface');
        }
        if (extraction.settled.passes.length > 0) {
          setLastPasses(extraction.settled.passes);
          // Stage signal (Motion M4a): this read is the settle's
          // only client recipient, so the panel republishes each
          // pass it just learned about to the extraction feed —
          // the Home stage presents the finds rising off the rig
          // from the same payload this card prints (one source,
          // two surfaces). The feed dedups by pass index, so a
          // repeated read can never announce a pass twice.
          for (const pass of extraction.settled.passes) {
            useExtractionFeedStore.getState().pushPass(pass);
          }
          setSessionFinds((prev) => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(extraction.settled.materials)) next[k] = (next[k] ?? 0) + v;
            return next;
          });
          setSessionEssences((prev) => {
            const next = { ...prev };
            for (const [k, v] of Object.entries(extraction.settled.essences)) next[k] = (next[k] ?? 0) + v;
            return next;
          });
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Extraction state failed');
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // First-screen fix R2 — the extraction view lift. The panel
  // publishes the state it already reads so the stage zone
  // (ExtractRundown) can carry the delve's facts — site, method,
  // pass clock, gear factor, the Deep Delve below-×0.80 warning —
  // on the first screen, including while the delve is PAUSED
  // (exactly when the warning below never prints, because this
  // panel's own degraded line requires the delve to be active).
  // Additive only: this panel's rendered output is unchanged, and
  // it stays the flow's sole owner — a zone resume request
  // executes through this panel's own start path with the SAVED
  // site and method (see startWith below).
  const publishExtractionRun = useExtractionRunStore((s) => s.publish);
  useEffect(() => {
    publishExtractionRun(state ? { state, readAt, starting } : null);
  }, [state, readAt, starting, publishExtractionRun]);
  useEffect(() => () => publishExtractionRun(null), [publishExtractionRun]);

  const selectedArea = getRoamingArea(selectedAreaId);
  const preview = state?.preview ?? null;
  const active = state?.active ?? false;
  const deepUnlocked = preview?.deepUnlocked ?? (state?.mastery.level ?? 1) >= 5;
  const signature = signatureMaterialForArea(selectedArea.id);

  // Display interpolation of the server's accrued figure (see the
  // header): the bar fills between reads; the panel re-reads when
  // the interpolated pass would end rather than deciding anything.
  const accruedDisplay = useMemo(() => {
    if (!state) return 0;
    if (!active) return state.accruedMs;
    return Math.min(state.passMs, state.accruedMs + Math.max(0, now - readAt));
  }, [state, active, now, readAt]);

  useEffect(() => {
    if (state && active && state.accruedMs + Math.max(0, now - readAt) >= state.passMs) {
      void refresh();
    }
  }, [state, active, now, readAt, refresh]);

  const startWith = useCallback(
    async (area: { id: string; name: string }, method: 'surface' | 'deep') => {
      setStarting(true);
      setStartError(null);
      try {
        await startActiveActivity(buildExtractionActivity(area, method));
        await refresh();
      } catch (err) {
        setStartError(err instanceof Error ? err.message : 'Could not start extraction');
      } finally {
        setStarting(false);
      }
    },
    [refresh],
  );

  const startExtraction = useCallback(() => startWith(selectedArea, methodChoice), [startWith, selectedArea, methodChoice]);

  // Zone resume intent (R2): resume the SAVED delve as-is — the
  // pass's own site and method from the published state, never the
  // picker's current selection — through the same start path the
  // panel's own Start button rides.
  const resumeRequests = useExtractionRunStore((s) => s.resumeRequests);
  const seenResumeRequestsRef = useRef(resumeRequests);
  const publishedStateRef = useRef(state);
  useEffect(() => {
    publishedStateRef.current = state;
  }, [state]);
  useEffect(() => {
    if (resumeRequests === seenResumeRequestsRef.current) return;
    seenResumeRequestsRef.current = resumeRequests;
    const saved = publishedStateRef.current;
    if (!saved?.hasState) return;
    const area = getRoamingArea(saved.passAreaId ?? saved.areaId ?? undefined);
    const method = saved.passMethod === 'deep' ? 'deep' : 'surface';
    setSelectedArea(area.id);
    setMethodChoice(method);
    void startWith(area, method);
  }, [resumeRequests, startWith, setSelectedArea]);

  if (loading && !state) {
    return (
      <MobileCard>
        <p className="text-xs text-text-muted" data-testid="extraction-panel-loading">Reading the site…</p>
      </MobileCard>
    );
  }

  const passNumber = (state?.finalizedPasses ?? 0) + (state?.pendingPasses ?? 0) + 1;
  const progress = state ? Math.min(1, accruedDisplay / state.passMs) : 0;
  const sceneBackground = pixelBackgroundForArea(state?.passAreaId ?? selectedArea.id) ?? 'zone-dustwaste-bg';
  const degraded = active && state?.method === 'deep' && preview?.deepDegraded;
  // The pass facts the panel header prints (they rode the old
  // in-panel scene's cause bar until the one-stage rework).
  const causeLabel = state?.hasState
    ? active
      ? `Pass ${passNumber} · ${formatClock(state.passMs - accruedDisplay)} left`
      : `Pass ${passNumber} · paused at ${formatClock(state.passMs - state.accruedMs)} left`
    : 'No site claimed yet';
  const buysLabel = preview ? `→ ~${preview.drawsPerPass} draws · ${preview.xpPerPass} XP` : undefined;
  const paused = Boolean(state?.hasState && !active);

  return (
    <div className="space-y-3" data-testid="extraction-panel">
      {(state?.passMethod === 'deep' || state?.method === 'deep') && <BoardCallout board="deep-delve" />}
      {onLeave && !active && (
        <button type="button" onClick={onLeave} className="bl-secondary px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[10px] font-black" data-testid="extraction-close">
          <span className="inline-flex items-center gap-1"><PxIcon name="chevL" size={13} /> Back to actions</span>
        </button>
      )}
      {/* One-stage law (owner ruling 2026-11-04): Home has exactly
          ONE animated stage — the diorama above this workspace —
          and it carries the extraction scene while extraction is
          the active action. This panel used to mount its own
          animated ExtractionScene here, a second living scene
          stacked under the stage; it is now a STILL poster header:
          the site's backdrop plate as a plain image (no actors, no
          drift, no stage machinery) printing the pass facts the
          scene's cause bar carried — pass state, time left,
          expected draws/XP, and progress. Settled passes report
          in the "Just landed" card below, as they always did. */}
      <div className="relative overflow-hidden border-2 border-border" data-testid="extraction-panel-header">
        <img
          src={requirePixelSprite(sceneBackground).url}
          alt=""
          draggable={false}
          className="h-[72px] w-full object-cover"
          style={{ imageRendering: 'pixelated' }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
        {state?.passMethod === 'deep' && (
          <div className="absolute right-2 top-2 border border-indigo-300/60 bg-indigo-950/70 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-indigo-200">
            Deep
          </div>
        )}
        {paused && (
          <div className="absolute left-2 top-2 border-2 border-border bg-bg/85 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-text-primary" data-testid="extraction-panel-paused">
            Paused
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 p-2">
          <div className="flex items-end justify-between gap-2">
            <div className="text-[11px] font-black text-white" data-testid="extraction-panel-cause">{causeLabel}</div>
            {buysLabel && <div className="shrink-0 text-[10px] font-bold text-amber">{buysLabel}</div>}
          </div>
          <div className="mt-1.5 h-1.5 w-full bg-black/60" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Pass progress">
            <div className="h-full bg-amber" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      </div>

      {error && (
        <MobileCard>
          <div className="flex items-center gap-2 text-xs text-red" data-testid="extraction-error">
            <AlertTriangle size={14} /> {error}
            <button type="button" onClick={() => void refresh()} className="ml-auto bl-secondary px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[10px] font-black">
              Retry
            </button>
          </div>
        </MobileCard>
      )}

      <MobileCard>
        <div className="flex items-start justify-between gap-2" data-testid="extraction-readout">
          <div>
            <div className="text-[9px] font-black uppercase tracking-[0.18em] text-text-muted">Extraction</div>
            <div className="text-sm font-black text-text-primary">
              {state?.hasState
                ? `${getRoamingArea(state.passAreaId ?? selectedArea.id).name} — ${state.passMethod === 'deep' ? 'Deep Delve' : 'Surface Sweep'}`
                : 'No site claimed'}
            </div>
            <div className="mt-0.5 text-[10px] text-text-muted">
              {active
                ? 'Working the site. Passes land every 10 minutes while Extraction holds the action slot.'
                : state?.hasState
                  ? 'Paused — extraction only accrues while it is the active action.'
                  : 'Claim a site and start digging up materials for the crafter economy.'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="bl-secondary shrink-0 px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[10px] font-black"
            data-testid="extraction-refresh"
          >
            <RefreshCw size={11} className="mr-1 inline" /> Settle
          </button>
        </div>

        {preview && (
          <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10px]" data-testid="extraction-preview">
            <div className="bg-surface/80 p-2">
              <span className="text-text-muted">Gear factor</span>
              <div className="text-xs font-black text-text-primary">×{preview.gearFactor.toFixed(2)}</div>
              <div className="mt-0.5 leading-snug text-text-muted">
                Pool {Math.round(preview.survivalPool)} vs ~{preview.expectedPassDamage} damage a pass draws at {preview.areaName}
              </div>
            </div>
            <div className="bg-surface/80 p-2">
              <span className="text-text-muted">Per pass</span>
              <div className="text-xs font-black text-text-primary">~{preview.drawsPerPass} draws</div>
              <div className="mt-0.5 leading-snug text-text-muted">
                {preview.xpPerPass} XP · mastery Lv.{state?.mastery.level ?? 1}
                {preview.isHot ? ' · hot area ×1.2' : ''}
              </div>
            </div>
            <div className="bg-surface/80 p-2">
              <span className="text-text-muted">Signature</span>
              <div className="truncate text-xs font-black text-amber">{signature ? signature.displayName : '—'}</div>
              <div className="mt-0.5 leading-snug text-text-muted">
                {signature ? `Only dug here, at ${signature.homeAreaId === selectedArea.id ? 'home' : 'another site'}` : 'No signature material here'}
              </div>
            </div>
          </div>
        )}

        {degraded && (
          <div className="mt-2 flex items-start gap-2 border-2 border-amber/60 bg-amber/10 p-2 text-[11px] font-bold text-text-primary" data-testid="extraction-degraded">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber" />
            Deep Delve is paying as Surface: the gear factor at this site is below ×0.80 with your current loadout. The factor tracks your survival pool — level HP plus shield capacity — against the site's damage, so a higher-capacity shield raises it. The delve resumes full rate when a settling pass prices at ×0.80 or better.
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex" role="group" aria-label="Extraction method">
            <button
              type="button"
              onClick={() => setMethodChoice('surface')}
              className={`px-2.5 py-1.5 text-[10px] font-black ${methodChoice === 'surface' ? 'bl-primary' : 'bl-secondary'}`}
              style={slashClip}
              data-testid="extraction-method-surface"
            >
              Surface Sweep
            </button>
            <button
              type="button"
              onClick={() => deepUnlocked && setMethodChoice('deep')}
              disabled={!deepUnlocked}
              className={`px-2.5 py-1.5 text-[10px] font-black disabled:opacity-50 ${methodChoice === 'deep' ? 'bl-primary' : 'bl-secondary'}`}
              style={slashClip}
              data-testid="extraction-method-deep"
            >
              {deepUnlocked ? 'Deep Delve ×1.5' : <><Lock size={10} className="mr-1 inline" /> Deep Delve</>}
            </button>
          </div>
          <button
            type="button"
            onClick={() => void startExtraction()}
            disabled={starting}
            className="bl-primary px-3 py-1.5 text-[11px] font-black disabled:opacity-50"
            data-testid="extraction-start"
          >
            {starting
              ? 'Claiming…'
              : active && state?.areaId === selectedArea.id && state?.method === methodChoice
                ? 'Site claimed'
                : active
                  ? 'Move site (next pass)'
                  : state?.hasState
                    ? 'Resume extraction here'
                    : 'Start extraction'}
          </button>
        </div>
        {/* Assumption-gaps G7: the Deep Delve lock reason and
            terms used to live only in the button's title=
            attribute — hover text that never renders on a phone.
            The explainer prints as visible text in both states. */}
        <p className="mt-1.5 text-[10px] text-text-muted">
          {deepUnlocked
            ? 'Deep Delve pays 1.5× draws while your gear factor at the site holds ×0.80.'
            : `Deep Delve unlocks at Extraction mastery 5 (currently Lv.${state?.mastery.level ?? 1}) and pays 1.5× draws while your gear factor at the site holds ×0.80.`}
        </p>
        {startError && (
          <div className="mt-2 flex items-start gap-2 border-2 border-red/60 bg-red/10 p-2 text-[11px] font-bold text-text-primary" data-testid="extraction-start-error">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-red" /> {startError}
          </div>
        )}
        <p className="mt-2 text-[10px] leading-snug text-text-muted">
          Finds are materials and essences only — no gear, no credits. Site and method changes take effect at the next pass boundary; the current pass finishes on the terms it started.
        </p>
      </MobileCard>

      <MobileCard>
        <div className="mb-2 flex items-center justify-between" data-testid="extraction-site-picker">
          <div className="text-[9px] font-black uppercase tracking-[0.18em] text-text-muted">Site</div>
          <CurrentAreaChip onClick={() => setShowAreas((v) => !v)} />
        </div>
        {showAreas ? (
          <div className="space-y-2">
            <AreaPickerList
              onSelect={(area) => {
                setSelectedArea(area.id);
                setShowAreas(false);
              }}
            />
          </div>
        ) : (
          <p className="text-[11px] text-text-muted">
            Extraction works your current area — {selectedArea.name}. Its signature material
            {signature ? ` (${signature.displayName})` : ''} only comes out of the ground here.
          </p>
        )}
      </MobileCard>

      {lastPasses.length > 0 && (
        <MobileCard>
          <div data-testid="extraction-last-passes" className="mb-1 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-text-muted">
            <CheckCircle size={11} className="text-green" /> Just landed
          </div>
          <div className="space-y-1.5">
            {lastPasses.map((pass) => (
              <div key={pass.index} className="bg-surface/80 p-2 text-[11px]" data-testid={`extraction-pass-${pass.index}`}>
                <div className="flex justify-between gap-2">
                  <span className="font-black text-text-primary">
                    Pass {pass.index} · {ROAMING_AREAS.find((a) => a.id === pass.areaId)?.name ?? pass.areaId}
                    {pass.method === 'deep' ? ' · Deep Delve' : ''}
                    {pass.deepDegraded ? ' · paid as Surface' : ''}
                  </span>
                  <span className="font-black text-purple-300">+{pass.xpAwarded} XP</span>
                </div>
                <div className="mt-0.5 text-text-secondary">
                  {formatFinds({ ...pass.materials, ...pass.essences })}
                  {pass.signatureUnits > 0 && (
                    <span className="text-amber"> · signature ×{pass.signatureUnits}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </MobileCard>
      )}

      {(Object.keys(sessionFinds).length > 0 || Object.keys(sessionEssences).length > 0) && (
        <MobileCard>
          <div data-testid="extraction-session-finds" className="mb-1 text-[9px] font-black uppercase tracking-[0.18em] text-text-muted">This session</div>
          <p className="text-[11px] leading-snug text-text-secondary">
            {formatFinds({ ...sessionFinds, ...sessionEssences })}
          </p>
          <p className="mt-1 text-[10px] text-text-muted">
            {state?.finalizedPasses ?? 0} passes all-time · {state?.totalXpAwarded ?? 0} XP banked from extraction
          </p>
        </MobileCard>
      )}
    </div>
  );
};

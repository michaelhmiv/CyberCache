import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { MobileCard } from '../layout/MobileCard';
import { PrepActionBar } from './PrepActionBar';
import { PresetSwitcher } from '@/components/action/PresetSwitcher';
import { useActivityStore, useBossStore, useLoadoutStore, usePlayerStore, useSurvivalStore, useWorldBossStore } from '../../store';
import { useEconomyTransactLock } from '@/auth/useEconomyTransactLock';
import { buildBossFightActivity } from '../../lib/activity/activityBuilders';
import { buildInitialTimeline, runFightAnimation, type FightOutcome, type FightTimeline } from '../../lib/animation/fightTimeline';
import { selectEquippedWeapons } from '@/lib/loadout/equippedWeaponTruth';
import { cacheRankBonuses } from '@/content/cacheRank';
import {
  WORLD_BOSS_CHASSIS_BY_ID,
  WORLD_BOSS_COMMUNAL_PER_TIER,
  WORLD_BOSS_PERSONAL_MILESTONES,
  planWorldBossPayouts,
  worldBossDefFor,
} from '@/content/worldBoss';
import { weekWindow } from '@/content/leaderboards';
import { triggerHaptic } from '@/lib/feedback/haptics';
import { panelClip } from '@/lib/ui/clips';
import type { PhaseAnalysis } from '../../types/boss';
import type { WorldBossAttemptResponse } from '@/lib/api/worldBossService';

const slashClip = { clipPath: 'polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%)' };

function formatWeekEnd(isoWeek: string): string {
  try {
    const { end } = weekWindow(isoWeek);
    const label = new Date(end).toLocaleString('en-US', {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${label} UTC`;
  } catch {
    return 'Monday 00:00 UTC';
  }
}

/** The remedy line for a refused attempt — every "no" carries its
 *  remedy (DESIGN.md). The Chef's statuses are the facts: 429 is
 *  the daily cap, 409 is a settled week or a dead hunter. */
function attemptRefusal(attemptError: { message: string; status: number } | null): string | null {
  if (!attemptError) return null;
  if (attemptError.status === 429) {
    return 'Daily attempt cap reached. Attempts reset at 00:00 UTC — the pool keeps burning without you until then.';
  }
  if (attemptError.status === 409 && /dead/i.test(attemptError.message)) {
    return 'Your hunter is dead. Resurrect from the death sheet, then attempt again.';
  }
  if (attemptError.status === 409) {
    return 'This week has already settled. The next chassis wakes Monday at 00:00 UTC.';
  }
  return attemptError.message;
}

/**
 * WorldBossPanel — the Weekly World Boss surface (issue #223,
 * PR-09), living in Home's Boss workspace beside the regional
 * bosses (the picker sheet's segment switch is its door; it adds
 * no Home rail stop, DESIGN.md §2).
 *
 * Everything on this panel is the Chef's record, mirrored by
 * worldBossSlice: the shared tier pool, the week's two modifier
 * rules, the caller's contribution and milestone standing, and
 * past weeks' payouts. Modifier intel is FACTS ONLY (Boss Intel
 * Law) — the chassis's mechanics, resistances, and the week's
 * rules; there is no readiness or win-chance figure anywhere on
 * this surface. Guests see the full panel with real data (Guest
 * Visibility Law); only the Attempt action locks, at the button.
 *
 * An attempt sends intent only (nonce + risk — the Chef prices
 * the server-derived loadout, #207) and the returned result plays
 * back on the ONE Home Stage via the boss store's world boss
 * presentation (One-Stage Law): this panel keeps prep, launch,
 * and the result, and mounts no fight stage of its own. Attempts
 * price no prepared consumables in v1 — PR-08's applier settles
 * damage against the pool atomically and has no consumable
 * deduction path, so there is no prep row here (see PR body).
 */
export const WorldBossPanel: React.FC<{ onLeave: () => void }> = ({ onLeave }) => {
  const current = useWorldBossStore((s) => s.current);
  const history = useWorldBossStore((s) => s.history);
  const loading = useWorldBossStore((s) => s.loading);
  const loaded = useWorldBossStore((s) => s.loaded);
  const loadError = useWorldBossStore((s) => s.error);
  const attempting = useWorldBossStore((s) => s.attempting);
  const attemptError = useWorldBossStore((s) => s.attemptError);
  const load = useWorldBossStore((s) => s.load);
  const attempt = useWorldBossStore((s) => s.attempt);
  const clearAttemptError = useWorldBossStore((s) => s.clearAttemptError);

  const player = usePlayerStore();
  const loadout = useLoadoutStore();
  const bossStore = useBossStore();
  const activity = useActivityStore();
  const isDead = useSurvivalStore((s) => s.isDead);
  const reducedMotion = !!useReducedMotion();
  const { locked, guardTransact, prompt } = useEconomyTransactLock();

  const [result, setResult] = useState<WorldBossAttemptResponse | null>(null);
  const [walking, setWalking] = useState(false);
  const animationCancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  useEffect(() => {
    void load();
  }, [load]);

  // Leaving mid-walk retires the stage presentation with the panel
  // (the BossEncounterPanel rule): a finished or abandoned walk
  // must never linger as a stale stage mount.
  useEffect(() => {
    const cancel = animationCancelRef.current;
    return () => {
      cancel.cancelled = true;
      useBossStore.getState().clearWorldBossPresentation();
    };
  }, []);

  const cycle = current?.cycle ?? null;
  const def = useMemo(() => (cycle ? worldBossDefFor(cycle) : null), [cycle]);

  // Animation scaffolding only: the phase name/order come from the
  // chassis def (one tier beat). No scores are computed or shown —
  // the Chef's returned attempt drives the walk.
  const animationPhases: PhaseAnalysis[] = useMemo(
    () =>
      (def?.phases ?? []).map((phase) => ({
        phaseId: phase.id,
        phaseName: phase.name,
        score: 0,
        status: 'close' as const,
        currentAnswers: [],
        missingCounters: [],
        relevantConsumables: [],
        explanation: phase.description,
      })),
    [def],
  );

  const settlementPreview = useMemo(() => {
    if (!cycle) return null;
    const contribution = current?.contribution;
    const planned = planWorldBossPayouts({
      tier1Hp: cycle.tier1Hp,
      tiersCleared: cycle.tiersCleared,
      contributions: contribution
        ? [{ userId: 'self', totalDamage: contribution.totalDamage, attemptsCount: contribution.attemptsCount }]
        : [],
    });
    return planned[0] ?? null;
  }, [cycle, current?.contribution]);

  if (!current || !cycle || !def) {
    return (
      <div className="space-y-3" data-testid="world-boss-panel">
        <div className="relative overflow-hidden border-2 border-border bg-surface/95 p-3" style={panelClip}>
          <div className="flex items-center gap-2">
            <PxIcon name="skull" size={17} className="text-red" />
            <div className="text-sm font-black text-text-primary">Weekly World Boss</div>
          </div>
          {loadError && !loading ? (
            <>
              <div className="mt-2 text-[11px] leading-snug text-text-secondary">
                The World Boss record could not be read. {loadError}
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="bl-primary mt-2 min-h-[44px] w-full py-2 text-xs font-black uppercase tracking-wider"
              >
                Retry
              </button>
            </>
          ) : (
            <div className="mt-2 text-[11px] text-text-muted">{loaded ? 'No cycle on record.' : 'Reading the week’s record…'}</div>
          )}
        </div>
      </div>
    );
  }

  const { chassis, modifiers, contribution, attemptsToday, dailyAttemptCap, personalMilestone, nextMilestone } = current;
  const attemptsLeft = Math.max(0, dailyAttemptCap - attemptsToday);
  const poolBurnedPct = cycle.tierHpMax > 0
    ? Math.max(0, Math.min(100, Math.round(((cycle.tierHpMax - cycle.tierHpRemaining) / cycle.tierHpMax) * 100)))
    : 0;
  const settled = cycle.settledAt !== null;
  const busy = attempting || walking;
  const refusal = attemptRefusal(attemptError);
  const attemptDisabled = busy || settled || attemptsLeft <= 0 || isDead;
  const barDetail = settled
    ? 'Week settled — payouts are automatic'
    : isDead
      ? 'Hunter is dead — resurrect to attempt'
      : attemptsLeft <= 0
        ? 'Daily cap reached — resets 00:00 UTC'
        : `${attemptsLeft} of ${dailyAttemptCap} attempts left today · free`;

  const handleAttempt = async () => {
    if (!def || busy) return;
    clearAttemptError();
    setResult(null);
    const pre = cycle;
    const weapon = selectEquippedWeapons(loadout)[0];
    const shield = loadout.getShield() || null;

    // Stage the encounter on the activity record (the regional
    // boss pattern): the stage follows the record, and the
    // diorama's world boss branch keys on its targetId.
    try {
      const currentActivity = activity.current;
      const isThisBoss = currentActivity.kind === 'boss_fight' && currentActivity.targetType === 'boss' && currentActivity.targetId === def.id;
      if (!isThisBoss) {
        await activity.start(buildBossFightActivity(def, weapon, 'fight'));
      } else if (currentActivity.bossPhase !== 'fight') {
        activity.setBossPhase('fight');
      }
    } catch (stageError) {
      setResult(null);
      useWorldBossStore.setState({
        attemptError: {
          message: stageError instanceof Error ? stageError.message : 'Unable to stage the encounter.',
          status: 0,
        },
      });
      return;
    }

    const settledAttempt = await attempt(bossStore.selectedRisk);
    if (!settledAttempt) {
      // The refusal is on the slice (attemptError); restage to
      // prep so the record stops claiming a fight is in progress.
      if (activity.current.kind === 'boss_fight' && activity.current.targetId === def.id) {
        void activity.start(buildBossFightActivity(def, weapon, 'prep')).catch(() => {});
      }
      return;
    }

    // Present the Chef's already-decided attempt through the
    // timeline's shape: the pool the player faced is the tier's
    // pool BEFORE the attempt (pre), and the walk travels from
    // the pre-attempt remainder to the Chef's post-attempt truth
    // — to zero when the attempt broke the tier.
    const tierBroke = settledAttempt.tiersCleared >= 1;
    const fightOutcome: FightOutcome = {
      result: {
        victory: tierBroke,
        winChance: 0,
        bossHpRemaining: tierBroke
          ? 0
          : Math.max(0, Math.min(100, (settledAttempt.tierHpRemaining / Math.max(1, settledAttempt.tierHpMax)) * 100)),
        phaseFailed: undefined,
      },
      creditsDelta: 0,
      bonusLootRolls: 0,
      consumedConsumables: {},
      loot: [],
      extraLoot: false,
    };
    const initialTimeline = buildInitialTimeline(
      fightOutcome,
      pre.tierHpMax,
      player.level,
      shield?.hp ?? 0,
      cacheRankBonuses(player.cacheRankSpends).maxHp,
    );
    initialTimeline.bossHp = Math.max(0, Math.min(pre.tierHpMax, pre.tierHpRemaining));

    const bossState = useBossStore.getState();
    const publishTimeline = (snapshot: FightTimeline) => {
      bossState.setWorldBossPresentation({
        timeline: snapshot,
        phases: animationPhases,
        isoWeek: pre.isoWeek,
        chassisId: def.id,
        weapon,
      });
      bossState.applyLiveTick({ bossHp: snapshot.bossHp, medkitsConsumed: 0, damageDealt: 0 });
    };
    bossState.startLiveFight(def.id, pre.tierHpMax);
    publishTimeline(initialTimeline);
    triggerHaptic('boss_telegraph');
    setWalking(true);
    const cancel = { cancelled: false };
    animationCancelRef.current = cancel;
    const finalTimeline = await runFightAnimation(initialTimeline, animationPhases, reducedMotion, cancel, publishTimeline);
    if (cancel.cancelled) return;
    publishTimeline(finalTimeline);
    bossState.endLiveFight(tierBroke ? 'victory' : 'defeat');
    // The attempt has resolved: restage the record to prep (the
    // shared pool did not die — 'resolved' labels like "Defeated"
    // would lie about a communal pool), retire the presentation,
    // and show the result.
    try {
      await activity.start(buildBossFightActivity(def, weapon, 'prep'));
    } catch {
      // The result still shows; the next staging write corrects it.
    }
    bossState.clearWorldBossPresentation();
    setWalking(false);
    setResult(settledAttempt);
  };

  return (
    <div className="space-y-3" data-testid="world-boss-panel">
      {/* Header — the week's chassis, its dossier, and its facts. */}
      <div className="relative overflow-hidden border-2 border-red/40 bg-red/[0.06] p-3" style={panelClip}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <PxIcon name="skull" size={20} className="shrink-0 text-red" />
            <div>
              <div className="text-lg font-black leading-tight text-text-primary">{chassis.name}</div>
              <div className="text-[11px] text-text-muted">
                Weekly World Boss · Tier {cycle.currentTier} · Week ends {formatWeekEnd(cycle.isoWeek)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLeave}
            className="bl-secondary inline-flex min-h-[44px] shrink-0 items-center justify-center px-2 py-1 text-[11px] font-black text-amber"
          >
            Bosses
          </button>
        </div>
        {chassis.dossier && (
          <div className="mt-2 text-[11px] italic leading-snug text-text-muted">{chassis.dossier}</div>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {chassis.weaknesses.map((e) => (
            <span key={`w-${e}`} className="border border-green/30 bg-green/10 px-1.5 py-0.5 text-[11px] font-bold text-green">Weak: {e}</span>
          ))}
          {chassis.resistances.map((e) => (
            <span key={`r-${e}`} className="border border-red/30 bg-red/10 px-1.5 py-0.5 text-[11px] font-bold text-red">Resist: {e}</span>
          ))}
          <span className="border border-border bg-surface px-1.5 py-0.5 text-[11px] font-bold text-text-secondary">{chassis.element} chassis</span>
        </div>
        <div className="mt-2 border-t border-border/40 pt-2 text-[11px] leading-snug text-text-secondary">
          <span className="font-black text-amber">{chassis.mechanic.name}: </span>
          {chassis.mechanic.description}
        </div>
      </div>

      {/* The shared pool — communal HP and the Overkill tier. */}
      <MobileCard className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber">Tier {cycle.currentTier} Pool</div>
          <div className="text-[11px] font-bold tabular-nums text-text-muted">
            {cycle.tiersCleared} tier{cycle.tiersCleared === 1 ? '' : 's'} cleared
          </div>
        </div>
        <div
          className="relative h-4 overflow-hidden border-2 border-border bg-bg"
          style={slashClip}
          data-testid="wb-tier-progress"
          role="progressbar"
          aria-valuenow={poolBurnedPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Tier ${cycle.currentTier} pool burned`}
        >
          <div className="h-full bg-red" style={{ width: `${poolBurnedPct}%` }} />
        </div>
        <div className="flex items-baseline justify-between gap-2 text-[11px]">
          <span className="font-black tabular-nums text-text-primary">
            {cycle.tierHpRemaining.toLocaleString()} / {cycle.tierHpMax.toLocaleString()} HP
          </span>
          <span className="tabular-nums text-text-muted">{poolBurnedPct}% burned</span>
        </div>
        <div className="text-[11px] leading-snug text-text-muted">
          When this pool empties, Tier {cycle.currentTier + 1} opens at once at ×1.6 the health. There is no cap — the week ends Monday 00:00 UTC, not when a tier falls.
        </div>
      </MobileCard>

      {/* Weekly modifier intel — the week's rules, facts only. */}
      <div className="grid grid-cols-1 gap-2" data-testid="wb-modifiers">
        {modifiers.map((modifier) => (
          <div key={modifier.id} className="border-2 border-border bg-surface p-2.5" style={slashClip} data-testid="wb-modifier-card">
            <div className="flex items-center gap-2">
              <PxIcon name="bolt" size={15} className="shrink-0 text-amber" />
              <div className="text-xs font-black text-text-primary">{modifier.name}</div>
            </div>
            <div className="mt-1 text-[11px] leading-snug text-text-secondary">{modifier.intel}</div>
          </div>
        ))}
      </div>

      {/* Personal milestone track — the 60% leg. */}
      <MobileCard className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber">Your Damage — Personal 60%</div>
          <div className="text-[11px] font-bold tabular-nums text-text-muted">
            {(contribution?.totalDamage ?? 0).toLocaleString()} dmg · {contribution?.attemptsCount ?? 0} attempt{(contribution?.attemptsCount ?? 0) === 1 ? '' : 's'}
          </div>
        </div>
        <div data-testid="wb-milestone-track" className="space-y-1.5">
          {WORLD_BOSS_PERSONAL_MILESTONES.map((step) => {
            const required = Math.floor(step.damageFraction * Math.max(1, cycle.tier1Hp));
            const reached = personalMilestone >= step.milestone;
            return (
              <div
                key={step.milestone}
                className={`flex items-center gap-2 border px-2 py-1.5 ${reached ? 'border-amber/50 bg-amber/[0.07]' : 'border-border bg-bg/70'}`}
                style={slashClip}
              >
                <PxIcon name={reached ? 'check' : 'dot'} size={14} className={reached ? 'shrink-0 text-amber' : 'shrink-0 text-text-muted'} />
                <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-text-primary">
                  Step {step.milestone} · {required.toLocaleString()} dmg
                </span>
                <span className="shrink-0 text-[11px] font-black tabular-nums text-text-secondary">
                  {step.credits.toLocaleString()} cr · {step.xp.toLocaleString()} XP{step.cacheKeys > 0 ? ` · ${step.cacheKeys} key` : ''}
                </span>
              </div>
            );
          })}
        </div>
        {nextMilestone ? (
          <div className="text-[11px] text-text-muted">
            Next step at {nextMilestone.damageRequired.toLocaleString()} total damage — {(Math.max(0, nextMilestone.damageRequired - (contribution?.totalDamage ?? 0))).toLocaleString()} to go.
          </div>
        ) : (
          <div className="text-[11px] text-text-muted">Top step reached — every step pays cumulatively at settlement.</div>
        )}
      </MobileCard>

      {/* Communal leg — the 40%: what the whole field earns per tier. */}
      <MobileCard className="space-y-1.5">
        <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber">Communal 40% — Every Contributor</div>
        <div className="text-[11px] leading-snug text-text-secondary">
          {WORLD_BOSS_COMMUNAL_PER_TIER.credits} cr + {WORLD_BOSS_COMMUNAL_PER_TIER.xp} XP per tier the whole field clears, plus 1 cache key per 3 tiers (weekly cap applies). One damaging attempt is enough to share.
        </div>
        {settlementPreview && (contribution?.attemptsCount ?? 0) > 0 ? (
          <div className="border-t border-border/40 pt-1.5 text-[11px] tabular-nums text-text-primary" data-testid="wb-settlement-preview">
            At {cycle.tiersCleared} tier{cycle.tiersCleared === 1 ? '' : 's'} cleared, your settlement stands at{' '}
            <span className="font-black text-amber">{settlementPreview.creditsAwarded.toLocaleString()} cr</span> ·{' '}
            {settlementPreview.xpAwarded.toLocaleString()} XP · {settlementPreview.cacheKeysAwarded} key{settlementPreview.cacheKeysAwarded === 1 ? '' : 's'} — the Chef pays it automatically when the week closes.
          </div>
        ) : (
          <div className="border-t border-border/40 pt-1.5 text-[11px] text-text-muted">
            Land one damaging attempt to join the communal payout.
          </div>
        )}
      </MobileCard>

      {prompt}

      {refusal && (
        <div className="border-2 border-red/50 bg-red/[0.07] p-2.5 text-[11px] leading-snug text-text-secondary" style={slashClip} data-testid="wb-attempt-error">
          <span className="font-black text-red">Attempt refused. </span>
          {refusal}
        </div>
      )}

      {result && (
        <MobileCard className="space-y-1.5" >
          <div className="flex items-center gap-2" data-testid="wb-result">
            <PxIcon name={result.tiersCleared >= 1 ? 'trophy' : 'burst'} size={15} className="shrink-0 text-amber" />
            <div className="text-xs font-black text-text-primary">
              {result.damage.toLocaleString()} damage{result.tiersCleared >= 1 ? ` — ${result.tiersCleared} tier${result.tiersCleared === 1 ? '' : 's'} broke` : ''}
            </div>
          </div>
          <div className="text-[11px] tabular-nums text-text-secondary">
            The pool now stands at Tier {result.currentTier} · {result.tierHpRemaining.toLocaleString()} / {result.tierHpMax.toLocaleString()} HP. Your week: {result.contribution.totalDamage.toLocaleString()} damage across {result.contribution.attemptsCount} attempt{result.contribution.attemptsCount === 1 ? '' : 's'}.
          </div>
          <div className="text-[11px] text-text-muted">
            The fight above is the simulation of the Chef’s settled attempt — world boss attempts don’t wound your hunter.
          </div>
        </MobileCard>
      )}

      {/* Past weeks — the record, matching the history route. */}
      {history.length > 0 && (
        <MobileCard className="space-y-1.5">
          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber">Past Weeks</div>
          <div data-testid="wb-history" className="space-y-1.5">
            {history.map((entry) => {
              const name = WORLD_BOSS_CHASSIS_BY_ID.get(entry.chassisId)?.name ?? entry.chassisId;
              return (
                <div key={entry.isoWeek} className="flex items-center gap-2 border border-border bg-bg/70 px-2 py-1.5" style={slashClip}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-bold text-text-primary">{name}</div>
                    <div className="text-[11px] tabular-nums text-text-muted">
                      {entry.tiersCleared} tier{entry.tiersCleared === 1 ? '' : 's'} · {(entry.contribution?.totalDamage ?? 0).toLocaleString()} dmg
                    </div>
                  </div>
                  {entry.payout ? (
                    <span className="shrink-0 text-[11px] font-black tabular-nums text-amber">
                      +{entry.payout.credits.toLocaleString()} cr{entry.payout.cacheKeys > 0 ? ` · ${entry.payout.cacheKeys} key${entry.payout.cacheKeys === 1 ? '' : 's'}` : ''}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] text-text-muted">{entry.settledAt ? 'No payout' : 'Settles Monday'}</span>
                  )}
                </div>
              );
            })}
          </div>
        </MobileCard>
      )}

      {/* The fold: build switcher + the attempt bar, direct
          children of the panel root so the bar rides the fold. */}
      <PresetSwitcher />
      <PrepActionBar
        testId="wb-prep-bar"
        buttonTestId="wb-attempt-button"
        title={chassis.name}
        detail={barDetail}
        buttonLabel={busy ? 'Fighting…' : locked ? 'Attempt — sign in' : 'Attempt'}
        onAction={() => guardTransact('attempt the World Boss', () => void handleAttempt())}
        disabled={attemptDisabled && !locked}
      />
    </div>
  );
};

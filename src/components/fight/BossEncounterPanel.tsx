import { triggerHaptic } from '@/lib/feedback/haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PxIcon, type PxIconName } from '@/components/pixelArt/PxIcon';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, CheckCircle, Lock } from 'lucide-react';
import type { BossDef, PhaseAnalysis } from '../../types/boss';
import { RiskSetting } from '../../types/game';
import { CONSUMABLES } from '../../constants/consumables';
import { legendaryEffectName } from '../../constants/legendaryEffects';
import { RARITIES } from '../../constants/rarities';
import { getBossRiskModifiers } from '../../lib/simulation/bossSimulator';
import { buildBossFightActivity } from '../../lib/activity/activityBuilders';
import { buildInitialTimeline, runFightAnimation, type FightOutcome, type FightTimeline } from '../../lib/animation/fightTimeline';
import { stopTransitionProps } from '../../lib/animation/uiMotion';
import { getActionSkillState, verifyBossFight, type ChefVerifyBossResult } from '../../lib/chef/chefClient';
import { ACTION_SKILL_DEFS, type ActionSkillStateView } from '@/content/actionSkills';
import { cacheRankBonuses } from '@/content/cacheRank';
import { getSkillTreeVisual } from '@/constants/skillTreeVisuals';
import type { SkillTreeType } from '@/types/game';
import { ActionSkillCard } from './ActionSkillCard';
import { CounterStanceCard } from './CounterStanceCard';
import type { CounterStanceId } from '@/content/counterStance';
import { PrepActionBar } from './PrepActionBar';
import { PresetSwitcher } from '@/components/action/PresetSwitcher';
import { bossFeeMultiplier, bossBaseFee, escalatedBossFee } from '../../lib/bossFees';
import { applyBossConsumableDisplayEvents } from '../../lib/chef/bossResultAdapter';
import { syncBossAttemptResult } from '../../lib/api/verifiedStateSync';
import { useActivityStore, useBossStore, useLoadoutStore, usePlayerStore, useSurvivalStore } from '../../store';
import { MobileCard } from '../layout/MobileCard';
import { LootMoment } from '../pixelArt/LootMoment';
import { GhostHpBar } from '../pixelArt/PixelFx';
import { PixelConsumable } from '@/components/pixelArt/PixelConsumable';
import { QuickBuyPlus } from '@/components/quickbuy/QuickBuyPlus';
import { BossStamp } from '@/components/common/BossStamp';
import { BossCell } from '@/components/common/BossCell';
import { BossArenaPlate } from '@/components/common/BossArenaPlate';
import { REGION_1_BOSSES } from '../../constants/bosses';

/**
 * BossEncounterPanel — the shipped boss flow (Phase 0, Slice 1).
 *
 * Replaces BossPrepModal (deleted): the modal was unreachable, and the
 * panel that shipped in its place only set an activity flag — the
 * fight never resolved. This panel is the whole loop in the Fight
 * workspace:
 *
 *   prep → ONE Chef attempt (POST /api/verify-boss) → Sample-B-paced
 *   animation of the returned outcome → result (LootMoment on victory,
 *   real charged costs on defeat).
 *
 * Design law (owner directive): prep shows BOSS INTEL ONLY — the
 * boss's own stats, mechanic, phases, and declared counters, plus the
 * player's loadout and the consumables they choose to prepare. It
 * NEVER shows a win chance, a readiness %, or a "what you need"
 * verdict: figuring out whether the prep answers the boss is the
 * strategy. The client computes no outcome here — the Chef resolves
 * the attempt and persists fee, consumption, loot, pity, and unlocks.
 */

/** Idempotency nonce for one attempt — unique per user tap, stable per send. */
const nextAttemptNonce = (): number => Date.now();

const slashClip = { clipPath: 'polygon(8px 0,100% 0,calc(100% - 8px) 100%,0 100%)' };
const panelClip = { clipPath: 'polygon(12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%,0 12px)' };

type PanelStage = 'prep' | 'fighting' | 'result';

const rarityColor = (rarity?: string) => RARITIES[rarity as keyof typeof RARITIES]?.color || RARITIES.Common.color;

const legendaryName = legendaryEffectName;

/** Boss vitals as proportional bars — each pool sized against the largest. */
const BossVitals: React.FC<{ boss: BossDef }> = ({ boss }) => {
  const max = Math.max(1, boss.health, boss.shield, boss.armor);
  const rows = [
    { label: 'HP', icon: 'heart' as PxIconName, hex: '#FF4B5C', value: boss.health, color: 'bg-red', text: 'text-red' },
    { label: 'Shield', icon: 'bolt' as PxIconName, hex: '#F7D20B', value: boss.shield, color: 'bg-cyan', text: 'text-cyan' },
    { label: 'Armor', icon: 'armor' as PxIconName, hex: '#A855F7', value: boss.armor, color: 'bg-purple', text: 'text-purple' },
  ];
  return (
    <div className="space-y-1.5" data-testid="boss-vitals">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-2">
          <div className="flex w-14 items-center gap-1 text-[9px] font-black uppercase text-text-muted">
            <span className={`inline-flex ${row.text}`}><PxIcon name={row.icon} size={13} color={row.hex} /></span>{row.label}
          </div>
          <div className="relative h-2.5 flex-1 overflow-hidden border-2 border-border bg-bg" style={slashClip}>
            <motion.div
              className={`absolute inset-y-0 left-0 ${row.color}`}
              initial={{ width: 0 }}
              animate={{ width: `${(row.value / max) * 100}%` }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            />
          </div>
          <div className={`w-16 text-right font-mono text-[11px] font-black ${row.text}`}>{row.value.toLocaleString()}</div>
        </div>
      ))}
      <div className="flex items-center gap-2 text-[10px] text-text-muted">
        <span className="font-black uppercase">Boss DPS</span>
        <span className="font-mono font-black text-text-primary">{boss.dps.toLocaleString()}</span>
      </div>
    </div>
  );
};

/**
 * Attack pattern intel (slice C1) — the boss's authored hit rhythm,
 * stated as the boss's facts: how often it hits, the special's name
 * and cycle, the share of its damage the special carries, and the
 * quiet seconds its rhythm leaves (where a shield recharges — the
 * boss's gaps, not the player's odds: Boss Intel Law). Renders only
 * for cadence-carrying bosses; cadence-less fights show nothing.
 */
const AttackPattern: React.FC<{ boss: BossDef }> = ({ boss }) => {
  const cadence = boss.cadence;
  if (!cadence) return null;
  const quietSeconds =
    cadence.hitIntervalSeconds > 3 ? 'Quiet ticks between hits — shields recharge in them.' : null;
  const rows = [
    { label: 'Hits', value: `Every ${cadence.hitIntervalSeconds}s` },
    {
      label: 'Special',
      value: `${cadence.specialName} · every ${cadence.specialEverySeconds}s · ~${Math.round(cadence.specialShare * 100)}% of damage`,
    },
    { label: 'Wind-up', value: `${cadence.windupSeconds}s telegraph` },
  ];
  return (
    <div className="mt-2 border-t border-border/40 pt-2" data-testid="boss-attack-pattern">
      <div className="text-[11px] font-black uppercase tracking-[0.22em] text-amber">Attack Pattern</div>
      <div className="mt-1 space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline gap-2 text-[11px]">
            <span className="w-14 shrink-0 font-black uppercase text-text-muted">{row.label}</span>
            <span className="font-bold text-text-primary">{row.value}</span>
          </div>
        ))}
        {quietSeconds && <div className="text-[11px] text-text-muted">{quietSeconds}</div>}
      </div>
    </div>
  );
};

/**
 * Fight card — the readouts of the Chef's already-decided outcome
 * (charge track, HP bars, phase line, damage popups). The animated
 * fight itself no longer mounts here: under the One-Stage Law
 * (owner ruling 2026-11-06) it plays on the MAIN STAGE, fed by the
 * presentation this panel publishes to the boss store per timeline
 * snapshot — exactly one animated fight exists.
 */
const FightCard: React.FC<{
  timeline: FightTimeline;
  phases: PhaseAnalysis[];
  bossName: string;
  bossId: string;
  reducedMotion: boolean | null;
  /** Action skill (0030): the attempt's decided fire facts, if any —
   *  the charge track draining to its post-attempt value.
   *  Presentation only. */
  actionSkillFire?: { tree: SkillTreeType; fired: boolean; chargeAfter: number } | null;
  /**
   * DATA-01 (audit fix A): the hunter's REAL account HP from the
   * survival store — the same values every persistent readout shows.
   * Boss attempts never wound account HP (death/resurrection is the
   * roaming system), so the Player row reports these untouched values
   * instead of the timeline's narrative pool, which used to present a
   * fabricated "228 / 760" as if it were the account's health.
   */
  accountHp: number;
  accountHpMax: number;
}> = ({ timeline, phases, bossName, bossId, reducedMotion, actionSkillFire, accountHp, accountHpMax }) => {
  const playerPct = accountHpMax > 0 ? (accountHp / accountHpMax) * 100 : 0;
  const bossPct = timeline.bossHpMax > 0 ? (timeline.bossHp / timeline.bossHpMax) * 100 : 0;
  const currentPhase = phases[Math.min(timeline.currentPhaseIndex, phases.length - 1)];
  const recentPopups = timeline.damageLog.slice(-3);
  const fireVisual = actionSkillFire ? getSkillTreeVisual(actionSkillFire.tree) : null;
  return (
    <MobileCard className="space-y-2 border-red/30 bg-red/5">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red">
        <PxIcon name="crosshair" size={13} />
        Combat Resolution
      </div>
      {actionSkillFire && fireVisual && (
        <div className="space-y-1" data-testid="fight-action-skill-charge">
          <div className="flex items-center justify-between text-[10px] text-text-muted">
            <span className="flex items-center gap-1">
              <span style={{ fontSize: 11, color: fireVisual.color }}>{fireVisual.sigil}</span>
              {ACTION_SKILL_DEFS[actionSkillFire.tree].name}
              {actionSkillFire.fired && <span className="font-black" style={{ color: fireVisual.color }}>FIRED</span>}
            </span>
            <span className="font-black text-text-primary">{Math.floor(actionSkillFire.chargeAfter)} charge</span>
          </div>
          <div className="relative h-2 overflow-hidden border-2 border-border bg-bg">
            <motion.div
              className="absolute inset-y-0 left-0"
              style={{ backgroundColor: fireVisual.color }}
              initial={{ width: actionSkillFire.fired ? '100%' : `${actionSkillFire.chargeAfter}%` }}
              animate={{ width: `${actionSkillFire.chargeAfter}%` }}
              transition={{ duration: reducedMotion ? 0 : 1.2, ease: 'easeOut', delay: 0.4 }}
            />
          </div>
        </div>
      )}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] text-text-muted">
          <span className="flex items-center gap-1"><PxIcon name="heart" size={13} className="text-green" /> Player</span>
          <span className="font-black text-text-primary">{accountHp.toLocaleString()} / {accountHpMax.toLocaleString()}</span>
        </div>
        <GhostHpBar pct={playerPct} color="#4ADE80" reduced={reducedMotion === true} testId="fight-player-hp" />
        <div className="text-[9px] text-text-muted">Account HP — boss attempts don&apos;t wound your hunter; the stage above is the simulation.</div>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px] text-text-muted">
          <span className="flex items-center gap-1"><BossStamp bossId={bossId} size={14} /> {bossName}</span>
          <span className="font-black text-text-primary">{timeline.bossHp.toLocaleString()} / {timeline.bossHpMax.toLocaleString()}</span>
        </div>
        <GhostHpBar pct={bossPct} color="#F87171" reduced={reducedMotion === true} testId="fight-boss-hp" />
      </div>
      {currentPhase && (
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-text-muted">Phase {Math.min(timeline.currentPhaseIndex + 1, phases.length)} / {phases.length}</span>
          <span className="font-black uppercase text-text-primary">{currentPhase.phaseName}</span>
        </div>
      )}
      {recentPopups.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {recentPopups.map((popup) => (
            <div
              key={popup.id}
              className={`rounded border px-1.5 py-0.5 text-[10px] font-black ${
                popup.target === 'boss' ? 'border-red/40 bg-red/10 text-red' : 'border-amber/40 bg-amber/10 text-amber'
              }`}
            >
              −{popup.value.toLocaleString()} <span className="text-text-muted">· {popup.phaseName}</span>
            </div>
          ))}
        </div>
      )}
    </MobileCard>
  );
};

export const BossEncounterPanel: React.FC<{
  boss: BossDef;
  onChangeBoss: () => void;
  onLeave: () => void;
}> = ({ boss, onChangeBoss, onLeave }) => {
  const player = usePlayerStore();
  const bossStore = useBossStore();
  const loadout = useLoadoutStore();
  const activity = useActivityStore();
  // DATA-01: the account HP every persistent readout shows (survival
  // store) — the fight card's Player row reports these real values.
  const accountHp = useSurvivalStore((state) => state.currentHp);
  const accountHpMax = useSurvivalStore((state) => state.maxHp);
  const reducedMotion = useReducedMotion();

  const [stage, setStage] = useState<PanelStage>('prep');
  const [result, setResult] = useState<ChefVerifyBossResult | null>(null);
  const [lootMomentDone, setLootMomentDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fightTimeline, setFightTimeline] = useState<FightTimeline | null>(null);
  const animationCancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  // Action skill (0030): the player's own signature state, from the
  // Chef's payloads only. `fireArmed` is pure intent — the server
  // validates selection, qualification, and charge at resolution.
  const [actionSkillView, setActionSkillView] = useState<ActionSkillStateView | null>(null);
  const [fireArmed, setFireArmed] = useState(false);
  // Counter Stance (PR-10, Option A): pure intent like fireArmed —
  // the Chef prices it server-side when the boss carries a cadence.
  // The pick holds across attempts on this boss (the panel remounts
  // per boss, so it never leaks onto another boss's prep).
  const [counterStance, setCounterStance] = useState<CounterStanceId | null>(null);
  const [fightActionSkill, setFightActionSkill] = useState<{
    tree: SkillTreeType; fired: boolean; chargeAfter: number;
  } | null>(null);
  const loadActionSkill = React.useCallback(() => {
    getActionSkillState()
      .then((r) => setActionSkillView(r.actionSkill))
      .catch(() => { /* the card renders its loading state */ });
  }, []);
  useEffect(() => { loadActionSkill(); }, [loadActionSkill]);

  // Belt seeding (flow-fix F14): entering prep with nothing prepared
  // pre-loads the standing belt from the gear home's consumable slots
  // — one of each belted type owned. Runs once per mount (the parent
  // keys this panel by boss id); in-panel stepper changes are never
  // overwritten because the store action no-ops once prep is non-empty.
  const seedPrepFromBelt = bossStore.seedPrepFromBelt;
  const beltSlots = loadout.consumables;
  const beltOwnedCounts = player.consumables;
  const beltSeededRef = useRef(false);
  useEffect(() => {
    if (beltSeededRef.current) return;
    beltSeededRef.current = true;
    seedPrepFromBelt(beltSlots, beltOwnedCounts);
  }, [seedPrepFromBelt, beltSlots, beltOwnedCounts]);

  // Switching targets resets the encounter surface: the parent keys
  // this panel by boss id, so a target change remounts it fresh.
  useEffect(() => () => {
    animationCancelRef.current.cancelled = true;
    // One-Stage Law: leaving the encounter retires the main stage's
    // fight presentation and the live-fight read the boss HP plate
    // rides — a stale fight must never outlive its panel.
    useBossStore.getState().clearFightPresentation();
    useBossStore.getState().clearLiveFight();
  }, []);

  const primary = loadout.getWeapon('primary') ?? null;
  const secondary = loadout.getWeapon('secondary') ?? null;
  const heavy = loadout.getWeapon('heavy') ?? null;
  const shield = loadout.getShield() || null;
  const ordnance = loadout.getOrdnance() || null;
  const classMod = loadout.getClassMod() || null;
  const relic = loadout.getRelic() || null;

  const defeated = bossStore.defeatedBossIds.includes(boss.id);
  const unlocked = defeated || bossStore.unlockedBossIds.includes(boss.id);
  // The fee the Chef will charge: the shared base fee (half the entryCost until this boss's first victory — tuning D4/P10) under today's rematch
  // escalation (×2 per victory vs this boss today, capped ×8 — the
  // counts are server-reported; the attempt response's charged fee is
  // the final truth).
  const victoriesToday = bossStore.bossVictoriesToday[boss.id] ?? 0;
  const feeMultiplier = bossFeeMultiplier(victoriesToday);
  const entryFee = escalatedBossFee(bossBaseFee(boss, defeated), victoriesToday);
  const canAfford = player.credits >= entryFee;

  // The prepared set is the player's strategy: exactly these counts go
  // to the Chef, which validates them against owned inventory and
  // charges exactly the policy-applied subset — nothing else burns.
  const prepared = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [type, count] of Object.entries(bossStore.preparedConsumables)) {
      const owned = player.getConsumableCount(type);
      const clamped = Math.max(0, Math.min(Math.floor(count) || 0, owned));
      if (clamped > 0) out[type] = clamped;
    }
    return out;
  }, [bossStore.preparedConsumables, player]);

  const preparedTotal = Object.values(prepared).reduce((sum, n) => sum + n, 0);

  const ownedConsumables = useMemo(
    () =>
      Object.values(CONSUMABLES)
        .map((def) => ({ def, owned: player.getConsumableCount(def.id) }))
        .filter(({ def, owned }) => owned > 0 || (bossStore.preparedConsumables[def.id] ?? 0) > 0)
        .sort((a, b) => a.def.name.localeCompare(b.def.name)),
    [player, bossStore.preparedConsumables],
  );

  // Animation scaffolding only: the phase names/order come from the
  // boss def. No scores are computed or shown — the Chef's returned
  // outcome drives the walk.
  const animationPhases: PhaseAnalysis[] = useMemo(
    () =>
      boss.phases.map((phase) => ({
        phaseId: phase.id,
        phaseName: phase.name,
        score: 0,
        status: 'close' as const,
        currentAnswers: [],
        missingCounters: [],
        relevantConsumables: [],
        explanation: phase.description,
      })),
    [boss],
  );

  const risk = bossStore.selectedRisk;
  const riskMods = getBossRiskModifiers(risk);

  const handleStart = async () => {
    if (!unlocked || !canAfford || stage !== 'prep') return;
    triggerHaptic('boss_telegraph');
    setError(null);
    setResult(null);
    setFightActionSkill(null);
    setLootMomentDone(false);
    setStage('fighting');

    // Stage the encounter as the active boss_fight activity for this
    // boss (the diorama reads it), then resolve with ONE Chef attempt.
    try {
      const current = activity.current;
      const isThisBoss = current.kind === 'boss_fight' && current.targetType === 'boss' && current.targetId === boss.id;
      if (!isThisBoss) {
        await activity.start(buildBossFightActivity(boss, primary ?? undefined, 'fight'));
      } else if (current.bossPhase !== 'fight') {
        activity.setBossPhase('fight');
      }
    } catch (stageError) {
      setStage('prep');
      setError(stageError instanceof Error ? stageError.message : 'Unable to stage the boss encounter.');
      return;
    }

    let outcome: ChefVerifyBossResult;
    // The attempt's decided signature facts — the fight presentation
    // published below carries the fired tree to the main stage.
    let skillFire: { tree: SkillTreeType; fired: boolean; chargeAfter: number } | null = null;
    try {
      // Intent only (trust hardening, Phase 0 Slice 6): the Chef
      // derives the loadout, skill bonuses, level, credits, and pity
      // from its own records — the panel's loadout reads above are
      // for display and staging, never sent as sim inputs.
      outcome = await verifyBossFight({
        playerId: player.id,
        bossId: boss.id,
        attemptNonce: nextAttemptNonce(),
        consumables: prepared,
        risk,
        fireActionSkill: fireArmed,
        counterStance: counterStance ?? undefined,
      });
      setFireArmed(false);
      skillFire = outcome.result.actionSkill
        ? {
            tree: outcome.result.actionSkill.tree as SkillTreeType,
            fired: outcome.result.actionSkill.fired,
            chargeAfter: outcome.actionSkill?.charge ?? actionSkillView?.charge ?? 0,
          }
        : null;
      setFightActionSkill(skillFire);
      // Refresh the signature state from the server's own view —
      // the attempt changed the charge (spent on a fire, or accrued).
      loadActionSkill();
      syncBossAttemptResult(outcome);
      applyBossConsumableDisplayEvents({
        attemptId: outcome.result.id,
        consumedConsumables: outcome.consumedConsumables,
      });
    } catch (chefError) {
      setStage('prep');
      setError(chefError instanceof Error ? chefError.message : 'Chef boss attempt failed.');
      // CONS-03: the attempt did not resolve — if this panel staged
      // the encounter at 'fight' on the server, restage it to prep so
      // the persisted activity stops claiming a fight is in progress.
      if (activity.current.kind === 'boss_fight' && activity.current.targetId === boss.id) {
        void activity.start(buildBossFightActivity(boss, primary ?? undefined, 'prep')).catch(() => {});
      }
      return;
    }

    // Present the Chef's already-decided outcome through the
    // timeline's shape (the EndlessPanel adaptation pattern): the
    // timeline reads only result.victory / result.bossHpRemaining,
    // and the result card below reads its own synced state.
    const fightOutcome: FightOutcome = {
      result: {
        victory: outcome.result.victory,
        winChance: outcome.result.winChance,
        bossHpRemaining: outcome.result.bossHpRemaining,
        phaseFailed: outcome.result.phaseFailed,
      },
      creditsDelta: outcome.creditsDelta,
      bonusLootRolls: 0,
      consumedConsumables: outcome.consumedConsumables,
      loot: [],
      extraLoot: outcome.extraLoot,
    };
    const initialTimeline = buildInitialTimeline(fightOutcome, boss.health, player.level, shield?.hp ?? 0, cacheRankBonuses(player.cacheRankSpends).maxHp);
    // One-Stage Law (owner ruling 2026-11-06): the animated fight
    // plays on the MAIN STAGE, not in this card. Every timeline
    // snapshot is published to the boss store — the diorama renders
    // the fight from it — and mirrored into the store's live-fight
    // read so the stage's boss HP plate drains with the walk. This
    // card keeps only the readouts below.
    const publishTimeline = (snapshot: FightTimeline) => {
      setFightTimeline(snapshot);
      bossStore.setFightPresentation({
        timeline: snapshot,
        phases: animationPhases,
        bossId: boss.id,
        weapon: primary ?? undefined,
        signatureFire: skillFire?.fired ? skillFire.tree : null,
        // The stance the Chef actually priced (its own echo) — the
        // stage marks the telegraph windows with it.
        counterStance: (outcome.result.counterStance?.stance as CounterStanceId | undefined) ?? null,
      });
      bossStore.applyLiveTick({ bossHp: snapshot.bossHp, medkitsConsumed: 0, damageDealt: 0 });
    };
    bossStore.startLiveFight(boss.id, initialTimeline.bossHpMax);
    publishTimeline(initialTimeline);
    const cancel = { cancelled: false };
    animationCancelRef.current = cancel;
    const finalTimeline = await runFightAnimation(
      initialTimeline,
      animationPhases,
      reducedMotion === true,
      cancel,
      publishTimeline,
    );
    if (cancel.cancelled) return;
    publishTimeline(finalTimeline);
    bossStore.endLiveFight(outcome.result.victory ? 'victory' : 'defeat');
    // CONS-03 (audit fix A): the attempt has resolved — complete the
    // encounter on the activity record (client store + server row)
    // BEFORE the result shows, so no read surface (Profile CURRENT
    // ACTIVITY, the Dashboard boss card, a reload) can keep claiming
    // "Fighting <boss>" for a settled attempt. The record stays a
    // boss_fight activity — the panel keeps its workspace — with the
    // terminal 'resolved' label. Best-effort: a failed completion
    // write must not eat the result the Chef already settled.
    try {
      await activity.start(buildBossFightActivity(
        boss,
        primary ?? undefined,
        'resolved',
        outcome.result.victory ? 'victory' : 'defeat',
      ));
    } catch {
      // The result screen still shows; the next staging write or
      // activity clear corrects the label.
    }
    // The walk is over: retire the stage presentation with the
    // result. The phase record is 'resolved' now, so the stage
    // returns to the boss's prep presence — a finished fight must
    // never linger as a stale mount if the phase is re-staged.
    bossStore.clearFightPresentation();
    setResult(outcome);
    setStage('result');
  };

  const fightAgain = () => {
    animationCancelRef.current.cancelled = true;
    animationCancelRef.current = { cancelled: false };
    setResult(null);
    setError(null);
    setFightTimeline(null);
    setFightActionSkill(null);
    setLootMomentDone(false);
    bossStore.clearFightPresentation();
    bossStore.clearLiveFight();
    setStage('prep');
    activity.setBossPhase('prep');
    // CONS-03: persist the return to prep too — the resolved record
    // ("Defeated <boss>") must not linger once a new attempt is being
    // prepared.
    void activity.start(buildBossFightActivity(boss, primary ?? undefined, 'prep')).catch(() => {});
    loadActionSkill();
  };

  const loadoutRows: Array<{ slot: string; name: string | null; rarity?: string; detail?: string }> = [
    { slot: 'Primary', name: primary?.name ?? null, rarity: primary?.rarity, detail: primary ? `${primary.element} ${primary.weaponType}` : undefined },
    { slot: 'Secondary', name: secondary?.name ?? null, rarity: secondary?.rarity, detail: secondary ? `${secondary.element} ${secondary.weaponType}` : undefined },
    { slot: 'Heavy', name: heavy?.name ?? null, rarity: heavy?.rarity, detail: heavy ? `${heavy.element} ${heavy.weaponType}` : undefined },
    { slot: 'Shield', name: shield?.name ?? null, rarity: shield?.rarity, detail: shield ? `${shield.hp} HP` : undefined },
    { slot: 'Ordnance', name: ordnance?.name ?? null, rarity: ordnance?.rarity, detail: ordnance ? `${ordnance.element}` : undefined },
    { slot: 'Class Mod', name: classMod?.name ?? null, rarity: classMod?.rarity, detail: classMod ? classMod.treeBonus : undefined },
    { slot: 'Relic', name: relic?.name ?? null, rarity: relic?.rarity },
  ];

  const bossLootItems = result?.result.victory ? (result.items?.length ? result.items : result.loot) : undefined;
  const unlockedBoss = result?.unlockedBossId ? REGION_1_BOSSES.find((b) => b.id === result.unlockedBossId) : undefined;
  const pityNow = bossStore.pityCounters[boss.id] || 0;

  return (
    <div className="space-y-3" data-testid="boss-encounter-panel">
      {/* Header — prep presents the full Arena Plate (the boss's own
          sprite on its own arena); fight/result keep the compact row
          with the detail-crop cell. Everything below the header row is
          the panel's unchanged vitals/intel body. */}
      <div className="relative overflow-hidden border-2 border-red/40 bg-red/[0.06] p-3" style={panelClip}>
        {/* The header's top row is a stop swap too (full Arena
            Plate at prep, compact row once the fight starts) —
            it rides the same §10 stop transition as the stage
            blocks below instead of cutting. */}
        <AnimatePresence mode="wait" initial={false}>
        {stage === 'prep' ? (
          <motion.div key="prep-plate" {...stopTransitionProps(reducedMotion)}>
          <BossArenaPlate
            boss={boss}
            action={(
              <button
                type="button"
                onClick={onChangeBoss}
                className="bl-secondary px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[9px] font-black text-amber"
                style={{ backgroundColor: 'rgba(10,7,5,0.88)' }}
              >
                Change Boss
              </button>
            )}
          />
          </motion.div>
        ) : (
          <motion.div key="fight-row" {...stopTransitionProps(reducedMotion)}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <BossCell bossId={boss.id} size={48} />
              <div>
                <div className="text-lg font-black leading-tight text-text-primary">{boss.name}</div>
                <div className="text-[10px] text-text-muted">Tier {boss.tier} · Lv.{boss.level} · {boss.phases.length} phase{boss.phases.length === 1 ? '' : 's'}</div>
              </div>
            </div>
            <button type="button" onClick={onChangeBoss} className="bl-secondary shrink-0 px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[9px] font-black text-amber">
              Change Boss
            </button>
          </div>
          </motion.div>
        )}
        </AnimatePresence>
        <div className="mt-3">
          <BossVitals boss={boss} />
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {boss.weaknesses.map((e) => (
            <span key={`w-${e}`} className="border border-green/30 bg-green/10 px-1.5 py-0.5 text-[9px] font-bold text-green">Weak: {e}</span>
          ))}
          {boss.resistances.map((e) => (
            <span key={`r-${e}`} className="border border-red/30 bg-red/10 px-1.5 py-0.5 text-[9px] font-bold text-red">Resist: {e}</span>
          ))}
          {boss.tags.map((tag) => (
            <span key={tag} className="border border-border bg-surface px-1.5 py-0.5 text-[9px] font-bold text-text-secondary">{tag}</span>
          ))}
        </div>
        {boss.dossier && (
          <div data-testid="boss-dossier" className="mt-2 text-[11px] italic leading-snug text-text-muted">{boss.dossier}</div>
        )}
        <div className="mt-2 border-t border-border/40 pt-2 text-[10px] leading-snug text-text-secondary">
          <span className="font-black text-amber">{boss.mechanic.name}: </span>
          {boss.mechanic.description}
        </div>
        <div className="mt-1 text-[10px] text-text-muted">
          Dedicated drops: {boss.dedicatedDrops.map(legendaryName).join(' · ') || 'None'}
        </div>
        <AttackPattern boss={boss} />
      </div>

      {/* Stage stops (rulings batch, 2026-11-15): prep / fighting /
          result are stops on one panel, so the swap rides the §10
          stop transition (uiMotion.stopTransitionProps) under
          AnimatePresence — it was a hard cut, and the result card
          carried a hand-rolled entrance the motion vocabulary
          never named. Chrome motion only: the fight's Sample-B
          pacing lives inside FightCard and is untouched. */}
      <AnimatePresence mode="wait" initial={false}>
      {stage === 'fighting' && fightTimeline ? (
        <motion.div key="fighting" {...stopTransitionProps(reducedMotion)}>
        <FightCard
          timeline={fightTimeline}
          phases={animationPhases}
          bossName={boss.name}
          bossId={boss.id}
          reducedMotion={reducedMotion}
          actionSkillFire={fightActionSkill}
          accountHp={accountHp}
          accountHpMax={accountHpMax}
        />
        </motion.div>
      ) : stage === 'prep' ? (
        <motion.div key="prep" {...stopTransitionProps(reducedMotion)} className="space-y-3">
          {/* Phase intel — what the boss does, in order. Intel only. */}
          <MobileCard className="space-y-2">
            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber">Phase Intel</div>
            {boss.phases.map((phase, index) => (
              <div key={`${boss.id}-${phase.id}-${index}`} className="border-2 border-border bg-bg/70 p-2" style={slashClip}>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-black text-text-primary">{index + 1}. {phase.name}</div>
                  <span className="text-[9px] font-black uppercase text-amber">{phase.type}</span>
                </div>
                <div className="mt-1 text-[10px] leading-snug text-text-muted">{phase.description}</div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {phase.recommendedCounters.map((counter) => (
                    <span key={counter} className="border border-border bg-surface px-1.5 py-0.5 text-[9px] text-text-secondary">{counter}</span>
                  ))}
                </div>
              </div>
            ))}
          </MobileCard>

          {/* Loadout summary — what you're bringing (change it in the Loadout bench). */}
          <MobileCard className="space-y-1.5">
            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber">Your Loadout</div>
            {loadoutRows.map((row) => (
              <div key={row.slot} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="w-20 shrink-0 font-black uppercase text-text-muted">{row.slot}</span>
                {row.name ? (
                  <span className="min-w-0 flex-1 truncate text-right font-bold" style={{ color: rarityColor(row.rarity) }}>
                    {row.name}
                    {row.detail && <span className="ml-1.5 font-normal text-text-muted">{row.detail}</span>}
                  </span>
                ) : (
                  <span className="flex-1 text-right text-text-muted">Empty</span>
                )}
              </div>
            ))}
          </MobileCard>

          {/* Prepared consumables — the strategic choice. Counts are
              capped at owned; the Chef honors exactly this set. */}
          <MobileCard className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber">Prepare Consumables</div>
              <div className="text-[9px] text-text-muted">{preparedTotal} prepared</div>
            </div>
            {ownedConsumables.length === 0 && (
              <div className="text-[10px] text-text-muted">You own no consumables. Buy them from the Vendor or craft them at the Workshop — the boss will not wait.</div>
            )}
            {ownedConsumables.map(({ def, owned }) => {
              const count = prepared[def.id] ?? 0;
              return (
                <div key={def.id} className="flex items-center gap-2 border border-border bg-bg/70 p-2" style={slashClip}>
                  <span className="inline-flex shrink-0"><PixelConsumable type={def.id} size={20} density="thumb" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-black text-text-primary">{def.name}</div>
                    <div className="truncate text-[9px] text-text-muted">{def.shortDescription}</div>
                    <div className="text-[9px] text-text-muted">Owned {owned} · spent: {def.consumePolicy}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Prepare fewer ${def.name}`}
                      onClick={() => bossStore.setConsumablePrep(def.id, Math.max(0, count - 1))}
                      className="bl-secondary px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs font-black disabled:opacity-40"
                      disabled={count <= 0}
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-mono text-xs font-black text-text-primary" data-testid={`prepared-${def.id}`}>{count}</span>
                    <button
                      type="button"
                      aria-label={`Prepare more ${def.name}`}
                      onClick={() => bossStore.setConsumablePrep(def.id, Math.min(owned, count + 1))}
                      className="bl-secondary px-2 py-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-xs font-black disabled:opacity-40"
                      disabled={count >= owned}
                    >
                      +
                    </button>
                  </div>
                  {/* QB-3: the belt's commitment can exceed the
                      shelves — prep is snapshot-restored unclamped
                      while only the spent display clamps to owned.
                      The + fills exactly that gap; once bought, the
                      synced stock lets the clamped count rise to
                      the commitment on its own. */}
                  <QuickBuyPlus
                    good={{ kind: 'consumable', id: def.id }}
                    goodName={def.name}
                    shortfall={(bossStore.preparedConsumables[def.id] ?? 0) - owned}
                    contextLabel={boss.name}
                  />
                </div>
              );
            })}
          </MobileCard>

          {/* Risk profile — the engine's own setting, now selectable. */}
          <MobileCard className="space-y-2">
            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-amber">Risk Profile</div>
            <div className="grid grid-cols-4 gap-2">
              {Object.values(RiskSetting).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => bossStore.setRisk(r)}
                  className={`rounded-xl py-2 text-[10px] font-bold ${risk === r ? 'bl-primary' : 'bl-secondary text-text-secondary'}`}
                >
                  {r}
                </button>
              ))}
            </div>
            <div className="text-[10px] text-text-secondary">
              Survival ×{riskMods.survivalMult} · DPS ×{riskMods.dpsMult} · Consumable use ×{riskMods.consumableMult} · Chaos {riskMods.chaos >= 0 ? '+' : ''}{(riskMods.chaos * 100).toFixed(0)}%
            </div>
          </MobileCard>

          {/* Action skill — the player's own signature state (0030).
              Their data only; nothing about the boss. */}
          <ActionSkillCard
            state={actionSkillView}
            armed={fireArmed}
            onToggleArmed={setFireArmed}
            chargeSourceNote="Charges through boss attempts and endless fights — fire it when full for a fight-swinging moment."
          />

          {/* Counter Stance (PR-10, Option A) — only for bosses
              with an authored cadence special to counter. */}
          {boss.cadence && (
            <CounterStanceCard cadence={boss.cadence} stance={counterStance} onSelect={setCounterStance} />
          )}

          {error && (
            <div className="flex items-start gap-2 border-2 border-red/40 bg-red/10 p-2 text-[11px] text-red">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          {!unlocked && (
            <div className="flex items-start gap-2 border-2 border-border bg-bg/70 p-3 text-[11px] text-text-secondary" style={slashClip}>
              <Lock size={14} className="mt-0.5 shrink-0 text-amber" />
              Locked — defeat the previous boss to unlock {boss.name}.
            </div>
          )}
          {unlocked && !canAfford && (
            <div className="text-center text-[10px] text-red">You hold {player.credits.toLocaleString()}cr — the {entryFee.toLocaleString()}cr fee is out of reach.</div>
          )}
          {unlocked && defeated && (
            <div className="text-center text-[10px] text-text-muted">Already defeated — rematches cost {entryFee.toLocaleString()}cr and can drop its dedicated legendaries again.</div>
          )}
          {unlocked && feeMultiplier > 1 && (
            <div className="text-center text-[10px] text-amber">Rematch fee escalated ×{feeMultiplier} — {victoriesToday} {victoriesToday === 1 ? 'victory' : 'victories'} today. Resets at 00:00 UTC.</div>
          )}
        </motion.div>
      ) : stage === 'result' && result ? (
        <motion.div key="result" {...stopTransitionProps(reducedMotion)} className="space-y-3">
        <div
          className={`space-y-2 border-2 p-4 text-center ${result.result.victory ? 'border-green/40 bg-green/10' : 'border-red/40 bg-red/10'}`}
          style={panelClip}
          data-testid="boss-result"
        >
          {result.result.victory ? (
            <>
              <CheckCircle size={38} className="mx-auto text-green" />
              <div className="text-xl font-black text-green">BOSS DEFEATED</div>
              {/* COPY-01 (audit fix A): the money, itemized from the
                  server's settled fields — gross reward, the fee ONLY
                  when one was charged (labeled by the server's own
                  feeKind, never render-time boss state), then the net.
                  The old single line captioned a free first entry as a
                  "rematch fee" and left the real delta unexplained. */}
              <div className="space-y-0.5 text-xs text-text-secondary">
                {(result.creditsReward ?? result.creditsDelta + result.entryFee) > 0 && (
                  <div>Reward +{(result.creditsReward ?? result.creditsDelta + result.entryFee).toLocaleString()}cr</div>
                )}
                {result.entryFee > 0 && (
                  <div>{result.feeKind === 'rematch' ? 'Rematch' : 'Entry'} fee −{result.entryFee.toLocaleString()}cr</div>
                )}
                <div className="font-black text-text-primary">
                  Credits {result.creditsDelta >= 0 ? '+' : ''}{result.creditsDelta.toLocaleString()} net
                </div>
              </div>
              <div className="text-xs text-text-secondary">+{result.xpAwarded.toLocaleString()} XP</div>
              {typeof result.levelBefore === 'number' && typeof result.levelAfter === 'number' && result.levelAfter > result.levelBefore && (
                <div className="text-xs font-black text-cyan">Level {result.levelBefore} → {result.levelAfter}</div>
              )}
              {result.dedicatedDropAwarded && (
                <div className="flex items-center gap-1 text-xs font-black text-amber"><PxIcon name="star5" size={13} /> Dedicated drop — one of {boss.name}&apos;s signature legendaries</div>
              )}
              {result.bonusLootRolls > 0 && (
                <div className="text-xs text-amber">+{result.bonusLootRolls} bonus loot roll{result.bonusLootRolls > 1 ? 's' : ''} from your prep</div>
              )}
              {unlockedBoss && <div className="text-xs font-black text-cyan">Unlocked: {unlockedBoss.name}</div>}
            </>
          ) : (
            <>
              <BossCell bossId={boss.id} size={38} className="mx-auto" />
              <div className="text-xl font-black text-red">DEFEATED</div>
              {result.result.phaseFailed && <div className="text-xs text-text-secondary">Failed during the {result.result.phaseFailed} phase</div>}
              {typeof result.result.bossHpRemaining === 'number' && (
                <div className="text-xs text-text-secondary">Boss HP remaining: {result.result.bossHpRemaining}%</div>
              )}
              {result.entryFee > 0 && <div className="text-xs text-red">−{result.entryFee.toLocaleString()} credits ({result.feeKind === 'rematch' ? 'rematch' : 'entry'} fee)</div>}
              {result.result.creditsLost - result.entryFee > 0 && (
                <div className="text-xs text-red">−{(result.result.creditsLost - result.entryFee).toLocaleString()} credits (death fee)</div>
              )}
              <div className="text-[10px] text-text-muted">Pity banked vs {boss.name}: {pityNow} loss{pityNow === 1 ? '' : 'es'} (+3% per loss, cap +30%)</div>
            </>
          )}
          {result.result.actionSkill?.fired && (
            <div className="text-xs font-black" style={{ color: getSkillTreeVisual(result.result.actionSkill.tree as SkillTreeType).color }} data-testid="boss-result-action-skill">
              <PxIcon name={getSkillTreeVisual(result.result.actionSkill.tree as SkillTreeType).sigil} size={13} /> {ACTION_SKILL_DEFS[result.result.actionSkill.tree as SkillTreeType].name} fired
            </div>
          )}
          {Object.keys(result.consumedConsumables).length > 0 && (
            <div className="text-[10px] text-text-muted">
              Used: {Object.entries(result.consumedConsumables).map(([id, count]) => `${CONSUMABLES[id]?.name || id} x${count}`).join(', ')}
            </div>
          )}
          <div className="space-y-1 pt-1">
            {result.result.reasons.slice(0, 3).map((reason) => (
              <div key={reason} className="text-[10px] text-text-secondary">{reason}</div>
            ))}
            {result.result.recommendations[0] && (
              <div className="text-[10px] text-amber">{result.result.recommendations[0]}</div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button type="button" onClick={fightAgain} className="bl-primary py-2.5 text-xs font-black">Fight Again</button>
            <button type="button" onClick={onLeave} className="bl-secondary py-2.5 text-xs font-black text-text-secondary">Leave Encounter</button>
          </div>
        </div>
        </motion.div>
      ) : null}
      </AnimatePresence>

      {/* The prep action bar (first-screen fix R2, owner-approved
          2026-11-17): the start decision pinned at the fold as a
          DIRECT CHILD of this panel root. The prep content above
          animates inside a motion wrapper whose transform creates a
          containing block — a sticky element in there could never
          travel — so the bar lives out here, where its sticky range
          is the whole panel. The fee line is composed from this
          panel's own locals (entryFee / feeMultiplier / canAfford):
          the same numbers the in-flow prep notes print, no second
          derivation. Intel Law: price and mechanics only, never a
          win chance. The in-flow start button it replaces is gone;
          locked bosses get no bar — the lock card above owns them. */}
      {stage === 'prep' && unlocked && (
        <>
          {/* One-tap build switching at the point of decision
              (PR-07): the shipped PresetSwitcher strip rides
              directly above the prep bar — swap Roam / Boss /
              Deep Delve builds without leaving prep. The switcher
              is the loadout presets store's own surface (the
              cc_apply_build op); no second switcher exists. */}
          <div data-testid="boss-prep-presets" className="px-1 pb-1">
            <PresetSwitcher />
          </div>
          <PrepActionBar
          testId="boss-prep-bar"
          buttonTestId="boss-start"
          title={boss.name}
          detail={
            entryFee > 0 ? (
              <>
                {defeated ? 'Rematch' : 'Entry'}{' '}
                <span className="text-text-primary">{entryFee.toLocaleString()} cr</span>
                {feeMultiplier > 1 && <span className="text-amber"> · escalated ×{feeMultiplier} today</span>}
                {!canAfford && <span className="text-red"> · you hold {player.credits.toLocaleString()} cr</span>}
              </>
            ) : (
              'Free entry'
            )
          }
          buttonLabel={activity.pending ? 'Staging…' : 'Start Encounter'}
          onAction={handleStart}
          disabled={!canAfford || activity.pending}
          />
        </>
      )}

      {/* Boss LootMoment over the victory result — the rarity ladder
          for the drops the Chef actually awarded (already synced to
          the inventory; the moment is celebration, not delivery). */}
      {stage === 'result' && result && bossLootItems && bossLootItems.length > 0 && !lootMomentDone && (
        <div className="fixed inset-0 z-[110] bg-black/55" data-testid="boss-loot-moment-backdrop">
          <LootMoment
            items={bossLootItems}
            surface="stage"
            reduced={reducedMotion === true}
            anchorXPct={50}
            groundYPct={72}
            onDone={() => setLootMomentDone(true)}
            testId="boss-loot-moment"
          />
        </div>
      )}
    </div>
  );
};

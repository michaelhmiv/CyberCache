import React, { useEffect, useRef, useState } from 'react';
import { Element } from '@/types/game';
import { useKillCycleStore, useTickFeedStore } from '@/store';
import { classifyTickBeat } from '@/lib/pixel/movement';
import { gearDropFromEvent, lootRiseVisualForEvent } from '@/lib/pixel/lootMoment';
import { dropRiseBeamColor } from '@/lib/pixel/dropColors';
import {
  GOLD_RAMP,
  STATUS_BY_ELEMENT,
  beamRamp,
  createPixelfxBudget,
  elementRamp,
  pixelfxSeed,
  type PixelfxId,
} from '@/lib/pixel/pixelfx';
import { PixelfxCanvas } from './PixelfxCanvas';

interface FxPoint {
  xPct: number;
  yPct: number;
}

interface Shot {
  key: string;
  id: PixelfxId;
  at: FxPoint;
  palette: string[];
  seed: number;
  /** Loop effects (the pickup spinners) play as one-shots: the host
   *  stops them after this long and fades them out. */
  playMs?: number;
}

/**
 * PixelfxBeatLayer — the vendored pixelfx first wave, wired ONLY at
 * the moments the adoption brief maps (2026-12-04):
 *
 *  - collect-burst (+ the pickup spinners) at light-mode drop points —
 *    the diorama's loot rises for non-gear drops, at the fallen
 *    enemy's feet, in the drop's own beam color;
 *  - coin-drop on kill→loot ticks, disintegrate on the kill beat;
 *  - poof when a new roam target spawns;
 *  - hit-spark on shot beats, crit-hit on crit beats;
 *  - the element's status loop while its target is engaged, keyed to
 *    the server-synced kill cycle + the server-derived loadout
 *    element.
 *
 * Everything is presentation: beats derive from tick events the Chef
 * already settled (drops are awarded before any of this mounts),
 * instances are seeded from the event id, and a shared concurrency
 * budget caps live instances — when the budget is full the effect
 * simply doesn't mount and the in-house DOM kit (already running
 * underneath) carries the beat. Sample B timings and the LootMoment
 * ladder are untouched; this layer adds no timing of its own.
 */
export const PixelfxBeatLayer: React.FC<{
  enemyMass: FxPoint;
  enemyFeet: FxPoint;
  element: Element;
  reduced: boolean;
}> = ({ enemyMass, enemyFeet, element, reduced }) => {
  const event = useTickFeedStore((state) => state.events[0]);
  const targetId = useKillCycleStore((state) => state.currentTargetId);
  const targetMaxHp = useKillCycleStore((state) => state.currentTargetHpMax);
  const targetSpawnedAt = useKillCycleStore((state) => state.targetSpawnedAt);
  const [shots, setShots] = useState<Shot[]>([]);
  const [statusLive, setStatusLive] = useState(false);
  const budgetRef = useRef(createPixelfxBudget());
  const lastEventRef = useRef<string | null>(null);
  const lastTargetRef = useRef<string | null>(null);

  const spawn = (shot: Omit<Shot, 'key'>, key: string) => {
    if (!budgetRef.current.acquire()) return; // cap hit — DOM kit carries it
    setShots((prev) => [...prev, { ...shot, key }]);
  };

  const retire = (key: string) => {
    budgetRef.current.release();
    setShots((prev) => prev.filter((s) => s.key !== key));
  };

  // ── Beat-driven one-shots ────────────────────────────────────────
  useEffect(() => {
    if (reduced || !event || event.id === lastEventRef.current) return;
    lastEventRef.current = event.id;
    const beat = classifyTickBeat(event, targetMaxHp);
    const ramp = elementRamp(element);
    const add = (id: PixelfxId, at: FxPoint, palette: string[]) =>
      spawn({ id, at, palette, seed: pixelfxSeed(`${event.id}:${id}`) }, `${event.id}:${id}`);

    if (beat?.kind === 'shot') {
      add('impacts/hit-spark', enemyMass, ramp);
    }
    if (beat?.kind === 'crit') {
      add('impacts/hit-spark', enemyMass, ramp);
      add('impacts/crit-hit', enemyMass, ramp);
    }
    if (beat?.kind === 'kill') {
      add('spawn/coin-drop', enemyFeet, GOLD_RAMP);
      add('spawn/disintegrate', enemyMass, ramp);
    }

    // Light-mode drops: the loot-rise lane for non-gear grants. Gear
    // drops keep their LootMoment — no burst on top of the ladder.
    const visual = lootRiseVisualForEvent(event);
    if (visual && visual !== 'crate' && !gearDropFromEvent(event)) {
      const beam = beamRamp(dropRiseBeamColor(visual, event.label));
      add('pickups/collect-burst', enemyFeet, beam);
      // The spinners are loop effects upstream; mounted as one-shots
      // they play ~1.5 s and fade — inside the rise's own window,
      // adding no timing of their own.
      const spin = (id: PixelfxId, palette: string[], playMs: number) =>
        spawn({ id, at: enemyFeet, palette, seed: pixelfxSeed(`${event.id}:${id}`), playMs }, `${event.id}:${id}`);
      if (visual === 'credits') spin('pickups/coin-spin', GOLD_RAMP, 1400);
      if (visual === 'material') spin('pickups/gem-spin', beam, 1400);
      if (visual === 'essence') spin('pickups/crystal-shard', beam, 1600);
      if (visual === 'fragment') spin('pickups/key-glint', GOLD_RAMP, 1400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, reduced]);

  // ── Spawn poof on a fresh target ─────────────────────────────────
  useEffect(() => {
    if (reduced) return;
    if (targetId && targetId !== lastTargetRef.current) {
      spawn(
        {
          id: 'spawn/poof',
          at: enemyFeet,
          palette: elementRamp(Element.Kinetic),
          seed: pixelfxSeed(`spawn:${targetId}:${targetSpawnedAt ?? 0}`),
        },
        `spawn:${targetId}:${targetSpawnedAt ?? 0}`,
      );
    }
    lastTargetRef.current = targetId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId, targetSpawnedAt, reduced]);

  // ── Status loop while the target is engaged ──────────────────────
  const statusId = STATUS_BY_ELEMENT[element];
  useEffect(() => {
    if (reduced || !targetId) {
      setStatusLive(false);
      return;
    }
    if (!budgetRef.current.acquire()) {
      setStatusLive(false);
      return;
    }
    setStatusLive(true);
    return () => {
      budgetRef.current.release();
    };
  }, [targetId, element, reduced, statusId]);

  if (reduced) return null;
  return (
    <>
      {statusLive && targetId && (
        <PixelfxCanvas
          key={`status:${targetId}:${element}`}
          id={statusId}
          xPct={enemyMass.xPct}
          yPct={enemyMass.yPct}
          palette={elementRamp(element)}
          seed={pixelfxSeed(`status:${targetId}:${element}`)}
          loop
        />
      )}
      {shots.map((shot) => (
        <PixelfxCanvas
          key={shot.key}
          id={shot.id}
          xPct={shot.at.xPct}
          yPct={shot.at.yPct}
          palette={shot.palette}
          seed={shot.seed}
          playMs={shot.playMs}
          onDone={() => retire(shot.key)}
        />
      ))}
    </>
  );
};

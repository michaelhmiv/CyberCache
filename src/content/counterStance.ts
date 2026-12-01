/**
 * Boss Counter Stance — the pre-fight tactical counter (Engagement
 * PR-10, owner-ruled Option A, 2026-12-01).
 *
 * When an authored boss carries a BossCadence special, Boss Prep
 * offers a Counter Stance next to the Action Skill card: a Chef-pure
 * pre-fight choice, priced entirely inside the shared boss simulator
 * (src/lib/simulation/bossSimulator.ts) from the constants below —
 * the client sends the stance id as INTENT only and the server
 * re-derives the boss's cadence from the roster before pricing
 * anything, so a stance forged against a cadence-less boss prices
 * nothing.
 *
 *   Guard Special — brace for the telegraphed special: the special's
 *     share of the boss's total damage lands at
 *     COUNTER_STANCE_GUARD_SPECIAL_MULT strength. Regular hits are
 *     untouched.
 *   Punish Wind-up — strike into the telegraph: shield break rises
 *     by COUNTER_STANCE_PUNISH_BREAK_PER_WINUP_SHARE × the wind-up's
 *     share of the special cycle (windupSeconds / specialEverySeconds,
 *     capped at 1).
 *
 * Boss Intel Law: the prep copy below states mechanics only — what
 * the stance DOES to the special and to shield break. It never
 * states a win chance, an odds figure, or a readiness verdict.
 */

export type CounterStanceId = 'guard' | 'punish';

/** Specials land at this share of their damage under Guard Special. */
export const COUNTER_STANCE_GUARD_SPECIAL_MULT = 0.5;

/** Shield-break bonus per full wind-up share under Punish Wind-up. */
export const COUNTER_STANCE_PUNISH_BREAK_PER_WINUP_SHARE = 1;

export interface CounterStanceDef {
  id: CounterStanceId;
  name: string;
  /** Factual mechanics line, interpolated with the boss's special name. */
  blurb: (specialName: string) => string;
}

export const COUNTER_STANCE_DEFS: readonly CounterStanceDef[] = [
  {
    id: 'guard',
    name: 'Guard Special',
    blurb: (specialName) =>
      `Brace for ${specialName}: the special lands at half damage. Regular hits land as normal.`,
  },
  {
    id: 'punish',
    name: 'Punish Wind-up',
    blurb: (specialName) =>
      `Strike into the ${specialName} wind-up: shield break rises while the special charges.`,
  },
];

export function counterStanceDef(id: string): CounterStanceDef | undefined {
  return COUNTER_STANCE_DEFS.find((def) => def.id === id);
}

export function isCounterStanceId(value: unknown): value is CounterStanceId {
  return value === 'guard' || value === 'punish';
}

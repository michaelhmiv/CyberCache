/** Only this settled state is carried into the next foreground claim. */
export interface RoamingKillCycle {
  currentTargetId: string | null;
  currentTargetHp: number;
  currentTargetHpMax: number;
  monstersKilledCount: number;
  totalKills: number;
  lastKilledMonsterId: string | null;
}

/** A target can die and be replaced, even multiple times, within one tick. */
export interface RoamingHit {
  targetId: string;
  maxHp: number;
  before: number;
  after: number;
  damage: number;
}

/** Display-only receipts, in resolution order. Excludes offline settlement. */
export interface RoamingCombatTick {
  tick: number;
  hits: RoamingHit[];
  damageTaken: number;
  effectiveDps: number;
  mitigation: number;
}

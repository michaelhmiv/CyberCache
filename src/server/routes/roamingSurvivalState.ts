import type { ClaimRequest } from '../chef';

/**
 * Server-persisted foreground roaming survival state (migration 0106, #557).
 *
 * Stored on `profiles.roaming_survival_state` and updated exclusively by the
 * Chef after each foreground roaming claim. Cleared atomically by `cc_resurrect`
 * on resurrection and on offline-settlement handoff.
 */
export interface PersistedRoamingSurvivalState {
  currentHp: number;
  shieldHp: number;
  shieldNovaArmed: boolean;
  trickleArmed: boolean;
  tickCount: number;
}

export interface ResolveRoamingSurvivalOptions {
  serverMaxHp: number;
  serverShieldCap: number;
  lastClaimedTick: number;
  isDead: boolean;
}

function isPersistedSurvivalShape(value: unknown): value is PersistedRoamingSurvivalState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.currentHp === 'number' &&
    Number.isFinite(candidate.currentHp) &&
    typeof candidate.shieldHp === 'number' &&
    Number.isFinite(candidate.shieldHp) &&
    typeof candidate.tickCount === 'number' &&
    Number.isFinite(candidate.tickCount) &&
    typeof candidate.shieldNovaArmed === 'boolean' &&
    typeof candidate.trickleArmed === 'boolean'
  );
}

/**
 * Resolves the authoritative starting survival state for a foreground roaming
 * claim solely from server-persisted state and server-derived pool ceilings.
 *
 * Never returns `undefined` (so `processRoamingClaim` always runs with
 * `survivalModeled = true`) and never reads any field from `req.body.survival`.
 */
export function resolveRoamingSurvivalState(
  stored: unknown,
  opts: ResolveRoamingSurvivalOptions,
): NonNullable<ClaimRequest['survival']> {
  const maxHp = Math.max(1, Math.floor(opts.serverMaxHp));
  const shieldCap = Math.max(0, Math.floor(opts.serverShieldCap));

  if (opts.isDead) {
    return {
      currentHp: 0,
      shieldHp: 0,
      maxHp,
      trickleArmed: false,
      shieldNovaArmed: false,
    };
  }

  if (isPersistedSurvivalShape(stored) && stored.tickCount >= opts.lastClaimedTick) {
    return {
      currentHp: Math.max(0, Math.min(maxHp, stored.currentHp)),
      shieldHp: Math.max(0, Math.min(shieldCap, stored.shieldHp)),
      maxHp,
      shieldNovaArmed: stored.shieldNovaArmed,
      trickleArmed: stored.trickleArmed,
    };
  }

  return {
    currentHp: maxHp,
    shieldHp: shieldCap,
    maxHp,
    trickleArmed: true,
    shieldNovaArmed: shieldCap > 0,
  };
}

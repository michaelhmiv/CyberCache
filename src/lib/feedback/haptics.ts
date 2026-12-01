import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { loadDevicePreferences } from './devicePreferences';

/**
 * Native haptics — the single owner of tactile feedback (PR-05).
 *
 * Every haptic in the game fires through `triggerHaptic(cue)` so
 * the cue→strength mapping lives in exactly one place and every
 * call site stays a one-liner. The module is a pure no-op on web
 * and whenever the player has turned Haptics off in Settings —
 * call sites never branch on platform or preference themselves.
 *
 * Sound law: CyberCache has NO audio feedback (owner ruling —
 * sound is closed as a no). This module is tactile only; the old
 * `@/lib/feedback/sfx` surface is gone and nothing here revives it.
 */

export type HapticCue =
  | 'ui_tap'
  | 'roam_tick'
  | 'kill'
  | 'shield_break'
  | 'cache_crack'
  | 'boss_telegraph'
  | 'legendary_drop'
  | 'warning';

type HapticAction =
  | { kind: 'impact'; style: ImpactStyle }
  | { kind: 'notification'; type: NotificationType };

const CUE_ACTIONS: Record<HapticCue, HapticAction> = {
  ui_tap: { kind: 'impact', style: ImpactStyle.Light },
  roam_tick: { kind: 'impact', style: ImpactStyle.Light },
  kill: { kind: 'impact', style: ImpactStyle.Medium },
  shield_break: { kind: 'impact', style: ImpactStyle.Heavy },
  cache_crack: { kind: 'impact', style: ImpactStyle.Medium },
  boss_telegraph: { kind: 'impact', style: ImpactStyle.Heavy },
  legendary_drop: { kind: 'notification', type: NotificationType.Success },
  warning: { kind: 'notification', type: NotificationType.Warning },
};

export function hapticsAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Haptics');
}

export function isHapticsEnabled(): boolean {
  return loadDevicePreferences().hapticsEnabled;
}

/**
 * Fire the tactile beat for a cue. Fire-and-forget by design:
 * haptics are garnish on an action that already happened, so a
 * plugin failure must never surface or block the call site.
 */
export function triggerHaptic(cue: HapticCue): void {
  if (!hapticsAvailable() || !isHapticsEnabled()) return;
  const action = CUE_ACTIONS[cue];
  const fire = action.kind === 'impact'
    ? Haptics.impact({ style: action.style })
    : Haptics.notification({ type: action.type });
  fire.catch(() => {
    // Device declined the beat (e.g. system haptics off) — silent.
  });
}

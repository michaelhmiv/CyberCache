/**
 * PR-05 haptics: the single-owner module must be a pure no-op on
 * web and when the player disables it, and must map cues to the
 * right Capacitor strengths on native.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: true, hapticsPlugin: true }));
const impact = vi.hoisted(() => vi.fn(async () => undefined));
const notification = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    isPluginAvailable: (name: string) => name === 'Haptics' && cap.hapticsPlugin,
    getPlatform: () => (cap.native ? 'android' : 'web'),
  },
}));

vi.mock('@capacitor/haptics', () => ({
  Haptics: { impact, notification },
  ImpactStyle: { Light: 'LIGHT', Medium: 'MEDIUM', Heavy: 'HEAVY' },
  NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' },
}));

import { triggerHaptic } from '@/lib/feedback/haptics';
import { updateDevicePreferences } from '@/lib/feedback/devicePreferences';

beforeEach(() => {
  window.localStorage.clear();
  cap.native = true;
  cap.hapticsPlugin = true;
  impact.mockClear();
  notification.mockClear();
});

describe('triggerHaptic', () => {
  it('is a pure no-op on web', () => {
    cap.native = false;
    triggerHaptic('kill');
    triggerHaptic('legendary_drop');
    expect(impact).not.toHaveBeenCalled();
    expect(notification).not.toHaveBeenCalled();
  });

  it('is a no-op when the Haptics plugin is unavailable', () => {
    cap.hapticsPlugin = false;
    triggerHaptic('ui_tap');
    expect(impact).not.toHaveBeenCalled();
  });

  it('maps impact cues to their strengths on native', () => {
    triggerHaptic('ui_tap');
    expect(impact).toHaveBeenCalledWith({ style: 'LIGHT' });
    triggerHaptic('kill');
    expect(impact).toHaveBeenCalledWith({ style: 'MEDIUM' });
    triggerHaptic('cache_crack');
    expect(impact).toHaveBeenCalledWith({ style: 'MEDIUM' });
    triggerHaptic('shield_break');
    expect(impact).toHaveBeenCalledWith({ style: 'HEAVY' });
    triggerHaptic('boss_telegraph');
    expect(impact).toHaveBeenCalledWith({ style: 'HEAVY' });
  });

  it('maps notification cues to their types on native', () => {
    triggerHaptic('legendary_drop');
    expect(notification).toHaveBeenCalledWith({ type: 'SUCCESS' });
    triggerHaptic('warning');
    expect(notification).toHaveBeenCalledWith({ type: 'WARNING' });
  });

  it('is suppressed when the player disables haptics in Settings', () => {
    updateDevicePreferences({ hapticsEnabled: false });
    triggerHaptic('kill');
    triggerHaptic('legendary_drop');
    expect(impact).not.toHaveBeenCalled();
    expect(notification).not.toHaveBeenCalled();
  });
});

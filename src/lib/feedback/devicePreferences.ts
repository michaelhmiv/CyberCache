/**
 * Device preferences for native feedback (PR-05): haptics on/off,
 * per-category local timer reminders, and quiet hours.
 *
 * These are DEVICE preferences, not account state: they live in
 * localStorage on this device only, never sync to the Chef, and
 * carry no gameplay meaning. One owner module so the haptics
 * module, the local-reminders module, and the Settings cards all
 * read and write the same shape.
 *
 * Defaults follow the opt-in law: haptics default ON (tactile
 * feedback is part of the native feel and needs no OS permission),
 * while every reminder category defaults OFF — a local reminder
 * may only ever be scheduled after the player has explicitly
 * opted that category in from Settings (PERM-01: no permission
 * ask, and no scheduling, before that explicit opt-in).
 */

export interface ReminderCategoryPrefs {
  workshop: boolean;
  dispatch: boolean;
  extraction: boolean;
  /** Hook for PR-09 (Weekly World Boss final-6-hours reminder). */
  worldBoss: boolean;
}

export interface QuietHoursPrefs {
  enabled: boolean;
  /** Local hour 0–23 at which quiet hours start. */
  startHour: number;
  /** Local hour 0–23 at which quiet hours end. */
  endHour: number;
}

export interface DevicePreferences {
  hapticsEnabled: boolean;
  reminders: ReminderCategoryPrefs;
  quietHours: QuietHoursPrefs;
}

export const DEVICE_PREFERENCES_KEY = 'cc.devicePreferences.v1';

export const DEFAULT_DEVICE_PREFERENCES: DevicePreferences = {
  hapticsEnabled: true,
  reminders: { workshop: false, dispatch: false, extraction: false, worldBoss: false },
  quietHours: { enabled: false, startHour: 22, endHour: 7 },
};

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function hourOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 23
    ? Math.floor(value)
    : fallback;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Read the device preferences, tolerating missing/corrupt data. */
export function loadDevicePreferences(): DevicePreferences {
  const raw = storage()?.getItem(DEVICE_PREFERENCES_KEY);
  if (!raw) return structuredClone(DEFAULT_DEVICE_PREFERENCES);
  try {
    const parsed = JSON.parse(raw) as Partial<DevicePreferences>;
    const reminders = (parsed.reminders ?? {}) as Partial<ReminderCategoryPrefs>;
    const quiet = (parsed.quietHours ?? {}) as Partial<QuietHoursPrefs>;
    return {
      hapticsEnabled: boolOr(parsed.hapticsEnabled, DEFAULT_DEVICE_PREFERENCES.hapticsEnabled),
      reminders: {
        workshop: boolOr(reminders.workshop, false),
        dispatch: boolOr(reminders.dispatch, false),
        extraction: boolOr(reminders.extraction, false),
        worldBoss: boolOr(reminders.worldBoss, false),
      },
      quietHours: {
        enabled: boolOr(quiet.enabled, false),
        startHour: hourOr(quiet.startHour, DEFAULT_DEVICE_PREFERENCES.quietHours.startHour),
        endHour: hourOr(quiet.endHour, DEFAULT_DEVICE_PREFERENCES.quietHours.endHour),
      },
    };
  } catch {
    return structuredClone(DEFAULT_DEVICE_PREFERENCES);
  }
}

/** Persist the full preference shape (single writer shape). */
export function saveDevicePreferences(prefs: DevicePreferences): void {
  try {
    storage()?.setItem(DEVICE_PREFERENCES_KEY, JSON.stringify(prefs));
  } catch {
    // Storage full/blocked: preferences simply don't persist.
  }
}

/** Merge a partial update and persist; returns the new shape. */
export function updateDevicePreferences(patch: Partial<DevicePreferences>): DevicePreferences {
  const next: DevicePreferences = {
    ...loadDevicePreferences(),
    ...patch,
    reminders: { ...loadDevicePreferences().reminders, ...(patch.reminders ?? {}) },
    quietHours: { ...loadDevicePreferences().quietHours, ...(patch.quietHours ?? {}) },
  };
  saveDevicePreferences(next);
  return next;
}

/**
 * Quiet-hours math (pure; unit-tested). A fire time inside the
 * quiet window moves to the window's end; outside it is returned
 * unchanged. Windows may wrap midnight (start 22 → end 7).
 * A degenerate window (start === end) never shifts.
 */
export function adjustForQuietHours(at: Date, quiet: QuietHoursPrefs): Date {
  if (!quiet.enabled || quiet.startHour === quiet.endHour) return at;
  const hour = at.getHours();
  const inWindow = quiet.startHour < quiet.endHour
    ? hour >= quiet.startHour && hour < quiet.endHour
    : hour >= quiet.startHour || hour < quiet.endHour;
  if (!inWindow) return at;
  const shifted = new Date(at);
  shifted.setMinutes(0, 0, 0);
  if (quiet.startHour < quiet.endHour || hour >= quiet.startHour) {
    // Same-day end when the window ends today; wrapped windows
    // that started this evening end tomorrow morning.
    shifted.setHours(quiet.endHour);
    if (quiet.startHour > quiet.endHour && hour >= quiet.startHour) {
      shifted.setDate(shifted.getDate() + 1);
    }
  } else {
    shifted.setHours(quiet.endHour);
  }
  return shifted;
}

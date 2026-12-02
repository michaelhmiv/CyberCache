import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  adjustForQuietHours,
  loadDevicePreferences,
  type ReminderCategoryPrefs,
} from '@/lib/feedback/devicePreferences';

/**
 * Local timer reminders (PR-05) — player-initiated, on-device
 * notifications for timers the player started: bench queue
 * completions, dispatch returns, extraction pass completions.
 *
 * PERM-01 compliance (the push primer law, extended): NOTHING in
 * this module ever prompts at boot or on a state read. The only
 * permission ask is `requestLocalReminderPermission()`, called
 * exclusively from the Settings "Timer Reminders" toggle — the
 * player's own explicit opt-in tap. Scheduling additionally
 * requires that category's opt-in toggle to be on; with the
 * toggle off (the default) every sync below is a no-op.
 *
 * Server-confirmed times only: every fire time derives from a
 * timestamp the Chef already returned (a mission's `ends_at`,
 * the workshop view's server-computed `remainingMs` anchored at
 * the read instant, the extraction state's server pass clock) —
 * never from a duration the client invents.
 *
 * IDs are deterministic per (category, entity) so re-syncs
 * replace rather than stack, and cancellation is exact.
 */

export type ReminderCategory = keyof ReminderCategoryPrefs;

export const REMINDER_CHANNEL_ID = 'cc-timers';

const CATEGORY_ID_BASE: Record<ReminderCategory, number> = {
  workshop: 100_000,
  dispatch: 200_000,
  extraction: 300_000,
  worldBoss: 400_000,
};

const LEDGER_KEY = 'cc.scheduledReminders.v1';

interface LedgerEntry {
  id: number;
  /** Fire time (epoch ms) the entry was scheduled for. */
  at: number;
}

type Ledger = Record<string, LedgerEntry>;

const ledgerKey = (category: ReminderCategory, entityId: string) => `${category}:${entityId}`;

/** Deterministic notification id for a (category, entity) pair. */
export function reminderIdFor(category: ReminderCategory, entityId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < entityId.length; i += 1) {
    hash ^= entityId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return CATEGORY_ID_BASE[category] + (hash % 89_999);
}

function loadLedger(): Ledger {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(LEDGER_KEY) : null;
    return raw ? (JSON.parse(raw) as Ledger) : {};
  } catch {
    return {};
  }
}

function saveLedger(ledger: Ledger): void {
  try {
    window.localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger));
  } catch {
    // Non-persistent ledger: worst case a reminder re-schedules.
  }
}

export function localRemindersAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
}

export type LocalReminderPermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

/** Read the OS permission without ever prompting. */
export async function checkLocalReminderPermission(): Promise<LocalReminderPermission> {
  if (!localRemindersAvailable()) return 'unavailable';
  try {
    const status = await LocalNotifications.checkPermissions();
    if (status.display === 'granted') return 'granted';
    if (status.display === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unavailable';
  }
}

/**
 * The one permission ask. Called ONLY from the Settings toggle's
 * tap handler — never from boot, mount, or a sync. Returns true
 * when permission is granted after the ask.
 */
export async function requestLocalReminderPermission(): Promise<boolean> {
  if (!localRemindersAvailable()) return false;
  try {
    const status = await LocalNotifications.requestPermissions();
    return status.display === 'granted';
  } catch {
    return false;
  }
}

let channelPromise: Promise<void> | null = null;

/** Android notification channel for timer reminders (13+). */
function ensureReminderChannel(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return Promise.resolve();
  channelPromise ??= LocalNotifications.createChannel({
    id: REMINDER_CHANNEL_ID,
    name: 'Timer reminders',
    description: 'Bench, dispatch, and extraction timers you opted into',
    importance: 3,
    visibility: 1,
  }).catch(() => undefined);
  return channelPromise;
}

export interface ReminderRequest {
  category: ReminderCategory;
  entityId: string;
  title: string;
  body: string;
  /** Server-confirmed completion time. */
  at: Date;
}

/**
 * Schedule (or replace) one reminder. No-ops silently when the
 * platform is web, the category is opted out, permission is not
 * already granted, or the (quiet-hours-adjusted) time has passed.
 */
export async function scheduleReminder(request: ReminderRequest): Promise<void> {
  if (!localRemindersAvailable()) return;
  const prefs = loadDevicePreferences();
  if (!prefs.reminders[request.category]) return;
  if ((await checkLocalReminderPermission()) !== 'granted') return;

  const at = adjustForQuietHours(request.at, prefs.quietHours);
  if (at.getTime() <= Date.now()) return;

  const id = reminderIdFor(request.category, request.entityId);
  const ledger = loadLedger();
  const key = ledgerKey(request.category, request.entityId);
  if (ledger[key]?.at === at.getTime()) return; // already scheduled for this time

  await ensureReminderChannel();
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id,
          title: request.title,
          body: request.body,
          channelId: REMINDER_CHANNEL_ID,
          schedule: { at, allowWhileIdle: true },
        },
      ],
    });
  } catch {
    return;
  }
  ledger[key] = { id, at: at.getTime() };
  saveLedger(ledger);
}

/** Cancel one reminder (early claim, recall, cancel, opt-out). */
export async function cancelReminder(category: ReminderCategory, entityId: string): Promise<void> {
  const ledger = loadLedger();
  const key = ledgerKey(category, entityId);
  const entry = ledger[key];
  if (entry) {
    delete ledger[key];
    saveLedger(ledger);
  }
  if (!localRemindersAvailable()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: entry?.id ?? reminderIdFor(category, entityId) }] });
  } catch {
    // Already fired or never scheduled — cancellation is idempotent.
  }
}

/** Cancel every scheduled reminder in a category (opt-out sweep). */
export async function cancelCategoryReminders(category: ReminderCategory): Promise<void> {
  const ledger = loadLedger();
  const keys = Object.keys(ledger).filter((key) => key.startsWith(`${category}:`));
  await Promise.all(keys.map((key) => cancelReminder(category, key.slice(category.length + 1))));
}

interface DesiredReminder {
  entityId: string;
  title: string;
  body: string;
  at: Date;
}

/**
 * Reconcile a category against the server's current truth:
 * schedule what's new/changed, cancel what vanished (claimed,
 * recalled, cancelled, completed while away).
 */
async function reconcileCategory(category: ReminderCategory, desired: DesiredReminder[]): Promise<void> {
  const ledger = loadLedger();
  const prefix = `${category}:`;
  const desiredKeys = new Set(desired.map((d) => ledgerKey(category, d.entityId)));
  const stale = Object.keys(ledger).filter((key) => key.startsWith(prefix) && !desiredKeys.has(key));
  await Promise.all(stale.map((key) => cancelReminder(category, key.slice(prefix.length))));
  for (const d of desired) {
    await scheduleReminder({ category, entityId: d.entityId, title: d.title, body: d.body, at: d.at });
  }
}

// --- Server-state syncs -----------------------------------------------------

export interface WorkshopJobReminderView {
  id: string;
  name: string;
  state: string;
  remainingMs: number;
}

/**
 * Workshop bench queue: the server view's `remainingMs` is the
 * Chef's own remaining-time computation; anchored at the read
 * instant it yields the server-confirmed completion time.
 */
export async function syncWorkshopReminders(jobs: WorkshopJobReminderView[], readAtMs: number): Promise<void> {
  const desired = jobs
    .filter((job) => job.state === 'running' && job.remainingMs > 0)
    .map((job) => ({
      entityId: job.id,
      title: 'Bench ready',
      body: `${job.name} finished crafting.`,
      at: new Date(readAtMs + job.remainingMs),
    }));
  await reconcileCategory('workshop', desired);
}

export interface DispatchMissionReminderView {
  id: string;
  status: string;
  ends_at: string;
}

/** Dispatch/courier returns: `ends_at` is the server's own row. */
export async function syncDispatchReminders(missions: DispatchMissionReminderView[]): Promise<void> {
  const desired = missions
    .filter((mission) => mission.status === 'active')
    .map((mission) => ({
      entityId: mission.id,
      title: 'Courier returned',
      body: 'Your dispatch mission is back — settle it at the board.',
      at: new Date(Date.parse(mission.ends_at)),
    }))
    .filter((d) => Number.isFinite(d.at.getTime()));
  await reconcileCategory('dispatch', desired);
}

export interface ExtractionPassReminderView {
  active: boolean;
  accruedMs: number;
  passMs: number;
}

/**
 * Extraction pass completion: the pass clock (accruedMs/passMs)
 * is server state; anchored at the read instant it yields the
 * server-confirmed pass end.
 */
export async function syncExtractionReminder(state: ExtractionPassReminderView | null, readAtMs: number): Promise<void> {
  const desired = state?.active && state.passMs > state.accruedMs
    ? [{
        entityId: 'pass',
        title: 'Extraction pass complete',
        body: 'Your extraction pass finished — collect at the Extract board.',
        at: new Date(readAtMs + (state.passMs - state.accruedMs)),
      }]
    : [];
  await reconcileCategory('extraction', desired);
}

/**
 * HOOK for PR-09 (Weekly World Boss UI): schedule the final-6-hours
 * reminder for a world boss week. `weekEndsAt` must be the server's
 * cycle end. Nothing calls this yet — PR-09 wires it when the
 * world boss surface lands; the `worldBoss` opt-in toggle and this
 * category's id range already exist so that PR only adds the call.
 */
export async function scheduleWorldBossFinalHoursReminder(weekEndsAt: Date): Promise<void> {
  const at = new Date(weekEndsAt.getTime() - 6 * 60 * 60 * 1000);
  await scheduleReminder({
    category: 'worldBoss',
    entityId: 'final-hours',
    title: 'World Boss — final hours',
    body: 'The weekly World Boss cycle ends in 6 hours.',
    at,
  });
}

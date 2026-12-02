/**
 * PR-05 local timer reminders: PERM-01 (no permission prompt at
 * boot / on reads — the ask lives only in the Settings toggle),
 * opt-in gating, deterministic ids, quiet-hours shifting, and
 * cancel-on-early-claim/recall reconciliation against server
 * state.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: true, plugin: true, permission: 'granted' as string }));
const schedule = vi.hoisted(() => vi.fn(async (_options: unknown) => ({ notifications: [] })));

type ScheduleArg = { notifications: Array<{ id: number; channelId: string; schedule: { at: Date } }> };
const scheduleArgAt = (index: number): ScheduleArg => schedule.mock.calls[index][0] as ScheduleArg;
const cancel = vi.hoisted(() => vi.fn(async () => undefined));
const createChannel = vi.hoisted(() => vi.fn(async () => undefined));
const requestPermissions = vi.hoisted(() => vi.fn(async () => ({ display: 'granted' })));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    isPluginAvailable: (name: string) => name === 'LocalNotifications' && cap.plugin,
    getPlatform: () => (cap.native ? 'android' : 'web'),
  },
}));

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    schedule,
    cancel,
    createChannel,
    requestPermissions,
    checkPermissions: async () => ({ display: cap.permission }),
  },
}));

import {
  cancelReminder,
  reminderIdFor,
  scheduleReminder,
  syncDispatchReminders,
  syncExtractionReminder,
  syncWorkshopReminders,
} from '@/lib/notifications/localReminders';
import {
  adjustForQuietHours,
  updateDevicePreferences,
} from '@/lib/feedback/devicePreferences';

const future = (msFromNow: number) => new Date(Date.now() + msFromNow);

beforeEach(() => {
  window.localStorage.clear();
  cap.native = true;
  cap.plugin = true;
  cap.permission = 'granted';
  schedule.mockClear();
  cancel.mockClear();
  createChannel.mockClear();
  requestPermissions.mockClear();
});

describe('PERM-01 — no prompts outside the Settings ask', () => {
  it('syncs with default (opted-out) prefs never prompt and never schedule', async () => {
    await syncWorkshopReminders([{ id: 'job1', name: 'Med Kit', state: 'running', remainingMs: 60_000 }], Date.now());
    await syncDispatchReminders([{ id: 'm1', status: 'active', ends_at: future(3_600_000).toISOString() }]);
    await syncExtractionReminder({ active: true, accruedMs: 0, passMs: 600_000 }, Date.now());
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('an un-granted permission never schedules and never prompts from a sync', async () => {
    updateDevicePreferences({ reminders: { workshop: true, dispatch: false, extraction: false, worldBoss: false } });
    cap.permission = 'prompt';
    await scheduleReminder({ category: 'workshop', entityId: 'job1', title: 'Bench ready', body: 'Done.', at: future(60_000) });
    expect(schedule).not.toHaveBeenCalled();
    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it('is a no-op on web even when opted in', async () => {
    cap.native = false;
    updateDevicePreferences({ reminders: { workshop: true, dispatch: false, extraction: false, worldBoss: false } });
    await scheduleReminder({ category: 'workshop', entityId: 'job1', title: 'Bench ready', body: 'Done.', at: future(60_000) });
    expect(schedule).not.toHaveBeenCalled();
  });
});

describe('scheduling', () => {
  beforeEach(() => {
    updateDevicePreferences({ reminders: { workshop: true, dispatch: true, extraction: true, worldBoss: false } });
  });

  it('schedules with a deterministic per-entity id and the timers channel', async () => {
    await scheduleReminder({ category: 'workshop', entityId: 'job1', title: 'Bench ready', body: 'Med Kit finished crafting.', at: future(60_000) });
    expect(schedule).toHaveBeenCalledTimes(1);
    const arg = scheduleArgAt(0);
    expect(arg.notifications[0].id).toBe(reminderIdFor('workshop', 'job1'));
    expect(arg.notifications[0].channelId).toBe('cc-timers');
    expect(createChannel).toHaveBeenCalledWith(expect.objectContaining({ id: 'cc-timers' }));
    // Re-sync at the same time is idempotent.
    await scheduleReminder({ category: 'workshop', entityId: 'job1', title: 'Bench ready', body: 'Med Kit finished crafting.', at: scheduleArgAt(0).notifications[0].schedule.at });
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('ids differ per category and entity, and are stable', () => {
    expect(reminderIdFor('workshop', 'job1')).toBe(reminderIdFor('workshop', 'job1'));
    expect(reminderIdFor('workshop', 'job1')).not.toBe(reminderIdFor('dispatch', 'job1'));
    expect(reminderIdFor('workshop', 'job1')).not.toBe(reminderIdFor('workshop', 'job2'));
  });

  it('workshop sync anchors the server remainingMs at the read instant', async () => {
    const readAt = Date.now();
    await syncWorkshopReminders([{ id: 'job9', name: 'Shield Cell', state: 'running', remainingMs: 120_000 }], readAt);
    expect(schedule).toHaveBeenCalledTimes(1);
    const at = scheduleArgAt(0).notifications[0].schedule.at;
    expect(Math.abs(at.getTime() - (readAt + 120_000))).toBeLessThan(1000);
  });

  it('cancel-on-early-claim: a job that leaves the running set cancels its reminder', async () => {
    await syncWorkshopReminders([{ id: 'job1', name: 'Med Kit', state: 'running', remainingMs: 60_000 }], Date.now());
    expect(schedule).toHaveBeenCalledTimes(1);
    await syncWorkshopReminders([], Date.now());
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: reminderIdFor('workshop', 'job1') }] });
  });

  it('cancel-on-recall: a dispatch mission that leaves active cancels its reminder', async () => {
    const ends = future(3_600_000).toISOString();
    await syncDispatchReminders([{ id: 'm1', status: 'active', ends_at: ends }]);
    expect(schedule).toHaveBeenCalledTimes(1);
    await syncDispatchReminders([{ id: 'm1', status: 'recalled', ends_at: ends }]);
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: reminderIdFor('dispatch', 'm1') }] });
  });

  it('extraction sync schedules the pass end and cancels when the pass ends', async () => {
    const readAt = Date.now();
    await syncExtractionReminder({ active: true, accruedMs: 100_000, passMs: 600_000 }, readAt);
    expect(schedule).toHaveBeenCalledTimes(1);
    const at = scheduleArgAt(0).notifications[0].schedule.at;
    expect(Math.abs(at.getTime() - (readAt + 500_000))).toBeLessThan(1000);
    await syncExtractionReminder({ active: false, accruedMs: 0, passMs: 600_000 }, Date.now());
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: reminderIdFor('extraction', 'pass') }] });
  });

  it('explicit cancel removes the pending reminder', async () => {
    await scheduleReminder({ category: 'workshop', entityId: 'job7', title: 'Bench ready', body: 'Done.', at: future(60_000) });
    await cancelReminder('workshop', 'job7');
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: reminderIdFor('workshop', 'job7') }] });
  });
});

describe('quiet hours math', () => {
  const at = (hour: number, day = 2) => new Date(2026, 0, day, hour, 30, 0);

  it('leaves times outside the window unchanged', () => {
    const quiet = { enabled: true, startHour: 22, endHour: 7 };
    expect(adjustForQuietHours(at(12), quiet).getTime()).toBe(at(12).getTime());
  });

  it('shifts a late-night time to the morning window end (wrapping window)', () => {
    const quiet = { enabled: true, startHour: 22, endHour: 7 };
    const shifted = adjustForQuietHours(at(23), quiet);
    expect(shifted.getDate()).toBe(3);
    expect(shifted.getHours()).toBe(7);
    expect(shifted.getMinutes()).toBe(0);
  });

  it('shifts an early-morning time to the same-day window end', () => {
    const quiet = { enabled: true, startHour: 22, endHour: 7 };
    const shifted = adjustForQuietHours(at(3), quiet);
    expect(shifted.getDate()).toBe(2);
    expect(shifted.getHours()).toBe(7);
  });

  it('shifts inside a non-wrapping window to its end', () => {
    const quiet = { enabled: true, startHour: 13, endHour: 15 };
    const shifted = adjustForQuietHours(at(14), quiet);
    expect(shifted.getHours()).toBe(15);
    expect(shifted.getDate()).toBe(2);
  });

  it('disabled or degenerate windows never shift', () => {
    expect(adjustForQuietHours(at(23), { enabled: false, startHour: 22, endHour: 7 }).getTime()).toBe(at(23).getTime());
    expect(adjustForQuietHours(at(23), { enabled: true, startHour: 7, endHour: 7 }).getTime()).toBe(at(23).getTime());
  });

  it('a reminder landing in quiet hours is scheduled at the quiet end', async () => {
    updateDevicePreferences({
      reminders: { workshop: true, dispatch: false, extraction: false, worldBoss: false },
      quietHours: { enabled: true, startHour: 0, endHour: 23 },
    });
    // The 00:00–23:00 quiet window covers nearly every hour, so a
    // fire time 1h out either shifts to the 23:00 quiet end or (in
    // the 23:xx hour itself) already sits past the window end —
    // either way it must equal the pure function's answer.
    const requested = future(3_600_000);
    await scheduleReminder({ category: 'workshop', entityId: 'jobQ', title: 'Bench ready', body: 'Done.', at: requested });
    expect(schedule).toHaveBeenCalledTimes(1);
    const scheduledAt = scheduleArgAt(0).notifications[0].schedule.at;
    const expected = adjustForQuietHours(requested, { enabled: true, startHour: 0, endHour: 23 });
    expect(scheduledAt.getTime()).toBe(expected.getTime());
  });
});

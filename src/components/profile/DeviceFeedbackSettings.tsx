import React, { useEffect, useState } from 'react';
import { BellRing, Minus, Plus, Vibrate } from 'lucide-react';
import { MobileCard } from '@/components/layout/MobileCard';
import { HelpHint } from '@/components/common/HelpHint';
import {
  loadDevicePreferences,
  updateDevicePreferences,
  type DevicePreferences,
  type ReminderCategoryPrefs,
} from '@/lib/feedback/devicePreferences';
import {
  cancelCategoryReminders,
  checkLocalReminderPermission,
  requestLocalReminderPermission,
  type LocalReminderPermission,
} from '@/lib/notifications/localReminders';

/**
 * Device feedback settings (PR-05): the Haptics and Timer
 * Reminders cards on the Options Board.
 *
 * PERM-01: the Timer Reminders toggles are the ONLY place a
 * local-notification permission ask can start, and only on the
 * tap that turns a category ON. Nothing here prompts on mount —
 * the mount effect only CHECKS the current permission to label
 * the card. Turning a category OFF cancels its scheduled
 * reminders immediately.
 */

const CATEGORY_ROWS: Array<{ key: keyof ReminderCategoryPrefs; label: string }> = [
  { key: 'workshop', label: 'Bench queue done' },
  { key: 'dispatch', label: 'Dispatch returned' },
  { key: 'extraction', label: 'Extraction pass done' },
  { key: 'worldBoss', label: 'World Boss final hours' },
];

function OnOffRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="text-xs font-bold text-text-secondary">{label}</div>
      <div className="grid grid-cols-2 gap-1.5">
        {([true, false] as const).map((on) => (
          <button
            key={String(on)}
            type="button"
            onClick={() => onChange(on)}
            disabled={disabled}
            className={`min-h-11 px-3 text-[11px] font-black ${value === on ? 'bl-primary' : 'bl-secondary text-text-secondary'}`}
          >
            {on ? 'On' : 'Off'}
          </button>
        ))}
      </div>
    </div>
  );
}

function HourStepper({
  label,
  hour,
  onChange,
}: {
  label: string;
  hour: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="text-xs font-bold text-text-secondary">{label}</div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={`${label} earlier`}
          onClick={() => onChange((hour + 23) % 24)}
          className="bl-secondary flex min-h-11 min-w-11 items-center justify-center text-text-secondary"
        >
          <Minus size={14} />
        </button>
        <div className="min-w-12 text-center text-xs font-black text-text-primary">
          {String(hour).padStart(2, '0')}:00
        </div>
        <button
          type="button"
          aria-label={`${label} later`}
          onClick={() => onChange((hour + 1) % 24)}
          className="bl-secondary flex min-h-11 min-w-11 items-center justify-center text-text-secondary"
        >
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}

export function HapticsSettingsCard() {
  const [prefs, setPrefs] = useState<DevicePreferences>(() => loadDevicePreferences());
  return (
    <MobileCard className="space-y-3" rarityColor="#3B82F6">
      <div className="flex items-center gap-2">
        <Vibrate size={16} className="text-blue" />
        <div className="text-xs font-black uppercase tracking-wide text-text-primary">Haptics</div>
        <HelpHint title="Haptics">
          <p>Short vibration beats on native builds: tab taps, cache cracks, kills, boss telegraphs, and Epic or Legendary drops.</p>
          <p>Web builds never vibrate. Turning this off silences every beat at once.</p>
        </HelpHint>
      </div>
      <OnOffRow
        label="Vibration feedback"
        value={prefs.hapticsEnabled}
        onChange={(next) => setPrefs(updateDevicePreferences({ hapticsEnabled: next }))}
      />
    </MobileCard>
  );
}

export function TimerRemindersSettingsCard() {
  const [prefs, setPrefs] = useState<DevicePreferences>(() => loadDevicePreferences());
  const [permission, setPermission] = useState<LocalReminderPermission | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    checkLocalReminderPermission()
      .then((state) => {
        if (!cancelled) setPermission(state);
      })
      .catch(() => {
        if (!cancelled) setPermission('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setCategory = async (key: keyof ReminderCategoryPrefs, on: boolean) => {
    if (busy) return;
    if (!on) {
      setPrefs(updateDevicePreferences({ reminders: { ...prefs.reminders, [key]: false } }));
      await cancelCategoryReminders(key);
      return;
    }
    // The one permission ask (PERM-01): only here, only on the
    // explicit opt-in tap, only when not already granted.
    setBusy(true);
    try {
      let granted = permission === 'granted';
      if (!granted) {
        granted = await requestLocalReminderPermission();
        setPermission(granted ? 'granted' : 'denied');
      }
      if (granted) {
        setPrefs(updateDevicePreferences({ reminders: { ...prefs.reminders, [key]: true } }));
      }
    } finally {
      setBusy(false);
    }
  };

  const anyOn = CATEGORY_ROWS.some((row) => prefs.reminders[row.key]);

  return (
    <MobileCard className="space-y-3" rarityColor="#3B82F6">
      <div className="flex items-center gap-2">
        <BellRing size={16} className="text-blue" />
        <div className="text-xs font-black uppercase tracking-wide text-text-primary">Timer Reminders</div>
        <HelpHint title="Timer Reminders">
          <p>On-device reminders for timers you started — bench jobs, dispatch runs, extraction passes. They are scheduled from the server&apos;s own completion times, never from a guessed duration.</p>
          <p>Each kind is opt-in. Turning one on asks for notification permission at that moment — never at app start. Turning one off cancels its pending reminders.</p>
          <p>Quiet hours hold a reminder until the quiet window ends.</p>
        </HelpHint>
      </div>

      {permission === 'unavailable' ? (
        <div className="text-[11px] text-text-muted">Reminders need the native app — web builds can&apos;t schedule them.</div>
      ) : (
        <>
          <div className="space-y-2">
            {CATEGORY_ROWS.map((row) => (
              <OnOffRow
                key={row.key}
                label={row.label}
                value={prefs.reminders[row.key]}
                disabled={busy}
                onChange={(next) => void setCategory(row.key, next)}
              />
            ))}
          </div>
          {anyOn && permission === 'denied' && (
            <div className="text-[11px] font-bold text-red-400">
              Notifications are off for CyberCache in your system settings.
            </div>
          )}
          <div className="space-y-2 border-t border-border/60 pt-2">
            <OnOffRow
              label="Quiet hours"
              value={prefs.quietHours.enabled}
              onChange={(next) => setPrefs(updateDevicePreferences({ quietHours: { ...prefs.quietHours, enabled: next } }))}
            />
            {prefs.quietHours.enabled && (
              <>
                <HourStepper
                  label="Quiet from"
                  hour={prefs.quietHours.startHour}
                  onChange={(next) => setPrefs(updateDevicePreferences({ quietHours: { ...prefs.quietHours, startHour: next } }))}
                />
                <HourStepper
                  label="Quiet until"
                  hour={prefs.quietHours.endHour}
                  onChange={(next) => setPrefs(updateDevicePreferences({ quietHours: { ...prefs.quietHours, endHour: next } }))}
                />
              </>
            )}
          </div>
        </>
      )}
    </MobileCard>
  );
}

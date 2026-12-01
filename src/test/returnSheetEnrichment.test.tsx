/**
 * PR-07 — Return Sheet enrichment.
 *
 * The roaming Return Sheet's Totals Row now also prints the
 * consumables the away window burned (the settle/claim
 * responses' consumedConsumables, threaded into the recap), and
 * a cap-hit settlement whose binding cap sits below the
 * Research horizon carries its remedy: a one-tap row to
 * Hunter → Research. The pins:
 *  - the consumables cell + per-type rows read the server's
 *    consumed map verbatim (no client re-derivation);
 *  - the remedy shows only when capReached AND capHours < the
 *    max Research-earned cap (12h), and routes to 'research';
 *  - at/above the horizon, or uncapped, no remedy prints.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/notifications/pushNotifications', () => ({
  checkPushPermission: vi.fn(async () => 'prompt'),
  requestPushNotifications: vi.fn(async () => true),
  syncPushRegistration: vi.fn(async () => {}),
}));

import { OfflineRecapCard } from '@/components/activity/OfflineRecap';
import {
  consumablesUsedTotal,
  offlineCapRemedyApplies,
  MAX_RESEARCH_CAP_HOURS,
} from '@/lib/activity/returnSheetFacts';
import { useOfflineRecapStore } from '@/store/slices/offlineRecapSlice';
import { usePushPrimerStore } from '@/store/slices/pushPrimerSlice';
import type { SettlementRecap } from '@/lib/activity/activitySettlement';

function roamingRecap(over: Record<string, unknown> = {}): SettlementRecap {
  return {
    settled: true,
    held: false,
    areaId: 'dustwaste',
    areaName: 'Dustwaste',
    timeAway: '4h 5m',
    elapsedMs: 14_700_000,
    cappedMs: 14_700_000,
    capReached: false,
    capHours: 4,
    ticksSettled: 240,
    startTick: 0,
    endTick: 240,
    profile: {},
    rewards: {
      creditsAwarded: 4321,
      scrapAwarded: 87,
      xpAwarded: 640,
      cacheKeysAwarded: 2,
      materials: {},
      essences: {},
      killsRecorded: 55,
      ticks: 240,
    },
    items: [],
    feedEvents: [],
    idempotent: false,
    ...over,
  } as unknown as SettlementRecap;
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  usePushPrimerStore.getState().reset();
  useOfflineRecapStore.getState().reset();
});

afterEach(() => {
  cleanup();
});

describe('helpers — the derivations are pure and pinned', () => {
  it('consumablesUsedTotal sums the consumed map; missing map is zero', () => {
    expect(consumablesUsedTotal({ MedKit: 2, ShieldCell: 1 })).toBe(3);
    expect(consumablesUsedTotal({})).toBe(0);
    expect(consumablesUsedTotal(undefined)).toBe(0);
  });

  it('the remedy applies only below the Research horizon, and the horizon is 12h', () => {
    expect(MAX_RESEARCH_CAP_HOURS).toBe(12);
    expect(offlineCapRemedyApplies(true, 4)).toBe(true);
    expect(offlineCapRemedyApplies(true, 12)).toBe(false);
    expect(offlineCapRemedyApplies(true, 16)).toBe(false);
    expect(offlineCapRemedyApplies(false, 4)).toBe(false);
  });
});

describe('OfflineRecapCard — consumables + cap remedy', () => {
  it('the Totals Row prints the consumables burned, with per-type rows', () => {
    useOfflineRecapStore.setState({
      lastSettlement: roamingRecap({ consumedConsumables: { MedKit: 2, ShieldCell: 1 } }),
    });
    render(<OfflineRecapCard onNavigate={() => {}} />);
    const totals = screen.getByTestId('return-totals-row');
    expect(totals.textContent).toContain('Consumables');
    expect(totals.textContent).toContain('Cache Keys');
    expect(screen.getByText('Med Kit used')).toBeTruthy();
    expect(screen.getByText('Shield Cell used')).toBeTruthy();
  });

  it('no consumables cell when the window burned nothing', () => {
    useOfflineRecapStore.setState({ lastSettlement: roamingRecap() });
    render(<OfflineRecapCard onNavigate={() => {}} />);
    const totals = screen.getByTestId('return-totals-row');
    expect(totals.textContent).not.toContain('Consumables');
  });

  it('a cap hit below the horizon carries the Research remedy, one tap', () => {
    const onNavigate = vi.fn();
    useOfflineRecapStore.setState({
      lastSettlement: roamingRecap({ capReached: true, capHours: 4 }),
    });
    render(<OfflineRecapCard onNavigate={onNavigate} />);
    const remedy = screen.getByTestId('return-cap-remedy');
    expect(remedy.textContent).toContain('Cap hit at 4h');
    expect(remedy.textContent).toContain('Research raises it to 12h');
    fireEvent.click(remedy);
    expect(onNavigate).toHaveBeenCalledWith('research');
  });

  it('no remedy at the horizon or when the cap never bound', () => {
    useOfflineRecapStore.setState({
      lastSettlement: roamingRecap({ capReached: true, capHours: 12 }),
    });
    const { unmount } = render(<OfflineRecapCard onNavigate={() => {}} />);
    expect(screen.queryByTestId('return-cap-remedy')).toBeNull();
    unmount();
    useOfflineRecapStore.setState({ lastSettlement: roamingRecap({ capReached: false, capHours: 4 }) });
    render(<OfflineRecapCard onNavigate={() => {}} />);
    expect(screen.queryByTestId('return-cap-remedy')).toBeNull();
  });
});

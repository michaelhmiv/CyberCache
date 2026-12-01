/**
 * PR-07 — the two new announcement chips render in the claim
 * row's grammar.
 *
 * DashboardTopBar renders the announcements store's visible
 * citizen: the Deep Delve warning ("Deep Delve < ×0.80") and
 * dispatch-ready ("Dispatch ready"), one at a time, in the
 * queue's priority. The pins: each chip renders with its fact,
 * tapping dispatch routes to 'dispatch' and acknowledges, and
 * tapping the delve chip acknowledges (its destination — the
 * extraction rundown — is on this same screen).
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/chef/chefClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/chef/chefClient')>()),
  getLoginStreakState: vi.fn(async () => { throw new Error('no chef in screen tests'); }),
  getContractsState: vi.fn(async () => { throw new Error('no chef in screen tests'); }),
  getStandingState: vi.fn(async () => { throw new Error('no chef in screen tests'); }),
  getDispatchState: vi.fn(async () => { throw new Error('no chef in screen tests'); }),
}));
vi.mock('@/lib/api/activityLogService', () => ({
  fetchActivityLog: vi.fn(async () => { throw new Error('no chef in screen tests'); }),
}));
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});

import { DashboardTopBar } from '@/components/dashboard/DashboardTopBar';
import { useAnnouncementsStore } from '@/store/slices/announcementsSlice';
import { useExtractionRunStore } from '@/store/slices/extractionRunSlice';
import type { ChefExtractionState } from '@/lib/chef/chefClient';

beforeEach(() => {
  cleanup();
  localStorage.clear();
  useAnnouncementsStore.setState({ sold: null, bench: null, dispatch: null, delve: null });
  useExtractionRunStore.setState({ view: null });
});

afterEach(() => {
  cleanup();
});

describe('DashboardTopBar — PR-07 announcement chips', () => {
  it('dispatch-ready renders with its fact; tap routes to Dispatch and acknowledges', () => {
    const onNavigate = vi.fn();
    useAnnouncementsStore.setState({ dispatch: { count: 2 } });
    render(<DashboardTopBar onNavigate={onNavigate} />);
    const chip = screen.getByTestId('announce-dispatch-chip');
    expect(chip.textContent).toContain('Dispatch ready ×2');
    expect(chip.textContent).toContain('Crews back — payouts waiting');
    fireEvent.click(chip);
    expect(onNavigate).toHaveBeenCalledWith('dispatch');
    expect(useAnnouncementsStore.getState().dispatch).toBeNull();
    expect(screen.queryByTestId('announce-dispatch-chip')).toBeNull();
  });

  it('the delve warning renders its factor; it outranks dispatch in the queue', () => {
    useAnnouncementsStore.setState({ dispatch: { count: 1 } });
    // Seed through the real path: the lifted extraction view the
    // panel publishes — TopBar observes it and the announcements
    // store raises the warning.
    useExtractionRunStore.setState({
      view: {
        state: {
          active: true,
          hasState: true,
          passMethod: 'deep',
          preview: { gearFactor: 0.62 },
        } as unknown as ChefExtractionState,
        readAt: Date.now(),
        starting: false,
      },
    });
    render(<DashboardTopBar onNavigate={() => {}} />);
    const chip = screen.getByTestId('announce-delve-chip');
    expect(chip.textContent).toContain('Deep Delve < ×0.80');
    expect(chip.textContent).toContain('×0.62');
    expect(screen.queryByTestId('announce-dispatch-chip')).toBeNull();
    fireEvent.click(chip);
    expect(useAnnouncementsStore.getState().delve).toBeNull();
    // The queue advances: dispatch is the next citizen.
    expect(screen.getByTestId('announce-dispatch-chip')).toBeTruthy();
  });
});

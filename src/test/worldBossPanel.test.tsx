/**
 * PR-09 — Weekly World Boss player surface (issue #223).
 *
 * The pins that matter:
 *  - Guest Visibility Law: a guest sees the whole panel with the
 *    server's real data (pool, modifiers, milestones, history);
 *    only the Attempt action locks, at the button, with the
 *    sign-in prompt — and no attempt call is ever sent.
 *  - Boss Intel Law: the panel's rendered output carries facts
 *    only — no win-chance / readiness language anywhere.
 *  - Overkill Escalation: the tier pool bar reads the Chef's
 *    shared pool (remaining / max, burned %), tiers cleared, and
 *    the next tier's ×1.6 opening.
 *  - One-Stage Law: a settled attempt publishes its walk to the
 *    boss store's world boss presentation (the main stage renders
 *    it) and clears it when the walk ends; the result card names
 *    the Chef's damage, and PR-06's attempt event fires once with
 *    a coarse damage band (never for an idempotent replay).
 *  - The final-hours reminder syncs from the loaded cycle's own
 *    week window (PR-05's hook), and settled history feeds the
 *    announcements store's World Boss citizen: first read is a
 *    silent baseline, a newer settled week announces once,
 *    acknowledging covers the watermark.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const hoisted = vi.hoisted(() => ({
  auth: {
    user: { id: 'user-1' } as { id: string } | null,
    account: null as import('@/auth/accountState').AccountState | null,
    signInWithGoogle: vi.fn(async () => {}),
    actionLoading: false,
    signOut: vi.fn(async () => {}),
    session: null,
    loading: false,
    refreshAccount: vi.fn(async () => {}),
  },
  fetchCurrent: vi.fn(),
  fetchHistory: vi.fn(),
  postAttempt: vi.fn(),
  trackWorldBossAttempt: vi.fn(),
  scheduleReminder: vi.fn(async (_at: Date) => undefined),
}));

vi.mock('@/auth/AuthProvider', () => ({ useAuth: () => hoisted.auth }));

vi.mock('@/lib/api/worldBossService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/worldBossService')>();
  return {
    ...actual,
    fetchWorldBossCurrent: hoisted.fetchCurrent,
    fetchWorldBossHistory: hoisted.fetchHistory,
    postWorldBossAttempt: hoisted.postAttempt,
  };
});

vi.mock('@/lib/analytics/analytics', () => ({
  trackWorldBossAttempt: hoisted.trackWorldBossAttempt,
  trackRoamStart: vi.fn(),
  trackRoamStop: vi.fn(),
  trackCraftCompletions: vi.fn(),
}));

vi.mock('@/lib/notifications/localReminders', () => ({
  scheduleWorldBossFinalHoursReminder: hoisted.scheduleReminder,
}));

vi.mock('@/lib/api/activityService', () => {
  const idle: import('@/types/activity').ActiveActivity = {
    kind: 'idle_standby', bossPhase: 'prep', startedAt: null, completesAt: null,
    targetType: null, targetId: null, targetLabel: null, sceneKey: null, notes: null,
    activityPayload: {}, publicPayload: {}, lastHeartbeatAt: null,
    publicVisible: true, schemaVersion: 1, updatedAt: null,
  };
  return {
    startActiveActivity: vi.fn(async (input: import('@/types/activity').StartActivityInput) => ({
      ...idle,
      kind: input.kind,
      bossPhase: input.bossPhase ?? 'prep',
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      targetLabel: input.targetLabel ?? null,
      sceneKey: input.sceneKey ?? null,
    })),
    getMyActiveActivity: vi.fn(async () => idle),
    clearActiveActivity: vi.fn(async () => idle),
    heartbeatActiveActivity: vi.fn(async () => idle),
  };
});

vi.mock('@/lib/api/activityLogService', () => ({ fetchActivityLog: vi.fn(async () => ({ records: [] })) }));

import { WorldBossPanel } from '@/components/fight/WorldBossPanel';
import { useActivityStore, useBossStore, useWorldBossStore } from '@/store';
import {
  __resetAnnouncementsForTests,
  useAnnouncementsStore,
  visibleAnnouncement,
} from '@/store/slices/announcementsSlice';
import { worldBossDamageBand, type WorldBossCurrent } from '@/lib/api/worldBossService';
import { weekWindow } from '@/content/leaderboards';
import { ApiError } from '@/lib/api/http';
import { RiskSetting } from '@/types/game';
import type { AccountState } from '@/auth/accountState';

const verifiedAccount = { accountType: 'verified', emailVerifiedAt: '2026-01-01T00:00:00.000Z' } as unknown as AccountState;
const guestAccount = { accountType: 'guest', isAnonymous: true } as unknown as AccountState;

function currentFixture(over: Partial<WorldBossCurrent> = {}): WorldBossCurrent {
  return {
    verified: true,
    cycle: {
      isoWeek: '2026-11-30',
      chassisId: 'wb_foundry_leviathan',
      modifierIds: ['wb_mod_kinetic_swarm', 'wb_mod_plated_hide'],
      currentTier: 3,
      tierHpMax: 1_000_000,
      tierHpRemaining: 400_000,
      tier1Hp: 500_000,
      tiersCleared: 2,
      settledAt: null,
    },
    chassis: {
      id: 'wb_foundry_leviathan',
      name: 'Foundry Leviathan',
      dossier: 'A smelter that learned to walk. Its hull is poured from the wrecks it eats.',
      artKey: 'world-boss-foundry-leviathan',
      element: 'Kinetic',
      resistances: ['Fire'],
      weaknesses: ['Shock'],
      mechanic: { id: 'wb_siege_plate', name: 'Siege Plate', description: 'Layered pour-plate armor sheds glancing hits; break pressure strips it fastest.', checkType: 'armorBreak' },
    },
    modifiers: [
      { id: 'wb_mod_kinetic_swarm', name: 'Kinetic Swarm', intel: 'The chassis hits 15% harder this week.' },
      { id: 'wb_mod_plated_hide', name: 'Plated Hide', intel: 'Armor pool share is up 15 points this week.' },
    ],
    contribution: { totalDamage: 45_000, attemptsCount: 3, highestAttempt: 20_000, personalTierClaimed: 0 },
    attemptsToday: 3,
    dailyAttemptCap: 10,
    personalMilestone: 3,
    nextMilestone: { milestone: 4, damageRequired: 60_000 },
    ...over,
  };
}

const historyFixture = [
  {
    isoWeek: '2026-11-23',
    chassisId: 'wb_void_choir',
    tiersCleared: 5,
    settledAt: '2026-11-23T00:00:00.000Z',
    contribution: { totalDamage: 30_000, attemptsCount: 4, highestAttempt: 12_000, personalTierClaimed: 0 },
    payout: { credits: 4700, xp: 2350, cacheKeys: 1 },
  },
];

function resetStores() {
  useWorldBossStore.setState({
    current: null, history: [], loading: false, loaded: false, error: null,
    attempting: false, attemptError: null, lastAttempt: null, openNonce: 0,
  });
  useBossStore.getState().clearWorldBossPresentation();
  useBossStore.getState().clearLiveFight();
  useActivityStore.setState({
    current: {
      kind: 'idle_standby', bossPhase: 'prep', startedAt: null, completesAt: null,
      targetType: null, targetId: null, targetLabel: null, sceneKey: null, notes: null,
      activityPayload: {}, publicPayload: {}, lastHeartbeatAt: null,
      publicVisible: true, schemaVersion: 1, updatedAt: null,
    } as import('@/types/activity').ActiveActivity,
  });
  __resetAnnouncementsForTests();
  useAnnouncementsStore.setState({ sold: null, bench: null, worldboss: null });
  window.localStorage.clear();
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.auth.account = verifiedAccount;
  hoisted.fetchCurrent.mockResolvedValue(currentFixture());
  hoisted.fetchHistory.mockResolvedValue(historyFixture);
  resetStores();
});

describe('WorldBossPanel — guest visibility (Guest Visibility Law)', () => {
  it('renders the full panel with real data for a guest; only Attempt locks', async () => {
    hoisted.auth.account = guestAccount;
    render(<WorldBossPanel onLeave={() => {}} />);

    expect((await screen.findAllByText('Foundry Leviathan')).length).toBeGreaterThan(0);
    // Real server data, not a walled preview: pool, modifiers,
    // milestones, and history all render for the guest.
    expect(screen.getByText('400,000 / 1,000,000 HP')).toBeTruthy();
    expect(screen.getAllByTestId('wb-modifier-card')).toHaveLength(2);
    expect(screen.getByText('The chassis hits 15% harder this week.')).toBeTruthy();
    expect(screen.getByTestId('wb-milestone-track')).toBeTruthy();
    expect(screen.getByTestId('wb-history')).toBeTruthy();
    expect(screen.getByText('+4,700 cr · 1 key')).toBeTruthy();

    // The lock lives at the action: tapping Attempt raises the
    // sign-in prompt and never sends an attempt.
    fireEvent.click(screen.getByTestId('wb-attempt-button'));
    expect(await screen.findByText(/Sign in to attempt the World Boss/)).toBeTruthy();
    expect(hoisted.postAttempt).not.toHaveBeenCalled();
  });
});

describe('WorldBossPanel — Boss Intel Law', () => {
  it('renders facts only — no win-chance or readiness language anywhere', async () => {
    const { container } = render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/win chance|win %|chance to win|readiness|win rate/i);
    // The week's modifier intel lines print verbatim (facts).
    expect(text).toContain('Armor pool share is up 15 points this week.');
    expect(text).toContain('Siege Plate');
  });
});

describe('WorldBossPanel — Overkill Escalation rendering', () => {
  it('shows the shared tier pool, burned share, tiers cleared, and the next tier opening', async () => {
    render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    const bar = screen.getByTestId('wb-tier-progress');
    expect(bar.getAttribute('aria-valuenow')).toBe('60');
    expect(screen.getByText('Tier 3 Pool')).toBeTruthy();
    expect(screen.getByText('2 tiers cleared')).toBeTruthy();
    expect(screen.getByText(/Tier 4 opens at once at ×1\.6/)).toBeTruthy();
    // Personal track: step 4 is next at the server's own figure.
    expect(screen.getByText(/Next step at 60,000 total damage — 15,000 to go/)).toBeTruthy();
  });

  it('prints the daily-cap remedy and disables Attempt at the cap', async () => {
    hoisted.fetchCurrent.mockResolvedValue(currentFixture({ attemptsToday: 10 }));
    render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    const button = screen.getByTestId('wb-attempt-button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText(/Daily cap reached — resets 00:00 UTC/)).toBeTruthy();
  });
});

describe('WorldBossPanel — attempt playback handoff (One-Stage Law)', () => {
  it('publishes the walk to the stage presentation, reports the banded event, and lands the result', async () => {
    hoisted.postAttempt.mockResolvedValue({
      verified: true,
      damage: 120_000,
      tiersCleared: 1,
      currentTier: 4,
      tierHpMax: 1_600_000,
      tierHpRemaining: 1_520_000,
      tiersClearedTotal: 3,
      contribution: { totalDamage: 165_000, attemptsCount: 4, highestAttempt: 120_000 },
      idempotentReplay: false,
      telemetry: { serverRolled: true, effectiveDps: 1000, survivalScore: 1, chaos: 0 },
    });
    const seen: Array<{ chassisId: string; isoWeek: string }> = [];
    const unsubscribe = useBossStore.subscribe((s) => {
      if (s.worldBossPresentation) {
        seen.push({ chassisId: s.worldBossPresentation.chassisId, isoWeek: s.worldBossPresentation.isoWeek });
      }
    });
    render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    fireEvent.click(screen.getByTestId('wb-attempt-button'));

    expect(await screen.findByTestId('wb-result', {}, { timeout: 8000 })).toBeTruthy();
    unsubscribe();
    expect(screen.getByText(/120,000 damage — 1 tier broke/)).toBeTruthy();
    // The walk was published for the main stage, keyed to the
    // chassis + week, and retired when it ended.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toEqual({ chassisId: 'wb_foundry_leviathan', isoWeek: '2026-11-30' });
    expect(useBossStore.getState().worldBossPresentation).toBeNull();
    // PR-06 event: settled attempt, attempted tier, coarse band.
    expect(hoisted.trackWorldBossAttempt).toHaveBeenCalledTimes(1);
    expect(hoisted.trackWorldBossAttempt).toHaveBeenCalledWith({
      boss_id: 'wb_foundry_leviathan',
      tier: 3,
      damage_band: '100k-500k',
    });
  });

  it('surfaces the daily-cap refusal with its remedy and sends no event', async () => {
    hoisted.postAttempt.mockRejectedValue(new ApiError(429, 'world_boss_daily_cap', 'Daily world boss attempt cap reached'));
    render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    fireEvent.click(screen.getByTestId('wb-attempt-button'));
    expect(await screen.findByTestId('wb-attempt-error')).toBeTruthy();
    expect(screen.getByText(/Daily attempt cap reached\. Attempts reset at 00:00 UTC/)).toBeTruthy();
    expect(hoisted.trackWorldBossAttempt).not.toHaveBeenCalled();
  });
});

describe('worldBossSlice — reminder sync (PR-05 hook)', () => {
  it('schedules the final-hours reminder from the loaded cycle week window', async () => {
    render(<WorldBossPanel onLeave={() => {}} />);
    await screen.findByTestId('wb-tier-progress');
    await waitFor(() => expect(hoisted.scheduleReminder).toHaveBeenCalledTimes(1));
    const at = hoisted.scheduleReminder.mock.calls[0][0] as Date;
    expect(at.toISOString()).toBe(weekWindow('2026-11-30').end);
  });
});

describe('announcements — World Boss citizen', () => {
  const paidWeek = (isoWeek: string, settledAt: string, credits: number, keys = 0) => ({
    isoWeek,
    settledAt,
    payout: { credits, xp: 100, cacheKeys: keys },
  });

  it('baselines silently on first read, announces a newer settled week once, and acknowledges into the watermark', () => {
    const store = useAnnouncementsStore.getState();
    store.observeWorldBossHistory([paidWeek('2026-11-16', '2026-11-16T00:00:00.000Z', 1000)]);
    expect(useAnnouncementsStore.getState().worldboss).toBeNull();

    store.observeWorldBossHistory([
      paidWeek('2026-11-23', '2026-11-23T00:00:00.000Z', 4700, 1),
      paidWeek('2026-11-16', '2026-11-16T00:00:00.000Z', 1000),
    ]);
    const announcement = useAnnouncementsStore.getState().worldboss;
    expect(announcement).toEqual({ count: 1, totalCredits: 4700, totalKeys: 1, latestWeek: '2026-11-23' });

    // Re-observing the same history never double-announces.
    store.observeWorldBossHistory([paidWeek('2026-11-23', '2026-11-23T00:00:00.000Z', 4700, 1)]);
    expect(useAnnouncementsStore.getState().worldboss?.count).toBe(1);

    store.acknowledgeWorldBoss();
    expect(useAnnouncementsStore.getState().worldboss).toBeNull();
    store.observeWorldBossHistory([paidWeek('2026-11-23', '2026-11-23T00:00:00.000Z', 4700, 1)]);
    expect(useAnnouncementsStore.getState().worldboss).toBeNull();
  });

  it('keeps the claim-row order: Sold before World Boss before bench', () => {
    const wb = { count: 1, totalCredits: 100, totalKeys: 0, latestWeek: '2026-11-23' };
    const bench = { count: 1, latestName: 'Med Kit' };
    const sold = { count: 1, totalProceeds: 500, itemName: 'Rifle' };
    expect(visibleAnnouncement({ sold: null, bench, worldboss: wb })).toBe('worldboss');
    expect(visibleAnnouncement({ sold, bench, worldboss: wb })).toBe('sold');
    expect(visibleAnnouncement({ sold: null, bench, worldboss: null })).toBe('bench');
  });
});

describe('worldBossDamageBand', () => {
  it('bands damage at the published cut points', () => {
    expect(worldBossDamageBand(0)).toBe('<10k');
    expect(worldBossDamageBand(9_999)).toBe('<10k');
    expect(worldBossDamageBand(10_000)).toBe('10k-50k');
    expect(worldBossDamageBand(50_000)).toBe('50k-100k');
    expect(worldBossDamageBand(100_000)).toBe('100k-500k');
    expect(worldBossDamageBand(500_000)).toBe('500k-1m');
    expect(worldBossDamageBand(1_000_000)).toBe('1m+');
  });
});

describe('worldBossSlice — attempt refusal mapping', () => {
  it('keeps the server status on attemptError for the panel remedy', async () => {
    hoisted.postAttempt.mockRejectedValue(new ApiError(409, 'world_boss_week_settled', 'The current week is already settled.'));
    useWorldBossStore.setState({ current: currentFixture() });
    const result = await useWorldBossStore.getState().attempt(RiskSetting.Balanced);
    expect(result).toBeNull();
    expect(useWorldBossStore.getState().attemptError?.status).toBe(409);
  });
});

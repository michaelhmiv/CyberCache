/**
 * PR-07 — one-tap build switching on the prep surfaces.
 *
 * The shipped PresetSwitcher (the loadout presets store's own
 * strip, riding the cc_apply_build op) mounts directly above
 * the PrepActionBar on BOTH prep surfaces — Boss prep and
 * Endless prep — so a player swaps Roam / Boss / Deep Delve
 * builds at the point of decision without leaving prep. The
 * pins: the switcher strip is present inside its prep wrapper
 * on both panels, ordered before the prep bar in the DOM.
 *
 * Harnesses mirror bossEncounterFlow.test.tsx (boss) and
 * endlessIntelRetry.test.tsx (endless).
 */
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/chef/chefClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/chef/chefClient')>()),
  verifyBossFight: vi.fn(),
  getEndlessMe: vi.fn(),
  advanceEndlessEncounter: vi.fn(),
  startEndlessRun: vi.fn(),
  bankEndlessRun: vi.fn(),
  getActionSkillState: vi.fn(async () => ({
    verified: true,
    actionSkill: {
      charge: 0,
      chargeMax: 100,
      charged: false,
      selection: null,
      selected: null,
      qualified: [],
      signatures: [],
      noKeystoneNote: 'No action skill yet.',
    },
  })),
}));
vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});

import { BossEncounterPanel } from '@/components/fight/BossEncounterPanel';
import { EndlessPanel } from '@/components/fight/EndlessPanel';
import { REGION_1_BOSSES } from '@/constants/bosses';
import { RiskSetting } from '@/types/game';
import { buildBossFightActivity } from '@/lib/activity/activityBuilders';
import { getEndlessMe, type ChefEndlessMeResult } from '@/lib/chef/chefClient';
import { endlessIntel } from '@/content/endless';
import {
  useActivityStore,
  useBossStore,
  useInventoryStore,
  useLoadoutStore,
  usePlayerStore,
} from '@/store';

const boss = REGION_1_BOSSES[0];

describe('PresetSwitcher on prep surfaces (PR-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('Boss prep: the switcher strip rides directly above the prep bar', () => {
    usePlayerStore.setState({ id: 'test-player', level: 20, credits: 10000, consumables: {} });
    useInventoryStore.setState({ items: [] });
    useLoadoutStore.setState({
      slots: { primary: null, secondary: null, heavy: null, shield: null, ordnance: null, classMod: null, relic: null, vehicle: null },
    });
    useBossStore.setState({
      currentBossId: boss.id,
      unlockedBossIds: [boss.id],
      defeatedBossIds: [],
      pityCounters: {},
      preparedConsumables: {},
      selectedRisk: RiskSetting.Balanced,
      attemptHistory: [],
    });
    const builtActivity = buildBossFightActivity(boss, undefined, 'prep');
    useActivityStore.setState({
      current: {
        ...builtActivity,
        bossPhase: 'prep',
        targetType: builtActivity.targetType ?? null,
        targetId: builtActivity.targetId ?? null,
        targetLabel: builtActivity.targetLabel ?? null,
        sceneKey: builtActivity.sceneKey ?? null,
        notes: builtActivity.notes ?? null,
        activityPayload: builtActivity.activityPayload ?? {},
        publicPayload: builtActivity.publicPayload ?? {},
        publicVisible: builtActivity.publicVisible ?? true,
        startedAt: null,
        completesAt: null,
        lastHeartbeatAt: null,
        schemaVersion: 1,
        updatedAt: null,
      },
      pending: false,
    });

    render(<BossEncounterPanel boss={boss} onChangeBoss={() => {}} onLeave={() => {}} />);
    const strip = screen.getByTestId('boss-prep-presets');
    const bar = screen.getByTestId('boss-prep-bar');
    // The shipped switcher is inside the wrapper (empty state:
    // its Save Build door), and the wrapper precedes the bar.
    expect(strip.textContent).toContain('Save Build');
    expect(strip.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Endless prep: the switcher strip rides directly above the prep bar', async () => {
    const meFixture: ChefEndlessMeResult = {
      verified: true,
      intel: endlessIntel(20, 1),
      bestDepth: 0,
      runsStartedToday: 0,
      recentRuns: [],
      activeRun: null,
    };
    vi.mocked(getEndlessMe).mockResolvedValue(meFixture);
    usePlayerStore.setState({ id: 'test-player', level: 20, credits: 10000, consumables: {} });

    render(<EndlessPanel onLeave={() => {}} />);
    const strip = await screen.findByTestId('endless-prep-presets');
    const bar = screen.getByTestId('endless-prep-bar');
    expect(strip.textContent).toContain('Save Build');
    expect(strip.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

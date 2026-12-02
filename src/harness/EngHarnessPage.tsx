/**
 * Engagement-preview harness page (preview/engagement-full, dev
 * only) — mounts the REAL screens and panels the Engagement &
 * Retention program touched, inside the real ScreenWrapper
 * scroller with the real BottomNav, exactly the shell App
 * composes. The surface comes from ?screen=. Seeds are the
 * engSeed module's one deterministic state; auth resolves
 * through the harness stub (vite.eng.config.ts); Chef reads are
 * answered by the eng fetch backstop. Nothing here is imported
 * by the app bundle.
 */
import React from 'react';
import { ScreenWrapper } from '@/components/layout/ScreenWrapper';
import { BottomNav } from '@/components/layout/BottomNav';
import { HomeScreen } from '@/screens/HomeScreen';
import { ActionScreenContextual } from '@/screens/ActionScreenContextual';
import { InventoryScreen } from '@/screens/InventoryScreen';
import { ChestScreen } from '@/screens/ChestScreen';
import { LeaderboardsScreen } from '@/screens/LeaderboardsScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { BossEncounterPanel } from '@/components/fight/BossEncounterPanel';
import { EndlessPanel } from '@/components/fight/EndlessPanel';
import { GearInspectSheet } from '@/components/gear/GearInspectSheet';
import { PlayerProfileSheet } from '@/components/profile/PlayerProfileSheet';
import { REGION_1_BOSSES } from '@/constants/bosses';
import { CANDIDATE, RIVAL_PROFILE, seedFor } from './engSeed';
import type { PlayerPublicProfile } from '@/lib/api/publicProfileService';

const params = new URLSearchParams(window.location.search);
const screen = params.get('screen') ?? 'home';
const noop = () => {};

type TabId = 'home' | 'gear' | 'market' | 'hunter';

const Chrome: React.FC<{ tab: TabId; children: React.ReactNode }> = ({ tab, children }) => (
  <div
    style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#0B0B10' }}
    data-testid="eng-harness-root"
  >
    <div className="relative min-h-0 flex-1">
      <ScreenWrapper hidden={false}>{children}</ScreenWrapper>
    </div>
    <BottomNav activeTab={tab} onChange={() => {}} />
  </div>
);

export const EngHarnessPage: React.FC = () => {
  seedFor(screen);

  if (screen === 'home' || screen === 'now-pulse') {
    return (
      <Chrome tab="home">
        <HomeScreen onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'world-boss') {
    // The real Home action workspace: the plan clicks the rail's
    // Boss stop, then the picker sheet's World Boss segment.
    return (
      <Chrome tab="home">
        <ActionScreenContextual onOpenBossSelect={noop} onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'boss-prep') {
    // The first Region-1 boss carries a cadence (Sand Slam), so
    // the prep renders PR-10's Counter Stance card beside the
    // action-skill card, with PR-07's preset strip above the bar.
    return (
      <Chrome tab="home">
        <BossEncounterPanel boss={REGION_1_BOSSES[0]} onChangeBoss={noop} onLeave={noop} />
      </Chrome>
    );
  }

  if (screen === 'endless') {
    return (
      <Chrome tab="home">
        <EndlessPanel onLeave={noop} />
      </Chrome>
    );
  }

  if (screen === 'gear' || screen === 'synergies-sheet') {
    return (
      <Chrome tab="gear">
        <InventoryScreen onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'trade') {
    return (
      <Chrome tab="gear">
        <InventoryScreen onNavigate={noop} />
        <GearInspectSheet
          item={CANDIDATE}
          open
          onClose={noop}
          contextLabel="Inventory Inspect"
        />
      </Chrome>
    );
  }

  if (screen === 'reveal') {
    return (
      <Chrome tab="gear">
        <ChestScreen onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'leaderboards') {
    return (
      <Chrome tab="hunter">
        <LeaderboardsScreen onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'profile') {
    return (
      <Chrome tab="hunter">
        <ProfileScreen onNavigate={noop} />
      </Chrome>
    );
  }

  if (screen === 'profile-sheet') {
    return (
      <Chrome tab="hunter">
        <ProfileScreen onNavigate={noop} />
        <PlayerProfileSheet
          open
          profile={RIVAL_PROFILE as unknown as PlayerPublicProfile}
          onClose={noop}
          onShopSimilar={noop}
        />
      </Chrome>
    );
  }

  if (screen === 'settings') {
    return (
      <Chrome tab="home">
        <SettingsScreen />
      </Chrome>
    );
  }

  return (
    <Chrome tab="home">
      <HomeScreen onNavigate={noop} />
    </Chrome>
  );
};

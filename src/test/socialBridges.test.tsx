/**
 * Engagement PR-12 — the social bridge components: the Your
 * Bracket rival card, the profile sheet's Shop This Build door,
 * and the Dashboard World Pulse milestone strip.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { YourBracketCard } from '@/components/leaderboard/YourBracketCard';
import { PlayerProfileSheet } from '@/components/profile/PlayerProfileSheet';
import { shopSimilarArchetypes } from '@/components/profile/shopSimilar';
import type { MyLeaderboardRank } from '@/lib/api/leaderboardService';
import type { PlayerPublicProfile } from '@/lib/api/publicProfileService';
import type { ShowcaseItemPayload } from '@/lib/api/verifiedOps';

vi.mock('@/lib/api/worldPulseService', () => ({
  fetchWorldPulse: vi.fn(),
  postWorldPulseSalute: vi.fn(),
}));
import { fetchWorldPulse, postWorldPulseSalute } from '@/lib/api/worldPulseService';
import { WorldPulseMilestones } from '@/components/dashboard/WorldPulseMilestones';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Your Bracket card
// ---------------------------------------------------------------------------

const rankWith = (rivals: MyLeaderboardRank['rivals_ahead']): MyLeaderboardRank => ({
  rank: 4, value: 4000, previous_value: null, trend: 0, total_players: 9, rivals_ahead: rivals,
});

describe('YourBracketCard (PR-12)', () => {
  it('renders both rivals with exact gaps and routes taps to the profile door', () => {
    const onSelect = vi.fn();
    render(
      <YourBracketCard
        metric="xp"
        myRank={rankWith([
          { rank: 2, player_id: 'p2', display_name: 'Second', score: 7000, gap: 3000 },
          { rank: 3, player_id: 'p3', display_name: 'Third', score: 7000, gap: 3000 },
        ])}
        onSelectPlayer={onSelect}
      />,
    );
    expect(screen.getByTestId('your-bracket-card')).toBeTruthy();
    expect(screen.getByText('Second')).toBeTruthy();
    expect(screen.getAllByText('+3,000 XP')).toHaveLength(2);
    fireEvent.click(screen.getByText('Third'));
    expect(onSelect).toHaveBeenCalledWith('p3');
  });

  it('renders nothing at rank 1 or without a standing', () => {
    const { container } = render(
      <YourBracketCard metric="xp" myRank={rankWith([])} onSelectPlayer={() => {}} />,
    );
    expect(container.querySelector('[data-testid="your-bracket-card"]')).toBeNull();
    const { container: c2 } = render(
      <YourBracketCard metric="xp" myRank={null} onSelectPlayer={() => {}} />,
    );
    expect(c2.querySelector('[data-testid="your-bracket-card"]')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Shop This Build — archetype fold + sheet door
// ---------------------------------------------------------------------------

const gearItem = (over: Partial<ShowcaseItemPayload> & { id: string }): ShowcaseItemPayload => ({
  item_level: 40,
  rarity: 'Legendary',
  is_locked: false,
  runtime_state: 'available',
  equipped_slot: null,
  created_at: '2026-10-05T00:00:00.000Z',
  payload: { name: 'Relic', weaponType: 'Rifle', manufacturer: 'Redline', rarity: 'Legendary' },
  ...over,
});

const profileWith = (items: ShowcaseItemPayload[]): PlayerPublicProfile => ({
  player_id: '22222222-2222-4222-8222-222222222222',
  username: 'bravo',
  display_name: null,
  level: 34,
  xp: 90210,
  net_worth: 123456,
  total_kills: 500,
  total_deaths: 25,
  kill_death_ratio: 20,
  highest_boss_tier: 6,
  total_mastery_xp: 4200,
  highest_mastery_level: 5,
  legendary_items: 2,
  total_items: 57,
  weapons_owned: 21,
  highest_item_level: 60,
  joined_at: '2026-08-14T00:00:00.000Z',
  last_active_at: '2026-11-02T00:00:00.000Z',
  showcase: {
    top_weapons: items,
    pinned_item_ids: [],
    best_endless_depth: 14,
    cache_rank_tokens: 9,
    cache_rank_total_ranks: 5,
    collections_discovered: 6,
  },
} as unknown as PlayerPublicProfile);

describe('Shop This Build (PR-12)', () => {
  it('folds distinct non-bound archetypes; bound pieces never shop', () => {
    const profile = profileWith([
      gearItem({ id: 'a' }),
      gearItem({ id: 'b' }), // same archetype — deduped
      gearItem({ id: 'c', is_locked: true, payload: { name: 'Bound', weaponType: 'Pistol', manufacturer: 'Ironwood' } }),
      gearItem({ id: 'd', payload: { name: 'Aegis', mitigation: 0.3, manufacturer: 'Ironwood' } }),
      gearItem({ id: 'e', payload: { name: 'Nameless' } }), // no manufacturer — skipped
    ]);
    expect(shopSimilarArchetypes(profile)).toEqual([
      { manufacturer: 'Redline', category: 'weapon' },
      { manufacturer: 'Ironwood', category: 'shield' },
    ]);
  });

  it('the sheet door fires the archetype intent', () => {
    const onShopSimilar = vi.fn();
    render(
      <PlayerProfileSheet
        open
        profile={profileWith([gearItem({ id: 'a' })])}
        onClose={() => {}}
        onShopSimilar={onShopSimilar}
      />,
    );
    expect(screen.getByTestId('shop-this-build')).toBeTruthy();
    fireEvent.click(screen.getByText('Shop Similar'));
    expect(onShopSimilar).toHaveBeenCalledWith({ manufacturer: 'Redline', category: 'weapon' });
  });

  it('without a Market route wired, the section never renders', () => {
    render(
      <PlayerProfileSheet open profile={profileWith([gearItem({ id: 'a' })])} onClose={() => {}} />,
    );
    expect(screen.queryByTestId('shop-this-build')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// World Pulse milestone strip
// ---------------------------------------------------------------------------

describe('WorldPulseMilestones (PR-12)', () => {
  it('renders the server feed and salutes through the service', async () => {
    vi.mocked(fetchWorldPulse).mockResolvedValue({
      verified: true,
      milestones: [{
        id: 'legendary_drop:abcd1234', kind: 'legendary_drop', hunter_name: 'Hero',
        fact: 'pulled a Legendary', detail: 'Doomcaller', occurred_at: '2026-10-28T09:00:00.000Z',
        salute_count: 1, saluted_by_me: false, is_mine: false,
      }],
      salutes_today: 0, salutes_remaining: 3, daily_cap: 3, tip_credits: 25,
    });
    vi.mocked(postWorldPulseSalute).mockResolvedValue({
      verified: true, saluted: true, credits_awarded: 25, salutes_today: 1, daily_cap: 3, idempotent_replay: false,
    });
    render(<WorldPulseMilestones />);
    await waitFor(() => expect(screen.getByTestId('world-pulse-milestones')).toBeTruthy());
    expect(screen.getByText('Hero')).toBeTruthy();
    expect(screen.getByText(/Doomcaller/)).toBeTruthy();
    fireEvent.click(screen.getByText(/Salute/));
    await waitFor(() => expect(postWorldPulseSalute).toHaveBeenCalledWith('legendary_drop:abcd1234'));
    await waitFor(() => expect(screen.getByText(/2 of 3 salutes left today/)).toBeTruthy());
  });

  it('an empty or failed feed renders nothing into the Now panel', async () => {
    vi.mocked(fetchWorldPulse).mockResolvedValue({
      verified: true, milestones: [], salutes_today: 0, salutes_remaining: 3, daily_cap: 3, tip_credits: 25,
    });
    const { container } = render(<WorldPulseMilestones />);
    await waitFor(() => expect(fetchWorldPulse).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="world-pulse-milestones"]')).toBeNull();
  });
});

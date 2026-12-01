/**
 * YourBracketCard — the "Your Bracket" rival card (Engagement
 * PR-12): the two hunters directly above the viewer on the active
 * board channel, with the exact numeric gap to close, rendered as a
 * compact Instrument-panel card above the full standings list.
 *
 * Presentation only: every value comes from the /api/leaderboard/me
 * payload's rivals_ahead (folded server-side by both read stores).
 * Tapping a rival opens their profile through the screen's own
 * openPlayer path — the same door the standings rows use.
 */
import React from 'react';
import {
  LEADERBOARD_METRIC_UNITS,
  formatLeaderboardValue,
  type LeaderboardMetric,
  type MyLeaderboardRank,
} from '@/lib/api/leaderboardService';
import { Panel, PanelLabel } from './StandingsConsoleKit';
import { AMBER, FAINT, INK, MUT, monoStyle } from './standingsConsoleTokens';

export const YourBracketCard: React.FC<{
  metric: LeaderboardMetric;
  myRank: MyLeaderboardRank | null;
  onSelectPlayer: (playerId: string) => void;
}> = ({ metric, myRank, onSelectPlayer }) => {
  const rivals = myRank?.rivals_ahead ?? [];
  if (!myRank || rivals.length === 0) return null;
  // Read defensively (the F4 lesson on this page): a missing unit
  // word degrades to no unit, never a throw.
  const unit = (LEADERBOARD_METRIC_UNITS as Record<string, string> | undefined)?.[metric] ?? '';
  return (
    <Panel testId="your-bracket-card">
      <PanelLabel label="Your Bracket" right={`YOU #${myRank.rank}`} rightColor={AMBER} />
      <div className="flex flex-col gap-1.5">
        {rivals.map((rival) => (
          <button
            key={rival.player_id}
            type="button"
            onClick={() => onSelectPlayer(rival.player_id)}
            className="flex min-h-[44px] w-full items-center gap-2.5 px-2 text-left"
            style={{ border: '1px solid rgba(163,152,134,0.25)', background: 'rgba(0,0,0,0.35)' }}
          >
            <span className="text-[11px] font-black" style={{ ...monoStyle, color: FAINT }}>
              #{rival.rank}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-bold" style={{ color: INK }}>
              {rival.display_name}
            </span>
            <span className="text-[11px] font-bold" style={{ ...monoStyle, color: MUT }}>
              {formatLeaderboardValue(metric, rival.score)}
            </span>
            <span className="text-[11px] font-black" style={{ ...monoStyle, color: AMBER }}>
              +{formatLeaderboardValue(metric, rival.gap)}{unit ? ` ${unit}` : ''}
            </span>
          </button>
        ))}
      </div>
    </Panel>
  );
};

/**
 * PR-07 — secondary board first-arrival callouts.
 *
 * Each board (Market, Repair, Shield Tech, Research, Deep
 * Delve) introduces itself exactly once with a compact one-line
 * callout on its own surface; a tap dismisses it and the seen
 * set persists, so it never prints again. Clarity only — the
 * callout never gates the board.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BoardCallout } from '@/components/common/BoardCallout';
import {
  BOARD_CALLOUTS,
  isBoardCalloutSeen,
  markBoardCalloutSeen,
} from '@/lib/boards/boardCallouts';

beforeEach(() => {
  cleanup();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe('boardCallouts — the seen set', () => {
  it('every board has a one-line callout with an icon and title', () => {
    for (const def of Object.values(BOARD_CALLOUTS)) {
      expect(def.line.length).toBeGreaterThan(10);
      expect(def.title.length).toBeGreaterThan(0);
      expect(def.icon).toBeTruthy();
    }
    expect(Object.keys(BOARD_CALLOUTS).sort()).toEqual(
      ['deep-delve', 'market', 'repair', 'research', 'shield-tech'],
    );
  });

  it('marking persists across reads; unseen boards stay unseen', () => {
    expect(isBoardCalloutSeen('market')).toBe(false);
    markBoardCalloutSeen('market');
    expect(isBoardCalloutSeen('market')).toBe(true);
    expect(isBoardCalloutSeen('repair')).toBe(false);
  });

  it('corrupt storage reads as unseen, never throws', () => {
    localStorage.setItem('cybercache.boardCalloutsSeen.v1', '{nope');
    expect(isBoardCalloutSeen('market')).toBe(false);
  });
});

describe('BoardCallout — renders once, dismisses forever', () => {
  it('shows the line on first arrival; a tap dismisses and persists', () => {
    render(<BoardCallout board="research" />);
    const callout = screen.getByTestId('board-callout-research');
    expect(callout.textContent).toContain('Research');
    expect(callout.textContent).toContain(BOARD_CALLOUTS.research.line);
    fireEvent.click(callout);
    expect(screen.queryByTestId('board-callout-research')).toBeNull();
    expect(isBoardCalloutSeen('research')).toBe(true);
  });

  it('a board already seen renders nothing on arrival', () => {
    markBoardCalloutSeen('deep-delve');
    render(<BoardCallout board="deep-delve" />);
    expect(screen.queryByTestId('board-callout-deep-delve')).toBeNull();
  });

  it('dismissing one board leaves the others fresh', () => {
    render(<BoardCallout board="market" />);
    fireEvent.click(screen.getByTestId('board-callout-market'));
    render(<BoardCallout board="repair" />);
    expect(screen.getByTestId('board-callout-repair')).toBeTruthy();
  });
});

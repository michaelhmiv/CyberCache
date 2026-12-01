/**
 * BoardCallout — the first-arrival one-liner for a secondary
 * board (PR-07; copy + seen bookkeeping in
 * src/lib/boards/boardCallouts.ts).
 *
 * Renders the board's single compact line at the top of the
 * board's own surface the first time the player arrives, and
 * nothing ever after. One tap dismisses it (the whole line is
 * the button — the board underneath is never blocked, gated,
 * or delayed by it).
 */
import React, { useState } from 'react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import {
  BOARD_CALLOUTS,
  isBoardCalloutSeen,
  markBoardCalloutSeen,
  type BoardCalloutId,
} from '@/lib/boards/boardCallouts';

export const BoardCallout: React.FC<{ board: BoardCalloutId; className?: string }> = ({
  board,
  className,
}) => {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || isBoardCalloutSeen(board)) return null;
  const def = BOARD_CALLOUTS[board];
  return (
    <button
      type="button"
      data-testid={`board-callout-${board}`}
      aria-label={`${def.title} — ${def.line} Tap to dismiss.`}
      onClick={() => {
        markBoardCalloutSeen(board);
        setDismissed(true);
      }}
      className={`bl-panel flex min-h-[44px] w-full items-center gap-2 px-2.5 py-1.5 text-left ${className ?? ''}`}
    >
      <PxIcon name={def.icon} size={15} className="shrink-0 text-amber" />
      <span className="min-w-0 flex-1 text-xs leading-snug text-text-secondary">
        <span className="font-black uppercase tracking-wider text-text-primary">{def.title} — </span>
        {def.line}
      </span>
      <PxIcon name="x" size={13} className="shrink-0 text-text-muted" />
    </button>
  );
};

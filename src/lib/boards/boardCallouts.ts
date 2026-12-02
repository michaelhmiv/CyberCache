/**
 * Board callouts (PR-07) — the first-arrival one-liners for the
 * secondary boards.
 *
 * The boards (Market, Repair, Shield Tech, Research, Deep
 * Delve) unfold as the player's progression reaches them, but
 * nothing ever said what a board IS on the first visit — the
 * player landed in a working surface and had to infer it. Each
 * board now introduces itself exactly once: a single compact
 * line in the Borderlands voice, printed at the top of the
 * board on its first arrival, dismissible with a tap, and never
 * shown again (the seen set persists across sessions, the same
 * localStorage pattern as the sales watermark).
 *
 * Clarity only: no board is gated, locked, or delayed by its
 * callout — the line rides the board's own surface and the
 * board works identically whether the line is up or down.
 */
import type { PxIconName } from '@/components/pixelArt/PxIcon';

export type BoardCalloutId = 'market' | 'repair' | 'shield-tech' | 'research' | 'deep-delve';

export interface BoardCalloutDef {
  id: BoardCalloutId;
  icon: PxIconName;
  /** The board's name, spoken first (the line's subject). */
  title: string;
  /** One line: what this board is, in the game's voice. */
  line: string;
}

export const BOARD_CALLOUTS: Record<BoardCalloutId, BoardCalloutDef> = {
  market: {
    id: 'market',
    icon: 'coin',
    title: 'The Market',
    line: "Every listing is a real hunter's gear, priced by the hunter who looted it — buy it, flip it, or list your own.",
  },
  repair: {
    id: 'repair',
    icon: 'wrench',
    title: 'Repair Bay',
    line: 'Busted gear and tired rides get posted here — hunters with the kits do the wrenching, escrow holds the pay till it\'s done.',
  },
  'shield-tech': {
    id: 'shield-tech',
    icon: 'shield',
    title: 'Shield Tech',
    line: 'Post a shield job and a tech flips it back to full charge — cores and labor sit in escrow till the flip lands.',
  },
  research: {
    id: 'research',
    icon: 'book',
    title: 'Research',
    line: 'Study pays in offline hours, thinner fees, and open doors — pick a course and let the books fight for you.',
  },
  'deep-delve': {
    id: 'deep-delve',
    icon: 'pick',
    title: 'Deep Delve',
    line: 'The rich seam: the site pays full rate only while your gear factor holds ×0.80 or better — below that it pays as Surface.',
  },
};

const SEEN_KEY = 'cybercache.boardCalloutsSeen.v1';

function readSeen(): BoardCalloutId[] {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is BoardCalloutId => typeof id === 'string' && id in BOARD_CALLOUTS);
  } catch {
    return [];
  }
}

function writeSeen(ids: BoardCalloutId[]): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
  } catch {
    // Storage unavailable: the callout simply offers itself
    // again next visit — a line repeated, never a board blocked.
  }
}

export function isBoardCalloutSeen(id: BoardCalloutId): boolean {
  return readSeen().includes(id);
}

export function markBoardCalloutSeen(id: BoardCalloutId): void {
  const seen = readSeen();
  if (!seen.includes(id)) writeSeen([...seen, id]);
}

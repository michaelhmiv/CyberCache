import { useTickFeedStore, type TickEvent } from '@/store/slices/tickSlice';
import { triggerHaptic, type HapticCue } from './haptics';

/**
 * Roam beats (PR-05): translate the tick feed's newest events
 * into haptic cues. The feed is display truth (Chef-settled), so
 * a cue here only ever garnishes an outcome that already landed.
 *
 * Throttled hard: roaming ticks land every 3 seconds and a phone
 * that buzzes on every one is a phone whose haptics get switched
 * off. Only kills and major events cue at all, at most one beat
 * per 1.5 s, and only for events newer than the subscription —
 * a hydrated backlog never replays as a buzz storm.
 */

const MIN_GAP_MS = 1500;

const TONE_CUES: Partial<Record<TickEvent['tone'], HapticCue>> = {
  kill: 'kill',
  death: 'warning',
  event_major: 'roam_tick',
};

let started = false;

export function startTickHaptics(): void {
  if (started) return;
  started = true;
  let lastFiredAt = 0;
  let newestSeenId: string | null = useTickFeedStore.getState().events[0]?.id ?? null;

  useTickFeedStore.subscribe((state) => {
    const newest = state.events[0];
    if (!newest || newest.id === newestSeenId) return;
    // Walk events newer than the last one seen (the feed prepends),
    // oldest first, and cue only the freshest cue-worthy one.
    const fresh: TickEvent[] = [];
    for (const event of state.events) {
      if (event.id === newestSeenId) break;
      fresh.push(event);
    }
    newestSeenId = newest.id;
    const cueEvent = fresh.find((event) => TONE_CUES[event.tone]);
    if (!cueEvent) return;
    const now = Date.now();
    if (now - lastFiredAt < MIN_GAP_MS) return;
    lastFiredAt = now;
    triggerHaptic(TONE_CUES[cueEvent.tone]!);
  });
}

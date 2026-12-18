import type { TimelineEvent } from './schemas';

/**
 * Returns all events within [currentMs - lookbackMs, currentMs + lookaheadMs]
 * using binary search in O(log n + k) instead of scanning every event per frame.
 * Assumes `sortedEvents` is sorted ascending by `offsetMs`.
 */
export function findEventsInWindow(
  sortedEvents: TimelineEvent[],
  currentMs: number,
  lookbackMs = 500,
  lookaheadMs = 250,
): TimelineEvent[] {
  if (sortedEvents.length === 0) return [];

  const minMs = Math.max(0, currentMs - lookbackMs);
  const maxMs = currentMs + lookaheadMs;

  let lo = 0;
  let hi = sortedEvents.length - 1;
  let startIdx = sortedEvents.length;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedEvents[mid].offsetMs >= minMs) {
      startIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  const matches: TimelineEvent[] = [];
  for (let i = startIdx; i < sortedEvents.length; i++) {
    const evt = sortedEvents[i];
    if (evt.offsetMs > maxMs) break;
    matches.push(evt);
  }
  return matches;
}

export function isFailureEvent(event: TimelineEvent): boolean {
  if (event.type === 'console') return event.level === 'error';
  if (event.type === 'network') return !event.ok || event.status >= 400 || event.status === 0;
  return false;
}

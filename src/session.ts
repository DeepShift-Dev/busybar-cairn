// The rules of a session as pure functions of its numbers: when the breaths start, what "Ready" shows, where a
// second falls in a breath, how many breaths are done and when it is over. runner.ts keeps the clock and the
// state; everything it decides about time comes from here.
import type { Pattern, Place } from "./patterns.ts";
import { cycle, placeAt } from "./patterns.ts";

/** The seconds "Ready" counts down before the breaths. */
export const READY_SECONDS = 3;
/**
 * Before its count "Ready" stands alone for at least this long, and up to a second longer, so that the breaths
 * start on a whole second of the BUSY Bar's clock and no number flashes by.
 */
export const READY_LEAD_MS = 500;
/** The second a session stands at when it starts or goes on: the lead before Ready's count. */
export const FIRST_SECOND = -READY_SECONDS - 1;

/**
 * When the breaths start, in ms on the app's clock: the lead and Ready's count from `now`, on a whole second of
 * the BUSY Bar's clock (`skew` ms ahead of the app's), where the back display's clock ticks.
 */
export function firstBreathAt(now: number, skew: number): number {
  const earliest = now + READY_LEAD_MS + READY_SECONDS * 1000 + skew;
  return Math.ceil(earliest / 1000) * 1000 - skew;
}

/** Start during "Ready" skips its count; the breaths still wait this long at least, for a whole second. */
export const SKIP_LEAD_MS = 400;

/**
 * When the breaths start after Start skipped "Ready"'s count: the next whole second of the BUSY Bar's clock at
 * least SKIP_LEAD_MS from `now`, so the back display's clock still ends with the last breath.
 */
export function skippedBreathAt(now: number, skew: number): number {
  return Math.ceil((now + SKIP_LEAD_MS + skew) / 1000) * 1000 - skew;
}

/** The number "Ready" shows at a second before the breaths: 3, 2, 1, or 0 for none. */
export function readyCount(second: number): number {
  return -second <= READY_SECONDS ? -second : 0;
}

/** Where a second (0 or more) falls in the pattern's breath. */
export function placeIn(pattern: Pattern, second: number): Place {
  return placeAt(pattern, second % cycle(pattern));
}

/** The breaths finished: those before the latest start, and the whole ones since. */
export function breathsTaken(pattern: Pattern, completed: number, second: number): number {
  return completed + (second > 0 ? Math.floor(second / cycle(pattern)) : 0);
}

/** True once the breaths left at the latest start are all taken. */
export function isOver(pattern: Pattern, planned: number, completed: number, second: number): boolean {
  return second >= (planned - completed) * cycle(pattern);
}

/** The seconds spent breathing, without "Ready" and without a breath that a pause started again. */
export function breathingSeconds(pattern: Pattern, completed: number, second: number): number {
  return completed * cycle(pattern) + Math.max(0, second);
}

/** When the session ends, in ms on the app's clock. */
export function endsAt(pattern: Pattern, planned: number, completed: number, startAt: number): number {
  return startAt + (planned - completed) * cycle(pattern) * 1000;
}

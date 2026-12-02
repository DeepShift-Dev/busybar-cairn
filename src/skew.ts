// How far the BUSY Bar's own clock is ahead of the app's.
//
// A countdown element is counted by the BUSY Bar on its own clock; the app's timers, and with them its beeps, run
// on the clock behind Date.now(). The two normally agree, but nothing makes them: when they do not, a clock on the
// display runs out seconds before or after its beeps. So the app measures the difference once, when it starts,
// and shifts what it asks the display to count to.
//
// The BUSY Bar tells its time in whole seconds, so the app asks again and again until the second changes: at that
// moment the BUSY Bar's clock stands at a whole second, and the difference is known to about the time between
// two answers.

import { createTimer } from "./timer.ts";

const ASK_EVERY_MS = 100;
/** The bar's address that busy-cli builds in (localhost on the bar itself), as the device client uses it. */
const TIME_URL = `http://${__BUSY_ADDR__}/api/time`;
/** A second has changed by then, with room to spare; the measuring gives up after this many answers. */
const MOST_ANSWERS = 16;

async function barSeconds(): Promise<number | null> {
  const res = await fetch(TIME_URL);
  if (!res.ok) return null;
  const body = (await res.json()) as { timestamp?: unknown };
  const at = typeof body.timestamp === "string" ? Date.parse(body.timestamp) : NaN;
  return Number.isFinite(at) ? Math.round(at / 1000) : null;
}

const wait = (ms: number): Promise<void> => new Promise((done) => createTimer().set(ms, done));

/**
 * The BUSY Bar's clock minus the app's, in ms; 0 when it cannot be measured. It gives up at once when
 * `cancelled` says so, so that it never keeps an app alive that is leaving.
 */
export async function measureSkew(cancelled: () => boolean): Promise<number> {
  let last = await barSeconds();
  if (last === null) return 0;
  let before = Date.now();
  for (let i = 0; i < MOST_ANSWERS; i += 1) {
    if (cancelled()) return 0;
    await wait(ASK_EVERY_MS);
    const now = await barSeconds();
    const after = Date.now();
    if (now === null) return 0;
    if (now !== last) {
      // The second changed between the last two answers: take the middle of them for that moment.
      return now * 1000 - (before + after) / 2;
    }
    last = now;
    before = after;
  }
  return 0;
}

// The tips: four short cards, one control each and what it does, that turn over by themselves. A control used while
// a card shows moves on to the next card and does nothing else, so no card is skipped and nothing happens by
// accident; a wheel turn counts once in 0.6 s, since one turn sends several steps. Back puts the tips away and stays
// in the app. They count as seen once the last card has shown or Back put them away: closed partway, they come back.
import type { Button } from "./buttons.ts";
import { createTimer } from "./timer.ts";

/** A tip card: the button it is about (pictured), the control, and what it does. */
export interface Card {
  readonly button: Button;
  readonly control: string;
  readonly effect: string;
}

export const CARDS: readonly Card[] = [
  { button: "turn", control: "Turn", effect: "pick a pattern" },
  { button: "start", control: "Press Start", effect: "then minutes" },
  { button: "start", control: "Start again", effect: "to begin" },
  { button: "back", control: "Back", effect: "stop or leave" },
];

/** How long each card stays when no control moves it on. */
export const CARD_MS = 2600;
/** A wheel turn this soon after a card came up does not move it on: the rest of one turn must not skip the next. */
export const TURN_GUARD_MS = 600;

export interface Hints {
  /** The card showing, or null. */
  readonly card: Card | null;
  /** Shows the cards from the first. */
  start(): void;
  /**
   * A control used while a card shows: the next card, or the end after the last. A turn too soon counts for
   * nothing.
   */
  step(turn: boolean): void;
  /** Puts them away: Back. */
  end(): void;
  /** Stops them without counting them seen: the app is left. */
  stop(): void;
}

/**
 * `changed` runs whenever another card (or none) should be drawn; `seen` once the cards have shown or Back put them
 * away. `now` is the clock, for the tests.
 */
export function createHints(changed: () => void, seen: () => void, now: () => number = Date.now): Hints {
  const timer = createTimer();
  let index = -1;
  let shownAt = 0;

  const finish = (): void => {
    index = -1;
    timer.clear();
    seen();
  };

  const next = (): void => {
    if (index + 1 < CARDS.length) {
      index += 1;
      shownAt = now();
      timer.set(CARD_MS, next);
    } else {
      finish();
    }
    changed();
  };

  return {
    get card() {
      return index < 0 ? null : CARDS[index];
    },
    start() {
      index = -1;
      next();
    },
    step(turn) {
      if (index < 0) return;
      if (turn && now() - shownAt < TURN_GUARD_MS) return;
      next();
    },
    end() {
      if (index < 0) return;
      finish();
      changed();
    },
    stop() {
      index = -1;
      timer.clear();
    },
  };
}

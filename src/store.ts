// What the app remembers between launches: the pattern and length last chosen, the history behind the streak and
// the totals, and whether the tips were seen. It is written when a session starts with a new choice and when one
// ends; while a session runs, only its breath count is written, once a breath (each write rewrites the BUSY Bar's
// flash, and a breath takes at least 7 s). An app closed from outside gets no word of it, so the next launch counts
// a session that was cut off as if Back had stopped it.
import { MINUTES, PATTERNS } from "./patterns.ts";

/** The saved data's key, after the app id (which kept its first name). */
const KEY = "breathe";
const HINT_KEY = "hint";
/** The session running now ("taken/planned/day"): still there at launch only when the app was closed during one. */
const OPEN_KEY = "open";

/** What the menu has chosen, as places in PATTERNS and MINUTES (saved by name and by value). */
export interface Choice {
  readonly pattern: number;
  readonly minutes: number;
}

/**
 * The sessions so far: the streak counts finished ones and those stopped at half their breaths or more, the totals
 * every session with a breath in it.
 */
export interface History {
  /** The last day a session counted for the streak, as days since 1970 in local time; 0 when none ever did. */
  readonly day: number;
  /** How many days in a row, up to that day, a session counted for the streak; and the longest such run. */
  readonly streak: number;
  readonly best: number;
  /** Sessions with at least one breath, finished or stopped early, and their breaths. */
  readonly sessions: number;
  readonly breaths: number;
}

/** Where the streak stands on a day, as the displays show it. */
export interface Standing {
  readonly streak: number;
  readonly best: number;
  readonly sessions: number;
}

export interface Saved {
  readonly choice: Choice;
  readonly history: History;
}

/** The choice on a first launch: Box, 3 minutes. */
export const FIRST_CHOICE: Choice = { pattern: 0, minutes: MINUTES.indexOf(3) };
export const NO_HISTORY: History = { day: 0, streak: 0, best: 0, sessions: 0, breaths: 0 };

export function today(): number {
  const now = new Date();
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
}

function count(value: unknown, most: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(most, Math.max(0, Math.round(n))) : 0;
}

/** Saved data read back: anything that is not what the app wrote gives the first launch's values. */
export function parseSaved(text: string | null): Saved {
  const fresh = { choice: FIRST_CHOICE, history: NO_HISTORY };
  if (text === null) return fresh;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fresh;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return fresh;
  const row = raw as Record<string, unknown>;
  const pattern = PATTERNS.findIndex((p) => p.name === row.pattern);
  const minutes = MINUTES.indexOf(Number(row.minutes));
  const streak = count(row.streak, 1e5);
  return {
    choice: {
      pattern: pattern >= 0 ? pattern : FIRST_CHOICE.pattern,
      minutes: minutes >= 0 ? minutes : FIRST_CHOICE.minutes,
    },
    history: {
      day: count(row.day, 1e7),
      streak,
      best: Math.max(streak, count(row.best, 1e5)),
      sessions: count(row.sessions, 1e7),
      breaths: count(row.breaths, 1e9),
    },
  };
}

export function formatSaved(saved: Saved): string {
  const { choice, history } = saved;
  return JSON.stringify({
    pattern: PATTERNS[choice.pattern].name,
    minutes: MINUTES[choice.minutes],
    day: history.day,
    streak: history.streak,
    best: history.best,
    sessions: history.sessions,
    breaths: history.breaths,
  });
}

export function load(): Saved {
  try {
    return parseSaved(localStorage.getItem(KEY));
  } catch {
    return parseSaved(null);
  }
}

/** Writes the saved data; false when the BUSY Bar refused it. */
export function save(saved: Saved): boolean {
  try {
    localStorage.setItem(KEY, formatSaved(saved));
    return true;
  } catch {
    return false;
  }
}

/** The streak as it stands on `day`: it lasts while the last session it counted was that day or the day before. */
export function streakOn(history: History, day: number): number {
  return history.day > 0 && day >= history.day && day - history.day <= 1 ? history.streak : 0;
}

export function standingOn(history: History, day: number): Standing {
  return { streak: streakOn(history, day), best: history.best, sessions: history.sessions };
}

/** The history with one more session for the streak, of `breaths` breaths, on `day`. */
export function recordSession(history: History, day: number, breaths: number): History {
  const streak = history.day === day ? Math.max(1, history.streak) : streakOn(history, day) + 1;
  return {
    day,
    streak,
    best: Math.max(history.best, streak),
    sessions: history.sessions + 1,
    breaths: history.breaths + breaths,
  };
}

/** The history with one more session that was stopped early: in the totals, not in the streak. */
export function recordStop(history: History, breaths: number): History {
  if (breaths <= 0) return history;
  return { ...history, sessions: history.sessions + 1, breaths: history.breaths + breaths };
}

/**
 * Whether a session stopped early on `day` counts for the streak: at half its breaths or more. A day before the last
 * one counted (the bar's date set back) never moves the streak.
 */
export function earlyCounts(history: History, day: number, taken: number, planned: number): boolean {
  return taken > 0 && planned > 0 && taken * 2 >= planned && day >= history.day;
}

/** The history with one more session stopped early on `day`: in the streak if it counts, in the totals always. */
export function recordEarly(history: History, day: number, taken: number, planned: number): History {
  return earlyCounts(history, day, taken, planned) ? recordSession(history, day, taken) : recordStop(history, taken);
}

/** A session the app was closed during: its breaths so far, how many it had, and its day. */
export interface Open {
  readonly taken: number;
  readonly planned: number;
  readonly day: number;
}

/** The note read back; a part that is missing or not a number counts as 0 (no planned breaths: no streak). */
export function parseOpen(text: string | null): Open {
  const [taken, planned, day] = (text ?? "").split("/");
  return { taken: count(taken, 1e5), planned: count(planned, 1e5), day: count(day, 1e7) };
}

/** Notes the session running now; false when the BUSY Bar refused it. */
export function saveOpen(open: Open): boolean {
  try {
    localStorage.setItem(OPEN_KEY, `${open.taken}/${open.planned}/${open.day}`);
    return true;
  } catch {
    return false;
  }
}

/** Forgets the running session's note: it has ended and is in the history. */
export function clearOpen(): void {
  try {
    localStorage.removeItem(OPEN_KEY);
  } catch {
    // Nothing to forget, or the BUSY Bar refused: at worst the next launch counts those breaths twice.
  }
}

/** The session the app was closed during, as noted; no breaths when there was none. */
export function readOpen(): Open {
  try {
    return parseOpen(localStorage.getItem(OPEN_KEY));
  } catch {
    return parseOpen(null);
  }
}

export function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) !== null;
  } catch {
    return true;
  }
}

/** Remembers that the tips were seen; false when the BUSY Bar refused it. */
export function markHintSeen(): boolean {
  try {
    localStorage.setItem(HINT_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

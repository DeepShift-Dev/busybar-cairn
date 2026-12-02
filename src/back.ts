// The back display (160x80, grey): what does not fit on the front. The pattern spelled out, the plan or the
// progress of a session, the streak, and the controls in two lines. Its right 12 px are the BUSY Bar's status bar.
import type { Summary } from "./front.ts";
import { COLOR, box, text } from "./elements.ts";
import type { Pattern } from "./patterns.ts";
import { numbers, spelled } from "./patterns.ts";
import type { Element } from "./screen.ts";
import type { Standing } from "./store.ts";

// The grid: a title row and a rule, then rows of small text, a progress bar, and two help lines at the bottom.
const LEFT = 4;
const RIGHT = 144;
const TITLE_Y = 2;
const RULE_Y = 15;
const PARTS_Y = 18;
const PLAN_Y = 29;
const STATUS_Y = 40;
const TOTAL_Y = 51;
const BAR_Y = 53;
const BAR_HEIGHT = 5;
/** The help lines' baselines: text set bottom-aligned here ends 3 px above. */
const HELP_Y = [71, 79] as const;
/** Where a value stands after its label on the status row ("Time left  02:51"). */
const VALUE_X = 54;

/**
 * The help lines of each screen, in the format all the apps share: every control that does something there,
 * named as the BUSY Bar labels its buttons. Start/Pause first, then OK, then the wheel; Back always, last.
 */
export const HELP = {
  tips: ["START: NEXT   OK: NEXT   TURN: NEXT", "BACK: END TIPS"],
  patterns: ["START: MINUTES   OK: MINUTES", "TURN: PATTERN   BACK: LEAVE"],
  minutes: ["START: GO   OK: GO", "TURN: MINUTES   BACK: PATTERNS"],
  ready: ["START: SKIP   OK: COUNT", "TURN: COUNT   BACK: STOP"],
  session: ["START: PAUSE   OK: COUNT", "TURN: COUNT   BACK: STOP"],
  paused: ["START: GO ON   OK: COUNT", "TURN: COUNT   BACK: STOP"],
  done: ["START: AGAIN   OK: PATTERNS", "TURN: PATTERNS   BACK: PATTERNS"],
} as const satisfies Record<string, readonly [string, string]>;

export type Screen = keyof typeof HELP;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function line(id: string, value: string, y: number, color: string = COLOR.white): Element {
  return text({ id, text: value, color, x: LEFT, y, back: true });
}

function help(screen: Screen): Element[] {
  return HELP[screen].map((value, i) => {
    const at = { x: LEFT, y: HELP_Y[i], align: "bottom_left" as const };
    return text({ id: `b_help${i}`, text: value, color: COLOR.dim, ...at, back: true });
  });
}

function head(p: Pattern): Element[] {
  return [
    text({ id: "b_name", text: p.name, font: "bold", x: LEFT, y: TITLE_Y, back: true }),
    text({
      id: "b_nums",
      text: numbers(p),
      font: "bold",
      color: COLOR.soft,
      x: RIGHT,
      y: TITLE_Y,
      align: "top_right",
      back: true,
    }),
    box("b_rule", LEFT, RULE_Y, RIGHT - LEFT, 1, COLOR.faint),
    line("b_parts", spelled(p), PARTS_Y, COLOR.soft),
  ];
}

/** The streak in a line: the days in a row so far, or the best there was once a streak has lapsed. */
function streakLine(s: Standing): string {
  if (s.sessions === 0) return "No sessions yet";
  // Only sessions stopped before half their breaths so far: they count in the totals but start no streak.
  if (s.best === 0) return "Half a session starts a streak";
  if (s.streak === 0) return `Best: ${plural(s.best, "day", "days")} in a row`;
  return `${plural(s.streak, "day", "days")} in a row, best ${s.best}`;
}

function sessionsLine(s: Standing): string {
  return s.sessions === 0 ? "" : `${plural(s.sessions, "session", "sessions")} in all`;
}

/**
 * Behind the two menu screens: the pattern spelled out, the streak so far and, on the minutes screen, how long the
 * session will be.
 */
export function menuBack(
  screen: "patterns" | "minutes",
  p: Pattern,
  minutes: number,
  breaths: number,
  standing: Standing,
): Element[] {
  const plan = screen === "minutes" ? `${minutes} min: ${plural(breaths, "breath", "breaths")}` : "";
  return [
    ...head(p),
    line("b_plan", plan, PLAN_Y),
    line("b_status", streakLine(standing), STATUS_Y, COLOR.soft),
    line("b_total", sessionsLine(standing), TOTAL_Y, COLOR.dim),
    ...help(screen),
  ];
}

export interface Progress {
  readonly pattern: Pattern;
  /** The breath being taken, from 1; how many the session has; and how many are done. */
  readonly breath: number;
  readonly of: number;
  readonly taken: number;
  /** When the session ends, in seconds since 1970 on the BUSY Bar's clock; 0 while it is paused. */
  readonly due: number;
  /** The seconds the session has left, shown while no clock counts them. */
  readonly left: number;
  readonly paused: boolean;
  /** True while "Ready" counts down. */
  readonly ready: boolean;
  /** Goes up whenever the clock is set anew. */
  readonly clockEpoch: number;
}

const two = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** Seconds as the display's own clocks write them: MM:SS. */
function clockText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** Behind a session: which breath this is, the time left counted by the BUSY Bar itself, and a progress bar. */
export function breathingBack(g: Progress): Element[] {
  const frame = [
    ...head(g.pattern),
    line("b_plan", `Breath ${g.breath} of ${g.of}`, PLAN_Y),
    line("b_status", "Time left", STATUS_Y, COLOR.soft),
    box("b_bar", LEFT, BAR_Y, RIGHT - LEFT, BAR_HEIGHT, COLOR.faint, true),
    ...help(g.paused ? "paused" : g.ready ? "ready" : "session"),
  ];
  const filled = Math.round(((RIGHT - LEFT - 2) * g.taken) / g.of);
  if (filled > 0) frame.push(box("b_fill", LEFT + 1, BAR_Y + 1, filled, BAR_HEIGHT - 2, COLOR.soft));
  if (g.due > 0) {
    // A clock set anew goes under the other of two ids: the BUSY Bar repaints a running one only on its own tick.
    frame.push({
      id: `b_clock${g.clockEpoch % 2}`,
      type: "countdown",
      display: "back",
      timestamp: String(g.due),
      direction: "time_left",
      show_hours: "when_non_zero",
      color: COLOR.white,
      x: VALUE_X,
      y: STATUS_Y,
      align: "top_left",
    });
  } else {
    frame.push(text({ id: "b_time", text: clockText(g.left), x: VALUE_X, y: STATUS_Y, back: true }));
  }
  return frame;
}

/** A length of breathing time in words: "57 s", "3 min". */
function took(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

/** Behind the finish: the session in a line, the days in a row, and what the buttons do now. */
export function doneBack(p: Pattern, s: Summary, seconds: number, standing: Standing): Element[] {
  const days = `${plural(standing.streak, "day", "days")} in a row, best ${standing.best}`;
  const status = s.whole ? days : s.counted ? `Half done: ${days}` : "Under half: not in the streak";
  return [
    ...head(p),
    line("b_plan", `${plural(s.breaths, "breath", "breaths")} in ${took(seconds)}`, PLAN_Y),
    line("b_status", status, STATUS_Y, COLOR.soft),
    line("b_total", sessionsLine(standing), TOTAL_Y, COLOR.dim),
    ...help("done"),
  ];
}

/** Behind the tips. */
export function hintBack(): Element[] {
  return [
    text({ id: "b_name", text: "Cairn", font: "bold", x: LEFT, y: TITLE_Y, back: true }),
    line("b_parts", "Follow the glow:", PARTS_Y, COLOR.soft),
    line("b_plan", "in as it swells,", PLAN_Y),
    line("b_status", "out as it thins.", STATUS_Y),
    ...help("tips"),
  ];
}

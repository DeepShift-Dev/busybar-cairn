// The front display (72x16): the two menu screens (the pattern, then the minutes), a session (the glow, and the part
// of the breath in a word with its seconds), the finish, and the tip cards. Control names are drawn in button blue.
import { COLOR, picture, text } from "./elements.ts";
import type { GlowState } from "./glow.ts";
import { BUTTON_BLUE, buttonLine, buttonPicture } from "./buttons.ts";
import type { Card } from "./hints.ts";
import { GLOW_PATH, glowSection } from "./glow.ts";
import type { Part, Pattern } from "./patterns.ts";
import { PART_NAMES, numbers } from "./patterns.ts";
import type { Element } from "./screen.ts";

const WIDTH = 72;
const RIGHT_X = WIDTH - 1;
const MID_X = WIDTH / 2;
/** The two lines: text set at these y values sits 1 px inside the top and bottom edges. */
const TOP_Y = -1;
const BOTTOM_Y = 17;
/** A single line in the middle of the display's height. */
const LINE_Y = 3;
/** Where the words beside a small picture begin, and the picture's place. */
const TEXT_X = 15;
const PICTURE_X = 1;
const PICTURE_Y = 1;
/** In a session the word ends here and the seconds begin a little after, so the seconds never move. */
const WORD_END_X = 37;
const SECONDS_GAP = 3;

/**
 * The pattern's seconds as the menu shows them, with their unit so they do not stand bare: "4-7-8 s". The back
 * display spells them out in words.
 */
export function patternLabel(p: Pattern): string {
  return `${numbers(p)} s`;
}

/** One part of the pattern in words, with its seconds: "Hold 7 s". */
export function stepLabel(p: Pattern, step: number): string {
  const { part, seconds } = p.steps[step % p.steps.length];
  return `${PART_NAMES[part]} ${seconds} s`;
}

/**
 * The first menu screen: the pattern's name with its seconds at the top right, and below, the pattern in words,
 * one part at a time in the session's colours (`step` is the part the app has reached: it steps through them in
 * real time). "Start" in button blue at the bottom right is the button that moves on to the minutes.
 */
export function patternsFront(p: Pattern, step: number): Element[] {
  const { part } = p.steps[step % p.steps.length];
  return [
    picture("icon", p.icon, PICTURE_X, PICTURE_Y),
    text({ id: "m_top", text: p.name, x: TEXT_X, y: TOP_Y }),
    text({ id: "m_side", text: patternLabel(p), color: COLOR.soft, x: RIGHT_X, y: TOP_Y, align: "top_right" }),
    text({
      id: "m_low",
      text: stepLabel(p, step),
      color: WORD_COLORS[part],
      x: TEXT_X,
      y: BOTTOM_Y,
      align: "bottom_left",
    }),
    text({ id: "m_go", text: "Start", color: BUTTON_BLUE, x: RIGHT_X, y: BOTTOM_Y, align: "bottom_right" }),
  ];
}

/** The second menu screen: the minutes, with the pattern's name beside them, and that Start begins. */
export function minutesFront(p: Pattern, minutes: number): Element[] {
  return [
    picture("icon", p.icon, PICTURE_X, PICTURE_Y),
    text({ id: "m_top", text: `${minutes} min`, x: TEXT_X, y: TOP_Y }),
    text({ id: "m_side", text: p.name, color: COLOR.sea, x: RIGHT_X, y: TOP_Y, align: "top_right" }),
    ...buttonLine("m_low", "Start: begin", COLOR.soft, TEXT_X, BOTTOM_Y, "bottom_left"),
  ];
}

/** The words a session shows: a part of the breath, "Ready", "Paused", or none (as the glow gathers at the end). */
export type Words = Part | "ready" | "paused" | "none";

const WORD_COLORS: Record<Exclude<Words, "none">, string> = {
  in: COLOR.sea,
  full: COLOR.pale,
  out: COLOR.blue,
  empty: COLOR.pale,
  ready: COLOR.soft,
  paused: COLOR.soft,
};

function wordFor(words: Exclude<Words, "none">): string {
  if (words === "ready") return "Ready";
  if (words === "paused") return "Paused";
  return PART_NAMES[words];
}

export interface SessionView {
  readonly glow: GlowState;
  readonly words: Words;
  /** The seconds the part, or "Ready", has left; 0 for none to show. */
  readonly left: number;
  /** The "Show seconds" setting. */
  readonly showSeconds: boolean;
  /** For a moment after the wheel is used: the breath count ("Breath 3 of 11"), in place of the words. */
  readonly peek: string;
}

/** The glow: as large as the display, playing the section of its file that the state names. */
function glow(state: GlowState): Element {
  const { name, loop } = glowSection(state);
  return { id: "glow", type: "animation", path: GLOW_PATH, loop, section: name, x: 0, y: 0, align: "top_left" };
}

/**
 * A session: the glow around the edges and, in the middle where the glow never reaches, the part of the breath
 * in a word and the seconds it has left.
 */
export function breathingFront(view: SessionView): Element[] {
  const frame = [glow(view.glow)];
  const words = view.words;
  if (words === "none") return frame;
  if (view.peek !== "") {
    frame.push(text({ id: "word", text: view.peek, color: COLOR.soft, x: MID_X, y: LINE_Y, align: "top_mid" }));
    return frame;
  }
  const word = { id: "word", text: wordFor(words), color: WORD_COLORS[words] };
  if (words === "paused") {
    frame.push(
      text({ ...word, x: MID_X, y: TOP_Y, align: "top_mid" }),
      text({ id: "go", text: "Start", color: BUTTON_BLUE, x: MID_X, y: BOTTOM_Y, align: "bottom_mid" }),
    );
  } else if (view.showSeconds) {
    frame.push(text({ ...word, x: WORD_END_X, y: LINE_Y, align: "top_right" }));
    const seconds = { id: "left", text: `${view.left} s`, x: WORD_END_X + SECONDS_GAP, y: LINE_Y };
    if (view.left > 0) frame.push(text(seconds));
  } else {
    frame.push(text({ ...word, x: MID_X, y: LINE_Y, align: "top_mid" }));
  }
  return frame;
}

/** The end of a session: only the glow, as it gathers into the finish's dot. */
export function endingFront(): Element[] {
  return [glow({ kind: "gathering" })];
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export interface Summary {
  /** Whole breaths taken. */
  readonly breaths: number;
  /** True when the session ran to its end; false when Back ended it early. */
  readonly whole: boolean;
  /** True when it counted for the streak: finished, or stopped at half its breaths or more. */
  readonly counted: boolean;
  /** Days in a row with a session that counted, this one too. */
  readonly streak: number;
}

/**
 * The quiet finish: the breaths taken and the streak. Now and then (`namesStart`) the second line says what
 * Start does here.
 */
export function doneFront(s: Summary, namesStart: boolean): Element[] {
  const room = RIGHT_X - TEXT_X;
  const top = text({ id: "d_top", text: plural(s.breaths, "breath", "breaths"), x: TEXT_X, y: TOP_Y, room });
  const icon = picture("icon", "done", PICTURE_X, PICTURE_Y);
  // "Start: again" fits without scrolling, so it can be cut into its blue control name and the rest.
  if (namesStart) {
    return [icon, top, ...buttonLine("d_low", "Start: again", COLOR.soft, TEXT_X, BOTTOM_Y, "bottom_left")];
  }
  const low = s.counted
    ? { text: `${plural(s.streak, "day", "days")} in a row`, color: COLOR.sea }
    : { text: "Stopped early", color: COLOR.dim };
  return [icon, top, text({ id: "d_low", ...low, x: TEXT_X, y: BOTTOM_Y, align: "bottom_left", room })];
}

/** A tip card: a picture of the button in the corner on the left, the control beside it, what it does below. */
export function hintFront(card: Card): Element[] {
  return [
    buttonPicture(card.button),
    ...buttonLine("h0", card.control, COLOR.white, TEXT_X, TOP_Y, "top_left"),
    ...buttonLine("h1", card.effect, COLOR.soft, TEXT_X, BOTTOM_Y, "bottom_left"),
  ];
}

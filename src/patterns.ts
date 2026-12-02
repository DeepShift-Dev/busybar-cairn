// The breathing patterns: how many seconds each part of a breath lasts, the picture each has in the menu, and
// the session lengths on offer.

/** The parts of a breath, in order: in, hold with full lungs, out, hold with empty lungs. */
export type Part = "in" | "full" | "out" | "empty";

/** Each part in a word, as the displays write it. */
export const PART_NAMES: Record<Part, string> = { in: "In", full: "Hold", out: "Out", empty: "Hold" };

export interface Step {
  readonly part: Part;
  readonly seconds: number;
}

export interface Pattern {
  readonly name: string;
  /** The parts this pattern has, in order, with their seconds. */
  readonly steps: readonly Step[];
  /** The small moving picture beside its name in the menu: an animation drawn by tools/make_art.py. */
  readonly icon: string;
}

const PART_ORDER: readonly Part[] = ["in", "full", "out", "empty"];

/** A pattern from its seconds for in, full, out and empty; a 0 leaves that part out. */
function pattern(name: string, icon: string, seconds: readonly [number, number, number, number]): Pattern {
  const steps: Step[] = [];
  PART_ORDER.forEach((part, i) => {
    if (seconds[i] > 0) steps.push({ part, seconds: seconds[i] });
  });
  return { name, steps, icon };
}

// Every length used here needs a section of that length in the glow's animation file: tools/make_art.py draws
// them, and a test checks that none is missing. "Easy" is the short one, for children and for a first try.
export const PATTERNS: readonly Pattern[] = [
  pattern("Box", "box", [4, 4, 4, 4]),
  pattern("Calm", "calm", [4, 0, 6, 0]),
  pattern("Unwind", "unwind", [4, 7, 8, 0]),
  pattern("Steady", "steady", [5, 0, 5, 0]),
  pattern("Easy", "easy", [3, 0, 4, 0]),
];

/** The session lengths the wheel picks from on the minutes screen, in minutes. */
export const MINUTES: readonly number[] = [1, 2, 3, 5, 10];

/** The seconds one whole breath of a pattern takes. */
export function cycle(p: Pattern): number {
  return p.steps.reduce((sum, step) => sum + step.seconds, 0);
}

/** A pattern as numbers: "4-7-8". */
export function numbers(p: Pattern): string {
  return p.steps.map((step) => String(step.seconds)).join("-");
}

/** A pattern in words: "In 4  Hold 7  Out 8". */
export function spelled(p: Pattern): string {
  return p.steps.map((step) => `${PART_NAMES[step.part]} ${step.seconds}`).join("  ");
}

/** How many whole breaths come nearest to this many minutes: a session always ends at the end of a breath. */
export function breathsIn(p: Pattern, minutes: number): number {
  return Math.max(1, Math.round((minutes * 60) / cycle(p)));
}

/** Where a pattern stands this many whole seconds into a breath. */
export interface Place {
  readonly step: Step;
  /** The seconds this part has left. */
  readonly left: number;
  /** True in the first second of the part. */
  readonly begins: boolean;
}

export function placeAt(p: Pattern, second: number): Place {
  let from = 0;
  for (const step of p.steps) {
    if (second < from + step.seconds) return { step, left: from + step.seconds - second, begins: second === from };
    from += step.seconds;
  }
  const first = p.steps[0];
  return { step: first, left: first.seconds, begins: true };
}

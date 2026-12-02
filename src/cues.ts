// The sound cues: which sound goes with each part of a breath, and how long each sound lasts (the lengths
// tools/make_sounds.py prints; tests/rules.test.ts checks them against the files).
import type { Part } from "./patterns.ts";

/** in: two notes going up; out: the same two going down; hold: one quiet note; done: the session is over. */
export type Sound = "in" | "out" | "hold" | "done";

export const SOUND_MS: Record<Sound, number> = { in: 880, out: 880, hold: 480, done: 1820 };

export const CUE_FOR: Record<Part, Sound> = { in: "in", full: "hold", out: "out", empty: "hold" };

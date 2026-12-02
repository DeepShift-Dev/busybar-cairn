// The app's rules, checked on Node alone (no BUSY Bar): npm test
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { HELP } from "../src/back.ts";
import { CUE_FOR, SOUND_MS } from "../src/cues.ts";
import { BUTTON_BLUE, advance } from "../src/buttons.ts";
import { breathingFront, doneFront, hintFront, minutesFront, patternLabel, patternsFront, stepLabel } from "../src/front.ts";
import type { Element } from "../src/screen.ts";
import {
  AGAIN_LEVELS,
  GATHER_MS,
  REST_LOW,
  REST_MS,
  SETTLE_LEVELS,
  SETTLE_MS,
  ease,
  glowSection,
  restLight,
  resumeLevel,
  settleLevel,
  sizeAt,
} from "../src/glow.ts";
import { CARDS } from "../src/hints.ts";
import { decode } from "../src/input.ts";
import type { Part, Pattern } from "../src/patterns.ts";
import { MINUTES, PART_NAMES, PATTERNS, breathsIn, cycle, numbers, placeAt, spelled } from "../src/patterns.ts";
import { COLOR } from "../src/elements.ts";
import {
  FIRST_SECOND,
  READY_LEAD_MS,
  READY_SECONDS,
  breathingSeconds,
  breathsTaken,
  firstBreathAt,
  isOver,
  readyCount,
} from "../src/session.ts";
import { FIRST_CHOICE, NO_HISTORY, formatSaved, parseSaved, recordSession, streakOn } from "../src/store.ts";

const named = (name: string): Pattern => {
  const found = PATTERNS.find((p) => p.name === name);
  assert.ok(found, name);
  return found;
};

/** A number or a tuple of numbers from tools/make_art.py, read from its source. */
function fromArtTool(name: string): number[] {
  const source = readFileSync(new URL("../tools/make_art.py", import.meta.url), "utf8");
  const match = new RegExp(`^${name} = \\(?([0-9., ]+)\\)?$`, "m").exec(source);
  assert.ok(match, `${name} in tools/make_art.py`);
  return match[1].split(",").filter((part) => part.trim() !== "").map(Number);
}

test("patterns: a breath's length, its numbers and its words", () => {
  assert.equal(cycle(named("Box")), 16);
  assert.equal(cycle(named("Unwind")), 19);
  assert.equal(numbers(named("Unwind")), "4-7-8");
  assert.equal(spelled(named("Unwind")), "In 4  Hold 7  Out 8");
  assert.equal(spelled(named("Calm")), "In 4  Out 6");
});

test("a session is the whole number of breaths nearest to its minutes, and at least one", () => {
  assert.equal(breathsIn(named("Box"), 1), 4);
  assert.equal(breathsIn(named("Box"), 3), 11);
  assert.equal(breathsIn(named("Unwind"), 1), 3);
  assert.equal(breathsIn(named("Unwind"), 10), 32);
  for (const p of PATTERNS) for (const m of MINUTES) assert.ok(breathsIn(p, m) >= 1);
});

test("every second of a breath falls in the right part, with the right seconds left", () => {
  const unwind = named("Unwind");
  const at = (s: number): [Part, number, boolean] => {
    const place = placeAt(unwind, s);
    return [place.step.part, place.left, place.begins];
  };
  assert.deepEqual(at(0), ["in", 4, true]);
  assert.deepEqual(at(3), ["in", 1, false]);
  assert.deepEqual(at(4), ["full", 7, true]);
  assert.deepEqual(at(10), ["full", 1, false]);
  assert.deepEqual(at(11), ["out", 8, true]);
  assert.deepEqual(at(18), ["out", 1, false]);
});

test("Ready stands alone first, then counts 3, 2, 1", () => {
  const shown = [];
  for (let s = FIRST_SECOND; s < 0; s += 1) shown.push(readyCount(s));
  assert.deepEqual(shown, [0, 3, 2, 1]);
});

test("the breaths start on a whole second of the BUSY Bar's clock, after the lead and the count", () => {
  for (const now of [1_000_000_000, 1_000_000_001, 1_000_000_499, 1_000_000_999]) {
    for (const skew of [0, 250, -3000]) {
      const start = firstBreathAt(now, skew);
      assert.equal((start + skew) % 1000, 0);
      assert.ok(start - now >= READY_LEAD_MS + READY_SECONDS * 1000);
      assert.ok(start - now < READY_LEAD_MS + (READY_SECONDS + 1) * 1000);
    }
  }
});

test("breaths taken, the end, and the time spent breathing", () => {
  const box = named("Box");
  assert.equal(breathsTaken(box, 0, FIRST_SECOND), 0);
  assert.equal(breathsTaken(box, 0, 15), 0);
  assert.equal(breathsTaken(box, 0, 16), 1);
  assert.equal(breathsTaken(box, 2, 33), 4);
  assert.equal(isOver(box, 4, 0, 63), false);
  assert.equal(isOver(box, 4, 0, 64), true);
  assert.equal(isOver(box, 4, 1, 48), true);
  // A whole session breathes exactly its breaths; "Ready" never counts.
  assert.equal(breathingSeconds(box, 0, 64), 64);
  assert.equal(breathingSeconds(box, 1, 48), 64);
  assert.equal(breathingSeconds(box, 2, FIRST_SECOND), 32);
});

test("the glow: its curve, its size through a breath, and the sections that settle and resume it", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.ok(Math.abs(ease(0.5) - 0.5) < 1e-9);
  const box = named("Box");
  assert.equal(sizeAt(placeAt(box, 0), 0), 0);
  assert.equal(sizeAt(placeAt(box, 3), 1), 1);
  assert.equal(sizeAt(placeAt(box, 5), 0.5), 1);
  assert.equal(sizeAt(placeAt(box, 8), 0), 1);
  assert.equal(sizeAt(placeAt(box, 11), 1), 0);
  assert.equal(sizeAt(placeAt(box, 13), 0.5), 0);
  assert.equal(settleLevel(0), 0);
  assert.equal(settleLevel(1), SETTLE_LEVELS);
  assert.equal(restLight(0), 1);
  assert.ok(Math.abs(restLight(REST_MS / 2) - REST_LOW) < 1e-9);
  assert.equal(resumeLevel(1), AGAIN_LEVELS);
  assert.equal(resumeLevel(REST_LOW), 1);
  assert.equal(glowSection({ kind: "breath", part: "full", seconds: 7 }).name, "full7");
  assert.equal(glowSection({ kind: "ready", resumeLevel: 0 }).name, "ready");
  assert.equal(glowSection({ kind: "ready", resumeLevel: 2 }).name, "again2");
  assert.deepEqual(glowSection({ kind: "resting" }), { name: "rest", loop: true });
});

test("every length a pattern uses has its section drawn in tools/make_art.py", () => {
  const drawn: Record<Part, number[]> = {
    in: fromArtTool("IN_SECONDS"),
    out: fromArtTool("OUT_SECONDS"),
    full: fromArtTool("FULL_SECONDS"),
    empty: fromArtTool("EMPTY_SECONDS"),
  };
  for (const p of PATTERNS) {
    for (const step of p.steps) {
      assert.ok(drawn[step.part].includes(step.seconds), `${p.name}: ${step.part}${step.seconds}`);
    }
  }
});

test("the app's copy of the glow's numbers matches tools/make_art.py", () => {
  const frameMs = 1000 / fromArtTool("FPS")[0];
  assert.equal(fromArtTool("SETTLE_LEVELS")[0], SETTLE_LEVELS);
  assert.equal(fromArtTool("AGAIN_LEVELS")[0], AGAIN_LEVELS);
  assert.equal(fromArtTool("REST_LOW")[0], REST_LOW);
  assert.equal(fromArtTool("REST_FRAMES")[0] * frameMs, REST_MS);
  assert.equal(fromArtTool("FPS")[0] * frameMs, SETTLE_MS);
  // The finish shows only once the outline has gathered into its dot.
  assert.ok(GATHER_MS >= fromArtTool("GATHER_FRAMES")[0] * frameMs);
});

test("each sound lasts as long as the app thinks it does", () => {
  for (const [sound, ms] of Object.entries(SOUND_MS)) {
    // 16-bit samples, one channel, 44100 a second (tools/make_sounds.py).
    const bytes = statSync(new URL(`../src/sounds/${sound}.snd`, import.meta.url)).size;
    assert.ok(Math.abs((bytes / 2 / 44100) * 1000 - ms) < 20, sound);
  }
  assert.equal(CUE_FOR.in, "in");
  assert.equal(CUE_FOR.full, CUE_FOR.empty);
});

test("the streak lasts from one day to the next, and starts again after a gap", () => {
  let h = recordSession(NO_HISTORY, 100, 10);
  assert.equal(h.streak, 1);
  h = recordSession(h, 100, 5);
  assert.deepEqual([h.streak, h.sessions, h.breaths], [1, 2, 15]);
  h = recordSession(h, 101, 4);
  assert.equal(h.streak, 2);
  assert.equal(streakOn(h, 102), 2);
  assert.equal(streakOn(h, 103), 0);
  h = recordSession(h, 104, 4);
  assert.deepEqual([h.streak, h.best], [1, 2]);
  // A clock set back does not carry the streak.
  assert.equal(streakOn(h, 90), 0);
  assert.equal(streakOn(NO_HISTORY, 100), 0);
});

test("saved data: written and read back, and anything unexpected gives a fresh start", () => {
  const saved = { choice: { pattern: 2, minutes: 4 }, history: recordSession(NO_HISTORY, 200, 9) };
  assert.deepEqual(parseSaved(formatSaved(saved)), saved);
  const fresh = { choice: FIRST_CHOICE, history: NO_HISTORY };
  for (const text of [null, "", "not json", "[1,2,3]", "null", "42"]) assert.deepEqual(parseSaved(text), fresh);
  const odd = parseSaved(JSON.stringify({ pattern: "Gone", minutes: 7, streak: -3, best: "x", sessions: 1e12 }));
  assert.deepEqual(odd.choice, FIRST_CHOICE);
  assert.equal(odd.history.streak, 0);
  assert.equal(odd.history.sessions, 1e7);
});

test("during a session the wheel's count takes the place of the words", () => {
  const view = { glow: { kind: "resting" } as const, words: "in" as const, left: 3, showSeconds: true };
  const texts = (peek: string): string[] =>
    breathingFront({ ...view, peek }).flatMap((e) => ("text" in e && typeof e.text === "string" ? [e.text] : []));
  assert.deepEqual(texts(""), ["In", "3 s"]);
  assert.deepEqual(texts("Breath 2 of 11"), ["Breath 2 of 11"]);
});

/** How wide a text comes out in a BUSY Bar font, from the font's own advances in busy-lib. */
function widthIn(font: string, value: string): number {
  const path = `node_modules/@busy-app/busy-lib/dist/Utils/font/maps/${font}.json`;
  const map = JSON.parse(readFileSync(path, "utf8")).fonts[font];
  const advance = (code: number): number => {
    let last = map.firstCode;
    for (let i = 0; i < map.runs.length; i += 5) {
      const first = last + map.runs[i];
      last = first + map.runs[i + 1];
      if (code >= first && code <= last) return map.runs[i + 2];
    }
    return map.fallback[0];
  };
  let sum = 0;
  for (const letter of value) sum += advance(letter.charCodeAt(0));
  return value === "" ? 0 : sum - 1;
}

test("every tip card's two lines fit the 56 px beside its button picture (x 15 to 70)", () => {
  for (const card of CARDS) {
    for (const line of [card.control, card.effect]) {
      assert.ok(widthIn("small", line) <= 56, `${line} ${widthIn("small", line)}`);
    }
  }
});

test("the back display's help lines fit between its margin and the status bar", () => {
  for (const lines of Object.values(HELP)) for (const line of lines) assert.ok(widthIn("small", line) <= 140, line);
});

test("every help line is in the shared format: Start first, then OK, the wheel, holds, and Back always last", () => {
  const order = ["START", "OK", "TURN", "HOLD", "BACK"];
  for (const [screen, lines] of Object.entries(HELP)) {
    const pairs = lines.flatMap((line) => line.split("   "));
    for (const pair of pairs) assert.match(pair, /^[A-Z]+: [A-Z][A-Z ]*[A-Z]$/, `${screen}: "${pair}"`);
    const controls = pairs.map((pair) => order.indexOf(pair.split(":")[0].split(" ")[0]));
    assert.ok(!controls.includes(-1), screen);
    assert.deepEqual(controls, [...controls].sort((a, b) => a - b), `${screen}: in order`);
    assert.ok(lines[1].includes("BACK: "), `${screen}: Back is named`);
  }
});

test("the longest breath count fits in the middle of the front, clear of the glow's bright part", () => {
  let most = 0;
  for (const p of PATTERNS) for (const m of MINUTES) most = Math.max(most, breathsIn(p, m));
  // More than 10 px from the ends, even the fullest glow is under a quarter of its light (tools/make_art.py).
  assert.ok(widthIn("small", `Breath ${most} of ${most}`) <= 72 - 2 * 10, String(most));
});

test("a control: the wheel turns either way; a button counts once, on a short or a held press", () => {
  assert.deepEqual(decode({ key: "encoder", action: "clockwise" }), { kind: "turn", delta: 1 });
  assert.deepEqual(decode({ key: "encoder", action: "counterclockwise" }), { kind: "turn", delta: -1 });
  for (const action of ["short", "long"]) {
    assert.deepEqual(decode({ key: "ok", action }), { kind: "ok" });
    assert.deepEqual(decode({ key: "start", action }), { kind: "start" });
    assert.deepEqual(decode({ key: "back", action }), { kind: "back" });
  }
  for (const action of ["press", "release", "repeat"]) assert.equal(decode({ key: "start", action }), null);
});

test("the menu gives a pattern's numbers their unit, so they never stand bare", () => {
  assert.equal(patternLabel(named("Unwind")), "4-7-8 s");
  assert.equal(patternLabel(named("Box")), "4-4-4-4 s");
});

test("the button words' width table matches the bar's small font", () => {
  for (let code = 32; code <= 126; code++) {
    const letter = String.fromCharCode(code);
    assert.equal(advance(letter) - 1, widthIn("small", letter), `"${letter}"`);
  }
});

/** The text parts of a frame on one line (ids `id`, `id_1`...), left to right. */
const partsOf = (frame: Element[], id: string) =>
  frame
    .filter((e) => e.type === "text" && (e.id === id || e.id.startsWith(`${id}_`)))
    .map((e) => e as Element & { text: string; color: string; x: number })
    .sort((a, b) => a.x - b.x);

/** A line drawn by buttonLine: control names in blue, the rest in `color`, the parts end to end, and its width. */
function checkLine(frame: Element[], id: string, value: string, color: string, room: number): void {
  const parts = partsOf(frame, id);
  assert.equal(parts.map((p) => p.text).join("").replace(/ /g, ""), value.replace(/ /g, ""), `"${value}"`);
  for (const part of parts) {
    const control = /^(Hold Start|Hold OK|Start\/Pause|Start|OK|Back|Turn)$/.test(part.text);
    assert.equal(part.color, control ? BUTTON_BLUE : color, `"${part.text}" in "${value}"`);
  }
  for (const part of parts) assert.equal(part.x, parts[0].x + advance(value.slice(0, value.indexOf(part.text))), `"${part.text}"`);
  assert.ok(widthIn("small", value) <= room, `"${value}" is ${widthIn("small", value)} px`);
}

test("tip cards, the minutes screen and the finish name their controls in button blue", () => {
  for (const card of CARDS) {
    const frame = hintFront(card);
    checkLine(frame, "h0", card.control, "#FFFFFFFF", 56);
    checkLine(frame, "h1", card.effect, "#FFFFFFB0", 56);
    assert.ok(partsOf(frame, "h0").some((p) => p.color === BUTTON_BLUE), card.control);
  }
  checkLine(minutesFront(PATTERNS[0], 10), "m_low", "Start: begin", "#FFFFFFB0", 56);
  for (const p of PATTERNS) {
    const go = patternsFront(p, 0).find((e) => e.id === "m_go") as Element & { text: string; color: string };
    assert.equal(go.text, "Start");
    assert.equal(go.color, BUTTON_BLUE);
  }
  checkLine(doneFront({ breaths: 3, whole: true, counted: true, streak: 1 }, true), "d_low", "Start: again", "#FFFFFFB0", 56);
});

test("the patterns screen spells each part in words, in the session's colours, clear of what stands beside it", () => {
  const colors: Record<string, string> = { In: COLOR.sea, Hold: COLOR.pale, Out: COLOR.blue };
  for (const p of PATTERNS) {
    // The name ends at least 4 px before its seconds at the top right.
    assert.ok(15 + widthIn("small", p.name) + 4 <= 72 - widthIn("small", patternLabel(p)), p.name);
    p.steps.forEach((s, i) => {
      const low = patternsFront(p, i).find((e) => e.id === "m_low") as Element & { text: string; color: string };
      assert.equal(low.text, stepLabel(p, i));
      assert.equal(low.text, `${PART_NAMES[s.part]} ${s.seconds} s`);
      assert.equal(low.color, colors[PART_NAMES[s.part]], low.text);
      // Each part's words end at least 4 px before "Start" at the bottom right.
      assert.ok(15 + widthIn("small", low.text) + 4 <= 72 - widthIn("small", "Start"), low.text);
    });
    // The parts go round: after the last comes the first again.
    assert.equal(stepLabel(p, p.steps.length), stepLabel(p, 0));
  }
});

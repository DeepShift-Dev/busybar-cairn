// Cairn: guided breathing for a short reset at the desk. Pick a pattern, then a length, press Start, and follow
// a glow around the display's edges that swells as you breathe in and thins as you breathe out.
//
//   patterns   wheel: pattern     Start or OK: on to the minutes                       Back: leave
//              (the pattern's parts step through in words, in real time)
//   minutes    wheel: minutes     Start or OK: begin                                   Back: patterns
//   session    wheel or OK: the breath count     Start: pause, go on (in Ready: skip) Back: stop
//   finish     wheel or OK: patterns             Start: again                         Back: patterns
//
// A held press counts as a press (input.ts). The finish goes back to the menu after two minutes untouched.
//
// This file only wires the parts together: what each control does, what to save, and when to draw. A running
// session is runner.ts; its rules are session.ts and glow.ts; the screens are front.ts and back.ts.
import { device } from "@shared/device";
import manifest from "./appmeta/manifest.json";
import { breathingBack, doneBack, hintBack, menuBack } from "./back.ts";
import { createSettings } from "./config.ts";
import type { Summary } from "./front.ts";
import { breathingFront, doneFront, endingFront, hintFront, minutesFront, patternsFront } from "./front.ts";
import { GATHER_MS } from "./glow.ts";
import { TURN_GUARD_MS, createHints } from "./hints.ts";
import type { Intent } from "./input.ts";
import { decode } from "./input.ts";
import type { Pattern } from "./patterns.ts";
import { MINUTES, PATTERNS, breathsIn } from "./patterns.ts";
import type { Outcome } from "./runner.ts";
import { createRunner } from "./runner.ts";
import { createScreen } from "./screen.ts";
import { measureSkew } from "./skew.ts";
import { createPlayer } from "./sound.ts";
import type { Choice, History } from "./store.ts";
import {
  clearOpen,
  earlyCounts,
  hintSeen,
  load,
  markHintSeen,
  readOpen,
  recordEarly,
  recordSession,
  save,
  saveOpen,
  standingOn,
  streakOn,
  today,
} from "./store.ts";
import { createTimer } from "./timer.ts";

const APP = manifest.id;

/** On the finish, the second line takes turns between the streak and what Start does, this often. */
const DONE_LINE_MS = 4000;
/** The finish goes back to the patterns when it has been left alone this long. */
const DONE_IDLE_MS = 2 * 60 * 1000;

type Mode = "patterns" | "minutes" | "session" | "ending" | "done";

function main(): void {
  const report = (err: unknown): void =>
    console.error(`${APP}: ${err instanceof Error ? err.message : String(err)}`);

  const screen = createScreen(APP, device, report);
  const settings = createSettings(report, settingsRead);
  const player = createPlayer(APP, () => settings.current.sounds, report);
  const endTimer = createTimer();
  const doneTimer = createTimer();
  const idleTimer = createTimer();
  const stepTimer = createTimer();

  const saved = load();
  let choice: Choice = saved.choice;
  /** The choice as last written to storage: it is written again only when it changes. */
  let savedChoice: Choice = choice;
  let history: History = saved.history;
  /** Until then, a turn of the wheel does nothing: the rest of the turn that left the finish for the patterns. */
  let turnsFrom = 0;
  /** True once any control was used: tips set to Always wait for the settings, and must not cut in later. */
  let touched = false;
  let mode: Mode = "patterns";
  /** The latest measurement of the gap between the two clocks: it applies from the next session. */
  let measuredSkew = 0;
  let summary: Summary = { breaths: 0, whole: false, counted: false, streak: 0 };
  /** How many breaths the session running now has: noted with each breath, for a session cut off from outside. */
  let planned = 0;
  /** The seconds the last session spent breathing. */
  let breathingTime = 0;
  /** On the patterns screen: the part of the pattern its words have reached. */
  let step = 0;
  /** On the finish: true while the second line says what Start does. */
  let namingStart = false;
  let stopped = false;

  const pattern = (): Pattern => PATTERNS[choice.pattern];
  const minutes = (): number => MINUTES[choice.minutes];

  function draw(): void {
    if (stopped) return;
    const card = hints.card;
    if (card !== null) {
      screen.show([...hintFront(card), ...hintBack()]);
      return;
    }
    const standing = standingOn(history, today());
    switch (mode) {
      case "patterns":
        screen.show([
          ...patternsFront(pattern(), step),
          ...menuBack("patterns", pattern(), minutes(), breathsIn(pattern(), minutes()), standing),
        ]);
        break;
      case "minutes":
        screen.show([
          ...minutesFront(pattern(), minutes()),
          ...menuBack("minutes", pattern(), minutes(), breathsIn(pattern(), minutes()), standing),
        ]);
        break;
      case "session":
        screen.show([
          ...breathingFront(runner.view(settings.current.seconds)),
          ...breathingBack(runner.progress()),
        ]);
        break;
      case "ending":
        screen.show([...endingFront(), ...doneBack(runner.pattern, summary, breathingTime, standing)]);
        break;
      case "done":
        screen.show([
          ...doneFront(summary, namingStart),
          ...doneBack(runner.pattern, summary, breathingTime, standing),
        ]);
        break;
    }
  }

  const hints = createHints(draw, () => {
    if (!markHintSeen()) report(new Error("could not save that the tips were seen"));
  });
  const runner = createRunner({ draw, play: player.play, stopSound: player.stop, breathed, finished });

  function persist(): void {
    if (save({ choice, history })) savedChoice = choice;
    else report(new Error("could not save"));
  }

  /** After each answer from the settings: a changed one shows at once; tips set to Always start on the patterns. */
  function settingsRead(first: boolean, changed: boolean): void {
    if (first && settings.current.tipsAlways && !touched && hints.card === null && mode === "patterns") {
      hints.start();
      return;
    }
    if (changed) draw();
  }

  function begin(): void {
    stepTimer.clear();
    endTimer.clear();
    doneTimer.clear();
    idleTimer.clear();
    // The finish's sound may still be playing when Start begins the session again.
    player.stop();
    if (choice !== savedChoice) persist();
    mode = "session";
    planned = breathsIn(pattern(), minutes());
    runner.start(pattern(), planned, measuredSkew);
  }

  /** Each breath is noted at once, so a session cut off from outside (another app, a BUSY session) still counts. */
  function breathed(taken: number): void {
    if (!saveOpen({ taken, planned, day: today() })) report(new Error("could not save the breath count"));
  }

  /** The last breath is taken: save the day, then let the outline gather into the finish's dot. */
  function finished(outcome: Outcome): void {
    history = recordSession(history, today(), outcome.breaths);
    persist();
    clearOpen();
    player.play("done");
    summary = { breaths: outcome.breaths, whole: true, counted: true, streak: streakOn(history, today()) };
    breathingTime = outcome.seconds;
    mode = "ending";
    draw();
    endTimer.set(GATHER_MS, showDone);
  }

  /**
   * Back during a session: the finish shows what was done, or the minutes screen when no breath was. The
   * breaths go into the totals, and into the streak once half the session's breaths or more were taken.
   */
  function stopEarly(): void {
    const outcome = runner.stop();
    player.stop();
    if (outcome.breaths === 0) {
      clearOpen();
      menu("minutes");
      return;
    }
    const day = today();
    const counted = earlyCounts(history, day, outcome.breaths, outcome.planned);
    history = recordEarly(history, day, outcome.breaths, outcome.planned);
    persist();
    clearOpen();
    summary = { breaths: outcome.breaths, whole: false, counted, streak: streakOn(history, day) };
    breathingTime = outcome.seconds;
    showDone();
  }

  function showDone(): void {
    endTimer.clear();
    mode = "done";
    namingStart = false;
    draw();
    doneTimer.set(DONE_LINE_MS, turnDoneLine);
    idleTimer.set(DONE_IDLE_MS, () => menu("patterns"));
  }

  function turnDoneLine(): void {
    namingStart = !namingStart;
    draw();
    doneTimer.set(DONE_LINE_MS, turnDoneLine);
  }

  function menu(to: "patterns" | "minutes"): void {
    endTimer.clear();
    doneTimer.clear();
    idleTimer.clear();
    player.stop();
    mode = to;
    if (to === "patterns") stepFromStart();
    else stepTimer.clear();
    draw();
  }

  /** The patterns screen spells the pattern out one part at a time, each for as long as it lasts, from "In". */
  function stepFromStart(): void {
    step = 0;
    nextStep();
  }

  function nextStep(): void {
    stepTimer.clear();
    stepTimer.set(pattern().steps[step].seconds * 1000, () => {
      if (stopped || mode !== "patterns") return;
      step = (step + 1) % pattern().steps.length;
      draw();
      nextStep();
    });
  }

  /** The wheel picks the pattern; both lists go round, so a turn always shows something new. */
  function turnPattern(delta: number): void {
    if (Date.now() < turnsFrom) return;
    choice = { pattern: (choice.pattern + delta + PATTERNS.length) % PATTERNS.length, minutes: choice.minutes };
    stepFromStart();
    draw();
  }

  /** On the minutes screen the wheel picks the length, and after the longest the shortest again. */
  function turnMinutes(delta: number): void {
    choice = { pattern: choice.pattern, minutes: (choice.minutes + delta + MINUTES.length) % MINUTES.length };
    draw();
  }

  function quit(): void {
    stopped = true;
    runner.stop();
    endTimer.clear();
    doneTimer.clear();
    idleTimer.clear();
    stepTimer.clear();
    hints.stop();
    settings.unwatch();
    player.stop();
    screen.close();
    // Not from inside the handler: with nothing else left, the unbind ends the app while this still runs.
    setTimeout(unbind, 0);
  }

  function act(intent: Intent): void {
    switch (mode) {
      case "patterns":
        if (intent.kind === "turn") turnPattern(intent.delta);
        else if (intent.kind === "back") quit();
        else menu("minutes");
        break;
      case "minutes":
        if (intent.kind === "turn") turnMinutes(intent.delta);
        else if (intent.kind === "back") menu("patterns");
        else begin();
        break;
      case "session":
        if (intent.kind === "start") {
          if (runner.paused) runner.resume();
          else if (runner.ready) runner.skipReady();
          else runner.pause();
        } else if (intent.kind === "back") {
          stopEarly();
        } else {
          runner.showCount();
        }
        break;
      case "ending":
        // Any control skips the rest of the ending; Back goes on to the patterns.
        if (intent.kind === "back") menu("patterns");
        else showDone();
        break;
      case "done":
        if (intent.kind === "start") {
          begin();
        } else {
          // The first turn only goes to the patterns; the pattern changes from the next turn on.
          if (intent.kind === "turn") turnsFrom = Date.now() + TURN_GUARD_MS;
          menu("patterns");
        }
        break;
    }
  }

  const unbind = listen("input", (event) => {
    if (stopped) return;
    const intent = decode(event);
    if (intent === null) return;
    touched = true;
    // Firmware 1.3.1 clears the app's elements on a short Back: start from a clean display.
    if (intent.kind === "back") screen.reset();
    if (hints.card !== null) {
      // A control moves the tips on one card and does nothing else; Back puts them away.
      if (intent.kind === "back") hints.end();
      else hints.step(intent.kind === "turn");
      return;
    }
    act(intent);
  });

  // A session the app was closed during counts as if Back had stopped it, on the day of its last breath.
  const cutOff = readOpen();
  if (cutOff.taken > 0) {
    history = recordEarly(history, cutOff.day, cutOff.taken, cutOff.planned);
    persist();
    clearOpen();
  }
  if (!hintSeen()) hints.start();
  stepFromStart();
  draw();
  settings.watch();
  void measureSkew(() => stopped)
    .then((measured) => {
      measuredSkew = measured;
    })
    .catch(report);
}

main();

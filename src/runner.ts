// Runs a session: its whole-second clock, the sound at the start of each part, pause and resume, and the breath
// count the wheel shows. What it decides about time comes from session.ts and glow.ts; the shell draws what
// view() and progress() describe.
import type { Progress } from "./back.ts";
import type { Sound } from "./cues.ts";
import { CUE_FOR } from "./cues.ts";
import type { SessionView } from "./front.ts";
import type { GlowState } from "./glow.ts";
import { SETTLE_MS, resumeLevel, restLight, settleLevel, sizeAt } from "./glow.ts";
import type { Pattern } from "./patterns.ts";
import { PATTERNS, cycle } from "./patterns.ts";
import {
  FIRST_SECOND,
  breathingSeconds,
  breathsTaken,
  endsAt,
  firstBreathAt,
  isOver,
  placeIn,
  readyCount,
  skippedBreathAt,
} from "./session.ts";
import { createTimer } from "./timer.ts";

/** How long the breath count shows after the wheel is used. */
const PEEK_MS = 1800;

/** How a session went: the breaths taken and planned, the seconds spent breathing, and whether it ran to its end. */
export interface Outcome {
  readonly breaths: number;
  readonly planned: number;
  readonly seconds: number;
  readonly whole: boolean;
}

/** What the runner needs from the shell. */
export interface RunnerHooks {
  draw(): void;
  play(sound: Sound): void;
  stopSound(): void;
  /** Another breath is taken: `taken` in all this session. */
  breathed(taken: number): void;
  /** The last breath is taken. */
  finished(outcome: Outcome): void;
}

export interface Runner {
  start(pattern: Pattern, planned: number, skew: number): void;
  pause(): void;
  /** Goes on after a pause, with "Ready" first. */
  resume(): void;
  /** Cuts "Ready"'s count short: the breaths start on the next whole second. */
  skipReady(): void;
  /** For a moment, the breath count in place of the words. */
  showCount(): void;
  /** Ends the session early; also safe when none runs. */
  stop(): Outcome;
  readonly paused: boolean;
  /** True while "Ready" shows, before the breaths start or go on. */
  readonly ready: boolean;
  readonly pattern: Pattern;
  view(showSeconds: boolean): SessionView;
  progress(): Progress;
}

interface Run {
  readonly pattern: Pattern;
  readonly planned: number;
  /** The breaths finished before the latest start: a pause starts the interrupted breath again. */
  completed: number;
  /** When the breaths start, or go on, in ms on the app's clock. */
  startAt: number;
  /** The whole second the session stands at, counted from `startAt`: below 0 while "Ready" shows. */
  second: number;
  /** "Ready" after a pause: the again section it plays (glow.ts); 0 on the first start. */
  resumeLevel: number;
  /** While paused: the settle section playing, 0 once the outline rests; and when its slow pulse began. */
  settleLevel: number;
  restSince: number;
  /** The BUSY Bar's clock minus the app's, in ms, fixed for the session. */
  readonly skew: number;
}

function newRun(pattern: Pattern, planned: number, skew: number): Run {
  return {
    pattern,
    planned,
    completed: 0,
    startAt: 0,
    second: FIRST_SECOND,
    resumeLevel: 0,
    settleLevel: 0,
    restSince: 0,
    skew,
  };
}

export function createRunner(hooks: RunnerHooks): Runner {
  const beat = createTimer();
  const settleTimer = createTimer();
  const peekTimer = createTimer();
  /** Until the first start, an empty run that is never drawn. */
  let run = newRun(PATTERNS[0], 1, 0);
  let paused = false;
  let peeking = false;
  /** Goes up whenever the back display's clock is set anew. */
  let clockEpoch = 0;
  /** The breaths last told to the shell, so each is told once. */
  let told = 0;

  const taken = (): number => breathsTaken(run.pattern, run.completed, run.second);

  function stopTimers(): void {
    beat.clear();
    settleTimer.clear();
    peekTimer.clear();
    peeking = false;
  }

  /** The session stands at whole second `at`: shows it, sounds a part that begins, and waits for the next. */
  function step(at: number): void {
    run.second = at;
    if (isOver(run.pattern, run.planned, run.completed, at)) {
      stopTimers();
      const seconds = breathingSeconds(run.pattern, run.completed, at);
      hooks.finished({ breaths: run.planned, planned: run.planned, seconds, whole: true });
      return;
    }
    hooks.draw();
    if (taken() > told) {
      told = taken();
      hooks.breathed(told);
    }
    if (at >= 0) {
      const place = placeIn(run.pattern, at);
      if (place.begins) hooks.play(CUE_FOR[place.step.part]);
    }
    beat.set(Math.max(1, run.startAt + (at + 1) * 1000 - Date.now()), () => step(at + 1));
  }

  /** Starts the breaths, or starts them again after a pause, with "Ready" first. */
  function go(level: number): void {
    settleTimer.clear();
    paused = false;
    run.resumeLevel = level;
    run.settleLevel = 0;
    run.restSince = 0;
    run.startAt = firstBreathAt(Date.now(), run.skew);
    clockEpoch += 1;
    step(FIRST_SECOND);
  }

  function glow(): GlowState {
    if (paused) return run.settleLevel > 0 ? { kind: "settling", level: run.settleLevel } : { kind: "resting" };
    if (run.second < 0) return { kind: "ready", resumeLevel: run.resumeLevel };
    const { step: part } = placeIn(run.pattern, run.second);
    return { kind: "breath", part: part.part, seconds: part.seconds };
  }

  return {
    start(pattern, planned, skew) {
      stopTimers();
      run = newRun(pattern, planned, skew);
      told = 0;
      go(0);
    },

    pause() {
      // The glow settles in a second from the size it has now to the outline, then rests.
      const now = Date.now();
      const fraction = Math.min(1, Math.max(0, (now - run.startAt) / 1000 - run.second));
      const size = run.second < 0 ? 0 : sizeAt(placeIn(run.pattern, run.second), fraction);
      beat.clear();
      hooks.stopSound();
      run.completed = Math.min(run.planned, taken());
      run.second = FIRST_SECOND;
      run.settleLevel = settleLevel(size);
      run.restSince = run.settleLevel > 0 ? 0 : now;
      paused = true;
      hooks.draw();
      if (run.settleLevel > 0) {
        settleTimer.set(SETTLE_MS, () => {
          run.settleLevel = 0;
          run.restSince = Date.now();
          hooks.draw();
        });
      }
    },

    resume() {
      // "Ready" comes up to full light from however bright the resting outline is now.
      go(resumeLevel(run.restSince > 0 ? restLight(Date.now() - run.restSince) : 1));
    },

    skipReady() {
      // At the count's last second the breaths start within a second anyway.
      if (paused || run.second >= -1) return;
      run.startAt = skippedBreathAt(Date.now(), run.skew);
      clockEpoch += 1;
      beat.clear();
      step(-1);
    },

    showCount() {
      peeking = true;
      hooks.draw();
      peekTimer.set(PEEK_MS, () => {
        peeking = false;
        hooks.draw();
      });
    },

    stop() {
      const seconds = breathingSeconds(run.pattern, run.completed, run.second);
      const outcome = { breaths: taken(), planned: run.planned, seconds, whole: false };
      stopTimers();
      paused = false;
      return outcome;
    },

    get paused() {
      return paused;
    },

    get ready() {
      return !paused && run.second < 0;
    },

    get pattern() {
      return run.pattern;
    },

    view(showSeconds) {
      const count = `Breath ${Math.min(run.planned, taken() + 1)} of ${run.planned}`;
      const shown = { glow: glow(), showSeconds, peek: peeking ? count : "" };
      if (paused) return { ...shown, words: "paused", left: 0 };
      if (run.second < 0) return { ...shown, words: "ready", left: readyCount(run.second) };
      const place = placeIn(run.pattern, run.second);
      return { ...shown, words: place.step.part, left: place.left };
    },

    progress() {
      const done = taken();
      const end = endsAt(run.pattern, run.planned, run.completed, run.startAt);
      return {
        pattern: run.pattern,
        breath: Math.min(run.planned, done + 1),
        of: run.planned,
        taken: done,
        due: paused ? 0 : Math.round((end + run.skew) / 1000),
        left: (run.planned - run.completed) * cycle(run.pattern),
        paused,
        ready: !paused && run.second < 0,
        clockEpoch,
      };
    },
  };
}

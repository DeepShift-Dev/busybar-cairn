// The app's settings. They are read when the app starts and again every few seconds on every screen, so a change
// made in the BUSY Bar's web page or its Setup screen shows within five seconds, without a restart.
import { loadValues } from "@shared/settings";
import { createTimer } from "./timer.ts";

export interface Config {
  /** A soft sound as each part of a breath begins, for breathing with closed eyes. */
  readonly sounds: boolean;
  /** Whether the seconds a part has left are shown beside its name. */
  readonly seconds: boolean;
  /** "Show tips": true for Always (at every launch), false for Once (the first launch only). */
  readonly tipsAlways: boolean;
}

/** Until the settings are read, and whenever they cannot be: tips Once, so they never show by mistake. */
export const DEFAULTS: Config = { sounds: true, seconds: true, tipsAlways: false };

/** How often the settings are read. */
const READ_EVERY_MS = 4500;

/** The settings from the values the BUSY Bar answers with: anything unexpected gives the default. */
export function parseConfig(values: Record<string, unknown>): Config {
  return { sounds: values.sounds !== false, seconds: values.seconds !== false, tipsAlways: values.tips === "always" };
}

export interface Settings {
  /** The settings as last read; the defaults until then. */
  readonly current: Config;
  /** Reads the settings now and every few seconds after. */
  watch(): void;
  unwatch(): void;
}

/** `read` runs after each answer from the BUSY Bar: `first` on the first one, `changed` when a value is new. */
export function createSettings(
  report: (err: unknown) => void,
  read: (first: boolean, changed: boolean) => void,
): Settings {
  const timer = createTimer();
  let current = DEFAULTS;
  let watching = false;
  let answered = false;

  const ask = (): void => {
    void loadValues()
      .then((values) => {
        if (values === null || !watching) return;
        const loaded = parseConfig(values);
        const changed = JSON.stringify(loaded) !== JSON.stringify(current);
        const first = !answered;
        answered = true;
        current = loaded;
        read(first, changed);
      })
      .catch(report)
      .finally(() => {
        // The next read waits for this one's answer, so a slow answer never overlaps the next request.
        if (watching) timer.set(READ_EVERY_MS, ask);
      });
  };

  return {
    get current() {
      return current;
    },
    watch() {
      if (watching) return;
      watching = true;
      ask();
    },
    unwatch() {
      watching = false;
      timer.clear();
    },
  };
}

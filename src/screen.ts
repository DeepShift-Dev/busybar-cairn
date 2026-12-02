// The app's one way to the displays. It keeps a single request in flight, sends only the elements that changed,
// and takes away the ones a new frame no longer has.
//
// A screen changes in one draw request: the new and changed elements, and every element the new frame no longer
// has, moved off the display under its own id. The bar applies a request at once, so the old screen and the new one
// never show together. The moved elements are then cleared, which shows nothing.
//
// A refused request never stops the app. Firmware 1.5.1 answers 409 to an app's clears, and to its draws as well,
// while a BUSY or custom timer is running or paused (the timer then holds the displays). A refused clear leaves the
// old elements off the display, where they show nothing, and their ids are cleared again every few seconds until the
// bar lets them go; a refused draw keeps the newest frame and sends it again, whole, every few seconds until the bar
// takes it. Refusals are expected, so they are not reported as errors.
import type { DisplayClearParams, DisplayDrawParams } from "@busy-app/busy-lib";
import { createTimer } from "./timer.ts";

export type Element = NonNullable<DisplayDrawParams["elements"]>[number];

/** The two calls the screen makes: shared/device.ts on the bar, a stand-in in the tests. */
export interface DisplayClient {
  DisplayDraw(params: DisplayDrawParams): Promise<unknown>;
  DisplayClear(params: DisplayClearParams): Promise<unknown>;
}

export interface Timing {
  /** After a failed draw, the first wait before trying again, and the longest. */
  readonly retryFirstMs: number;
  readonly retryMaxMs: number;
  /** While the bar refuses to clear elements moved off the display, how often it is asked again. */
  readonly clearAgainMs: number;
  /** While the bar refuses to draw, how often the newest frame is sent again. */
  readonly refusedMs: number;
}

const TIMING: Timing = { retryFirstMs: 500, retryMaxMs: 8000, clearAgainMs: 3000, refusedMs: 3000 };

/** Whether the bar refused a request because a timer of higher priority holds the displays. */
export function refused(err: unknown): boolean {
  if (err === null || typeof err !== "object") return false;
  const { status, message } = err as { status?: unknown; message?: unknown };
  return status === 409 || (typeof message === "string" && /low priority/i.test(message));
}

/** The BUSY Bar's middle priority: an app draws at it unless it means to take the display from another one. */
const DRAW_PRIORITY = 50;
/** Where an element that is going away is moved, in the same request as the new screen: off every display. */
export const OFF_X = -1000;
/** The most elements in one draw request: big requests run a small app out of memory. */
export const MAX_PER_REQUEST = 20;

/** The element as last sent, moved off the display (it keeps its type: the bar refuses to change it). */
function movedOff(json: string): Element {
  return { ...(JSON.parse(json) as Element), x: OFF_X } as Element;
}

export interface Screen {
  /** Shows this frame. Frames asked for while one is being sent are skipped, except the newest. */
  show(frame: Element[]): void;
  /**
   * The displays may have lost the app's elements (firmware 1.3.1 clears them on a short Back): the next frame is
   * sent whole, and everything it no longer has is moved off and cleared, so nothing is cleared first.
   */
  reset(): void;
  /** Stops sending. */
  close(): void;
}

export function createScreen(
  app: string,
  client: DisplayClient,
  report: (err: unknown) => void,
  timing: Timing = TIMING,
): Screen {
  /** What the displays show, as far as the app knows: element id to the JSON last sent. */
  let shown = new Map<string, string>();
  let wanted: Element[] | null = null;
  let busy = false;
  let closed = false;
  /** True after a failed draw: the displays are in an unknown state, so the next frame clears them first. */
  let clearFirst = false;
  /** True when the next frame goes whole, every element drawn again (after a short Back). */
  let resend = false;
  /** Elements moved off the display whose clear the bar refused: their ids are cleared again later. */
  const offscreen = new Set<string>();
  /** The wait before trying again after a failed draw. */
  let pause = 0;
  /** From a failed draw until one goes through: a run of the same failure is reported once. */
  let failing = false;
  const retry = createTimer();
  const clearAgain = createTimer();

  /** Clears these ids; those the bar refuses wait off the display for the next try. Anything else is reported. */
  async function clearIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    try {
      await client.DisplayClear({ application_name: app, element_ids: ids });
      for (const id of ids) offscreen.delete(id);
    } catch (err) {
      if (refused(err)) {
        for (const id of ids) offscreen.add(id);
      } else {
        report(err);
      }
    }
    if (offscreen.size > 0 && !clearAgain.pending) clearAgain.set(timing.clearAgainMs, clearLeftovers);
  }

  /** Asks again for the clear of the elements waiting off the display, between frames. */
  async function clearLeftovers(): Promise<void> {
    if (closed || offscreen.size === 0) return;
    if (busy) {
      clearAgain.set(timing.clearAgainMs, clearLeftovers);
      return;
    }
    busy = true;
    try {
      await client.DisplayClear({ application_name: app, element_ids: [...offscreen] });
      offscreen.clear();
    } catch (err) {
      // Refused: try again later. Anything else (gone already, say): forget them, they are off the display.
      if (!refused(err)) offscreen.clear();
    }
    busy = false;
    if (offscreen.size > 0) clearAgain.set(timing.clearAgainMs, clearLeftovers);
    void pump();
  }

  async function send(frame: Element[]): Promise<void> {
    if (clearFirst) {
      try {
        await client.DisplayClear({ application_name: app });
        offscreen.clear();
      } catch (err) {
        if (!refused(err)) report(err);
      }
      // The displays are unknown: draw everything again, over whatever is there.
      shown = new Map();
      clearFirst = false;
    }
    const whole = resend;
    resend = false;
    const next = new Map<string, string>();
    const changed: Element[] = [];
    for (const element of frame) {
      const json = JSON.stringify(element);
      next.set(element.id, json);
      if (whole || shown.get(element.id) !== json) changed.push(element);
      // Wanted again: drawn in place, so no longer waiting to be cleared.
      offscreen.delete(element.id);
    }
    const gone: string[] = [];
    const away: Element[] = [];
    shown.forEach((json, id) => {
      if (next.has(id)) return;
      gone.push(id);
      away.push(movedOff(json));
    });
    // The old elements leave in the first request with as many new ones as fit; the rest follow at once.
    const queue = [...away, ...changed];
    for (let at = 0; at < queue.length; at += MAX_PER_REQUEST) {
      const elements = queue.slice(at, at + MAX_PER_REQUEST);
      await client.DisplayDraw({ application_name: app, priority: DRAW_PRIORITY, elements });
    }
    shown = next;
    await clearIds(gone);
  }

  async function pump(): Promise<void> {
    if (busy || retry.pending) return;
    busy = true;
    while (wanted !== null && !closed) {
      const frame = wanted;
      wanted = null;
      try {
        await send(frame);
        pause = 0;
        failing = false;
      } catch (err) {
        // A draw failed and the displays are in an unknown state: the newest frame goes again, whole, after a clear.
        clearFirst = true;
        if (wanted === null) wanted = frame;
        if (refused(err)) {
          // A timer holds the displays: ask again every few seconds, quietly.
          retry.set(timing.refusedMs, () => void pump());
        } else {
          // Anything else: say it once, and wait longer each time it fails again.
          if (!failing) report(err);
          failing = true;
          pause = Math.min(timing.retryMaxMs, pause === 0 ? timing.retryFirstMs : pause * 2);
          retry.set(pause, () => void pump());
        }
        break;
      }
    }
    busy = false;
  }

  return {
    show(frame: Element[]): void {
      wanted = frame;
      void pump();
    },
    reset(): void {
      resend = true;
    },
    close(): void {
      closed = true;
      retry.clear();
      clearAgain.clear();
    },
  };
}

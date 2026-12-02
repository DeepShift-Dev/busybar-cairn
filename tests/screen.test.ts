// The screen helper (src/screen.ts) against a stand-in for the bar. Firmware 1.5.1 refuses an app's clears and draws
// (409) while a BUSY or custom timer runs or is paused: the app must go on, say nothing about the expected refusal,
// and show its newest frame, whole and tidy, once the bar lets it. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PER_REQUEST, OFF_X, createScreen, refused, type DisplayClient, type Element } from "../src/screen.ts";

const TIMING = { retryFirstMs: 5, retryMaxMs: 20, clearAgainMs: 30, refusedMs: 15 };
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const text = (id: string, words: string): Element => ({ id, type: "text", text: words, x: 1, y: 1, font: "small", color: "#FFFFFFFF" });
/** What busy-lib throws for a 409: an Error carrying the status. */
const conflict = (): Error => Object.assign(new Error("Display is used by an application with higher priority"), { status: 409 });
const shownText = (bar: ReturnType<typeof fakeBar>, id: string): string | undefined => {
  const e = bar.elements.get(id);
  return e !== undefined && e.type === "text" ? e.text : undefined;
};

/** A bar that keeps its elements by id. While `clearsRefused` it answers 409 to every clear; while `drawsRefused`, to every draw. */
function fakeBar() {
  const elements = new Map<string, Element>();
  const calls: string[] = [];
  const bar = {
    clearsRefused: false,
    drawsRefused: false,
    elements,
    calls,
    client: {
      async DisplayDraw(params) {
        calls.push(`draw ${(params.elements ?? []).map((e) => e.id).join(",")}`);
        if (bar.drawsRefused) throw conflict();
        for (const e of params.elements ?? []) elements.set(e.id, e);
      },
      async DisplayClear(params) {
        calls.push(`clear ${params.element_ids?.join(",") ?? "all"}`);
        if (bar.clearsRefused) throw conflict();
        if (params.element_ids === undefined) elements.clear();
        else for (const id of params.element_ids) elements.delete(id);
      },
    } satisfies DisplayClient,
  };
  return bar;
}

test("a 409 counts as a refusal, other failures do not", () => {
  assert.equal(refused(conflict()), true);
  assert.equal(refused(Object.assign(new Error("HTTP 500"), { status: 500 })), false);
  assert.equal(refused("409"), false);
});

test("a refused clear does not stop the drawing, and the leftovers go once the bar allows it", async (t) => {
  const bar = fakeBar();
  const errors: unknown[] = [];
  const screen = createScreen("app", bar.client, (err) => errors.push(err), TIMING);
  t.after(() => screen.close());

  screen.show([text("hint", "Turn wheel"), text("back", "help")]);
  await wait(5);
  assert.deepEqual([...bar.elements.keys()].sort(), ["back", "hint"]);

  // A timer starts: the next frame drops the hint, whose clear is refused.
  bar.clearsRefused = true;
  screen.show([text("word", "In"), text("back", "help")]);
  await wait(5);
  assert.equal(shownText(bar, "word"), "In", "the new frame is drawn");

  screen.show([text("word", "Out"), text("back", "help")]);
  await wait(40);
  assert.equal(shownText(bar, "word"), "Out");
  assert.ok(bar.elements.has("hint"), "the leftover stays while the bar refuses");
  assert.equal(bar.elements.get("hint")?.x, OFF_X, "but off the display, moved there with the new frame");
  assert.equal(errors.length, 0, "the expected refusal is not reported");

  // The timer ends: with no new frame, the next try clears everything and draws the newest frame whole.
  bar.clearsRefused = false;
  await wait(50);
  assert.deepEqual([...bar.elements.keys()].sort(), ["back", "word"]);
  assert.equal(shownText(bar, "word"), "Out");
});

test("refused draws keep the newest frame and send it whole once the bar takes it", async (t) => {
  const bar = fakeBar();
  const errors: unknown[] = [];
  const screen = createScreen("app", bar.client, (err) => errors.push(err), TIMING);
  t.after(() => screen.close());

  screen.show([text("word", "In"), text("left", "4 s")]);
  await wait(5);

  // A timer holds the displays: draws and clears are refused, and new frames keep coming.
  bar.drawsRefused = true;
  bar.clearsRefused = true;
  screen.show([text("word", "Out"), text("left", "6 s")]);
  await wait(5);
  screen.show([text("word", "Hold"), text("left", "4 s")]);
  await wait(40);
  assert.equal(shownText(bar, "word"), "In", "nothing new reaches the bar while it refuses");
  const tries = bar.calls.filter((c) => c.startsWith("draw")).length;
  assert.ok(tries >= 3, `it keeps asking (${tries} draws)`);
  assert.equal(errors.length, 0, "the expected refusal is not reported");

  // The timer ends: the newest frame arrives whole, after a clear.
  bar.drawsRefused = false;
  bar.clearsRefused = false;
  await wait(30);
  assert.equal(shownText(bar, "word"), "Hold");
  assert.equal(shownText(bar, "left"), "4 s");
  assert.equal(errors.length, 0);
});

test("any other failure is reported once, and the frame is sent again", async (t) => {
  const bar = fakeBar();
  const errors: unknown[] = [];
  let failures = 2;
  const client: DisplayClient = {
    async DisplayDraw(params) {
      if (failures > 0) {
        failures -= 1;
        throw Object.assign(new Error("HTTP 500"), { status: 500 });
      }
      await bar.client.DisplayDraw(params);
    },
    DisplayClear: bar.client.DisplayClear,
  };
  const screen = createScreen("app", client, (err) => errors.push(err), TIMING);
  t.after(() => screen.close());
  screen.show([text("word", "In")]);
  await wait(40);
  assert.equal(shownText(bar, "word"), "In");
  assert.equal(errors.length, 1);
});

test("after a reset with clears refused, the whole frame is still drawn", async (t) => {
  const bar = fakeBar();
  const screen = createScreen("app", bar.client, () => {}, TIMING);
  t.after(() => screen.close());
  screen.show([text("word", "In")]);
  await wait(5);
  // Firmware 1.3.1 empties the display on a short Back; here the bar also refuses to clear.
  bar.elements.clear();
  bar.clearsRefused = true;
  screen.reset();
  screen.show([text("word", "In"), text("left", "4 s")]);
  await wait(5);
  assert.deepEqual([...bar.elements.keys()].sort(), ["left", "word"]);
});

test("after a short Back the whole frame is drawn again with no clear first, and the old screen moved off", async (t) => {
  const bar = fakeBar();
  const screen = createScreen("app", bar.client, () => {}, TIMING);
  t.after(() => screen.close());
  screen.show([text("word", "In"), text("go", "Start")]);
  await wait(5);
  bar.calls.length = 0;
  screen.reset();
  screen.show([text("word", "In"), text("menu", "Box")]);
  await wait(5);
  assert.deepEqual(bar.calls, ["draw go,word,menu", "clear go"]);
  assert.deepEqual([...bar.elements.keys()].sort(), ["menu", "word"]);
});

test("with nothing refused, only changed elements are sent and gone ones cleared by id", async (t) => {
  const bar = fakeBar();
  const screen = createScreen("app", bar.client, () => {}, TIMING);
  t.after(() => screen.close());
  screen.show([text("a", "1"), text("b", "2")]);
  await wait(5);
  screen.show([text("a", "1"), text("c", "3")]);
  await wait(5);
  // b leaves the display in the same request as c arrives, then its id is cleared.
  assert.deepEqual(bar.calls, ["draw a,b", "draw b,c", "clear b"]);
});

test("a screen swap is one request: every gone element moved off, as it was, before any clear", async (t) => {
  const bar = fakeBar();
  const sent: Element[][] = [];
  const client: DisplayClient = {
    async DisplayDraw(params) {
      sent.push(params.elements ?? []);
      await bar.client.DisplayDraw(params);
    },
    DisplayClear: bar.client.DisplayClear,
  };
  const screen = createScreen("app", client, () => {}, TIMING);
  t.after(() => screen.close());
  const picture: Element = { id: "pic", type: "xpmbitmap", data: "! XPM2", x: 3, y: 4, align: "top_left" };
  screen.show([text("tip", "Press OK"), picture]);
  await wait(5);
  bar.calls.length = 0;
  sent.length = 0;
  screen.show([text("menu", "Box")]);
  await wait(5);
  assert.deepEqual(bar.calls, ["draw tip,pic,menu", "clear tip,pic"]);
  const [tip, pic] = sent[0];
  assert.deepEqual(tip, { ...text("tip", "Press OK"), x: OFF_X });
  assert.deepEqual(pic, { ...picture, x: OFF_X }, "a picture keeps its type");
});

test("a swap bigger than one request sends the gone elements first, then the rest of the new frame", async (t) => {
  const bar = fakeBar();
  const screen = createScreen("app", bar.client, () => {}, TIMING);
  t.after(() => screen.close());
  const many = (prefix: string, n: number): Element[] => Array.from({ length: n }, (_, i) => text(`${prefix}${i}`, "x"));
  screen.show(many("old", 8));
  await wait(5);
  bar.calls.length = 0;
  screen.show(many("new", 16));
  await wait(5);
  const draws = bar.calls.filter((c) => c.startsWith("draw")).map((c) => c.slice(5).split(","));
  assert.equal(draws.length, 2);
  assert.ok(draws.every((ids) => ids.length <= MAX_PER_REQUEST));
  assert.deepEqual(draws[0].slice(0, 8), many("old", 8).map((e) => e.id), "the old screen goes in the first request");
  assert.equal(bar.calls.at(-1), `clear ${many("old", 8).map((e) => e.id).join(",")}`);
});

test("a refused clear keeps the old elements off the display and clears them by id later, never all at once", async (t) => {
  const bar = fakeBar();
  const screen = createScreen("app", bar.client, () => {}, TIMING);
  t.after(() => screen.close());
  screen.show([text("glow", "anim"), text("tip", "Press OK")]);
  await wait(5);
  bar.clearsRefused = true;
  screen.show([text("glow", "anim"), text("menu", "Box")]);
  await wait(5);
  assert.equal(bar.elements.get("tip")?.x, OFF_X);
  bar.clearsRefused = false;
  bar.calls.length = 0;
  await wait(45);
  assert.ok(!bar.elements.has("tip"), "the leftover is cleared");
  assert.ok(!bar.calls.includes("clear all"), "with no clear of everything");
  assert.ok(!bar.calls.some((c) => c.startsWith("draw") && c.includes("glow")), "and the glow is not drawn again");
});

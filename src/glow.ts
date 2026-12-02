// The glow around the display's edges: the one animation file the breath is drawn in (tools/make_art.py), the
// sections it holds, and the arithmetic the app needs to pick one. The numbers here must agree with the tool's;
// tests/rules.test.ts checks that they do.
import type { Part, Place } from "./patterns.ts";

export const GLOW_PATH = "animations/edges.anim";

/** A pause settles the glow from the nearest eighth of its full size: sections settle1 to settle8. */
export const SETTLE_LEVELS = 8;
/** How long a settle section takes. */
export const SETTLE_MS = 1000;
/** While paused, the outline's light pulses slowly from REST_LOW to full and back, once every REST_MS. */
export const REST_LOW = 0.44;
export const REST_MS = 4000;
/** "Ready" after a pause brings the light up from the nearest of five steps of that pulse: again1 to again5. */
export const AGAIN_LEVELS = 5;
/** How long the outline takes to gather into the finish's dot, and a little more, before the finish shows. */
export const GATHER_MS = 1300;

/** What the glow is doing, and so which section of the file plays. */
export type GlowState =
  | { readonly kind: "breath"; readonly part: Part; readonly seconds: number }
  | { readonly kind: "ready"; readonly resumeLevel: number }
  | { readonly kind: "settling"; readonly level: number }
  | { readonly kind: "resting" }
  | { readonly kind: "gathering" };

/** The section that draws a state, and whether it goes round. */
export function glowSection(state: GlowState): { name: string; loop: boolean } {
  switch (state.kind) {
    case "breath":
      return { name: `${state.part}${state.seconds}`, loop: false };
    case "ready":
      return { name: state.resumeLevel > 0 ? `again${state.resumeLevel}` : "ready", loop: false };
    case "settling":
      return { name: `settle${state.level}`, loop: false };
    case "resting":
      return { name: "rest", loop: true };
    case "gathering":
      return { name: "gather", loop: false };
  }
}

/** Slow, fast, slow: how the glow grows and shrinks. */
export function ease(u: number): number {
  return (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;
}

/**
 * How large the glow is, from 0 (the outline) to 1 (full), at a place in a breath and `fraction` of a second
 * past it.
 */
export function sizeAt(place: Place, fraction: number): number {
  const { part, seconds } = place.step;
  const u = (seconds - place.left + fraction) / seconds;
  if (part === "in") return ease(u);
  if (part === "out") return 1 - ease(u);
  return part === "full" ? 1 : 0;
}

/** The settle section for a glow of this size; 0 when it is already the outline. */
export function settleLevel(size: number): number {
  return Math.round(Math.min(1, Math.max(0, size)) * SETTLE_LEVELS);
}

/** The resting outline's light `sinceMs` after its pulse began (it begins at full light). */
export function restLight(sinceMs: number): number {
  const u = (sinceMs % REST_MS) / REST_MS;
  return REST_LOW + (1 - REST_LOW) * (0.5 + 0.5 * Math.cos(2 * Math.PI * u));
}

/** The "again" section that comes up to full light from this resting light. */
export function resumeLevel(light: number): number {
  const step = (light - REST_LOW) / (1 - REST_LOW);
  return 1 + Math.round(Math.min(1, Math.max(0, step)) * (AGAIN_LEVELS - 1));
}

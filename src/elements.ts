// The palette and the few kinds of element the app draws, built in one place so both displays use them alike.
import type { Element } from "./screen.ts";

/** A few colours, each with one meaning. The glow's own colours are drawn into its animation file. */
export const COLOR = {
  white: "#FFFFFFFF",
  soft: "#FFFFFFB0",
  dim: "#FFFFFF70",
  faint: "#FFFFFF38",
  /** Breathing in, and things done: the glow's sea green. */
  sea: "#48E8C0FF",
  /** Breathing out: the glow's blue. */
  blue: "#6CA4FFFF",
  /** Holding. */
  pale: "#C4CCFFFF",
} as const;

export type Font = "tiny" | "small" | "bold";
export type Align = "top_left" | "top_mid" | "top_right" | "bottom_left" | "bottom_mid" | "bottom_right";

export interface TextSpec {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly align?: Align;
  readonly font?: Font;
  readonly color?: string;
  /** On the back display instead of the front. */
  readonly back?: boolean;
  /** The width it may take: a longer text scrolls by itself. */
  readonly room?: number;
}

/** Scrolling, when a text is wider than its room: slow, with pauses to read it. */
const SCROLL = { scroll_rate: 900, scroll_start_delay: 900, scroll_repeat_delay: 1500 } as const;

export function text(spec: TextSpec): Element {
  const base = {
    id: spec.id,
    type: "text" as const,
    text: spec.text,
    font: spec.font ?? "small",
    color: spec.color ?? COLOR.white,
    x: spec.x,
    y: spec.y,
    align: spec.align ?? "top_left",
  };
  if (spec.back) return { ...base, display: "back" };
  // On the front, text stands above the glow.
  if (spec.room === undefined) return { ...base, z_index: 1 };
  return { ...base, z_index: 1, width: spec.room, ...SCROLL };
}

/** A small moving picture from the app's animations, going round. */
export function picture(id: string, name: string, x: number, y: number): Element {
  const path = `animations/${name}.anim`;
  return { id, type: "animation", path, loop: true, section: "default", x, y, align: "top_left" };
}

/** A solid rectangle on the back display; with `outline`, only its border. */
export function box(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  outline = false,
): Element {
  return {
    id,
    type: "rectangle",
    display: "back",
    x,
    y,
    width,
    height,
    fill: outline ? "none" : "solid",
    fill_colors: [color],
    border_width: outline ? 1 : 0,
    border_color: color,
    align: "top_left",
  };
}

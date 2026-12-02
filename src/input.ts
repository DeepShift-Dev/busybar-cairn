// What a control is, in the app's terms: a turn of the wheel, or a press of OK, Start or Back. Pure, so it can be
// tested away from the bar.

export type Intent =
  | { readonly kind: "turn"; readonly delta: 1 | -1 }
  | { readonly kind: "ok" }
  | { readonly kind: "start" }
  | { readonly kind: "back" };

/** The part of a BUSY Bar input event the app reads. */
export interface InputEvent {
  readonly key: "encoder" | "ok" | "start" | "back";
  readonly action: string;
}

/**
 * A button sends press, then short or long (held past 0.3 s), then repeats while held, then release. Cairn has no
 * hold of its own, so short and long both count as one use of the button: a slow press is never lost, and a hold
 * still acts only once.
 */
export function decode(event: InputEvent): Intent | null {
  if (event.key === "encoder") return { kind: "turn", delta: event.action === "clockwise" ? 1 : -1 };
  if (event.action !== "short" && event.action !== "long") return null;
  switch (event.key) {
    case "ok":
      return { kind: "ok" };
    case "start":
      return { kind: "start" };
    case "back":
      return { kind: "back" };
  }
}

#!/usr/bin/env python3
"""
Draws Cairn's animations: every .anim under src/animations.

    python3 tools/make_art.py [--sheets <folder>]

Everything is drawn by this code. The frames are packed with the BUSY Bar firmware's own encoder
(scripts/seq2anim.py of github.com/busy-app/busybar-firmware), so the script needs those scripts and Pillow:

    BUSY_FIRMWARE_SCRIPTS=<path to busybar-firmware/scripts> python3 tools/make_art.py

--sheets also writes enlarged pictures of the frames, to look at without a BUSY Bar.

Why animation files: the firmware plays a .anim by itself, 25 frames a second, while the app only names the file
and the part of it to play. A breath drawn from the app's JavaScript would manage three or four frames a second.

How a breath is timed. The breath is a glow around the display's edges: one file with a named section per phase and
length: "in4" is a four-second breath in, "out6" a six-second breath out, "full7" a seven-second hold with full
lungs, and so on. The app starts the section when the phase starts. Two things the firmware does shape the
files:

- An animation that has played to its end does not take a new section. So every section that is played once ends
  with PAD frames of its last picture: it is still "playing" when the app asks for the next one, even if the app is
  a little late.
- A section starts on the picture the one before it ended on, so nothing jumps where they meet.
"""

import json
import math
import os
import sys
import tempfile
import types
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
APP = HERE.parent
ENCODER = Path(os.environ.get("BUSY_FIRMWARE_SCRIPTS", APP.parent / ".tools/firmware-encoder/scripts"))
OUT = APP / "src/animations"

FPS = 25
# The frames of its last picture that every play-once section ends with: two seconds of grace for the app.
PAD = 50
# The settle sections (one per eighth of the glow's full size) and the gathering at the end, in frames.
SETTLE_LEVELS = 8
GATHER_FRAMES = 30
# The dot of the finish screen's picture, in display pixels: the picture (icon_done) stands at x 1, y 1, and its
# dot is centred at (6, 7) inside it, radius 1.7.
FINISH_DOT = (7.0, 8.0, 1.7)
# The resting outline's slow pulse: its light, from REST_LOW to 1, over REST_FRAMES. The app reckons the same
# (src/glow.ts, restLight) to know how bright the outline is when the breaths start again, and picks the nearest of
# AGAIN_LEVELS sections that come up to full light from there.
REST_FRAMES = 100
REST_LOW = 0.44
AGAIN_LEVELS = 5


def rest_light(frame):
    return REST_LOW + (1 - REST_LOW) * (0.5 + 0.5 * math.cos(2 * math.pi * frame / REST_FRAMES))


def rest_light_step(level):
    """The resting light that "again<level>" starts from: level 1 is the dimmest, AGAIN_LEVELS full light."""
    return REST_LOW + (1 - REST_LOW) * (level - 1) / (AGAIN_LEVELS - 1)
# "Ready" stands for up to four and a half seconds while its section brings the outline up in a second and a half.
READY_PAD = 100

# The display.
SCREEN_W, SCREEN_H = 72, 16

# The breath's two colors: a quiet blue when the lungs are empty, sea green when they are full.
SMALL = (0.20, 0.42, 1.00)
LARGE = (0.22, 0.92, 0.74)
WHITE = (1.0, 1.0, 1.0)


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def ease(u):
    """Slow, fast, slow: how a breath moves."""
    return (1 - math.cos(math.pi * clamp(u))) / 2


def smooth(u):
    u = clamp(u)
    return u * u * (3 - 2 * u)


def comes_and_goes(u, edge=0.12):
    """0 at both ends of a hold, 1 in between: a light that fades in, travels, and fades out."""
    return smooth(u / edge) * smooth((1 - u) / edge)


class Canvas:
    """A frame as light: red, green and blue from 0 to 1 for every pixel, added up and then written as a picture."""

    def __init__(self, width, height):
        self.width, self.height = width, height
        self.px = [[0.0, 0.0, 0.0] for _ in range(width * height)]

    def add(self, x, y, color, amount=1.0):
        if 0 <= x < self.width and 0 <= y < self.height and amount > 0:
            p = self.px[y * self.width + x]
            for i in range(3):
                p[i] += color[i] * amount

    def put(self, x, y, color, amount=1.0):
        """Covers what is there by `amount`."""
        if 0 <= x < self.width and 0 <= y < self.height and amount > 0:
            p = self.px[y * self.width + x]
            for i in range(3):
                p[i] = p[i] * (1 - amount) + color[i] * amount

    def image(self):
        im = Image.new("RGBA", (self.width, self.height), (0, 0, 0, 0))
        for i, p in enumerate(self.px):
            # Steps of four keep the files small, and are finer than the eye sees on the display.
            r, g, b = (min(252, int(round(clamp(c) * 63)) * 4) for c in p)
            if r + g + b >= 12:
                im.putpixel((i % self.width, i // self.width), (r, g, b, 255))
        return im


def glow_at(c, x0, y0, radius, color, strength):
    """A soft point of light around (x0, y0)."""
    for y in range(int(y0 - radius) - 1, int(y0 + radius) + 2):
        for x in range(int(x0 - radius) - 1, int(x0 + radius) + 2):
            near = clamp(1 - math.hypot(x + 0.5 - x0, y + 0.5 - y0) / radius)
            c.add(x, y, color, near * near * strength)


# ---------------------------------------------------------------- the edges
#
# The whole display breathes: a glow that hugs its edges. With empty lungs it is a thin outline; as the breath
# comes in the glow swells inward from both ends and thickens along the top and bottom, and it thins again as the
# breath goes out. The word and the seconds stand in the middle, where the glow never reaches.


class Edges:
    width, height = SCREEN_W, SCREEN_H
    # How far in the glow reaches from the two ends, and from the top and bottom, with empty and with full lungs.
    SIDE = (1.6, 20.0)
    FLAT = (0.9, 3.2)

    def reaches(self, size):
        side = self.SIDE[0] + (self.SIDE[1] - self.SIDE[0]) * size
        flat = self.FLAT[0] + (self.FLAT[1] - self.FLAT[0]) * size
        return side, flat

    def at(self, size, light=1.0, bead=None):
        """`bead` is (x, y, strength): a brighter stretch of the glow around that point of the outline."""
        c = Canvas(self.width, self.height)
        side, flat = self.reaches(size)
        color = mix(SMALL, LARGE, size)
        level = light * (0.74 + 0.10 * size)
        for y in range(self.height):
            for x in range(self.width):
                dx = min(x + 0.5, self.width - x - 0.5)
                dy = min(y + 0.5, self.height - y - 0.5)
                u = min(dx / side, dy / flat)
                if u >= 1:
                    continue
                amount = (1 - u) ** 1.7 * level
                if bead is not None:
                    bx, by, strength = bead
                    near = math.exp(-(((x + 0.5 - bx) / 5.0) ** 2 + ((y + 0.5 - by) / 3.0) ** 2))
                    amount *= 1 + 1.3 * strength * near
                c.add(x, y, color, amount)
        return c

    def around(self, u):
        """The point a part `u` of the way round the display's outline, clockwise from the middle of the top."""
        w, h = self.width, self.height
        along = (u % 1.0) * 2 * (w + h)
        along = (along + w / 2) % (2 * (w + h))
        if along < w:
            return along, 0.0
        if along < w + h:
            return float(w), along - w
        if along < 2 * w + h:
            return w - (along - w - h), float(h)
        return 0.0, h - (along - 2 * w - h)

    def gathered(self, u, into):
        """
        The end of a session: the outline draws in from the display's edges to the point `into`, where it becomes
        the dot of the finish screen's picture (`FINISH_DOT`), a part `u` of the way. At u = 0 it is exactly the
        resting outline, so it takes over from the last breath without a jump.
        """
        c = Canvas(self.width, self.height)
        e = ease(u)
        (tx, ty), (dot_x, dot_y, dot_r) = into, FINISH_DOT
        x0, x1 = tx * e, self.width + (tx - self.width) * e
        y0, y1 = ty * e, self.height + (ty - self.height) * e
        side, flat = self.reaches(0.0)
        color = mix(SMALL, LARGE, e)
        level = 0.74
        for y in range(self.height):
            for x in range(self.width):
                px, py = x + 0.5, y + 0.5
                dx, dy = min(px - x0, x1 - px), min(py - y0, y1 - py)
                if dx >= 0 and dy >= 0:
                    d = min(dx / side, dy / flat)
                else:
                    d = math.hypot(max(0.0, -dx) / side, max(0.0, -dy) / flat)
                if d < 1:
                    c.add(x, y, color, (1 - d) ** 1.7 * level)
        # Over its last quarter it turns into the finish's dot, which the finish screen then shows unchanged.
        k = smooth((u - 0.75) / 0.25)
        if k > 0:
            dot = Canvas(self.width, self.height)
            disc(dot, dot_x, dot_y, dot_r, LARGE, 0.9)
            for i, p in enumerate(c.px):
                q = dot.px[i]
                c.px[i] = [p[j] * (1 - k) + q[j] * k for j in range(3)]
        return c

    def full(self, u):
        """Holding with full lungs: a brighter stretch travels once round the glow."""
        x, y = self.around(u)
        return self.at(1.0, bead=(x, y, comes_and_goes(u)))

    def empty(self, u):
        """Holding with empty lungs: a point of light travels once round the thin outline."""
        c = self.at(0.0)
        x, y = self.around(u)
        x, y = clamp(x, 0.5, self.width - 0.5), clamp(y, 0.5, self.height - 0.5)
        glow_at(c, x, y, 2.6, mix(SMALL, WHITE, 0.5), 0.8 * comes_and_goes(u))
        return c


# The one animation of the breath, and the name of its file.
GLOW = Edges()
GLOW_NAME = "edges"

# The lengths the app's patterns use (src/patterns.ts): a new length needs a section here first.
IN_SECONDS = (3, 4, 5)
OUT_SECONDS = (4, 5, 6, 8)
FULL_SECONDS = (4, 7)
EMPTY_SECONDS = (4,)


def sections_of(look):
    """Every section of the glow: the play-once ones, and the ones that go round."""
    once = {}
    for seconds in IN_SECONDS:
        count = seconds * FPS
        once[f"in{seconds}"] = [look.at(ease(i / count)) for i in range(count + 1)]
    for seconds in OUT_SECONDS:
        count = seconds * FPS
        once[f"out{seconds}"] = [look.at(1 - ease(i / count)) for i in range(count + 1)]
    for seconds in FULL_SECONDS:
        count = seconds * FPS
        once[f"full{seconds}"] = [look.full(i / count) for i in range(count + 1)]
    for seconds in EMPTY_SECONDS:
        count = seconds * FPS
        once[f"empty{seconds}"] = [look.empty(i / count) for i in range(count + 1)]
    # Before the first breath: the outline comes up out of the dark.
    once["ready"] = [look.at(0.0, light=0.35 + 0.65 * ease(i / 38)) for i in range(39)]
    # Before the breaths start again after a pause: the outline comes up to full light from how bright it was
    # resting. One section for each of AGAIN_LEVELS steps of the resting light; the app picks the nearest.
    for level in range(1, AGAIN_LEVELS + 1):
        start = rest_light_step(level)
        once[f"again{level}"] = [look.at(0.0, light=start + (1 - start) * ease(i / FPS)) for i in range(FPS + 1)]
    # A pause: the glow settles in a second from the size it had to the outline. One section for each eighth of
    # the full size; the app picks the nearest (SETTLE_LEVELS in src/glow.ts).
    for level in range(1, SETTLE_LEVELS + 1):
        start = level / SETTLE_LEVELS
        once[f"settle{level}"] = [look.at(start * (1 - ease(i / FPS))) for i in range(FPS + 1)]
    # The end of a session: the outline draws in to the finish's dot.
    into = FINISH_DOT[:2]
    once["gather"] = [look.gathered(i / GATHER_FRAMES, into) for i in range(GATHER_FRAMES + 1)]
    # While paused: it glows and dims, slowly. It begins at full light, where every settle section ends.
    rest = [look.at(0.0, light=rest_light(i)) for i in range(REST_FRAMES)]
    return once, {"rest": rest}


# ---------------------------------------------------------------- the small pictures
#
# One for each pattern in the menu, 12 by 14, each moving the way its pattern goes; and one for the finish.

ICON_W, ICON_H = 12, 14
SEA = (0.22, 0.92, 0.74)
BLUE = (0.25, 0.50, 1.00)
PALE = (0.75, 0.85, 1.00)


def disc(c, cx, cy, r, color, amount=1.0, hollow=0.0):
    for y in range(c.height):
        for x in range(c.width):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r
            cover = clamp(0.5 - d)
            if hollow:
                cover = min(cover, clamp(0.5 + d + hollow))
            c.add(x, y, color, cover * amount)


def icon_box():
    """Box: a square, and a light that goes along one side for each of its four counts."""
    frames = []
    corners = [(2, 3), (9, 3), (9, 10), (2, 10)]
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        for x in range(2, 10):
            c.add(x, 3, BLUE, 0.45)
            c.add(x, 10, BLUE, 0.45)
        for y in range(4, 10):
            c.add(2, y, BLUE, 0.45)
            c.add(9, y, BLUE, 0.45)
        side, u = divmod(i, 25)
        u = ease(u / 25)
        (ax, ay), (bx, by) = corners[side], corners[(side + 1) % 4]
        lx, ly = ax + (bx - ax) * u, ay + (by - ay) * u
        for y in range(2, 12):
            for x in range(1, 11):
                near = clamp(1 - math.hypot(x - lx, y - ly) / 1.6)
                if near > 0 and (x in (2, 9) or y in (3, 10)) and 2 <= x <= 9 and 3 <= y <= 10:
                    c.add(x, y, SEA, near)
        frames.append(c)
    return frames


def icon_calm():
    """Calm: two waves, one under the other, that roll slowly."""
    frames = []
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        for middle, level, color in ((4.2, 0.9, SEA), (9.2, 0.6, BLUE)):
            for x in range(0, ICON_W):
                y = middle + 1.5 * math.sin(x * 0.62 - 2 * math.pi * i / 100)
                low = int(math.floor(y))
                part = y - low
                c.add(x, low, color, level * (1 - part))
                c.add(x, low + 1, color, level * part)
        frames.append(c)
    return frames


def icon_unwind():
    """Unwind: a moon, and a star that comes and goes."""
    frames = []
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        for y in range(ICON_H):
            for x in range(ICON_W):
                outer = clamp(0.5 - (math.hypot(x + 0.5 - 5.2, y + 0.5 - 7.2) - 4.4))
                inner = clamp(0.5 - (math.hypot(x + 0.5 - 7.4, y + 0.5 - 5.8) - 3.7))
                c.add(x, y, PALE, 0.85 * clamp(outer - inner))
        twinkle = 0.5 - 0.5 * math.cos(2 * math.pi * i / 100)
        c.add(9, 3, (1, 1, 1), 0.25 + 0.75 * twinkle)
        for x, y in ((8, 3), (10, 3), (9, 2), (9, 4)):
            c.add(x, y, PALE, 0.5 * twinkle * twinkle)
        frames.append(c)
    return frames


def icon_steady():
    """Steady: a circle that grows and shrinks evenly."""
    frames = []
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        size = 0.5 - 0.5 * math.cos(2 * math.pi * i / 100)
        disc(c, 6, 7, 1.6 + 3.2 * size, mix(SMALL, LARGE, size), 0.85)
        frames.append(c)
    return frames


def icon_easy():
    """Easy: a small cloud that drifts up and down."""
    frames = []
    puffs = ((-2.7, 0.3, 2.0), (0.1, -1.4, 2.9), (3.0, 0.4, 1.9))
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        base = 8.4 + 0.9 * math.sin(2 * math.pi * i / 100)
        for y in range(ICON_H):
            for x in range(ICON_W):
                # One even tone: the three puffs together, cut flat along the underside.
                cover = max(clamp(0.5 - (math.hypot(x + 0.5 - 6 - dx, y + 0.5 - base - dy) - r)) for dx, dy, r in puffs)
                under = clamp(base + 2.1 - (y + 0.5) + 0.5)
                c.add(x, y, PALE, 0.8 * min(cover, under))
        frames.append(c)
    return frames


def icon_done():
    """
    The finish: a dot that stays, and a ring of light that opens out from it now and then. The ring starts from
    nothing, so the first frame is the dot alone: the dot the session's outline gathers into (Edges.gathered).
    """
    frames = []
    for i in range(100):
        c = Canvas(ICON_W, ICON_H)
        u = i / 100
        disc(c, 6, 7, FINISH_DOT[2], SEA, 0.9)
        disc(c, 6, 7, FINISH_DOT[2] + 4.6 * ease(u), SEA, 0.75 * smooth(u / 0.15) * (1 - u) ** 1.5, hollow=1.1)
        frames.append(c)
    return frames


ICONS = {
    "box": icon_box,
    "calm": icon_calm,
    "unwind": icon_unwind,
    "steady": icon_steady,
    "easy": icon_easy,
    "done": icon_done,
}

# ---------------------------------------------------------------- packing


def encoder():
    """The firmware's converter. Its command line part wants colorlog, which the converter itself does not use."""
    sys.modules.setdefault("colorlog", types.ModuleType("colorlog"))
    sys.path.insert(0, str(ENCODER))
    try:
        from seq2anim import BSBAnimConverter
    except ImportError as e:
        raise SystemExit(f"The firmware's encoder was not found in {ENCODER} ({e}). Set BUSY_FIRMWARE_SCRIPTS.")
    return BSBAnimConverter()


def lay_out(once, loops):
    """Puts sections one after another: the play-once ones each with frames of their last picture after them."""
    frames, sections = [], []
    for name, part in once.items():
        pad = READY_PAD if name == "ready" or name.startswith("again") else PAD
        sections.append((name, len(frames), len(frames) + len(part) + pad - 1))
        frames += part + [part[-1]] * pad
    for name, part in loops.items():
        sections.append((name, len(frames), len(frames) + len(part) - 1))
        frames += part
    return frames, sections


def save_anim(convert, name, frames, sections):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.anim"
    with tempfile.TemporaryDirectory(prefix="breathe-art-") as tmp:
        folder = Path(tmp)
        last, last_image = None, None
        for i, frame in enumerate(frames):
            if frame is not last:
                last, last_image = frame, frame.image()
            last_image.save(folder / f"frame_{i}.png")
        named = [{"name": n, "start": a, "end": b} for n, a, b in sections]
        meta = {"fps": FPS, "color_mode": "argb8888", "sections": named}
        (folder / "meta.json").write_text(json.dumps(meta))
        convert.convert_dir(folder, path)
    print(f"  {path.relative_to(APP)}: {len(frames)} frames, {path.stat().st_size} bytes")
    for n, a, b in sections:
        print(f"      {n}: frames {a} to {b}")


def save_strip(folder, name, frames, scale=6, step=5, per_row=4):
    """Every `step`-th frame, enlarged, on black: rows of `per_row`."""
    shown = frames[::step]
    width, height = shown[0].width, shown[0].height
    rows = math.ceil(len(shown) / per_row)
    sheet = Image.new("RGBA", (per_row * (width + 1) * scale, rows * (height + 1) * scale), (40, 40, 40, 255))
    for i, frame in enumerate(shown):
        im = Image.new("RGBA", (width, height), (0, 0, 0, 255))
        im.alpha_composite(frame.image())
        sheet.paste(im.resize((width * scale, height * scale), Image.NEAREST),
                    ((i % per_row) * (width + 1) * scale, (i // per_row) * (height + 1) * scale))
    folder.mkdir(parents=True, exist_ok=True)
    sheet.save(folder / f"{name}.png")


def main():
    args = sys.argv[1:]
    sheets = Path(args[args.index("--sheets") + 1]) if "--sheets" in args else None
    convert = encoder()

    # Animations this script no longer draws must not stay in the app's package.
    wanted = {GLOW_NAME} | set(ICONS)
    for old in OUT.glob("*.anim"):
        if old.stem not in wanted:
            old.unlink()
            print(f"  removed {old.relative_to(APP)}")

    once, loops = sections_of(GLOW)
    frames, sections = lay_out(once, loops)
    save_anim(convert, GLOW_NAME, frames, sections)
    if sheets:
        for section, part in {**once, **loops}.items():
            save_strip(sheets, f"{GLOW_NAME}-{section}", part, scale=4, per_row=3)

    for name, draw in ICONS.items():
        frames = draw()
        save_anim(convert, name, frames, [])
        if sheets:
            save_strip(sheets, f"icon-{name}", frames, scale=8, step=5, per_row=10)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Measures whether Cairn's animation and the app's seconds stay together over a session, in BUSY Bar Emulator.

    python3 tools/measure_timing.py capture <folder> <seconds>     while a Box session runs on the emulated bar
    python3 tools/measure_timing.py analyse <folder>

`capture` takes a screenshot of the front display again and again (about fourteen a second) and writes down when.
Start a Box session first (Box, 5 min: 19 breaths, 304 s) and capture a little longer than it lasts; it holds the
emulator for that long.

`analyse` reads every screenshot twice. In the middle it sees the word and the seconds, which the app draws: a new
word is a new part of the breath, new seconds are one of the app's whole seconds. Around them it finds which frame
of the part's animation is showing, by comparing the glow with the frames tools/make_art.py draws (they match to
the pixel). So each screenshot says where the app's clock and the firmware's animation stand at one moment.

Needs Pillow, and for `analyse` nothing else: the frames are drawn again from make_art.py, not read from the bar.
"""

import os
import statistics
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

# The emulator's command line: its usual place on macOS, or wherever BUSY_EMULATOR says.
EMULATOR = os.environ.get("BUSY_EMULATOR", str(Path.home() / ".busy-emulator/bin/busy-emulator"))
# Box: four parts of four seconds, and the animation section each one plays.
ORDER = ["in4", "full4", "out4", "empty4"]
PART_SECONDS = 4.0
# Two changes of the word this close together are one change of screen.
SAME_CHANGE = 0.5
FPS = 25.0
# Where the app's texts stand (src/front.ts): the word ends at x 40, the seconds begin at x 43. The glow never
# reaches this room, and the texts never leave it.
TEXT_ROWS = range(3, 13)
WORD_X = range(21, 42)
SECONDS_X = range(42, 51)
# The pixels a frame is told by: the three rows along the top and the bottom, the three columns at each end, and
# the two middle rows of the glow at each end. Together they see how far in the glow reaches and where the light
# of a hold is.
KEY_PIXELS = (
    [(x, y) for y in (0, 1, 2, 13, 14, 15) for x in range(72)]
    + [(x, y) for y in TEXT_ROWS for x in (0, 1, 2, 69, 70, 71)]
    + [(x, y) for y in (7, 8) for x in list(range(3, 21)) + list(range(51, 69))]
)


def capture(folder, seconds):
    folder.mkdir(parents=True, exist_ok=True)
    end = time.time() + seconds
    lines = []
    while time.time() < end:
        name = f"{len(lines) + 1:05d}.png"
        before = time.time()
        command = [EMULATOR, "screenshot", "--out", str(folder / name)]
        subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        lines.append(f"{name} {before} {time.time()}")
    (folder / "times.txt").write_text("\n".join(lines) + "\n")
    print(f"{len(lines)} screenshots in {folder}")


def key_of(im):
    return bytes(im.getpixel(xy)[1] for xy in KEY_PIXELS)


def drawn_frames():
    """The frames of the glow's sections as make_art.py draws them, as the same keys a screenshot gives."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import make_art

    glow = make_art.GLOW
    once, _loops = make_art.sections_of(glow)
    out = {}
    for name in ORDER:
        keys = []
        for canvas in once[name]:
            im = Image.new("RGBA", (glow.width, glow.height), (0, 0, 0, 255))
            im.alpha_composite(canvas.image())
            keys.append(key_of(im.convert("RGB")))
        out[name] = keys
    return out


def errors(key, keys):
    return [sum(abs(a - b) for a, b in zip(key, k)) for k in keys]


def line_fit(points):
    n = len(points)
    mx = sum(x for x, _ in points) / n
    my = sum(y for _, y in points) / n
    slope = sum((x - mx) * (y - my) for x, y in points) / sum((x - mx) ** 2 for x, _ in points)
    return slope, my - slope * mx


def say(label, values):
    print(f"{label}: mean {statistics.mean(values):.1f}, sd {statistics.pstdev(values):.1f}, "
          f"min {min(values):.1f}, max {max(values):.1f} (n={len(values)})")


def analyse(folder):
    sections = drawn_frames()
    rows = []
    for line in (folder / "times.txt").read_text().splitlines():
        name, before, after = line.split()
        im = Image.open(folder / name).convert("RGB")
        rows.append({
            "at": (float(before) + float(after)) / 2,
            "word": bytes(im.getpixel((x, y))[1] // 64 for y in TEXT_ROWS for x in WORD_X),
            "seconds": bytes(im.getpixel((x, y))[1] // 64 for y in TEXT_ROWS for x in SECONDS_X),
            "im": im,
        })
    print(f"screenshots: {len(rows)}, one every {1000 * (rows[-1]['at'] - rows[0]['at']) / (len(rows) - 1):.0f} ms")

    # The session begins with the first screenshot that has the glow: before it, the menu may still show.
    def has_glow(row):
        return max(row["im"].getpixel((x, y))[2] for y in range(16) for x in (0, 71)) >= 20

    first = next(i for i, row in enumerate(rows) if has_glow(row))
    rows = rows[first:]

    # The parts: a new word begins one. The first word is "Ready"; then In, Hold, Out, Hold, and so on. One change
    # of screen can show as two changes of the word, a moment apart (the new texts are drawn, then the old ones
    # are taken away): a change that follows another within SAME_CHANGE seconds belongs to it.
    # The session ends where the words go: the outline gathers into the finish's dot with nothing in the middle.
    part, second = -1, 0
    rows[0]["part"] = part
    part_at, second_events = {}, []
    for j in range(1, len(rows)):
        last, row = rows[j - 1], rows[j]
        if part >= 0 and not any(row["word"]):
            part_at[part + 1] = (last["at"] + row["at"]) / 2
            rows = rows[:j]
            break
        if row["word"] != last["word"]:
            if part < 0 or row["at"] - part_at[part] > SAME_CHANGE:
                part += 1
                second = 0
                part_at[part] = (last["at"] + row["at"]) / 2
        elif row["seconds"] != last["seconds"]:
            second += 1
            second_events.append((part, second, j))
        row["part"] = part
    parts = max(part_at)
    print(f"parts seen: {parts} and the finish")

    # 1. The app's parts against this computer's clock.
    points = [(p * PART_SECONDS, at) for p, at in part_at.items() if p < parts]
    slope, _ = line_fit(points)
    print(f"the app's clock against this computer's: {slope:.5f} s per second")
    print(f"first breath in to the finish: {part_at[parts] - part_at[0]:.2f} s (planned {parts * PART_SECONDS:.0f})")

    # 2. The animation's frame in every screenshot.
    by_part = {}
    for row in rows:
        p = row["part"]
        if 0 <= p < parts:
            errs = errors(key_of(row["im"]), sections[ORDER[p % 4]])
            row["frame"] = errs.index(min(errs))
            row["error"] = min(errs)
            by_part.setdefault(p, []).append(row)
    rates, lags = {}, []
    for p, shots in sorted(by_part.items()):
        # The middle of a part, where one frame is clearly not the next.
        points = [(row["at"], row["frame"]) for row in shots if 20 <= row["frame"] <= 80]
        if len(points) < 8:
            continue
        slope, start = line_fit(points)
        rates.setdefault(ORDER[p % 4], []).append(slope)
        lags.append((p, 1000 * (-start / slope - part_at[p])))
    for name in ORDER:
        say(f"frames a second in {name}", rates[name])
    say("frame 0 after the part's word appears, ms", [lag for _, lag in lags])
    quarter = len(lags) // 4
    say("  in the first quarter of the session", [lag for _, lag in lags[:quarter]])
    say("  in the last quarter of the session", [lag for _, lag in lags[-quarter:]])

    # 3. Where the animation stands as the app's seconds change.
    offsets = []
    for p, second, j in second_events:
        a, b = rows[j - 1], rows[j]
        if 0 <= p < parts and 20 <= a.get("frame", 0) <= 80 and 20 <= b.get("frame", 0) <= 80:
            offsets.append(1000 * ((a["frame"] + b["frame"]) / 2 / FPS - second))
    say("animation time minus the app's whole second, as the seconds change, ms", offsets)
    quarter = len(offsets) // 4
    say("  in the first quarter of the session", offsets[:quarter])
    say("  in the last quarter of the session", offsets[-quarter:])

    # 4. Does a breath in or out reach its last picture before the next part begins? And is the shape ever gone?
    ends = []
    for p, shots in sorted(by_part.items()):
        if ORDER[p % 4] in ("in4", "out4"):
            errs = errors(key_of(shots[-1]["im"]), sections[ORDER[p % 4]])
            ends.append(max(i for i, e in enumerate(errs) if e == min(errs)))
    print(f"last frame seen before the next part (100 is a part's last): min {min(ends)}, max {max(ends)}")
    shown = [row for row in rows if 0 <= row["part"] < parts]
    blank = sum(1 for row in shown if not has_glow(row))
    print(f"screenshots with no glow on the display: {blank} of {len(shown)}")
    print(f"worst difference between a screenshot and its drawn frame: {max(row['error'] for row in shown)} "
          f"(sum over {len(KEY_PIXELS)} pixels)")


def main():
    args = sys.argv[1:]
    if len(args) == 3 and args[0] == "capture":
        capture(Path(args[1]), float(args[2]))
    elif len(args) == 2 and args[0] == "analyse":
        analyse(Path(args[1]))
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()

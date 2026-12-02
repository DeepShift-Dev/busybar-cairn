#!/usr/bin/env python3
"""
Draws Cairn's two app icons: three stacked pebbles, balanced and calm.

    python3 tools/make_icon.py [--preview <folder>]

Writes src/appmeta/icon_front_8x8.png (color) and src/appmeta/icon_back_11x11.png (#888888 only), every pixel
fully opaque or fully clear; with --preview, enlarged copies to look at as well. Needs Pillow.

Both follow the BUSY Bar's icon rules. The front pebbles are three stones (sandstone on top, warm grey, slate at the
bottom), each in three tones lit from the top right: light on its upper right, shade on its lower left. A clear row
parts each stone from the next, and they sit a little off centre, so the stack reads as three stones, not one
pointed shape. The middle stone sits further right, its left edge and bottom in shade, and the bottom stone's wide
end lies to the right under it. The back pebbles are one grey with no shading, parted the same way.
"""

import sys
from pathlib import Path

from PIL import Image

CLEAR = (0, 0, 0, 0)
COLORS = {
    # Sandstone: lit, base, shaded.
    "T": (0xF0, 0xD8, 0xA0, 255),
    "S": (0xC8, 0xA8, 0x70, 255),
    "s": (0x8C, 0x70, 0x44, 255),
    # Warm grey stone: lit, base, shaded.
    "X": (0xDC, 0xD4, 0xCC, 255),
    "W": (0xA8, 0x9C, 0x90, 255),
    "w": (0x6C, 0x62, 0x58, 255),
    # Slate: lit, base, shaded.
    "C": (0xA8, 0xC4, 0xD8, 255),
    "B": (0x6C, 0x88, 0xA0, 255),
    "b": (0x3C, 0x4C, 0x60, 255),
    # The back icon's one gray.
    "#": (0x88, 0x88, 0x88, 255),
}

FRONT = (
    "..STT...",
    ".ssSS...",
    "........",
    "...wWXX.",
    "..wwwwW.",
    "........",
    ".BBBBCC.",
    ".bbbbBBB",
)

BACK = (
    "....###....",
    "...#####...",
    "....###....",
    "...........",
    "...#######.",
    "..#########",
    "...#######.",
    "...........",
    ".#########.",
    "###########",
    ".#########.",
)


def draw(rows):
    im = Image.new("RGBA", (len(rows[0]), len(rows)), CLEAR)
    for y, row in enumerate(rows):
        for x, mark in enumerate(row):
            if mark in COLORS:
                im.putpixel((x, y), COLORS[mark])
    return im


APPMETA = Path(__file__).resolve().parent.parent / "src/appmeta"


def main():
    front, back = draw(FRONT), draw(BACK)
    front.save(APPMETA / "icon_front_8x8.png")
    back.save(APPMETA / "icon_back_11x11.png")
    if len(sys.argv) == 3 and sys.argv[1] == "--preview":
        out = Path(sys.argv[2])
        out.mkdir(parents=True, exist_ok=True)
        front.resize((192, 192), Image.NEAREST).save(out / "front_preview.png")
        back.resize((176, 176), Image.NEAREST).save(out / "back_preview.png")


if __name__ == "__main__":
    main()

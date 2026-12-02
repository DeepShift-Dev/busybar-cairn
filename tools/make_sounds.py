#!/usr/bin/env python3
"""
Makes Cairn's sounds: every .snd under src/sounds.

    python3 tools/make_sounds.py

A .snd file is plain sound samples with no header: 16-bit, little-endian, one channel, 44100 a second (what the
BUSY Bar firmware's own converter, scripts/audio.py, writes). The sounds here are a few soft notes, so they are
computed outright; nothing else is needed, not even the firmware.

They are for breathing with closed eyes, so they are quiet and round: each note comes up gently and dies away
slowly, with no click at either end. in is two notes going up, out the same two going down, hold one quiet note,
done three notes that open out when the session is over.
"""

import math
import struct
from pathlib import Path

RATE = 44100
OUT = Path(__file__).resolve().parent.parent / "src/sounds"

G4, C5, E5, G5 = 392.0, 523.25, 659.25, 783.99


def note(hz, seconds, volume=0.34):
    """A soft note: it comes up in a fiftieth of a second and dies away over the rest."""
    count = int(RATE * seconds)
    rise = int(RATE * 0.02)
    samples = []
    for i in range(count):
        envelope = min(1.0, i / rise) * math.exp(-3.6 * i / count) * min(1.0, (count - i) / (RATE * 0.03))
        wave = math.sin(2 * math.pi * hz * i / RATE) + 0.18 * math.sin(4 * math.pi * hz * i / RATE)
        samples.append(volume * envelope * wave / 1.18)
    return samples


def at(parts):
    """Lays sounds on a timeline: parts are (start in seconds, samples)."""
    length = max(int(RATE * start) + len(samples) for start, samples in parts)
    out = [0.0] * length
    for start, samples in parts:
        offset = int(RATE * start)
        for i, value in enumerate(samples):
            out[offset + i] += value
    return out


SOUNDS = {
    "in": at([(0, note(G4, 0.60)), (0.22, note(C5, 0.66))]),
    "out": at([(0, note(C5, 0.60)), (0.22, note(G4, 0.66))]),
    "hold": note(E5, 0.48, 0.22),
    "done": at([(0, note(C5, 1.0, 0.30)), (0.26, note(E5, 1.0, 0.30)), (0.52, note(G5, 1.3, 0.30))]),
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, samples in SOUNDS.items():
        data = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, value)) * 32767)) for value in samples)
        (OUT / f"{name}.snd").write_bytes(data)
        print(f"  src/sounds/{name}.snd: {len(samples) / RATE:.2f} s, {len(data)} bytes")


if __name__ == "__main__":
    main()

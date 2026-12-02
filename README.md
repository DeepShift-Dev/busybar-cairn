# Cairn

Guided breathing on the BUSY Bar, where the whole display breathes with you. A glow runs around every edge of the
screen: it swells inward as you breathe in and thins back as you breathe out, and while you hold your breath it
keeps still as a single light travels once around it, so you can watch the hold pass. A word says which part of
the breath you are in, and a number counts its seconds down. At the end the glow draws in to a single point of
light, and the finish shows the breaths you took.

<img src="screenshots/front-3@8x.png" width="576" alt="A session in Box: In, 3 seconds left, a thin blue outline beginning to swell in from the display's edges">
<img src="screenshots/front-6@8x.png" width="576" alt="Breathing out: Out, 3 seconds left, the full sea-green glow around the edges about to thin">
<img src="screenshots/front-5@8x.png" width="576" alt="The patterns screen: Box, 4-4-4-4 s, its first part In 4 s, and Start in blue">
<img src="screenshots/front-2@8x.png" width="576" alt="The minutes screen: 3 min of Box, and Start: begin">
<img src="screenshots/front-4@8x.png" width="576" alt="The finish: 9 breaths, 3 days in a row">
<img src="screenshots/back-1@8x.png" width="480" alt="Back display during a session: the pattern spelled out, the breath it is on, the time left and a progress bar">
<img src="screenshots/back-2@8x.png" width="480" alt="Back display on the finish: 9 breaths in 1 min, 3 days in a row, best 5, and the sessions in all">

It needs no setup and no network: it talks only to the BUSY Bar itself (its clock and its settings).

Cairn is a timer and a glow to follow. It is not a medical device and gives no health advice.

## How to use it

Two steps before a session: first the pattern, then the minutes.

| Control | Patterns | Minutes | During a session | On the finish screen |
| --- | --- | --- | --- | --- |
| Wheel turn | picks the pattern | picks the length: 1, 2, 3, 5, 10 minutes | shows the breath count for a moment | back to the patterns |
| Start/Pause | on to the minutes | begins, after a short "Ready" | pauses; again to go on; during "Ready", skips its count | the same session again |
| OK (press the wheel) | on to the minutes | begins | shows the breath count for a moment | back to the patterns |
| Back | leaves the app | back to the patterns | stops the session | back to the patterns |

- A press held a moment too long still counts as one press. Cairn has no hold actions.
- The first launch shows four short tips, one control each, with a picture of that button. Each press moves on to
  the next tip and does nothing else; Back puts them away. With Show tips set to Always, they show at every launch.
- A session is a whole number of breaths and always ends at the end of one. After a pause, "Ready" counts in
  again and the breath that was interrupted starts over.
- The back display shows the pattern spelled out, which breath you are on, the time left and a progress bar; at
  the end, the breaths taken and how many days in a row you have finished a session. Two lines at the bottom
  name what each control does on that screen.
- A day counts toward the streak when a session is finished, on the BUSY Bar's own date, or stopped with Back once
  half its breaths or more were taken. Any session stopped early still shows its breaths ("3 breaths") and goes
  into the totals. If the app is closed during a session (another app opened, or a BUSY session started), it is
  counted the same way the next time the app opens.
- The patterns screen spells the pattern out one part at a time, each for as long as it lasts, in the colours a
  session uses: "In 4 s", then "Hold 7 s", then "Out 8 s". Its seconds stand at the top right.
- The finish screen goes back to the patterns after two minutes untouched.
- On the front display, the names of the controls ("Start", "Turn", "Back") are drawn in blue.

## Patterns

| Pattern | In | Hold | Out | Hold |
| --- | --- | --- | --- | --- |
| Box | 4 | 4 | 4 | 4 |
| Calm | 4 | | 6 | |
| Unwind | 4 | 7 | 8 | |
| Steady | 5 | | 5 | |
| Easy (short, for children and a first try) | 3 | | 4 | |

## Settings

- **Sounds**: a soft note as each part of a breath begins, so you can follow with your eyes closed. On to begin with.
- **Show seconds**: the seconds each part has left. Off shows only the word and the glow.
- **Show tips**: Once (the tips show the first time the app opens) or Always (every time it opens). Once to begin
  with.

All three can be changed on the BUSY Bar itself (Apps, Cairn, Setup) as well as in its web page. The app reads
them again every few seconds on every screen, so a change shows within five seconds, even during a session.

## How the motion works

The BUSY Bar's JavaScript can redraw the whole display only three or four times a second, so the glow is one
animation file, as large as the display, that the firmware plays by itself at 25 frames a second. It has a named
section for every part of a breath and every length (`in4`, `full7`, `out8`, ...), and the app starts the right
section each time a part begins, in the same request as the part's word and seconds. Glow, word and seconds
therefore change together, and the glow is set to the app's clock again at every part, so the two cannot drift
apart. Measured over a five-minute session in the emulator: 25.0 frames a second, no drift.

Two things the firmware does shape the file:

- An animation that has played to its end ignores a new section, so every section that plays once ends with two
  seconds of its last frame: it is still playing when the app names the next one.
- Each section starts on the frame the one before it ended on, so nothing jumps where they meet.

A few sections exist only to keep the motion continuous: a pause settles the glow from the nearest eighth of its
size (`settle1` to `settle8`); "Ready" after a pause comes up from the resting outline's current brightness
(`again1` to `again5`); and the end (`gather`) draws the outline in to the point where the finish screen's
picture begins, which matches its first frame pixel for pixel.

## How it is built

`src/main.ts` is the app's shell: it holds the state (the screen it is on, the choice, the history, a few timers),
decides what each control does on each screen, saves, and says when to draw. It is the one part without unit
tests; it is checked by running the app in the emulator. Everything else is a small module with one job:

| Module | Its one job |
| --- | --- |
| `src/main.ts` | wires the parts together: controls to actions, what to save, when to draw |
| `src/runner.ts` | runs a session: its whole-second clock, the sound at each part, pause and resume, the breath count |
| `src/session.ts` | the rules of a session as pure functions: when the breaths start, what "Ready" shows, breaths taken, the end |
| `src/glow.ts` | the glow's animation file: its sections, and the numbers the app needs to pick one |
| `src/patterns.ts` | the patterns, the session lengths, and where a second falls in a breath |
| `src/input.ts` | what a control is: a turn of the wheel, or a press of OK, Start or Back, short or held (pure) |
| `src/hints.ts` | the tips: one card per press, a wheel turn counted once, Back to put them away, and their timing |
| `src/buttons.ts` | pictures of the BUSY Bar's buttons for the tips, and control names in blue on the front display |
| `src/front.ts`, `src/back.ts` | the two displays, as lists of elements built from the state |
| `src/elements.ts` | the palette and the few kinds of element both displays use |
| `src/store.ts` | the saved choice, the history behind the streak and the totals, and a running session's breaths, read back with care |
| `src/config.ts` | the three settings, read again every few seconds on every screen |
| `src/screen.ts` | sends frames: one request in flight, only the elements that changed; old elements leave in the same request as the new screen (moved off the display, then cleared), and a refused clear or draw never stops the app |
| `src/skew.ts` | measures the gap between the app's clock and the BUSY Bar's own, so the back display's clock ticks with the breaths |
| `src/timer.ts` | `createTimer()`, the one timer every part uses: it forgets itself as it fires, because the BUSY Bar logs an error when a fired timer is cleared |
| `src/cues.ts`, `src/sound.ts` | which sound goes with each part of a breath, and the player |

The runner and the screens hold no rules of their own: everything about time comes from `session.ts` and
`glow.ts`, which is why those, with `input.ts`, `patterns.ts` and `store.ts`, can be tested without a BUSY Bar.

## Tests

The rules have unit tests that run on Node 24 alone, with no BUSY Bar and nothing to install beyond the project's
dependencies:

```sh
npm test
```

Besides the rules (the parts of a breath, the "Ready" count, whole-second starts, breaths taken, the streak, saved
data that is damaged or out of date, what each control means, the menu's labels and the patterns screen's words, the tips, early stops in the
totals, skipping "Ready"), they check that the app and its
tools agree: every length a pattern uses is drawn in `tools/make_art.py`, the app's copy of the glow's numbers
matches the tool's, and each sound lasts as long as the app thinks it does. They also measure the texts that could
run long in the BUSY Bar's own letter widths, check that every help line is in the shared format and that control
names are blue, and run the screen helper against a stand-in bar that refuses to clear or draw.

Cairn is emulator-tested on BUSY Bar firmware 1.5.1 and 1.4.1 (the BUSY Bar emulator), not on a physical BUSY
Bar. It asks for a 160 KiB heap; its peak in the emulator is 112 KiB on both firmwares.

## Art and sounds

Everything on the displays and every sound is made by the scripts in `tools/`, from code:

```sh
python3 tools/make_art.py --sheets /tmp/cairn-art     # every .anim in src/animations, and enlarged sheets to look at
python3 tools/make_sounds.py                          # every .snd in src/sounds
python3 tools/make_icon.py                            # the two app icons (stacked pebbles), into src/appmeta
```

`make_art.py` needs Pillow (`tools/requirements.txt`) and the BUSY Bar firmware's animation encoder
(`scripts/seq2anim.py` of [busybar-firmware](https://github.com/busy-app/busybar-firmware)): point
`BUSY_FIRMWARE_SCRIPTS` at that folder. `make_sounds.py` needs only Python; a `.snd` file is raw 16-bit mono
samples at 44100 a second, so the soft notes are computed outright. All three scripts give the same files every
time they run.

`tools/measure_timing.py` checks the motion in BUSY Bar Emulator: it takes a screenshot about fourteen times a
second during a session and compares the glow with the frames `make_art.py` draws, to see whether the animation
and the app's seconds stay together.

Letter widths are measured from the BUSY Bar's built-in fonts (SIL Open Font License 1.1, based on Ark Pixel Font,
© 2021 TakWolf, © 2024-2026 Flipper FZCO).

## Development

The app is TypeScript for the BUSY Bar's JavaScript runtime. With Node 24 and the project's dependencies
(`npm install`):

```sh
npm run typecheck     # strict TypeScript
npm test              # the rules, on Node
npm run build         # builds dist/io.github.deepshift-dev.breathe.tgz
npm run app:install   # installs it on a BUSY Bar connected over USB
npm run app:run       # starts it
```

## Support

Questions, bugs and ideas are welcome: open an issue in this repository on GitHub
(https://github.com/DeepShift-Dev/busybar-cairn/issues).

## License

MIT.

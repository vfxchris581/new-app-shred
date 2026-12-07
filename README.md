# Shred Master AI

A desktop guitar training and composition studio for shred, metal and lead guitarists, available for **macOS** and **Windows**.

It generates original, playable shred licks that use only the strings you select. You can combine several scales in one lick, build picking speed with an automatic tempo ladder, have your playing analysed through an audio interface, and export everything to Guitar Pro.

> **How it works:** every note, fret and interval comes from a deterministic music-theory engine (`src/core`). The "AI" layer handles phrasing, technique figures, tension and resolution, and scale switching. It never decides whether a note is correct. Everything runs offline, with no cloud subscription.

## Download

Every push to `main` builds the installers. Open **Actions → Build desktop apps →** the latest run and download **macOS DMG** or **Windows installer** from *Artifacts*.

To publish a release, go to **Actions → Build desktop apps → Run workflow**, enter a tag such as `v0.1.0` and run it. The DMGs and the installer are attached to a new [GitHub Release](../../releases). Pushing a `v*` tag does the same.

| Platform | File |
|---|---|
| macOS (Apple Silicon + Intel) | `Shred Master AI-<version>-arm64.dmg` / `…-x64.dmg` (unsigned: right-click → Open the first time) |
| Windows 10/11 | `Shred Master AI Setup <version>.exe` (unsigned: SmartScreen → More info → Run anyway) |

## Features

| Section | What it does |
|---|---|
| **Home Dashboard** | Best clean speed, practice time, accuracy, streak, a clean-speed graph, today's plan and recent saves |
| **Scale Generator** | 60+ scales on any combination of strings and any fret range. 2, 3 or 4 notes per string, position boxes, labels (degrees, intervals or notes), diatonic chords, playable up/down patterns, custom user scales |
| **AI Lick Generator** | Key, scale, tempo, difficulty (1–5), bars, time signature (3/4–7/4), strings, position, start/end fret, techniques and style. Lock a seed to reproduce a lick |
| **Multi-Scale Generator** | Combine 2–6 scales and switch every beat, every 2 beats, every bar, at phrase boundaries, at random, or **AI-selected**. In AI mode the generator fits each chord, raises tension mid-phrase and resolves home |
| **Fretboard Explorer** | Scale overlays, two-scale comparison (common and colour notes), chord-tone overlay, circle of fifths, fretboard memorisation, interval and note ear training |
| **Picking Speed Trainer** | 9 speed exercises or any lick. Subdivisions from 8ths to 32nds, including triplets, quintuplets, sextuplets and septuplets. Start/target BPM, automatic BPM increases, three modes (auto, self-rated, or listen and analyse), session history, metronome |
| **Technique Trainer** | Etudes for each technique at five levels, plus a custom exercise builder (click notes on the fretboard) |
| **AI Practice Coach** | Daily routine from your stats, weak areas, scales to learn next, a theory Q&A ("What scale over B7?", "Why does F work over E7?"), a scale relationship explorer and an explanation of your current lick. A local LLM such as Ollama is optional |
| **Guitar Pro Export** | GP5, MusicXML and MIDI, for one lick or many joined in order. You choose the file name and location |
| **Saved Licks & Exercises** | Folders, names, notes, search, open, move, delete, and bundle export/import. Autosave, rolling backup and crash recovery |
| **Settings** | Tone (lead/crunch/clean), volumes, input device and channel, live tuner, latency auto-calibration, custom tunings, defaults, local AI model, library backup and restore |

**Techniques:** alternate, down, economy and sweep picking; 3- and 4-notes-per-string runs; legato; hammer-ons and pull-offs; tapping; string skipping; arpeggios; pentatonic sequences; chromatic runs; neoclassical sequences (pedal point, six-note rolls). Any combination can be mixed within one lick.

**Styles** (broad characteristics only, never transcriptions): neoclassical, 80s shred, modern prog metal, thrash, technical death metal, melodic metal, fusion, blues rock and traditional heavy metal.

**Tunings:** E, Eb, D and C standard; Drop D, C#, C, B and A; Open G and D; DADGAD; 7-string B standard and Drop A; and any custom tuning up to 7 strings.

**Playback:** plucked-string synth with amp-style drive and cabinet, metronome, drum and chord backing, bends, slides, vibrato, loops over selected bars, and 25–150% speed. You can step through a lick note by note with ← and → (each note shows its interval, chord role, pick direction and finger).

## String selection guarantee

If you select, for example, strings **1, 2 and 4**, every generated scale pattern, lick, etude and exercise uses only those strings. This is enforced in three places:

1. The fretboard engine only produces notes on the selected strings.
2. The generator builds its note pool from that output.
3. A strict validator rejects anything else.

The test suite checks this for every technique.

## Playability

Each lick goes through a fretting-hand model before it reaches you. The model checks:

- the hand span within a position
- which position shifts are legal (along one string, on a beat, or marked as slides)
- that hammer-ons go up, pull-offs go down, and both stay on one string
- the start and end frets you chose
- picking speed limits for the selected difficulty

`scripts/fuzz.js` generates **35,280 licks** across every style, technique, string set, difficulty and scale family. CI requires all of them to pass.

## Guitar Pro export

- **`.gp5`** is a byte-exact Guitar Pro 5 writer. Guitar Pro 5, 6, 7 and 8 open it directly, as do TuxGuitar, MuseScore and Songsterr. It keeps:
  - tuning (up to 7 strings), string and fret
  - durations, dots and tuplets (3, 5, 6, 7)
  - tempo and time signature
  - pick strokes, hammer-ons and pull-offs, tapping, shift slides, bends (½ and full), vibrato and fingering
  - multiple tracks, with rests padding shorter tracks
- **`.musicxml`** is a TAB staff with staff tuning, string/fret, hammer-on/pull-off, tap, bend, slide, up/down-bow, fingering, tuplets, tempo and chord names.
- **`.mid`** is type-1 SMF with tempo, time signature, notes, pitch-bend bends and technique markers.
- `.gpx` (GP6) and `.gp` (GP7/8) are **not** written directly. Guitar Pro 7/8 open `.gp5` natively and can re-save as `.gp`.

**Validation:** on every push, CI exports licks covering every technique (standard, drop and 7-string tunings; 3/4, 4/4, 5/4 and 7/4) and checks them with independent third-party parsers:

- [PyGuitarPro](https://github.com/Perlence/PyGuitarPro): every note, duration, tuplet, pick stroke, tap, bend and hammer flag. The file is also re-written and re-parsed.
- [music21](https://web.mit.edu/music21/): MusicXML pitches, string/fret and bar lengths.
- [mido](https://mido.readthedocs.io): MIDI pitches.
- [alphaTab](https://alphatab.net): imports both the GP5 and the MusicXML files.

## Audio input analysis

Connect a guitar through an audio interface, or use a microphone, then turn on **Listen** in the Speed Trainer. Each pass is recorded and analysed in four steps:

1. **Onsets** are detected from high-passed spectral flux with an adaptive threshold.
2. **Pitch** is measured with YIN after each attack.
3. Notes are **matched** to the expected notes, with latency compensation.
4. A **report** covers:
   - missed notes and wrong pitches
   - timing error and spread
   - tempo drift
   - upstroke vs downstroke loudness and timing (picking consistency)
   - extra attacks (string noise)

The same analysis code is unit-tested against synthesised 16th-note runs at 140 BPM.

## Architecture

```
src/core/        Deterministic engine (pure ES modules, no DOM): notes, scales, tunings, fretboard,
                 harmony, rhythm, playability (hand model + validator), generator, trainer,
                 analysis (onsets/YIN/scoring), coach, library (folders/autosave/recovery)
src/export/      score layout, GP5 writer/reader, MusicXML, MIDI writer/reader
app/main.cjs     Electron main: secure app:// protocol, atomic file storage, dialogs, local-LLM proxy
app/preload.cjs  Minimal contextBridge API
app/renderer/    UI: audio engine (Web Audio), input/tuner, SVG fretboard & tab, 11 sections
test/            node:test suites (theory, generator, export, trainer/analysis/coach/library)
scripts/         fuzz test, export fixtures, third-party validators, UI smoke test
```

The theory engine is kept separate from the generator. `src/core` has no UI or AI dependencies, so its correctness is checked by plain unit tests.

## Build from source

Requires Node.js 20+.

```bash
npm install
npm start            # run the app
npm test             # 42 unit tests
node scripts/fuzz.js # 35k-lick playability fuzz
npm run dist:mac     # DMG (on macOS)
npm run dist:win     # NSIS installer (on Windows)
```

## CI/CD

- **CI** (`.github/workflows/ci.yml`) runs on Ubuntu, macOS and Windows: unit tests, the fuzz test, third-party export validation, and a Chromium UI smoke test that opens all 11 sections and uploads screenshots.
- **Build desktop apps** (`.github/workflows/build.yml`) builds the macOS DMGs and the Windows installer on every push to `main`. When you push a tag such as `v0.1.0`, it also attaches them to a GitHub Release.

Your library lives in the app's user-data folder (shown in Settings → Data). It is written atomically, with a backup copy and an unsaved-work journal written every 5 seconds.

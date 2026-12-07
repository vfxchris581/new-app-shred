// Deterministic fretboard mapping: where scale notes live on the guitar.
import { buildScale } from './scales.js';
import { getTuning, normalizeStrings } from './tunings.js';
import { mod12, intervalName } from './notes.js';

export const MAX_FRET = 24;

/**
 * Every scale note on the selected strings between fretMin and fretMax.
 * Returns objects { string, fret, midi, pc, degree, interval, isRoot }.
 */
export function scaleNotesOnFretboard({
  root, scale, tuning = 'standard', strings, fretMin = 0, fretMax = MAX_FRET,
}) {
  const t = getTuning(tuning);
  const sc = buildScale(root, scale);
  const sel = normalizeStrings(strings, t);
  const out = [];
  for (const s of sel) {
    const open = t.midi[s - 1];
    for (let f = Math.max(0, fretMin); f <= fretMax; f++) {
      const midi = open + f;
      const pc = mod12(midi);
      if (!sc.pcSet.has(pc)) continue;
      out.push({
        string: s, fret: f, midi, pc,
        degree: sc.degreeOfPc(pc),
        interval: intervalName(pc - sc.rootPc),
        isRoot: pc === sc.rootPc,
      });
    }
  }
  return out;
}

/** "Box" position: scale notes in a 5-6 fret window starting at `position`. */
export function positionBox({ root, scale, tuning, strings, position = 0, span = 5 }) {
  const lo = Math.max(0, position === 0 ? 0 : position - 1);
  return scaleNotesOnFretboard({ root, scale, tuning, strings, fretMin: lo, fretMax: lo + span });
}

/**
 * N-notes-per-string pattern (3NPS, 4NPS, etc.) that uses ONLY the selected strings.
 * Ascends from the lowest-pitched selected string to the highest, continuing the scale
 * in pitch order, keeping each string group near the previous one so it stays playable.
 * Returns an ordered list of notes (ascending). Use .reverse() for descending.
 */
export function notesPerStringPattern({
  root, scale, tuning = 'standard', strings, startFret = 0, notesPerString = 3,
  fretMin = 0, fretMax = MAX_FRET,
}) {
  const t = getTuning(tuning);
  const sel = normalizeStrings(strings, t);
  // Lowest-pitched string first (highest string number first).
  const order = [...sel].sort((a, b) => t.midi[a - 1] - t.midi[b - 1]);
  const all = scaleNotesOnFretboard({ root, scale, tuning: t, strings: sel, fretMin, fretMax });
  const byString = new Map(order.map((s) => [s, all.filter((n) => n.string === s)]));

  const out = [];
  let lastMidi = -Infinity;
  let anchor = startFret;
  for (let gi = 0; gi < order.length; gi++) {
    const s = order[gi];
    const cands = byString.get(s).filter((n) => n.midi > lastMidi);
    if (cands.length === 0) continue;
    let first;
    if (gi === 0) {
      first = cands.find((n) => n.fret >= startFret) || cands[cands.length - 1];
    } else {
      // Prefer the next scale tone up that stays inside the hand's current area.
      first = cands.find((n) => n.fret >= anchor - 2 && n.fret <= anchor + 3)
        || cands.find((n) => n.fret >= anchor - 3 && n.fret <= anchor + 4)
        || cands.reduce((b, n) => (Math.abs(n.fret - anchor) < Math.abs(b.fret - anchor) ? n : b));
    }
    const idx = byString.get(s).indexOf(first);
    const group = byString.get(s).slice(idx, idx + notesPerString);
    if (group.length === 0) continue;
    out.push(...group);
    lastMidi = group[group.length - 1].midi;
    anchor = group[0].fret;
  }
  return out;
}

/** Largest fret stretch inside a window of `windowSize` consecutive notes on one string. */
export function maxStretch(notes) {
  let max = 0;
  const groups = new Map();
  for (const n of notes) {
    if (!groups.has(n.string)) groups.set(n.string, []);
    groups.get(n.string).push(n.fret);
  }
  for (const frets of groups.values()) {
    const fretted = frets.filter((f) => f > 0);
    if (fretted.length) max = Math.max(max, Math.max(...fretted) - Math.min(...fretted));
  }
  return max;
}

/** Find all fretboard positions of a MIDI pitch on the selected strings. */
export function positionsForMidi(midi, { tuning = 'standard', strings, fretMin = 0, fretMax = MAX_FRET } = {}) {
  const t = getTuning(tuning);
  return normalizeStrings(strings, t)
    .map((s) => ({ string: s, fret: midi - t.midi[s - 1] }))
    .filter((p) => p.fret >= fretMin && p.fret <= fretMax);
}

/** Suggested fingering (1-4) for a note given the hand position (index finger fret). */
export function fingerFor(fret, handPos) {
  if (fret === 0) return 0;
  const d = fret - handPos;
  if (d <= 0) return 1;
  if (d >= 3) return 4;
  return d + 1;
}

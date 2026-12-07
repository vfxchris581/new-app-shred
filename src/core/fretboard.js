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

/**
 * The playable positions of a scale on the selected strings: one N-notes-per-string pattern
 * starting on each scale tone of the lowest selected string. Returns
 * [{ number, startFret, fretLo, fretHi, startNote (pc), startDegree, notes }].
 */
export function scalePositions({ root, scale, tuning = 'standard', strings, notesPerString = 3, fretMin = 0, fretMax = 17 }) {
  const t = getTuning(tuning);
  const sel = normalizeStrings(strings, t);
  const lowest = [...sel].sort((a, b) => t.midi[a - 1] - t.midi[b - 1])[0];
  const sc = buildScale(root, scale);
  const nps = notesPerString || (sc.pcs.length <= 5 ? 2 : 3);
  const starts = scaleNotesOnFretboard({ root, scale, tuning: t, strings: [lowest], fretMin, fretMax: Math.min(fretMax, 19) });
  const out = [];
  const seen = new Set();
  for (const st of starts) {
    let notes;
    if (nps === 2 && sc.pcs.length > 5) {
      // Two notes per string inside a 6-fret window (matches the lick generator).
      const lo = Math.max(fretMin, st.fret === 0 ? 0 : st.fret - 1);
      const win = scaleNotesOnFretboard({ root, scale, tuning: t, strings: sel, fretMin: lo, fretMax: lo + 5 });
      notes = sel.flatMap((s) => win.filter((n) => n.string === s).sort((x, y) => Math.abs(x.fret - st.fret - 1.5) - Math.abs(y.fret - st.fret - 1.5)).slice(0, 2))
        .sort((x, y) => x.midi - y.midi);
      notes = [st, ...notes.filter((n) => n.midi > st.midi)].filter((n, i, arr) => i === 0 || n.midi !== arr[i - 1].midi);
    } else {
      notes = notesPerStringPattern({ root, scale, tuning: t, strings: sel, startFret: st.fret, notesPerString: nps, fretMin, fretMax: Math.min(24, fretMax + 5) });
    }
    if (!notes.length || notes[0].fret !== st.fret) continue;
    const fr = notes.map((n) => n.fret);
    const key = fr.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ startFret: st.fret, fretLo: Math.min(...fr), fretHi: Math.max(...fr), startNote: st.pc, startDegree: st.degree, notes });
  }
  return out.map((p, i) => ({ number: i + 1, ...p }));
}

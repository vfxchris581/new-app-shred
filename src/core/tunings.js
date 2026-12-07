// Tunings. Strings are listed from string 1 (highest pitch) to string N (lowest),
// matching how guitarists number strings ("string 1 = high E").
import { parseNote, midiName } from './notes.js';

const T = (id, name, notes) => ({ id, name, notes, midi: notes.map(parseNote) });

export const TUNINGS = Object.fromEntries([
  T('standard', 'E Standard', ['E4', 'B3', 'G3', 'D3', 'A2', 'E2']),
  T('eb-standard', 'Eb Standard', ['Eb4', 'Bb3', 'Gb3', 'Db3', 'Ab2', 'Eb2']),
  T('d-standard', 'D Standard', ['D4', 'A3', 'F3', 'C3', 'G2', 'D2']),
  T('c-standard', 'C Standard', ['C4', 'G3', 'Eb3', 'Bb2', 'F2', 'C2']),
  T('drop-d', 'Drop D', ['E4', 'B3', 'G3', 'D3', 'A2', 'D2']),
  T('drop-c-sharp', 'Drop C#', ['Eb4', 'Bb3', 'Gb3', 'Db3', 'Ab2', 'Db2']),
  T('drop-c', 'Drop C', ['D4', 'A3', 'F3', 'C3', 'G2', 'C2']),
  T('drop-b', 'Drop B', ['C#4', 'G#3', 'E3', 'B2', 'F#2', 'B1']),
  T('drop-a', 'Drop A', ['B3', 'F#3', 'D3', 'A2', 'E2', 'A1']),
  T('open-g', 'Open G', ['D4', 'B3', 'G3', 'D3', 'G2', 'D2']),
  T('open-d', 'Open D', ['D4', 'A3', 'F#3', 'D3', 'A2', 'D2']),
  T('dadgad', 'DADGAD', ['D4', 'A3', 'G3', 'D3', 'A2', 'D2']),
  T('seven-standard', '7-String B Standard', ['E4', 'B3', 'G3', 'D3', 'A2', 'E2', 'B1']),
  T('seven-drop-a', '7-String Drop A', ['E4', 'B3', 'G3', 'D3', 'A2', 'E2', 'A1']),
].map((t) => [t.id, Object.freeze(t)]));

/**
 * Create a tuning from note names (string 1 first). Accepts "E4 B3 G3 D3 A2 E2"
 * or an array. Also accepts low-to-high order if `lowToHigh` is true.
 */
export function customTuning(notes, { name = 'Custom', lowToHigh = false } = {}) {
  let arr = Array.isArray(notes) ? notes : String(notes).trim().split(/[\s,]+/);
  if (lowToHigh) arr = [...arr].reverse();
  const midi = arr.map(parseNote);
  if (midi.length < 1 || midi.length > 9) throw new Error('Tuning must have 1-9 strings');
  return { id: 'custom', name, notes: midi.map((m) => midiName(m)), midi };
}

export function getTuning(t) {
  if (!t) return TUNINGS.standard;
  if (typeof t === 'object' && Array.isArray(t.midi)) return t;
  if (TUNINGS[t]) return TUNINGS[t];
  return customTuning(t);
}

export function listTunings() {
  return Object.values(TUNINGS);
}

/** Validate a selected-string list against a tuning. Returns a sorted unique array (1-based). */
export function normalizeStrings(strings, tuning) {
  const n = getTuning(tuning).midi.length;
  const all = Array.from({ length: n }, (_, i) => i + 1);
  if (!strings || strings.length === 0) return all;
  const out = [...new Set(strings.map(Number))].sort((a, b) => a - b);
  for (const s of out) {
    if (!Number.isInteger(s) || s < 1 || s > n) throw new Error(`String ${s} does not exist on a ${n}-string tuning`);
  }
  return out;
}

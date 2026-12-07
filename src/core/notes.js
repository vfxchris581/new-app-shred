// Deterministic note / pitch utilities. No randomness, no AI.

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

// Roots conventionally written with flats.
const FLAT_ROOTS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb', 'D#m-not-used']);

/** Parse a note name such as "E", "F#", "Bb", "C##", "Ebb" into a pitch class 0-11. */
export function parsePitchClass(name) {
  if (typeof name === 'number') return mod12(name);
  const m = /^\s*([A-Ga-g])([#b♯♭x]*)\s*$/.exec(String(name));
  if (!m) throw new Error(`Invalid note name: ${name}`);
  let pc = LETTER_PC[m[1].toUpperCase()];
  for (const ch of m[2]) {
    if (ch === '#' || ch === '♯') pc += 1;
    else if (ch === 'x') pc += 2;
    else pc -= 1;
  }
  return mod12(pc);
}

/** Parse scientific pitch "E2", "C#4", "Bb3" into MIDI (C4 = 60). */
export function parseNote(name) {
  if (typeof name === 'number') return name;
  const m = /^\s*([A-Ga-g][#b♯♭x]*)(-?\d+)\s*$/.exec(String(name));
  if (!m) throw new Error(`Invalid note: ${name}`);
  const letter = m[1][0].toUpperCase();
  let semis = 0;
  for (const ch of m[1].slice(1)) semis += ch === '#' || ch === '♯' ? 1 : ch === 'x' ? 2 : -1;
  // Octave belongs to the letter (B#3 == C4, Cb4 == B3)
  return (parseInt(m[2], 10) + 1) * 12 + LETTER_PC[letter] + semis;
}

export function mod12(n) {
  return ((n % 12) + 12) % 12;
}

export function prefersFlats(root) {
  if (typeof root !== 'string') return false;
  const r = root.trim();
  return r.includes('b') || r.includes('♭') || FLAT_ROOTS.has(r);
}

export function pcName(pc, useFlats = false) {
  return (useFlats ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];
}

export function midiName(midi, useFlats = false) {
  return pcName(midi, useFlats) + (Math.floor(midi / 12) - 1);
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq) {
  return 69 + 12 * Math.log2(freq / 440);
}

/**
 * Spell a 7-note scale so each letter appears exactly once (e.g. F# harmonic minor -> E#).
 * Falls back to sharp/flat preference for non-heptatonic scales.
 */
export function spellPitchClasses(rootName, pcs) {
  const rootPc = parsePitchClass(rootName);
  const flats = prefersFlats(rootName);
  if (pcs.length !== 7) return pcs.map((pc) => pcName(pc, flats));
  const rootLetter = String(rootName).trim()[0].toUpperCase();
  const startIdx = LETTERS.indexOf(rootLetter);
  return pcs.map((pc, i) => {
    const letter = LETTERS[(startIdx + i) % 7];
    let diff = mod12(pc - LETTER_PC[letter]);
    if (diff > 6) diff -= 12;
    if (Math.abs(diff) > 2) return pcName(pc, flats); // pathological; keep readable
    const acc = diff === 0 ? '' : diff > 0 ? '#'.repeat(diff) : 'b'.repeat(-diff);
    return letter + acc;
  }).map((n, i) => (i === 0 && mod12(parsePitchClass(n)) !== rootPc ? pcName(rootPc, flats) : n));
}

export const INTERVAL_NAMES = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];

export function intervalName(semitones) {
  return INTERVAL_NAMES[mod12(semitones)];
}

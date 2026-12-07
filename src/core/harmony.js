// Deterministic harmony helpers: chords, diatonic triads, roman-numeral progressions.
import { parsePitchClass, mod12, pcName, prefersFlats } from './notes.js';
import { buildScale } from './scales.js';

const NUMERALS = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };

export const CHORD_TYPES = {
  maj: { suffix: '', intervals: [0, 4, 7] },
  min: { suffix: 'm', intervals: [0, 3, 7] },
  dim: { suffix: 'dim', intervals: [0, 3, 6] },
  aug: { suffix: '+', intervals: [0, 4, 8] },
  dom7: { suffix: '7', intervals: [0, 4, 7, 10] },
  min7: { suffix: 'm7', intervals: [0, 3, 7, 10] },
  maj7: { suffix: 'maj7', intervals: [0, 4, 7, 11] },
  dim7: { suffix: 'dim7', intervals: [0, 3, 6, 9] },
  m7b5: { suffix: 'm7b5', intervals: [0, 3, 6, 10] },
  sus2: { suffix: 'sus2', intervals: [0, 2, 7] },
  power: { suffix: '5', intervals: [0, 7] },
};

/** Parse a roman numeral like "i", "bVI", "V7", "viio", "#iv°" relative to a key root. */
export function numeralToChord(numeral, keyRoot) {
  const m = /^([b#]?)([ivIV]+)(o|°|dim|\+|7|m7|maj7|5)?$/.exec(numeral.trim());
  if (!m) throw new Error(`Bad roman numeral ${numeral}`);
  const [, acc, rn, q] = m;
  let semis = NUMERALS[rn.toUpperCase()];
  if (acc === 'b') semis -= 1;
  if (acc === '#') semis += 1;
  const upper = rn === rn.toUpperCase();
  let type = upper ? 'maj' : 'min';
  if (q === 'o' || q === '°' || q === 'dim') type = 'dim';
  else if (q === '+') type = 'aug';
  else if (q === '7') type = upper ? 'dom7' : 'min7';
  else if (q === 'm7') type = 'min7';
  else if (q === 'maj7') type = 'maj7';
  else if (q === '5') type = 'power';
  const rootPc = mod12(parsePitchClass(keyRoot) + semis);
  return makeChord(rootPc, type, prefersFlats(keyRoot) || acc === 'b', numeral);
}

export function makeChord(rootPc, type, useFlats = false, numeral = null) {
  const t = CHORD_TYPES[type];
  const pcs = t.intervals.map((i) => mod12(rootPc + i));
  return { rootPc, type, pcs, name: pcName(rootPc, useFlats) + t.suffix, numeral };
}

/** Diatonic triad (stacked thirds) built on a scale degree (0-based). */
export function diatonicTriad(root, scaleId, degree) {
  const sc = buildScale(root, scaleId);
  const n = sc.pcs.length;
  const pcs = [0, 2, 4].map((k) => sc.pcs[(degree + k) % n]);
  const third = mod12(pcs[1] - pcs[0]);
  const fifth = mod12(pcs[2] - pcs[0]);
  let type = 'maj';
  if (third === 3 && fifth === 7) type = 'min';
  else if (third === 3 && fifth === 6) type = 'dim';
  else if (third === 4 && fifth === 8) type = 'aug';
  else if (third !== 4 || fifth !== 7) type = third === 2 ? 'sus2' : 'maj';
  const chord = makeChord(pcs[0], type, prefersFlats(root));
  chord.pcs = pcs; // keep the actual stacked notes
  return chord;
}

/** All diatonic triads of a heptatonic scale. */
export function diatonicTriads(root, scaleId) {
  const sc = buildScale(root, scaleId);
  if (sc.pcs.length !== 7) return [];
  return sc.pcs.map((_, i) => diatonicTriad(root, scaleId, i));
}

/** Role of a pitch class over a chord: chord tone, available tension, or avoid/passing. */
export function noteRole(pc, chord, scalePcSet) {
  if (chord.pcs.includes(mod12(pc))) return 'chord';
  if (scalePcSet && scalePcSet.has(mod12(pc))) return 'scale';
  return 'chromatic';
}

export const PROGRESSIONS = {
  'i-V': ['i', 'V'],
  'i-bVI-bVII-i': ['i', 'bVI', 'bVII', 'i'],
  'i-iv-V-i': ['i', 'iv', 'V', 'i'],
  'i-bVI-bIII-bVII': ['i', 'bVI', 'bIII', 'bVII'],
  'i-bII': ['i', 'bII', 'i', 'bII'],
  'I-IV-I-V (blues)': ['I7', 'IV7', 'I7', 'V7'],
  'ii-V-I': ['iim7', 'V7', 'Imaj7', 'Imaj7'],
  'i-bVII-bVI-V': ['i', 'bVII', 'bVI', 'V'],
  'static i': ['i'],
};

export function progressionChords(name, keyRoot) {
  const p = PROGRESSIONS[name] || [name];
  return p.map((n) => numeralToChord(n, keyRoot));
}

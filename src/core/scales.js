// Deterministic scale dictionary. Every scale is a list of semitone offsets from the root.
import { parsePitchClass, mod12, spellPitchClasses, intervalName } from './notes.js';

const S = (id, name, category, intervals, extra = {}) => ({ id, name, category, intervals, ...extra });

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MELODIC_MINOR = [0, 2, 3, 5, 7, 9, 11];
const HARMONIC_MINOR = [0, 2, 3, 5, 7, 8, 11];
const HARMONIC_MAJOR = [0, 2, 4, 5, 7, 8, 11];

/** Rotate a parent scale to produce its nth mode (0-based). */
export function modeOf(parent, n) {
  const base = parent[n];
  return parent.map((_, i) => mod12(parent[(i + n) % parent.length] - base));
}

const MAJOR_MODE_NAMES = ['Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian'];
const MELODIC_MODE_NAMES = [
  'Melodic Minor', 'Dorian b2', 'Lydian Augmented', 'Lydian Dominant',
  'Mixolydian b6', 'Locrian #2', 'Altered (Super Locrian)',
];
const HARMONIC_MODE_NAMES = [
  'Harmonic Minor', 'Locrian #6', 'Ionian #5', 'Dorian #4 (Romanian Minor)',
  'Phrygian Dominant', 'Lydian #2', 'Super Locrian bb7',
];

const slug = (s) => s.toLowerCase().replace(/[()#]/g, (c) => (c === '#' ? 's' : '')).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const list = [
  // Basic
  S('major', 'Major', 'Basic', MAJOR),
  S('natural-minor', 'Natural Minor', 'Basic', modeOf(MAJOR, 5)),
  S('minor-pentatonic', 'Minor Pentatonic', 'Basic', [0, 3, 5, 7, 10]),
  S('major-pentatonic', 'Major Pentatonic', 'Basic', [0, 2, 4, 7, 9]),
  S('blues', 'Blues', 'Basic', [0, 3, 5, 6, 7, 10], { degreeLabels: ['1', 'b3', '4', 'b5', '5', 'b7'] }),
  S('major-blues', 'Major Blues', 'Basic', [0, 2, 3, 4, 7, 9], { degreeLabels: ['1', '2', 'b3', '3', '5', '6'] }),
  S('harmonic-minor', 'Harmonic Minor', 'Basic', HARMONIC_MINOR),
  S('melodic-minor', 'Melodic Minor', 'Basic', MELODIC_MINOR),

  // Shred / advanced
  S('diminished-wh', 'Diminished (Whole-Half)', 'Shred', [0, 2, 3, 5, 6, 8, 9, 11]),
  S('diminished-hw', 'Diminished (Half-Whole)', 'Shred', [0, 1, 3, 4, 6, 7, 9, 10]),
  S('whole-tone', 'Whole Tone', 'Shred', [0, 2, 4, 6, 8, 10]),
  S('phrygian-dominant', 'Phrygian Dominant', 'Shred', modeOf(HARMONIC_MINOR, 4)),
  S('lydian-dominant', 'Lydian Dominant', 'Shred', modeOf(MELODIC_MINOR, 3)),
  S('double-harmonic-major', 'Double Harmonic Major', 'Shred', [0, 1, 4, 5, 7, 8, 11]),
  S('hungarian-minor', 'Hungarian Minor', 'Shred', [0, 2, 3, 6, 7, 8, 11]),
  S('hungarian-major', 'Hungarian Major', 'Shred', [0, 3, 4, 6, 7, 9, 10]),
  S('neapolitan-minor', 'Neapolitan Minor', 'Shred', [0, 1, 3, 5, 7, 8, 11]),
  S('neapolitan-major', 'Neapolitan Major', 'Shred', [0, 1, 3, 5, 7, 9, 11]),
  S('altered', 'Altered Scale', 'Shred', modeOf(MELODIC_MINOR, 6)),
  S('locrian', 'Locrian', 'Shred', modeOf(MAJOR, 6)),
  S('super-locrian', 'Super Locrian', 'Shred', modeOf(MELODIC_MINOR, 6)),
  S('harmonic-major', 'Harmonic Major', 'Shred', HARMONIC_MAJOR),
  S('chromatic', 'Chromatic', 'Shred', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
  S('bebop-dominant', 'Bebop Dominant', 'Shred', [0, 2, 4, 5, 7, 9, 10, 11]),
  S('spanish-8-tone', 'Spanish 8-Tone', 'Shred', [0, 1, 3, 4, 5, 6, 8, 10]),
  S('augmented', 'Augmented (Symmetrical)', 'Shred', [0, 3, 4, 7, 8, 11]),

  // Japanese
  S('hirajoshi', 'Hirajoshi', 'Japanese', [0, 2, 3, 7, 8]),
  S('in-sen', 'In Sen', 'Japanese', [0, 1, 5, 7, 10]),
  S('in', 'In (Miyako-bushi)', 'Japanese', [0, 1, 5, 7, 8]),
  S('iwato', 'Iwato', 'Japanese', [0, 1, 5, 6, 10]),
  S('kumoi', 'Kumoi', 'Japanese', [0, 2, 3, 7, 9]),
  S('yo', 'Yo', 'Japanese', [0, 2, 5, 7, 9]),

  // Exotic
  S('persian', 'Persian', 'Exotic', [0, 1, 4, 5, 6, 8, 11]),
  S('enigmatic', 'Enigmatic', 'Exotic', [0, 1, 4, 6, 8, 10, 11]),
  S('egyptian', 'Egyptian (Suspended Pentatonic)', 'Exotic', [0, 2, 5, 7, 10]),
  S('prometheus', 'Prometheus', 'Exotic', [0, 2, 4, 6, 9, 10]),
  S('arabian', 'Arabian (Major Locrian)', 'Exotic', [0, 2, 4, 5, 6, 8, 10]),
  S('balinese-pelog', 'Pelog (Balinese)', 'Exotic', [0, 1, 3, 7, 8]),
];

MAJOR_MODE_NAMES.forEach((n, i) =>
  list.push(S(`mode-major-${slug(n)}`, n, 'Modes of Major', modeOf(MAJOR, i))));
MELODIC_MODE_NAMES.forEach((n, i) =>
  list.push(S(`mode-melodic-${slug(n)}`, n, 'Modes of Melodic Minor', modeOf(MELODIC_MINOR, i))));
HARMONIC_MODE_NAMES.forEach((n, i) =>
  list.push(S(`mode-harmonic-${slug(n)}`, n, 'Modes of Harmonic Minor', modeOf(HARMONIC_MINOR, i))));

const userScales = new Map();

export const SCALES = Object.fromEntries(list.map((s) => [s.id, Object.freeze(s)]));
export const SCALE_CATEGORIES = [...new Set(list.map((s) => s.category))];

export function listScales() {
  return [...list, ...userScales.values()];
}

/** Register a user-defined scale (from the user scale library). */
export function registerUserScale({ id, name, intervals }) {
  const iv = [...new Set(intervals.map(mod12))].sort((a, b) => a - b);
  if (iv[0] !== 0) iv.unshift(0);
  if (iv.length < 2) throw new Error('A scale needs at least two notes');
  const s = Object.freeze(S(id || `user-${slug(name)}`, name, 'User', iv));
  userScales.set(s.id, s);
  return s;
}

export function getScale(idOrName) {
  if (typeof idOrName === 'object' && idOrName?.intervals) return idOrName;
  const key = String(idOrName);
  if (SCALES[key]) return SCALES[key];
  if (userScales.has(key)) return userScales.get(key);
  const lower = key.toLowerCase();
  const found = listScales().find((s) => s.name.toLowerCase() === lower);
  if (!found) throw new Error(`Unknown scale: ${idOrName}`);
  return found;
}

/** Full deterministic description of a scale in a key. */
export function buildScale(root, scaleId) {
  const scale = getScale(scaleId);
  const rootPc = parsePitchClass(root);
  const pcs = scale.intervals.map((i) => mod12(rootPc + i));
  const names = spellPitchClasses(root, pcs);
  const degrees = scale.degreeLabels || scale.intervals.map(intervalName);
  return {
    root: String(root),
    rootPc,
    scale,
    pcs,
    pcSet: new Set(pcs),
    names,
    degrees,
    degreeOfPc(pc) {
      const i = pcs.indexOf(mod12(pc));
      return i < 0 ? null : degrees[i];
    },
  };
}

/** Do two scale/key pairs share these pitch classes? Returns common, onlyA, onlyB. */
export function compareScales(a, b) {
  const A = buildScale(a.root, a.scale);
  const B = buildScale(b.root, b.scale);
  return {
    common: A.pcs.filter((p) => B.pcSet.has(p)),
    onlyA: A.pcs.filter((p) => !B.pcSet.has(p)),
    onlyB: B.pcs.filter((p) => !A.pcSet.has(p)),
  };
}

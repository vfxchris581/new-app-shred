import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScale, listScales, getScale, registerUserScale } from '../src/core/scales.js';
import { parseNote, parsePitchClass } from '../src/core/notes.js';
import { getTuning, customTuning, normalizeStrings } from '../src/core/tunings.js';
import { scaleNotesOnFretboard, notesPerStringPattern, positionBox } from '../src/core/fretboard.js';

const names = (root, id) => buildScale(root, id).names.join(' ');

test('note parsing', () => {
  assert.equal(parseNote('C4'), 60);
  assert.equal(parseNote('E2'), 40);
  assert.equal(parseNote('Bb3'), 58);
  assert.equal(parsePitchClass('E#'), 5);
  assert.equal(parsePitchClass('Cb'), 11);
});

test('core scale spellings are correct', () => {
  assert.equal(names('C', 'major'), 'C D E F G A B');
  assert.equal(names('E', 'harmonic-minor'), 'E F# G A B C D#');
  assert.equal(names('F#', 'harmonic-minor'), 'F# G# A B C# D E#');
  assert.equal(names('E', 'phrygian-dominant'), 'E F G# A B C D');
  assert.equal(names('A', 'melodic-minor'), 'A B C D E F# G#');
  assert.equal(names('G', 'lydian-dominant'), 'G A B C# D E F');
  assert.equal(names('Bb', 'major'), 'Bb C D Eb F G A');
  assert.equal(names('E', 'natural-minor'), 'E F# G A B C D');
  assert.equal(names('A', 'hungarian-minor'), 'A B C D# E F G#');
  assert.equal(names('C', 'double-harmonic-major'), 'C Db E F G Ab B');
  assert.equal(names('E', 'neapolitan-minor'), 'E F G A B C D#');
  assert.equal(names('E', 'neapolitan-major'), 'E F G A B C# D#');
  assert.equal(names('B', 'locrian'), 'B C D E F G A');
});

test('non-heptatonic scales', () => {
  assert.deepEqual(buildScale('A', 'minor-pentatonic').pcs, [9, 0, 2, 4, 7]);
  assert.deepEqual(buildScale('A', 'blues').degrees, ['1', 'b3', '4', 'b5', '5', 'b7']);
  assert.equal(buildScale('C', 'whole-tone').pcs.length, 6);
  assert.deepEqual(buildScale('C', 'diminished-hw').pcs, [0, 1, 3, 4, 6, 7, 9, 10]);
  assert.deepEqual(buildScale('A', 'hirajoshi').pcs, [9, 11, 0, 4, 5]);
});

test('altered == super locrian, all seven modes of major and melodic minor exist', () => {
  assert.deepEqual(getScale('altered').intervals, getScale('super-locrian').intervals);
  assert.deepEqual(getScale('altered').intervals, [0, 1, 3, 4, 6, 8, 10]);
  const cats = listScales().reduce((m, s) => ((m[s.category] = (m[s.category] || 0) + 1), m), {});
  assert.equal(cats['Modes of Major'], 7);
  assert.equal(cats['Modes of Melodic Minor'], 7);
  assert.equal(cats['Modes of Harmonic Minor'], 7);
  // Each mode of the major scale is a rotation, so it contains the same pitch set as its parent key.
  const dorianD = buildScale('D', 'mode-major-dorian');
  assert.deepEqual([...dorianD.pcSet].sort((a, b) => a - b), [...buildScale('C', 'major').pcSet].sort((a, b) => a - b));
  const lydDomOfMelodic = buildScale('F', 'mode-melodic-lydian-dominant');
  assert.deepEqual([...lydDomOfMelodic.pcSet].sort((a, b) => a - b), [...buildScale('C', 'melodic-minor').pcSet].sort((a, b) => a - b));
});

test('user scales', () => {
  const s = registerUserScale({ name: 'My Scale', intervals: [0, 1, 4, 7, 10] });
  assert.equal(getScale(s.id).name, 'My Scale');
  assert.equal(names('E', s.id), 'E F G# B D');
});

test('tunings', () => {
  assert.deepEqual(getTuning('standard').midi, [64, 59, 55, 50, 45, 40]);
  assert.deepEqual(getTuning('drop-d').midi, [64, 59, 55, 50, 45, 38]);
  assert.deepEqual(getTuning('drop-c').midi, [62, 57, 53, 48, 43, 36]);
  assert.deepEqual(getTuning('d-standard').midi, [62, 57, 53, 48, 43, 38]);
  assert.deepEqual(customTuning('E2 A2 D3 G3 B3 E4', { lowToHigh: true }).midi, [64, 59, 55, 50, 45, 40]);
  assert.throws(() => normalizeStrings([7], 'standard'));
});

test('fretboard positions are correct in standard and drop tunings', () => {
  const notes = scaleNotesOnFretboard({ root: 'E', scale: 'minor-pentatonic', strings: [6], fretMax: 12 });
  assert.deepEqual(notes.map((n) => n.fret), [0, 3, 5, 7, 10, 12]);
  const drop = scaleNotesOnFretboard({ root: 'D', scale: 'major', tuning: 'drop-d', strings: [6], fretMax: 2 });
  assert.deepEqual(drop.map((n) => [n.fret, n.isRoot]), [[0, true], [2, false]]);
  // Every reported note really is open-string + fret and in the scale.
  const sc = buildScale('F#', 'phrygian-dominant');
  for (const n of scaleNotesOnFretboard({ root: 'F#', scale: 'phrygian-dominant', tuning: 'drop-c' })) {
    assert.equal(n.midi, getTuning('drop-c').midi[n.string - 1] + n.fret);
    assert.ok(sc.pcSet.has(n.midi % 12));
  }
});

test('string selection is strict (strings 1, 2, 4 only)', () => {
  const notes = scaleNotesOnFretboard({ root: 'A', scale: 'natural-minor', strings: [2, 4, 1] });
  assert.ok(notes.length > 0);
  assert.deepEqual([...new Set(notes.map((n) => n.string))].sort(), [1, 2, 4]);
  const pat = notesPerStringPattern({ root: 'A', scale: 'natural-minor', strings: [1, 2, 4], startFret: 5 });
  assert.ok(pat.every((n) => [1, 2, 4].includes(n.string)));
});

test('3-notes-per-string E major from fret 0 is the classic pattern', () => {
  const pat = notesPerStringPattern({ root: 'E', scale: 'major', startFret: 0, notesPerString: 3 });
  assert.equal(pat.length, 18);
  assert.deepEqual(pat.slice(0, 3).map((n) => [n.string, n.fret]), [[6, 0], [6, 2], [6, 4]]);
  assert.deepEqual(pat.slice(3, 6).map((n) => [n.string, n.fret]), [[5, 0], [5, 2], [5, 4]]);
  // Strictly ascending pitch and every string group uses 3 notes
  for (let i = 1; i < pat.length; i++) assert.ok(pat[i].midi > pat[i - 1].midi);
  for (const s of [1, 2, 3, 4, 5, 6]) assert.equal(pat.filter((n) => n.string === s).length, 3);
});

test('4-notes-per-string and stretch stay playable', () => {
  const pat = notesPerStringPattern({ root: 'A', scale: 'harmonic-minor', startFret: 5, notesPerString: 4 });
  for (const s of new Set(pat.map((n) => n.string))) {
    const fr = pat.filter((n) => n.string === s).map((n) => n.fret);
    assert.ok(Math.max(...fr) - Math.min(...fr) <= 7, `stretch on string ${s}: ${fr}`);
  }
});

test('position box covers window', () => {
  const box = positionBox({ root: 'A', scale: 'minor-pentatonic', position: 5 });
  assert.ok(box.every((n) => n.fret >= 4 && n.fret <= 9));
  assert.equal(box.filter((n) => n.isRoot && n.fret === 5).length, 2); // strings 1 and 6
});

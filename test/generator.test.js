import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLick, generatePlayableLick, explainLick } from '../src/core/generator.js';
import { STYLES, TECHNIQUES, SWITCH_MODES } from '../src/core/styles.js';
import { buildScale } from '../src/core/scales.js';
import { getTuning } from '../src/core/tunings.js';
import { validateLick } from '../src/core/playability.js';
import { PPQ, msPerNote, notesPerSecond, equivalentBpm } from '../src/core/rhythm.js';
import { numeralToChord, diatonicTriads } from '../src/core/harmony.js';

const mod12 = (n) => ((n % 12) + 12) % 12;

test('tempo math', () => {
  assert.equal(msPerNote(120, 4), 125);
  assert.equal(notesPerSecond(150, 6), 15);
  assert.equal(equivalentBpm(120, 4, 6), 80);
  assert.equal(PPQ % 7, 0);
  assert.equal(PPQ % 5, 0);
});

test('harmony', () => {
  assert.equal(numeralToChord('V', 'E').name, 'B');
  assert.equal(numeralToChord('bVI', 'E').name, 'C');
  assert.equal(numeralToChord('iv', 'A').name, 'Dm');
  assert.deepEqual(diatonicTriads('E', 'harmonic-minor').map((c) => c.type), ['min', 'dim', 'aug', 'min', 'maj', 'maj', 'dim']);
});

test('generated licks use ONLY the selected strings (strings 2, 4 and 1)', () => {
  for (let seed = 0; seed < 300; seed++) {
    const tech = Object.keys(TECHNIQUES)[seed % 14];
    const lick = generateLick({ strings: [2, 4, 1], seed, techniques: [tech], difficulty: 1 + (seed % 5), bars: 2 });
    for (const n of lick.notes) assert.ok([1, 2, 4].includes(n.string), `${tech} used string ${n.string}`);
  }
});

test('every style x technique x string set is playable and in-key', () => {
  const sets = [[1, 2, 3, 4, 5, 6], [1, 2, 4], [1], [3, 4], [1, 3, 5], [4, 5, 6]];
  let count = 0;
  for (const style of Object.keys(STYLES)) {
    for (const tech of Object.keys(TECHNIQUES)) {
      for (const strings of sets) {
        const seed = count++ * 31 + 7;
        const lick = generateLick({ key: 'A', scales: [{ scale: 'harmonic-minor' }], style, techniques: [tech], strings, seed, difficulty: 1 + (seed % 5), tuning: seed % 2 ? 'drop-c' : 'standard', bars: 2 });
        assert.ok(lick.validation.ok, `${style}/${tech}/${strings}: ${lick.validation.errors[0]}`);
        const t = getTuning(lick.tuning);
        const sc = buildScale('A', 'harmonic-minor');
        for (const n of lick.notes) {
          assert.equal(n.midi, t.midi[n.string - 1] + n.fret);
          if (n.role !== 'chromatic') assert.ok(sc.pcSet.has(mod12(n.midi)), `${style}/${tech}: ${n.midi} not in A harmonic minor`);
        }
      }
    }
  }
});

test('rhythm fills every bar exactly, with no overlaps', () => {
  for (let seed = 0; seed < 100; seed++) {
    const ts = [[4, 4], [3, 4], [5, 4], [7, 4]][seed % 4];
    const lick = generateLick({ seed, timeSignature: ts, bars: 1 + (seed % 4), techniques: [Object.keys(TECHNIQUES)[seed % 14]], difficulty: 1 + (seed % 5) });
    let t = 0;
    for (const n of lick.notes) {
      assert.equal(n.start, t, `gap/overlap at ${t}`);
      t += n.dur;
    }
    assert.equal(t, lick.totalTicks);
    assert.equal(lick.totalTicks, ts[0] * PPQ * lick.bars);
    // Tuplet beats contain exactly `sub` notes.
    const perBeat = new Map();
    for (const n of lick.notes) if (n.sub > 1) perBeat.set(n.beat, (perBeat.get(n.beat) || 0) + 1);
    for (const [beat, c] of perBeat) assert.equal(c, lick.notes.find((n) => n.beat === beat).sub);
  }
});

test('difficulty and tempo cap picking speed', () => {
  const lick = generateLick({ tempo: 200, difficulty: 1, seed: 1, techniques: ['alternate'], bars: 4 });
  for (const n of lick.notes) assert.ok((200 / 60) * n.sub <= 7 + 1e-9);
});

test('seeds are reproducible', () => {
  const a = generateLick({ seed: 42, bars: 4 });
  const b = generateLick({ seed: 42, bars: 4 });
  assert.deepEqual(a.notes, b.notes);
});

test('phrases resolve: final note is the tonic (or bends into it)', () => {
  for (let seed = 0; seed < 80; seed++) {
    const lick = generateLick({ key: 'E', seed, bars: 2, techniques: [Object.keys(TECHNIQUES)[seed % 14]] });
    const last = lick.notes[lick.notes.length - 1];
    assert.equal(mod12(last.bend ? last.bend.target : last.midi), 4, `seed ${seed}`);
    assert.ok(last.cadence);
  }
});

test('picking directions: alternate strictly alternates, sweeps follow string direction, legato is unpicked', () => {
  const alt = generateLick({ seed: 3, techniques: ['alternate'], bars: 2, style: 'heavy-metal' });
  const picked = alt.notes.filter((n) => n.pick);
  for (let i = 1; i < picked.length; i++) if (picked[i].technique === 'alternate' && picked[i - 1].technique === 'alternate') assert.notEqual(picked[i].pick, picked[i - 1].pick);
  const sw = generateLick({ seed: 3, techniques: ['sweep'], bars: 2, difficulty: 5 });
  const ns = sw.notes;
  for (let i = 1; i < ns.length; i++) {
    if (ns[i].technique !== 'sweep' || !ns[i].pick || ns[i - 1].technique !== 'sweep' || ns[i].string === ns[i - 1].string) continue;
    assert.equal(ns[i].pick, ns[i].string < ns[i - 1].string ? 'D' : 'U');
  }
  const leg = generateLick({ seed: 9, techniques: ['legato'], bars: 2 });
  assert.ok(leg.notes.some((n) => n.legato));
  for (const n of leg.notes) if (n.legato) assert.equal(n.pick, null);
  const down = generateLick({ seed: 9, techniques: ['down'], bars: 2, style: 'thrash' });
  for (const n of down.notes) if (n.pick) assert.equal(n.pick, 'D');
});

test('tapping produces tap notes with legato follow-ups', () => {
  const lick = generateLick({ seed: 11, techniques: ['tapping'], bars: 2, style: '80s-shred' });
  assert.ok(lick.notes.some((n) => n.tap));
  assert.ok(lick.validation.ok);
});

test('multi-scale: switching modes follow the requested grid', () => {
  const scales = [{ scale: 'minor-pentatonic' }, { scale: 'major' }, { scale: 'harmonic-minor' }];
  const beat = generateLick({ seed: 1, scales, switchMode: 'beat', bars: 2 });
  assert.deepEqual(beat.scaleTimeline, [0, 1, 2, 0, 1, 2, 0, 1]);
  const two = generateLick({ seed: 1, scales, switchMode: '2beats', bars: 2 });
  assert.deepEqual(two.scaleTimeline, [0, 0, 1, 1, 2, 2, 0, 0]);
  const bar = generateLick({ seed: 1, scales, switchMode: 'bar', bars: 3 });
  assert.deepEqual(bar.scaleTimeline, [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]);
  const phrase = generateLick({ seed: 1, scales, switchMode: 'phrase', bars: 4 });
  assert.deepEqual(phrase.scaleTimeline, [...Array(8).fill(0), ...Array(8).fill(1)]);
  const rnd = generateLick({ seed: 1, scales, switchMode: 'random', bars: 4 });
  assert.ok(new Set(rnd.scaleTimeline).size >= 2);
});

test('multi-scale: notes on each beat belong to that beat\'s scale', () => {
  const scales = [{ scale: 'natural-minor' }, { scale: 'harmonic-minor' }, { scale: 'phrygian-dominant' }, { scale: 'minor-pentatonic' }];
  for (const mode of Object.keys(SWITCH_MODES)) {
    for (let seed = 0; seed < 20; seed++) {
      const lick = generateLick({ key: 'E', seed, scales, switchMode: mode, bars: 4, techniques: ['alternate', 'legato', 'sweep'] });
      assert.ok(lick.validation.ok, lick.validation.errors[0]);
      for (const n of lick.notes) {
        const sc = buildScale('E', scales[n.scaleIdx].scale);
        if (n.role !== 'chromatic') assert.ok(sc.pcSet.has(mod12(n.midi)), `${mode}: ${n.midi} outside ${scales[n.scaleIdx].scale}`);
      }
    }
  }
});

test('AI transitions: phrases start and resolve in the home scale and use the colour scale over V', () => {
  const scales = [{ scale: 'natural-minor' }, { scale: 'harmonic-minor' }];
  const lick = generateLick({ key: 'E', seed: 5, scales, switchMode: 'ai', bars: 4, progression: 'i-iv-V-i' });
  const tl = lick.scaleTimeline;
  assert.equal(tl[7], 0); // cadence of phrase 1
  assert.equal(tl[15], 0); // final cadence
  // Bar 3 is the V chord (B major, needs D#): harmonic minor must be chosen there.
  assert.ok(tl.slice(8, 12).some((x) => x === 1));
});

test('custom tunings respected', () => {
  const lick = generateLick({ tuning: 'drop-c', seed: 2, strings: [6, 5] });
  const t = getTuning('drop-c');
  for (const n of lick.notes) assert.equal(n.midi, t.midi[n.string - 1] + n.fret);
  const custom = generateLick({ tuning: { name: 'Mine', midi: [65, 60, 55, 50, 45, 38] }, seed: 2 });
  assert.ok(validateLick(custom).ok);
});

test('fret range respected', () => {
  for (let seed = 0; seed < 100; seed++) {
    const lick = generateLick({ seed, fretMin: 7, fretMax: 15, position: 7, techniques: [Object.keys(TECHNIQUES)[seed % 14]] });
    for (const n of lick.notes) assert.ok((n.fret >= 7 || n.fret === 0) && n.fret <= 15, `fret ${n.fret} (${n.technique})`);
  }
});

test('explainLick and generatePlayableLick', () => {
  const lick = generatePlayableLick({ seed: 8 });
  assert.ok(lick.validation.ok);
  const ex = explainLick(lick);
  assert.ok(ex.length >= 2 && /Resolves on/.test(ex[ex.length - 1]));
});

test('AI transitions use every scale the player chose', () => {
  const scales = [{ scale: 'minor-pentatonic' }, { scale: 'major' }, { scale: 'harmonic-minor' }];
  for (let seed = 0; seed < 30; seed++) {
    const lick = generateLick({ key: 'E', seed, scales, switchMode: 'ai', bars: 2 });
    assert.equal(new Set(lick.scaleTimeline).size, 3, `seed ${seed}: ${lick.scaleTimeline}`);
    assert.ok(lick.validation.ok);
  }
});

test('notes-per-string option and locked positions', async () => {
  const { scalePositions } = await import('../src/core/fretboard.js');
  const pos = scalePositions({ root: 'E', scale: 'major', notesPerString: 3 });
  assert.deepEqual(pos.slice(0, 7).map((p) => p.startFret), [0, 2, 4, 5, 7, 9, 11]);
  assert.deepEqual(pos.slice(0, 7).map((p) => p.startDegree), ['1', '2', '3', '4', '5', '6', '7']);
  const four = scalePositions({ root: 'A', scale: 'harmonic-minor', notesPerString: 4, strings: [1, 2, 3, 4] });
  for (const p of four) for (const s of new Set(p.notes.map((n) => n.string))) assert.ok(p.notes.filter((n) => n.string === s).length <= 4);

  for (const nps of [2, 3, 4]) {
    for (let seed = 0; seed < 25; seed++) {
      const p = scalePositions({ root: 'E', scale: 'major', notesPerString: nps })[seed % 7];
      const lick = generateLick({ key: 'E', scales: [{ scale: 'major' }], seed, notesPerString: nps, position: p.startFret, lockPosition: true, techniques: ['alternate', 'legato', 'economy'], bars: 2, difficulty: 4 });
      assert.ok(lick.validation.ok, lick.validation.errors[0]);
      assert.equal(lick.notesPerString, nps);
      // Locked: no note strays more than a stretch away from the chosen position.
      const lo = Math.max(0, p.fretLo - 2);
      const hi = nps === 2 ? p.startFret + 6 : p.fretHi + 2;
      for (const n of lick.notes) if (!n.tap && n.fret > 0) assert.ok(n.fret >= lo && n.fret <= hi, `nps ${nps} pos ${p.startFret}: fret ${n.fret}`);
    }
  }
});

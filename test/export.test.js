import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLick } from '../src/core/generator.js';
import { TECHNIQUES } from '../src/core/styles.js';
import { writeGP5, readGP5 } from '../src/export/gp5.js';
import { writeMIDI, readMIDI } from '../src/export/midi.js';
import { writeMusicXML } from '../src/export/musicxml.js';
import { lickToScore, concatLicks, layoutScore, durToNotation } from '../src/export/score.js';
import { exportScore } from '../src/export/index.js';
import { PPQ } from '../src/core/rhythm.js';

const licks = Object.keys(TECHNIQUES).map((t, i) => generateLick({ seed: 100 + i, techniques: [t], bars: 2, difficulty: 1 + (i % 5), tuning: i % 3 ? 'standard' : 'drop-c', timeSignature: [[4, 4], [3, 4], [7, 4]][i % 3] }));

test('durations map to notation', () => {
  assert.deepEqual(durToNotation(PPQ / 4), { value: 16, dotted: false, tuplet: null });
  const six = durToNotation(PPQ / 6); // 16th triplet == sextuplet 16th
  assert.equal((PPQ * 4 / six.value) * six.tuplet.times / six.tuplet.enters, PPQ / 6);
  assert.deepEqual(durToNotation(PPQ / 6, { value: 16, tuplet: { enters: 6, times: 4 } }).tuplet, { enters: 6, times: 4 });
  assert.deepEqual(durToNotation(PPQ / 7).tuplet, { enters: 7, times: 4 });
  assert.deepEqual(durToNotation(PPQ / 5).tuplet, { enters: 5, times: 4 });
  assert.deepEqual(durToNotation(PPQ / 3), { value: 8, dotted: false, tuplet: { enters: 3, times: 2 } });
  assert.deepEqual(durToNotation(PPQ * 1.5), { value: 4, dotted: true, tuplet: null });
});

test('GP5 round trip preserves tuning, strings, frets, durations, tempo, time signature, picking, legato, bends, taps', () => {
  for (const lick of licks) {
    const bytes = writeGP5(lickToScore(lick));
    const gp = readGP5(bytes);
    assert.equal(gp.tempo, lick.tempo);
    assert.deepEqual(gp.timeSignature, lick.timeSignature);
    assert.deepEqual(gp.tracks[0].tuning, lick.tuning.midi);
    assert.equal(gp.tracks[0].bars.length, lick.bars);
    const beats = gp.tracks[0].bars.flat();
    assert.equal(beats.length, lick.notes.length);
    beats.forEach((b, i) => {
      const n = lick.notes[i];
      assert.equal(b.notes.length, 1);
      assert.equal(b.notes[0].string, n.string);
      assert.equal(b.notes[0].fret, n.fret);
      assert.equal(b.value, n.value);
      assert.equal(b.tuplet ?? null, n.tuplet ? n.tuplet.enters : null);
      assert.equal(b.pick ?? null, n.pick);
      assert.equal(!!b.tap, !!n.tap);
      if (n.bend) assert.equal(b.notes[0].bend, n.bend.semitones * 50);
      const next = lick.notes[i + 1];
      assert.equal(!!b.notes[0].hammer, !!(next && next.legato && next.string === n.string), `hammer flag at ${i}`);
      if (n.slide) assert.equal(b.notes[0].slide, 1);
    });
    // Per-bar duration totals are exactly one bar.
    for (const bar of gp.tracks[0].bars) {
      const q = bar.reduce((s, b) => s + (4 / b.value) * (b.dotted ? 1.5 : 1) * (b.tuplet ? (b.tuplet === 3 ? 2 : 4) / b.tuplet : 1), 0);
      assert.ok(Math.abs(q - lick.timeSignature[0]) < 1e-9);
    }
  }
});

test('GP5 multi-track and joined licks', () => {
  const a = licks[0];
  const b = generateLick({ seed: 1, bars: 1 });
  const joined = concatLicks([a, b]);
  assert.equal(joined.bars, 3);
  const two = { ...lickToScore(a), tracks: [lickToScore(a).tracks[0], { ...lickToScore(a).tracks[0], name: 'Harmony' }] };
  const gp = readGP5(writeGP5(two));
  assert.equal(gp.tracks.length, 2);
  assert.equal(gp.tracks[1].name, 'Harmony');
  // shorter track padded with rests
  const pad = { ...lickToScore(a), bars: 3 };
  const gp3 = readGP5(writeGP5(pad));
  assert.equal(gp3.tracks[0].bars.length, 3);
  assert.ok(gp3.tracks[0].bars[2].every((x) => x.rest));
});

test('MIDI contains every note with the right timing, tempo and time signature', () => {
  for (const lick of licks) {
    const m = readMIDI(writeMIDI(lickToScore(lick)));
    assert.equal(m.format, 1);
    assert.equal(m.ppq, PPQ);
    const tempo = m.tracks[0].find((e) => e.meta === 0x51).data;
    assert.equal(Math.round(60000000 / ((tempo[0] << 16) | (tempo[1] << 8) | tempo[2])), lick.tempo);
    assert.equal(m.tracks[0].find((e) => e.meta === 0x58).data[0], lick.timeSignature[0]);
    const ons = m.tracks[1].filter((e) => e.type === 0x90 && e.d2 > 0);
    assert.equal(ons.length, lick.notes.length);
    ons.forEach((e, i) => { assert.equal(e.d1, lick.notes[i].midi); assert.equal(e.tick, Math.round(lick.notes[i].start)); });
  }
});

test('MusicXML is well-formed and carries tab information', () => {
  for (const lick of licks) {
    const xml = writeMusicXML(lickToScore(lick));
    assert.ok(xml.startsWith('<?xml'));
    const notes = xml.match(/<note>/g).length;
    assert.equal(notes, lick.notes.length);
    assert.equal((xml.match(/<string>/g) || []).length, lick.notes.length);
    assert.equal((xml.match(/<staff-tuning /g) || []).length, lick.tuning.midi.length);
    // Balanced tags (simple well-formedness check)
    const stack = [];
    for (const m of xml.matchAll(/<(\/?)([a-zA-Z-]+)[^>]*?(\/?)>/g)) {
      if (m[0].startsWith('<?') || m[0].startsWith('<!')) continue;
      if (m[3]) continue;
      if (m[1]) assert.equal(stack.pop(), m[2]); else stack.push(m[2]);
    }
    assert.equal(stack.length, 0);
    const tStart = (xml.match(/<tuplet type="start"/g) || []).length;
    const tStop = (xml.match(/<tuplet type="stop"/g) || []).length;
    assert.equal(tStart, tStop);
    const hs = (xml.match(/<(hammer-on|pull-off) type="start"/g) || []).length;
    const he = (xml.match(/<(hammer-on|pull-off) type="stop"/g) || []).length;
    assert.equal(hs, he);
  }
});

test('exportScore entry point', () => {
  for (const f of ['gp5', 'musicxml', 'midi']) {
    const r = exportScore(licks[1], f);
    assert.ok(r.bytes.length > 100);
  }
  assert.throws(() => exportScore(licks[1], 'gpx'));
});

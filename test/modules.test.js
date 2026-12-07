import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExercise, EXERCISES, createProgression, advance, computeStats } from '../src/core/trainer.js';
import { yin, detectOnsets, transcribe, scorePerformance, expectedTimes } from '../src/core/analysis.js';
import { findWeaknesses, dailyRoutine, recommendScales, answerQuestion, explainNoteOverChord, scalesForChord, relateScales } from '../src/core/coach.js';
import { Library, Store, memoryAdapter } from '../src/core/library.js';
import { midiToFreq } from '../src/core/notes.js';

const SR = 44100;

/** Synthesize plucked notes (decaying harmonics) at given times. */
function synth(notes, seconds, { noise = 0, levels } = {}) {
  const out = new Float32Array(Math.ceil(seconds * SR));
  notes.forEach((n, k) => {
    const f = midiToFreq(n.midi);
    const amp = levels ? levels[k % levels.length] : 0.5;
    const s0 = Math.floor(n.time * SR);
    for (let i = 0; i < SR * 0.25 && s0 + i < out.length; i++) {
      const t = i / SR;
      const env = Math.exp(-t * 12) * Math.min(1, i / 30);
      out[s0 + i] += amp * env * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t));
    }
  });
  if (noise) for (let i = 0; i < out.length; i++) out[i] += (Math.random() * 2 - 1) * noise;
  return out;
}

test('every speed exercise builds, is playable and fills the bars', () => {
  for (const type of Object.keys(EXERCISES)) {
    for (const sub of [3, 4, 5, 6, 7]) {
      const ex = buildExercise({ type, sub, bars: 2, startFret: 5 });
      assert.equal(ex.notes.length, 2 * 4 * sub);
      assert.ok(ex.validation.ok, `${type}/${sub}: ${ex.validation.errors[0]}`);
    }
  }
  const single = buildExercise({ type: 'scale-3nps', strings: [1, 2, 4] });
  const full = buildExercise({ type: 'chromatic-1234' });
  assert.ok(new Set(full.notes.map((n) => n.string)).size === 6, 'default pass covers every string');
  assert.ok(single.notes.every((n) => [1, 2, 4].includes(n.string)));
  const alt = buildExercise({ type: 'chromatic-1234' });
  alt.notes.forEach((n, i) => assert.equal(n.pick, i % 2 ? 'U' : 'D'));
});

test('speed progression moves up on clean passes and backs off on sloppy ones', () => {
  let p = createProgression({ startBpm: 100, targetBpm: 108, step: 4, passesPerStep: 2 });
  p = advance(p, 0.95); assert.equal(p.bpm, 100);
  p = advance(p, 0.95); assert.equal(p.bpm, 104);
  p = advance(p, 0.95); p = advance(p, 0.95); assert.equal(p.bpm, 108);
  p = advance(p, 0.5); p = advance(p, 0.5); assert.equal(p.bpm, 103);
  assert.equal(p.history.length, 6);
  assert.throws(() => createProgression({ startBpm: 120, targetBpm: 100 }));
});

test('practice statistics', () => {
  const s = [
    { date: '2026-12-01T10:00:00Z', seconds: 600, technique: 'alternate', bpm: 120, sub: 4, accuracy: 0.95, timingStdMs: 10 },
    { date: '2026-12-02T10:00:00Z', seconds: 900, technique: 'alternate', bpm: 132, sub: 4, accuracy: 0.92, timingStdMs: 12 },
    { date: '2026-12-03T10:00:00Z', seconds: 300, technique: 'sweep', bpm: 90, sub: 6, accuracy: 0.7, timingStdMs: 25 },
    { date: '2026-12-03T11:00:00Z', seconds: 300, technique: 'alternate', bpm: 140, sub: 4, accuracy: 0.91 },
  ];
  const st = computeStats(s);
  assert.equal(st.maxCleanBpm, 140);
  assert.equal(st.totalSeconds, 2100);
  assert.equal(st.streakDays, 3);
  assert.ok(st.improvementNpsPerDay > 0);
  assert.equal(st.byTechnique.sweep.maxCleanBpm, 0);
  const weak = findWeaknesses(st);
  assert.equal(weak[0].area, 'sweep');
  const routine = dailyRoutine(st, { minutes: 30 });
  assert.ok(routine.some((r) => r.technique === 'sweep'));
  const total = routine.reduce((a, r) => a + r.minutes, 0);
  assert.ok(total >= 25 && total <= 36, `routine ${total} minutes`);
  assert.equal(findWeaknesses(computeStats([]))[0].area, 'getting-started');
});

test('YIN detects guitar pitches', () => {
  for (const midi of [40, 45, 52, 64, 76, 88]) {
    const buf = synth([{ time: 0, midi }], 0.1).subarray(200, 200 + 2048);
    const r = yin(buf, SR);
    assert.ok(r, `no pitch for ${midi}`);
    assert.ok(Math.abs(69 + 12 * Math.log2(r.freq / 440) - midi) < 0.3, `midi ${midi} -> ${r.freq}`);
  }
});

test('onset detection and transcription at shred speed (16ths @ 140 BPM)', () => {
  const bpm = 140;
  const exp = Array.from({ length: 24 }, (_, i) => ({ time: 0.2 + (i * 60) / bpm / 4, midi: [64, 66, 67, 69][i % 4] }));
  const audio = synth(exp, 3, { noise: 0.002 });
  const tr = transcribe(audio, SR);
  assert.ok(Math.abs(tr.length - exp.length) <= 1, `found ${tr.length}`);
  const res = scorePerformance(exp, tr, { bpm, sub: 4 });
  assert.ok(res.hitRate >= 0.95, `hit rate ${res.hitRate}`);
  assert.ok(res.noteAccuracy >= 0.9, `note accuracy ${res.noteAccuracy}`);
  assert.ok(Math.abs(res.meanErrorMs) < 15, `mean error ${res.meanErrorMs}`);
  assert.ok(res.accuracy > 0.85);
});

test('scoring catches late playing, misses, noise and weak upstrokes', () => {
  const exp = Array.from({ length: 16 }, (_, i) => ({ time: i * 0.125, midi: 60 }));
  const late = exp.map((e) => ({ time: e.time + 0.03, midi: 60, level: 1 }));
  const r1 = scorePerformance(exp, late);
  assert.ok(r1.meanErrorMs > 25);
  assert.ok(r1.feedback.some((f) => /behind/.test(f)));
  const missing = exp.filter((_, i) => i % 4 !== 3).map((e) => ({ ...e, level: 1 }));
  const r2 = scorePerformance(exp, missing);
  assert.equal(r2.missed, 4);
  const weakUp = exp.map((e, i) => ({ ...e, level: i % 2 ? 0.4 : 1 }));
  const r3 = scorePerformance(exp, weakUp);
  assert.ok(r3.feedback.some((f) => /upstrokes are weaker/.test(f)));
  const noisy = [...exp.map((e) => ({ ...e, level: 1 })), ...exp.slice(0, 5).map((e) => ({ time: e.time + 0.06, midi: 50, level: 0.3 }))];
  const r4 = scorePerformance(exp, noisy);
  assert.equal(r4.extraNotes, 5);
  const wrong = exp.map((e) => ({ ...e, midi: 62, level: 1 }));
  assert.ok(scorePerformance(exp, wrong).noteAccuracy === 0);
  const t = expectedTimes({ notes: [{ start: 0, midi: 60 }, { start: 420, midi: 62 }] }, 120, 4);
  assert.deepEqual(t.map((x) => x.time), [2, 2.25]);
});

test('coach answers theory questions from the theory engine', () => {
  assert.match(answerQuestion('What notes are in E Phrygian Dominant?').answer, /E F G# A B C D/);
  assert.match(answerQuestion('What notes are in F# harmonic minor').answer, /E#/);
  assert.match(answerQuestion('Why does C work over Am?').answer, /chord tone/);
  assert.match(answerQuestion('why does F work over E7').answer, /b9/);
  assert.match(answerQuestion('What scale over B7?').answer, /Mixolydian|Phrygian Dominant/);
  assert.match(answerQuestion('Difference between A natural minor and A harmonic minor').answer, /G#/);
  assert.match(answerQuestion('How do I improve my sweep picking?').answer, /Sweep/);
  assert.match(answerQuestion('How are modes related?').answer, /parent/);
  assert.equal(answerQuestion('what is the weather').answer, null);
  assert.match(explainNoteOverChord('D#', 'E'), /tension|7th/);
  assert.ok(scalesForChord('Am7').some((s) => /Dorian/.test(s)));
  assert.deepEqual(relateScales('A', 'natural-minor', 'harmonic-minor').changedDegrees, ['b7→7']);
  assert.equal(recommendScales(['minor-pentatonic']).length, 3);
});

test('library: folders, save, rename, move, search, export/import', () => {
  const lib = new Library();
  const f = lib.createFolder('Neoclassical');
  const it = lib.save({ type: 'lick', name: 'Run 1', data: { notes: [1, 2] }, folderId: f.id, notes: 'fast', tags: ['hm'] });
  assert.equal(lib.list({ folderId: f.id }).length, 1);
  assert.equal(lib.list({ query: 'fast' }).length, 1);
  lib.update(it.id, { name: 'Run A', folderId: 'root' });
  assert.equal(lib.get(it.id).name, 'Run A');
  assert.throws(() => lib.save({ type: 'nope', name: 'x' }));
  const bundle = lib.exportItems([it.id]);
  const lib2 = new Library();
  lib2.importBundle(JSON.parse(JSON.stringify(bundle)));
  assert.equal(lib2.items[0].name, 'Run A');
  lib.deleteFolder(f.id);
  assert.throws(() => lib.deleteFolder('root'));
  const round = Library.fromJSON(JSON.stringify(lib.toJSON()));
  assert.equal(round.items.length, 1);
});

test('store: autosave, backup and crash recovery', () => {
  const a = memoryAdapter();
  const s1 = new Store(a);
  const r1 = s1.load();
  assert.equal(r1.crashed, false);
  s1.library.save({ type: 'lick', name: 'Keep me', data: {} });
  s1.saveNow();
  s1.journal({ page: 'generator', lick: { title: 'unsaved' } });
  // Simulate crash: lock left behind, no close().
  const s2 = new Store(a);
  const r2 = s2.load();
  assert.equal(r2.crashed, true);
  assert.equal(r2.recovery.state.lick.title, 'unsaved');
  assert.equal(r2.library.items[0].name, 'Keep me');
  s2.close();
  const r3 = new Store(a).load();
  assert.equal(r3.crashed, false);
  // Corrupted main file falls back to the backup.
  s2.library.save({ type: 'lick', name: 'Second', data: {} });
  s2.saveNow();
  a.write('library.json', '{corrupt');
  const r4 = new Store(a).load();
  assert.ok(r4.recoveredFromBackup);
  assert.equal(r4.library.items[0].name, 'Keep me');
});

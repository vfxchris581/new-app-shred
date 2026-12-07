// Picking Speed Trainer: exercises or any lick, metronome with subdivisions, automatic BPM
// ladder, optional audio analysis of your playing, and session tracking.
import { h, field, rootSelect, scaleSelect, numberEl, selectEl, card, toast, stringPicker, fmtTime } from '../ui.js';
import { buildExercise, EXERCISES, createProgression, advance } from '../../../src/core/trainer.js';
import { SUBDIVISIONS, notesPerSecond, PPQ } from '../../../src/core/rhythm.js';
import { transcribe, scorePerformance, expectedTimes } from '../../../src/core/analysis.js';
import { getTuning } from '../../../src/core/tunings.js';
import { lickView } from '../lickview.js';
import { engine } from '../audio.js';

export default function speedPage(app, params) {
  const o = app.work.speed || { source: 'exercise', type: 'chromatic-1234', root: 'A', scale: 'natural-minor', strings: [1, 2, 3, 4, 5, 6], startFret: 5, sub: 4, bars: 0,
    startBpm: 80, targetBpm: 140, step: 4, passes: 2, threshold: 90, auto: true, listen: false, countIn: 4 };
  app.work.speed = o;
  if (params?.lick) { o.source = 'lick'; o.lick = params.lick; o.startBpm = Math.round(params.lick.tempo * 0.7); o.targetBpm = params.lick.tempo; }
  const el = h('div', { class: 'page' });
  const viewHost = h('div');
  const big = h('div', { class: 'bigbpm' });
  const status = h('div', { class: 'muted' });
  const feedback = h('ul', { class: 'feedback' });
  const history = h('div', { class: 'history' });
  let prog = null;
  let running = false;
  let session = null;
  let pass = 0;
  const tuning = app.settings.tuning === 'custom' ? app.settings.customTuning : getTuning(app.settings.tuning);

  const material = () => {
    if (o.source === 'lick' && o.lick) return o.lick;
    return buildExercise({ type: o.type, root: o.root, scale: o.scale, tuning, strings: o.strings, startFret: o.startFret, sub: o.sub, bars: o.bars, tempo: o.startBpm });
  };
  let mat = material();

  const showBpm = (bpm) => {
    const sub = o.source === 'lick' ? Math.max(...mat.notes.map((n) => n.sub || 1)) : o.sub;
    big.replaceChildren(h('b', {}, String(bpm)), h('span', {}, ' BPM'), h('small', {}, `${notesPerSecond(bpm, sub).toFixed(1)} notes/sec · ${SUBDIVISIONS[sub]?.label || ''}`));
  };

  const drawMaterial = () => {
    try { mat = material(); } catch (e) { toast(e.message, 'bad'); return; }
    viewHost.replaceChildren(lickView(app, mat, {
      compact: true, showExplain: false,
      actions: [
        h('button', { class: 'btn', onclick: () => app.saveItem('exercise', mat.title, { lick: mat, opts: { ...o, lick: undefined } }) }, '💾 Save'),
        h('button', { class: 'btn', onclick: () => app.exportLicks([mat]) }, '⇪ Export'),
      ],
    }));
    showBpm(prog?.bpm || o.startBpm);
  };

  const finishSession = () => {
    if (!session) return;
    const seconds = Math.round((Date.now() - session.t0) / 1000);
    if (seconds >= 10) {
      const acc = session.accs.length ? session.accs.reduce((a, b) => a + b, 0) / session.accs.length : null;
      app.library.addSession({
        seconds, exercise: o.source === 'lick' ? 'lick' : o.type, technique: mat.notes[0]?.technique || 'alternate',
        bpm: session.maxClean || prog.bpm, sub: o.source === 'lick' ? Math.max(...mat.notes.map((n) => n.sub || 1)) : o.sub,
        accuracy: acc ?? (o.auto ? 0.92 : 0.9), timingStdMs: session.std.length ? session.std.reduce((a, b) => a + b, 0) / session.std.length : null,
        measured: session.accs.length > 0,
      });
      app.persist();
      toast(`Session logged: ${fmtTime(seconds)}, best clean ${session.maxClean || prog.bpm} BPM`, 'ok');
    }
    session = null;
  };

  const stop = () => {
    running = false;
    engine.stop();
    if (app.input.recording) app.input.stopTake();
    startBtn.textContent = '▶ Start training';
    finishSession();
    drawHistory();
  };

  const runPass = async () => {
    if (!running) return;
    const bpm = prog.bpm;
    showBpm(bpm);
    status.textContent = `Pass ${pass + 1} · step ${prog.cleanPasses + 1}/${prog.passesPerStep} at ${bpm} BPM → target ${prog.targetBpm}`;
    const countIn = pass === 0 ? o.countIn : 0;
    if (o.listen) {
      if (!app.input.isOpen) {
        try { await app.input.open(app.settings.inputDevice); } catch (e) { toast(`Input unavailable: ${e.message}`, 'bad'); o.listen = false; }
      }
    }
    const st = engine.play(mat, { bpm, metronome: true, sub: 1, countIn, guitar: !o.listen && o.hear !== false });
    const takeStart = o.listen ? app.input.startTake() : null;
    const off = engine.onEvent((e) => {
      if (e.type !== 'end') return;
      off();
      if (!running) return;
      let acc = null;
      if (o.listen && app.input.recording) {
        const take = app.input.stopTake();
        const offset = (st.t0 - takeStart);
        const exp = expectedTimes(mat, bpm, 0, PPQ).map((x) => ({ ...x, time: x.time + offset }));
        const det = transcribe(take.samples, take.sampleRate);
        const res = scorePerformance(exp, det, { latencyMs: app.settings.latencyMs, bpm, sub: o.sub });
        acc = res.accuracy;
        session.std.push(res.timingStdMs);
        feedback.replaceChildren(h('li', { class: 'score' }, `Accuracy ${Math.round(res.accuracy * 100)}% · hits ${Math.round(res.hitRate * 100)}% · timing ±${Math.round(res.timingStdMs)} ms · ${res.extraNotes} extra · ${res.noteAccuracy == null ? '' : `pitch ${Math.round(res.noteAccuracy * 100)}%`}`), ...res.feedback.map((f) => h('li', {}, f)));
      }
      const used = acc ?? (o.auto ? 1 : null);
      const proceed = (a) => {
        session.accs.push(a);
        if (a >= o.threshold / 100) session.maxClean = Math.max(session.maxClean || 0, bpm);
        prog = advance(prog, a);
        pass++;
        if (prog.done) { toast(`Target ${prog.targetBpm} BPM reached cleanly! 🔥`, 'ok'); stop(); return; }
        runPass();
      };
      if (used != null) proceed(used);
      else {
        status.replaceChildren('How was that pass? ',
          h('button', { class: 'btn primary small', onclick: () => proceed(1) }, 'Clean'),
          h('button', { class: 'btn small', onclick: () => proceed(0.8) }, 'Almost'),
          h('button', { class: 'btn small', onclick: () => proceed(0.4) }, 'Sloppy'));
      }
    });
  };

  const startBtn = h('button', { class: 'btn primary big' }, '▶ Start training');
  startBtn.onclick = () => {
    if (running) { stop(); return; }
    drawMaterial();
    prog = createProgression({ startBpm: o.startBpm, targetBpm: o.targetBpm, step: o.step, passesPerStep: o.passes, threshold: o.threshold / 100 });
    running = true; pass = 0;
    session = { t0: Date.now(), accs: [], std: [], maxClean: 0 };
    startBtn.textContent = '■ Stop';
    runPass();
  };

  // Free metronome
  const met = { bpm: 120, sub: 4, on: false };
  const metBtn = h('button', { class: 'btn' }, '▶ Metronome');
  metBtn.onclick = () => {
    if (met.on) { engine.stop(); met.on = false; metBtn.textContent = '▶ Metronome'; return; }
    engine.metronome({ bpm: met.bpm, sub: met.sub, beats: 4 });
    met.on = true; metBtn.textContent = '■ Stop';
  };

  const drawHistory = () => {
    const recent = [...app.library.sessions].slice(-8).reverse();
    history.replaceChildren(recent.length ? h('table', { class: 'table' }, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Exercise'), h('th', {}, 'Best BPM'), h('th', {}, 'Accuracy'), h('th', {}, 'Time')),
      recent.map((s) => h('tr', {}, h('td', {}, new Date(s.date).toLocaleDateString()), h('td', {}, EXERCISES[s.exercise] || s.exercise), h('td', {}, String(s.bpm)), h('td', {}, s.measured ? `${Math.round(s.accuracy * 100)}%` : 'self-rated'), h('td', {}, fmtTime(s.seconds))))) : h('p', { class: 'muted' }, 'No sessions yet.'));
  };

  const strHost = h('div', {}, stringPicker(app.settings.tuning, app.settings.customTuning, o.strings, (v) => { o.strings = v; drawMaterial(); }));
  const upd = (k, redraw = true) => (v) => { o[k] = typeof o[k] === 'number' ? Number(v) : v; if (redraw) drawMaterial(); };

  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Picking Speed Trainer'), h('p', { class: 'muted' }, 'Start slow, play clean, and let the trainer raise the tempo automatically. Turn on “Listen” to have your playing analysed through your audio interface or microphone.')),
    h('div', { class: 'two-col wide-left' },
      card('Exercise', h('div', { class: 'grid' },
        field('Source', selectEl([['exercise', 'Speed exercise'], ...(o.lick ? [['lick', `Lick: ${o.lick.title.slice(0, 40)}`]] : [])], o.source, upd('source'))),
        field('Exercise', selectEl(Object.entries(EXERCISES), o.type, upd('type'))),
        field('Subdivision', selectEl(Object.entries(SUBDIVISIONS).filter(([k]) => k >= 2).map(([k, v]) => [k, v.label]), o.sub, upd('sub'))),
        field('Root', rootSelect(o.root, upd('root'))),
        field('Scale', scaleSelect(o.scale, upd('scale'))),
        field('Start fret', numberEl(o.startFret, 1, 18, upd('startFret'))),
        field('Bars per pass', numberEl(o.bars, 0, 8, upd('bars')), '0 = one full cycle of the exercise'),
      ), field('Strings', strHost)),
      card('Progression', h('div', { class: 'grid' },
        field('Starting BPM', numberEl(o.startBpm, 30, 300, upd('startBpm', false))),
        field('Target BPM', numberEl(o.targetBpm, 30, 320, upd('targetBpm', false))),
        field('BPM step', numberEl(o.step, 1, 20, upd('step', false))),
        field('Clean passes per step', numberEl(o.passes, 1, 10, upd('passes', false))),
        field('Clean threshold %', numberEl(o.threshold, 50, 100, upd('threshold', false))),
        field('Count-in beats', numberEl(o.countIn, 0, 8, upd('countIn', false))),
        field('Mode', selectEl([['auto', 'Automatic BPM increase'], ['rate', 'Rate each pass myself'], ['listen', 'Listen & analyse my playing']], o.listen ? 'listen' : o.auto ? 'auto' : 'rate', (v) => { o.listen = v === 'listen'; o.auto = v === 'auto'; })),
      ), big, h('div', { class: 'row' }, startBtn), status)),
    card('Feedback', feedback, h('p', { class: 'muted' }, 'With “Listen” on, each pass is recorded and scored for missed notes, timing, tempo drift, up/down-stroke balance, extra string noise and wrong pitches.')),
    viewHost,
    h('div', { class: 'two-col' },
      card('Metronome', h('div', { class: 'grid' },
        field('BPM', numberEl(met.bpm, 30, 320, (v) => { met.bpm = v; if (met.on) { engine.stop(); engine.metronome({ bpm: met.bpm, sub: met.sub }); } })),
        field('Subdivision', selectEl(Object.entries(SUBDIVISIONS).map(([k, v]) => [k, v.label]), met.sub, (v) => { met.sub = Number(v); if (met.on) { engine.stop(); engine.metronome({ bpm: met.bpm, sub: met.sub }); } })),
      ), metBtn),
      card('Recent sessions', history)),
  );
  drawMaterial();
  drawHistory();
  return { el, save: () => app.saveItem('exercise', mat.title, { lick: mat, opts: { ...o, lick: undefined } }) };
}

// Technique Trainer: focused etudes per technique + a custom exercise builder (click the fretboard).
import { h, field, rootSelect, scaleSelect, numberEl, selectEl, card, toast, stringPicker } from '../ui.js';
import { TECHNIQUES } from '../../../src/core/styles.js';
import { generatePlayableLick } from '../../../src/core/generator.js';
import { answerQuestion } from '../../../src/core/coach.js';
import { getTuning } from '../../../src/core/tunings.js';
import { PPQ, SUBDIVISIONS } from '../../../src/core/rhythm.js';
import { assignPicking, assignFingers, validateLick } from '../../../src/core/playability.js';
import { renderFretboard } from '../fretboard.js';
import { lickView } from '../lickview.js';
import { engine } from '../audio.js';

const STYLE_FOR = { sweep: 'neoclassical', tapping: '80s-shred', down: 'thrash', 'string-skip': 'prog-metal', legato: 'prog-metal', '4nps': 'prog-metal', pentatonic: 'blues-rock', hammer: 'blues-rock', neoclassical: 'neoclassical', chromatic: 'tech-death', economy: 'fusion', arpeggio: 'melodic-metal' };

export default function techniquePage(app) {
  const o = app.work.technique || { technique: 'sweep', root: 'A', scale: 'harmonic-minor', difficulty: 2, tempo: 90, bars: 2, strings: [1, 2, 3, 4, 5, 6], custom: [], customSub: 4, customTempo: 90 };
  app.work.technique = o;
  const tuning = app.settings.tuning === 'custom' ? app.settings.customTuning : getTuning(app.settings.tuning);
  const el = h('div', { class: 'page' });
  const tip = h('p', { class: 'tip' });
  const out = h('div');
  const builderFb = h('div', { class: 'fb-host' });
  const builderList = h('div', { class: 'seq' });
  const builderOut = h('div');

  const drawTip = () => { tip.textContent = answerQuestion(TECHNIQUES[o.technique].label).answer || answerQuestion(o.technique).answer || ''; };

  const etude = () => {
    try {
      const lick = generatePlayableLick({ key: o.root, scales: [{ scale: o.scale }], techniques: [o.technique], style: STYLE_FOR[o.technique] || 'heavy-metal', difficulty: o.difficulty, tempo: o.tempo, bars: o.bars, strings: o.strings, tuning, position: 5, switchMode: 'bar' });
      lick.title = `${TECHNIQUES[o.technique].label} etude – ${o.root} ${lick.scales[0].name} (level ${o.difficulty})`;
      app.work.technique.lick = lick;
      out.replaceChildren(lickView(app, lick, { actions: [
        h('button', { class: 'btn', onclick: etude }, '↻ Another'),
        h('button', { class: 'btn', onclick: () => { o.difficulty = Math.min(5, o.difficulty + 1); etude(); } }, '▲ Harder'),
        h('button', { class: 'btn primary', onclick: () => app.saveItem('exercise', lick.title, { lick }) }, '💾 Save'),
        h('button', { class: 'btn', onclick: () => app.exportLicks([lick]) }, '⇪ Export'),
        h('button', { class: 'btn', onclick: () => app.go('speed', { lick }) }, '⏱ Speed-train'),
      ] }));
    } catch (e) { toast(e.message, 'bad'); }
  };

  // ---- custom exercise builder
  const customLick = () => {
    const sub = o.customSub;
    const { value, tuplet } = SUBDIVISIONS[sub];
    const n = o.custom.length;
    const len = Math.ceil(n / sub) * sub;
    const notes = Array.from({ length: len }, (_, i) => {
      const c = o.custom[i % n];
      return { string: c.string, fret: c.fret, midi: tuning.midi[c.string - 1] + c.fret, start: i * (PPQ / sub), dur: PPQ / sub, sub, value, tuplet, beat: Math.floor(i / sub), bar: Math.floor(i / sub / 4), technique: c.technique || 'alternate', legato: c.legato || null, tap: !!c.tap, role: 'scale' };
    });
    // A legato mark only makes sense on the same string as the previous note.
    notes.forEach((x, i) => { if (x.legato && (!notes[i - 1] || notes[i - 1].string !== x.string)) x.legato = null; if (x.legato === 'hammer' && notes[i - 1].midi >= x.midi) x.legato = 'pull'; else if (x.legato === 'pull' && notes[i - 1].midi <= x.midi) x.legato = 'hammer'; });
    notes[0].restartPick = true;
    assignPicking(notes); assignFingers(notes);
    const bars = Math.max(1, Math.ceil(len / sub / 4));
    const lick = { format: 'shred-master-lick', version: 1, kind: 'exercise', title: 'Custom exercise', key: o.root, scales: [], tempo: o.customTempo, timeSignature: [4, 4], bars, tuning: { name: tuning.name, midi: [...tuning.midi], notes: tuning.notes }, strings: [...new Set(o.custom.map((c) => c.string))], ppq: PPQ, totalTicks: bars * 4 * PPQ, notes, chords: [], scaleTimeline: [] };
    lick.validation = validateLick(lick);
    return lick;
  };
  let mark = 'pick';
  const drawBuilder = () => {
    renderFretboard(builderFb, { tuning: tuning.midi, from: 0, to: 17, lick: o.custom.map((c) => ({ ...c, midi: tuning.midi[c.string - 1] + c.fret })),
      markers: o.custom.map((c, i) => ({ string: c.string, fret: c.fret, label: String(i + 1), kind: c.tap ? 'tap' : 'lick' })),
      onClick: (s, f, m) => { engine.audition(m); o.custom.push({ string: s, fret: f, legato: mark === 'legato' ? 'hammer' : null, tap: mark === 'tap', technique: mark === 'tap' ? 'tapping' : mark === 'legato' ? 'legato' : mark === 'sweep' ? 'sweep' : 'alternate' }); drawBuilder(); } });
    builderList.replaceChildren(...o.custom.map((c, i) => h('span', { class: 'chip on', title: 'Click to remove', onclick: () => { o.custom.splice(i, 1); drawBuilder(); } }, `${c.string}/${c.fret}${c.legato ? ' ~' : ''}${c.tap ? ' T' : ''}`)));
    builderOut.innerHTML = '';
    if (o.custom.length >= 2) {
      const lick = customLick();
      builderOut.append(lickView(app, lick, { compact: true, showExplain: false, actions: [
        h('button', { class: 'btn primary', onclick: () => app.saveItem('exercise', 'Custom exercise', { lick, custom: o.custom }) }, '💾 Save'),
        h('button', { class: 'btn', onclick: () => app.exportLicks([lick]) }, '⇪ Export'),
        h('button', { class: 'btn', onclick: () => app.go('speed', { lick }) }, '⏱ Speed-train'),
      ] }));
    }
  };

  const upd = (k) => (v) => { o[k] = typeof o[k] === 'number' ? Number(v) : v; if (k === 'technique') drawTip(); };
  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Technique Trainer'), h('p', { class: 'muted' }, 'Focused etudes for each shred technique at five levels, plus a builder for your own exercises.')),
    card('Technique etudes', h('div', { class: 'grid' },
      field('Technique', selectEl(Object.entries(TECHNIQUES).map(([k, v]) => [k, v.label]), o.technique, upd('technique'))),
      field('Key', rootSelect(o.root, upd('root'))), field('Scale', scaleSelect(o.scale, upd('scale'))),
      field('Level', selectEl([1, 2, 3, 4, 5].map((x) => [x, `Level ${x}`]), o.difficulty, upd('difficulty'))),
      field('Tempo', numberEl(o.tempo, 30, 300, upd('tempo'))), field('Bars', numberEl(o.bars, 1, 8, upd('bars')))),
    field('Strings', stringPicker(app.settings.tuning, app.settings.customTuning, o.strings, (v) => { o.strings = v; })),
    tip, h('button', { class: 'btn primary big', onclick: etude }, 'Generate etude')),
    out,
    card('Custom exercise builder',
      h('p', { class: 'muted' }, 'Click the fretboard to add notes in order. The sequence repeats to fill whole beats; picking directions and fingerings are assigned automatically.'),
      h('div', { class: 'row wrap' }, 'Next notes are: ', selectEl([['pick', 'Picked'], ['legato', 'Hammer-on / pull-off'], ['tap', 'Tapped'], ['sweep', 'Swept']], mark, (v) => { mark = v; }),
        field('Rhythm', selectEl(Object.entries(SUBDIVISIONS).filter(([k]) => k >= 2).map(([k, v]) => [k, v.label]), o.customSub, (v) => { o.customSub = Number(v); drawBuilder(); })),
        field('Tempo', numberEl(o.customTempo, 30, 300, (v) => { o.customTempo = v; drawBuilder(); })),
        h('button', { class: 'btn ghost', onclick: () => { o.custom.pop(); drawBuilder(); } }, '⌫ Undo'),
        h('button', { class: 'btn ghost', onclick: () => { o.custom = []; drawBuilder(); } }, 'Clear')),
      builderFb, builderList, builderOut),
  );
  drawTip();
  requestAnimationFrame(drawBuilder);
  if (o.lick) setTimeout(etude, 0);
  return { el };
}

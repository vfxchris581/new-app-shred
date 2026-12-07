// Shared generator form for the AI Lick Generator and Multi-Scale Generator.
import { h, field, rootSelect, scaleSelect, tuningSelect, numberEl, stringPicker, chips, selectEl, card, toast } from './ui.js';
import { STYLES, TECHNIQUES, SWITCH_MODES } from '../../src/core/styles.js';
import { PROGRESSIONS } from '../../src/core/harmony.js';
import { generatePlayableLick } from '../../src/core/generator.js';
import { getTuning } from '../../src/core/tunings.js';
import { lickView } from './lickview.js';

export function defaults(app, multi) {
  const s = app.settings;
  return {
    key: s.key, tuning: s.tuning, strings: getTuning(s.tuning === 'custom' ? s.customTuning : s.tuning).midi.map((_, i) => i + 1),
    scales: multi ? [{ scale: 'minor-pentatonic' }, { scale: 'major' }, { scale: 'harmonic-minor' }] : [{ scale: 'harmonic-minor' }],
    style: s.style, techniques: [...STYLES[s.style].techniques], tempo: s.tempo, difficulty: s.difficulty, bars: 2,
    timeSignature: '4/4', position: 0, fretMin: 0, fretMax: 22, switchMode: 'ai', progression: '', seed: '',
  };
}

export function generatorPage(app, { multi, workKey, title, intro }) {
  const o = app.work[workKey]?.opts || defaults(app, multi);
  let lick = app.work[workKey]?.lick || null;
  const el = h('div', { class: 'page' });
  const out = h('div', { class: 'output' });
  const rebuild = () => { el.replaceChildren(header, form(), out); };
  const header = h('header', { class: 'page-head' }, h('h1', {}, title), h('p', { class: 'muted' }, intro));
  const tuningObj = () => (o.tuning === 'custom' ? app.settings.customTuning : getTuning(o.tuning));

  const generate = () => {
    try {
      const [n, d] = o.timeSignature.split('/').map(Number);
      lick = generatePlayableLick({
        key: o.key, scales: o.scales.map((s) => ({ root: multi ? s.root || o.key : o.key, scale: s.scale })), tuning: tuningObj(), strings: o.strings,
        style: o.style, techniques: o.techniques, tempo: o.tempo, difficulty: o.difficulty, bars: o.bars, timeSignature: [n, d],
        position: o.position, fretMin: o.fretMin, fretMax: o.fretMax, switchMode: o.switchMode, progression: o.progression || null,
        seed: o.seed === '' ? undefined : Number(o.seed),
      });
      app.work[workKey] = { opts: o, lick };
      show();
    } catch (e) {
      toast(e.message, 'bad');
    }
  };

  const show = () => {
    out.innerHTML = '';
    if (!lick) { out.append(h('div', { class: 'empty' }, 'Choose your settings and press Generate.')); return; }
    const actions = [
      h('button', { class: 'btn', onclick: generate, title: 'New lick with the same settings' }, '↻ Regenerate'),
      h('button', { class: 'btn', onclick: () => { o.seed = String(lick.seed); rebuild(); }, title: 'Keep this seed so you can tweak tempo/bars and get the same idea' }, 'Lock seed'),
      h('button', { class: 'btn primary', onclick: () => app.saveItem(multi ? 'combo' : 'lick', lick.title, { lick, opts: o }) }, '💾 Save'),
      h('button', { class: 'btn', onclick: () => app.exportLicks([lick]) }, '⇪ Export'),
      h('button', { class: 'btn', onclick: () => app.go('speed', { lick }) }, '⏱ Speed-train'),
    ];
    out.append(lickView(app, lick, { actions }));
  };

  const form = () => {
    const scaleRows = h('div', { class: 'scale-rows' });
    const drawScales = () => {
      scaleRows.innerHTML = '';
      o.scales.forEach((s, i) => {
        scaleRows.append(h('div', { class: 'row' },
          multi ? h('span', { class: 'dot', style: { background: ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#b388ff', '#ff8c42'][i % 6] } }) : null,
          multi ? rootSelect(s.root || o.key, (v) => { s.root = v; }) : null,
          scaleSelect(s.scale, (v) => { s.scale = v; }),
          multi && o.scales.length > 2 ? h('button', { class: 'btn ghost small', title: 'Remove scale', onclick: () => { o.scales.splice(i, 1); drawScales(); } }, '✕') : null));
      });
      if (multi && o.scales.length < 6) scaleRows.append(h('button', { class: 'btn ghost small', onclick: () => { o.scales.push({ root: o.key, scale: 'natural-minor' }); drawScales(); } }, '+ Add scale'));
    };
    drawScales();
    const techChips = chips(Object.entries(TECHNIQUES).map(([k, v]) => [k, v.label]), o.techniques, (v) => { o.techniques = v; });
    const styleSel = selectEl(Object.entries(STYLES).map(([k, v]) => [k, v.label]), o.style, (v) => {
      o.style = v; o.techniques = [...STYLES[v].techniques];
      if (!multi) o.scales = [{ scale: STYLES[v].suggestedScales[0] }];
      rebuild();
    });
    const strPick = h('div');
    const drawStrings = () => strPick.replaceChildren(stringPicker(o.tuning, app.settings.customTuning, o.strings, (v) => { o.strings = v; }));
    drawStrings();
    return card(null,
      h('div', { class: 'grid' },
        field('Key', rootSelect(o.key, (v) => { o.key = v; })),
        field(multi ? 'Scales to combine' : 'Scale', scaleRows),
        multi ? field('Switch scales', selectEl(Object.entries(SWITCH_MODES), o.switchMode, (v) => { o.switchMode = v; }), 'AI mode builds tension through each phrase and resolves home') : null,
        field('Style', styleSel),
        field('Chord progression', selectEl([['', 'Style default'], ...Object.keys(PROGRESSIONS).map((k) => [k, k])], o.progression, (v) => { o.progression = v; })),
        field('Tempo (BPM)', numberEl(o.tempo, 30, 320, (v) => { o.tempo = v; })),
        field('Difficulty', selectEl([[1, '1 – Beginner'], [2, '2 – Intermediate'], [3, '3 – Advanced'], [4, '4 – Expert'], [5, '5 – Virtuoso']], o.difficulty, (v) => { o.difficulty = Number(v); })),
        field('Bars', numberEl(o.bars, 1, 16, (v) => { o.bars = v; })),
        field('Time signature', selectEl(['4/4', '3/4', '5/4', '6/4', '7/4'], o.timeSignature, (v) => { o.timeSignature = v; })),
        field('Tuning', tuningSelect(o.tuning, app.settings.customTuning, (v) => { o.tuning = v; o.strings = tuningObj().midi.map((_, i) => i + 1); drawStrings(); })),
        field('Position (fret)', numberEl(o.position, 0, 20, (v) => { o.position = v; })),
        field('Start fret', numberEl(o.fretMin, 0, 20, (v) => { o.fretMin = v; })),
        field('End fret', numberEl(o.fretMax, 4, 24, (v) => { o.fretMax = v; })),
        field('Seed', h('input', { type: 'text', value: o.seed, placeholder: 'random', oninput: (e) => { o.seed = e.target.value.replace(/\D/g, ''); } }), 'Same seed + settings = same lick'),
      ),
      field('Strings to use (only these strings will be used)', strPick),
      field('Techniques (combine any)', techChips),
      h('div', { class: 'row' }, h('button', { class: 'btn primary big', onclick: generate }, '⚡ Generate lick')));
  };

  rebuild();
  show();
  return { el, save: () => lick && app.saveItem(multi ? 'combo' : 'lick', lick.title, { lick, opts: o }) };
}

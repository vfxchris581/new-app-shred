// Shared generator form for the AI Lick Generator and Multi-Scale Generator.
import { h, field, rootSelect, scaleSelect, tuningSelect, numberEl, stringPicker, chips, selectEl, card, toast } from './ui.js';
import { STYLES, TECHNIQUES, SWITCH_MODES } from '../../src/core/styles.js';
import { PROGRESSIONS } from '../../src/core/harmony.js';
import { generatePlayableLick } from '../../src/core/generator.js';
import { getTuning } from '../../src/core/tunings.js';
import { scalePositions } from '../../src/core/fretboard.js';
import { pcName, prefersFlats } from '../../src/core/notes.js';
import { renderFretboard } from './fretboard.js';
import { lickView } from './lickview.js';

export function defaults(app, multi) {
  const s = app.settings;
  return {
    key: s.key, tuning: s.tuning, strings: getTuning(s.tuning === 'custom' ? s.customTuning : s.tuning).midi.map((_, i) => i + 1),
    scales: multi ? [{ scale: 'minor-pentatonic' }, { scale: 'major' }, { scale: 'harmonic-minor' }] : [{ scale: 'harmonic-minor' }],
    style: s.style, techniques: [...STYLES[s.style].techniques], tempo: s.tempo, difficulty: s.difficulty, bars: 2,
    timeSignature: '4/4', position: 0, fretMin: 0, fretMax: 22, switchMode: 'ai', progression: '', seed: '',
    notesPerString: 3, positionMode: 'list', lockPosition: true,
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
        notesPerString: o.notesPerString, lockPosition: o.lockPosition,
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
          multi ? rootSelect(s.root || o.key, (v) => { s.root = v; if (i === 0) drawPositions(); }) : null,
          scaleSelect(s.scale, (v) => { s.scale = v; if (i === 0) drawPositions(); }),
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
    // ---- Notes per string + fretboard position picker
    const posPanel = h('div', { class: 'pos-panel' });
    const posPreview = h('div', { class: 'fb-host pos-preview' });
    const posControls = h('div', { class: 'row wrap' });
    let positions = [];
    const drawPositions = () => {
      const first = o.scales[0];
      const root = multi ? first.root || o.key : o.key;
      const flats = prefersFlats(root);
      try {
        positions = scalePositions({ root, scale: first.scale, tuning: tuningObj(), strings: o.strings, notesPerString: o.notesPerString || 3, fretMin: o.fretMin, fretMax: o.fretMax });
      } catch { positions = []; }
      let cur = positions.findIndex((p) => p.startFret === o.position);
      if (o.positionMode === 'list' && cur < 0 && positions.length) {
        // Snap to the nearest position when the key, scale or strings change.
        cur = positions.reduce((b, p, i) => (Math.abs(p.startFret - o.position) < Math.abs(positions[b].startFret - o.position) ? i : b), 0);
        o.position = positions[cur].startFret;
      }
      const choose = (i) => { o.positionMode = 'list'; o.position = positions[i].startFret; drawPositions(); };
      const posSel = selectEl([
        ...positions.map((p, i) => [String(i), `Position ${p.number} · frets ${p.fretLo}–${p.fretHi} · starts on ${pcName(p.startNote, flats)} (${p.startDegree})`]),
        ['custom', 'Custom fret…'],
      ], o.positionMode === 'custom' || cur < 0 ? 'custom' : String(cur), (v) => {
        if (v === 'custom') { o.positionMode = 'custom'; drawPositions(); } else choose(Number(v));
      }, { 'aria-label': 'Fretboard position' });
      posControls.replaceChildren(...[
        field('Notes per string', selectEl([[0, 'Auto (by technique)'], [2, '2 notes per string'], [3, '3 notes per string'], [4, '4 notes per string']], o.notesPerString, (v) => { o.notesPerString = Number(v); drawPositions(); }), 'Shapes the scale runs, legato and sequences'),
        field('Fretboard position', h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', title: 'Previous position (lower on the neck)', disabled: o.positionMode === 'custom' || cur <= 0, onclick: () => choose(cur - 1) }, '◀'),
          posSel,
          h('button', { type: 'button', class: 'btn small', title: 'Next position (higher on the neck)', disabled: o.positionMode === 'custom' || cur >= positions.length - 1, onclick: () => choose(cur + 1) }, '▶'))),
        o.positionMode === 'custom' ? field('Start at fret', numberEl(o.position, 0, 20, (v) => { o.position = v; drawPositions(); })) : null,
        h('label', { class: 'check-inline' }, h('input', { type: 'checkbox', checked: o.lockPosition, onchange: (e) => { o.lockPosition = e.target.checked; } }), ' Stay in this position (no shifts along the neck)'),
      ].filter(Boolean));
      const p = positions[cur];
      const marks = p && o.positionMode !== 'custom'
        ? p.notes.map((n) => ({ string: n.string, fret: n.fret, label: n.degree, kind: n.isRoot ? 'root' : 'scale' }))
        : [];
      renderFretboard(posPreview, {
        tuning: tuningObj().midi, from: 0, to: Math.min(24, Math.max(15, (p?.fretHi || o.position) + 3)), markers: marks, lick: p && o.positionMode !== 'custom' ? p.notes : null,
        selectedStrings: o.strings, flats,
        // Click anywhere on the neck to jump to the nearest position.
        onClick: (_s, f) => {
          if (!positions.length) return;
          const i = positions.reduce((b, q, k) => (Math.abs((q.fretLo + q.fretHi) / 2 - f) < Math.abs((positions[b].fretLo + positions[b].fretHi) / 2 - f) ? k : b), 0);
          choose(i);
        },
      });
    };
    posPanel.append(posControls, h('small', { class: 'hint' }, 'Click the neck to pick the nearest position. The lick uses this shape for its runs; turn off “Stay in this position” to let it travel.'), posPreview);
    requestAnimationFrame(drawPositions);
    const strPick = h('div');
    const drawStrings = () => strPick.replaceChildren(stringPicker(o.tuning, app.settings.customTuning, o.strings, (v) => { o.strings = v; drawPositions(); }));
    drawStrings();
    return card(null,
      h('div', { class: 'grid' },
        field('Key', rootSelect(o.key, (v) => { o.key = v; drawPositions(); })),
        field(multi ? 'Scales to combine' : 'Scale', scaleRows),
        multi ? field('Switch scales', selectEl(Object.entries(SWITCH_MODES), o.switchMode, (v) => { o.switchMode = v; }), 'AI mode builds tension through each phrase and resolves home') : null,
        field('Style', styleSel),
        field('Chord progression', selectEl([['', 'Style default'], ...Object.keys(PROGRESSIONS).map((k) => [k, k])], o.progression, (v) => { o.progression = v; })),
        field('Tempo (BPM)', numberEl(o.tempo, 30, 320, (v) => { o.tempo = v; })),
        field('Difficulty', selectEl([[1, '1 – Beginner'], [2, '2 – Intermediate'], [3, '3 – Advanced'], [4, '4 – Expert'], [5, '5 – Virtuoso']], o.difficulty, (v) => { o.difficulty = Number(v); })),
        field('Bars', numberEl(o.bars, 1, 16, (v) => { o.bars = v; })),
        field('Time signature', selectEl(['4/4', '3/4', '5/4', '6/4', '7/4'], o.timeSignature, (v) => { o.timeSignature = v; })),
        field('Tuning', tuningSelect(o.tuning, app.settings.customTuning, (v) => { o.tuning = v; o.strings = tuningObj().midi.map((_, i) => i + 1); drawStrings(); drawPositions(); })),
        field('Start fret', numberEl(o.fretMin, 0, 20, (v) => { o.fretMin = v; drawPositions(); })),
        field('End fret', numberEl(o.fretMax, 4, 24, (v) => { o.fretMax = v; drawPositions(); })),
        field('Seed', h('input', { type: 'text', value: o.seed, placeholder: 'random', oninput: (e) => { o.seed = e.target.value.replace(/\D/g, ''); } }), 'Same seed + settings = same lick'),
      ),
      field('Strings to use (only these strings will be used)', strPick),
      posPanel,
      field('Techniques (combine any)', techChips),
      h('div', { class: 'row' }, h('button', { class: 'btn primary big', onclick: generate }, '⚡ Generate lick')));
  };

  rebuild();
  show();
  return { el, save: () => lick && app.saveItem(multi ? 'combo' : 'lick', lick.title, { lick, opts: o }) };
}

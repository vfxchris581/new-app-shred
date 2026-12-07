// Scale Generator: any scale, any strings, any fret range, N notes per string, playable pattern.
import { h, field, rootSelect, scaleSelect, tuningSelect, numberEl, stringPicker, selectEl, card, toast, modal } from '../ui.js';
import { buildScale, getScale, registerUserScale } from '../../../src/core/scales.js';
import { getTuning } from '../../../src/core/tunings.js';
import { scaleNotesOnFretboard, notesPerStringPattern, positionBox } from '../../../src/core/fretboard.js';
import { diatonicTriads } from '../../../src/core/harmony.js';
import { PPQ, SUBDIVISIONS } from '../../../src/core/rhythm.js';
import { assignPicking, assignFingers, validateLick } from '../../../src/core/playability.js';
import { renderFretboard } from '../fretboard.js';
import { lickView } from '../lickview.js';
import { engine } from '../audio.js';
import { INTERVAL_NAMES, prefersFlats, midiName } from '../../../src/core/notes.js';

export function patternToLick(notes, { root, scale, tuning, strings, tempo = 100, sub = 4, title }) {
  // Up and back down; complete the final beat by continuing the cycle so every beat is full.
  const cycle = [...notes, ...[...notes].reverse().slice(1, -1)];
  const len = Math.ceil((notes.length * 2 - 1) / sub) * sub;
  const seq = Array.from({ length: len }, (_, i) => cycle[i % cycle.length]);
  const bars = Math.max(1, Math.ceil(len / sub / 4));
  const { value, tuplet } = SUBDIVISIONS[sub];
  const out = seq.map((n, i) => ({
    string: n.string, fret: n.fret, midi: n.midi, start: i * (PPQ / sub), dur: PPQ / sub, sub, value, tuplet,
    beat: Math.floor(i / sub), bar: Math.floor(i / sub / 4), technique: 'alternate', role: 'scale', legato: null, tap: false,
  }));
  out[0].restartPick = true;
  assignPicking(out);
  assignFingers(out);
  const t = getTuning(tuning);
  const lick = { format: 'shred-master-lick', version: 1, kind: 'scale', title, key: root, scales: [{ root, scale, name: getScale(scale).name }], tempo, timeSignature: [4, 4], bars,
    tuning: { name: t.name, midi: [...t.midi], notes: t.notes }, strings, ppq: PPQ, totalTicks: bars * 4 * PPQ, notes: out, chords: [], scaleTimeline: [] };
  lick.validation = validateLick(lick);
  return lick;
}

export default function scalesPage(app) {
  const o = app.work.scales || { root: 'E', scale: 'harmonic-minor', tuning: app.settings.tuning, strings: [1, 2, 3, 4, 5, 6], fretMin: 0, fretMax: 15, nps: 3, position: 0, label: 'degree', sub: 4, tempo: 100, view: 'pattern' };
  app.work.scales = o;
  const el = h('div', { class: 'page' });
  const info = h('div');
  const fb = h('div', { class: 'fb-host' });
  const patternHost = h('div');
  const tun = () => (o.tuning === 'custom' ? app.settings.customTuning : getTuning(o.tuning));
  let lick = null;

  const draw = () => {
    let sc;
    try { sc = buildScale(o.root, o.scale); } catch (e) { toast(e.message, 'bad'); return; }
    const flats = prefersFlats(o.root);
    const triads = diatonicTriads(o.root, o.scale);
    info.replaceChildren(
      h('div', { class: 'scale-notes' }, sc.names.map((n, i) => h('div', { class: `deg${i === 0 ? ' root' : ''}` }, h('b', {}, n), h('small', {}, sc.degrees[i])))),
      ...(triads.length ? [h('p', { class: 'muted' }, 'Diatonic chords: ', triads.map((t) => t.name).join(' · '))] : []),
    );
    const t = tun();
    let notes;
    if (o.view === 'all') notes = scaleNotesOnFretboard({ root: o.root, scale: o.scale, tuning: t, strings: o.strings, fretMin: o.fretMin, fretMax: o.fretMax });
    else if (o.view === 'box') notes = positionBox({ root: o.root, scale: o.scale, tuning: t, strings: o.strings, position: o.position });
    else notes = notesPerStringPattern({ root: o.root, scale: o.scale, tuning: t, strings: o.strings, startFret: o.position, notesPerString: o.nps, fretMin: o.fretMin, fretMax: o.fretMax });
    const label = (n, i) => (o.label === 'degree' ? n.degree : o.label === 'interval' ? n.interval : o.label === 'order' ? String(i + 1) : midiName(n.midi, flats).replace(/-?\d+$/, ''));
    renderFretboard(fb, {
      tuning: t.midi, from: 0, to: Math.min(app.settings.frets, Math.max(12, o.fretMax + 1)), selectedStrings: o.strings, flats,
      markers: notes.map((n, i) => ({ string: n.string, fret: n.fret, label: label(n, i), kind: n.isRoot ? 'root' : 'scale' })),
      lick: o.view === 'pattern' ? notes : null,
      onClick: (s, f, midi) => engine.audition(midi),
    });
    patternHost.innerHTML = '';
    if (o.view !== 'all' && notes.length) {
      const ordered = [...notes].sort((a, b) => a.midi - b.midi || b.string - a.string);
      lick = patternToLick(ordered, { root: o.root, scale: o.scale, tuning: t, strings: o.strings, tempo: o.tempo, sub: o.sub, title: `${o.root} ${getScale(o.scale).name} – ${o.view === 'box' ? `position ${o.position}` : `${o.nps} notes per string`}` });
      patternHost.append(lickView(app, lick, {
        showExplain: false, compact: true,
        actions: [
          h('button', { class: 'btn primary', onclick: () => app.saveItem('scale', lick.title, { lick, opts: { ...o } }) }, '💾 Save pattern'),
          h('button', { class: 'btn', onclick: () => app.exportLicks([lick]) }, '⇪ Export'),
          h('button', { class: 'btn', onclick: () => app.go('speed', { lick }) }, '⏱ Speed-train'),
        ],
      }));
    }
  };

  const strHost = h('div');
  const drawStrings = () => strHost.replaceChildren(stringPicker(o.tuning, app.settings.customTuning, o.strings, (v) => { o.strings = v; draw(); }));
  drawStrings();
  const upd = (k) => (v) => { o[k] = typeof o[k] === 'number' ? Number(v) : v; draw(); };

  const customScale = async () => {
    const chosen = new Set([0]);
    const grid = h('div', { class: 'chips' }, INTERVAL_NAMES.map((n, i) => {
      const b = h('button', { type: 'button', class: `chip${i === 0 ? ' on' : ''}` }, n);
      b.onclick = () => { if (i === 0) return; chosen.has(i) ? chosen.delete(i) : chosen.add(i); b.classList.toggle('on'); };
      return b;
    }));
    const r = await modal('Create a custom scale', [{ key: 'name', label: 'Scale name', value: 'My Scale' }], { okLabel: 'Create & save', body: h('div', {}, h('p', { class: 'muted' }, 'Pick the intervals from the root:'), grid) });
    if (!r) return;
    try {
      const s = registerUserScale({ name: r.name, intervals: [...chosen] });
      app.library.save({ type: 'scale', name: r.name, data: { userScale: { id: s.id, name: s.name, intervals: s.intervals } } });
      app.store.saveNow();
      o.scale = s.id;
      app.rerender();
      toast(`Added “${s.name}” to your scale library`, 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  };

  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Scale Generator'), h('p', { class: 'muted' }, 'Map any scale onto exactly the strings and frets you choose. Build 2-, 3- or 4-notes-per-string patterns or position boxes and play them back as exercises.')),
    card(null,
      h('div', { class: 'grid' },
        field('Root', rootSelect(o.root, upd('root'))),
        field('Scale', scaleSelect(o.scale, upd('scale'))),
        field('Tuning', tuningSelect(o.tuning, app.settings.customTuning, (v) => { o.tuning = v; o.strings = tun().midi.map((_, i) => i + 1); drawStrings(); draw(); })),
        field('View', selectEl([['pattern', 'Notes-per-string pattern'], ['box', 'Position box'], ['all', 'Whole range']], o.view, upd('view'))),
        field('Notes per string', selectEl([[2, '2'], [3, '3'], [4, '4']], o.nps, (v) => { o.nps = Number(v); draw(); })),
        field('Playing position (fret)', numberEl(o.position, 0, 20, upd('position'))),
        field('Start fret', numberEl(o.fretMin, 0, 23, upd('fretMin'))),
        field('End fret', numberEl(o.fretMax, 1, 24, upd('fretMax'))),
        field('Labels', selectEl([['degree', 'Scale degrees'], ['interval', 'Intervals'], ['note', 'Note names'], ['order', 'Order']], o.label, upd('label'))),
        field('Practice rhythm', selectEl(Object.entries(SUBDIVISIONS).filter(([k]) => k > 1).map(([k, v]) => [k, v.label]), o.sub, (v) => { o.sub = Number(v); draw(); })),
        field('Tempo', numberEl(o.tempo, 30, 300, upd('tempo'))),
      ),
      field('Strings to use', strHost),
      h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: customScale }, '+ Custom scale…'))),
    card('Notes', info),
    card('Fretboard', fb),
    patternHost,
  );
  requestAnimationFrame(draw);
  return { el, save: () => lick && app.saveItem('scale', lick.title, { lick, opts: { ...o } }) };
}

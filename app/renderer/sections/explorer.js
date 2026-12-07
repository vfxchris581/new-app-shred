// Fretboard Explorer: scale/chord overlays, scale comparison, circle of fifths, ear & fretboard games.
import { h, field, rootSelect, scaleSelect, numberEl, selectEl, card } from '../ui.js';
import { buildScale, compareScales, getScale } from '../../../src/core/scales.js';
import { getTuning } from '../../../src/core/tunings.js';
import { makeChord, CHORD_TYPES } from '../../../src/core/harmony.js';
import { parsePitchClass, pcName, mod12, prefersFlats, intervalName, midiName } from '../../../src/core/notes.js';
import { renderFretboard } from '../fretboard.js';
import { engine } from '../audio.js';

const CIRCLE = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
const REL_MINOR = ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm'];
const INTERVALS = ['Unison', 'Minor 2nd', 'Major 2nd', 'Minor 3rd', 'Major 3rd', 'Perfect 4th', 'Tritone', 'Perfect 5th', 'Minor 6th', 'Major 6th', 'Minor 7th', 'Major 7th', 'Octave'];

function circleOfFifths(active, quality, onPick) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 300 300');
  svg.setAttribute('class', 'circle5');
  CIRCLE.forEach((k, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    for (const [r, label, cls] of [[120, k, 'maj'], [82, REL_MINOR[i], 'min']]) {
      const g = document.createElementNS(NS, 'g');
      const isOn = cls === quality && (cls === 'maj' ? k : label.replace('m', '')) === active;
      g.setAttribute('class', `c5 ${cls}${isOn ? ' on' : ''}`);
      g.setAttribute('transform', `translate(${150 + r * Math.cos(a)} ${150 + r * Math.sin(a)})`);
      const c = document.createElementNS(NS, 'circle'); c.setAttribute('r', cls === 'maj' ? 20 : 16); g.appendChild(c);
      const t = document.createElementNS(NS, 'text'); t.setAttribute('y', 4); t.textContent = label; g.appendChild(t);
      g.addEventListener('click', () => onPick(cls === 'maj' ? k : label.replace('m', ''), cls));
      svg.appendChild(g);
    }
  });
  return svg;
}

export default function explorerPage(app) {
  const o = app.work.explorer || { root: 'A', scale: 'natural-minor', compare: '', chordRoot: 'A', chordType: 'min', showChord: false, label: 'note', frets: 15 };
  app.work.explorer = o;
  const tuning = app.settings.tuning === 'custom' ? app.settings.customTuning : getTuning(app.settings.tuning);
  const el = h('div', { class: 'page' });
  const fb = h('div', { class: 'fb-host' });
  const legend = h('div', { class: 'legend' });

  const draw = () => {
    const flats = prefersFlats(o.root);
    const A = buildScale(o.root, o.scale);
    const B = o.compare ? buildScale(o.root, o.compare) : null;
    const chord = o.showChord ? makeChord(parsePitchClass(o.chordRoot), o.chordType) : null;
    const markers = [];
    for (let s = 1; s <= tuning.midi.length; s++) {
      for (let f = 0; f <= o.frets; f++) {
        const m = tuning.midi[s - 1] + f;
        const pc = mod12(m);
        const inA = A.pcSet.has(pc);
        const inB = B?.pcSet.has(pc);
        if (!inA && !inB) continue;
        let kind = pc === A.rootPc ? 'root' : 'scale';
        if (B) kind = inA && inB ? (pc === A.rootPc ? 'root' : 'common') : inA ? 'onlyA' : 'onlyB';
        if (chord && chord.pcs.includes(pc)) kind = pc === chord.rootPc ? 'root' : 'chord';
        else if (chord) kind = 'dim';
        const label = o.label === 'interval' ? intervalName(pc - A.rootPc) : o.label === 'degree' ? (A.degreeOfPc(pc) || B?.degreeOfPc(pc) || '') : pcName(pc, flats);
        markers.push({ string: s, fret: f, label, kind });
      }
    }
    renderFretboard(fb, { tuning: tuning.midi, from: 0, to: o.frets, markers, flats, onClick: (s, f, m) => engine.audition(m) });
    legend.replaceChildren(...[
      B ? h('span', {}, h('i', { class: 'sw common' }), ' In both') : h('span', {}, h('i', { class: 'sw scale' }), ` ${o.root} ${getScale(o.scale).name}`),
      B ? h('span', {}, h('i', { class: 'sw onlyA' }), ` Only ${getScale(o.scale).name}`) : null,
      B ? h('span', {}, h('i', { class: 'sw onlyB' }), ` Only ${getScale(o.compare).name}`) : null,
      chord ? h('span', {}, h('i', { class: 'sw chord' }), ` ${chord.name} chord tones`) : null,
      h('span', {}, h('i', { class: 'sw root' }), ' Root'),
    ].filter(Boolean));
    if (B) {
      const c = compareScales({ root: o.root, scale: o.scale }, { root: o.root, scale: o.compare });
      legend.append(h('span', { class: 'muted' }, ` · colour notes: ${c.onlyA.map((p) => pcName(p, flats)).join(' ') || '—'} vs ${c.onlyB.map((p) => pcName(p, flats)).join(' ') || '—'}`));
    }
  };
  const upd = (k) => (v) => { o[k] = v; draw(); };

  // ---- Games
  const game = h('div', { class: 'game' });
  let score = { right: 0, total: 0 };
  const findNoteGame = () => {
    const target = pcName(Math.floor(Math.random() * 12));
    const strings = Math.floor(Math.random() * tuning.midi.length) + 1;
    const msg = h('p', { class: 'big' }, `Find ${target} on string ${strings}`);
    const result = h('p');
    const host = h('div', { class: 'fb-host' });
    game.replaceChildren(msg, host, result, h('p', { class: 'muted' }, `Score ${score.right}/${score.total}`), h('button', { class: 'btn', onclick: findNoteGame }, 'Next'));
    renderFretboard(host, { tuning: tuning.midi, from: 0, to: 12, markers: [], selectedStrings: [strings], onClick: (s, f, m) => {
      engine.audition(m);
      score.total++;
      const ok = s === strings && mod12(m) === parsePitchClass(target);
      if (ok) score.right++;
      result.textContent = ok ? `✓ Correct — ${midiName(m)}` : `✗ That was ${pcName(m)} on string ${s}`;
      result.className = ok ? 'good' : 'bad';
      setTimeout(findNoteGame, ok ? 700 : 1500);
    } });
  };
  const intervalGame = () => {
    const base = 45 + Math.floor(Math.random() * 15);
    const iv = Math.floor(Math.random() * 13);
    const play = () => { const c = engine.ensure(); engine.note(base, c.currentTime + 0.05, 0.6); engine.note(base + iv, c.currentTime + 0.75, 0.8); };
    const res = h('p');
    game.replaceChildren(h('p', { class: 'big' }, 'Which interval?'), h('button', { class: 'btn primary', onclick: play }, '▶ Play again'),
      h('div', { class: 'chips' }, INTERVALS.map((name, i) => h('button', { class: 'chip', onclick: () => {
        score.total++;
        if (i === iv) { score.right++; res.textContent = `✓ ${name}`; res.className = 'good'; setTimeout(intervalGame, 900); } else { res.textContent = `✗ It was ${INTERVALS[iv]}`; res.className = 'bad'; setTimeout(intervalGame, 1800); }
      } }, name))), res, h('p', { class: 'muted' }, `Score ${score.right}/${score.total}`));
    play();
  };
  const noteEarGame = () => {
    const ref = 57; // A3
    const target = ref + Math.floor(Math.random() * 12);
    const play = () => { const c = engine.ensure(); engine.note(ref, c.currentTime + 0.05, 0.6); engine.note(target, c.currentTime + 0.8, 0.8); };
    const res = h('p');
    game.replaceChildren(h('p', { class: 'big' }, 'Reference A, then a mystery note. Name it.'), h('button', { class: 'btn primary', onclick: play }, '▶ Play again'),
      h('div', { class: 'chips' }, ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'].map((n) => h('button', { class: 'chip', onclick: () => {
        score.total++;
        const ok = parsePitchClass(n) === mod12(target);
        if (ok) score.right++;
        res.textContent = ok ? `✓ ${n}` : `✗ It was ${pcName(target)}`; res.className = ok ? 'good' : 'bad';
        setTimeout(noteEarGame, ok ? 900 : 1800);
      } }, n))), res, h('p', { class: 'muted' }, `Score ${score.right}/${score.total}`));
    play();
  };

  el.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Fretboard Explorer'), h('p', { class: 'muted' }, 'See any scale across the neck, compare two scales note by note, overlay chord tones, and train your fretboard knowledge and ears.')),
    card(null, h('div', { class: 'grid' },
      field('Root', rootSelect(o.root, upd('root'))),
      field('Scale', scaleSelect(o.scale, upd('scale'))),
      field('Compare with', (() => { const s = scaleSelect(o.compare || 'harmonic-minor', upd('compare')); s.prepend(h('option', { value: '', selected: !o.compare }, '— none —')); if (!o.compare) s.value = ''; return s; })()),
      field('Labels', selectEl([['note', 'Notes'], ['interval', 'Intervals'], ['degree', 'Degrees']], o.label, upd('label'))),
      field('Frets shown', numberEl(o.frets, 5, app.settings.frets, upd('frets'))),
      field('Chord overlay', h('div', { class: 'row' }, h('input', { type: 'checkbox', checked: o.showChord, onchange: (e) => upd('showChord')(e.target.checked) }), rootSelect(o.chordRoot, upd('chordRoot')), selectEl(Object.entries(CHORD_TYPES).map(([k, v]) => [k, v.suffix || 'maj']), o.chordType, upd('chordType')))),
    ), legend),
    card('Fretboard', fb),
    h('div', { class: 'two-col' },
      card('Circle of fifths', circleOfFifths(o.root, buildScale(o.root, o.scale).pcSet.has((parsePitchClass(o.root) + 3) % 12) && !buildScale(o.root, o.scale).pcSet.has((parsePitchClass(o.root) + 4) % 12) ? 'min' : 'maj', (k, q) => { o.root = k; o.scale = q === 'maj' ? 'major' : 'natural-minor'; app.rerender(); }), h('p', { class: 'muted' }, 'Click a key to load its major or relative minor scale. Neighbours share six of seven notes — the smoothest key changes.')),
      card('Training games', h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: findNoteGame }, 'Fretboard memorisation'),
        h('button', { class: 'btn', onclick: intervalGame }, 'Interval ear training'),
        h('button', { class: 'btn', onclick: noteEarGame }, 'Note ear training')), game)),
  );
  requestAnimationFrame(draw);
  return { el };
}

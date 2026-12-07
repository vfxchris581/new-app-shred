// Reusable lick / exercise viewer: transport, fretboard, tab, note inspector, explanation.
import { h, rangeEl, toast } from './ui.js';
import { renderFretboard } from './fretboard.js';
import { renderTab, SCALE_COLORS } from './tab.js';
import { engine } from './audio.js';
import { midiName, prefersFlats, intervalName, parsePitchClass } from '../../src/core/notes.js';
import { explainLick } from '../../src/core/generator.js';
import { TECHNIQUES } from '../../src/core/styles.js';
import { PPQ } from '../../src/core/rhythm.js';

const LABEL_MODES = { note: 'Note names', interval: 'Intervals', finger: 'Fingers', order: 'Order' };

// Chord info for the backing track (re-derived from chord names on the lick).
engine.chordInfo = (lick, bar) => {
  const name = lick.chords?.[bar % lick.chords.length];
  if (!name) return null;
  const m = /^([A-G][#b]?)(.*)$/.exec(name.replace('*', ''));
  if (!m) return null;
  const rootPc = parsePitchClass(m[1]);
  const minor = /^m(?!aj)/.test(m[2]);
  return { rootPc, pcs: [rootPc, (rootPc + (minor ? 3 : 4)) % 12, (rootPc + 7) % 12] };
};

export function lickView(app, lick, { actions = [], showExplain = true, compact = false } = {}) {
  const st = { active: -1, speed: 100, loop: false, loopFrom: 0, loopTo: Math.max(0, (lick.bars || 1) - 1), metronome: app.settings.metronomeWithPlayback, drums: false, backing: false, label: app.settings.labelMode || 'note', countIn: 0 };
  const flats = prefersFlats(lick.key || 'E');
  const root = h('div', { class: 'lickview' });
  const fbHost = h('div', { class: 'fb-host' });
  const tabHost = h('div', { class: 'tab-host' });
  const info = h('div', { class: 'note-info' }, 'Click any note in the tab or press ← → to step through the lick.');
  let tab;
  const keyPc = parsePitchClass(lick.key || 'E');

  const labelFor = (n, i) => {
    if (st.label === 'interval') return intervalName(n.midi - keyPc);
    if (st.label === 'finger') return n.finger === 'T' ? 'T' : String(n.finger ?? '');
    if (st.label === 'order') return String(i + 1);
    return midiName(n.midi, flats).replace(/-?\d+$/, '');
  };

  const drawFretboard = () => {
    const frets = lick.notes.map((n) => n.fret).filter((f) => f > 0);
    const lo = Math.max(0, Math.min(...frets, 24) - 2);
    const hi = Math.min(app.settings.frets || 24, Math.max(...frets, 0) + 2);
    const from = lo <= 3 ? 0 : lo;
    const markers = [];
    const seen = new Map();
    lick.notes.forEach((n, i) => {
      const k = `${n.string}:${n.fret}`;
      if (!seen.has(k)) seen.set(k, { n, i, count: 0 });
      seen.get(k).count++;
    });
    for (const { n, i } of seen.values()) {
      markers.push({
        string: n.string, fret: n.fret, label: labelFor(n, i),
        kind: n.tap ? 'tap' : (n.midi % 12 === keyPc ? 'root' : n.role === 'chromatic' ? 'dim' : 'lick'),
        title: `${midiName(n.midi, flats)} · string ${n.string} fret ${n.fret}`,
      });
    }
    if (st.active >= 0) {
      const n = lick.notes[st.active];
      markers.push({ string: n.string, fret: n.fret, label: labelFor(n, st.active), kind: 'active', badge: n.pick === 'D' ? '⊓' : n.pick === 'U' ? 'V' : n.legato ? (n.legato === 'hammer' ? 'h' : 'p') : n.tap ? 'T' : '' , bend: !!n.bend });
    }
    renderFretboard(fbHost, {
      tuning: lick.tuning.midi, from, to: Math.max(from + 7, hi), markers, lick: lick.notes, selectedStrings: lick.strings, flats,
      onClick: (s, f, midi) => engine.audition(midi),
    });
  };

  const describe = (i) => {
    const n = lick.notes[i];
    if (!n) return;
    const parts = [
      h('b', {}, `Note ${i + 1}/${lick.notes.length}: ${midiName(n.midi, flats)}`),
      ` — string ${n.string}, fret ${n.fret}, ${intervalName(n.midi - keyPc)} of ${lick.key}`,
      n.chord ? `, over ${n.chord} (${n.role === 'chord' ? 'chord tone' : n.role === 'chromatic' ? 'chromatic passing note' : 'scale tone'})` : '',
      lick.scales?.length > 1 ? h('span', { class: 'pill', style: { background: SCALE_COLORS[n.scaleIdx % SCALE_COLORS.length] } }, `${lick.scales[n.scaleIdx].root} ${lick.scales[n.scaleIdx].name}`) : '',
      h('br'),
      `Technique: ${TECHNIQUES[n.technique]?.label || n.technique || '—'} · Pick: ${n.pick === 'D' ? 'down ⊓' : n.pick === 'U' ? 'up V' : n.tap ? 'tap (right hand)' : n.legato ? `${n.legato}-${n.legato === 'hammer' ? 'on' : 'off'} (no pick)` : '—'} · Finger: ${n.finger === 'T' ? 'tap' : n.finger === 0 ? 'open' : n.finger ?? '—'}`,
      n.bend ? ` · Bend ${n.bend.semitones === 2 ? 'full' : '½'} to ${midiName(n.bend.target, flats)}` : '',
      n.slide ? ' · Slide into next note' : '', n.shift ? ' · Position shift' : '',
    ];
    info.replaceChildren(...parts);
  };

  const select = (i, audition = true) => {
    st.active = Math.max(-1, Math.min(lick.notes.length - 1, i));
    tab?.highlight(st.active);
    drawFretboard();
    if (st.active >= 0) {
      describe(st.active);
      const n = lick.notes[st.active];
      if (audition) engine.audition(n.midi, Math.min(1.2, Math.max(0.35, (n.dur / PPQ) * (60 / lick.tempo) * 2)));
      tab?.cursorAt(n.start);
    }
  };

  const drawTab = () => {
    tab = renderTab(tabHost, { lick, activeIndex: st.active, onSelect: (i) => select(i), showScaleColors: true, width: tabHost.clientWidth || 1100 });
  };

  // Transport
  const playBtn = h('button', { class: 'btn primary', title: 'Play / Stop (Space)' }, '▶ Play');
  const stopAll = () => { engine.stop(); playBtn.textContent = '▶ Play'; tab?.cursorAt(null); };
  const play = () => {
    if (engine.playing) { stopAll(); return; }
    engine.setTone(app.settings.tone || 'lead');
    engine.play(lick, {
      speed: st.speed / 100, metronome: st.metronome, sub: 1, drums: st.drums ? (lick.style || 'heavy-metal') : null, backing: st.backing,
      loop: st.loop ? { fromBar: Math.min(st.loopFrom, st.loopTo), toBar: Math.max(st.loopFrom, st.loopTo) } : null, countIn: st.countIn,
    });
    playBtn.textContent = '■ Stop';
  };
  playBtn.addEventListener('click', play);
  const off = engine.onEvent((e) => {
    if (!root.isConnected) { off(); return; }
    if (e.type === 'position') { tab?.cursorAt(e.tick); if (e.index !== st.active && e.index >= 0) { st.active = e.index; tab?.highlight(e.index); } }
    if (e.type === 'end' || e.type === 'stop') { playBtn.textContent = '▶ Play'; tab?.cursorAt(null); drawFretboard(); }
  });
  const speedLabel = h('span', { class: 'mono' }, '100%');
  const bpmLabel = h('span', { class: 'mono' }, `${lick.tempo} BPM`);
  const speed = rangeEl(100, 25, 150, (v) => { st.speed = v; speedLabel.textContent = `${v}%`; bpmLabel.textContent = `${Math.round((lick.tempo * v) / 100)} BPM`; if (engine.playing) { stopAll(); play(); } }, 5);
  const toggle = (label, key, title) => {
    const b = h('button', { class: `chip${st[key] ? ' on' : ''}`, title, 'aria-pressed': !!st[key] }, label);
    b.addEventListener('click', () => { st[key] = !st[key]; b.classList.toggle('on', !!st[key]); b.setAttribute('aria-pressed', !!st[key]); if (engine.playing) { stopAll(); play(); } });
    return b;
  };
  const barOpts = Array.from({ length: lick.bars || 1 }, (_, b) => h('option', { value: b }, `Bar ${b + 1}`));
  const loopFrom = h('select', { 'aria-label': 'Loop from bar' }, barOpts.map((o) => o.cloneNode(true)));
  const loopTo = h('select', { 'aria-label': 'Loop to bar' }, barOpts.map((o) => o.cloneNode(true)));
  loopTo.value = String(st.loopTo);
  loopFrom.addEventListener('change', () => { st.loopFrom = Number(loopFrom.value); });
  loopTo.addEventListener('change', () => { st.loopTo = Number(loopTo.value); });
  const labelSel = h('select', { 'aria-label': 'Fretboard labels' }, Object.entries(LABEL_MODES).map(([v, l]) => h('option', { value: v, selected: v === st.label }, l)));
  labelSel.addEventListener('change', () => { st.label = labelSel.value; drawFretboard(); });

  const transport = h('div', { class: 'transport' },
    playBtn,
    h('button', { class: 'btn', title: 'Previous note (←)', onclick: () => select(st.active - 1) }, '◀ Note'),
    h('button', { class: 'btn', title: 'Next note (→)', onclick: () => select(st.active + 1) }, 'Note ▶'),
    h('span', { class: 'sep' }),
    h('label', { class: 'inline' }, 'Speed ', speed, speedLabel, bpmLabel),
    h('span', { class: 'sep' }),
    toggle('⟲ Loop', 'loop', 'Loop selected bars'), loopFrom, '–', loopTo,
    toggle('Click', 'metronome', 'Metronome'), toggle('Drums', 'drums', 'Drum backing track'), toggle('Chords', 'backing', 'Chord backing'),
    h('span', { class: 'sep' }), labelSel,
  );

  const v = lick.validation;
  const badge = v ? h('span', { class: `badge ${v.ok ? 'ok' : 'bad'}`, title: [...(v.errors || []), ...(v.warnings || [])].join('\n') || 'All notes reachable, on selected strings, inside fret range' }, v.ok ? '✓ Playable' : `⚠ ${v.errors.length} issue(s)`) : null;
  const header = h('div', { class: 'lick-header' },
    h('div', {}, h('h3', {}, lick.title || 'Lick'),
      h('div', { class: 'muted' }, [
        `${lick.notes.length} notes · ${lick.bars} bar${lick.bars > 1 ? 's' : ''} · ${lick.timeSignature.join('/')} · ${lick.tuning.name}`,
        lick.strings ? ` · strings ${lick.strings.join(', ')}` : '',
        lick.seed != null ? ` · seed ${lick.seed}` : '',
      ].join('')), badge),
    h('div', { class: 'row wrap' }, actions));

  const legend = lick.scales?.length > 1 ? h('div', { class: 'legend' }, lick.scales.map((s, i) => h('span', { class: 'pill', style: { background: SCALE_COLORS[i % SCALE_COLORS.length] } }, `${s.root} ${s.name}`)),
    h('div', { class: 'timeline' }, (lick.scaleTimeline || []).map((si, b) => h('span', { style: { background: SCALE_COLORS[si % SCALE_COLORS.length] }, title: `Beat ${b + 1}: ${lick.scales[si].name}` })))) : null;

  const explain = showExplain && lick.chords?.length ? h('details', { class: 'explain', open: !compact }, h('summary', {}, 'Why these notes work'), h('ul', {}, explainLick(lick).map((l) => h('li', {}, l)))) : null;

  root.append(header, transport, legend || '', fbHost, info, tabHost, explain || '');
  root.tabIndex = 0;
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { select(st.active + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { select(st.active - 1); e.preventDefault(); }
    if (e.key === ' ' && e.target === root) { play(); e.preventDefault(); }
  });
  requestAnimationFrame(() => { drawFretboard(); drawTab(); });
  const ro = new ResizeObserver(() => { if (root.isConnected) drawTab(); else ro.disconnect(); });
  ro.observe(tabHost);
  root.play = play;
  root.stop = stopAll;
  if (lick.validation && !lick.validation.ok) toast('Some notes may be hard to reach — see the ⚠ badge', 'warn');
  return root;
}

// SVG tablature renderer with picking, legato, tapping, bends, slides, tuplets and a playback cursor.
import { PPQ } from '../../src/core/rhythm.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
};

export const SCALE_COLORS = ['#4cc9f0', '#f72585', '#ffd166', '#06d6a0', '#b388ff', '#ff8c42'];

/**
 * opts: { lick, width, activeIndex, selected:Set, onSelect(i), barsPerRow, showScaleColors }
 * Returns { svg, cursorAt(tick) }.
 */
export function renderTab(host, opts) {
  const { lick } = opts;
  const nStr = lick.tuning.midi.length;
  const [num] = lick.timeSignature;
  const barTicks = num * PPQ;
  const bars = lick.bars || Math.ceil(lick.totalTicks / barTicks);
  const width = Math.max(600, opts.width || host.clientWidth || 1000);
  const notesPerBar = Math.max(...Array.from({ length: bars }, (_, b) => lick.notes.filter((n) => n.bar === b).length), 4);
  const minBarW = Math.max(220, notesPerBar * 22 + 30);
  const barsPerRow = opts.barsPerRow || Math.max(1, Math.floor((width - 40) / minBarW));
  const rows = Math.ceil(bars / barsPerRow);
  const lineGap = 13;
  const rowH = 70 + lineGap * (nStr - 1) + 26;
  const left = 34;
  const barW = (width - left - 10) / barsPerRow;
  const H = rows * rowH + 10;
  host.innerHTML = '';
  const svg = el('svg', { viewBox: `0 0 ${width} ${H}`, class: 'tab', width: '100%' }, host);
  const pos = (n) => {
    const row = Math.floor(n.bar / barsPerRow);
    const col = n.bar % barsPerRow;
    const x0 = left + col * barW;
    const frac = (n.start - n.bar * barTicks) / barTicks;
    return { x: x0 + 14 + frac * (barW - 24), y0: row * rowH + 56, row };
  };
  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH + 56;
    const barsHere = Math.min(barsPerRow, bars - r * barsPerRow);
    const x1 = left + barsHere * barW;
    for (let s = 0; s < nStr; s++) el('line', { x1: left, x2: x1, y1: y0 + s * lineGap, y2: y0 + s * lineGap, class: 'tab-line' }, svg);
    el('text', { x: 6, y: y0 + ((nStr - 1) * lineGap) / 2 - 8, class: 'tab-clef' }, svg, 'T');
    el('text', { x: 6, y: y0 + ((nStr - 1) * lineGap) / 2 + 4, class: 'tab-clef' }, svg, 'A');
    el('text', { x: 6, y: y0 + ((nStr - 1) * lineGap) / 2 + 16, class: 'tab-clef' }, svg, 'B');
    for (let c = 0; c <= barsHere; c++) {
      const x = left + c * barW;
      el('line', { x1: x, x2: x, y1: y0, y2: y0 + (nStr - 1) * lineGap, class: 'tab-bar' }, svg);
      const b = r * barsPerRow + c;
      if (c < barsHere) {
        el('text', { x: x + 3, y: y0 - 40, class: 'tab-barnum' }, svg, String(b + 1));
        const ch = lick.chords?.[b];
        if (ch) el('text', { x: x + 16, y: y0 - 40, class: 'tab-chord' }, svg, ch);
      }
    }
    if (r === 0) {
      el('text', { x: width - 8, y: 14, class: 'tab-meta', 'text-anchor': 'end' }, svg, `♩ = ${lick.tempo}   ${num}/${lick.timeSignature[1]}   ${lick.tuning.name}`);
    }
  }
  // tuplet brackets per beat
  const beats = new Map();
  lick.notes.forEach((n) => { if (n.tuplet) { const k = `${n.beat}`; if (!beats.has(k)) beats.set(k, []); beats.get(k).push(n); } });
  for (const ns of beats.values()) {
    const a = pos(ns[0]); const b = pos(ns[ns.length - 1]);
    if (a.row !== b.row) continue;
    const yb = a.y0 + (nStr - 1) * lineGap + 16;
    el('path', { d: `M${a.x - 4} ${yb - 4} V${yb} H${b.x + 4} V${yb - 4}`, class: 'tab-tuplet' }, svg);
    el('text', { x: (a.x + b.x) / 2, y: yb + 11, class: 'tab-tupletnum' }, svg, String(ns[0].tuplet.enters));
  }
  // notes
  const groups = [];
  lick.notes.forEach((n, i) => {
    const p = pos(n);
    const y = p.y0 + (n.string - 1) * lineGap;
    const prev = lick.notes[i - 1];
    const g = el('g', { class: `tab-note${i === opts.activeIndex ? ' active' : ''}${opts.selected?.has(i) ? ' selected' : ''}`, 'data-i': i }, svg);
    const label = n.tie ? `(${n.fret})` : String(n.fret);
    const w = label.length * 7 + 4;
    el('rect', { x: p.x - w / 2, y: y - 7, width: w, height: 13, class: 'tab-bg', rx: 2 }, g);
    const t = el('text', { x: p.x, y: y + 4, class: 'tab-fret' }, g, label);
    if (opts.showScaleColors && lick.scales?.length > 1) t.setAttribute('fill', SCALE_COLORS[n.scaleIdx % SCALE_COLORS.length]);
    if (n.role === 'chromatic') t.classList.add('chromatic');
    // picking & technique row above staff
    const yTop = p.y0 - 12;
    if (n.pick === 'D') el('path', { d: `M${p.x - 4} ${yTop} v-7 h8 v7`, class: 'tab-pick' }, g);
    if (n.pick === 'U') el('path', { d: `M${p.x - 4} ${yTop - 7} L${p.x} ${yTop} L${p.x + 4} ${yTop - 7}`, class: 'tab-pick' }, g);
    if (n.tap) el('text', { x: p.x, y: yTop - 1, class: 'tab-tech' }, g, 'T');
    if (n.legato && prev && prev.string === n.string) {
      const pp = pos(prev);
      if (pp.row === p.row) {
        el('path', { d: `M${pp.x} ${y - 8} Q${(pp.x + p.x) / 2} ${y - 18} ${p.x} ${y - 8}`, class: 'tab-arc' }, g);
        el('text', { x: (pp.x + p.x) / 2, y: y - 16, class: 'tab-hp' }, g, n.legato === 'hammer' ? 'h' : 'p');
      }
    }
    if (n.slide) {
      const nx = lick.notes[i + 1];
      if (nx) { const np = pos(nx); if (np.row === p.row) el('line', { x1: p.x + w / 2, y1: y + (nx.midi > n.midi ? 3 : -3), x2: np.x - 8, y2: y + (nx.midi > n.midi ? -3 : 3), class: 'tab-slide' }, g); }
    }
    if (n.bend) {
      el('path', { d: `M${p.x + w / 2} ${y} q 10 0 10 -16`, class: 'tab-bendarrow' }, g);
      el('text', { x: p.x + w / 2 + 12, y: y - 18, class: 'tab-tech' }, g, n.bend.semitones === 2 ? 'full' : '½');
    }
    if (n.vibrato) el('text', { x: p.x + w / 2 + 4, y: p.y0 - 24, class: 'tab-vib' }, g, '∿∿');
    if (n.sub === 1 && n.dur >= 2 * PPQ) el('text', { x: p.x, y: p.y0 + (nStr - 1) * lineGap + 14, class: 'tab-dur' }, g, '𝅗𝅥');
    if (opts.onSelect) g.addEventListener('click', (ev) => opts.onSelect(i, ev));
    groups.push(g);
  });
  // cursor
  const cursor = el('line', { x1: -10, x2: -10, y1: 0, y2: 0, class: 'tab-cursor' }, svg);
  return {
    svg,
    cursorAt(tick) {
      if (tick == null) { cursor.setAttribute('x1', -10); cursor.setAttribute('x2', -10); return; }
      const bar = Math.min(bars - 1, Math.floor(tick / barTicks));
      const p = pos({ bar, start: tick });
      cursor.setAttribute('x1', p.x); cursor.setAttribute('x2', p.x);
      cursor.setAttribute('y1', p.y0 - 30); cursor.setAttribute('y2', p.y0 + (nStr - 1) * lineGap + 8);
    },
    highlight(i) {
      groups.forEach((g, k) => g.classList.toggle('active', k === i));
    },
  };
}
